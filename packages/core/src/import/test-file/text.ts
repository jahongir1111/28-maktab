/**
 * Turns the lines of a test file into questions. Understood layouts (what Uzbek teachers use):
 *
 *   1. Savol matni?                    1-savol. …   Savol 2: …   №3) …
 *   A) variant      *B) to‘g‘ri        a) … b) …    А) Б) В) Г) (kirill)   C) x   D) y (bir qatorda)
 *   B) variant (to‘g‘ri) · B) variant +             1) 2) 3) 4) — raqamli variantlar («1.» savollarda)
 *   Javob: B   ·   Javoblar: 1-A 2-C 3-B …   ·   Javoblar: ACBD…
 *   HEMIS: savol ==== #to‘g‘ri ==== noto‘g‘ri ==== … ++++ (keyingi savol)
 *
 * Only what is written is used. A number that does not continue the questions (sub-items «1) … 2) …»
 * inside a question) stays part of the question. An answer seen only in the formatting of a Word file
 * (bold, underline, highlight, colour) is offered for the teacher's confirmation, never taken as certain.
 */
import { BOLD, COLORED, MARKED, type CorrectFrom, type FileNote, type Issue, MAX_OPTION_TEXT, MAX_OPTIONS, MAX_QUESTION_TEXT, type ParsedQuestion, type SourceLine, UNDERLINE } from './types.js';

export type ParseOptions = {
  /** How a question continued on the next line is joined: DOCX/TXT paragraphs → new line; PDF → smart. */
  join: 'newline' | 'smart';
};

export type ParsedLines = {
  title: string | null;
  topic: string | null;
  timeLimitMin: number | null;
  questions: ParsedQuestion[];
  notes: FileNote[];
};

const LATIN = 'ABCDEFGH';
const CYRILLIC = 'АБВГДЕЖЗ';
/** Cyrillic letters drawn like Latin ones compare as that Latin letter (B / В typed by mistake). */
const HOMOGLYPH: Record<string, string> = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', О: 'O', Р: 'P', Т: 'T', Х: 'X' };
const canon = (ch: string) => {
  const u = ch.toUpperCase();
  return HOMOGLYPH[u] ?? u;
};
/** Position of a label in its own alphabet (A=0 / А=0, Б=1 … ; «1»=0, «2»=1), or -1. */
const labelIndex = (label: string) => {
  if (/^\d+$/.test(label)) return Number(label) - 1;
  const u = label.toUpperCase();
  const lat = LATIN.indexOf(u);
  return lat >= 0 ? lat : CYRILLIC.indexOf(u);
};

const APOS = "[‘'ʻ`’ʼ]?";
const QUESTION_RE = /^(?:№\s*)?(\d{1,3})\s*([.)])(?!\d)\s*(.*)$/u;
const QUESTION_WORD_RE = /^(?:(\d{1,3})\s*-\s*savol|savol\s*(?:№\s*)?(\d{1,3})|вопрос\s*(?:№\s*)?(\d{1,3})|question\s*(\d{1,3}))\s*[.:)\-–—]?\s*(.*)$/iu;
const OPTION_RE = /^([*+#✓✔√]\s*)?([A-HА-Зa-hа-з])\s*(?:\)|\.(?=\s))\s*([*+#✓✔√](?=\s))?\s*(.*)$/u;
const NUMERIC_OPTION_RE = /^([*+#✓✔√]\s*)?([1-8])\s*\)\s*(.*)$/u;
/** Option labels further along the same line: « C) x   D) y». */
const INLINE_OPTION_RE = /(^|\s)([*+#✓✔√]?)([A-HА-Зa-hа-з])\s*\)\s*/gu;
const ANSWER_RE = new RegExp(`^(?:to${APOS}g${APOS}ri\\s+)?(?:javob(?:i)?|ответ|answer)\\s*[:\\-–—]\\s*(.+)$`, 'iu');
const KEY_HEAD_RE = new RegExp(
  `^(?:javoblar(?:\\s+kaliti)?|javob\\s+kaliti|kalit(?:lar)?|to${APOS}g${APOS}ri\\s+javoblar|ответы|ключи?(?:\\s+ответов)?|answers?(?:\\s+key)?)\\s*[:\\-–—]?\\s*(.*)$`,
  'iu',
);
/** «… (to‘g‘ri)», «… (+)», «… ✓» or a lone «*» / «+» after a space (so «C++» stays an answer). */
const SUFFIX_MARK_RE = new RegExp(`(?:\\s*\\((?:\\+|to${APOS}g${APOS}ri(?:\\s+javob)?|верно|правильно|correct)\\)|\\s+[*+✓✔√]|\\s*[✓✔√])\\s*$`, 'iu');
const TOPIC_RE = /^(?:mavzu|тема|topic)\s*[:\-–—]\s*(.+)$/iu;
const META_SKIP_RE = /^(?:fan|predmet|предмет|sinf|класс|o[‘'ʻ`’ʼ]?qituvchi|учитель|sana|дата|variant|вариант|ism|f\.?\s*i\.?\s*sh\.?|ф\.?\s*и\.?\s*о\.?)\s*[:\-–—]/iu;
const DURATION_RE = /(?:vaqt(?:i)?|davomiylig?i?|время|duration|muddat(?:i)?)\s*[:\-–—]?\s*(\d{1,3})\s*(?:daqiqa|daq\.?|min(?:ut)?\.?|минут\w*)/iu;
const DURATION_ALONE_RE = /^(\d{1,3})\s*(?:daqiqa|daq\.?|min(?:ut)?|минут\w*)\.?$/iu;
const isHeadingLine = (t: string) => TOPIC_RE.test(t) || META_SKIP_RE.test(t) || DURATION_RE.test(t) || DURATION_ALONE_RE.test(t);

/** Spaces of every kind become one plain space each (positions stay aligned with the formatting). */
function normalizeLine(line: SourceLine): SourceLine {
  const text = line.text.normalize('NFC').replace(/[\t  -​  　﻿]/g, ' ');
  // NFC can merge characters: then the formatting no longer lines up and is dropped.
  return { text, fmt: line.fmt && line.fmt.length === text.length ? line.fmt : undefined, images: line.images };
}

type Span = { start: number; end: number };
const trimSpan = (text: string, s: Span): Span => {
  let { start, end } = s;
  while (start < end && /\s/.test(text[start]!)) start++;
  while (end > start && /\s/.test(text[end - 1]!)) end--;
  return { start, end };
};

/** Share of the span's letters and digits that carry emphasis (bold, underline, highlight, colour). */
function emphasis(line: SourceLine, s: Span): number {
  if (!line.fmt) return 0;
  let all = 0;
  let marked = 0;
  for (let i = s.start; i < s.end; i++) {
    if (!/[\p{L}\p{N}]/u.test(line.text[i]!)) continue;
    all++;
    if (line.fmt[i]! & (BOLD | UNDERLINE | MARKED | COLORED)) marked++;
  }
  return all ? marked / all : 0;
}

type DraftOption = { label: string | null; text: string; marked: boolean; emphasis: number };
type Draft = {
  number: number;
  /** Question lines (with their source, so numeric options can be taken from them later). */
  lines: SourceLine[];
  options: DraftOption[];
  answer: string | null;
  images: string[];
  optionImages: number;
};

const newDraft = (number: number): Draft => ({ number, lines: [], options: [], answer: null, images: [], optionImages: 0 });
const textLine = (text: string, from?: SourceLine): SourceLine => ({ text, fmt: undefined, images: from?.images });

/**
 * «A) x  B) y  C) z» → the options, when the labels follow each other (A, B, C …). On a question's own
 * line a single «A)» after «?», «:» or «.» also counts (B) and the rest come on the next lines).
 */
function splitOptions(line: SourceLine, from: number, questionLine = false): { label: string; marked: boolean; labelStart: number; span: Span }[] | null {
  const text = line.text;
  const found: { label: string; marked: boolean; labelStart: number; textStart: number }[] = [];
  INLINE_OPTION_RE.lastIndex = from;
  for (let m = INLINE_OPTION_RE.exec(text); m; m = INLINE_OPTION_RE.exec(text)) {
    found.push({ label: m[3]!, marked: Boolean(m[2]), labelStart: m.index + m[1]!.length, textStart: m.index + m[0].length });
  }
  if (questionLine) {
    // The run must start with «A)» right after the question's own words.
    const a = found.findIndex((f) => labelIndex(f.label) === 0 && /[?:.]\s*$/.test(text.slice(from, f.labelStart)));
    if (a < 0) return null;
    found.splice(0, a);
  }
  if (!found.length) return null;
  const run = [found[0]!];
  for (const f of found.slice(1)) if (labelIndex(f.label) === labelIndex(run[run.length - 1]!.label) + 1) run.push(f);
  if (run.length < (questionLine ? 1 : 2)) return null;
  return run.map((f, i) => ({ label: f.label, marked: f.marked, labelStart: f.labelStart, span: { start: f.textStart, end: i + 1 < run.length ? run[i + 1]!.labelStart : text.length } }));
}

function optionFromSpan(line: SourceLine, label: string | null, marked: boolean, span: Span): DraftOption {
  let s = trimSpan(line.text, span);
  let text = line.text.slice(s.start, s.end);
  let isMarked = marked;
  const suffix = SUFFIX_MARK_RE.exec(text);
  if (suffix && suffix.index > 0) {
    isMarked = true;
    s = trimSpan(line.text, { start: s.start, end: s.start + suffix.index });
    text = line.text.slice(s.start, s.end);
  }
  // «B) * text» — a mark right after the label.
  if (/^[*+#✓✔√]\s+\S/u.test(text)) {
    isMarked = true;
    s = trimSpan(line.text, { start: s.start + 1, end: s.end });
    text = line.text.slice(s.start, s.end);
  }
  return { label, text, marked: isMarked, emphasis: emphasis(line, s) };
}

/** Labels of an answer («B», «B, D», «b va d», «Б», «3», «1, 4») or null for a text answer. */
function answerLabels(value: string): string[] | null {
  const v = value.trim().replace(/[.;]$/, '');
  if (/^[1-8](?:\s*(?:,|;|&|\s|va\b|и\b|and\b)\s*[1-8])*$/iu.test(v)) return [...v.matchAll(/[1-8]/g)].map((m) => m[0]);
  if (/^[A-HА-Зa-hа-з](?:\s*(?:,|;|&|\s|va\b|и\b|and\b)\s*[A-HА-Зa-hа-з])*$/iu.test(v)) {
    return [...v.replace(/(?:^|\s)(?:va|и|and)(?=\s|$)/giu, ' ').matchAll(/[A-HА-Зa-hа-з]/gu)].map((m) => m[0]);
  }
  if (/^[A-HА-З]{2,4}$/u.test(v)) return [...v];
  return null;
}

/** Option indexes for answer labels: by the option's own label, or by position when there are none. */
function labelsToIndexes(labels: string[], options: DraftOption[]): { indexes: number[]; missing: string[] } {
  const indexes: number[] = [];
  const missing: string[] = [];
  const labelled = options.some((o) => o.label);
  for (const l of labels) {
    const i = labelled ? options.findIndex((o) => o.label !== null && canon(o.label) === canon(l)) : labelIndex(l);
    if (i >= 0 && i < options.length) indexes.push(i);
    else missing.push(l.toUpperCase());
  }
  return { indexes: [...new Set(indexes)].sort((a, b) => a - b), missing };
}

/** «1-A», «2A», «3) B», «4 - A, C», and for numbered options «5-3» (a separator is required there). */
const KEY_PAIR_RE = /(\d{1,3})\s*[-–—.:)]?\s*([A-HА-Зa-hа-з](?:\s*,\s*[A-HА-Зa-hа-з]){0,3}|[A-HА-Зa-hа-з]{1,4})(?!\p{L})|(\d{1,3})\s*[-–—.:)]\s*([1-8])(?!\d)/gu;

/** The answer key («Javoblar: 1-A 2-C …», a table of numbers and letters, or «ACBD…»). */
function splitAnswerKey(lines: SourceLine[]): { body: SourceLine[]; key: Map<number, string[]> | null; sequence: string[] | null } {
  for (let i = lines.length - 1; i >= 0; i--) {
    const head = KEY_HEAD_RE.exec(lines[i]!.text.trim());
    if (!head) continue;
    const parts = [head[1] ?? ''];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const t = lines[j]!.text.trim();
      if (!t) continue;
      if (t.length > 160) break;
      // Key lines hold only numbers, single letters and separators.
      const rest = t.replace(KEY_PAIR_RE, '').replace(/[\s\d.,;:)\-–—|]+/g, '');
      if (rest && !/^[A-HА-Зa-hа-з]+$/u.test(rest)) break;
      parts.push(t);
    }
    const joined = parts.join(' ');
    const pairs = [...joined.matchAll(KEY_PAIR_RE)];
    const body = [...lines.slice(0, i), ...lines.slice(j)];
    if (pairs.length) {
      const key = new Map<number, string[]>();
      for (const p of pairs) {
        if (p[1])
          key.set(
            Number(p[1]),
            [...p[2]!.matchAll(/[A-HА-Зa-hа-з]/gu)].map((m) => m[0]),
          );
        else key.set(Number(p[3]), [p[4]!]);
      }
      return { body, key, sequence: null };
    }
    const letters = joined.replace(/[\s,;.|]+/g, '');
    if (letters.length >= 2 && /^[A-HА-Зa-hа-з]+$/u.test(letters)) return { body, key: null, sequence: [...letters] };
    // A heading without a key under it is ordinary text: keep looking.
  }
  return { body: lines, key: null, sequence: null };
}

/** HEMIS layout: «savol ==== #to‘g‘ri ==== variant … ++++». */
function isHemis(lines: SourceLine[]) {
  let plus = 0;
  let eq = 0;
  for (const l of lines) {
    const t = l.text.trim();
    if (/^\+{3,}$/.test(t)) plus++;
    else if (/^={3,}$/.test(t)) eq++;
  }
  return eq >= 2 && (plus >= 1 || eq >= 3);
}

function parseHemis(lines: SourceLine[]): Draft[] {
  const drafts: Draft[] = [];
  let parts: SourceLine[][] = [[]];
  const flush = () => {
    if (parts.some((p) => p.some((l) => l.text.trim()))) {
      const [q, ...opts] = parts;
      const d = newDraft(drafts.length + 1);
      for (const [k, l] of (q ?? []).filter((x) => x.text.trim()).entries()) {
        const t = l.text.trim();
        const numbered = k === 0 ? QUESTION_RE.exec(t) : null;
        d.lines.push(textLine(numbered ? numbered[3]!.trim() : t, l));
        if (l.images?.length) d.images.push(...l.images);
      }
      for (const o of opts) {
        const ls = o.filter((l) => l.text.trim());
        if (!ls.length) continue;
        const first = ls[0]!;
        const text = ls.map((l) => l.text.trim()).join(' ');
        const marked = text.startsWith('#');
        d.options.push({ label: null, text: marked ? text.slice(1).trim() : text, marked, emphasis: emphasis(first, trimSpan(first.text, { start: 0, end: first.text.length })) });
        if (ls.some((l) => l.images?.length)) d.optionImages++;
      }
      drafts.push(d);
    }
    parts = [[]];
  };
  for (const l of lines) {
    const t = l.text.trim();
    if (/^\+{3,}$/.test(t)) flush();
    else if (/^={3,}$/.test(t)) parts.push([]);
    else parts[parts.length - 1]!.push(l);
  }
  flush();
  return drafts;
}

function joinTexts(parts: string[], join: ParseOptions['join']): string {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    if (!out) out = p;
    else if (join === 'newline' || /[.?!:;]$/.test(out)) out += `\n${p}`;
    else out += ` ${p}`;
  }
  return out;
}

/** Title, topic and duration from the lines before the first question. */
function readMeta(lines: string[]): { title: string | null; topic: string | null; timeLimitMin: number | null } {
  let title: string | null = null;
  let topic: string | null = null;
  let timeLimitMin: number | null = null;
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    const dur = DURATION_RE.exec(t) ?? DURATION_ALONE_RE.exec(t);
    if (dur) {
      const n = Number(dur[1]);
      if (n >= 1 && n <= 300) timeLimitMin = n;
      continue;
    }
    const tp = TOPIC_RE.exec(t);
    if (tp) {
      topic = tp[1]!.trim().slice(0, 200) || null;
      continue;
    }
    if (META_SKIP_RE.test(t)) continue;
    if (!title && /\p{L}{2,}/u.test(t) && t.length <= 200) title = t;
  }
  return { title, topic, timeLimitMin };
}

/** Questions whose last lines are «1) … 2) … 3) …» and that have no letter options: those are the options. */
function numericOptions(d: Draft) {
  if (d.options.length || d.lines.length < 3) return;
  let start = d.lines.length;
  for (let k = d.lines.length - 1; k >= 1; k--) {
    const m = NUMERIC_OPTION_RE.exec(d.lines[k]!.text.trim());
    if (!m) break;
    start = k;
  }
  const run = d.lines.slice(start);
  if (run.length < 2) return;
  const labels = run.map((l) => NUMERIC_OPTION_RE.exec(l.text.trim())![2]!);
  if (!labels.every((l, i) => Number(l) === i + 1)) return;
  d.lines = d.lines.slice(0, start);
  for (const l of run) {
    const t = l.text.trim();
    const m = NUMERIC_OPTION_RE.exec(t)!;
    const offset = l.text.indexOf(t);
    d.options.push(optionFromSpan(l, m[2]!, Boolean(m[1]), { start: offset + t.length - m[3]!.length, end: offset + t.length }));
  }
}

/** Reads questions from the lines of a document. */
export function parseTestLines(source: SourceLine[], opts: ParseOptions): ParsedLines {
  const lines = source.map(normalizeLine);
  const { body, key, sequence } = splitAnswerKey(lines);
  const notes: FileNote[] = [];
  let drafts: Draft[];
  let metaLines: string[] = [];

  if (isHemis(body)) {
    drafts = parseHemis(body);
  } else {
    const trimmed = body.map((l) => l.text.trim());
    const dotted = trimmed.filter((t) => /^(?:№\s*)?\d{1,3}\s*\.(?!\d)/.test(t)).length;
    const parened = trimmed.filter((t) => /^(?:№\s*)?\d{1,3}\s*\)/.test(t)).length;
    // «1. Savol» with «1) …» inside: only the dotted numbers start questions.
    const dotStyle = dotted >= 2 && parened >= 2;
    const numberedCount = trimmed.filter((t) => {
      const q = QUESTION_RE.exec(t);
      return (q && (!dotStyle || q[2] === '.')) || QUESTION_WORD_RE.test(t);
    }).length;
    const numbered = numberedCount >= 2;
    drafts = [];
    let cur: Draft | null = null;
    const meta: string[] = [];
    const close = () => {
      if (cur) drafts.push(cur);
      cur = null;
    };
    const nextNumber = () => (drafts.length ? drafts[drafts.length - 1]!.number : 0) + 1;

    for (const line of body) {
      const t = line.text.trim();
      if (!t) {
        // A picture on a line of its own belongs to the question above it.
        if (line.images?.length && cur) {
          if (cur.options.length) cur.optionImages++;
          else cur.images.push(...line.images);
          continue;
        }
        if (!cur) meta.push('');
        else if (!numbered && cur.options.length) close();
        continue;
      }
      const q = QUESTION_RE.exec(t);
      const qOk = q && (!dotStyle || q[2] === '.');
      const qw = qOk ? null : QUESTION_WORD_RE.exec(t);
      const qNumber = qOk ? Number(q![1]) : qw ? Number(qw[1] ?? qw[2] ?? qw[3] ?? qw[4]) : null;
      const c: Draft | null = cur;
      if (qNumber !== null && (!c || c.options.length > 0 || c.answer !== null || qNumber === c.number + 1)) {
        close();
        const rest = qOk ? q![3]! : qw![5]!;
        const restStart = line.text.length - (line.text.length - line.text.trimEnd().length) - rest.length;
        const d = newDraft(qNumber);
        // «1. Savol? A) x B) y» — options on the question's own line.
        const inline = splitOptions(line, restStart, true);
        const stemEnd = inline ? inline[0]!.labelStart : line.text.length;
        const stem = line.text.slice(restStart, stemEnd).trim();
        if (stem) d.lines.push(textLine(stem, line));
        if (line.images?.length) d.images.push(...line.images);
        if (inline) for (const o of inline) d.options.push(optionFromSpan(line, o.label, o.marked, o.span));
        cur = d;
        continue;
      }
      const answer = ANSWER_RE.exec(t);
      if (answer && cur) {
        cur.answer = answer[1]!.trim();
        continue;
      }
      const option = OPTION_RE.exec(t);
      if (option) {
        if (!cur) cur = newDraft(nextNumber());
        else if (!numbered && cur.options.length && labelIndex(option[2]!) === 0) {
          // A new «A)» after a full set of options: the next question (without its text).
          close();
          cur = newDraft(nextNumber());
        }
        const d: Draft = cur!;
        const multi = splitOptions(line, 0);
        if (multi) for (const o of multi) d.options.push(optionFromSpan(line, o.label, o.marked, o.span));
        else {
          const offset = line.text.indexOf(t);
          d.options.push(optionFromSpan(line, option[2]!, Boolean(option[1] || option[3]), { start: offset + t.length - option[4]!.length, end: offset + t.length }));
        }
        if (line.images?.length) d.optionImages++;
        continue;
      }
      // A question without a number (after a full set of options, or the next block of an unnumbered test).
      const unnumbered = (text: string) => {
        close();
        const lead = QUESTION_RE.exec(text);
        const n = newDraft(lead ? Math.max(Number(lead[1]), nextNumber()) : nextNumber());
        n.lines.push(textLine(lead ? lead[3]!.trim() : text, line));
        if (line.images?.length) n.images.push(...line.images);
        cur = n;
      };
      if (!cur) {
        if (drafts.length) unnumbered(t);
        else meta.push(t);
        continue;
      }
      const d: Draft = cur;
      if (d.options.length) {
        if (!numbered || (opts.join === 'newline' && /[?:]$/.test(t))) {
          unnumbered(t);
          continue;
        }
        const last = d.options[d.options.length - 1]!;
        last.text = joinTexts([last.text, t], 'smart');
        if (line.images?.length) d.optionImages++;
        continue;
      }
      d.lines.push(line);
      if (line.images?.length) d.images.push(...line.images);
    }
    close();

    if (!numbered && drafts.length && !drafts[0]!.lines.length) {
      // Unnumbered layout: the block right before the first options is the first question.
      const blocks: string[][] = [[]];
      for (const m of meta) {
        if (m === '') blocks.push([]);
        else blocks[blocks.length - 1]!.push(m);
      }
      const filled = blocks.filter((b) => b.length);
      const last = filled.pop() ?? [];
      const heading = last.filter(isHeadingLine);
      const stem = last.filter((m) => !isHeadingLine(m));
      const titleLines: string[] = [];
      if (!filled.length && stem.length > 1 && !/[?:]$/.test(stem[0]!)) titleLines.push(stem.shift()!);
      drafts[0]!.lines.push(...stem.map((x) => textLine(x)));
      metaLines = [...filled.flat(), ...titleLines, ...heading];
    } else metaLines = meta.filter((m) => m !== '');
  }

  for (const d of drafts) numericOptions(d);
  const questions = drafts.map((d, i) => finishDraft(d, i, key, sequence, opts));
  if (key && !drafts.length) notes.push({ code: 'key_only', level: 'warning', message: 'Faylda faqat javoblar kaliti topildi — savollar yo‘q.' });
  if (key) {
    const numbers = new Set(drafts.map((d) => d.number));
    const lost = [...key.keys()].filter((n) => !numbers.has(n)).sort((a, b) => a - b);
    if (lost.length) notes.push({ code: 'key_unmatched', level: 'warning', message: `Javoblar kalitidagi ${lost.slice(0, 8).join(', ')}${lost.length > 8 ? '…' : ''}-savol(lar) faylda topilmadi.` });
  }
  return { ...readMeta(metaLines), questions, notes };
}

function finishDraft(d: Draft, i: number, key: Map<number, string[]> | null, sequence: string[] | null, opts: ParseOptions): ParsedQuestion {
  const text = joinTexts(
    d.lines.map((l) => l.text.trim()),
    opts.join,
  ).trim();
  const options = d.options.map((o) => o.text.trim());
  const issues: Issue[] = [];
  let correct: (number | string)[] = [];
  let from: CorrectFrom | null = null;
  let needsConfirm = false;
  let confirmReason: string | null = null;
  let type: ParsedQuestion['type'] = 'single';

  const marked = d.options.flatMap((o, k) => (o.marked ? [k] : []));
  const keyLabels = key?.get(d.number) ?? (sequence?.[i] ? [sequence[i]!] : null);
  const answerText = d.answer;
  const fromAnswer = answerText ? answerLabels(answerText) : null;

  const explicit: { indexes: number[]; from: CorrectFrom; label: string }[] = [];
  if (marked.length) explicit.push({ indexes: marked, from: 'marker', label: 'belgi' });
  const missing: string[] = [];
  for (const [labels, label] of [
    [fromAnswer, '«Javob:» qatori'],
    [keyLabels, 'javoblar kaliti'],
  ] as const) {
    if (!labels || !d.options.length) continue;
    const r = labelsToIndexes([...labels], d.options);
    missing.push(...r.missing);
    if (r.indexes.length) explicit.push({ indexes: r.indexes, from: 'key', label });
  }

  if (!d.options.length && answerText && !fromAnswer) {
    type = 'short';
    correct = [answerText.slice(0, 200)];
    from = 'key';
  } else if (explicit.length) {
    const first = explicit[0]!;
    correct = first.indexes;
    from = first.from;
    const other = explicit.find((e) => e.indexes.join(',') !== first.indexes.join(','));
    if (other) {
      needsConfirm = true;
      const show = (ix: number[]) => ix.map((k) => (d.options[k]?.label ?? String.fromCharCode(65 + k)).toUpperCase()).join(', ');
      confirmReason = `Faylda ikki xil javob: ${show(first.indexes)} (${first.label}) va ${show(other.indexes)} (${other.label}) — qaysi biri to‘g‘ri?`;
    }
  } else if (d.options.length >= 2) {
    // Formatting: the option(s) that stand out from the rest.
    const strong = d.options.flatMap((o, k) => (o.emphasis >= 0.6 ? [k] : []));
    if (strong.length >= 1 && strong.length < d.options.length) {
      correct = strong;
      from = 'format';
      needsConfirm = true;
      confirmReason =
        strong.length === 1
          ? 'To‘g‘ri javob shriftidan aniqlandi (qalin, tagiga chizilgan, rangli yoki ajratilgan) — tasdiqlang.'
          : `Shrift bo‘yicha ${strong.length} ta variant ajratilgan — ko‘p javobli savolmi? Tekshirib tasdiqlang.`;
    }
  }
  if (missing.length) issues.push({ code: 'no_correct', level: correct.length ? 'warning' : 'error', message: `Javobdagi «${[...new Set(missing)].join(', ')}» variantlarda yo‘q.` });
  if (d.optionImages) issues.push({ code: 'image_skipped', level: 'warning', message: 'Variantdagi rasm saqlanmadi (variantlar faqat matn) — savolni tekshiring.' });
  if (type !== 'short' && correct.length > 1) type = 'multiple';

  return { number: d.number, type, text, options, correct, correctFrom: from, needsConfirm, confirmReason, issues, image: d.images[0] ?? null };
}

const textKey = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ʻʼ‘’`´']/g, "'")
    .replace(/[^\p{L}\p{N}'+#]+/gu, ' ')
    .trim();

/**
 * The checks shown to the teacher: missing text or options, repeated options, no right answer, an
 * answer still to confirm, repeated questions, too long texts. Errors must be fixed before saving.
 */
export function checkQuestions(questions: ParsedQuestion[]): ParsedQuestion[] {
  const seen = new Map<string, number>();
  return questions.map((q) => {
    const issues: Issue[] = [...q.issues];
    if (!q.text) issues.push({ code: 'no_text', level: 'error', message: 'Savol matni yo‘q.' });
    if (q.text.length > MAX_QUESTION_TEXT) issues.push({ code: 'too_long', level: 'error', message: `Savol matni ${MAX_QUESTION_TEXT} belgidan uzun.` });
    if (q.type !== 'short') {
      if (q.options.length < 2)
        issues.push({ code: 'few_options', level: 'error', message: q.options.length ? 'Javob variantlari yetishmaydi (kamida 2 ta).' : 'Javob variantlari topilmadi (kamida 2 ta kerak).' });
      if (q.options.length > MAX_OPTIONS) issues.push({ code: 'too_many_options', level: 'error', message: `Variantlar ${MAX_OPTIONS} tadan ko‘p.` });
      if (q.options.some((o) => !o)) issues.push({ code: 'few_options', level: 'error', message: 'Bo‘sh variant bor.' });
      if (q.options.some((o) => o.length > MAX_OPTION_TEXT)) issues.push({ code: 'too_long', level: 'error', message: `Variant ${MAX_OPTION_TEXT} belgidan uzun.` });
      const keys = q.options.map(textKey);
      const dup = q.options.find((o, k) => o && keys.indexOf(keys[k]!) !== k);
      if (dup) issues.push({ code: 'duplicate_options', level: 'error', message: `Variantlar takrorlangan: «${dup.length > 60 ? `${dup.slice(0, 57)}…` : dup}».` });
      if (q.options.length >= 2 && !q.correct.length && !issues.some((x) => x.code === 'no_correct')) issues.push({ code: 'no_correct', level: 'error', message: 'To‘g‘ri javob belgilanmagan.' });
    }
    if (q.needsConfirm) issues.push({ code: 'unconfirmed', level: 'warning', message: q.confirmReason ?? 'To‘g‘ri javobni tasdiqlang.' });
    if (q.text) {
      const k = `${textKey(q.text)}|${q.options.map(textKey).sort().join('|')}`;
      const before = seen.get(k);
      if (before !== undefined) issues.push({ code: 'duplicate_question', level: 'error', message: `Bu savol ${before}-savol bilan bir xil.` });
      else seen.set(k, q.number);
    }
    return { ...q, issues };
  });
}
