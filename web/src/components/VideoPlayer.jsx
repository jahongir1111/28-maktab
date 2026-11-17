import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Maximize, Minimize, Pause, Play, RotateCcw, Volume1, Volume2, VolumeX } from 'lucide-react';

const clock = (s) => {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

const MEDIA_ERRORS = {
  1: 'Video yuklanishi to‘xtatildi.',
  2: 'Tarmoq xatosi — internetni tekshirib, qayta urinib ko‘ring.',
  3: 'Videoni o‘qib bo‘lmadi (fayl buzilgan yoki brauzer bu formatni qo‘llamaydi).',
  4: 'Video ochilmadi: fayl topilmadi, ruxsat yo‘q yoki format qo‘llanmaydi.',
};

/**
 * The platform's own video player for lesson recordings: play/pause, a seek bar, the time and the
 * duration, volume and mute, full screen, a loading state and a clear error with «Qayta urinish».
 * Keyboard: Space/K play, ←/→ 5 s, ↑/↓ volume, M mute, F full screen. The server answers in byte
 * ranges, so seeking does not download the whole file.
 */
export function VideoPlayer({ src, title, onReport }) {
  const box = useRef(null);
  const video = useRef(null);
  // Seconds really played (seeking does not count), reported about every 15 s, at a pause and at the end.
  const watch = useRef({ last: null, acc: 0 });
  const report = useRef(onReport);
  report.current = onReport;
  const flush = (ended = false) => {
    const w = watch.current;
    const el = video.current;
    if (!report.current || (!ended && w.acc < 1)) return;
    report.current({ deltaSec: Math.round(w.acc), positionSec: Math.round(el?.currentTime ?? 0), ended });
    w.acc = 0;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the last report when the player goes away
  useEffect(() => () => flush(false), []);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [error, setError] = useState(null);
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const hideTimer = useRef(0);

  const v = () => video.current;
  const toggle = useCallback(() => {
    const el = video.current;
    if (!el || error) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  }, [error]);
  const seekBy = (d) => {
    const el = v();
    if (el && Number.isFinite(el.duration)) el.currentTime = Math.min(Math.max(el.currentTime + d, 0), el.duration);
  };
  const setVol = (x) => {
    const el = v();
    if (!el) return;
    el.volume = Math.min(Math.max(x, 0), 1);
    el.muted = el.volume === 0;
  };
  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (box.current?.requestFullscreen) await box.current.requestFullscreen();
      // iPhone Safari: only the video element itself can go full screen.
      else video.current?.webkitEnterFullscreen?.();
    } catch {
      /* the browser refused (not a user gesture): nothing to do */
    }
  };

  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const poke = () => {
    setIdle(false);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setIdle(true), 2600);
  };
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  const onKey = (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'range' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
    const k = e.key.toLowerCase();
    const map = {
      ' ': toggle,
      k: toggle,
      arrowleft: () => seekBy(-5),
      arrowright: () => seekBy(5),
      arrowup: () => setVol((v()?.volume ?? 1) + 0.1),
      arrowdown: () => setVol((v()?.volume ?? 1) - 0.1),
      m: () => {
        if (v()) v().muted = !v().muted;
      },
      f: () => void toggleFull(),
    };
    if (map[k]) {
      e.preventDefault();
      map[k]();
      poke();
    }
  };

  const retry = () => {
    setError(null);
    setWaiting(true);
    setAttempt((n) => n + 1);
  };

  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const pct = duration ? (time / duration) * 100 : 0;
  return (
    <div
      ref={box}
      className="vplayer"
      data-idle={playing && idle ? 'true' : undefined}
      data-full={full || undefined}
      onMouseMove={poke}
      onKeyDown={onKey}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the region is focusable so the shortcuts work after a click
      tabIndex={0}
      role="region"
      aria-label={`Video pleer: ${title}`}
    >
      {/* biome-ignore lint/a11y/useMediaCaption: lesson recordings are uploaded by teachers without subtitle files */}
      <video
        key={attempt}
        ref={video}
        src={src}
        preload="metadata"
        playsInline
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          flush(false);
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setTime(t);
          const w = watch.current;
          if (w.last !== null && !e.currentTarget.paused) {
            const d = t - w.last;
            if (d > 0 && d < 2) w.acc += d;
          }
          w.last = t;
          if (w.acc >= 15) flush(false);
        }}
        onSeeking={() => {
          watch.current.last = null;
        }}
        onEnded={() => flush(true)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration);
          setWaiting(false);
        }}
        onProgress={(e) => {
          const b = e.currentTarget.buffered;
          if (b.length && e.currentTarget.duration) setBuffered((b.end(b.length - 1) / e.currentTarget.duration) * 100);
        }}
        onWaiting={() => setWaiting(true)}
        onCanPlay={() => setWaiting(false)}
        onPlaying={() => setWaiting(false)}
        onVolumeChange={(e) => {
          setVolume(e.currentTarget.volume);
          setMuted(e.currentTarget.muted);
        }}
        onError={(e) => {
          setWaiting(false);
          setPlaying(false);
          setError(MEDIA_ERRORS[e.currentTarget.error?.code] ?? MEDIA_ERRORS[4]);
        }}
      />
      {waiting && !error && (
        <div className="vplayer-overlay" aria-live="polite">
          <span className="spinner vplayer-spinner" aria-hidden />
          <span className="sr-only">Video yuklanmoqda…</span>
        </div>
      )}
      {error && (
        <div className="vplayer-overlay vplayer-error" role="alert">
          <AlertTriangle size={28} aria-hidden />
          <p>{error}</p>
          <button type="button" className="btn btn-sm" onClick={retry}>
            <RotateCcw size={14} aria-hidden /> Qayta urinish
          </button>
        </div>
      )}
      {!playing && !waiting && !error && (
        <button type="button" className="vplayer-bigplay" onClick={toggle} aria-label="Ijro etish">
          <Play size={30} aria-hidden />
        </button>
      )}
      <div className="vplayer-bar">
        <div className="vplayer-seek" style={{ '--played': `${pct}%`, '--buffered': `${buffered}%` }}>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step="any"
            value={Math.min(time, duration || 0)}
            onChange={(e) => {
              if (v()) v().currentTime = Number(e.target.value);
            }}
            aria-label="Video vaqti"
            aria-valuetext={`${clock(time)} / ${clock(duration)}`}
            disabled={!duration || Boolean(error)}
          />
        </div>
        <div className="vplayer-controls">
          <button type="button" className="vplayer-btn" onClick={toggle} aria-label={playing ? 'Pauza' : 'Ijro etish'} disabled={Boolean(error)}>
            {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
          </button>
          <div className="vplayer-volume">
            <button
              type="button"
              className="vplayer-btn"
              onClick={() => {
                if (v()) v().muted = !v().muted;
              }}
              aria-label={muted ? 'Ovozni yoqish' : 'Ovozni o‘chirish'}
            >
              <VolIcon size={18} aria-hidden />
            </button>
            <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(e) => setVol(Number(e.target.value))} aria-label="Ovoz balandligi" />
          </div>
          <span className="vplayer-time num" aria-hidden>
            {clock(time)} / {clock(duration)}
          </span>
          <button type="button" className="vplayer-btn vplayer-full" onClick={() => void toggleFull()} aria-label={full ? 'To‘liq ekrandan chiqish' : 'To‘liq ekran'}>
            {full ? <Minimize size={18} aria-hidden /> : <Maximize size={18} aria-hidden />}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A YouTube video inside the platform (privacy-enhanced embed: no cookies until it is played). */
export function YouTubeEmbed({ src, title }) {
  return (
    <div className="vplayer vplayer-embed">
      <iframe
        src={src}
        title={`YouTube: ${title}`}
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}
