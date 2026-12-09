import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { asPlatform, db, inSchoolOf, setTenant } from '@m28/core/db/index.js';
import { schools, sessions, users } from '@m28/core/db/schema.js';
import { schoolBrand } from '@m28/core/services/branding.js';
import { schoolAccessProblem } from '@m28/core/services/schools.js';
import { AppError, badRequest, unauthorized } from '@m28/core/lib/errors.js';
import { FailureThrottle } from '@m28/core/lib/throttle.js';
import { DEVICE_COOKIE, isTrustedDevice, rememberDevice } from '../auth/device.js';
import { DUMMY_HASH_PROMISE, hashPassword, passwordProblem, verifyPassword } from '@m28/core/lib/password.js';
import { parse } from '@m28/core/lib/validate.js';
import { createSession, destroySession, requireAnyUser, requireRole, userLanguage } from '../auth/session.js';
import { offeredLanguages } from '@m28/core/services/languages.js';
import { checkFailedSignIns } from '@m28/core/services/platform-alerts.js';
import { audit } from '@m28/core/services/audit.js';
import { checkSecondStep, disableTwoFactor, enableTwoFactor, regenerateRecoveryCodes, resetTwoFactor, startTwoFactor, twoFactorStatus } from '@m28/core/services/two-factor.js';
import { recordError } from '@m28/core/services/monitoring.js';
import { isCommonStudentPassword } from '@m28/core/services/student-accounts.js';
import { hub } from '../realtime.js';

const LoginBody = z.object({
  login: z.string().trim().min(1).max(60),
  password: z.string().min(1).max(200),
  /** "mobile" → the session token is returned in the body (bearer auth) instead of a cookie. */
  client: z.enum(['web', 'mobile']).default('web'),
});
// 8 failed logins per IP+login per 15 minutes.
const loginThrottle = new FailureThrottle(8, 15 * 60_000);
// And 30 per login from any addresses: guessing one account's password from many machines (a botnet) is
// bounded too. A real person never mistypes 30 times; the platform owner is alerted long before (5 failures).
// A browser that signed in to the account before (auth/device.ts) is not held by this lock — so whoever knows
// a login cannot lock its owner out of their own computer; the per-address limit above still applies to it.
const accountThrottle = new FailureThrottle(30, 15 * 60_000);

const ChangeBody = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) });

// ---------------------------------------------------------------- two-step sign-in

type LoginUser = typeof users.$inferSelect;
/** Password accepted, waiting for the code: one random token, 5 minutes, 5 tries (in memory: one server process). */
const challenges = new Map<string, { userId: string; client: 'web' | 'mobile'; schoolId: string | null; owner: boolean; expires: number; tries: number }>();
const CHALLENGE_MS = 5 * 60_000;
// And per account across challenges: guessing codes by starting over is bounded too.
const codeThrottle = new FailureThrottle(10, 15 * 60_000);

function newChallenge(userId: string, client: 'web' | 'mobile', schoolId: string | null, owner: boolean): string {
  const now = Date.now();
  for (const [k, c] of challenges) if (c.expires < now) challenges.delete(k);
  const token = randomBytes(32).toString('base64url');
  challenges.set(token, { userId, client, schoolId, owner, expires: now + CHALLENGE_MS, tries: 0 });
  return token;
}

/** The session and the answer of a successful sign-in (after the password, or after the second step). */
async function finishLogin(request: FastifyRequest, reply: FastifyReply, user: LoginUser, client: 'web' | 'mobile') {
  const owner = user.role === 'super_admin';
  const token = await createSession(reply, user.id, request.headers['user-agent'], client === 'mobile' ? 'token' : 'cookie');
  if (client === 'web') rememberDevice(reply, user.login);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  // Also in the user's own «Faollik tarixi»: they can see when and where (website / app) they signed in.
  await audit(db, user.id, 'auth.login', 'user', user.id, { client });
  // The person's school's own name and logo from the first page on (not the main site's until a refresh).
  const brand = owner || !user.schoolId ? null : await schoolBrand(user.schoolId);
  const publicUser = {
    id: user.id,
    role: user.role,
    login: user.login,
    fullName: user.fullName,
    mustChangePassword: user.mustChangePassword,
    schoolId: owner ? null : user.schoolId,
    schoolName: brand?.name ?? null,
    schoolLogoUrl: brand?.logoUrl ?? null,
    schoolColor: brand?.color ?? null,
    ...userLanguage(user.language, await offeredLanguages(owner ? null : user.schoolId)),
  };
  return token ? { user: publicUser, token } : { user: publicUser };
}

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', { config: { rateLimit: { max: 300, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const body = parse(LoginBody, request.body);
    const key = `${request.ip}|${body.login.toLowerCase()}`;
    const account = body.login.toLowerCase();
    const knownDevice = isTrustedDevice(request.cookies?.[DEVICE_COOKIE], account);
    const wait = Math.max(loginThrottle.retryAfter(key), knownDevice ? 0 : accountThrottle.retryAfter(account));
    if (wait > 0) throw new AppError(429, 'rate_limited', `Juda ko‘p noto‘g‘ri urinish. ${Math.ceil(wait / 60_000)} daqiqadan so‘ng qayta urinib ko‘ring.`);
    // A login is unique on the whole platform and tells the school: looked up across all schools.
    const user = await asPlatform(() => db.query.users.findFirst({ where: eq(users.login, body.login.toLowerCase()) }));
    // Always run a hash comparison so response time does not reveal whether the login exists.
    const ok = await verifyPassword(body.password, user?.passwordHash ?? (await DUMMY_HASH_PROMISE));
    if (!user || !ok || !user.isActive) {
      loginThrottle.fail(key);
      accountThrottle.fail(account);
      // Only attempts on a real account are recorded (someone trying its password), with the address
      // they came from — in that account's school. Unknown logins are not stored: people sometimes type
      // a password into that field. Not awaited: waiting for the write only for real accounts would let
      // response times tell them apart.
      if (user)
        void inSchoolOf(user.schoolId, () => audit(db, null, 'auth.login_failed', 'user', user.id, { login: user.login, reason: ok ? 'inactive' : 'password', ip: request.ip }))
          // Five failures within 15 minutes on one account alert the platform owner (services/platform-alerts.ts).
          .then(() => inSchoolOf(user.schoolId, () => checkFailedSignIns(user.id, user.login)))
          .catch((err: unknown) => recordError('server', err, { path: 'POST /api/auth/login' }));
      throw unauthorized('Login yoki parol noto‘g‘ri', 'invalid_credentials');
    }
    loginThrottle.reset(key);
    accountThrottle.reset(account);
    const owner = user.role === 'super_admin';
    // The school must be active — told only to someone who knows the password.
    if (!owner) {
      const school = user.schoolId ? await asPlatform(() => db.query.schools.findFirst({ where: eq(schools.id, user.schoolId!), columns: { status: true } })) : null;
      const problem = schoolAccessProblem(school?.status ?? null);
      if (problem) throw new AppError(403, problem.code, problem.message);
    }
    // From here on: the user's school (or platform mode for the owner).
    setTenant(owner ? null : user.schoolId, owner);
    // A temporary password works only for a limited time (said only to whoever knows it).
    if (user.mustChangePassword && user.tempPasswordExpiresAt && user.tempPasswordExpiresAt.getTime() < Date.now())
      throw new AppError(403, 'temp_password_expired', 'Vaqtinchalik parolning muddati tugagan. Maktab ma’muriyatidan yangi parol so‘rang.');

    // Two-step sign-in: the password was right; the session is made only after the authenticator code.
    if (user.totpSecret) return { twoFactor: true, challenge: newChallenge(user.id, body.client, user.schoolId, owner) };
    return finishLogin(request, reply, user, body.client);
  });

  app.post('/api/auth/2fa', { config: { rateLimit: { max: 60, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const body = parse(z.object({ challenge: z.string().min(20).max(100), code: z.string().trim().min(6).max(20) }), request.body);
    const c = challenges.get(body.challenge);
    if (!c || c.expires < Date.now()) {
      challenges.delete(body.challenge);
      throw new AppError(401, 'challenge_expired', 'Kod kiritish vaqti tugadi — login va parolni qaytadan kiriting.');
    }
    const wait = codeThrottle.retryAfter(c.userId);
    if (wait > 0) throw new AppError(429, 'rate_limited', `Juda ko‘p noto‘g‘ri kod. ${Math.ceil(wait / 60_000)} daqiqadan so‘ng qayta urinib ko‘ring.`);
    setTenant(c.owner ? null : c.schoolId, c.owner);
    const ok = await checkSecondStep(c.userId, body.code);
    if (!ok) {
      codeThrottle.fail(c.userId);
      c.tries++;
      if (c.tries >= 5) challenges.delete(body.challenge);
      void audit(db, null, 'auth.2fa_failed', 'user', c.userId, { ip: request.ip }).catch(() => undefined);
      throw new AppError(401, 'bad_code', c.tries >= 5 ? 'Kod 5 marta noto‘g‘ri — login va parolni qaytadan kiriting.' : 'Kod noto‘g‘ri. Ilovadagi yangi kodni kiriting.');
    }
    challenges.delete(body.challenge);
    codeThrottle.reset(c.userId);
    const user = await db.query.users.findFirst({ where: eq(users.id, c.userId) });
    if (!user?.isActive) throw unauthorized('Login yoki parol noto‘g‘ri', 'invalid_credentials');
    return finishLogin(request, reply, user, c.client);
  });

  // ---- one's own two-step sign-in («Profil» → «Ikki bosqichli himoya»)
  app.get('/api/me/2fa', async (request) => twoFactorStatus(requireAnyUser(request).id));
  app.post('/api/me/2fa/setup', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => startTwoFactor(requireAnyUser(request).id));
  app.post('/api/me/2fa/enable', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const u = requireAnyUser(request);
    const { code } = parse(z.object({ code: z.string().trim().min(6).max(10) }), request.body);
    return enableTwoFactor(u.id, code);
  });
  app.post('/api/me/2fa/disable', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const u = requireAnyUser(request);
    const body = parse(z.object({ password: z.string().min(1).max(200), code: z.string().trim().min(6).max(20) }), request.body);
    await disableTwoFactor(u.id, body.password, body.code);
    return twoFactorStatus(u.id);
  });
  app.post('/api/me/2fa/recovery-codes', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const u = requireAnyUser(request);
    const { code } = parse(z.object({ code: z.string().trim().min(6).max(10) }), request.body);
    return regenerateRecoveryCodes(u.id, code);
  });

  // The school's administrator switches someone's two-step sign-in off (lost phone and recovery codes).
  app.post('/api/admin/users/:id/2fa/reset', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params);
    await resetTwoFactor(me.id, id);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const sid = request.sessionId;
    await destroySession(request, reply);
    // Live-update streams of this session end with it.
    if (sid) hub.closeSession(sid);
    return { ok: true };
  });

  app.get('/api/auth/me', async (request) => {
    const u = requireAnyUser(request);
    return { user: u };
  });

  // Session probe for browsers: being signed out is a normal state, not an error, so this
  // always answers 200 with `user: null` instead of a 401 that pollutes every public page.
  app.get('/api/auth/session', async (request) => {
    return { user: request.user };
  });

  app.post('/api/auth/change-password', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const u = requireAnyUser(request);
    const body = parse(ChangeBody, request.body);
    // The current password first: a mistyped one is named as such, never reported as a problem of the new one.
    const row = await db.query.users.findFirst({ where: eq(users.id, u.id) });
    if (!row || !(await verifyPassword(body.currentPassword, row.passwordHash))) {
      throw badRequest(row?.mustChangePassword ? 'Vaqtinchalik parol noto‘g‘ri — tizimga kirishda yozgan parolingizni kiriting' : 'Joriy parol noto‘g‘ri', 'invalid_credentials');
    }
    if (body.newPassword === body.currentPassword) throw badRequest('Yangi parol eskisidan farq qilishi kerak');
    const weak = passwordProblem(body.newPassword, u.login);
    if (weak) throw badRequest(weak, 'weak_password');
    // The school's common first password is known to every student: it cannot become anyone's own password.
    if (await isCommonStudentPassword(body.newPassword)) throw badRequest('Bu maktabning umumiy boshlang‘ich paroli — o‘zingizga boshqa parol tanlang', 'common_password');

    const hash = await hashPassword(body.newPassword);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: hash, mustChangePassword: false, tempPasswordExpiresAt: null, updatedAt: new Date() }).where(eq(users.id, u.id));
      // Sign out every other device.
      await tx.delete(sessions).where(eq(sessions.userId, u.id));
      await audit(tx, u.id, 'user.password_change', 'user', u.id);
    });
    // Same transport as the current session: a fresh cookie for the web, a fresh token for the app.
    const token = await createSession(reply, u.id, request.headers['user-agent'], request.authVia === 'bearer' ? 'token' : 'cookie');
    return token ? { ok: true, token } : { ok: true };
  });
}
