import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, Crown, LogOut, MessageCircle, Search, Shield, Trash2, UserMinus, UserPlus, UserX } from 'lucide-react';
import { Button, Field, Modal, errorText } from '../../components/ui';
import { api, qs } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { GroupExtras, SecurityPhotoPrompt } from './Extras';
import { Avatar, chatKeys, ROLE_NAME, seenText } from './util';

function useRun() {
  const toast = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (fn, ok) => {
    setBusy(true);
    try {
      const r = await fn();
      if (ok) toast(ok);
      void qc.invalidateQueries({ queryKey: ['chat'] });
      return r;
    } catch (e) {
      toast(errorText(e), 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

function ContactPicker({ value, onChange, multiple, exclude = [], onlyRole = null, noPupils = false }) {
  const [q, setQ] = useState('');
  const contacts = useQuery({ queryKey: chatKeys.contacts(q.trim()), queryFn: () => api.get(`/api/chat/contacts${qs({ q: q.trim() || undefined })}`), staleTime: 20_000 });
  const items = (contacts.data?.items ?? []).filter((c) => !exclude.includes(c.id) && (!onlyRole || c.role === onlyRole) && (!noPupils || c.role !== 'student'));
  return (
    <div className="chat-picker">
      <label className="chat-search">
        <Search size={16} aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism, login yoki @username" aria-label="Kontakt qidirish" />
      </label>
      <ul className="chat-picker-list">
        {items.map((c) => {
          const on = value.includes(c.id);
          return (
            <li key={c.id}>
              <button
                type="button"
                className={`chat-picker-item ${on ? 'on' : ''}`}
                onClick={() => onChange(multiple ? (on ? value.filter((x) => x !== c.id) : [...value, c.id]) : [c.id])}
                aria-pressed={on}
              >
                <Avatar name={c.fullName} seed={c.id} fileId={c.avatarFileId} size={38} />
                <span>
                  <b>{c.fullName}</b>
                  <small>{[c.username ? `@${c.username}` : null, c.about ?? ROLE_NAME[c.role]].filter(Boolean).join(' · ')}</small>
                </span>
                {multiple && <span className="chat-check">{on && <Check size={16} />}</span>}
              </button>
            </li>
          );
        })}
        {!contacts.isLoading && items.length === 0 && <li className="muted small">Hech kim topilmadi.</li>}
      </ul>
    </div>
  );
}

export function NewChatDialog({ onClose, onOpened, role, initialMode = 'direct', onlyRole = null }) {
  const [mode, setMode] = useState(initialMode);
  const [picked, setPicked] = useState([]);
  const [title, setTitle] = useState('');
  const [needsPermission, setNeedsPermission] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  const { run, busy } = useRun();
  const mine = useQuery({ queryKey: ['chat', 'group-requests'], queryFn: () => api.get('/api/chat/group-requests?status=all'), enabled: role !== 'admin' && mode === 'group' });
  const start = async (ids) => {
    const r = await run(() => api.post('/api/chat/conversations', { userId: ids[0] }));
    if (r?.id) onOpened(r.id);
  };
  const create = async () => {
    try {
      const r = await api.post('/api/chat/groups', { title: title.trim(), memberIds: picked });
      toast('Guruh yaratildi');
      void qc.invalidateQueries({ queryKey: ['chat'] });
      onOpened(r.id);
    } catch (e) {
      // Other classes (a pupil) or both age groups: only with the administration's permission (a request).
      if (e?.code === 'needs_permission') setNeedsPermission(errorText(e));
      else toast(errorText(e), 'error');
    }
  };
  const ask = async () => {
    const r = await run(() => api.post('/api/chat/group-requests', { title: title.trim(), memberIds: picked }), 'So‘rov yuborildi — maktab ma’muriyati ko‘rib chiqadi');
    if (r) onClose();
  };
  return (
    <Modal
      title={mode === 'direct' ? (onlyRole === 'teacher' ? 'O‘qituvchi bilan suhbat' : onlyRole === 'parent' ? 'Ota-ona bilan aloqa' : 'Yangi suhbat') : 'Yangi guruh'}
      onClose={onClose}
      footer={
        mode === 'group' ? (
          needsPermission ? (
            <Button variant="primary" loading={busy} disabled={!title.trim() || picked.length === 0} onClick={ask}>
              Ruxsat so‘rash
            </Button>
          ) : (
            <Button variant="primary" loading={busy} disabled={!title.trim() || picked.length === 0} onClick={create}>
              Guruh yaratish ({picked.length + 1} kishi)
            </Button>
          )
        ) : null
      }
    >
      <div className="chat-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'direct'}
          onClick={() => {
            setMode('direct');
            setPicked([]);
          }}
        >
          <MessageCircle size={16} /> Shaxsiy
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'group'}
          onClick={() => {
            setMode('group');
            setPicked([]);
          }}
        >
          <UserPlus size={16} /> Guruh
        </button>
      </div>
      {mode === 'group' && (
        <Field label="Guruh nomi" htmlFor="grp-title">
          <input id="grp-title" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: 7-A olimpiada guruhi" />
        </Field>
      )}
      {needsPermission && mode === 'group' && (
        <p className="alert small" role="status">
          {needsPermission} Ruxsat berilsa, guruh o‘zi ochiladi va sizga xabar keladi.
        </p>
      )}
      <ContactPicker
        multiple={mode === 'group'}
        onlyRole={mode === 'direct' ? onlyRole : null}
        value={picked}
        onChange={(ids) => {
          setNeedsPermission(false);
          return mode === 'direct' ? void start(ids) : setPicked(ids);
        }}
      />
      {mode === 'group' && (mine.data?.items?.length ?? 0) > 0 && (
        <div className="stack" style={{ gap: 6, marginTop: 12 }}>
          <b className="small">Mening so‘rovlarim</b>
          {mine.data.items.slice(0, 5).map((r) => (
            <div key={r.id} className="row small" style={{ gap: 8, justifyContent: 'space-between' }}>
              <span>
                «{r.title}» — {REQUEST_STATUS[r.status] ?? r.status}
                {r.reason ? `: ${r.reason}` : ''}
              </span>
              {r.status === 'pending' && (
                <Button size="sm" variant="ghost" onClick={() => void run(() => api.del(`/api/chat/group-requests/${r.id}`), 'So‘rov bekor qilindi')}>
                  Bekor qilish
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

const REQUEST_STATUS = { pending: 'ko‘rib chiqilmoqda', approved: 'ruxsat berildi', rejected: 'rad etildi', cancelled: 'bekor qilingan' };

export function GroupInfoDialog({ conv, me, onClose, onOpenUser }) {
  const members = useQuery({ queryKey: chatKeys.members(conv.id), queryFn: () => api.get(`/api/chat/conversations/${conv.id}/members`) });
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState([]);
  const [title, setTitle] = useState(conv.title);
  const { run, busy } = useRun();
  const myRole = members.data?.myRole;
  const manage = conv.kind === 'group' && (myRole === 'owner' || myRole === 'admin');
  const ids = (members.data?.items ?? []).map((m) => m.id);
  return (
    <Modal title={conv.kind === 'class' ? 'Sinf chati' : 'Guruh ma’lumoti'} onClose={onClose}>
      <div className="chat-info-head">
        <Avatar name={conv.title} seed={conv.id} fileId={conv.photoFileId} size={64} />
        {manage ? (
          <form
            className="chat-rename"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => api.patch(`/api/chat/conversations/${conv.id}`, { title }), 'Nomi o‘zgartirildi');
            }}
          >
            <input className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Guruh nomi" />
            <Button size="sm" type="submit" loading={busy} disabled={!title.trim() || title === conv.title}>
              Saqlash
            </Button>
          </form>
        ) : (
          <div>
            <h3>{conv.title}</h3>
            <p className="muted small">{conv.kind === 'class' ? 'Sinf o‘quvchilari va o‘qituvchilari — maktab ro‘yxatidan avtomatik' : `${conv.membersCount} a’zo`}</p>
          </div>
        )}
      </div>
      {conv.about && <p className="chat-bio small">{conv.about}</p>}
      {conv.kind === 'group' && <GroupExtras conv={conv} manage={manage} />}
      {(manage || conv.canAdd) && !adding && (
        <Button size="sm" icon={<UserPlus size={16} />} onClick={() => setAdding(true)}>
          A’zo qo‘shish
        </Button>
      )}
      {adding && (
        <div className="stack" style={{ gap: 8 }}>
          <ContactPicker multiple value={picked} onChange={setPicked} exclude={ids} />
          <div className="row" style={{ gap: 8 }}>
            <Button
              size="sm"
              onClick={() => {
                setAdding(false);
                setPicked([]);
              }}
            >
              Bekor qilish
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={busy}
              disabled={!picked.length}
              onClick={async () => {
                await run(() => api.post(`/api/chat/conversations/${conv.id}/members`, { userIds: picked }), 'Qo‘shildi');
                setAdding(false);
                setPicked([]);
              }}
            >
              Qo‘shish ({picked.length})
            </Button>
          </div>
        </div>
      )}
      <ul className="chat-members">
        {(members.data?.items ?? []).map((m) => (
          <li key={m.id}>
            <button type="button" className="chat-member" onClick={() => m.id !== me.id && onOpenUser(m.id)}>
              <Avatar name={m.fullName} seed={m.id} fileId={m.avatarFileId} size={36} online={m.online} />
              <span>
                <b>
                  {m.fullName}
                  {m.id === me.id && ' (siz)'}
                </b>
                <small>
                  {ROLE_NAME[m.role]} · {seenText(m)}
                </small>
              </span>
              {m.chatRole !== 'member' && (
                <span className="chat-role-tag">
                  {m.chatRole === 'owner' ? <Crown size={12} /> : <Shield size={12} />} {m.chatRole === 'owner' ? 'egasi' : 'admin'}
                </span>
              )}
            </button>
            {manage && m.id !== me.id && m.chatRole !== 'owner' && (myRole === 'owner' || m.chatRole === 'member') && (
              <span className="chat-member-actions">
                {myRole === 'owner' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-xs"
                    onClick={() => void run(() => api.put(`/api/chat/conversations/${conv.id}/members/${m.id}/role`, { role: m.chatRole === 'admin' ? 'member' : 'admin' }), 'Rol o‘zgartirildi')}
                    aria-label={m.chatRole === 'admin' ? 'Adminlikdan olish' : 'Admin qilish'}
                    title={m.chatRole === 'admin' ? 'Adminlikdan olish' : 'Admin qilish'}
                  >
                    <Shield size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-icon btn-xs"
                  onClick={() => void run(() => api.del(`/api/chat/conversations/${conv.id}/members/${m.id}`), 'Guruhdan chiqarildi')}
                  aria-label="Guruhdan chiqarish"
                  title="Guruhdan chiqarish"
                >
                  <UserMinus size={15} />
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {conv.kind === 'group' && (
        <Button
          variant="danger"
          icon={<LogOut size={16} />}
          onClick={async () => {
            await run(() => api.del(`/api/chat/conversations/${conv.id}/members/${me.id}`), 'Guruhdan chiqdingiz');
            onClose(true);
          }}
        >
          Guruhdan chiqish
        </Button>
      )}
    </Modal>
  );
}

export function ForwardDialog({ message, conversations, onClose }) {
  const [picked, setPicked] = useState([]);
  const { run, busy } = useRun();
  const targets = conversations.filter((c) => !c.readOnly);
  return (
    <Modal
      title="Xabarni uzatish"
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          loading={busy}
          disabled={!picked.length}
          onClick={async () => {
            const r = await run(() => api.post(`/api/chat/messages/${message.id}/forward`, { conversationIds: picked }), 'Uzatildi');
            if (r) onClose();
          }}
        >
          Uzatish ({picked.length})
        </Button>
      }
    >
      <ul className="chat-picker-list">
        {targets.map((c) => {
          const on = picked.includes(c.id);
          return (
            <li key={c.id}>
              <button
                type="button"
                className={`chat-picker-item ${on ? 'on' : ''}`}
                aria-pressed={on}
                onClick={() => setPicked(on ? picked.filter((x) => x !== c.id) : picked.length < 10 ? [...picked, c.id] : picked)}
              >
                <Avatar name={c.title} seed={c.id} fileId={c.kind === 'direct' ? c.other?.avatarFileId : null} size={36} />
                <span>
                  <b>{c.title}</b>
                  <small>{c.kind === 'direct' ? ROLE_NAME[c.other?.role] : c.kind === 'class' ? 'Sinf chati' : 'Guruh'}</small>
                </span>
                <span className="chat-check">{on && <Check size={16} />}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

/** «Maxfiylik»: who sees «onlayn / oxirgi marta»; while the private folder is open — how soon it closes by itself. */
function PrivacySettings({ settings }) {
  const hidden = useQuery({ queryKey: chatKeys.hidden, queryFn: () => api.get('/api/chat/hidden'), staleTime: 30_000 });
  const { run } = useRun();
  const save = (patch, ok) => void run(() => api.put('/api/chat/settings', patch), ok);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <b>Maxfiylik</b>
      <Field label="«Onlayn» va «oxirgi marta» kimga ko‘rinadi" htmlFor="cp-seen">
        <select id="cp-seen" className="input" value={settings?.lastSeen ?? 'all'} onChange={(e) => save({ lastSeen: e.target.value }, 'Saqlandi')}>
          <option value="all">Hammaga</option>
          <option value="nobody">Hech kimga</option>
        </select>
      </Field>
      {hidden.data?.open && (
        <Field label="Maxfiy papka o‘zi yopiladi" htmlFor="cp-lock">
          <select id="cp-lock" className="input" value={settings?.autoLockMin ?? 15} onChange={(e) => save({ autoLockMin: Number(e.target.value) }, 'Saqlandi')}>
            {[1, 5, 15, 30].map((m) => (
              <option key={m} value={m}>
                {m} daqiqadan keyin
              </option>
            ))}
          </select>
        </Field>
      )}
    </div>
  );
}

export function ProfileDialog({ onClose }) {
  const profile = useQuery({ queryKey: chatKeys.profile, queryFn: () => api.get('/api/chat/profile') });
  const [form, setForm] = useState(null);
  const file = useRef(null);
  const { run, busy } = useRun();
  const p = profile.data;
  const f = form ?? (p ? { username: p.username ?? '', bio: p.bio ?? '' } : null);
  return (
    <Modal
      title="Mening profilim"
      onClose={onClose}
      footer={
        f && (
          <Button variant="primary" loading={busy} onClick={() => void run(() => api.put('/api/chat/profile', { username: f.username.trim() || null, bio: f.bio.trim() || null }), 'Profil saqlandi')}>
            Saqlash
          </Button>
        )
      }
    >
      {p && f && (
        <div className="stack" style={{ gap: 14 }}>
          <div className="chat-info-head">
            <Avatar name={p.fullName} seed={p.id} fileId={p.avatarFileId} size={72} />
            <div className="stack" style={{ gap: 6 }}>
              <h3>{p.fullName}</h3>
              <p className="muted small">
                {p.roleLabel}
                {p.className ? ` · ${p.className}` : ''}
                {p.schoolName ? ` · ${p.schoolName}` : ''}
              </p>
              <div className="row" style={{ gap: 8 }}>
                <Button size="sm" icon={<Camera size={15} />} onClick={() => file.current?.click()} loading={busy}>
                  Rasm qo‘yish
                </Button>
                {p.avatarFileId && (
                  <Button size="sm" variant="ghost" icon={<Trash2 size={15} />} onClick={() => void run(() => api.del('/api/chat/profile/avatar'), 'Rasm olib tashlandi')}>
                    Olib tashlash
                  </Button>
                )}
              </div>
              <input
                ref={file}
                type="file"
                hidden
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const img = e.target.files?.[0];
                  if (!img) return;
                  const form = new FormData();
                  form.append('file', img, img.name);
                  void run(() => api.upload('/api/chat/profile/avatar', form), 'Profil rasmi yangilandi');
                  e.target.value = '';
                }}
              />
            </div>
          </div>
          <Field label="Username (ixtiyoriy)" hint="4–32 belgi: a–z, 0–9 va _; lotin harfi bilan boshlanadi" htmlFor="cp-username">
            <div className="chat-at">
              <span>@</span>
              <input id="cp-username" className="input" maxLength={32} value={f.username} onChange={(e) => setForm({ ...f, username: e.target.value.toLowerCase() })} />
            </div>
          </Field>
          <Field label="Bio (ixtiyoriy)" hint={`${f.bio.length}/140`} htmlFor="cp-bio">
            <textarea id="cp-bio" className="input" rows={3} maxLength={140} value={f.bio} onChange={(e) => setForm({ ...f, bio: e.target.value })} />
          </Field>
          <PrivacySettings settings={p.settings} />
        </div>
      )}
    </Modal>
  );
}

export function UserCardDialog({ userId, onClose, onOpened }) {
  const card = useQuery({ queryKey: chatKeys.user(userId), queryFn: () => api.get(`/api/chat/users/${userId}`) });
  const { run, busy } = useRun();
  const c = card.data;
  return (
    <Modal title="Profil" onClose={onClose}>
      {c && (
        <div className="chat-card">
          <Avatar name={c.fullName} seed={c.id} fileId={c.avatarFileId} size={96} online={c.online} />
          <h3>{c.fullName}</h3>
          <p className={`small ${c.online ? 'chat-online-text' : 'muted'}`}>{seenText(c)}</p>
          {c.username && <p className="chat-username">@{c.username}</p>}
          {c.bio && <p className="chat-bio">{c.bio}</p>}
          <p className="muted small">
            {c.roleLabel}
            {c.className ? ` · ${c.className}` : ''}
          </p>
          <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
            {c.canMessage && (
              <Button
                variant="primary"
                icon={<MessageCircle size={16} />}
                loading={busy}
                onClick={async () => {
                  const r = c.conversationId ? { id: c.conversationId } : await run(() => api.post('/api/chat/conversations', { userId: c.id }));
                  if (r?.id) onOpened(r.id);
                }}
              >
                Xabar yozish
              </Button>
            )}
            {c.blocked ? (
              <Button icon={<UserX size={16} />} loading={busy} onClick={() => void run(() => api.del(`/api/chat/blocks/${c.id}`), 'Blokdan chiqarildi')}>
                Blokdan chiqarish
              </Button>
            ) : (
              <Button variant="danger" icon={<UserX size={16} />} loading={busy} onClick={() => void run(() => api.put(`/api/chat/blocks/${c.id}`, {}), 'Bloklandi — endi sizga yoza olmaydi')}>
                Bloklash
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

const hhmmOf = (iso) => (iso ? new Date(iso).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' }) : '');

/** The folder's code is digits only (4–8), typed on the number pad. */
const PIN = { type: 'password', inputMode: 'numeric', pattern: '[0-9]*', autoComplete: 'off', maxLength: 8 };
const digits = (v) => v.replace(/\D/g, '').slice(0, 8);

/** The new code typed twice, with the server's rule shown up front. */
function NewPasswordFields({ value, onChange, autoFocusFirst = false }) {
  return (
    <>
      <Field label="Yangi kod" hint="4–8 ta raqam; oson kod (1234, 0000…) qabul qilinmaydi" htmlFor="pf-new">
        <input
          id="pf-new"
          className="input"
          {...PIN}
          value={value.password}
          onChange={(e) => onChange({ ...value, password: digits(e.target.value) })}
          // biome-ignore lint/a11y/noAutofocus: the only field of a dialog the person opened on purpose
          autoFocus={autoFocusFirst}
        />
      </Field>
      <Field label="Kodni takrorlang" htmlFor="pf-confirm">
        <input id="pf-confirm" className="input" {...PIN} value={value.confirm} onChange={(e) => onChange({ ...value, confirm: digits(e.target.value) })} />
      </Field>
    </>
  );
}

/**
 * The private folder («Maxfiy papka»): opened by holding the magnifier for 3 seconds. First time — make its password;
 * then — the code (4–8 digits) opens it, every time; «Kodni unutdingizmi?» — a Telegram code or the account password; while open —
 * change the password or close the folder. Pupils never see it (the server refuses them too).
 */
export function HiddenDialog({ state, onClose }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState(state?.open ? 'open' : state?.hasPassword ? 'unlock' : 'create');
  const [pw, setPw] = useState('');
  const [fresh, setFresh] = useState({ password: '', confirm: '' });
  const [current, setCurrent] = useState('');
  const [method, setMethod] = useState('telegram');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // After the 3rd wrong password on this device: the open camera question (SecurityPhotoPrompt — never a hidden photo).
  const [ask, setAsk] = useState(false);
  const afterWrong = async (r) => {
    if (r) return;
    try {
      const st = await api.get('/api/chat/hidden');
      if (st?.photoQuestion) setAsk(true);
    } catch {
      // asked only when the server says so
    }
  };
  const call = async (fn, ok, after) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (ok) toast(ok);
      void qc.invalidateQueries({ queryKey: ['chat'] });
      after?.(r);
      return r;
    } catch (e) {
      setError(errorText(e));
      return null;
    } finally {
      setBusy(false);
    }
  };
  const locked = state?.lockedUntil && new Date(state.lockedUntil).getTime() > Date.now();
  const title = { create: 'Maxfiy papka', unlock: 'Maxfiy papka', forgot: 'Kodni tiklash', open: 'Maxfiy papka', change: 'Kodni o‘zgartirish' }[mode];
  return (
    <Modal title={ask ? 'Xavfsizlik' : title} onClose={onClose}>
      {ask && <SecurityPhotoPrompt onDone={() => setAsk(false)} />}
      <form
        className="chat-pw"
        hidden={ask}
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          if (mode === 'create') void call(() => api.post('/api/chat/hidden/password', fresh), 'Kod o‘rnatildi — maxfiy papka ochildi', onClose);
          if (mode === 'unlock') void call(() => api.post('/api/chat/hidden/unlock', { password: pw }), 'Maxfiy papka ochildi', onClose).then(afterWrong);
          if (mode === 'change') void call(() => api.post('/api/chat/hidden/password/change', { current, ...fresh }), 'Kod o‘zgartirildi', onClose).then(afterWrong);
          if (mode === 'forgot')
            void call(
              () => api.post('/api/chat/hidden/reset', { ...(method === 'telegram' ? { code } : { accountPassword: account }), ...fresh }),
              'Yangi kod saqlandi — maxfiy papka ochildi',
              onClose,
            ).then(afterWrong);
        }}
      >
        {locked && mode !== 'open' ? (
          <p className="alert alert-error small">Juda ko‘p noto‘g‘ri urinish — maxfiy papka {hhmmOf(state.lockedUntil)} gacha yopiq.</p>
        ) : mode === 'create' ? (
          <>
            <p className="small">
              Maxfiy papka uchun o‘zingiz kod o‘rnating — 4–8 ta raqam. Papkadagi suhbatlar oddiy ro‘yxatda, qidiruvda va bildirishnomalarda ko‘rinmaydi; ularni har safar shu kod bilan ochasiz.
              {state?.pupil
                ? ' Papkaga faqat o‘quvchilarning o‘zaro suhbati qo‘yiladi. Papkangizda kim bilan suhbat borligini (xabarlarni emas) faqat sayt egasi ko‘radi.'
                : ' O‘quvchi qatnashgan suhbat papkaga qo‘yilmaydi.'}
            </p>
            <NewPasswordFields value={fresh} onChange={setFresh} autoFocusFirst />
            <Button type="submit" variant="primary" loading={busy} disabled={!fresh.password || !fresh.confirm}>
              Kod o‘rnatish va ochish
            </Button>
          </>
        ) : mode === 'unlock' ? (
          <>
            <Field label="Maxfiy papka kodi" htmlFor="pf-pw">
              {/* biome-ignore lint/a11y/noAutofocus: the only field of a dialog the person opened on purpose */}
              <input id="pf-pw" className="input" {...PIN} value={pw} onChange={(e) => setPw(digits(e.target.value))} autoFocus />
            </Field>
            <Button type="submit" variant="primary" loading={busy} disabled={!pw}>
              Ochish
            </Button>
            <div className="chat-pw-links">
              <button type="button" onClick={() => setMode('forgot')}>
                Kodni unutdingizmi?
              </button>
            </div>
          </>
        ) : mode === 'forgot' ? (
          <>
            <div className="chat-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={method === 'telegram'} onClick={() => setMethod('telegram')}>
                Telegram kodi
              </button>
              <button type="button" role="tab" aria-selected={method === 'account'} onClick={() => setMethod('account')}>
                Hisob paroli
              </button>
            </div>
            {method === 'telegram' ? (
              <>
                <p className="small">Telegram’ingizga bir martalik 6 xonali kod yuboriladi (5 daqiqa amal qiladi).</p>
                <Button
                  type="button"
                  loading={busy && !codeSent}
                  onClick={() =>
                    void call(
                      () => api.post('/api/chat/hidden/reset/code', {}),
                      'Kod Telegram’ga yuborildi',
                      () => setCodeSent(true),
                    )
                  }
                >
                  {codeSent ? 'Kodni qayta yuborish' : 'Kodni Telegram’ga yuborish'}
                </Button>
                <Field label="Telegram’dan kelgan kod" htmlFor="pf-code">
                  <input
                    id="pf-code"
                    className="input chat-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  />
                </Field>
              </>
            ) : (
              <Field label="Saytga kiradigan hisob parolingiz" htmlFor="pf-account">
                <input id="pf-account" className="input" type="password" autoComplete="current-password" value={account} onChange={(e) => setAccount(e.target.value)} />
              </Field>
            )}
            <NewPasswordFields value={fresh} onChange={setFresh} />
            <Button type="submit" variant="primary" loading={busy} disabled={!fresh.password || !fresh.confirm || (method === 'telegram' ? code.length !== 6 : !account)}>
              Yangi kodni saqlash
            </Button>
            <div className="chat-pw-links">
              <button type="button" onClick={() => setMode('unlock')}>
                Orqaga
              </button>
            </div>
          </>
        ) : mode === 'change' ? (
          <>
            <Field label="Hozirgi kod" htmlFor="pf-current">
              <input id="pf-current" className="input" {...PIN} value={current} onChange={(e) => setCurrent(digits(e.target.value))} />
            </Field>
            <NewPasswordFields value={fresh} onChange={setFresh} />
            <Button type="submit" variant="primary" loading={busy} disabled={!current || !fresh.password || !fresh.confirm}>
              Saqlash
            </Button>
          </>
        ) : (
          <>
            <p className="small">
              Maxfiy papka ochiq{state?.until ? ` (${hhmmOf(state.until)} gacha)` : ''}. Undagi suhbatlar: {state?.count ?? 0} ta. Suhbatni papkaga qo‘yish — suhbat menyusidagi «Maxfiy papkaga
              qo‘yish».
            </p>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <Button type="button" onClick={() => setMode('change')}>
                Kodni o‘zgartirish
              </Button>
              <Button type="button" variant="ghost" loading={busy} onClick={() => void call(() => api.post('/api/chat/hidden/lock', {}), 'Maxfiy papka yopildi', onClose)}>
                Yopish
              </Button>
            </div>
          </>
        )}
        {error && (
          <p className="alert alert-error small" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

export function ReportDialog({ message, onClose }) {
  const [reason, setReason] = useState('');
  const { run, busy } = useRun();
  return (
    <Modal
      title="Xabar ustidan shikoyat"
      onClose={onClose}
      footer={
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            if (await run(() => api.post(`/api/chat/messages/${message.id}/report`, { reason: reason.trim() || undefined }), 'Shikoyat yuborildi — maktab ma’muriyati ko‘rib chiqadi')) onClose();
          }}
        >
          Shikoyat yuborish
        </Button>
      }
    >
      <p className="small">Maktab ma’muriyati va platforma moderatori faqat shu xabarni ko‘radi (butun suhbatni emas).</p>
      <Field label="Sabab (ixtiyoriy)" htmlFor="rep-reason">
        <textarea id="rep-reason" className="input" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Masalan: haqorat, tahdid, spam" />
      </Field>
    </Modal>
  );
}

export function BlockedDialog({ onClose }) {
  const list = useQuery({ queryKey: chatKeys.blocks, queryFn: () => api.get('/api/chat/blocks') });
  const { run } = useRun();
  return (
    <Modal title="Bloklanganlar" onClose={onClose}>
      <ul className="chat-members">
        {(list.data?.items ?? []).map((u) => (
          <li key={u.id}>
            <span className="chat-member">
              <Avatar name={u.fullName} seed={u.id} fileId={u.avatarFileId} size={36} />
              <span>
                <b>{u.fullName}</b>
                <small>{ROLE_NAME[u.role]}</small>
              </span>
            </span>
            <Button size="sm" onClick={() => void run(() => api.del(`/api/chat/blocks/${u.id}`), 'Blokdan chiqarildi')}>
              Blokdan chiqarish
            </Button>
          </li>
        ))}
        {list.data && list.data.items.length === 0 && <li className="muted small">Hech kim bloklanmagan.</li>}
      </ul>
    </Modal>
  );
}

/** «Yangi maxfiy chat» (folder open): a private conversation straight into the folder — grown-ups with grown-ups, pupils with pupils. */
export function HiddenNewDialog({ role, onClose, onOpened }) {
  const pupil = role === 'student';
  const { run } = useRun();
  const start = async (ids) => {
    const r = await run(() => api.post('/api/chat/hidden/new', { userId: ids[0] }), 'Maxfiy chat ochildi');
    if (r?.id) onOpened(r.id);
  };
  return (
    <Modal title="Yangi maxfiy chat" onClose={onClose}>
      <p className="muted small">
        Suhbat oddiy ro‘yxatda ko‘rinmaydi — faqat maxfiy papka ochiq bo‘lganda.{' '}
        {pupil ? 'Faqat o‘quvchilar bilan; kim bilan ekanini (xabarlarni emas) faqat sayt egasi ko‘radi.' : 'O‘quvchi bilan maxfiy chat bo‘lmaydi.'}
      </p>
      <ContactPicker value={[]} onChange={(ids) => void start(ids)} onlyRole={pupil ? 'student' : null} noPupils={!pupil} />
    </Modal>
  );
}
