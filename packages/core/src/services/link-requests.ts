/**
 * A parent asking to be linked to their child, when they have no code from the school.
 *
 * The parent gives the child's first and last name (and optionally the class) and their own name — the
 * parent's surname is not required. The system suggests pupils whose names match, but never links by
 * name: an administrator picks the right pupil and approves (or rejects). The link is then recorded as
 * `request` and audited; the one-time code and the school's import stay the other two ways.
 */
import { and, count, desc, eq, ilike, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { classes, parentLinkRequests, parentLinks, studentProfiles, users } from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

const MAX_OPEN_PER_PARENT = 5;
const clean = (s: string | null | undefined, max: number) => (s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

export async function createLinkRequest(
  actor: Actor,
  input: { childFirstName: string; childLastName: string; classHint?: string | null; parentName: string; relation?: string | null; message?: string | null },
) {
  if (actor.role !== 'parent') throw forbidden('Ariza faqat ota-ona hisobidan yuboriladi');
  const childFirstName = clean(input.childFirstName, 60);
  const childLastName = clean(input.childLastName, 60);
  const parentName = clean(input.parentName, 120);
  if (childFirstName.length < 2 || childLastName.length < 2) throw badRequest('Farzandning ismi va familiyasini yozing');
  if (parentName.length < 2) throw badRequest('O‘z ismingizni yozing');
  const [open] = await db
    .select({ n: count() })
    .from(parentLinkRequests)
    .where(and(eq(parentLinkRequests.parentId, actor.id), eq(parentLinkRequests.status, 'pending')));
  if ((open?.n ?? 0) >= MAX_OPEN_PER_PARENT) throw conflict('Ko‘rib chiqilmagan arizalaringiz ko‘p — natijasini kuting');
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
  const { id, ids } = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(parentLinkRequests)
      .values({
        parentId: actor.id,
        childFirstName,
        childLastName,
        classHint: clean(input.classHint, 20) || null,
        parentName,
        relation: clean(input.relation, 30) || null,
        message: clean(input.message, 500) || null,
      })
      .returning({ id: parentLinkRequests.id });
    const ids = await createNotifications(
      tx,
      admins.map((a) => ({
        userId: a.id,
        kind: 'link_request.new',
        title: 'Farzandni bog‘lash arizasi',
        body: `${parentName} → ${childLastName} ${childFirstName}${input.classHint ? ` (${clean(input.classHint, 20)})` : ''}`,
        dedupeKey: `linkreq:${row!.id}:${a.id}`,
      })),
    );
    await audit(tx, actor.id, 'parent_link.request', 'parent_link_request', row!.id, { child: `${childLastName} ${childFirstName}` });
    return { id: row!.id, ids };
  });
  dispatchNotifications(ids);
  return { id };
}

export async function myLinkRequests(parentId: string) {
  return db
    .select({
      id: parentLinkRequests.id,
      childFirstName: parentLinkRequests.childFirstName,
      childLastName: parentLinkRequests.childLastName,
      classHint: parentLinkRequests.classHint,
      status: parentLinkRequests.status,
      reviewNote: parentLinkRequests.reviewNote,
      createdAt: parentLinkRequests.createdAt,
      reviewedAt: parentLinkRequests.reviewedAt,
    })
    .from(parentLinkRequests)
    .where(eq(parentLinkRequests.parentId, parentId))
    .orderBy(desc(parentLinkRequests.createdAt))
    .limit(20);
}

export async function cancelLinkRequest(actor: Actor, id: string) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(parentLinkRequests).where(eq(parentLinkRequests.id, id)).for('update');
    if (!r || r.parentId !== actor.id) throw notFound('Ariza topilmadi');
    if (r.status !== 'pending') throw conflict('Ariza allaqachon ko‘rib chiqilgan');
    await tx.update(parentLinkRequests).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(parentLinkRequests.id, id));
    await audit(tx, actor.id, 'parent_link.request_cancel', 'parent_link_request', id);
  });
}

/** Pupils whose name contains both the first and the last name given (a hint for the administrator). */
export async function suggestStudents(firstName: string, lastName: string) {
  const like = (s: string) => `%${s.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  return db
    .select({ id: users.id, fullName: users.fullName, login: users.login, className: classes.name })
    .from(users)
    .innerJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(and(eq(users.role, 'student'), eq(users.isActive, true), ilike(users.fullName, like(firstName)), ilike(users.fullName, like(lastName))))
    .orderBy(users.fullName)
    .limit(10);
}

export async function listLinkRequests(opts: { status?: 'pending' | 'approved' | 'rejected' | 'cancelled'; limit: number; offset: number }) {
  const where = opts.status ? eq(parentLinkRequests.status, opts.status) : undefined;
  const rows = await db
    .select({
      id: parentLinkRequests.id,
      parentId: parentLinkRequests.parentId,
      parentAccount: users.fullName,
      parentLogin: users.login,
      parentName: parentLinkRequests.parentName,
      relation: parentLinkRequests.relation,
      childFirstName: parentLinkRequests.childFirstName,
      childLastName: parentLinkRequests.childLastName,
      classHint: parentLinkRequests.classHint,
      message: parentLinkRequests.message,
      status: parentLinkRequests.status,
      studentId: parentLinkRequests.studentId,
      reviewNote: parentLinkRequests.reviewNote,
      createdAt: parentLinkRequests.createdAt,
      reviewedAt: parentLinkRequests.reviewedAt,
    })
    .from(parentLinkRequests)
    .innerJoin(users, eq(users.id, parentLinkRequests.parentId))
    .where(where)
    .orderBy(desc(parentLinkRequests.createdAt))
    .limit(opts.limit)
    .offset(opts.offset);
  const [total] = await db.select({ n: count() }).from(parentLinkRequests).where(where);
  const items = await Promise.all(rows.map(async (r) => ({ ...r, suggestions: r.status === 'pending' ? await suggestStudents(r.childFirstName, r.childLastName) : [] })));
  return { items, total: total?.n ?? 0 };
}

/** The administrator picked the pupil and checked the family: the link is made (via «request»). */
export async function approveLinkRequest(adminId: string, id: string, studentId: string, note?: string | null) {
  const ids = await db.transaction(async (tx) => {
    const [r] = await tx.select().from(parentLinkRequests).where(eq(parentLinkRequests.id, id)).for('update');
    if (!r) throw notFound('Ariza topilmadi');
    if (r.status !== 'pending') throw conflict('Ariza allaqachon ko‘rib chiqilgan');
    const [child] = await tx
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(and(eq(users.id, studentId), eq(users.role, 'student')));
    if (!child) throw notFound('O‘quvchi topilmadi');
    await tx.insert(parentLinks).values({ parentId: r.parentId, studentId, via: 'request' }).onConflictDoNothing();
    const now = new Date();
    await tx
      .update(parentLinkRequests)
      .set({ status: 'approved', studentId, reviewedBy: adminId, reviewedAt: now, reviewNote: clean(note, 500) || null, updatedAt: now })
      .where(eq(parentLinkRequests.id, id));
    await audit(tx, adminId, 'parent_link.create', 'parent_link', `${r.parentId}:${studentId}`, { via: 'request', requestId: id });
    return createNotifications(tx, [
      { userId: r.parentId, kind: 'link_request.approved', title: 'Farzand bog‘landi', body: `${child.fullName} endi kabinetingizda ko‘rinadi`, dedupeKey: `linkreq-ok:${id}` },
    ]);
  });
  dispatchNotifications(ids);
}

export async function rejectLinkRequest(adminId: string, id: string, note: string) {
  const reason = clean(note, 500);
  if (reason.length < 3) throw badRequest('Rad etish sababini yozing');
  const ids = await db.transaction(async (tx) => {
    const [r] = await tx.select().from(parentLinkRequests).where(eq(parentLinkRequests.id, id)).for('update');
    if (!r) throw notFound('Ariza topilmadi');
    if (r.status !== 'pending') throw conflict('Ariza allaqachon ko‘rib chiqilgan');
    const now = new Date();
    await tx.update(parentLinkRequests).set({ status: 'rejected', reviewedBy: adminId, reviewedAt: now, reviewNote: reason, updatedAt: now }).where(eq(parentLinkRequests.id, id));
    await audit(tx, adminId, 'parent_link.request_reject', 'parent_link_request', id);
    return createNotifications(tx, [{ userId: r.parentId, kind: 'link_request.rejected', title: 'Bog‘lash arizasi rad etildi', body: reason, dedupeKey: `linkreq-no:${id}` }]);
  });
  dispatchNotifications(ids);
}

export async function openLinkRequestCount(): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(parentLinkRequests)
    .where(inArray(parentLinkRequests.status, ['pending']));
  return r?.n ?? 0;
}
