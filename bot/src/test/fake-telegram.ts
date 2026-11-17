/**
 * A local stand-in for the Telegram Bot API (TEST ONLY). It speaks the same HTTP protocol as
 * api.telegram.org — JSON and multipart requests, long-polling getUpdates, file downloads — and
 * validates requests the way Telegram does (HTML entities, message/caption/callback limits, empty
 * keyboard rows), so the real bots can be exercised end to end without network or real tokens.
 * Every call is recorded for assertions.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';

export type Call = {
  token: string;
  method: string;
  payload: Record<string, any>;
  files: Record<string, { name: string; data: Buffer }>;
  at: number;
  result?: unknown;
  error?: string;
  forced?: boolean;
};
type BotIdentity = { id: number; username: string; first_name: string };
type StoredTgFile = { data: Buffer; name: string; mime: string };
type SentMessage = { message_id: number; chat: { id: number; type: 'private' }; text?: string; caption?: string; reply_markup?: unknown; token: string };

const ALLOWED_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'span', 'tg-spoiler', 'a', 'tg-emoji', 'code', 'pre', 'blockquote']);

/** Telegram's HTML parse mode rules: only supported tags, balanced, and escaped `<`, `>`, `&`. */
export function checkTelegramHtml(s: string): string | null {
  const stack: string[] = [];
  for (let i = 0; i < s.length; ) {
    const ch = s[i];
    if (ch === '<') {
      const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[a-zA-Z-]+(?:="[^"<>]*")?)*)\s*>/.exec(s.slice(i, i + 300));
      if (!m) return `Bad Request: can't parse entities: unexpected '<' at offset ${i}`;
      const tag = m[2]!.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) return `Bad Request: can't parse entities: unsupported start tag "${tag}" at offset ${i}`;
      if (m[1]) {
        if (stack.pop() !== tag) return `Bad Request: can't parse entities: can't find end tag corresponding to start tag "${tag}"`;
      } else stack.push(tag);
      i += m[0].length;
      continue;
    }
    if (ch === '>') return `Bad Request: can't parse entities: unexpected '>' at offset ${i}`;
    if (ch === '&' && !/^&(lt|gt|amp|quot|#\d{1,7}|#x[0-9a-fA-F]{1,6});/.test(s.slice(i, i + 12))) return `Bad Request: can't parse entities: unsupported entity at offset ${i}`;
    i++;
  }
  if (stack.length) return `Bad Request: can't parse entities: can't find end tag corresponding to start tag "${stack.at(-1)}"`;
  return null;
}

/** Visible text length after HTML parsing (what Telegram limits to 4096 / 1024). */
function visibleLength(s: string, html: boolean): number {
  if (!html) return [...s].length;
  const t = s
    .replace(/<[^>]+>/g, '')
    .replace(/&(lt|gt|amp|quot);/g, 'x')
    .replace(/&#x?[0-9a-fA-F]+;/g, 'x');
  return [...t].length;
}

function checkMarkup(markup: unknown): string | null {
  if (markup == null) return null;
  const rm = (typeof markup === 'string' ? JSON.parse(markup) : markup) as { inline_keyboard?: unknown[][]; keyboard?: unknown[][] };
  const rows = rm.inline_keyboard ?? rm.keyboard;
  if (!rows) return null;
  if (!Array.isArray(rows)) return 'Bad Request: keyboard must be an array';
  for (const row of rows) {
    if (!Array.isArray(row) || row.length === 0) return 'Bad Request: keyboard rows must be non-empty arrays of buttons';
    for (const b of row as { text?: string; callback_data?: string; url?: string }[]) {
      const text = typeof b === 'string' ? b : b.text;
      if (!text) return 'Bad Request: button text must be non-empty';
      if (rm.inline_keyboard) {
        // Exactly one action per button; Telegram refuses URLs without a real domain (localhost, bare IPs).
        if (b.url !== undefined) {
          if (b.callback_data !== undefined) return 'Bad Request: inline button with both url and callback_data';
          const host = /^(?:https?):\/\/([^/:?#]+)/i.exec(b.url)?.[1]?.toLowerCase() ?? '';
          if (!host.includes('.') || /^[\d.]+$/.test(host) || host.endsWith('.localhost')) return `Bad Request: BUTTON_URL_INVALID (${b.url})`;
          continue;
        }
        if (!b.callback_data) return 'Bad Request: inline button without callback_data';
        if (Buffer.byteLength(b.callback_data) > 64) return `Bad Request: BUTTON_DATA_INVALID (${b.callback_data})`;
      }
    }
  }
  if (rm.inline_keyboard && rows.flat().length > 100) return 'Bad Request: too many inline buttons';
  return null;
}

/** Minimal multipart/form-data parser (grammY writes unquoted file names). */
function parseMultipart(body: Buffer, contentType: string) {
  const boundary = /boundary=([^;]+)/.exec(contentType)?.[1];
  const fields: Record<string, string> = {};
  const files: Record<string, { name: string; data: Buffer }> = {};
  if (!boundary) return { fields, files };
  const delim = Buffer.from(`--${boundary}`);
  let pos = body.indexOf(delim);
  while (pos !== -1) {
    const start = pos + delim.length;
    if (body.subarray(start, start + 2).toString() === '--') break;
    const next = body.indexOf(delim, start);
    if (next === -1) break;
    const part = body.subarray(start + 2, next - 2); // skip CRLF after delimiter and before next
    const headEnd = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, headEnd).toString('utf8');
    const data = part.subarray(headEnd + 4);
    const name = /name="([^"]+)"/i.exec(head)?.[1];
    const filename = /filename="?([^"\r\n]+)"?/i.exec(head)?.[1];
    if (name) {
      if (filename !== undefined) files[name] = { name: filename, data: Buffer.from(data) };
      else fields[name] = data.toString('utf8');
    }
    pos = next;
  }
  return { fields, files };
}

const JSON_FIELDS = new Set(['reply_markup', 'allowed_updates', 'commands', 'entities', 'caption_entities', 'link_preview_options', 'reply_parameters', 'media']);
const parseField = (k: string, v: string) => (JSON_FIELDS.has(k) && /^[[{]/.test(v.trim()) ? JSON.parse(v) : v);

/** The inline keyboard of a sent message as Telegram returns it (a message's reply keyboard is not returned). */
function inlineMarkup(raw: unknown): { reply_markup?: { inline_keyboard: unknown[][] } } {
  if (!raw) return {};
  const m = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { inline_keyboard?: unknown[][] };
  return Array.isArray(m.inline_keyboard) ? { reply_markup: { inline_keyboard: m.inline_keyboard } } : {};
}

export class FakeTelegram {
  readonly calls: Call[] = [];
  private server: Server | null = null;
  private bots = new Map<string, BotIdentity>();
  private queues = new Map<string, unknown[]>();
  private waiters = new Map<string, () => void>();
  private files = new Map<string, StoredTgFile & { path: string }>();
  private sent = new Map<number, SentMessage>();
  private callbacks = new Map<string, { token: string | null; answered: number }>();
  private nextUpdateId = 1000;
  private nextMessageId = 1;
  private closed = false;
  apiRoot = '';
  private failures: { match: (c: Call) => boolean; code: number; description: string }[] = [];
  /** Makes the next matching call fail (e.g. a user who blocked the bot → 403). */
  failOnce(match: (c: Call) => boolean, code: number, description: string) {
    this.failures.push({ match, code, description });
  }

  registerBot(token: string, identity: BotIdentity) {
    this.bots.set(token, identity);
  }

  async start(port = 0): Promise<string> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server!.listen(port, '127.0.0.1', resolve));
    const addr = this.server.address();
    this.apiRoot = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : port}`;
    return this.apiRoot;
  }

  async close() {
    this.closed = true;
    for (const w of this.waiters.values()) w();
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server?.closeAllConnections?.();
  }

  // ---------------- Simulated users ----------------

  /** Registers a file "on Telegram's servers" so the bot can getFile + download it. */
  addFile(data: Buffer, name: string, mime = 'application/octet-stream'): string {
    const fileId = `F${randomBytes(9).toString('hex')}`;
    this.files.set(fileId, { data, name, mime, path: `documents/${fileId}_${name.replace(/[^\w.-]/g, '_')}` });
    return fileId;
  }

  private user(userId: number) {
    return { id: userId, is_bot: false, first_name: `User${userId}`, language_code: 'uz' };
  }
  private chat(userId: number) {
    return { id: userId, type: 'private' as const, first_name: `User${userId}` };
  }

  textUpdate(userId: number, text: string, opts: { chatType?: 'private' | 'group' } = {}) {
    const chat = opts.chatType === 'group' ? { id: -100 - userId, type: 'group' as const, title: 'Guruh' } : this.chat(userId);
    const cmd = /^\/[a-z_]+/.exec(text);
    return {
      update_id: this.nextUpdateId++,
      message: {
        message_id: this.nextMessageId++,
        date: Math.floor(Date.now() / 1000),
        chat,
        from: this.user(userId),
        text,
        ...(cmd ? { entities: [{ type: 'bot_command', offset: 0, length: cmd[0].length }] } : {}),
      },
    };
  }

  documentUpdate(userId: number, data: Buffer, fileName: string, mime: string, caption?: string) {
    const fileId = this.addFile(data, fileName, mime);
    return {
      update_id: this.nextUpdateId++,
      message: {
        message_id: this.nextMessageId++,
        date: Math.floor(Date.now() / 1000),
        chat: this.chat(userId),
        from: this.user(userId),
        document: { file_id: fileId, file_unique_id: `U${fileId}`, file_name: fileName, mime_type: mime, file_size: data.length },
        ...(caption ? { caption } : {}),
      },
    };
  }

  photoUpdate(userId: number, data: Buffer, opts: { caption?: string; mediaGroupId?: string } = {}) {
    const fileId = this.addFile(data, 'photo.jpg', 'image/jpeg');
    return {
      update_id: this.nextUpdateId++,
      message: {
        message_id: this.nextMessageId++,
        date: Math.floor(Date.now() / 1000),
        chat: this.chat(userId),
        from: this.user(userId),
        photo: [
          { file_id: `${fileId}s`, file_unique_id: `U${fileId}s`, width: 90, height: 90, file_size: 1000 },
          { file_id: fileId, file_unique_id: `U${fileId}`, width: 1280, height: 960, file_size: data.length },
        ],
        ...(opts.caption ? { caption: opts.caption } : {}),
        ...(opts.mediaGroupId ? { media_group_id: opts.mediaGroupId } : {}),
      },
    };
  }

  /** A location the user sends: a one-off point, or the first message of a live location (`livePeriod` s). */
  locationUpdate(userId: number, lat: number, lng: number, opts: { livePeriod?: number; accuracy?: number } = {}) {
    const messageId = this.nextMessageId++;
    return {
      update_id: this.nextUpdateId++,
      message: {
        message_id: messageId,
        date: Math.floor(Date.now() / 1000),
        chat: this.chat(userId),
        from: this.user(userId),
        location: { latitude: lat, longitude: lng, ...(opts.livePeriod ? { live_period: opts.livePeriod } : {}), ...(opts.accuracy ? { horizontal_accuracy: opts.accuracy } : {}) },
      },
    };
  }

  /** Telegram moves a live location by editing that message. */
  liveLocationEdit(userId: number, messageId: number, lat: number, lng: number, livePeriod = 900) {
    return {
      update_id: this.nextUpdateId++,
      edited_message: {
        message_id: messageId,
        date: Math.floor(Date.now() / 1000) - 60,
        edit_date: Math.floor(Date.now() / 1000),
        chat: this.chat(userId),
        from: this.user(userId),
        location: { latitude: lat, longitude: lng, live_period: livePeriod },
      },
    };
  }

  /** A button press on a message the bot sent earlier (its text/caption is included like Telegram does). */
  callbackUpdate(userId: number, data: string, messageId?: number) {
    const sent = messageId ? this.sent.get(messageId) : undefined;
    const id = `cb${this.nextUpdateId}`;
    this.callbacks.set(id, { token: sent?.token ?? null, answered: 0 });
    return {
      update_id: this.nextUpdateId++,
      callback_query: {
        id,
        from: this.user(userId),
        chat_instance: `ci${userId}`,
        data,
        message: {
          message_id: messageId ?? this.nextMessageId++,
          date: Math.floor(Date.now() / 1000),
          chat: this.chat(userId),
          ...(sent?.text !== undefined ? { text: sent.text } : sent?.caption !== undefined ? { caption: sent.caption, document: { file_id: 'x', file_unique_id: 'x' } } : { text: '' }),
          // Like Telegram: the pressed message comes with its inline keyboard.
          ...inlineMarkup(sent?.reply_markup),
        },
      },
    };
  }

  /** Finds a button the bot currently shows in a chat (newest message first) by its text. */
  findButton(token: string, chatId: number, match: string | RegExp): { data: string; messageId: number; text: string } | null {
    const ids = [...this.sent.keys()].sort((a, b) => b - a);
    for (const id of ids) {
      const m = this.sent.get(id)!;
      if (m.token !== token || m.chat.id !== chatId) continue;
      const kb = (m.reply_markup as { inline_keyboard?: { text: string; callback_data?: string }[][] } | undefined)?.inline_keyboard;
      for (const b of kb?.flat() ?? []) {
        // A link button opens a page in Telegram; it sends the bot nothing.
        if (b.callback_data === undefined) continue;
        if (typeof match === 'string' ? b.text.includes(match) : match.test(b.text)) return { data: b.callback_data, messageId: id, text: b.text };
      }
    }
    return null;
  }

  /** Link buttons (text and address) shown in a chat, newest message first. */
  urlButtons(token: string, chatId: number): { text: string; url: string }[] {
    const ids = [...this.sent.keys()].sort((a, b) => b - a);
    const out: { text: string; url: string }[] = [];
    for (const id of ids) {
      const m = this.sent.get(id)!;
      if (m.token !== token || m.chat.id !== chatId) continue;
      const kb = (m.reply_markup as { inline_keyboard?: { text: string; url?: string }[][] } | undefined)?.inline_keyboard;
      for (const b of kb?.flat() ?? []) if (b.url) out.push({ text: b.text, url: b.url });
    }
    return out;
  }

  /** Buttons currently shown in a chat (all messages, newest first). */
  buttons(token: string, chatId: number): string[] {
    const ids = [...this.sent.keys()].sort((a, b) => b - a);
    const out: string[] = [];
    for (const id of ids) {
      const m = this.sent.get(id)!;
      if (m.token !== token || m.chat.id !== chatId) continue;
      const kb = (m.reply_markup as { inline_keyboard?: { text: string }[][] } | undefined)?.inline_keyboard;
      for (const b of kb?.flat() ?? []) out.push(b.text);
    }
    return out;
  }

  /** Button presses that were never answered (the user would see an endless spinner). */
  unansweredCallbacks = () => [...this.callbacks.entries()].filter(([, v]) => v.answered === 0).map(([k]) => k);
  clearCallbacks = () => this.callbacks.clear();

  /** Queues an update for a polling bot (getUpdates). */
  push(token: string, update: unknown) {
    const q = this.queues.get(token) ?? [];
    q.push(update);
    this.queues.set(token, q);
    this.waiters.get(token)?.();
  }

  // ---------------- Assertions ----------------

  mark = () => this.calls.length;

  /** Calls since `from` (index) for a token, optionally filtered by method. */
  since(from: number, token?: string, methods?: string[]) {
    return this.calls.slice(from).filter((c) => (!token || c.token === token) && (!methods || methods.includes(c.method)));
  }

  /** Text of outgoing messages (text or caption) since `from`. */
  texts(from: number, token?: string): string[] {
    return this.since(from, token, ['sendMessage', 'sendPhoto', 'sendDocument', 'sendVideo', 'editMessageText', 'editMessageCaption'])
      .filter((c) => !c.error)
      .map((c) => String(c.payload.text ?? c.payload.caption ?? ''));
  }

  async waitFor(pred: (c: Call) => boolean, opts: { from?: number; timeoutMs?: number } = {}): Promise<Call> {
    const deadline = Date.now() + (opts.timeoutMs ?? 15_000);
    for (;;) {
      const hit = this.calls.slice(opts.from ?? 0).find(pred);
      if (hit) return hit;
      if (Date.now() > deadline)
        throw new Error(
          `FakeTelegram.waitFor timed out. Last calls:\n${this.calls
            .slice(-8)
            .map((c) => `${c.method} ${JSON.stringify(c.payload).slice(0, 300)}`)
            .join('\n')}`,
        );
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  /** Errors Telegram would have returned (should stay empty). */
  errors = () => this.calls.filter((c) => c.error);

  /** Last inline keyboard sent to a chat, as [text, callback_data] pairs. */
  lastButtons(chatId: number, from = 0): [string, string][] {
    const c = [...this.calls.slice(from)].reverse().find((x) => !x.error && Number(x.payload.chat_id) === chatId && (x.payload.reply_markup as { inline_keyboard?: unknown })?.inline_keyboard);
    const kb = (c?.payload.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] } | undefined)?.inline_keyboard ?? [];
    return kb.flat().map((b) => [b.text, b.callback_data]);
  }

  /** Message id of the bot's last message to a chat (for callbacks on it). */
  lastMessageId(chatId: number): number | undefined {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const c = this.calls[i]!;
      const r = c.result as { message_id?: number } | undefined;
      if (!c.error && Number(c.payload.chat_id) === chatId && r?.message_id) return r.message_id;
    }
    return undefined;
  }

  // ---------------- HTTP ----------------

  private async handle(req: IncomingMessage, res: ServerResponse) {
    try {
      await this.handleInner(req, res);
    } catch (err) {
      // Never leave a request hanging: answer like Telegram does for malformed requests.
      if (!res.headersSent) this.reply(res, 400, { ok: false, error_code: 400, description: `Bad Request: ${(err as Error).message}` });
    }
  }

  private async handleInner(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(ch as Buffer);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url ?? '/', 'http://x');

    const fileMatch = /^\/file\/bot([^/]+)\/(.+)$/.exec(url.pathname);
    if (fileMatch) {
      const f = [...this.files.values()].find((x) => x.path === decodeURIComponent(fileMatch[2]!));
      if (!this.bots.has(fileMatch[1]!) || !f) return void res.writeHead(404).end('Not Found');
      return void res.writeHead(200, { 'content-type': f.mime, 'content-length': f.data.length }).end(f.data);
    }

    const m = /^\/bot([^/]+)\/([A-Za-z]+)$/.exec(url.pathname);
    if (!m) return void this.reply(res, 404, { ok: false, error_code: 404, description: 'Not Found' });
    const [, token, method] = m as unknown as [string, string, string];
    if (!this.bots.has(token)) return void this.reply(res, 401, { ok: false, error_code: 401, description: 'Unauthorized' });

    let payload: Record<string, any> = {};
    let files: Record<string, { name: string; data: Buffer }> = {};
    const ct = req.headers['content-type'] ?? '';
    if (ct.startsWith('application/json')) payload = body.length ? JSON.parse(body.toString('utf8')) : {};
    else if (ct.startsWith('multipart/form-data')) {
      const parsed = parseMultipart(body, ct);
      files = parsed.files;
      for (const [k, v] of Object.entries(parsed.fields)) payload[k] = parseField(k, v);
    } else for (const [k, v] of url.searchParams) payload[k] = v;

    const call: Call = { token, method, payload, files, at: Date.now() };
    this.calls.push(call);
    const fi = this.failures.findIndex((f) => f.match(call));
    const forced = fi >= 0 ? this.failures.splice(fi, 1)[0] : undefined;
    if (forced) {
      call.error = forced.description;
      call.forced = true;
      return void this.reply(res, forced.code, { ok: false, error_code: forced.code, description: forced.description });
    }
    try {
      const result = await this.dispatch(token, method, payload, files);
      call.result = result;
      this.reply(res, 200, { ok: true, result });
    } catch (err) {
      call.error = (err as Error).message;
      this.reply(res, 400, { ok: false, error_code: 400, description: call.error });
    }
  }

  private reply(res: ServerResponse, status: number, body: unknown) {
    const data = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }).end(data);
  }

  private fileFrom(field: unknown, files: Record<string, { name: string; data: Buffer }>, kind: string): { fileId: string; data: Buffer; name: string } {
    const v = String(field ?? '');
    if (v.startsWith('attach://')) {
      const f = files[v.slice(9)];
      if (!f || f.data.length === 0) throw new Error(`Bad Request: file must be non-empty (${kind})`);
      const fileId = this.addFile(f.data, f.name, kind === 'photo' ? 'image/jpeg' : 'application/octet-stream');
      return { fileId, data: f.data, name: f.name };
    }
    const known = this.files.get(v);
    if (!known) throw new Error('Bad Request: wrong file identifier/HTTP URL specified');
    return { fileId: v, data: known.data, name: known.name };
  }

  private message(token: string, chatId: number, extra: Record<string, unknown>, payload: Record<string, any>) {
    const msg = { message_id: this.nextMessageId++, date: Math.floor(Date.now() / 1000), chat: { id: chatId, type: 'private' as const }, ...extra };
    this.sent.set(msg.message_id, { ...msg, reply_markup: payload.reply_markup, token } as SentMessage);
    return msg;
  }

  private validateText(payload: Record<string, any>, field: 'text' | 'caption', max: number) {
    const value = payload[field];
    if (value === undefined) {
      if (field === 'text') throw new Error('Bad Request: message text is empty');
      return;
    }
    const s = String(value);
    const html = payload.parse_mode === 'HTML';
    if (html) {
      const err = checkTelegramHtml(s);
      if (err) throw new Error(err);
    }
    const len = visibleLength(s, html);
    if (field === 'text' && len === 0) throw new Error('Bad Request: message text is empty');
    if (len > max) throw new Error(`Bad Request: ${field === 'text' ? 'message is too long' : 'message caption is too long'} (${len} > ${max})`);
  }

  private async dispatch(token: string, method: string, p: Record<string, any>, files: Record<string, { name: string; data: Buffer }>): Promise<unknown> {
    const me = this.bots.get(token)!;
    const chatId = Number(p.chat_id);
    const markupErr = checkMarkup(p.reply_markup);
    if (markupErr) throw new Error(markupErr);
    switch (method) {
      case 'getMe':
        return { id: me.id, is_bot: true, first_name: me.first_name, username: me.username, can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false };
      case 'deleteWebhook':
      case 'setWebhook':
      case 'setMyCommands':
      case 'setMyDescription':
      case 'setMyShortDescription':
      case 'setMyProfilePhoto':
      case 'sendChatAction':
      case 'deleteMessage':
        if (method === 'deleteMessage') this.sent.delete(Number(p.message_id));
        return true;
      case 'getUserProfilePhotos':
        return { total_count: 0, photos: [] };
      case 'answerCallbackQuery': {
        if (p.text && String(p.text).length > 200) throw new Error('Bad Request: callback answer text is too long');
        const cb = this.callbacks.get(String(p.callback_query_id));
        if (cb) {
          cb.answered++;
          if (cb.answered > 1) throw new Error('Bad Request: query is too old and response timeout expired or query ID is invalid');
        }
        return true;
      }
      case 'getUpdates': {
        const offset = Number(p.offset ?? 0);
        const take = () => {
          const q = (this.queues.get(token) ?? []).filter((u) => (u as { update_id: number }).update_id >= offset);
          this.queues.set(token, q);
          return q.slice(0, Number(p.limit ?? 100));
        };
        let ready = take();
        if (ready.length === 0 && !this.closed) {
          const timeout = Math.min(Number(p.timeout ?? 0), 2) * 1000;
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, timeout);
            this.waiters.set(token, () => {
              clearTimeout(t);
              resolve();
            });
          });
          this.waiters.delete(token);
          ready = take();
        }
        return ready;
      }
      case 'sendMessage':
        this.validateText(p, 'text', 4096);
        return this.message(token, chatId, { text: p.text, from: { id: me.id, is_bot: true, first_name: me.first_name, username: me.username } }, p);
      case 'editMessageText': {
        this.validateText(p, 'text', 4096);
        const prev = this.sent.get(Number(p.message_id));
        if (prev) this.sent.set(prev.message_id, { ...prev, text: p.text, reply_markup: p.reply_markup });
        return { message_id: Number(p.message_id), date: 0, chat: { id: chatId, type: 'private' }, text: p.text };
      }
      case 'editMessageReplyMarkup': {
        const prev = this.sent.get(Number(p.message_id));
        if (prev) this.sent.set(prev.message_id, { ...prev, reply_markup: p.reply_markup });
        return true;
      }
      case 'sendPhoto': {
        this.validateText(p, 'caption', 1024);
        const f = this.fileFrom(p.photo, files, 'photo');
        return this.message(
          token,
          chatId,
          { photo: [{ file_id: f.fileId, file_unique_id: `U${f.fileId}`, width: 1280, height: 640, file_size: f.data.length }], ...(p.caption ? { caption: p.caption } : {}) },
          p,
        );
      }
      case 'sendDocument': {
        this.validateText(p, 'caption', 1024);
        const f = this.fileFrom(p.document, files, 'document');
        return this.message(
          token,
          chatId,
          { document: { file_id: f.fileId, file_unique_id: `U${f.fileId}`, file_name: f.name, file_size: f.data.length }, ...(p.caption ? { caption: p.caption } : {}) },
          p,
        );
      }
      case 'sendVideo': {
        this.validateText(p, 'caption', 1024);
        const f = this.fileFrom(p.video, files, 'video');
        // Telegram: a bot may upload at most 50 MB.
        if (f.data.length > 50 * 1024 * 1024) throw new Error('Request Entity Too Large');
        return this.message(
          token,
          chatId,
          {
            video: { file_id: f.fileId, file_unique_id: `U${f.fileId}`, width: 1280, height: 720, duration: 1, mime_type: 'video/mp4', file_size: f.data.length },
            ...(p.caption ? { caption: p.caption } : {}),
          },
          p,
        );
      }
      case 'sendLocation': {
        // Telegram: latitude −90…90, longitude −180…180, horizontal_accuracy 0…1500 m.
        const lat = Number(p.latitude);
        const lng = Number(p.longitude);
        if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) throw new Error('Bad Request: wrong latitude or longitude');
        if (p.horizontal_accuracy !== undefined && !(Number(p.horizontal_accuracy) >= 0 && Number(p.horizontal_accuracy) <= 1500)) throw new Error('Bad Request: wrong horizontal accuracy');
        return this.message(token, chatId, { location: { latitude: lat, longitude: lng, ...(p.horizontal_accuracy !== undefined ? { horizontal_accuracy: Number(p.horizontal_accuracy) } : {}) } }, p);
      }
      case 'getFile': {
        const f = this.files.get(String(p.file_id));
        if (!f) throw new Error('Bad Request: invalid file_id');
        return { file_id: p.file_id, file_unique_id: `U${p.file_id}`, file_size: f.data.length, file_path: f.path };
      }
      default:
        throw new Error(`Bad Request: method ${method} is not supported by the fake API`);
    }
  }

  /** Bytes of a document/photo the bot sent (by its Telegram file_id). */
  fileBytes(fileId: string): Buffer | undefined {
    return this.files.get(fileId)?.data;
  }
}
