import { createHash, randomBytes, randomInt } from 'node:crypto';

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Opaque URL-safe token (sessions). */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

// Crockford-ish alphabet without ambiguous characters (0/O, 1/I/L).
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Human-friendly one-time code, e.g. "K7QM-2XRP". ~40 bits of entropy. */
export function humanCode(groups = 2, size = 4): string {
  const chunks: string[] = [];
  for (let g = 0; g < groups; g++) {
    let s = '';
    for (let i = 0; i < size; i++) s += ALPHABET[randomInt(ALPHABET.length)];
    chunks.push(s);
  }
  return chunks.join('-');
}

/** Normalize user-typed codes before hashing: upper-case, strip spaces and dashes. */
export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Generate a temporary password for newly created / reset accounts (letters+digits). */
export function temporaryPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += letters[randomInt(letters.length)];
  for (let i = 0; i < 4; i++) s += digits[randomInt(digits.length)];
  return s;
}
