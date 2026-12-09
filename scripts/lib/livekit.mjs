/**
 * The live-video server for one computer (docs/LIVE.md, «Kompyuterda»). Live lessons and parents' meetings run
 * on LiveKit — an open-source WebRTC media server: the room opens inside the website and the app, nobody is
 * sent to Zoom. On the school's server LiveKit runs in Docker (deploy/ornatish.sh); for `npm run dev`,
 * `npm run telefon` and `npm run hammasi` this file gets LiveKit's official program for this computer and
 * prepares it:
 *
 *   - downloaded once from LiveKit's GitHub releases into the user's cache folder — outside the project, so a
 *     new ZIP or a OneDrive folder neither downloads nor syncs it again — and checked against the SHA-256
 *     written below (the release's own checksums.txt): a file that does not match is never run;
 *   - a fresh key and secret at every start, kept in memory and in data/livekit/livekit.yaml (readable by
 *     this user only), never printed;
 *   - for a phone in the same Wi-Fi it also listens on the Wi-Fi address; otherwise only on this computer.
 *
 * Plain Node.js, no dependencies: the archive (zip on Windows, tar.gz on Linux) is unpacked here.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { gunzipSync, inflateRawSync } from 'node:zlib';

export const LIVEKIT_VERSION = '1.13.11';
const RELEASES = 'https://github.com/livekit/livekit/releases/download';

/**
 * LiveKit's release files for v1.13.11 with their SHA-256 (from the release's checksums.txt). There is no
 * macOS file: there LiveKit comes from Homebrew (`brew install livekit`) and is found on PATH.
 */
export const LIVEKIT_ASSETS = {
  'linux-x64': { file: `livekit_${LIVEKIT_VERSION}_linux_amd64.tar.gz`, sha256: '1e9ee90ca301e1842b2887fc77cb122759756a9c8aeb4334ee91de3325ec43fb' },
  'linux-arm64': { file: `livekit_${LIVEKIT_VERSION}_linux_arm64.tar.gz`, sha256: '2af6ce091d6b3c79d1677f8ff1bbb91a8007f40b2325c059b52d38383c0830b6' },
  'linux-arm': { file: `livekit_${LIVEKIT_VERSION}_linux_armv7.tar.gz`, sha256: '5f663a6498c3d81ef2dce55a3a1e7815aacfe78207e469abc0bd9c5b5ca5070b' },
  'win32-x64': { file: `livekit_${LIVEKIT_VERSION}_windows_amd64.zip`, sha256: '5d071ea43339f0140d24a66f0b2ff8a7bf6c4d0dceb19b30abca835670213667' },
  'win32-arm64': { file: `livekit_${LIVEKIT_VERSION}_windows_arm64.zip`, sha256: '47ebfaa1ef6de546bf17a6699d4d9be59693bd5c3ffbec14d0749bd396ea3875' },
};

/** A problem the person can act on, said as is (no stack trace). */
export class LivekitError extends Error {}

export const livekitBinaryName = (platform = process.platform) => (platform === 'win32' ? 'livekit-server.exe' : 'livekit-server');

/** Where the downloaded program is kept: the user's cache folder (M28_CACHE_DIR to choose another). */
export function livekitCacheDir(env = process.env, platform = process.platform, home = homedir()) {
  const base = env.M28_CACHE_DIR?.trim()
    ? env.M28_CACHE_DIR.trim()
    : platform === 'win32'
      ? join(env.LOCALAPPDATA?.trim() || join(home, 'AppData', 'Local'), '28-maktab')
      : platform === 'darwin'
        ? join(home, 'Library', 'Caches', '28-maktab')
        : join(env.XDG_CACHE_HOME?.trim() || join(home, '.cache'), '28-maktab');
  return join(base, 'livekit', LIVEKIT_VERSION);
}

/** A program of that name in one of the PATH folders, or null. */
export function findOnPath(name, env = process.env) {
  for (const dir of (env.PATH ?? env.Path ?? '').split(delimiter)) {
    if (!dir) continue;
    const file = join(dir.replace(/^"(.*)"$/, '$1'), name);
    if (existsSync(file)) return file;
  }
  return null;
}

/**
 * LiveKit's program for this computer: LIVEKIT_SERVER_BIN, the cached download, one on PATH, or — the first
 * time — downloaded, checked and unpacked. `onProgress(text)` tells what is happening (download percentages).
 */
export async function ensureLivekit({ onProgress = () => {}, platform = process.platform, arch = process.arch, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const name = livekitBinaryName(platform);
  const chosen = env.LIVEKIT_SERVER_BIN?.trim();
  if (chosen) {
    if (!existsSync(chosen)) throw new LivekitError(`LIVEKIT_SERVER_BIN dagi fayl topilmadi: ${chosen}`);
    return { path: chosen, source: 'env' };
  }
  const dir = livekitCacheDir(env, platform);
  const cached = join(dir, name);
  if (existsSync(cached)) return { path: cached, source: 'cache' };
  const installed = findOnPath(name, env);
  if (installed) return { path: installed, source: 'path' };
  const asset = LIVEKIT_ASSETS[`${platform}-${arch}`];
  if (!asset) {
    throw new LivekitError(
      platform === 'darwin'
        ? 'macOS’da LiveKit Homebrew orqali o‘rnatiladi: brew install livekit — keyin qayta ishga tushiring'
        : `bu kompyuter (${platform}-${arch}) uchun LiveKit dasturi yo‘q — https://docs.livekit.io/home/self-hosting/local/`,
    );
  }
  onProgress(`LiveKit ${LIVEKIT_VERSION} yuklab olinmoqda (${asset.file}, ~20 MB, faqat birinchi marta)...`);
  const archive = await download(`${RELEASES}/v${LIVEKIT_VERSION}/${asset.file}`, asset.sha256, { fetchImpl, onProgress });
  const program = asset.file.endsWith('.zip') ? unzipEntry(archive, name) : untarEntry(gunzipSync(archive), name);
  mkdirSync(dir, { recursive: true });
  const part = `${cached}.part-${process.pid}`;
  try {
    writeFileSync(part, program, { mode: 0o755 });
    renameSync(part, cached);
  } catch (err) {
    rmSync(part, { force: true });
    throw new LivekitError(`LiveKit saqlanmadi (${dir}): ${err instanceof Error ? err.message : String(err)}`);
  }
  onProgress(`LiveKit ${LIVEKIT_VERSION} tekshirildi (SHA-256) va saqlandi: ${cached}`);
  return { path: cached, source: 'download' };
}

/** Downloads `url` (redirects followed) and returns it only if its SHA-256 is `sha256`. */
export async function download(url, sha256, { fetchImpl = globalThis.fetch, onProgress = () => {}, timeoutMs = 10 * 60_000 } = {}) {
  let res;
  try {
    res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const why = err?.cause?.code ?? err?.name ?? 'xato';
    throw new LivekitError(`yuklab bo‘lmadi — internet yo‘q yoki GitHub ochilmadi (${why})`);
  }
  if (!res.ok || !res.body) throw new LivekitError(`yuklab bo‘lmadi — GitHub javobi HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const hash = createHash('sha256');
  const chunks = [];
  let got = 0;
  let shown = 0;
  try {
    for await (const chunk of res.body) {
      const piece = Buffer.from(chunk);
      chunks.push(piece);
      hash.update(piece);
      got += piece.length;
      const step = total ? Math.floor((got / total) * 4) * 25 : 0;
      if (step > shown && step < 100) {
        shown = step;
        onProgress(`  ${step}%`);
      }
    }
  } catch (err) {
    throw new LivekitError(`yuklash uzildi (${err?.cause?.code ?? err?.name ?? 'xato'}) — qayta urinib ko‘ring`);
  }
  if (hash.digest('hex') !== sha256) {
    throw new LivekitError('yuklangan fayl tekshiruvdan o‘tmadi (SHA-256 mos emas) va ishga tushirilmadi — internet yoki antivirus uni buzgan bo‘lishi mumkin, qayta urinib ko‘ring');
  }
  return Buffer.concat(chunks);
}

const corrupt = (what) => new LivekitError(`arxiv buzilgan (${what})`);

/** One file of a zip archive (stored or deflated), found by its name in any folder. */
export function unzipEntry(zip, wanted) {
  try {
    let end = -1;
    for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
      if (zip.readUInt32LE(i) === 0x06054b50) {
        end = i;
        break;
      }
    }
    if (end < 0) throw corrupt('zip oxiri topilmadi');
    const count = zip.readUInt16LE(end + 10);
    let p = zip.readUInt32LE(end + 16);
    for (let n = 0; n < count; n++) {
      if (zip.readUInt32LE(p) !== 0x02014b50) throw corrupt('zip ro‘yxati');
      const method = zip.readUInt16LE(p + 10);
      const packed = zip.readUInt32LE(p + 20);
      const size = zip.readUInt32LE(p + 24);
      const nameLength = zip.readUInt16LE(p + 28);
      const local = zip.readUInt32LE(p + 42);
      const name = zip.toString('utf8', p + 46, p + 46 + nameLength);
      p += 46 + nameLength + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
      if (name.split('/').pop() !== wanted) continue;
      if (packed === 0xffffffff || size === 0xffffffff || local === 0xffffffff) throw new LivekitError('zip64 arxiv qo‘llanmaydi');
      if (zip.readUInt32LE(local) !== 0x04034b50) throw corrupt('zip fayl sarlavhasi');
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      if (start + packed > zip.length) throw corrupt('zip fayl qisqa');
      const data = zip.subarray(start, start + packed);
      let out;
      if (method === 0) out = Buffer.from(data);
      else if (method === 8) out = inflateRawSync(data);
      else throw new LivekitError(`zip: siqish usuli ${method} qo‘llanmaydi`);
      if (out.length !== size) throw corrupt('hajm mos emas');
      return out;
    }
  } catch (err) {
    if (err instanceof LivekitError) throw err;
    throw corrupt(err instanceof Error ? err.message : String(err));
  }
  throw new LivekitError(`arxivda ${wanted} yo‘q`);
}

/** One regular file of an (already unzipped) tar archive, found by its name in any folder. */
export function untarEntry(tar, wanted) {
  let p = 0;
  let longName = null;
  while (p + 512 <= tar.length) {
    const header = tar.subarray(p, p + 512);
    if (header.every((b) => b === 0)) break;
    const field = (start, length) => {
      const raw = header.subarray(start, start + length);
      const nul = raw.indexOf(0);
      return raw.toString('utf8', 0, nul < 0 ? length : nul);
    };
    const size = Number.parseInt(field(124, 12).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw corrupt('tar sarlavhasi');
    const type = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
    const prefix = field(345, 155);
    const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    longName = null;
    const data = p + 512;
    const next = data + Math.ceil(size / 512) * 512;
    if (data + size > tar.length) throw corrupt('tar fayl qisqa');
    if (type === 'L') longName = tar.toString('utf8', data, data + size).replace(/\0[\s\S]*$/, '');
    else if (type === 'x') longName = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(tar.toString('utf8', data, data + size))?.[1] ?? null;
    else if ((type === '0' || type === '7') && name.split('/').pop() === wanted) return Buffer.from(tar.subarray(data, data + size));
    p = next;
  }
  throw new LivekitError(`arxivda ${wanted} yo‘q`);
}

/**
 * Which of LiveKit's console lines to show. LiveKit for Windows reports «CPU monitoring unsupported on current
 * platform» at error level, with a Go stack trace, at every start: harmless (it only turns off placing rooms by
 * load across several servers, which one computer does not do), but it reads like a failure. That message and its
 * stack are left out; every other line is shown.
 */
export function livekitLineFilter() {
  let inStack = false;
  return (line) => {
    if (/CPU monitoring unsupported on current platform/.test(line)) {
      inStack = true;
      return false;
    }
    if (inStack && (/^\t/.test(line) || /^[\w.\-/]+(\.[\w()*[\]]+)+$/.test(line))) return false;
    inStack = false;
    return true;
  };
}

/** A key and a secret for one start (the secret: 48 characters, as LiveKit asks for at least 32). */
export function newLivekitKeys() {
  return { key: `m28local${randomBytes(6).toString('hex')}`, secret: randomBytes(36).toString('base64url') };
}

/**
 * LiveKit's settings for this computer. `lanIp`: the Wi-Fi address phones reach this computer at (npm run
 * telefon / hammasi) — LiveKit then listens on every address and gives phones that one; without it only
 * this computer connects (127.0.0.1). The webhook tells the website who joined and left (signed).
 */
export function livekitConfig({ port, tcpPort, udpPort, lanIp = null, key, secret, webhookUrl = null }) {
  const q = (s) => JSON.stringify(String(s));
  const lines = [
    '# 28-MAKTAB — this computer’s live-video server (npm run dev). Written at every start with a new key.',
    `port: ${port}`,
    `bind_addresses: [${q(lanIp ? '0.0.0.0' : '127.0.0.1')}]`,
    'rtc:',
    `  tcp_port: ${tcpPort}`,
    `  udp_port: ${udpPort}`,
    '  use_external_ip: false',
    `  node_ip: ${q(lanIp ?? '127.0.0.1')}`,
    ...(lanIp ? [] : ['  enable_loopback_candidate: true']),
    'keys:',
    `  ${q(key)}: ${q(secret)}`,
    'room:',
    '  empty_timeout: 300',
    '  departure_timeout: 20',
    ...(webhookUrl ? ['webhook:', `  api_key: ${q(key)}`, '  urls:', `    - ${q(webhookUrl)}`] : []),
    'logging:',
    '  level: warn',
  ];
  return `${lines.join('\n')}\n`;
}

/** A short signed token for LiveKit's server API (HS256, the same format livekit-server-sdk makes). */
export function livekitApiToken(key, secret, video, ttlSeconds = 60, now = Date.now()) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const at = Math.floor(now / 1000);
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ iss: key, nbf: at - 5, exp: at + ttlSeconds, video })}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

/** True when the server at `apiUrl` answers a signed request (the room list) with this key and secret. */
export async function livekitApiWorks(apiUrl, key, secret, timeoutMs = 3000) {
  try {
    const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/twirp/livekit.RoomService/ListRooms`, {
      method: 'POST',
      headers: { authorization: `Bearer ${livekitApiToken(key, secret, { roomList: true })}`, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok;
  } catch {
    return false;
  }
}
