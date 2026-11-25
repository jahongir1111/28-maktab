import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// scrypt parameters (N=2^15, r=8, p=1) — OWASP-acceptable, built into Node, no native deps.
const N = 32768;
const r = 8;
const p = 1;
const KEYLEN = 64;
const MAXMEM = 64 * 1024 * 1024;

function scryptAsync(password: string, salt: Buffer, n: number, rr: number, pp: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEYLEN, { N: n, r: rr, p: pp, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, N, r, p);
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nS, rS, pS, saltB64, keyB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scryptAsync(password, Buffer.from(saltB64, 'base64'), Number(nS), Number(rS), Number(pS));
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** A precomputed hash used to keep login timing uniform when the user does not exist. */
export const DUMMY_HASH_PROMISE = hashPassword(randomBytes(16).toString('hex'));

export const PASSWORD_RULES = 'Parol kamida 8 belgidan iborat bo‘lib, harf va raqam qatnashishi kerak';
export function isStrongEnough(password: string): boolean {
  return password.length >= 8 && password.length <= 128 && /[A-Za-zЀ-ӿ]/.test(password) && /\d/.test(password);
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

/**
 * Why a new password is not good enough, or null. Beyond the length rule: not one of the most used passwords,
 * not a common word with digits around it, not the login (or a part of it) with digits.
 */
export function passwordProblem(password: string, login?: string | null): string | null {
  if (!isStrongEnough(password)) return PASSWORD_RULES;
  const lower = password.toLowerCase();
  const letters = lower.replace(/[^\p{L}]/gu, '');
  const easy = 'Bu parolni topish oson (ko‘p ishlatiladigan parol yoki oddiy so‘z va raqamlar) — boshqasini tanlang';
  if (COMMON.has(lower) || WEAK_WORDS.has(letters) || /^(.)\1+$/u.test(letters)) return easy;
  if (/^(0123456789|1234567890|9876543210)/.test(lower.replace(/\p{L}/gu, ''))) {
    if (letters.length <= 3) return easy;
  }
  const parts = (login ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((p) => p.length >= 4);
  if (parts.some((p) => lower.includes(p))) return 'Parolda login (yoki uning qismi) bo‘lmasin — boshqasini tanlang';
  return null;
}
