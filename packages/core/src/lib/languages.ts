/**
 * Interface languages (BCP 47 / ISO 639). The catalog (i18n/locales.json, built from CLDR by
 * scripts/i18n/build-catalog.mjs) lists ~265 languages with their script and regional variants as separate
 * entries (uz-Latn / uz-Cyrl / uz-Arab, pt-BR / pt-PT, zh-Hans / zh-Hant…), each with its English name, its own
 * name (autonym), its Uzbek name and its writing direction (LTR/RTL).
 *
 * The school's administrator turns languages on («Maktab va sozlamalar» → «Tillar»); everyone picks one of those
 * in their own profile and the website, the app and the bots then speak it. The source language is Uzbek (Latin);
 * uz-Cyrl is the same interface written in Cyrillic by rules (i18n/cyrillic.ts); every other language is shown
 * through its translation package (i18n/translations.ts). A text not translated yet is shown in Uzbek (Latin) and
 * the language says how much is translated («to‘liq emas») — missing translations are never hidden or guessed.
 */
import catalog from '../i18n/locales.json' with { type: 'json' };

export type LanguageCode = string;
export type TextDirection = 'ltr' | 'rtl';
export type LocaleInfo = {
  tag: string;
  language: string;
  script: string | null;
  region: string | null;
  /** English name: «Uzbek (Cyrillic)», «Portuguese (Brazil)». */
  name: string;
  /** The language's own name in its own script («Русский», «العربية»); null when CLDR has none. */
  autonym: string | null;
  /** Uzbek name («Ruscha», «Arab»). */
  uz: string | null;
  dir: TextDirection;
  scriptName: string | null;
  regionName: string | null;
};

export const LOCALES: readonly LocaleInfo[] = catalog as LocaleInfo[];
const BY_TAG = new Map(LOCALES.map((l) => [l.tag, l]));

export const DEFAULT_LANGUAGE: LanguageCode = 'uz-Latn';
/** The source language in Cyrillic, written by the spelling rules of i18n/cyrillic.ts (no translation package). */
export const CYRILLIC_LANGUAGE: LanguageCode = 'uz-Cyrl';
/** How many languages one school can turn on. */
export const MAX_SCHOOL_LANGUAGES = 50;

export const isLanguage = (v: unknown): v is LanguageCode => typeof v === 'string' && BY_TAG.has(v);
export const localeInfo = (tag: string): LocaleInfo | null => BY_TAG.get(tag) ?? null;
/** A language's own name (its English name when CLDR has no autonym). */
export const languageLabel = (tag: string): string => {
  const l = BY_TAG.get(tag);
  return l ? (l.autonym ?? l.name) : tag;
};
export const directionOf = (tag: string): TextDirection => BY_TAG.get(tag)?.dir ?? 'ltr';
/** uz-Latn and uz-Cyrl: the whole interface, no translation package needed. */
export const isUzbekInterface = (tag: string): boolean => tag === DEFAULT_LANGUAGE || tag === CYRILLIC_LANGUAGE;

/**
 * The packages a language’s texts are looked up in, most specific first: pt-BR → pt, zh-Hant-TW → zh-Hant,
 * en-GB → en. A script is never dropped (zh-Hant does not fall back to zh, sr-Latn not to sr), and what is in
 * none of them is shown in the source language, Uzbek (Latin).
 */
export function fallbackChain(tag: string): string[] {
  const chain = [tag];
  const loc = new Intl.Locale(tag);
  if (loc.region) {
    const parent = loc.script ? `${loc.language}-${loc.script}` : loc.language;
    if (BY_TAG.has(parent)) chain.push(parent);
  }
  return chain;
}

/** The languages a school offers: always O‘zbekcha (lotin) first, then the ones it turned on, in its order. */
export function schoolLanguages(stored: readonly string[] | null | undefined): LanguageCode[] {
  const out = [DEFAULT_LANGUAGE];
  for (const l of stored ?? []) if (isLanguage(l) && !out.includes(l) && out.length < MAX_SCHOOL_LANGUAGES) out.push(l);
  return out;
}

/** The language someone sees: their own choice when their school offers it, otherwise O‘zbekcha (lotin). */
export function effectiveLanguage(chosen: string | null | undefined, offered: readonly LanguageCode[]): LanguageCode {
  return isLanguage(chosen) && offered.includes(chosen) ? chosen : DEFAULT_LANGUAGE;
}
