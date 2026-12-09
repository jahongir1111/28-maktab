import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectionQuality, ConnectionState, DisconnectReason, Room, RoomEvent, ScreenSharePresets, Track, VideoPresets } from 'livekit-client';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Activity,
  Circle,
  Clock,
  Maximize,
  MessageSquare,
  Mic,
  MicOff,
  Minimize,
  MonitorUp,
  PhoneOff,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  Signal,
  SignalLow,
  SignalZero,
  Square,
  SwitchCamera,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Button, Modal, errorText } from './ui';
import { duration, facingOf, mediaProblem, SPEAKER_SELECTABLE } from '../lib/live-media';
import { LiveRecorder, recordingSupported } from '../lib/recorder';
import { useToast } from '../lib/toast';
import LiveCheck from './LiveCheck';
import LiveDevices from './LiveDevices';

const STATE_LABEL = {
  [ConnectionState.Connecting]: 'Ulanmoqda…',
  [ConnectionState.Connected]: 'Ulangan',
  [ConnectionState.Reconnecting]: 'Qayta ulanmoqda…',
  [ConnectionState.SignalReconnecting]: 'Qayta ulanmoqda…',
  [ConnectionState.Disconnected]: 'Uzilgan',
};
const QUALITY = {
  [ConnectionQuality.Excellent]: { label: 'A’lo', icon: Signal, tone: 'ok' },
  [ConnectionQuality.Good]: { label: 'Yaxshi', icon: Signal, tone: 'ok' },
  [ConnectionQuality.Poor]: { label: 'Past — video sifati pasaytirildi', icon: SignalLow, tone: 'warn' },
  [ConnectionQuality.Lost]: { label: 'Uzilgan', icon: SignalZero, tone: 'bad' },
  [ConnectionQuality.Unknown]: { label: 'Aniqlanmoqda', icon: Signal, tone: 'muted' },
};
const PRESENCE_MS = 20_000;
/**
 * Browsers give the camera and the microphone only to secure pages: https://, or localhost on the computer
 * itself. A school-Wi-Fi address such as http://192.168.1.5:4000 (npm run telefon) is not one: there the room
 * is watched and heard, and speaking needs the school's https server.
 */
const MEDIA_ALLOWED = typeof window === 'undefined' || window.isSecureContext !== false;
const enc = new TextEncoder();
const dec = new TextDecoder();

const roleOf = (p) => {
  try {
    return JSON.parse(p?.metadata || '{}').liveRole ?? 'viewer';
  } catch {
    return 'viewer';
  }
};
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * A video track in a <video> element (LiveKit picks the quality for its size and the connection). `onShape`
 * hears 'portrait' or 'landscape' whenever the picture's own shape changes — a phone turned while on air.
 */
function VideoTrack({ track, mirror, fit = 'contain', label, onShape }) {
  const el = useRef(null);
  const shape = useRef(onShape);
  useEffect(() => {
    shape.current = onShape;
  });
  useEffect(() => {
    const v = el.current;
    if (!track || !v) return undefined;
    track.attach(v);
    const report = () => v.videoWidth && shape.current?.(v.videoHeight > v.videoWidth ? 'portrait' : 'landscape');
    v.addEventListener('resize', report);
    v.addEventListener('loadedmetadata', report);
    return () => {
      v.removeEventListener('resize', report);
      v.removeEventListener('loadedmetadata', report);
      track.detach(v);
    };
  }, [track]);
  return <video ref={el} className="live-video" data-mirror={mirror || undefined} style={{ objectFit: fit }} playsInline muted autoPlay aria-label={label} />;
}

/** How long the room has been on air (from the server's start time), ticking on its own. */
function OnAirFor({ since }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const start = new Date(since).getTime();
  if (!Number.isFinite(start)) return null;
  const text = duration((now - start) / 1000);
  return (
    <span className="live-count" title="Efir davomiyligi" data-testid="live-elapsed">
      <Clock size={15} aria-hidden /> {text}
      <span className="sr-only"> efirda</span>
    </span>
  );
}

/** A remote voice in an <audio> element, at the room's volume. */
function AudioTrack({ track, volume }) {
  const el = useRef(null);
  useEffect(() => {
    const a = el.current;
    if (!track || !a) return undefined;
    track.attach(a);
    return () => {
      track.detach(a);
    };
  }, [track]);
  useEffect(() => {
    if (el.current) el.current.volume = volume;
  }, [volume]);
  // biome-ignore lint/a11y/useMediaCaption: live voices of a lesson or meeting
  return <audio ref={el} autoPlay />;
}

/** Phones and tablets: there the switch button flips between the front and the back camera. */
const TOUCH = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
/** The pause between «Yozib olish» and the start, so everyone in the room is told beforehand. */
const REC_NOTICE_SEC = 3;

function permissionText(name, state) {
  if (state === 'granted') return `${name}: ruxsat berilgan`;
  if (state === 'denied') return `${name}: rad etilgan — brauzer manzil satridagi qulf belgisidan ruxsat bering`;
  return `${name}: ulanishda so‘raladi`;
}

/**
 * The live room of a lesson or a parents' meeting (docs/LIVE.md) on LiveKit: the teacher or the host
 * speaks and shows the camera or the screen; students (and parents who did not agree to the announced
 * recording) watch and listen; parents who agreed may speak. Each viewer receives the quality their
 * internet carries (simulcast, adaptive stream). Microphone, camera, screen, volume, full screen, the
 * connection's state and quality, a chat, and — for the host — recording, uploaded while on air.
 *
 * `join()` returns the server's answer (LiveKit address, a 2-hour token, the role); `presence()` is the
 * heartbeat (also tells when the event has ended); `onEnd()` ends it for everyone (host only).
 */
export default function LiveRoom({ title, subtitle, join, presence, onLeave, onEnd, recordUrl, recordNotice, kind }) {
  const toast = useToast();
  const stage = useRef(null);
  const roomRef = useRef(null);
  const recRef = useRef(null);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [state, setState] = useState(ConnectionState.Connecting);
  const [quality, setQuality] = useState(ConnectionQuality.Unknown);
  const [, setTick] = useState(0);
  const [canPlayAudio, setCanPlayAudio] = useState(true);
  const [ended, setEnded] = useState(null);
  const [volume, setVolume] = useState(1);
  const [full, setFull] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [recording, setRecording] = useState(false);
  const [recView, setRecView] = useState(null);
  const [askSave, setAskSave] = useState(null);
  const [confirmRecord, setConfirmRecord] = useState(false);
  const [perm, setPerm] = useState({ camera: 'prompt', microphone: 'prompt' });
  const [cams, setCams] = useState([]);
  const [facing, setFacing] = useState('user');
  const [issues, setIssues] = useState({});
  const [recSoon, setRecSoon] = useState(0);
  const [busy, setBusy] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [shape, setShape] = useState('landscape');
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const leaving = useRef(false);
  const bump = useCallback(() => setTick((n) => n + 1), []);

  /** Turn on the microphone and the camera; what fails is explained (and can be retried), never forced. */
  const enableMedia = useCallback(async (room, which = ['microphone', 'camera']) => {
    const next = {};
    if (which.includes('microphone'))
      await room.localParticipant.setMicrophoneEnabled(true).then(
        () => (next.microphone = null),
        (e) => (next.microphone = mediaProblem(e, 'Mikrofon')),
      );
    if (which.includes('camera'))
      await room.localParticipant.setCameraEnabled(true).then(
        () => (next.camera = null),
        (e) => (next.camera = mediaProblem(e, 'Kamera')),
      );
    setIssues((x) => ({ ...x, ...next }));
    // Device names (and the second camera) are known only after the permission.
    Room.getLocalDevices('videoinput')
      .then(setCams)
      .catch(() => undefined);
  }, []);

  // ---- connect
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` reconnects after «Qayta ulanish»
  useEffect(() => {
    let cancelled = false;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      // The front camera on phones (the teacher faces the class); a computer simply uses its web camera.
      videoCaptureDefaults: { resolution: VideoPresets.h720.resolution, facingMode: 'user' },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      publishDefaults: {
        simulcast: true,
        videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
        videoEncoding: VideoPresets.h720.encoding,
        screenShareEncoding: ScreenSharePresets.h1080fps15.encoding,
        dtx: true,
        red: true,
      },
    });
    roomRef.current = room;
    const events = [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ParticipantMetadataChanged,
      RoomEvent.TrackStreamStateChanged,
      RoomEvent.ActiveDeviceChanged,
      RoomEvent.LocalTrackSubscribed,
    ];
    for (const e of events) room.on(e, bump);
    room.on(RoomEvent.ConnectionStateChanged, (s) => setState(s));
    room.on(RoomEvent.ConnectionQualityChanged, (q, p) => {
      if (p.isLocal) setQuality(q);
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => setCanPlayAudio(room.canPlaybackAudio));
    room.on(RoomEvent.MediaDevicesError, (e) => setIssues((x) => ({ ...x, camera: mediaProblem(e, 'Kamera') })));
    room.on(RoomEvent.Disconnected, (reason) => {
      if (reason === DisconnectReason.ROOM_DELETED) setEnded('Efir yakunlandi.');
      else if (reason === DisconnectReason.PARTICIPANT_REMOVED) setEnded('Siz xonadan chiqarildingiz.');
      else if (reason === DisconnectReason.DUPLICATE_IDENTITY) setEnded('Siz boshqa oynada (yoki qurilmada) shu xonaga kirdingiz.');
      else if (reason !== DisconnectReason.CLIENT_INITIATED) setEnded('Aloqa uzildi.');
    });
    room.on(RoomEvent.DataReceived, (payload, participant) => {
      try {
        const msg = JSON.parse(dec.decode(payload));
        if (msg.t === 'chat' && typeof msg.text === 'string') {
          setMessages((m) => [...m.slice(-199), { id: `${Date.now()}-${Math.random()}`, name: participant?.name ?? '—', text: msg.text.slice(0, 500), at: Date.now() }]);
        } else if (msg.t === 'rec' && roleOf(participant) === 'host') {
          // «Yozib olish N soniyadan keyin boshlanadi» first, then the badge for as long as it records.
          if (typeof msg.soon === 'number') setRecSoon(Math.max(0, Math.min(10, msg.soon)));
          else {
            setRecSoon(0);
            setRecording(Boolean(msg.on));
          }
        }
      } catch {
        /* not ours */
      }
    });

    (async () => {
      try {
        const data = await join();
        if (cancelled) return;
        setInfo(data);
        setRecording(Boolean(data.recordingNow));
        await room.connect(data.url, data.token, { autoSubscribe: true });
        if (cancelled) return;
        setCanPlayAudio(room.canPlaybackAudio);
        if (data.role === 'host' && MEDIA_ALLOWED) {
          // The host goes on air with the camera and the microphone: the browser (or the phone) asks for them now.
          await enableMedia(room);
        }
        bump();
      } catch (e) {
        if (!cancelled) setError(e?.message && !e.status ? `Jonli efirga ulanib bo‘lmadi: ${e.message}` : errorText(e));
      }
    })();
    return () => {
      cancelled = true;
      void room.disconnect();
      roomRef.current = null;
    };
  }, [join, bump, toast, attempt, enableMedia]);

  const reconnect = () => {
    setError(null);
    setEnded(null);
    setInfo(null);
    setState(ConnectionState.Connecting);
    setAttempt((n) => n + 1);
  };

  // ---- heartbeat (attendance) and «has it ended?»
  useEffect(() => {
    if (!info || ended) return undefined;
    const beat = async () => {
      try {
        const r = await presence();
        if (r && (r.onAir === false || r.live === false)) {
          setEnded('Efir yakunlandi.');
          void roomRef.current?.disconnect();
        }
      } catch {
        /* offline for a moment: the next beat tries again */
      }
    };
    const t = setInterval(beat, PRESENCE_MS);
    return () => clearInterval(t);
  }, [info, ended, presence]);

  // ---- permissions and cameras (shown to the host and speakers)
  useEffect(() => {
    if (!info || info.role === 'viewer' || !MEDIA_ALLOWED) return undefined;
    let alive = true;
    const watch = [];
    for (const name of ['camera', 'microphone']) {
      navigator.permissions
        ?.query({ name })
        .then((s) => {
          if (!alive) return;
          setPerm((p) => ({ ...p, [name]: s.state }));
          s.onchange = () => setPerm((p) => ({ ...p, [name]: s.state }));
          watch.push(s);
        })
        .catch(() => undefined);
    }
    const refresh = () =>
      Room.getLocalDevices('videoinput')
        .then((d) => alive && setCams(d))
        .catch(() => undefined);
    refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => {
      alive = false;
      for (const s of watch) s.onchange = null;
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
    };
  }, [info]);

  // ---- keep the screen on while on air (phones)
  useEffect(() => {
    let lock = null;
    if (!info || ended) return undefined;
    navigator.wakeLock
      ?.request('screen')
      .then((l) => {
        lock = l;
      })
      .catch(() => undefined);
    return () => void lock?.release().catch(() => undefined);
  }, [info, ended]);

  // ---- full screen
  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // ---- leaving the page while recording or uploading
  useEffect(() => {
    const warn = (e) => {
      if (recRef.current && (recRef.current.state === 'recording' || recRef.current.pending > 0)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const room = roomRef.current;
  const local = room?.localParticipant;
  const remotes = room ? [...room.remoteParticipants.values()] : [];
  const everyone = local ? [local, ...remotes] : remotes;
  const host = everyone.find((p) => (p.isLocal ? info?.role === 'host' : roleOf(p) === 'host'));
  const pub = (p, source) => p?.getTrackPublication(source);
  const trackOf = (p, source) => {
    const x = pub(p, source);
    return x && !x.isMuted ? x.track : undefined;
  };
  const screen = everyone.map((p) => ({ p, t: trackOf(p, Track.Source.ScreenShare) })).find((x) => x.t);
  const hostCam = trackOf(host, Track.Source.Camera);
  const hostMicOn = Boolean(trackOf(host, Track.Source.Microphone));
  // One's own front camera is shown as in a mirror (others receive it the right way round); a back camera is not.
  const mirrorMine = (facingOf(trackOf(local, Track.Source.Camera)) ?? (TOUCH ? facing : 'user')) === 'user';
  const main = screen ?? (hostCam ? { p: host, t: hostCam } : null);
  const others = everyone.filter((p) => trackOf(p, Track.Source.Camera) && !(main && main.p === p && main.t === trackOf(p, Track.Source.Camera)));
  const audios = remotes.flatMap((p) => [trackOf(p, Track.Source.Microphone), trackOf(p, Track.Source.ScreenShareAudio)].filter(Boolean));
  const micOn = Boolean(local?.isMicrophoneEnabled);
  const camOn = Boolean(local?.isCameraEnabled);
  const sharing = Boolean(local?.isScreenShareEnabled);
  // May speak (the token says so) — and can, where the browser gives the camera and the microphone.
  const mayPublish = Boolean(info && info.role !== 'viewer');
  const canPublish = mayPublish && MEDIA_ALLOWED;
  const isHost = info?.role === 'host';
  const canShare = isHost && MEDIA_ALLOWED && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const q = QUALITY[quality] ?? QUALITY[ConnectionQuality.Unknown];

  const act = async (name, fn) => {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      toast(e?.message ? `Bajarilmadi: ${e.message}` : errorText(e), 'error');
    } finally {
      setBusy('');
      bump();
    }
  };

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (stage.current?.requestFullscreen) await stage.current.requestFullscreen();
      else stage.current?.querySelector('video')?.webkitEnterFullscreen?.();
    } catch {
      /* not allowed here */
    }
  };

  const switchCamera = async () => {
    if (!room) return;
    if (TOUCH) {
      // A phone: front ↔ back (the phone picks the right lens; ultra-wide and others are skipped).
      const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
      if (!track) return;
      const next = (facingOf(track) ?? facing) === 'user' ? 'environment' : 'user';
      await track.restartTrack({ facingMode: next, resolution: VideoPresets.h720.resolution });
      setFacing(next);
      return;
    }
    if (cams.length < 2) return;
    const current = room.getActiveDevice('videoinput');
    const i = cams.findIndex((c) => c.deviceId === current);
    const next = cams[(i + 1) % cams.length];
    await room.switchActiveDevice('videoinput', next.deviceId);
  };

  const sendChat = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !local) return;
    await local.publishData(enc.encode(JSON.stringify({ t: 'chat', text: text.slice(0, 500) })), { reliable: true });
    setMessages((m) => [...m.slice(-199), { id: `${Date.now()}`, name: 'Siz', text, at: Date.now(), mine: true }]);
    setDraft('');
  };

  // ---- recording (host)
  const announce = (on) => local?.publishData(enc.encode(JSON.stringify({ t: 'rec', on })), { reliable: true }).catch(() => undefined);
  /** Everyone in the room is told first («… soniyadan keyin»), then the recording starts. */
  const startRecordingSoon = async () => {
    setConfirmRecord(false);
    await local?.publishData(enc.encode(JSON.stringify({ t: 'rec', soon: REC_NOTICE_SEC })), { reliable: true }).catch(() => undefined);
    setRecSoon(REC_NOTICE_SEC);
    await new Promise((r) => setTimeout(r, REC_NOTICE_SEC * 1000));
    setRecSoon(0);
    await startRecording();
  };
  const startRecording = async () => {
    setConfirmRecord(false);
    const r = new LiveRecorder({
      startUrl: recordUrl,
      getMain: () => {
        const p = roomRef.current?.localParticipant;
        return (trackOf(p, Track.Source.ScreenShare) ?? trackOf(p, Track.Source.Camera))?.mediaStreamTrack;
      },
      getCorner: () => {
        const p = roomRef.current?.localParticipant;
        return trackOf(p, Track.Source.ScreenShare) ? trackOf(p, Track.Source.Camera)?.mediaStreamTrack : undefined;
      },
      getAudio: () => {
        const rm = roomRef.current;
        if (!rm) return [];
        const mine = [trackOf(rm.localParticipant, Track.Source.Microphone), trackOf(rm.localParticipant, Track.Source.ScreenShareAudio)];
        // In a meeting, the voices of the parents who agreed to speak (only they may publish a microphone).
        const theirs = kind === 'meeting' ? [...rm.remoteParticipants.values()].map((p) => trackOf(p, Track.Source.Microphone)) : [];
        return [...mine, ...theirs].filter(Boolean).map((t) => t.mediaStreamTrack);
      },
      onChange: (x) => setRecView({ state: x.state, pending: x.pending, elapsed: x.elapsedSec, bytes: x.uploadedBytes, error: x.error }),
    });
    recRef.current = r;
    await r.start();
    setRecording(true);
    void announce(true);
  };
  const stopRecording = async () => {
    const r = recRef.current;
    if (!r) return null;
    const res = await r.stop();
    setRecording(false);
    void announce(false);
    if (res.error) toast(`Yozuv: ${res.error.message}`, 'error');
    setAskSave(res);
    return res;
  };
  // «Yozib olish 3… 2… 1 soniyadan keyin boshlanadi» counts down for everyone.
  useEffect(() => {
    if (recSoon <= 0) return undefined;
    const t = setTimeout(() => setRecSoon((n) => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(t);
  }, [recSoon]);

  // A clock for the recording badge.
  useEffect(() => {
    if (!recording || !recRef.current) return undefined;
    const t = setInterval(() => {
      const r = recRef.current;
      if (r) setRecView((v) => ({ ...(v ?? {}), state: r.state, pending: r.pending, elapsed: r.elapsedSec, bytes: r.uploadedBytes }));
    }, 1000);
    return () => clearInterval(t);
  }, [recording]);

  const finishSave = async (keep) => {
    const r = recRef.current;
    if (!r) return setAskSave(null);
    await act('save', async () => {
      await r.finish(keep);
      toast(keep ? 'Yozuv saqlanmoqda — tayyor bo‘lgach sahifada chiqadi' : 'Yozuv o‘chirildi');
      recRef.current = null;
      setRecView(null);
      setAskSave(null);
      if (leaving.current && !ended) onLeave?.();
    });
  };

  const endForAll = async () => {
    if (!confirm(kind === 'meeting' ? 'Majlisni hamma uchun tugatasizmi?' : 'Efirni hamma uchun tugatasizmi?')) return;
    await act('end', async () => {
      if (recRef.current?.state === 'recording') await stopRecording();
      await onEnd();
      await roomRef.current?.disconnect();
      setEnded(kind === 'meeting' ? 'Majlis yakunlandi.' : 'Efir yakunlandi.');
    });
  };

  const leave = async () => {
    if (recRef.current?.state === 'recording' && !confirm('Yozuv davom etmoqda. Chiqsangiz yozib olish to‘xtaydi. Chiqasizmi?')) return;
    leaving.current = true;
    if (recRef.current?.state === 'recording') await stopRecording();
    await roomRef.current?.disconnect();
    // With a recording to save or discard, the page closes after that answer.
    if (!recRef.current) onLeave?.();
  };

  const people = everyone.map((p) => ({ id: p.identity, name: p.isLocal ? `${p.name || 'Siz'} (siz)` : p.name || '—', role: p.isLocal ? info?.role : roleOf(p), speaking: p.isSpeaking }));

  if (error)
    return (
      <div className="live-room live-room-msg" role="alert">
        <AlertTriangle size={30} aria-hidden />
        <strong>{error}</strong>
        <div className="row">
          <Button onClick={reconnect} icon={<RefreshCw size={16} />}>
            Qayta urinish
          </Button>
          <Button onClick={() => setCheckOpen(true)} icon={<Activity size={16} />}>
            Ulanishni tekshirish
          </Button>
          {onLeave && <Button onClick={onLeave}>Yopish</Button>}
          {onEnd && (
            <Button variant="danger" loading={busy === 'end'} onClick={() => void endForAll()}>
              {kind === 'meeting' ? 'Majlisni tugatish' : 'Efirni tugatish'}
            </Button>
          )}
        </div>
        {checkOpen && <LiveCheck onClose={() => setCheckOpen(false)} />}
      </div>
    );

  if (ended && !askSave)
    return (
      <div className="live-room live-room-msg" role="status">
        <Radio size={30} aria-hidden />
        <strong>{ended}</strong>
        <span className="small muted">Yozuv saqlangan bo‘lsa, tayyor bo‘lgach shu sahifada chiqadi.</span>
        <div className="row">
          {ended === 'Aloqa uzildi.' && (
            <>
              <Button variant="primary" onClick={reconnect} icon={<RefreshCw size={16} />}>
                Qayta ulanish
              </Button>
              <Button onClick={() => setCheckOpen(true)} icon={<Activity size={16} />}>
                Ulanishni tekshirish
              </Button>
            </>
          )}
          {onLeave && <Button onClick={onLeave}>Yopish</Button>}
        </div>
        {checkOpen && <LiveCheck onClose={() => setCheckOpen(false)} />}
      </div>
    );

  const QIcon = q.icon;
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
        <span className={`live-conn live-${state === ConnectionState.Connected ? q.tone : 'warn'}`} role="status" aria-live="polite">
          {state === ConnectionState.Connected ? <QIcon size={15} aria-hidden /> : state === ConnectionState.Disconnected ? <WifiOff size={15} aria-hidden /> : <Wifi size={15} aria-hidden />}
          {state === ConnectionState.Connected ? `Aloqa: ${q.label}` : STATE_LABEL[state]}
        </span>
        <span className="live-count" title="Xonadagilar">
          <Users size={15} aria-hidden /> {everyone.length}
          <span className="sr-only"> kishi xonada</span>
        </span>
        {info?.startedAt && <OnAirFor since={info.startedAt} />}
        {host && !isHost && (
          <span className="live-count" title={`${host.name || 'Boshlovchi'}: mikrofon ${hostMicOn ? 'yoqiq' : 'o‘chiq'}, kamera ${hostCam ? 'yoqiq' : 'o‘chiq'}`}>
            {hostMicOn ? <Mic size={15} aria-hidden /> : <MicOff size={15} aria-hidden />}
            {hostCam ? <Camera size={15} aria-hidden /> : <CameraOff size={15} aria-hidden />}
            <span className="sr-only">{`Boshlovchi: mikrofon ${hostMicOn ? 'yoqiq' : 'o‘chiq'}, kamera ${hostCam ? 'yoqiq' : 'o‘chiq'}`}</span>
          </span>
        )}
      </header>

      {recSoon > 0 && !recording && (
        <div className="live-rec live-rec-soon" role="alert">
          <Circle size={10} aria-hidden /> Yozib olish {recSoon} soniyadan keyin boshlanadi
        </div>
      )}
      {recording && (
        <div className="live-rec" role="status">
          <Circle size={10} aria-hidden fill="currentColor" /> YOZIB OLINMOQDA
          {isHost && recView ? ` · ${clock(recView.elapsed ?? 0)}${recView.pending ? ` · yuklanmoqda: ${recView.pending} bo‘lak` : ''}` : ''}
          {!isHost && info?.notice ? <span className="tiny"> — {info.notice}</span> : null}
        </div>
      )}

      <div ref={stage} className="live-stage" data-full={full || undefined} data-shape={main ? shape : undefined}>
        {main ? (
          <VideoTrack
            track={main.t}
            mirror={main.p?.isLocal && main.t.source === Track.Source.Camera && mirrorMine}
            label={main.t.source === Track.Source.ScreenShare ? 'Ekran' : `${main.p?.name ?? ''} kamerasi`}
            onShape={setShape}
          />
        ) : (
          <div className="live-wait">
            <Radio size={28} aria-hidden />
            <span>
              {state !== ConnectionState.Connected
                ? STATE_LABEL[state]
                : isHost
                  ? MEDIA_ALLOWED
                    ? 'Kamerangizni yoki ekraningizni yoqing'
                    : 'Bu manzilda kamera ishlamaydi — efirni kompyuterdan yoki https manzildan oching'
                  : 'Ustoz kamerasi yoqilishini kuting — ovoz eshitiladi'}
            </span>
          </div>
        )}
        {others.length > 0 && (
          <div className="live-thumbs">
            {others.slice(0, 8).map((p) => (
              <div key={p.identity} className="live-thumb" data-speaking={p.isSpeaking || undefined}>
                <VideoTrack track={trackOf(p, Track.Source.Camera)} mirror={p.isLocal && mirrorMine} fit="cover" label={`${p.name} kamerasi`} />
                <span className="tiny">{p.isLocal ? 'Siz' : p.name}</span>
              </div>
            ))}
          </div>
        )}
        {!canPlayAudio && (
          <button type="button" className="live-unmute" onClick={() => void room?.startAudio()}>
            <Volume2 size={18} aria-hidden /> Ovozni yoqish
          </button>
        )}
      </div>
      {audios.map((t) => (
        <AudioTrack key={t.sid ?? t.mediaStreamTrack?.id} track={t} volume={volume} />
      ))}

      <div className="live-controls" role="toolbar" aria-label="Efir boshqaruvi">
        {canPublish && (
          <>
            <button
              type="button"
              className="live-btn"
              data-off={!micOn || undefined}
              aria-pressed={micOn}
              disabled={busy === 'mic'}
              onClick={() => (micOn ? act('mic', () => local.setMicrophoneEnabled(false)) : act('mic', () => enableMedia(room, ['microphone'])))}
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
              disabled={busy === 'cam'}
              onClick={() => (camOn ? act('cam', () => local.setCameraEnabled(false)) : act('cam', () => enableMedia(room, ['camera'])))}
              aria-label={camOn ? 'Kamerani o‘chirish' : 'Kamerani yoqish'}
            >
              {camOn ? <Camera size={18} aria-hidden /> : <CameraOff size={18} aria-hidden />}
              <span>Kamera</span>
            </button>
            {camOn && (TOUCH || cams.length > 1) && (
              <button
                type="button"
                className="live-btn"
                onClick={() => act('flip', switchCamera)}
                aria-label={TOUCH ? (facing === 'user' ? 'Orqa kameraga o‘tish' : 'Old kameraga o‘tish') : 'Boshqa kameraga o‘tish'}
              >
                <SwitchCamera size={18} aria-hidden />
                <span>Almashtirish</span>
              </button>
            )}
          </>
        )}
        {canShare && (
          <button
            type="button"
            className="live-btn"
            aria-pressed={sharing}
            disabled={busy === 'share'}
            onClick={() => act('share', () => local.setScreenShareEnabled(!sharing, { audio: true }))}
            aria-label={sharing ? 'Ekranni ko‘rsatishni to‘xtatish' : 'Ekranni ko‘rsatish'}
          >
            <MonitorUp size={18} aria-hidden />
            <span>{sharing ? 'Ekran: yoqiq' : 'Ekran'}</span>
          </button>
        )}
        {(canPublish || SPEAKER_SELECTABLE) && (
          <button type="button" className="live-btn" onClick={() => setDevicesOpen(true)} aria-label="Kamera, mikrofon va karnayni tanlash" data-testid="live-devices">
            <Settings2 size={18} aria-hidden />
            <span>Qurilmalar</span>
          </button>
        )}
        <label className="live-volume">
          <button type="button" className="live-btn" onClick={() => setVolume((v) => (v ? 0 : 1))} aria-label={volume ? 'Ovozni o‘chirish' : 'Ovozni yoqish'}>
            {volume ? <Volume2 size={18} aria-hidden /> : <VolumeX size={18} aria-hidden />}
          </button>
          <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} aria-label="Ovoz balandligi" />
        </label>
        <button type="button" className="live-btn" onClick={() => void toggleFull()} aria-label={full ? 'To‘liq ekrandan chiqish' : 'To‘liq ekran'}>
          {full ? <Minimize size={18} aria-hidden /> : <Maximize size={18} aria-hidden />}
          <span>Ekran</span>
        </button>
        <button type="button" className="live-btn" aria-pressed={chatOpen} onClick={() => setChatOpen((x) => !x)} aria-label="Savol va xabarlar">
          <MessageSquare size={18} aria-hidden />
          <span>Chat{messages.length ? ` (${messages.length})` : ''}</span>
        </button>
        {isHost && recordUrl && recordingSupported() && (
          <button
            type="button"
            className="live-btn live-btn-rec"
            data-on={recording || undefined}
            disabled={busy === 'rec' || recView?.state === 'uploading'}
            onClick={() => (recording ? act('rec', stopRecording) : setConfirmRecord(true))}
          >
            {recording ? <Square size={16} aria-hidden /> : <Circle size={16} aria-hidden />}
            <span>{recView?.state === 'uploading' ? 'Yuklanmoqda…' : recording ? 'To‘xtatish' : 'Yozib olish'}</span>
          </button>
        )}
        <span className="live-spacer" />
        <button type="button" className="live-btn live-btn-leave" onClick={() => void leave()}>
          <PhoneOff size={18} aria-hidden />
          <span>Chiqish</span>
        </button>
        {isHost && onEnd && (
          <Button variant="danger" size="sm" loading={busy === 'end'} onClick={() => void endForAll()}>
            {kind === 'meeting' ? 'Majlisni tugatish' : 'Efirni tugatish'}
          </Button>
        )}
      </div>

      {mayPublish && !MEDIA_ALLOWED && (
        <p className="small live-perm" role="note">
          Bu manzil xavfsiz emas (https:// emas) — brauzer kamera va mikrofonni bermaydi: efirni ko‘rasiz va eshitasiz. Gapirish uchun saytni https manzil bilan (maktab serveri) yoki shu kompyuterning
          o‘zida localhost orqali oching.
        </p>
      )}
      {canPublish && (issues.camera || issues.microphone) && (
        <div className="live-issue" role="alert">
          <AlertTriangle size={18} aria-hidden />
          <div className="stack" style={{ gap: 4, flex: 1 }}>
            {[issues.camera, issues.microphone].filter(Boolean).map((x) => (
              <p key={x.title} className="small" style={{ margin: 0 }}>
                <strong>{x.title}.</strong> {x.text}
              </p>
            ))}
          </div>
          <div className="row" style={{ gap: 6 }}>
            <Button
              size="sm"
              variant="primary"
              icon={<RefreshCw size={14} />}
              loading={busy === 'retry'}
              onClick={() => act('retry', () => enableMedia(room, [issues.microphone && 'microphone', issues.camera && 'camera'].filter(Boolean)))}
            >
              Qayta urinish
            </Button>
            <Button size="sm" onClick={() => setIssues({})}>
              Yopish
            </Button>
          </div>
        </div>
      )}
      {canPublish && isHost && !issues.camera && !issues.microphone && (perm.camera === 'prompt' || perm.microphone === 'prompt') && !(micOn && camOn) && (
        <p className="small live-perm" role="note">
          Brauzer (telefonda — tizim) kamera va mikrofon uchun ruxsat so‘raydi: oynadagi «Ruxsat berish» (Allow) tugmasini bosing. Ruxsat bermasangiz, efir ekran ulashish yoki faqat ovoz bilan davom
          etadi.
        </p>
      )}
      {canPublish && (perm.camera === 'denied' || perm.microphone === 'denied') && !issues.camera && !issues.microphone && (
        <p className="small live-perm" role="alert">
          {permissionText('Kamera', perm.camera)} · {permissionText('Mikrofon', perm.microphone)}
        </p>
      )}
      {info?.role === 'viewer' && kind === 'meeting' && info.recordingPlanned && !info.consent && (
        <p className="small muted live-perm">Majlis yozib olinmoqda va siz rozilik bermagansiz — shuning uchun faqat tinglaysiz (mikrofon va kamera o‘chiq).</p>
      )}

      {chatOpen && (
        <aside className="live-chat" aria-label="Chat">
          <ul className="live-chat-list" aria-live="polite">
            {messages.length === 0 && <li className="tiny muted">Hozircha xabar yo‘q. Savolingizni yozing — hamma ko‘radi. Xabarlar saqlanmaydi.</li>}
            {messages.map((m) => (
              <li key={m.id} data-mine={m.mine || undefined}>
                <strong className="tiny">{m.name}</strong> <span className="small">{m.text}</span>
              </li>
            ))}
          </ul>
          <form className="live-chat-form" onSubmit={(e) => void sendChat(e)}>
            <input className="input" maxLength={500} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Xabar yoki savol" aria-label="Xabar" />
            <button type="submit" className="btn btn-primary btn-icon" aria-label="Yuborish" disabled={!draft.trim()}>
              <Send size={16} />
            </button>
          </form>
          {isHost && (
            <details className="small">
              <summary>Xonadagilar ({people.length})</summary>
              <ul className="plain-list">
                {people.map((p) => (
                  <li key={p.id}>
                    {p.speaking ? '🔊 ' : ''}
                    {p.name}
                    {p.role === 'host' ? ' — boshlovchi' : p.role === 'speaker' ? ' — gapira oladi' : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </aside>
      )}

      {confirmRecord && (
        <Modal
          title="Yozib olishni boshlash"
          onClose={() => setConfirmRecord(false)}
          footer={
            <>
              <Button onClick={() => setConfirmRecord(false)}>Bekor qilish</Button>
              <Button variant="primary" onClick={() => void act('rec', startRecordingSoon)}>
                Yozib olish
              </Button>
            </>
          }
        >
          {recordNotice && <p>{recordNotice}</p>}
          <p className="small muted">
            {kind === 'meeting'
              ? 'Xonadagilarga oldindan aytiladi va yozuv davomida hammaga «YOZIB OLINMOQDA» belgisi ko‘rinadi. Rozilik bermagan ota-onalar faqat tinglaydi — ularning ovozi va kamerasi yozuvga tushmaydi.'
              : `Xonadagilarga ${REC_NOTICE_SEC} soniya oldin aytiladi, yozuv davomida hammaga «YOZIB OLINMOQDA» belgisi ko‘rinadi. Yozuvga sizning kamerangiz (yoki ekraningiz) va ovozingiz tushadi — o‘quvchilarning kamerasi va ovozi yozilmaydi.`}
          </p>
        </Modal>
      )}
      {devicesOpen && <LiveDevices room={room} canPublish={canPublish} mirror={mirrorMine} onClose={() => setDevicesOpen(false)} />}
      {askSave && (
        <Modal
          title="Yozuvni saqlaysizmi?"
          onClose={() => undefined}
          footer={
            <>
              <Button variant="danger" loading={busy === 'save'} onClick={() => void finishSave(false)}>
                O‘chirish
              </Button>
              <Button variant="primary" loading={busy === 'save'} onClick={() => void finishSave(true)} disabled={!askSave.bytes}>
                Saqlash
              </Button>
            </>
          }
        >
          <p>
            Yozuv: {clock(askSave.durationSec ?? 0)} · {(askSave.bytes / 1024 / 1024).toFixed(1)} MB yuklangan.
          </p>
          {askSave.error && <p className="small field-error">{askSave.error.message} — yuklangan qismini saqlashingiz mumkin.</p>}
          <p className="small muted">Saqlansa, server videoni barcha telefonlarda ochiladigan qiladi va ruxsati borlarga ko‘rsatadi (maktab belgilagan muddat davomida).</p>
        </Modal>
      )}
    </section>
  );
}
