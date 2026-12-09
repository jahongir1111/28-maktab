import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, CheckCircle2, Circle, Clock, Pencil, Plus, Radio, Users, Video, XCircle } from 'lucide-react';
import { Recordings } from '../components/Recordings';
import { Async, Button, Empty, Field, Modal, PageHeader, Tabs, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate, fmtDateTime, todayIso } from '../lib/format';
import { useToast } from '../lib/toast';

const LiveRoom = lazy(() => import('../components/LiveRoom'));
// Without a LiveKit server live video goes through the website itself (components/RelayRoom.jsx).
const RelayRoom = lazy(() => import('../components/RelayRoom'));

const STATUS_BADGE = { scheduled: 'badge-blue', live: 'badge-red', ended: 'badge', cancelled: 'badge-orange' };
const RSVP_BADGE = { pending: 'badge', going: 'badge-green', busy: 'badge-orange' };
const RSVP_TEXT = { pending: 'Javob bermagan', going: 'Qatnashaman', busy: 'Bandman' };
const mins = (s) => (s ? `${Math.max(1, Math.round(s / 60))} daq.` : '—');

function RoomLoader() {
  return (
    <div className="live-room live-room-msg" role="status">
      <span className="spinner" aria-hidden /> Jonli efir ochilmoqda…
    </div>
  );
}

function RsvpButtons({ m, compact }) {
  const qc = useQueryClient();
  const toast = useToast();
  const rsvp = useMutation({
    mutationFn: (v) => api.post(`/api/meetings/${m.id}/rsvp`, { rsvp: v }),
    onSuccess: (r) => {
      toast(`Javobingiz qayd etildi: ${r.label}`);
      void qc.invalidateQueries({ queryKey: ['meetings'] });
      void qc.invalidateQueries({ queryKey: ['meeting', m.id] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (m.status === 'ended' || m.status === 'cancelled') return null;
  return (
    <div className="rsvp" role="group" aria-label="Majlisga javob">
      <Button
        size={compact ? 'sm' : undefined}
        aria-pressed={m.myRsvp === 'going'}
        icon={<CheckCircle2 size={16} />}
        loading={rsvp.isPending && rsvp.variables === 'going'}
        onClick={() => rsvp.mutate('going')}
      >
        Qatnashaman
      </Button>
      <Button
        size={compact ? 'sm' : undefined}
        aria-pressed={m.myRsvp === 'busy'}
        icon={<XCircle size={16} />}
        loading={rsvp.isPending && rsvp.variables === 'busy'}
        onClick={() => rsvp.mutate('busy')}
      >
        Bandman
      </Button>
    </div>
  );
}

function MeetingCard({ m, parent }) {
  return (
    <article className="meeting-card" data-status={m.status}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className={`badge ${STATUS_BADGE[m.status] ?? 'badge'}`}>
          {m.status === 'live' && <span className="live-dot" aria-hidden />} {m.statusLabel}
        </span>
        <span className="badge badge-blue">{m.className}</span>
        {m.recordingPlanned && (
          <span className="badge badge-red">
            <Circle size={10} aria-hidden fill="currentColor" /> Yozib olinadi
          </span>
        )}
      </div>
      <Link to={`/app/meetings/${m.id}`} className="lesson-card-title" style={{ position: 'static' }}>
        {m.topic}
      </Link>
      <span className="small muted">
        <CalendarClock size={13} aria-hidden /> {fmtDate(m.date)}, {m.time} · {m.durationMin} daqiqa
        {m.hostName ? ` · ${m.hostName}` : ''}
      </span>
      {parent ? (
        <>
          <span className="small">
            Javobingiz: <span className={`badge ${RSVP_BADGE[m.myRsvp] ?? 'badge'}`}>{RSVP_TEXT[m.myRsvp] ?? '—'}</span>
          </span>
          <RsvpButtons m={m} compact />
        </>
      ) : (
        m.rsvpCounts && (
          <span className="small">
            ✅ Qatnashadi: {m.rsvpCounts.going} · 🚫 Band: {m.rsvpCounts.busy} · ❔ Javob bermagan: {m.rsvpCounts.pending}
          </span>
        )
      )}
      <div className="row">
        <Link className={`btn btn-sm ${m.status === 'live' ? 'btn-primary' : ''}`} to={`/app/meetings/${m.id}`}>
          {m.status === 'live' ? (
            <>
              <Radio size={14} aria-hidden /> Majlisga qo‘shilish
            </>
          ) : (
            'Ochish'
          )}
        </Link>
      </div>
    </article>
  );
}

/** «Ota-onalar majlisi»: the meetings this person sees; staff set new ones. */
export default function MeetingsPage() {
  const { user } = useAuth();
  const staff = user.role === 'admin' || user.role === 'teacher';
  const parent = user.role === 'parent';
  const [tab, setTab] = useState('upcoming');
  const [edit, setEdit] = useState(null);
  const q = useQuery({ queryKey: ['meetings', tab], queryFn: () => api.get(`/api/meetings?scope=${tab}`), refetchInterval: 60_000 });
  return (
    <>
      <PageHeader
        eyebrow="Jonli efir"
        title="Ota-onalar majlisi"
        subtitle={
          staff
            ? 'Sinfni, kunni, vaqtni va mavzuni belgilang — sinf o‘quvchilarining tizimga bog‘langan ota-onalariga sayt, ilova va Telegram orqali taklif boradi. Majlis platformaning o‘zida jonli o‘tadi.'
            : 'Farzandingiz sinfi majlislari. «Qatnashaman» yoki «Bandman» deb javob bering; majlis boshlanganda shu yerdan qo‘shilasiz.'
        }
        actions={
          staff && (
            <Button variant="primary" icon={<Plus size={18} />} onClick={() => setEdit('new')}>
              Ota-onalar majlisi
            </Button>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        label="Majlislar"
        items={[
          { value: 'upcoming', label: 'Yaqin majlislar' },
          { value: 'past', label: 'O‘tgan majlislar' },
        ]}
      />
      <section className="card enter enter-1">
        <Async q={q}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty
                icon={<Users size={26} />}
                title={tab === 'upcoming' ? 'Yaqin majlis yo‘q' : 'O‘tgan majlis yo‘q'}
                text={staff ? '«Ota-onalar majlisi» tugmasi bilan majlis belgilang.' : 'Maktab majlis belgilaganda shu yerda va bildirishnomalarda chiqadi.'}
              />
            ) : (
              <div className="meeting-grid">
                {d.items.map((m) => (
                  <MeetingCard key={m.id} m={m} parent={parent} />
                ))}
              </div>
            )
          }
        </Async>
      </section>
      {edit && <MeetingEditor meeting={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

const nextHour = () => {
  const d = new Date(Date.now() + 2 * 3_600_000);
  return { date: todayIso(d), time: `${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', hourCycle: 'h23' }).format(d)}:00` };
};

function MeetingEditor({ meeting, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const classes = useQuery({ queryKey: ['meeting-classes'], queryFn: () => api.get('/api/meetings/classes'), enabled: !meeting });
  const [form, setForm] = useState(() => {
    const slot = nextHour();
    return {
      classId: meeting?.classId ?? '',
      date: meeting?.date ?? slot.date,
      time: meeting?.time ?? slot.time,
      durationMin: String(meeting?.durationMin ?? 45),
      topic: meeting?.topic ?? '',
      agenda: meeting?.agenda ?? '',
      recordingPlanned: meeting?.recordingPlanned ?? false,
    };
  });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const items = classes.data?.items ?? [];
  const classId = form.classId || items[0]?.id || '';
  const chosen = items.find((c) => c.id === classId);
  const save = useMutation({
    mutationFn: () => {
      const body = { date: form.date, time: form.time, durationMin: Number(form.durationMin), topic: form.topic.trim(), agenda: form.agenda.trim() || null, recordingPlanned: form.recordingPlanned };
      return meeting ? api.put(`/api/meetings/${meeting.id}`, body) : api.post('/api/meetings', { ...body, classId });
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['meetings'] });
      if (meeting) {
        void qc.invalidateQueries({ queryKey: ['meeting', meeting.id] });
        toast('Majlis o‘zgartirildi — ota-onalarga xabar yuborildi');
        onClose();
      } else {
        toast(`Majlis belgilandi — ${r.invited} ta ota-onaga taklif yuborildi`);
        onClose();
        navigate(`/app/meetings/${r.id}`);
      }
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const valid = form.topic.trim().length >= 3 && form.date && form.time && (meeting || classId);
  return (
    <Modal
      title={meeting ? 'Majlisni o‘zgartirish' : 'Ota-onalar majlisi'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
            {meeting ? 'Saqlash' : 'Majlis belgilash'}
          </Button>
        </>
      }
    >
      <div className="form-grid cols-2">
        {meeting ? (
          <Field label="Sinf" htmlFor="mt-c">
            <input id="mt-c" className="input" disabled value={meeting.className} />
          </Field>
        ) : (
          <Field
            label="Sinf"
            htmlFor="mt-c"
            hint={
              classes.isSuccess && items.length === 0
                ? 'Majlisni ma’muriyat yoki sinf rahbari o‘tkazadi — sizga sinf rahbarligi biriktirilmagan.'
                : chosen
                  ? `${chosen.parents} ta bog‘langan ota-onaga taklif boradi`
                  : undefined
            }
          >
            <select id="mt-c" className="select" value={classId} onChange={(e) => set({ classId: e.target.value })}>
              {items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Mavzu" htmlFor="mt-t">
          <input id="mt-t" className="input" maxLength={200} value={form.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="Masalan: 2-chorak natijalari" />
        </Field>
        <Field label="Sana" htmlFor="mt-d">
          <input id="mt-d" className="input" type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
        </Field>
        <div className="form-grid cols-2" style={{ gap: 12 }}>
          <Field label="Boshlanishi" hint="Toshkent vaqti" htmlFor="mt-time">
            <input id="mt-time" className="input" type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} />
          </Field>
          <Field label="Davomiyligi (daq.)" htmlFor="mt-dur">
            <input id="mt-dur" className="input" type="number" min={15} max={240} value={form.durationMin} onChange={(e) => set({ durationMin: e.target.value })} />
          </Field>
        </div>
      </div>
      <Field label="Kun tartibi (ixtiyoriy)" htmlFor="mt-a">
        <textarea id="mt-a" className="input" rows={3} maxLength={2000} value={form.agenda} onChange={(e) => set({ agenda: e.target.value })} />
      </Field>
      <label className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
        <input type="checkbox" checked={form.recordingPlanned} onChange={(e) => set({ recordingPlanned: e.target.checked })} />
        <span>
          <strong>Majlis yozib olinadi</strong> — bu taklifda oldindan aytiladi. Majlisga kirishda ota-onadan rozilik so‘raladi: rozi bo‘lganlar gapira oladi, qolganlar faqat tinglaydi. Yozuv faqat
          shu sinf ota-onalariga ochiq bo‘ladi va qatnasha olmaganlarga yuboriladi.
        </span>
      </label>
    </Modal>
  );
}

/** One meeting: the parent's answer and the way in; the host's controls, answers, attendance and viewing. */
export function MeetingPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [inRoom, setInRoom] = useState(false);
  const [askConsent, setAskConsent] = useState(false);
  // The parent's answer to an announced recording (kept in a ref: the room must not reconnect when it is set).
  const consent = useRef(null);
  const q = useQuery({
    queryKey: ['meeting', id],
    queryFn: () => api.get(`/api/meetings/${id}`),
    refetchInterval: (query) => (query.state.data?.recordings?.some((r) => r.status === 'processing') || query.state.data?.status === 'live' ? 15_000 : 60_000),
  });
  const m = q.data;
  const host = m?.role === 'host';
  const live = useQuery({ queryKey: ['live-status'], queryFn: () => api.get('/api/live/status'), staleTime: 5 * 60_000 });
  // In relay mode parents only watch and listen (one-way video), so there is no "may I speak" consent to ask.
  const relay = live.data?.mode === 'relay';
  const Room = live.isPending ? RoomLoader : relay ? RelayRoom : LiveRoom;

  const enter = useCallback(() => {
    if (!m) return;
    if (!host && !relay && m.recordingPlanned && consent.current === null && !m.consentGiven) setAskConsent(true);
    else {
      if (consent.current === null) consent.current = relay ? false : Boolean(m.consentGiven);
      setInRoom(true);
    }
  }, [m, host, relay]);

  // The meeting started while the page is open: a parent goes in by themselves (consent asked first when it is recorded).
  useEffect(() => {
    const on = (e) => {
      const d = e.detail;
      if (d?.kind !== 'meeting' || d.id !== id) return;
      if (d.state === 'started' && user.role === 'parent') enter();
      if (d.state === 'ended') setInRoom(false);
    };
    window.addEventListener('m28-live', on);
    return () => window.removeEventListener('m28-live', on);
  }, [id, user.role, enter]);

  const start = useMutation({
    mutationFn: () => api.post(`/api/meetings/${id}/start`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['meeting', id] });
      setInRoom(true);
      toast('Majlis boshlandi — ota-onalarga xabar yuborildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const cancel = useMutation({
    mutationFn: (reason) => api.post(`/api/meetings/${id}/cancel`, { reason }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['meeting', id] });
      void qc.invalidateQueries({ queryKey: ['meetings'] });
      toast('Majlis bekor qilindi — ota-onalarga xabar yuborildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const join = useCallback(() => api.post(`/api/meetings/${id}/join`, { consentRecording: Boolean(consent.current) }), [id]);
  const presence = useCallback(() => api.post(`/api/meetings/${id}/presence`), [id]);
  const end = useCallback(async () => {
    await api.post(`/api/meetings/${id}/end`);
    void qc.invalidateQueries({ queryKey: ['meeting', id] });
  }, [id, qc]);
  const leave = useCallback(() => {
    setInRoom(false);
    void qc.invalidateQueries({ queryKey: ['meeting', id] });
  }, [id, qc]);

  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <Button size="sm" variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/app/meetings'))}>
          Ota-onalar majlisi
        </Button>
      </div>
      <Async q={q}>
        {() => {
          const startsAt = new Date(m.startsAt).getTime();
          const canStart = host && m.status !== 'ended' && m.status !== 'cancelled' && Date.now() >= startsAt - 30 * 60_000 && Date.now() <= startsAt + m.durationMin * 60_000;
          return (
            <div className="lesson-page enter enter-1">
              <div className="stack">
                <header className="stack" style={{ gap: 8 }}>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <span className={`badge ${STATUS_BADGE[m.status] ?? 'badge'}`}>
                      {m.status === 'live' && <span className="live-dot" aria-hidden />} {m.statusLabel}
                    </span>
                    <span className="badge badge-blue">{m.className}</span>
                  </div>
                  <h1 className="lesson-title">{m.topic}</h1>
                  <p className="muted lesson-topic">
                    <CalendarClock size={15} aria-hidden /> {fmtDate(m.date)}, {m.time} (Toshkent) · {m.durationMin} daqiqa
                  </p>
                </header>
                {m.status === 'live' && inRoom ? (
                  <Suspense fallback={<RoomLoader />}>
                    <Room
                      kind="meeting"
                      relayBase={`/api/live/relay/meeting/${id}`}
                      title={`${m.className} — ${m.topic}`}
                      subtitle="Ota-onalar majlisi"
                      join={join}
                      presence={presence}
                      onLeave={leave}
                      onEnd={host ? end : undefined}
                      recordUrl={host && m.recordingPlanned ? `/api/meetings/${id}/recordings` : undefined}
                      recordNotice={m.notice}
                    />
                  </Suspense>
                ) : (
                  <div className="lesson-stage-empty" role="status">
                    <Video size={34} aria-hidden />
                    {m.status === 'live' ? (
                      <>
                        <strong>Majlis jonli efirda</strong>
                        <Button variant="primary" icon={<Radio size={16} />} onClick={enter}>
                          Majlisga qo‘shilish
                        </Button>
                      </>
                    ) : m.status === 'scheduled' ? (
                      <>
                        <strong>Majlis hali boshlanmagan</strong>
                        <span className="small">
                          {fmtDate(m.date)}, {m.time} da boshlanadi. Boshlanganda bu sahifa o‘zi efirga ulanadi.
                        </span>
                        {host && (
                          <Button variant="primary" icon={<Radio size={16} />} loading={start.isPending} disabled={!canStart} onClick={() => start.mutate()}>
                            Majlisni boshlash
                          </Button>
                        )}
                        {host && !canStart && <span className="tiny muted">Majlisni boshlanishidan 30 daqiqa oldindan ochish mumkin.</span>}
                      </>
                    ) : m.status === 'cancelled' ? (
                      <>
                        <strong>Majlis bekor qilingan</strong>
                        {m.cancelReason && <span className="small">Sabab: {m.cancelReason}</span>}
                      </>
                    ) : (
                      <>
                        <strong>Majlis tugagan</strong>
                        <span className="small">{m.recordings?.length ? 'Yozuv pastda.' : m.recordingPlanned ? 'Yozuv tayyorlanmoqda yoki saqlanmagan.' : 'Bu majlis yozib olinmagan.'}</span>
                      </>
                    )}
                  </div>
                )}
                {m.agenda && (
                  <section className="card">
                    <div className="card-head">
                      <h2>Kun tartibi</h2>
                    </div>
                    <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{m.agenda}</p>
                  </section>
                )}
                <section className="card stack" aria-labelledby="mrec-title">
                  <div className="card-head" style={{ marginBottom: 0 }}>
                    <h2 id="mrec-title">Majlis yozuvi</h2>
                  </div>
                  <Recordings
                    items={m.recordings ?? []}
                    queryKey={['meeting', id]}
                    empty={
                      <p className="small muted" style={{ margin: 0 }}>
                        {m.recordingPlanned ? 'Yozuv majlisdan keyin shu yerda chiqadi.' : 'Bu majlis yozib olinmaydi.'}
                      </p>
                    }
                  />
                </section>
                {host && <InviteTable m={m} />}
              </div>
              <aside className="stack">
                <section className="card stack">
                  <dl className="dl-grid small">
                    <dt>Sinf</dt>
                    <dd>{m.className}</dd>
                    <dt>Sana</dt>
                    <dd>{fmtDate(m.date)}</dd>
                    <dt>Boshlanish vaqti</dt>
                    <dd className="num">{m.time} (Toshkent)</dd>
                    <dt>Davomiyligi</dt>
                    <dd>{m.durationMin} daqiqa</dd>
                    {m.hostName && (
                      <>
                        <dt>O‘tkazuvchi</dt>
                        <dd>{m.hostName}</dd>
                      </>
                    )}
                    {!host && m.children?.length > 0 && (
                      <>
                        <dt>Farzandingiz</dt>
                        <dd>{m.children.join(', ')}</dd>
                      </>
                    )}
                  </dl>
                  {m.recordingPlanned && m.notice && (
                    <p className="small" style={{ margin: 0 }}>
                      <Circle size={10} aria-hidden fill="currentColor" style={{ color: 'var(--danger)' }} /> {m.notice}
                    </p>
                  )}
                  {!host && (
                    <>
                      <span className="small">
                        Javobingiz: <span className={`badge ${RSVP_BADGE[m.myRsvp] ?? 'badge'}`}>{RSVP_TEXT[m.myRsvp]}</span>
                      </span>
                      <RsvpButtons m={m} />
                      {m.recordingViewed && <span className="small">✅ Yozuvni ko‘rgansiz — eslatmalar to‘xtatilgan.</span>}
                    </>
                  )}
                  {host && m.status === 'scheduled' && (
                    <div className="row">
                      <Button size="sm" icon={<Pencil size={14} />} onClick={() => setEdit(true)}>
                        O‘zgartirish
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<XCircle size={14} />}
                        onClick={() => {
                          const reason = prompt('Bekor qilish sababi (ota-onalarga yuboriladi):', '');
                          if (reason !== null) cancel.mutate(reason.trim() || null);
                        }}
                      >
                        Bekor qilish
                      </Button>
                    </div>
                  )}
                </section>
              </aside>
              {edit && <MeetingEditor meeting={m} onClose={() => setEdit(false)} />}
              {askConsent && (
                <Modal
                  title="Majlis yozib olinmoqda"
                  onClose={() => setAskConsent(false)}
                  footer={
                    <>
                      <Button
                        onClick={() => {
                          consent.current = false;
                          setAskConsent(false);
                          setInRoom(true);
                        }}
                      >
                        Faqat tinglayman
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() => {
                          consent.current = true;
                          setAskConsent(false);
                          setInRoom(true);
                        }}
                      >
                        Roziman — gapira olaman
                      </Button>
                    </>
                  }
                >
                  <p>{m.notice}</p>
                  <p className="small muted">Rozilik bersangiz, mikrofon va kamerani yoqib gapira olasiz va ovozingiz yozuvga tushadi. Rozilik bermasangiz, majlisni faqat ko‘rib tinglaysiz.</p>
                </Modal>
              )}
            </div>
          );
        }}
      </Async>
    </>
  );
}

function InviteTable({ m }) {
  const invites = m.invites ?? [];
  const going = invites.filter((i) => i.rsvp === 'going').length;
  const busy = invites.filter((i) => i.rsvp === 'busy').length;
  return (
    <section className="card stack" aria-labelledby="inv-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="inv-title">Ota-onalar ({invites.length})</h2>
        <span className="small muted">
          ✅ {going} · 🚫 {busy} · ❔ {invites.length - going - busy}
        </span>
      </div>
      {invites.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          Bu sinf o‘quvchilariga bog‘langan ota-ona yo‘q — taklif hech kimga bormadi.
        </p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="invite-table">
            <thead>
              <tr>
                <th>Ota-ona</th>
                <th>Javob</th>
                <th>Majlisda</th>
                <th>Yozuv</th>
              </tr>
            </thead>
            <tbody>
              {invites.map((i) => (
                <tr key={i.parentId}>
                  <td>
                    {i.fullName}
                    {i.children.length > 0 && <div className="tiny muted">{i.children.join(', ')}</div>}
                  </td>
                  <td>
                    <span className={`badge ${RSVP_BADGE[i.rsvp] ?? 'badge'}`}>{i.rsvpLabel}</span>
                    {i.rsvpAt && <div className="tiny muted">{fmtDateTime(i.rsvpAt)}</div>}
                    {m.recordingPlanned && i.consentAt && <div className="tiny">🎙 roziligi bor</div>}
                  </td>
                  <td className="small">
                    {i.joinedAt ? (
                      <>
                        {fmtDateTime(i.joinedAt)}
                        <div className="tiny muted">
                          <Clock size={11} aria-hidden /> {mins(i.attendedSeconds)}
                        </div>
                      </>
                    ) : (
                      <span className="muted">qatnashmagan</span>
                    )}
                  </td>
                  <td className="small">
                    {i.viewedAt ? (
                      <>✅ ko‘rgan · {fmtDateTime(i.viewedAt)}</>
                    ) : i.recordingSentAt ? (
                      <>
                        yuborilgan{i.remindersSent > 1 ? ` · eslatma: ${i.remindersSent - 1}` : ''}
                        {i.watchedSec > 0 && <div className="tiny muted">ko‘rgan: {mins(i.watchedSec)}</div>}
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
