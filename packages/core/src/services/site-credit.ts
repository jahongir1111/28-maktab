/**
 * «Sayt yaratuvchisi»: the name (and, if wished, Telegram, Instagram, a phone, a website) of whoever made the
 * platform, shown at the bottom of the public pages. Only the platform owner sets it; every school's site
 * shows it. Contacts are optional — a personal phone number on a public page invites spam, so it is never
 * required.
 */
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { siteCredit } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { audit } from './audit.js';

export type SiteCredit = { enabled: boolean; name: string; telegram: string | null; instagram: string | null; phone: string | null; website: string | null };
export type PublicCredit = Omit<SiteCredit, 'enabled'>;

/**
 * The platform's maker, as the owner asked (2026-11-25): shown until the owner saves something else in
 * «Platforma holati» → «Sayt yaratuvchisi». Errors and suggestions go to these contacts («Xato yoki kamchilik?»).
 */
export const DEFAULT_CREDIT: SiteCredit = { enabled: true, name: 'Jahongir Rustamov', telegram: 'Jahongir_master_developer', instagram: null, phone: '+998334508681', website: null };

export async function getSiteCredit(): Promise<SiteCredit & { updatedAt: Date | null }> {
  const [row] = await db.select().from(siteCredit).where(eq(siteCredit.id, 1)).limit(1);
  if (!row) return { ...DEFAULT_CREDIT, updatedAt: null };
  return { enabled: row.enabled, name: row.name, telegram: row.telegram, instagram: row.instagram, phone: row.phone, website: row.website, updatedAt: row.updatedAt };
}

/** For the public pages: only when it is switched on and has a name. */
export async function publicCredit(): Promise<PublicCredit | null> {
  const c = await getSiteCredit();
  if (!c.enabled || !c.name) return null;
  return { name: c.name, telegram: c.telegram, instagram: c.instagram, phone: c.phone, website: c.website };
}

/** «@user», «t.me/user», «https://t.me/user» → «user». */
export function telegramUsername(v: string): string {
  const u = v
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, '')
    .replace(/^@/, '')
    .replace(/\/.*$/, '');
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(u)) throw badRequest('Telegram: foydalanuvchi nomi 5–32 belgi (lotin harflari, raqam, _), masalan @web_dasturchi', 'bad_telegram');
  return u;
}
/** «@handle», «instagram.com/handle», a link → «handle». */
export function instagramHandle(v: string): string {
  const h = v
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '');
  if (!/^[A-Za-z0-9._]{1,30}$/.test(h) || h.startsWith('.') || h.endsWith('.')) throw badRequest('Instagram: profil nomi (lotin harflari, raqam, «.» va «_», 30 tagacha)', 'bad_instagram');
  return h;
}
/** «+998 90 123-45-67», «90 123 45 67» → «+998901234567». */
export function phoneNumber(v: string): string {
  let d = v.replace(/[\s()-]/g, '');
  if (/^\d{9}$/.test(d)) d = `+998${d}`;
  if (/^998\d{9}$/.test(d)) d = `+${d}`;
  if (!/^\+\d{9,15}$/.test(d)) throw badRequest('Telefon raqami: +998 90 123 45 67 ko‘rinishida', 'bad_phone');
  return d;
}
function websiteUrl(v: string): string {
  const u = v.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`);
  } catch {
    throw badRequest('Sayt manzili noto‘g‘ri', 'bad_website');
  }
  if (url.protocol !== 'https:' || !url.hostname.includes('.')) throw badRequest('Sayt manzili https:// bilan bo‘lsin', 'bad_website');
  return url.toString().replace(/\/$/, '');
}

export type SiteCreditInput = { enabled: boolean; name: string; telegram?: string | null; instagram?: string | null; phone?: string | null; website?: string | null };

export async function saveSiteCredit(ownerId: string, input: SiteCreditInput): Promise<SiteCredit> {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (input.enabled && name.length < 2) throw badRequest('Ismingizni (yoki studiya nomini) yozing', 'bad_name');
  if (name.length > 80) throw badRequest('Ism 80 belgigacha', 'bad_name');
  const opt = <T>(v: string | null | undefined, f: (s: string) => T): T | null => (v?.trim() ? f(v) : null);
  const values = {
    enabled: input.enabled,
    name,
    telegram: opt(input.telegram, telegramUsername),
    instagram: opt(input.instagram, instagramHandle),
    phone: opt(input.phone, phoneNumber),
    website: opt(input.website, websiteUrl),
    updatedBy: ownerId,
    updatedAt: new Date(),
  };
  await db.transaction(async (tx) => {
    await tx
      .insert(siteCredit)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: siteCredit.id, set: values });
    await audit(tx, ownerId, 'site.credit', 'site_credit', '1', {
      enabled: values.enabled,
      name,
      telegram: Boolean(values.telegram),
      instagram: Boolean(values.instagram),
      phone: Boolean(values.phone),
      website: Boolean(values.website),
    });
  });
  const { updatedAt: _u, ...credit } = await getSiteCredit();
  return credit;
}
