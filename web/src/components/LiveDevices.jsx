import { useEffect, useRef, useState } from 'react';
import { Room, Track } from 'livekit-client';
import { mediaProblem, SPEAKER_SELECTABLE } from '../lib/live-media';
import { Button, Field, Modal } from './ui';

const KINDS = [
  { kind: 'videoinput', label: 'Kamera', unnamed: 'Kamera', publish: true },
  { kind: 'audioinput', label: 'Mikrofon', unnamed: 'Mikrofon', publish: true },
  { kind: 'audiooutput', label: 'Karnay yoki quloqchin', unnamed: 'Karnay', publish: false },
];

/** The microphone's loudness (0…1), ten times a second, from the browser's own audio analyser. */
function useLevel(mediaStreamTrack) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : undefined;
    if (!mediaStreamTrack || !AC) return undefined;
    const ctx = new AC();
    void ctx.resume?.().catch(() => undefined);
    const src = ctx.createMediaStreamSource(new MediaStream([mediaStreamTrack]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const t = setInterval(() => {
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      setLevel(Math.min(1, peak / 96));
    }, 100);
    return () => {
      clearInterval(t);
      src.disconnect();
      void ctx.close().catch(() => undefined);
    };
  }, [mediaStreamTrack]);
  return level;
}

/** The device a live track really uses (after a switch the browser may have picked another one). */
const deviceOf = (track) => {
  try {
    return track?.mediaStreamTrack?.getSettings?.().deviceId || '';
  } catch {
    return '';
  }
};

/**
 * «Qurilmalar»: which camera, microphone and speaker the live room uses — for the teacher (and parents who may
 * speak) the camera and the microphone with a preview and a loudness bar; for everyone the speaker where the
 * browser allows choosing it. Switching happens on air: the new picture or sound goes out at once.
 */
export default function LiveDevices({ room, canPublish, mirror, onClose }) {
  const [lists, setLists] = useState({ videoinput: [], audioinput: [], audiooutput: [] });
  const [chosen, setChosen] = useState({});
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState(null);
  const preview = useRef(null);
  const local = room?.localParticipant;
  const cam = local?.getTrackPublication(Track.Source.Camera)?.videoTrack;
  const mic = local?.getTrackPublication(Track.Source.Microphone)?.audioTrack;
  const level = useLevel(canPublish && mic && !mic.isMuted ? mic.mediaStreamTrack : null);
  const kinds = KINDS.filter((k) => (k.publish ? canPublish : SPEAKER_SELECTABLE));

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const next = {};
      for (const { kind } of KINDS) next[kind] = await Room.getLocalDevices(kind, false).catch(() => []);
      if (alive) setLists(next);
    };
    void load();
    navigator.mediaDevices?.addEventListener?.('devicechange', load);
    return () => {
      alive = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', load);
    };
  }, []);

  // The camera's picture here too (the same track, a second <video>).
  useEffect(() => {
    const v = preview.current;
    if (!cam || !v) return undefined;
    cam.attach(v);
    return () => {
      cam.detach(v);
    };
  }, [cam]);

  const current = (kind) =>
    chosen[kind] ||
    (kind === 'videoinput' ? deviceOf(cam) : kind === 'audioinput' ? deviceOf(mic) : '') ||
    room?.getActiveDevice(kind) ||
    (lists[kind].some((d) => d.deviceId === 'default') ? 'default' : '');

  const pick = async (kind, deviceId) => {
    if (!room || !deviceId) return;
    setBusy(kind);
    setProblem(null);
    try {
      const ok = await room.switchActiveDevice(kind, deviceId);
      if (ok === false) throw new Error('Qurilma almashmadi');
      setChosen((c) => ({ ...c, [kind]: deviceId }));
    } catch (e) {
      setProblem(
        kind === 'audiooutput'
          ? { title: 'Karnay almashmadi', text: 'Bu brauzer ovoz chiqadigan qurilmani tanlashga ruxsat bermadi. Kompyuterning ovoz sozlamalaridan tanlang.' }
          : mediaProblem(e, kind === 'videoinput' ? 'Kamera' : 'Mikrofon'),
      );
    } finally {
      setBusy('');
    }
  };

  const unlabeled = kinds.some((k) => lists[k.kind].some((d) => !d.label));
  return (
    <Modal title="Qurilmalar" onClose={onClose}>
      {canPublish && (
        <div className="live-dev-preview" data-empty={!cam || cam.isMuted || undefined}>
          {cam && !cam.isMuted ? (
            <video ref={preview} data-mirror={mirror || undefined} playsInline muted autoPlay aria-label="Kamerangiz" />
          ) : (
            <span className="small">Kamera o‘chiq — yoqilganda tasvir shu yerda ko‘rinadi</span>
          )}
        </div>
      )}
      {kinds.map(({ kind, label, unnamed }) => {
        const list = lists[kind];
        const value = current(kind);
        const known = list.some((d) => d.deviceId === value);
        return (
          <Field key={kind} label={label} htmlFor={`dev-${kind}`}>
            <select
              id={`dev-${kind}`}
              className="input"
              value={known ? value : ''}
              disabled={busy !== '' || list.length === 0}
              onChange={(e) => void pick(kind, e.target.value)}
              data-testid={`dev-${kind}`}
            >
              {!known && <option value="">{list.length ? 'Tanlang' : 'Topilmadi'}</option>}
              {list.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `${unnamed} ${i + 1}`}
                </option>
              ))}
            </select>
          </Field>
        );
      })}
      {canPublish && mic && !mic.isMuted && (
        <div className="live-dev-level" aria-hidden>
          <span style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
      )}
      {canPublish && mic && !mic.isMuted && <p className="tiny muted">Gapiring — chiziq harakatlansa, mikrofon ovozingizni eshityapti.</p>}
      {unlabeled && <p className="tiny muted">Qurilma nomlari brauzer kamera va mikrofonga ruxsat berganidan keyin ko‘rinadi.</p>}
      {!SPEAKER_SELECTABLE && <p className="tiny muted">Bu brauzerda ovoz chiqadigan qurilma telefon yoki kompyuter sozlamalaridan tanlanadi.</p>}
      {problem && (
        <p className="small field-error" role="alert">
          <strong>{problem.title}.</strong> {problem.text}
        </p>
      )}
      <div className="form-actions">
        <Button onClick={onClose}>Tayyor</Button>
      </div>
    </Modal>
  );
}
