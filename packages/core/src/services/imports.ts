/**
 * Import jobs: upload → (AI reading for PDF/photos) → validation preview → administrator confirms →
 * commit in one transaction → result + one-time login slips. Statuses are kept for the history:
 * processing → ready → committing → committed, or failed / cancelled / expired.
 *
 * The uploaded file is never stored. Normalized rows are kept only until the job is committed,
 * cancelled or expires (24 h). Temporary passwords are never written to the database: they stay
 * in memory for one hour so the administrator can download the login slips.
 */
import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import writeXlsxFile from 'write-excel-file/node';
import { db } from '../db/index.js';
import { importJobs, users, type ImportKind } from '../db/schema.js';
import { extractTable, extractionAvailable } from '../ai/extract.js';
import { AiProviderError } from '../ai/provider.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { detectMime, detectSpreadsheet } from '../lib/filetype.js';
import { temporaryPassword } from '../lib/codes.js';
import { hashPassword } from '../lib/password.js';
import { safeFileName } from '../lib/text.js';
import { flush, loadContext, runPlan, type Credential } from '../import/plan.js';
import { extractRows, TEMPLATE_COLUMNS, type Row } from '../import/specs.js';
import { readSpreadsheet } from '../import/tabular.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { tempPasswordExpiry } from './users.js';
import { getStudentPasswordHash } from './school.js';
import { createNotifications, dispatchNotifications } from './notifications.js';
import { classAudience } from './records.js';

export const IMPORT_KINDS: ImportKind[] = ['students', 'teachers', 'parents', 'timetable', 'topics'];
export const KIND_LABEL: Record<ImportKind, string> = {
  students: 'O‘quvchilar',
  teachers: 'O‘qituvchilar',
  parents: 'Ota-onalar',
  timetable: 'Dars jadvali',
  topics: 'Mavzular',
};

const LIMIT = { spreadsheet: 5 * 1024 * 1024, pdf: 10 * 1024 * 1024, image: 5 * 1024 * 1024 };
const READY_TTL_MS = 24 * 3_600_000;
const CREDENTIALS_TTL_MS = 60 * 60_000;

type JobRow = typeof importJobs.$inferSelect;

/** Background work per job (AI reading, commit) — awaited by tests and the Telegram bot. */
const running = new Map<string, Promise<void>>();
export const waitForJob = (id: string) => running.get(id) ?? Promise.resolve();

/**
 * Where an admin works with imports: the website ("web") or the admin Telegram bot ("telegram").
 * They are separate processes, and login slips live only in the memory of the one that made them.
 */
export type ImportChannel = 'web' | 'telegram';

/** Temporary passwords of the accounts a job created — memory only, one hour. */
const credentialStore = new Map<string, { ownerId: string; expiresAt: number; rows: Credential[] }>();
function pruneCredentials() {
  const now = Date.now();
  for (const [k, v] of credentialStore) if (v.expiresAt < now) credentialStore.delete(k);
}

function assertAdmin(actor: Actor) {
  if (actor.role !== 'admin') throw forbidden();
}

export function publicJob(job: JobRow) {
  return {
    id: job.id,
    kind: job.kind,
    kindLabel: KIND_LABEL[job.kind],
    status: job.status,
    source: job.source,
    fileName: job.fileName,
    fileSize: job.fileSize,
    report: job.report,
    result: job.result,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    committedAt: job.committedAt,
    rolledBackAt: job.rolledBackAt,
    /** A committed import with an undo journal can be rolled back (the journal itself is never sent). */
    canRollback: job.status === 'committed' && Boolean(job.undo),
    /** Login slips can be downloaded from THIS process (website or bot). */
    credentialsAvailable: credentialStore.has(job.id) && (credentialStore.get(job.id)?.expiresAt ?? 0) > Date.now(),
    /** Where the latest slips were produced and until when they are available there. */
    slipsVia: (job.slipsVia as ImportChannel | null) ?? null,
    slipsExpireAt: job.slipsExpireAt,
  };
}
export type PublicJob = ReturnType<typeof publicJob>;

export async function getImport(actor: Actor, id: string) {
  assertAdmin(actor);
  const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, id) });
  if (!job) throw notFound('Import topilmadi');
  return publicJob(job);
}

export async function listImports(actor: Actor, limit = 20, offset = 0) {
  assertAdmin(actor);
  const rows = await db
    .select({ job: importJobs, by: users.fullName })
    .from(importJobs)
    .leftJoin(users, eq(users.id, importJobs.createdBy))
    .orderBy(desc(importJobs.createdAt))
    .limit(limit)
    .offset(offset);
  return rows.map((r) => ({ ...publicJob(r.job), createdByName: r.by }));
}

async function setJob(id: string, patch: Partial<typeof importJobs.$inferInsert>) {
  await db
    .update(importJobs)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(importJobs.id, id));
}

/** Validates rows against the current database without writing anything. */
async function preview(kind: ImportKind, rows: Row[]) {
  return db.transaction(async (tx) => {
    const plan = runPlan(kind, rows, await loadContext(tx, kind));
    return plan.report();
  });
}

async function duplicateOf(sha: string, kind: ImportKind, exceptId?: string) {
  const [prev] = await db
    .select({ id: importJobs.id, committedAt: importJobs.committedAt })
    .from(importJobs)
    .where(and(eq(importJobs.fileSha256, sha), eq(importJobs.kind, kind), eq(importJobs.status, 'committed')))
    .orderBy(desc(importJobs.committedAt))
    .limit(1);
  return prev && prev.id !== exceptId ? prev : null;
}

export class KindRequiredError extends AppError {
  constructor(public readonly candidates: ImportKind[]) {
    super(422, 'kind_required', 'Fayl turini tanlang: ma’lumotlar qaysi bo‘limga import qilinadi?');
  }
}

/**
 * Starts an import from an uploaded file. Spreadsheets are validated immediately (status "ready");
 * PDFs and photos are read by AI in the background (status "processing" → "ready" / "failed").
 */
export async function startImport(actor: Actor, input: { buffer: Buffer; fileName: string; kind?: ImportKind | null }) {
  assertAdmin(actor);
  const { buffer } = input;
  if (buffer.length === 0) throw badRequest('Fayl bo‘sh.', 'file_empty');
  const sha = createHash('sha256').update(buffer).digest('hex');
  const sheet = detectSpreadsheet(buffer);
  const mime = sheet ? null : detectMime(buffer);
  const fileName = safeFileName(input.fileName || 'import', (input.fileName.split('.').pop() ?? 'dat').slice(0, 5).toLowerCase() || 'dat');

  if (mime) {
    // PDF or photo → AI reading.
    const source = mime === 'application/pdf' ? 'pdf' : 'image';
    if (buffer.length > (source === 'pdf' ? LIMIT.pdf : LIMIT.image)) throw badRequest(`Fayl juda katta (eng ko‘pi ${source === 'pdf' ? 10 : 5} MB).`, 'file_too_large');
    if (!input.kind) throw new KindRequiredError(IMPORT_KINDS);
    if (!extractionAvailable())
      throw new AppError(503, 'ai_disabled', 'PDF va rasmlarni o‘qish uchun AI sozlanmagan (serverda Claude, ChatGPT yoki Gemini kaliti yo‘q). Ma’lumotni Excel yoki CSV ko‘rinishida yuboring.');
    const [job] = await db.insert(importJobs).values({ kind: input.kind, status: 'processing', source, fileName, fileSha256: sha, fileSize: buffer.length, createdBy: actor.id }).returning();
    const kind = input.kind;
    const work = (async () => {
      try {
        const columns = TEMPLATE_COLUMNS[kind].map((c) => ({ key: c.key, title: c.title, hint: c.hint }));
        const extracted = await extractTable({ kind, columns, file: { mime, data: buffer }, signal: AbortSignal.timeout(9 * 60_000), userId: actor.id });
        if (extracted.rows.length === 0) {
          await setJob(job!.id, { status: 'failed', error: `Hujjatdan jadval ma’lumoti topilmadi.${extracted.notes ? ` ${extracted.notes}` : ''}` });
          return;
        }
        const rows: Row[] = extracted.rows.map((r, i) => ({ ...r, _row: String(i + 1), _sheet: source === 'pdf' ? 'PDF' : 'Rasm' }));
        const report = await preview(kind, rows);
        const dup = await duplicateOf(sha, kind);
        await setJob(job!.id, {
          status: 'ready',
          rows,
          report: { ...report, format: 'ai', ai: { model: extracted.model, provider: extracted.provider ?? null, failed: extracted.failed ?? [], notes: extracted.notes }, duplicateOf: dup },
        });
      } catch (err) {
        const message = err instanceof AiProviderError || err instanceof AppError ? err.message : 'Faylni qayta ishlashda kutilmagan xatolik.';
        if (!(err instanceof AiProviderError || err instanceof AppError)) console.error('[import] AI extraction failed:', err instanceof Error ? err.message : err);
        await setJob(job!.id, { status: 'failed', error: message });
      }
    })();
    running.set(
      job!.id,
      work.finally(() => running.delete(job!.id)),
    );
    return publicJob(job!);
  }

  if (buffer.length > LIMIT.spreadsheet) throw badRequest('Jadval fayli juda katta (eng ko‘pi 5 MB).', 'file_too_large');
  const { source, tables } = await readSpreadsheet(buffer);
  const detection = extractRows(tables, input.kind ?? null);
  if (!detection.ok) {
    if (detection.reason === 'ambiguous') throw new KindRequiredError(detection.candidates);
    throw badRequest(
      input.kind
        ? `«${KIND_LABEL[input.kind]}» uchun ustun nomlari topilmadi. Shablondagi sarlavhalardan foydalaning (masalan: ${TEMPLATE_COLUMNS[input.kind]
            .filter((c) => c.required)
            .map((c) => c.title)
            .join(', ')}).`
        : 'Ustun nomlari tanilmadi. Import turini tanlang yoki shablondan foydalaning.',
      'no_header',
    );
  }
  const { data } = detection;
  if (data.rows.length === 0) throw badRequest('Faylda ma’lumot qatorlari yo‘q.', 'no_rows');
  const report = await preview(data.kind, data.rows);
  const dup = await duplicateOf(sha, data.kind);
  const [job] = await db
    .insert(importJobs)
    .values({
      kind: data.kind,
      status: 'ready',
      source,
      fileName,
      fileSha256: sha,
      fileSize: buffer.length,
      createdBy: actor.id,
      rows: data.rows,
      report: { ...report, format: data.format, sheets: data.sheets, duplicateOf: dup },
    })
    .returning();
  await db.transaction((tx) => audit(tx, actor.id, 'import.upload', 'import', job!.id, { kind: data.kind, rows: data.rows.length, source }));
  return publicJob(job!);
}

/** Confirms a ready job: the commit runs in the background; poll the job or await `waitForJob`. */
/**
 * Saves a checked import. Rows read by AI from a PDF or a photo are saved only after the
 * administrator confirms they compared them with the original (`reviewed`) — AI-read data is never
 * accepted automatically.
 */
export async function commitImport(actor: Actor, id: string, via: ImportChannel = 'web', opts: { reviewed?: boolean } = {}) {
  assertAdmin(actor);
  const pending = await db.query.importJobs.findFirst({ where: eq(importJobs.id, id), columns: { report: true, status: true } });
  if (pending?.status === 'ready' && (pending.report as { format?: string } | null)?.format === 'ai' && !opts.reviewed)
    throw new AppError(409, 'ai_review_required', 'AI o‘qigan qatorlarni asl hujjat bilan solishtirganingizni tasdiqlang, keyin saqlang.');
  const [job] = await db
    .update(importJobs)
    .set({ status: 'committing', updatedAt: new Date(), error: null })
    .where(and(eq(importJobs.id, id), eq(importJobs.status, 'ready')))
    .returning();
  if (!job) {
    const existing = await db.query.importJobs.findFirst({ where: eq(importJobs.id, id) });
    if (!existing) throw notFound('Import topilmadi');
    throw conflict(existing.status === 'committed' ? 'Bu import allaqachon saqlangan' : 'Bu importni hozir tasdiqlab bo‘lmaydi');
  }
  const work = runCommit(job, actor.id, via);
  running.set(
    job.id,
    work.finally(() => running.delete(job.id)),
  );
  return publicJob(job);
}

async function runCommit(job: JobRow, actorId: string, via: ImportChannel) {
  try {
    const rows = (job.rows ?? []) as Row[];
    const { result, report, credentials, notifyIds } = await db.transaction(async (tx) => {
      // One import at a time: plans are computed against a stable database.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('m28-import'))`);
      const plan = runPlan(job.kind, rows, await loadContext(tx, job.kind));
      const result = await flush(plan, tx, actorId);
      let notifyIds: string[] = [];
      if (result.replacedClassIds.length) {
        // Students and parents of classes whose timetable changed.
        const recipients = new Set<string>();
        for (const classId of result.replacedClassIds) {
          const { studentIds, parents } = await classAudience(classId);
          for (const s of studentIds) recipients.add(s);
          for (const p of [...parents.values()].flat()) recipients.add(p);
        }
        notifyIds = await createNotifications(
          tx,
          [...recipients].map((uid) => ({
            userId: uid,
            kind: 'schedule',
            title: 'Dars jadvali yangilandi',
            body: 'Maktab yangi dars jadvalini kiritdi. Jadvalni ko‘rib chiqing.',
            dedupeKey: `tt-import:${job.id}:${uid}`,
          })),
        );
      }
      await audit(tx, actorId, 'import.commit', 'import', job.id, { kind: job.kind, created: result.created, updated: result.updated, errors: plan.report().totals.error });
      return { result, report: plan.report(), credentials: plan.credentials, notifyIds };
    });
    const slipsExpireAt = new Date(Date.now() + CREDENTIALS_TTL_MS);
    if (credentials.length) {
      pruneCredentials();
      credentialStore.set(job.id, { ownerId: actorId, expiresAt: slipsExpireAt.getTime(), rows: credentials });
    }
    await setJob(job.id, {
      status: 'committed',
      committedAt: new Date(),
      ...(credentials.length ? { slipsVia: via, slipsExpireAt } : {}),
      rows: null,
      report: { ...(job.report ?? {}), ...report },
      result: { created: result.created, updated: result.updated, createdUserIds: result.createdUserIds, credentials: credentials.length },
      undo: result.undo as unknown as Record<string, unknown>,
    });
    dispatchNotifications(notifyIds);
  } catch (err) {
    const known = err instanceof AppError;
    if (!known) console.error('[import] commit failed:', err instanceof Error ? err.message : err);
    // Nothing was written (single transaction): the job can be confirmed again.
    await setJob(job.id, { status: 'ready', error: known ? err.message : 'Saqlashda xatolik yuz berdi. Hech narsa o‘zgarmadi — qayta urinib ko‘ring.' });
  }
}

/** Columns of an import kind that can be corrected in the preview (key → title). */
function editableColumns(kind: ImportKind) {
  return TEMPLATE_COLUMNS[kind].map((c) => ({ key: c.key, title: c.title }));
}

/**
 * Rows of a waiting import at one spreadsheet row (a timetable grid row can hold several lessons),
 * for correcting them in the preview.
 */
export async function importRowsAt(actor: Actor, id: string, at: { sheet?: string; row: string }) {
  assertAdmin(actor);
  const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, id) });
  if (!job) throw notFound('Import topilmadi');
  if (job.status !== 'ready') throw conflict('Faqat tasdiqlanmagan importning qatorlarini tuzatish mumkin');
  const rows = (job.rows ?? []) as Row[];
  const items = rows
    .map((r, index) => ({ index, r }))
    .filter(({ r }) => r._row === at.row && (!at.sheet || r._sheet === at.sheet))
    .map(({ index, r }) => ({
      index,
      sheet: r._sheet,
      row: r._row,
      excluded: Boolean(r._excluded),
      values: Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('_'))),
    }));
  if (items.length === 0) throw notFound('Bu qator topilmadi');
  // What the check said about this row (shown next to the fields).
  type Issue = { row: number; sheet?: string; level: string; message: string; suggestion?: string };
  const reported = ((job.report as { issues?: Issue[] } | null)?.issues ?? []) as Issue[];
  const issues = reported
    .filter((i) => String(i.row) === at.row && (!at.sheet || !i.sheet || i.sheet === at.sheet))
    .map((i) => ({ level: i.level, message: i.message, suggestion: i.suggestion ?? null }));
  return { columns: editableColumns(job.kind), items, issues };
}

/**
 * Corrects one row of a waiting import (or excludes it, or brings it back) and checks the whole
 * file again — the report is rebuilt exactly as for an upload. Nothing is saved to the school's
 * data until the import is confirmed.
 */
export async function editImportRow(actor: Actor, id: string, index: number, change: { values?: Record<string, string>; excluded?: boolean }) {
  assertAdmin(actor);
  return db.transaction(async (tx) => {
    const [job] = await tx.select().from(importJobs).where(eq(importJobs.id, id)).for('update');
    if (!job) throw notFound('Import topilmadi');
    if (job.status !== 'ready') throw conflict('Faqat tasdiqlanmagan importning qatorlarini tuzatish mumkin');
    const rows = [...((job.rows ?? []) as Row[])];
    const row = rows[index];
    if (!row) throw notFound('Bu qator topilmadi');
    const allowed = new Set([...editableColumns(job.kind).map((c) => c.key), ...Object.keys(row).filter((k) => !k.startsWith('_'))]);
    const changed: string[] = [];
    const next: Row = { ...row };
    for (const [k, v] of Object.entries(change.values ?? {})) {
      if (!allowed.has(k)) throw badRequest(`«${k}» ustuni bu import turida yo‘q`);
      const value = v.trim();
      if ((next[k] ?? '') !== value) {
        changed.push(k);
        if (value) next[k] = value;
        else delete next[k];
      }
    }
    if (change.excluded !== undefined && Boolean(row._excluded) !== change.excluded) {
      if (change.excluded) next._excluded = '1';
      else delete next._excluded;
      changed.push(change.excluded ? '_excluded' : '_included');
    }
    if (changed.length === 0) return publicJob(job);
    rows[index] = next;
    const plan = runPlan(job.kind, rows, await loadContext(tx, job.kind));
    const [updated] = await tx
      .update(importJobs)
      .set({ rows, report: { ...(job.report ?? {}), ...plan.report() }, updatedAt: new Date(), error: null })
      .where(eq(importJobs.id, id))
      .returning();
    // Which columns changed (not their values: they are personal data).
    await audit(tx, actor.id, 'import.edit_row', 'import', id, { kind: job.kind, sheet: row._sheet, row: row._row, columns: changed.filter((c) => !c.startsWith('_')), excluded: change.excluded });
    return publicJob(updated!);
  });
}

export async function cancelImport(actor: Actor, id: string) {
  assertAdmin(actor);
  const [job] = await db
    .update(importJobs)
    .set({ status: 'cancelled', rows: null, updatedAt: new Date() })
    .where(and(eq(importJobs.id, id), inArray(importJobs.status, ['ready', 'failed'])))
    .returning();
  if (!job) throw conflict('Bu importni bekor qilib bo‘lmaydi');
  await db.transaction((tx) => audit(tx, actor.id, 'import.cancel', 'import', id, { kind: job.kind }));
  return publicJob(job);
}

/** One-time login slips of the accounts created by a job (available for one hour after commit). */
export function importCredentials(actor: Actor, id: string): Credential[] {
  assertAdmin(actor);
  pruneCredentials();
  const entry = credentialStore.get(id);
  if (!entry) throw new AppError(410, 'credentials_expired', 'Vaqtinchalik parollar endi mavjud emas (1 soatdan keyin o‘chiriladi). Kerak bo‘lsa «Parollarni qayta yaratish» tugmasidan foydalaning.');
  return entry.rows;
}

/**
 * New temporary passwords for accounts created by a job that have not signed in and changed their
 * password yet (e.g. the slips were lost). Accounts already in use are not touched. Students get the
 * school's common first password when one is set (their slip says so instead of showing a password).
 */
export async function regenerateImportPasswords(actor: Actor, id: string, via: ImportChannel = 'web'): Promise<Credential[]> {
  assertAdmin(actor);
  const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, id) });
  if (!job || job.status !== 'committed') throw notFound('Saqlangan import topilmadi');
  const ids = ((job.result as { createdUserIds?: string[] } | null)?.createdUserIds ?? []).slice(0, 5000);
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: users.id, fullName: users.fullName, login: users.login, role: users.role })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.mustChangePassword, true), eq(users.isActive, true)));
  const fresh: Credential[] = [];
  const common = await getStudentPasswordHash();
  await db.transaction(async (tx) => {
    for (const u of rows) {
      const password = u.role === 'student' && common !== null ? null : temporaryPassword();
      const passwordHash = password === null ? (common as string) : await hashPassword(password);
      await tx.update(users).set({ passwordHash, tempPasswordExpiresAt: tempPasswordExpiry(), updatedAt: new Date() }).where(eq(users.id, u.id));
      fresh.push({ userId: u.id, fullName: u.fullName, role: u.role as Credential['role'], login: u.login, password, className: null });
    }
    await audit(tx, actor.id, 'import.passwords_regenerated', 'import', id, { accounts: fresh.length });
  });
  const expiresAt = Date.now() + CREDENTIALS_TTL_MS;
  credentialStore.set(id, { ownerId: actor.id, expiresAt, rows: fresh });
  await setJob(id, { slipsVia: via, slipsExpireAt: new Date(expiresAt) });
  return fresh;
}

/** Housekeeping: unconfirmed previews expire after 24 h; work interrupted by a restart is marked failed. */
export async function expireImports(now = new Date()) {
  await db
    .update(importJobs)
    .set({ status: 'expired', rows: null, updatedAt: now })
    .where(and(eq(importJobs.status, 'ready'), lt(importJobs.updatedAt, new Date(now.getTime() - READY_TTL_MS))));
  const stale = await db
    .select({ id: importJobs.id })
    .from(importJobs)
    .where(and(inArray(importJobs.status, ['processing', 'committing']), lt(importJobs.updatedAt, new Date(now.getTime() - 30 * 60_000))));
  for (const s of stale) if (!running.has(s.id)) await setJob(s.id, { status: 'failed', error: 'Qayta ishlash tugallanmadi (server qayta ishga tushgan bo‘lishi mumkin). Faylni qayta yuboring.' });
  pruneCredentials();
}

// ---------------- Downloads ----------------

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

type IssueRow = { row: number; column?: string; message: string; level: string; sheet?: string; className?: string; group?: string; subject?: string; suggestion?: string };
const REPORT_COLUMNS = ['Fayl', 'Varaq', 'Qator', 'Sinf', 'Guruh', 'Fan', 'Ustun', 'Daraja', 'Xato', 'Tavsiya'] as const;
const issueCells = (fileName: string, i: IssueRow) => [
  fileName,
  i.sheet ?? '',
  i.row,
  i.className ?? '',
  i.group ?? '',
  i.subject ?? '',
  i.column ?? '',
  i.level === 'error' ? 'Xato' : 'Ogohlantirish',
  i.message,
  i.suggestion ?? '',
];

/** Problems of a job as CSV (Excel-friendly: BOM + ";" delimiter), one line per problem. */
export async function importIssuesCsv(actor: Actor, id: string): Promise<string> {
  const job = await getImport(actor, id);
  const issues = (job.report as { issues?: IssueRow[] } | null)?.issues ?? [];
  const lines = [REPORT_COLUMNS.join(';'), ...issues.map((i) => issueCells(job.fileName, i).map(csvCell).join(';'))];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * The same report as an Excel file: file, sheet, row, class, group, subject, column, level, the
 * problem and a suggested fix — errors first, then warnings, in file order.
 */
export async function importIssuesXlsx(actor: Actor, id: string): Promise<Buffer> {
  const job = await getImport(actor, id);
  const issues = [...((job.report as { issues?: IssueRow[] } | null)?.issues ?? [])].sort(
    (a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1) || (a.sheet ?? '').localeCompare(b.sheet ?? '') || a.row - b.row,
  );
  const header = REPORT_COLUMNS.map((c) => ({ value: c, fontWeight: 'bold' as const, backgroundColor: '#E8EEF9' }));
  const rows = issues.map((i) =>
    issueCells(job.fileName, i).map((v, k) => (k === 2 ? { value: Number(v), type: Number } : { value: String(v), ...(k === 7 && i.level === 'error' ? { color: '#B42318' } : {}) })),
  );
  const empty = [[{ value: 'Muammo topilmadi.' }]];
  return writeXlsxFile(
    [{ data: [header, ...(rows.length ? rows : empty)], sheet: 'Xatolar', columns: [24, 14, 7, 8, 10, 16, 14, 14, 60, 50].map((width) => ({ width })), stickyRowsCount: 1 }],
    {},
  ).toBuffer();
}

/** What a login slip says instead of a password when the student got the school's common first password. */
export const COMMON_PASSWORD_LABEL = 'maktabning umumiy boshlang‘ich paroli';

export function credentialsCsv(rows: Credential[]): string {
  const role = { student: 'O‘quvchi', teacher: 'O‘qituvchi', parent: 'Ota-ona' } as const;
  const lines = [
    ['F.I.Sh.', 'Rol', 'Sinf', 'Login', 'Vaqtinchalik parol'].join(';'),
    ...rows.map((r) => [r.fullName, role[r.role], r.className ?? '', r.login, r.password ?? COMMON_PASSWORD_LABEL].map(csvCell).join(';')),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Empty XLSX template with the recognised headers and an instruction sheet. */
export async function templateXlsx(kind: ImportKind): Promise<Buffer> {
  const cols = TEMPLATE_COLUMNS[kind];
  const header = cols.map((c) => ({ value: c.title, fontWeight: 'bold' as const, backgroundColor: '#E8EEF9' }));
  const guide = [
    [
      { value: 'Ustun', fontWeight: 'bold' as const },
      { value: 'Majburiy', fontWeight: 'bold' as const },
      { value: 'Izoh', fontWeight: 'bold' as const },
    ],
    ...cols.map((c) => [{ value: c.title }, { value: c.required ? 'ha' : 'yo‘q' }, { value: c.hint }]),
    [],
    [{ value: 'Birinchi varaqqa ma’lumotlarni kiriting (sarlavha qatorini o‘zgartirmang).' }],
    [{ value: 'Faylni 28-Global maktab saytidagi «Import» bo‘limiga yoki ma’muriyat Telegram botiga yuboring.' }],
  ];
  return writeXlsxFile(
    [
      { data: [header], sheet: KIND_LABEL[kind].slice(0, 31), columns: cols.map((c) => ({ width: Math.max(14, c.title.length + 6) })), stickyRowsCount: 1 },
      { data: guide, sheet: 'Yo‘riqnoma', columns: [{ width: 22 }, { width: 10 }, { width: 70 }] },
    ],
    {},
  ).toBuffer();
}
