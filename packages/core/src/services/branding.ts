/**
 * Names and logos — two levels that never mix:
 *
 * - The platform's brand: the main site (28-globalmaktab.uz — the home page, the public pages, the sign-in page,
 *   the app before signing in). «28-Global Maktab» and the built-in 3D crest until the platform owner
 *   (SUPER_ADMIN, and only them) changes them (table platform_branding).
 * - A school's brand: its own name and logo, set by that school's administration (the director) in
 *   «Maktab va sozlamalar» → «Maktab nomi va logotipi». Everyone of that school sees them after signing in —
 *   the website's menus and pages, the app, notifications and documents (PDF); no other school is touched.
 *   The name is the school's record (schools.name, kept equal to school_settings.name); the logo is stored
 *   per school_id and served at its own address (/api/public/schools/:id/logo?v=…), so a cached picture of one
 *   school can never be shown for another.
 *
 * Logos: only real images (PNG, JPEG, WebP — checked by their bytes, not by the name), at most 1 MB and
 * 64–4096 px; metadata (camera, location) is removed before storing. The website fits the picture whole into a
 * 512×512 square before uploading, and every page shows logos in a square without stretching them.
 * Each change tells the open pages at once (a live «brand» event) — nobody has to reload.
 */
import { readFile } from 'node:fs/promises';
import { eq, sql } from 'drizzle-orm';
import { asPlatform, currentTenant, db, requireSchoolId } from '../db/index.js';
import { platformBranding, schools, schoolSettings } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { deleteStored, prepareUpload, storagePath, writeStored, type UploadInput } from '../lib/storage.js';
import { audit } from './audit.js';
import { publishToSchool } from './events.js';

export const LOGO_MAX_BYTES = 1024 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** The platform's name until its owner changes it. */
export const PLATFORM_NAME = '28-Global Maktab';
const NAME_MIN = 2;
const NAME_MAX = 80;

/** Width × height read from the image's own header (PNG IHDR, JPEG SOF, WebP VP8/VP8L/VP8X). */
export function imageSize(buf: Buffer, mime: string): { width: number; height: number } | null {
  if (mime === 'image/png' && buf.length >= 24) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (mime === 'image/jpeg') {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1]!;
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      i += 2 + len;
    }
    return null;
  }
  if (mime === 'image/webp' && buf.length >= 30) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  return null;
}

export type Branding = { name: string; logoUrl: string | null; color?: string | null };

/**
 * The colours a school can give its own cabinet (buttons, links, the active menu item). A fixed set rather than
 * any colour, so white text on a button always stays readable (contrast with white ≥ 5:1) and dark mode gets a
 * lighter shade of the same colour for text (web/src/styles/app.css). null — the platform's standard blue.
 */
export const SCHOOL_COLORS = [
  { value: '#115CEB', name: 'Ko‘k' },
  { value: '#4F46E5', name: 'Indigo' },
  { value: '#7C3AED', name: 'Binafsha' },
  { value: '#0E7490', name: 'Moviy' },
  { value: '#0F766E', name: 'Feruza' },
  { value: '#15803D', name: 'Yashil' },
  { value: '#B45309', name: 'Qahrabo' },
  { value: '#B91C1C', name: 'Qizil' },
  { value: '#BE185D', name: 'Pushti' },
] as const;

export function checkedColor(raw: string | null): string | null {
  if (raw === null || raw === '') return null;
  const value = raw.trim().toUpperCase();
  if (!SCHOOL_COLORS.some((c) => c.value === value)) throw badRequest('Bu rang ro‘yxatda yo‘q — taklif qilingan ranglardan birini tanlang', 'bad_color');
  return value;
}

/** The address of a school's own logo; the version makes browsers and the app fetch a new one at once. */
export const schoolLogoUrl = (schoolId: string, updatedAt: Date | null, key: string | null) => (key && updatedAt ? `/api/public/schools/${schoolId}/logo?v=${updatedAt.getTime()}` : null);
const platformLogoUrl = (updatedAt: Date | null, key: string | null) => (key && updatedAt ? `/api/public/platform-logo?v=${updatedAt.getTime()}` : null);

function checkedLogo(input: UploadInput) {
  if (input.buffer.length > LOGO_MAX_BYTES) throw badRequest('Logotip juda katta — eng ko‘pi 1 MB', 'logo_too_large');
  const file = prepareUpload(input, [...LOGO_TYPES]);
  const size = imageSize(file.buffer, file.mime);
  if (!size) throw badRequest('Rasm o‘qilmadi — PNG, JPEG yoki WebP yuboring', 'logo_unreadable');
  if (size.width < 64 || size.height < 64 || size.width > 4096 || size.height > 4096) throw badRequest('Logotip 64×64 dan 4096×4096 pikselgacha bo‘lsin', 'logo_size');
  return { file, size };
}

export function checkedName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < NAME_MIN || name.length > NAME_MAX) throw badRequest(`Nom ${NAME_MIN}–${NAME_MAX} belgi bo‘lsin`, 'bad_name');
  return name;
}

// ------------------------------------------------------------------------------------------- a school's brand

/** A school's name and logo (by id, any context). */
export async function schoolBrand(schoolId: string): Promise<Branding> {
  const rows = await asPlatform(() =>
    db
      .select({ name: schools.name, logoKey: schoolSettings.logoKey, logoUpdatedAt: schoolSettings.logoUpdatedAt, color: schoolSettings.brandColor })
      .from(schools)
      .leftJoin(schoolSettings, eq(schoolSettings.schoolId, schools.id))
      .where(eq(schools.id, schoolId))
      .limit(1),
  );
  const r = rows[0];
  return { name: r?.name?.trim() || PLATFORM_NAME, logoUrl: r ? schoolLogoUrl(schoolId, r.logoUpdatedAt, r.logoKey) : null, color: r?.color ?? null };
}

/** The running code's school brand, or the platform's in platform mode (for documents made there). */
export async function currentBrand(): Promise<Branding & { logoFile: { path: string; mime: string } | null }> {
  const t = currentTenant();
  if (t.platform) {
    const p = await asPlatform(() => db.query.platformBranding.findFirst());
    return { ...(await platformBrand()), logoFile: p?.logoKey && p.logoMime ? { path: storagePath(p.logoKey), mime: p.logoMime } : null };
  }
  const schoolId = requireSchoolId();
  const file = await schoolLogoFile(schoolId);
  return { ...(await schoolBrand(schoolId)), logoFile: file ? { path: file.path, mime: file.mime } : null };
}

/** The school's logo image for a document (PNG or JPEG — what a PDF can hold), or null. */
export async function brandLogoBytes(file: { path: string; mime: string } | null): Promise<Buffer | null> {
  if (!file || (file.mime !== 'image/png' && file.mime !== 'image/jpeg')) return null;
  return readFile(file.path).catch(() => null);
}

/** Stores the administrator's logo for their own school (the previous one is removed). */
export async function setSchoolLogo(actorId: string, input: UploadInput): Promise<{ logoUrl: string | null }> {
  const { file, size } = checkedLogo(input);
  const schoolId = requireSchoolId();
  const key = await writeStored(file);
  const now = new Date();
  let previous: string | null = null;
  try {
    await db.transaction(async (tx) => {
      const before = await tx.query.schoolSettings.findFirst({ columns: { logoKey: true }, where: eq(schoolSettings.schoolId, schoolId) });
      previous = before?.logoKey ?? null;
      await tx
        .insert(schoolSettings)
        .values({ schoolId, logoKey: key, logoMime: file.mime, logoUpdatedAt: now, updatedBy: actorId, updatedAt: now })
        .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { logoKey: key, logoMime: file.mime, logoUpdatedAt: now, updatedBy: actorId, updatedAt: sql`now()` } });
      await audit(tx, actorId, 'school.logo', 'school', schoolId, { width: size.width, height: size.height, bytes: file.buffer.length });
    });
  } catch (err) {
    await deleteStored(key).catch(() => undefined);
    throw err;
  }
  if (previous && previous !== key) await deleteStored(previous).catch(() => undefined);
  await publishToSchool(schoolId, 'brand', { scope: 'school' });
  return { logoUrl: schoolLogoUrl(schoolId, now, key) };
}

/** Back to the built-in 3D crest. */
export async function clearSchoolLogo(actorId: string): Promise<{ logoUrl: null }> {
  const schoolId = requireSchoolId();
  let previous: string | null = null;
  await db.transaction(async (tx) => {
    const before = await tx.query.schoolSettings.findFirst({ columns: { logoKey: true }, where: eq(schoolSettings.schoolId, schoolId) });
    previous = before?.logoKey ?? null;
    if (!previous) return;
    await tx.update(schoolSettings).set({ logoKey: null, logoMime: null, logoUpdatedAt: new Date(), updatedBy: actorId, updatedAt: sql`now()` }).where(eq(schoolSettings.schoolId, schoolId));
    await audit(tx, actorId, 'school.logo_removed', 'school', schoolId, {});
  });
  if (previous) {
    await deleteStored(previous).catch(() => undefined);
    await publishToSchool(schoolId, 'brand', { scope: 'school' });
  }
  return { logoUrl: null };
}

/** The administrator's colour for their own school's cabinet (one of SCHOOL_COLORS), or null for the standard. */
export async function setSchoolColor(actorId: string, raw: string | null): Promise<{ color: string | null }> {
  const color = checkedColor(raw);
  const schoolId = requireSchoolId();
  let changed = false;
  await db.transaction(async (tx) => {
    const before = await tx.query.schoolSettings.findFirst({ columns: { brandColor: true }, where: eq(schoolSettings.schoolId, schoolId) });
    if ((before?.brandColor ?? null) === color) return;
    changed = true;
    await tx
      .insert(schoolSettings)
      .values({ schoolId, brandColor: color, updatedBy: actorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { brandColor: color, updatedBy: actorId, updatedAt: sql`now()` } });
    await audit(tx, actorId, 'school.color', 'school', schoolId, { from: before?.brandColor ?? null, to: color });
  });
  if (changed) await publishToSchool(schoolId, 'brand', { scope: 'school' });
  return { color };
}

/** A school's stored logo file (GET /api/public/schools/:id/logo), or null. */
export async function schoolLogoFile(schoolId: string = requireSchoolId()): Promise<{ path: string; mime: string; updatedAt: Date } | null> {
  const row = await asPlatform(() => db.query.schoolSettings.findFirst({ columns: { logoKey: true, logoMime: true, logoUpdatedAt: true }, where: eq(schoolSettings.schoolId, schoolId) }));
  if (!row?.logoKey || !row.logoMime || !row.logoUpdatedAt) return null;
  return { path: storagePath(row.logoKey), mime: row.logoMime, updatedAt: row.logoUpdatedAt };
}

// --------------------------------------------------------------------------------------- the platform's brand

/** The main site's name and logo: «28-Global Maktab» and the crest until the platform owner changes them. */
export async function platformBrand(): Promise<Branding> {
  const row = await asPlatform(() => db.query.platformBranding.findFirst());
  return { name: row?.name?.trim() || PLATFORM_NAME, logoUrl: row ? platformLogoUrl(row.logoUpdatedAt, row.logoKey) : null };
}

export async function setPlatformName(ownerId: string, raw: string): Promise<Branding> {
  const name = checkedName(raw);
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const before = await tx.query.platformBranding.findFirst();
      await tx
        .insert(platformBranding)
        .values({ id: 1, name, updatedBy: ownerId, updatedAt: new Date() })
        .onConflictDoUpdate({ target: platformBranding.id, set: { name, updatedBy: ownerId, updatedAt: sql`now()` } });
      await audit(tx, ownerId, 'platform.brand_name', 'platform', null, { from: before?.name ?? PLATFORM_NAME, to: name });
    }),
  );
  await publishToSchool('*', 'brand', { scope: 'platform' });
  return platformBrand();
}

export async function setPlatformLogo(ownerId: string, input: UploadInput): Promise<Branding> {
  const { file, size } = checkedLogo(input);
  const key = await writeStored(file);
  const now = new Date();
  let previous: string | null = null;
  try {
    await asPlatform(() =>
      db.transaction(async (tx) => {
        const before = await tx.query.platformBranding.findFirst();
        previous = before?.logoKey ?? null;
        await tx
          .insert(platformBranding)
          .values({ id: 1, logoKey: key, logoMime: file.mime, logoUpdatedAt: now, updatedBy: ownerId, updatedAt: now })
          .onConflictDoUpdate({ target: platformBranding.id, set: { logoKey: key, logoMime: file.mime, logoUpdatedAt: now, updatedBy: ownerId, updatedAt: sql`now()` } });
        await audit(tx, ownerId, 'platform.brand_logo', 'platform', null, { width: size.width, height: size.height, bytes: file.buffer.length });
      }),
    );
  } catch (err) {
    await deleteStored(key).catch(() => undefined);
    throw err;
  }
  if (previous && previous !== key) await deleteStored(previous).catch(() => undefined);
  await publishToSchool('*', 'brand', { scope: 'platform' });
  return platformBrand();
}

export async function clearPlatformLogo(ownerId: string): Promise<Branding> {
  let previous: string | null = null;
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const before = await tx.query.platformBranding.findFirst();
      previous = before?.logoKey ?? null;
      if (!previous) return;
      await tx.update(platformBranding).set({ logoKey: null, logoMime: null, logoUpdatedAt: new Date(), updatedBy: ownerId, updatedAt: sql`now()` }).where(eq(platformBranding.id, 1));
      await audit(tx, ownerId, 'platform.brand_logo_removed', 'platform', null, {});
    }),
  );
  if (previous) {
    await deleteStored(previous).catch(() => undefined);
    await publishToSchool('*', 'brand', { scope: 'platform' });
  }
  return platformBrand();
}

/** The platform's stored logo file (GET /api/public/platform-logo), or null. */
export async function platformLogoFile(): Promise<{ path: string; mime: string; updatedAt: Date } | null> {
  const row = await asPlatform(() => db.query.platformBranding.findFirst());
  if (!row?.logoKey || !row.logoMime || !row.logoUpdatedAt) return null;
  return { path: storagePath(row.logoKey), mime: row.logoMime, updatedAt: row.logoUpdatedAt };
}
