/**
 * Last known real state of the external services (SMS), from actual requests and checks. Writing it
 * never breaks the caller. (Rows named "payme"/"click" may remain from before the payment gateways
 * were removed; nothing reads or writes them any more.)
 */
import { db } from '../db/index.js';
import { serviceStatus } from '../db/schema.js';

export type ServiceName = 'sms';

export async function recordServiceOk(service: ServiceName, info?: Record<string, unknown>): Promise<void> {
  const now = new Date();
  const set = { lastOkAt: now, updatedAt: now, ...(info ? { info } : {}) };
  await db
    .insert(serviceStatus)
    .values({ service, ...set })
    .onConflictDoUpdate({ target: serviceStatus.service, set })
    .catch(() => undefined);
}

export async function recordServiceError(service: ServiceName, kind: string, detail: string): Promise<void> {
  const now = new Date();
  const set = { lastErrorAt: now, lastErrorKind: kind, lastErrorDetail: detail.slice(0, 400), updatedAt: now };
  await db
    .insert(serviceStatus)
    .values({ service, ...set })
    .onConflictDoUpdate({ target: serviceStatus.service, set })
    .catch(() => undefined);
}

export async function serviceStatuses() {
  const rows = await db.select().from(serviceStatus);
  return Object.fromEntries(rows.map((r) => [r.service, r])) as Partial<Record<ServiceName, typeof serviceStatus.$inferSelect>>;
}
