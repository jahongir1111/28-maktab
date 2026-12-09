import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Radio } from 'lucide-react';
import { Button, Modal, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';

const LiveRoom = lazy(() => import('../components/LiveRoom'));
// Without a LiveKit server live video goes through the website itself (components/RelayRoom.jsx).
const RelayRoom = lazy(() => import('../components/RelayRoom'));

/** Tells the app's web view to close (the app listens); in a browser, goes to the lesson's, meeting's or broadcast's page. */
function closeView(navigate, kind, id) {
  if (window.ReactNativeWebView?.postMessage) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'close' }));
  else navigate(kind === 'meeting' ? `/app/meetings/${id}` : kind === 'broadcast' ? `/app/broadcasts/${id}` : `/app/lessons/${id}`);
}

function Message({ title, text, children }) {
  return (
    <main className="live-page">
      <div className="live-room live-room-msg" role="status">
        <Radio size={30} aria-hidden />
        <strong>{title}</strong>
        {text && <span className="small muted">{text}</span>}
        {children}
      </div>
    </main>
  );
}

/**
 * One live room on its own page — what the mobile app opens in its web view (`/live/<kind>/<id>?t=…`). The
 * one-time ticket from the app signs this web view in (a short session); the same rules as everywhere
 * decide who may enter and with which rights.
 */
export default function LivePage() {
  const { kind, id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, loading } = useAuth();
  const ticket = params.get('t');
  const [ready, setReady] = useState(!ticket);
  const [error, setError] = useState(null);
  const started = useRef(false);

  useEffect(() => {
    if (!ticket || started.current) return;
    started.current = true;
    api
      .post('/api/live/ticket/redeem', { ticket, kind, id })
      .then(async () => {
        // The ticket is used up: it never stays in the address (history, screenshots).
        window.history.replaceState(null, '', `/live/${kind}/${id}`);
        await qc.refetchQueries({ queryKey: ['me'] });
        setReady(true);
      })
      .catch((e) => setError(errorText(e)));
  }, [ticket, kind, id, qc]);

  if (kind !== 'lesson' && kind !== 'meeting' && kind !== 'broadcast') return <Message title="Havola noto‘g‘ri" />;
  if (error) return <Message title="Kirib bo‘lmadi" text={`${error} Ilovada efirni qayta oching.`} />;
  if (!ready || loading) return <Message title="Jonli efir ochilmoqda…" />;
  if (!user)
    return (
      <Message title="Tizimga kiring" text="Efirni ilovadan yoki saytga kirib oching.">
        <Link className="btn btn-primary" to="/login" state={{ from: `/live/${kind}/${id}` }}>
          Kirish
        </Link>
      </Message>
    );
  const onClose = () => closeView(navigate, kind, id);
  if (kind === 'broadcast') return <BroadcastLive id={id} onClose={onClose} />;
  return kind === 'lesson' ? <LessonLive id={id} onClose={onClose} /> : <MeetingLive id={id} onClose={onClose} />;
}

function Room(props) {
  const status = useQuery({ queryKey: ['live-status'], queryFn: () => api.get('/api/live/status'), staleTime: 5 * 60_000 });
  if (status.isPending) return <Message title="Jonli efir ochilmoqda…" />;
  const Comp = status.data?.mode === 'relay' ? RelayRoom : LiveRoom;
  return (
    <main className="live-page">
      <Suspense fallback={<Message title="Jonli efir ochilmoqda…" />}>
        <Comp {...props} />
      </Suspense>
    </main>
  );
}

function LessonLive({ id, onClose }) {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['lesson', id], queryFn: () => api.get(`/api/lessons/${id}`).then((r) => r.item), refetchInterval: 20_000 });
  const join = useCallback(() => api.post(`/api/lessons/${id}/live/join`), [id]);
  const presence = useCallback(() => api.post(`/api/lessons/${id}/live/presence`), [id]);
  const end = useCallback(() => api.post(`/api/lessons/${id}/live/end`), [id]);
  if (q.isPending) return <Message title="Yuklanmoqda…" />;
  if (q.isError) return <Message title="Dars ochilmadi" text={errorText(q.error)} />;
  const l = q.data;
  if (l.liveMode !== 'platform') return <Message title="Bu dars platformadagi jonli efir emas" />;
  if (user.role === 'parent') return <Message title="Jonli darsni shu dars o‘quvchilari ko‘radi" text="Yozuv saqlansa, dars tugagach ilovada chiqadi." />;
  if (!l.onAir)
    return (
      <Message
        title={l.liveEndedAt || l.phase === 'ended' ? 'Efir tugagan' : 'Efir hali boshlanmagan'}
        text={l.liveEndedAt ? undefined : `Dars ${fmtDate(l.date)}, ${l.time} da. Ustoz efirni boshlaganda xabar keladi.`}
      >
        <Button onClick={onClose}>Yopish</Button>
      </Message>
    );
  const host = user.role === 'teacher' && l.canManage;
  return (
    <Room
      kind="lesson"
      relayBase={`/api/live/relay/lesson/${id}`}
      title={l.title}
      subtitle={`${l.subjectName} · ${l.className} · ${l.teacherName}`}
      join={join}
      presence={presence}
      onLeave={onClose}
      onEnd={host ? end : undefined}
      recordUrl={host ? `/api/lessons/${id}/recordings` : undefined}
    />
  );
}

function MeetingLive({ id, onClose }) {
  const q = useQuery({ queryKey: ['meeting', id], queryFn: () => api.get(`/api/meetings/${id}`), refetchInterval: 20_000 });
  const status = useQuery({ queryKey: ['live-status'], queryFn: () => api.get('/api/live/status'), staleTime: 5 * 60_000 });
  const consent = useRef(null);
  const [asked, setAsked] = useState(false);
  const join = useCallback(() => api.post(`/api/meetings/${id}/join`, { consentRecording: Boolean(consent.current) }), [id]);
  const presence = useCallback(() => api.post(`/api/meetings/${id}/presence`), [id]);
  const end = useCallback(() => api.post(`/api/meetings/${id}/end`), [id]);
  if (q.isPending || status.isPending) return <Message title="Yuklanmoqda…" />;
  if (q.isError) return <Message title="Majlis ochilmadi" text={errorText(q.error)} />;
  const m = q.data;
  // In relay mode parents only watch and listen (one-way video), so there is no "may I speak" consent to ask.
  const relay = status.data?.mode === 'relay';
  if (m.status !== 'live')
    return (
      <Message
        title={m.status === 'ended' ? 'Majlis tugagan' : m.status === 'cancelled' ? 'Majlis bekor qilingan' : 'Majlis hali boshlanmagan'}
        text={m.status === 'scheduled' ? `${fmtDate(m.date)}, ${m.time} da boshlanadi.` : undefined}
      >
        <Button onClick={onClose}>Yopish</Button>
      </Message>
    );
  const host = m.role === 'host';
  if (!host && !relay && m.recordingPlanned && !m.consentGiven && consent.current === null && !asked)
    return (
      <main className="live-page">
        <Modal
          title="Majlis yozib olinmoqda"
          onClose={onClose}
          footer={
            <>
              <Button
                onClick={() => {
                  consent.current = false;
                  setAsked(true);
                }}
              >
                Faqat tinglayman
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  consent.current = true;
                  setAsked(true);
                }}
              >
                Roziman — gapira olaman
              </Button>
            </>
          }
        >
          <p>{m.notice}</p>
        </Modal>
      </main>
    );
  if (consent.current === null) consent.current = relay ? false : Boolean(m.consentGiven);
  return (
    <Room
      kind="meeting"
      relayBase={`/api/live/relay/meeting/${id}`}
      title={`${m.className} — ${m.topic}`}
      subtitle="Ota-onalar majlisi"
      join={join}
      presence={presence}
      onLeave={onClose}
      onEnd={host ? end : undefined}
      recordUrl={host && m.recordingPlanned ? `/api/meetings/${id}/recordings` : undefined}
      recordNotice={m.notice}
    />
  );
}

/** The administration's broadcast (services/broadcasts.ts): the host sends from this device, the audience watches. */
function BroadcastLive({ id, onClose }) {
  const q = useQuery({ queryKey: ['broadcast', id], queryFn: () => api.get(`/api/broadcasts/${id}`), refetchInterval: 20_000 });
  const join = useCallback(() => api.post(`/api/broadcasts/${id}/join`), [id]);
  const presence = useCallback(() => api.post(`/api/broadcasts/${id}/presence`), [id]);
  const end = useCallback(() => api.post(`/api/broadcasts/${id}/end`), [id]);
  if (q.isPending) return <Message title="Yuklanmoqda…" />;
  if (q.isError) return <Message title="Efir ochilmadi" text={errorText(q.error)} />;
  const b = q.data;
  if (!b.onAir)
    return (
      <Message title="Efir tugagan" text={b.recordings?.length ? 'Yozuvi efir sahifasida.' : undefined}>
        <Button onClick={onClose}>Yopish</Button>
      </Message>
    );
  const host = b.role === 'host';
  return (
    <Room
      kind="broadcast"
      relayBase={`/api/live/relay/broadcast/${id}`}
      title={b.title}
      subtitle={`Maktab efiri · ${b.audience}`}
      join={join}
      presence={presence}
      onLeave={onClose}
      onEnd={host || b.manage ? end : undefined}
      recordUrl={host && b.record ? `/api/broadcasts/${id}/recordings` : undefined}
      recordNotice={b.record ? 'Efir yozib olinadi — yozuv shu efir tomoshabinlariga ochiq bo‘ladi.' : undefined}
    />
  );
}
