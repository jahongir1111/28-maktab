import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../lib/theme';
import { rememberedSlow, rememberSlow, webglCapable } from './HeroCrest';

const SLOW_KEY = 'm28-core-static';

/**
 * The control centre's health orb. A CSS orb is shown at once (and stays under reduced motion, without a
 * hardware GPU, or on a device too slow for it); the 3D «System Core» replaces it when it can run smoothly.
 * The orb's colour follows the health score, its nodes are the real schools, its bead the request rate.
 */
export function SystemCore({ score = 100, schools = [], perMinute = 0 }) {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [mode, setMode] = useState('static');
  const { theme } = useTheme();
  const dark = theme === 'dark';
  const latest = useRef({ score, schools, perMinute, dark });
  latest.current = { score, schools, perMinute, dark };

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || rememberedSlow(SLOW_KEY) || !webglCapable()) return;
    let cancelled = false;
    setMode('loading');
    import('../three/systemCore')
      .then(({ createSystemCore }) => {
        if (cancelled || !canvasRef.current) return null;
        return createSystemCore(canvasRef.current, {
          ...latest.current,
          onContextLost: () => setMode('static'),
          onSlow: () => {
            rememberSlow(SLOW_KEY);
            sceneRef.current?.destroy();
            sceneRef.current = null;
            if (!cancelled) setMode('static');
          },
        });
      })
      .then((s) => {
        if (!s) return;
        if (cancelled) return s.destroy();
        sceneRef.current = s;
        setMode('3d');
      })
      .catch((err) => {
        console.warn('3D core unavailable, using the CSS orb', err);
        if (!cancelled) setMode('static');
      });
    return () => {
      cancelled = true;
      sceneRef.current?.destroy();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.update({ score, schools, perMinute });
  }, [score, schools, perMinute]);
  useEffect(() => {
    sceneRef.current?.setTheme(dark);
  }, [dark]);

  const tone = score >= 85 ? 'ok' : score >= 60 ? 'warn' : 'bad';
  return (
    <div className="cc-core" data-mode={mode} data-tone={tone} data-testid="system-core">
      <div className="cc-core-orb" aria-hidden={mode === '3d'}>
        <span className="cc-core-ring r1" />
        <span className="cc-core-ring r2" />
        <span className="cc-core-ball" />
      </div>
      <canvas ref={canvasRef} className="cc-core-canvas" role="img" aria-label={`Tizim yadrosi: salomatlik ${score}/100, ${schools.length} ta maktab`} />
    </div>
  );
}
