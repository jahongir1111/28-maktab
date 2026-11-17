/**
 * Types of reading a test from a teacher's file (DOCX, PDF, XLSX, CSV, TXT). The reader copies only
 * what is in the file: it never adds a question, an option or an answer of its own. What it cannot
 * tell for sure is reported, and a right answer that was not stated explicitly waits for the teacher.
 */

/** Per-character formatting from a Word file (bit flags). */
export const BOLD = 1;
export const UNDERLINE = 2;
/** Highlight or shading. */
export const MARKED = 4;
/** A colour other than black / automatic. */
export const COLORED = 8;

/** One line of the document; from DOCX also the formatting of each character and its pictures. */
export type SourceLine = { text: string; fmt?: Uint8Array; images?: string[] };

export type TestFileFormat = 'docx' | 'pdf' | 'xlsx' | 'csv' | 'txt';

/**
 * Where the right answer came from: a mark next to the option (`*B)`, `B) … (to‘g‘ri)`), an answer
 * key or «Javob: B» line, the answer column of a table — all explicit; or the formatting of a Word
 * file (bold, underline, highlight, colour) or AI reading of a scanned PDF — the teacher confirms those.
 */
export type CorrectFrom = 'marker' | 'key' | 'table' | 'format' | 'ai';

export type IssueLevel = 'error' | 'warning';
export type IssueCode = 'no_text' | 'few_options' | 'too_many_options' | 'duplicate_options' | 'no_correct' | 'unconfirmed' | 'duplicate_question' | 'too_long' | 'image_skipped';
export type Issue = { code: IssueCode; level: IssueLevel; message: string };

export type ParsedQuestion = {
  /** The number written in the file (or the order when the file has none). */
  number: number;
  type: 'single' | 'multiple' | 'short';
  text: string;
  options: string[];
  /** Indexes of the right options; for a short answer — the accepted texts. */
  correct: (number | string)[];
  correctFrom: CorrectFrom | null;
  /** The right answer is not certain: the teacher must confirm it before the test is saved. */
  needsConfirm: boolean;
  confirmReason: string | null;
  issues: Issue[];
  /** A picture of the question (DOCX: its path inside the file); the service stores it. */
  image: string | null;
  /** Points, when the file gives them (a «Ball» column). */
  points?: number;
};

export type FileNote = { code: string; level: IssueLevel; message: string };

export type ImageData = { mime: 'image/png' | 'image/jpeg' | 'image/webp'; data: Buffer };

export type ParsedTest = {
  format: TestFileFormat;
  title: string | null;
  topic: string | null;
  /** Minutes, when the file says so («Vaqt: 40 daqiqa»). */
  timeLimitMin: number | null;
  questions: ParsedQuestion[];
  notes: FileNote[];
  images: Map<string, ImageData>;
  /** The questions were read by AI from a scanned PDF (every answer waits for the teacher). */
  readByAi?: boolean;
};

/** Limits of one test (the same as the test editor). */
export const MAX_QUESTIONS = 100;
export const MAX_OPTIONS = 8;
export const MAX_QUESTION_TEXT = 2000;
export const MAX_OPTION_TEXT = 300;
export const MAX_TEST_FILE_BYTES = 10 * 1024 * 1024;
