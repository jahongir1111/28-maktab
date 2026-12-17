import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { ErrorState, ListSkeleton, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { ChatList } from './chat/ChatList';
import { BlockedDialog, ForwardDialog, GroupInfoDialog, HiddenDialog, HiddenNewDialog, NewChatDialog, ProfileDialog, ReportDialog, UserCardDialog } from './chat/Dialogs';
import { JoinDialog, NewChatMenu } from './chat/Extras';
import { Thread } from './chat/Thread';
import { chatKeys } from './chat/util';
import '../styles/chat.css';

/**
 * Chat — Telegram-like: private conversations, groups and class chats, with folders, archive, search, profiles,
 * pictures, files, voice messages and round videos (services/chat.ts decides who may write to whom).
 */
export default function Chat() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const [jumpTo, setJumpTo] = useState(null);
  const list = useQuery({ queryKey: chatKeys.list, queryFn: () => api.get('/api/chat/conversations?all=1'), refetchInterval: 60_000 });
  const hidden = useQuery({ queryKey: chatKeys.hidden, queryFn: () => api.get('/api/chat/hidden'), staleTime: 30_000 });
  const [params, setParams] = useSearchParams();
  const joinToken = params.get('join');

  // The private folder closes when the person leaves the chat, closes the page, or leaves it in the background for a
  // minute (chat ULTIMATE §1); keepalive (or the service worker) — the request still goes while the page is going away.
  const folderOpen = useRef(false);
  folderOpen.current = Boolean(hidden.data?.open);
  useEffect(() => {
    let away = null;
    const lock = (leaving = false) => {
      if (!folderOpen.current) return;
      folderOpen.current = false;
      // A page that the service worker controls cannot count on its own request while it is going away (Chromium holds
      // it back until the worker stops — TEST_REPORT 49), so the worker, which outlives the page, sends it.
      const worker = leaving ? navigator.serviceWorker?.controller : null;
      if (worker) return worker.postMessage({ type: 'chat-lock' });
      void fetch('/api/chat/hidden/lock', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' }, body: '{}' })
        .then(() => qc.invalidateQueries({ queryKey: ['chat'] }))
        .catch(() => undefined);
    };
    const onVisibility = () => {
      clearTimeout(away);
      if (document.visibilityState === 'hidden') away = setTimeout(lock, 60_000);
    };
    const onLeave = () => lock(true);
    window.addEventListener('pagehide', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(away);
      window.removeEventListener('pagehide', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      // Leaving the chat for another part of the site (not /app/chat ↔ /app/chat/:id, which remounts this page).
      if (!window.location.pathname.startsWith('/app/chat')) lock();
    };
  }, [qc]);

  const open = (cid, messageId = null) => {
    setDialog(null);
    setJumpTo(messageId);
    nav(`/app/chat/${cid}`);
  };
  const close = () => setDialog(null);

  return (
    <div className={`chat ${id ? 'has-thread' : ''}`}>
      {list.isLoading ? (
        <div className="chat-list">
          <ListSkeleton rows={8} />
        </div>
      ) : list.isError ? (
        <div className="chat-list">
          <ErrorState error={list.error} onRetry={list.refetch} />
        </div>
      ) : (
        <ChatList
          data={list.data}
          role={user.role}
          activeId={id}
          onOpen={open}
          onNew={() => setDialog({ type: 'menu' })}
          onPerson={async (person) => {
            try {
              const r = await api.post('/api/chat/conversations', { userId: person.id });
              void qc.invalidateQueries({ queryKey: chatKeys.list });
              open(r.id);
            } catch (e) {
              toast(errorText(e), 'error');
            }
          }}
          onProfile={() => setDialog({ type: 'profile' })}
          onBlocked={() => setDialog({ type: 'blocked' })}
          onHidden={() => setDialog({ type: 'hidden' })}
          hidden={hidden.data}
          onLockHidden={async () => {
            try {
              await api.post('/api/chat/hidden/lock', {});
              void qc.invalidateQueries({ queryKey: ['chat'] });
              toast('Maxfiy papka yopildi');
            } catch (e) {
              toast(errorText(e), 'error');
            }
          }}
        />
      )}
      {id ? (
        <Thread
          key={id}
          id={id}
          me={user}
          hiddenOpen={Boolean(hidden.data?.open)}
          jumpTo={jumpTo}
          onJumped={() => setJumpTo(null)}
          onBack={() => nav('/app/chat')}
          onOpenUser={(userId) => setDialog({ type: 'user', userId })}
          onOpenInfo={(conv) => setDialog({ type: 'info', conv })}
          onForward={(message) => setDialog({ type: 'forward', message })}
          onReport={(message) => setDialog({ type: 'report', message })}
        />
      ) : (
        <div className="chat-placeholder">
          <MessageCircle size={44} aria-hidden />
          <h2>Suhbatni tanlang</h2>
          <p className="muted">Chap tomondagi ro‘yxatdan suhbatni oching yoki «Yangi suhbat» tugmasi bilan shaxsiy suhbat yoki guruh boshlang.</p>
        </div>
      )}
      {dialog?.type === 'menu' && (
        <NewChatMenu
          role={user.role}
          hiddenOpen={Boolean(hidden.data?.open)}
          classChats={(list.data?.items ?? []).filter((c) => c.kind === 'class')}
          onClose={close}
          onPick={(p) => (p.type === 'open' ? open(p.id) : setDialog(p))}
        />
      )}
      {dialog?.type === 'new' && <NewChatDialog onClose={close} onOpened={open} role={user.role} initialMode={dialog.mode} onlyRole={dialog.onlyRole ?? null} />}
      {dialog?.type === 'hidden-new' && <HiddenNewDialog role={user.role} onClose={close} onOpened={open} />}
      {joinToken && <JoinDialog token={joinToken} onClose={() => setParams({}, { replace: true })} onJoined={(cid) => open(cid)} />}
      {dialog?.type === 'profile' && <ProfileDialog onClose={close} />}
      {dialog?.type === 'blocked' && <BlockedDialog onClose={close} />}
      {dialog?.type === 'hidden' && <HiddenDialog key={String(hidden.data?.open)} state={hidden.data} onClose={close} />}
      {dialog?.type === 'user' && <UserCardDialog userId={dialog.userId} onClose={close} onOpened={open} />}
      {dialog?.type === 'info' && (
        <GroupInfoDialog
          conv={dialog.conv}
          me={user}
          onClose={(left) => {
            close();
            if (left === true) nav('/app/chat');
          }}
          onOpenUser={(userId) => setDialog({ type: 'user', userId })}
        />
      )}
      {dialog?.type === 'forward' && <ForwardDialog message={dialog.message} conversations={list.data?.items ?? []} onClose={close} />}
      {dialog?.type === 'report' && <ReportDialog message={dialog.message} onClose={close} />}
    </div>
  );
}
