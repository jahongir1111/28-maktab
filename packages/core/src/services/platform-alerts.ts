/**
 * Alerts for the platform owner (SUPER_ADMIN): new school applications, new kinds of server errors,
 * failed backups, repeated failed sign-ins on one account. They are ordinary notifications of the
 * super_admin accounts — on the website and through the platform bot (bot/src/platform-bot.ts) — each
 * deduplicated so one problem is told once. Never throws: alerting must not break what it watches.
 */
import { and, count, eq, gte } from 'drizzle-orm';
import { asPlatform, db } from '../db/index.js';
import { auditLogs, users } from '../db/schema.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

/** `link`: where the notification opens (a page of the owner's own panel). */
export type PlatformAlert = { kind: string; title: string; body: string; key: string; link?: string };

export async function alertPlatformOwners(alert: PlatformAlert): Promise<void> {
  try {
    // Platform mode: the owners belong to no school, whichever school's event this is.
    const ids = await asPlatform(async () => {
      const owners = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'super_admin'), eq(users.isActive, true)));
      if (!owners.length) return [];
      return db.transaction((tx) =>
        createNotifications(
          tx,
          owners.map((o) => ({
            userId: o.id,
            kind: alert.kind,
            title: alert.title,
            body: alert.body,
            ...(alert.link ? { link: alert.link } : {}),
            dedupeKey: `platform:${alert.key}:${o.id}`,
          })),
        ),
      );
    });
    dispatchNotifications(ids);
  } catch {
    // ignore
  }
}

/** After a failed sign-in on a real account: 5 failures within 15 minutes alert the owner (once an hour). */
export async function checkFailedSignIns(userId: string, login: string): Promise<void> {
  try {
    const [r] = await db
      .select({ n: count() })
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'auth.login_failed'), eq(auditLogs.entityId, userId), gte(auditLogs.createdAt, new Date(Date.now() - 15 * 60_000))));
    if ((r?.n ?? 0) < 5) return;
    const hour = new Date().toISOString().slice(0, 13);
    await alertPlatformOwners({
      kind: 'platform.security',
      title: 'Xavfsizlik: ko‘p noto‘g‘ri kirish',
      body: `«${login}» hisobiga 15 daqiqada ${r!.n} marta noto‘g‘ri parol bilan kirishga urinildi`,
      key: `signin:${userId}:${hour}`,
    });
  } catch {
    // ignore
  }
}
