/**
 * Interface languages (BCP 47). The school's administrator turns languages on («Maktab va sozlamalar» → «Tillar»);
 * every student, teacher, parent and administrator picks one of those in their own profile, and the website,
 * the app and the bots then speak it. Only READY languages can be turned on: a language is ready when the whole
 * interface works in it (uz-Cyrl: the Latin interface written in Cyrillic by the spelling rules of
 * i18n/cyrillic.ts). Russian and English need a full translation first and are not offered half-done.
 */
export const LANGUAGE_CODES = ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const;
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const DEFAULT_LANGUAGE: LanguageCode = 'uz-Latn';
export const READY_LANGUAGES: readonly LanguageCode[] = ['uz-Latn', 'uz-Cyrl'];

export const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  'uz-Latn': 'O‘zbekcha (lotin)',
  'uz-Cyrl': 'Ўзбекча (кирилл)',
  ru: 'Русский',
  en: 'English',
};

export const isLanguage = (v: unknown): v is LanguageCode => typeof v === 'string' && (LANGUAGE_CODES as readonly string[]).includes(v);
export const isReady = (v: unknown): v is LanguageCode => isLanguage(v) && READY_LANGUAGES.includes(v);

/** The languages a school offers: always O‘zbekcha (lotin), then the ready ones it turned on, in a fixed order. */
export function schoolLanguages(stored: readonly string[] | null | undefined): LanguageCode[] {
  const on = new Set((stored ?? []).filter(isReady));
  on.add(DEFAULT_LANGUAGE);
  return READY_LANGUAGES.filter((l) => on.has(l));
}

/** The language someone sees: their own choice when their school offers it, otherwise O‘zbekcha (lotin). */
export function effectiveLanguage(chosen: string | null | undefined, offered: readonly LanguageCode[]): LanguageCode {
  return isLanguage(chosen) && offered.includes(chosen) ? chosen : DEFAULT_LANGUAGE;
}
