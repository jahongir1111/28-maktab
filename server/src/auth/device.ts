import { timingSafeEqual } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import { mac } from '@m28/core/lib/secret-box.js';
import { isProd } from '../config.js';

/**
 * «This browser signed in to this account before»: a signed, httpOnly cookie given at every successful sign-in
 * on the website. An account locked by many wrong passwords from elsewhere (30 in 15 minutes, routes/auth.ts)
 * still opens on such a browser with the right password — so an attacker who knows a login cannot lock its
 * owner out of their own computer (penetration test, 2026-11-26). It proves nothing more: the password (and the
 * second step) is always needed, and the per-address limit still counts every wrong try.
 */
export const DEVICE_COOKIE = isProd ? '__Host-m28_dev' : 'm28_dev';
const LIFETIME_MS = 180 * 86_400_000;
const PURPOSE = 'trusted-device';

/** `<login, base64url>.<expiry, unix seconds>.<signature>` */
export function deviceProof(login: string, now = Date.now()): string {
  const body = `${Buffer.from(login.toLowerCase()).toString('base64url')}.${Math.floor((now + LIFETIME_MS) / 1000)}`;
  return `${body}.${mac(PURPOSE, body).toString('base64url')}`;
}

/** True when `proof` was given by this server, for this login, and has not expired. */
export function isTrustedDevice(proof: string | undefined, login: string, now = Date.now()): boolean {
  if (!proof || proof.length > 300) return false;
  const [who, exp, sig] = proof.split('.');
  if (!who || !exp || !sig || !/^\d{1,12}$/.test(exp) || Number(exp) * 1000 < now) return false;
  if (Buffer.from(who, 'base64url').toString('utf8') !== login.toLowerCase()) return false;
  const want = mac(PURPOSE, `${who}.${exp}`);
  const got = Buffer.from(sig, 'base64url');
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Gives this browser the proof for `login` (website sign-ins only; the app has its own device storage). */
export function rememberDevice(reply: FastifyReply, login: string): void {
  reply.setCookie(DEVICE_COOKIE, deviceProof(login), { httpOnly: true, secure: isProd, sameSite: 'strict', path: '/', maxAge: LIFETIME_MS / 1000 });
}
