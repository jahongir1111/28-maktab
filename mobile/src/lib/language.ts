/**
 * Interface language in the app (the server keeps each person's choice: PUT /api/me/language; the school's
 * administrator turns languages on — any language of the world catalog). «Ўзбекча (кирилл)»: every text the app
 * writes is shown in Cyrillic by spelling rules (core i18n/cyrillic.ts); another language: each text through its
 * translations (GET /api/i18n/messages/:tag, kept on the phone by version — core i18n/keys.ts gives the keys),
 * and a text not translated yet stays in Uzbek (Latin) — the app says how much of the language is translated.
 * Covered: `Txt` (components/ui.tsx), screen titles and tabs (`useTr`). Logins, codes, passwords, file names,
 * links and what people type are never changed.
 */
import { Children, cloneElement, isValidElement, type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { I18nManager } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { toCyrillicText } from '../../../packages/core/src/i18n/cyrillic';
import { translateText } from '../../../packages/core/src/i18n/keys';
import { api } from './api';
import { useLanguage } from './auth';
import { T } from './theme';

export type LanguageCode = string;
export type LanguageStatus = 'source' | 'auto' | 'reviewed' | 'incomplete';
export type LanguageStats = { status: LanguageStatus; total: number; translated: number; reviewed: number; coverage: number };
export type CatalogLanguage = LanguageStats & { tag: string; name: string; autonym: string | null; uz: string | null; dir: 'ltr' | 'rtl' };
type Pack = { tag: string; name?: string; autonym?: string | null; dir: 'ltr' | 'rtl'; script?: string; version: string; stats: LanguageStats; messages: Record<string, string> };

export const STATUS_TEXT: Record<LanguageStatus, string> = { source: 'manba til', auto: 'avtomatik', reviewed: 'tekshirilgan', incomplete: 'to‘liq emas' };

/** «5,6» — per cent translated, never rounded up to 100 while something is missing. */
export function coveragePct(s: Pick<LanguageStats, 'translated' | 'total'>): string {
  if (s.translated >= s.total) return '100';
  const pct = (s.translated / Math.max(1, s.total)) * 100;
  return String(pct < 10 ? Math.floor(pct * 10) / 10 : Math.min(99, Math.floor(pct))).replace('.', ',');
}

/** A language's own name; the catalog's when known («English», «Русский», «العربية»). */
export function languageName(tag: string, info?: { autonym?: string | null; name?: string } | null): string {
  if (tag === 'uz-Latn') return 'O‘zbekcha (lotin)';
  if (tag === 'uz-Cyrl') return 'Ўзбекча (кирилл)';
  return info?.autonym ?? info?.name ?? tag;
}

// ---------------------------------------------------------------- the current language's translations

let pack: Pack | null = null;
const listeners = new Set<() => void>();
const converted = new Map<string, string>();
function setPack(next: Pack | null) {
  pack = next;
  converted.clear();
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** The translations in use (null for the two Uzbek scripts or before they load). */
export const usePack = () => useSyncExternalStore(subscribe, () => pack);

const fileOf = (tag: string) => new File(Paths.document, 'i18n', `${tag}.json`);
function readKept(tag: string): Pack | null {
  try {
    const f = fileOf(tag);
    const p = f.exists ? (JSON.parse(f.textSync()) as Pack) : null;
    return p && p.tag === tag && typeof p.messages === 'object' ? p : null;
  } catch {
    return null;
  }
}
function keep(p: Pack) {
  try {
    const f = fileOf(p.tag);
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify(p));
  } catch {
    // no space: loaded again next time
  }
}

let loading: string | null = null;
/**
 * Loads a language's translations: at once from the phone when kept there, then the server's newer version.
 * The two Uzbek scripts need none. A right-to-left language turns the layout round from the next app start
 * (React Native applies it on start).
 */
export async function loadLanguagePack(tag: LanguageCode): Promise<void> {
  if (tag === 'uz-Latn' || tag === 'uz-Cyrl') {
    if (pack) setPack(null);
    applyDirection('ltr');
    return;
  }
  if (loading === tag || pack?.tag === tag) return;
  loading = tag;
  try {
    const kept = readKept(tag);
    if (kept) setPack(kept);
    const fresh = await api.get<Pack>(`/api/i18n/messages/${encodeURIComponent(tag)}`).catch(() => null);
    if (fresh && fresh.version !== kept?.version) {
      keep(fresh);
      setPack(fresh);
    }
    applyDirection((fresh ?? kept)?.dir ?? 'ltr');
  } finally {
    loading = null;
  }
}

/** Inside the AuthProvider: the translations follow the account's language. */
export function LanguageLoader(): null {
  const lang = useLanguage();
  useEffect(() => {
    void loadLanguagePack(lang).catch(() => undefined);
  }, [lang]);
  return null;
}

/** True when the layout direction changes only after the app is opened again. */
export let directionPending = false;
function applyDirection(dir: 'ltr' | 'rtl') {
  const rtl = dir === 'rtl';
  try {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
    directionPending = I18nManager.isRTL !== rtl;
  } catch {
    directionPending = false;
  }
}

const cache = new Map<string, string>();
export function cyr(text: string): string {
  let out = cache.get(text);
  if (out === undefined) {
    out = toCyrillicText(text);
    if (cache.size > 5000) cache.clear();
    cache.set(text, out);
  }
  return out;
}

function translate(text: string): string {
  if (!pack) return text;
  let out = converted.get(text);
  if (out === undefined) {
    const messages = pack.messages;
    out = translateText(text, (k) => messages[k]);
    if (converted.size > 5000) converted.clear();
    converted.set(text, out);
  }
  return out;
}

const same = (s: string) => s;

/** How the current language writes a text the app wrote in Uzbek (Latin). */
export function useConvert(): (text: string) => string {
  const lang = useLanguage();
  const p = usePack();
  if (lang === 'uz-Cyrl') return cyr;
  return lang !== 'uz-Latn' && p?.tag === lang ? translate : same;
}

/** Inside a `Txt`: text that stays exactly as written (inline code, a login inside a sentence). */
export function Exact({ children }: { children?: ReactNode }): ReactNode {
  return children ?? null;
}

/** The text children of a `Text` in the current language (nested texts included; other elements as they are). */
export function localizeChildren(children: ReactNode, convert: (text: string) => string = cyr): ReactNode {
  if (typeof children === 'string') return convert(children);
  if (Array.isArray(children)) return Children.map(children, (ch) => localizeChildren(ch, convert));
  if (
    isValidElement<{ children?: ReactNode; translate?: unknown; raw?: unknown }>(children) &&
    children.props.children !== undefined &&
    children.type !== Exact &&
    children.props.translate !== 'no' &&
    !children.props.raw
  )
    return cloneElement(children, undefined, localizeChildren(children.props.children, convert));
  return children;
}

/** `tr('Til')` — a text the app writes outside `Txt` (screen titles, tabs, alerts) in the current language. */
export const useTr = useConvert;

/** Uzbek Cyrillic, or another language written in a script the display font lacks (Cyrillic, Arabic…). */
export function useCyrillic(): boolean {
  const lang = useLanguage();
  const p = usePack();
  if (lang === 'uz-Cyrl') return true;
  return lang !== 'uz-Latn' && Boolean(p?.script && p.script !== 'Latn');
}

/** The heading font for screen titles: Space Grotesk, or Manrope for other scripts (Space Grotesk is Latin only). */
export function useTitleFont(weight: 600 | 700 = 600): string {
  return useCyrillic() ? T.fonts.sans[weight] : T.fonts.display[weight];
}
