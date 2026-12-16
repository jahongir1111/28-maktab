import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowUp, Copy, History, MessageSquarePlus, RotateCcw, ShieldCheck, Square, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react';
import '../styles/assistant.css';
import { Mascot } from '../components/Mascot';
import { SpeakButton, VoiceSettingsButton } from '../components/SpeakButton';
import { Async, Button, Empty, Modal, Skeleton, errorText } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { streamAssistant } from '../lib/aiStream';
import { useAuth } from '../lib/auth';
import { fmtDateTime } from '../lib/format';
import { Markdown } from '../lib/markdown';
import { stopSpeech } from '../lib/speech';
import { useToast } from '../lib/toast';

const SUGGESTIONS = {
  student: [
    { text: 'Bu haftadagi uy vazifalarimni rejalashtirishga yordam ber', useMyData: true },
    { text: 'Kasrlarni qo‘shishni oddiy misol bilan tushuntir' },
    { text: 'Insho yozish uchun qisqa reja tuzishni o‘rgat' },
    { text: 'Ingliz tilida 10 ta kundalik so‘z va misol gaplar' },
  ],
  parent: [
    { text: 'Farzandimning baholari va vazifalari bo‘yicha qisqa xulosa ber', useMyData: true },
    { text: 'Bolani uy vazifasiga qanday rag‘batlantirsam bo‘ladi?' },
    { text: 'Sinf rahbariga xushmuomala xabar yozishga yordam ber' },
  ],
  teacher: [
    { text: '7-sinf uchun kasrlar mavzusida 45 daqiqalik dars rejasi' },
    { text: 'Mavzu bo‘yicha 5 ta test savoli va to‘g‘ri javoblari' },
    { text: 'Ota-onalar majlisi haqida qisqa e’lon matni' },
    { text: 'Bugungi darslarim uchun tayyorgarlik ro‘yxati', useMyData: true },
  ],
  admin: [{ text: 'Ota-onalar majlisi haqida rasmiy e’lon matni' }, { text: 'Maktab tadbiri uchun tayyorgarlik rejasi' }, { text: 'Platformadan foydalanish bo‘yicha ota-onalarga qisqa yo‘riqnoma' }],
};

export default function Assistant() {
  const status = useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/api/ai/status') });
  return (
    <Async q={status} skeleton={<Skeleton h={420} />}>
      {(s) => (!s.enabled ? <Disabled /> : s.access && !s.access.ok ? <NoAccess access={s.access} /> : <Chat status={s} />)}
    </Async>
  );
}

function Disabled() {
  const { user } = useAuth();
  return (
    <section className="card as-disabled enter">
      <Mascot size={120} float />
      <h1>AI yordamchi hali yoqilmagan</h1>
      {user?.role === 'super_admin' ? (
        <>
          <p className="muted">
            Yordamchini bepul ulash mumkin: «AI provayderlari»da Groq yoki Gemini’dan bepul kalit oling va qo‘ying — 3 qadam, server haqiqiy javob bilan tekshiradi. Kalit faqat serverda saqlanadi —
            brauzerga, ilovaga va botga hech qachon yuborilmaydi.
          </p>
          <p>
            <Link to="/app/ai-providers" className="btn btn-primary">
              Ziyo’ni bepul ulash
            </Link>
          </p>
        </>
      ) : user?.role === 'admin' ? (
        <p className="muted">AI xizmatlarini platforma ma’muriyati ulaydi. Ulangandan so‘ng yordamchi shu yerda ishlaydi; maktabingizda kim va qancha foydalanishini «AI qoidalari»da belgilaysiz.</p>
      ) : (
        <p className="muted">Maktab ma’muriyati yordamchini yoqqanidan so‘ng u shu yerda ishlaydi: darslarni tushuntiradi, reja tuzishga va matn yozishga yordam beradi.</p>
      )}
    </section>
  );
}

/** The school's rules do not open AI for this person now — said plainly, with what to do (no payment here). */
function NoAccess({ access }) {
  return (
    <section className="card as-disabled enter" data-testid="ai-no-access">
      <Mascot size={120} float />
      <h1>{access.code === 'ai_premium_required' ? 'AI yordamchi — Premium bilan' : access.code === 'ai_off' ? 'AI yordamchi o‘chirilgan' : 'AI yordamchi hozircha yopiq'}</h1>
      <p className="muted">{access.message}</p>
      {access.code === 'ai_premium_required' && (
        <p>
          <Link to="/app/premium" className="btn btn-primary">
            Premium haqida
          </Link>
        </p>
      )}
    </section>
  );
}

function Chat({ status }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const convId = params.get('c');
  // Opened from a button elsewhere (a topic, a child's page): ?ask=…[&data=1][&child=<id>].
  const ask = params.get('ask');
  const askData = params.get('data') === '1';
  const askChild = params.get('child');
  const asked = useRef(false);

  const convs = useQuery({ queryKey: ['ai-convs'], queryFn: () => api.get('/api/ai/conversations').then((r) => r.items) });
  const conv = useQuery({
    queryKey: ['ai-conv', convId],
    queryFn: () => api.get(`/api/ai/conversations/${convId}`),
    enabled: Boolean(convId),
    retry: false,
  });

  const [draft, setDraft] = useState('');
  const [useMyData, setUseMyData] = useState(false);
  // A parent's question about one child keeps using only that child's records in this chat.
  const [childId, setChildId] = useState(null);
  const [live, setLive] = useState(null);
  const [error, setError] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [announce, setAnnounce] = useState('');
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  const busy = live !== null;
  const messages = conv.data?.messages ?? [];
  const usedToday = status.usedToday;

  // Keep the newest content in view while streaming (only if the user is already near the bottom).
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run whenever new streamed text or messages arrive
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // The welcome screen (no messages yet) stays at its top; a conversation follows its newest text.
    if (messages.length === 0 && !live) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 220) el.scrollTop = el.scrollHeight;
  }, [live?.text, messages.length, live?.pendingUser]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Auto-grow the composer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again whenever the text changes
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [draft]);

  const refreshAfterStream = useCallback(
    async (id) => {
      // A new conversation's first load starts as soon as the server names it — before the answer is
      // saved. If it is still on its way (short answer, slow network), the refresh below would just wait
      // for it and show the question without the answer: drop it so the server is really asked again.
      if (id) await qc.cancelQueries({ queryKey: ['ai-conv', id] });
      await Promise.all([
        id ? qc.invalidateQueries({ queryKey: ['ai-conv', id] }) : Promise.resolve(),
        qc.invalidateQueries({ queryKey: ['ai-convs'] }),
        qc.invalidateQueries({ queryKey: ['ai-status'] }),
      ]);
    },
    [qc],
  );

  async function run(url, body, opts) {
    // A new answer is coming: the one being read aloud stops (two answers never mix).
    stopSpeech();
    setError(null);
    setLive({ pendingUser: opts.pendingUser, userMessageId: null, doneMessageId: null, text: '', phase: 'waiting', replacing: opts.replacing });
    setAnnounce('Ziyo javob yozmoqda…');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let activeId = convId;
    try {
      await streamAssistant(
        url,
        body,
        {
          onStart: (d) => {
            activeId = d.conversation.id;
            setLive((l) => (l ? { ...l, userMessageId: d.userMessage?.id ?? null } : l));
            if (d.conversation.id !== convId) setParams({ c: d.conversation.id }, { replace: true });
          },
          onDelta: (t) => setLive((l) => (l ? { ...l, phase: 'streaming', text: l.text + t } : l)),
          onDone: (d) => {
            setLive((l) => (l ? { ...l, doneMessageId: d.message.id } : l));
            setAnnounce('Javob tayyor.');
          },
          onError: (e) => {
            setError(e.message);
            setAnnounce(e.message);
          },
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted) {
        const msg = e instanceof ApiError ? e.message : 'Javob olishda xatolik yuz berdi.';
        setError(msg);
        setAnnounce(msg);
        if (e instanceof ApiError && opts.pendingUser) setDraft(opts.pendingUser); // nothing was saved: give the text back
      } else {
        setAnnounce('Javob to‘xtatildi.');
      }
    } finally {
      abortRef.current = null;
      await refreshAfterStream(activeId);
      setLive(null);
      inputRef.current?.focus();
    }
  }

  function send(text, withData = useMyData, child = childId, conversationId = convId) {
    const content = text.trim();
    if (!content || busy) return;
    setDraft('');
    void run('/api/ai/chat', { conversationId, content, useMyData: withData, ...(child ? { childId: child } : {}) }, { pendingUser: content, replacing: false });
  }

  function retry() {
    if (!convId || busy) return;
    void run(`/api/ai/conversations/${convId}/retry`, { useMyData, ...(childId ? { childId } : {}) }, { pendingUser: null, replacing: true });
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: asks once per «ask» link
  useEffect(() => {
    if (!ask || asked.current) return;
    asked.current = true;
    if (askData) setUseMyData(true);
    if (askChild) setChildId(askChild);
    setParams({}, { replace: true });
    send(ask, askData, askChild, null);
  }, [ask]);

  const onSubmit = (e) => {
    e.preventDefault();
    send(draft);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(draft);
    }
  };

  const newChat = () => {
    if (busy) return;
    setChildId(null);
    setParams({}, { replace: false });
    setError(null);
    setHistoryOpen(false);
    inputRef.current?.focus();
  };

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Javob nusxalandi');
    } catch {
      toast('Nusxa olib bo‘lmadi — matnni belgilab nusxalang', 'error');
    }
  }

  async function doDelete() {
    if (!confirm) return;
    try {
      if (confirm.kind === 'one') {
        await api.del(`/api/ai/conversations/${confirm.id}`);
        if (confirm.id === convId) setParams({}, { replace: true });
        toast('Suhbat o‘chirildi');
      } else {
        await api.del('/api/ai/conversations');
        setParams({}, { replace: true });
        toast('Barcha suhbatlar o‘chirildi');
      }
      qc.removeQueries({ queryKey: ['ai-conv'] });
      await qc.invalidateQueries({ queryKey: ['ai-convs'] });
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setConfirm(null);
    }
  }

  // Messages to render: hide the reply being regenerated during a retry.
  let shown = messages;
  if (live?.replacing) {
    let cut = shown.length;
    while (cut > 0 && shown[cut - 1].role === 'assistant' && shown[cut - 1].id !== live.doneMessageId) cut--;
    shown = shown.slice(0, cut);
  }
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const empty = !convId && !live;

  return (
    <div className="assistant enter">
      <aside className="as-history" data-open={historyOpen} aria-label="Suhbatlar tarixi">
        <div className="as-history-head">
          <strong>Suhbatlar</strong>
          <div className="row" style={{ gap: 4 }}>
            <button type="button" className="btn btn-sm btn-primary" onClick={newChat} disabled={busy}>
              <MessageSquarePlus size={16} aria-hidden /> Yangi
            </button>
            <button type="button" className="btn btn-ghost btn-sm btn-icon as-history-close" onClick={() => setHistoryOpen(false)} aria-label="Tarixni yopish">
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="as-history-list">
          <Async q={convs} skeleton={<Skeleton h={160} />}>
            {(items) =>
              items.length === 0 ? (
                <p className="tiny muted" style={{ padding: '8px 4px' }}>
                  Hali suhbat yo‘q. Birinchi savolingizni yozing.
                </p>
              ) : (
                <ul>
                  {items.map((c) => (
                    <li key={c.id} data-active={c.id === convId}>
                      <button
                        type="button"
                        className="as-conv"
                        onClick={() => {
                          if (busy) return;
                          setParams({ c: c.id });
                          setError(null);
                          setHistoryOpen(false);
                        }}
                        aria-current={c.id === convId ? 'page' : undefined}
                      >
                        <span className="as-conv-title">{c.title}</span>
                        <span className="tiny muted">{fmtDateTime(c.updatedAt)}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-icon"
                        onClick={() => setConfirm({ kind: 'one', id: c.id, title: c.title })}
                        aria-label={`«${c.title}» suhbatini o‘chirish`}
                        disabled={busy}
                      >
                        <Trash2 size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </Async>
        </div>
        <div className="as-history-foot">
          <span className="tiny muted">
            Bugun: {usedToday}/{status.dailyLimit} javob
          </span>
          {(convs.data?.length ?? 0) > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm({ kind: 'all' })} disabled={busy}>
              <Trash2 size={15} aria-hidden /> Hammasini o‘chirish
            </button>
          )}
        </div>
      </aside>
      {historyOpen && <div className="as-scrim" onClick={() => setHistoryOpen(false)} aria-hidden />}

      <section className="as-chat" aria-label="Ziyo bilan suhbat">
        <header className="as-chat-head">
          <button type="button" className="btn btn-ghost btn-sm btn-icon as-history-toggle" onClick={() => setHistoryOpen(true)} aria-label="Suhbatlar tarixi" aria-expanded={historyOpen}>
            <History size={18} />
          </button>
          <Mascot size={40} />
          <div className="as-title">
            <strong>Ziyo</strong>
            <span className="tiny muted">{conv.data?.conversation.title ?? 'AI yordamchi'}</span>
          </div>
          <span className="topbar-spacer" />
          <VoiceSettingsButton />
          <button type="button" className="btn btn-sm" onClick={newChat} disabled={busy || empty}>
            <MessageSquarePlus size={16} aria-hidden /> <span className="as-hide-sm">Yangi suhbat</span>
          </button>
        </header>

        <div className="as-messages" ref={scrollRef} role="log" aria-live="off" aria-label="Xabarlar">
          {empty ? (
            <div className="as-empty">
              <Mascot size={112} float />
              <h1>Salom! Men Ziyo — 28-Global maktab AI yordamchisiman.</h1>
              <p className="muted">Mavzuni tushuntirish, reja tuzish, matn yozish yoki savollaringizga javob topishda yordam beraman. Quyidagilardan birini tanlang yoki o‘z savolingizni yozing.</p>
              <ul className="as-suggestions">
                {(SUGGESTIONS[user?.role ?? 'student'] ?? []).map((s) => (
                  <li key={s.text}>
                    <button
                      type="button"
                      onClick={() => {
                        if (s.useMyData) setUseMyData(true);
                        send(s.text, s.useMyData ?? useMyData);
                      }}
                      disabled={busy}
                    >
                      {s.text}
                      {s.useMyData && <span className="badge badge-blue">kabinet ma’lumoti bilan</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : conv.isPending && convId && !live ? (
            <div className="stack">
              <Skeleton h={60} w="70%" style={{ marginLeft: 'auto' }} />
              <Skeleton h={140} w="85%" />
            </div>
          ) : conv.error && !live ? (
            <Empty title="Suhbat topilmadi" text="U o‘chirilgan bo‘lishi mumkin. Yangi suhbat boshlang." action={<Button onClick={newChat}>Yangi suhbat</Button>} />
          ) : (
            <>
              {shown.map((m) => (
                <Bubble key={m.id} m={m} onCopy={copy} onRetry={m.id === lastAssistant?.id && !busy ? retry : undefined} />
              ))}
              {live?.pendingUser && !(live.userMessageId && messages.some((m) => m.id === live.userMessageId)) && (
                <div className="as-msg as-user">
                  <div className="as-bubble">{live.pendingUser}</div>
                </div>
              )}
              {live && !(live.doneMessageId && messages.some((m) => m.id === live.doneMessageId)) && (
                <div className="as-msg as-bot" aria-busy="true">
                  <Mascot size={32} className="as-avatar" />
                  <div className="as-bubble">
                    {live.phase === 'waiting' ? (
                      <span className="as-typing" role="status" aria-label="Ziyo o‘ylamoqda">
                        <i />
                        <i />
                        <i />
                      </span>
                    ) : (
                      <>
                        <Markdown text={live.text} />
                        <span className="as-caret" aria-hidden />
                      </>
                    )}
                    {/* The answer is still being written: its speaker waits, grey. */}
                    <div className="as-actions" data-speech-skip>
                      <SpeakButton id="ai-live" text="" ready={false} />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
          {error && (
            <div className="alert alert-error as-error" role="alert">
              <AlertTriangle size={18} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="stack" style={{ gap: 8 }}>
                <span>{error}</span>
                {convId && !busy && (
                  <div>
                    <Button size="sm" onClick={retry} icon={<RotateCcw size={15} />}>
                      Qayta urinish
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <form className="as-composer" onSubmit={onSubmit}>
          <div className="as-input-wrap">
            <label htmlFor="as-input" className="sr-only">
              Savolingiz
            </label>
            <textarea
              id="as-input"
              ref={inputRef}
              className="as-input"
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Savolingizni yozing…"
              maxLength={4000}
            />
            {busy ? (
              <button type="button" className="as-send as-stop" onClick={() => abortRef.current?.abort()} aria-label="Javobni to‘xtatish">
                <Square size={16} fill="currentColor" />
              </button>
            ) : (
              <button type="submit" className="as-send" disabled={!draft.trim()} aria-label="Yuborish">
                <ArrowUp size={20} />
              </button>
            )}
          </div>
          <div className="as-composer-foot">
            <label className="as-toggle">
              <input type="checkbox" role="switch" checked={useMyData} aria-checked={useMyData} onChange={(e) => setUseMyData(e.target.checked)} />
              <span className="as-switch" aria-hidden />
              <span>Kabinet ma’lumotlarimdan foydalanish</span>
            </label>
            <span className="tiny muted as-privacy">
              <ShieldCheck size={14} aria-hidden /> {useMyData ? 'Jadval, vazifa va baholaringiz (ismsiz) AI xizmatiga yuboriladi.' : 'Savollar AI xizmatiga yuboriladi. Shaxsiy ma’lumot yozmang.'}
            </span>
            {draft.length > 3500 && <span className="tiny muted">{draft.length}/4000</span>}
          </div>
        </form>
        <div className="sr-only" role="status" aria-live="polite">
          {announce}
        </div>
      </section>

      {confirm && (
        <Modal
          title={confirm.kind === 'all' ? 'Barcha suhbatlar o‘chirilsinmi?' : 'Suhbat o‘chirilsinmi?'}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>Bekor qilish</Button>
              <Button variant="danger" icon={<Trash2 size={16} />} onClick={() => void doDelete()}>
                O‘chirish
              </Button>
            </>
          }
        >
          <p>
            {confirm.kind === 'all'
              ? 'Barcha suhbatlaringiz va javoblar butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi.'
              : `«${confirm.title}» suhbati butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi.`}
          </p>
        </Modal>
      )}
    </div>
  );
}

/** 👍 / 👎 (and, for 👎, an optional word) on an answer — for the school's AI trial report. */
function Rate({ id }) {
  const toast = useToast();
  const [rating, setRating] = useState(0);
  const send = async (value) => {
    let comment = null;
    if (value < 0) comment = window.prompt('Nima yoqmadi? (ixtiyoriy)', '')?.trim() || null;
    try {
      await api.post(`/api/ai/messages/${id}/feedback`, { rating: value, comment });
      setRating(value);
      toast('Rahmat — bahoingiz yozildi');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  return (
    <span className="ai-rate">
      <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-pressed={rating === 1} aria-label="Javob foydali" onClick={() => void send(1)}>
        <ThumbsUp size={14} aria-hidden />
      </button>
      <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-pressed={rating === -1} aria-label="Javob yoqmadi" onClick={() => void send(-1)}>
        <ThumbsDown size={14} aria-hidden />
      </button>
    </span>
  );
}

function Bubble({ m, onCopy, onRetry }) {
  if (m.role === 'user') {
    return (
      <div className="as-msg as-user">
        <div className="as-bubble">
          {m.content}
          {m.usedContext && (
            <span className="as-ctx">
              <ShieldCheck size={12} aria-hidden /> kabinet ma’lumoti bilan
            </span>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="as-msg as-bot">
      <Mascot size={32} className="as-avatar" />
      <div className="as-bubble" data-speech-id={`ai-${m.id}`}>
        {m.content ? <Markdown text={m.content} /> : <p className="muted">Javob olinmadi.</p>}
        {m.status === 'interrupted' && (
          <span className="badge badge-orange" data-speech-skip>
            To‘xtatildi
          </span>
        )}
        {m.status === 'error' && (
          <span className="badge badge-red" data-speech-skip>
            Xatolik
          </span>
        )}
        <div className="as-actions" data-speech-skip>
          <SpeakButton id={`ai-${m.id}`} text={m.content ?? ''} ready={Boolean(m.content)} />
          {m.content && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCopy(m.content)}>
              <Copy size={14} aria-hidden /> Nusxa
            </button>
          )}
          {onRetry && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
              <RotateCcw size={14} aria-hidden /> Qayta yozish
            </button>
          )}
          {m.content && m.status === 'complete' && m.id && !String(m.id).startsWith('live') && <Rate id={m.id} />}
        </div>
      </div>
    </div>
  );
}
