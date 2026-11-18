import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectionQuality, ConnectionState, DisconnectReason, Room, RoomEvent, ScreenSharePresets, Track, VideoPresets } from 'livekit-client';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Circle,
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
import { LiveRecorder, recordingSupported } from '../lib/recorder';
import { useToast } from '../lib/toast';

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

/** A video track in a <video> element (LiveKit picks the quality for its size and the connection). */
function VideoTrack({ track, mirror, fit = 'contain', label }) {
  const el = useRef(null);
  useEffect(() => {
    const v = el.current;
    if (!track || !v) return undefined;
    track.attach(v);
    return () => {
      track.detach(v);
    };
  }, [track]);
  return <video ref={el} className="live-video" data-mirror={mirror || undefined} style={{ objectFit: fit }} playsInline muted autoPlay aria-label={label} />;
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
  const [busy, setBusy] = useState('');
  const [attempt, setAttempt] = useState(0);
  const leaving = useRef(false);
  const bump = useCallback(() => setTick((n) => n + 1), []);

  // ---- connect
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` reconnects after «Qayta ulanish»
  useEffect(() => {
    let cancelled = false;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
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
    ];
    for (const e of events) room.on(e, bump);
    room.on(RoomEvent.ConnectionStateChanged, (s) => setState(s));
    room.on(RoomEvent.ConnectionQualityChanged, (q, p) => {
      if (p.isLocal) setQuality(q);
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => setCanPlayAudio(room.canPlaybackAudio));
    room.on(RoomEvent.MediaDevicesError, (e) => toast(`Kamera yoki mikrofon: ${e?.message ?? 'ruxsat berilmadi'}`, 'error'));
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
        } else if (msg.t === 'rec' && roleOf(participant) === 'host') setRecording(Boolean(msg.on));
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
          // The host goes on air with the camera and the microphone (the browser asks for them now).
          await room.localParticipant.setMicrophoneEnabled(true).catch((e) => toast(`Mikrofon: ${e?.message ?? 'ruxsat berilmadi'}`, 'error'));
          await room.localParticipant.setCameraEnabled(true).catch((e) => toast(`Kamera: ${e?.message ?? 'ruxsat berilmadi'}`, 'error'));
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
  }, [join, bump, toast, attempt]);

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
    Room.getLocalDevices('videoinput')
      .then((d) => alive && setCams(d))
      .catch(() => undefined);
    return () => {
      alive = false;
      for (const s of watch) s.onchange = null;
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
    if (!room || cams.length < 2) return;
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
          {onLeave && <Button onClick={onLeave}>Yopish</Button>}
          {onEnd && (
            <Button variant="danger" loading={busy === 'end'} onClick={() => void endForAll()}>
              {kind === 'meeting' ? 'Majlisni tugatish' : 'Efirni tugatish'}
            </Button>
          )}
        </div>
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
            <Button variant="primary" onClick={reconnect} icon={<RefreshCw size={16} />}>
              Qayta ulanish
            </Button>
          )}
          {onLeave && <Button onClick={onLeave}>Yopish</Button>}
        </div>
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
        </span>
      </header>

      {recording && (
        <div className="live-rec" role="status">
          <Circle size={10} aria-hidden fill="currentColor" /> Yozib olinmoqda
          {isHost && recView ? ` · ${clock(recView.elapsed ?? 0)}${recView.pending ? ` · yuklanmoqda: ${recView.pending} bo‘lak` : ''}` : ''}
          {!isHost && info?.notice ? <span className="tiny"> — {info.notice}</span> : null}
        </div>
      )}

      <div ref={stage} className="live-stage" data-full={full || undefined}>
        {main ? (
          <VideoTrack
            track={main.t}
            mirror={main.p?.isLocal && main.t.source === Track.Source.Camera}
            label={main.t.source === Track.Source.ScreenShare ? 'Ekran' : `${main.p?.name ?? ''} kamerasi`}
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
                <VideoTrack track={trackOf(p, Track.Source.Camera)} mirror={p.isLocal} fit="cover" label={`${p.name} kamerasi`} />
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
              onClick={() => act('mic', () => local.setMicrophoneEnabled(!micOn))}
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
              onClick={() => act('cam', () => local.setCameraEnabled(!camOn))}
              aria-label={camOn ? 'Kamerani o‘chirish' : 'Kamerani yoqish'}
            >
              {camOn ? <Camera size={18} aria-hidden /> : <CameraOff size={18} aria-hidden />}
              <span>Kamera</span>
            </button>
            {camOn && cams.length > 1 && (
              <button type="button" className="live-btn" onClick={() => act('flip', switchCamera)} aria-label="Boshqa kameraga o‘tish">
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
            onClick={() => (recording ? act('rec', stopRecording) : recordNotice ? setConfirmRecord(true) : act('rec', startRecording))}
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
      {canPublish && (perm.camera === 'denied' || perm.microphone === 'denied') && (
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
              <Button variant="primary" onClick={() => void act('rec', startRecording)}>
                Yozib olish
              </Button>
            </>
          }
        >
          <p>{recordNotice}</p>
          <p className="small muted">Xonadagilarning hammasiga «Yozib olinmoqda» belgisi ko‘rinadi. Rozilik bermagan ota-onalar faqat tinglaydi — ularning ovozi yozuvga tushmaydi.</p>
        </Modal>
      )}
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
