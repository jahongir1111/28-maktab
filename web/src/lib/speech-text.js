/**
 * Ziyo's voice reader — what is read aloud for an AI answer, and which voice reads it. Pure functions (no browser API),
 * so they are tested in Node (speech-text.test.mjs); lib/speech.js plays them with the browser's Web Speech API.
 *
 * The blocks come from the parser the chat renders with (markdown-parse.js), so each sentence's `show` text is the text on
 * screen (used to highlight it while it is read) and `say` is the same sentence without Markdown marks, link addresses,
 * emoji or code (unless the reader asked for code) — the voice never reads «asterisk» or «https colon slash slash».
 */
import { toLatinText } from '../../../packages/core/src/i18n/cyrillic.ts';
import { inlinePlain, parseMarkdown } from './markdown-parse.js';

/** Languages the reader knows how to pick a voice for. Uzbek Cyrillic is read by an Uzbek voice, from Latin. */
export const SPEECH_LANGS = {
  'uz-Latn': { label: 'O‘zbekcha (lotin)', prefixes: ['uz'], bcp: 'uz-UZ' },
  'uz-Cyrl': { label: 'O‘zbekcha (kirill)', prefixes: ['uz'], bcp: 'uz-UZ', viaLatin: true },
  ru: { label: 'Ruscha', prefixes: ['ru'], bcp: 'ru-RU' },
  en: { label: 'Inglizcha', prefixes: ['en'], bcp: 'en-US' },
};

/** Said instead of a code block when code is not read. */
const CODE_SKIPPED = { 'uz-Latn': 'Kod qismi o‘tkazib yuborildi.', 'uz-Cyrl': 'Kod qismi o‘tkazib yuborildi.', ru: 'Фрагмент кода пропущен.', en: 'Code block skipped.' };
/** Said instead of a bare web address. */
const LINK_WORD = { 'uz-Latn': 'havola', 'uz-Cyrl': 'havola', ru: 'ссылка', en: 'link' };

const count = (re, s) => (s.match(re) ?? []).length;

/**
 * The language a text is written in: Uzbek (Latin or Cyrillic), Russian or English. Cyrillic with ў қ ғ ҳ — Uzbek, with
 * ы щ — Russian; Latin with Uzbek words and o‘/g‘ — Uzbek, with English words — English. Undecided → Uzbek (Latin),
 * the platform's language.
 */
export function detectSpeechLang(text) {
  const s = String(text ?? '');
  const cyr = count(/[Ѐ-ӿ]/g, s);
  const lat = count(/[A-Za-z]/g, s);
  if (cyr > lat) {
    const uz = count(/[ўқғҳЎҚҒҲ]/g, s) * 3 + count(/(^|[^\p{L}])(ва|бу|учун|билан|ҳам|эмас|керак|салом|сиз|мен|биз|ёки|лекин|агар)(?=[^\p{L}]|$)/giu, s);
    const ru = count(/[ыщЫЩ]/g, s) * 3 + count(/(^|[^\p{L}])(и|в|не|что|это|как|на|для|он|она|они|вы|мы|если|или|но)(?=[^\p{L}]|$)/giu, s);
    return uz > ru ? 'uz-Cyrl' : ru > 0 ? 'ru' : 'uz-Cyrl';
  }
  const uz = count(/[oOgG][‘'ʻ’`]/g, s) * 2 + count(/\b(va|bu|uchun|bilan|ham|emas|kerak|qanday|nima|yoki|lekin|agar|siz|men|biz|ular|shu|edi|mumkin|hamda|bo['‘ʻ’`]?l\w*|qil\w*|salom|rahmat)\b/gi, s);
  const en = count(/\b(the|and|is|are|of|to|you|that|this|with|for|what|how|it|in|on|be|can|your|hello|thanks)\b/gi, s);
  return en > uz ? 'en' : 'uz-Latn';
}

/** Splits text into sentences (a period between digits — 3.5 — does not end one); long ones at a comma or a space. */
export function splitSentences(text, max = 220) {
  const out = [];
  let cur = '';
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    cur += ch;
    if ('.!?…'.includes(ch)) {
      while (i + 1 < s.length && '.!?…"»”’)'.includes(s[i + 1])) cur += s[++i];
      const next = s[i + 1];
      const decimal = ch === '.' && /\d/.test(s[i - 1] ?? '') && /\d/.test(next ?? '');
      if (!decimal && (next === undefined || /\s/.test(next))) {
        out.push(cur);
        cur = '';
      }
    } else if (ch === '\n') {
      out.push(cur);
      cur = '';
    }
  }
  out.push(cur);
  const pieces = [];
  for (const raw of out) {
    let t = raw.replace(/\s+/g, ' ').trim();
    while (t.length > max) {
      const head = t.slice(0, max);
      const cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': '));
      const at = cut > max * 0.4 ? cut + 1 : head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : max;
      pieces.push(t.slice(0, at).trim());
      t = t.slice(at).trim();
    }
    if (t) pieces.push(t);
  }
  return pieces;
}

/** One sentence as the voice should say it: no web addresses, emoji or leftover Markdown marks. */
export function sayable(sentence, lang = 'uz-Latn') {
  let t = String(sentence ?? '')
    .replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, ` ${LINK_WORD[lang] ?? LINK_WORD['uz-Latn']} `)
    .replace(/\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|\u{20E3}/gu, ' ')
    .replace(/[*_~`#|>•▪►→←↑↓★☆✓✔✗✘]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(t)) return '';
  if (SPEECH_LANGS[lang]?.viaLatin) t = toLatinText(t);
  return t;
}

/** The text units of an answer, in screen order: a heading, a paragraph, each list item, each table row. */
function units(markdown, { code, lang }) {
  const out = [];
  for (const b of parseMarkdown(String(markdown ?? ''))) {
    if (b.kind === 'h') out.push({ show: inlinePlain(b.text) });
    else if (b.kind === 'p') out.push({ show: b.lines.map(inlinePlain).join('\n') });
    else if (b.kind === 'quote') out.push({ show: b.lines.map(inlinePlain).join('\n') });
    else if (b.kind === 'ul' || b.kind === 'ol') for (const it of b.items) out.push({ show: inlinePlain(it) });
    else if (b.kind === 'table')
      for (const row of [b.head, ...b.rows]) {
        const cells = row.map(inlinePlain);
        // Read with a pause between cells; on screen the cells stand side by side without a comma.
        out.push({ show: cells.join(', '), key: squash(cells.join('')), row: true });
      }
    else if (b.kind === 'code') out.push(code ? { show: b.code, code: true } : { show: '', say: CODE_SKIPPED[lang] ?? CODE_SKIPPED['uz-Latn'] });
  }
  return out;
}

/**
 * The sentences to read, each `{ show, key, say }`: `show` — as on screen, `key` — that text without spaces (to find and
 * highlight it on the page), `say` — what the voice reads. `code: true` reads code blocks too; `lang` — the language to read in (default: detected from the answer).
 */
export function speechSegments(markdown, { code = false, lang } = {}) {
  const l = lang && SPEECH_LANGS[lang] ? lang : detectSpeechLang(markdown);
  const segments = [];
  for (const u of units(markdown, { code, lang: l })) {
    if (u.say !== undefined) {
      segments.push({ show: '', key: '', say: u.say });
      continue;
    }
    // A heading or a list item without its own full stop still gets a pause after it.
    const parts = u.row ? [u.show] : u.code ? u.show.split('\n') : splitSentences(u.show);
    for (const part of parts) {
      const say = sayable(part, l);
      if (!say) continue;
      segments.push({ show: part.trim(), key: u.row ? u.key : squash(part), say: /[.!?…:;]$/.test(say) ? say : `${say}.` });
    }
  }
  return { lang: l, segments };
}

/** Voices for a language (`uz-UZ`, `uz_UZ`, `uz-Latn-UZ` — all Uzbek). */
export function voicesFor(voices, lang) {
  const prefixes = SPEECH_LANGS[lang]?.prefixes ?? [];
  return (voices ?? []).filter((v) => {
    const tag = String(v.lang ?? '')
      .toLowerCase()
      .replace(/_/g, '-');
    return prefixes.some((p) => tag === p || tag.startsWith(`${p}-`));
  });
}

/**
 * The voice to read a language with: the reader's own choice if this device still has it, otherwise the most natural one
 * («Natural», «Neural», «Online», «Enhanced» voices sound like a person), then one for the exact region. Null — this
 * device has no voice for that language (the reader is told so; nothing is read with a wrong voice).
 */
export function bestVoice(voices, lang, preferredURI) {
  if (preferredURI) {
    const chosen = (voices ?? []).find((v) => v.voiceURI === preferredURI);
    if (chosen) return chosen;
  }
  const bcp = SPEECH_LANGS[lang]?.bcp?.toLowerCase();
  const score = (v) =>
    (/natural|neural|online|enhanced|premium|wavenet/i.test(v.name ?? '') ? 4 : 0) +
    (String(v.lang ?? '')
      .toLowerCase()
      .replace(/_/g, '-') === bcp
      ? 2
      : 0) +
    (v.default ? 1 : 0);
  return [...voicesFor(voices, lang)].sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Strips all whitespace — on screen a line break (<br>) or a table cell joins words that the source separates. */
export const squash = (s) => String(s ?? '').replace(/\s+/g, '');
