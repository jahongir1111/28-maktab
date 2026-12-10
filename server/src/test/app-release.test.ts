import { createHash, randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { zipSync } from 'fflate';
import { pool } from '@m28/core/db/index.js';
import { UPLOAD_ROOT } from '@m28/core/lib/storage.js';
import { apkManifest, apkSignerSha256, parseBinaryManifest, PUBLIC_DEBUG_CERT_SHA256 } from '@m28/core/services/app-release.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * The Android app's own updates: the administration puts a newer APK on the server, the installed apps find
 * it before signing in and download exactly that file. Only this app, only a newer version. The APKs here
 * are made by the test itself (a ZIP with a compiled manifest in Android's binary XML), never a real app.
 */

/** Android's binary XML for <manifest package=… android:versionCode=… android:versionName=…> (UTF-8 or UTF-16 strings). */
function binaryManifest(pkg: string, versionCode: number, versionName: string, utf8 = false): Buffer {
  const strings = ['versionCode', 'versionName', 'package', 'manifest', 'http://schemas.android.com/apk/res/android', versionName, pkg];
  const enc = strings.map((s) => {
    if (utf8) {
      const b = Buffer.from(s, 'utf8');
      return Buffer.concat([Buffer.from([s.length, b.length]), b, Buffer.from([0])]);
    }
    const len = Buffer.alloc(2);
    len.writeUInt16LE(s.length);
    return Buffer.concat([len, Buffer.from(s, 'utf16le'), Buffer.alloc(2)]);
  });
  const offsets = Buffer.alloc(4 * strings.length);
  let at = 0;
  enc.forEach((e, i) => {
    offsets.writeUInt32LE(at, i * 4);
    at += e.length;
  });
  let data = Buffer.concat(enc);
  if (data.length % 4) data = Buffer.concat([data, Buffer.alloc(4 - (data.length % 4))]);
  const poolHead = Buffer.alloc(28);
  poolHead.writeUInt16LE(0x0001, 0);
  poolHead.writeUInt16LE(28, 2);
  poolHead.writeUInt32LE(28 + offsets.length + data.length, 4);
  poolHead.writeUInt32LE(strings.length, 8);
  poolHead.writeUInt32LE(0, 12);
  poolHead.writeUInt32LE(utf8 ? 0x100 : 0, 16);
  poolHead.writeUInt32LE(28 + offsets.length, 20);
  const stringPool = Buffer.concat([poolHead, offsets, data]);
  const resMap = Buffer.alloc(16);
  resMap.writeUInt16LE(0x0180, 0);
  resMap.writeUInt16LE(8, 2);
  resMap.writeUInt32LE(16, 4);
  resMap.writeUInt32LE(0x0101021b, 8);
  resMap.writeUInt32LE(0x0101021c, 12);
  const NONE = 0xffffffff;
  const attr = (ns: number, name: number, raw: number, type: number, value: number) => {
    const a = Buffer.alloc(20);
    a.writeUInt32LE(ns, 0);
    a.writeUInt32LE(name, 4);
    a.writeUInt32LE(raw, 8);
    a.writeUInt16LE(8, 12);
    a.writeUInt8(0, 14);
    a.writeUInt8(type, 15);
    a.writeUInt32LE(value, 16);
    return a;
  };
  const attrs = Buffer.concat([attr(4, 0, NONE, 0x10, versionCode), attr(4, 1, 5, 0x03, 5), attr(NONE, 2, 6, 0x03, 6)]);
  const el = Buffer.alloc(36);
  el.writeUInt16LE(0x0102, 0);
  el.writeUInt16LE(16, 2);
  el.writeUInt32LE(36 + attrs.length, 4);
  el.writeUInt32LE(1, 8);
  el.writeUInt32LE(NONE, 12);
  el.writeUInt32LE(NONE, 16);
  el.writeUInt32LE(3, 20);
  el.writeUInt16LE(20, 24);
  el.writeUInt16LE(20, 26);
  el.writeUInt16LE(3, 28);
  const body = Buffer.concat([stringPool, resMap, el, attrs]);
  const head = Buffer.alloc(8);
  head.writeUInt16LE(0x0003, 0);
  head.writeUInt16LE(8, 2);
  head.writeUInt32LE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}
const makeApk = (pkg: string, versionCode: number, versionName: string) =>
  Buffer.from(zipSync({ 'AndroidManifest.xml': binaryManifest(pkg, versionCode, versionName), 'classes.dex': randomBytes(4096), 'res/raw/x.bin': randomBytes(2048) }));

/**
 * The certificate (public part only) of android/app/debug.keystore from the Expo/React Native project templates —
 * the test key every such project ships (SHA-256 fac61745…3b9c). Published with the templates: not a secret.
 */
const PUBLIC_DEBUG_CERT = Buffer.from(
  'MIIDezCCAmOgAwIBAgIEIy6uYjANBgkqhkiG9w0BAQUFADBtMQswCQYDVQQGEwJVUzEQMA4GA1UECBMHVW5rbm93bjEQMA4GA1UEBxMHVW5rbm93bjEQMA4GA1UEChMHVW5rbm93bjEQMA4GA1UECxMHQW5kcm9pZDEWMBQGA1UEAxMNQW5kcm9pZCBEZWJ1ZzAgFw0xMzEyMzEyMjM1MDRaGA8yMDUyMDQzMDIyMzUwNFowbTELMAkGA1UEBhMCVVMxEDAOBgNVBAgTB1Vua25vd24xEDAOBgNVBAcTB1Vua25vd24xEDAOBgNVBAoTB1Vua25vd24xEDAOBgNVBAsTB0FuZHJvaWQxFjAUBgNVBAMTDUFuZHJvaWQgRGVidWcwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCS3m4gJshs1UQeeIwl9A1b3NF3utd6Z8MCfc/orRY/1RVepFNrWL4ZmTaexxZncIGFCB01zey5cSTE7MrNduGWQobgjAWKrS/n+DTa0ViEB1pb9Ug3h1dr9ViH/Jgz+z0hnSk28VC5gbk5661P59m1YeIIVxHTiEVJLNS6mqtBX7IbgqR12AVzaYf7Fz7Ay1fx4uZA2Y8t4d7pJwAVsOhjOF3b+7abh9xVAUqKKjVZGdF9FWMFtuax5+4CSnGMiQcIkmJAf9RD3kfv8tpI13R5KyDfkyGAQ9+ZXc1CN2mAxiv9LSPDT7i+LnCtloYleAoO6KlFSXLUTbEl8Ibf6dFhAgMBAAGjITAfMB0GA1UdDgQWBBQL+f44idKKnFjwwQq3DkMo2CPzIDANBgkqhkiG9w0BAQUFAAOCAQEAX9J2Fb/OYxhNElDBuRF18Lzi+cROeud3f42FyeGyFT09EAZrsAGaLAptfjwC29/3dta2/ycuvPRoJZhopAwOd9QwRV57z8O5/y9PeoqTG3WwUrv0JF8x4o4PSRAYq36X1/uOHXPTEs0I3Jb7ndOTnKLh1q32XP9KWNnskWrqBtQ7UkP61ZzxFG48catm0yTwEpNaMU6Wr/gbrsGDyDeQ+ZqG2rVrW8WybRaUvDVeQpDsAu26EV1Xu91lqLDkaTRWtawqOgekRH5detTenfyKmcU81O5sLmW5v97Gia6OIxnWTLg6YwiiGH4wwD/u9odxjUkD5UADqaC1f3jb2aiJKg==',
  'base64',
);

/** Puts an APK Signing Block (scheme v2) with one signer holding `cert` before the ZIP's central directory. */
function withSigningBlock(apk: Buffer, cert: Buffer): Buffer {
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const u64 = (n: number) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(n));
    return b;
  };
  const lp = (...parts: Buffer[]) => {
    const body = Buffer.concat(parts);
    return Buffer.concat([u32(body.length), body]);
  };
  const signedData = lp(lp(), lp(lp(cert)), lp()); // digests, certificates, additional attributes
  const value = lp(lp(signedData, lp(), lp())); // signers → signer: signed data, signatures, public key
  const pair = Buffer.concat([u64(4 + value.length), u32(0x7109871a), value]);
  const size = pair.length + 8 + 16;
  const block = Buffer.concat([u64(size), pair, u64(size), Buffer.from('APK Sig Block 42', 'latin1')]);
  const eocd = apk.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cd = apk.readUInt32LE(eocd + 16);
  const out = Buffer.concat([apk.subarray(0, cd), block, apk.subarray(cd)]);
  out.writeUInt32LE(cd + block.length, eocd + block.length + 16);
  return out;
}

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  await rm(join(UPLOAD_ROOT, 'app'), { recursive: true, force: true });
});

describe('the Android app’s updates', () => {
  it('reads the manifest of an APK (UTF-16 and UTF-8 string pools)', () => {
    expect(parseBinaryManifest(binaryManifest('uz.maktab28.app', 46, '1.0.46'))).toEqual({ package: 'uz.maktab28.app', versionCode: 46, versionName: '1.0.46' });
    expect(parseBinaryManifest(binaryManifest('uz.maktab28.app', 7, '2.1.0', true))).toEqual({ package: 'uz.maktab28.app', versionCode: 7, versionName: '2.1.0' });
    expect(apkManifest(makeApk('uz.maktab28.app', 46, '1.0.46')).versionCode).toBe(46);
    expect(() => apkManifest(Buffer.from(zipSync({ 'readme.txt': Buffer.from('salom') })))).toThrow();
  });

  it('tells the administration (only them) when the APK is signed with the public test key', async () => {
    expect(apkSignerSha256(withSigningBlock(makeApk('uz.maktab28.app', 1, '1.0.1'), PUBLIC_DEBUG_CERT))).toBe(PUBLIC_DEBUG_CERT_SHA256);
    const own = randomBytes(700);
    expect(apkSignerSha256(withSigningBlock(makeApk('uz.maktab28.app', 1, '1.0.1'), own))).toBe(createHash('sha256').update(own).digest('hex'));
    expect(apkSignerSha256(makeApk('uz.maktab28.app', 1, '1.0.1'))).toBeNull();

    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const up = await admin.upload('/api/admin/app/android', {}, [{ name: 'app.apk', data: withSigningBlock(makeApk('uz.maktab28.app', 50, '1.0.50'), PUBLIC_DEBUG_CERT) }]);
    expect(up.statusCode, up.body).toBe(200);
    expect(json(up).release).toMatchObject({ versionCode: 50, publicDebugKey: true, signer: PUBLIC_DEBUG_CERT_SHA256 });
    expect(json(await admin.get('/api/admin/app/android')).release.publicDebugKey).toBe(true);
    // The public answer (phones, before signing in) says nothing about it.
    const pub = json(await new Client(app).get('/api/public/app/android'));
    expect(pub.versionCode).toBe(50);
    expect(pub).not.toHaveProperty('publicDebugKey');
    expect(pub).not.toHaveProperty('signer');
    const card = json(await new Client(app).get('/api/public/info')).apps.android;
    expect(card.versionCode).toBe(50);
    expect(card).not.toHaveProperty('publicDebugKey');
    expect(card).not.toHaveProperty('signer');
    // The APK itself is unchanged by the check (Android verifies the real signature when it installs).
    const apk = await new Client(app).get('/api/public/app/android.apk');
    expect(createHash('sha256').update(apk.rawPayload).digest('hex')).toBe(json(up).release.sha256);
  });

  it('a ZIP bomb is never unpacked: the program code is only looked for, a huge manifest is refused by its stated size', () => {
    // 200 MB of zeros pack into a few hundred kilobytes; unpacking them would take 200 MB of the server's memory.
    const zeros = new Uint8Array(200 * 1024 * 1024);
    const bombDex = Buffer.from(zipSync({ 'AndroidManifest.xml': binaryManifest('uz.maktab28.app', 47, '1.0.47'), 'classes.dex': zeros }, { level: 9 }));
    const bombManifest = Buffer.from(zipSync({ 'AndroidManifest.xml': new Uint8Array(8 * 1024 * 1024), 'classes.dex': randomBytes(1024) }, { level: 9 }));
    expect(bombDex.length).toBeLessThan(2 * 1024 * 1024);
    const before = process.memoryUsage().arrayBuffers;
    const started = Date.now();
    expect(apkManifest(bombDex).versionCode).toBe(47);
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(50 * 1024 * 1024);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(() => apkManifest(bombManifest)).toThrow(/manifest too large/);
  });

  it('publish → the apps see it before signing in and download exactly that file; only this app, only newer', async () => {
    const anon = new Client(app);
    expect(json(await anon.get('/api/public/app/android')).error.code).toBe('no_release');
    // The home page's card asks the public info (no 404 in every visitor's console while there is none).
    expect(json(await anon.get('/api/public/info')).apps).toEqual({ android: null });
    const { client: admin } = await userClient(app, 'admin', 'direktor');
    const { client: teacher } = await userClient(app, 'teacher', 'ustoz1');
    const apk = makeApk('uz.maktab28.app', 46, '1.0.46');
    const file = (data: Buffer) => [{ name: 'ilova.apk', type: 'application/vnd.android.package-archive', data }];
    expect((await teacher.upload('/api/admin/app/android', {}, file(apk))).statusCode).toBe(403);
    expect(json(await admin.upload('/api/admin/app/android', {}, file(Buffer.from('salom, bu APK emas'.repeat(100))))).error.code).toBe('not_apk');
    expect(json(await admin.upload('/api/admin/app/android', {}, file(makeApk('com.boshqa.ilova', 99, '9.9')))).error.code).toBe('wrong_app');
    const ok = await admin.upload('/api/admin/app/android', { notes: 'Jonli efir tekshiruvi' }, file(apk));
    expect(ok.statusCode).toBe(200);
    const sha256 = createHash('sha256').update(apk).digest('hex');
    const md5 = createHash('md5').update(apk).digest('hex');
    expect(json(ok).release).toMatchObject({ versionCode: 46, versionName: '1.0.46', size: apk.length, sha256, md5, notes: 'Jonli efir tekshiruvi' });
    const pub = json(await anon.get('/api/public/app/android'));
    expect(pub).toMatchObject({ versionCode: 46, sha256, url: '/api/public/app/android.apk' });
    expect(json(await anon.get('/api/public/info')).apps.android).toEqual(pub);
    const dl = await app.inject({ method: 'GET', url: '/api/public/app/android.apk' });
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toBe('application/vnd.android.package-archive');
    expect(createHash('sha256').update(dl.rawPayload).digest('hex')).toBe(sha256);
    // The same or an older version is refused (Android would refuse to install it anyway).
    expect(json(await admin.upload('/api/admin/app/android', {}, file(makeApk('uz.maktab28.app', 46, '1.0.46')))).error.code).toBe('not_newer');
    expect(json(await admin.upload('/api/admin/app/android', {}, file(makeApk('uz.maktab28.app', 45, '1.0.45')))).error.code).toBe('not_newer');
    expect(json(await admin.upload('/api/admin/app/android', {}, file(makeApk('uz.maktab28.app', 47, '1.0.47')))).release.versionCode).toBe(47);
    expect(json(await admin.get('/api/admin/app/android'))).toMatchObject({ canPublish: true, release: { versionCode: 47 } });
    expect((await teacher.del('/api/admin/app/android')).statusCode).toBe(403);
    expect((await admin.del('/api/admin/app/android')).statusCode).toBe(200);
    expect(json(await anon.get('/api/public/app/android')).error.code).toBe('no_release');
  });
});

describe('the iPhone profile (the site as an app on the home screen)', () => {
  it('anyone gets a configuration profile with one full-screen web clip for this site, with the platform’s name and icon', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/public/app/iphone.mobileconfig' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/x-apple-aspen-config/);
    expect(res.headers['content-disposition']).toContain('.mobileconfig');
    const body = res.body;
    expect(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(body).toContain('<string>com.apple.webClip.managed</string>');
    expect(body).toContain('<string>Configuration</string>');
    expect(body).toMatch(/<key>FullScreen<\/key>\s*<true\/>/);
    expect(body).toMatch(/<key>IsRemovable<\/key>\s*<true\/>/);
    expect(body).toContain('<string>28-Global Maktab</string>');
    const { env } = await import('@m28/core/config.js');
    expect(body).toContain(`<string>${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}/app</string>`);
    // The icon is the site's own PNG (the same file as apple-touch-icon.png).
    const icon = body.match(/<key>Icon<\/key>\s*<data>([A-Za-z0-9+/=]+)<\/data>/)?.[1];
    expect(icon).toBeTruthy();
    expect(
      Buffer.from(icon ?? '', 'base64')
        .subarray(0, 8)
        .toString('hex'),
    ).toBe('89504e470d0a1a0a');
    // Two different identifiers, the same on every download (installing again replaces it, no second icon).
    const uuids = [...body.matchAll(/<key>PayloadUUID<\/key>\s*<string>([0-9A-F-]{36})<\/string>/g)].map((m) => m[1]);
    expect(uuids).toHaveLength(2);
    expect(new Set(uuids).size).toBe(2);
    for (const u of uuids) expect(u).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-5[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
    const again = await app.inject({ method: 'GET', url: '/api/public/app/iphone.mobileconfig' });
    expect(again.body).toBe(body);
    // Well-formed: every <dict>/<array> is closed, the text has no raw «<» or «&».
    expect((body.match(/<dict>/g) ?? []).length).toBe((body.match(/<\/dict>/g) ?? []).length);
    expect((body.match(/<array>/g) ?? []).length).toBe((body.match(/<\/array>/g) ?? []).length);
    for (const s of body.matchAll(/<string>([^<]*)<\/string>/g)) expect(s[1]).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);
  });

  it('the platform owner’s name goes into the profile, escaped', async () => {
    const { iphoneProfile } = await import('@m28/core/services/app-release.js');
    const xml = iphoneProfile({ origin: 'https://misol.uz/', name: 'A & B <Maktab>', icon: null });
    expect(xml).toContain('<string>A &amp; B &lt;Maktab&gt;</string>');
    expect(xml).toContain('<string>https://misol.uz/app</string>');
    expect(xml).toContain('<string>uz.misol.webclip</string>');
    expect(xml).not.toContain('<key>Icon</key>');
  });
});
