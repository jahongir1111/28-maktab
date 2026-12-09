import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, KeyRound, Radio, Save, Timer, Trash2, UserCheck } from 'lucide-react';
import { Async, Button, Field, Modal, PageHeader, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { passwordProblem } from '../../lib/password';
import { PasswordInput } from '../Login';
import { SchoolLanguages } from '../../components/Languages';
import { SiteBrand } from '../../components/SiteBrand';
import AppReleaseCard from '../../components/AppReleaseCard';
import { SchoolZoneCard } from './SchoolZone';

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
      <SiteBrand />
      <section className="card enter enter-1" style={{ maxWidth: 860 }}>
        <Async q={q}>{(s) => <SchoolForm initial={s} />}</Async>
      </section>
      <StudentAccounts />
      <SchoolLanguages />
      <ExamDefaults />
      <SchoolZoneCard />
      <RecordingSettings />
      <AppReleaseCard />
    </>
  );
}

const STYLES = [
  { v: 'familiya.ism', t: 'familiya.ism' },
  { v: 'ism.familiya', t: 'ism.familiya' },
];

/** The renamed logins as a CSV file (Excel opens it) — to tell students their new logins. */
function downloadLogins(rows) {
  const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = ['F.I.Sh.;Eski login;Yangi login', ...rows.map((r) => [r.fullName, r.from, r.to].map(cell).join(';'))].join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}\r\n`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'yangi-loginlar.csv' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Students' accounts: how new logins look («familiya.ism» / «ism.familiya»), a common first password for
 * students (the server keeps only its hash; it is a temporary password changed at the first sign-in) and
 * applying both to students who have not signed in yet.
 */
function StudentAccounts() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-student-accounts'], queryFn: () => api.get('/api/admin/settings/student-accounts') });
  const [password, setPassword] = useState('');
  const [opts, setOpts] = useState({ password: true, logins: true });
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState(null);
  const update = (d) => qc.setQueryData(['admin-student-accounts'], d);
  const style = useMutation({
    mutationFn: (loginStyle) => api.put('/api/admin/settings/student-accounts/login-style', { loginStyle }),
    onSuccess: (d) => {
      update(d);
      toast(`Yangi loginlar endi «${d.example}» ko‘rinishida`);
    },
  });
  const save = useMutation({
    mutationFn: () => api.put('/api/admin/settings/student-accounts/password', { password }),
    onSuccess: (d) => {
      update(d);
      setPassword('');
      toast('Umumiy boshlang‘ich parol saqlandi');
    },
  });
  const clear = useMutation({
    mutationFn: () => api.del('/api/admin/settings/student-accounts/password'),
    onSuccess: (d) => {
      update(d);
      toast('Umumiy parol o‘chirildi — yangi o‘quvchilarga yana alohida parol beriladi');
    },
  });
  const apply = useMutation({
    mutationFn: (body) => api.post('/api/admin/settings/student-accounts/apply', body),
    onSuccess: (r) => {
      setAsking(false);
      setResult(r);
      void qc.invalidateQueries({ queryKey: ['admin-student-accounts'] });
      void qc.invalidateQueries({ queryKey: ['users'] });
      toast(`${r.students} ta o‘quvchiga qo‘llandi`);
    },
  });
  const problem = password ? passwordProblem(password) : null;
  const error = style.error ?? save.error ?? clear.error;
  return (
    <section className="card enter enter-2" style={{ maxWidth: 860, marginTop: 16 }} aria-labelledby="student-accounts-title">
      <h2 id="student-accounts-title" className="icon-text">
        <KeyRound size={18} aria-hidden /> O‘quvchilar: login va boshlang‘ich parol
      </h2>
      <Async q={q}>
        {(d) => {
          const body = { password: opts.password && d.commonPassword, logins: opts.logins };
          return (
            <div className="stack">
              <fieldset className="choice-group">
                <legend>Yangi loginlar ko‘rinishi</legend>
                <div className="seg" role="group" aria-label="Yangi loginlar ko‘rinishi">
                  {STYLES.map((o) => (
                    <button type="button" key={o.v} aria-pressed={d.loginStyle === o.v} disabled={style.isPending} onClick={() => d.loginStyle !== o.v && style.mutate(o.v)}>
                      {o.t}
                    </button>
                  ))}
                </div>
                <p className="small" style={{ margin: 0 }}>
                  Masalan, «Esanov Rustam» → <b>{d.example}</b>. Shunday ism bor bo‘lsa — {d.example}2, {d.example}3… Bu qoida o‘quvchi, o‘qituvchi va ota-onalarning yangi hisoblariga qo‘llanadi;
                  mavjud loginlar o‘z-o‘zidan o‘zgarmaydi.
                </p>
              </fieldset>

              <fieldset className="choice-group">
                <legend>Umumiy boshlang‘ich parol (o‘quvchilar uchun)</legend>
                <p className="small" style={{ margin: 0 }}>
                  Holati:{' '}
                  {d.commonPassword ? (
                    <span className="badge badge-green">o‘rnatilgan{d.commonPasswordSetAt ? ` · ${fmtDateTime(d.commonPasswordSetAt)}` : ''}</span>
                  ) : (
                    <span className="badge badge-orange">yo‘q — har o‘quvchiga alohida tasodifiy parol beriladi</span>
                  )}
                </p>
                <form
                  className="row-between"
                  style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (password && !problem) save.mutate();
                  }}
                  noValidate
                >
                  <Field label={d.commonPassword ? 'Yangi umumiy parol' : 'Umumiy parol'} htmlFor="student-pass" hint="Kamida 8 belgi, harf va raqam" error={problem ?? undefined}>
                    <PasswordInput id="student-pass" value={password} onChange={setPassword} autoComplete="new-password" invalid={Boolean(problem)} />
                  </Field>
                  <div className="row" style={{ gap: 8 }}>
                    <Button type="submit" variant="primary" loading={save.isPending} icon={<Save size={18} />} disabled={!password || Boolean(problem)}>
                      Parolni saqlash
                    </Button>
                    {d.commonPassword && (
                      <Button type="button" loading={clear.isPending} icon={<Trash2 size={18} />} onClick={() => clear.mutate()}>
                        O‘chirish
                      </Button>
                    )}
                  </div>
                </form>
                <div className="alert alert-gold small" role="note">
                  Bir xil parolni bilgan har kim hali kirmagan o‘quvchi nomidan kira oladi. Shuning uchun: o‘quvchi birinchi kirishda o‘z parolini qo‘yadi (umumiy parolni o‘ziniki qilib qoldira
                  olmaydi), umumiy parol {d.validDays} kun amal qiladi. O‘quvchilarga tezroq kirib, parolini almashtirishni ayting. Parol serverda saqlanmaydi (faqat tekshirish uchun xeshi) — uni
                  keyin hech kim ko‘ra olmaydi, eslab qoling.
                </div>
              </fieldset>

              <fieldset className="choice-group">
                <legend>Hali kirmagan o‘quvchilar: {d.waitingStudents} ta</legend>
                <p className="small" style={{ margin: 0 }}>
                  O‘z parolini qo‘yib bo‘lgan o‘quvchilarga tegilmaydi. Qo‘lda yozilgan loginlar ham o‘zgarmaydi.
                </p>
                <label className="row small" style={{ gap: 8 }}>
                  <input type="checkbox" checked={opts.password && d.commonPassword} disabled={!d.commonPassword} onChange={(e) => setOpts((o) => ({ ...o, password: e.target.checked }))} />
                  Umumiy boshlang‘ich parolni berish{!d.commonPassword && ' (avval parolni saqlang)'}
                </label>
                <label className="row small" style={{ gap: 8 }}>
                  <input type="checkbox" checked={opts.logins} onChange={(e) => setOpts((o) => ({ ...o, logins: e.target.checked }))} />
                  Avtomatik loginlarini «{d.example}» ko‘rinishiga o‘tkazish
                </label>
                <div>
                  <Button type="button" variant="primary" icon={<UserCheck size={18} />} disabled={d.waitingStudents === 0 || (!body.password && !body.logins)} onClick={() => setAsking(true)}>
                    Ularga qo‘llash
                  </Button>
                </div>
                {result && (
                  <div className="stack" aria-live="polite">
                    <p className="small" style={{ margin: 0 }}>
                      {result.students} ta o‘quvchi: {result.passwords ? `${result.passwords} tasiga umumiy parol berildi` : 'parol o‘zgarmadi'}
                      {`, ${result.logins.length} ta login o‘zgardi.`}
                    </p>
                    {result.logins.length > 0 && (
                      <>
                        <div className="table-wrap" style={{ maxHeight: 280, overflow: 'auto' }}>
                          <table className="table">
                            <thead>
                              <tr>
                                <th scope="col">F.I.Sh.</th>
                                <th scope="col">Eski login</th>
                                <th scope="col">Yangi login</th>
                              </tr>
                            </thead>
                            <tbody>
                              {result.logins.slice(0, 200).map((r) => (
                                <tr key={r.userId}>
                                  <td>{r.fullName}</td>
                                  <td className="muted">{r.from}</td>
                                  <td>
                                    <b>{r.to}</b>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div>
                          <Button type="button" size="sm" icon={<Download size={16} />} onClick={() => downloadLogins(result.logins)}>
                            Yangi loginlar ro‘yxati (CSV)
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </fieldset>

              {error && (
                <div className="alert alert-error" role="alert">
                  {errorText(error)}
                </div>
              )}
              {asking && (
                <Modal
                  title="Hali kirmagan o‘quvchilarga qo‘llansinmi?"
                  onClose={() => setAsking(false)}
                  footer={
                    <>
                      <Button type="button" onClick={() => setAsking(false)}>
                        Bekor qilish
                      </Button>
                      <Button type="button" variant="primary" loading={apply.isPending} onClick={() => apply.mutate(body)}>
                        Qo‘llash
                      </Button>
                    </>
                  }
                >
                  <p style={{ marginTop: 0 }}>
                    {d.waitingStudents} ta o‘quvchiga:
                    {body.password && ' umumiy boshlang‘ich parol beriladi (oldingi vaqtinchalik paroli ishlamay qoladi)'}
                    {body.password && body.logins && ';'}
                    {body.logins && ` avtomatik loginlari «${d.example}» ko‘rinishiga o‘tkaziladi`}.
                  </p>
                  <p className="small muted" style={{ marginBottom: 0 }}>
                    O‘z parolini qo‘ygan o‘quvchilar va qo‘lda yozilgan loginlar o‘zgarmaydi.
                  </p>
                  {apply.error && (
                    <div className="alert alert-error" role="alert">
                      {errorText(apply.error)}
                    </div>
                  )}
                </Modal>
              )}
            </div>
          );
        }}
      </Async>
    </section>
  );
}

const LIVE_STATE = { ok: ['badge-green', 'LiveKit ishlayapti'], relay: ['badge-green', 'sayt orqali ishlaydi'], error: ['badge-red', 'LiveKit javob bermayapti'] };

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
                {d.live.state === 'relay' &&
                  ' — kalit ham, alohida server ham kerak emas: o‘qituvchi kamerasidagi video saytning o‘zi orqali o‘quvchilarga boradi (3–5 soniya kechikish bilan, bir tomonlama). Ikki tomonlama efir kerak bo‘lsa, LiveKit ixtiyoriy ulanadi (docs/LIVE.md).'}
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
    // The site's name is saved in «Sayt nomi va logotip» (components/SiteBrand.jsx), not here.
    mutationFn: () => {
      const { name: _name, ...rest } = f;
      return api.put('/api/admin/school', rest);
    },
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
      <Field label="Rasmiy nomi" htmlFor="sc-official" hint="Masalan: … tumani 28-umumiy o‘rta ta’lim maktabi">
        <input id="sc-official" className="input" value={f.officialName} onChange={set('officialName')} maxLength={200} />
      </Field>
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
