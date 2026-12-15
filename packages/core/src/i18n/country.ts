/**
 * Countries for forms (the school application, the owner's «Maktab qo‘shish»): lookup, the flag, the name in the
 * reader's language, search in any of Uzbek / Russian / English, and international phone numbers. Pure module —
 * used by the server and, through a relative import, by the website (no dependency).
 */
import { COUNTRIES, type CountryRow } from './countries.js';

export type { CountryRow };
export { COUNTRIES };
/** Selected when nothing else is: the platform's home country. */
export const DEFAULT_COUNTRY = 'UZ';
export const COUNTRY_BY_CODE: ReadonlyMap<string, CountryRow> = new Map(COUNTRIES.map((c) => [c.code, c]));

/** 'UZ' → 🇺🇿 (two regional indicator letters; Windows needs the site's flag font to draw it). */
export const flagOf = (code: string) => (/^[A-Za-z]{2}$/.test(code) ? String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '');

/** The name in the reader's language: Uzbek (Latin; the Cyrillic page converts it), Russian, else English. */
export function countryName(c: CountryRow, lang: string): string {
  if (lang.startsWith('uz')) return c.uz;
  if (lang.startsWith('ru')) return c.ru;
  return c.en;
}

/** Lower case, no accents, Uzbek apostrophes unified: «O‘zbekiston», «o'zbekiston», «ozbekiston» all match. */
export const foldForSearch = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʻʼ'`]/g, '')
    .replace(/ё/g, 'е')
    .trim();

/** Countries matching a search in any language, by code («KZ») or by calling code («+7», «998»). */
export function searchCountries(query: string, list: readonly CountryRow[] = COUNTRIES): CountryRow[] {
  const q = foldForSearch(query);
  if (!q) return [...list];
  const dialQ = q.replace(/^\+/, '');
  const starts: CountryRow[] = [];
  const contains: CountryRow[] = [];
  for (const c of list) {
    const names = [c.uz, c.ru, c.en, ...c.alt.split('|')].filter(Boolean).map(foldForSearch);
    if (c.code.toLowerCase() === q || names.some((n) => n.startsWith(q)) || (/^\d+$/.test(dialQ) && c.dial === dialQ)) starts.push(c);
    else if (names.some((n) => n.includes(q)) || (/^\d+$/.test(dialQ) && c.dial?.startsWith(dialQ))) contains.push(c);
  }
  return [...starts, ...contains];
}

/** «O‘zbekiston», «Uzbekistan», «Узбекистан» (or the code) → the country; anything else → null. */
export function countryFromName(name: string | null | undefined): CountryRow | null {
  const q = foldForSearch(name ?? '');
  if (!q) return null;
  for (const c of COUNTRIES) {
    if (c.code.toLowerCase() === q) return c;
    if ([c.uz, c.ru, c.en, ...c.alt.split('|')].some((n) => n && foldForSearch(n) === q)) return c;
  }
  return null;
}
