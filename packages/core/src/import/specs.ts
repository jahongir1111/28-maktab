/**
 * Column recognition for imports. Header cells are matched in Uzbek (Latin/Cyrillic), Russian and
 * English, ignoring case, punctuation and apostrophe variants ("F.I.Sh.", "ФИО", "Full name").
 * Also converts the two common grid layouts of school timetables into flat lesson rows.
 */
import type { ImportKind } from '../db/schema.js';
import { matchKey, parseClassName, parseLessonNumber, parseWeekday, tidyRoom } from '../lib/text.js';
import type { Table } from './tabular.js';

export type Row = Record<string, string> & { _row: string; _sheet: string };

/** Header cell → compact comparable form ("F.I.Sh." → "fish", "№" → "nomer"). */
export function compact(cell: string): string {
  const raw = cell.trim();
  if (/^(№|#|n|no|t\/r|т\/р|п\/п|r\/t)\.?$/i.test(raw)) return 'nomer';
  return matchKey(raw)
    .replace(/\(.*?\)/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

const NAME = [
  'fish',
  'fio',
  'фиш',
  'фио',
  'toliqism',
  'toliqismi',
  'ismfamiliya',
  'familiyaism',
  'familiyaismi',
  'familiyaismisharifi',
  'familiyaismiotasiningismi',
  'fullname',
  'name',
  'ismifamiliyasi',
];
const COMMON = {
  lastName: ['familiya', 'familiyasi', 'фамилия', 'lastname', 'surname'],
  firstName: ['ism', 'ismi', 'имя', 'firstname'],
  middleName: ['otasiningismi', 'sharifi', 'отчество', 'middlename', 'patronymic'],
  login: ['login', 'логин', 'username', 'foydalanuvchinomi'],
  phone: ['telefon', 'tel', 'telefonraqami', 'telraqami', 'телефон', 'phone', 'mobil', 'mobiltelefon', 'telefonraqam'],
};

/** A part of a class taught separately: «1-guruh», «2-guruh» (see services/groups.ts). */
const GROUP = ['guruh', 'guruhi', 'guruhnomi', 'kichikguruh', 'группа', 'подгруппа', 'гуруҳ', 'гурух', 'group', 'subgroup'];

type Spec = { kind: ImportKind; columns: Record<string, string[]>; required: string[][] };

/** For each kind: recognised columns, and alternatives of required column sets. */
export const SPECS: Record<ImportKind, Spec> = {
  students: {
    kind: 'students',
    columns: {
      fullName: [...NAME, 'oquvchi', 'oquvchifish', 'oquvchiningfish', 'oquvchiismi', 'oquvchilar', 'ученик', 'учащийся', 'student', 'studentname'],
      ...COMMON,
      className: ['sinf', 'sinfi', 'класс', 'class'],
      group: GROUP,
      parentName: ['otaonafish', 'otaona', 'otaonaningfish', 'otaonaismi', 'otaonaismifamiliyasi', 'vasiy', 'vasiyfish', 'родитель', 'родительфио', 'фиородителя', 'parent', 'parentname'],
      parentPhone: ['otaonatelefoni', 'otaonatel', 'otaonaningtelefoni', 'otaonatelefonraqami', 'vasiytelefoni', 'телефонродителя', 'parentphone'],
      parentLogin: ['otaonalogini', 'parentlogin'],
    },
    required: [
      ['fullName', 'className'],
      ['lastName', 'firstName', 'className'],
      // Older files wrote the class in a «Guruh» column (see planStudents).
      ['fullName', 'group'],
      ['lastName', 'firstName', 'group'],
    ],
  },
  teachers: {
    kind: 'teachers',
    columns: {
      fullName: [...NAME, 'oqituvchi', 'oqituvchifish', 'oqituvchiningfish', 'oqituvchilar', 'учитель', 'преподаватель', 'teacher', 'teachername'],
      ...COMMON,
      subject: ['fan', 'fani', 'fanlar', 'предмет', 'предметы', 'subject', 'subjects'],
      classes: ['sinflar', 'sinflari', 'darsberadigansinflar', 'классы', 'classes'],
    },
    required: [['fullName'], ['lastName', 'firstName']],
  },
  parents: {
    kind: 'parents',
    columns: {
      fullName: [...NAME, 'otaona', 'otaonafish', 'otaonaningfish', 'vasiy', 'родитель', 'фиородителя', 'parent', 'parentname'],
      ...COMMON,
      childLogin: ['farzandlogini', 'oquvchilogini', 'childlogin', 'studentlogin', 'логинученика'],
      childName: ['farzand', 'farzandi', 'farzandfish', 'farzandningfish', 'oquvchi', 'oquvchifish', 'ребенок', 'ученик', 'child', 'childname', 'student'],
      childClass: ['farzandsinfi', 'oquvchisinfi', 'sinf', 'sinfi', 'класс', 'class'],
    },
    required: [
      ['fullName', 'childLogin'],
      ['fullName', 'childName', 'childClass'],
    ],
  },
  timetable: {
    kind: 'timetable',
    columns: {
      className: ['sinf', 'sinfi', 'класс', 'class'],
      weekday: ['kun', 'haftakuni', 'kuni', 'день', 'деньнедели', 'day', 'weekday'],
      lesson: ['dars', 'darsraqami', 'darsnomeri', 'para', 'урок', 'номерурока', 'lesson', 'nomer', 'soat'],
      time: ['vaqt', 'vaqti', 'darsvaqti', 'время', 'time'],
      subject: ['fan', 'fani', 'предмет', 'subject'],
      teacher: ['oqituvchi', 'oqituvchifish', 'учитель', 'преподаватель', 'teacher'],
      room: ['xona', 'kabinet', 'xonaraqami', 'кабинет', 'аудитория', 'room', 'auditoriya'],
      shift: ['smena', 'смена', 'shift'],
      group: GROUP,
    },
    required: [['className', 'weekday', 'lesson', 'subject', 'teacher']],
  },
  topics: {
    kind: 'topics',
    columns: {
      subject: ['fan', 'fani', 'предмет', 'subject'],
      grade: ['sinf', 'sinfdarajasi', 'sinflar', 'класс', 'grade', 'parallel'],
      position: ['nomer', 'tr', 'tartibraqami', 'raqam', 'number', 'darsraqami', 'mavzuraqami'],
      title: ['mavzu', 'mavzunomi', 'mavzular', 'darsmavzusi', 'тема', 'темаурока', 'topic', 'title'],
      quarter: ['chorak', 'четверть', 'quarter', 'term'],
      hours: ['soat', 'soatlar', 'soati', 'soatsoni', 'часы', 'часов', 'hours'],
      description: ['izoh', 'tavsif', 'описание', 'примечание', 'description', 'note'],
    },
    required: [['subject', 'grade', 'title']],
  },
};

type HeaderMatch = { rowIndex: number; mapping: Map<number, string>; score: number };

function matchHeaderRow(cells: string[], spec: Spec): Map<number, string> {
  const exact = new Map<string, string>();
  for (const [key, aliases] of Object.entries(spec.columns)) for (const a of aliases) if (!exact.has(a)) exact.set(a, key);
  const mapping = new Map<number, string>();
  const used = new Set<string>();
  // Exact matches first, then "contains" matches choosing the most specific (longest) alias.
  cells.forEach((cell, i) => {
    const c = compact(cell);
    const key = c ? exact.get(c) : undefined;
    if (key && !used.has(key)) {
      mapping.set(i, key);
      used.add(key);
    }
  });
  cells.forEach((cell, i) => {
    if (mapping.has(i)) return;
    const c = compact(cell);
    if (c.length < 3) return;
    let best: { key: string; len: number } | null = null;
    for (const [key, aliases] of Object.entries(spec.columns)) {
      if (used.has(key)) continue;
      for (const a of aliases) if (a.length >= 4 && c.includes(a) && (!best || a.length > best.len)) best = { key, len: a.length };
    }
    if (best) {
      mapping.set(i, best.key);
      used.add(best.key);
    }
  });
  return mapping;
}

function requiredOk(keys: Set<string>, spec: Spec, implied: string[] = []): boolean {
  return spec.required.some((set) => set.every((k) => keys.has(k) || implied.includes(k)));
}

/** Best header row within the first rows of a table for one kind. */
export function findHeader(table: Table, spec: Spec, implied: string[] = []): HeaderMatch | null {
  let best: HeaderMatch | null = null;
  for (let i = 0; i < Math.min(20, table.rows.length); i++) {
    const mapping = matchHeaderRow(table.rows[i]!, spec);
    const keys = new Set(mapping.values());
    if (!requiredOk(keys, spec, implied)) continue;
    if (!best || mapping.size > best.score) best = { rowIndex: i, mapping, score: mapping.size };
  }
  return best;
}

function rowsFrom(table: Table, h: HeaderMatch, extra: Record<string, string> = {}): Row[] {
  const header = table.rows[h.rowIndex]!;
  const out: Row[] = [];
  for (let i = h.rowIndex + 1; i < table.rows.length; i++) {
    const cells = table.rows[i]!;
    if (cells.every((c) => !c)) continue;
    // A repeated header line inside the data (e.g. on every printed page) is skipped.
    if ([...h.mapping.keys()].every((col) => compact(cells[col] ?? '') === compact(header[col] ?? ''))) continue;
    const row: Row = { _row: String(i + 1), _sheet: table.name, ...extra };
    for (const [col, key] of h.mapping) row[key] = cells[col] ?? '';
    out.push(row);
  }
  return out;
}

export type Extracted = { kind: ImportKind; rows: Row[]; format: 'table' | 'grid' | 'class-sheets'; sheets: string[] };

type Found = Extracted & { score: number };

/** Rows of one kind from all sheets that have a recognisable header. */
function extractKind(tables: Table[], kind: ImportKind): Found | null {
  const spec = SPECS[kind];
  const rows: Row[] = [];
  const sheets: string[] = [];
  let score = 0;
  for (const t of tables) {
    // A students sheet named like a class ("7-A") may omit the class column.
    const sheetClass = kind === 'students' && parseClassName(t.name) ? t.name : null;
    const h = findHeader(t, spec, sheetClass ? ['className'] : []);
    if (!h) continue;
    const hasClassCol = [...h.mapping.values()].includes('className');
    rows.push(...rowsFrom(t, h, sheetClass && !hasClassCol ? { className: sheetClass } : {}));
    sheets.push(t.name);
    score = Math.max(score, h.score);
  }
  return sheets.length ? { kind, rows, format: 'table', sheets, score } : null;
}

// ---------------- Timetable grids ----------------

/**
 * "Matematika\nAliyev A.\n204", "Matematika / Aliyev A. / 204", "Matematika (Aliyev A.) 204" → parts.
 * Four or more parts (two subjects and two teachers) are two lessons in one cell: `extra` keeps the
 * rest so the import can say so instead of dropping it.
 */
export function splitLessonCell(cell: string): { subject: string; teacher: string; room: string; extra?: string } | null {
  const t = cell.trim();
  if (!t || /^[-–—x×.]+$/i.test(t)) return null;
  let parts = t
    .split(/\n|\s+\/\s+|\s*\|\s*|\s*;\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 1) {
    const m = /^(.+?)\s*\((.+?)\)\s*(.*)$/.exec(t);
    if (m) parts = [m[1]!, m[2]!, m[3]!].map((p) => p.trim()).filter(Boolean);
  }
  let room = '';
  const isRoom = (p: string) => /^(\d{1,4}[a-zA-Zа-яА-Я]?|\d{1,4}\s*-?\s*(xona|каб.*)|(xona|каб(инет)?\.?|kab\.?)\s*\d{1,4}[a-zA-Z]?|sport\s*zal.*|faollar\s*zali|zal)$/iu.test(p);
  const roomIdx = parts.findIndex((p, i) => i > 0 && isRoom(p));
  if (roomIdx > 0) {
    room = tidyRoom(parts[roomIdx]!) ?? '';
    parts.splice(roomIdx, 1);
  }
  return { subject: parts[0] ?? '', teacher: parts[1] ?? '', room, ...(parts.length >= 4 ? { extra: parts.slice(2).join(' / ') } : {}) };
}

// ---------------- Groups inside cells ----------------

const WORDS = '(?:guruhi|guruh|gr|группа|гр|гуруҳи|гуруҳ|гурух|group)';
/** «1-guruh», «1 gr.», «I guruh», «1-гуруҳ», «guruh 1», «gr.2», «группа 1» — not inside a word. */
const WORD_MARKER = String.raw`(?<![\p{L}\d])(\d{1,2}|III|II|IV|I)\s*-?\s*${WORDS}\.?(?![\p{L}])|(?<![\p{L}])${WORDS}\.?\s*-?\s*(\d{1,2})(?!\d)`;
/** «(1)» right after a subject — trusted only in a cell that names at least two groups. */
const BARE_MARKER = String.raw`\(\s*([1-4])\s*\)`;
const MARKER = new RegExp(WORD_MARKER, 'iu');
const ANY_MARKER = new RegExp(`${WORD_MARKER}|${BARE_MARKER}`, 'iu');
const ANY_MARKER_G = new RegExp(ANY_MARKER.source, 'giu');

/** «Ingliz tili (1-guruh)» → { text: 'Ingliz tili', group: '1-guruh' }; no marker → group null. «7-A/1» → 7-A, 1-guruh. */
export function extractGroupMarker(raw: string, marker: RegExp = MARKER): { text: string; group: string | null } {
  const slash = /^(.*\d\s*-?\s*\p{L}{1,3})\s*[/\\]\s*([1-9])$/u.exec(raw.trim());
  if (slash) return { text: slash[1]!.trim(), group: `${slash[2]}-guruh` };
  const m = marker.exec(raw);
  if (!m) return { text: raw.trim(), group: null };
  const num = (m[1] ?? m[2] ?? m[3] ?? '').toUpperCase();
  const n = /^\d+$/.test(num) ? Number(num) : ({ I: 1, II: 2, III: 3, IV: 4 } as Record<string, number>)[num];
  const text = (raw.slice(0, m.index) + raw.slice(m.index + m[0].length))
    .replace(/\(\s*\)/g, '')
    .replace(/\(\s*$|^\s*\)/g, '')
    .replace(/[\s,:–—-]+$/u, '')
    .replace(/^[\s,:–—-]+/u, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { text, group: n ? `${n}-guruh` : null };
}

/** «Karimova N. (204)», «Karimova N. 204», «Karimova N., 204-xona» → teacher and room. */
function teacherAndRoom(text: string): string[] {
  const m = /^(.*?)[\s,]*\(?\s*((?:xona|kab\.?|каб\.?)\s*\d{1,4}[a-zA-Zа-яА-Я]?|\d{1,4}[a-zA-Zа-яА-Я]?(?:\s*-?\s*xona)?)\s*\)?$/u.exec(text.trim());
  return m?.[1] && m[2] ? [m[1].trim(), m[2].trim()] : [text.trim()];
}

export type CellLesson = { subject: string; teacher: string; room: string; group: string };

/**
 * A timetable cell with group lessons — «Ingliz tili (1-guruh) Karimova 204 / Ingliz tili (2-guruh)
 * Aliyev 205», or a subject line followed by «1-gr: Karimova (204)» and «2-gr: Aliyev (205)» — into
 * one lesson per group. A cell without group markers → null (an ordinary lesson).
 */
export function splitGroupedCell(cell: string): CellLesson[] | null {
  const t = cell.trim();
  if (!t) return null;
  const marker = (t.match(ANY_MARKER_G)?.length ?? 0) >= 2 ? ANY_MARKER : MARKER;
  if (!marker.test(t)) return null;
  const chunks = t
    .split(/\n|\s+\/\s+|\s*\|\s*|\s*;\s*|\s+\/\/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  let header = '';
  const lessons: { group: string; parts: string[] }[] = [];
  for (const chunk of chunks) {
    const m = marker.exec(chunk);
    if (!m) {
      if (lessons.length === 0) header = header ? `${header} ${chunk}` : chunk;
      else lessons.at(-1)!.parts.push(...teacherAndRoom(chunk));
      continue;
    }
    const { group } = extractGroupMarker(chunk, marker);
    const before = chunk
      .slice(0, m.index)
      .replace(/[\s,:–—(-]+$/u, '')
      .trim();
    const after = chunk
      .slice(m.index + m[0].length)
      .replace(/^[\s,:–—)-]+/u, '')
      .trim();
    const parts = [before || header].filter(Boolean);
    if (after) parts.push(...teacherAndRoom(after));
    lessons.push({ group: group ?? '', parts });
  }
  if (lessons.length === 0) return null;
  return lessons.map((l) => {
    const p = splitLessonCell(l.parts.join('\n')) ?? { subject: '', teacher: '', room: '' };
    return { ...p, group: l.group };
  });
}

/** A parsed cell lesson as row fields (two lessons without groups → `ambiguous`, reported by the planner). */
function lessonRow(p: { subject: string; teacher: string; room: string; extra?: string; group?: string }): Record<string, string> {
  return { subject: p.subject, teacher: p.teacher, room: p.room, group: p.group ?? '', ...(p.extra ? { ambiguous: p.extra } : {}) };
}

/** One cell → its lesson(s): group lessons when the cell names groups, otherwise one lesson. */
function cellLessons(cell: string): (ReturnType<typeof splitLessonCell> & { group?: string })[] {
  const grouped = splitGroupedCell(cell);
  if (grouped) return grouped;
  const one = splitLessonCell(cell);
  return one ? [one] : [];
}

/** Rows = day + lesson number (+ time), columns = classes ("5-A", "5-B", …). */
function gridByClassColumns(t: Table): Row[] | null {
  for (let h = 0; h < Math.min(15, t.rows.length); h++) {
    const header = t.rows[h]!;
    // Class columns look like "5-A": a number and a letter (a bare "1" is a lesson number, not a class).
    const classCols = header.map((c, i) => ({ i, cls: parseClassName(c) })).filter((x) => x.cls && /\d/.test(header[x.i]!) && /\p{L}/u.test(header[x.i]!));
    if (classCols.length === 0) continue;
    const firstClassCol = Math.min(...classCols.map((c) => c.i));
    const spec = SPECS.timetable;
    const labels = matchHeaderRow(header.slice(0, firstClassCol), { ...spec, required: [] });
    let dayCol = [...labels.entries()].find(([, k]) => k === 'weekday')?.[0];
    let lessonCol = [...labels.entries()].find(([, k]) => k === 'lesson')?.[0];
    // One class column ("Kun | № | 7-A") counts only when the header itself names the day and the
    // lesson columns — a lone "7-A" elsewhere is more likely a title than a timetable column.
    if (classCols.length === 1 && (dayCol === undefined || lessonCol === undefined)) continue;
    const timeCol = [...labels.entries()].find(([, k]) => k === 'time')?.[0];
    const body = t.rows.slice(h + 1);
    // Fall back to content: the column whose cells are weekday names / lesson numbers.
    for (let c = 0; c < firstClassCol; c++) {
      if (dayCol === undefined && body.filter((r) => r[c] && parseWeekday(r[c]!)).length >= 1) dayCol = c;
      else if (lessonCol === undefined && c !== dayCol && body.filter((r) => r[c] && parseLessonNumber(r[c]!)).length >= 2) lessonCol = c;
    }
    if (dayCol === undefined || lessonCol === undefined) continue;
    const out: Row[] = [];
    let day = '';
    body.forEach((cells, k) => {
      if (cells[dayCol!]) day = cells[dayCol!]!; // merged day cells: forward-fill
      const lesson = cells[lessonCol!] ?? '';
      if (!lesson) return;
      for (const { i, cls } of classCols) {
        for (const parts of cellLessons(cells[i] ?? '')) {
          out.push({ _row: `${h + k + 2}`, _sheet: t.name, className: cls!.name, weekday: day, lesson, time: timeCol !== undefined ? (cells[timeCol] ?? '') : '', ...lessonRow(parts!) });
        }
      }
    });
    return out;
  }
  return null;
}

/** One sheet per class: rows = lessons, columns = weekdays; the class comes from the sheet name or a title cell. */
function classSheet(t: Table): Row[] | null {
  for (let h = 0; h < Math.min(15, t.rows.length); h++) {
    const header = t.rows[h]!;
    const dayCols = header.map((c, i) => ({ i, wd: c ? parseWeekday(c) : null })).filter((x) => x.wd);
    if (dayCols.length < 3) continue;
    let cls = parseClassName(t.name);
    for (let r = 0; r < h && !cls; r++) for (const c of t.rows[r]!) if (!cls && c) cls = parseClassName(c.replace(/dars jadvali|jadval/gi, '').trim());
    if (!cls) continue;
    const firstDay = Math.min(...dayCols.map((d) => d.i));
    const labels = matchHeaderRow(header.slice(0, firstDay), { ...SPECS.timetable, required: [] });
    const lessonCol = [...labels.entries()].find(([, k]) => k === 'lesson')?.[0] ?? 0;
    const timeCol = [...labels.entries()].find(([, k]) => k === 'time')?.[0];
    const out: Row[] = [];
    t.rows.slice(h + 1).forEach((cells, k) => {
      const lesson = cells[lessonCol] ?? '';
      if (!lesson) return;
      for (const { i, wd } of dayCols) {
        for (const parts of cellLessons(cells[i] ?? '')) {
          out.push({ _row: `${h + k + 2}`, _sheet: t.name, className: cls.name, weekday: String(wd), lesson, time: timeCol !== undefined ? (cells[timeCol] ?? '') : '', ...lessonRow(parts!) });
        }
      }
    });
    return out;
  }
  return null;
}

function extractTimetable(tables: Table[]): Extracted | null {
  const flat = extractKind(tables, 'timetable');
  if (flat && flat.rows.length) return flat;
  const rows: Row[] = [];
  const sheets: string[] = [];
  let format: Extracted['format'] = 'grid';
  for (const t of tables) {
    const grid = gridByClassColumns(t);
    if (grid?.length) {
      rows.push(...grid);
      sheets.push(t.name);
      continue;
    }
    const perClass = classSheet(t);
    if (perClass?.length) {
      rows.push(...perClass);
      sheets.push(t.name);
      format = 'class-sheets';
    }
  }
  return sheets.length ? { kind: 'timetable', rows, format, sheets } : null;
}

export type Detection = { ok: true; data: Extracted } | { ok: false; reason: 'no_header' | 'ambiguous'; candidates: ImportKind[] };

/** Extract rows for the requested kind, or detect the kind from the headers. */
export function extractRows(tables: Table[], kind?: ImportKind | null): Detection {
  if (kind) {
    const data = kind === 'timetable' ? extractTimetable(tables) : extractKind(tables, kind);
    return data ? { ok: true, data } : { ok: false, reason: 'no_header', candidates: [] };
  }
  const found = (['students', 'teachers', 'parents', 'topics'] as ImportKind[]).map((k) => extractKind(tables, k)).filter((x): x is Found => Boolean(x && x.rows.length));
  const tt = extractTimetable(tables);
  if (tt?.rows.length) found.push({ ...tt, score: 10 });
  if (found.length === 0) return { ok: false, reason: 'no_header', candidates: [] };
  found.sort((a, b) => b.score - a.score);
  if (found.length > 1 && found[0]!.score === found[1]!.score) return { ok: false, reason: 'ambiguous', candidates: found.filter((f) => f.score === found[0]!.score).map((f) => f.kind) };
  return { ok: true, data: found[0]! };
}

/** Column titles used in templates and in AI extraction (canonical header for each key). */
export const TEMPLATE_COLUMNS: Record<ImportKind, { key: string; title: string; required: boolean; hint: string }[]> = {
  students: [
    { key: 'fullName', title: 'F.I.Sh.', required: true, hint: 'Familiya Ism Otasining ismi' },
    { key: 'className', title: 'Sinf', required: true, hint: 'Masalan: 7-A (yo‘q bo‘lsa avtomatik yaratiladi)' },
    { key: 'group', title: 'Guruh', required: false, hint: 'Ixtiyoriy: 1-guruh / 2-guruh (til, informatika…). Bo‘sh — guruhi o‘zgarmaydi' },
    { key: 'login', title: 'Login', required: false, hint: 'Bo‘sh qolsa ismdan yaratiladi (familiya.ism yoki ism.familiya — «Maktab va sozlamalar»)' },
    { key: 'phone', title: 'Telefon', required: false, hint: '+998 90 123 45 67' },
    { key: 'parentName', title: 'Ota-ona F.I.Sh.', required: false, hint: 'To‘ldirilsa ota-ona hisobi yaratiladi va bog‘lanadi' },
    { key: 'parentPhone', title: 'Ota-ona telefoni', required: false, hint: 'Aka-uka/opa-singillar uchun bitta ota-ona hisobi telefon bo‘yicha topiladi' },
  ],
  teachers: [
    { key: 'fullName', title: 'F.I.Sh.', required: true, hint: 'Familiya Ism Otasining ismi' },
    { key: 'login', title: 'Login', required: false, hint: 'Bo‘sh qolsa avtomatik yaratiladi' },
    { key: 'phone', title: 'Telefon', required: false, hint: '+998 90 123 45 67' },
    { key: 'subject', title: 'Fan', required: false, hint: 'Masalan: Matematika' },
    { key: 'classes', title: 'Sinflar', required: false, hint: 'Vergul bilan: 5-A, 5-B, 6-A' },
  ],
  parents: [
    { key: 'fullName', title: 'F.I.Sh.', required: true, hint: 'Ota-onaning to‘liq ismi' },
    { key: 'phone', title: 'Telefon', required: false, hint: '+998 90 123 45 67' },
    { key: 'login', title: 'Login', required: false, hint: 'Bo‘sh qolsa avtomatik yaratiladi' },
    { key: 'childLogin', title: 'Farzand logini', required: false, hint: 'Yoki farzand F.I.Sh. va sinfi' },
    { key: 'childName', title: 'Farzand F.I.Sh.', required: false, hint: 'Login bo‘lmasa' },
    { key: 'childClass', title: 'Farzand sinfi', required: false, hint: 'Masalan: 7-A' },
  ],
  timetable: [
    { key: 'className', title: 'Sinf', required: true, hint: '7-A' },
    { key: 'weekday', title: 'Kun', required: true, hint: 'Dushanba … Shanba' },
    { key: 'lesson', title: 'Dars', required: true, hint: '1–10' },
    { key: 'time', title: 'Vaqt', required: false, hint: '08:00-08:45' },
    { key: 'subject', title: 'Fan', required: true, hint: 'Matematika' },
    { key: 'teacher', title: 'O‘qituvchi', required: true, hint: 'To‘liq ism, «Familiya I.» yoki login' },
    { key: 'room', title: 'Xona', required: false, hint: '204' },
    { key: 'shift', title: 'Smena', required: false, hint: '1 yoki 2' },
    { key: 'group', title: 'Guruh', required: false, hint: 'Guruh darsi bo‘lsa: 1-guruh / 2-guruh (bir vaqtda ikki guruh — ikki qator)' },
  ],
  topics: [
    { key: 'subject', title: 'Fan', required: true, hint: 'Matematika' },
    { key: 'grade', title: 'Sinf', required: true, hint: '7 (yoki 7-A)' },
    { key: 'position', title: '№', required: false, hint: 'Tartib raqami' },
    { key: 'title', title: 'Mavzu', required: true, hint: 'Mavzu nomi' },
    { key: 'quarter', title: 'Chorak', required: false, hint: '1–4' },
    { key: 'hours', title: 'Soat', required: false, hint: 'Soatlar soni' },
    { key: 'description', title: 'Izoh', required: false, hint: '' },
  ],
};

export { tidyRoom };
