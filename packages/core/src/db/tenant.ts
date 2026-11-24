import { AsyncLocalStorage } from 'node:async_hooks';
import { DEFAULT_SCHOOL_ID } from './schema.js';

/**
 * Which school the running code works for (docs/MULTI_SCHOOL.md). Every database connection is prepared
 * for it when taken from the pool (db/index.ts): `app.school_id` and, where the database allows it, the
 * role `m28_app`, so row level security shows and accepts only that school's rows.
 *
 *  - a request: the signed-in user's school (the platform owner works in platform mode);
 *  - a bot update: the sender's school; a background job: each active school in turn;
 *  - nothing set (scripts, tests, older code paths): 28-Global maktab — never «all schools».
 */
export type TenantContext = { schoolId: string | null; platform: boolean };

const storage = new AsyncLocalStorage<TenantContext>();
const DEFAULT_CONTEXT: TenantContext = Object.freeze({ schoolId: DEFAULT_SCHOOL_ID, platform: false });

export function currentTenant(): TenantContext {
  return storage.getStore() ?? DEFAULT_CONTEXT;
}

/*
 * The runners await `fn` inside the context on purpose: a drizzle query is a lazy "thenable" that runs
 * only when awaited — returned unawaited, it would run later, outside the context.
 */

/** Runs `fn` for one school (its rows only). */
export function withSchool<T>(schoolId: string, fn: () => T | PromiseLike<T>): Promise<T> {
  return storage.run({ schoolId, platform: false }, async () => await fn());
}

/**
 * Platform mode — all schools, no row level security: only where the code says so (signing in before the
 * school is known, the platform owner's pages, the Telegram delivery worker, migrations, test cleanup).
 * A row written here gets no school by default: a school-owned table refuses it unless the school is given.
 */
export function asPlatform<T>(fn: () => T | PromiseLike<T>): Promise<T> {
  return storage.run({ schoolId: null, platform: true }, async () => await fn());
}

/**
 * The public site's school: the current one, or — for the platform owner, whose requests run in platform mode —
 * the platform's own school (DEFAULT_SCHOOL_ID, whose site the public pages are). Read-only public data only.
 */
export function inPublicSchool<T>(fn: () => T | PromiseLike<T>): Promise<T> {
  const ctx = currentTenant();
  return withSchool(!ctx.platform && ctx.schoolId ? ctx.schoolId : DEFAULT_SCHOOL_ID, fn);
}

/** Runs `fn` for the school of a row (a user, a code…): its school, or platform mode for platform rows. */
export function inSchoolOf<T>(schoolId: string | null, fn: () => T | PromiseLike<T>): Promise<T> {
  return schoolId ? withSchool(schoolId, fn) : asPlatform(fn);
}

/**
 * For a request or a bot update: opens a context the rest of the flow shares; `setTenant` changes it once
 * the user (and so the school) is known.
 */
export function openTenantContext<T>(fn: () => T): T {
  return storage.run({ schoolId: DEFAULT_SCHOOL_ID, platform: false }, fn);
}

/**
 * The school the running code works for — for school-owned settings and rows written with an explicit
 * school. Platform mode has none: such code must say which school (`withSchool`), so this throws.
 */
export function requireSchoolId(): string {
  const ctx = currentTenant();
  if (ctx.platform || !ctx.schoolId) throw new Error('Bu amal maktab doirasida bajariladi, platforma rejimida emas');
  return ctx.schoolId;
}

export function setTenant(schoolId: string | null, platform = false): void {
  const store = storage.getStore();
  if (!store) return;
  store.schoolId = platform ? null : schoolId;
  store.platform = platform;
}
