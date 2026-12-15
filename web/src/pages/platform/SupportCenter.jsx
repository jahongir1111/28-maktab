import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { AlertTriangle, ArrowLeft, Building2, Copy, Headset, Lock, Search, Send, ShieldCheck, Sparkles, UserRound, X } from 'lucide-react';
import '../../styles/support.css';
import { api } from '../../lib/api';
import { fmtDateTime, ROLE_LABEL } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { Button, Empty, ErrorState, Field, ListSkeleton, PageHeader } from '../../components/ui';
import { SpeakButton } from '../../components/SpeakButton';
import { Attachment, KIND_LABEL, StatusBadge, SUPPORT_KINDS } from '../Support';

const TABS = [
  ['open', 'Ochiq'],
  ['new', 'Yangi'],
  ['in_review', 'Ko‘rib chiqilmoqda'],
  ['waiting_user', 'Javob kutilmoqda'],
  ['answered', 'Javob berildi'],
  ['resolved', 'Hal qilingan'],
  ['closed', 'Yopilgan'],
  ['all', 'Hammasi'],
];
const STATUSES = [
  ['new', 'Yangi'],
  ['in_review', 'Ko‘rib chiqilmoqda'],
  ['answered', 'Javob berildi'],
  ['waiting_user', 'Foydalanuvchi javobi kutilmoqda'],
  ['resolved', 'Hal qilindi'],
  ['closed', 'Yopildi'],
];
const PRIORITIES = [
  ['normal', 'Oddiy', ''],
  ['medium', 'O‘rta', 'badge-blue'],
  ['important', 'Muhim', 'badge-orange'],
  ['urgent', 'Shoshilinch', 'badge-red'],
];
const PRIORITY = Object.fromEntries(PRIORITIES.map(([k, l, c]) => [k, { label: l, cls: c }]));
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

function PriorityBadge({ priority }) {
  const p = PRIORITY[priority] ?? { label: priority, cls: '' };
  return <span className={`badge ${p.cls}`}>{p.label}</span>;
}

/**
 * Global Support Center (the platform owner): every school's tickets in one place — tabs by status, search (school,
 * person, user id, #number), filters; a ticket with the writer's school and role, internal notes, status and priority,
 * and «AI tahlil» that only drafts (the owner reads, edits and sends).
 */
export function SupportCenter() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('t');
  const [tab, setTab] = useState('open');
  const [f, setF] = useState({ q: '', school: '', kind: '', priority: '', from: '', to: '' });
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(f.q.trim()), 300);
    return () => clearTimeout(t);
  }, [f.q]);
  const qs = new URLSearchParams({
    status: tab,
    ...(q ? { q } : {}),
    ...(f.school ? { school: f.school } : {}),
    ...(f.kind ? { kind: f.kind } : {}),
    ...(f.priority ? { priority: f.priority } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
  });
  const list = useQuery({ queryKey: ['support', 'center', qs.toString()], queryFn: () => api.get(`/api/platform/support/tickets?${qs}`), refetchInterval: 60_000, placeholderData: (prev) => prev });
  const counts = list.data?.counts ?? {};
  const tabCount = (k) =>
    k === 'all'
      ? Object.values(counts).reduce((a, b) => a + b, 0)
      : k === 'open'
        ? (counts.new ?? 0) + (counts.in_review ?? 0) + (counts.waiting_user ?? 0) + (counts.answered ?? 0)
        : (counts[k] ?? 0);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  return (
    <div className="sp-page" data-pane={selected ? 'thread' : 'list'}>
      <PageHeader
        eyebrow="Platforma egasi"
        title="Global Support Center"
        subtitle="Barcha maktablardan kelgan murojaatlar: direktor, o‘qituvchi, o‘quvchi va ota-onalar. Ichki izohlarni foydalanuvchi ko‘rmaydi; AI faqat tahlil va javob loyihasini tayyorlaydi — yuborish sizda."
      />
      <div className="tabs sp-tabs enter enter-1" role="tablist" aria-label="Murojaat holati">
        {TABS.map(([k, label]) => (
          <button type="button" key={k} role="tab" aria-selected={tab === k} className="tab" onClick={() => setTab(k)} data-testid={`sc-tab-${k}`}>
            {label} <span className="sp-tab-n">{tabCount(k)}</span>
          </button>
        ))}
      </div>
      <div className="sp-filters card enter enter-1">
        <label className="sp-search">
          <Search size={16} aria-hidden />
          <input className="input" placeholder="Maktab, ism, foydalanuvchi ID yoki #raqam" value={f.q} onChange={(e) => set({ q: e.target.value })} aria-label="Qidirish" data-testid="sc-search" />
        </label>
        <select className="select" value={f.school} onChange={(e) => set({ school: e.target.value })} aria-label="Maktab">
          <option value="">Barcha maktablar</option>
          {(list.data?.schools ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select className="select" value={f.kind} onChange={(e) => set({ kind: e.target.value })} aria-label="Murojaat turi">
          <option value="">Barcha turlar</option>
          {SUPPORT_KINDS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select className="select" value={f.priority} onChange={(e) => set({ priority: e.target.value })} aria-label="Muhimlik">
          <option value="">Har qanday muhimlik</option>
          {PRIORITIES.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <span className="sp-dates">
          <input className="input" type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} aria-label="Sanadan" />
          <span aria-hidden>—</span>
          <input className="input" type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} aria-label="Sanagacha" />
        </span>
      </div>
      <div className="sp-layout sp-layout-wide enter enter-2" data-pane={selected ? 'thread' : 'list'}>
        <section className="sp-list card" aria-label="Murojaatlar">
          {list.isPending ? (
            <ListSkeleton rows={6} />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : list.data.items.length === 0 ? (
            <Empty icon={<Headset size={28} />} title="Murojaat yo‘q" text={q || f.school || f.kind || f.priority ? 'Filtrga mos murojaat topilmadi.' : 'Bu bo‘limda hozircha murojaat yo‘q.'} />
          ) : (
            <ul className="sp-tickets">
              {list.data.items.map((t) => (
                <li key={t.id}>
                  <button type="button" className="sp-ticket" aria-current={selected === t.id ? 'true' : undefined} onClick={() => setParams({ t: t.id })} data-testid="sc-ticket">
                    <span className="sp-ticket-top">
                      <span className="sp-num">#{t.number}</span>
                      <StatusBadge status={t.status} owner />
                      {t.priority !== 'normal' && <PriorityBadge priority={t.priority} />}
                      {t.unread > 0 && (
                        <span className="nav-count" title={`${t.unread} ta o‘qilmagan xabar`}>
                          {t.unread}
                          <span className="sr-only"> ta o‘qilmagan xabar</span>
                        </span>
                      )}
                    </span>
                    <span className="sp-subject">{t.subject}</span>
                    <span className="tiny muted">
                      {t.userName} · {ROLE_LABEL[t.role] ?? t.role} · {t.schoolName}
                    </span>
                    <span className="tiny muted">
                      {KIND_LABEL[t.kind] ?? t.kind} · {fmtDateTime(t.createdAt)}
                      {t.lastOwnerReplyAt ? ` · javob: ${fmtDateTime(t.lastOwnerReplyAt)}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="sp-main">
          {selected ? (
            <OwnerThread id={selected} onBack={() => setParams({})} />
          ) : (
            <div className="card sp-hello">
              <Headset size={36} aria-hidden />
              <h2>Murojaatni tanlang</h2>
              <p className="muted">Yangi va javob kutayotganlar ro‘yxat boshida. Ochganingizda yangi murojaat «Ko‘rib chiqilmoqda» bo‘ladi va foydalanuvchi buni ko‘radi.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function OwnerThread({ id, onBack }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['support', 'owner-ticket', id], queryFn: () => api.get(`/api/platform/support/tickets/${id}`), refetchInterval: 30_000 });
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [then, setThen] = useState('answered');
  const [clientId, setClientId] = useState(newId);
  const [ai, setAi] = useState(null);
  const listRef = useRef(null);
  const userMessages = q.data?.messages.filter((m) => !m.fromOwner).length ?? 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when the writer's messages change
  useEffect(() => {
    if (!q.data) return;
    void api
      .post(`/api/platform/support/tickets/${id}/read`)
      .then(() => {
        // Opening a new ticket made it «Ko‘rib chiqilmoqda»: the ticket, the list and the menu badge follow.
        void qc.invalidateQueries({ queryKey: ['support', 'owner-ticket', id] });
        void qc.invalidateQueries({ queryKey: ['support', 'center'] });
        void qc.invalidateQueries({ queryKey: ['support', 'unread'] });
      })
      .catch(() => undefined);
  }, [id, userMessages, Boolean(q.data)]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new ticket starts with an empty reply box and no analysis
  useEffect(() => {
    setAi(null);
    setReply('');
    setInternal(false);
  }, [id]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to the newest message when the conversation grows
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [q.data?.messages.length]);

  const refresh = (data) => {
    qc.setQueryData(['support', 'owner-ticket', id], data);
    void qc.invalidateQueries({ queryKey: ['support', 'center'] });
    void qc.invalidateQueries({ queryKey: ['support', 'unread'] });
  };
  const send = useMutation({
    mutationFn: () => api.post(`/api/platform/support/tickets/${id}/messages`, { body: reply, internal, clientId, ...(internal ? {} : { status: then }) }),
    onSuccess: (d) => {
      refresh(d);
      setReply('');
      setClientId(newId());
      toast(internal ? 'Ichki izoh saqlandi (foydalanuvchi ko‘rmaydi)' : 'Javob yuborildi');
    },
    onError: (e) => toast(e.message, 'error'),
  });
  const update = useMutation({
    mutationFn: (patch) => api.patch(`/api/platform/support/tickets/${id}`, patch),
    onSuccess: (d) => {
      refresh(d);
      toast('Saqlandi');
    },
    onError: (e) => toast(e.message, 'error'),
  });
  const analyze = useMutation({
    mutationFn: () => api.post(`/api/platform/support/tickets/${id}/analyze`),
    onSuccess: setAi,
    onError: (e) => toast(e.message, 'error'),
  });

  const messages = useMemo(() => q.data?.messages ?? [], [q.data]);
  if (q.isPending) return <ListSkeleton rows={5} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const t = q.data.ticket;
  const readUntil = t.userReadAt ? new Date(t.userReadAt).getTime() : 0;
  return (
    <div className="card sp-thread" data-testid="sc-thread">
      <div className="sp-thread-head">
        <button type="button" className="btn btn-ghost btn-sm btn-icon sp-back" onClick={onBack} aria-label="Ro‘yxatga">
          <ArrowLeft size={18} />
        </button>
        <div style={{ minWidth: 0 }}>
          <h2 className="sp-thread-title">
            <span className="sp-num">#{t.number}</span> {t.subject}
          </h2>
          <div className="tiny muted">
            {KIND_LABEL[t.kind] ?? t.kind} · {fmtDateTime(t.createdAt)}
          </div>
        </div>
        <StatusBadge status={t.status} owner />
      </div>
      <div className="sp-who">
        <span>
          <UserRound size={14} aria-hidden /> <strong>{t.userName}</strong> · {ROLE_LABEL[t.role] ?? t.role}
          {!t.userActive && <span className="badge"> hisob o‘chirilgan</span>}
        </span>
        <span>
          <Building2 size={14} aria-hidden /> <Link to={`/app/schools/${t.schoolId}`}>{t.schoolName}</Link> <span className="tiny muted">{t.schoolCode}</span>
          {t.onBehalfOfSchool && <span className="badge badge-blue">maktab nomidan</span>}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void navigator.clipboard?.writeText(t.userId).then(() => toast('Foydalanuvchi ID nusxalandi'))} title={t.userId}>
          <Copy size={14} aria-hidden /> ID
        </button>
        <label className="sp-inline">
          Holat
          <select className="select" value={t.status} onChange={(e) => update.mutate({ status: e.target.value })} disabled={update.isPending} data-testid="sc-status">
            {STATUSES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="sp-inline">
          Muhimlik
          <select className="select" value={t.priority} onChange={(e) => update.mutate({ priority: e.target.value })} disabled={update.isPending} data-testid="sc-priority">
            {PRIORITIES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ol className="sp-messages" aria-live="polite" ref={listRef}>
        {messages.map((m) => (
          <li key={m.id} className="sp-msg" data-from={m.fromOwner ? 'me' : 'owner'} data-internal={m.internal ? 'true' : undefined}>
            <div className="sp-bubble" data-speech-id={!m.fromOwner ? `sc-${m.id}` : undefined}>
              {m.internal && (
                <div className="sp-author sp-internal" data-speech-skip>
                  <Lock size={13} aria-hidden /> Ichki izoh — foydalanuvchi ko‘rmaydi
                </div>
              )}
              {!m.fromOwner && (
                <div className="sp-author" data-speech-skip>
                  <UserRound size={14} aria-hidden /> {t.userName}
                </div>
              )}
              {m.body && <p className="sp-text">{m.body}</p>}
              {m.file && <Attachment file={m.file} />}
              <div className="sp-meta" data-speech-skip>
                {!m.fromOwner && m.body && <SpeakButton id={`sc-${m.id}`} text={m.body} size={14} />}
                <time dateTime={m.createdAt}>{fmtDateTime(m.createdAt)}</time>
                {m.fromOwner && !m.internal && new Date(m.createdAt).getTime() <= readUntil && <span className="sp-read">o‘qildi</span>}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {ai && <AiPanel ai={ai} onUseDraft={(d) => setReply(d)} onApply={(patch) => update.mutate(patch)} onClose={() => setAi(null)} />}
      <div className="sp-composer" data-internal={internal ? 'true' : undefined}>
        <div className="sp-compose-tools">
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} data-testid="sc-internal" />
            <Lock size={14} aria-hidden /> Ichki izoh (foydalanuvchi ko‘rmaydi)
          </label>
          {!internal && (
            <label className="sp-inline">
              Yuborgach
              <select className="select" value={then} onChange={(e) => setThen(e.target.value)}>
                <option value="answered">Javob berildi</option>
                <option value="waiting_user">Foydalanuvchi javobi kutilmoqda</option>
                <option value="resolved">Hal qilindi</option>
              </select>
            </label>
          )}
          <Button size="sm" icon={<Sparkles size={15} />} loading={analyze.isPending} onClick={() => analyze.mutate()} data-testid="sc-analyze">
            AI tahlil
          </Button>
        </div>
        <div className="sp-compose-row">
          <textarea
            className="input"
            rows={3}
            maxLength={4000}
            placeholder={internal ? 'Ichki izoh…' : 'Javob yozing…'}
            aria-label={internal ? 'Ichki izoh' : 'Javob'}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            data-testid="sc-reply"
          />
          <Button
            variant="primary"
            icon={<Send size={16} />}
            loading={send.isPending}
            disabled={!reply.trim()}
            onClick={() => send.mutate()}
            aria-label={internal ? 'Ichki izohni saqlash' : 'Javobni yuborish'}
            data-testid="sc-send"
          >
            <span className="sp-hide-sm">{internal ? 'Saqlash' : 'Yuborish'}</span>
          </Button>
        </div>
      </div>
      {q.data.earlier.length > 0 && (
        <div className="sp-earlier">
          <span className="small muted">Shu foydalanuvchining oldingi murojaatlari:</span>
          {q.data.earlier.map((e) => (
            <Link key={e.id} to={`/app/support-center?t=${e.id}`} className="chip">
              #{e.number} {e.subject}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** «AI tahlil»: suggestions the owner may apply, matching errors, similar tickets, a draft to put into the reply box. */
function AiPanel({ ai, onUseDraft, onApply, onClose }) {
  return (
    <div className="sp-ai" data-testid="sc-ai">
      <div className="sp-ai-head">
        <Sparkles size={16} aria-hidden /> <strong>AI tahlil</strong>
        <span className="tiny muted">{ai.via === 'ai' ? 'AI javobi — tekshirib ishlating' : `AI ulanmagan — qoidalar asosida${ai.aiError ? ` (${ai.aiError})` : ''}`}</span>
        <button type="button" className="btn btn-ghost btn-icon btn-sm sp-ai-close" onClick={onClose} aria-label="AI tahlilni yopish">
          <X size={16} />
        </button>
      </div>
      <p className="small" style={{ margin: 0 }}>
        {ai.summary}
      </p>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className="small muted">Taklif:</span>
        <span className="chip">{ai.suggestedKindLabel}</span>
        <PriorityBadge priority={ai.suggestedPriority} />
        <Button size="sm" onClick={() => onApply({ priority: ai.suggestedPriority })}>
          Muhimlikni qo‘llash
        </Button>
      </div>
      {ai.relatedErrors.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <span className="small" style={{ fontWeight: 700 }}>
            <AlertTriangle size={14} aria-hidden /> Serverdagi o‘xshash xatolar
          </span>
          {ai.relatedErrors.map((e) => (
            <Link key={e.id} to="/app/health" className="tiny">
              {e.source} · {e.path ?? '—'} · {e.message} (×{e.count})
            </Link>
          ))}
        </div>
      )}
      {ai.similar.length > 0 && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="small muted">O‘xshash murojaatlar:</span>
          {ai.similar.map((s) => (
            <Link key={s.id} to={`/app/support-center?t=${s.id}`} className="chip">
              #{s.number} {s.schoolName}
            </Link>
          ))}
        </div>
      )}
      <Field label="Javob loyihasi (yuborilmagan)" htmlFor="sc-draft">
        <textarea id="sc-draft" className="input" rows={3} readOnly value={ai.draft} />
      </Field>
      <div className="row" style={{ gap: 6 }}>
        <Button size="sm" variant="primary" icon={<ShieldCheck size={15} />} onClick={() => onUseDraft(ai.draft)} data-testid="sc-use-draft">
          Javob maydoniga qo‘yish
        </Button>
        <span className="tiny muted">AI yozgani o‘zi yuborilmaydi — tekshirib, «Yuborish»ni o‘zingiz bosasiz.</span>
      </div>
    </div>
  );
}
