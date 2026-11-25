/**
 * The Android app's own updates (docs/ILOVA.md). The administration puts a new APK on this server (the
 * school's server, or the computer running `npm run telefon` until there is one); every installed app asks
 * «is there a newer one?» when it opens and offers to install it — Android itself checks that the new APK
 * is signed with the same key as the installed app, and asks the person for one tap: no app can install
 * itself silently, and this one does not try.
 *
 * Only this app's APK is accepted (its package name, read from inside the file), only a newer version.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { db } from '../db/index.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { UPLOAD_ROOT } from '../lib/storage.js';
import { audit } from './audit.js';

export const APP_PACKAGE = 'uz.maktab28.app';
export const APK_MAX_BYTES = 250 * 1024 * 1024;
const dir = () => join(UPLOAD_ROOT, 'app');
export const androidApkPath = () => join(dir(), 'android.apk');
const metaPath = () => join(dir(), 'android.json');

/** `md5` too: the phone's file API checks MD5 (an accident check; Android itself checks the signature). */
export type AndroidRelease = { versionCode: number; versionName: string | null; size: number; sha256: string; md5: string; notes: string | null; publishedAt: string };
export type ApkManifest = { package: string; versionCode: number; versionName: string | null };

// ---------------------------------------------------------------- reading the APK's own manifest

/** android:versionCode / android:versionName resource ids (the names may be stripped; the ids never are). */
const ATTR_VERSION_CODE = 0x0101021b;
const ATTR_VERSION_NAME = 0x0101021c;

function readStringPool(dv: DataView, b: Uint8Array, off: number): string[] {
  const headerSize = dv.getUint16(off + 2, true);
  const count = dv.getUint32(off + 8, true);
  const flags = dv.getUint32(off + 16, true);
  const stringsStart = dv.getUint32(off + 20, true);
  const utf8 = (flags & 0x100) !== 0;
  const out: string[] = [];
  const dec8 = new TextDecoder('utf-8');
  const dec16 = new TextDecoder('utf-16le');
  for (let i = 0; i < count; i++) {
    let p = off + stringsStart + dv.getUint32(off + headerSize + i * 4, true);
    if (utf8) {
      p += b[p]! & 0x80 ? 2 : 1; // length in characters
      let len = b[p]!;
      if (len & 0x80) {
        len = ((len & 0x7f) << 8) | b[p + 1]!;
        p += 2;
      } else p += 1;
      out.push(dec8.decode(b.subarray(p, p + len)));
    } else {
      let len = dv.getUint16(p, true);
      p += 2;
      if (len & 0x8000) {
        len = ((len & 0x7fff) << 16) | dv.getUint16(p, true);
        p += 2;
      }
      out.push(dec16.decode(b.subarray(p, p + len * 2)));
    }
  }
  return out;
}

/** The <manifest> element of a compiled (binary) AndroidManifest.xml: package, versionCode, versionName. */
export function parseBinaryManifest(b: Uint8Array): ApkManifest {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 8 || dv.getUint16(0, true) !== 0x0003) throw new Error('not a binary XML');
  let off = dv.getUint16(2, true);
  let strings: string[] = [];
  let resIds: number[] = [];
  while (off + 8 <= b.length) {
    const type = dv.getUint16(off, true);
    const headerSize = dv.getUint16(off + 2, true);
    const size = dv.getUint32(off + 4, true);
    if (size < 8 || off + size > b.length) break;
    if (type === 0x0001) strings = readStringPool(dv, b, off);
    else if (type === 0x0180) resIds = Array.from({ length: (size - headerSize) / 4 }, (_, i) => dv.getUint32(off + headerSize + i * 4, true));
    else if (type === 0x0102) {
      const ext = off + headerSize;
      if (strings[dv.getUint32(ext + 4, true)] === 'manifest') {
        const attrStart = dv.getUint16(ext + 8, true);
        const attrSize = dv.getUint16(ext + 10, true);
        const attrCount = dv.getUint16(ext + 12, true);
        const found: Partial<ApkManifest> = {};
        for (let i = 0; i < attrCount; i++) {
          const a = ext + attrStart + i * attrSize;
          const nameIdx = dv.getUint32(a + 4, true);
          const raw = dv.getUint32(a + 8, true);
          const dataType = dv.getUint8(a + 15);
          const data = dv.getUint32(a + 16, true);
          const id = resIds[nameIdx];
          const name = strings[nameIdx];
          const text = dataType === 0x03 ? strings[data] : raw !== 0xffffffff ? strings[raw] : undefined;
          if (id === ATTR_VERSION_CODE || name === 'versionCode') found.versionCode = dataType === 0x10 || dataType === 0x11 ? data : Number(text);
          else if (id === ATTR_VERSION_NAME || name === 'versionName') found.versionName = text ?? String(data);
          else if (name === 'package') found.package = text ?? '';
        }
        if (!found.package || !Number.isInteger(found.versionCode) || (found.versionCode as number) < 1) throw new Error('manifest without package or versionCode');
        return { package: found.package, versionCode: found.versionCode as number, versionName: found.versionName ?? null };
      }
    }
    off += size;
  }
  throw new Error('no <manifest> element');
}

/** Opens the APK (a ZIP) and reads its manifest. */
export function apkManifest(apk: Uint8Array): ApkManifest {
  const files = unzipSync(apk, { filter: (f) => f.name === 'AndroidManifest.xml' || f.name === 'classes.dex' });
  if (!files['AndroidManifest.xml'] || !files['classes.dex']) throw new Error('not an APK');
  return parseBinaryManifest(files['AndroidManifest.xml']);
}

// ---------------------------------------------------------------- the release on this server

export async function androidRelease(): Promise<AndroidRelease | null> {
  try {
    const meta = JSON.parse(await readFile(metaPath(), 'utf8')) as AndroidRelease;
    const s = await stat(androidApkPath());
    if (s.size !== meta.size || !Number.isInteger(meta.versionCode)) return null;
    return meta;
  } catch {
    return null;
  }
}

/**
 * Puts a new APK on this server for the installed apps: only this app (its package name), only a newer
 * version (Android refuses an older one anyway). Written beside and then renamed — a phone never downloads
 * half a file.
 */
export async function publishAndroid(adminId: string, apk: Buffer, notes: string | null): Promise<AndroidRelease> {
  if (apk.length < 1024 || apk[0] !== 0x50 || apk[1] !== 0x4b) throw badRequest('Bu APK fayl emas.', 'not_apk');
  let info: ApkManifest;
  try {
    info = apkManifest(apk);
  } catch {
    throw badRequest('Fayl ichidan ilova ma’lumoti o‘qilmadi — bu APK emas yoki fayl buzilgan. APK’ni GitHub’dan qayta yuklab oling.', 'not_apk');
  }
  if (info.package !== APP_PACKAGE) throw badRequest(`Bu boshqa ilova (${info.package}) — 28-Global maktab ilovasi emas.`, 'wrong_app');
  const current = await androidRelease();
  if (current && info.versionCode <= current.versionCode) {
    throw conflict(`Bu versiya (${info.versionName ?? '?'}, raqami ${info.versionCode}) serverdagidan (${current.versionName ?? '?'}, ${current.versionCode}) yangi emas.`, 'not_newer');
  }
  const release: AndroidRelease = {
    versionCode: info.versionCode,
    versionName: info.versionName,
    size: apk.length,
    sha256: createHash('sha256').update(apk).digest('hex'),
    md5: createHash('md5').update(apk).digest('hex'),
    notes: notes?.trim() ? notes.trim().slice(0, 500) : null,
    publishedAt: new Date().toISOString(),
  };
  await mkdir(dir(), { recursive: true });
  const tmp = `${androidApkPath()}.${process.pid}.tmp`;
  await writeFile(tmp, apk, { mode: 0o644 });
  await rename(tmp, androidApkPath());
  await writeFile(`${metaPath()}.tmp`, JSON.stringify(release, null, 2));
  await rename(`${metaPath()}.tmp`, metaPath());
  await db.transaction((tx) => audit(tx, adminId, 'app.publish', 'app_release', 'android', { versionCode: release.versionCode, versionName: release.versionName, sha256: release.sha256 }));
  return release;
}

export async function removeAndroid(adminId: string): Promise<void> {
  const current = await androidRelease();
  if (!current) throw notFound('Serverda ilova yangilanishi yo‘q');
  await rm(metaPath(), { force: true });
  await rm(androidApkPath(), { force: true });
  await db.transaction((tx) => audit(tx, adminId, 'app.unpublish', 'app_release', 'android', { versionCode: current.versionCode }));
}
