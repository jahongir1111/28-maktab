/**
 * Interface translations: the packages in the code (i18n/packs/*.json) with the platform owner's edits
 * («Tarjimalar» → the translations table) laid over them; what each language covers and its status
 * (i18n/translations.ts); the texts for the website, the app and the bots; and the owner's tools — edit a
 * translation, mark it checked, fill missing ones with the platform's AI (marked «avtomatik»), export a package.
 */
import { and, eq, sql } from 'drizzle-orm';
import { AiProviderError, getAiProvider } from '../ai/provider.js';
import { env } from '../config.js';
import { asPlatform, db } from '../db/index.js';
import { translations } from '../db/schema.js';
import { cyrb53, placeholders } from '../i18n/keys.js';
import { PACKS } from '../i18n/packs/index.js';
import { type LanguageStats, languageStats, type PackFile, SOURCE, SOURCE_KEYS, SOURCE_TOTAL, type TranslationState } from '../i18n/translations.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { directionOf, fallbackChain, isLanguage, isUzbekInterface, LOCALES, type LocaleInfo, localeInfo } from '../lib/languages.js';
import { extractJson } from './ai-teacher.js';
import { audit } from './audit.js';

type Entry = { text: string; status: TranslationState; origin: 'file' | 'db'; source: string };

/** Read again after this long (the bots and the server are separate processes). */
const TTL_MS = 30_000;
let cache: { at: number; byLocale: Map<string, Map<string, Entry>>; stats: Map<string, LanguageStats> } | null = null;

async function load() {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  const byLocale = new Map<string, Map<string, Entry>>();
  for (const [tag, pack] of Object.entries(PACKS)) {
    const m = new Map<string, Entry>();
    // A translation of a text that is no longer in the code (its Uzbek text changed) does not count.
    for (const [key, e] of Object.entries(pack.messages)) if (SOURCE[key]) m.set(key, { text: e.text, status: e.status, origin: 'file', source: e.source });
    byLocale.set(tag, m);
  }
  const rows = await asPlatform(() => db.select().from(translations));
  for (const r of rows) {
    if (!SOURCE[r.key] || !isLanguage(r.locale)) continue;
    let m = byLocale.get(r.locale);
    if (!m) {
      m = new Map();
      byLocale.set(r.locale, m);
    }
    m.set(r.key, { text: r.text, status: r.status as TranslationState, origin: 'db', source: r.source });
  }
  cache = { at: Date.now(), byLocale, stats: new Map() };
  return cache;
}

/** After an edit: the next request reads the translations again. */
export function forgetTranslations(): void {
  cache = null;
}

/** A language's translations, its fallback's under it (pt-BR over pt). */
async function entriesFor(tag: string): Promise<Map<string, Entry>> {
  const { byLocale } = await load();
  const out = new Map<string, Entry>();
  for (const t of fallbackChain(tag).reverse()) for (const [k, e] of byLocale.get(t) ?? []) out.set(k, e);
  return out;
}

export async function statsFor(tag: string): Promise<LanguageStats> {
  const c = await load();
  let s = c.stats.get(tag);
  if (!s) {
    const chain = fallbackChain(tag);
    s =
      isUzbekInterface(tag) || chain.some((t) => c.byLocale.has(t))
        ? languageStats(tag, await entriesFor(tag))
        : { status: 'incomplete', total: SOURCE_TOTAL, translated: 0, reviewed: 0, coverage: 0 };
    c.stats.set(tag, s);
  }
  return s;
}

export type CatalogLanguage = Pick<LocaleInfo, 'tag' | 'name' | 'autonym' | 'uz' | 'dir' | 'script' | 'region'> & LanguageStats;

/** Every language of the catalog with how much of it is translated (language pickers, «Tillar»). */
export async function languageCatalog(): Promise<CatalogLanguage[]> {
  const out: CatalogLanguage[] = [];
  for (const l of LOCALES) out.push({ tag: l.tag, name: l.name, autonym: l.autonym, uz: l.uz, dir: l.dir, script: l.script, region: l.region, ...(await statsFor(l.tag)) });
  return out;
}

export type LanguageMessages = {
  tag: string;
  name: string;
  autonym: string | null;
  dir: 'ltr' | 'rtl';
  /** The script it is written in (Latn, Cyrl, Arab…): the app picks a font that has it. */
  script: string;
  stats: LanguageStats;
  version: string;
  messages: Record<string, string>;
};

/**
 * The texts of one language for the website, the app and the bots: key → translation. Empty for O‘zbekcha (lotin)
 * and O‘zbekcha (kirill) (the code's own texts, in Cyrillic by rules). What is missing is shown in Uzbek (Latin).
 */
export async function messagesFor(tag: string): Promise<LanguageMessages> {
  const info = localeInfo(tag);
  if (!info) throw notFound('Bunday til katalogda yo‘q');
  const messages: Record<string, string> = {};
  if (!isUzbekInterface(tag)) for (const [k, e] of await entriesFor(tag)) messages[k] = e.text;
  const stats = await statsFor(tag);
  const version = cyrb53(JSON.stringify(messages)).toString(36);
  const script = info.script ?? new Intl.Locale(tag).maximize().script ?? 'Latn';
  return { tag, name: info.name, autonym: info.autonym, dir: directionOf(tag), script, stats, version, messages };
}

/** Languages (other than the two Uzbek scripts) with at least one translation. */
export async function translatedLocales(): Promise<string[]> {
  const { byLocale } = await load();
  return [...byLocale].filter(([, m]) => m.size > 0).map(([t]) => t);
}

/** One language's lookup (bots): key → translation, or undefined. */
export async function lookupFor(tag: string): Promise<(key: string) => string | undefined> {
  if (isUzbekInterface(tag) || !isLanguage(tag)) return () => undefined;
  const entries = await entriesFor(tag);
  return (key) => entries.get(key)?.text;
}

// ---------------------------------------------------------------- the platform owner's tools

function translatable(tag: string): LocaleInfo {
  const info = localeInfo(tag);
  if (!info) throw notFound('Bunday til katalogda yo‘q');
  if (isUzbekInterface(tag)) throw badRequest('O‘zbekcha (lotin) — manba til, O‘zbekcha (kirill) imlo qoidalari bilan yoziladi: ularga tarjima kiritilmaydi', 'not_translatable');
  return info;
}

export type TranslationFilter = 'all' | 'missing' | 'auto' | 'reviewed';
export type TranslationRow = {
  key: string;
  source: string;
  areas: string[];
  /** This language's own translation (the package's or an edit), or null. */
  text: string | null;
  status: TranslationState | null;
  origin: 'file' | 'db' | null;
  /** The translation shown comes from the fallback language (pt for pt-BR). */
  fallbackText: string | null;
};

/** The texts of the source catalog with one language's translations, filtered and paged. */
export async function translationRows(tag: string, opts: { filter?: TranslationFilter; q?: string; area?: string; offset?: number; limit?: number }) {
  translatable(tag);
  const { byLocale } = await load();
  const own = byLocale.get(tag) ?? new Map<string, Entry>();
  const merged = await entriesFor(tag);
  const q = opts.q?.trim().toLocaleLowerCase() ?? '';
  const filter = opts.filter ?? 'all';
  const keys = SOURCE_KEYS.filter((k) => {
    const src = SOURCE[k];
    if (!src) return false;
    if (opts.area && !src.areas.includes(opts.area)) return false;
    if (filter === 'missing' && merged.has(k)) return false;
    if (filter === 'auto' && own.get(k)?.status !== 'auto') return false;
    if (filter === 'reviewed' && own.get(k)?.status !== 'reviewed') return false;
    if (q && !src.text.toLocaleLowerCase().includes(q) && !(merged.get(k)?.text.toLocaleLowerCase().includes(q) ?? false)) return false;
    return true;
  });
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const rows: TranslationRow[] = keys.slice(offset, offset + limit).map((key) => {
    const e = own.get(key);
    const inherited = !e ? merged.get(key) : undefined;
    return {
      key,
      source: SOURCE[key]?.text ?? '',
      areas: SOURCE[key]?.areas ?? [],
      text: e?.text ?? null,
      status: e?.status ?? null,
      origin: e?.origin ?? null,
      fallbackText: inherited?.text ?? null,
    };
  });
  return { rows, total: keys.length, stats: await statsFor(tag) };
}

const clean = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

function checkTranslation(key: string, raw: string): { source: string; text: string } {
  const src = SOURCE[key];
  if (!src) throw notFound('Bu matn manba ro‘yxatida yo‘q');
  const text = clean(raw);
  if (!text) throw badRequest('Tarjima bo‘sh bo‘lmasin');
  if (text.length > 2000) throw badRequest('Tarjima 2000 belgidan oshmasin');
  const tags = (s: string) => (s.match(/<\/?[a-z]+[^>]*>/gi) ?? []).sort().join('');
  if (tags(text) !== tags(src.text)) throw badRequest('Tarjimada asl matndagi HTML teglari (<b>…</b>) aynan qolsin', 'tags');
  const want = placeholders(src.text);
  if (placeholders(text) !== want)
    throw badRequest(
      want
        ? `Tarjimada asl matndagi o‘rinlar (${want
            .split(',')
            .map((n) => `{${n}}`)
            .join(', ')}) aynan qolsin — ular sonlar o‘rnida turadi`
        : 'Asl matnda {0} o‘rinlari yo‘q — tarjimada ham bo‘lmasin',
      'placeholders',
    );
  return { source: src.text, text };
}

/** The owner writes or checks a translation (kept over the package; `reviewed` — a person checked it). */
export async function saveTranslation(actor: { id: string }, tag: string, key: string, input: { text: string; status: TranslationState }): Promise<TranslationRow> {
  translatable(tag);
  const { source, text } = checkTranslation(key, input.text);
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({ status: translations.status })
      .from(translations)
      .where(and(eq(translations.locale, tag), eq(translations.key, key)));
    await tx
      .insert(translations)
      .values({ locale: tag, key, text, status: input.status, source, updatedBy: actor.id, updatedAt: new Date() })
      .onConflictDoUpdate({ target: [translations.locale, translations.key], set: { text, status: input.status, source, updatedBy: actor.id, updatedAt: sql`now()` } });
    await audit(tx, actor.id, 'translation.update', 'translation', `${tag}:${key}`, { locale: tag, key, status: input.status, before: before?.status ?? null });
  });
  forgetTranslations();
  return { key, source, areas: SOURCE[key]?.areas ?? [], text, status: input.status, origin: 'db', fallbackText: null };
}

/** The owner removes their edit: the package's translation (or none — the Uzbek text) is shown again. */
export async function clearTranslation(actor: { id: string }, tag: string, key: string): Promise<void> {
  translatable(tag);
  await db.transaction(async (tx) => {
    const gone = await tx
      .delete(translations)
      .where(and(eq(translations.locale, tag), eq(translations.key, key)))
      .returning({ key: translations.key });
    if (gone.length) await audit(tx, actor.id, 'translation.clear', 'translation', `${tag}:${key}`, { locale: tag, key });
  });
  forgetTranslations();
}

/** One language's package as a file (the code's package with the edits laid over it) — to put into the code. */
export async function exportPack(tag: string): Promise<PackFile> {
  translatable(tag);
  const own = (await load()).byLocale.get(tag) ?? new Map<string, Entry>();
  const messages = Object.fromEntries([...own].sort((a, b) => (a[1].source < b[1].source ? -1 : 1)).map(([k, e]) => [k, { source: SOURCE[k]?.text ?? e.source, text: e.text, status: e.status }]));
  return { locale: tag, messages };
}

const AI_BATCH = 40;

/**
 * Fills up to 40 untranslated texts of a language with the platform's AI (the provider in «AI sozlamalari»).
 * They are saved as `auto` («avtomatik» — not checked by a person); what a person wrote meanwhile is kept.
 * Without an AI provider it says so — nothing is made up.
 */
export async function aiTranslate(actor: { id: string }, tag: string, limit = AI_BATCH): Promise<{ added: number; missing: number }> {
  const info = translatable(tag);
  const provider = await getAiProvider();
  if (!provider) throw new AppError(503, 'ai_disabled', 'AI hali sozlanmagan — platformaning «AI sozlamalari» bo‘limida provayder kalitini kiriting.');
  const merged = await entriesFor(tag);
  const todo = SOURCE_KEYS.filter((k) => !merged.has(k)).slice(0, Math.min(AI_BATCH, Math.max(1, limit)));
  if (!todo.length) return { added: 0, missing: 0 };
  const language = [info.name, info.autonym && info.autonym !== info.name ? `«${info.autonym}»` : null, `BCP 47: ${tag}`].filter(Boolean).join(', ');
  const system = [
    `You translate the user interface of «28-Global maktab», a school platform (website, mobile app and Telegram bots) for students, teachers, parents and school administrators in Uzbekistan, from Uzbek (Latin script) into ${language}.`,
    'Answer with ONE JSON object only: each given key mapped to its translation. No explanations.',
    'Keep {0}, {1}… exactly as they are: they stand for numbers. Keep emoji, HTML tags such as <b>…</b> and punctuation at the ends.',
    'Do not translate product names: 28-Global maktab, Ziyo, Premium, Telegram, Excel, CSV, PDF, SMS, ID.',
    'Write short, natural interface wording a native speaker would use; keep the text’s form (a button stays a short command, a sentence stays a sentence).',
  ].join('\n');
  const input = Object.fromEntries(todo.map((k) => [k, SOURCE[k]?.text ?? '']));
  let text = '';
  try {
    const signal = AbortSignal.timeout(Math.max(env.AI_TIMEOUT_MS, 60_000));
    for await (const ev of provider.stream({ system, messages: [{ role: 'user', content: JSON.stringify(input, null, 1) }], maxTokens: 8000, signal, meta: { userId: actor.id, channel: 'web' } })) {
      if (ev.type === 'text') text += ev.text;
    }
  } catch (err) {
    throw new AppError(502, 'ai_failed', err instanceof AiProviderError ? err.message : 'AI javob bermadi. Birozdan so‘ng qayta urinib ko‘ring.');
  }
  const raw = extractJson(text);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AppError(502, 'ai_bad_output', 'AI javobini tarjimalar ro‘yxati sifatida o‘qib bo‘lmadi. Qayta urinib ko‘ring.');
  const rows: (typeof translations.$inferInsert)[] = [];
  for (const key of todo) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value !== 'string') continue;
    try {
      const { source, text: t } = checkTranslation(key, value);
      rows.push({ locale: tag, key, text: t, status: 'auto', source, updatedBy: actor.id, updatedAt: new Date() });
    } catch {
      // A translation that lost a {0} or came back empty is left out (stays untranslated).
    }
  }
  if (rows.length) {
    await db.transaction(async (tx) => {
      await tx.insert(translations).values(rows).onConflictDoNothing();
      await audit(tx, actor.id, 'translation.ai', 'translation', tag, { locale: tag, count: rows.length });
    });
  }
  forgetTranslations();
  const missing = SOURCE_KEYS.filter((k) => !merged.has(k)).length - rows.length;
  return { added: rows.length, missing };
}
