/**
 * Password rules — one pure file with no imports, shared by the server (lib/password.ts), the website
 * (web/src/lib/password.js) and the mobile app (mobile/src/lib/password.ts). A form checks a new password while
 * it is typed, with the same rule and the same words the server answers with, so nobody learns about a problem
 * only from a refused save.
 *
 * Plain character ranges instead of Unicode property escapes: the same file runs in Node, browsers and Hermes.
 */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const PASSWORD_RULES = 'Parol kamida 8 belgidan iborat bo‘lib, harf va raqam qatnashishi kerak';

/** A Latin or Cyrillic letter, either case — the letter a password must have. */
const HAS_LETTER = /[A-Za-z\u0400-\u04ff]/;
/** Everything that is not a letter, in a lower-cased text (Latin with its accented forms, Cyrillic). */
const NOT_LETTER = /[^a-z\u00e0-\u024f\u0400-\u04ff]+/g;
/** Separators inside a login («rustamov.jahongir2», «qa-admin»). */
const LOGIN_SPLIT = /[^a-z0-9\u00e0-\u024f\u0400-\u04ff]+/;

export function isStrongEnough(password: string): boolean {
  return password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX && HAS_LETTER.test(password) && /\d/.test(password);
}

/**
 * The most used passwords that pass the length rule (international lists, Uzbek and Russian ones): an attacker
 * tries these first, on every login they know.
 */
const COMMON = new Set(
  (
    'password1 password12 password123 passw0rd p@ssw0rd qwerty123 qwerty1234 qwerty12 qwe12345 qwe123456 123qwe123 1q2w3e4r ' +
    '1q2w3e4r5t 1q2w3e4r5t6y q1w2e3r4 q1w2e3r4t5 1qaz2wsx zaq12wsx qazwsx123 abc12345 abc123456 abcd1234 abcd12345 a1234567 ' +
    'a12345678 a123456789 12345678a 123456789a 1234567a 1234567890a 12345abc 123456abc 1234abcd 123abc123 a1b2c3d4 1a2b3c4d ' +
    'aa123456 aa12345678 asd12345 asdf1234 asdfgh12 zxcvbnm1 zxcvbn123 iloveyou1 iloveyou12 admin123 admin1234 admin12345 ' +
    'administrator1 welcome1 welcome123 letmein1 football1 baseball1 monkey123 dragon123 master123 superman1 sunshine1 ' +
    'princess1 michael1 test1234 test12345 user1234 user12345 11111111a 1111111a 00000000a qwertyu1 privet123 ' +
    'parol123 parol1234 parol12345 parolim1 parolim123 maktab123 maktab1234 maktab2024 maktab2025 maktab2026 maktab2027 ' +
    'salom123 salom1234 uzbekistan1 uzbekiston1 ozbekiston1 toshkent1 tashkent1 tashkent123 toshkent123 direktor1 ' +
    'oqituvchi1 oquvchi1 student1 student123 teacher1 teacher123 school123 school1234 parent123 global28 28maktab ' +
    'maktab28 28global 28globalmaktab'
  ).split(' '),
);
/** Words that with digits around them still make a first guess («parol2026», «maktab28», «qwerty7»). */
const WEAK_WORDS = new Set(
  'password parol parolim maktab salom qwerty qwertyu admin administrator test user uzbekiston uzbekistan ozbekiston toshkent tashkent direktor oqituvchi oquvchi student teacher school parent abc abcd qwe asd zxc qaz privet letmein welcome iloveyou global a aa aaa q qq qqq x xx z zz'.split(
    ' ',
  ),
);
/** Rows of letters typed in a run («asdf», «qwer», «abcd», «dcba»). */
const RUNS = ['abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'].flatMap((r) => [r, [...r].reverse().join('')]);

const EASY = 'Bu parolni topish oson (ko‘p ishlatiladigan parol yoki oddiy so‘z va raqamlar) — boshqasini tanlang';

/** Letters that add nothing to guess: a common word, one letter repeated, a run of the keyboard or the alphabet. */
function easyLetters(letters: string): boolean {
  return WEAK_WORDS.has(letters) || /^(.)\1+$/.test(letters) || (letters.length > 0 && RUNS.some((run) => run.includes(letters)));
}

/**
 * The words of a login that a guess starts with, longest first: every part of 4+ characters, and the letters of a
 * part with digits («jahongir2» → «jahongir2», «jahongir»).
 */
function loginWords(login: string): string[] {
  const words = new Set<string>();
  for (const part of login.split(LOGIN_SPLIT)) {
    if (part.length >= 4) words.add(part);
    const letters = part.replace(NOT_LETTER, '');
    if (letters.length >= 4) words.add(letters);
  }
  return [...words].sort((a, b) => b.length - a.length);
}

/**
 * The part of the login a password is made of, or null. A password is «made of the login» when, beside it, there
 * are only digits and signs, a short ending or an easy word («jahongir2026», «Rustamov.Jahongir1», «Jahongir@uz7»,
 * «JahongirMaktab28») — exactly what is tried first by someone who knows the login. A login next to a real word
 * of its own («Jahongir-Quyosh-77») is not refused: that is no longer a guess from the login.
 */
function loginLike(lower: string, letters: string, login: string | null | undefined): string | null {
  const name = (login ?? '').trim().toLowerCase();
  if (!name) return null;
  // A short login («ali»): only the same letters with digits and signs around them («Ali2026!»).
  const nameLetters = name.replace(NOT_LETTER, '');
  if (nameLetters.length >= 3 && letters === nameLetters) return name;
  let rest = lower;
  let hit: string | null = null;
  for (const word of loginWords(name)) {
    if (!rest.includes(word)) continue;
    if (hit === null) hit = word;
    rest = rest.split(word).join(' ');
  }
  if (hit === null) return null;
  const restLetters = rest.replace(NOT_LETTER, '');
  return restLetters.length < 4 || easyLetters(restLetters) ? hit : null;
}

export type PasswordProblemCode = 'too_short' | 'too_long' | 'no_letter' | 'no_digit' | 'easy' | 'like_login';
export interface PasswordProblem {
  code: PasswordProblemCode;
  /** Short words for a form field («Kamida 8 belgi»), the whole reason for the rest. */
  message: string;
}

/**
 * Why a new password is not good enough, or null. Beyond the length rule: not one of the most used passwords,
 * not a common word with digits around it, not the login (or a part of it) with digits or a short ending.
 * `login` is the account's own login.
 */
export function checkPassword(password: string, login?: string | null): PasswordProblem | null {
  if (password.length < PASSWORD_MIN) return { code: 'too_short', message: 'Kamida 8 belgi' };
  if (password.length > PASSWORD_MAX) return { code: 'too_long', message: 'Ko‘pi bilan 128 belgi' };
  if (!HAS_LETTER.test(password)) return { code: 'no_letter', message: 'Kamida bitta harf bo‘lsin' };
  if (!/\d/.test(password)) return { code: 'no_digit', message: 'Kamida bitta raqam bo‘lsin' };
  const lower = password.toLowerCase();
  const letters = lower.replace(NOT_LETTER, '');
  if (COMMON.has(lower) || WEAK_WORDS.has(letters) || /^(.)\1+$/.test(letters)) return { code: 'easy', message: EASY };
  if (letters.length <= 3 && /^(0123456789|1234567890|9876543210)/.test(lower.replace(/[a-z\u00e0-\u024f\u0400-\u04ff]+/g, ''))) return { code: 'easy', message: EASY };
  const like = loginLike(lower, letters, login);
  if (like !== null) {
    return {
      code: 'like_login',
      message: `Parol loginingizga («${like}») juda o‘xshash — bunday parolni birinchi bo‘lib sinab ko‘rishadi. Unga yana bitta so‘z qo‘shing yoki boshqa parol tanlang`,
    };
  }
  return null;
}

/** The server's answer for a refused password: the whole length rule instead of the short words of a form. */
export function passwordProblem(password: string, login?: string | null): string | null {
  const problem = checkPassword(password, login);
  if (problem === null) return null;
  return problem.code === 'easy' || problem.code === 'like_login' ? problem.message : PASSWORD_RULES;
}
