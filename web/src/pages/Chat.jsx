import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, Bell, BellOff, Check, CheckCheck, Flag, MessageCircle, MessageSquarePlus, Search, SendHorizontal, Trash2 } from 'lucide-react';
import { Button, Empty, ErrorState, ListSkeleton, Modal, errorText } from '../components/ui';
import { api } from '../lib/api';
import { initials, ROLE_LABEL, todayIso } from '../lib/format';
import { useToast } from '../lib/toast';
import '../styles/chat.css';

const MAX = 2000;
const TZ = 'Asia/Tashkent';
const time = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

/** «Bugun», «Kecha», «14-noyabr» — the day line above a group of messages. */
function dayLabel(iso) {
  const day = todayIso(new Date(iso));
  const today = todayIso();
  const yesterday = todayIso(new Date(Date.now() - 86_400_000));
  if (day === today) return 'Bugun';
  if (day === yesterday) return 'Kecha';
  const [y, m, d] = day.split('-').map(Number);
  return `${d}-${MONTHS[m - 1]}${String(y) !== today.slice(0, 4) ? `, ${y}` : ''}`;
}
/** In the list: the time for today, «Kecha», otherwise the date. */
const listTime = (iso) => (todayIso(new Date(iso)) === todayIso() ? time(iso) : dayLabel(iso));

function Avatar({ person }) {
  return (
    <span className="chat-avatar" data-role={person?.role} aria-hidden>
      {initials(person?.fullName ?? '?')}
    </span>
  );
}

export default function Chat() {
  const { id } = useParams();
  const [composeOpen, setComposeOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const list = useQuery({ queryKey: ['chat', 'list'], queryFn: () => api.get('/api/chat/conversations'), refetchInterval: 30_000 });
  const items = useMemo(() => {
    const all = list.data?.items ?? [];
    const f = filter.trim().toLowerCase();
    return f ? all.filter((c) => c.other?.fullName.toLowerCase().includes(f)) : all;
  }, [list.data, filter]);

  return (
    <div className="chat enter" data-open={Boolean(id)}>
      <section className="chat-pane chat-list" aria-label="Suhbatlar">
        <header className="chat-head">
          <div className="chat-head-title">
            {/* The page's heading (screen readers jump between headings). */}
            <h1 className="chat-title">Chat</h1>
            <span className="tiny muted">O‘qituvchilar, ota-onalar va ma’muriyat</span>
          </div>
          <Button variant="primary" size="sm" icon={<MessageSquarePlus size={16} />} onClick={() => setComposeOpen(true)}>
            Yangi
          </Button>
        </header>
        {(list.data?.items.length ?? 0) > 5 && (
          <div className="chat-search">
            <label className="input-icon">
              <Search size={16} aria-hidden />
              <input className="input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Ism bo‘yicha qidirish" aria-label="Suhbatlarni ism bo‘yicha qidirish" />
            </label>
          </div>
        )}
        <div className="chat-items">
          {list.isPending ? (
            <ListSkeleton rows={5} />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : items.length === 0 ? (
            <Empty
              icon={<MessageCircle size={26} />}
              title={filter ? 'Topilmadi' : 'Hali suhbat yo‘q'}
              text={filter ? 'Boshqa ism bilan qidirib ko‘ring.' : 'Farzandingiz o‘qituvchisiga, ota-onaga yoki ma’muriyatga yozish uchun «Yangi» tugmasini bosing.'}
              action={
                !filter && (
                  <Button variant="primary" icon={<MessageSquarePlus size={16} />} onClick={() => setComposeOpen(true)}>
                    Yangi suhbat
                  </Button>
                )
              }
            />
          ) : (
            <ul className="stack" style={{ gap: 2, listStyle: 'none', margin: 0, padding: 0 }}>
              {items.map((c) => (
                <li key={c.id}>
                  <Link to={`/app/chat/${c.id}`} className="chat-item" data-active={c.id === id} data-unread={c.unread > 0} data-muted={c.muted} aria-current={c.id === id ? 'page' : undefined}>
                    <Avatar person={c.other} />
                    <span className="chat-item-main">
                      <span className="chat-item-name">{c.other?.fullName ?? 'O‘chirilgan foydalanuvchi'}</span>
                      <span className="chat-item-preview">
                        {c.lastMessage ? (
                          <>
                            {c.lastMessage.mine ? 'Siz: ' : ''}
                            <span translate="no">{c.lastMessage.text}</span>
                          </>
                        ) : (
                          `${ROLE_LABEL[c.other?.role] ?? ''} · yangi suhbat`
                        )}
                      </span>
                    </span>
                    <span className="chat-item-meta">
                      <span>{listTime(c.lastMessageAt)}</span>
                      <span className="row" style={{ gap: 4 }}>
                        {c.muted && (
                          <>
                            <BellOff size={13} aria-hidden />
                            <span className="sr-only">Ovozsiz</span>
                          </>
                        )}
                        {c.unread > 0 && (
                          <span className="chat-unread">
                            {c.unread > 99 ? '99+' : c.unread}
                            <span className="sr-only"> ta o‘qilmagan</span>
                          </span>
                        )}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="chat-pane chat-thread" aria-label="Suhbat">
        {id ? (
          <Thread key={id} id={id} />
        ) : (
          <div style={{ margin: 'auto', padding: 24 }}>
            <Empty icon={<MessageCircle size={28} />} title="Suhbatni tanlang" text="Chapdagi ro‘yxatdan suhbatni oching yoki yangisini boshlang." />
          </div>
        )}
      </section>

      {composeOpen && <NewConversation onClose={() => setComposeOpen(false)} />}
    </div>
  );
}

function NewConversation({ onClose }) {
  const nav = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const contacts = useQuery({
    queryKey: ['chat', 'contacts', debounced],
    queryFn: () => api.get(`/api/chat/contacts${debounced ? `?q=${encodeURIComponent(debounced)}` : ''}`),
    placeholderData: (prev) => prev,
  });
  const open = useMutation({
    mutationFn: (userId) => api.post('/api/chat/conversations', { userId }),
    onSuccess: (r) => {
      onClose();
      nav(`/app/chat/${r.id}`);
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <Modal title="Yangi suhbat" onClose={onClose}>
      <label className="input-icon">
        <Search size={16} aria-hidden />
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism bo‘yicha qidirish" aria-label="Kimga yozasiz: ism bo‘yicha qidirish" />
      </label>
      <ul className="chat-contacts" style={{ listStyle: 'none', padding: 0 }}>
        {contacts.isPending ? (
          <ListSkeleton rows={4} />
        ) : contacts.isError ? (
          <ErrorState error={contacts.error} onRetry={() => contacts.refetch()} />
        ) : contacts.data.items.length === 0 ? (
          <p className="muted" style={{ padding: 12 }}>
            {debounced
              ? 'Bu ism bo‘yicha yozish mumkin bo‘lgan odam topilmadi.'
              : 'Hozircha yozish mumkin bo‘lgan odam yo‘q. Ota-ona farzandiga bog‘langach, uning o‘qituvchilari shu yerda ko‘rinadi.'}
          </p>
        ) : (
          contacts.data.items.map((c) => (
            <li key={c.id}>
              <button type="button" className="chat-contact" onClick={() => open.mutate(c.id)} disabled={open.isPending}>
                <Avatar person={c} />
                <span className="chat-item-main">
                  <span className="chat-item-name">{c.fullName}</span>
                  <span className="chat-item-preview">
                    {ROLE_LABEL[c.role]}
                    {c.about ? ` · ${c.about}` : ''}
                  </span>
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </Modal>
  );
}

function Thread({ id }) {
  const qc = useQueryClient();
  const toast = useToast();
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const atBottom = useRef(true);
  const [text, setText] = useState('');
  const [pending, setPending] = useState([]);
  const [unseen, setUnseen] = useState(false);
  const [confirm, setConfirm] = useState(null);

  const q = useInfiniteQuery({
    queryKey: ['chat', 'conversation', id],
    queryFn: ({ pageParam }) => api.get(`/api/chat/conversations/${id}${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: null,
    getNextPageParam: (last) => (last.hasMore && last.messages.length ? last.messages[0].createdAt : undefined),
    refetchInterval: 20_000,
  });
  const head = q.data?.pages[0];
  // Pages come newest-first; inside a page the messages are oldest-first.
  const messages = useMemo(() => (q.data ? [...q.data.pages].reverse().flatMap((p) => p.messages) : []), [q.data]);
  const lastId = messages.at(-1)?.id;
  const lastFromOther = [...messages].reverse().find((m) => !m.mine)?.id ?? 'none';

  const markRead = useMutation({
    mutationFn: () => api.post(`/api/chat/conversations/${id}/read`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['chat', 'list'] });
      void qc.invalidateQueries({ queryKey: ['chat', 'unread'] });
    },
  });
  // Seen: when the conversation opens and whenever the other person's new message arrives while the page is visible.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs for each new message from the other person
  useEffect(() => {
    if (!q.data) return;
    const mark = () => document.visibilityState === 'visible' && markRead.mutate();
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [lastFromOther, Boolean(q.data)]);

  const scrollToEnd = useCallback((smooth) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    setUnseen(false);
  }, []);
  // Stay at the bottom when new messages arrive (if the reader was there), otherwise offer a pill.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the newest message changes
  useLayoutEffect(() => {
    if (atBottom.current) scrollToEnd(false);
    else setUnseen(true);
  }, [lastId, pending.length]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) setUnseen(false);
  };

  const send = useMutation({
    mutationFn: (body) => api.post(`/api/chat/conversations/${id}/messages`, { text: body }),
    onMutate: (body) => {
      const temp = { id: `tmp-${Date.now()}`, text: body, mine: true, pending: true, createdAt: new Date().toISOString() };
      atBottom.current = true;
      setPending((p) => [...p, temp]);
      return temp;
    },
    onSuccess: async (_r, _body, temp) => {
      await qc.invalidateQueries({ queryKey: ['chat', 'conversation', id] });
      setPending((p) => p.filter((m) => m.id !== temp.id));
      void qc.invalidateQueries({ queryKey: ['chat', 'list'] });
    },
    onError: (e, body, temp) => {
      setPending((p) => p.filter((m) => m.id !== temp.id));
      setText((t) => t || body);
      toast(errorText(e), 'error');
    },
  });
  const mute = useMutation({
    mutationFn: (muted) => api.put(`/api/chat/conversations/${id}/mute`, { muted }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['chat'] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (messageId) => api.del(`/api/chat/messages/${messageId}`),
    onSuccess: () => {
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ['chat'] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  const report = useMutation({
    mutationFn: ({ messageId, reason }) => api.post(`/api/chat/messages/${messageId}/report`, { reason: reason || undefined }),
    onSuccess: () => {
      setConfirm(null);
      toast('Shikoyat maktab ma’muriyatiga yuborildi');
      void qc.invalidateQueries({ queryKey: ['chat', 'conversation', id] });
    },
    onError: (e) => toast(errorText(e), 'error'),
  });

  const submit = (e) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || body.length > MAX || send.isPending) return;
    setText('');
    send.mutate(body);
    inputRef.current?.focus();
  };
  // Grow the box with the text, up to its max height.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the text changes
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  if (q.isPending)
    return (
      <div style={{ padding: 16 }}>
        <ListSkeleton rows={4} />
      </div>
    );
  if (q.isError)
    return (
      <div style={{ padding: 16 }}>
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </div>
    );

  const all = [...messages, ...pending];
  const otherRead = head.otherReadAt;
  let lastDay = '';
  return (
    <>
      <header className="chat-head">
        <Link to="/app/chat" className="btn btn-ghost btn-sm btn-icon chat-back" aria-label="Suhbatlar ro‘yxatiga qaytish">
          <ArrowLeft size={18} />
        </Link>
        <Avatar person={head.other} />
        <div className="chat-head-title">
          <strong>{head.other?.fullName ?? 'O‘chirilgan foydalanuvchi'}</strong>
          <span className="tiny muted">
            {ROLE_LABEL[head.other?.role] ?? ''}
            {head.about ? ` · ${head.about}` : ''}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm btn-icon"
          onClick={() => mute.mutate(!head.muted)}
          disabled={mute.isPending}
          aria-pressed={head.muted}
          aria-label={head.muted ? 'Bildirishnomalarni yoqish' : 'Ovozsiz qilish (Telegram’ga yubormaslik)'}
          title={head.muted ? 'Bildirishnomalarni yoqish' : 'Ovozsiz qilish'}
        >
          {head.muted ? <BellOff size={18} /> : <Bell size={18} />}
        </button>
      </header>

      <div className="chat-messages" ref={scrollRef} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions" aria-label="Xabarlar">
        {q.hasNextPage && (
          <Button size="sm" variant="ghost" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()} style={{ alignSelf: 'center' }}>
            Oldingi xabarlar
          </Button>
        )}
        {all.length === 0 && (
          <p className="muted" style={{ margin: 'auto', textAlign: 'center', maxWidth: 360 }}>
            Bu suhbat hozircha bo‘sh. Birinchi xabarni yozing — u {head.other?.fullName ?? 'qabul qiluvchi'}ga saytda, ilovada va Telegram’da (ulangan bo‘lsa) yetib boradi.
          </p>
        )}
        {all.map((m) => {
          const day = dayLabel(m.createdAt);
          const sep = day !== lastDay;
          lastDay = day;
          const read = m.mine && !m.pending && otherRead && m.createdAt <= otherRead;
          return (
            <div key={m.id} style={{ display: 'contents' }}>
              {sep && <div className="chat-day">{day}</div>}
              <div className="chat-msg" data-mine={m.mine} data-deleted={m.deleted || undefined} data-pending={m.pending || undefined}>
                {m.mine && m.canDelete && (
                  <button type="button" className="btn btn-ghost btn-sm btn-icon chat-msg-actions" onClick={() => setConfirm({ kind: 'delete', message: m })} aria-label="Xabarni o‘chirish">
                    <Trash2 size={15} />
                  </button>
                )}
                <div className="chat-bubble">
                  {m.deleted ? 'Xabar o‘chirildi' : <span translate="no">{m.text}</span>}
                  <span className="chat-meta">
                    {m.reported && <span className="chat-flag">Shikoyat yuborilgan ·</span>}
                    <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
                    {m.mine && !m.deleted && (m.pending ? <span title="Yuborilmoqda">…</span> : read ? <CheckCheck size={14} aria-hidden /> : <Check size={14} aria-hidden />)}
                    {m.mine && !m.deleted && <span className="sr-only">{m.pending ? 'Yuborilmoqda' : read ? 'O‘qildi' : 'Yuborildi'}</span>}
                  </span>
                </div>
                {!m.mine && m.canReport && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-icon chat-msg-actions"
                    onClick={() => setConfirm({ kind: 'report', message: m, reason: '' })}
                    aria-label="Xabar ustidan shikoyat qilish"
                  >
                    <Flag size={15} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {unseen && (
        <button type="button" className="btn btn-sm btn-primary chat-new-pill" onClick={() => scrollToEnd(true)}>
          <ArrowDown size={15} aria-hidden /> Yangi xabar
        </button>
      )}

      {head.canWrite ? (
        <form className="chat-composer" onSubmit={submit}>
          <div className="chat-input-wrap">
            <textarea
              ref={inputRef}
              className="chat-input"
              rows={1}
              value={text}
              maxLength={MAX + 100}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover)').matches) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder="Xabar yozing…"
              aria-label="Xabar matni"
            />
            <button type="submit" className="chat-send" disabled={!text.trim() || text.trim().length > MAX} aria-label="Yuborish">
              <SendHorizontal size={18} />
            </button>
          </div>
          <div className="chat-composer-foot">
            <span className="chat-hint">Enter — yuborish, Shift+Enter — yangi qator</span>
            {text.length > MAX - 200 && <span style={{ color: text.length > MAX ? 'var(--danger)' : undefined }}>{`${text.length} / ${MAX}`}</span>}
          </div>
        </form>
      ) : (
        <p className="chat-closed" role="status">
          Bu suhbatga endi yozib bo‘lmaydi: farzand bilan bog‘lanish yoki hisob holati o‘zgargan. Yozishmalar tarixi saqlanib qoladi.
        </p>
      )}

      {confirm?.kind === 'delete' && (
        <Modal
          title="Xabarni o‘chirasizmi?"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>Bekor qilish</Button>
              <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(confirm.message.id)}>
                O‘chirish
              </Button>
            </>
          }
        >
          <p className="muted">Ikkala tomonda ham «Xabar o‘chirildi» deb ko‘rinadi. Xabarni yuborilgandan keyin 15 daqiqa ichida o‘chirish mumkin.</p>
        </Modal>
      )}
      {confirm?.kind === 'report' && (
        <Modal
          title="Shikoyat qilish"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>Bekor qilish</Button>
              <Button variant="danger" loading={report.isPending} onClick={() => report.mutate({ messageId: confirm.message.id, reason: confirm.reason.trim() })}>
                Shikoyat yuborish
              </Button>
            </>
          }
        >
          <p className="muted">Maktab ma’muriyati faqat shu xabarni, uni kim yozganini va kim shikoyat qilganini ko‘radi — suhbatning qolgan qismini emas.</p>
          <blockquote className="card" translate="no" style={{ margin: '10px 0', padding: '8px 12px', whiteSpace: 'pre-wrap' }}>
            {confirm.message.text}
          </blockquote>
          <label className="field">
            <span className="label">Sabab (ixtiyoriy)</span>
            <textarea className="input" rows={3} maxLength={300} value={confirm.reason} onChange={(e) => setConfirm((c) => ({ ...c, reason: e.target.value }))} />
          </label>
        </Modal>
      )}
    </>
  );
}
