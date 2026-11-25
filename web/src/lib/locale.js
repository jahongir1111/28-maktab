import { translateText } from '../../../packages/core/src/i18n/keys.ts';
import { startDomLanguage } from './cyrillic-dom';

/**
 * The language of this page load (a change reloads the page), known before React starts: the tag chosen in this
 * browser (the profile keeps the account's choice — lib/i18n.jsx syncs them), its writing direction and, for a
 * language other than Uzbek, its translations (GET /api/i18n/messages/:tag, kept in this browser by version).
 * Texts are shown in that language as they appear on the page (lib/cyrillic-dom.js); a text with no translation
 * stays in Uzbek (Latin), and the page says how much of the language is translated (LanguageNotice).
 */
const KEY = 'm28-lang';
const TAG = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/;
const RTL_SCRIPTS = new Set(['Arab', 'Hebr', 'Thaa', 'Syrc', 'Nkoo', 'Adlm', 'Rohg']);

export const isLanguageTag = (v) => typeof v === 'string' && TAG.test(v);

/** «rtl» for Arabic, Persian, Hebrew, Uzbek in Arabic script…; «ltr» otherwise. */
export function directionFor(tag) {
  try {
    const loc = new Intl.Locale(tag);
    const info = typeof loc.getTextInfo === 'function' ? loc.getTextInfo() : loc.textInfo;
    if (info?.direction) return info.direction;
    return RTL_SCRIPTS.has(loc.maximize().script) ? 'rtl' : 'ltr';
  } catch {
    return 'ltr';
  }
}

function startLanguage() {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLanguageTag(saved)) return saved;
  } catch {
    // private mode: O‘zbekcha (lotin)
  }
  return 'uz-Latn';
}

export const LANG = startLanguage();
export const DIR = directionFor(LANG);
export const isCyrillic = LANG === 'uz-Cyrl';
/** O‘zbekcha (lotin) or (kirill): the code's own texts, no translations to load. */
export const isUzbek = LANG === 'uz-Latn' || isCyrillic;

/** A language's own name: «English», «Русский», «العربية» (the browser's CLDR names). */
export function languageName(tag) {
  if (tag === 'uz-Latn') return 'O‘zbekcha (lotin)';
  if (tag === 'uz-Cyrl') return 'Ўзбекча (кирилл)';
  try {
    const name = new Intl.DisplayNames([tag], { type: 'language', languageDisplay: 'standard' }).of(tag);
    return name ? name.charAt(0).toLocaleUpperCase(tag) + name.slice(1) : tag;
  } catch {
    return tag;
  }
}

/** Remembers the language in this browser; false when the browser cannot (private mode). */
export function rememberLanguage(tag) {
  try {
    localStorage.setItem(KEY, tag);
    return localStorage.getItem(KEY) === tag;
  } catch {
    return false;
  }
}

/** What is known about the current language's translations (LanguageNotice reads it). */
export const languageState = { stats: null, failed: false, missing: new Set() };
// For translators (and the e2e test): the texts this page showed untranslated — m28Missing() in the console.
if (typeof window !== 'undefined') window.m28Missing = () => [...languageState.missing];

const cacheKey = (tag) => `m28-msgs:${tag}`;
function readCache() {
  try {
    const v = JSON.parse(localStorage.getItem(cacheKey(LANG)) ?? 'null');
    return v && typeof v.messages === 'object' && typeof v.version === 'string' ? v : null;
  } catch {
    return null;
  }
}
function writeCache(data) {
  try {
    // One language at a time: the old ones go.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith('m28-msgs:') && k !== cacheKey(LANG)) localStorage.removeItem(k);
    }
    localStorage.setItem(cacheKey(LANG), JSON.stringify(data));
  } catch {
    // full or private: loaded again next time
  }
}

function startTranslating(messages) {
  const lookup = (key) => messages[key];
  const missed = (line) => {
    if (languageState.missing.size < 2000) languageState.missing.add(line.text);
  };
  // A translation already shown is not looked up again (an English one would read as untranslated Latin).
  const shown = new Set();
  startDomLanguage((text) => {
    if (shown.has(text)) return text;
    const out = translateText(text, lookup, missed);
    if (out !== text) shown.add(out);
    return out;
  });
}

async function fetchMessages(version) {
  const res = await fetch(`/api/i18n/messages/${encodeURIComponent(LANG)}`, { headers: version ? { 'if-none-match': `"${version}"` } : {}, credentials: 'same-origin' });
  if (res.status === 304) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * Before the first render: the page's language, direction and translations. With translations kept in this
 * browser the page starts at once (a newer version is kept for the next load); the first time it waits for them
 * (at most a few seconds — then the page opens in Uzbek and says the translations did not load).
 */
export async function prepareLanguage() {
  const html = document.documentElement;
  html.lang = LANG;
  html.dir = DIR;
  if (isCyrillic) {
    startDomLanguage();
    return;
  }
  if (isUzbek) return;
  const cached = readCache();
  if (cached) {
    languageState.stats = cached.stats ?? null;
    startTranslating(cached.messages);
    fetchMessages(cached.version)
      .then((fresh) => {
        if (fresh) writeCache(fresh);
      })
      .catch(() => undefined);
    return;
  }
  try {
    const data = await Promise.race([fetchMessages(null), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000))]);
    if (data) {
      writeCache(data);
      languageState.stats = data.stats ?? null;
      startTranslating(data.messages);
    }
  } catch {
    languageState.failed = true;
  }
}
