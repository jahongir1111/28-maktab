import { EmojiText } from '../../lib/emoji';
import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Archive, ArrowLeft, BellOff, Check, CheckCheck, Eye, Lock, MessageSquarePlus, Pin, Search, UserCircle2, UserX, X } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { Avatar, chatKeys, listTime } from './util';

/** How long the magnifier must be held to open the private folder's password window (nothing shows it on screen). */
const HOLD_MS = 3000;

/**
 * Holding the element for 3 seconds (finger, mouse, or Enter/Space on the keyboard) calls `onHold`. A short press
 * does what it always did (focus the search). Nothing is drawn while holding.
 */
function useHold(onHold, enabled) {
  const timer = useRef(null);
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  const start = () => {
    if (!enabled || timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      navigator.vibrate?.(20);
      onHold();
    }, HOLD_MS);
  };
  if (!enabled) return {};
  return {
    onPointerDown: start,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e) => e.preventDefault(),
    onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && start(),
    onKeyUp: stop,
    onBlur: stop,
  };
}

/** Folders as Telegram shows them; each only when it has something in it. Hidden chats live in «Maxfiy» only. */
function folders(items, role) {
  const list = [
    // Everything, a parent's read-only view of their child's chats included (marked «faqat ko‘rish»).
    { key: 'all', label: 'Hammasi', test: () => true },
    { key: 'direct', label: 'Shaxsiy', test: (c) => c.kind === 'direct' && !c.readOnly },
    { key: 'group', label: 'Guruhlar', test: (c) => c.kind === 'group' },
    { key: 'class', label: 'Sinflar', test: (c) => c.kind === 'class' },
  ];
  if (role === 'teacher') {
    list.push({ key: 'pupils', label: 'O‘quvchilar', test: (c) => c.kind === 'class' || (c.kind === 'direct' && c.other?.role === 'student') });
    list.push({ key: 'staff', label: 'Ustozlar', test: (c) => c.kind === 'direct' && (c.other?.role === 'teacher' || c.other?.role === 'admin') });
  }
  if (role === 'parent') list.push({ key: 'kids', label: 'Farzandim', test: (c) => c.readOnly });
  const ordinary = list.map((f) => ({ ...f, test: (c) => !c.hidden && f.test(c) }));
  // The private folder — only while it is open (the list has its chats only then).
  if (items.some((c) => c.hidden)) ordinary.push({ key: 'hidden', label: 'Maxfiy', icon: true, test: (c) => c.hidden });
  return ordinary
    .map((f) => {
      const inside = items.filter((c) => !c.archived && f.test(c));
      return { ...f, count: inside.length, unread: inside.reduce((s, c) => s + (c.muted ? 0 : c.unread), 0) };
    })
    .filter((f) => f.key === 'all' || f.count > 0);
}

function Ticks({ status }) {
  if (status === 'read') return <CheckCheck size={15} className="chat-tick read" aria-label="O‘qildi" />;
  if (status === 'delivered') return <CheckCheck size={15} className="chat-tick" aria-label="Yetkazildi" />;
  return <Check size={15} className="chat-tick" aria-label="Yuborildi" />;
}

export function ChatList({ data, role, activeId, onOpen, onNew, onPerson, onProfile, onBlocked, onHidden, hidden, onLockHidden }) {
  const [folder, setFolder] = useState('all');
  const [query, setQuery] = useState('');
  const [archiveOpen, setArchiveOpen] = useState(false);
  const input = useRef(null);
  // Adults only: the private folder opens by holding the magnifier for 3 seconds — no button on the screen.
  const hold = useHold(() => onHidden?.(), Boolean(hidden?.available));
  const items = data?.items ?? [];
  const tabs = useMemo(() => folders(items, role), [items, role]);
  const current = tabs.find((t) => t.key === folder) ?? tabs[0];
  const q = query.trim().toLowerCase();
  const archived = items.filter((c) => c.archived);
  // Search: every ordinary chat (the archive too) by name or @username — groups by their name; hidden chats only in their
  // own «Maxfiy» part, and only while the folder is open (only then does the list have them).
  const matches = (c) => !q || c.title.toLowerCase().includes(q) || c.other?.username?.includes(q.replace(/^@/, ''));
  const shown = items
    .filter((c) => (archiveOpen ? c.archived : q ? !c.hidden : !c.archived && current?.test(c)))
    .filter(matches)
    .sort((a, b) => (archiveOpen ? 0 : (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || new Date(b.lastMessageAt) - new Date(a.lastMessageAt));
  const hiddenFound = q && !archiveOpen ? items.filter((c) => c.hidden && matches(c)) : [];
  const found = useQuery({
    queryKey: chatKeys.search(q),
    queryFn: () => api.get(`/api/chat/search${qs({ q })}`),
    enabled: q.replace(/^@/, '').length >= 2,
    staleTime: 15_000,
  });
  // Telegram-like: people one may write to, by name or @username (the server applies the same rules as for chats).
  const people = useQuery({
    queryKey: chatKeys.contacts(q),
    queryFn: () => api.get(`/api/chat/contacts${qs({ q })}`),
    enabled: q.replace(/^@/, '').length >= 2,
    staleTime: 15_000,
  });
  // Only while searching: the contact pickers keep the unfiltered list under the same key (an empty query).
  const peopleShown = q.replace(/^@/, '').length >= 2 ? (people.data?.items ?? []).filter((p) => !shown.some((c) => c.kind === 'direct' && c.other?.id === p.id)).slice(0, 8) : [];

  return (
    <aside className="chat-list" aria-label="Suhbatlar">
      <div className="chat-list-head">
        {archiveOpen ? (
          <>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setArchiveOpen(false)} aria-label="Orqaga">
              <ArrowLeft size={18} />
            </button>
            <h2>Arxiv</h2>
          </>
        ) : (
          <>
            <h2>Chat</h2>
            <div className="chat-head-actions">
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onBlocked} aria-label="Bloklanganlar" title="Bloklanganlar">
                <UserX size={18} />
              </button>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onProfile} aria-label="Mening profilim" title="Profil">
                <UserCircle2 size={18} />
              </button>
              <button type="button" className="btn btn-primary btn-icon btn-sm" onClick={onNew} aria-label="Yangi suhbat yoki guruh" title="Yangi suhbat">
                <MessageSquarePlus size={18} />
              </button>
            </div>
          </>
        )}
      </div>
      <div className="chat-search">
        {/* A short press focuses the search; holding it is the private folder's hidden door (adults only). */}
        <button type="button" className="chat-search-lupa" tabIndex={-1} aria-label="Qidirish" onClick={() => input.current?.focus()} {...hold}>
          <Search size={16} aria-hidden />
        </button>
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Qidirish — ism, login, @username, guruh yoki xabar"
          aria-label="Suhbat, guruh, odam yoki xabar qidirish"
        />
        {query && (
          <button type="button" className="chat-search-clear" onClick={() => setQuery('')} aria-label="Tozalash">
            <X size={14} />
          </button>
        )}
      </div>
      {hidden?.open && (
        <div className="chat-hidden-bar" role="status">
          <Lock size={14} aria-hidden /> Maxfiy papka ochiq
          <button type="button" className="btn btn-ghost btn-sm" onClick={onHidden}>
            Sozlash
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLockHidden}>
            Yopish
          </button>
        </div>
      )}
      {!archiveOpen && tabs.length > 1 && (
        <div className="chat-folders" role="tablist" aria-label="Papkalar">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={current?.key === t.key} className="chat-folder" onClick={() => setFolder(t.key)}>
              {t.icon && <Lock size={13} aria-hidden />}
              {t.label}
              {t.unread > 0 && <span className="chat-folder-badge">{t.unread > 99 ? '99+' : t.unread}</span>}
            </button>
          ))}
        </div>
      )}
      <ul className="chat-items">
        {!archiveOpen && !q && archived.length > 0 && (
          <li>
            <button type="button" className="chat-item chat-archive-row" onClick={() => setArchiveOpen(true)}>
              <span className="chat-avatar chat-avatar-icon" style={{ width: 44, height: 44 }}>
                <Archive size={20} />
              </span>
              <span className="chat-item-main">
                <span className="chat-item-top">
                  <strong>Arxiv</strong>
                </span>
                <span className="chat-item-bottom">
                  <span className="chat-preview">
                    {archived
                      .map((c) => c.title)
                      .slice(0, 3)
                      .join(', ')}
                  </span>
                  {archived.reduce((s, c) => s + c.unread, 0) > 0 && <span className="chat-badge muted">{archived.reduce((s, c) => s + c.unread, 0)}</span>}
                </span>
              </span>
            </button>
          </li>
        )}
        {q && shown.length > 0 && <li className="chat-section-title">Chatlar</li>}
        {shown.map((c) => (
          <li key={c.id}>
            <button type="button" className={`chat-item ${c.id === activeId ? 'active' : ''}`} onClick={() => onOpen(c.id)} aria-current={c.id === activeId ? 'true' : undefined}>
              <Avatar name={c.title} seed={c.id} fileId={c.kind === 'direct' ? c.other?.avatarFileId : c.photoFileId} online={c.kind === 'direct' && !c.readOnly && c.other?.online} />
              <span className="chat-item-main">
                <span className="chat-item-top">
                  <strong className="chat-title">{c.title}</strong>
                  {c.hidden && <Lock size={13} className="chat-ico" aria-label="Maxfiy" />}
                  {c.muted && !c.readOnly && <BellOff size={13} className="chat-ico" aria-label="Ovozsiz" />}
                  <span className="chat-time">{listTime(c.lastMessage?.at ?? c.lastMessageAt)}</span>
                </span>
                <span className="chat-item-bottom">
                  <span className="chat-preview">
                    {c.readOnly && (
                      <span className="chat-readonly">
                        <Eye size={12} aria-hidden /> faqat ko‘rish ·{' '}
                      </span>
                    )}
                    {c.lastMessage?.mine && <Ticks status={c.lastMessage.status} />}
                    {c.lastMessage?.mine ? 'Siz: ' : c.lastMessage?.senderName ? <b>{c.lastMessage.senderName}: </b> : null}
                    {c.lastMessage?.text ? <EmojiText text={c.lastMessage.text} /> : c.kind === 'direct' ? 'Suhbat hali bo‘sh' : `${c.membersCount} a’zo`}
                  </span>
                  {c.pinned && !c.unread && <Pin size={13} className="chat-ico pin" aria-label="Qadalgan" />}
                  {c.unread > 0 && <span className={`chat-badge ${c.muted ? 'muted' : ''}`}>{c.unread > 99 ? '99+' : c.unread}</span>}
                </span>
              </span>
            </button>
          </li>
        ))}
        {hiddenFound.length > 0 && (
          <>
            <li className="chat-section-title">
              <Lock size={12} aria-hidden /> Maxfiy
            </li>
            {hiddenFound.map((c) => (
              <li key={`h-${c.id}`}>
                <button type="button" className={`chat-item chat-found ${c.id === activeId ? 'active' : ''}`} onClick={() => onOpen(c.id)}>
                  <Avatar name={c.title} seed={c.id} fileId={c.kind === 'direct' ? c.other?.avatarFileId : c.photoFileId} size={40} />
                  <span className="chat-item-main">
                    <span className="chat-item-top">
                      <strong className="chat-title">{c.title}</strong>
                      <Lock size={13} className="chat-ico" aria-label="Maxfiy" />
                    </span>
                    <span className="chat-item-bottom">
                      <span className="chat-preview">{c.lastMessage?.text ? <EmojiText text={c.lastMessage.text} /> : 'Suhbat hali bo‘sh'}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </>
        )}
        {shown.length === 0 && !q && <li className="chat-empty-list">{archiveOpen ? 'Arxiv bo‘sh.' : 'Bu yerda hali suhbat yo‘q. «Yangi suhbat» tugmasi bilan boshlang.'}</li>}
        {peopleShown.length > 0 && (
          <>
            <li className="chat-section-title">Odamlar</li>
            {peopleShown.map((p) => (
              <li key={p.id}>
                <button type="button" className="chat-item chat-found" onClick={() => onPerson?.(p)}>
                  <Avatar name={p.fullName} seed={p.id} fileId={p.avatarFileId} size={40} />
                  <span className="chat-item-main">
                    <span className="chat-item-top">
                      <strong className="chat-title">{p.fullName}</strong>
                    </span>
                    <span className="chat-item-bottom">
                      <span className="chat-preview">{[p.username ? `@${p.username}` : null, p.about].filter(Boolean).join(' · ')}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </>
        )}
        {q.length >= 2 && (found.data?.items?.length ?? 0) > 0 && (
          <>
            <li className="chat-section-title">Xabarlar</li>
            {found.data.items.map((m) => (
              <li key={m.id}>
                <button type="button" className="chat-item chat-found" onClick={() => onOpen(m.conversationId, m.id)}>
                  <span className="chat-item-main">
                    <span className="chat-item-top">
                      <strong className="chat-title">{m.conversationTitle}</strong>
                      <span className="chat-time">{listTime(m.createdAt)}</span>
                    </span>
                    <span className="chat-item-bottom">
                      <span className="chat-preview">
                        {m.senderName && <b>{m.senderName}: </b>}
                        <EmojiText text={m.text} />
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </>
        )}
        {q.length >= 2 && shown.length === 0 && hiddenFound.length === 0 && !found.isLoading && (found.data?.items?.length ?? 0) === 0 && <li className="chat-empty-list">Hech narsa topilmadi.</li>}
      </ul>
    </aside>
  );
}
