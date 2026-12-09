/**
 * Recording a live lesson or a parents' meeting on the host's device (docs/LIVE.md).
 *
 * What the host shows (the shared screen, or the camera; with a shared screen the camera goes into a
 * corner) is drawn onto a canvas, the voices (the host's microphone, and in a meeting the parents who
 * agreed to speak) are mixed, and MediaRecorder turns that into a video file in pieces of a few seconds.
 * Each piece is uploaded at once, in order (`PUT /api/recordings/:id/chunks/:seq`): a lost answer is
 * retried, the server acknowledges a piece it already has, and a closed tab loses at most the last
 * seconds. The server makes the file playable on every phone (ffmpeg) and keeps it for the school's
 * set number of days.
 */

const MIME_CANDIDATES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
/** One piece every 5 seconds (about 1–2 MB at the bitrates below). */
export const CHUNK_MS = 5000;
const FPS = 25;
const WIDTH = 1280;
const HEIGHT = 720;

/** The best format this browser records in (H.264 MP4 needs no conversion on the server), or null. */
export function pickRecordingMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

export function recordingSupported() {
  return (
    Boolean(pickRecordingMime()) &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype &&
    typeof (window.AudioContext ?? window.webkitAudioContext) === 'function'
  );
}

export class UploadError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** One piece to the server; the answer is the next piece it expects. */
async function putChunk(recordingId, seq, blob) {
  let res;
  try {
    res = await fetch(`/api/recordings/${recordingId}/chunks/${seq}`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json', 'x-m28-csrf': '1' },
      body: blob,
    });
  } catch {
    throw new UploadError(0, 'network', 'Internet uzildi — bo‘lak qayta yuboriladi');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new UploadError(res.status, e.code ?? 'error', e.message ?? `Xatolik (${res.status})`, e);
  }
  return data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Uploads pieces one after another, in order, retrying until the server has each of them. */
export class ChunkUploader {
  constructor(recordingId, startSeq = 0, onChange = () => {}) {
    this.id = recordingId;
    this.seq = startSeq;
    this.queue = [];
    this.bytes = 0;
    this.failures = 0;
    this.error = null;
    this.busy = false;
    this.onChange = onChange;
    this.waiters = [];
  }

  get pending() {
    return this.queue.length;
  }

  push(blob) {
    if (!blob || blob.size === 0 || this.error) return;
    this.queue.push(blob);
    this.onChange(this);
    void this.pump();
  }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    while (this.queue.length && !this.error) {
      try {
        const res = await putChunk(this.id, this.seq, this.queue[0]);
        this.queue.shift();
        this.seq = res.nextSeq;
        this.bytes = res.bytes;
        this.failures = 0;
      } catch (e) {
        // The server has not got what it expects first: nothing to resend from here (should never happen).
        const closed = e.code === 'recording_closed' || e.code === 'chunk_out_of_order' || e.status === 413 || e.status === 403 || e.status === 404 || e.status === 400;
        if (closed) {
          this.error = e;
          break;
        }
        this.failures++;
        this.onChange(this);
        await sleep(Math.min(30_000, 1000 * 2 ** Math.min(this.failures, 5)));
      }
      this.onChange(this);
    }
    this.busy = false;
    this.onChange(this);
    if (!this.queue.length || this.error) for (const w of this.waiters.splice(0)) w();
  }

  /** Resolves when every piece is on the server (or uploading gave up — see `error`). */
  drain() {
    if (!this.queue.length || this.error) return Promise.resolve();
    return new Promise((resolve) => {
      this.waiters.push(resolve);
      void this.pump();
    });
  }
}

/** Draws the main picture (and a small one in the corner) at a steady rate; mixes the voices. */
class Compositor {
  constructor({ getMain, getCorner, getAudio }) {
    this.getMain = getMain;
    this.getCorner = getCorner;
    this.getAudio = getAudio;
    this.canvas = document.createElement('canvas');
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.videos = new Map();
    const AC = window.AudioContext ?? window.webkitAudioContext;
    this.audio = new AC();
    this.dest = this.audio.createMediaStreamDestination();
    // A silent source keeps the audio track running even before anyone speaks.
    const silence = this.audio.createConstantSource?.();
    if (silence) {
      const g = this.audio.createGain();
      g.gain.value = 0;
      silence.connect(g).connect(this.dest);
      silence.start();
    }
    this.sources = new Map();
    this.stream = new MediaStream([...this.canvas.captureStream(FPS).getVideoTracks(), ...this.dest.stream.getAudioTracks()]);
    this.ticker = null;
    this.timer = null;
  }

  videoFor(track) {
    if (!track) return null;
    let v = this.videos.get(track.id);
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      v.srcObject = new MediaStream([track]);
      void v.play().catch(() => undefined);
      this.videos.set(track.id, v);
    }
    return v;
  }

  syncAudio() {
    const tracks = (this.getAudio() ?? []).filter((t) => t && t.readyState === 'live');
    const ids = new Set(tracks.map((t) => t.id));
    for (const [id, node] of this.sources) {
      if (!ids.has(id)) {
        node.disconnect();
        this.sources.delete(id);
      }
    }
    for (const t of tracks) {
      if (this.sources.has(t.id)) continue;
      const node = this.audio.createMediaStreamSource(new MediaStream([t]));
      node.connect(this.dest);
      this.sources.set(t.id, node);
    }
  }

  draw() {
    const { ctx } = this;
    ctx.fillStyle = '#06152e';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const main = this.videoFor(this.getMain());
    const fit = (v, x, y, w, h) => {
      if (!v || v.readyState < 2 || !v.videoWidth) return false;
      const s = Math.min(w / v.videoWidth, h / v.videoHeight);
      const dw = v.videoWidth * s;
      const dh = v.videoHeight * s;
      ctx.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      return true;
    };
    fit(main, 0, 0, WIDTH, HEIGHT);
    const cornerTrack = this.getCorner?.();
    if (cornerTrack) {
      const c = this.videoFor(cornerTrack);
      const w = 320;
      const h = 180;
      ctx.fillStyle = '#000';
      ctx.fillRect(WIDTH - w - 20, HEIGHT - h - 20, w, h);
      fit(c, WIDTH - w - 20, HEIGHT - h - 20, w, h);
    }
    // Forget pictures no longer shown.
    const live = new Set([this.getMain()?.id, cornerTrack?.id].filter(Boolean));
    for (const [id, v] of this.videos) {
      if (!live.has(id)) {
        v.srcObject = null;
        this.videos.delete(id);
      }
    }
  }

  start() {
    void this.audio.resume?.();
    const tick = () => {
      try {
        this.draw();
        this.syncAudio();
      } catch {
        /* a track ended mid-frame: the next frame redraws */
      }
    };
    try {
      this.ticker = new Worker(new URL('./tick.worker.js', import.meta.url), { type: 'module' });
      this.ticker.onmessage = tick;
      this.ticker.postMessage({ fps: FPS });
    } catch {
      this.timer = setInterval(tick, Math.round(1000 / FPS));
    }
    tick();
  }

  stop() {
    this.ticker?.postMessage({ fps: 0 });
    this.ticker?.terminate();
    clearInterval(this.timer);
    for (const t of this.stream.getTracks()) t.stop();
    for (const node of this.sources.values()) node.disconnect();
    this.sources.clear();
    for (const v of this.videos.values()) v.srcObject = null;
    this.videos.clear();
    void this.audio.close?.().catch(() => undefined);
  }
}

/**
 * Starts a recording on the server, records and uploads it. `startUrl` — POST that opens the recording
 * (it checks that this person hosts and may record); the sources are functions read on every frame.
 */
export class LiveRecorder {
  constructor({ startUrl, getMain, getCorner, getAudio, onChange = () => {}, videoBitsPerSecond = 2_500_000, audioBitsPerSecond = 128_000 }) {
    this.startUrl = startUrl;
    this.sources = { getMain, getCorner, getAudio };
    this.onChange = onChange;
    this.bitrates = { videoBitsPerSecond, audioBitsPerSecond };
    this.state = 'idle';
    this.startedAt = 0;
    this.recordingId = null;
    this.uploader = null;
    this.error = null;
  }

  get pending() {
    return this.uploader?.pending ?? 0;
  }

  get uploadedBytes() {
    return this.uploader?.bytes ?? 0;
  }

  get elapsedSec() {
    return this.startedAt ? Math.round((Date.now() - this.startedAt) / 1000) : 0;
  }

  async start() {
    const mime = pickRecordingMime();
    if (!mime) throw new Error('Bu brauzer yozib olishni qo‘llamaydi. Kompyuterda Chrome, Edge yoki Firefox’dan foydalaning.');
    const res = await fetch(this.startUrl, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-m28-csrf': '1' },
      body: JSON.stringify({ mime }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new UploadError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? `Xatolik (${res.status})`);
    this.recordingId = data.id;
    this.uploader = new ChunkUploader(data.id, data.nextSeq ?? 0, () => this.onChange(this));
    this.compositor = new Compositor(this.sources);
    this.compositor.start();
    this.media = new MediaRecorder(this.compositor.stream, { mimeType: mime, ...this.bitrates });
    this.media.ondataavailable = (e) => {
      this.uploader.push(e.data);
      if (this.uploader.error && this.state === 'recording') {
        this.error = this.uploader.error;
        void this.stop();
      }
    };
    this.stopped = new Promise((resolve) => {
      this.media.onstop = () => resolve();
    });
    this.media.onerror = (e) => {
      this.error = e?.error ?? new Error('Yozib olishda xatolik');
      void this.stop();
    };
    this.media.start(CHUNK_MS);
    this.startedAt = Date.now();
    this.state = 'recording';
    this.onChange(this);
    return data;
  }

  /** Stops recording and waits until every piece is uploaded; then the host saves or discards it. */
  async stop() {
    if (this.state !== 'recording') return this.result();
    this.state = 'uploading';
    this.onChange(this);
    try {
      if (this.media.state !== 'inactive') this.media.stop();
      await this.stopped;
    } catch {
      /* already stopped */
    }
    this.compositor?.stop();
    await this.uploader.drain();
    if (this.uploader.error) this.error = this.uploader.error;
    this.state = 'stopped';
    this.durationSec = this.elapsedSec;
    this.onChange(this);
    return this.result();
  }

  result() {
    return { id: this.recordingId, durationSec: this.durationSec ?? this.elapsedSec, bytes: this.uploadedBytes, error: this.error };
  }

  /** Save (made playable on the server) or discard what was recorded. */
  async finish(keep) {
    const res = await fetch(`/api/recordings/${this.recordingId}/finish`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-m28-csrf': '1' },
      // The size it was recorded in (the canvas): shown as the quality where the server cannot probe the file.
      body: JSON.stringify({ keep, durationSec: this.durationSec ?? this.elapsedSec, width: WIDTH, height: HEIGHT }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new UploadError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? `Xatolik (${res.status})`);
    this.state = 'done';
    this.onChange(this);
    return data;
  }
}
