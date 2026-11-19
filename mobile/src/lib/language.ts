/**
 * Interface language in the app (the server keeps each person's choice: PUT /api/me/language; the school's
 * administrator turns languages on). «Ўзбекча (кирилл)»: every text the app writes is shown in Cyrillic —
 * `Txt` (components/ui.tsx), screen titles and tabs (`useTr`) — while logins, codes, passwords, file names,
 * links and texts that are not Uzbek stay as written (core i18n/cyrillic.ts → toCyrillicText). What people
 * type is never changed. Russian and English are not offered until fully translated.
 */
import { Children, cloneElement, isValidElement, type ReactNode } from 'react';
import { toCyrillicText } from '../../../packages/core/src/i18n/cyrillic';
import { useLanguage } from './auth';
import { T } from './theme';

export type LanguageCode = 'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en';

export const LANGUAGES: { code: LanguageCode; label: string; ready: boolean }[] = [
  { code: 'uz-Latn', label: 'O‘zbekcha (lotin)', ready: true },
  { code: 'uz-Cyrl', label: 'Ўзбекча (кирилл)', ready: true },
  { code: 'ru', label: 'Русский', ready: false },
  { code: 'en', label: 'English', ready: false },
];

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

/** Inside a `Txt`: text that stays exactly as written (inline code, a login inside a sentence). */
export function Exact({ children }: { children?: ReactNode }): ReactNode {
  return children ?? null;
}

/** The text children of a `Text` in the current script (nested texts included; other elements as they are). */
export function localizeChildren(children: ReactNode): ReactNode {
  if (typeof children === 'string') return cyr(children);
  if (Array.isArray(children)) return Children.map(children, (ch) => localizeChildren(ch));
  if (
    isValidElement<{ children?: ReactNode; translate?: unknown; raw?: unknown }>(children) &&
    children.props.children !== undefined &&
    children.type !== Exact &&
    children.props.translate !== 'no' &&
    !children.props.raw
  )
    return cloneElement(children, undefined, localizeChildren(children.props.children));
  return children;
}

/** `tr('Til')` — a text the app writes outside `Txt` (screen titles, tabs, alerts) in the current script. */
export function useTr(): (text: string) => string {
  const cyrillic = useLanguage() === 'uz-Cyrl';
  return cyrillic ? cyr : same;
}
const same = (s: string) => s;

export const useCyrillic = () => useLanguage() === 'uz-Cyrl';

/** The heading font for screen titles: Space Grotesk, or Manrope for Cyrillic (Space Grotesk has no Cyrillic). */
export function useTitleFont(weight: 600 | 700 = 600): string {
  return useCyrillic() ? T.fonts.sans[weight] : T.fonts.display[weight];
}
