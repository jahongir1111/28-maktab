import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { DEFAULT_SCHOOL_ID } from '../db/schema.js';
import { asPlatform } from '../db/tenant.js';

/**
 * TEST ONLY: empties the test database between tests (vitest points DATABASE_URL at a "…test" database).
 * Runs in platform mode (every school's rows); afterwards only 28-Global maktab exists, active, as after migrating.
 */
export async function resetData() {
  if (process.env.NODE_ENV !== 'test') throw new Error('resetData() is for tests only');
  // A write a previous test left running in the background (an unawaited audit entry) can deadlock with
  // the truncation: PostgreSQL cancels one side — the cleanup simply runs again.
  for (let attempt = 1; ; attempt++) {
    try {
      return await reset();
    } catch (err) {
      const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
      if (code !== '40P01' || attempt >= 5) throw err;
      await new Promise((r) => setTimeout(r, 50 * attempt));
    }
  }
}

async function reset() {
  await asPlatform(async () => {
    // `schools` cascades to every school-owned table (and to school applications).
    await db.execute(
      sql`truncate table schools, school_applications, users, classes, subjects, files, lesson_times, import_jobs, telegram_processed_updates, audit_logs, bot_status, ai_settings, ai_provider_status, ai_requests, ai_jobs, director_settings, phone_verifications, service_status, payments, subscriptions, subscription_plans, error_events, backup_runs, telegram_outbox, telegram_bot_profiles, platform_branding restart identity cascade`,
    );
    await db.execute(sql`insert into schools (id, name, status, activated_at, code) values (${DEFAULT_SCHOOL_ID}, '28-Global maktab', 'active', now(), 'MK0028')`);
    // The tariffs as the migration seeds them (truncating users cascades to them).
    await db.execute(
      sql`insert into subscription_plans (id, title, months, price_tiyin, is_active, sort) values ('1m', '1 oy', 1, 2500000, true, 1), ('2m', '2 oy', 2, 4500000, true, 2), ('1y', '1 yil', 12, 24000000, true, 3), ('3y', '3 yil', 36, 60000000, true, 4)`,
    );
  });
}

/**
 * TEST ONLY: marks accounts as verified, for tests about other things (verification itself is tested
 * through real SMS codes from the SMS stand-in). Never used by the application.
 */
export async function markVerified(...userIds: string[]) {
  if (process.env.NODE_ENV !== 'test') throw new Error('markVerified() is for tests only');
  await asPlatform(async () => {
    for (const id of userIds) {
      await db.execute(sql`update users set phone_verified_at = now(), verified_phone = '998900000000' where id = ${id}`);
    }
  });
}

/** Known password of TEST users. */
export const PASSWORD = 'Sinov1234';
