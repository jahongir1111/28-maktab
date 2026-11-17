import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Radio, Save, Timer } from 'lucide-react';
import { Async, Button, Field, PageHeader, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

const toForm = (s) => ({
  name: s.name,
  officialName: s.officialName ?? '',
  address: s.address ?? '',
  phone: s.phone ?? '',
  email: s.email ?? '',
  website: s.website ?? '',
  telegramChannel: s.telegramChannel ?? '',
  workingHours: s.workingHours ?? '',
  about: s.about ?? '',
});

/** Public school profile: shown in the website footer and "Aloqa" section. Blank fields are hidden. */
export default function AdminSchool() {
  const q = useQuery({ queryKey: ['admin-school'], queryFn: () => api.get('/api/admin/school').then((r) => r.school) });
  return (
    <>
      <PageHeader
        eyebrow="Ma’muriyat"
        title="Maktab va sozlamalar"
        subtitle="Saytdagi «Aloqa» bo‘limi va pastki qismda ko‘rinadi. Bo‘sh qoldirilgan maydonlar saytda ko‘rsatilmaydi."
        actions={
          <Link to="/" className="btn btn-sm" target="_blank" rel="noopener">
            <ExternalLink size={16} aria-hidden /> Saytda ko‘rish
          </Link>
        }
      />
      <section className="card enter enter-1" style={{ maxWidth: 860 }}>
        <Async q={q}>{(s) => <SchoolForm initial={s} />}</Async>
      </section>
      <ExamDefaults />
      <RecordingSettings />
    </>
  );
}

const LIVE_STATE = { ok: ['badge-green', 'ishlayapti'], off: ['badge-orange', 'sozlanmagan'], error: ['badge-red', 'javob bermayapti'] };

/** Live lessons and meetings: whether the live-video server answers, and how long recordings are kept. */
function RecordingSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-recording-settings'], queryFn: () => api.get('/api/admin/settings/recordings') });
  const [f, setF] = useState({ lessonDays: '', meetingDays: '' });
  useEffect(() => {
    if (q.data) setF({ lessonDays: String(q.data.lessonDays), meetingDays: String(q.data.meetingDays) });
  }, [q.data]);
  const l = Number(f.lessonDays);
  const mt = Number(f.meetingDays);
  const ok = (n) => Number.isInteger(n) && n >= 1 && n <= 365;
  const m = useMutation({
    mutationFn: () => api.put('/api/admin/settings/recordings', { lessonDays: l, meetingDays: mt }),
    onSuccess: (d) => {
      qc.setQueryData(['admin-recording-settings'], (old) => ({ ...(old ?? {}), ...d }));
      toast('Yozuvlarni saqlash muddati yangilandi');
    },
  });
  return (
    <section className="card enter enter-3" style={{ maxWidth: 860, marginTop: 16 }} aria-labelledby="rec-settings-title">
      <h2 id="rec-settings-title" className="icon-text">
        <Radio size={18} aria-hidden /> Jonli efir va yozuvlar
      </h2>
      <Async q={q}>
        {(d) => {
          const [tone, label] = LIVE_STATE[d.live.state] ?? LIVE_STATE.error;
          return (
            <div className="stack">
              <p className="small" style={{ margin: 0 }}>
                Jonli efir serveri: <span className={`badge ${tone}`}>{label}</span>
                {d.live.state === 'off' && ' — server .env faylida LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET yozilmagan (docs/LIVE.md).'}
                {d.live.detail ? ` (${d.live.detail})` : ''}
                <br />
                Yozuvlarni qayta ishlash (ffmpeg): <span className={`badge ${d.converts ? 'badge-green' : 'badge-orange'}`}>{d.converts ? 'bor' : 'yo‘q'}</span>
                {!d.converts && ' — yozuv brauzer yozgan ko‘rinishda saqlanadi (bitta sifat; ba’zi telefonlarda ochilmasligi mumkin).'} Eng katta yozuv: {d.maxMb} MB.
              </p>
              <form
                className="row-between"
                style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (ok(l) && ok(mt)) m.mutate();
                }}
                noValidate
              >
                <Field label="Jonli dars yozuvlari (kun)" htmlFor="rec-lesson" hint="1–365 kun" error={f.lessonDays && !ok(l) ? '1 dan 365 gacha' : undefined}>
                  <input
                    id="rec-lesson"
                    className="input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={365}
                    value={f.lessonDays}
                    onChange={(e) => setF((x) => ({ ...x, lessonDays: e.target.value }))}
                    style={{ maxWidth: 160 }}
                  />
                </Field>
                <Field label="Ota-onalar majlisi yozuvlari (kun)" htmlFor="rec-meeting" hint="1–365 kun" error={f.meetingDays && !ok(mt) ? '1 dan 365 gacha' : undefined}>
                  <input
                    id="rec-meeting"
                    className="input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={365}
                    value={f.meetingDays}
                    onChange={(e) => setF((x) => ({ ...x, meetingDays: e.target.value }))}
                    style={{ maxWidth: 160 }}
                  />
                </Field>
                <Button type="submit" variant="primary" loading={m.isPending} icon={<Save size={18} />} disabled={!ok(l) || !ok(mt) || (l === d.lessonDays && mt === d.meetingDays)}>
                  Muddatlarni saqlash
                </Button>
              </form>
              <p className="tiny muted" style={{ margin: 0 }}>
                Muddat tugagach yozuv va uning fayli serverdan o‘chiriladi. Yangi muddat bundan keyin saqlanadigan yozuvlarga qo‘llanadi.
              </p>
              {m.error && (
                <div className="alert alert-error" role="alert">
                  {errorText(m.error)}
                </div>
              )}
            </div>
          );
        }}
      </Async>
    </section>
  );
}

/** The length a test gets when its file does not say: teachers then only choose the day and the time. */
function ExamDefaults() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-exam-settings'], queryFn: () => api.get('/api/admin/settings/exams') });
  const [minutes, setMinutes] = useState('');
  useEffect(() => {
    if (q.data) setMinutes(String(q.data.examDefaultMinutes));
  }, [q.data]);
  const n = Number(minutes);
  const valid = Number.isInteger(n) && n >= 5 && n <= 300;
  const m = useMutation({
    mutationFn: () => api.put('/api/admin/settings/exams', { examDefaultMinutes: n }),
    onSuccess: (d) => {
      qc.setQueryData(['admin-exam-settings'], d);
      toast(`Testning standart davomiyligi: ${d.examDefaultMinutes} daqiqa`);
    },
  });
  return (
    <section className="card enter enter-2" style={{ maxWidth: 860, marginTop: 16 }} aria-labelledby="exam-defaults-title">
      <h2 id="exam-defaults-title" className="icon-text">
        <Timer size={18} aria-hidden /> Test sozlamalari
      </h2>
      <p className="muted small">
        Fayldan yuklangan testda davomiylik yozilmagan bo‘lsa, shu ishlatiladi. O‘qituvchi faqat kun va boshlanish vaqtini tanlaydi (kerak bo‘lsa davomiylikni o‘zgartira oladi).
      </p>
      <Async q={q}>
        {() => (
          <form
            className="row-between"
            style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) m.mutate();
            }}
            noValidate
          >
            <Field label="Standart davomiylik (daqiqa)" htmlFor="exam-minutes" hint="5–300 daqiqa" error={minutes && !valid ? '5 dan 300 gacha butun son kiriting' : undefined}>
              <input
                id="exam-minutes"
                className="input"
                type="number"
                inputMode="numeric"
                min={5}
                max={300}
                step={1}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                style={{ maxWidth: 160 }}
              />
            </Field>
            <Button type="submit" variant="primary" loading={m.isPending} icon={<Save size={18} />} disabled={!valid || n === q.data?.examDefaultMinutes}>
              Davomiylikni saqlash
            </Button>
          </form>
        )}
      </Async>
      {m.error && (
        <div className="alert alert-error" role="alert">
          {errorText(m.error)}
        </div>
      )}
    </section>
  );
}

function SchoolForm({ initial }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState(() => toForm(initial));
  useEffect(() => setF(toForm(initial)), [initial]);
  const set = (k) => (e) => setF((prev) => ({ ...prev, [k]: e.target.value }));

  const m = useMutation({
    mutationFn: () => api.put('/api/admin/school', f),
    onSuccess: (d) => {
      qc.setQueryData(['admin-school'], d.school);
      void qc.invalidateQueries({ queryKey: ['public-info'] });
      toast('Maktab ma’lumotlari saqlandi');
    },
  });

  const submit = (e) => {
    e.preventDefault();
    m.mutate();
  };

  return (
    <form className="form-grid" onSubmit={submit} noValidate>
      {m.error && (
        <div className="alert alert-error" role="alert">
          {errorText(m.error)}
        </div>
      )}
      <div className="form-grid cols-2">
        <Field label="Qisqa nom" htmlFor="sc-name" hint="Sayt sarlavhasi va AI yordamchida ishlatiladi">
          <input id="sc-name" className="input" value={f.name} onChange={set('name')} maxLength={80} required />
        </Field>
        <Field label="Rasmiy nomi" htmlFor="sc-official" hint="Masalan: … tumani 28-umumiy o‘rta ta’lim maktabi">
          <input id="sc-official" className="input" value={f.officialName} onChange={set('officialName')} maxLength={200} />
        </Field>
      </div>
      <Field label="Manzil" htmlFor="sc-address">
        <input id="sc-address" className="input" value={f.address} onChange={set('address')} maxLength={300} autoComplete="street-address" />
      </Field>
      <div className="form-grid cols-2">
        <Field label="Telefon" htmlFor="sc-phone" hint="Masalan: +998 71 123 45 67">
          <input id="sc-phone" className="input" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} maxLength={40} />
        </Field>
        <Field label="Email" htmlFor="sc-email">
          <input id="sc-email" className="input" type="email" inputMode="email" value={f.email} onChange={set('email')} maxLength={120} />
        </Field>
        <Field label="Veb-sayt" htmlFor="sc-website" hint="https:// bilan">
          <input id="sc-website" className="input" type="url" inputMode="url" value={f.website} onChange={set('website')} maxLength={200} placeholder="https://" />
        </Field>
        <Field label="Telegram kanal" htmlFor="sc-tg" hint="@username yoki https://t.me/username">
          <input id="sc-tg" className="input" value={f.telegramChannel} onChange={set('telegramChannel')} maxLength={100} autoCapitalize="none" spellCheck={false} />
        </Field>
      </div>
      <Field label="Ish vaqti" htmlFor="sc-hours" hint="Masalan: Dushanba–Shanba, 08:00–17:00">
        <input id="sc-hours" className="input" value={f.workingHours} onChange={set('workingHours')} maxLength={120} />
      </Field>
      <Field label="Maktab haqida qisqacha" htmlFor="sc-about" hint="Saytdagi «Aloqa» bo‘limida ko‘rinadi (1200 belgigacha)">
        <textarea id="sc-about" className="textarea" value={f.about} onChange={set('about')} maxLength={1200} />
      </Field>
      <div className="row-between">
        <span className="tiny muted">{initial.updatedAt ? `Oxirgi o‘zgarish: ${fmtDateTime(initial.updatedAt)}` : 'Hali to‘ldirilmagan'}</span>
        <Button type="submit" variant="primary" loading={m.isPending} icon={<Save size={18} />} disabled={f.name.trim().length < 2}>
          Saqlash
        </Button>
      </div>
    </form>
  );
}
