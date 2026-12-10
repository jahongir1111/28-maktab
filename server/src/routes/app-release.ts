import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { env } from '@m28/core/config.js';
import { DEFAULT_SCHOOL_ID } from '@m28/core/db/schema.js';
import { AppError, badRequest, forbidden } from '@m28/core/lib/errors.js';
import { APK_MAX_BYTES, androidApkPath, androidRelease, iphoneProfile, publishAndroid, removeAndroid } from '@m28/core/services/app-release.js';
import { platformBrand } from '@m28/core/services/branding.js';
import { requireRole } from '../auth/session.js';

// The home-screen icon of the iPhone profile: the built site's, else the source one (same file).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const IPHONE_ICON = [resolve(ROOT, 'web/dist/icons/apple-touch-icon.png'), resolve(ROOT, 'web/public/icons/apple-touch-icon.png')];
async function iphoneIcon(): Promise<Buffer | null> {
  for (const path of IPHONE_ICON) {
    const buf = await readFile(path).catch(() => null);
    if (buf) return buf;
  }
  return null;
}

/**
 * The Android app's updates (services/app-release.ts, docs/ILOVA.md): the installed apps ask before anyone
 * signs in (the address alone is public — the same APK anyone may install), the administration of the
 * platform's own school puts a newer APK here.
 */
export async function appReleaseRoutes(app: FastifyInstance) {
  app.get('/api/public/app/android', async () => {
    const r = await androidRelease();
    if (!r) throw new AppError(404, 'no_release', 'Serverda ilova yangilanishi yo‘q');
    // Who signed it is for the administration (its warning), not for the public answer.
    const { signer: _signer, publicDebugKey: _debug, ...pub } = r;
    return { ...pub, url: '/api/public/app/android.apk' };
  });

  app.get('/api/public/app/android.apk', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } }, async (_request, reply) => {
    const r = await androidRelease();
    if (!r) throw new AppError(404, 'no_release', 'Serverda ilova yangilanishi yo‘q');
    reply.removeHeader('content-security-policy');
    return reply
      .header('Content-Type', 'application/vnd.android.package-archive')
      .header('Content-Disposition', `attachment; filename="28-global-maktab-${(r.versionName ?? String(r.versionCode)).replace(/[^0-9A-Za-z._-]/g, '')}.apk"`)
      .header('Content-Length', String(r.size))
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(createReadStream(androidApkPath()));
  });

  /** iPhone: the site as an app on the home screen (services/app-release.ts → iphoneProfile). */
  app.get('/api/public/app/iphone.mobileconfig', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, async (_request, reply) => {
    const body = iphoneProfile({ origin: env.PUBLIC_ORIGIN, name: (await platformBrand()).name, icon: await iphoneIcon() });
    reply.removeHeader('content-security-policy');
    return reply
      .header('Content-Type', 'application/x-apple-aspen-config; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="28-global-maktab-iphone.mobileconfig"')
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(body);
  });

  /** Only the platform's own school's administration publishes the app (one app for every school). */
  const mayPublish = (me: { schoolId: string | null }) => {
    if (me.schoolId !== DEFAULT_SCHOOL_ID) throw forbidden('Ilovani faqat platformaning asosiy maktabi ma’muriyati yangilaydi.');
  };

  app.get('/api/admin/app/android', async (request) => {
    const me = requireRole(request, 'admin');
    return { release: await androidRelease(), canPublish: me.schoolId === DEFAULT_SCHOOL_ID, maxMb: Math.round(APK_MAX_BYTES / 1024 / 1024) };
  });

  app.post('/api/admin/app/android', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    mayPublish(me);
    const part = await request.file({ limits: { fileSize: APK_MAX_BYTES, files: 1, fields: 3, parts: 4 } });
    if (!part) throw badRequest('APK fayl tanlanmagan', 'no_file');
    const apk = await part.toBuffer();
    if (part.file.truncated) throw badRequest(`Fayl juda katta (ko‘pi bilan ${Math.round(APK_MAX_BYTES / 1024 / 1024)} MB)`, 'too_large');
    const notesField = part.fields.notes as { value?: unknown } | undefined;
    const notes = typeof notesField?.value === 'string' ? notesField.value : null;
    return { release: await publishAndroid(me.id, apk, notes), canPublish: true };
  });

  app.delete('/api/admin/app/android', async (request) => {
    const me = requireRole(request, 'admin');
    mayPublish(me);
    await removeAndroid(me.id);
    return { release: null, canPublish: true };
  });
}
