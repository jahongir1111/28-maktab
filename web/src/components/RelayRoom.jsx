import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Circle, LogOut, Mic, MicOff, Pause, PhoneOff, Play, Square, SwitchCamera, Volume2 } from 'lucide-react';
import { api } from '../lib/api';
import { mediaProblem } from '../lib/live-media';
import { LiveRecorder, recordingSupported } from '../lib/recorder';
import { Button, errorText } from './ui';

/**
 * Live video through the website itself — used when no LiveKit server is set up (docs/LIVE.md,
 * packages/core/src/services/live-relay.ts). The host's phone or computer records its own camera and
 * microphone in ~2-second self-contained pieces and uploads them; everyone else downloads the pieces in
 * order and plays them back to back. Works on any network that opens the site; a few seconds' delay;
 * one-way (the host is seen and heard).
 *
 * Cameras: on a phone the front camera first, «Almashtirish» turns to the back one and back; on a laptop or
 * a computer its own (or the connected) webcam, «Almashtirish» goes through the cameras when there are more.
 * «Pauza» shows everyone a still card and stops the sound until «Davom ettirish». Where the lesson (or the
 * announced meeting) may be recorded, the recording starts by itself with the stream and is saved when it
 * ends — one continuous file through the usual recordings (lib/recorder.js), separate from the live pieces.
 */

const PIECE_MS = 2000;
const PRESENCE_MS = 20_000;
/** This page's stream: a reload or another device starts a new one, and the server drops the old one's late pieces. */
const newStreamId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join('');
/** A phone or a tablet: «Almashtirish» means front ↔ back. */
const TOUCH = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
/** What the host records, best first: H.264 in MP4 plays on every phone (iPhones too); WebM where MP4 is not recorded. */
const MIMES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The host's format as MediaSource wants it: codecs in quotes, and named when the recorder did not say
 * (Safari records H.264 + AAC in MP4).
 */
export function playerMime(mime) {
  const m = /codecs="?([^";]+)"?/i.exec(mime);
  const base = mime.split(';')[0].trim();
  if (m) return `${base}; codecs="${m[1].replace(/\s+/g, '')}"`;
  return base === 'video/mp4' ? 'video/mp4; codecs="avc1.42E01E,mp4a.40.2"' : base;
}

export function relayRecordMime() {
  if (typeof window === 'undefined' || !window.MediaRecorder?.isTypeSupported) return null;
  return MIMES.find((m) => window.MediaRecorder.isTypeSupported(m)) ?? null;
}

export default function RelayRoom({ title, subtitle, join, presence, onLeave, onEnd, kind, relayBase, recordUrl, recordNotice }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let off = false;
    join()
      .then((r) => !off && setInfo(r))
      .catch((e) => !off && setError(errorText(e)));
    return () => {
      off = true;
    };
  }, [join]);

  // Who watched and how long (the same heartbeat as the LiveKit room).
  useEffect(() => {
    if (!info) return undefined;
    const t = setInterval(() => void presence?.().catch(() => undefined), PRESENCE_MS);
    return () => clearInterval(t);
  }, [info, presence]);

  const isHost = info?.role === 'host';
  return (
    <section className="live-room" aria-label={`Jonli efir: ${title}`}>
      <header className="live-head">
        <span className="badge badge-red">
          <span className="live-dot" aria-hidden /> Jonli
        </span>
        <div className="live-title">
          <strong>{title}</strong>
          {subtitle && <span className="tiny muted">{subtitle}</span>}
        </div>
        <span className="live-count" title="Video sayt orqali keladi: bir necha soniya kechikadi">
          Sayt orqali · 3–5 s
        </span>
      </header>
      {error ? (
        <div className="live-stage">
          <div className="live-wait">
            <p>{error}</p>
            <button type="button" className="btn" onClick={onLeave}>
              Yopish
            </button>
          </div>
        </div>
      ) : !info ? (
        <div className="live-stage">
          <div className="live-wait">
            <p>Jonli efir ochilmoqda…</p>
          </div>
        </div>
      ) : isHost ? (
        <RelayHost relayBase={relayBase} onLeave={onLeave} onEnd={onEnd} kind={kind} recordUrl={recordUrl} />
      ) : (
        <RelayViewer relayBase={relayBase} onLeave={onLeave} kind={kind} recordNotice={recordNotice} />
      )}
    </section>
  );
}

// ======================================================================== the host: camera → pieces

async function openCamera(facing, deviceId) {
  const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } };
  if (deviceId) video.deviceId = { exact: deviceId };
  else video.facingMode = facing;
  const s = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  return s.getVideoTracks()[0];
}

/** The picture while the camera is off (or the stream is paused): dark, with a word. */
function darkTrack(text = 'Kamera o‘chiq') {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 360;
  const ctx = c.getContext('2d');
  const paint = () => {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#9fb0cc';
    ctx.font = '28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, c.width / 2, c.height / 2);
  };
  paint();
  const track = c.captureStream(5).getVideoTracks()[0];
  const t = setInterval(paint, 400);
  track.addEventListener('ended', () => clearInterval(t));
  return track;
}

function RelayHost({ relayBase, onLeave, onEnd, kind, recordUrl }) {
  const preview = useRef(null);
  const video = useRef(null); // the camera's (or the dark) video track
  const audio = useRef(null);
  const camOnRef = useRef(true);
  const pausedRef = useRef(false);
  const recRef = useRef(null);
  const [paused, setPaused] = useState(false);
  const [recView, setRecView] = useState(null);
  const seq = useRef(0);
  const recorder = useRef(null);
  const stopped = useRef(false);
  /** A camera change in progress: the two-second rotation waits for it. */
  const swapping = useRef(false);
  const [mime] = useState(relayRecordMime);
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [facing, setFacing] = useState('user');
  const [cams, setCams] = useState([]);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const [sent, setSent] = useState(0);
  const [issue, setIssue] = useState(null);
  /** The same lesson went on air from another tab or device: this page stops sending. */
  const [replaced, setReplaced] = useState(false);
  const [sid] = useState(newStreamId);

  const showPreview = useCallback(() => {
    const el = preview.current;
    if (el && video.current) el.srcObject = new MediaStream([video.current]);
  }, []);

  const upload = useCallback(
    async (n, blob, flags) => {
      const q = `mime=${encodeURIComponent(blob.type)}&cam=${flags.cam ? 1 : 0}&paused=${flags.paused ? 1 : 0}&rec=${flags.rec ? 1 : 0}&sid=${sid}`;
      for (let attempt = 0; attempt < 3 && !stopped.current; attempt++) {
        try {
          const r = await fetch(`${relayBase}/${n}?${q}`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/octet-stream', 'x-m28-csrf': '1' },
            body: blob,
          });
          if (r.ok) {
            setSent((x) => x + 1);
            setIssue(null);
            return;
          }
          if (r.status === 409 || r.status === 403 || r.status === 404) {
            const body = await r.json().catch(() => null);
            if (body?.error?.code === 'relay_replaced') {
              // Another tab or device took over: stop sending (the recording, if any, is saved).
              stopped.current = true;
              if (recorder.current?.state === 'recording') recorder.current.stop();
              setReplaced(true);
              return;
            }
            setIssue(body?.error?.message ?? 'Efir tugagan');
            return;
          }
        } catch {
          // the network: try again
        }
        await sleep(600 * (attempt + 1));
      }
      if (!stopped.current) setIssue('Video yuborilmayapti — internet aloqasini tekshiring');
    },
    [relayBase, sid],
  );

  const startPiece = useCallback(() => {
    const tracks = [video.current, audio.current].filter(Boolean);
    const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: 800_000, audioBitsPerSecond: 64_000 });
    const parts = [];
    const n = seq.current++;
    // What the viewers are told with this piece: camera off, paused, being recorded.
    const flags = { cam: camOnRef.current, paused: pausedRef.current, rec: recRef.current?.state === 'recording' };
    rec.ondataavailable = (e) => {
      if (e.data?.size) parts.push(e.data);
    };
    rec.onstop = () => {
      if (parts.length && !stopped.current) void upload(n, new Blob(parts, { type: rec.mimeType || mime }), flags);
    };
    rec.start();
    return rec;
  }, [mime, upload]);

  // Camera and microphone, then a new piece every two seconds (each one starts with a key frame).
  useEffect(() => {
    if (!mime) return undefined;
    let timer = null;
    let wake = null;
    stopped.current = false;
    (async () => {
      try {
        video.current = await openCamera('user');
        try {
          audio.current = (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })).getAudioTracks()[0];
        } catch (e) {
          setProblem(mediaProblem(e, 'mikrofon'));
        }
        showPreview();
        navigator.mediaDevices
          .enumerateDevices()
          .then((d) => setCams(d.filter((x) => x.kind === 'videoinput')))
          .catch(() => undefined);
        wake = await navigator.wakeLock?.request?.('screen').catch(() => null);
        if (stopped.current) return;
        recorder.current = startPiece();
        timer = setInterval(() => {
          if (stopped.current) return clearInterval(timer);
          if (swapping.current) return;
          const prev = recorder.current;
          recorder.current = startPiece();
          if (prev?.state === 'recording') prev.stop();
        }, PIECE_MS);
      } catch (e) {
        setProblem(mediaProblem(e, 'kamera'));
      }
    })();
    return () => {
      stopped.current = true;
      if (timer) clearInterval(timer);
      if (recorder.current?.state === 'recording') recorder.current.stop();
      video.current?.stop();
      audio.current?.stop();
      void wake?.release?.().catch(() => undefined);
    };
  }, [mime, startPiece, showPreview]);

  const act = async (what, fn) => {
    setBusy(what);
    try {
      await fn();
      setProblem(null);
    } catch (e) {
      setProblem(mediaProblem(e, 'kamera'));
    } finally {
      setBusy(null);
    }
  };

  /**
   * Changes the picture (another camera, camera off, «Pauza»): the piece being recorded ends here — its picture
   * and sound together, so the viewers' video has no hole — the old camera is closed (phones open one at a
   * time), the new picture is opened and the next piece starts with it. If the new camera cannot be opened, a
   * dark picture goes on air and the reason is shown.
   */
  const swapVideo = async (open) => {
    swapping.current = true;
    try {
      const prev = recorder.current;
      recorder.current = null;
      if (prev?.state === 'recording') prev.stop();
      video.current?.stop();
      try {
        video.current = await open();
      } catch (e) {
        video.current = darkTrack();
        camOnRef.current = false;
        setCamOn(false);
        throw e;
      } finally {
        showPreview();
        if (!stopped.current) recorder.current = startPiece();
      }
    } finally {
      swapping.current = false;
    }
  };

  const toggleCam = () =>
    act('cam', async () => {
      if (pausedRef.current) return;
      if (camOnRef.current) {
        camOnRef.current = false;
        setCamOn(false);
        await swapVideo(async () => darkTrack());
      } else {
        await swapVideo(() => openCamera(facing));
        camOnRef.current = true;
        setCamOn(true);
      }
    });

  const toggleMic = () => {
    if (!audio.current || pausedRef.current) return;
    audio.current.enabled = !audio.current.enabled;
    setMicOn(audio.current.enabled);
  };

  // «Pauza»: a still card instead of the camera and no sound, until «Davom ettirish» (the camera reopens).
  const togglePause = () =>
    act('pause', async () => {
      if (!pausedRef.current) {
        pausedRef.current = true;
        setPaused(true);
        if (audio.current) audio.current.enabled = false;
        await swapVideo(async () => darkTrack('Tanaffus — efir tez orada davom etadi'));
      } else {
        pausedRef.current = false;
        setPaused(false);
        if (audio.current) audio.current.enabled = micOn;
        await swapVideo(async () => (camOnRef.current ? openCamera(facing) : darkTrack()));
      }
    });

  // ---- the recording: one continuous file of what the viewers see and hear (lib/recorder.js)
  const canRecord = Boolean(recordUrl) && recordingSupported();
  const startRec = useCallback(async () => {
    if (recRef.current) return;
    const r = new LiveRecorder({
      startUrl: recordUrl,
      getMain: () => video.current,
      getAudio: () => (audio.current ? [audio.current] : []),
      onChange: (x) => setRecView({ state: x.state, elapsed: x.elapsedSec, pending: x.pending, error: x.error }),
      // A phone sends the live pieces at the same time: a lighter file (about 0.6 GB an hour) keeps both going.
      videoBitsPerSecond: 1_200_000,
      audioBitsPerSecond: 96_000,
    });
    recRef.current = r;
    try {
      await r.start();
    } catch (e) {
      recRef.current = null;
      setRecView({ state: 'failed' });
      setIssue(`Yozib olish boshlanmadi: ${e?.message ?? e}`);
    }
  }, [recordUrl]);
  /** Stops and saves (the server makes it playable); the next press starts a new recording. */
  const saveRec = useCallback(async () => {
    const r = recRef.current;
    if (!r) return;
    recRef.current = null;
    try {
      if (r.state === 'recording') await r.stop();
      if (r.recordingId) await r.finish(true);
      setRecView({ state: 'saved' });
    } catch (e) {
      setIssue(`Yozuv saqlanmadi: ${e?.message ?? e}`);
      setRecView({ state: 'failed' });
    }
  }, []);
  const toggleRec = async () => {
    if (recView?.state === 'recording') return saveRec();
    setRecView(null);
    return startRec();
  };
  // The recording starts by itself once the stream reaches the server.
  useEffect(() => {
    // A few pieces in (about 8 s): by then a page this one took over from has saved its own recording.
    if (sent >= 4 && canRecord && !replaced && !recRef.current && recView === null) void startRec();
  }, [sent, canRecord, replaced, recView, startRec]);
  // Another tab or device took over: this page's recording is saved (the new page records on its own) and the camera freed.
  useEffect(() => {
    if (!replaced) return;
    void saveRec().finally(() => {
      video.current?.stop();
      audio.current?.stop();
    });
  }, [replaced, saveRec]);
  // A clock for the badge.
  useEffect(() => {
    if (recView?.state !== 'recording') return undefined;
    const t = setInterval(() => {
      const r = recRef.current;
      if (r) setRecView((v) => ({ ...(v ?? {}), state: r.state, elapsed: r.elapsedSec, pending: r.pending }));
    }, 1000);
    return () => clearInterval(t);
  }, [recView?.state]);
  // Closing the page mid-recording would lose its end: the browser asks first.
  useEffect(() => {
    const guard = (e) => {
      if (recRef.current?.state === 'recording' || recRef.current?.pending > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);

  // A phone: front ↔ back. A computer: the next camera. The old camera is closed first (phones open one at a time).
  const switchCamera = () =>
    act('switch', async () => {
      if (!camOnRef.current || pausedRef.current) return;
      if (TOUCH || cams.length < 2) {
        const next = facing === 'user' ? 'environment' : 'user';
        await swapVideo(() => openCamera(next));
        setFacing(next);
      } else {
        const current = video.current?.getSettings?.().deviceId;
        const i = cams.findIndex((c) => c.deviceId === current);
        await swapVideo(() => openCamera(null, cams[(i + 1) % cams.length].deviceId));
      }
    });

  /** Leaving without ending: the stream stops for everyone until the host comes back; the recording is saved. */
  const leave = async () => {
    if (recRef.current?.state === 'recording' && !window.confirm('Yozuv davom etmoqda. Chiqsangiz, yozuv shu joyigacha saqlanadi. Chiqasizmi?')) return;
    stopped.current = true;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    setBusy('end');
    try {
      await saveRec();
    } finally {
      setBusy(null);
      onLeave();
    }
  };

  const end = async () => {
    if (!window.confirm(kind === 'meeting' ? 'Majlisni hamma uchun tugatasizmi?' : 'Efirni hamma uchun tugatasizmi?')) return;
    stopped.current = true;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    setBusy('end');
    try {
      // The recording first: the rest of it is uploaded and it is saved (made playable on the server).
      await saveRec();
      await onEnd?.();
    } finally {
      setBusy(null);
      onLeave();
    }
  };

  if (!mime)
    return (
      <div className="live-stage">
        <div className="live-wait">
          <p>Bu brauzer kamerani yozib uzata olmaydi. Chrome, Edge yoki Safari’ning yangi versiyasida oching.</p>
          <button type="button" className="btn" onClick={onLeave}>
            Yopish
          </button>
        </div>
      </div>
    );

  const mirror = camOn && !paused && facing === 'user';
  const who = kind === 'meeting' ? 'ota-onalar' : kind === 'broadcast' ? 'tomoshabinlar' : 'o‘quvchilar';
  const mmss = (sec) => `${String(Math.floor((sec ?? 0) / 60)).padStart(2, '0')}:${String((sec ?? 0) % 60).padStart(2, '0')}`;
  return (
    <>
      <div className="live-stage">
        <video ref={preview} className="live-video" data-mirror={mirror || undefined} muted playsInline autoPlay aria-label="Kamerangiz (efirda)" />
        {paused ? (
          <div className="live-wait">
            <p>Tanaffus — {who} «Efir tez orada davom etadi» yozuvini ko‘radi, ovoz o‘chiq.</p>
          </div>
        ) : (
          !camOn && (
            <div className="live-wait">
              <p>Kamera o‘chiq — {who} ovozingizni eshitadi.</p>
            </div>
          )
        )}
        {recView?.state === 'recording' && (
          <span className="live-rec" role="status">
            <span className="live-dot" aria-hidden /> Yozilmoqda {mmss(recView.elapsed)}
          </span>
        )}
      </div>
      {(replaced || problem || issue) && (
        <div className="live-issue" role="alert">
          {replaced ? 'Efir boshqa oynada yoki qurilmada davom etmoqda — bu oyna endi video yubormaydi. Uni yopishingiz mumkin.' : problem || issue}
        </div>
      )}
      <p className="tiny muted" style={{ margin: '6px 12px' }} role="status" aria-live="polite">
        {sent ? `Efirda: ${who} sizni bir necha soniya kechikish bilan ko‘radi.` : 'Efir boshlanmoqda…'}
        {recView?.state === 'uploading' && ' Yozuv yuklanmoqda…'}
        {recView?.state === 'saved' && ' Yozuv saqlandi — tayyor bo‘lgach sahifada chiqadi.'}
      </p>
      <div className="live-controls" role="toolbar" aria-label="Efir boshqaruvi">
        <button
          type="button"
          className="live-btn"
          data-off={!micOn || undefined}
          aria-pressed={micOn}
          disabled={paused}
          onClick={toggleMic}
          aria-label={micOn ? 'Mikrofonni o‘chirish' : 'Mikrofonni yoqish'}
        >
          {micOn ? <Mic size={18} aria-hidden /> : <MicOff size={18} aria-hidden />}
          <span>Mikrofon</span>
        </button>
        <button
          type="button"
          className="live-btn"
          data-off={!camOn || undefined}
          aria-pressed={camOn}
          disabled={busy === 'cam' || paused}
          onClick={toggleCam}
          aria-label={camOn ? 'Kamerani o‘chirish' : 'Kamerani yoqish'}
        >
          {camOn ? <Camera size={18} aria-hidden /> : <CameraOff size={18} aria-hidden />}
          <span>Kamera</span>
        </button>
        {camOn && !paused && (TOUCH || cams.length > 1) && (
          <button
            type="button"
            className="live-btn"
            disabled={busy === 'switch'}
            onClick={switchCamera}
            aria-label={TOUCH ? (facing === 'user' ? 'Orqa kameraga o‘tish' : 'Old kameraga o‘tish') : 'Boshqa kameraga o‘tish'}
          >
            <SwitchCamera size={18} aria-hidden />
            <span>Almashtirish</span>
          </button>
        )}
        <button
          type="button"
          className="live-btn"
          data-on={paused || undefined}
          aria-pressed={paused}
          disabled={busy === 'pause'}
          onClick={togglePause}
          aria-label={paused ? 'Efirni davom ettirish' : 'Efirni vaqtincha to‘xtatish'}
        >
          {paused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
          <span>{paused ? 'Davom ettirish' : 'Pauza'}</span>
        </button>
        {canRecord && (
          <button
            type="button"
            className="live-btn live-btn-rec"
            data-on={recView?.state === 'recording' || undefined}
            disabled={busy === 'rec' || recView?.state === 'uploading' || !sent}
            onClick={() => void act('rec', toggleRec)}
            aria-label={recView?.state === 'recording' ? 'Yozib olishni to‘xtatish va saqlash' : 'Yozib olish'}
          >
            {recView?.state === 'recording' ? <Square size={16} aria-hidden /> : <Circle size={16} aria-hidden />}
            <span>{recView?.state === 'recording' ? 'Yozuvni to‘xtatish' : 'Yozib olish'}</span>
          </button>
        )}
        <span className="live-spacer" />
        <button type="button" className="live-btn live-btn-leave" onClick={() => void leave()} disabled={busy === 'end'}>
          <PhoneOff size={18} aria-hidden />
          <span>Chiqish</span>
        </button>
        {onEnd && (
          <Button variant="danger" size="sm" loading={busy === 'end'} onClick={() => void end()}>
            {kind === 'meeting' ? 'Majlisni tugatish' : 'Efirni tugatish'}
          </Button>
        )}
      </div>
    </>
  );
}

// ======================================================================== viewers: pieces → one video

/**
 * Plays the host's pieces back to back. Each piece is asked for about when it is due (the server says how
 * old the newest one is), so nothing waits on the server for long; a viewer who fell behind, or a stream
 * that started again (the host reopened the page or moved to another device), jumps to the newest piece.
 * MediaSource (ManagedMediaSource on iPhones) joins the pieces into one smooth video; where it cannot take
 * the host's format, each piece plays as its own short video.
 */
function RelayViewer({ relayBase, onLeave, kind, recordNotice }) {
  const el = useRef(null);
  const [phase, setPhase] = useState('wait'); // wait · play · ended · unsupported · denied
  const [denied, setDenied] = useState(null);
  const [muted, setMuted] = useState(true);
  const [flags, setFlags] = useState({ stale: false, camOff: false, paused: false, rec: false });

  useEffect(() => {
    let stop = false;
    let objectUrl = null;
    let keep = 30;
    let playing = null; // the format being played
    let stream = null; // the host's stream being played (a new one: the player starts again)
    let viaMse = false;
    const v = el.current;
    const ended = () => Object.assign(new Error('ended'), { ended: true });
    const restart = () => Object.assign(new Error('restart'), { restart: true });

    /** The room's state; a dropped connection is waited out, «no right» stops the viewer. */
    const readState = async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          const s = await api.get(`${relayBase}/state`);
          if (s.keep) keep = s.keep;
          setFlags((f) => (s.state ? { stale: Boolean(s.stale), camOff: !s.state.cam, paused: Boolean(s.state.paused), rec: Boolean(s.state.rec) } : { ...f, stale: Boolean(s.stale) }));
          return s;
        } catch (e) {
          if (e?.status === 401 || e?.status === 403 || e?.status === 404) throw Object.assign(new Error(e.message), { denied: e.message });
          if (stop) throw ended();
          await sleep(Math.min(5000, 800 * (attempt + 1)));
        }
      }
    };
    const fetchPiece = async (n) => {
      try {
        const r = await fetch(`${relayBase}/${n}`, { credentials: 'same-origin', cache: 'no-store' });
        if (r.status === 409) throw ended();
        const latest = Number(r.headers.get('x-relay-latest') ?? -1);
        const age = Number(r.headers.get('x-relay-age') ?? 99_999);
        const sid = r.headers.get('x-relay-sid');
        if (r.status === 200) return { bytes: new Uint8Array(await r.arrayBuffer()), latest, age, sid, at: performance.now() };
        return { bytes: null, latest: r.status === 204 ? latest : -1 };
      } catch (e) {
        if (e?.ended) throw e;
        return { bytes: null, latest: -1 }; // the network: try again
      }
    };
    /** Fallen out of the kept pieces, or the stream started again from 0: the newest but one. */
    const place = (n, latest) => (latest >= 0 && (n > latest + 2 || n <= latest - keep + 1) ? Math.max(0, latest - 1) : n);

    /** Reads the pieces from `start` on and hands each to `play`, until the stream ends or changes format. */
    const run = async (start, play) => {
      let n = start;
      let misses = 0;
      while (!stop) {
        const p = await fetchPiece(n);
        if (!p.bytes) {
          const to = place(n, p.latest);
          if (to !== n) {
            n = to;
            continue;
          }
          misses++;
          if (misses % 5 === 0) {
            const s = await readState();
            if (!s.onAir) throw ended();
            if (s.state && s.state.mime !== playing) throw restart();
            n = place(n, s.state?.seq ?? -1);
          }
          await sleep(misses < 5 ? 250 : 600);
          continue;
        }
        misses = 0;
        // The host started a new stream (reopened the page, another device): a fresh player for it.
        if (p.sid && stream && p.sid !== stream) throw restart();
        if (p.sid) stream = p.sid;
        await play(p.bytes);
        n++;
        if (n % 3 === 0) {
          const s = await readState();
          if (!s.onAir) throw ended();
          if (s.state && s.state.mime !== playing) throw restart();
        }
        // The next piece reaches the server about PIECE_MS after this one did.
        if (p.age < PIECE_MS) await sleep(Math.max(0, PIECE_MS - p.age - (performance.now() - p.at) - 150));
      }
    };

    const keepLive = () => {
      if (!v.buffered.length) return;
      const end = v.buffered.end(v.buffered.length - 1);
      if (end - v.currentTime > 6) v.currentTime = Math.max(0, end - 1.5);
      if (v.paused) v.play().catch(() => undefined);
    };

    const viaMediaSource = async (MS, mime, start) => {
      viaMse = true;
      const ms = new MS();
      if (window.ManagedMediaSource && MS === window.ManagedMediaSource) v.disableRemotePlayback = true;
      objectUrl = URL.createObjectURL(ms);
      v.src = objectUrl;
      await new Promise((r) => ms.addEventListener('sourceopen', r, { once: true }));
      const sb = ms.addSourceBuffer(mime);
      sb.mode = 'sequence';
      const append = (bytes) =>
        new Promise((resolve, reject) => {
          const done = () => {
            sb.removeEventListener('updateend', done);
            sb.removeEventListener('error', fail);
            resolve();
          };
          const fail = () => {
            sb.removeEventListener('updateend', done);
            sb.removeEventListener('error', fail);
            reject(Object.assign(new Error('append'), { append: true }));
          };
          sb.addEventListener('updateend', done);
          sb.addEventListener('error', fail);
          sb.appendBuffer(bytes);
        });
      const trim = () =>
        new Promise((resolve) => {
          if (sb.updating || !sb.buffered.length || v.currentTime - sb.buffered.start(0) < 20) return resolve();
          sb.addEventListener('updateend', () => resolve(), { once: true });
          sb.remove(sb.buffered.start(0), v.currentTime - 10);
        });
      await run(start, async (bytes) => {
        try {
          await append(bytes);
        } catch (e) {
          if (e?.name !== 'QuotaExceededError') throw e.append ? e : Object.assign(e, { append: true });
          await trim();
          return;
        }
        await trim();
        setPhase('play');
        keepLive();
      });
    };

    // No MediaSource for this format (an older phone): each piece as its own little video, one after another.
    const oneByOne = (start) => {
      viaMse = false;
      return run(start, async (bytes) => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: playing.split(';')[0] }));
        v.src = objectUrl;
        setPhase('play');
        await v.play().catch(() => undefined);
        await new Promise((r) => {
          v.onended = r;
          setTimeout(r, PIECE_MS + 1500);
        });
      });
    };

    // A stuck picture (a hole between pieces, a frame the decoder did not move past): when the clock has not
    // moved for 1.5 s although more video is buffered, jump to the next piece of video.
    let lastT = -1;
    let stuckSince = performance.now();
    const watchdog = setInterval(() => {
      if (!viaMse || v.paused || !v.buffered.length) return;
      const t = v.currentTime;
      if (Math.abs(t - lastT) > 0.05) {
        lastT = t;
        stuckSince = performance.now();
        return;
      }
      if (performance.now() - stuckSince < 1500) return;
      stuckSince = performance.now();
      for (let k = 0; k < v.buffered.length; k++) {
        if (v.buffered.start(k) > t + 0.01) {
          v.currentTime = v.buffered.start(k) + 0.05;
          return;
        }
      }
      const end = v.buffered.end(v.buffered.length - 1);
      if (end - t > 1) v.currentTime = Math.min(end - 0.5, t + 0.5);
    }, 500);

    const reset = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null;
      v.removeAttribute('src');
      v.load();
    };

    (async () => {
      let mseFailed = 0;
      try {
        while (!stop) {
          let s = await readState();
          while (!stop && s.onAir && !s.state) {
            await sleep(1500);
            s = await readState();
          }
          if (!s.onAir) return setPhase('ended');
          if (stop) return;
          playing = s.state.mime;
          stream = s.state.sid ?? null;
          const start = Math.max(0, s.state.seq - 1);
          const mime = playerMime(playing);
          const MS = window.ManagedMediaSource || window.MediaSource;
          try {
            if (mseFailed < 2 && MS?.isTypeSupported?.(mime)) await viaMediaSource(MS, mime, start);
            else if (v.canPlayType(playing.split(';')[0])) await oneByOne(start);
            else return setPhase('unsupported');
          } catch (e) {
            if (e?.ended || e?.denied) throw e;
            // The host changed device or format (restart), or this browser's MediaSource refused the pieces
            // (some phones; after two tries each piece plays on its own): start again from the newest piece.
            if (e?.append) mseFailed++;
            reset();
            await sleep(300);
          }
        }
      } catch (e) {
        if (stop) return;
        if (e?.denied) {
          setDenied(e.denied);
          setPhase('denied');
        } else setPhase(e?.ended ? 'ended' : 'unsupported');
      }
    })();
    return () => {
      stop = true;
      clearInterval(watchdog);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [relayBase]);

  const unmute = () => {
    const v = el.current;
    v.muted = false;
    setMuted(false);
    v.play().catch(() => undefined);
  };

  const host = kind === 'lesson' ? 'Ustoz' : 'Efir o‘tkazuvchi';
  return (
    <>
      <div className="live-stage">
        <video ref={el} className="live-video" muted={muted} playsInline autoPlay aria-label={kind === 'meeting' ? 'Majlis videosi' : kind === 'broadcast' ? 'Efir videosi' : 'Ustoz kamerasi'} />
        {phase !== 'play' && (
          <div className="live-wait">
            <p>
              {phase === 'ended'
                ? 'Efir tugadi.'
                : phase === 'denied'
                  ? denied
                  : phase === 'unsupported'
                    ? 'Bu brauzer efirni ko‘rsata olmayapti. Chrome yoki Safari’ning yangi versiyasida oching.'
                    : `Efir boshlanmoqda — ${host.toLowerCase()} kamerasi ulanmoqda…`}
            </p>
            {phase !== 'wait' && (
              <button type="button" className="btn" onClick={onLeave}>
                Yopish
              </button>
            )}
          </div>
        )}
        {phase === 'play' && flags.rec && (
          <span className="live-rec" role="status">
            <span className="live-dot" aria-hidden /> Yozib olinmoqda
          </span>
        )}
        {phase === 'play' && muted && (
          <button type="button" className="live-unmute" onClick={unmute}>
            <Volume2 size={18} aria-hidden /> Ovozni yoqish
          </button>
        )}
      </div>
      {phase === 'play' && (flags.stale || flags.camOff || flags.paused) && (
        <div className="live-issue" role="status">
          {flags.stale ? `${host} ulanishi uzildi — qayta ulanishini kutyapmiz…` : flags.paused ? 'Tanaffus — efir tez orada davom etadi.' : `${host} kamerasi o‘chiq — ovoz eshitiladi.`}
        </div>
      )}
      {recordNotice && phase !== 'ended' && (
        <p className="tiny muted" style={{ margin: '6px 12px' }}>
          {recordNotice}
        </p>
      )}
      <div className="live-controls" role="toolbar" aria-label="Efir boshqaruvi">
        <span className="live-spacer" />
        <button type="button" className="live-btn" onClick={onLeave} aria-label="Efirdan chiqish">
          <LogOut size={18} aria-hidden />
          <span>Chiqish</span>
        </button>
      </div>
    </>
  );
}
