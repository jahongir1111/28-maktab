import { type Column, ilike, or, type SQL } from 'drizzle-orm';
import { toCyrillic, toLatinText } from '../i18n/cyrillic.js';

const CYRILLIC = /[Ѐ-ӿ]/;

/**
 * A search in either Uzbek script: what is typed, and the same in the other script — «Шаҳзода» also finds
 * «Shahzoda» stored in Latin, «Ivanov» also finds «Иванов» stored in Cyrillic.
 */
export function searchVariants(q: string): string[] {
  const t = q.trim();
  if (!t) return [];
  const out = new Set([t]);
  if (CYRILLIC.test(t)) out.add(toLatinText(t));
  else if (/[A-Za-z]/.test(t)) out.add(toCyrillic(t));
  return [...out];
}

/** %text% for ILIKE, with %, _ and \ taken literally. */
export const likePattern = (s: string): string => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Any of the columns contains the search in either script (undefined for an empty search). */
export function matchAny(columns: (Column | SQL)[], q: string): SQL | undefined {
  const conds = searchVariants(q).flatMap((v) => columns.map((c) => ilike(c, likePattern(v))));
  return conds.length ? or(...conds) : undefined;
}
