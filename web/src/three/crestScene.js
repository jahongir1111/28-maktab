/**
 * Interactive 3D 28-Global maktab crest (Three.js). Loaded lazily, only on the home page.
 * - Extruded gold shield, enamel face, 28 medallion, open book and a 3D graduation cap
 *   (same artwork as the app icon)
 * - "Knowledge orbits": thin rings with travelling beads
 * - Pointer/touch tilt, idle float, pauses when off-screen or tab hidden
 * - Frame budget: if the device cannot keep up (weak or software GPU), opts.onSlow() hands the
 *   hero back to the static crest instead of freezing the page
 * - All GPU resources are disposed in destroy()
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Same geometry as the SVG crest (viewBox 0 0 100 120), converted to scene units.
const S = 1 / 25;
const tx = (x) => (x - 50) * S;
const ty = (y) => (60 - y) * S;

function shieldShape(inset) {
  // Outer: M50 4 L92 18 V58 C92 86 72 104 50 116 C28 104 8 86 8 58 V18 Z (inset shrinks it)
  const k = (100 - inset * 2) / 100;
  const p = (x, y) => [tx(50 + (x - 50) * k), ty(60 + (y - 60) * k)];
  const s = new THREE.Shape();
  s.moveTo(...p(50, 4));
  s.lineTo(...p(92, 18));
  s.lineTo(...p(92, 58));
  s.bezierCurveTo(...p(92, 86), ...p(72, 104), ...p(50, 116));
  s.bezierCurveTo(...p(28, 104), ...p(8, 86), ...p(8, 58));
  s.lineTo(...p(8, 18));
  s.closePath();
  return s;
}

/**
 * The emblem face is two layers so each gets the right material:
 *  - gold: medallion ring and book cover (metallic)
 *  - paint: navy medallion, white "28", cream book pages (satin enamel)
 * Coordinates use the shield's 100×120 design space, matching the SVG app icon.
 */
async function emblemTextures() {
  const size = 1024;
  const make = () => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = Math.round(size * 1.2);
    const ctx = c.getContext('2d');
    ctx.scale(size / 100, size / 100);
    return { c, ctx };
  };
  const BOOK_COVER = 'M50 83 C41 78 30 77 17 79.5 V98 C30 95.5 41 96.5 50 101.5 C59 96.5 70 95.5 83 98 V79.5 C70 77 59 78 50 83 Z';
  const PAGE_L = 'M50 80.5 C42 76 32 75 20.5 77 V95 C32 93 42 94 50 98.5 Z';
  const PAGE_R = 'M50 80.5 C58 76 68 75 79.5 77 V95 C68 93 58 94 50 98.5 Z';

  const gold = make();
  const g = gold.ctx.createLinearGradient(20, 20, 80, 100);
  g.addColorStop(0, '#fff0b8');
  g.addColorStop(0.45, '#f2c75c');
  g.addColorStop(1, '#a86b14');
  gold.ctx.fillStyle = g;
  gold.ctx.beginPath();
  gold.ctx.arc(50, 57, 14, 0, Math.PI * 2);
  gold.ctx.fill();
  gold.ctx.fill(new Path2D(BOOK_COVER));

  const paint = make();
  const p = paint.ctx;
  p.fillStyle = '#0b1b4f';
  p.beginPath();
  p.arc(50, 57, 11.5, 0, Math.PI * 2);
  p.fill();
  const pg = p.createLinearGradient(0, 76, 0, 99);
  pg.addColorStop(0, '#ffffff');
  pg.addColorStop(1, '#f6e2b8');
  p.fillStyle = pg;
  p.fill(new Path2D(PAGE_L));
  p.fill(new Path2D(PAGE_R));
  p.strokeStyle = '#c98a22';
  p.lineWidth = 0.6;
  p.lineCap = 'round';
  p.beginPath();
  p.moveTo(50, 80.5);
  p.lineTo(50, 98.5);
  for (const dy of [0, 3.6]) {
    p.moveTo(25, 81.5 + dy);
    p.bezierCurveTo(33, 80.5 + dy, 40, 81.5 + dy, 46, 84 + dy);
    p.moveTo(54, 84 + dy);
    p.bezierCurveTo(60, 81.5 + dy, 67, 80.5 + dy, 75, 81.5 + dy);
  }
  p.stroke();
  try {
    await document.fonts.load('700 15px "Space Grotesk Variable"');
  } catch {
    /* fall back to Georgia */
  }
  p.fillStyle = '#ffffff';
  p.font = '700 15px "Space Grotesk Variable", "Segoe UI", sans-serif';
  p.textAlign = 'center';
  p.textBaseline = 'alphabetic';
  p.fillText('28', 50, 62.4);

  const toTex = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { gold: toTex(gold.c), paint: toTex(paint.c) };
}

/** Graduation cap (mortarboard, skull and tassel) sitting on top of the shield. */
function graduationCap(gold, dark, track) {
  const cap = new THREE.Group();
  const skull = new THREE.Mesh(track(new THREE.CylinderGeometry(0.78, 0.7, 0.5, 48, 1, true)), dark);
  skull.position.y = -0.27;
  cap.add(skull);
  const skullBottom = new THREE.Mesh(track(new THREE.CircleGeometry(0.7, 48)), dark);
  skullBottom.rotation.x = Math.PI / 2;
  skullBottom.position.y = -0.52;
  cap.add(skullBottom);
  const board = new THREE.Mesh(track(new THREE.BoxGeometry(2.3, 0.1, 2.3)), gold);
  board.rotation.y = Math.PI / 4;
  cap.add(board);
  const button = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 20)), dark);
  button.position.y = 0.09;
  cap.add(button);
  // Tassel: a cord from the button to the front-right edge, then hanging down.
  const corner = new THREE.Vector3(1.55, 0.06, 0.25);
  const cord = new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0.1, 0), corner), 8, 0.03, 8)), gold);
  cap.add(cord);
  const drop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 8)), gold);
  drop.position.set(corner.x, corner.y - 0.42, corner.z);
  cap.add(drop);
  const tassel = new THREE.Mesh(track(new THREE.ConeGeometry(0.13, 0.42, 16)), gold);
  tassel.position.set(corner.x, corner.y - 0.95, corner.z);
  cap.add(tassel);
  return cap;
}

export async function createCrestScene(canvas, opts) {
  // failIfMajorPerformanceCaveat: no context at all (→ static crest) where the browser itself says
  // WebGL would be drawn in software.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  const lowPower = (navigator.hardwareConcurrency ?? 4) <= 4 || window.matchMedia('(max-width: 640px)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowPower ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0.1, 11);

  // Warm key light for the gold, electric-blue rim and a cyan accent — the brand's lighting.
  const key = new THREE.DirectionalLight(0xfff1d6, 2.2);
  key.position.set(-4, 6, 8);
  const rim = new THREE.DirectionalLight(0x168bff, 3.2);
  rim.position.set(5, -2, -6);
  const accent = new THREE.PointLight(0x35d5ff, 18, 18, 2);
  accent.position.set(-3.5, -2.5, 3.5);
  const fill = new THREE.HemisphereLight(0xdbe9ff, 0x06152e, 0.55);
  scene.add(key, rim, accent, fill);

  const disposables = [envTex, pmrem];
  const track = (x) => {
    disposables.push(x);
    return x;
  };

  // ---- Crest ----
  const crest = new THREE.Group();
  scene.add(crest);

  const gold = track(new THREE.MeshStandardMaterial({ color: 0xd4a843, metalness: 1, roughness: 0.26, envMapIntensity: 1.2 }));
  const outerGeo = track(new THREE.ExtrudeGeometry(shieldShape(0), { depth: 0.34, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 6, curveSegments: 48 }));
  outerGeo.center();
  crest.add(new THREE.Mesh(outerGeo, gold));

  const enamel = track(new THREE.MeshPhysicalMaterial({ color: 0x15307a, metalness: 0.15, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 }));
  const innerGeo = track(new THREE.ExtrudeGeometry(shieldShape(8), { depth: 0.1, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 3, curveSegments: 48 }));
  innerGeo.center();
  const inner = new THREE.Mesh(innerGeo, enamel);
  inner.position.z = 0.26;
  inner.position.y = -0.03;
  crest.add(inner);

  const tex = await emblemTextures();
  track(tex.gold);
  track(tex.paint);
  const emblemGeo = track(new THREE.PlaneGeometry(100 * S, 120 * S));
  const goldFace = new THREE.Mesh(emblemGeo, track(new THREE.MeshStandardMaterial({ map: tex.gold, transparent: true, metalness: 0.9, roughness: 0.28, envMapIntensity: 1.4 })));
  goldFace.position.set(0, 0, 0.42);
  const paintFace = new THREE.Mesh(emblemGeo, track(new THREE.MeshStandardMaterial({ map: tex.paint, transparent: true, metalness: 0.05, roughness: 0.45 })));
  paintFace.position.set(0, 0, 0.43);
  crest.add(goldFace, paintFace);

  const capDark = track(new THREE.MeshStandardMaterial({ color: 0xb07a1c, metalness: 0.85, roughness: 0.38, side: THREE.DoubleSide }));
  const cap = graduationCap(gold, capDark, track);
  cap.position.set(0, 2.55, 0.15);
  cap.rotation.set(0.32, -0.12, 0.04);
  crest.add(cap);

  // ---- Knowledge orbits ----
  const orbitGroup = new THREE.Group();
  scene.add(orbitGroup);
  const ringMat = track(new THREE.MeshBasicMaterial({ color: 0xffc94d, transparent: true, opacity: 0.55 }));
  const ringMat2 = track(new THREE.MeshBasicMaterial({ color: 0x35d5ff, transparent: true, opacity: 0.5 }));
  const beadGeo = track(new THREE.SphereGeometry(0.07, 16, 16));
  const beadMat = track(new THREE.MeshStandardMaterial({ color: 0xf1d48f, emissive: 0xd4a843, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.3 }));
  const orbits = [];
  const ringSpecs = [
    { r: 3.25, tilt: [1.2, 0.2, 0.3], mat: ringMat, speed: 0.35 },
    { r: 3.6, tilt: [1.45, -0.5, -0.2], mat: ringMat2, speed: -0.25 },
  ];
  for (const spec of ringSpecs) {
    const pivot = new THREE.Group();
    pivot.rotation.set(spec.tilt[0], spec.tilt[1], spec.tilt[2]);
    const ringGeo = track(new THREE.TorusGeometry(spec.r, 0.012, 8, 160));
    pivot.add(new THREE.Mesh(ringGeo, spec.mat));
    const bead = new THREE.Mesh(beadGeo, beadMat);
    pivot.add(bead);
    orbitGroup.add(pivot);
    orbits.push({ pivot, bead, speed: spec.speed, r: spec.r });
  }

  // ---- Dust particles ----
  const count = lowPower ? 90 : 180;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 12;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 8;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1;
  }
  const dustGeo = track(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dustMat = track(new THREE.PointsMaterial({ size: 0.035, color: 0x7590ff, transparent: true, opacity: 0.7, depthWrite: false }));
  const dust = new THREE.Points(dustGeo, dustMat);
  scene.add(dust);

  const setTheme = (dark) => {
    dustMat.color.set(dark ? 0x35d5ff : 0x115ceb);
    dustMat.opacity = dark ? 0.6 : 0.35;
    ringMat2.color.set(dark ? 0x35d5ff : 0x115ceb);
    renderer.toneMappingExposure = dark ? 1.1 : 1.0;
  };
  setTheme(opts.dark);

  // ---- Interaction ----
  const target = { x: 0, y: 0 };
  const onPointer = (e) => {
    const r = canvas.getBoundingClientRect();
    target.y = ((e.clientX - (r.left + r.width / 2)) / window.innerWidth) * 1.1;
    target.x = ((e.clientY - (r.top + r.height / 2)) / window.innerHeight) * 0.7;
  };
  const onLeave = () => {
    target.x = 0;
    target.y = 0;
  };
  window.addEventListener('pointermove', onPointer, { passive: true });
  document.addEventListener('pointerleave', onLeave);

  // ---- Sizing ----
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep the crest framed on tall/narrow screens
    camera.position.z = camera.aspect < 0.9 ? 14 : 12;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // Compile the shaders before the first frame — in parallel where the GPU supports it — so the
  // first render does not stall the page.
  await renderer.compileAsync(scene, camera).catch(() => undefined);

  // ---- Frame budget ----
  // Measured in a software-rendered browser (SwiftShader): the first frame blocked the page for
  // 9.6 s and every later one for 0.7–1.1 s, so the whole home page answered clicks about once a
  // second. Watch the real frame rate for a moment; when the device cannot keep up, stop and let
  // the caller show the static crest.
  const BUDGET = { warmupFrames: 3, samples: 30, slowMedianMs: 50, hardFrameMs: 500 };
  let measured = 0;
  let lastAt = 0;
  const intervals = [];
  let budgetDone = typeof opts.onSlow !== 'function';
  let destroyed = false;
  const tooSlow = (now) => {
    if (budgetDone) return false;
    const dt = lastAt ? now - lastAt : 0;
    lastAt = now;
    if (!dt) return false;
    measured += 1;
    if (measured <= BUDGET.warmupFrames) return false;
    if (dt > BUDGET.hardFrameMs) return true;
    intervals.push(dt);
    if (intervals.length < BUDGET.samples) return false;
    budgetDone = true;
    intervals.sort((a, b) => a - b);
    return intervals[intervals.length >> 1] > BUDGET.slowMedianMs;
  };

  // ---- Loop (only while visible) ----
  let visible = true;
  let raf = 0;
  const timer = new THREE.Timer();
  const io = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    if (visible) loop();
  });
  io.observe(canvas);
  const onVis = () => {
    if (!document.hidden) loop();
  };
  document.addEventListener('visibilitychange', onVis);

  function frame() {
    timer.update();
    const t = timer.getElapsed();
    crest.rotation.y += (target.y + Math.sin(t * 0.5) * 0.18 - crest.rotation.y) * 0.05;
    crest.rotation.x += (target.x + Math.sin(t * 0.35) * 0.05 - crest.rotation.x) * 0.05;
    crest.position.y = -0.3 + Math.sin(t * 0.9) * 0.08;
    for (const o of orbits) {
      const a = t * o.speed;
      o.bead.position.set(Math.cos(a) * o.r, Math.sin(a) * o.r, 0);
    }
    orbitGroup.rotation.y = t * 0.06;
    dust.rotation.y = t * 0.015;
    renderer.render(scene, camera);
  }
  function loop() {
    cancelAnimationFrame(raf);
    lastAt = 0; // a pause (off-screen, hidden tab) is not a slow frame
    const step = (now) => {
      if (destroyed || !visible || document.hidden) return;
      if (tooSlow(now)) {
        budgetDone = true;
        opts.onSlow();
        return;
      }
      frame();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  loop();

  const onLost = (e) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    opts.onContextLost();
  };
  canvas.addEventListener('webglcontextlost', onLost);

  return {
    setTheme,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('webglcontextlost', onLost);
      timer.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };
}
