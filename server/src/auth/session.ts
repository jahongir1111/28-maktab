import { AsyncResource } from 'node:async_hooks';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, eq, gt, lt } from 'drizzle-orm';
import { env, isProd } from '../config.js';
import { asPlatform, db, openTenantContext, setTenant } from '@m28/core/db/index.js';
import { isSchoolRole, schoolSettings, schools, sessions, users, type UserRole } from '@m28/core/db/schema.js';
import { effectiveLanguage, type LanguageCode, schoolLanguages } from '@m28/core/lib/languages.js';
import { translatedLanguages } from '@m28/core/services/languages.js';
import { schoolLogoUrl } from '@m28/core/services/branding.js';
import { forbidden, unauthorized } from '@m28/core/lib/errors.js';
import { randomToken, sha256 } from '@m28/core/lib/codes.js';
import type { SchoolUser, SessionUser } from '@m28/core/services/access.js';

/** The language in use and the ones offered (lib/languages.ts) — for the session payload. */
export function userLanguage(chosen: string | null, offered: LanguageCode[]): { language: LanguageCode; languages: LanguageCode[] } {
  return { language: effectiveLanguage(chosen, offered), languages: offered };
}

export const SESSION_COOKIE = isProd ? '__Host-m28_sid' : 'm28_sid';
export const CSRF_HEADER = 'x-m28-csrf';

export type { SchoolUser, SessionUser };

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
    sessionId: string | null;
    /** How the session was presented: browser cookie or mobile-app bearer token. */
    authVia: 'cookie' | 'bearer' | null;
    /** The request's school context (docs/MULTI_SCHOOL.md), re-entered after the body is read. */
    tenantScope: AsyncResource | null;
  }
}

/** Session token from `Authorization: Bearer …` (mobile app) or the session cookie (web). */
export function presentedToken(request: FastifyRequest): { token: string; via: 'cookie' | 'bearer' } | null {
  const auth = request.headers.authorization;
  if (auth && /^Bearer\s+/i.test(auth)) {
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    return token && token.length <= 100 ? { token, via: 'bearer' } : null;
  }
  const cookie = request.cookies?.[SESSION_COOKIE];
  return cookie && cookie.length <= 100 ? { token: cookie, via: 'cookie' } : null;
}

const ttlMs = () => env.SESSION_TTL_DAYS * 86_400_000;

/**
 * Creates a session. Web: the token goes into an httpOnly cookie and is NOT returned.
 * Mobile (`mode: 'token'`): no cookie; the token is returned once so the app can keep it
 * in the device's secure storage and send it as a bearer token.
 */
export async function createSession(
  reply: FastifyReply,
  userId: string,
  userAgent: string | undefined,
  mode: 'cookie' | 'token' = 'cookie',
  /** Shorter than SESSION_TTL_DAYS (the app's web view for a live room). */
  lifetimeMs?: number,
): Promise<string | null> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + Math.min(lifetimeMs ?? ttlMs(), ttlMs()));
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt, userAgent: userAgent?.slice(0, 300) ?? null });
  if (mode === 'token') return token;
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'strict',
    path: '/',
    expires: expiresAt,
  });
  return null;
}

export async function destroySession(request: FastifyRequest, reply: FastifyReply) {
  if (request.sessionId) await db.delete(sessions).where(eq(sessions.id, request.sessionId));
  if (request.authVia !== 'bearer') reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

export async function purgeExpiredSessions() {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

/**
 * The school context of every request (docs/MULTI_SCHOOL.md): opened before anything reads the database
 * — 28-Global maktab for visitors — and switched to the signed-in user's school (platform mode for the platform
 * owner) once the session is known. Reading a request body leaves the async context, so it is re-entered
 * before validation; handlers and their hooks run inside it.
 */
function registerTenantContext(app: FastifyInstance) {
  app.decorateRequest('tenantScope', null);
  app.addHook('onRequest', (request, _reply, done) => {
    openTenantContext(() => {
      const scope = new AsyncResource('m28-tenant');
      request.tenantScope = scope;
      scope.runInAsyncScope(done, null);
    });
  });
  app.addHook('preValidation', (request, _reply, done) => {
    if (request.tenantScope) request.tenantScope.runInAsyncScope(done, null);
    else done();
  });
}

/** Attaches request.user from the session cookie and enforces CSRF protection on mutating /api calls. */
export function registerSessionHooks(app: FastifyInstance) {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);
  app.decorateRequest('authVia', null);
  registerTenantContext(app);

  app.addHook('onRequest', async (request) => {
    if (!request.url.startsWith('/api/')) return;
    // CSRF: SameSite=Strict cookies + a custom header that cross-site forms cannot send
    // (no CORS is enabled, so cross-origin fetches with this header fail preflight) + Origin check.
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (mutating) {
      if (request.headers[CSRF_HEADER] !== '1') throw forbidden('CSRF tekshiruvidan o‘tmadi', 'csrf');
      const origin = request.headers.origin;
      if (origin && origin !== env.PUBLIC_ORIGIN && origin !== `${request.protocol}://${request.host}`) {
        throw forbidden('CSRF tekshiruvidan o‘tmadi', 'csrf');
      }
    }

    const presented = presentedToken(request);
    if (!presented) return;
    const sid = sha256(presented.token);
    // Platform mode: the session tells which school the user is from.
    const rows = await asPlatform(() =>
      db
        .select({
          id: users.id,
          role: users.role,
          login: users.login,
          fullName: users.fullName,
          mustChangePassword: users.mustChangePassword,
          isActive: users.isActive,
          phoneVerifiedAt: users.phoneVerifiedAt,
          telegramVerifiedAt: users.telegramVerifiedAt,
          schoolId: users.schoolId,
          schoolName: schools.name,
          schoolStatus: schools.status,
          language: users.language,
          schoolLanguages: schoolSettings.languages,
          logoKey: schoolSettings.logoKey,
          logoUpdatedAt: schoolSettings.logoUpdatedAt,
          brandColor: schoolSettings.brandColor,
        })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .leftJoin(schools, eq(schools.id, users.schoolId))
        .leftJoin(schoolSettings, eq(schoolSettings.schoolId, users.schoolId))
        .where(and(eq(sessions.id, sid), gt(sessions.expiresAt, new Date())))
        .limit(1),
    );
    const u = rows[0];
    if (!u || !u.isActive) return;
    const owner = u.role === 'super_admin';
    // A school that is not active (suspended, not yet activated): its users are signed out.
    if (!owner && (!u.schoolId || u.schoolStatus !== 'active')) return;
    request.user = {
      id: u.id,
      role: u.role,
      login: u.login,
      fullName: u.fullName,
      mustChangePassword: u.mustChangePassword,
      verified: Boolean(u.phoneVerifiedAt || u.telegramVerifiedAt),
      schoolId: owner ? null : u.schoolId,
      schoolName: owner ? null : u.schoolName,
      schoolLogoUrl: owner || !u.schoolId ? null : schoolLogoUrl(u.schoolId, u.logoUpdatedAt, u.logoKey),
      schoolColor: owner ? null : (u.brandColor ?? null),
      ...userLanguage(u.language, owner ? await translatedLanguages() : schoolLanguages(u.schoolLanguages)),
    };
    request.sessionId = sid;
    request.authVia = presented.via;
    setTenant(owner ? null : u.schoolId, owner);
  });
}

/** Paths reachable while a temporary password is still in use. */
const PASSWORD_CHANGE_ALLOWED = new Set(['/api/auth/me', '/api/auth/logout', '/api/auth/change-password']);

/**
 * Any signed-in account, the platform owner included — only for the account's own things (sign-in,
 * password, notifications, activity, Telegram link).
 */
export function requireAnyUser(request: FastifyRequest): SessionUser {
  const u = request.user;
  if (!u) throw unauthorized();
  if (u.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.has(request.routeOptions.url ?? '')) {
    throw forbidden('Avval vaqtinchalik parolni almashtiring', 'must_change_password');
  }
  return u;
}

/**
 * A signed-in school user. The platform owner (super_admin) is refused here: managing the platform
 * gives no access to a school's records (grades, messages, locations…).
 */
export function requireUser(request: FastifyRequest): SchoolUser {
  const u = requireAnyUser(request);
  if (!isSchoolRole(u.role)) throw forbidden('Bu bo‘lim maktab foydalanuvchilari uchun', 'school_only');
  return u as SchoolUser;
}

export function requireRole<R extends UserRole>(request: FastifyRequest, ...roles: R[]): SessionUser & { role: R } {
  const u = requireAnyUser(request);
  if (!(roles as UserRole[]).includes(u.role)) throw forbidden();
  return u as SessionUser & { role: R };
}
