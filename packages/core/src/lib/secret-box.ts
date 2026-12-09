/**
 * Secrets kept in the database (two-step sign-in keys, AI provider keys entered in the admin panel) are stored
 * encrypted: AES-256-GCM with a key that is never in the database, so a stolen database or database backup
 * does not give them away.
 *
 * The key: SECRETS_KEY in .env (32 random bytes as 64 hex or base64 characters — the installer writes one), or,
 * when not set, a key file created once with owner-only permissions next to the uploads
 * (`<UPLOAD_DIR>/.keys/secret-box.key`). Losing the key only loses those secrets: people set two-step sign-in
 * again and the administrator enters the AI key again.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { env, PROJECT_ROOT } from '../config.js';

const PREFIX = 'sb1:';
let cached: Buffer | null = null;

function parseKey(raw: string): Buffer | null {
  const s = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(s)) return Buffer.from(s, 'hex');
  const b = Buffer.from(s, 'base64');
  return b.length === 32 ? b : null;
}

/** Where the key comes from (for «Tizim monitoringi»; never the key itself). */
export function secretKeySource(): 'env' | 'file' {
  return process.env.SECRETS_KEY ? 'env' : 'file';
}

function key(): Buffer {
  if (cached) return cached;
  const fromEnv = process.env.SECRETS_KEY;
  if (fromEnv) {
    const k = parseKey(fromEnv);
    if (!k) throw new Error('SECRETS_KEY must be 32 bytes: 64 hex characters or 44 base64 characters');
    cached = k;
    return k;
  }
  // Against the project root (like UPLOAD_ROOT in lib/storage.ts), not the working folder: the website and the
  // bot run from different folders (cPanel: two Node.js apps) and must share one key, or the bot cannot open
  // the AI keys entered in the admin panel.
  const file = join(resolve(PROJECT_ROOT, env.UPLOAD_DIR), '.keys', 'secret-box.key');
  if (existsSync(file)) {
    const k = parseKey(readFileSync(file, 'utf8'));
    if (!k) throw new Error(`${file}: not a 32-byte key`);
    cached = k;
    return k;
  }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const k = randomBytes(32);
  writeFileSync(file, `${k.toString('hex')}\n`, { mode: 0o600, flag: 'wx' });
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows: no POSIX permissions
  }
  cached = k;
  return k;
}

/**
 * HMAC-SHA256 of `data` with a key derived for `purpose` from the secrets key (never the key itself): signed
 * values the server gives out and later checks (e.g. «this browser signed in before» — server/src/auth/device.ts).
 */
export function mac(purpose: string, data: string): Buffer {
  const derived = createHmac('sha256', key()).update(`m28:${purpose}`).digest();
  return createHmac('sha256', derived).update(data).digest();
}

/** Encrypts a secret for the database: «sb1:<iv>.<tag>.<data>» (base64url). */
export function seal(plain: string, purpose: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  // The purpose is bound in: a sealed AI key cannot be passed off as a two-step key.
  c.setAAD(Buffer.from(purpose));
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `${PREFIX}${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${data.toString('base64url')}`;
}

/** Decrypts what seal() made; null when it cannot (another key, tampered, another purpose). */
export function open(sealed: string | null | undefined, purpose: string): string | null {
  if (!sealed?.startsWith(PREFIX)) return null;
  const [iv, tag, data] = sealed.slice(PREFIX.length).split('.');
  if (!iv || !tag || !data) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    d.setAAD(Buffer.from(purpose));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** A short, harmless fingerprint of a secret («…a1b2») to show which one is set. */
export const secretHint = (plain: string): string => `…${plain.slice(-4)}`;
/** sha256 hex (one-time codes kept only as hashes). */
export const sha256hex = (s: string): string => createHash('sha256').update(s).digest('hex');

/** Tests: forget the cached key (a new SECRETS_KEY). */
export function resetSecretKeyForTests(): void {
  cached = null;
}
