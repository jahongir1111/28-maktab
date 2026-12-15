/**
 * «Eng katta administrator bilan aloqa» / Global Support Center: anyone of a school (director, teacher, student,
 * parent) writes to the platform owner and follows the answer; the owner answers every school from one place.
 *
 * Privacy: a ticket belongs to its writer's school (row level security) and the API returns it only to its writer —
 * not to the school's director, not to anyone else; the owner reads all of them in platform mode. The owner's
 * internal notes (`internal`) are never returned to the writer. The owner's actions are audited as platform events
 * (not in the school's log, which would tell the director who wrote). The AI only drafts and analyses: nothing it
 * writes is sent — the owner reads, edits and sends it himself.
 */
import { and, desc, eq, gt, gte, ilike, inArray, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { asPlatform, db, type Tx } from '../db/index.js';
import { errorEvents, files, schools, supportMessages, supportTickets, users } from '../db/schema.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { ACCEPT, type UploadInput } from '../lib/storage.js';
import { auditFor } from './audit.js';
import { publishToUsers } from './events.js';
import { publicFile, withStoredFiles } from './filestore.js';
import { createNotifications, dispatchNotifications } from './notifications.js';
import { alertPlatformOwners } from './platform-alerts.js';
import { freeAiText, SYSTEM, scrub } from './platform-assistant.js';

export const SUPPORT_KINDS = {
  tech_error: 'Texnik xato',
  site_down: 'Sayt ishlamayapti',
  mobile: 'Mobil ilova muammosi',
  ai: 'AI muammosi',
  login: 'Login yoki parol muammosi',
  timetable: 'Dars jadvali muammosi',
  students: 'O‘quvchilar bilan bog‘liq muammo',
  teachers: 'O‘qituvchilar bilan bog‘liq muammo',
  feature: 'Taklif va yangi funksiya',
  language: 'Til qo‘shish bo‘yicha taklif',
  other: 'Boshqa masalalar',
  message: 'Oddiy xabar',
} as const;
export type SupportKind = keyof typeof SUPPORT_KINDS;
export const SUPPORT_STATUSES = ['new', 'in_review', 'answered', 'waiting_user', 'resolved', 'closed'] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export const SUPPORT_PRIORITIES = ['normal', 'medium', 'important', 'urgent'] as const;
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number];
const STATUS_UZ: Record<SupportStatus, string> = {
  new: 'Yangi',
  in_review: 'Ko‘rib chiqilmoqda',
  answered: 'Javob berildi',
  waiting_user: 'Sizning javobingiz kutilmoqda',
  resolved: 'Hal qilindi',
  closed: 'Yopildi',
};
export const SUPPORT_FILE_TYPES = ACCEPT.lessonMaterial;
const ROLE_UZ: Record<string, string> = { admin: 'Direktor', teacher: 'O‘qituvchi', student: 'O‘quvchi', parent: 'Ota-ona' };

type Writer = { id: string; role: string; fullName: string };
type Owner = { id: string };

const clean = (s: string, max: number) => s.replace(/\r\n?/g, '\n').trim().slice(0, max);
const short = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The platform owners (super_admin accounts) — whose pages get the live «support» event. */
async function ownerIds(): Promise<string[]> {
  const rows = await asPlatform(() =>
    db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'super_admin'), eq(users.isActive, true))),
  );
  return rows.map((r) => r.id);
}

async function tellOwners(ticketId: string) {
  await publishToUsers(await ownerIds(), 'support', { t: ticketId });
}

const messageColumns = {
  id: supportMessages.id,
  fromOwner: supportMessages.fromOwner,
  internal: supportMessages.internal,
  body: supportMessages.body,
  createdAt: supportMessages.createdAt,
  clientId: supportMessages.clientId,
  fileId: files.id,
  fileName: files.originalName,
  fileMime: files.mime,
  fileSize: files.sizeBytes,
  fileCreatedAt: files.createdAt,
};
type MessageRow = {
  id: string;
  fromOwner: boolean;
  internal: boolean;
  body: string;
  createdAt: Date;
  clientId: string | null;
  fileId: string | null;
  fileName: string | null;
  fileMime: string | null;
  fileSize: number | null;
  fileCreatedAt: Date | null;
};
const outMessage = (m: MessageRow, forOwner: boolean) => ({
  id: m.id,
  fromOwner: m.fromOwner,
  ...(forOwner ? { internal: m.internal } : {}),
  body: m.body,
  createdAt: m.createdAt,
  clientId: m.clientId,
  file: m.fileId
    ? publicFile({
        id: m.fileId,
        originalName: m.fileName ?? 'fayl',
        mime: m.fileMime ?? 'application/octet-stream',
        sizeBytes: m.fileSize ?? 0,
        pageCount: null,
        createdAt: m.fileCreatedAt ?? m.createdAt,
      })
    : null,
});

/*
 * Unread counts. The outer row is named in full (`support_tickets.…`): drizzle writes a column of a one-table query
 * without its table, and inside this subquery a bare "id" would be the message's own id.
 */
/** Unread for the writer: the owner's (non-internal) messages after the writer last read the ticket. */
const userUnreadSql = sql<number>`(select count(*)::int from support_messages m where m.ticket_id = support_tickets.id and m.from_owner and not m.internal and m.created_at > coalesce(support_tickets.user_read_at, 'epoch'::timestamptz))`;
/** Unread for the owner: the writer's messages after the owner last read the ticket. */
const ownerUnreadSql = sql<number>`(select count(*)::int from support_messages m where m.ticket_id = support_tickets.id and not m.from_owner and m.created_at > coalesce(support_tickets.owner_read_at, 'epoch'::timestamptz))`;

const ticketColumns = {
  id: supportTickets.id,
  number: supportTickets.number,
  kind: supportTickets.kind,
  subject: supportTickets.subject,
  status: supportTickets.status,
  priority: supportTickets.priority,
  role: supportTickets.role,
  onBehalfOfSchool: supportTickets.onBehalfOfSchool,
  createdAt: supportTickets.createdAt,
  lastMessageAt: supportTickets.lastMessageAt,
  lastOwnerReplyAt: supportTickets.lastOwnerReplyAt,
  userReadAt: supportTickets.userReadAt,
  ownerReadAt: supportTickets.ownerReadAt,
  resolvedAt: supportTickets.resolvedAt,
  closedAt: supportTickets.closedAt,
};

// ============================================================ the writer's side (school context)

export type NewTicket = { kind: SupportKind; subject: string; body: string; clientId?: string | null; onBehalfOfSchool?: boolean };

/** Opens a ticket with its first message. A retried send (same `clientId`) returns the ticket already made. */
export async function createTicket(me: Writer, input: NewTicket) {
  const subject = clean(input.subject, 160);
  const body = clean(input.body, 4000);
  if (!(input.kind in SUPPORT_KINDS)) throw badRequest('Murojaat turini tanlang', 'kind');
  if (subject.length < 3) throw badRequest('Mavzuni yozing (kamida 3 harf)', 'subject');
  if (body.length < 2) throw badRequest('Muammoni yoki savolingizni yozing', 'body');
  if (input.onBehalfOfSchool && me.role !== 'admin') throw badRequest('Maktab nomidan faqat direktor yozadi', 'on_behalf');
  const clientId = input.clientId?.slice(0, 64) || null;
  const out = await db.transaction(async (tx) => {
    if (clientId) {
      const [had] = await tx
        .select({ id: supportTickets.id, number: supportTickets.number })
        .from(supportTickets)
        .where(and(eq(supportTickets.userId, me.id), eq(supportTickets.clientId, clientId)));
      if (had) return { ...had, created: false };
    }
    const [t] = await tx
      .insert(supportTickets)
      .values({ userId: me.id, role: me.role, kind: input.kind, subject, onBehalfOfSchool: Boolean(input.onBehalfOfSchool), clientId, userReadAt: new Date() })
      .returning({ id: supportTickets.id, number: supportTickets.number });
    if (!t) throw new AppError(500, 'support_failed', 'Murojaat saqlanmadi');
    await tx.insert(supportMessages).values({ ticketId: t.id, authorId: me.id, fromOwner: false, body, clientId });
    return { ...t, created: true };
  });
  if (out.created) {
    await alertPlatformOwners({
      kind: 'support.new',
      title: `Yangi murojaat #${out.number}: ${short(subject, 80)}`,
      body: `${ROLE_UZ[me.role] ?? me.role} — ${SUPPORT_KINDS[input.kind]}. ${short(body, 300)}`,
      key: `support:new:${out.id}`,
      link: `/app/support-center?t=${out.id}`,
    });
    await tellOwners(out.id);
  }
  return getMyTicket(me, out.id);
}

/** The writer's own tickets, newest activity first, with the number of the owner's answers not read yet. */
export async function listMyTickets(me: Writer) {
  const rows = await db
    .select({ ...ticketColumns, unread: userUnreadSql })
    .from(supportTickets)
    .where(eq(supportTickets.userId, me.id))
    .orderBy(desc(supportTickets.lastMessageAt))
    .limit(200);
  return rows.map(({ ownerReadAt: _o, ...t }) => t);
}

async function myTicketRow(me: Writer, id: string) {
  const [t] = await db
    .select({ ...ticketColumns, schoolId: supportTickets.schoolId })
    .from(supportTickets)
    .where(and(eq(supportTickets.id, id), eq(supportTickets.userId, me.id)));
  if (!t) throw notFound('Murojaat topilmadi');
  return t;
}

/** One of the writer's tickets and its conversation — without the owner's internal notes. */
export async function getMyTicket(me: Writer, id: string) {
  const t = await myTicketRow(me, id);
  const msgs = await db
    .select(messageColumns)
    .from(supportMessages)
    .leftJoin(files, eq(files.id, supportMessages.fileId))
    .where(and(eq(supportMessages.ticketId, id), eq(supportMessages.internal, false)))
    .orderBy(supportMessages.createdAt, supportMessages.id);
  const { schoolId: _s, ...ticket } = t;
  return { ticket, messages: msgs.map((m) => outMessage(m, false)) };
}

/** The writer answers. A closed ticket takes no more messages (a new one is opened instead). */
export async function addMyMessage(me: Writer, id: string, input: { body?: string; clientId?: string | null }, upload?: UploadInput) {
  const t = await myTicketRow(me, id);
  if (t.status === 'closed') throw conflict('Bu murojaat yopilgan. Yangi murojaat yozing.', 'ticket_closed');
  const body = clean(input.body ?? '', 4000);
  if (!body && !upload) throw badRequest('Xabarni yozing', 'body');
  const clientId = input.clientId?.slice(0, 64) || null;
  const now = new Date();
  // An answer after «Javob berildi», «Javobingiz kutilmoqda» or «Hal qilindi» goes back to the owner's queue.
  const reopen = t.status === 'answered' || t.status === 'waiting_user' || t.status === 'resolved';
  const write = async (tx: Tx, fileId: string | null) => {
    if (clientId) {
      const [had] = await tx
        .select({ id: supportMessages.id })
        .from(supportMessages)
        .where(and(eq(supportMessages.ticketId, id), eq(supportMessages.clientId, clientId)));
      if (had) return false;
    }
    await tx.insert(supportMessages).values({ ticketId: id, authorId: me.id, fromOwner: false, body, fileId, clientId });
    await tx
      .update(supportTickets)
      .set({ lastMessageAt: now, updatedAt: now, userReadAt: now, ...(reopen ? { status: 'in_review', resolvedAt: null } : {}) })
      .where(eq(supportTickets.id, id));
    return true;
  };
  const added = upload ? await withStoredFiles(me.id, 'support', [upload], SUPPORT_FILE_TYPES, (tx, [f]) => write(tx, f?.id ?? null)) : await db.transaction((tx) => write(tx, null));
  if (added) {
    await alertPlatformOwners({
      kind: 'support.message',
      title: `Murojaat #${t.number}: yangi xabar`,
      body: `${ROLE_UZ[me.role] ?? me.role}: ${short(body || 'fayl biriktirdi', 300)}`,
      // One alert per ticket per 10 minutes: a conversation in full swing does not ring the owner's phone each time.
      key: `support:msg:${id}:${Math.floor(Date.now() / 600_000)}`,
      link: `/app/support-center?t=${id}`,
    });
    await tellOwners(id);
  }
  return getMyTicket(me, id);
}

/** The writer has read the conversation (the owner's page then shows «o‘qildi»). */
export async function markMyRead(me: Writer, id: string) {
  await myTicketRow(me, id);
  await db
    .update(supportTickets)
    .set({ userReadAt: new Date() })
    .where(and(eq(supportTickets.id, id), eq(supportTickets.userId, me.id)));
  await tellOwners(id);
  return { ok: true };
}

/** For the menu badge: the owner's answers the writer has not read. */
export async function myUnread(me: Writer) {
  const [r] = await db
    .select({ n: sql<number>`coalesce(sum(${userUnreadSql}), 0)::int` })
    .from(supportTickets)
    .where(eq(supportTickets.userId, me.id));
  return { unread: r?.n ?? 0 };
}

// ============================================================ the owner's side (platform mode)

export type OwnerFilter = {
  status?: SupportStatus | 'open' | 'all';
  priority?: SupportPriority;
  kind?: SupportKind;
  schoolId?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const escapeLike = (s: string) => s.replace(/[%_\\]/g, (c) => `\\${c}`);

/** Every school's tickets for the Support Center: filters, search, counts per status for the tabs. */
export async function ownerListTickets(filter: OwnerFilter) {
  return asPlatform(async () => {
    const where: SQL[] = [];
    if (filter.status === 'open') where.push(inArray(supportTickets.status, ['new', 'in_review', 'waiting_user', 'answered']));
    else if (filter.status && filter.status !== 'all') where.push(eq(supportTickets.status, filter.status));
    if (filter.priority) where.push(eq(supportTickets.priority, filter.priority));
    if (filter.kind) where.push(eq(supportTickets.kind, filter.kind));
    if (filter.schoolId) where.push(eq(supportTickets.schoolId, filter.schoolId));
    if (filter.from) where.push(gte(supportTickets.createdAt, new Date(`${filter.from}T00:00:00+05:00`)));
    if (filter.to) where.push(lte(supportTickets.createdAt, new Date(`${filter.to}T23:59:59.999+05:00`)));
    const q = filter.q?.trim();
    if (q) {
      const num = /^#?(\d{1,9})$/.exec(q);
      if (num) where.push(eq(supportTickets.number, Number(num[1])));
      else if (UUID.test(q)) where.push(or(eq(supportTickets.userId, q), eq(supportTickets.id, q)) as SQL);
      else {
        const like = `%${escapeLike(q)}%`;
        where.push(or(ilike(users.fullName, like), ilike(schools.name, like), ilike(supportTickets.subject, like)) as SQL);
      }
    }
    const rows = await db
      .select({
        ...ticketColumns,
        unread: ownerUnreadSql,
        userId: supportTickets.userId,
        userName: users.fullName,
        schoolId: supportTickets.schoolId,
        schoolName: schools.name,
        schoolCode: schools.code,
      })
      .from(supportTickets)
      .innerJoin(users, eq(users.id, supportTickets.userId))
      .innerJoin(schools, eq(schools.id, supportTickets.schoolId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(
        // Unanswered and urgent first, then the newest activity.
        sql`case when ${supportTickets.status} in ('new', 'in_review') then 0 when ${supportTickets.status} = 'waiting_user' then 1 when ${supportTickets.status} = 'answered' then 2 else 3 end`,
        sql`case ${supportTickets.priority} when 'urgent' then 0 when 'important' then 1 when 'medium' then 2 else 3 end`,
        desc(supportTickets.lastMessageAt),
      )
      .limit(Math.min(filter.limit ?? 50, 200))
      .offset(filter.offset ?? 0);
    const counts = await db.select({ status: supportTickets.status, n: sql<number>`count(*)::int` }).from(supportTickets).groupBy(supportTickets.status);
    const byStatus = Object.fromEntries(SUPPORT_STATUSES.map((s) => [s, counts.find((c) => c.status === s)?.n ?? 0])) as Record<SupportStatus, number>;
    const schoolsList = await db.selectDistinct({ id: schools.id, name: schools.name }).from(supportTickets).innerJoin(schools, eq(schools.id, supportTickets.schoolId)).orderBy(schools.name);
    return { items: rows, counts: byStatus, schools: schoolsList };
  });
}

async function ownerTicketRow(id: string) {
  const [t] = await db
    .select({
      ...ticketColumns,
      schoolId: supportTickets.schoolId,
      userId: supportTickets.userId,
      userName: users.fullName,
      userActive: users.isActive,
      schoolName: schools.name,
      schoolCode: schools.code,
    })
    .from(supportTickets)
    .innerJoin(users, eq(users.id, supportTickets.userId))
    .innerJoin(schools, eq(schools.id, supportTickets.schoolId))
    .where(eq(supportTickets.id, id));
  if (!t) throw notFound('Murojaat topilmadi');
  return t;
}

/** A ticket with the whole conversation, the owner's internal notes included, and who wrote it. */
export async function ownerGetTicket(id: string) {
  return asPlatform(async () => {
    const t = await ownerTicketRow(id);
    const msgs = await db
      .select(messageColumns)
      .from(supportMessages)
      .leftJoin(files, eq(files.id, supportMessages.fileId))
      .where(eq(supportMessages.ticketId, id))
      .orderBy(supportMessages.createdAt, supportMessages.id);
    const earlier = await db
      .select({ id: supportTickets.id, number: supportTickets.number, subject: supportTickets.subject, status: supportTickets.status, createdAt: supportTickets.createdAt })
      .from(supportTickets)
      .where(and(eq(supportTickets.userId, t.userId), ne(supportTickets.id, id)))
      .orderBy(desc(supportTickets.createdAt))
      .limit(5);
    return { ticket: t, messages: msgs.map((m) => outMessage(m, true)), earlier };
  });
}

/**
 * The owner answers (or, `internal`, writes a note only owners see). An answer sets «Javob berildi» unless another
 * status is given with it; the writer is notified (site, app, Telegram) — an internal note tells nobody.
 */
export async function ownerReply(owner: Owner, id: string, input: { body: string; internal?: boolean; clientId?: string | null; status?: SupportStatus }) {
  const body = clean(input.body, 4000);
  if (body.length < 1) throw badRequest('Javobni yozing', 'body');
  const internal = Boolean(input.internal);
  const clientId = input.clientId?.slice(0, 64) || null;
  const result = await asPlatform(async () => {
    const t = await ownerTicketRow(id);
    const now = new Date();
    const status: SupportStatus | null = internal ? (input.status ?? null) : (input.status ?? 'answered');
    const added = await db.transaction(async (tx) => {
      if (clientId) {
        const [had] = await tx
          .select({ id: supportMessages.id })
          .from(supportMessages)
          .where(and(eq(supportMessages.ticketId, id), eq(supportMessages.clientId, clientId)));
        if (had) return false;
      }
      await tx.insert(supportMessages).values({ schoolId: t.schoolId, ticketId: id, authorId: owner.id, fromOwner: true, internal, body, clientId });
      await tx
        .update(supportTickets)
        .set({
          updatedAt: now,
          ownerReadAt: now,
          ...(internal ? {} : { lastMessageAt: now, lastOwnerReplyAt: now }),
          ...(status ? statusFields(status, now) : {}),
        })
        .where(eq(supportTickets.id, id));
      await auditFor(tx, null, owner.id, internal ? 'support.note' : 'support.reply', 'support_ticket', id, { number: t.number, ...(status ? { status } : {}) });
      return true;
    });
    return { t, added, status };
  });
  if (result.added && !internal) {
    await notifyWriter(result.t.userId, id, `Administrator javob berdi (#${result.t.number})`, short(body, 300));
  }
  await tellOwners(id);
  if (!internal || result.status) await publishToUsers([result.t.userId], 'support', { t: id });
  return ownerGetTicket(id);
}

function statusFields(status: SupportStatus, now: Date) {
  return {
    status,
    resolvedAt: status === 'resolved' ? now : null,
    closedAt: status === 'closed' ? now : null,
  };
}

/** The writer is told on the site, in the app and in their Telegram bot (an ordinary notification). */
async function notifyWriter(userId: string, ticketId: string, title: string, body: string) {
  const ids = await asPlatform(() =>
    db.transaction((tx) => createNotifications(tx, [{ userId, kind: 'support.reply', title, body, link: `/app/support?t=${ticketId}`, dedupeKey: `support:${ticketId}:${Date.now()}` }])),
  );
  dispatchNotifications(ids);
}

/** Status and priority, set by the owner (audited; the writer sees the new status, and is told when it is solved). */
export async function ownerUpdateTicket(owner: Owner, id: string, input: { status?: SupportStatus; priority?: SupportPriority }) {
  if (!input.status && !input.priority) throw badRequest('O‘zgartiriladigan narsa yo‘q');
  const t = await asPlatform(async () => {
    const row = await ownerTicketRow(id);
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(supportTickets)
        .set({ updatedAt: now, ...(input.status ? statusFields(input.status, now) : {}), ...(input.priority ? { priority: input.priority } : {}) })
        .where(eq(supportTickets.id, id));
      if (input.status && input.status !== row.status) await auditFor(tx, null, owner.id, 'support.status', 'support_ticket', id, { number: row.number, from: row.status, to: input.status });
      if (input.priority && input.priority !== row.priority)
        await auditFor(tx, null, owner.id, 'support.priority', 'support_ticket', id, { number: row.number, from: row.priority, to: input.priority });
    });
    return row;
  });
  if (input.status && input.status !== t.status && (input.status === 'resolved' || input.status === 'closed' || input.status === 'waiting_user')) {
    await notifyWriter(t.userId, id, `Murojaat #${t.number}: ${STATUS_UZ[input.status]}`, t.subject);
  }
  await publishToUsers([t.userId], 'support', { t: id });
  await tellOwners(id);
  return ownerGetTicket(id);
}

/** The owner opened the ticket: read up to now; a new one becomes «Ko‘rib chiqilmoqda» (the writer sees it). */
export async function ownerMarkRead(owner: Owner, id: string) {
  const t = await asPlatform(async () => {
    const row = await ownerTicketRow(id);
    await db.transaction(async (tx) => {
      await tx
        .update(supportTickets)
        .set({ ownerReadAt: new Date(), ...(row.status === 'new' ? { status: 'in_review', updatedAt: new Date() } : {}) })
        .where(eq(supportTickets.id, id));
      if (row.status === 'new') await auditFor(tx, null, owner.id, 'support.status', 'support_ticket', id, { number: row.number, from: 'new', to: 'in_review', opened: true });
    });
    return row;
  });
  await publishToUsers([t.userId], 'support', { t: id });
  return { ok: true };
}

/** For the owner's menu badge: tickets waiting for the owner and unread messages. */
export async function ownerUnread() {
  return asPlatform(async () => {
    const [r] = await db
      .select({
        waiting: sql<number>`count(*) filter (where ${supportTickets.status} in ('new', 'in_review'))::int`,
        unread: sql<number>`coalesce(sum(${ownerUnreadSql}), 0)::int`,
      })
      .from(supportTickets)
      .where(isNull(supportTickets.closedAt));
    return { waiting: r?.waiting ?? 0, unread: r?.unread ?? 0 };
  });
}

// ============================================================ AI support assistant (drafts and analyses only)

const KIND_HINTS: [SupportKind, RegExp][] = [
  ['login', /parol|login|kira olma|kirolma|kirish|пароль|логин|войти|password|sign in/i],
  ['site_down', /sayt (ochilma|ishlama)|ochilmayapti|сайт не|site (is )?down|500|oq sahifa/i],
  ['mobile', /ilova|android|iphone|apk|telefon|приложени|app\b/i],
  ['ai', /\bai\b|ziyo|sun[’']?iy intellekt|ии|нейро/i],
  ['timetable', /jadval|dars vaqti|расписани|timetable|schedule/i],
  ['language', /\btil\b|tilni|язык|language|tarjima/i],
  ['feature', /taklif|qo[‘']?shsangiz|yangi funksiya|предлож|feature|bo[‘']?lsa yaxshi/i],
  ['students', /o[‘']?quvchi|ученик|student/i],
  ['teachers', /o[‘']?qituvchi|учител|teacher/i],
  ['tech_error', /xato|xatolik|error|ошибк|bug|ishlamayapti|не работает/i],
];

/** A ticket's words that are worth looking for in the error log and in other tickets. */
function keywords(text: string) {
  const stop = new Set(['bilan', 'uchun', 'qanday', 'nima', 'kerak', 'yordam', 'iltimos', 'salom', 'assalomu', 'alaykum', 'rahmat', 'mumkin', 'emas', 'qilib', 'bo‘ladi', 'bo‘lsa']);
  return [...new Set(text.toLowerCase().match(/[\p{L}\d’'‘]{5,}/gu) ?? [])].filter((w) => !stop.has(w)).slice(0, 12);
}

const jaccard = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  return both / (a.size + b.size - both);
};

/**
 * «AI tahlil»: what the ticket is about, its likely type and urgency, matching server errors, similar tickets
 * (a repeated problem) and a reply draft. Rules always answer; a free AI (if connected) writes the summary and the
 * draft from the ticket text with emails, phone numbers and the writer's name taken out. Nothing is sent.
 */
export async function analyzeTicket(owner: Owner, id: string) {
  const { ticket, messages } = await ownerGetTicket(id);
  const fromUser = messages.filter((m) => !m.fromOwner).map((m) => m.body);
  const text = `${ticket.subject}\n${fromUser.join('\n')}`;
  const words = keywords(text);
  const suggestedKind = KIND_HINTS.find(([, re]) => re.test(text))?.[0] ?? (ticket.kind as SupportKind);
  return asPlatform(async () => {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const errorRows = words.length
      ? await db
          .select({ id: errorEvents.id, source: errorEvents.source, message: errorEvents.message, path: errorEvents.path, count: errorEvents.count, lastAt: errorEvents.lastAt })
          .from(errorEvents)
          .where(
            and(
              isNull(errorEvents.resolvedAt),
              gt(errorEvents.lastAt, since),
              or(...words.flatMap((w) => [ilike(errorEvents.message, `%${escapeLike(w)}%`), ilike(errorEvents.path, `%${escapeLike(w)}%`)])),
            ),
          )
          .orderBy(desc(errorEvents.lastAt))
          .limit(5)
      : [];
    const recent = await db
      .select({ id: supportTickets.id, number: supportTickets.number, subject: supportTickets.subject, status: supportTickets.status, schoolName: schools.name })
      .from(supportTickets)
      .innerJoin(schools, eq(schools.id, supportTickets.schoolId))
      .where(and(ne(supportTickets.id, id), gt(supportTickets.createdAt, new Date(Date.now() - 90 * 86_400_000))))
      .orderBy(desc(supportTickets.createdAt))
      .limit(300);
    const mine = new Set(keywords(`${ticket.subject} ${fromUser[0] ?? ''}`));
    const similar = recent
      .map((r) => ({ ...r, score: jaccard(mine, new Set(keywords(r.subject))) }))
      .filter((r) => r.score >= 0.25)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ score, ...r }) => ({ ...r, score: Math.round(score * 100) }));
    const urgent = /ishlamayapti|ochilmayapti|kira olmayapman|hech kim|hamma|barcha|не работает|никто/i.test(text);
    const suggestedPriority: SupportPriority =
      urgent && (similar.length >= 2 || ticket.onBehalfOfSchool) ? 'urgent' : urgent || suggestedKind === 'login' || suggestedKind === 'site_down' ? 'important' : 'normal';
    const rulesSummary = `${ROLE_UZ[ticket.role] ?? ticket.role} (${ticket.schoolName}) — ${SUPPORT_KINDS[suggestedKind]}. ${short(fromUser[0] ?? ticket.subject, 200)}${
      errorRows.length ? ` Serverda shunga o‘xshash ${errorRows.length} ta ochiq xato bor.` : ''
    }${similar.length ? ` Boshqa maktablardan ${similar.length} ta o‘xshash murojaat bor — umumiy muammo bo‘lishi mumkin.` : ''}`;
    const template = `Assalomu alaykum! Murojaatingiz (#${ticket.number}) uchun rahmat. [Muammo bo‘yicha javobingiz yoki aniqlashtiruvchi savol]. Qo‘shimcha savol bo‘lsa, shu yerga yozing.\n\nHurmat bilan, 28-Global Maktab platformasi`;
    const base = {
      suggestedKind,
      suggestedKindLabel: SUPPORT_KINDS[suggestedKind],
      suggestedPriority,
      relatedErrors: errorRows.map((e) => ({ ...e, message: short(e.message, 200) })),
      similar,
    };
    try {
      const facts = {
        murojaat_raqami: ticket.number,
        yozgan_rol: ROLE_UZ[ticket.role] ?? ticket.role,
        maktab: ticket.schoolName,
        tur: SUPPORT_KINDS[ticket.kind as SupportKind],
        mavzu: scrub(ticket.subject).replaceAll(ticket.userName, '[ism]'),
        xabarlar: messages
          .filter((m) => !m.internal)
          .slice(-10)
          .map((m) => ({ kim: m.fromOwner ? 'administrator' : 'foydalanuvchi', matn: scrub(m.body).replaceAll(ticket.userName, '[ism]').slice(0, 1500) })),
        serverdagi_oxshash_xatolar: errorRows.map((e) => ({ manba: e.source, xabar: scrub(e.message).slice(0, 200), sahifa: e.path, soni: e.count })),
        oxshash_murojaatlar_soni: similar.length,
      };
      const raw = await freeAiText(
        `${SYSTEM}\nSiz platforma egasiga foydalanuvchi murojaatini tahlil qilishda yordam berasiz. Faqat JSON qaytaring: {"xulosa": "2–3 gap: muammo nimada va ehtimoliy sababi (faqat berilgan ma’lumotdan)", "javob": "egasi nomidan javob qoralamasi, 40–150 so‘z, o‘zbekcha, samimiy; aniq bo‘lmagan joyga [ … ] qoldiring; imzo: «Hurmat bilan, 28-Global Maktab platformasi»"}. Tekshirilmagan narsani haqiqat deb yozmang.`,
        [{ role: 'user', content: `Murojaat (JSON): ${JSON.stringify(facts)}` }],
        900,
        owner.id,
      );
      const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as { xulosa?: string; javob?: string };
      if (!json.xulosa || !json.javob) throw new AppError(502, 'ai_failed', 'AI javobi tushunarsiz');
      return { ...base, summary: json.xulosa.trim(), draft: json.javob.trim(), via: 'ai' as const, aiError: null };
    } catch (err) {
      return { ...base, summary: rulesSummary, draft: template, via: 'rules' as const, aiError: err instanceof AppError ? err.message : 'AI javob bermadi' };
    }
  });
}

// ============================================================ attachments

/**
 * A support attachment for whoever may read it: the ticket's writer (in their school) or the platform owner.
 * Null — the file is not a support attachment (other rules decide); throws — it is one, and this person may not.
 */
export async function supportFileFor(actor: { id: string; role: string }, fileId: string) {
  const run = async () => {
    const [row] = await db
      .select({ userId: supportTickets.userId, file: files })
      .from(supportMessages)
      .innerJoin(supportTickets, eq(supportTickets.id, supportMessages.ticketId))
      .innerJoin(files, eq(files.id, supportMessages.fileId))
      .where(and(eq(supportMessages.fileId, fileId), eq(supportMessages.internal, false)));
    return row ?? null;
  };
  const row = actor.role === 'super_admin' ? await asPlatform(run) : await run();
  if (!row) return null;
  if (actor.role !== 'super_admin' && row.userId !== actor.id) throw notFound('Fayl topilmadi');
  return row.file;
}
