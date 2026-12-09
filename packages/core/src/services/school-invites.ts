/**
 * A one-time invitation for a school's director (docs/MULTI_SCHOOL.md, «Direktorga taklif»). The platform
 * owner makes it for an approved or active school; the person opens /taklif/<token>, chooses a login and a
 * password of their own, and becomes the school's administrator — its director when the invite says so. An
 * approved school becomes active at that moment (activation by invite, instead of a temporary password the
 * owner has to pass on).
 *
 * The token is 32 random bytes; the database keeps only its SHA-256 — and, for an invite the owner chose to
 * show on the applicant's tracking page, the token sealed with SECRETS_KEY (lib/secret-box.ts). An invite is
 * used once, expires (1–30 days) and can be revoked. Accepting is claimed under a row lock first, so two
 * browsers pressing at once make one account.
 */
import { randomBytes } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { asPlatform, db, schoolsIsolated, withSchool } from '../db/index.js';
import { DEFAULT_SCHOOL_ID, schoolInvites, schools } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { LOGIN_RE, LOGIN_RULES } from '../lib/login.js';
import { passwordProblem } from '../lib/password.js';
import { normalizeUzPhone } from '../lib/phone.js';
import { seal, sha256hex } from '../lib/secret-box.js';
import { audit } from './audit.js';
import { getSchool } from './schools.js';
import { createUser } from './users.js';

const DAY = 86_400_000;
export const inviteHash = (token: string) => sha256hex(`invite:${token}`);
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;

export type InviteInput = { fullName: string; phone?: string | null; days?: number | null; makeDirector?: boolean | null; showToApplicant?: boolean | null };

export async function createInvite(ownerId: string, schoolId: string, input: InviteInput) {
  const fullName = (input.fullName ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (fullName.length < 3) throw badRequest('Direktorning ism-familiyasini to‘liq yozing');
  const rawPhone = (input.phone ?? '').trim().slice(0, 30);
  const phone = rawPhone ? normalizeUzPhone(rawPhone) : null;
  if (rawPhone && !phone) throw badRequest('Telefon raqami noto‘g‘ri (masalan, +998 90 123 45 67)');
  const days = input.days ?? 7;
  if (!(Number.isInteger(days) && days >= 1 && days <= 30)) throw badRequest('Muddat 1–30 kun');
  const school = await getSchool(schoolId);
  if (!['approved', 'active'].includes(school.status)) {
    throw conflict(`Maktab «${school.statusLabel}» holatida — taklif faqat tasdiqlangan yoki faol maktabga beriladi`, 'bad_school_status');
  }
  const token = randomBytes(32).toString('base64url');
  const showToApplicant = Boolean(input.showToApplicant ?? true) && Boolean(school.applicationId);
  const row = await asPlatform(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schoolInvites)
        .values({
          schoolId,
          tokenHash: inviteHash(token),
          tokenSealed: showToApplicant ? seal(token, 'school-invite') : null,
          fullName,
          phone,
          makeDirector: input.makeDirector ?? true,
          applicationId: showToApplicant ? school.applicationId : null,
          expiresAt: new Date(Date.now() + days * DAY),
          createdBy: ownerId,
        })
        .returning();
      await audit(tx, ownerId, 'school.invite', 'school', schoolId, { name: school.name, fullName, days, director: row!.makeDirector });
      return row!;
    }),
  );
  // The token is in this answer only (the owner copies or shares the link); the database has its hash.
  return { id: row.id, fullName: row.fullName, phone: row.phone, expiresAt: row.expiresAt, makeDirector: row.makeDirector, shownToApplicant: showToApplicant, token, path: `/taklif/${token}` };
}

export async function revokeInvite(ownerId: string, inviteId: string) {
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const [inv] = await tx.select().from(schoolInvites).where(eq(schoolInvites.id, inviteId)).for('update');
      if (!inv) throw notFound('Taklif topilmadi');
      if (inv.usedAt) throw conflict('Taklif allaqachon ishlatilgan', 'invite_used');
      if (inv.revokedAt) return;
      await tx.update(schoolInvites).set({ revokedAt: new Date() }).where(eq(schoolInvites.id, inviteId));
      await audit(tx, ownerId, 'school.invite_revoked', 'school', inv.schoolId, { fullName: inv.fullName });
    }),
  );
  return { ok: true };
}

type InviteState = 'open' | 'used' | 'revoked' | 'expired' | 'school_closed';
const stateOf = (inv: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, schoolStatus: string): InviteState =>
  inv.usedAt ? 'used' : inv.revokedAt ? 'revoked' : inv.expiresAt.getTime() < Date.now() ? 'expired' : ['approved', 'active'].includes(schoolStatus) ? 'open' : 'school_closed';

const STATE_UZ: Record<InviteState, string> = {
  open: 'Taklif amal qilmoqda',
  used: 'Bu taklif allaqachon ishlatilgan — login va parolingiz bilan kiring',
  revoked: 'Taklif bekor qilingan — platforma ma’muriyatiga murojaat qiling',
  expired: 'Taklif muddati tugagan — platforma ma’muriyatidan yangisini so‘rang',
  school_closed: 'Maktab hozir faol emas — platforma ma’muriyatiga murojaat qiling',
};

/** What the invite page shows (public, by token): the school, whom it is for, and whether it still works. */
export async function inviteInfo(token: string) {
  if (!TOKEN_RE.test(token)) throw notFound('Taklif topilmadi');
  return asPlatform(async () => {
    const [row] = await db
      .select({ inv: schoolInvites, schoolName: schools.name, schoolCode: schools.code, schoolStatus: schools.status })
      .from(schoolInvites)
      .innerJoin(schools, eq(schools.id, schoolInvites.schoolId))
      .where(eq(schoolInvites.tokenHash, inviteHash(token)));
    if (!row) throw notFound('Taklif topilmadi');
    const state = stateOf(row.inv, row.schoolStatus);
    return { schoolName: row.schoolName, schoolCode: row.schoolCode, fullName: row.inv.fullName, director: row.inv.makeDirector, expiresAt: row.inv.expiresAt, state, stateLabel: STATE_UZ[state] };
  });
}

/**
 * Accepting: the person's own login and password make an administrator of that school (no temporary password,
 * nothing to change at first sign-in). Refused when the invite is used, revoked, expired or the school closed,
 * when the password is weak, or (for another school than the platform's own) while the database cannot keep
 * schools apart.
 */
export async function acceptInvite(token: string, input: { login?: string | null; password: string }) {
  if (!TOKEN_RE.test(token)) throw notFound('Taklif topilmadi');
  const login = input.login?.trim().toLowerCase() || null;
  if (login !== null && !LOGIN_RE.test(login)) throw badRequest(LOGIN_RULES);
  const problem = passwordProblem(input.password ?? '', login ?? undefined);
  if (problem) throw badRequest(problem, 'weak_password');

  // 1. Claim the invite under a row lock (a second press waits, then finds it used).
  const claimed = await asPlatform(() =>
    db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(schoolInvites)
        .where(eq(schoolInvites.tokenHash, inviteHash(token)))
        .for('update');
      if (!inv) throw notFound('Taklif topilmadi');
      const [school] = await tx.select().from(schools).where(eq(schools.id, inv.schoolId)).for('no key update');
      const state = stateOf(inv, school?.status ?? 'archived');
      if (state !== 'open') throw conflict(STATE_UZ[state], `invite_${state}`);
      await tx.update(schoolInvites).set({ usedAt: new Date() }).where(eq(schoolInvites.id, inv.id));
      return { inv, school: school! };
    }),
  );
  const { inv, school } = claimed;
  if (school.status === 'approved' && school.id !== DEFAULT_SCHOOL_ID && !(await schoolsIsolated())) {
    await asPlatform(() => db.update(schoolInvites).set({ usedAt: null }).where(eq(schoolInvites.id, inv.id)));
    throw conflict('Maktabni faollashtirish uchun baza maktablarni ajrata olishi kerak — platforma ma’muriyatiga xabar bering.', 'tenant_isolation_off');
  }

  // 2. The account, in the school (its own audit log records «user.create»). A taken login gives the invite back.
  let user: { id: string; login: string };
  try {
    const created = await withSchool(school.id, () => createUser(null, { role: 'admin', login, fullName: inv.fullName, phone: inv.phone, password: input.password, notDirector: true }));
    user = { id: created.user.id, login: created.user.login };
  } catch (err) {
    await asPlatform(() => db.update(schoolInvites).set({ usedAt: null }).where(eq(schoolInvites.id, inv.id)));
    throw err;
  }

  // 3. Director, activation, the platform's audit.
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const now = new Date();
      await tx.update(schoolInvites).set({ usedBy: user.id }).where(eq(schoolInvites.id, inv.id));
      const activate = school.status === 'approved';
      await tx
        .update(schools)
        .set({
          ...(inv.makeDirector ? { directorUserId: user.id } : {}),
          ...(activate ? { status: 'active' as const, statusReason: null, activatedAt: now, suspendedAt: null } : {}),
          updatedAt: now,
        })
        .where(eq(schools.id, school.id));
      await audit(tx, null, 'school.invite_accepted', 'school', school.id, { name: school.name, fullName: inv.fullName, adminLogin: user.login, director: inv.makeDirector });
      if (activate) await audit(tx, null, 'school.activate', 'school', school.id, { name: school.name, adminLogin: user.login, by: 'invite' });
    }),
  );
  return { login: user.login, schoolName: school.name, director: inv.makeDirector };
}

/** Open invites of a school (for the owner's page; the tokens themselves are never shown again). */
export async function openInvites(schoolId: string) {
  return asPlatform(() =>
    db
      .select({ id: schoolInvites.id, fullName: schoolInvites.fullName, expiresAt: schoolInvites.expiresAt })
      .from(schoolInvites)
      .where(and(eq(schoolInvites.schoolId, schoolId), isNull(schoolInvites.usedAt), isNull(schoolInvites.revokedAt)))
      .orderBy(desc(schoolInvites.createdAt)),
  );
}
