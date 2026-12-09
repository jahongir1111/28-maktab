import { createSocket } from 'node:dgram';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync, gzipSync } from 'node:zlib';
import { TokenVerifier } from 'livekit-server-sdk';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * `npm run dev` / `telefon` / `hammasi` run this computer's own live-video server (scripts/lib/livekit.mjs):
 * LiveKit's release is downloaded once, checked against pinned SHA-256 numbers and unpacked without any
 * dependency; a fresh key and secret are made at every start. The real download, start and video are checked
 * by e2e/live-media.mts and the «Jonli efir» GitHub workflow; here — the parts that decide what may run.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
type Env = Record<string, string | undefined>;
type Lib = {
  LIVEKIT_VERSION: string;
  LIVEKIT_ASSETS: Record<string, { file: string; sha256: string }>;
  LivekitError: new (message?: string) => Error;
  livekitBinaryName: (platform?: string) => string;
  livekitCacheDir: (env?: Env, platform?: string, home?: string) => string;
  ensureLivekit: (o?: { onProgress?: (text: string) => void; platform?: string; arch?: string; env?: Env; fetchImpl?: typeof fetch }) => Promise<{ path: string; source: string }>;
  download: (url: string, sha256: string, o?: { fetchImpl?: typeof fetch; onProgress?: (text: string) => void; timeoutMs?: number }) => Promise<Buffer>;
  unzipEntry: (zip: Buffer, name: string) => Buffer;
  untarEntry: (tar: Buffer, name: string) => Buffer;
  newLivekitKeys: () => { key: string; secret: string };
  livekitConfig: (o: { port: number; tcpPort: number; udpPort: number; lanIp?: string | null; key: string; secret: string; webhookUrl?: string | null }) => string;
  livekitApiToken: (key: string, secret: string, video: Record<string, unknown>, ttlSeconds?: number, now?: number) => string;
  livekitLineFilter: () => (line: string) => boolean;
};
const lib = (await import(pathToFileURL(join(ROOT, 'scripts/lib/livekit.mjs')).href)) as Lib;
const common = (await import(pathToFileURL(join(ROOT, 'scripts/lib/common.mjs')).href)) as { freeUdpPort: (start: number, host?: string, avoid?: number[]) => Promise<number> };

const temps: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'm28-livekit-test-'));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

/** A zip archive as LiveKit's release makes it: deflated entries with a data descriptor (sizes 0 in the local header). */
function zipOf(files: Record<string, Buffer>, { stored = false } = {}): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const packed = stored ? data : deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(stored ? 0 : 0x08, 6);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt32LE(stored ? data.length : 0, 18);
    local.writeUInt32LE(stored ? data.length : 0, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const descriptor = stored ? Buffer.alloc(0) : Buffer.alloc(16);
    if (!stored) {
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(packed.length, 8);
      descriptor.writeUInt32LE(data.length, 12);
    }
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(stored ? 0 : 0x08, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed, descriptor);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length + descriptor.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** A ustar archive; `pax` writes a PAX header with the long name first (as GNU tar does for long paths). */
function tarOf(files: Record<string, Buffer>, { pax = false } = {}): Buffer {
  const header = (name: string, size: number, type: string) => {
    const h = Buffer.alloc(512);
    h.write(name.slice(0, 100), 0);
    h.write('0000755\0', 100);
    h.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
    h.write('00000000000\0', 136);
    h.write('        ', 148);
    h.write(type, 156);
    h.write('ustar\u000000', 257);
    let sum = 0;
    for (const b of h) sum += b;
    h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    return h;
  };
  const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc((512 - (b.length % 512)) % 512)]);
  const parts: Buffer[] = [];
  for (const [name, data] of Object.entries(files)) {
    if (pax) {
      const rec = ` path=${name}\n`;
      let len = rec.length + 2;
      if (`${len}${rec}`.length !== len) len += 1;
      const body = Buffer.from(`${len}${rec}`);
      parts.push(header('PaxHeaders/x', body.length, 'x'), pad(body), header('short-name', data.length, '0'), pad(data));
    } else parts.push(header(name, data.length, '0'), pad(data));
  }
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]));
}

describe('LiveKit release files (pinned)', () => {
  it('every file is the pinned version with a SHA-256; Windows and Linux computers are covered', () => {
    for (const [platform, asset] of Object.entries(lib.LIVEKIT_ASSETS)) {
      expect(asset.file, platform).toContain(`_${lib.LIVEKIT_VERSION}_`);
      expect(asset.sha256, platform).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(Object.keys(lib.LIVEKIT_ASSETS)).toEqual(expect.arrayContaining(['win32-x64', 'linux-x64', 'linux-arm64']));
    expect(new Set(Object.values(lib.LIVEKIT_ASSETS).map((a) => a.sha256)).size).toBe(Object.keys(lib.LIVEKIT_ASSETS).length);
  });

  it('the school server runs the same LiveKit line (docker-compose.yml) as computers', () => {
    const tag = /image:\s*livekit\/livekit-server:v(\d+\.\d+)/.exec(readFileSync(join(ROOT, 'docker-compose.yml'), 'utf8'))?.[1];
    expect(tag).toBeTruthy();
    expect(lib.LIVEKIT_VERSION.startsWith(`${tag}.`)).toBe(true);
  });

  it('kept in the user’s cache folder (outside the project and OneDrive), or M28_CACHE_DIR', () => {
    const v = lib.LIVEKIT_VERSION;
    expect(lib.livekitCacheDir({ M28_CACHE_DIR: '/x' }, 'linux', '/home/a')).toBe(join('/x', 'livekit', v));
    expect(lib.livekitCacheDir({ LOCALAPPDATA: '/Users/a/AppData/Local' }, 'win32', '/Users/a')).toBe(join('/Users/a/AppData/Local', '28-maktab', 'livekit', v));
    expect(lib.livekitCacheDir({}, 'win32', '/Users/a')).toBe(join('/Users/a', 'AppData', 'Local', '28-maktab', 'livekit', v));
    expect(lib.livekitCacheDir({}, 'linux', '/home/a')).toBe(join('/home/a', '.cache', '28-maktab', 'livekit', v));
    expect(lib.livekitCacheDir({ XDG_CACHE_HOME: '/c' }, 'linux', '/home/a')).toBe(join('/c', '28-maktab', 'livekit', v));
    expect(lib.livekitCacheDir({}, 'darwin', '/Users/a')).toBe(join('/Users/a', 'Library', 'Caches', '28-maktab', 'livekit', v));
    expect(lib.livekitBinaryName('win32')).toBe('livekit-server.exe');
    expect(lib.livekitBinaryName('linux')).toBe('livekit-server');
  });
});

describe('unpacking without dependencies', () => {
  const program = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200_000, 7)]);

  it('zip: the program from a deflated entry with a data descriptor (Windows release), in any folder', () => {
    const zip = zipOf({ LICENSE: Buffer.from('Apache-2.0'), 'bin/livekit-server.exe': program });
    expect(Buffer.compare(lib.unzipEntry(zip, 'livekit-server.exe'), program)).toBe(0);
    expect(lib.unzipEntry(zip, 'LICENSE').toString()).toBe('Apache-2.0');
    expect(Buffer.compare(lib.unzipEntry(zipOf({ 'livekit-server.exe': program }, { stored: true }), 'livekit-server.exe'), program)).toBe(0);
  });

  it('zip: a missing file and a damaged archive are refused', () => {
    const zip = zipOf({ LICENSE: Buffer.from('x') });
    expect(() => lib.unzipEntry(zip, 'livekit-server.exe')).toThrow(/arxivda livekit-server.exe yo‘q/);
    expect(() => lib.unzipEntry(zip.subarray(0, 20), 'LICENSE')).toThrow(/arxiv buzilgan/);
    const good = zipOf({ 'livekit-server.exe': program });
    expect(() => lib.unzipEntry(Buffer.concat([good.subarray(0, 100), good.subarray(-60)]), 'livekit-server.exe')).toThrow(lib.LivekitError);
  });

  it('tar.gz: the program (Linux release), also under a PAX long name', async () => {
    const { gunzipSync } = await import('node:zlib');
    const tgz = tarOf({ LICENSE: Buffer.from('Apache-2.0'), 'livekit-server': program });
    expect(Buffer.compare(lib.untarEntry(gunzipSync(tgz), 'livekit-server'), program)).toBe(0);
    const paxed = tarOf({ 'a/very/long/folder/livekit-server': program }, { pax: true });
    expect(Buffer.compare(lib.untarEntry(gunzipSync(paxed), 'livekit-server'), program)).toBe(0);
    expect(() => lib.untarEntry(gunzipSync(tarOf({ LICENSE: Buffer.from('x') })), 'livekit-server')).toThrow(/yo‘q/);
  });
});

describe('download and choice of the program', () => {
  const body = Buffer.from('a release file');
  const sha = '1c3e9e1c6b7b0c3d0d1bd3f8f3e2f5d9c65a3a2f63a4a85a8f4b5ec31c1ddbf0';
  const realSha = async () => (await import('node:crypto')).createHash('sha256').update(body).digest('hex');
  const fakeFetch = (data: Buffer, status = 200) => (async () => new Response(new Uint8Array(data), { status, headers: { 'content-length': String(data.length) } })) as unknown as typeof fetch;

  it('a file whose SHA-256 matches is returned; any other is refused and never kept', async () => {
    expect((await lib.download('https://example.test/x', await realSha(), { fetchImpl: fakeFetch(body) })).toString()).toBe('a release file');
    await expect(lib.download('https://example.test/x', sha, { fetchImpl: fakeFetch(body) })).rejects.toThrow(/SHA-256 mos emas/);
    await expect(lib.download('https://example.test/x', sha, { fetchImpl: fakeFetch(body, 404) })).rejects.toThrow(/HTTP 404/);
    const offline = (async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    }) as unknown as typeof fetch;
    await expect(lib.download('https://example.test/x', sha, { fetchImpl: offline })).rejects.toThrow(/internet yo‘q.*ENOTFOUND/);
  });

  it('LIVEKIT_SERVER_BIN, then the cached download, then PATH; nothing is fetched when one is there', async () => {
    const noFetch = (async () => {
      throw new Error('must not download');
    }) as unknown as typeof fetch;
    const dir = temp();
    const own = join(dir, 'my-livekit');
    writeFileSync(own, 'x');
    expect(await lib.ensureLivekit({ env: { LIVEKIT_SERVER_BIN: own }, fetchImpl: noFetch })).toEqual({ path: own, source: 'env' });
    await expect(lib.ensureLivekit({ env: { LIVEKIT_SERVER_BIN: join(dir, 'nope') }, fetchImpl: noFetch })).rejects.toThrow(/topilmadi/);

    const cacheRoot = temp();
    const cached = join(lib.livekitCacheDir({ M28_CACHE_DIR: cacheRoot }, 'linux'), 'livekit-server');
    mkdirSync(dirname(cached), { recursive: true });
    writeFileSync(cached, 'x');
    expect(await lib.ensureLivekit({ env: { M28_CACHE_DIR: cacheRoot }, platform: 'linux', arch: 'x64', fetchImpl: noFetch })).toEqual({ path: cached, source: 'cache' });

    const bin = temp();
    writeFileSync(join(bin, 'livekit-server'), 'x');
    expect(await lib.ensureLivekit({ env: { M28_CACHE_DIR: temp(), PATH: bin }, platform: 'linux', arch: 'x64', fetchImpl: noFetch })).toEqual({
      path: join(bin, 'livekit-server'),
      source: 'path',
    });
  });

  it('a damaged download is not saved; macOS is told to use Homebrew', async () => {
    const cacheRoot = temp();
    await expect(lib.ensureLivekit({ env: { M28_CACHE_DIR: cacheRoot, PATH: '' }, platform: 'win32', arch: 'x64', fetchImpl: fakeFetch(body) })).rejects.toThrow(/SHA-256 mos emas/);
    expect(readdirSync(cacheRoot)).toEqual([]);
    await expect(lib.ensureLivekit({ env: { M28_CACHE_DIR: temp(), PATH: '' }, platform: 'darwin', arch: 'arm64' })).rejects.toThrow(/brew install livekit/);
    await expect(lib.ensureLivekit({ env: { M28_CACHE_DIR: temp(), PATH: '' }, platform: 'freebsd', arch: 'x64' })).rejects.toThrow(/freebsd-x64/);
  });
});

describe('settings, keys and the API token', () => {
  it('a new key and secret at every start (secret ≥ 32 characters, as LiveKit asks)', () => {
    const a = lib.newLivekitKeys();
    const b = lib.newLivekitKeys();
    expect(a.key).toMatch(/^m28local[0-9a-f]{12}$/);
    expect(a.secret.length).toBeGreaterThanOrEqual(32);
    expect(a.secret).not.toBe(b.secret);
    expect(a.key).not.toBe(b.key);
  });

  it('only this computer by default; with a phone — every address, and phones get the Wi-Fi one', () => {
    const local = lib.livekitConfig({ port: 7880, tcpPort: 7881, udpPort: 7882, key: 'k1', secret: 's'.repeat(48), webhookUrl: 'http://127.0.0.1:4000/hooks/livekit' });
    expect(local).toContain('bind_addresses: ["127.0.0.1"]');
    expect(local).toContain('node_ip: "127.0.0.1"');
    expect(local).toContain('enable_loopback_candidate: true');
    expect(local).toContain('use_external_ip: false');
    expect(local).toMatch(/webhook:\n {2}api_key: "k1"\n {2}urls:\n {4}- "http:\/\/127\.0\.0\.1:4000\/hooks\/livekit"/);
    const phone = lib.livekitConfig({ port: 7890, tcpPort: 7891, udpPort: 7892, lanIp: '192.168.100.8', key: 'k2', secret: 't'.repeat(48) });
    expect(phone).toContain('bind_addresses: ["0.0.0.0"]');
    expect(phone).toContain('node_ip: "192.168.100.8"');
    expect(phone).not.toContain('loopback');
    expect(phone).not.toContain('webhook');
    expect(phone).toMatch(/port: 7890\nbind[^\n]*\nrtc:\n {2}tcp_port: 7891\n {2}udp_port: 7892/);
    expect(phone).toContain(`keys:\n  "k2": "${'t'.repeat(48)}"`);
  });

  it('the API token is a standard LiveKit token (checked with livekit-server-sdk)', async () => {
    const { key, secret } = lib.newLivekitKeys();
    const token = lib.livekitApiToken(key, secret, { roomList: true });
    const claims = await new TokenVerifier(key, secret).verify(token);
    expect(claims.iss).toBe(key);
    expect(claims.video?.roomList).toBe(true);
    await expect(new TokenVerifier(key, 'x'.repeat(48)).verify(token)).rejects.toThrow();
    const old = lib.livekitApiToken(key, secret, { roomList: true }, 60, Date.now() - 3_600_000);
    await expect(new TokenVerifier(key, secret).verify(old)).rejects.toThrow();
  });

  it('LiveKit for Windows’ harmless «CPU monitoring unsupported» error and its stack are not shown; other lines are', () => {
    // As GitHub's Windows runner printed it at the start of npm run telefon (jonli-efir.yml).
    const windowsStart = [
      '2026-11-18T13:48:21.627Z\tERROR\tlivekit\thwstats/cpu_null.go:38\tCPU monitoring unsupported on current platform. Server capacity management will be disabled',
      'github.com/livekit/protocol/utils/hwstats.newPlatformCPUMonitor',
      '\t/home/runner/go/pkg/mod/github.com/livekit/protocol@v1.53.1-0.20261023175527-46332a036e25/utils/hwstats/cpu_null.go:38',
      'github.com/livekit/livekit-server/pkg/telemetry/prometheus.Init',
      '\t/home/runner/work/livekit/livekit/pkg/telemetry/prometheus/node.go:124',
      'main.startServer',
      '\t/home/runner/work/livekit/livekit/cmd/server/main.go:300',
      'github.com/urfave/cli/v3.(*Command).run',
      '\t/home/runner/go/pkg/mod/github.com/urfave/cli/v3@v3.11.0/command_run.go:382',
      'runtime.main',
      '\t/opt/hostedtoolcache/go/1.27.3/x64/src/runtime/proc.go:302',
    ];
    const real = '2026-11-18T13:50:00.000Z\tWARN\tlivekit\tservice/utils.go:85\terror handling request\t{"status": 401}';
    const keep = lib.livekitLineFilter();
    expect([...windowsStart, real].filter(keep)).toEqual([real]);
    // Without that message nothing is hidden, a stack-like line included.
    const plain = lib.livekitLineFilter();
    expect(['main.startServer', real].filter(plain)).toEqual(['main.startServer', real]);
  });

  it('a busy UDP port is skipped (the media port)', async () => {
    const socket = createSocket('udp4');
    const port = await new Promise<number>((done) => socket.bind(0, '127.0.0.1', () => done(socket.address().port)));
    try {
      const chosen = await common.freeUdpPort(port, '127.0.0.1');
      expect(chosen).not.toBe(port);
      expect(chosen).toBeGreaterThan(port);
      expect(await common.freeUdpPort(port + 1, '127.0.0.1', [port + 1])).not.toBe(port + 1);
    } finally {
      socket.close();
    }
  });
});
