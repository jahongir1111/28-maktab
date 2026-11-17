/**
 * The school library: books, textbooks, guides and files (PDF or image), or an outside https link.
 *
 * Who sees an item (`audience`): everyone; students (and their parents); teachers only; or one class
 * (its students and their parents). Administrators and teachers see every item. Administrators and
 * teachers add items; a teacher changes and deletes only their own, an administrator any. A class item
 * can be added by a teacher only for a class they teach. The file is served only after the same check
 * (file-access.ts and GET /api/library/:id/file). Only a class item notifies anyone (that class's
 * students) — a school-wide item would message everybody at once.
 */
import { and, asc, count, desc, eq, ilike, inArray, or, type SQL, sql } from 'drizzle-orm';
import { db, type Tx } from '../db/index.js';
import { classes, files, libraryItems, studentProfiles, subjects, users, type LibraryKind } from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { ACCEPT, type UploadInput } from '../lib/storage.js';
import { tidyText } from '../lib/text.js';
import { type Actor, teacherTeachesClass } from './access.js';
import { childrenOf } from './linking.js';
import { audit } from './audit.js';
import { deleteFileRows, publicFile, removeFromDisk, withStoredFiles } from './filestore.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

export type LibraryAudience = 'all' | 'students' | 'teachers' | 'class';
export const LIBRARY_KIND_UZ: Record<LibraryKind, string> = { book: 'Kitob', textbook: 'Darslik', guide: 'Qo‘llanma', file: 'Fayl' };
export const LIBRARY_AUDIENCE_UZ: Record<LibraryAudience, string> = { all: 'Hamma', students: 'O‘quvchilar va ota-onalar', teachers: 'Faqat o‘qituvchilar', class: 'Bitta sinf' };

export type LibraryInput = {
  title: string;
  author?: string | null;
  description?: string | null;
  kind: LibraryKind;
  subjectId?: string | null;
  gradeLevel?: number | null;
  audience: LibraryAudience;
  classId?: string | null;
  url?: string | null;
};

const isStaff = (a: Actor) => a.role === 'admin' || a.role === 'teacher';

/** Classes whose items a student or parent may see (own class / children's classes). */
async function viewerClassIds(actor: Actor): Promise<string[]> {
  if (actor.role === 'student') {
    const p = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, actor.id), columns: { classId: true } });
    return p?.classId ? [p.classId] : [];
  }
  if (actor.role === 'parent') return (await childrenOf(actor.id)).flatMap((c) => (c.classId ? [c.classId] : []));
  return [];
}

/** SQL condition for the items this actor may see (undefined: all). */
async function visibleTo(actor: Actor): Promise<SQL | undefined> {
  if (isStaff(actor)) return undefined;
  const classIds = await viewerClassIds(actor);
  const open = inArray(libraryItems.audience, ['all', 'students']);
  return classIds.length ? or(open, and(eq(libraryItems.audience, 'class'), inArray(libraryItems.classId, classIds))) : open;
}

/** An outside link must be https and a real address (no javascript:, data: or local files). */
function cleanUrl(raw: string | null | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw badRequest('Havola noto‘g‘ri — https:// bilan boshlanadigan to‘liq manzil yozing');
  }
  if (u.protocol !== 'https:') throw badRequest('Faqat https:// havolalar qabul qilinadi');
  if (v.length > 500) throw badRequest('Havola juda uzun');
  return u.toString();
}

async function checkInput(actor: Actor, input: LibraryInput) {
  const title = tidyText(input.title ?? '').trim();
  if (title.length < 2 || title.length > 200) throw badRequest('Nomi 2–200 belgi bo‘lsin');
  if (input.gradeLevel != null && !(Number.isInteger(input.gradeLevel) && input.gradeLevel >= 1 && input.gradeLevel <= 11)) throw badRequest('Sinf darajasi 1–11');
  if (input.audience === 'class') {
    if (!input.classId) throw badRequest('Qaysi sinf uchun ekanini tanlang');
    const cls = await db.query.classes.findFirst({ where: eq(classes.id, input.classId), columns: { id: true } });
    if (!cls) throw notFound('Sinf topilmadi');
    if (actor.role === 'teacher' && !(await teacherTeachesClass(actor.id, input.classId))) throw forbidden('Faqat o‘zingiz dars beradigan sinf uchun qo‘sha olasiz');
  }
  if (input.subjectId) {
    const s = await db.query.subjects.findFirst({ where: eq(subjects.id, input.subjectId), columns: { id: true } });
    if (!s) throw notFound('Fan topilmadi');
  }
  return {
    title,
    author:
      tidyText(input.author ?? '')
        .trim()
        .slice(0, 160) || null,
    description:
      tidyText(input.description ?? '')
        .trim()
        .slice(0, 2000) || null,
    kind: input.kind,
    subjectId: input.subjectId || null,
    gradeLevel: input.gradeLevel ?? null,
    audience: input.audience,
    classId: input.audience === 'class' ? input.classId! : null,
    url: cleanUrl(input.url),
  };
}

const itemColumns = {
  id: libraryItems.id,
  title: libraryItems.title,
  author: libraryItems.author,
  description: libraryItems.description,
  kind: libraryItems.kind,
  subjectId: libraryItems.subjectId,
  subjectName: subjects.name,
  gradeLevel: libraryItems.gradeLevel,
  audience: libraryItems.audience,
  classId: libraryItems.classId,
  className: classes.name,
  url: libraryItems.url,
  downloads: libraryItems.downloads,
  createdBy: libraryItems.createdBy,
  createdByName: users.fullName,
  createdAt: libraryItems.createdAt,
  fileId: files.id,
  fileName: files.originalName,
  fileMime: files.mime,
  fileSize: files.sizeBytes,
  filePages: files.pageCount,
  fileCreatedAt: files.createdAt,
};

function present(actor: Actor, r: ItemRow) {
  const { fileId, fileName, fileMime, fileSize, filePages, fileCreatedAt, ...rest } = r;
  return {
    ...rest,
    file:
      fileId && fileName && fileMime && fileSize !== null && fileCreatedAt
        ? publicFile({ id: fileId, originalName: fileName, mime: fileMime, sizeBytes: fileSize, pageCount: filePages, createdAt: fileCreatedAt })
        : null,
    canEdit: actor.role === 'admin' || (actor.role === 'teacher' && rest.createdBy === actor.id),
  };
}

type ItemRow = Awaited<ReturnType<typeof baseQuery>>[number];

function baseQuery() {
  return db
    .select(itemColumns)
    .from(libraryItems)
    .leftJoin(subjects, eq(subjects.id, libraryItems.subjectId))
    .leftJoin(classes, eq(classes.id, libraryItems.classId))
    .leftJoin(users, eq(users.id, libraryItems.createdBy))
    .leftJoin(files, eq(files.id, libraryItems.fileId));
}

export async function listLibrary(actor: Actor, opts: { q?: string; subjectId?: string; kind?: LibraryKind; gradeLevel?: number; limit: number; offset: number }) {
  const conds: SQL[] = [];
  const vis = await visibleTo(actor);
  if (vis) conds.push(vis);
  if (opts.subjectId) conds.push(eq(libraryItems.subjectId, opts.subjectId));
  if (opts.kind) conds.push(eq(libraryItems.kind, opts.kind));
  if (opts.gradeLevel) conds.push(eq(libraryItems.gradeLevel, opts.gradeLevel));
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim().replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const c = or(ilike(libraryItems.title, like), ilike(libraryItems.author, like), ilike(libraryItems.description, like));
    if (c) conds.push(c);
  }
  const where = conds.length ? and(...conds) : undefined;
  const [rows, totals] = await Promise.all([
    baseQuery().where(where).orderBy(desc(libraryItems.createdAt)).limit(opts.limit).offset(opts.offset),
    db.select({ n: count() }).from(libraryItems).where(where),
  ]);
  return { items: rows.map((r) => present(actor, r)), total: totals[0]?.n ?? 0 };
}

/** Subjects that have items this actor may see (for the filter). */
export async function librarySubjects(actor: Actor) {
  const vis = await visibleTo(actor);
  return db.selectDistinct({ id: subjects.id, name: subjects.name }).from(libraryItems).innerJoin(subjects, eq(subjects.id, libraryItems.subjectId)).where(vis).orderBy(asc(subjects.name));
}

export async function getLibraryItem(actor: Actor, id: string) {
  const vis = await visibleTo(actor);
  const [row] = await baseQuery()
    .where(vis ? and(eq(libraryItems.id, id), vis) : eq(libraryItems.id, id))
    .limit(1);
  // Not visible and missing look the same: the item's existence is not revealed.
  if (!row) throw notFound('Kitob yoki fayl topilmadi');
  return present(actor, row);
}

/** May this actor read the library file? (file-access.ts). */
export async function canReadLibraryFile(actor: Actor, fileId: string): Promise<boolean | null> {
  const item = await db.query.libraryItems.findFirst({ where: eq(libraryItems.fileId, fileId), columns: { id: true } });
  if (!item) return null;
  try {
    await getLibraryItem(actor, item.id);
    return true;
  } catch {
    return false;
  }
}

/** Counts a download (called when the file of a visible item is served). */
export async function countLibraryDownload(id: string) {
  await db
    .update(libraryItems)
    .set({ downloads: sql`${libraryItems.downloads} + 1` })
    .where(eq(libraryItems.id, id));
}

export async function createLibraryItem(actor: Actor, input: LibraryInput, upload?: UploadInput | null) {
  if (!isStaff(actor)) throw forbidden();
  const values = await checkInput(actor, input);
  if (!upload && !values.url) throw badRequest('Fayl yuklang yoki https:// havola yozing');

  const recipients =
    values.audience === 'class'
      ? (
          await db
            .select({ id: users.id })
            .from(studentProfiles)
            .innerJoin(users, eq(users.id, studentProfiles.userId))
            .where(and(eq(studentProfiles.classId, values.classId!), eq(users.isActive, true)))
        ).map((r) => r.id)
      : [];

  const save = async (tx: Tx, fileId: string | null) => {
    const [row] = await tx
      .insert(libraryItems)
      .values({ ...values, fileId, createdBy: actor.id })
      .returning();
    const ids = await createNotifications(
      tx,
      recipients.map((uid) => ({
        userId: uid,
        kind: 'library.new',
        title: 'Kutubxonada yangi material',
        body: `${LIBRARY_KIND_UZ[values.kind]}: «${values.title}»`,
        dedupeKey: `lib:${row!.id}:${uid}`,
      })),
    );
    await audit(tx, actor.id, 'library.create', 'library_item', row!.id, { title: values.title, audience: values.audience, file: Boolean(fileId) });
    return { id: row!.id, ids };
  };

  const { id, ids } = upload ? await withStoredFiles(actor.id, 'library', [upload], ACCEPT.pdfOrImage, (tx, [file]) => save(tx, file!.id)) : await db.transaction((tx) => save(tx, null));
  dispatchNotifications(ids);
  return getLibraryItem(actor, id);
}

async function editable(actor: Actor, id: string) {
  const item = await db.query.libraryItems.findFirst({ where: eq(libraryItems.id, id) });
  if (!item) throw notFound('Kitob yoki fayl topilmadi');
  if (!(actor.role === 'admin' || (actor.role === 'teacher' && item.createdBy === actor.id))) throw forbidden('Faqat o‘zingiz qo‘shgan materialni o‘zgartira olasiz');
  return item;
}

export async function updateLibraryItem(actor: Actor, id: string, patch: Partial<LibraryInput>) {
  const item = await editable(actor, id);
  const merged: LibraryInput = {
    title: patch.title ?? item.title,
    author: patch.author !== undefined ? patch.author : item.author,
    description: patch.description !== undefined ? patch.description : item.description,
    kind: patch.kind ?? item.kind,
    subjectId: patch.subjectId !== undefined ? patch.subjectId : item.subjectId,
    gradeLevel: patch.gradeLevel !== undefined ? patch.gradeLevel : item.gradeLevel,
    audience: (patch.audience ?? item.audience) as LibraryAudience,
    classId: patch.classId !== undefined ? patch.classId : item.classId,
    url: patch.url !== undefined ? patch.url : item.url,
  };
  const values = await checkInput(actor, merged);
  if (!item.fileId && !values.url) throw badRequest('Faylsiz materialda https:// havola bo‘lishi kerak');
  await db.transaction(async (tx) => {
    await tx
      .update(libraryItems)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(libraryItems.id, id));
    await audit(tx, actor.id, 'library.update', 'library_item', id, { fields: Object.keys(patch) });
  });
  return getLibraryItem(actor, id);
}

export async function deleteLibraryItem(actor: Actor, id: string) {
  const item = await editable(actor, id);
  const keys = await db.transaction(async (tx) => {
    await tx.delete(libraryItems).where(eq(libraryItems.id, id));
    const keys = item.fileId ? await deleteFileRows(tx, [item.fileId]) : [];
    await audit(tx, actor.id, 'library.delete', 'library_item', id, { title: item.title });
    return keys;
  });
  await removeFromDisk(keys);
}

/** Totals for dashboards. */
export async function libraryCount(actor: Actor): Promise<number> {
  const vis = await visibleTo(actor);
  const [r] = await db.select({ n: count() }).from(libraryItems).where(vis);
  return r?.n ?? 0;
}
