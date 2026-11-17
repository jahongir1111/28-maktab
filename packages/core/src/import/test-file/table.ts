/**
 * Excel / CSV → questions. One row per question: the question, the options (columns «A», «B» … or
 * «Variant 1» …) and the right answer (a letter, a number, several letters or the option's own text).
 * The columns are found from the header row; without a header the layout is
 * [№] · savol · variantlar … · to‘g‘ri javob.
 */
import type { Table } from '../tabular.js';
import type { CorrectFrom, Issue, ParsedQuestion } from './types.js';

const APOS = "[‘'ʻ`’ʼ]?";
const H_QUESTION = /^(?:savol(?:\s+matni)?|savollar|topshiriq|вопрос|question|test\s+savoli)$/iu;
const H_OPTION = /^(?:(?:variant|javob|ответ|option|вариант)\s*)?([A-HА-З]|[1-8])\s*\)?$/iu;
const H_CORRECT = new RegExp(`^(?:to${APOS}g${APOS}ri(?:\\s+javob)?|javob|kalit|правильн\\w*(?:\\s+ответ)?|ответ|answer|correct|key)$`, 'iu');
const H_POINTS = /^(?:ball|ballar|балл\w*|points?)$/iu;

const LATIN = 'ABCDEFGH';
const CYR = 'АБВГДЕЖЗ';
const optionIndex = (label: string) => {
  if (/^[1-8]$/.test(label)) return Number(label) - 1;
  const u = label.toUpperCase();
  const i = LATIN.indexOf(u);
  return i >= 0 ? i : CYR.indexOf(u);
};

type Layout = { headerRow: number; question: number; options: { col: number; index: number }[]; correct: number | null; points: number | null };

function findLayout(rows: string[][]): Layout | null {
  for (let r = 0; r < Math.min(rows.length, 6); r++) {
    const row = rows[r]!.map((c) => c.trim());
    const question = row.findIndex((c) => H_QUESTION.test(c));
    if (question < 0) continue;
    const options = row.flatMap((c, col) => {
      if (col === question) return [];
      const m = H_OPTION.exec(c);
      return m ? [{ col, index: optionIndex(m[1]!) }] : [];
    });
    const correct = row.findIndex((c, col) => col !== question && H_CORRECT.test(c) && !options.some((o) => o.col === col));
    const points = row.findIndex((c) => H_POINTS.test(c));
    return { headerRow: r, question, options, correct: correct >= 0 ? correct : null, points: points >= 0 ? points : null };
  }
  // No header: [№] question, options…, answer (a letter or a number in the last filled column).
  const sample = rows.filter((r) => r.some((c) => c.trim())).slice(0, 10);
  if (!sample.length) return null;
  const width = Math.max(...sample.map((r) => r.length));
  const numbered = sample.every((r) => /^\d{1,3}\.?$/.test((r[0] ?? '').trim()));
  const first = numbered ? 1 : 0;
  const lastIsAnswer = sample.filter((r) => /^(?:[A-HА-Зa-hа-з](?:\s*,\s*[A-HА-Зa-hа-з])*|[1-8])$/u.test((r[width - 1] ?? '').trim())).length >= Math.ceil(sample.length * 0.6);
  const optionCols = [];
  for (let c = first + 1; c < (lastIsAnswer ? width - 1 : width); c++) optionCols.push({ col: c, index: c - first - 1 });
  if (optionCols.length < 2) return null;
  return { headerRow: -1, question: first, options: optionCols, correct: lastIsAnswer ? width - 1 : null, points: null };
}

function answerIndexes(value: string, options: { text: string; index: number }[]): number[] | null {
  const v = value.trim();
  if (!v) return null;
  const parts = v.split(/\s*(?:,|;|\s+va\s+|\s+и\s+|\s+)\s*/u).filter(Boolean);
  if (parts.every((p) => /^[A-HА-Зa-hа-з]$|^[1-8]$/u.test(p))) {
    const ix = parts.map((p) => options.findIndex((o) => o.index === optionIndex(p)));
    return ix.every((i) => i >= 0) ? [...new Set(ix)].sort((a, b) => a - b) : null;
  }
  // The option's own text.
  const key = v.toLowerCase();
  const i = options.findIndex((o) => o.text.trim().toLowerCase() === key);
  return i >= 0 ? [i] : null;
}

/** Questions from one sheet, or null when the sheet does not look like a test. */
export function questionsFromTable(table: Table, from: CorrectFrom = 'table'): { questions: ParsedQuestion[]; points: boolean } | null {
  const layout = findLayout(table.rows);
  if (!layout) return null;
  const questions: ParsedQuestion[] = [];
  for (let r = layout.headerRow + 1; r < table.rows.length; r++) {
    const row = table.rows[r]!;
    const text = (row[layout.question] ?? '').trim();
    const raw = layout.options.map((o) => ({ index: o.index, text: (row[o.col] ?? '').trim() }));
    const answer = layout.correct !== null ? (row[layout.correct] ?? '').trim() : '';
    if (!text && raw.every((o) => !o.text) && !answer) continue;
    // A mark inside a cell: «*Mitoxondriya», «Mitoxondriya (to‘g‘ri)».
    const marked: number[] = [];
    const cells = raw
      .filter((o) => o.text)
      .map((o, k) => {
        let t = o.text;
        if (/^[*+#✓✔]\s*\S/u.test(t)) {
          marked.push(k);
          t = t.replace(/^[*+#✓✔]\s*/u, '');
        } else if (new RegExp(`\\s*\\((?:\\+|to${APOS}g${APOS}ri)\\)$|\\s+[*+✓✔]$`, 'iu').test(t)) {
          marked.push(k);
          t = t.replace(new RegExp(`\\s*\\((?:\\+|to${APOS}g${APOS}ri)\\)$|\\s+[*+✓✔]$`, 'iu'), '');
        }
        return { index: o.index, text: t.trim() };
      });
    const issues: Issue[] = [];
    let correct: (number | string)[] = [];
    let type: ParsedQuestion['type'] = 'single';
    let correctFrom: CorrectFrom | null = null;
    const fromCell = answer ? answerIndexes(answer, cells) : null;
    if (!cells.length && answer) {
      type = 'short';
      correct = [answer.slice(0, 200)];
      correctFrom = from;
    } else if (fromCell?.length) {
      correct = fromCell;
      correctFrom = from;
    } else if (marked.length) {
      correct = marked;
      correctFrom = from === 'ai' ? 'ai' : 'marker';
    } else if (answer) {
      issues.push({ code: 'no_correct', level: 'error', message: `To‘g‘ri javob «${answer.slice(0, 40)}» variantlarga mos kelmadi.` });
    }
    if (type !== 'short' && correct.length > 1) type = 'multiple';
    const pointsCell = layout.points !== null ? Number((row[layout.points] ?? '').replace(',', '.')) : Number.NaN;
    const needsConfirm = from === 'ai' && correct.length > 0;
    questions.push({
      number: questions.length + 1,
      type,
      text,
      options: cells.map((c) => c.text),
      correct,
      correctFrom,
      needsConfirm,
      confirmReason: needsConfirm ? 'AI skaner qilingan PDF’dan o‘qidi — savol, variantlar va javobni asl fayl bilan solishtirib tasdiqlang.' : null,
      issues,
      image: null,
      ...(Number.isInteger(pointsCell) && pointsCell >= 1 && pointsCell <= 100 ? { points: pointsCell } : {}),
    });
  }
  return { questions, points: layout.points !== null };
}
