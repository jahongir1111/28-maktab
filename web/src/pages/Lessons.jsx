import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  CalendarClock,
  Clock,
  ExternalLink,
  FileText,
  Film,
  Library,
  Paperclip,
  Pencil,
  Plus,
  Radio,
  Search,
  Square,
  Trash2,
  Upload,
  Users,
  Video,
  XCircle,
  MonitorPlay,
} from 'lucide-react';
import { Recordings } from '../components/Recordings';
import { VideoPlayer, YouTubeEmbed } from '../components/VideoPlayer';
import { Async, Button, Empty, Field, Modal, PageHeader, Tabs, errorText } from '../components/ui';
import { api, qs, uploadWithProgress } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate, fmtSize, todayIso } from '../lib/format';
import { useToast } from '../lib/toast';

/** Tone of the state badge — the state itself comes from the server (its clock, Asia/Tashkent). */
const PHASE_BADGE = { scheduled: 'badge-blue', open: 'badge-green', live: 'badge-red', ended: 'badge', cancelled: 'badge-orange' };
const VIDEO_LABEL = { file: 'Video', youtube: 'YouTube', link: 'Video havola' };
const VIDEO_ICON = { file: Film, youtube: MonitorPlay, link: Film };
const SORTS = [
  { value: 'date_desc', label: 'Avval yangilari' },
  { value: 'date_asc', label: 'Avval eskilari' },
  { value: 'subject', label: 'Fan bo‘yicha' },
  { value: 'class', label: 'Sinf bo‘yicha' },
  { value: 'teacher', label: 'O‘qituvchi bo‘yicha' },
];
const PHASES = [
  { value: '', label: 'Hammasi' },
  { value: 'scheduled', label: 'Rejalashtirilgan' },
  { value: 'live', label: 'Jonli' },
  { value: 'ended', label: 'Tugagan' },
  { value: 'cancelled', label: 'Bekor qilingan' },
];
const classOf = (l) => (l.groupName ? `${l.className} · ${l.groupName}` : l.className);
// The live room (LiveKit) is downloaded only when a stream is opened.
const LiveRoom = lazy(() => import('../components/LiveRoom'));
// Without a LiveKit server the stream goes through the website itself (components/RelayRoom.jsx).
const RelayRoom = lazy(() => import('../components/RelayRoom'));
const LiveCheck = lazy(() => import('../components/LiveCheck'));
const topicOf = (l) => [l.topic, l.chapter].filter(Boolean).join(', ');

/** The lesson's button: the live link from «Darsga kirish» on, otherwise the lesson page. */
function LessonAction({ l, size }) {
  const a = l.action;
  const cls = `btn ${size === 'sm' ? 'btn-sm' : ''} ${l.phase === 'live' ? 'btn-primary' : a.enabled ? 'btn-gold' : ''}`;
  if (!a.enabled)
    return (
      <span className={`btn ${size === 'sm' ? 'btn-sm' : ''} btn-static`} aria-disabled="true">
        <Clock size={14} aria-hidden /> {a.label}
      </span>
    );
  if (a.target === 'meeting' && l.meetingUrl)
    return (
      <a className={cls} href={l.meetingUrl} target="_blank" rel="noreferrer noopener">
        {l.phase === 'live' ? <Radio size={14} aria-hidden /> : <ExternalLink size={14} aria-hidden />} {a.label}
      </a>
    );
  return (
    <Link className={cls} to={`/app/lessons/${l.id}`}>
      <Video size={14} aria-hidden /> {a.label}
    </Link>
  );
}

function LessonCard({ l, actions, showChild }) {
  const VIcon = l.videoKind ? VIDEO_ICON[l.videoKind] : null;
  return (
    <article className="lesson-card" data-phase={l.phase}>
      <div className="lesson-card-top">
        <span className={`badge ${PHASE_BADGE[l.phase] ?? 'badge'}`}>
          {l.phase === 'live' && <span className="live-dot" aria-hidden />} {l.statusLabel}
        </span>
        <span className="badge badge-blue">{l.subjectName}</span>
        <span className="badge">{classOf(l)}</span>
        {VIcon && (
          <span className="badge badge-cyan">
            <VIcon size={12} aria-hidden /> {VIDEO_LABEL[l.videoKind]}
          </span>
        )}
        {l.provider && (
          <span className="badge badge-cyan">
            <Radio size={12} aria-hidden /> {l.provider}
          </span>
        )}
        {l.liveMode === 'platform' && (
          <span className="badge badge-red">
            <Radio size={12} aria-hidden /> {l.liveRecording ? 'Efir yozuvi' : 'Jonli efir'}
          </span>
        )}
      </div>
      {l.extraAudience && <span className="tiny muted">Yana: {l.extraAudience}</span>}
      <Link to={`/app/lessons/${l.id}`} className="lesson-card-title">
        {l.title}
      </Link>
      {topicOf(l) && (
        <p className="small muted lesson-card-topic">
          <BookOpen size={13} aria-hidden /> {topicOf(l)}
        </p>
      )}
      <div className="lesson-card-meta small">
        <span>
          <CalendarClock size={13} aria-hidden /> {fmtDate(l.date)}, {l.time} · {l.durationMin} daqiqa
        </span>
        <span>
          <Users size={13} aria-hidden /> {l.teacherName}
        </span>
        {l.materialsCount > 0 && (
          <span>
            <Paperclip size={13} aria-hidden /> {l.materialsCount} ta material
          </span>
        )}
        {showChild && l.childNames?.length > 0 && <span className="badge badge-gold">{l.childNames.join(', ')}</span>}
      </div>
      <div className="lesson-card-actions">
        <LessonAction l={l} size="sm" />
        {actions}
      </div>
    </article>
  );
}

/** `inPage`: on the lesson's own page, whose stage already has the stream's buttons. */
function StaffActions({ l, onEdit, inPage = false }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { user } = useAuth();
  const status = useMutation({
    mutationFn: (s) => api.post(`/api/lessons/${l.id}/status`, { status: s }),
    onSuccess: (_d, s) => {
      void qc.invalidateQueries({ queryKey: ['lessons'] });
      void qc.invalidateQueries({ queryKey: ['lesson', l.id] });
      toast(s === 'cancelled' ? 'Dars bekor qilindi — o‘quvchilarga xabar yuborildi' : s === 'live' ? 'Jonli dars boshlandi' : 'Dars tugatildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const navigate = useNavigate();
  const live = useMutation({
    mutationFn: (what) => api.post(`/api/lessons/${l.id}/live/${what}`),
    onSuccess: (_d, what) => {
      void qc.invalidateQueries({ queryKey: ['lessons'] });
      void qc.invalidateQueries({ queryKey: ['lesson', l.id] });
      toast(what === 'start' ? 'Efir boshlandi — o‘quvchilarga xabar yuborildi' : 'Efir tugatildi');
      if (what === 'start') navigate(`/app/lessons/${l.id}?live=1`);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  if (!l.canManage || l.phase === 'cancelled') return null;
  const platform = l.liveMode === 'platform';
  const startable = platform && !l.onAir && l.phase !== 'ended' && new Date(l.startsAt).getTime() - Date.now() <= 60 * 60_000;
  return (
    <>
      <Button size="sm" variant="ghost" icon={<Pencil size={14} />} onClick={() => onEdit(l)}>
        Tahrirlash
      </Button>
      {startable && !inPage && user?.role === 'teacher' && (
        <Button size="sm" variant="primary" icon={<Radio size={14} />} loading={live.isPending && live.variables === 'start'} onClick={() => live.mutate('start')}>
          Efirni boshlash
        </Button>
      )}
      {platform && l.onAir && (
        <Button
          size="sm"
          variant="ghost"
          icon={<Square size={14} />}
          loading={live.isPending && live.variables === 'end'}
          onClick={() => confirm('Efirni hamma uchun tugatasizmi?') && live.mutate('end')}
        >
          Efirni tugatish
        </Button>
      )}
      {l.provider && l.status === 'scheduled' && (l.phase === 'open' || l.phase === 'scheduled') && (
        <Button size="sm" variant="ghost" icon={<Radio size={14} />} onClick={() => status.mutate('live')}>
          Hozir boshlash
        </Button>
      )}
      {l.phase === 'live' && l.provider && (
        <Button size="sm" variant="ghost" icon={<Square size={14} />} onClick={() => status.mutate('ended')}>
          Tugatish
        </Button>
      )}
      {l.phase !== 'ended' && (
        <Button size="sm" variant="ghost" icon={<XCircle size={14} />} onClick={() => confirm('Darsni bekor qilasizmi? O‘quvchilarga xabar boradi.') && status.mutate('cancelled')}>
          Bekor qilish
        </Button>
      )}
    </>
  );
}

/**
 * Coming lessons, «Jonli efir» (the platform's own live lessons: schedule, start, join) and the library of
 * finished ones (search, filters, sorting). `/app/live` opens it on «Jonli efir».
 */
export default function LessonsPage({ initialTab = 'upcoming' }) {
  const { user } = useAuth();
  const staff = user.role === 'admin' || user.role === 'teacher';
  const [tab, setTab] = useState(initialTab);
  const [edit, setEdit] = useState(null);
  const [instant, setInstant] = useState(false);
  const liveTab = tab === 'live';
  return (
    <>
      <PageHeader
        eyebrow={liveTab ? 'Jonli efir' : 'Onlayn darslar'}
        title={liveTab ? 'Jonli efir' : 'Onlayn darslar'}
        subtitle={
          liveTab
            ? staff
              ? 'Efirni rejalashtiring: sinf yoki bir nechta guruhni, sana va vaqtni tanlang. Vaqti kelganda «Efirni boshlash» — faqat tanlangan sinf o‘quvchilari ko‘radi, sifat internetga qarab o‘zi moslashadi, yozib olish mumkin.'
              : 'Sinfingiz (guruhingiz) jonli darslari. O‘qituvchi efirni boshlaganda xabar keladi va shu yerdan qo‘shilasiz.'
            : staff
              ? 'Dars joylang: video yuklang, YouTube yoki jonli dars havolasini qo‘shing, materiallarni biriktiring — sinf (guruh) o‘quvchilari va ota-onalariga sayt va Telegram orqali xabar boradi.'
              : user.role === 'parent'
                ? 'Farzandlaringizning onlayn darslari. Video dars platformaning o‘zida ochiladi.'
                : 'Sinfingiz (guruhingiz) darslari. Dars vaqti kelganda «Darsga kirish», tugagach «Yozuvni ko‘rish» ochiladi.'
        }
        actions={
          staff && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {liveTab && user.role === 'teacher' && (
                <Button variant="primary" icon={<Radio size={18} />} onClick={() => setInstant(true)}>
                  Hozir jonli efir
                </Button>
              )}
              <Button
                variant={liveTab && user.role === 'teacher' ? undefined : 'primary'}
                icon={liveTab ? <CalendarClock size={18} /> : <Plus size={18} />}
                onClick={() => setEdit(liveTab ? 'new-live' : 'new')}
              >
                {liveTab ? 'Jonli efir rejalashtirish' : 'Yangi dars'}
              </Button>
            </div>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        label="Onlayn darslar bo‘limlari"
        items={[{ value: 'upcoming', label: 'Yaqin darslar' }, ...(user.role === 'parent' ? [] : [{ value: 'live', label: 'Jonli efir' }]), { value: 'library', label: 'Video kutubxona' }]}
      />
      {tab === 'upcoming' ? (
        <Upcoming staff={staff} onEdit={setEdit} parent={user.role === 'parent'} />
      ) : liveTab ? (
        <LiveLessons staff={staff} teacher={user.role === 'teacher'} onEdit={setEdit} onLibrary={() => setTab('library')} />
      ) : (
        <LessonLibrary staff={staff} onEdit={setEdit} parent={user.role === 'parent'} />
      )}
      {edit && <LessonEditor lesson={edit === 'new' || edit === 'new-live' ? null : edit} preset={edit === 'new-live' ? LIVE_PRESET : null} onClose={() => setEdit(null)} />}
      {instant && <InstantLive onClose={() => setInstant(false)} />}
    </>
  );
}

/** A new lesson from «Jonli efir»: the platform's own live stream, no video file to upload. */
const LIVE_PRESET = { liveMode: 'platform', videoMode: 'none' };
const INSTANT_DURATIONS = [30, 45, 60, 90];

/**
 * «Hozir jonli efir»: the class and one press — the lesson starts now (the server's clock) and the room
 * opens with the camera and the microphone: a phone's front camera, a laptop's or a computer's own web
 * camera. The browser asks for them; nothing is turned on without that answer.
 */
function InstantLive({ onClose }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const assignments = useQuery({ queryKey: ['exam-assignments', 'teacher'], queryFn: () => api.get('/api/teacher/assignments').then((r) => r.items) });
  const status = useQuery({ queryKey: ['live-status'], queryFn: () => api.get('/api/live/status'), staleTime: 5 * 60_000 });
  const [assignmentId, setAssignmentId] = useState('');
  const [title, setTitle] = useState('');
  const [durationMin, setDurationMin] = useState('45');
  const list = assignments.data ?? [];
  const chosen = list.find((a) => a.id === assignmentId) ?? list[0];
  const off = status.data ? !status.data.configured : false;
  const start = useMutation({
    mutationFn: () => api.post('/api/lessons/live-now', { assignmentId: chosen.id, title: title.trim() || null, durationMin: Number(durationMin) }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['lessons'] });
      toast(r.resumed ? 'Bu sinfda efir davom etmoqda — xonaga qaytdingiz' : 'Efir boshlandi — o‘quvchilarga xabar yuborildi');
      onClose();
      navigate(`/app/lessons/${r.id}?live=1`);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Modal
      title="Hozir jonli efir"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="primary" icon={<Radio size={16} />} loading={start.isPending} disabled={!chosen || off || status.isLoading} onClick={() => start.mutate()}>
            Efirni boshlash
          </Button>
        </>
      }
    >
      <div className="stack">
        {off && (
          <div className="alert alert-gold" role="status">
            {status.data.message}
          </div>
        )}
        <Field label="Sinf (guruh) va fan" htmlFor="il-a" hint={assignments.data?.length === 0 ? 'Sizga sinf biriktirilmagan — ma’muriyatga murojaat qiling.' : undefined}>
          <select id="il-a" className="select" value={chosen?.id ?? ''} onChange={(e) => setAssignmentId(e.target.value)} disabled={!list.length}>
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {classOf(a)} · {a.subjectName}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Dars nomi (ixtiyoriy)" htmlFor="il-t">
          <input
            id="il-t"
            className="input"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={chosen ? `${chosen.subjectName} — jonli dars` : 'Masalan: Kvadrat tenglamalar'}
          />
        </Field>
        <Field label="Davomiyligi" htmlFor="il-d">
          <select id="il-d" className="select" value={durationMin} onChange={(e) => setDurationMin(e.target.value)}>
            {INSTANT_DURATIONS.map((m) => (
              <option key={m} value={m}>
                {m} daqiqa
              </option>
            ))}
          </select>
        </Field>
        <p className="small muted" style={{ margin: 0 }}>
          Brauzer kamera va mikrofonga ruxsat so‘raydi — «Ruxsat berish»ni bosing. Telefonda old kamera ochiladi, noutbuk va kompyuterda — uning veb-kamerasi; efir ichida kamerani almashtirish yoki
          ekranni ko‘rsatish mumkin. Faqat shu sinf (guruh) o‘quvchilari ko‘radi va ularga xabar boradi.
        </p>
      </div>
    </Modal>
  );
}

/** «Jonli efir»: the platform's own live lessons that are coming or on air now (the server decides who sees which). */
function LiveLessons({ staff, teacher, onEdit, onLibrary }) {
  const q = useQuery({ queryKey: ['lessons', 'upcoming'], queryFn: () => api.get('/api/lessons?scope=upcoming&limit=100'), refetchInterval: 60_000 });
  const status = useQuery({ queryKey: ['live-status'], queryFn: () => api.get('/api/live/status'), staleTime: 5 * 60_000 });
  return (
    <section className="card enter enter-1 stack">
      {status.data && !status.data.configured && (
        <div className="alert alert-gold" role="status">
          {status.data.message}
        </div>
      )}
      <Async q={q}>
        {(d) => {
          const items = d.items.filter((l) => l.liveMode === 'platform' && l.phase !== 'cancelled');
          return items.length === 0 ? (
            <Empty
              icon={<Radio size={26} />}
              title="Rejalashtirilgan jonli efir yo‘q"
              text={
                teacher
                  ? '«Hozir jonli efir» — sinfni tanlab darhol boshlang; «Jonli efir rejalashtirish» — sana va vaqt belgilang. O‘quvchilarga sayt, ilova va Telegram orqali xabar boradi.'
                  : staff
                    ? '«Jonli efir rejalashtirish» tugmasi bilan efir belgilang: sinf (yoki bir nechta guruh), sana va vaqt. O‘quvchilarga sayt, ilova va Telegram orqali xabar boradi.'
                    : 'O‘qituvchi efir belgilasa, shu yerda va bildirishnomalarda chiqadi; efir boshlanganda xabar keladi.'
              }
            />
          ) : (
            <div className="lesson-grid">
              {items.map((l) => (
                <LessonCard key={l.id} l={l} actions={staff && <StaffActions l={l} onEdit={onEdit} />} />
              ))}
            </div>
          );
        }}
      </Async>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="small muted">Tugagan efirlarning yozuvlari «Video kutubxona»da — «Efir yozuvi» belgisi bilan.</span>
        <Button size="sm" variant="ghost" icon={<Library size={14} />} onClick={onLibrary}>
          Video kutubxona
        </Button>
      </div>
    </section>
  );
}

function Upcoming({ staff, onEdit, parent }) {
  const q = useQuery({ queryKey: ['lessons', 'upcoming'], queryFn: () => api.get('/api/lessons?scope=upcoming&limit=100'), refetchInterval: 60_000 });
  return (
    <section className="card enter enter-1">
      <Async q={q}>
        {(d) =>
          d.items.length === 0 ? (
            <Empty
              icon={<Video size={26} />}
              title="Yaqin darslar yo‘q"
              text={staff ? '«Yangi dars» tugmasi bilan birinchi darsni joylang.' : 'O‘qituvchi dars joylasa, shu yerda va bildirishnomalarda chiqadi. Tugagan darslar — «Video kutubxona»da.'}
            />
          ) : (
            <div className="lesson-grid">
              {d.items.map((l) => (
                <LessonCard key={l.id} l={l} showChild={parent} actions={staff && <StaffActions l={l} onEdit={onEdit} />} />
              ))}
            </div>
          )
        }
      </Async>
    </section>
  );
}

function LessonLibrary({ staff, onEdit, parent }) {
  const [f, setF] = useState({ q: '', subjectId: '', classId: '', teacherId: '', from: '', to: '', phase: 'ended', recording: '1', sort: 'date_desc' });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const PAGE = 24;
  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.q === q ? x : { ...x, q })), 300);
    return () => clearTimeout(t);
  }, [q]);
  const set = (patch) => {
    setPage(0);
    setF((x) => ({ ...x, ...patch }));
  };
  const opts = useQuery({ queryKey: ['lessons', 'filters'], queryFn: () => api.get('/api/lessons/filters') });
  const list = useQuery({
    queryKey: ['lessons', 'library', f, page],
    queryFn: () => api.get(`/api/lessons${qs({ ...f, recording: f.phase === 'ended' ? f.recording : '', limit: PAGE, offset: page * PAGE })}`),
    placeholderData: (prev) => prev,
  });
  const o = opts.data ?? { subjects: [], classes: [], teachers: [] };
  return (
    <section className="card enter enter-1 stack">
      <div className="lesson-filters">
        <Field label="Qidirish" htmlFor="lf-q">
          <div className="input-icon">
            <Search size={16} aria-hidden />
            <input id="lf-q" className="input" type="search" placeholder="Dars, mavzu, bob, fan, o‘qituvchi" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </Field>
        <Field label="Fan" htmlFor="lf-s">
          <select id="lf-s" className="select" value={f.subjectId} onChange={(e) => set({ subjectId: e.target.value })}>
            <option value="">Hammasi</option>
            {o.subjects.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sinf" htmlFor="lf-c">
          <select id="lf-c" className="select" value={f.classId} onChange={(e) => set({ classId: e.target.value })}>
            <option value="">Hammasi</option>
            {o.classes.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="O‘qituvchi" htmlFor="lf-t">
          <select id="lf-t" className="select" value={f.teacherId} onChange={(e) => set({ teacherId: e.target.value })}>
            <option value="">Hammasi</option>
            {o.teachers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Holati" htmlFor="lf-p">
          <select id="lf-p" className="select" value={f.phase} onChange={(e) => set({ phase: e.target.value })}>
            {PHASES.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sanadan" htmlFor="lf-from">
          <input id="lf-from" className="input" type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} />
        </Field>
        <Field label="Sanagacha" htmlFor="lf-to">
          <input id="lf-to" className="input" type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} />
        </Field>
        <Field label="Saralash" htmlFor="lf-sort">
          <select id="lf-sort" className="select" value={f.sort} onChange={(e) => set({ sort: e.target.value })}>
            {SORTS.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {f.phase === 'ended' && (
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" checked={f.recording === '1'} onChange={(e) => set({ recording: e.target.checked ? '1' : '0' })} /> Faqat yozuvi bor darslar
        </label>
      )}
      <Async q={list}>
        {(d) =>
          d.items.length === 0 ? (
            <Empty icon={<Library size={26} />} title="Dars topilmadi" text="Filtrlarni o‘zgartiring. Yozuvi bo‘lmagan dars uchun video ko‘rsatilmaydi." />
          ) : (
            <>
              <p className="small muted" aria-live="polite">
                Topildi: {d.total} ta dars
              </p>
              <div className="lesson-grid">
                {d.items.map((l) => (
                  <LessonCard key={l.id} l={l} showChild={parent} actions={staff && <StaffActions l={l} onEdit={onEdit} />} />
                ))}
              </div>
              {d.total > PAGE && (
                <div className="row" style={{ justifyContent: 'center' }}>
                  <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                    Oldingi
                  </Button>
                  <span className="small muted num">
                    {page + 1} / {Math.ceil(d.total / PAGE)}
                  </span>
                  <Button size="sm" disabled={(page + 1) * PAGE >= d.total} onClick={() => setPage((p) => p + 1)}>
                    Keyingi
                  </Button>
                </div>
              )}
            </>
          )
        }
      </Async>
    </section>
  );
}

// ---------------------------------------------------------------- the editor

/** The next whole hour on the school's clock, with its own date (23:20 → tomorrow, 00:00). */
const nextSlot = () => {
  const d = new Date(Date.now() + 3_600_000);
  return { date: todayIso(d), time: `${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', hourCycle: 'h23' }).format(d)}:00` };
};

function LessonEditor({ lesson, preset = null, onClose }) {
  const { user } = useAuth();
  const assignments = useQuery({
    queryKey: ['exam-assignments', user.role],
    queryFn: () => api.get(user.role === 'admin' ? '/api/admin/assignments' : '/api/teacher/assignments').then((r) => r.items),
  });
  const detail = useQuery({ queryKey: ['lesson', lesson?.id], queryFn: () => api.get(`/api/lessons/${lesson.id}`).then((r) => r.item), enabled: Boolean(lesson) });
  const l = detail.data ?? lesson;
  const [form, setForm] = useState(() => {
    const slot = nextSlot();
    return {
      assignmentId: lesson?.assignmentId ?? '',
      title: lesson?.title ?? '',
      topic: lesson?.topic ?? '',
      chapter: lesson?.chapter ?? '',
      date: lesson?.date ?? slot.date,
      time: lesson?.time ?? slot.time,
      durationMin: String(lesson?.durationMin ?? 45),
      videoMode: lesson?.videoKind === 'youtube' || lesson?.videoKind === 'link' ? 'link' : lesson?.videoKind === 'file' ? 'keep' : (preset?.videoMode ?? 'file'),
      videoUrl: '',
      meetingUrl: lesson?.meetingUrl ?? '',
      notes: lesson?.notes ?? '',
      notifyParents: lesson?.notifyParents ?? true,
      liveMode: lesson?.liveMode ?? preset?.liveMode ?? (lesson?.meetingUrl ? 'link' : 'none'),
      extraAssignmentIds: lesson?.extraAssignmentIds ?? [],
    };
  });
  useEffect(() => {
    if (detail.data?.extraAssignmentIds) setForm((f) => (f.extraTouched ? f : { ...f, extraAssignmentIds: detail.data.extraAssignmentIds }));
  }, [detail.data]);
  const live = useQuery({ queryKey: ['live-status'], queryFn: () => api.get('/api/live/status'), staleTime: 5 * 60_000 });
  useEffect(() => {
    if (detail.data?.videoUrl) setForm((f) => (f.videoUrl ? f : { ...f, videoUrl: detail.data.videoUrl }));
  }, [detail.data]);
  const [video, setVideo] = useState(null);
  const [materials, setMaterials] = useState([]);
  const [progress, setProgress] = useState(null);
  const abort = useRef(null);
  // What an earlier, half-finished attempt already saved: pressing the button again neither makes a
  // second lesson nor sends the same video twice.
  const saved = useRef({ id: null, video: null });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const qc = useQueryClient();
  const toast = useToast();
  const assignment = (assignments.data ?? []).find((a) => a.id === (form.assignmentId || lesson?.assignmentId || assignments.data?.[0]?.id));
  // Other classes or groups of the same teacher the lesson may also be for.
  const extraOptions = assignment ? (assignments.data ?? []).filter((a) => a.id !== assignment.id && (a.teacherId ?? assignment.teacherId) === assignment.teacherId) : [];

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        title: form.title.trim(),
        topic: form.topic.trim() || null,
        chapter: form.chapter.trim() || null,
        date: form.date,
        time: form.time,
        durationMin: Number(form.durationMin),
        meetingUrl: form.liveMode === 'link' ? form.meetingUrl.trim() || null : null,
        videoUrl: form.videoMode === 'link' ? form.videoUrl.trim() || null : null,
        notes: form.notes.trim() || null,
        notifyParents: form.notifyParents,
        liveMode: form.liveMode === 'platform' ? 'platform' : 'none',
        extraAssignmentIds: form.extraAssignmentIds,
      };
      const upload = form.videoMode === 'file' && video && video !== saved.current.video ? video : null;
      let id = lesson?.id ?? saved.current.id;
      // Is there room, and may I add it? Answered before anything is saved or sent.
      if (upload) await api.post(id ? `/api/lessons/${id}/video-check` : '/api/lessons/video-check', { size: upload.size });
      if (id) await api.put(`/api/lessons/${id}`, { ...body, ...(form.videoMode === 'keep' ? { videoUrl: null } : {}), videoUpload: Boolean(upload) });
      else {
        id = (await api.post('/api/lessons', { ...body, assignmentId: form.assignmentId || assignments.data?.[0]?.id, videoUpload: Boolean(upload) })).id;
        saved.current.id = id;
      }
      if (form.videoMode !== 'file' && form.videoMode !== 'keep' && (lesson?.videoKind === 'file' || saved.current.video)) {
        await api.del(`/api/lessons/${id}/video`);
        saved.current.video = null;
      }
      if (upload) {
        const fd = new FormData();
        fd.append('file', upload, upload.name);
        abort.current = new AbortController();
        setProgress(0);
        await uploadWithProgress(`/api/lessons/${id}/video`, fd, { onProgress: setProgress, signal: abort.current.signal });
        saved.current.video = upload;
      }
      // Five files per request; what has gone is taken off the list (a retry sends only the rest).
      let rest = materials;
      while (rest.length) {
        const fd = new FormData();
        for (const m of rest.slice(0, 5)) fd.append('file', m, m.name);
        await api.upload(`/api/lessons/${id}/materials`, fd);
        rest = rest.slice(5);
        setMaterials(rest);
      }
      return id;
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ['lessons'] });
      void qc.invalidateQueries({ queryKey: ['lesson', id] });
      toast(lesson ? 'Dars saqlandi' : 'Dars joylandi — sinfga sayt va Telegram orqali xabar yuborildi');
      onClose();
    },
    onError: (e) => {
      setProgress(null);
      // The lesson itself may already be saved (an upload failed after it): show it in the list.
      if (saved.current.id) void qc.invalidateQueries({ queryKey: ['lessons'] });
      toast(errorText(e), 'error');
    },
  });
  const removeMaterial = useMutation({
    mutationFn: (mid) => api.del(`/api/lessons/${lesson.id}/materials/${mid}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['lesson', lesson.id] }),
    onError: (e) => toast(errorText(e), 'error'),
  });
  const valid = form.title.trim().length >= 2 && form.date && form.time && (lesson || assignments.data?.length);
  return (
    <Modal
      wide
      title={lesson ? 'Darsni tahrirlash' : 'Yangi onlayn dars'}
      onClose={() => {
        abort.current?.abort();
        onClose();
      }}
      footer={
        <>
          <Button
            onClick={() => {
              abort.current?.abort();
              onClose();
            }}
          >
            Bekor qilish
          </Button>
          <Button variant="primary" loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
            {lesson ? 'Saqlash' : 'Darsni joylash'}
          </Button>
        </>
      }
    >
      {progress !== null && (
        <div className="upload-progress" role="status" aria-live="polite">
          <div className="row-between small">
            <span>
              <Upload size={14} aria-hidden /> Video yuklanmoqda…
            </span>
            <span className="num">{Math.round(progress * 100)}%</span>
          </div>
          <progress max={1} value={progress} aria-label="Video yuklanishi" />
        </div>
      )}
      <div className="form-grid cols-2">
        {lesson ? (
          <Field label="Sinf va fan" htmlFor="ls-a">
            <input id="ls-a" className="input" disabled value={`${classOf(lesson)} · ${lesson.subjectName}`} />
          </Field>
        ) : (
          <Field label="Sinf (guruh) va fan" htmlFor="ls-a" hint={assignments.data?.length === 0 ? 'Sizga sinf biriktirilmagan — ma’muriyatga murojaat qiling.' : undefined}>
            <select id="ls-a" className="select" value={form.assignmentId} onChange={(e) => set({ assignmentId: e.target.value })}>
              {(assignments.data ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.className}
                  {a.groupName ? ` · ${a.groupName}` : ''} · {a.subjectName}
                  {user.role === 'admin' ? ` · ${a.teacherName}` : ''}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Dars nomi" htmlFor="ls-t">
          <input id="ls-t" className="input" maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Masalan: Kvadrat tenglamalar" />
        </Field>
        <Field label="Mavzu" htmlFor="ls-topic">
          <input id="ls-topic" className="input" maxLength={200} value={form.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="1-mavzu" />
        </Field>
        <Field label="Bob" htmlFor="ls-ch">
          <input id="ls-ch" className="input" maxLength={100} value={form.chapter} onChange={(e) => set({ chapter: e.target.value })} placeholder="1-bob" />
        </Field>
        <Field label="Dars kuni" htmlFor="ls-date">
          <input id="ls-date" className="input" type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
        </Field>
        <div className="form-grid cols-2" style={{ gap: 12 }}>
          <Field label="Boshlanishi" hint="Toshkent vaqti" htmlFor="ls-time">
            <input id="ls-time" className="input" type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} />
          </Field>
          <Field label="Davomiyligi (daq.)" htmlFor="ls-d">
            <input id="ls-d" className="input" type="number" min={10} max={240} value={form.durationMin} onChange={(e) => set({ durationMin: e.target.value })} />
          </Field>
        </div>
      </div>

      <fieldset className="lesson-video-choice">
        <legend>Video dars</legend>
        <div className="seg" role="group" aria-label="Video manbasi">
          {[
            ...(lesson?.videoKind === 'file' ? [{ v: 'keep', t: 'Yuklangan videoni qoldirish' }] : []),
            { v: 'file', t: lesson?.videoKind === 'file' ? 'Boshqa video yuklash' : 'Video yuklash' },
            { v: 'link', t: 'YouTube / video havola' },
            { v: 'none', t: 'Videosiz' },
          ].map((o) => (
            <button type="button" key={o.v} aria-pressed={form.videoMode === o.v} onClick={() => set({ videoMode: o.v })}>
              {o.t}
            </button>
          ))}
        </div>
        {form.videoMode === 'file' && (
          <Field label="Video fayl" hint="MP4 yoki WebM. Katta fayl yuklanayotganda oynani yopmang — foiz ko‘rinib turadi." htmlFor="ls-vf">
            <input id="ls-vf" className="input" type="file" accept="video/mp4,video/webm,.mp4,.m4v,.webm" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
          </Field>
        )}
        {form.videoMode === 'file' && video && (
          <span className="small muted">
            {video.name} · {fmtSize(video.size)}
          </span>
        )}
        {form.videoMode === 'link' && (
          <Field label="Video havolasi" hint="YouTube havolasi (platformaning o‘zida ochiladi) yoki https:// bilan .mp4 / .webm fayl manzili" htmlFor="ls-vu">
            <input id="ls-vu" className="input" type="url" maxLength={500} placeholder="https://www.youtube.com/watch?v=…" value={form.videoUrl} onChange={(e) => set({ videoUrl: e.target.value })} />
          </Field>
        )}
      </fieldset>

      <fieldset className="lesson-video-choice">
        <legend>Jonli dars</legend>
        <div className="seg" role="group" aria-label="Jonli dars">
          {[
            { v: 'none', t: 'Jonli darssiz' },
            { v: 'platform', t: 'Platformada jonli efir' },
            // Live lessons stay on the platform: the room opens inside the site and the app, nobody is sent to
            // Zoom. A lesson made earlier with an outside link keeps it here until it is changed.
            ...(lesson?.meetingUrl ? [{ v: 'link', t: 'Tashqi havola (avvalgi)' }] : []),
          ].map((o) => (
            <button type="button" key={o.v} aria-pressed={form.liveMode === o.v} onClick={() => set({ liveMode: o.v })}>
              {o.t}
            </button>
          ))}
        </div>
        {form.liveMode === 'platform' && (
          <p className="small" style={{ margin: 0 }}>
            Dars vaqtida (boshlanishidan 1 soat oldindan) dars sahifasida «Efirni boshlash» tugmasi chiqadi. Efirni faqat tanlangan sinf (guruh) o‘quvchilari ko‘radi; sifat har bir o‘quvchining
            internetiga qarab o‘zi moslashadi. Efirni yozib olish va keyin saqlash mumkin.
            {live.data && !live.data.configured && <span className="field-error"> {live.data.message}</span>}
          </p>
        )}
        {form.liveMode === 'link' && (
          <Field label="Jonli dars havolasi" hint="Zoom, Google Meet, Microsoft Teams yoki Jitsi — dars vaqtida «Jonli darsga kirish» tugmasi shu havolani ochadi" htmlFor="ls-u">
            <input id="ls-u" className="input" type="url" maxLength={500} placeholder="https://meet.google.com/…" value={form.meetingUrl} onChange={(e) => set({ meetingUrl: e.target.value })} />
          </Field>
        )}
        {extraOptions.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <span className="small">
              <strong>Yana qaysi sinflar (guruhlar) uchun</strong> — shu o‘qituvchining boshqa sinflari
            </span>
            <div className="row" style={{ flexWrap: 'wrap', gap: '6px 14px' }}>
              {extraOptions.map((a) => (
                <label key={a.id} className="row small" style={{ gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={form.extraAssignmentIds.includes(a.id)}
                    onChange={(e) =>
                      set({
                        extraTouched: true,
                        extraAssignmentIds: e.target.checked ? [...form.extraAssignmentIds, a.id].slice(0, 8) : form.extraAssignmentIds.filter((x) => x !== a.id),
                      })
                    }
                  />
                  {classOf(a)} · {a.subjectName}
                </label>
              ))}
            </div>
          </div>
        )}
      </fieldset>

      <Field label="Dars materiallari" hint="PDF, rasm, Word, PowerPoint, Excel — bitta darsga 10 tagacha" htmlFor="ls-m">
        <input
          id="ls-m"
          className="input"
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.pptx,.xlsx,application/pdf,image/*"
          onChange={(e) => setMaterials(Array.from(e.target.files ?? []))}
        />
      </Field>
      {(l?.materials?.length ?? 0) > 0 && (
        <ul className="plain-list">
          {l.materials.map((m) => (
            <li key={m.id} className="row-between small">
              <span>
                <FileText size={14} aria-hidden /> {m.title} <span className="muted">· {fmtSize(m.file.size)}</span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="btn-icon"
                aria-label={`${m.title} — o‘chirish`}
                loading={removeMaterial.isPending && removeMaterial.variables === m.id}
                onClick={() => removeMaterial.mutate(m.id)}
              >
                <Trash2 size={14} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Field label="Izoh" htmlFor="ls-n">
        <textarea id="ls-n" className="input" rows={2} maxLength={1000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
      <label className="row small" style={{ gap: 8 }}>
        <input type="checkbox" checked={form.notifyParents} onChange={(e) => set({ notifyParents: e.target.checked })} /> Ota-onalarga ham xabar yuborilsin
      </label>
      {!lesson && assignment && (
        <p className="small muted" style={{ margin: 0 }}>
          Xabar faqat {classOf(assignment)}
          {form.extraAssignmentIds.length ? ` (va yana ${form.extraAssignmentIds.length} ta sinf/guruh)` : ''} o‘quvchilariga{form.notifyParents ? ' va ularning ota-onalariga' : ''} boradi (sayt,
          ilova va Telegram).
        </p>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- one lesson

/** The lesson page: the video in the platform's own player, the live link at its time, the materials. */
export function LessonPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const staff = user.role === 'admin' || user.role === 'teacher';
  const [edit, setEdit] = useState(false);
  const q = useQuery({ queryKey: ['lesson', id], queryFn: () => api.get(`/api/lessons/${id}`).then((r) => r.item), refetchInterval: 30_000 });
  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <Button size="sm" variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/app/lessons'))}>
          Onlayn darslar
        </Button>
      </div>
      <Async q={q}>
        {(l) => (
          <div className="lesson-page enter enter-1">
            <div className="stack">
              <header className="stack" style={{ gap: 8 }}>
                <div className="lesson-card-top">
                  <span className={`badge ${PHASE_BADGE[l.phase] ?? 'badge'}`}>
                    {l.phase === 'live' && <span className="live-dot" aria-hidden />} {l.statusLabel}
                  </span>
                  <span className="badge badge-blue">{l.subjectName}</span>
                  <span className="badge">{classOf(l)}</span>
                </div>
                <h1 className="lesson-title">{l.title}</h1>
                {topicOf(l) && (
                  <p className="muted lesson-topic">
                    <BookOpen size={15} aria-hidden /> {topicOf(l)}
                  </p>
                )}
              </header>
              <LessonStage l={l} />
              {l.notes && (
                <section className="card" aria-labelledby="note-title">
                  <div className="card-head">
                    <h2 id="note-title">Izoh</h2>
                  </div>
                  <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{l.notes}</p>
                </section>
              )}
            </div>
            <aside className="stack">
              <section className="card stack">
                <dl className="dl-grid small">
                  <dt>Sana</dt>
                  <dd>{fmtDate(l.date)}</dd>
                  <dt>Boshlanish vaqti</dt>
                  <dd className="num">{l.time} (Toshkent)</dd>
                  <dt>Davomiyligi</dt>
                  <dd>{l.durationMin} daqiqa</dd>
                  <dt>O‘qituvchi</dt>
                  <dd>{l.teacherName}</dd>
                  <dt>Sinf</dt>
                  <dd>{classOf(l)}</dd>
                </dl>
                {/* This page is where the video plays: only the live link goes elsewhere (shown here when the video takes the stage). */}
                {l.action.enabled && l.action.target === 'meeting' && l.video && <LessonAction l={l} />}
                {staff && l.canManage && l.phase !== 'cancelled' && (
                  <div className="row">
                    <Button size="sm" icon={<Pencil size={14} />} onClick={() => setEdit(true)}>
                      Tahrirlash
                    </Button>
                    <StaffActions l={l} onEdit={() => setEdit(true)} inPage />
                  </div>
                )}
              </section>
              <section className="card stack" aria-labelledby="mat-title">
                <div className="card-head" style={{ marginBottom: 0 }}>
                  <h2 id="mat-title" className="row" style={{ gap: 8 }}>
                    <Paperclip size={17} aria-hidden /> Dars materiallari
                  </h2>
                </div>
                {l.materials.length === 0 ? (
                  <p className="small muted" style={{ margin: 0 }}>
                    Material biriktirilmagan.
                  </p>
                ) : (
                  <ul className="plain-list">
                    {l.materials.map((m) => (
                      <li key={m.id}>
                        <a className="lesson-material" href={`/api/lessons/${l.id}/materials/${m.id}/file`} target="_blank" rel="noreferrer">
                          <FileText size={16} aria-hidden />
                          <span>
                            {m.title}
                            <span className="tiny muted"> · {fmtSize(m.file.size)}</span>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </aside>
            {edit && <LessonEditor lesson={l} onClose={() => setEdit(false)} />}
          </div>
        )}
      </Async>
    </>
  );
}

/**
 * A lesson streamed on the platform: the teacher goes on air, the class's students join from here; while
 * waiting an honest message; afterwards the stream's recordings (with what this viewer may watch).
 */
function PlatformStage({ l }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const host = user.role === 'teacher' && l.canManage;
  const params = new URLSearchParams(window.location.search);
  const [open, setOpen] = useState(params.get('live') === '1');
  const [checking, setChecking] = useState(false);
  const recs = useQuery({
    queryKey: ['lesson', l.id, 'recordings'],
    queryFn: () => api.get(`/api/lessons/${l.id}/recordings`),
    refetchInterval: (query) => (query.state.data?.items?.some((r) => r.status === 'processing') ? 15_000 : false),
  });
  const live = useQuery({ queryKey: ['live-status'], queryFn: () => api.get('/api/live/status'), staleTime: 5 * 60_000 });
  // The relay (no LiveKit) needs no connection test: if the site opens, the stream's path works.
  const Room = live.data?.mode === 'relay' ? RelayRoom : LiveRoom;
  const canCheck = live.data?.configured && live.data?.mode !== 'relay';
  const start = useMutation({
    mutationFn: () => api.post(`/api/lessons/${l.id}/live/start`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lesson', l.id] });
      setOpen(true);
      toast('Efir boshlandi — o‘quvchilarga xabar yuborildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  // The teacher went on air while this page is open: the student's page offers (and opens) the stream.
  useEffect(() => {
    const on = (e) => {
      const d = e.detail;
      if (d?.kind !== 'lesson' || d.id !== l.id) return;
      if (d.state === 'started' && user.role === 'student') setOpen(true);
      if (d.state === 'ended') setOpen(false);
    };
    window.addEventListener('m28-live', on);
    return () => window.removeEventListener('m28-live', on);
  }, [l.id, user.role]);
  const join = useCallback(() => api.post(`/api/lessons/${l.id}/live/join`), [l.id]);
  const presence = useCallback(() => api.post(`/api/lessons/${l.id}/live/presence`), [l.id]);
  const end = useCallback(async () => {
    await api.post(`/api/lessons/${l.id}/live/end`);
    void qc.invalidateQueries({ queryKey: ['lesson', l.id] });
    void qc.invalidateQueries({ queryKey: ['lessons'] });
  }, [l.id, qc]);
  const leave = useCallback(() => {
    setOpen(false);
    void qc.invalidateQueries({ queryKey: ['lesson', l.id] });
    void qc.invalidateQueries({ queryKey: ['lesson', l.id, 'recordings'] });
  }, [l.id, qc]);
  const recordings = recs.data?.items ?? [];
  const canStart = host && !l.onAir && l.phase !== 'ended' && l.phase !== 'cancelled' && new Date(l.startsAt).getTime() - Date.now() <= 60 * 60_000;

  if (l.onAir && open && user.role !== 'parent')
    return (
      <Suspense
        fallback={
          <div className="live-room live-room-msg" role="status">
            <span className="spinner" aria-hidden /> Jonli efir ochilmoqda…
          </div>
        }
      >
        <Room
          kind="lesson"
          relayBase={`/api/live/relay/lesson/${l.id}`}
          title={l.title}
          subtitle={`${l.subjectName} · ${classOf(l)} · ${l.teacherName}`}
          join={join}
          presence={presence}
          onLeave={leave}
          onEnd={host ? end : undefined}
          recordUrl={host ? `/api/lessons/${l.id}/recordings` : undefined}
        />
      </Suspense>
    );
  return (
    <div className="stack">
      <div className="lesson-stage-empty" role="status">
        <Radio size={34} aria-hidden />
        {l.onAir ? (
          user.role === 'parent' ? (
            <>
              <strong>Dars jonli efirda</strong>
              <span className="small">Jonli darsni shu dars o‘quvchilari ko‘radi. Yozuv saqlansa, dars tugagach shu yerda chiqadi.</span>
            </>
          ) : (
            <>
              <strong>Dars jonli efirda</strong>
              <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
                <Button variant="primary" icon={<Radio size={16} />} onClick={() => setOpen(true)}>
                  {host ? 'Efirga qaytish' : 'Jonli darsga kirish'}
                </Button>
                {host && (
                  <Button
                    variant="danger"
                    icon={<Square size={16} />}
                    onClick={() => {
                      if (confirm('Efirni hamma uchun tugatasizmi?'))
                        void end().then(
                          () => toast('Efir tugatildi'),
                          (e) => toast(errorText(e), 'error'),
                        );
                    }}
                  >
                    Efirni tugatish
                  </Button>
                )}
              </div>
            </>
          )
        ) : l.phase === 'cancelled' ? (
          <>
            <strong>Dars bekor qilingan</strong>
            <span className="small">Bu dars o‘tkazilmaydi.</span>
          </>
        ) : l.phase === 'ended' || l.liveEndedAt ? (
          <>
            <strong>Efir tugagan</strong>
            <span className="small">{recordings.length ? 'Efir yozuvi pastda.' : 'Bu efir yozib olinmagan (yoki yozuv hali tayyorlanmoqda).'}</span>
          </>
        ) : (
          <>
            <strong>{host ? 'Efir hali boshlanmagan' : 'Dars hali boshlanmadi'}</strong>
            <span className="small">
              Dars {fmtDate(l.date)}, {l.time} da. {host ? 'Boshlanishidan 1 soat oldindan efirni boshlashingiz mumkin.' : 'Ustoz efirni boshlaganda bu sahifa o‘zi ochiladi va xabar keladi.'}
            </span>
            <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
              {host &&
                (live.data?.configured === false ? (
                  <span className="small field-error">{live.data.message}</span>
                ) : (
                  <Button variant="primary" icon={<Radio size={16} />} loading={start.isPending} disabled={!canStart} onClick={() => start.mutate()}>
                    Efirni boshlash
                  </Button>
                ))}
              {user.role !== 'parent' && canCheck && (
                <Button icon={<Activity size={16} />} onClick={() => setChecking(true)}>
                  Ulanishni tekshirish
                </Button>
              )}
            </div>
            {!host && user.role !== 'parent' && canCheck && (
              <span className="tiny muted">Dars boshlanishidan oldin «Ulanishni tekshirish» bilan internet va qurilmangiz efirga tayyorligini bilib oling.</span>
            )}
          </>
        )}
      </div>
      {checking && (
        <Suspense fallback={null}>
          <LiveCheck onClose={() => setChecking(false)} />
        </Suspense>
      )}
      {(recordings.length > 0 || l.phase === 'ended') && (
        <section className="card stack" aria-labelledby="lrec-title">
          <div className="card-head" style={{ marginBottom: 0 }}>
            <h2 id="lrec-title">Efir yozuvi</h2>
          </div>
          <Recordings
            items={recordings}
            lesson
            queryKey={['lesson', l.id, 'recordings']}
            empty={
              <p className="small muted" style={{ margin: 0 }}>
                Yozuv yo‘q.
              </p>
            }
          />
        </section>
      )}
      {host && (l.onAir || l.liveEndedAt) && <LiveAttendance id={l.id} />}
    </div>
  );
}

function LiveAttendance({ id }) {
  const q = useQuery({ queryKey: ['lesson', id, 'attendance'], queryFn: () => api.get(`/api/lessons/${id}/live/attendance`), refetchInterval: 30_000 });
  const items = q.data?.items ?? [];
  const came = items.filter((s) => s.joinedAt);
  return (
    <section className="card stack" aria-labelledby="latt-title">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="latt-title">Efirda qatnashganlar</h2>
        <span className="small muted">
          {came.length} / {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          O‘quvchilar ro‘yxati bo‘sh.
        </p>
      ) : (
        <ul className="plain-list small">
          {items.map((s) => (
            <li key={s.id} className="row-between">
              <span>{s.fullName}</span>
              <span className={s.joinedAt ? '' : 'muted'}>{s.joinedAt ? `${Math.max(1, Math.round(s.seconds / 60))} daq.` : 'kirmagan'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What is shown where the video goes: the player, the live link, or an honest message. */
function LessonStage({ l }) {
  if (l.liveMode === 'platform' && !l.video) return <PlatformStage l={l} />;
  const v = l.video;
  if (v?.kind === 'file') return <VideoPlayer src={`/api/lessons/${l.id}/video`} title={l.title} />;
  if (v?.kind === 'youtube') return <YouTubeEmbed src={v.embedUrl} title={l.title} />;
  if (v?.kind === 'link') return <VideoPlayer src={v.url} title={l.title} />;
  const message =
    l.phase === 'cancelled'
      ? ['Dars bekor qilingan', 'Bu dars o‘tkazilmaydi.']
      : l.phase === 'scheduled'
        ? ['Dars hali boshlanmagan', `Dars ${fmtDate(l.date)}, ${l.time} da boshlanadi. Boshlanishiga 10 daqiqa qolganda shu yerda ochiladi.`]
        : l.meetingUrl
          ? ['Jonli dars', `Dars ${l.provider} orqali jonli o‘tadi — «${l.action.label}» tugmasini bosing.`]
          : l.phase === 'ended'
            ? ['Yozuv yo‘q', 'Bu dars uchun video yozuv joylanmagan.']
            : ['Video hali qo‘shilmagan', 'O‘qituvchi videoni joylagach shu yerda ochiladi.'];
  return (
    <div className="lesson-stage-empty" role="status">
      <Video size={34} aria-hidden />
      <strong>{message[0]}</strong>
      <span className="small">{message[1]}</span>
      {l.action.enabled && l.action.target === 'meeting' && <LessonAction l={l} />}
    </div>
  );
}

/** A parent's view of a child's online lessons (inside the child's page). */
export function ChildLessons({ studentId }) {
  const q = useQuery({ queryKey: ['lessons', 'child', studentId], queryFn: () => api.get(`/api/students/${studentId}/lessons?sort=date_desc&limit=50`) });
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  return (
    <Async q={q}>
      {() =>
        items.length === 0 ? (
          <Empty icon={<Video size={26} />} title="Onlayn dars yo‘q" />
        ) : (
          <div className="lesson-grid">
            {items.map((l) => (
              <LessonCard key={l.id} l={l} />
            ))}
          </div>
        )
      }
    </Async>
  );
}
