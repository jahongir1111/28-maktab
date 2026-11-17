/**
 * The format of AI table reading, shared by every provider: the columns, the prompt, the JSON schema
 * and turning the model's JSON into rows. Pure module — no settings, no database — so the real-API
 * check (`npm run tekshir:pdf`) can use exactly what the import uses.
 */
import type { ImportKind } from '../db/schema.js';
import type { AiProviderName } from '../lib/env-files.js';

export type ExtractColumn = { key: string; title: string; hint: string };
/** What is being read: an import table, or the questions of a scanned test (teachers' «Fayldan test»). */
export type ExtractKind = ImportKind | 'exam_questions';
export type ExtractInput = {
  kind: ExtractKind;
  columns: ExtractColumn[];
  file: { mime: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'; data: Buffer };
  signal?: AbortSignal;
  /** Who asked (for the AI monitor). */
  userId?: string | null;
};
export type ExtractResult = {
  rows: Record<string, string>[];
  notes: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Which provider read the file, and the ones that failed before it (shown in the preview). */
  provider?: AiProviderName;
  failed?: { provider: AiProviderName; message: string }[];
};

/** The model's JSON → rows with exactly the import's columns (strings, trimmed; missing = empty). */
export function rowsFromJson(parsed: unknown, columns: ExtractColumn[]): { rows: Record<string, string>[]; notes: string } {
  const p = (parsed && typeof parsed === 'object' ? parsed : {}) as { rows?: unknown; notes?: unknown };
  const rows = Array.isArray(p.rows)
    ? p.rows
        .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
        .map((r) => Object.fromEntries(columns.map((c) => [c.key, typeof r[c.key] === 'string' ? (r[c.key] as string).trim() : ''])))
    : [];
  return { rows, notes: typeof p.notes === 'string' ? p.notes : '' };
}

const KIND_GUIDE: Record<ExtractKind, string> = {
  students: 'A list of students. One row per student. Class names look like "7-A".',
  teachers: 'A list of teachers. One row per teacher (or per teacher and subject if the document lists them that way).',
  parents: 'A list of parents with their children. One row per parent–child pair.',
  timetable:
    'A school timetable. Produce ONE ROW PER LESSON. If the document is a grid (days/lessons × classes, or one table per class), unroll it: for every filled cell output its class, weekday, lesson number, subject, teacher and room. Weekdays may be written in Uzbek, Russian or abbreviated — copy them as written. Empty cells produce no rows.',
  topics: 'A curriculum / thematic plan. One row per topic with its order number.',
  exam_questions:
    'A printed school test (multiple-choice questions). ONE ROW PER QUESTION, in the order printed. Copy the question text and every answer option exactly as printed, without the option letter. Fill "answer" ONLY when the document itself visibly marks the right option (an asterisk, a tick, bold/underline/colour, or an answer key table) — otherwise leave it empty; never decide the answer yourself. Leave unused option fields empty.',
};

export function extractionPrompt(input: Pick<ExtractInput, 'kind' | 'columns'>): { system: string; instruction: string } {
  const system = [
    'You transcribe tables from documents for a school management system in Uzbekistan.',
    'Rules:',
    '- Copy only what is visibly present in the document. Never invent, complete, correct or guess names, numbers, times or rooms.',
    '- If a value is missing or unreadable, use an empty string for it.',
    '- Keep names exactly as written (Uzbek Latin or Cyrillic, with their apostrophes).',
    '- Ignore signatures, stamps, headers and footers that are not table data.',
    '- In "notes" briefly mention anything that could not be read reliably (in Uzbek). Use an empty string if there is nothing to report.',
  ].join('\n');
  const cols = input.columns.map((c) => `- ${c.key}: ${c.title}${c.hint ? ` (${c.hint})` : ''}`).join('\n');
  const instruction = `${KIND_GUIDE[input.kind]}\n\nReturn the rows with these fields:\n${cols}`;
  return { system, instruction };
}

/** JSON schema for structured output: every field is a required string (empty when absent). */
export function extractionSchema(columns: ExtractColumn[]) {
  return {
    type: 'object',
    properties: {
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: Object.fromEntries(columns.map((c) => [c.key, { type: 'string' }])),
          required: columns.map((c) => c.key),
          additionalProperties: false,
        },
      },
      notes: { type: 'string' },
    },
    required: ['rows', 'notes'],
    additionalProperties: false,
  } as const;
}
