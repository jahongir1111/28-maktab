import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Camera, Radio, Tv, Users } from 'lucide-react';
import { Recordings } from '../components/Recordings';
import { Async, Button, Empty, Field, PageHeader, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { useClasses } from '../lib/queries';

/**
 * «Maktab efiri» — the administration's live broadcasts (core services/broadcasts.ts). An administrator goes on
 * air from here for the whole school or chosen classes and chooses who watches (students, teachers, parents);
 * everyone else sees the broadcasts meant for them — on air now, and the earlier ones with their recordings.
 */
export default function BroadcastsPage() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['broadcasts'], queryFn: () => api.get('/api/broadcasts'), refetchInterval: 30_000 });
  const admin = user.role === 'admin';
  return (
    <>
      <PageHeader
        eyebrow="Jonli efir"
        title="Maktab efiri"
        subtitle={
          admin
            ? 'Butun maktabga yoki tanlangan sinflarga jonli efir: telefon (old/orqa kamera) yoki kompyuter kamerasi bilan. Kimlar ko‘rishini o‘zingiz tanlaysiz — faqat ular xabar oladi va efirni ko‘ra oladi.'
            : 'Maktab ma’muriyatining jonli efirlari. Efir boshlanganda xabar keladi; yozib olingan efirlarni keyin shu yerda ko‘rasiz.'
        }
      />
      <div className="stack enter enter-1">
        {admin && <NewBroadcast live={q.data?.items?.find((b) => b.onAir)} />}
        <Async q={q}>
          {(data) =>
            data.items.length ? (
              <section className="card stack" aria-labelledby="bc-list">
                <h2 id="bc-list" className="card-head" style={{ marginBottom: 0 }}>
                  Efirlar
                </h2>
                <ul className="bc-list">
                  {data.items.map((b) => (
                    <BroadcastRow key={b.id} b={b} />
                  ))}
                </ul>
              </section>
            ) : (
              <Empty icon={<Tv size={26} />} title="Hozircha efir yo‘q" text={admin ? 'Yuqoridan birinchi efirni boshlang.' : 'Ma’muriyat efir boshlaganda xabar keladi.'} />
            )
          }
        </Async>
      </div>
    </>
  );
}

function BroadcastRow({ b }) {
  return (
    <li className="bc-item" data-live={b.onAir || undefined}>
      <span className="stat-icon" aria-hidden>
        {b.onAir ? <Radio size={18} /> : <Tv size={18} />}
      </span>
      <span style={{ flex: '1 1 260px' }}>
        <strong>{b.title}</strong>
        <span className="small muted" style={{ display: 'block' }}>
          {b.audience} · {fmtDateTime(b.startedAt)}
          {b.hostName ? ` · ${b.hostName}` : ''}
        </span>
      </span>
      {b.onAir ? (
        <>
          <span className="badge badge-red">
            <span className="live-dot" aria-hidden /> Efirda
          </span>
          <Link className="btn btn-primary btn-sm" to={`/live/broadcast/${b.id}`}>
            {b.role === 'host' ? 'Efirga qaytish' : 'Ko‘rish'}
          </Link>
        </>
      ) : (
        <span className="badge">Tugagan</span>
      )}
      <Link className="btn btn-sm btn-ghost" to={`/app/broadcasts/${b.id}`}>
        Batafsil
      </Link>
    </li>
  );
}

function NewBroadcast({ live }) {
  const navigate = useNavigate();
  const toast = useToast();
  // The shared hook: one shape (the list) under the 'classes' key for every page.
  const classes = useClasses();
  const [form, setForm] = useState({ title: '', scope: 'school', classIds: [], students: true, teachers: true, parents: false, record: true });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const start = useMutation({
    mutationFn: () => api.post('/api/broadcasts', { ...form, classIds: form.scope === 'classes' ? form.classIds : [] }),
    onSuccess: (r) => {
      if (r.rejoined) toast('Efiringiz davom etmoqda — qaytdingiz');
      navigate(`/live/broadcast/${r.id}`);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const toggleClass = (id) => set({ classIds: form.classIds.includes(id) ? form.classIds.filter((x) => x !== id) : [...form.classIds, id] });
  const noRole = !form.students && !form.teachers && !form.parents;
  const noClass = form.scope === 'classes' && form.classIds.length === 0;
  if (live && live.role !== 'host')
    return (
      <section className="card row" style={{ gap: 12, flexWrap: 'wrap' }} role="status">
        <Radio size={18} aria-hidden />
        <span style={{ flex: 1 }}>
          Hozir «{live.title}» efiri davom etmoqda ({live.hostName ?? 'ma’muriyat'}). Yangi efir u tugagach boshlanadi.
        </span>
        <Link className="btn btn-sm" to={`/app/broadcasts/${live.id}`}>
          Batafsil
        </Link>
      </section>
    );
  return (
    <section className="card stack" aria-labelledby="bc-new">
      <h2 id="bc-new" className="card-head" style={{ marginBottom: 0 }}>
        Yangi efir
      </h2>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          start.mutate();
        }}
      >
        <Field label="Efir mavzusi" htmlFor="bc-title">
          <input id="bc-title" className="input" value={form.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} placeholder="Masalan: Direktor murojaati" required />
        </Field>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 6 }}>
          <legend className="small" style={{ fontWeight: 600, marginBottom: 6 }}>
            Kimga
          </legend>
          <label className="row" style={{ gap: 8 }}>
            <input type="radio" name="bc-scope" checked={form.scope === 'school'} onChange={() => set({ scope: 'school' })} /> Butun maktab
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input type="radio" name="bc-scope" checked={form.scope === 'classes'} onChange={() => set({ scope: 'classes' })} /> Tanlangan sinflar
          </label>
          {form.scope === 'classes' && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }} role="group" aria-label="Sinflar">
              {(classes.data ?? []).map((c) => (
                <button key={c.id} type="button" className="chip chip-toggle" aria-pressed={form.classIds.includes(c.id)} onClick={() => toggleClass(c.id)}>
                  {c.name}
                </button>
              ))}
              {classes.isPending && <span className="small muted">Sinflar yuklanmoqda…</span>}
            </div>
          )}
        </fieldset>
        <fieldset className="row" style={{ border: 0, padding: 0, margin: 0, gap: 16, flexWrap: 'wrap' }}>
          <legend className="small" style={{ fontWeight: 600, marginBottom: 6 }}>
            Kimlar ko‘radi
          </legend>
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={form.students} onChange={(e) => set({ students: e.target.checked })} /> O‘quvchilar
          </label>
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={form.teachers} onChange={(e) => set({ teachers: e.target.checked })} /> O‘qituvchilar
          </label>
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={form.parents} onChange={(e) => set({ parents: e.target.checked })} /> Ota-onalar
          </label>
        </fieldset>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={form.record} onChange={(e) => set({ record: e.target.checked })} /> Efirni yozib olish — tomoshabinlar yozuvni keyin ko‘ra oladi
        </label>
        <p className="small muted" style={{ margin: 0 }}>
          <Camera size={14} aria-hidden /> Telefonda old kamera ochiladi, «Almashtirish» bilan orqasiga o‘tasiz; kompyuterda veb-kamera. Video sayt orqali 3–5 soniya kechikish bilan boradi.
          Tanlanganlarga xabar yuboriladi.
        </p>
        {(noRole || noClass) && <span className="small field-error">{noRole ? 'Kimlar ko‘rishini tanlang.' : 'Kamida bitta sinfni tanlang.'}</span>}
        <div className="row">
          <Button type="submit" variant="primary" icon={<Radio size={16} />} loading={start.isPending} disabled={noRole || noClass || form.title.trim().length < 3}>
            {live?.role === 'host' ? 'Efirga qaytish' : 'Efirga chiqish'}
          </Button>
        </div>
      </form>
    </section>
  );
}

/** One broadcast: who it was for, its recording, and (administrators) who watched; ending a forgotten one. */
export function BroadcastPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ['broadcast', id],
    queryFn: () => api.get(`/api/broadcasts/${id}`),
    refetchInterval: (query) => (query.state.data?.onAir || query.state.data?.recordings?.some((r) => r.status === 'processing') ? 15_000 : 60_000),
  });
  const end = useMutation({
    mutationFn: () => api.post(`/api/broadcasts/${id}/end`),
    onSuccess: () => {
      toast('Efir tugatildi');
      void qc.invalidateQueries({ queryKey: ['broadcast', id] });
      void qc.invalidateQueries({ queryKey: ['broadcasts'] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Async q={q}>
      {(b) => (
        <>
          <PageHeader
            eyebrow={
              <Link to="/app/broadcasts" className="row" style={{ gap: 4 }}>
                <ArrowLeft size={14} aria-hidden /> Maktab efiri
              </Link>
            }
            title={b.title}
            subtitle={`${b.audience} · ${fmtDateTime(b.startedAt)}${b.endedAt ? ` — ${fmtDateTime(b.endedAt)}` : ''}${b.hostName ? ` · ${b.hostName}` : ''}`}
          />
          <div className="stack enter enter-1">
            {b.onAir && (
              <section className="card row" style={{ gap: 12, flexWrap: 'wrap' }}>
                <span className="badge badge-red">
                  <span className="live-dot" aria-hidden /> Efirda
                </span>
                <span style={{ flex: 1 }}>{b.role === 'host' ? 'Efiringiz davom etmoqda.' : 'Efir hozir davom etmoqda.'}</span>
                <Link className="btn btn-primary" to={`/live/broadcast/${b.id}`}>
                  {b.role === 'host' ? 'Efirga qaytish' : 'Ko‘rish'}
                </Link>
                {b.manage && (
                  <Button variant="danger" loading={end.isPending} onClick={() => confirm('Efirni hamma uchun tugatasizmi?') && end.mutate()}>
                    Efirni tugatish
                  </Button>
                )}
              </section>
            )}
            <section className="card stack" aria-labelledby="bc-rec">
              <h2 id="bc-rec" className="card-head" style={{ marginBottom: 0 }}>
                Efir yozuvi
              </h2>
              <Recordings
                items={b.recordings ?? []}
                queryKey={['broadcast', id]}
                empty={
                  <p className="small muted" style={{ margin: 0 }}>
                    {b.record ? (b.onAir ? 'Yozuv efir tugagach shu yerda chiqadi.' : 'Yozuv saqlanmagan.') : 'Bu efir yozib olinmagan.'}
                  </p>
                }
              />
            </section>
            {b.manage && <Watchers id={id} />}
          </div>
        </>
      )}
    </Async>
  );
}

const ROLE = { student: 'o‘quvchi', teacher: 'o‘qituvchi', parent: 'ota-ona', admin: 'ma’muriyat' };

function Watchers({ id }) {
  const q = useQuery({ queryKey: ['broadcast', id, 'attendance'], queryFn: () => api.get(`/api/broadcasts/${id}/attendance`) });
  return (
    <section className="card stack" aria-labelledby="bc-watch">
      <h2 id="bc-watch" className="card-head" style={{ marginBottom: 0 }}>
        <Users size={18} aria-hidden /> Efirni ko‘rganlar
      </h2>
      <Async q={q}>
        {(d) =>
          d.items.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ism</th>
                    <th>Kirgan vaqti</th>
                    <th>Qancha ko‘rdi</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((a) => (
                    <tr key={a.userId}>
                      <td>
                        {a.fullName} <span className="tiny muted">· {ROLE[a.role] ?? a.role}</span>
                      </td>
                      <td>{fmtDateTime(a.firstJoinedAt)}</td>
                      <td>{a.seconds ? `${Math.max(1, Math.round(a.seconds / 60))} daq.` : '1 daqiqadan kam'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Hali hech kim kirmagan.
            </p>
          )
        }
      </Async>
    </section>
  );
}

/**
 * On every page while a broadcast meant for this person is on air: «Hozir maktab efiri — Ko‘rish». Hidden on
 * the broadcast's own pages.
 */
export function BroadcastBanner({ pathname }) {
  const q = useQuery({ queryKey: ['broadcasts'], queryFn: () => api.get('/api/broadcasts'), refetchInterval: 60_000, staleTime: 20_000 });
  const live = q.data?.items?.find((b) => b.onAir);
  if (!live || pathname.startsWith('/app/broadcasts')) return null;
  return (
    <div className="content content-banner">
      <div className="card row" style={{ gap: 12, flexWrap: 'wrap', padding: '10px 14px' }} role="status">
        <span className="badge badge-red">
          <span className="live-dot" aria-hidden /> Efirda
        </span>
        <span style={{ flex: 1 }}>
          <strong>Maktab efiri:</strong> {live.title}
        </span>
        <Link className="btn btn-primary btn-sm" to={`/live/broadcast/${live.id}`}>
          {live.role === 'host' ? 'Efirga qaytish' : 'Ko‘rish'}
        </Link>
      </div>
    </div>
  );
}
