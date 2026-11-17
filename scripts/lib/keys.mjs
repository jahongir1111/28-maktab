/**
 * AI keys and Telegram bot tokens typed into ./kalit.sh: recognised by their beginning, checked with the
 * service itself (a free request that lists models or asks Telegram who the bot is — nothing is spent)
 * and written into the .env files in place. Plain Node.js, no dependencies. Secrets arrive on standard
 * input and are never printed — only masked («AIza…1234»).
 */
import { parseEnv } from 'node:util';
import { AI_KEY_VARS, ENV_FILES, quoteEnv, setLine, spansLines } from './common.mjs';

export const AI_LABEL = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini', groq: 'Groq' };
/** The default models — the same as AI_DEFAULT_MODEL in packages/core/src/lib/env-files.ts (a test keeps them equal). */
export const AI_DEFAULT_MODELS = { anthropic: 'claude-haiku-5-5', openai: 'gpt-5.6-luna', gemini: 'gemini-3.8-flash', groq: 'openai/gpt-oss-120b' };
export const AI_MODEL_VAR = { anthropic: 'ANTHROPIC_MODEL', openai: 'OPENAI_MODEL', gemini: 'GEMINI_MODEL', groq: 'GROQ_MODEL' };
export const AI_BASE_VAR = { anthropic: 'ANTHROPIC_BASE_URL', openai: 'OPENAI_BASE_URL', gemini: 'GEMINI_BASE_URL', groq: 'GROQ_BASE_URL' };

const FORMAT = {
  anthropic: /^sk-ant-[A-Za-z0-9_-]{20,}$/,
  openai: /^sk-(?!ant-)[A-Za-z0-9_-]{20,}$/,
  gemini: /^(?:AIza[A-Za-z0-9_-]{30,}|AQ\.[A-Za-z0-9_.-]{16,})$/,
  groq: /^gsk_[A-Za-z0-9]{20,}$/,
};
const SAMPLE = { anthropic: 'sk-ant-…', openai: 'sk-proj-…', gemini: 'AIza… yoki AQ.…', groq: 'gsk_…' };

/** Which service a key belongs to, by its beginning (null: none of ours). */
export function keyProvider(key) {
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('AIza') || key.startsWith('AQ.')) return 'gemini';
  if (key.startsWith('sk-')) return 'openai';
  return null;
}

/** «AIza…1234»: enough to recognise a key, useless to anyone who sees it. */
export function maskKey(key) {
  const prefix = /^(sk-ant-|sk-proj-|sk-|gsk_|AIza|AQ\.)/.exec(key)?.[1] ?? '';
  return `${prefix}…${key.slice(-4)}`;
}

/** null when `key` can be a key of `provider`, otherwise what is wrong (in Uzbek). */
export function keyProblem(provider, key) {
  if (!key) return 'kalit kiritilmadi';
  if (/\s/.test(key)) return 'kalit ichida bo‘sh joy yoki qator bor — faqat kalitning o‘zini nusxalang';
  if (FORMAT[provider].test(key)) return null;
  const other = keyProvider(key);
  if (other && other !== provider) return `bu ${AI_LABEL[other]} kalitiga o‘xshaydi, ${AI_LABEL[provider]} emas — menyuda ${AI_LABEL[other]} ni tanlang`;
  return `bu ${AI_LABEL[provider]} kalitiga o‘xshamaydi (namuna: ${SAMPLE[provider]})`;
}

/** Telegram bot token as issued by @BotFather: «123456789:AA…». */
export const TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,}$/;
/** «123456789:…abcd» — the bot's number is public, the rest is not. */
export const maskToken = (token) => `${token.split(':')[0]}:…${token.slice(-4)}`;

const HEADER = {
  '.env': '# 28-MAKTAB — local settings (keys written by ./kalit.sh). NEVER commit this file.\n',
  'server/.env': '# 28-MAKTAB website + API — local settings (keys written by ./kalit.sh). NEVER commit this file.\n',
  'bot/.env':
    '# 28-MAKTAB Telegram bots — tokens written by ./kalit.sh. The database and the rest come from the root .env\n# or the website’s settings (./bot.sh --setup writes them here). NEVER commit this file.\n',
};

/**
 * Plans writing secrets in place (nothing is written). Each `{ vars, value }` (vars[0] is our own name, the
 * rest other accepted names) goes into every file that already has it under any of its names — so no two
 * files disagree; when none has it, into the first existing file of `preferred` (else the last of them,
 * created). `value` '' removes it (the line stays, empty). Returns `{ after, plan }` for applyPlan
 * (scripts/lib/env-merge.mjs), or throws when a value cannot be written intact.
 */
export function planSecrets(texts, entries, preferred) {
  const after = { ...texts };
  const writes = [];
  const isSet = (rel, v) => after[rel] !== null && (parseEnv(after[rel])[v] ?? '').trim() !== '';
  for (const { vars, value } of entries) {
    const written = value === '' ? '' : quoteEnv(value);
    if (written === null) throw new Error(`${vars[0]}: qiymatni .env ga o‘zgarishsiz yozib bo‘lmaydi — hech narsa yozilmadi`);
    const holders = ENV_FILES.filter((rel) => vars.some((v) => isSet(rel, v)));
    const targets = holders.length ? holders : value ? [preferred.find((rel) => after[rel] !== null) ?? preferred.at(-1)] : [];
    for (const rel of targets) {
      let text = after[rel] ?? HEADER[rel] ?? '';
      for (const v of vars) {
        if (v !== vars[0] && !isSet(rel, v)) continue;
        // A quoted value continued on the next lines: replacing its first line would leave the rest behind.
        if (spansLines(text, v)) throw new Error(`${v}: ${rel} da bir necha qatorli qiymat — uni qo‘lda o‘zgartiring (hech narsa yozilmadi)`);
        text = setLine(text, v, written);
        writes.push({ rel, v, value });
      }
      after[rel] = text;
    }
  }
  // Read back: the new values exactly where they were written, every other setting untouched.
  const wrote = new Set(writes.map((w) => `${w.rel}\n${w.v}`));
  for (const w of writes) if (parseEnv(after[w.rel])[w.v] !== w.value) throw new Error(`${w.v}: yozilgandan keyin boshqacha o‘qiladi — hech narsa yozilmadi`);
  for (const rel of ENV_FILES) {
    if (texts[rel] === null || after[rel] === texts[rel]) continue;
    const before = parseEnv(texts[rel]);
    const now = parseEnv(after[rel]);
    for (const key of new Set([...Object.keys(before), ...Object.keys(now)])) {
      if (!wrote.has(`${rel}\n${key}`) && now[key] !== before[key]) throw new Error(`${key}: boshqa sozlama o‘zgarib ketardi (${rel}) — hech narsa yozilmadi`);
    }
  }
  const plan = ENV_FILES.filter((rel) => after[rel] !== texts[rel]).map((rel) => ({ rel, action: texts[rel] === null ? 'create' : 'update' }));
  return { after, plan };
}

/** The AI key `key` of `provider` for planSecrets: server/.env when it exists, else the root .env. */
export const aiKeyEntry = (provider, key) => ({ vars: AI_KEY_VARS[provider], value: key });
export const AI_KEY_FILES = ['server/.env', '.env'];

const ENDPOINT = {
  anthropic: (base) => `${base || 'https://api.anthropic.com'}/v1/models?limit=1000`,
  openai: (base) => `${base || 'https://api.openai.com/v1'}/models`,
  gemini: (base) => `${base || 'https://generativelanguage.googleapis.com'}/v1beta/models?pageSize=1000`,
  groq: (base) => `${base || 'https://api.groq.com/openai/v1'}/models`,
};
const HEADERS = {
  anthropic: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
  openai: (key) => ({ authorization: `Bearer ${key}` }),
  // In a header, never in the address (addresses end up in proxy logs).
  gemini: (key) => ({ 'x-goog-api-key': key }),
  groq: (key) => ({ authorization: `Bearer ${key}` }),
};

/**
 * Asks the service for its model list with `key` — free, nothing is generated. Exit-code style result:
 * 0 the key works (text says whether `model` is available) · 3 the service refused the key · 4 not checked
 * (no connection, the service is down): the caller keeps the key anyway. The text never contains the key.
 */
export async function checkAiKey(provider, key, { base = '', model = AI_DEFAULT_MODELS[provider], timeoutMs = 15_000 } = {}) {
  const label = AI_LABEL[provider];
  let res;
  try {
    res = await fetch(ENDPOINT[provider](base.replace(/\/+$/, '')), { headers: HEADERS[provider](key), signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return { code: 4, text: `${label} serveriga ulanib bo‘lmadi (internet, VPN yoki proksi) — kalit tekshirilmadi` };
  }
  const body = await res.json().catch(() => null);
  const said = String(body?.error?.message ?? '').toLowerCase();
  if (/user location is not supported|not available in your (country|region)|unsupported_country|country, region, or territory not supported/.test(said)) {
    return { code: 3, text: `${label} bu mamlakatdan (yoki shu tarmoqdan) ishlashga ruxsat bermayapti — boshqa bepul xizmatni tanlang` };
  }
  if (res.ok) {
    const ids = provider === 'gemini' ? (body?.models ?? []).map((m) => String(m?.name ?? '').replace(/^models\//, '')) : (body?.data ?? []).map((m) => String(m?.id ?? ''));
    if (ids.length === 0) return { code: 0, text: 'kalit qabul qilindi' };
    if (ids.includes(model)) return { code: 0, text: `kalit ishlaydi ✓ (${model} bor)` };
    return { code: 0, text: `kalit ishlaydi ✓, lekin ${model} bu kalit uchun ro‘yxatda yo‘q — saytda AI sozlamalarida boshqa model tanlang` };
  }
  if (res.status === 429) return { code: 0, text: 'kalit qabul qilindi (hozir so‘rovlar limiti to‘lgan — birozdan so‘ng ishlaydi)' };
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    const why =
      res.status === 403 && provider === 'gemini'
        ? 'kalitga ruxsat yo‘q (kalit cheklangan yoki Generative Language API o‘chiq)'
        : 'xizmat bu kalitni tanimadi (noto‘g‘ri nusxalangan, o‘chirilgan yoki boshqa xizmatniki)';
    return { code: 3, text: why };
  }
  return { code: 4, text: `${label} javobi: HTTP ${res.status} — kalit tekshirilmadi` };
}
