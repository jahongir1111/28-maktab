import { useEffect, useRef, useState } from 'react';
import { Crest } from './Crest';

/** WebGL drawn on the CPU (no usable GPU): the 3D crest would freeze the page there. */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;
/** Set for the rest of the browser session once the 3D crest proved too slow on this device. */
const SLOW_KEY = 'm28-crest-static';

export function rememberedSlow(key = SLOW_KEY) {
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function rememberSlow(key = SLOW_KEY) {
  try {
    sessionStorage.setItem(key, '1');
  } catch {
    // storage unavailable (private mode, blocked): the frame budget simply runs again next time
  }
}

/** A hardware-accelerated WebGL context is available (software renderers do not count). */
export function webglCapable() {
  try {
    const c = document.createElement('canvas');
    const attrs = { failIfMajorPerformanceCaveat: true };
    const gl = c.getContext('webgl2', attrs) ?? c.getContext('webgl', attrs);
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String((info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // give the probe context back right away
    return !SOFTWARE_RENDERER.test(renderer);
  } catch {
    return false;
  }
}

/**
 * Shows the static SVG crest immediately; upgrades to the interactive 3D crest when a
 * hardware-accelerated WebGL is available and the user has not asked for reduced motion.
 * If the device still cannot keep up (frame budget in crestScene), it goes back to the static
 * crest for the rest of the session.
 */
export function HeroCrest() {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [mode, setMode] = useState('static');

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || rememberedSlow() || !webglCapable()) return;
    let cancelled = false;
    let slow = false;
    setMode('loading');
    import('../three/crestScene')
      .then(({ createCrestScene }) =>
        // The hero stage is always dark, whatever the page theme.
        createCrestScene(canvasRef.current, {
          dark: true,
          onContextLost: () => setMode('static'),
          onSlow: () => {
            slow = true;
            rememberSlow();
            sceneRef.current?.destroy();
            sceneRef.current = null;
            if (!cancelled) setMode('static');
          },
        }),
      )
      .then((s) => {
        if (cancelled || slow) return s.destroy();
        sceneRef.current = s;
        setMode('3d');
      })
      .catch((err) => {
        console.warn('3D crest unavailable, using static emblem', err);
        if (!cancelled) setMode('static');
      });
    return () => {
      cancelled = true;
      sceneRef.current?.destroy();
      sceneRef.current = null;
    };
  }, []);

  return (
    <div className="hero-crest" data-mode={mode}>
      <div className="hero-crest-glow" aria-hidden />
      <div className="hero-crest-static" aria-hidden={mode === '3d'}>
        <Crest size={210} />
      </div>
      <canvas ref={canvasRef} className="hero-crest-canvas" aria-label="28-Global maktab gerbining interaktiv 3D modeli" role="img" />
    </div>
  );
}
