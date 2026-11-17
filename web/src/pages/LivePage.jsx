import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Radio } from 'lucide-react';
import { Button, Modal, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';

const LiveRoom = lazy(() => import('../components/LiveRoom'));

/** Tells the app's web view to close (the app listens); in a browser, goes to the lesson's or meeting's page. */
function closeView(navigate, kind, id) {
  if (window.ReactNativeWebView?.postMessage) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'close' }));
  else navigate(kind === 'meeting' ? `/app/meetings/${id}` : `/app/lessons/${id}`);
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

  if (kind !== 'lesson' && kind !== 'meeting') return <Message title="Havola noto‘g‘ri" />;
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
  return kind === 'lesson' ? <LessonLive id={id} onClose={() => closeView(navigate, kind, id)} /> : <MeetingLive id={id} onClose={() => closeView(navigate, kind, id)} />;
}

function Room(props) {
  return (
    <main className="live-page">
      <Suspense fallback={<Message title="Jonli efir ochilmoqda…" />}>
        <LiveRoom {...props} />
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
  const consent = useRef(null);
  const [asked, setAsked] = useState(false);
  const join = useCallback(() => api.post(`/api/meetings/${id}/join`, { consentRecording: Boolean(consent.current) }), [id]);
  const presence = useCallback(() => api.post(`/api/meetings/${id}/presence`), [id]);
  const end = useCallback(() => api.post(`/api/meetings/${id}/end`), [id]);
  if (q.isPending) return <Message title="Yuklanmoqda…" />;
  if (q.isError) return <Message title="Majlis ochilmadi" text={errorText(q.error)} />;
  const m = q.data;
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
  if (!host && m.recordingPlanned && !m.consentGiven && consent.current === null && !asked)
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
  if (consent.current === null) consent.current = Boolean(m.consentGiven);
  return (
    <Room
      kind="meeting"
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
