import { createHash, randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { zipSync } from 'fflate';
import { pool } from '@m28/core/db/index.js';
import { UPLOAD_ROOT } from '@m28/core/lib/storage.js';
import { apkManifest, parseBinaryManifest } from '@m28/core/services/app-release.js';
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

  it('publish → the apps see it before signing in and download exactly that file; only this app, only newer', async () => {
    const anon = new Client(app);
    expect(json(await anon.get('/api/public/app/android')).error.code).toBe('no_release');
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
