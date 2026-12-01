import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crosshair, MapPinned, Save, Trash2 } from 'lucide-react';
import { Async, Button, Field, errorText } from '../../components/ui';
import { TileMap } from '../../components/Location';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

const DAYS = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
/** Until the school is placed the map shows the capital, zoomed out — tap the school on it. */
const START = { lat: 41.311081, lng: 69.240562 };
const hm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const minutesOf = (t) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
/** «41.311081, 69.240562» pasted from a map (Google, Yandex) → both fields at once. */
const pair = (text) => {
  const m = /(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)/.exec(text);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
};

const formOf = (d) => ({
  lat: d.zone ? String(d.zone.lat) : '',
  lng: d.zone ? String(d.zone.lng) : '',
  radiusM: String(d.zone?.radiusM ?? 300),
  from: hm(d.hours.fromMin),
  to: hm(d.hours.toMin === 1440 ? 1439 : d.hours.toMin),
  days: d.hours.days,
});

/**
 * «Maktab hududi»: the school's centre (tap it on the map, «Joyimni aniqlash» while standing at the school,
 * or paste coordinates) and radius, with the hours and weekdays it applies. A sharing child who reliably
 * leaves it then tells the class's homeroom teacher (HA / YO‘Q), whose answer reaches the parents. The
 * school's own place is stored — never anyone's position; the administrator learns nothing about the
 * children's moves. Below: who changed the area and when (the audit log).
 */
export function SchoolZoneCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-zone'], queryFn: () => api.get('/api/admin/settings/zone') });
  const [f, setF] = useState(null);
  const [geoError, setGeoError] = useState(null);
  const [locating, setLocating] = useState(false);
  useEffect(() => {
    if (q.data) setF(formOf(q.data));
  }, [q.data]);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const lat = Number(f?.lat);
  const lng = Number(f?.lng);
  const radiusM = Number(f?.radiusM);
  const placed = f && f.lat !== '' && f.lng !== '' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const radiusOk = Number.isInteger(radiusM) && radiusM >= 50 && radiusM <= 5000;
  const fromMin = f ? minutesOf(f.from) : null;
  const toMinRaw = f ? minutesOf(f.to) : null;
  const toMin = toMinRaw === 1439 ? 1440 : toMinRaw;
  const hoursOk = fromMin !== null && toMin !== null && fromMin < toMin;
  const daysOk = (f?.days ?? 0) > 0;
  const save = useMutation({
    mutationFn: (clear) => api.put('/api/admin/settings/zone', clear ? { lat: null, lng: null, radiusM: null, fromMin, toMin, days: f.days } : { lat, lng, radiusM, fromMin, toMin, days: f.days }),
    onSuccess: (d, clear) => {
      qc.setQueryData(['admin-zone'], d);
      toast(clear ? 'Maktab hududi o‘chirildi — sinf rahbarlariga chiqish xabari bormaydi' : `Maktab hududi saqlandi: radius ${d.zone.radiusM} m`);
      void qc.invalidateQueries({ queryKey: ['admin-zone-history'] });
    },
  });
  const locate = () => {
    if (!navigator.geolocation) return setGeoError('Bu brauzer joylashuvni aniqlay olmaydi — koordinatani qo‘lda kiriting yoki xaritada bosing.');
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        set({ lat: String(Math.round(p.coords.latitude * 1e6) / 1e6), lng: String(Math.round(p.coords.longitude * 1e6) / 1e6) });
        if (p.coords.accuracy > 100) setGeoError(`Aniqlik past (±${Math.round(p.coords.accuracy)} m) — xaritada markazni aniqroq bosib to‘g‘rilang.`);
      },
      (e) => {
        setLocating(false);
        setGeoError(
          e.code === 1 ? 'Brauzer joylashuvga ruxsat bermadi — manzil satridagi qulf belgisidan ruxsat bering yoki xaritada bosing.' : 'Joylashuvni aniqlab bo‘lmadi — xaritada maktabni bosing.',
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };
  return (
    <section className="card enter enter-2 stack" style={{ maxWidth: 860, marginTop: 16 }} aria-labelledby="zone-title" data-testid="school-zone">
      <h2 id="zone-title" className="icon-text">
        <MapPinned size={18} aria-hidden /> Maktab hududi (radius)
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        Maktab markazi va radiusini belgilang. Joylashuvini ulashayotgan o‘quvchi belgilangan vaqtda hududdan aniq chiqsa (ketma-ket ikki aniq GPS nuqtasi), sinf rahbariga «Dars tugadimi?» xabari
        boradi — u HA yoki YO‘Q deb javob beradi va javob ota-onasiga yetadi (sayt, ilova, Telegram). Sinf rahbari faqat chiqish nuqtasini ko‘radi; ma’muriyatga bolalarning harakati ko‘rinmaydi — bu
        yerda faqat maktabning o‘z joyi saqlanadi.
      </p>
      <Async q={q}>
        {() =>
          f && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (placed && radiusOk && hoursOk && daysOk) save.mutate(false);
              }}
              noValidate
            >
              <TileMap
                key={placed ? 'placed' : 'start'}
                lat={placed ? lat : START.lat}
                lng={placed ? lng : START.lng}
                zone={placed && radiusOk ? { lat, lng, radiusM } : null}
                pin={Boolean(placed)}
                initialZoom={placed ? 16 : 12}
                height={300}
                onPick={(p) => set({ lat: String(p.lat), lng: String(p.lng) })}
                label="Maktab hududi xaritada"
              />
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <Button type="button" icon={<Crosshair size={16} aria-hidden />} loading={locating} onClick={locate}>
                  Joyimni aniqlash
                </Button>
                <span className="small muted">maktabda turgan bo‘lsangiz — joyingiz markaz bo‘ladi; yoki xaritada maktabni bosing, yoki koordinatani kiriting</span>
              </div>
              {geoError && (
                <div className="alert alert-gold" role="status">
                  {geoError}
                </div>
              )}
              <div className="grid-2">
                <Field label="Kenglik (latitude)" htmlFor="zone-lat" hint="Masalan: 41.311081 — «41.311081, 69.240562» ni to‘liq qo‘ysangiz ham bo‘ladi">
                  <input
                    id="zone-lat"
                    className="input"
                    inputMode="decimal"
                    value={f.lat}
                    onChange={(e) => {
                      const both = pair(e.target.value);
                      set(both ? { lat: String(both.lat), lng: String(both.lng) } : { lat: e.target.value });
                    }}
                  />
                </Field>
                <Field label="Uzunlik (longitude)" htmlFor="zone-lng" hint="Masalan: 69.240562">
                  <input id="zone-lng" className="input" inputMode="decimal" value={f.lng} onChange={(e) => set({ lng: e.target.value })} />
                </Field>
              </div>
              <Field
                label={`Radius: ${radiusOk ? radiusM : '—'} metr`}
                htmlFor="zone-radius"
                hint="50–5000 m. Hovli va darvoza atrofini qamrasin: odatda 150–400 m."
                error={f.radiusM && !radiusOk ? '50 dan 5000 gacha butun son kiriting' : undefined}
              >
                <div className="row" style={{ gap: 12 }}>
                  <input
                    id="zone-radius"
                    type="range"
                    min={50}
                    max={1500}
                    step={10}
                    value={Math.min(radiusOk ? radiusM : 300, 1500)}
                    onChange={(e) => set({ radiusM: e.target.value })}
                    style={{ flex: 1 }}
                    aria-label="Radius (metr)"
                  />
                  <input
                    className="input"
                    type="number"
                    inputMode="numeric"
                    min={50}
                    max={5000}
                    step={10}
                    value={f.radiusM}
                    onChange={(e) => set({ radiusM: e.target.value })}
                    style={{ maxWidth: 110 }}
                    aria-label="Radius, metr"
                  />
                </div>
              </Field>
              <div className="grid-2">
                <Field label="Qaysi vaqtdan" htmlFor="zone-from">
                  <input id="zone-from" className="input" type="time" value={f.from} onChange={(e) => set({ from: e.target.value })} />
                </Field>
                <Field label="Qaysi vaqtgacha" htmlFor="zone-to" error={!hoursOk ? 'Tugash vaqti boshlanishidan keyin bo‘lsin' : undefined}>
                  <input id="zone-to" className="input" type="time" value={f.to} onChange={(e) => set({ to: e.target.value })} />
                </Field>
              </div>
              <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 6 }}>
                <legend className="small" style={{ fontWeight: 700, marginBottom: 6 }}>
                  Hafta kunlari
                </legend>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {DAYS.map((d, i) => {
                    const on = Boolean(f.days & (1 << i));
                    return (
                      <Button key={d} type="button" size="sm" variant={on ? 'primary' : undefined} aria-pressed={on} onClick={() => set({ days: f.days ^ (1 << i) })}>
                        {d}
                      </Button>
                    );
                  })}
                </div>
                {!daysOk && <span className="small field-error">Kamida bitta kunni tanlang</span>}
              </fieldset>
              {save.error && (
                <div className="alert alert-error" role="alert">
                  {errorText(save.error)}
                </div>
              )}
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <Button
                  type="submit"
                  variant="primary"
                  icon={<Save size={18} aria-hidden />}
                  loading={save.isPending && save.variables === false}
                  disabled={!placed || !radiusOk || !hoursOk || !daysOk}
                >
                  Hududni saqlash
                </Button>
                {q.data?.zone && (
                  <Button
                    type="button"
                    variant="danger"
                    icon={<Trash2 size={16} aria-hidden />}
                    loading={save.isPending && save.variables === true}
                    disabled={!hoursOk || !daysOk}
                    onClick={() => save.mutate(true)}
                  >
                    Hududni o‘chirish
                  </Button>
                )}
              </div>
              {q.data?.zone ? (
                <p className="small" style={{ margin: 0 }}>
                  Hozir: radius <strong>{q.data.zone.radiusM} m</strong>, {DAYS.filter((_, i) => q.data.zone.days & (1 << i)).join(', ')} · {hm(q.data.zone.fromMin)}–
                  {hm(q.data.zone.toMin === 1440 ? 1439 : q.data.zone.toMin)}.
                </p>
              ) : (
                <p className="small muted" style={{ margin: 0 }}>
                  Hudud hali belgilanmagan — sinf rahbarlariga chiqish xabari bormaydi.
                </p>
              )}
            </form>
          )
        }
      </Async>
      <ZoneHistory />
    </section>
  );
}

/** «O‘zgarishlar tarixi»: who set or removed the area and when (radius and hours; from the audit log). */
function ZoneHistory() {
  const q = useQuery({ queryKey: ['admin-zone-history'], queryFn: () => api.get('/api/admin/settings/zone/history') });
  const items = q.data?.items ?? [];
  if (!items.length) return null;
  return (
    <details className="small">
      <summary>O‘zgarishlar tarixi ({items.length})</summary>
      <ul className="lesson-list" style={{ marginTop: 8 }}>
        {items.map((h) => (
          <li key={`${h.at}-${h.actorName}`}>
            <strong>{fmtDateTime(h.at)}</strong> — {h.actorName ?? 'noma’lum'}: {h.cleared ? 'hudud o‘chirildi' : `radius ${h.radiusM ?? '—'} m`}
            {h.hours ? ` · ${h.hours}` : ''}
          </li>
        ))}
      </ul>
    </details>
  );
}
