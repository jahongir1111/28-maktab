import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Crown, ExternalLink, MapPin, Minus, Plus, Radio, ShieldCheck, Square, Wifi, WifiOff } from 'lucide-react';
import { Async, Button, Skeleton, errorText } from './ui';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useOnline } from '../lib/live';
import { useToast } from '../lib/toast';

const TILE = 256;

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

/**
 * A small map from OpenStreetMap tiles with the child's point and the accuracy circle. No map
 * library is shipped: the few tiles around the point are placed directly.
 */
export function TileMap({ lat, lng, accuracyM, height = 320, label }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(640);
  const [zoom, setZoom] = useState(16);
  // Tiles come from the internet; without it only the point and the links are useful.
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { x, y, n } = project(lat, lng, zoom);
  const left = x * TILE - width / 2;
  const top = y * TILE - height / 2;
  const tiles = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      tiles.push({ key: `${tx}:${ty}`, src: `https://tile.openstreetmap.org/${zoom}/${((tx % n) + n) % n}/${ty}.png`, left: tx * TILE - left, top: ty * TILE - top });
    }
  }
  const metersPerPx = (156_543.033_92 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const radius = accuracyM ? Math.min(Math.max(accuracyM / metersPerPx, 6), Math.max(width, height)) : 0;
  return (
    <div className="tile-map" ref={ref} style={{ height }} role="img" aria-label={label}>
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
      {failed > 0 && failed >= tiles.length && <span className="tile-map-offline">Xarita rasmlari yuklanmadi — quyidagi tugma bilan xaritada oching</span>}
      {radius > 0 && <span className="tile-map-accuracy" style={{ width: radius * 2, height: radius * 2 }} aria-hidden />}
      <span className="tile-map-pin" aria-hidden>
        <MapPin size={30} />
      </span>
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
function useWebSharing(active, onStopped) {
  const qc = useQueryClient();
  const [st, setSt] = useState({ perm: 'prompt', lastSentAt: null, accuracy: null, error: null });
  const stopped = useRef(onStopped);
  stopped.current = onStopped;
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
    let last = { at: 0, lat: null, lng: null };
    const send = async (pos, force) => {
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      const now = Date.now();
      const moved = last.lat === null ? Number.POSITIVE_INFINITY : distanceM(last, { lat, lng });
      if (!force && now - last.at < 10_000) return;
      if (!force && moved < 15 && now - last.at < 60_000) return;
      last = { at: now, lat, lng };
      try {
        await api.post('/api/me/location', { lat, lng, accuracy, source: 'web' });
        setSt((s) => ({ ...s, perm: 'granted', lastSentAt: now, accuracy, error: null }));
        // The profile card reads the last sent point from this query: keep it in step with what was sent.
        qc.setQueryData(['my-location'], (d) => (d ? { ...d, sharing: { source: 'web', recordedAt: new Date(now).toISOString(), live: true } } : d));
      } catch (e) {
        setSt((s) => ({ ...s, error: errorText(e) }));
        if (e?.code === 'sharing_off' || e?.code === 'location_not_shared') stopped.current?.();
      }
    };
    const fail = (err) => setSt((s) => ({ ...s, error: GEO_ERRORS[err.code] ?? 'Joylashuvni aniqlab bo‘lmadi', perm: err.code === 1 ? 'denied' : s.perm }));
    const opts = { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 };
    const watch = navigator.geolocation.watchPosition((pos) => void send(pos, false), fail, opts);
    // Standing still: a fresh fix about once a minute keeps the parent's map honest.
    const beat = setInterval(() => navigator.geolocation.getCurrentPosition((pos) => void send(pos, true), fail, { ...opts, maximumAge: 30_000 }), 60_000);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(beat);
    };
  }, [active, qc]);
  return st;
}

/** The child's sharing session: start it for a chosen time, see it is on (always), stop it at any time. */
export function ShareControls({ s, startOnly }) {
  const qc = useQueryClient();
  const toast = useToast();
  const online = useOnline();
  const [minutes, setMinutes] = useState(60);
  const active = Boolean(s?.share && new Date(s.share.until).getTime() > Date.now());
  const fromHere = active && s.share.source === 'web';
  const set = (d) => qc.setQueryData(['my-location'], d);
  const start = useMutation({
    mutationFn: () => api.post('/api/me/location/share', { minutes, source: 'web' }),
    onSuccess: (d) => {
      set(d);
      toast('Ulashish boshlandi — sahifani ochiq qoldiring');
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
  // Only the copy at the top of every page sends (startOnly: the profile card's copy just starts it).
  const geo = useWebSharing(fromHere && !startOnly, () => void qc.invalidateQueries({ queryKey: ['my-location'] }));
  if (!s) return null;
  if (active && startOnly)
    return (
      <p className="small" style={{ margin: 0 }}>
        Ulashish yoqilgan — sahifa tepasidagi qizil qatordan boshqariladi.
      </p>
    );
  if (active)
    return (
      <div className="stack" style={{ gap: 8 }}>
        <div className="share-banner" role="status" aria-live="polite">
          <Radio size={16} aria-hidden /> Joylashuvingiz{' '}
          {(s.active ?? [])
            .filter((a) => a.canSee)
            .map((a) => a.parentName)
            .join(', ') || 'ota-onangiz'}
          ga ulashilmoqda — {clockOf(s.share.until)} gacha ({SOURCE_LABEL[s.share.source] ?? s.share.source})
          <Button size="sm" variant="danger" icon={<Square size={14} />} loading={stop.isPending} onClick={() => stop.mutate()}>
            To‘xtatish
          </Button>
        </div>
        {fromHere && (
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
            {geo.error && (
              <li className="status-bad" role="alert">
                {geo.error}
              </li>
            )}
            <li className="muted">Bu sahifa ochiq turganda yuboriladi (telefonda — ilovadan ulashish qulayroq).</li>
          </ul>
        )}
      </div>
    );
  if (!s.sharingAllowed) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="small" style={{ margin: 0 }}>
        Joylashuvingizni ota-onangizga ma’lum vaqtga ulashing — u tugagach yoki «To‘xtatish»ni bossangiz to‘xtaydi. Tarix yig‘ilmaydi: faqat oxirgi joy saqlanadi.
      </p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <select className="select" style={{ width: 'auto' }} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Ulashish muddati">
          {SHARE_OPTIONS.map((o) => (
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

/** The parent's «Joylashuv» section for one of their own children. */
export function ParentLocation({ studentId, childName }) {
  const qc = useQueryClient();
  const toast = useToast();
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
            {st === 'active' && !blocked && d.position && (
              <>
                <TileMap lat={d.position.lat} lng={d.position.lng} accuracyM={d.position.accuracyM} label={`${childName ?? 'Farzand'} joylashuvi xaritada`} />
                <p className="small" style={{ margin: 0 }}>
                  Oxirgi yangilanish: <strong>{ago(d.position.recordedAt)}</strong> ({fmtDateTime(d.position.recordedAt)}) · {SOURCE_LABEL[d.position.source] ?? d.position.source}
                  {d.position.accuracyM ? ` · aniqlik ±${Math.round(d.position.accuracyM)} m` : ''}
                  {!d.position.live && ' · jonli emas: bu oxirgi ma’lum joy (internet yoki GPS yo‘q, yoki ulashish tugagan)'}
                </p>
                {d.share && (
                  <p className="small" style={{ margin: 0 }}>
                    Farzandingiz {clockOf(d.share.until)} gacha ulashmoqda ({SOURCE_LABEL[d.share.source] ?? d.share.source}).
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
            {st === 'active' && !blocked && !d.position && (
              <p className="small" style={{ margin: 0 }}>
                {d.share
                  ? `Farzandingiz ${clockOf(d.share.until)} gacha ulashishni yoqdi — birinchi joylashuv kelishini kuting (GPS yoki internet bo‘lmasa kelmaydi).`
                  : 'Farzandingiz rozilik bergan, lekin hozir joylashuvini ulashmayapti. Ulashish u ilova yoki saytda «Ulashishni boshlash»ni bosganda, yoki Telegram botda «jonli joylashuv» yuborganda ko‘rinadi.'}
              </p>
            )}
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
            <div className="row">
              {(!st || st === 'declined' || st === 'revoked') && (
                <Button variant="primary" icon={<ShieldCheck size={16} aria-hidden />} loading={ask.isPending} disabled={Boolean(blocked)} onClick={() => ask.mutate()}>
                  Rozilik so‘rash
                </Button>
              )}
              {(st === 'requested' || st === 'active') && (
                <Button variant="danger" size="sm" icon={<Square size={14} aria-hidden />} loading={stop.isPending} onClick={() => stop.mutate()}>
                  {st === 'requested' ? 'So‘rovni bekor qilish' : 'Kuzatishni to‘xtatish'}
                </Button>
              )}
            </div>
          </section>
        );
      }}
    </Async>
  );
}

/** What the child is asked, word for word (the server sends the same text). */
const REQUEST_TITLE = 'Ota-onam joylashuvimni ko‘rishiga ruxsat berish';

/** The student's «Joylashuv» card: answer requests, see who can see, stop at any time. */
export function StudentLocationCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['my-location'], queryFn: () => api.get('/api/me/location') });
  const done = (msg) => (d) => {
    qc.setQueryData(['my-location'], d);
    toast(msg);
  };
  const answer = useMutation({
    mutationFn: ({ id, accept }) => api.post(`/api/me/location/consents/${id}/${accept ? 'accept' : 'decline'}`),
    onSuccess: (d, v) => done(v.accept ? 'Rozilik berildi' : 'Rad etildi')(d),
  });
  const revokeOne = useMutation({ mutationFn: (id) => api.del(`/api/me/location/consents/${id}`), onSuccess: done('To‘xtatildi') });
  const revokeAll = useMutation({ mutationFn: () => api.del('/api/me/location'), onSuccess: done('Hammasi to‘xtatildi, joylashuv o‘chirildi') });
  const err = answer.error ?? revokeOne.error ?? revokeAll.error;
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
                    <Button size="sm" variant="ghost" loading={revokeOne.isPending} onClick={() => revokeOne.mutate(a.id)}>
                      To‘xtatish
                    </Button>
                  </li>
                ))}
              </ul>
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
                <div>
                  <Button variant="danger" size="sm" loading={revokeAll.isPending} onClick={() => revokeAll.mutate()}>
                    Hammasini to‘xtatish va o‘chirish
                  </Button>
                </div>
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
  if (q.data?.share && new Date(q.data.share.until).getTime() > Date.now()) return <ShareControls s={q.data} />;
  if (!n && !pending) return null;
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
