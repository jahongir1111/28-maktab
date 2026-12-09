/**
 * Translation packages. The source catalog (source.json, built by scripts/i18n/extract.mjs) holds every Uzbek
 * text the website, the app, the bots and the server write, under its key (keys.ts). A package (packs/<tag>.json)
 * holds one language's translations of those texts; the platform owner's edits («Tarjimalar», the translations
 * table) are laid over it (services/translations.ts).
 *
 * Each translation is `auto` (written by a machine — not checked by a person) or `reviewed` (a person checked it).
 * A language is:
 *  - `source`     — O‘zbekcha (lotin), the language of the code;
 *  - `auto`       — every text translated, some only by machine («avtomatik»); uz-Cyrl: written by spelling rules;
 *  - `reviewed`   — every text translated and checked by a person («tekshirilgan»);
 *  - `incomplete` — some texts not translated yet («to‘liq emas»): those are shown in Uzbek (Latin).
 */
import { CYRILLIC_LANGUAGE, DEFAULT_LANGUAGE } from '../lib/languages.js';
import sourceJson from './source.json' with { type: 'json' };

export type TranslationState = 'auto' | 'reviewed';
export type PackEntry = { source: string; text: string; status: TranslationState };
export type PackFile = { locale: string; messages: Record<string, PackEntry> };
export type SourceEntry = { text: string; areas: string[] };
export type LanguageStatus = 'source' | 'auto' | 'reviewed' | 'incomplete';

export const SOURCE: Readonly<Record<string, SourceEntry>> = sourceJson as Record<string, SourceEntry>;
export const SOURCE_KEYS: readonly string[] = Object.keys(SOURCE);
export const SOURCE_TOTAL = SOURCE_KEYS.length;

export const STATUS_LABEL: Record<LanguageStatus, string> = {
  source: 'manba til',
  auto: 'avtomatik',
  reviewed: 'tekshirilgan',
  incomplete: 'to‘liq emas',
};

export type LanguageStats = {
  status: LanguageStatus;
  /** Texts in the source catalog. */
  total: number;
  /** Of them translated (in this language or the one it falls back to: pt-BR → pt). */
  translated: number;
  /** Of them checked by a person. */
  reviewed: number;
  /** translated / total, 0…1. */
  coverage: number;
};

/** A language's status from what its translations cover. */
export function languageStats(tag: string, entries: ReadonlyMap<string, { status: TranslationState }>): LanguageStats {
  if (tag === DEFAULT_LANGUAGE) return { status: 'source', total: SOURCE_TOTAL, translated: SOURCE_TOTAL, reviewed: SOURCE_TOTAL, coverage: 1 };
  if (tag === CYRILLIC_LANGUAGE) return { status: 'auto', total: SOURCE_TOTAL, translated: SOURCE_TOTAL, reviewed: 0, coverage: 1 };
  let translated = 0;
  let reviewed = 0;
  for (const key of SOURCE_KEYS) {
    const e = entries.get(key);
    if (!e) continue;
    translated++;
    if (e.status === 'reviewed') reviewed++;
  }
  const status: LanguageStatus = translated < SOURCE_TOTAL ? 'incomplete' : reviewed === SOURCE_TOTAL ? 'reviewed' : 'auto';
  return { status, total: SOURCE_TOTAL, translated, reviewed, coverage: SOURCE_TOTAL ? translated / SOURCE_TOTAL : 1 };
}

/** «12», «0,4», «100» — the per cent translated, never rounded up to 100 while something is missing. */
export function coveragePercent(stats: Pick<LanguageStats, 'translated' | 'total'>): string {
  if (stats.translated >= stats.total) return '100';
  const pct = (stats.translated / Math.max(1, stats.total)) * 100;
  const shown = pct < 10 ? Math.floor(pct * 10) / 10 : Math.min(99, Math.floor(pct));
  return String(shown).replace('.', ',');
}

/** «12 %», «0,4 %», «100 %». */
export const coverageText = (stats: Pick<LanguageStats, 'translated' | 'total'>): string => `${coveragePercent(stats)} %`;
