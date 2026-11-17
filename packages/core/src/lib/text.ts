/**
 * Text normalization for school data (names, classes, subjects, weekdays, times, phones).
 * Uzbek is written in Latin and (in older records) Cyrillic, with several apostrophe variants
 * (ʻ ʼ ‘ ’ ' `), so every comparison goes through these helpers.
 */

const APOSTROPHES = /[ʻʼʹ‘’`´'′]/g;

/** Key for case/space/apostrophe-insensitive comparison. */
export function matchKey(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(APOSTROPHES, "'")
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}

/** Collapse whitespace and use the typography of the app: o‘/g‘ with ‘, other apostrophes with ’. */
export function tidyText(s: string): string {
  return s
    .normalize('NFC')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim()
    .replace(/([oOgG])[ʻʼʹ‘’`´'′]/g, '$1‘')
    .replace(/[ʻʼʹ’`´'′]/g, '’');
}

/** "ALIYEV VALI" → "Aliyev Vali"; mixed-case input is left alone. */
export function tidyPersonName(s: string): string {
  const t = tidyText(s);
  const letters = t.replace(/[^\p{L}]/gu, '');
  if (letters.length > 1 && letters === letters.toUpperCase()) {
    return t.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
  }
  return t;
}

const CYR: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ғ: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'j',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  қ: 'q',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ў: 'o',
  ф: 'f',
  х: 'x',
  ҳ: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sh',
  ъ: '',
  ы: 'i',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  і: 'i',
  ї: 'yi',
  є: 'ye',
};

/** Uzbek/Russian Cyrillic → Latin, lower-cased. */
export function transliterate(s: string): string {
  return s
    .toLowerCase()
    .split('')
    .map((ch) => CYR[ch] ?? ch)
    .join('');
}

/** ASCII login part from a name: "G‘ulomov" → "gulomov", "Ўткир" → "otkir". */
export function loginPart(s: string): string {
  // Transliterate first (ў, й are precomposed letters), then drop accents of Latin letters (é → e).
  return transliterate(s.normalize('NFC'))
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(APOSTROPHES, '')
    .replace(/[^a-z0-9]/g, '');
}

/** How a school makes new logins from «Familiya Ism Otasining ismi» (school_settings.login_style). */
export const LOGIN_STYLES = ['familiya.ism', 'ism.familiya'] as const;
export type LoginStyle = (typeof LOGIN_STYLES)[number];
export const isLoginStyle = (v: unknown): v is LoginStyle => typeof v === 'string' && (LOGIN_STYLES as readonly string[]).includes(v);

/**
 * Login suggestion from "Familiya Ism Otasining ismi": «familiya.ism» ("Esanov Rustam" → esanov.rustam) or,
 * when the school chose it, «ism.familiya» (→ rustam.esanov). A one-word name gives that word alone.
 */
export function loginFromName(fullName: string, style: LoginStyle = 'familiya.ism'): string {
  const pair = fullName.split(/\s+/).map(loginPart).filter(Boolean).slice(0, 2);
  if (style === 'ism.familiya') pair.reverse();
  const base = pair.join('.').slice(0, 36);
  return base.length >= 3 ? base : `user${base}`;
}

/** Uzbek phone numbers → "+998XXXXXXXXX"; other plausible international numbers are kept as digits with "+". */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 9) return `+998${digits}`;
  if (digits.length === 12 && digits.startsWith('998')) return `+${digits}`;
  if (raw.trim().startsWith('+') && digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

// ---------------- Classes ----------------

/** "7 a", "7-А" (Cyrillic), "7A sinf", "7-«B»" → { name: "7-A", grade: 7 }. Letters are transliterated to Latin. */
export function parseClassName(raw: string): { name: string; grade: number } | null {
  const t = raw
    .normalize('NFC')
    .replace(/sinf|класс|class/giu, '')
    .replace(/[«»"“”„()]/g, '')
    .trim()
    .replace(/[-–—._/\s]+$/, '');
  const m = /^(\d{1,2})\s*[-–—._/ ]?\s*([\p{L}]{1,3})?$/u.exec(t);
  if (!m) return null;
  const grade = Number(m[1]);
  if (!Number.isInteger(grade) || grade < 1 || grade > 11) return null;
  const letter = m[2] ? transliterate(m[2]).replace(APOSTROPHES, '').toUpperCase() : '';
  if (m[2] && !/^[A-Z]{1,4}$/.test(letter)) return null;
  return { name: letter ? `${grade}-${letter}` : String(grade), grade };
}

/** Comparison key for class names created manually ("7-a", "7-А") or by import ("7-A"). */
export function classKey(name: string): string {
  return parseClassName(name)?.name ?? matchKey(name).toUpperCase();
}

// ---------------- Weekdays ----------------

const WEEKDAY_NAMES: [number, string[]][] = [
  [1, ['dushanba', 'du', 'душанба', 'понедельник', 'пн', 'monday', 'mon']],
  [2, ['seshanba', 'se', 'сешанба', 'вторник', 'вт', 'tuesday', 'tue']],
  [3, ['chorshanba', 'cho', 'чоршанба', 'среда', 'ср', 'wednesday', 'wed']],
  [4, ['payshanba', 'pa', 'пайшанба', 'четверг', 'чт', 'thursday', 'thu']],
  [5, ['juma', 'ju', 'жума', 'пятница', 'пт', 'friday', 'fri']],
  [6, ['shanba', 'sha', 'шанба', 'суббота', 'сб', 'saturday', 'sat']],
];

/** Weekday name/abbreviation (Uzbek Latin/Cyrillic, Russian, English) or 1–6 → 1–6; Sunday and unknown → null. */
export function parseWeekday(raw: string): number | null {
  const t = matchKey(raw).replace(/[.,:]/g, '').replace(/kuni$/, '').trim();
  if (/^[1-6]$/.test(t)) return Number(t);
  for (const [n, names] of WEEKDAY_NAMES) if (names.includes(t)) return n;
  for (const [n, names] of WEEKDAY_NAMES) if (names.some((x) => x.length >= 5 && t.startsWith(x))) return n;
  // Unique prefix of a full name: "chor" → chorshanba, "pay" → payshanba.
  if (t.length >= 3) {
    const hits = WEEKDAY_NAMES.filter(([, names]) => names.some((x) => x.length >= 5 && x.startsWith(t)));
    if (hits.length === 1) return hits[0]![0];
  }
  return null;
}

// ---------------- Times ----------------

const pad = (n: number) => String(n).padStart(2, '0');

function hm(h: number, m: number): string | null {
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${pad(h)}:${pad(m)}`;
}

/** One time of day: "8:00", "08.30", "8:00:00", Excel day fraction (0.3333) → "HH:MM". */
export function parseTimeOfDay(raw: string | number): string | null {
  if (typeof raw === 'number') {
    if (raw < 0 || raw >= 1) return null;
    const minutes = Math.round(raw * 24 * 60);
    return hm(Math.floor(minutes / 60), minutes % 60);
  }
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(raw.trim());
  return m ? hm(Number(m[1]), Number(m[2])) : null;
}

/** "08:00-08:45", "8.00 – 8.45" → { start, end } (start before end). */
export function parseTimeRange(raw: string): { start: string; end: string } | null {
  const parts = raw.split(/\s*[-–—]\s*/);
  if (parts.length !== 2) return null;
  const start = parseTimeOfDay(parts[0]!);
  const end = parseTimeOfDay(parts[1]!);
  if (!start || !end || start >= end) return null;
  return { start, end };
}

/** Lesson number from "1", "1-dars", "1 soat", "I" → 1–10. */
export function parseLessonNumber(raw: string): number | null {
  const t = raw.trim().toLowerCase();
  const roman: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
  if (roman[t]) return roman[t]!;
  const m = /^(\d{1,2})(?:\s*[-.]?\s*(?:dars|soat|para|урок|-?chi))?\.?$/u.exec(t);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 10 ? n : null;
}

/** Room "204-xona", "каб. 12", "Xona 3" → "204", "12", "3"; other labels (e.g. "Sport zal") are kept tidy. */
export function tidyRoom(raw: string): string | null {
  const t = tidyText(raw)
    .replace(/^(xona|каб(инет)?\.?|kab\.?|room)\s*/i, '')
    .replace(/\s*-?\s*(xona|каб(инет)?\.?)$/i, '')
    .trim();
  return t ? t.slice(0, 30) : null;
}

/** Spreadsheet date cells and "DD.MM.YYYY" / "YYYY-MM-DD" text → ISO date. */
export function parseDateCell(raw: string): string | null {
  const t = raw.trim();
  let iso: string | null = null;
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t);
  if (dmy) iso = `${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
  else if (/^\d{4}-\d{2}-\d{2}/.test(t)) iso = t.slice(0, 10);
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/** Plain-text file name for downloads (no paths, no control characters). */
export function safeFileName(name: string, ext: string): string {
  const base = name
    .replace(/^.*[\\/]/, '')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what is removed here
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .trim()
    .slice(0, 100);
  return `${base || 'fayl'}.${ext}`;
}

// ---------------- Suggestions ----------------

/** Edit distance (Levenshtein) of two short strings. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length]!;
}

/**
 * The candidates closest to `raw` (case- and apostrophe-insensitive), best first: a candidate that
 * contains the text or differs in at most a third of its letters. For «did you mean …» hints.
 */
export function closestMatches(raw: string, candidates: string[], limit = 3): string[] {
  const key = matchKey(raw);
  if (!key) return [];
  const words = new Set(key.split(/[\s.]+/).filter((w) => w.length >= 4));
  const scored = candidates
    .map((c) => {
      const k = matchKey(c);
      let d = k.includes(key) || key.includes(k) ? 0 : editDistance(key, k);
      const near = d <= Math.max(1, Math.floor(Math.max(key.length, k.length) / 3));
      // Names: the same surname is a strong hint even when the rest differs («Aliyev Bahodir» → «Aliyev Bobur»).
      const shared = k.split(/[\s.]+/).some((w) => words.has(w));
      if (!near && shared) d = Math.max(key.length, k.length);
      return { c, d, ok: near || shared };
    })
    .filter((x) => x.ok)
    .sort((a, b) => a.d - b.d || a.c.localeCompare(b.c));
  return [...new Set(scored.map((x) => x.c))].slice(0, limit);
}
