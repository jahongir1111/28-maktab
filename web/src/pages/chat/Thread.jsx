import { Emoji } from '../../lib/emoji';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Copy,
  Download,
  Eye,
  FileText,
  Flag,
  Forward,
  Info,
  Lock,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Reply,
  Search,
  Smile,
  Trash2,
  Unlock,
  UserX,
  Users,
  X,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { ErrorState, ListSkeleton, Modal, errorText } from '../../components/ui';
import { api, fileUrl, qs } from '../../lib/api';
import { fmtSize } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { Composer } from './Composer';
import { Avatar, avatarColor, chatKeys, dayLabel, fmtDuration, hhmm, Linkified, ROLE_NAME, seenText } from './util';

function Ticks({ m, conv }) {
  if (!m.mine || m.kind === 'system') return null;
  const at = new Date(m.createdAt).getTime();
  if (conv.othersReadAt && new Date(conv.othersReadAt).getTime() >= at) return <CheckCheck size={15} className="chat-tick read" aria-label="O‘qildi" />;
  if (conv.othersDeliveredAt && new Date(conv.othersDeliveredAt).getTime() >= at) return <CheckCheck size={15} className="chat-tick" aria-label="Yetkazildi" />;
  return <Check size={15} className="chat-tick" aria-label="Yuborildi" />;
}

/** A voice message; where this device cannot play its format (an older WebM on an iPhone) — the file to download. */
function Voice({ m, url }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="chat-voice">
      {broken ? (
        <a className="chat-file" href={fileUrl(m.file.id, true)} download={m.file.name}>
          <FileText size={22} aria-hidden />
          <span>
            <b>Ovozli xabar</b>
            <small>Bu qurilma formatni o‘ynata olmadi — yuklab olib tinglang</small>
          </span>
        </a>
      ) : (
        // biome-ignore lint/a11y/useMediaCaption: a voice message from a person, not published media
        <audio src={url} controls preload="metadata" onError={() => setBroken(true)} />
      )}
      {m.durationSec ? <span className="chat-voice-time">{fmtDuration(m.durationSec)}</span> : null}
    </div>
  );
}

function Media({ m, onImage }) {
  if (!m.file) return null;
  const url = fileUrl(m.file.id);
  if (m.kind === 'image') {
    return (
      <button type="button" className="chat-media-img" onClick={() => onImage(url)} aria-label="Rasmni kattalashtirish">
        <img src={url} alt={m.text || 'Rasm'} loading="lazy" />
      </button>
    );
  }
  // People's own recordings have no caption tracks.
  // biome-ignore lint/a11y/useMediaCaption: a chat video from a person, not published media
  if (m.kind === 'video') return <video className="chat-media-video" src={url} controls preload="metadata" playsInline />;
  if (m.kind === 'video_note') {
    return (
      <div className="chat-note">
        {/* biome-ignore lint/a11y/useMediaCaption: a round video from a person, not published media */}
        <video
          src={url}
          preload="metadata"
          playsInline
          loop
          onClick={(e) => {
            const v = e.currentTarget;
            if (v.paused) {
              v.muted = false;
              void v.play();
            } else v.pause();
          }}
        />
        {m.durationSec ? <span className="chat-note-time">{fmtDuration(m.durationSec)}</span> : null}
      </div>
    );
  }
  if (m.kind === 'voice') return <Voice m={m} url={url} />;
  return (
    <a className="chat-file" href={fileUrl(m.file.id, true)} download={m.file.name}>
      <FileText size={26} aria-hidden />
      <span>
        <b>{m.file.name}</b>
        <small>{fmtSize(m.file.size)}</small>
      </span>
      <Download size={18} aria-hidden />
    </a>
  );
}

function MessageMenu({ m, conv, canPin, onClose, onAction }) {
  return (
    <div className="chat-pop chat-msg-menu" role="menu">
      {!conv.readOnly && m.kind !== 'system' && !m.deleted && (
        <div className="chat-react-row" role="group" aria-label="Reaksiya">
          {conv.reactions.map((e) => (
            <button key={e} type="button" className={m.reactions?.some((r) => r.mine && r.emoji === e) ? 'on' : ''} onClick={() => onAction('react', e)} aria-label={`Reaksiya ${e}`}>
              <Emoji char={e} size={24} />
            </button>
          ))}
        </div>
      )}
      {conv.canWrite && !m.deleted && (
        <button type="button" role="menuitem" onClick={() => onAction('reply')}>
          <Reply size={16} /> Javob berish
        </button>
      )}
      {m.text && (
        <button type="button" role="menuitem" onClick={() => onAction('copy')}>
          <Copy size={16} /> Nusxa olish
        </button>
      )}
      {!conv.readOnly && !m.deleted && m.kind !== 'system' && (
        <button type="button" role="menuitem" onClick={() => onAction('forward')}>
          <Forward size={16} /> Uzatish
        </button>
      )}
      {m.canEdit && conv.canWrite && (
        <button type="button" role="menuitem" onClick={() => onAction('edit')}>
          <Pencil size={16} /> Tahrirlash
        </button>
      )}
      {canPin && !m.deleted && m.kind !== 'system' && (
        <button type="button" role="menuitem" onClick={() => onAction('pin')}>
          {conv.pinnedMessage?.id === m.id ? <PinOff size={16} /> : <Pin size={16} />} {conv.pinnedMessage?.id === m.id ? 'Qadashni olib tashlash' : 'Qadash'}
        </button>
      )}
      {!conv.readOnly && m.kind !== 'system' && (
        <button type="button" role="menuitem" onClick={() => onAction('delete')}>
          <Trash2 size={16} /> O‘chirish
        </button>
      )}
      {m.canReport && (
        <button type="button" role="menuitem" className="danger" onClick={() => onAction('report')}>
          <Flag size={16} /> Shikoyat qilish
        </button>
      )}
      <button type="button" role="menuitem" className="chat-menu-close" onClick={onClose}>
        <X size={16} /> Yopish
      </button>
    </div>
  );
}

export function Thread({ id, me, hiddenOpen = false, onBack, onOpenUser, onOpenInfo, onForward, onReport, jumpTo, onJumped }) {
  const qc = useQueryClient();
  const toast = useToast();
  const scroller = useRef(null);
  const [menuFor, setMenuFor] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [typingName, setTypingName] = useState(null);
  const [headMenu, setHeadMenu] = useState(false);
  const [searchOn, setSearchOn] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [atBottom, setAtBottom] = useState(true);
  const [flash, setFlash] = useState(null);

  const q = useInfiniteQuery({
    queryKey: chatKeys.conversation(id),
    queryFn: ({ pageParam }) => api.get(`/api/chat/conversations/${id}${qs({ before: pageParam ?? undefined, limit: 40 })}`),
    initialPageParam: null,
    getNextPageParam: (last) => (last.hasMore && last.messages.length ? last.messages[0].createdAt : undefined),
  });
  const conv = q.data?.pages[0];
  const messages = useMemo(() => (q.data ? [...q.data.pages].reverse().flatMap((p) => p.messages) : []), [q.data]);
  const lastId = messages.at(-1)?.id;

  // Reset per conversation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when another conversation opens
  useEffect(() => {
    setReplyTo(null);
    setEditing(null);
    setMenuFor(null);
    setSearchOn(false);
    setSearchQ('');
    setTypingName(null);
  }, [id]);

  // «… yozmoqda» from live.js (nothing stored; it fades after a few seconds).
  useEffect(() => {
    let timer = null;
    const onTyping = (e) => {
      const d = e.detail;
      if (d.c !== id || d.t === me.id) return;
      setTypingName(d.n || 'Kimdir');
      clearTimeout(timer);
      timer = setTimeout(() => setTypingName(null), 4500);
    };
    window.addEventListener('m28-chat-typing', onTyping);
    return () => {
      window.removeEventListener('m28-chat-typing', onTyping);
      clearTimeout(timer);
    };
  }, [id, me.id]);

  // Read: once per newest message that is someone else's, while the page is visible (and again when it becomes visible).
  // Only primitives here: a refetch gives new objects, and «read» on every refetch made two open pages tell each other
  // without end.
  const loaded = Boolean(conv);
  const readOnly = Boolean(conv?.readOnly);
  const lastMine = Boolean(messages.at(-1)?.mine);
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    if (!loaded || readOnly || !lastId || lastMine || !visible) return;
    void api
      .post(`/api/chat/conversations/${id}/read`, {})
      .then(() => {
        void qc.invalidateQueries({ queryKey: chatKeys.list });
        void qc.invalidateQueries({ queryKey: chatKeys.unread });
      })
      .catch(() => undefined);
  }, [lastId, id, loaded, readOnly, lastMine, visible, qc]);

  // Keep the newest message in view (when already at the bottom, or my own message).
  const prevLast = useRef(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !lastId) return;
    const first = prevLast.current === null;
    const mineNew = messages.at(-1)?.mine && prevLast.current !== lastId;
    if (first || atBottom || mineNew) el.scrollTop = el.scrollHeight;
    prevLast.current = lastId;
  }, [lastId, messages, atBottom]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new conversation starts at its bottom
  useEffect(() => {
    prevLast.current = null;
  }, [id]);

  // Older messages when scrolled to the top (the view stays where it was).
  const loadOlder = useCallback(async () => {
    const el = scroller.current;
    if (!el || !q.hasNextPage || q.isFetchingNextPage) return;
    const before = el.scrollHeight;
    await q.fetchNextPage();
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight - before + el.scrollTop;
    });
  }, [q]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
    if (el.scrollTop < 120) void loadOlder();
  };

  // Jump to a message (a search result, a reply's quote): load older pages until it is there.
  const jump = useCallback(
    async (messageId) => {
      for (let i = 0; i < 12; i++) {
        const node = document.getElementById(`m-${messageId}`);
        if (node) {
          node.scrollIntoView({ block: 'center', behavior: 'smooth' });
          setFlash(messageId);
          setTimeout(() => setFlash(null), 1800);
          return true;
        }
        if (!q.hasNextPage) break;
        await q.fetchNextPage();
        await new Promise((r) => setTimeout(r, 60));
      }
      toast('Xabar eski sahifada — topilmadi', 'error');
      return false;
    },
    [q, toast],
  );
  useEffect(() => {
    if (jumpTo && conv) void jump(jumpTo).then(() => onJumped?.());
  }, [jumpTo, conv, jump, onJumped]);

  const found = useQuery({
    queryKey: chatKeys.search(searchQ.trim(), id),
    queryFn: () => api.get(`/api/chat/search${qs({ q: searchQ.trim(), conversationId: id })}`),
    enabled: searchOn && searchQ.trim().length >= 2,
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: chatKeys.conversation(id) });
    void qc.invalidateQueries({ queryKey: chatKeys.list });
  };
  const run = async (fn, ok) => {
    try {
      await fn();
      if (ok) toast(ok);
      refresh();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  const setState = (state, ok) => run(() => api.put(`/api/chat/conversations/${id}/state`, state), ok);

  if (q.isLoading) return <ListSkeleton rows={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  if (!conv) return null;

  const canPin = !conv.readOnly && (conv.kind === 'direct' || conv.myRole === 'owner' || conv.myRole === 'admin');
  const status = typingName
    ? `${conv.kind === 'direct' ? '' : `${typingName} `}yozmoqda…`
    : conv.kind === 'direct'
      ? conv.readOnly
        ? 'faqat ko‘rish uchun'
        : conv.other
          ? // A parent ↔ teacher chat says which child it is about («Aliyev Vali (7-A)»).
            [ROLE_NAME[conv.other.role], conv.about, seenText(conv.other)].filter(Boolean).join(' · ')
          : ''
      : `${conv.membersCount} a’zo${conv.onlineCount ? ` · ${conv.onlineCount} onlayn` : ''}`;

  const onAction = async (m, action, arg) => {
    setMenuFor(null);
    if (action === 'reply') return setReplyTo(m);
    if (action === 'edit') return setEditing(m);
    if (action === 'copy') {
      await navigator.clipboard?.writeText(m.text ?? '').catch(() => undefined);
      return toast('Nusxa olindi');
    }
    if (action === 'forward') return onForward(m);
    if (action === 'report') return onReport(m);
    if (action === 'delete') return setDeleting(m);
    if (action === 'pin')
      return run(
        () => api.put(`/api/chat/conversations/${id}/pin`, { messageId: conv.pinnedMessage?.id === m.id ? null : m.id }),
        conv.pinnedMessage?.id === m.id ? 'Qadash olib tashlandi' : 'Xabar qadaldi',
      );
    if (action === 'react') return run(() => api.put(`/api/chat/messages/${m.id}/reaction`, { emoji: arg }));
  };

  let lastDay = '';
  return (
    <section className="chat-thread" aria-label={conv.title}>
      <header className="chat-thread-head">
        <button type="button" className="btn btn-ghost btn-icon btn-sm chat-back" onClick={onBack} aria-label="Suhbatlar ro‘yxati">
          <ArrowLeft size={18} />
        </button>
        <button type="button" className="chat-head-who" onClick={() => (conv.kind === 'direct' ? conv.other && !conv.readOnly && onOpenUser(conv.other.id) : onOpenInfo(conv))}>
          <Avatar
            name={conv.title}
            seed={conv.id}
            fileId={conv.kind === 'direct' ? (!conv.readOnly ? conv.other?.avatarFileId : null) : conv.photoFileId}
            size={40}
            online={conv.kind === 'direct' && !conv.readOnly && conv.other?.online}
          />
          <span>
            <strong>
              {conv.title}
              {conv.hidden && <Lock size={13} className="chat-ico" aria-label="Maxfiy" />}
            </strong>
            <small className={typingName ? 'typing' : conv.other?.online ? 'online' : ''}>{status}</small>
          </span>
        </button>
        <div className="chat-head-actions">
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setSearchOn((v) => !v)} aria-label="Suhbat ichida qidirish" aria-pressed={searchOn}>
            <Search size={18} />
          </button>
          {!conv.readOnly && (
            <div className="chat-tool">
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setHeadMenu((v) => !v)} aria-label="Suhbat amallari" aria-expanded={headMenu}>
                <MoreVertical size={18} />
              </button>
              {headMenu && (
                <div className="chat-pop chat-head-menu" role="menu">
                  {conv.kind !== 'direct' && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeadMenu(false);
                        onOpenInfo(conv);
                      }}
                    >
                      <Users size={16} /> {conv.kind === 'class' ? 'Sinf chati a’zolari' : 'Guruh ma’lumoti'}
                    </button>
                  )}
                  {conv.kind === 'direct' && conv.other && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeadMenu(false);
                        onOpenUser(conv.other.id);
                      }}
                    >
                      <Info size={16} /> Profilni ko‘rish
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeadMenu(false);
                      setState({ pinned: !conv.pinned }, conv.pinned ? 'Yuqoridan olindi' : 'Yuqoriga qadaldi');
                    }}
                  >
                    {conv.pinned ? <PinOff size={16} /> : <Pin size={16} />} {conv.pinned ? 'Yuqoridan olish' : 'Yuqoriga qadash'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeadMenu(false);
                      setState({ muted: !conv.muted }, conv.muted ? 'Ovoz yoqildi' : 'Ovozsiz qilindi');
                    }}
                  >
                    {conv.muted ? <Bell size={16} /> : <BellOff size={16} />} {conv.muted ? 'Ovozini yoqish' : 'Ovozsiz qilish'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeadMenu(false);
                      setState({ archived: !conv.archived }, conv.archived ? 'Arxivdan chiqarildi' : 'Arxivga olindi');
                    }}
                  >
                    {conv.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />} {conv.archived ? 'Arxivdan chiqarish' : 'Arxivlash'}
                  </button>
                  {/* The private folder is shown only to whoever has just opened it with its password. */}
                  {((conv.canHide && hiddenOpen) || conv.hidden) && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeadMenu(false);
                        setState({ hidden: !conv.hidden }, conv.hidden ? 'Oddiy ro‘yxatga qaytarildi' : 'Maxfiy papkaga qo‘yildi');
                      }}
                    >
                      {conv.hidden ? <Unlock size={16} /> : <Lock size={16} />} {conv.hidden ? 'Maxfiy papkadan chiqarish' : 'Maxfiy papkaga qo‘yish'}
                    </button>
                  )}
                  {conv.kind === 'direct' && conv.other && (
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setHeadMenu(false);
                        onOpenUser(conv.other.id);
                      }}
                    >
                      <UserX size={16} /> Bloklash…
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </header>
      {conv.notice && (
        <div className="chat-notice" role="note">
          <Eye size={14} aria-hidden /> {conv.notice}
        </div>
      )}
      {searchOn && (
        <div className="chat-insearch">
          <input type="search" value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Shu suhbatdan qidirish…" aria-label="Shu suhbatdan qidirish" />
          {(found.data?.items ?? []).length > 0 && (
            <ul>
              {found.data.items.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => void jump(r.id)}>
                    <b>{r.senderName}</b> {r.text} <small>{dayLabel(r.createdAt)}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searchQ.trim().length >= 2 && found.data && found.data.items.length === 0 && <p className="muted small">Topilmadi</p>}
        </div>
      )}
      {conv.pinnedMessage && (
        <button type="button" className="chat-pinned" onClick={() => void jump(conv.pinnedMessage.id)}>
          <Pin size={15} aria-hidden />
          <span>
            <b>Qadalgan xabar</b>
            <span>{conv.pinnedMessage.text}</span>
          </span>
        </button>
      )}
      <div className="chat-messages" ref={scroller} onScroll={onScroll}>
        {q.isFetchingNextPage && <p className="chat-loading-older">Oldingi xabarlar yuklanmoqda…</p>}
        {messages.length === 0 && <div className="chat-empty-thread">{conv.readOnly ? 'Yozishma bo‘sh.' : 'Hali xabar yo‘q. Birinchi bo‘lib yozing!'}</div>}
        {messages.map((m, i) => {
          const day = dayLabel(m.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          const prev = messages[i - 1];
          const next = messages[i + 1];
          const showName = !m.mine && m.sender && m.kind !== 'system' && (prev?.sender?.id !== m.sender.id || prev?.kind === 'system' || showDay);
          const lastOfRun = !next || next.sender?.id !== m.sender?.id || next.kind === 'system' || dayLabel(next.createdAt) !== day;
          return (
            <div key={m.id}>
              {showDay && <div className="chat-day">{day}</div>}
              {m.kind === 'system' ? (
                <div className="chat-system">{m.text}</div>
              ) : (
                <div id={`m-${m.id}`} className={`chat-row ${m.mine ? 'mine' : ''} ${flash === m.id ? 'flash' : ''}`}>
                  {!m.mine && m.sender && <span className="chat-row-avatar">{lastOfRun && <Avatar name={m.sender.fullName} seed={m.sender.id} fileId={m.sender.avatarFileId} size={30} />}</span>}
                  <div className={`chat-bubble ${m.kind} ${m.deleted ? 'deleted' : ''}`}>
                    {showName && (
                      <button type="button" className="chat-sender" style={{ color: avatarColor(m.sender.id) }} onClick={() => onOpenUser(m.sender.id)}>
                        {m.sender.fullName}
                      </button>
                    )}
                    {m.forwardedFrom && (
                      <span className="chat-forwarded">
                        <Forward size={12} aria-hidden /> {m.forwardedFrom} xabari
                      </span>
                    )}
                    {m.replyTo && (
                      <button type="button" className="chat-quote" onClick={() => void jump(m.replyTo.id)}>
                        <b>{m.replyTo.senderName ?? 'Xabar'}</b>
                        <span>{m.replyTo.text}</span>
                      </button>
                    )}
                    {m.deleted ? (
                      <i className="muted">Xabar o‘chirildi</i>
                    ) : (
                      <>
                        <Media m={m} onImage={setViewer} />
                        {m.text && (
                          <p className="chat-text">
                            <Linkified text={m.text} />
                          </p>
                        )}
                      </>
                    )}
                    <span className="chat-meta">
                      {m.edited && <span>tahrirlangan</span>}
                      {m.reported && !m.mine && <Flag size={11} aria-label="Shikoyat yuborilgan" />}
                      <span>{hhmm(m.createdAt)}</span>
                      <Ticks m={m} conv={conv} />
                    </span>
                    {m.reactions?.length > 0 && (
                      <span className="chat-reactions">
                        {m.reactions.map((r) => (
                          <button
                            key={r.emoji}
                            type="button"
                            className={r.mine ? 'on' : ''}
                            disabled={conv.readOnly}
                            onClick={() => void onAction(m, 'react', r.emoji)}
                            aria-label={`${r.emoji} ${r.count}`}
                          >
                            <Emoji char={r.emoji} size={16} /> {r.count}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                  {!m.deleted && (
                    <div className="chat-tool chat-row-tool">
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon btn-xs"
                        onClick={() => setMenuFor(menuFor === m.id ? null : m.id)}
                        aria-label="Xabar amallari"
                        aria-expanded={menuFor === m.id}
                      >
                        {conv.readOnly ? <MoreVertical size={15} /> : <Smile size={15} />}
                      </button>
                      {menuFor === m.id && <MessageMenu m={m} conv={conv} canPin={canPin} onClose={() => setMenuFor(null)} onAction={(a, arg) => void onAction(m, a, arg)} />}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {typingName && <div className="chat-typing">{typingName} yozmoqda…</div>}
      </div>
      {!atBottom && (
        <button
          type="button"
          className="btn btn-icon chat-to-bottom"
          onClick={() => {
            const el = scroller.current;
            if (el) el.scrollTop = el.scrollHeight;
          }}
          aria-label="Oxirgi xabarlarga"
        >
          <ArrowDown size={18} />
        </button>
      )}
      {conv.readOnly ? (
        <div className="chat-cant-write">{conv.cantWriteReason}</div>
      ) : (
        <Composer conv={conv} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} editing={editing} onCancelEdit={() => setEditing(null)} />
      )}
      {deleting && (
        <Modal
          title="Xabarni o‘chirish"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setDeleting(null);
                  run(() => api.del(`/api/chat/messages/${deleting.id}?for=me`), 'Faqat siz uchun o‘chirildi');
                }}
              >
                Faqat men uchun
              </button>
              {deleting.canDelete && (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    setDeleting(null);
                    run(() => api.del(`/api/chat/messages/${deleting.id}?for=all`), 'Hamma uchun o‘chirildi');
                  }}
                >
                  Hamma uchun o‘chirish
                </button>
              )}
            </>
          }
        >
          <p>
            {deleting.canDelete
              ? 'Hamma uchun o‘chirsangiz, xabar o‘rnida «Xabar o‘chirildi» qoladi.'
              : 'Bu xabarni faqat o‘zingizning ko‘rinishingizdan o‘chirish mumkin (hamma uchun — yuborilgandan keyin 15 daqiqa ichida).'}
          </p>
        </Modal>
      )}
      {viewer && (
        <Modal wide title="Rasm" onClose={() => setViewer(null)}>
          <img src={viewer} alt="" className="chat-viewer-img" />
        </Modal>
      )}
    </section>
  );
}
