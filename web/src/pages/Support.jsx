import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ArrowLeft, Building2, Check, CheckCheck, FileText, LifeBuoy, Lock, Paperclip, Plus, RotateCcw, Send, ShieldCheck, WifiOff, X } from 'lucide-react';
import '../styles/support.css';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/format';
import { useToast } from '../lib/toast';
import { useOnline } from '../lib/live';
import { Button, Empty, ErrorState, Field, ListSkeleton, PageHeader } from '../components/ui';
import { SpeakButton } from '../components/SpeakButton';

/** The kinds a ticket can be (services/support.ts SUPPORT_KINDS), in the order a writer looks for them. */
export const SUPPORT_KINDS = [
  ['tech_error', 'Texnik xato'],
  ['site_down', 'Sayt ishlamayapti'],
  ['mobile', 'Mobil ilova muammosi'],
  ['ai', 'AI muammosi'],
  ['login', 'Login yoki parol muammosi'],
  ['timetable', 'Dars jadvali muammosi'],
  ['students', 'O‘quvchilar bilan bog‘liq muammo'],
  ['teachers', 'O‘qituvchilar bilan bog‘liq muammo'],
  ['feature', 'Taklif va yangi funksiya'],
  ['language', 'Til qo‘shish bo‘yicha taklif'],
  ['other', 'Boshqa masalalar'],
  ['message', 'Oddiy xabar'],
];
export const KIND_LABEL = Object.fromEntries(SUPPORT_KINDS);
/** The writer's view of a status (the owner's page says «Foydalanuvchi javobi kutilmoqda» for `waiting_user`). */
const STATUS = {
  new: ['Yangi', 'badge-blue'],
  in_review: ['Ko‘rib chiqilmoqda', 'badge-gold'],
  answered: ['Javob berildi', 'badge-green'],
  waiting_user: ['Javobingiz kutilmoqda', 'badge-orange'],
  resolved: ['Hal qilindi', 'badge-green'],
  closed: ['Yopildi', ''],
};
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf,.docx,.xlsx,.pptx';
const MAX_FILE = 10 * 1024 * 1024;
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function StatusBadge({ status, owner = false }) {
  const [label, cls] = STATUS[status] ?? [status, ''];
  return <span className={`badge ${cls}`}>{owner && status === 'waiting_user' ? 'Foydalanuvchi javobi kutilmoqda' : label}</span>;
}

/** An attachment: a picture is shown, a document is a link (both only for the writer and the owner — the API checks). */
export function Attachment({ file }) {
  const url = `/api/support/files/${file.id}`;
  if (file.mime.startsWith('image/'))
    return (
      <a href={url} target="_blank" rel="noreferrer" className="sp-image">
        <img src={url} alt={file.name} loading="lazy" />
      </a>
    );
  return (
    <a href={`${url}?download=1`} className="sp-file">
      <FileText size={16} aria-hidden /> {file.name} <span className="tiny muted">({Math.max(1, Math.round((file.size ?? 0) / 1024))} KB)</span>
    </a>
  );
}

/**
 * «Eng katta administrator bilan aloqa»: a director, teacher, pupil or parent writes to the platform owner, attaches a
 * screenshot, follows the status and the answers. Only the writer and the owner ever see a ticket.
 */
export function Support() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('t');
  const creating = params.get('new') === '1';
  const list = useQuery({ queryKey: ['support', 'mine'], queryFn: () => api.get('/api/support/tickets').then((r) => r.items), refetchInterval: 60_000 });
  const open = (id) => setParams(id ? { t: id } : {}, { replace: false });
  const showList = !selected && !creating;
  return (
    <div className="sp-page" data-pane={showList ? 'list' : 'thread'}>
      <PageHeader
        eyebrow="Yordam"
        title="Eng katta administrator bilan aloqa"
        subtitle="Muammo, savol yoki taklifingizni platforma egasiga yozing. Javob shu yerga, bildirishnomaga va Telegram’ingizga keladi. Murojaatingizni faqat siz va platforma egasi ko‘radi."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setParams({ new: '1' })} data-testid="support-new">
            Yangi murojaat
          </Button>
        }
      />
      <div className="sp-layout enter enter-1" data-pane={showList ? 'list' : 'thread'}>
        <aside className="sp-list card" aria-label="Murojaatlarim">
          <div className="sp-list-head">
            <strong>Murojaatlarim</strong>
            {list.data && <span className="tiny muted">{list.data.length} ta</span>}
          </div>
          {list.isPending ? (
            <ListSkeleton rows={4} />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : list.data.length === 0 ? (
            <Empty icon={<LifeBuoy size={28} />} title="Hali murojaat yo‘q" text="«Yangi murojaat» tugmasini bosing — savol, xato yoki taklif bo‘lsa yozing." />
          ) : (
            <ul className="sp-tickets">
              {list.data.map((t) => (
                <li key={t.id}>
                  <button type="button" className="sp-ticket" aria-current={selected === t.id ? 'true' : undefined} onClick={() => open(t.id)} data-testid="support-ticket">
                    <span className="sp-ticket-top">
                      <span className="sp-num">#{t.number}</span>
                      <StatusBadge status={t.status} />
                      {t.unread > 0 && (
                        <span className="nav-count" title={`${t.unread} ta yangi javob`}>
                          {t.unread}
                          <span className="sr-only"> ta yangi javob</span>
                        </span>
                      )}
                    </span>
                    <span className="sp-subject">{t.subject}</span>
                    <span className="tiny muted">
                      {KIND_LABEL[t.kind] ?? t.kind} · {fmtDateTime(t.lastMessageAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <section className="sp-main">
          {creating ? (
            <NewTicket onCancel={() => setParams({})} onCreated={(id) => setParams({ t: id })} />
          ) : selected ? (
            <Thread id={selected} onBack={() => setParams({})} />
          ) : (
            <div className="card sp-hello">
              <LifeBuoy size={36} aria-hidden />
              <h2>Qanday yordam kerak?</h2>
              <p className="muted">Murojaatni tanlang yoki yangisini yozing. Rasm yoki skrinshot ham biriktirsa bo‘ladi.</p>
              <p className="small muted sp-note">
                <ShieldCheck size={14} aria-hidden />
                <span>Parol, SMS kod yoki karta raqamini hech qachon yozmang — administrator ularni so‘ramaydi.</span>
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function NewTicket({ onCancel, onCreated }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ kind: '', subject: '', body: '', onBehalfOfSchool: false });
  const [file, setFile] = useState(null);
  const [clientId] = useState(newId);
  const [error, setError] = useState(null);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const send = useMutation({
    mutationFn: async () => {
      const r = await api.post('/api/support/tickets', { ...f, clientId });
      if (file) {
        const form = new FormData();
        form.append('clientId', `${clientId}-f`);
        form.append('file', file);
        try {
          await api.upload(`/api/support/tickets/${r.ticket.id}/files`, form);
        } catch (e) {
          toast(`Murojaat yuborildi, lekin fayl yuklanmadi: ${e.message}`, 'error');
        }
      }
      return r;
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['support'] });
      toast(`Murojaat #${r.ticket.number} yuborildi`);
      onCreated(r.ticket.id);
    },
    onError: (e) => setError(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    if (!f.kind) return setError('Murojaat turini tanlang');
    if (f.subject.trim().length < 3) return setError('Mavzuni yozing (kamida 3 harf)');
    if (f.body.trim().length < 2) return setError('Muammoni yoki savolingizni yozing');
    send.mutate();
  };
  const pick = (e) => {
    const x = e.target.files?.[0];
    e.target.value = '';
    if (!x) return;
    if (x.size > MAX_FILE) return setError('Fayl 10 MB dan katta. Kichikroq rasm yoki hujjat tanlang.');
    setFile(x);
  };
  return (
    <form className="card stack sp-new" onSubmit={submit} noValidate data-testid="support-form">
      <div className="sp-thread-head">
        <button type="button" className="btn btn-ghost btn-sm btn-icon sp-back" onClick={onCancel} aria-label="Orqaga">
          <ArrowLeft size={18} />
        </button>
        <h2 style={{ margin: 0 }}>Yangi murojaat</h2>
      </div>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <fieldset className="sp-kinds">
        <legend className="small" style={{ fontWeight: 700 }}>
          Murojaat turi
        </legend>
        <div className="sp-chips" role="radiogroup" aria-label="Murojaat turi">
          {SUPPORT_KINDS.map(([k, label]) => (
            <button type="button" key={k} role="radio" aria-checked={f.kind === k} className="chip" data-active={f.kind === k} onClick={() => set({ kind: k })}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <Field label="Mavzu" htmlFor="sp-subject">
        <input id="sp-subject" className="input" maxLength={160} value={f.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="Qisqacha: nima bo‘ldi?" />
      </Field>
      <Field label="Batafsil" htmlFor="sp-body" hint="Qaysi sahifada, nima qilganingizda va nima chiqqanini yozing — tezroq hal bo‘ladi.">
        <textarea id="sp-body" className="input" rows={6} maxLength={4000} value={f.body} onChange={(e) => set({ body: e.target.value })} />
      </Field>
      {user?.role === 'admin' && (
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={f.onBehalfOfSchool} onChange={(e) => set({ onBehalfOfSchool: e.target.checked })} />
          <span className="sp-note">
            <Building2 size={14} aria-hidden />
            <span>Maktab nomidan yozish ({user.schoolName ?? 'maktab'})</span>
          </span>
        </label>
      )}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <label className="btn btn-sm">
          <Paperclip size={16} aria-hidden /> Rasm yoki fayl
          <input type="file" accept={ACCEPT} onChange={pick} hidden data-testid="support-file" />
        </label>
        {file && (
          <span className="sp-chip-file">
            {file.name}
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setFile(null)} aria-label="Faylni olib tashlash">
              <X size={14} />
            </button>
          </span>
        )}
        <span className="tiny muted">JPG, PNG, WEBP, PDF, Word, Excel, PowerPoint — 10 MB gacha</span>
      </div>
      <p className="small muted sp-note" style={{ margin: 0 }}>
        <Lock size={13} aria-hidden />
        <span>Parol, SMS kod yoki karta raqamini yozmang. Murojaatingizni faqat siz va platforma egasi ko‘radi.</span>
      </p>
      <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
        <Button type="button" onClick={onCancel}>
          Bekor qilish
        </Button>
        <Button type="submit" variant="primary" icon={<Send size={16} />} loading={send.isPending} data-testid="support-send">
          Yuborish
        </Button>
      </div>
    </form>
  );
}

/**
 * One ticket: the conversation (the owner's answers can be read aloud), «o‘qildi» once the owner has read a message,
 * a message being sent shows as such, a failed one can be sent again (the same id: never saved twice).
 */
function Thread({ id, onBack }) {
  const qc = useQueryClient();
  const online = useOnline();
  const q = useQuery({ queryKey: ['support', 'ticket', id], queryFn: () => api.get(`/api/support/tickets/${id}`), refetchInterval: 30_000 });
  const [pending, setPending] = useState([]); // { clientId, body, file?, state: 'sending' | 'failed', error }
  const listRef = useRef(null);
  const ownerMessages = q.data?.messages.filter((m) => m.fromOwner).length ?? 0;
  const t = q.data?.ticket;

  // Read up to now whenever the owner's messages change (the badge and the owner's «o‘qildi»).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the owner's answers change
  useEffect(() => {
    if (!q.data) return;
    // After the read is saved: the list's and the menu's badges (earlier, they would still count this ticket).
    void api
      .post(`/api/support/tickets/${id}/read`)
      .then(() => {
        void qc.invalidateQueries({ queryKey: ['support', 'unread'] });
        void qc.invalidateQueries({ queryKey: ['support', 'mine'] });
      })
      .catch(() => undefined);
  }, [id, ownerMessages, Boolean(q.data)]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to the newest message when the conversation grows
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [q.data?.messages.length, pending.length]);

  const deliver = async (p) => {
    setPending((l) => l.map((x) => (x.clientId === p.clientId ? { ...x, state: 'sending', error: null } : x)));
    try {
      if (p.file) {
        const form = new FormData();
        form.append('clientId', p.clientId);
        form.append('caption', p.body);
        form.append('file', p.file);
        await api.upload(`/api/support/tickets/${id}/files`, form);
      } else await api.post(`/api/support/tickets/${id}/messages`, { body: p.body, clientId: p.clientId });
      await qc.invalidateQueries({ queryKey: ['support', 'ticket', id] });
      setPending((l) => l.filter((x) => x.clientId !== p.clientId));
      void qc.invalidateQueries({ queryKey: ['support', 'mine'] });
    } catch (e) {
      setPending((l) => l.map((x) => (x.clientId === p.clientId ? { ...x, state: 'failed', error: e.message } : x)));
    }
  };

  if (q.isPending) return <ListSkeleton rows={5} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const closed = t.status === 'closed';
  const readUntil = t.ownerReadAt ? new Date(t.ownerReadAt).getTime() : 0;
  return (
    <div className="card sp-thread" data-testid="support-thread">
      <div className="sp-thread-head">
        <button type="button" className="btn btn-ghost btn-sm btn-icon sp-back" onClick={onBack} aria-label="Murojaatlar ro‘yxatiga">
          <ArrowLeft size={18} />
        </button>
        <div style={{ minWidth: 0 }}>
          <h2 className="sp-thread-title">
            <span className="sp-num">#{t.number}</span> {t.subject}
          </h2>
          <div className="tiny muted">
            {KIND_LABEL[t.kind] ?? t.kind} · {fmtDateTime(t.createdAt)}
            {t.onBehalfOfSchool && ' · maktab nomidan'}
          </div>
        </div>
        <StatusBadge status={t.status} />
      </div>
      {!online && (
        <div className="alert alert-gold" role="status">
          <WifiOff size={16} aria-hidden /> Internet yo‘q. Yangi xabarlar ulanish tiklanganda o‘zi keladi.
        </div>
      )}
      <ol className="sp-messages" aria-live="polite" ref={listRef}>
        {q.data.messages.map((m) => (
          <li key={m.id} className="sp-msg" data-from={m.fromOwner ? 'owner' : 'me'}>
            <div className="sp-bubble" data-speech-id={m.fromOwner ? `support-${m.id}` : undefined}>
              {m.fromOwner && (
                <div className="sp-author" data-speech-skip>
                  <ShieldCheck size={14} aria-hidden /> Platforma administratori
                </div>
              )}
              {m.body && <p className="sp-text">{m.body}</p>}
              {m.file && <Attachment file={m.file} />}
              <div className="sp-meta" data-speech-skip>
                {m.fromOwner && m.body && <SpeakButton id={`support-${m.id}`} text={m.body} size={14} />}
                <time dateTime={m.createdAt}>{fmtDateTime(m.createdAt)}</time>
                {!m.fromOwner &&
                  (new Date(m.createdAt).getTime() <= readUntil ? (
                    <span className="sp-read" title="Administrator o‘qidi">
                      <CheckCheck size={14} aria-hidden /> o‘qildi
                    </span>
                  ) : (
                    <span className="sp-sent" title="Yuborildi">
                      <Check size={14} aria-hidden />
                    </span>
                  ))}
              </div>
            </div>
          </li>
        ))}
        {pending.map((p) => (
          <li key={p.clientId} className="sp-msg" data-from="me" data-state={p.state}>
            <div className="sp-bubble">
              {p.body && <p className="sp-text">{p.body}</p>}
              {p.file && <span className="sp-file">{p.file.name}</span>}
              <div className="sp-meta">
                {p.state === 'sending' ? (
                  <span className="tiny muted">Yuborilmoqda…</span>
                ) : (
                  <span className="sp-failed" role="alert">
                    Yuborilmadi: {p.error}{' '}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void deliver(p)}>
                      <RotateCcw size={14} aria-hidden /> Qayta yuborish
                    </button>
                  </span>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {closed ? (
        <div className="sp-closed">
          <span className="muted">Bu murojaat yopilgan. Yana savol bo‘lsa — yangi murojaat yozing.</span>
        </div>
      ) : (
        <Composer
          onSend={(body, file) => {
            const p = { clientId: newId(), body, file, state: 'sending', error: null };
            setPending((l) => [...l, p]);
            void deliver(p);
          }}
        />
      )}
    </div>
  );
}

function Composer({ onSend }) {
  const [body, setBody] = useState('');
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const canSend = useMemo(() => body.trim().length > 0 || Boolean(file), [body, file]);
  const send = () => {
    if (!canSend) return;
    onSend(body.trim(), file);
    setBody('');
    setFile(null);
    setError(null);
  };
  return (
    <div className="sp-composer">
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {file && (
        <span className="sp-chip-file">
          {file.name}
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setFile(null)} aria-label="Faylni olib tashlash">
            <X size={14} />
          </button>
        </span>
      )}
      <div className="sp-compose-row">
        <label className="btn btn-ghost btn-icon" aria-label="Rasm yoki fayl biriktirish" title="Rasm yoki fayl biriktirish">
          <Paperclip size={18} aria-hidden />
          <input
            type="file"
            accept={ACCEPT}
            hidden
            data-testid="support-attach"
            onChange={(e) => {
              const x = e.target.files?.[0];
              e.target.value = '';
              if (!x) return;
              if (x.size > MAX_FILE) return setError('Fayl 10 MB dan katta.');
              setError(null);
              setFile(x);
            }}
          />
        </label>
        <textarea
          className="input"
          rows={2}
          maxLength={4000}
          placeholder="Xabar yozing…"
          aria-label="Xabar"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          data-testid="support-reply"
        />
        <Button variant="primary" icon={<Send size={16} />} onClick={send} disabled={!canSend} aria-label="Yuborish" data-testid="support-reply-send">
          <span className="sp-hide-sm">Yuborish</span>
        </Button>
      </div>
    </div>
  );
}
