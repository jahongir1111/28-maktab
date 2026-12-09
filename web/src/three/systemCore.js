/**
 * «System Core» — the control centre's 3D health orb (Three.js, loaded lazily, owner's dashboard only).
 * - A glassy core whose colour and pulse follow the AI System Health score (green / amber / red)
 * - One node per school on a sphere around it, coloured by the school's status (real data, at most 64 nodes)
 * - An orbit ring whose bead travels faster when the server answers more requests per minute
 * - Pointer tilt, idle drift; renders only while visible; a frame budget hands back to the CSS orb on weak GPUs
 * - All GPU resources are disposed in destroy()
 */
import * as THREE from 'three';

const STATUS_COLOR = {
  active: 0x35d5ff,
  approved: 0x9b87ff,
  suspended: 0xffb547,
  pending: 0x9b87ff,
  under_review: 0x9b87ff,
  rejected: 0x5b6b86,
  archived: 0x5b6b86,
};
const HEALTH = (score) => (score >= 85 ? 0x3ddc97 : score >= 60 ? 0xffc94d : 0xff6b6b);

/** Even points on a sphere (Fibonacci lattice): the schools' places around the core. */
function lattice(n, r) {
  const pts = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / Math.max(1, n - 1)) * 2;
    const rad = Math.sqrt(1 - y * y);
    const a = golden * i;
    pts.push(new THREE.Vector3(Math.cos(a) * rad * r, y * r, Math.sin(a) * rad * r));
  }
  return pts;
}

export function createSystemCore(canvas, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  const lowPower = (navigator.hardwareConcurrency ?? 4) <= 4 || window.matchMedia('(max-width: 640px)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowPower ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0.2, 9);
  const disposables = [];
  const track = (x) => {
    disposables.push(x);
    return x;
  };

  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-3, 5, 6);
  const rim = new THREE.DirectionalLight(0x7c5cff, 2.4);
  rim.position.set(4, -2, -5);
  const fill = new THREE.HemisphereLight(0xdbe9ff, 0x06152e, 0.7);
  scene.add(key, rim, fill);

  const world = new THREE.Group();
  scene.add(world);

  // ---- Core: inner glow + glass shell + wire cage ----
  const coreMat = track(new THREE.MeshStandardMaterial({ color: HEALTH(opts.score ?? 100), emissive: HEALTH(opts.score ?? 100), emissiveIntensity: 0.65, roughness: 0.35, metalness: 0.1 }));
  const core = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.78, 3)), coreMat);
  world.add(core);
  const shellMat = track(new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1 }));
  const shell = new THREE.Mesh(track(new THREE.IcosahedronGeometry(1.15, 2)), shellMat);
  world.add(shell);
  const cageMat = track(new THREE.LineBasicMaterial({ color: 0x5aa9ff, transparent: true, opacity: 0.45 }));
  const cage = new THREE.LineSegments(track(new THREE.WireframeGeometry(track(new THREE.IcosahedronGeometry(1.42, 1)))), cageMat);
  world.add(cage);

  // ---- Orbit ring with a travelling bead (requests per minute) ----
  const ringMat = track(new THREE.MeshBasicMaterial({ color: 0x35d5ff, transparent: true, opacity: 0.35 }));
  const ring = new THREE.Mesh(track(new THREE.TorusGeometry(2.05, 0.012, 8, 160)), ringMat);
  ring.rotation.x = Math.PI / 2.4;
  world.add(ring);
  const beadMat = track(new THREE.MeshBasicMaterial({ color: 0x9b87ff }));
  const bead = new THREE.Mesh(track(new THREE.SphereGeometry(0.06, 16, 16)), beadMat);
  ring.add(bead);

  // ---- Schools: nodes on a sphere, faint links to the core for the active ones ----
  const nodes = new THREE.Group();
  world.add(nodes);
  const nodeGeo = track(new THREE.SphereGeometry(0.075, 14, 14));
  const nodeMats = new Map();
  const matFor = (status) => {
    const c = STATUS_COLOR[status] ?? 0x9db1d0;
    if (!nodeMats.has(c)) nodeMats.set(c, track(new THREE.MeshBasicMaterial({ color: c })));
    return nodeMats.get(c);
  };
  const linkMat = track(new THREE.LineBasicMaterial({ color: 0x35d5ff, transparent: true, opacity: 0.16 }));
  let linkGeo = null;
  let links = null;
  function setSchools(list) {
    for (const child of [...nodes.children]) nodes.remove(child);
    if (links) {
      world.remove(links);
      linkGeo?.dispose();
    }
    const shown = (list ?? []).slice(0, 64);
    const pts = lattice(Math.max(shown.length, 1), 2.6);
    const segs = [];
    shown.forEach((s, i) => {
      const m = new THREE.Mesh(nodeGeo, matFor(s.status));
      m.position.copy(pts[i]);
      nodes.add(m);
      if (s.status === 'active') segs.push(0, 0, 0, pts[i].x, pts[i].y, pts[i].z);
    });
    linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    links = new THREE.LineSegments(linkGeo, linkMat);
    world.add(links);
  }
  setSchools(opts.schools);

  // ---- Dust ----
  const dustGeo = track(new THREE.BufferGeometry());
  const dustN = lowPower ? 160 : 320;
  const dust = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) {
    const r = 3.2 + Math.random() * 2.2;
    const a = Math.random() * Math.PI * 2;
    const y = (Math.random() - 0.5) * 3;
    dust.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
  }
  dustGeo.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
  const dustMat = track(new THREE.PointsMaterial({ color: 0x9db1d0, size: 0.02, transparent: true, opacity: 0.55 }));
  const dustPts = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPts);

  let score = opts.score ?? 100;
  let perMinute = opts.perMinute ?? 0;
  function setHealth(next) {
    score = next;
    const c = HEALTH(score);
    coreMat.color.setHex(c);
    coreMat.emissive.setHex(c);
  }
  function setTheme(dark) {
    cageMat.color.setHex(dark ? 0x5aa9ff : 0x115ceb);
    dustMat.color.setHex(dark ? 0x9db1d0 : 0x55678a);
    shellMat.opacity = dark ? 0.16 : 0.22;
  }
  setTheme(opts.dark ?? false);

  // ---- Size ----
  const ro = new ResizeObserver(() => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  });
  ro.observe(canvas);

  // ---- Pointer tilt ----
  const target = { x: 0, y: 0 };
  const onPointer = (e) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    target.y = ((e.clientX - r.left) / r.width - 0.5) * 0.6;
    target.x = ((e.clientY - r.top) / r.height - 0.5) * 0.35;
  };
  const onLeave = () => {
    target.x = 0;
    target.y = 0;
  };
  canvas.addEventListener('pointermove', onPointer);
  canvas.addEventListener('pointerleave', onLeave);

  // ---- Frame budget (as in crestScene): weak or software GPUs get the CSS orb back ----
  const BUDGET = { warmupFrames: 3, samples: 30, slowMedianMs: 50, hardFrameMs: 500 };
  let measured = 0;
  let lastAt = 0;
  const intervals = [];
  let budgetDone = typeof opts.onSlow !== 'function';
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

  let destroyed = false;
  let visible = true;
  let raf = 0;
  const timer = new THREE.Timer();
  let beadAngle = 0;
  function frame() {
    timer.update();
    const t = timer.getElapsed();
    const dt = Math.min(0.05, timer.getDelta());
    world.rotation.y += (target.y + t * 0.12 - world.rotation.y) * 0.04;
    world.rotation.x += (target.x + Math.sin(t * 0.3) * 0.08 - world.rotation.x) * 0.04;
    // The pulse: calm when healthy, quicker when something is wrong.
    const rate = score >= 85 ? 1.6 : score >= 60 ? 2.6 : 4.2;
    const pulse = 1 + Math.sin(t * rate) * 0.045;
    core.scale.setScalar(pulse);
    coreMat.emissiveIntensity = 0.5 + (Math.sin(t * rate) + 1) * 0.18;
    cage.rotation.y = -t * 0.18;
    cage.rotation.z = t * 0.07;
    nodes.rotation.y = t * 0.05;
    if (links) links.rotation.y = nodes.rotation.y;
    beadAngle += dt * (0.4 + Math.min(4, perMinute / 30));
    bead.position.set(Math.cos(beadAngle) * 2.05, Math.sin(beadAngle) * 2.05, 0);
    dustPts.rotation.y = t * 0.012;
    renderer.render(scene, camera);
  }
  function loop() {
    cancelAnimationFrame(raf);
    lastAt = 0;
    const step = (now) => {
      if (destroyed || !visible || document.hidden) return;
      if (tooSlow(now)) {
        budgetDone = true;
        opts.onSlow?.();
        return;
      }
      frame();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  const io = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    if (visible) loop();
  });
  io.observe(canvas);
  const onVis = () => {
    if (!document.hidden) loop();
  };
  document.addEventListener('visibilitychange', onVis);
  const onLost = (e) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    opts.onContextLost?.();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  loop();

  return {
    update(next) {
      if (typeof next.score === 'number') setHealth(next.score);
      if (typeof next.perMinute === 'number') perMinute = next.perMinute;
      if (Array.isArray(next.schools)) setSchools(next.schools);
    },
    setTheme,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      canvas.removeEventListener('pointermove', onPointer);
      canvas.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('webglcontextlost', onLost);
      timer.dispose();
      linkGeo?.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };
}
