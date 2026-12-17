import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { ErrorState, ListSkeleton, errorText } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { ChatList } from './chat/ChatList';
import { BlockedDialog, ForwardDialog, GroupInfoDialog, HiddenDialog, NewChatDialog, ProfileDialog, ReportDialog, UserCardDialog } from './chat/Dialogs';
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
          onNew={() => setDialog({ type: 'new' })}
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
      {dialog?.type === 'new' && <NewChatDialog onClose={close} onOpened={open} role={user.role} />}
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
