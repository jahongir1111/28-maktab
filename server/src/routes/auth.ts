import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { asPlatform, db, inSchoolOf, setTenant } from '@m28/core/db/index.js';
import { schools, sessions, users } from '@m28/core/db/schema.js';
import { schoolAccessProblem } from '@m28/core/services/schools.js';
import { AppError, badRequest, unauthorized } from '@m28/core/lib/errors.js';
import { FailureThrottle } from '@m28/core/lib/throttle.js';
import { DUMMY_HASH_PROMISE, hashPassword, isStrongEnough, PASSWORD_RULES, verifyPassword } from '@m28/core/lib/password.js';
import { parse } from '@m28/core/lib/validate.js';
import { createSession, destroySession, requireAnyUser, userLanguage } from '../auth/session.js';
import { offeredLanguages } from '@m28/core/services/languages.js';
import { checkFailedSignIns } from '@m28/core/services/platform-alerts.js';
import { audit } from '@m28/core/services/audit.js';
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

const ChangeBody = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) });

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', { config: { rateLimit: { max: 300, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const body = parse(LoginBody, request.body);
    const key = `${request.ip}|${body.login.toLowerCase()}`;
    const wait = loginThrottle.retryAfter(key);
    if (wait > 0) throw new AppError(429, 'rate_limited', `Juda ko‘p noto‘g‘ri urinish. ${Math.ceil(wait / 60_000)} daqiqadan so‘ng qayta urinib ko‘ring.`);
    // A login is unique on the whole platform and tells the school: looked up across all schools.
    const user = await asPlatform(() => db.query.users.findFirst({ where: eq(users.login, body.login.toLowerCase()) }));
    // Always run a hash comparison so response time does not reveal whether the login exists.
    const ok = await verifyPassword(body.password, user?.passwordHash ?? (await DUMMY_HASH_PROMISE));
    if (!user || !ok || !user.isActive) {
      loginThrottle.fail(key);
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

    const token = await createSession(reply, user.id, request.headers['user-agent'], body.client === 'mobile' ? 'token' : 'cookie');
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
    // Also in the user's own «Faollik tarixi»: they can see when and where (website / app) they signed in.
    await audit(db, user.id, 'auth.login', 'user', user.id, { client: body.client });
    const publicUser = {
      id: user.id,
      role: user.role,
      login: user.login,
      fullName: user.fullName,
      mustChangePassword: user.mustChangePassword,
      ...userLanguage(user.language, await offeredLanguages(owner ? null : user.schoolId)),
    };
    return token ? { user: publicUser, token } : { user: publicUser };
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
    if (!isStrongEnough(body.newPassword)) throw badRequest(PASSWORD_RULES, 'weak_password');
    if (body.newPassword === body.currentPassword) throw badRequest('Yangi parol eskisidan farq qilishi kerak');
    const row = await db.query.users.findFirst({ where: eq(users.id, u.id) });
    if (!row || !(await verifyPassword(body.currentPassword, row.passwordHash))) throw badRequest('Joriy parol noto‘g‘ri', 'invalid_credentials');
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
