/**
 * Translation keys, shared by the website, the app, the bots and the server (no dependencies, so the app and the
 * site import this file as it is).
 *
 * The platform's texts are written in Uzbek (Latin) in the code. A text's key is a short hash of the text in its
 * normal form — spaces collapsed, numbers replaced by {0}, {1}… — so the same key comes out of the source code
 * (scripts/i18n/extract.mjs → i18n/source.json), out of a text on a web page, in the app and in a bot message.
 * A translation keeps the placeholders: «{0} kun qoldi» → «{0} days left».
 */

/** A number inside a text: 7, 4,5, 1.5, 08:30, 2026. */
const NUMBER = /\d+(?:[.,:]\d+)*/g;
const LETTER = /\p{L}/u;

/** cyrb53 — a fast 53-bit string hash (public domain, by bryc); collisions are negligible for a few thousand texts. */
export function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** The key of a text already in normal form. */
export const textKey = (normal: string): string => cyrb53(normal).toString(36);

export type NormalText = {
  /** The translation key. */
  key: string;
  /** The text in normal form, numbers as {0}, {1}… */
  text: string;
  /** The numbers taken out, in order. */
  numbers: string[];
  /** Spaces around the text, given back after translating. */
  lead: string;
  trail: string;
};

/** One line in normal form; null when there is nothing to translate (no letters). */
export function normalizeLine(raw: string): NormalText | null {
  if (!LETTER.test(raw)) return null;
  const lead = /^\s*/.exec(raw)?.[0] ?? '';
  const body = raw.slice(lead.length).trimEnd();
  const trail = raw.slice(lead.length + body.length);
  const numbers: string[] = [];
  const text = body
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(NUMBER, (m) => `{${numbers.push(m) - 1}}`);
  return { key: textKey(text), text, numbers, lead, trail };
}

/** «{0} kun qoldi» + ['5'] → «5 kun qoldi». */
export function fillNumbers(template: string, numbers: readonly string[]): string {
  return template.replace(/\{(\d+)\}/g, (m, i: string) => numbers[Number(i)] ?? m);
}

/** The {0}, {1}… a text holds, sorted — a translation must hold the same ones. */
export function placeholders(text: string): string {
  return [...text.matchAll(/\{(\d+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(',');
}

/**
 * One line's translation: the line itself, or — for «⭐ Baholar», «✅ Yuborildi.» — the text after a leading
 * emoji or mark (kept as it is), so a label translated once is translated wherever it gets an icon.
 */
function lookupLine(n: NormalText, lookup: (key: string) => string | undefined): string | undefined {
  const whole = lookup(n.key);
  if (whole !== undefined) return whole;
  const m = /^([^\p{L}\p{N}{]+?)(\s*)(\p{L}.*)$/u.exec(n.text);
  if (!m?.[1] || !m[3]) return undefined;
  const rest = lookup(textKey(m[3]));
  return rest === undefined ? undefined : `${m[1]}${m[2] ?? ''}${rest}`;
}

/**
 * A text in another language, line by line: each line is looked up by its key; a line without a translation stays
 * as written (the Uzbek original — never hidden, never guessed). `missed` hears every line left untranslated.
 * Returns the text unchanged (the same string) when nothing was translated.
 */
export function translateText(raw: string, lookup: (key: string) => string | undefined, missed?: (line: NormalText) => void): string {
  if (!LETTER.test(raw)) return raw;
  const lines = raw.split('\n');
  let changed = false;
  const out = lines.map((line) => {
    const n = normalizeLine(line);
    if (!n) return line;
    const t = lookupLine(n, lookup);
    if (t === undefined) {
      missed?.(n);
      return line;
    }
    changed = true;
    return n.lead + fillNumbers(t, n.numbers) + n.trail;
  });
  return changed ? out.join('\n') : raw;
}
