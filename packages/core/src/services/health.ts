/**
 * Public, secret-free health of the API server: `/health` and `/api/health` (uptime monitors, Docker
 * and hosting health checks, the launchers). Coarse states only — the details (latencies, errors,
 * jobs, every bot and provider) stay on the director's «Tizim monitoringi» page. Every state comes
 * from a real check or the real result of the last requests; a key or token merely being set never
 * reads as "ok". No values of settings are ever included, only the names of missing ones.
 */
import { isProd } from '../config.js';
import { type AiHealthState, aiHealth } from './ai-monitor.js';
import { type TelegramHealthState, telegramHealth } from './bots.js';
import { dbPing } from './monitoring.js';

export type ServiceHealth = {
  /** The API answers and its database works: HTTP 200. False only when the database is down (HTTP 503). */
  ok: boolean;
  /** "degraded": the site works, but an optional service (AI, Telegram) is failing or a setting is missing. */
  status: 'ok' | 'degraded' | 'down';
  /** Kept for the launchers and earlier monitors: "up" | "down". */
  db: 'up' | 'down';
  checks: {
    backend: 'ok';
    database: 'ok' | 'down';
    ai: AiHealthState;
    telegram: TelegramHealthState;
    config: 'ok' | 'incomplete';
  };
  /** Names of settings this server needs and does not have (never values). */
  missingConfig: string[];
  uptimeSec: number;
  time: string;
};

/** Settings the server needs and does not have — names only. In production the website address is required. */
export function missingConfiguration(source: NodeJS.ProcessEnv = process.env, production = isProd): string[] {
  const missing: string[] = [];
  // Without it links in PDFs and bot messages, and the CSRF Origin check, point at http://localhost:5173.
  if (production && !source.PUBLIC_ORIGIN?.trim()) missing.push('PUBLIC_ORIGIN');
  return missing;
}

export async function serviceHealth(now = Date.now()): Promise<ServiceHealth> {
  const database = await dbPing();
  const missingConfig = missingConfiguration();
  const base = { missingConfig, uptimeSec: Math.round(process.uptime()), time: new Date(now).toISOString() };
  const config = missingConfig.length ? 'incomplete' : 'ok';
  if (!database.ok) {
    // AI and Telegram states live in the database too: unknown while it is down.
    return { ok: false, status: 'down', db: 'down', checks: { backend: 'ok', database: 'down', ai: 'unknown', telegram: 'unknown', config }, ...base };
  }
  const [ai, telegram] = await Promise.all([aiHealth().catch((): AiHealthState => 'unknown'), telegramHealth(now).catch((): TelegramHealthState => 'unknown')]);
  // Not configured, switched off or not yet asked is not a failure: AI and Telegram are optional.
  const degraded = ai === 'degraded' || telegram === 'degraded' || telegram === 'down' || config === 'incomplete';
  return { ok: true, status: degraded ? 'degraded' : 'ok', db: 'up', checks: { backend: 'ok', database: 'ok', ai, telegram, config }, ...base };
}
