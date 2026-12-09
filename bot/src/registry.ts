import { type Api, Bot, GrammyError, HttpError, InlineKeyboard, InputFile, webhookCallback, type Context } from 'grammy';
import type { UserFromGetMe } from 'grammy/types';
import type { FastifyInstance } from 'fastify';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import { asPlatform, db } from '@m28/core/db/index.js';
import { redactSecrets } from '@m28/core/lib/env-files.js';
import { isSchoolRole, notifications, ROLES, telegramAccounts, users, type Role } from '@m28/core/db/schema.js';
import { telegramAllowed } from '@m28/core/services/preferences.js';
import { saveBotStatus, type BotState } from '@m28/core/services/bots.js';
import { telegramCodeRole, telegramRolesOf } from '@m28/core/services/linking.js';
import { setNotificationDispatcher } from '@m28/core/services/notifications.js';
import { lessonTelegramCard } from '@m28/core/services/online-lessons.js';
import { examTelegramCard } from '@m28/core/services/exams.js';
import { storagePath } from '@m28/core/lib/storage.js';
import { env } from './config.js';
import { applyBotProfile, ROLE_ICON, ROLE_LABEL } from './brand.js';
import { buildGeneralBot } from './general.js';
import { accountVerification } from './account-verify.js';
import { flushOutbox } from './outbox.js';
import { saveBotProfile } from '@m28/core/services/telegram-identity.js';
import { buildBot, TELEGRAM_TIMEOUT_SECONDS, type BotContext } from './handlers.js';
import { esc } from './format.js';
import { botIdOf, claimPolling, closePollingLocks } from './polling-lock.js';
import { buttonUrl, tidyMarkup } from './ui.js';
import { rsvpButtons } from './roles/meetings.js';
import { zoneTeacherButtons } from './roles/location.js';
import { chatButtons } from './roles/chat.js';
import { languageTransformer, sourceLabel } from './language.js';

/**
 * The Telegram bots of this process. Either one bot per role (BOT_<ROLE>_TOKEN), or one bot for every
 * role (TELEGRAM_BOT_TOKEN) that routes each user to their own role's menu — or both (a role with its
 * own token uses it). When every role has its own bot, TELEGRAM_BOT_TOKEN is the fifth one: the help
 * bot (general.ts). Every bot connects in the background and keeps retrying while Telegram cannot be
 * reached or another program uses the same token, and says why in plain Uzbek (logs, /health and the
 * website's "Tizim holati" panel). Tokens never leave this process and never appear in messages.
 */

type Runner = {
  /** "admin" … or "all" for the one-for-all bot, "general" for the help bot. */
  id: Role | 'all' | 'general';
  token: string;
  roles: Role[];
  shared: boolean;
  /** The bot that talks to Telegram (polling / webhook). */
  front: Bot<Context> | Bot<BotContext>;
  /** Role bots that handle updates; for a dedicated bot this is the front bot itself. */
  handlers: Map<Role, Bot<BotContext>>;
  username: string | null;
  state: BotState;
  error: string | null;
  stopped: boolean;
  /** Polling: another process of this database polls this bot; this one waits (polling-lock.ts). */
  standby: boolean;
};

const ROLE_TOKENS: Record<Role, string | undefined> = {
  admin: env.BOT_ADMIN_TOKEN,
  teacher: env.BOT_TEACHER_TOKEN,
  student: env.BOT_STUDENT_TOKEN,
  parent: env.BOT_PARENT_TOKEN,
};

const runners: Runner[] = [];
/** Which runner serves a role (for notifications and status). */
const byRole = new Map<Role, Runner>();

/** Path of a bot's webhook on this process's HTTP server (the reverse proxy routes it here). */
export const webhookPath = (id: Role | 'all' | 'general') => `/api/telegram/webhook/${id}`;

/**
 * The account bot (@user28_cod_bot, TELEGRAM_BOT_TOKEN), for /health — never the token: the help bot
 * while every role has its own bot, or (`shared`) the one bot that also serves the roles without one.
 * Either way it gives the one-time verification codes.
 */
export function generalSummary() {
  const r = runners.find((x) => x.id === 'general') ?? runners.find((x) => x.shared);
  return {
    configured: Boolean(r),
    state: r?.state ?? 'stopped',
    username: r?.username ?? null,
    problem: r?.error ?? null,
    standby: r?.standby ?? false,
    shared: r?.shared ?? false,
    roles: r?.shared ? [...r.roles] : [],
  };
}

/** What the bot's Telegram profile shows: its role, the one-for-all bot, or the help bot. */
const profileOf = (r: Runner): Role | 'shared' | 'general' => (r.shared ? 'shared' : r.id === 'general' ? 'general' : (r.id as Role));
const readyNote = (r: Runner) =>
  r.shared ? ` — umumiy bot: ${r.roles.map((x) => ROLE_LABEL[x]).join(', ')}` : r.id === 'general' ? ' — yordam boti (hisob, kirish, Telegramni ulash; kodni rol botiga yo‘naltiradi)' : '';

/** Safe summary for /health and logs — never includes tokens. */
export function botSummary() {
  return ROLES.map((role) => {
    const r = byRole.get(role);
    return { role, configured: Boolean(r), shared: r?.shared ?? false, state: r?.state ?? 'stopped', username: r?.username ?? null, error: r?.error ?? null, standby: r?.standby ?? false };
  });
}

/**
 * Writes the state of all four roles' bots to the database, where the website's admin panel reads it.
 * Writes run one after another, each with the state at that moment: bots connect at the same time, and
 * an older snapshot finishing last must not overwrite a newer one ("ulanmoqda…" after "running").
 */
let statusWrites: Promise<void> = Promise.resolve();
function publishStatus(startedAt?: Date): Promise<void> {
  const write = statusWrites.then(() => writeStatus(startedAt));
  statusWrites = write.catch(() => undefined);
  return write;
}

async function writeStatus(startedAt?: Date): Promise<void> {
  // A waiting process (another one polls its bots) leaves the panel to that one: its rows are not written,
  // nor — when it has a waiting bot — the roles it has no token for (the other process may have one).
  const waiting = runners.some((r) => r.standby);
  await saveBotStatus(
    botSummary()
      .filter((b) => !b.standby && (b.configured || !waiting))
      .map((b) => ({
        role: b.role,
        configured: b.configured,
        state: b.state,
        username: b.username,
        error: b.error,
        mode: b.shared ? `${env.TELEGRAM_MODE} · umumiy bot` : env.TELEGRAM_MODE,
      })),
    startedAt,
  );
}

const publishLater = () => {
  publishStatus().catch((err: unknown) => console.error('[bot] status update failed:', err instanceof Error ? err.message : err));
};

/**
 * A bot has just connected (at startup, or again after Telegram was unreachable): notifications that
 * could not be sent meanwhile go out now. Bots connect in the background, so the sweep that runs when
 * this process starts listening may come before any bot can send. One sweep at a time (rows are
 * claimed before sending, so nothing is sent twice anyway).
 */
let catchUp: Promise<void> = Promise.resolve();
function deliverMissed() {
  catchUp = catchUp.then(() => retryPendingTelegram()).catch((err: unknown) => console.error('[bot] missed notifications could not be sent:', err instanceof Error ? err.message : err));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tag = (r: Runner) => `[bot:${r.id}]`;

// ---------------------------------------------------------------- errors in plain words

type Problem = { message: string; retryMs: number | null };

/** What went wrong talking to Telegram, what to do, and whether retrying can help. */
export function describeTelegramError(err: unknown, attempt = 0): Problem {
  const problem = problemOf(err, attempt);
  // Network errors can quote the request URL, which contains the token: never let it reach a log or a page.
  return { ...problem, message: redactSecrets(problem.message, [...new Set(runners.map((r) => r.token))]) };
}

function problemOf(err: unknown, attempt: number): Problem {
  if (err instanceof GrammyError) {
    const raw = `${err.error_code} ${err.description}`;
    if (err.error_code === 401 || err.error_code === 404) {
      return { message: `Token noto‘g‘ri (${raw}) — @BotFather → /mybots → bot → API Token ni qaytadan nusxalab .env ga yozing`, retryMs: null };
    }
    if (err.error_code === 409) {
      return {
        message: `Bu token bilan boshqa joyda bot ishlab turibdi (${raw}) — boshqa kompyuter, server (hosting) yoki ikkinchi oynadagi dasturni to‘xtating. 30 soniyadan so‘ng qayta urinaman`,
        retryMs: 30_000,
      };
    }
    if (err.error_code === 429) {
      const wait = (err.parameters.retry_after ?? 10) * 1000;
      return { message: `Telegram so‘rovlarni vaqtincha chekladi (${raw})`, retryMs: wait };
    }
    if (err.error_code >= 500) return { message: `Telegram serverida vaqtinchalik nosozlik (${raw})`, retryMs: 15_000 };
    return { message: `Telegram so‘rovni rad etdi (${raw})`, retryMs: 60_000 };
  }
  if (err instanceof HttpError) {
    const cause = err.error as { code?: string; cause?: { code?: string }; message?: string } | undefined;
    const code = cause?.code ?? cause?.cause?.code ?? cause?.message ?? 'tarmoq xatosi';
    const retryMs = Math.min(120_000, 5_000 * 2 ** Math.min(attempt, 5));
    return {
      message: `Telegram serveriga ulanib bo‘lmadi (${code}) — internet, VPN yoki proksini tekshiring. ${Math.round(retryMs / 1000)} soniyadan so‘ng qayta urinaman`,
      retryMs,
    };
  }
  return { message: err instanceof Error ? err.message : String(err), retryMs: 30_000 };
}

// ---------------------------------------------------------------- one bot for every role

/** Telegram users who chose a role with /rol (when they have several linked). */
const chosenRole = new Map<number, Role>();

/**
 * The front of the one-for-all bot: finds the sender's role — the role of the /start code, the role
 * chosen with /rol, or the most recently linked one — and hands the update to that role's bot.
 */
export function buildSharedFront(token: string, roles: Role[], handlers: Map<Role, Bot<BotContext>>, opts: { botInfo?: UserFromGetMe; apiRoot?: string } = {}): Bot<Context> {
  const runner = { id: 'all', roles, handlers };
  const front = new Bot<Context>(token, { ...(opts.botInfo ? { botInfo: opts.botInfo } : {}), client: { apiRoot: opts.apiRoot ?? env.TELEGRAM_API_ROOT, timeoutSeconds: TELEGRAM_TIMEOUT_SECONDS } });
  // Keyboards without empty rows (Telegram rejects them), as in the role bots.
  front.api.config.use((prev, method, payload, signal) => prev(method, tidyMarkup(payload), signal));
  // The person's language (language.ts): what is sent, and Cyrillic button presses back to their labels.
  front.api.config.use(languageTransformer);
  front.use(async (ctx, next) => {
    const pressed = ctx.message?.text ? await sourceLabel(ctx.message.text) : undefined;
    if (pressed && ctx.message) ctx.message.text = pressed;
    await next();
  });
  front.use(async (ctx, next) => {
    // School records never go into groups.
    if (ctx.chat && ctx.chat.type !== 'private') return;
    await next();
  });
  // Linking a person's own Telegram (deep link «v_…», login/phone, code) comes before the menus.
  front.use(accountVerification());
  front.command('rol', async (ctx) => {
    const linked = ctx.from ? await telegramRolesOf(ctx.from.id, runner.roles) : [];
    if (linked.length < 2) {
      await ctx.reply(linked.length ? `Sizda bitta rol bor: ${ROLE_LABEL[linked[0]!]}.` : 'Avval hisobingizni ulang: saytda «Profil va Telegram» → «Telegramni ulash».');
      return;
    }
    const kb = new InlineKeyboard();
    for (const role of linked) kb.text(`${ROLE_ICON[role]} ${ROLE_LABEL[role]}`, `rol:${role}`).row();
    await ctx.reply('Qaysi rol bilan ishlaysiz?', { reply_markup: kb });
  });
  front.callbackQuery(/^rol:(admin|teacher|student|parent)$/, async (ctx) => {
    const role = ctx.match[1] as Role;
    const linked = await telegramRolesOf(ctx.from.id, runner.roles);
    if (!linked.includes(role)) {
      await ctx.answerCallbackQuery({ text: 'Bu rol sizga ulanmagan', show_alert: true });
      return;
    }
    chosenRole.set(ctx.from.id, role);
    await ctx.answerCallbackQuery();
    await ctx.reply(`✅ ${ROLE_ICON[role]} <b>${esc(ROLE_LABEL[role])}</b> tanlandi. Menyu uchun /menu ni bosing.`, { parse_mode: 'HTML' });
  });
  front.use(async (ctx) => {
    const role = await routeRole(ctx, runner.roles);
    const handler = runner.handlers.get(role);
    if (!handler) return;
    try {
      await handler.handleUpdate(ctx.update);
    } catch (err) {
      console.error(`[bot:all] ${role}:`, err instanceof Error ? err.message : err);
    }
  });
  return front;
}

async function routeRole(ctx: Context, roles: Role[]): Promise<Role> {
  const text = ctx.message?.text ?? '';
  const start = /^\/start(?:@\w+)?\s+(\S+)/.exec(text);
  if (start) {
    const codeRole = await telegramCodeRole(start[1]!);
    if (codeRole && roles.includes(codeRole)) return codeRole;
  }
  const from = ctx.from?.id;
  if (from) {
    const linked = await telegramRolesOf(from, roles);
    const chosen = chosenRole.get(from);
    if (chosen && linked.includes(chosen)) return chosen;
    if (linked[0]) return linked[0];
  }
  // Not linked: any role's bot answers with the "link your account" text of the shared bot.
  return roles[0]!;
}

// ---------------------------------------------------------------- start / stop

export type BotTokens = { shared?: string; roles: Partial<Record<Role, string>>; platform?: string };

/**
 * Which bots this process runs for the given tokens: one per role token; TELEGRAM_BOT_TOKEN serves the
 * roles without one — or, when every role has its own, it is the help bot (unless it repeats one of them).
 * A token that is the platform owner's bot (TELEGRAM_ADMIN_BOT_TOKEN, started by platform-bot.ts) is left
 * out: one Telegram bot cannot answer in two places — with webhooks whichever process calls setWebhook last
 * takes every update (a different one after each restart), with polling the two fight over getUpdates.
 */
export function planRunners(tokens: BotTokens = { shared: env.TELEGRAM_BOT_TOKEN, roles: ROLE_TOKENS, platform: env.TELEGRAM_ADMIN_BOT_TOKEN }): Runner[] {
  const list: Runner[] = [];
  const sharedRoles: Role[] = [];
  const platformToken = tokens.platform?.trim();
  const notPlatform = (token: string | undefined, name: string) => {
    if (!token || !platformToken || token.trim() !== platformToken) return token;
    console.warn(
      `[bot] ${name} TELEGRAM_ADMIN_BOT_TOKEN (platforma egasining boti) bilan bir xil — bu token bilan maktab boti ishga tushmadi (bitta bot ikki joyda ishlamaydi). @BotFather’da alohida bot oching va uning tokenini ${name} ga yozing`,
    );
    return undefined;
  };
  const sharedToken = notPlatform(tokens.shared, 'TELEGRAM_BOT_TOKEN');
  for (const role of ROLES) {
    const token = notPlatform(tokens.roles[role], `BOT_${role.toUpperCase()}_TOKEN`);
    if (token)
      list.push({ id: role, token, roles: [role], shared: false, front: buildBot(role, token), handlers: new Map(), username: null, state: 'stopped', error: null, stopped: false, standby: false });
    else if (sharedToken) sharedRoles.push(role);
  }
  if (sharedToken && sharedRoles.length) {
    const runner: Runner = {
      id: 'all',
      token: sharedToken,
      roles: sharedRoles,
      shared: true,
      front: null as unknown as Bot<Context>,
      handlers: new Map(),
      username: null,
      state: 'stopped',
      error: null,
      stopped: false,
      standby: false,
    };
    runner.front = buildSharedFront(runner.token, runner.roles, runner.handlers);
    list.push(runner);
  } else if (sharedToken) {
    // Every role has its own bot: the shared token becomes the help bot — unless it is one of theirs.
    if (ROLES.some((role) => tokens.roles[role] === sharedToken)) {
      console.warn('[bot:general] TELEGRAM_BOT_TOKEN rol botlaridan birining tokeni bilan bir xil — yordam boti ishga tushmadi (bitta bot ikki joyda ishlamaydi)');
    } else {
      list.push({
        id: 'general',
        token: sharedToken,
        roles: [],
        shared: false,
        front: buildGeneralBot(sharedToken),
        handlers: new Map(),
        username: null,
        state: 'stopped',
        error: null,
        stopped: false,
        standby: false,
      });
    }
  }
  for (const r of list) if (!r.shared && r.id !== 'general') r.handlers.set(r.id as Role, r.front as Bot<BotContext>);
  return list;
}

function plan(): Runner[] {
  const list = planRunners();
  for (const r of list) for (const role of r.roles) byRole.set(role, r);
  return list;
}

/** The role bots behind the one-for-all bot (they only handle updates; the front talks to Telegram). */
export function sharedRoleBots(token: string, roles: Role[], botInfo: UserFromGetMe, apiRoot?: string): Map<Role, Bot<BotContext>> {
  return new Map(roles.map((role) => [role, buildBot(role, token, { botInfo, apiRoot, shared: true })]));
}

/** Role bots of the one-for-all bot, created once its identity (getMe) is known. */
function ensureHandlers(r: Runner, me: UserFromGetMe): void {
  if (!r.shared || r.handlers.size) return;
  for (const [role, bot] of sharedRoleBots(r.token, r.roles, me)) r.handlers.set(role, bot);
}

function report(r: Runner, problem: Problem) {
  if (r.error !== problem.message) console.error(`${tag(r)} ${problem.message}`);
  r.state = 'error';
  r.error = problem.message;
  publishLater();
}

/** Connects, then polls; on trouble explains it and tries again (except for a wrong token). */
async function runPolling(r: Runner): Promise<void> {
  for (let attempt = 0; !r.stopped && !r.standby; attempt++) {
    try {
      const me = await r.front.api.getMe();
      r.front.botInfo = me;
      r.username = me.username;
      if (r.token === env.TELEGRAM_BOT_TOKEN) void saveBotProfile('account', me.username).catch(() => undefined);
      ensureHandlers(r, me);
      void applyBotProfile(r.front.api, profileOf(r), me.id);
      // Polling and a webhook cannot coexist (an old deployment may have left one).
      await r.front.api.deleteWebhook();
      // Another process took this bot over meanwhile (polling-lock.ts): it polls, this one waits.
      if (r.stopped || r.standby) return;
      await r.front.start({
        allowed_updates: ['message', 'edited_message', 'callback_query'],
        onStart: () => {
          r.state = 'running';
          r.error = null;
          attempt = 0;
          console.log(`${tag(r)} @${r.username} ready (polling)${readyNote(r)}`);
          publishLater();
          deliverMissed();
        },
      });
      if (r.stopped || r.standby) return;
    } catch (err) {
      if (r.stopped || r.standby) return;
      const problem = describeTelegramError(err, attempt);
      report(r, problem);
      if (problem.retryMs === null) return;
      await sleep(problem.retryMs);
    }
  }
}

async function runWebhook(r: Runner, http: FastifyInstance): Promise<void> {
  const path = webhookPath(r.id);
  // Long work (a file download, a PDF) must not make Telegram retry the update: after 9 s the
  // request is answered and the handler keeps running; update ids are processed once anyway.
  http.post(path, webhookCallback(r.front as Bot<Context>, 'fastify', { secretToken: env.TELEGRAM_WEBHOOK_SECRET, onTimeout: 'return', timeoutMilliseconds: 9_000 }));
  for (let attempt = 0; !r.stopped; attempt++) {
    try {
      const me = await r.front.api.getMe();
      r.front.botInfo = me;
      r.username = me.username;
      if (r.token === env.TELEGRAM_BOT_TOKEN) void saveBotProfile('account', me.username).catch(() => undefined);
      ensureHandlers(r, me);
      void applyBotProfile(r.front.api, profileOf(r), me.id);
      await r.front.api.setWebhook(`${env.TELEGRAM_WEBHOOK_BASE_URL}${path}`, {
        secret_token: env.TELEGRAM_WEBHOOK_SECRET,
        allowed_updates: ['message', 'edited_message', 'callback_query'],
        drop_pending_updates: false,
      });
      r.state = 'running';
      r.error = null;
      console.log(`${tag(r)} @${r.username} ready (webhook)${readyNote(r)}`);
      publishLater();
      deliverMissed();
      return;
    } catch (err) {
      const problem = describeTelegramError(err, attempt);
      report(r, problem);
      if (problem.retryMs === null) return;
      await sleep(problem.retryMs);
    }
  }
}

/** Plans the bots from the tokens and connects them in the background (never blocks startup). */
export async function startBots(http: FastifyInstance): Promise<void> {
  const startedAt = new Date();
  if (env.TELEGRAM_MODE === 'off' || !(env.TELEGRAM_BOT_TOKEN || ROLES.some((r) => ROLE_TOKENS[r]))) {
    console.log(
      env.TELEGRAM_MODE === 'off'
        ? '[bot] TELEGRAM_MODE=off — botlar o‘chiq'
        : '[bot] token yo‘q — botlar o‘chiq. bot/.env ga TELEGRAM_BOT_TOKEN=… (bitta bot hamma rollar uchun) yoki BOT_ADMIN_TOKEN=…, BOT_TEACHER_TOKEN=…, BOT_STUDENT_TOKEN=…, BOT_PARENT_TOKEN=… yozing',
    );
    await publishStatus(startedAt);
    return;
  }
  runners.push(...plan());
  for (const r of runners) {
    r.front.catch((err) => console.error(`${tag(r)} handler error:`, err.error instanceof Error ? err.error.message : err.error));
    r.state = 'stopped';
    r.error = 'ulanmoqda…';
    if (env.TELEGRAM_MODE === 'polling' && !(await mayPoll(r))) {
      enterStandby(r);
      continue;
    }
    void (env.TELEGRAM_MODE === 'webhook' ? runWebhook(r, http) : runPolling(r));
  }
  if (env.TELEGRAM_MODE === 'polling') {
    lockWatch = setInterval(() => void watchPollingLocks(), POLLING_LOCK_CHECK_MS);
    lockWatch.unref();
  }
  setNotificationDispatcher(deliverToTelegram);
  await publishStatus(startedAt);
}

// ---------------------------------------------------------------- one polling process per bot

/** How often a waiting process asks whether it may take over (and a polling one checks it still may). */
const POLLING_LOCK_CHECK_MS = 10_000;
let lockWatch: NodeJS.Timeout | null = null;

const STANDBY_MESSAGE = `bu bot shu bazaga ulangan boshqa jarayonda ishlab turibdi — bu jarayon unga ulanmadi (ikkalasi Telegram’da bir-biriga xalaqit bermasin). O‘sha jarayon to‘xtasa, ${POLLING_LOCK_CHECK_MS / 1000} soniya ichida o‘zim ulanaman`;

/** Whether this process may poll the runner's bot. A database that cannot answer does not stop the bot. */
async function mayPoll(r: Runner): Promise<boolean> {
  const id = botIdOf(r.token);
  if (id === null) return true; // not a token: Telegram rejects it with a clear message
  return claimPolling(id).catch((err: unknown) => {
    console.error(`${tag(r)} polling lock unavailable:`, err instanceof Error ? err.message : err);
    return true;
  });
}

function enterStandby(r: Runner) {
  r.standby = true;
  r.state = 'stopped';
  r.error = STANDBY_MESSAGE;
  console.log(`${tag(r)} ${r.error}`);
}

/** Waiting bots take over when the other process has stopped; a polling bot whose lock went to another process stops. */
async function watchPollingLocks(): Promise<void> {
  for (const r of runners) {
    if (r.stopped) continue;
    const id = botIdOf(r.token);
    if (id === null) continue;
    const ours = await claimPolling(id).catch(() => null);
    if (ours === null) continue; // the database did not answer: nothing changes until it does
    if (r.standby && ours) {
      r.standby = false;
      r.error = 'ulanmoqda…';
      console.log(`${tag(r)} boshqa jarayon to‘xtadi — endi bu jarayon ulanmoqda`);
      void runPolling(r);
    } else if (!r.standby && !ours) {
      enterStandby(r);
      if (r.front.isRunning()) await r.front.stop().catch(() => undefined);
    }
  }
}

export async function stopBots(): Promise<void> {
  setNotificationDispatcher(null);
  if (lockWatch) clearInterval(lockWatch);
  lockWatch = null;
  for (const r of runners) r.stopped = true;
  await Promise.all(runners.map(async (r) => (r.front.isRunning() ? r.front.stop().catch(() => undefined) : undefined)));
  for (const r of runners) r.state = 'stopped';
  await publishStatus().catch(() => undefined);
  // Only now: another waiting process takes over once the locks are released.
  await closePollingLocks();
}

// ---------------------------------------------------------------- notifications

/** The platform bot (platform-bot.ts) delivers the platform owner's notifications while it runs. */
type PlatformSender = (chatId: number, html: string) => Promise<void>;
let platformSender: PlatformSender | null = null;
export function setPlatformSender(fn: PlatformSender | null) {
  platformSender = fn;
}

type LessonCard = Awaited<ReturnType<typeof lessonTelegramCard>>;
/** Telegram's file_id of a lesson video already sent by a bot: the same video is not uploaded again. */
const sentVideos = new Map<string, string>();
const LESSON_LINK = /^\/app\/lessons\/([0-9a-f-]{36})$/;

/**
 * «ONLAYN DARS» as the template asks: the lesson's lines (its state at sending time), the link to the
 * lesson page on the platform, and the video itself when the Bot API can take it (MP4 up to 50 MB) —
 * otherwise, or when sending the video fails, the message with the link.
 */
async function sendLessonCard(api: Api, botKey: string, chatId: number, title: string, card: NonNullable<LessonCard>, kind = 'lesson.online') {
  const heading = title === 'Onlayn dars' ? 'ONLAYN DARS' : title.toUpperCase();
  const page = `${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}${card.path}`;
  const url = buttonUrl(page);
  // A live stream opens from the lesson's page on the platform (the room needs the person's sign-in).
  // Before the start the page waits and opens the stream by itself when the teacher goes on air.
  const action = kind === 'lesson.live' || kind === 'lesson.soon' ? '🔴 Jonli darsga kirish' : kind === 'lesson.recording' ? '⏺ Dars yozuvini ko‘rish' : '▶️ Darsni ko‘rish';
  const text = [`<b>${esc(heading)}</b>`, '', ...card.lines.map(([k, v]) => `${esc(k)}: <b>${esc(v)}</b>`), '', `${action.slice(action.indexOf(' ') + 1)}: ${esc(page)}`].join('\n');
  const reply_markup = url ? new InlineKeyboard().url(action, url) : undefined;
  if (card.video && heading === 'ONLAYN DARS') {
    const key = `${botKey}:${card.path}`;
    try {
      const sent = await api.sendVideo(chatId, sentVideos.get(key) ?? new InputFile(storagePath(card.video.storageKey), card.video.name), {
        caption: text,
        parse_mode: 'HTML',
        reply_markup,
        supports_streaming: true,
        protect_content: true,
      });
      if (sent.video?.file_id) sentVideos.set(key, sent.video.file_id);
      return;
    } catch (err) {
      if (err instanceof GrammyError && err.error_code === 403) throw err;
      sentVideos.delete(key);
      console.error('[bot] lesson video not sent — the link goes instead:', err instanceof Error ? err.message : err);
    }
  }
  await api.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup, link_preview_options: { is_disabled: true } });
}

const MEETING_LINK = /^\/app\/meetings\/([0-9a-f-]{36})$/;
const CHAT_LINK = /^\/app\/chat\/([0-9a-f-]{36})$/;
/** «Maktab hududidan chiqdi — ruxsat bilanmi?» to the homeroom teacher: the exit's id is in the link (services/school-zone.ts). */
const ZONE_TEACHER_LINK = /^\/app\/zone-exits\?exit=([0-9a-f-]{36})$/;

/**
 * A parents' meeting message: the class, the day, the start and the topic (in the body), «Qatnashaman» /
 * «Bandman» under an invitation, and «Majlisga qo‘shilish» (or «Yozuvni ko‘rish») to the meeting's page.
 */
export function meetingCard(kind: string, title: string, body: string, meetingId: string) {
  const page = `${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}/app/meetings/${meetingId}`;
  const url = buttonUrl(page);
  const kb = new InlineKeyboard();
  if (kind === 'meeting.invite' || kind === 'meeting.changed') kb.row(...rsvpButtons(meetingId));
  const action = kind === 'meeting.recording' || kind === 'meeting.reminder' ? '▶️ Yozuvni ko‘rish' : kind === 'meeting.cancelled' ? null : '🎥 Majlisga qo‘shilish';
  if (action && url) kb.row().url(action, url);
  const text = [`<b>${esc(title.toLocaleUpperCase('uz'))}</b>`, '', esc(body), ...(action ? ['', `${action.slice(action.indexOf(' ') + 1)}: ${esc(page)}`] : [])].join('\n');
  return { text, reply_markup: kb.inline_keyboard.some((r) => r.length) ? kb : undefined };
}

async function sendMeetingCard(api: Api, chatId: number, kind: string, title: string, body: string, meetingId: string) {
  const card = meetingCard(kind, title, body, meetingId);
  await api.sendMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.reply_markup, link_preview_options: { is_disabled: true } });
}

type ExamCard = Awaited<ReturnType<typeof examTelegramCard>>;
const EXAM_LINK = /^\/app\/exams\/([0-9a-f-]{36})$/;

/** Notification kinds shown as a test's Telegram card (with a button to the test). */
const EXAM_CARD_KINDS = new Set(['exam.new', 'exam.moved', 'exam.opened', 'exam.closing']);

/**
 * «YANGI TEST REJALASHTIRILDI», «TEST VAQTI O‘ZGARDI», «TEST BOSHLANDI» or «TESTNING TUGASHIGA N DAQIQA
 * QOLDI»: the card as it is when sent, and a button to the test.
 */
async function sendExamCard(send: PlatformSender, api: Api | null, chatId: number, kind: string, title: string, card: NonNullable<ExamCard>) {
  const heading = kind === 'exam.moved' ? 'TEST VAQTI O‘ZGARDI' : kind === 'exam.opened' ? 'TEST BOSHLANDI' : kind === 'exam.closing' ? title.toLocaleUpperCase('uz') : card.heading;
  const page = `${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}${card.path}`;
  const url = buttonUrl(page);
  const note = kind === 'exam.closing' ? ['', '⏳ Siz bu testni hali topshirmadingiz.'] : [];
  const button = kind === 'exam.opened' ? '📝 Testni boshlash' : '📝 Testni ochish';
  const text = [
    `<b>${esc(heading)}</b>`,
    '',
    ...card.lines.map(([k, v]) => `${esc(k)}: <b>${esc(v)}</b>`),
    ...note,
    '',
    `${kind === 'exam.opened' ? 'Testni boshlash' : 'Testni ochish'}: ${esc(page)}`,
  ].join('\n');
  if (api) await api.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup: url ? new InlineKeyboard().url(button, url) : undefined, link_preview_options: { is_disabled: true } });
  else await send(chatId, text);
}

/**
 * Send pending notifications to linked Telegram chats (each user's own role bot). Platform mode: one
 * delivery worker for every school's notifications (it reads them by id and writes nothing of a school's
 * own; docs/MULTI_SCHOOL.md).
 */
export function deliverToTelegram(ids: string[]): Promise<void> {
  return asPlatform(() => deliver(ids));
}

async function deliver(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const rows = await db
    .select({
      id: notifications.id,
      userId: notifications.userId,
      kind: notifications.kind,
      title: notifications.title,
      body: notifications.body,
      link: notifications.link,
      chatId: telegramAccounts.chatId,
      role: users.role,
      accountId: telegramAccounts.id,
    })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))
    .innerJoin(telegramAccounts, and(eq(telegramAccounts.userId, users.id), eq(telegramAccounts.bot, users.role)))
    .where(and(inArray(notifications.id, ids), isNull(notifications.telegramSentAt)));
  // Categories a person muted for Telegram (services/preferences.ts); they stay in the app list.
  const allowed = await telegramAllowed(rows.map((n) => ({ userId: n.userId, kind: n.kind })));
  const cards = new Map<string, LessonCard>();
  const examCards = new Map<string, ExamCard>();

  for (const n of rows) {
    // The platform owner's messages go through the platform bot (platform-bot.ts), never a role bot.
    const r = isSchoolRole(n.role) ? byRole.get(n.role) : undefined;
    const send: PlatformSender | null =
      r && r.state === 'running' ? async (chat, html) => void (await r.front.api.sendMessage(chat, html, { parse_mode: 'HTML' })) : n.role === 'super_admin' ? platformSender : null;
    if (!send) continue;
    const muted = !allowed.has(`${n.userId}|${n.kind}`);
    // Claim the row first so concurrent dispatchers never double-send (a muted one is closed without sending).
    const claimed = await db
      .update(notifications)
      .set({ telegramSentAt: new Date() })
      .where(and(eq(notifications.id, n.id), isNull(notifications.telegramSentAt)))
      .returning({ id: notifications.id });
    if (claimed.length === 0 || muted) continue;
    try {
      const lessonId = n.kind.startsWith('lesson.') && n.link ? LESSON_LINK.exec(n.link)?.[1] : undefined;
      if (lessonId && !cards.has(lessonId)) cards.set(lessonId, await lessonTelegramCard(lessonId));
      const card = lessonId ? cards.get(lessonId) : null;
      const examId = EXAM_CARD_KINDS.has(n.kind) && n.link ? EXAM_LINK.exec(n.link)?.[1] : undefined;
      if (examId && !examCards.has(examId)) examCards.set(examId, await examTelegramCard(examId));
      const examCard = examId ? examCards.get(examId) : null;
      const meetingId = n.kind.startsWith('meeting.') && n.link ? MEETING_LINK.exec(n.link)?.[1] : undefined;
      const chatConversationId = n.kind === 'chat.message' && n.link ? CHAT_LINK.exec(n.link)?.[1] : undefined;
      const zoneExitId = n.kind === 'location.zone_teacher' && n.link ? ZONE_TEACHER_LINK.exec(n.link)?.[1] : undefined;
      if (zoneExitId && r && r.state === 'running')
        await r.front.api.sendMessage(n.chatId, `<b>${esc(n.title)}</b>\n${esc(n.body)}`, { parse_mode: 'HTML', reply_markup: new InlineKeyboard().row(...zoneTeacherButtons(zoneExitId)) });
      else if (card && r && r.state === 'running') await sendLessonCard(r.front.api, r.token.split(':')[0] ?? n.role, n.chatId, n.title, card, n.kind);
      else if (examCard) await sendExamCard(send, r && r.state === 'running' ? r.front.api : null, n.chatId, n.kind, n.title, examCard);
      else if (meetingId && r && r.state === 'running') await sendMeetingCard(r.front.api, n.chatId, n.kind, n.title, n.body, meetingId);
      else if (chatConversationId && r && r.state === 'running')
        await r.front.api.sendMessage(n.chatId, `<b>${esc(n.title)}</b>\n${esc(n.body)}`, { parse_mode: 'HTML', reply_markup: chatButtons(chatConversationId) });
      else await send(n.chatId, `<b>${esc(n.title)}</b>\n${esc(n.body)}`);
    } catch (err) {
      if (err instanceof GrammyError && err.error_code === 403) {
        // User blocked the bot: unlink so we stop trying.
        await db.delete(telegramAccounts).where(eq(telegramAccounts.id, n.accountId));
      } else {
        // Transient failure: release the claim for the retry job.
        await db.update(notifications).set({ telegramSentAt: null }).where(eq(notifications.id, n.id));
        console.error(`[bot:${n.role}] send failed:`, err instanceof Error ? err.message : err);
      }
    }
    await sleep(45); // stay well under Telegram's global rate limits
  }
}

/** Deliver notifications not yet sent from the last 6 hours (missed announcements, retries). */
export async function retryPendingTelegram(): Promise<void> {
  if (!runners.some((r) => r.state === 'running') && !platformSender) return;
  const rows = await asPlatform(() =>
    db
      .select({ id: notifications.id })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.userId))
      .innerJoin(telegramAccounts, and(eq(telegramAccounts.userId, users.id), eq(telegramAccounts.bot, users.role)))
      .where(and(isNull(notifications.telegramSentAt), gt(notifications.createdAt, new Date(Date.now() - 6 * 3_600_000))))
      .limit(500),
  );
  await deliverToTelegram(rows.map((r) => r.id));
}

/** The account bot (TELEGRAM_BOT_TOKEN) sends what is queued for it — «linked», «unlinked». */
export async function flushAccountOutbox(): Promise<void> {
  const r = runners.find((x) => x.token === env.TELEGRAM_BOT_TOKEN && x.state === 'running');
  if (r) await flushOutbox('account', r.front.api);
}
