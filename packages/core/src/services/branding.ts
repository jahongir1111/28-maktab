/**
 * The site's own logo: the school's administrator uploads it («Maktab va sozlamalar» → «Sayt nomi va logotip»); the
 * website, the app and the public pages then show it instead of the built-in 3D crest. The site's name is the
 * school profile's «Qisqa nom» (services/school.ts). Only real images (PNG, JPEG, WebP — checked by their bytes,
 * not by the name), at most 1 MB and 64–4096 px; metadata (camera, location) is removed before storing.
 */
import { eq, sql } from 'drizzle-orm';
import { asPlatform, db, requireSchoolId } from '../db/index.js';
import { schoolSettings } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { deleteStored, prepareUpload, storagePath, writeStored, type UploadInput } from '../lib/storage.js';
import { audit } from './audit.js';
import { logoUrl } from './school.js';

export const LOGO_MAX_BYTES = 1024 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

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

export type Branding = { name: string; logoUrl: string | null };

/** Stores the administrator's logo for their school (the previous one is removed). */
export async function setSchoolLogo(actorId: string, input: UploadInput): Promise<{ logoUrl: string | null }> {
  if (input.buffer.length > LOGO_MAX_BYTES) throw badRequest('Logotip juda katta — eng ko‘pi 1 MB', 'logo_too_large');
  const file = prepareUpload(input, [...LOGO_TYPES]);
  const size = imageSize(file.buffer, file.mime);
  if (!size) throw badRequest('Rasm o‘qilmadi — PNG, JPEG yoki WebP yuboring', 'logo_unreadable');
  if (size.width < 64 || size.height < 64 || size.width > 4096 || size.height > 4096) throw badRequest('Logotip 64×64 dan 4096×4096 pikselgacha bo‘lsin', 'logo_size');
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
  return { logoUrl: logoUrl(now, key) };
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
  if (previous) await deleteStored(previous).catch(() => undefined);
  return { logoUrl: null };
}

/** The stored logo file of the current school (for GET /api/public/logo), or null. */
export async function schoolLogoFile(): Promise<{ path: string; mime: string; updatedAt: Date } | null> {
  const schoolId = requireSchoolId();
  const row = await asPlatform(() => db.query.schoolSettings.findFirst({ columns: { logoKey: true, logoMime: true, logoUpdatedAt: true }, where: eq(schoolSettings.schoolId, schoolId) }));
  if (!row?.logoKey || !row.logoMime || !row.logoUpdatedAt) return null;
  return { path: storagePath(row.logoKey), mime: row.logoMime, updatedAt: row.logoUpdatedAt };
}
