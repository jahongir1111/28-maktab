/**
 * What the director sees about the external services: the two Telegram bots and SMS (account
 * verification only — never the Premium purchase, which goes through the Premium bot). A key being
 * filled in is NOT shown as "connected" — only a real successful request, check or bot heartbeat is.
 * There are no payment gateways: Premium is paid by card transfer and approved by an administrator
 * (payment-requests.ts).
 */
import { env } from '../config.js';
import { db } from '../db/index.js';
import { telegramBotProfiles } from '../db/schema.js';
import { getSmsProvider, SMS_ADMIN_HINT, SmsError } from '../sms/index.js';
import { BOT_HEARTBEAT_MS, platformBotStatus, readBotStatus } from './bots.js';
import { recordServiceError, recordServiceOk, serviceStatuses } from './service-status.js';

type PurposeBotState = 'running' | 'error' | 'stopped' | 'unknown';

/**
 * The account bot (@user28_cod_bot) and the Premium bot (@super_adminuz_bot), as their own process
 * reports them: the username from its last successful getMe and the state from its heartbeat. A
 * process that stopped reporting is "stopped" even if it once ran.
 */
async function purposeBots(now = Date.now()) {
  const [profiles, roleBots, platform] = await Promise.all([db.select().from(telegramBotProfiles), readBotStatus(now), platformBotStatus(now)]);
  const profile = (p: 'account' | 'premium') => profiles.find((r) => r.purpose === p) ?? null;
  const fresh = (iso: string | null) => iso !== null && now - Date.parse(iso) < 3 * BOT_HEARTBEAT_MS;
  const processAlive = roleBots.some((b) => !b.stale) || fresh(platform.lastSeenAt);

  const account = profile('account');
  // No username: no account bot has reported itself — none is configured, or its name was forgotten (it was
  // the Premium bot's own token). That is not «running», whatever else the bot process does.
  const accountName = account?.username ?? null;
  // In the one-for-all mode the account bot also answers for the roles without their own token.
  const served = accountName ? roleBots.filter((b) => b.username === accountName) : [];
  const accountState: PurposeBotState = !accountName
    ? 'unknown'
    : served.length
      ? served.some((b) => b.state === 'running')
        ? 'running'
        : served.some((b) => b.state === 'error')
          ? 'error'
          : 'stopped'
      : processAlive
        ? 'running'
        : 'stopped';

  const premium = profile('premium');
  const premiumState: PurposeBotState = !platform.configured && !premium ? 'unknown' : platform.state;
  return {
    account: { username: accountName, startedAt: accountName ? (account?.updatedAt.toISOString() ?? null) : null, state: accountState },
    premium: { username: premium?.username ?? platform.username, startedAt: premium?.updatedAt.toISOString() ?? null, state: premiumState },
  };
}

export async function integrationsStatus() {
  const [s, bots] = await Promise.all([serviceStatuses(), purposeBots()]);
  return {
    bots,
    sms: {
      configured: getSmsProvider() !== null,
      from: env.ESKIZ_FROM,
      lastOkAt: s.sms?.lastOkAt ?? null,
      lastErrorAt: s.sms?.lastErrorAt ?? null,
      lastErrorKind: s.sms?.lastErrorKind ?? null,
      lastErrorDetail: s.sms?.lastErrorDetail ?? null,
      info: s.sms?.info ?? null,
    },
  };
}

/** A real request to Eskiz (balance) — no SMS is sent. */
export async function checkSms(): Promise<{ ok: boolean; balance?: number | null; error?: string }> {
  const provider = getSmsProvider();
  if (!provider) return { ok: false, error: 'SMS sozlanmagan: server/.env da ESKIZ_EMAIL va ESKIZ_PASSWORD ni kiriting.' };
  try {
    const { balance } = await provider.check();
    await recordServiceOk('sms', { balance });
    return { ok: true, balance };
  } catch (err) {
    if (err instanceof SmsError) {
      await recordServiceError('sms', err.kind, err.detail);
      return { ok: false, error: `${SMS_ADMIN_HINT[err.kind]}${err.detail ? ` (${err.detail})` : ''}` };
    }
    return { ok: false, error: 'Tekshirishda kutilmagan xato' };
  }
}
