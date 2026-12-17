import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Battery, BatteryCharging, BatteryLow, Crown, ExternalLink, Lock, MapPin, Minus, Pause, Play, Plus, Radio, ShieldCheck, Square, Wifi, WifiOff } from 'lucide-react';
import { Async, Button, Skeleton, errorText } from './ui';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useOnline } from '../lib/live';
import { useToast } from '../lib/toast';

const TILE = 256;
/** The tile server. One constant, so the map test reads the tiles the same way. */
export const TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

/** Web-Mercator position of a point in tile units at `zoom`. */
function project(lat, lng, zoom) {
  const n = 2 ** zoom;
  const rad = (lat * Math.PI) / 180;
  return { x: ((lng + 180) / 360) * n, y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n, n };
}

function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return 'hozirgina';
  if (s < 3600) return `${Math.round(s / 60)} daqiqa oldin`;
  if (s < 86_400) return `${Math.round(s / 3600)} soat oldin`;
  return fmtDateTime(ts);
}

/** The point at a pixel of a map centred on `lat, lng` (inverse Web-Mercator). */
function unproject(left, top, px, py, zoom) {
  const n = 2 ** zoom;
  const x = (left + px) / TILE;
  const y = (top + py) / TILE;
  const lng = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** Accuracy levels — the same as the server's (services/location.ts): «aniq» ≤ 100 m, «o‘rtacha» ≤ 1 km, «past». */
export const ACCURACY_GOOD_M = 100;
export const ACCURACY_FAIR_M = 1000;
export const accuracyLevel = (m) => (m === null || m === undefined || !Number.isFinite(m) ? 'unknown' : m <= ACCURACY_GOOD_M ? 'good' : m <= ACCURACY_FAIR_M ? 'fair' : 'poor');

/**
 * The zoom at which the accuracy circle takes about 40 % of the map's height: a precise point opens close (17), a
 * coarse one far enough to see the whole area it may be in — never a pin that looks exact over a wide guess.
 */
export function fitZoom(lat, accuracyM, height = 320) {
  const acc = Math.max(Number.isFinite(accuracyM) ? accuracyM : 30, 15);
  const metresPerPxAtZero = 156_543.033_92 * Math.cos((lat * Math.PI) / 180);
  const z = Math.floor(Math.log2((metresPerPxAtZero * height * 0.4) / acc));
  return Math.min(17, Math.max(5, z));
}

/**
 * A small map from OpenStreetMap tiles with the child's point and the accuracy circle. No map
 * library is shipped: the few tiles around the point are placed directly. `zone` draws the school's
 * area (a dashed circle); `onPick` makes a click choose a point (the administrator placing the school).
 */
export function TileMap({ lat, lng, accuracyM, height = 320, label, zone, onPick, pin = true, initialZoom }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(640);
  // The inside of the frame (the 1 px border is not map): the point is placed at its exact middle, where the pin is.
  const [boxH, setBoxH] = useState(height - 2);
  const [zoom, setZoom] = useState(() => initialZoom ?? fitZoom(lat, accuracyM, height));
  // Tiles come from the internet; without it only the point and the links are useful.
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => {
      setWidth(Math.max(200, e.contentRect.width));
      setBoxH(Math.max(100, e.contentRect.height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { x, y, n } = project(lat, lng, zoom);
  const left = x * TILE - width / 2;
  const top = y * TILE - boxH / 2;
  const tiles = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + boxH) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      tiles.push({ key: `${tx}:${ty}`, src: TILE_URL(zoom, ((tx % n) + n) % n, ty), left: tx * TILE - left, top: ty * TILE - top });
    }
  }
  const metersPerPx = (156_543.033_92 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const radius = accuracyM ? Math.min(Math.max(accuracyM / metersPerPx, 6), Math.max(width, height)) : 0;
  let ring = null;
  if (zone) {
    const z = project(zone.lat, zone.lng, zoom);
    const r = zone.radiusM / metersPerPx;
    ring = { left: (z.x - x) * TILE + width / 2 - r, top: (z.y - y) * TILE + boxH / 2 - r, size: r * 2 };
  }
  const pick = (e) => {
    const box = ref.current.getBoundingClientRect();
    // The click inside the frame (the border is not map).
    onPick(unproject(left, top, e.clientX - box.left - ref.current.clientLeft, e.clientY - box.top - ref.current.clientTop, zoom));
  };
  // Keyboard: the arrows move the chosen point (the map follows it).
  const nudge = (e) => {
    const step = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key];
    if (!step) return;
    e.preventDefault();
    onPick(unproject(left, top, width / 2 + step[0], boxH / 2 + step[1], zoom));
  };
  return (
    <div className="tile-map" ref={ref} style={{ height }} role="img" aria-label={label} data-lat={lat} data-lng={lng} data-zoom={zoom}>
      {tiles.map((t) => (
        <img
          key={`${zoom}:${t.key}`}
          src={t.src}
          alt=""
          draggable={false}
          loading="lazy"
          style={{ left: t.left, top: t.top }}
          onError={(e) => {
            e.currentTarget.style.visibility = 'hidden';
            setFailed((n) => n + 1);
          }}
        />
      ))}
      {failed > 0 && failed >= tiles.length && (
        <span className="tile-map-offline">{onPick ? 'Xarita rasmlari yuklanmadi — koordinatani quyida qo‘lda kiriting' : 'Xarita rasmlari yuklanmadi — quyidagi tugma bilan xaritada oching'}</span>
      )}
      {ring && <span className="tile-map-zone" style={{ left: ring.left, top: ring.top, width: ring.size, height: ring.size }} aria-hidden />}
      {onPick && <button type="button" className="tile-map-pick" aria-label="Maktab joyini tanlash: xaritada bosing yoki strelkalar bilan siljiting" onClick={pick} onKeyDown={nudge} />}
      {radius > 0 && <span className="tile-map-accuracy" data-level={accuracyLevel(accuracyM)} style={{ width: radius * 2, height: radius * 2 }} aria-hidden />}
      {pin && accuracyLevel(accuracyM) !== 'poor' && (
        // The pin's tip (not its middle) is on the point: the svg is a block and the tip is drawn at its bottom.
        <span className="tile-map-pin" aria-hidden data-testid="map-pin">
          <MapPin size={30} />
        </span>
      )}
      {pin && accuracyLevel(accuracyM) === 'poor' && (
        <span className="tile-map-area" aria-hidden>
          Taxminiy hudud
        </span>
      )}
      <div className="tile-map-zoom">
        <button
          type="button"
          aria-label="Yaqinlashtirish"
          onClick={() => {
            setFailed(0);
            setZoom((z) => Math.min(19, z + 1));
          }}
          disabled={zoom >= 19}
        >
          <Plus size={16} />
        </button>
        <button
          type="button"
          aria-label="Uzoqlashtirish"
          onClick={() => {
            setFailed(0);
            setZoom((z) => Math.max(5, z - 1));
          }}
          disabled={zoom <= 5}
        >
          <Minus size={16} />
        </button>
      </div>
      <a className="tile-map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
        © OpenStreetMap
      </a>
    </div>
  );
}

const SOURCE_LABEL = { telegram: 'Telegram', app: 'mobil ilova', web: 'sayt (brauzer)' };
const clockOf = (ts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
/** How long a sharing session lasts (15 minutes – 12 hours; the child picks). */
export const SHARE_OPTIONS = [
  { minutes: 15, label: '15 daqiqa' },
  { minutes: 30, label: '30 daqiqa' },
  { minutes: 60, label: '1 soat' },
  { minutes: 120, label: '2 soat' },
  { minutes: 240, label: '4 soat' },
  { minutes: 480, label: '8 soat' },
  { minutes: 720, label: '12 soat' },
];
/** The web's own choice: no end — until the child stops it (the parents are told when it stops). */
const FOREVER = 0;
const WEB_SHARE_OPTIONS = [...SHARE_OPTIONS, { minutes: FOREVER, label: 'O‘zim to‘xtatmagunimcha' }];
const untilText = (share) => (share.persistent ? 'siz to‘xtatmaguningizcha' : `${clockOf(share.until)} gacha`);
/** What the homeroom teacher answered about an exit (HA — with permission, going home; YO‘Q — to be checked). */
const EXIT_TEXT = {
  pending: 'sinf rahbari javobi kutilmoqda',
  allowed: 'HA — ruxsat bilan, uyga qaytyapti',
  denied: 'YO‘Q — ruxsatsiz chiqish ehtimoli, tekshirilmoqda',
  returned: 'maktab hududiga qaytdi',
};
const EXIT_BADGE = { pending: 'badge-orange', allowed: 'badge-green', denied: 'badge-red', returned: 'badge-blue' };

/** «11:05 — hududdan chiqdi · HA — ruxsat bilan (Aliyeva Malika)» — the last day's reported exits from the school's area. */
function ZoneExits({ exits, self }) {
  if (!exits?.length) return null;
  return (
    <ul className="lesson-list" aria-label="Maktab hududidan chiqishlar">
      {exits.map((x) => (
        <li key={x.id} className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span>
            <strong>{clockOf(x.exitedAt)}</strong> — {self ? 'hududdan chiqdingiz' : 'hududdan chiqdi'}{' '}
            <span className={`badge ${EXIT_BADGE[x.status] ?? 'badge-blue'}`}>
              {EXIT_TEXT[x.status] ?? x.status}
              {x.status === 'returned' && x.returnedAt ? ` ${clockOf(x.returnedAt)}` : ''}
            </span>
            {x.answeredByName && (x.status === 'allowed' || x.status === 'denied') && <span className="tiny muted"> · sinf rahbari {x.answeredByName}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The phone's (or browser's) own battery reading, never estimated: «Zaryad: 76%» while fresh, «Oxirgi ma’lum
 * qiymat — 76% (14:05)» when old, «Batareya holati mavjud emas» when the device never sent one.
 */
export function BatteryLine({ battery }) {
  if (!battery)
    return (
      <p className="small muted icon-text" style={{ margin: 0 }} data-testid="battery">
        <Battery size={16} aria-hidden /> Batareya holati mavjud emas
      </p>
    );
  const Icon = battery.charging ? BatteryCharging : battery.levelPct <= 20 ? BatteryLow : Battery;
  const from = battery.source === 'web' ? 'brauzer' : 'telefon';
  return (
    <p className="small icon-text" style={{ margin: 0 }} data-testid="battery">
      <Icon size={16} aria-hidden style={battery.levelPct <= 20 && !battery.charging ? { color: 'var(--danger, #c0392b)' } : undefined} />
      {battery.fresh ? (
        <span>
          Zaryad: <strong>{battery.levelPct}%</strong>
          {battery.charging ? ' (quvvatlanmoqda)' : ''} · {from}, {ago(battery.recordedAt)}
        </span>
      ) : (
        <span>
          Oxirgi ma’lum qiymat — <strong>{battery.levelPct}%</strong> ({fmtDateTime(battery.recordedAt)}, {from})
        </span>
      )}
    </p>
  );
}

const GEO_ERRORS = {
  1: 'GPS ruxsati berilmagan — brauzer manzil satridagi qulf belgisidan «Joylashuv»ga ruxsat bering',
  2: 'Joylashuvni aniqlab bo‘lmadi (GPS signali yo‘q yoki qurilmada joylashuv o‘chiq)',
  3: 'GPS javob bermadi — ochiq joyga chiqing yoki qayta urinib ko‘ring',
};

/** Metres between two points (haversine). */
function distanceM(a, b) {
  const R = 6_371_000;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Sends the child's position from this browser while a sharing session started here is on: when they
 * move (at most every 10 s), and about once a minute when standing still — each time from a real GPS fix,
 * so a lost signal shows as an old «last updated» time on the parent's side, never as live.
 */
/**
 * The browser's battery reading (Battery Status API — Chrome/Edge/Android; Safari and Firefox have none: then
 * nothing is sent and the parent sees «Batareya holati mavjud emas»). A device without a battery reports
 * «100%, charging, full now, never empties» — that is not a phone's charge, so it is not sent either.
 */
async function readBattery(manager) {
  const b = await manager;
  if (!b || typeof b.level !== 'number') return null;
  if (b.level === 1 && b.charging && b.chargingTime === 0 && b.dischargingTime === Number.POSITIVE_INFINITY) return null;
  return { levelPct: Math.round(b.level * 100), charging: Boolean(b.charging) };
}

// The browser-sharing status (GPS permission, last sent, weak fix, error) lives here so that the sender, which runs in
// the slim banner at the top of every page, can show the detail on the location page — a different place, so it is not a
// big block on every screen (owner, 2026-12-17). The slim banner stays visible everywhere: the pupil always sees sharing
// is on. Only the active sender writes here.
let shareStatus = { perm: 'prompt', lastSentAt: null, accuracy: null, weak: null, error: null };
const shareStatusSubs = new Set();
function setShareStatus(next) {
  shareStatus = next;
  for (const cb of shareStatusSubs) cb();
}
function subShareStatus(cb) {
  shareStatusSubs.add(cb);
  return () => shareStatusSubs.delete(cb);
}
function useShareStatus() {
  return useSyncExternalStore(subShareStatus, () => shareStatus);
}

/** The sending browser's live status — on the location page (fed by the sender in the top banner). */
export function ShareStatusList() {
  const geo = useShareStatus();
  const online = useOnline();
  return (
    <ul className="status-list small">
      <li className={geo.perm === 'granted' ? 'status-ok' : geo.perm === 'denied' ? 'status-bad' : 'status-wait'}>
        <MapPin size={14} aria-hidden /> GPS: {geo.perm === 'granted' ? 'ruxsat berilgan' : geo.perm === 'denied' ? 'ruxsat berilmagan' : 'ruxsat so‘ralmoqda'}
      </li>
      <li className={online ? 'status-ok' : 'status-bad'}>
        {online ? <Wifi size={14} aria-hidden /> : <WifiOff size={14} aria-hidden />} Internet: {online ? 'bor' : 'yo‘q — joylashuv yuborilmayapti'}
      </li>
      <li className={geo.lastSentAt ? 'status-ok' : 'status-wait'}>
        <Radio size={14} aria-hidden /> Oxirgi yuborilgan: {geo.lastSentAt ? `${ago(geo.lastSentAt)}${geo.accuracy ? ` (aniqlik ±${Math.round(geo.accuracy)} m)` : ''}` : 'hali yuborilmadi'}
      </li>
      {geo.weak !== null && geo.weak !== undefined && (
        <li className="status-bad" role="alert" data-testid="weak-fix">
          Bu qurilma joylashuvni juda noaniq beryapti (±{geo.weak >= 1000 ? `${(geo.weak / 1000).toFixed(1)} km` : `${Math.round(geo.weak)} m`}) — u haqiqiy joyingizni ko‘rsatmaydi va yuborilmadi.
          Telefonda GPS’ni yoqing yoki 28-Global maktab ilovasidan ulashing.
        </li>
      )}
      {geo.error && (
        <li className="status-bad" role="alert">
          {geo.error}
        </li>
      )}
      <li className="muted">Bu sahifa ochiq turganda yuboriladi (telefonda — ilova orqali, u yopiq bo‘lsa ham yuboradi).</li>
    </ul>
  );
}

function useWebSharing(active, onStopped) {
  const qc = useQueryClient();
  const [st, setSt] = useState({ perm: 'prompt', lastSentAt: null, accuracy: null, weak: null, error: null });
  const stopped = useRef(onStopped);
  stopped.current = onStopped;
  const batteryRef = useRef(null);
  useEffect(() => {
    let alive = true;
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((p) => {
        if (!alive) return;
        setSt((s) => ({ ...s, perm: p.state }));
        p.onchange = () => setSt((s) => ({ ...s, perm: p.state }));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!active) return undefined;
    if (!navigator.geolocation) {
      setSt((s) => ({ ...s, error: 'Bu brauzer joylashuvni aniqlay olmaydi' }));
      return undefined;
    }
    let last = { at: 0, lat: null, lng: null, fixAt: 0 };
    let later;
    let reported = null;
    if (!batteryRef.current) batteryRef.current = typeof navigator.getBattery === 'function' ? navigator.getBattery().catch(() => null) : Promise.resolve(null);
    // The parents see the device's state as it is: GPS off / no permission / no fix — only when it changes.
    const report = (gps) => {
      if (reported === gps) return;
      reported = gps;
      api.post('/api/me/location/status', { gps }).catch(() => {
        reported = null;
      });
    };
    const send = async (pos, force) => {
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      const now = Date.now();
      // A fix older than the last one sent (a cached position) is not news.
      if (pos.timestamp && pos.timestamp <= last.fixAt) return;
      // A computer's browser often «knows» only its internet address: kilometres off, another district or city.
      // That is not where the child is — it is not sent; the child is told why.
      if (!Number.isFinite(accuracy) || accuracy > ACCURACY_FAIR_M) {
        setSt((s) => ({ ...s, perm: 'granted', weak: accuracy ?? null }));
        return;
      }
      const moved = last.lat === null ? Number.POSITIVE_INFINITY : distanceM(last, { lat, lng });
      if (!force && moved < 15 && now - last.at < 60_000) return;
      // At most one send every 10 s — but a new place is never dropped: it goes when the 10 s are over.
      if (!force && now - last.at < 10_000) {
        clearTimeout(later);
        later = setTimeout(() => void send(pos, true), 10_000 - (now - last.at));
        return;
      }
      clearTimeout(later);
      last = { at: now, lat, lng, fixAt: pos.timestamp ?? now };
      try {
        const battery = await readBattery(batteryRef.current).catch(() => null);
        // `at` / `sentAt` by this device's clock: the server keeps the fix's own time (a late fix is never «now»).
        await api.post('/api/me/location', { lat, lng, accuracy, at: Math.round(pos.timestamp ?? now), sentAt: Date.now(), source: 'web', battery });
        reported = 'on';
        setSt((s) => ({ ...s, perm: 'granted', lastSentAt: now, accuracy, weak: null, error: null }));
        // The profile card reads the last sent point from this query: keep it in step with what was sent.
        qc.setQueryData(['my-location'], (d) => (d ? { ...d, sharing: { source: 'web', recordedAt: new Date(now).toISOString(), live: true } } : d));
      } catch (e) {
        setSt((s) => ({ ...s, error: errorText(e) }));
        if (e?.code === 'sharing_off' || e?.code === 'location_not_shared') stopped.current?.();
      }
    };
    const fail = (err) => {
      setSt((s) => ({ ...s, error: GEO_ERRORS[err.code] ?? 'Joylashuvni aniqlab bo‘lmadi', perm: err.code === 1 ? 'denied' : s.perm }));
      if (err.code === 1) report('denied');
      else if (err.code === 2) report('unavailable');
    };
    // Always a fresh fix from the device's best source (GPS when there is one) — never one cached minutes ago.
    const opts = { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 };
    const watch = navigator.geolocation.watchPosition((pos) => void send(pos, false), fail, opts);
    // Standing still: a fresh fix about once a minute keeps the parent's map honest.
    const beat = setInterval(() => navigator.geolocation.getCurrentPosition((pos) => void send(pos, true), fail, opts), 60_000);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(beat);
      clearTimeout(later);
    };
  }, [active, qc]);
  // Only the running sender publishes its status; the other (profile) copy of ShareControls must not clear it.
  useEffect(() => {
    if (active) setShareStatus(st);
  }, [active, st]);
  return st;
}

/**
 * The child's sharing session, always visible while on. Under the 2026-12 consent (`parentControlled`) it has
 * no end and only a parent stops or resumes it — the child sees it is on and from which device, nothing to
 * press; a session a parent paused cannot be restarted here. Under an earlier consent: for a chosen time
 * (or «O‘zim to‘xtatmagunimcha»), stopped by the child at any time.
 */
export function ShareControls({ s, startOnly, compact }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [minutes, setMinutes] = useState(60);
  const controlled = Boolean(s?.parentControlled);
  const active = Boolean(s?.share && new Date(s.share.until).getTime() > Date.now());
  const fromHere = active && s.share.source === 'web';
  const set = (d) => qc.setQueryData(['my-location'], d);
  const start = useMutation({
    mutationFn: () => api.post('/api/me/location/share', controlled || minutes === FOREVER ? { persistent: true, source: 'web' } : { minutes, source: 'web' }),
    onSuccess: (d) => {
      set(d);
      toast('Ulashish yoqildi — sahifani ochiq qoldiring');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const stop = useMutation({
    mutationFn: () => api.del('/api/me/location/share'),
    onSuccess: (d) => {
      set(d);
      toast('Ulashish to‘xtatildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  // Only the copy at the top of every page sends (startOnly: the profile card's copy just shows / starts it).
  const geo = useWebSharing(fromHere && !startOnly, () => void qc.invalidateQueries({ queryKey: ['my-location'] }));
  if (!s) return null;
  // The location page: the sender runs in the top banner, so here we only show its detail (or a short note if this
  // browser is not the one sending).
  if (active && startOnly)
    return fromHere ? (
      <ShareStatusList />
    ) : (
      <p className="small" style={{ margin: 0 }}>
        Ulashish yoqilgan — sahifa tepasidagi qatorda ko‘rinib turadi{controlled ? '. Uni faqat ota-onangiz to‘xtatadi.' : ' va o‘sha yerdan boshqariladi.'}
      </p>
    );
  if (active) {
    const names =
      (s.active ?? [])
        .filter((a) => a.canSee)
        .map((a) => a.parentName)
        .join(', ') || 'ota-onangiz';
    return (
      <div className="stack" style={{ gap: 8 }}>
        <div className="share-banner" role="status" aria-live="polite" data-testid="share-banner">
          <Radio size={16} aria-hidden /> Joylashuvingiz {names}ga ulashilmoqda — {controlled ? 'doimiy, faqat ota-onangiz to‘xtatadi' : untilText(s.share)} (
          {SOURCE_LABEL[s.share.source] ?? s.share.source})
          {controlled ? (
            <Lock size={14} aria-label="Faqat ota-onangiz to‘xtatadi" />
          ) : (
            <Button size="sm" variant="danger" icon={<Square size={14} />} loading={stop.isPending} onClick={() => stop.mutate()}>
              To‘xtatish
            </Button>
          )}
        </div>
        {fromHere &&
          !startOnly &&
          (compact ? (
            // On every page: the slim banner only. A problem that stops sending still shows — one line, with the
            // detail a tap away on the location page.
            (geo.error || (geo.weak !== null && geo.weak !== undefined)) && (
              <Link to="/app/profile" className="share-warn small" role="alert" data-testid="share-warn">
                <WifiOff size={14} aria-hidden /> Joylashuv hozir yuborilmayapti — sababini ko‘rish
              </Link>
            )
          ) : (
            // Not compact (e.g. the location page itself): the full status here.
            <ShareStatusList />
          ))}
      </div>
    );
  }
  if (s.paused)
    return (
      <div className="alert alert-info" role="status" data-testid="share-paused">
        <Pause size={16} aria-hidden style={{ flexShrink: 0 }} />
        <span>
          Joylashuv ulashishni {s.paused.byName ?? 'ota-onangiz'} {clockOf(s.paused.at)} da to‘xtatgan — uni faqat ota-onangiz qayta yoqadi.
        </span>
      </div>
    );
  if (!s.sharingAllowed) return null;
  if (controlled)
    return (
      <div className="stack" style={{ gap: 8 }}>
        <p className="small" style={{ margin: 0 }}>
          Rozilik bergansiz: joylashuv ota-onangizga doimiy ulashiladi, uni faqat ular to‘xtatadi. Hozir yuborilmayapti — telefonda 28-Global maktab ilovasini oching (u yopiq bo‘lsa ham yuboradi) yoki
          shu yerda yoqing (sahifa ochiq turganda yuboriladi). Tarix yig‘ilmaydi: faqat oxirgi joy saqlanadi.
        </p>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <Button variant="primary" size="sm" icon={<MapPin size={14} />} loading={start.isPending} disabled={!s.verified} onClick={() => start.mutate()}>
            Shu yerdan yuborishni yoqish
          </Button>
        </div>
        {!s.verified && <span className="small field-error">Avval akkauntingizni SMS kod bilan tasdiqlang (Profil).</span>}
      </div>
    );
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="small" style={{ margin: 0 }}>
        Joylashuvingizni ota-onangizga ulashing — tanlagan vaqtingiz tugagach yoki «To‘xtatish»ni bossangiz to‘xtaydi; «O‘zim to‘xtatmagunimcha» tanlansa, o‘z-o‘zidan o‘chmaydi. Brauzer joylashuvga
        ruxsat so‘raydi — «Ruxsat berish»ni bosing. Tarix yig‘ilmaydi: faqat oxirgi joy saqlanadi.
      </p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <select className="select" style={{ width: 'auto' }} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Ulashish muddati">
          {WEB_SHARE_OPTIONS.map((o) => (
            <option key={o.minutes} value={o.minutes}>
              {o.label}
            </option>
          ))}
        </select>
        <Button variant="primary" size="sm" icon={<MapPin size={14} />} loading={start.isPending} disabled={!s.verified} onClick={() => start.mutate()}>
          Ulashishni boshlash
        </Button>
      </div>
      {!s.verified && <span className="small field-error">Avval akkauntingizni SMS kod bilan tasdiqlang (Profil).</span>}
    </div>
  );
}

const mapLinks = (lat, lng) => [
  { label: 'Yandex Xaritalar', href: `https://yandex.uz/maps/?pt=${lng},${lat}&z=17&l=map` },
  { label: 'Google Maps', href: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` },
];

const fmtAccuracy = (m) => (m === null || m === undefined ? 'noma’lum' : m >= 1000 ? `±${(m / 1000).toFixed(1)} km` : `±${Math.round(m)} m`);
const ACCURACY_TEXT = {
  good: ['aniq', 'status-ok'],
  fair: ['o‘rtacha — bir necha ko‘cha atrofida', 'status-wait'],
  poor: ['past — faqat taxminiy hudud, aniq nuqta ma’lum emas', 'status-bad'],
  unknown: ['telefon aniqlikni aytmadi', 'status-wait'],
};
const GPS_TEXT = {
  on: ['yoqilgan', 'status-ok'],
  off: ['o‘chirilgan — yangi joylashuv kelmaydi', 'status-bad'],
  denied: ['ilovaga joylashuv ruxsati berilmagan — yangi joylashuv kelmaydi', 'status-bad'],
  unavailable: ['signal yo‘q — telefon joyni aniqlay olmayapti', 'status-bad'],
};
/** The device reached the server within this time: «aloqada». */
const CONTACT_FRESH_MS = 3 * 60_000;

/**
 * What the parent needs to trust the point: is it the current place or the last known one, its exact coordinates,
 * how precise it is, when the phone took it, and how the phone's GPS and connection are — all as the phone said,
 * nothing guessed.
 */
function PositionFacts({ position, device }) {
  const level = position.accuracyLevel ?? accuracyLevel(position.accuracyM);
  const [accLabel, accClass] = ACCURACY_TEXT[level] ?? ACCURACY_TEXT.unknown;
  const coords = `${position.lat.toFixed(6)}, ${position.lng.toFixed(6)}`;
  const toast = useToast();
  const contactAge = device?.lastContactAt ? Date.now() - new Date(device.lastContactAt).getTime() : null;
  const [gpsLabel, gpsClass] = device?.gps ? GPS_TEXT[device.gps] : ['ma’lum emas', 'status-wait'];
  return (
    <ul className="status-list small" data-testid="position-facts">
      <li className={position.live ? 'status-ok' : 'status-bad'} data-testid="position-state">
        <MapPin size={14} aria-hidden /> {position.live ? 'Joriy joylashuv' : 'Oxirgi ma’lum joylashuv — hozirgi joy emas'}
      </li>
      <li>
        Koordinatalar: <code data-testid="position-coords">{coords}</code>{' '}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() =>
            navigator.clipboard
              ?.writeText(coords)
              .then(() => toast('Koordinatalar nusxalandi'))
              .catch(() => undefined)
          }
        >
          Nusxalash
        </button>
      </li>
      <li className={accClass} data-testid="position-accuracy">
        Aniqlik: <strong>{fmtAccuracy(position.accuracyM)}</strong> — {accLabel}
      </li>
      <li>
        Telefon olgan vaqt: <strong>{fmtDateTime(position.recordedAt)}</strong> ({ago(position.recordedAt)}) · {SOURCE_LABEL[position.source] ?? position.source}
      </li>
      {device && (
        <li className={gpsClass} data-testid="position-gps">
          GPS: {gpsLabel}
          {device.gpsAt && device.gps !== 'on' ? ` (${fmtDateTime(device.gpsAt)} dan)` : ''}
        </li>
      )}
      {device && (
        <li className={contactAge !== null && contactAge <= CONTACT_FRESH_MS ? 'status-ok' : 'status-bad'} data-testid="position-contact">
          {contactAge !== null && contactAge <= CONTACT_FRESH_MS ? <Wifi size={14} aria-hidden /> : <WifiOff size={14} aria-hidden />}{' '}
          {contactAge === null
            ? 'Telefon hali aloqaga chiqmagan'
            : contactAge <= CONTACT_FRESH_MS
              ? 'Telefon aloqada'
              : `Oxirgi aloqa: ${ago(device.lastContactAt)} — telefon o‘chgan, internet yo‘q yoki ilova yopilgan bo‘lishi mumkin`}
        </li>
      )}
    </ul>
  );
}

/** The parent's «Joylashuv» section for one of their own children. */
export function ParentLocation({ studentId, childName }) {
  const qc = useQueryClient();
  const toast = useToast();
  const online = useOnline();
  const key = ['location', studentId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get(`/api/parent/children/${studentId}/location`),
    // While the child shares, the point follows them without reloading the page.
    refetchInterval: (query) => (query.state.data?.consent?.status === 'active' ? 15_000 : query.state.data?.consent?.status === 'requested' ? 30_000 : false),
  });
  const ask = useMutation({
    mutationFn: () => api.post(`/api/parent/children/${studentId}/location`),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      toast('So‘rov farzandingizga yuborildi');
    },
  });
  const stop = useMutation({
    mutationFn: () => api.del(`/api/parent/children/${studentId}/location`),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      toast('To‘xtatildi');
    },
  });
  // Only a parent pauses (and resumes) the child's sharing; the child is told and sees it.
  const pause = useMutation({
    mutationFn: () => api.post(`/api/parent/children/${studentId}/location/pause`),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      toast('Ulashish to‘xtatildi — farzandingizga xabar berildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const resume = useMutation({
    mutationFn: () => api.post(`/api/parent/children/${studentId}/location/resume`),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      toast('Ulashish qayta yoqildi — farzandingiz telefonida ilovani ochsa, joylashuv keladi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Async q={q} skeleton={<Skeleton h={320} />}>
      {(d) => {
        const r = d.requirements;
        const st = d.consent?.status;
        const blocked = !r.parentVerified ? (
          <span>
            Avval akkauntingizni SMS kod bilan tasdiqlang: <Link to="/app/profile">Profil</Link>.
          </span>
        ) : !r.childVerified ? (
          <span>Farzandingiz akkaunti hali tasdiqlanmagan — u o‘z profilida SMS kod bilan tasdiqlasin.</span>
        ) : !r.premium ? (
          <span>
            Jonli lokatsiya Premium obunada ishlaydi. <Link to="/app/premium">Tariflar</Link>
          </span>
        ) : null;
        return (
          <section className="card stack" aria-labelledby="loc-title">
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2 id="loc-title" className="icon-text">
                <MapPin size={18} aria-hidden /> Jonli lokatsiya
              </h2>
              {st === 'active' ? (
                d.position?.live ? (
                  <span className="badge badge-green">
                    <Radio size={12} aria-hidden /> jonli
                  </span>
                ) : (
                  <span className="badge badge-blue">rozilik bor</span>
                )
              ) : st === 'requested' ? (
                <span className="badge badge-orange">kutilmoqda</span>
              ) : null}
            </div>
            {blocked && (
              <div className="alert alert-gold" role="status">
                {r.premium ? <BadgeCheck size={18} aria-hidden style={{ flexShrink: 0 }} /> : <Crown size={18} aria-hidden style={{ flexShrink: 0 }} />}
                {blocked}
              </div>
            )}
            {st === 'active' && !blocked && d.zoneExits?.some((x) => x.status === 'pending') && (
              <div className="alert alert-gold" role="status">
                <MapPin size={18} aria-hidden style={{ flexShrink: 0 }} />
                <span>{childName ?? 'Farzandingiz'} maktab hududidan chiqdi — sinf rahbariga xabar berildi, uning javobi (HA yoki YO‘Q) sizga darhol keladi.</span>
              </div>
            )}
            {st === 'active' && !blocked && d.zoneExits?.some((x) => x.status === 'denied') && (
              <div className="alert alert-error" role="alert">
                <MapPin size={18} aria-hidden style={{ flexShrink: 0 }} />
                <span>Sinf rahbari bu chiqishni ruxsatsiz chiqish ehtimoli sifatida tekshirmoqda. Iltimos, maktab bilan bog‘laning.</span>
              </div>
            )}
            {st === 'active' && !blocked && d.zone && (
              <div className="stack" style={{ gap: 6 }}>
                <p className="small" style={{ margin: 0 }}>
                  Maktab hududi: radius <strong>{d.zone.radiusM} m</strong> ({d.zone.hours}). Shu vaqtda farzandingiz hududdan aniq chiqsa, sinf rahbariga xabar boradi va uning javobi sizga keladi.
                </p>
                <ZoneExits exits={d.zoneExits} />
              </div>
            )}
            {st === 'active' && !blocked && d.paused && (
              <div className="alert alert-info" role="status" data-testid="parent-paused">
                <Pause size={18} aria-hidden style={{ flexShrink: 0 }} />
                <span>
                  Ulashishni {d.paused.byName ?? 'ota-ona'} {fmtDateTime(d.paused.at)} da to‘xtatgan. Farzandingiz o‘zi qayta yoqa olmaydi
                  {d.controls?.canResume ? ' — «Qayta yoqish»ni bosing.' : '.'}
                </span>
              </div>
            )}
            {st === 'active' && !blocked && d.position && (
              <>
                {!online && (
                  <div className="alert alert-gold" role="status">
                    <WifiOff size={18} aria-hidden style={{ flexShrink: 0 }} />
                    <span>Sizda internet yo‘q — xaritada {fmtDateTime(d.position.recordedAt)} dagi oxirgi ma’lum joy. Internet qaytganda o‘zi yangilanadi.</span>
                  </div>
                )}
                <TileMap
                  // A new accuracy level opens the map at the zoom that fits it (an area wide, a precise point close).
                  key={accuracyLevel(d.position.accuracyM)}
                  lat={d.position.lat}
                  lng={d.position.lng}
                  accuracyM={d.position.accuracyM}
                  zone={d.zone}
                  label={`${childName ?? 'Farzand'}: ${d.position.live ? 'joriy joylashuv' : 'oxirgi ma’lum joylashuv (hozirgi emas)'} xaritada`}
                />
                <PositionFacts position={d.position} device={d.device} />
                {d.share && (
                  <p className="small" style={{ margin: 0 }}>
                    {d.parentControlled
                      ? `Doimiy ulashilmoqda (${SOURCE_LABEL[d.share.source] ?? d.share.source}) — farzandingiz o‘zi to‘xtata olmaydi, faqat ota-ona to‘xtatadi. Telefon 30 daqiqa jim qolsa, sizga xabar keladi.`
                      : d.share.persistent
                        ? `Farzandingiz doimiy ulashmoqda — o‘zi to‘xtatmaguncha (${SOURCE_LABEL[d.share.source] ?? d.share.source}). To‘xtatsa, sizga xabar keladi.`
                        : `Farzandingiz ${clockOf(d.share.until)} gacha ulashmoqda (${SOURCE_LABEL[d.share.source] ?? d.share.source}).`}
                  </p>
                )}
                <div className="row">
                  {mapLinks(d.position.lat, d.position.lng).map((l) => (
                    <a key={l.label} className="btn btn-sm btn-ghost" href={l.href} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={15} aria-hidden /> {l.label}
                    </a>
                  ))}
                </div>
              </>
            )}
            {st === 'active' && !blocked && !d.position && !d.paused && (
              <p className="small" style={{ margin: 0 }}>
                {d.share
                  ? `${d.parentControlled ? 'Ulashish doimiy yoqilgan' : `Farzandingiz ${d.share.persistent ? 'doimiy (o‘zi to‘xtatmaguncha)' : `${clockOf(d.share.until)} gacha`} ulashishni yoqdi`} — birinchi joylashuv kelishini kuting (telefonda ilova ochilishi, GPS va internet kerak).`
                  : 'Farzandingiz rozilik bergan, lekin hozir joylashuvi yuborilmayapti. U telefonda ilovani yoki saytni ochganda, yoki Telegram botda «jonli joylashuv» yuborganda ko‘rinadi.'}
              </p>
            )}
            {st === 'active' && !blocked && (d.position || d.share || d.battery) && <BatteryLine battery={d.battery} />}
            {st === 'requested' && (
              <p className="small" style={{ margin: 0 }}>
                So‘rov yuborildi ({fmtDateTime(d.consent.requestedAt)}). Farzandingiz o‘z akkauntida rozilik berishi kerak.
              </p>
            )}
            {(!st || st === 'declined' || st === 'revoked') && (
              <>
                {st === 'declined' && (
                  <p className="small muted" style={{ margin: 0 }}>
                    Oldingi so‘rov rad etilgan.
                  </p>
                )}
                {st === 'revoked' && (
                  <p className="small muted" style={{ margin: 0 }}>
                    Ulashish to‘xtatilgan.
                  </p>
                )}
                <p className="small" style={{ margin: 0 }}>
                  Farzandingizga so‘rov yuboriladi. U roziligini bergach va ulashishni yoqqach, uning oxirgi joylashuvi faqat sizga ko‘rinadi.
                </p>
                <details className="small">
                  <summary>Rozilik shartlari</summary>
                  <p style={{ marginBottom: 0 }}>{d.consentText}</p>
                </details>
              </>
            )}
            {(ask.error || stop.error) && (
              <div className="alert alert-error" role="alert">
                {errorText(ask.error ?? stop.error)}
              </div>
            )}
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {(!st || st === 'declined' || st === 'revoked') && (
                <Button variant="primary" icon={<ShieldCheck size={16} aria-hidden />} loading={ask.isPending} disabled={Boolean(blocked)} onClick={() => ask.mutate()}>
                  Rozilik so‘rash
                </Button>
              )}
              {st === 'active' && d.controls?.canPause && (
                <Button size="sm" icon={<Pause size={14} aria-hidden />} loading={pause.isPending} onClick={() => pause.mutate()}>
                  Ulashishni to‘xtatish
                </Button>
              )}
              {st === 'active' && d.controls?.canResume && (
                <Button size="sm" variant="primary" icon={<Play size={14} aria-hidden />} loading={resume.isPending} onClick={() => resume.mutate()}>
                  {d.paused ? 'Qayta yoqish' : 'Ulashishni yoqish'}
                </Button>
              )}
              {(st === 'requested' || st === 'active') && (
                <Button variant="danger" size="sm" icon={<Square size={14} aria-hidden />} loading={stop.isPending} onClick={() => stop.mutate()}>
                  {st === 'requested' ? 'So‘rovni bekor qilish' : 'Kuzatishni butunlay bekor qilish'}
                </Button>
              )}
            </div>
            {st === 'active' && (
              <p className="tiny muted" style={{ margin: 0 }}>
                «Ulashishni to‘xtatish» — vaqtincha (keyin qayta yoqasiz); «Kuzatishni butunlay bekor qilish» — rozilik tugaydi, qayta so‘rash kerak bo‘ladi.
              </p>
            )}
          </section>
        );
      }}
    </Async>
  );
}

/** What the child is asked, word for word (the server sends the same text). */
const REQUEST_TITLE = 'Ota-onam joylashuvimni ko‘rishiga ruxsat berish';

/**
 * The student's «Joylashuv» card: answer requests, see who can see. Under the 2026-12 consent the sharing
 * starts by itself and only a parent stops it (nothing to stop here); under an earlier one — stop at any time.
 */
export function StudentLocationCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['my-location'], queryFn: () => api.get('/api/me/location') });
  const done = (msg) => (d) => {
    qc.setQueryData(['my-location'], d);
    toast(msg);
  };
  const answer = useMutation({
    mutationFn: ({ id, accept }) => api.post(`/api/me/location/consents/${id}/${accept ? 'accept' : 'decline'}`, accept ? { source: 'web' } : undefined),
    onSuccess: (d, v) => {
      done(v.accept ? 'Rozilik berildi — joylashuv ota-onangizga ulashiladi (brauzer ruxsat so‘raydi)' : 'Rad etildi')(d);
      // The consent is given: the browser's own permission is asked right away (the sharing it started is
      // sent from the banner at the top of the page while a page is open).
      if (v.accept && navigator.geolocation)
        navigator.geolocation.getCurrentPosition(
          () => undefined,
          () => undefined,
          { maximumAge: 600_000, timeout: 30_000 },
        );
    },
  });
  const revokeOne = useMutation({ mutationFn: (id) => api.del(`/api/me/location/consents/${id}`), onSuccess: done('To‘xtatildi') });
  const revokeAll = useMutation({ mutationFn: () => api.del('/api/me/location'), onSuccess: done('Hammasi to‘xtatildi, joylashuv o‘chirildi') });
  const err = answer.error ?? revokeOne.error ?? revokeAll.error;
  const controlled = Boolean(q.data?.parentControlled);
  return (
    <section className="card stack" aria-labelledby="my-loc-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="my-loc-title" className="icon-text">
          <MapPin size={18} aria-hidden /> Joylashuv
        </h2>
        {q.data?.sharing?.live ? <span className="badge badge-green">ulashilmoqda</span> : q.data?.active.length ? <span className="badge badge-blue">rozilik bor</span> : null}
      </div>
      <Async q={q} skeleton={<Skeleton h={90} />}>
        {(s) => (
          <>
            {s.requests.length === 0 && s.active.length === 0 && (
              <p className="small" style={{ margin: 0 }}>
                Hech kim joylashuvingizni ko‘rmaydi. Ota-onangiz so‘rov yuborsa, shu yerda ko‘rinadi.
              </p>
            )}
            {s.requests.map((r) => (
              <div key={r.id} className="alert alert-info stack" style={{ gap: 8 }} role="status">
                <strong>{s.requestTitle ?? REQUEST_TITLE}</strong>
                <span>
                  <strong>{r.parentName}</strong> joylashuvingizni ko‘rishni so‘radi.
                </span>
                <span className="small">{s.consentText}</span>
                <span className="row">
                  <Button size="sm" variant="primary" loading={answer.isPending} onClick={() => answer.mutate({ id: r.id, accept: true })}>
                    Roziman
                  </Button>
                  <Button size="sm" variant="ghost" loading={answer.isPending} onClick={() => answer.mutate({ id: r.id, accept: false })}>
                    Rad etish
                  </Button>
                </span>
              </div>
            ))}
            {s.active.length > 0 && (
              <ul className="lesson-list">
                {s.active.map((a) => (
                  <li key={a.id} className="row-between">
                    <span>
                      <strong>{a.parentName}</strong>
                      <span className="tiny muted"> · {a.canSee ? 'ko‘ra oladi' : 'hozir ko‘ra olmaydi (Premium yo‘q)'}</span>
                    </span>
                    {!controlled && (
                      <Button size="sm" variant="ghost" loading={revokeOne.isPending} onClick={() => revokeOne.mutate(a.id)}>
                        To‘xtatish
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {s.active.length > 0 && s.zone && (
              <div className="stack" style={{ gap: 6 }}>
                <p className="small" style={{ margin: 0 }}>
                  Maktab hududi: radius <strong>{s.zone.radiusM} m</strong> ({s.zone.hours}). Shu vaqtda hududdan chiqsangiz, sinf rahbaringizga faqat chiqqan vaqtingiz va o‘sha nuqta haqida xabar
                  boradi; uning javobi ota-onangizga va shu yerga keladi.
                </p>
                <ZoneExits exits={s.zoneExits} self />
              </div>
            )}
            {s.active.length > 0 && (
              <>
                <ShareControls s={s} startOnly />
                <p className="small" style={{ margin: 0 }}>
                  {s.sharing
                    ? `Oxirgi yuborilgan joylashuv: ${ago(s.sharing.recordedAt)} (${SOURCE_LABEL[s.sharing.source] ?? s.sharing.source})${s.sharing.live ? '' : ', hozir jonli emas'}.`
                    : 'Hozir joylashuv yuborilmayapti.'}{' '}
                  Boshqa yo‘llar: mobil ilovadagi «Joylashuv» ekrani yoki Telegram botda 📎 → «Joylashuv» → «Jonli joylashuvni ulashish».
                </p>
                {controlled ? (
                  <p className="small muted icon-text" style={{ margin: 0 }} data-testid="parent-controls-note">
                    <Lock size={14} aria-hidden /> Rozilik shartiga ko‘ra ulashishni faqat ota-onangiz to‘xtatadi yoki qayta yoqadi. Ulashish yoqilganini doim shu yerda va sahifa tepasida ko‘rasiz.
                  </p>
                ) : (
                  <div>
                    <Button variant="danger" size="sm" loading={revokeAll.isPending} onClick={() => revokeAll.mutate()}>
                      Hammasini to‘xtatish va o‘chirish
                    </Button>
                  </div>
                )}
              </>
            )}
            {err && (
              <div className="alert alert-error" role="alert">
                {errorText(err)}
              </div>
            )}
          </>
        )}
      </Async>
    </section>
  );
}

/**
 * On every page of a student: while sharing, the sharing itself — always visible, with «To‘xtatish» (and
 * from here the browser keeps sending); otherwise a slim reminder of consents and requests.
 */
export function LocationBanner() {
  const q = useQuery({ queryKey: ['my-location'], queryFn: () => api.get('/api/me/location'), refetchInterval: 60_000 });
  const n = q.data?.active.length ?? 0;
  const pending = q.data?.requests.length ?? 0;
  if (q.data?.share && new Date(q.data.share.until).getTime() > Date.now()) return <ShareControls s={q.data} compact />;
  if (!n && !pending) return null;
  if (!pending && q.data?.paused)
    return (
      <Link to="/app/profile" className="location-banner">
        <Pause size={16} aria-hidden />
        <span>Joylashuv ulashishni {q.data.paused.byName ?? 'ota-onangiz'} to‘xtatgan — batafsil</span>
      </Link>
    );
  return (
    <Link to="/app/profile" className={`location-banner${q.data?.sharing?.live ? ' is-live' : ''}`}>
      <MapPin size={16} aria-hidden />
      <span>
        {pending
          ? `Joylashuv so‘rovi: «${q.data?.requestTitle ?? REQUEST_TITLE}»${pending > 1 ? ` (${pending} ta)` : ''} — javob berish`
          : q.data?.sharing?.live
            ? `Joylashuvingiz hozir ${n} ta ota-onaga ko‘rinmoqda — boshqarish`
            : `Joylashuvga rozilik: ${n} ta ota-ona — boshqarish`}
      </span>
    </Link>
  );
}
