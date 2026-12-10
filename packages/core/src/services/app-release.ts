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

/**
 * `md5` too: the phone's file API checks MD5 (an accident check; Android itself checks the signature).
 * `signer`: SHA-256 of the signing certificate; `publicDebugKey`: signed with the test key every Expo/React Native
 * project ships — anyone can sign a fake «update» with it, so the administration is warned (only them).
 */
export type AndroidRelease = {
  versionCode: number;
  versionName: string | null;
  size: number;
  sha256: string;
  md5: string;
  notes: string | null;
  publishedAt: string;
  signer?: string | null;
  publicDebugKey?: boolean;
};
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

/** A real AndroidManifest.xml is a few kilobytes; one that unpacks to more is refused before it is unpacked. */
export const MANIFEST_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Opens the APK (a ZIP) and reads its manifest. Only the manifest is unpacked, and only if its stated size is
 * small: the program code (classes.dex) is merely looked for — a «ZIP bomb» (a few kilobytes that unpack to
 * gigabytes) can neither fill the server's memory nor stop it (penetration test, 2026-11-26).
 */
export function apkManifest(apk: Uint8Array): ApkManifest {
  let hasDex = false;
  let manifestTooBig = false;
  const files = unzipSync(apk, {
    filter: (f) => {
      if (f.name === 'classes.dex') hasDex = true;
      if (f.name !== 'AndroidManifest.xml') return false;
      if (f.originalSize > MANIFEST_MAX_BYTES) {
        manifestTooBig = true;
        return false;
      }
      return true;
    },
  });
  if (manifestTooBig) throw new Error('manifest too large');
  const manifest = files['AndroidManifest.xml'];
  // The stated size is checked before unpacking; the real one after (a ZIP may lie about it).
  if (!manifest || !hasDex || manifest.length > MANIFEST_MAX_BYTES) throw new Error('not an APK');
  return parseBinaryManifest(manifest);
}

// ---------------------------------------------------------------- who signed the APK

/**
 * SHA-256 of the certificate in `android/app/debug.keystore` of the Expo and React Native project templates
 * («CN=Android Debug», alias androiddebugkey, password «android») — published with the templates, so not a secret
 * of anyone. An APK built without the project's own key (ANDROID_KEYSTORE_* in GitHub, docs/ILOVA.md) has it.
 */
export const PUBLIC_DEBUG_CERT_SHA256 = 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c';
const SCHEME_IDS = [0xf05368c0 /* v3 */, 0x1b93ad61 /* v3.1 */, 0x7109871a /* v2 */];

/**
 * SHA-256 of the first signer's certificate from the APK Signing Block (APK Signature Scheme v2/v3 — what Android 7+
 * checks), or null when there is none. Read only, never trusted for anything but the warning: Android itself
 * verifies the signature when it installs.
 */
export function apkSignerSha256(apk: Uint8Array): string | null {
  const b = Buffer.from(apk.buffer, apk.byteOffset, apk.byteLength);
  if (b.length < 22 + 32) return null;
  // End of the ZIP's central directory: its signature within the last 64 KiB (+ 22 bytes).
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const cd = b.readUInt32LE(eocd + 16);
  if (cd < 32 || cd > eocd || b.toString('latin1', cd - 16, cd) !== 'APK Sig Block 42') return null;
  const size = Number(b.readBigUInt64LE(cd - 24));
  const start = cd - 8 - size;
  if (size < 32 || start < 0 || Number(b.readBigUInt64LE(start)) !== size) return null;
  const blocks = new Map<number, [number, number]>();
  for (let p = start + 8; p + 12 <= cd - 24; ) {
    const len = Number(b.readBigUInt64LE(p));
    if (len < 4 || p + 8 + len > cd - 24) return null;
    blocks.set(b.readUInt32LE(p + 8), [p + 12, p + 8 + len]);
    p += 8 + len;
  }
  const scheme = SCHEME_IDS.map((id) => blocks.get(id)).find(Boolean);
  if (!scheme) return null;
  /** A uint32-length-prefixed part inside [at, limit). */
  const part = (at: number, limit: number): [number, number] | null => {
    if (at + 4 > limit) return null;
    const n = b.readUInt32LE(at);
    return at + 4 + n <= limit ? [at + 4, at + 4 + n] : null;
  };
  const signers = part(scheme[0], scheme[1]);
  const signer = signers && part(signers[0], signers[1]);
  const signed = signer && part(signer[0], signer[1]);
  const digests = signed && part(signed[0], signed[1]);
  const certs = digests && signed && part(digests[1], signed[1]);
  const cert = certs && part(certs[0], certs[1]);
  return cert ? createHash('sha256').update(b.subarray(cert[0], cert[1])).digest('hex') : null;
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

/** Where phones and the website download the APK on this server. */
export const ANDROID_APK_URL = '/api/public/app/android.apk';

/**
 * The release as the public sees it (installed apps, the home page): who signed it is left out — that is for the
 * administration's warning. Null while there is none.
 */
export async function publicAndroidRelease() {
  const r = await androidRelease();
  if (!r) return null;
  const { signer: _signer, publicDebugKey: _debug, ...pub } = r;
  return { ...pub, url: ANDROID_APK_URL };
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
  const signer = apkSignerSha256(apk);
  const release: AndroidRelease = {
    versionCode: info.versionCode,
    versionName: info.versionName,
    size: apk.length,
    sha256: createHash('sha256').update(apk).digest('hex'),
    md5: createHash('md5').update(apk).digest('hex'),
    notes: notes?.trim() ? notes.trim().slice(0, 500) : null,
    publishedAt: new Date().toISOString(),
    signer,
    publicDebugKey: signer === PUBLIC_DEBUG_CERT_SHA256,
  };
  await mkdir(dir(), { recursive: true });
  const tmp = `${androidApkPath()}.${process.pid}.tmp`;
  await writeFile(tmp, apk, { mode: 0o644 });
  await rename(tmp, androidApkPath());
  await writeFile(`${metaPath()}.tmp`, JSON.stringify(release, null, 2));
  await rename(`${metaPath()}.tmp`, metaPath());
  await db.transaction((tx) =>
    audit(tx, adminId, 'app.publish', 'app_release', 'android', { versionCode: release.versionCode, versionName: release.versionName, sha256: release.sha256, publicDebugKey: release.publicDebugKey }),
  );
  return release;
}

export async function removeAndroid(adminId: string): Promise<void> {
  const current = await androidRelease();
  if (!current) throw notFound('Serverda ilova yangilanishi yo‘q');
  await rm(metaPath(), { force: true });
  await rm(androidApkPath(), { force: true });
  await db.transaction((tx) => audit(tx, adminId, 'app.unpublish', 'app_release', 'android', { versionCode: current.versionCode }));
}

// --------------------------------------------------------------------------------------------- iPhone

/**
 * iPhone: a configuration profile (.mobileconfig) with one «web clip» — the site's icon on the home screen that
 * opens the site full screen, like an app (docs/ILOVA.md, 3-bo‘lim). A real App Store/TestFlight app needs Apple's
 * paid developer account; this needs nothing. It only adds the icon: no device management, nothing watched.
 * The profile is not signed (iOS says «Tasdiqlanmagan» / «Not Verified» while installing).
 * Its identifiers come from the site's address, so installing it again replaces the old one rather than adding a
 * second icon.
 */
export function iphoneProfile(input: { origin: string; name: string; icon: Buffer | null }): string {
  const origin = input.origin.replace(/\/+$/, '');
  const host = new URL(origin).hostname;
  const base = host.split('.').filter(Boolean).reverse().join('.') || 'uz.maktab28';
  const uuid = (what: string) => {
    const h = createHash('sha1').update(`${origin}|${what}`).digest('hex');
    // A name-based UUID (version 5 layout) — the same site always gets the same identifiers.
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((Number.parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${h.slice(18, 20)}-${h.slice(20, 32)}`.toUpperCase();
  };
  const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const name = xml(input.name.trim() || '28-Global Maktab');
  const about = xml(
    `Bosh ekranga «${input.name.trim() || '28-Global Maktab'}» belgisini qo‘shadi: sayt alohida oynada, ilova kabi ochiladi. Qurilmani boshqarmaydi, hech narsani kuzatmaydi; o‘chirish — Sozlamalar → Umumiy → VPN va qurilmani boshqarish.`,
  );
  const icon = input.icon ? `\n\t\t\t<key>Icon</key>\n\t\t\t<data>${input.icon.toString('base64')}</data>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>PayloadContent</key>
	<array>
		<dict>
			<key>FullScreen</key>
			<true/>${icon}
			<key>IgnoreManifestScope</key>
			<false/>
			<key>IsRemovable</key>
			<true/>
			<key>Label</key>
			<string>${name}</string>
			<key>PayloadDescription</key>
			<string>${about}</string>
			<key>PayloadDisplayName</key>
			<string>${name}</string>
			<key>PayloadIdentifier</key>
			<string>${xml(base)}.webclip</string>
			<key>PayloadType</key>
			<string>com.apple.webClip.managed</string>
			<key>PayloadUUID</key>
			<string>${uuid('webclip')}</string>
			<key>PayloadVersion</key>
			<integer>1</integer>
			<key>Precomposed</key>
			<true/>
			<key>URL</key>
			<string>${xml(`${origin}/app`)}</string>
		</dict>
	</array>
	<key>PayloadDescription</key>
	<string>${about}</string>
	<key>PayloadDisplayName</key>
	<string>${name}</string>
	<key>PayloadIdentifier</key>
	<string>${xml(base)}.profile</string>
	<key>PayloadOrganization</key>
	<string>${name}</string>
	<key>PayloadRemovalDisallowed</key>
	<false/>
	<key>PayloadType</key>
	<string>Configuration</string>
	<key>PayloadUUID</key>
	<string>${uuid('profile')}</string>
	<key>PayloadVersion</key>
	<integer>1</integer>
</dict>
</plist>
`;
}
