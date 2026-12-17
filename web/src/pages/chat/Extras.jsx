import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, GraduationCap, HeartHandshake, ImagePlus, Link2, Lock, MessageCircle, School, ShieldAlert, Trash2, Users } from 'lucide-react';
import { Button, Modal, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { Avatar } from './util';

/**
 * «Yangi chat» (chat ULTIMATE §4): one menu — a private chat, a private-folder chat (listed only while the folder is
 * open, so nothing shows that it exists), a group, one's class chats, a chat with a teacher, with a parent. The server
 * decides who may be written to (services/chat.ts); the menu only chooses where to start.
 */
export function NewChatMenu({ role, hiddenOpen, classChats, onPick, onClose }) {
  const items = [
    { key: 'direct', icon: <MessageCircle size={20} />, label: 'Yangi shaxsiy chat', hint: 'Ism, login yoki @username bo‘yicha', pick: { type: 'new', mode: 'direct' } },
    hiddenOpen && {
      key: 'hidden',
      icon: <Lock size={20} />,
      label: 'Yangi maxfiy chat',
      hint: role === 'student' ? 'Faqat o‘quvchilar bilan; to‘g‘ridan-to‘g‘ri maxfiy papkaga tushadi' : 'To‘g‘ridan-to‘g‘ri maxfiy papkaga tushadi',
      pick: { type: 'hidden-new' },
    },
    {
      key: 'group',
      icon: <Users size={20} />,
      label: 'Yangi guruh',
      hint: role === 'student' ? 'Sinfdoshlar bilan; boshqa sinf — ruxsat bilan' : 'Nomi va a’zolari; keyin rasmi, ruxsatlari, havolasi',
      pick: { type: 'new', mode: 'group' },
    },
    ...(classChats.length
      ? classChats.map((c) => ({ key: c.id, icon: <School size={20} />, label: 'Sinf guruhi', hint: c.title, pick: { type: 'open', id: c.id } }))
      : [
          {
            key: 'class',
            icon: <School size={20} />,
            label: 'Sinf guruhi',
            hint: role === 'student' ? 'Sinfingiz chati yo‘q (1-sinf yoki sinf biriktirilmagan)' : 'Sinf chatlari sinf o‘quvchilari va o‘qituvchilari uchun',
            disabled: true,
          },
        ]),
    {
      key: 'teacher',
      icon: <GraduationCap size={20} />,
      label: 'O‘qituvchi bilan suhbat',
      hint: role === 'parent' ? 'Farzandingizning o‘qituvchilari' : 'Sizga ochiq o‘qituvchilar',
      pick: { type: 'new', mode: 'direct', onlyRole: 'teacher' },
    },
    role !== 'parent' && {
      key: 'parent',
      icon: <HeartHandshake size={20} />,
      label: 'Ota-ona bilan aloqa',
      hint: role === 'student' ? 'Ota-onangiz' : 'O‘quvchilar ota-onalari',
      pick: { type: 'new', mode: 'direct', onlyRole: 'parent' },
    },
  ].filter(Boolean);
  return (
    <Modal title="Yangi chat" onClose={onClose}>
      <ul className="chat-new-menu">
        {items.map((i) => (
          <li key={i.key}>
            <button type="button" className="chat-new-item" disabled={i.disabled} onClick={() => onPick(i.pick)}>
              <span className="chat-new-ico">{i.icon}</span>
              <span>
                <b>{i.label}</b>
                <small>{i.hint}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function useAct() {
  const toast = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const act = async (fn, ok) => {
    setBusy(true);
    try {
      const r = await fn();
      if (ok) toast(ok);
      void qc.invalidateQueries({ queryKey: ['chat'] });
      return r ?? {};
    } catch (e) {
      toast(errorText(e), 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { act, busy };
}

/** A group's photo, its own rules and invite links — for its owner and administrators (the server checks it too). */
export function GroupExtras({ conv, manage }) {
  if (!manage) return conv.settings?.onlyAdmins ? <p className="muted small">Bu guruhda faqat egasi va administratorlar yozadi.</p> : null;
  return (
    <div className="chat-group-extras">
      <GroupPhoto conv={conv} />
      <GroupRules conv={conv} />
      <InviteLinks conv={conv} />
    </div>
  );
}

function GroupPhoto({ conv }) {
  const [photo, setPhoto] = useState(conv.photoFileId ?? null);
  const input = useRef(null);
  const { act, busy } = useAct();
  const upload = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const r = await act(() => api.upload(`/api/chat/conversations/${conv.id}/photo`, fd), 'Guruh rasmi yangilandi');
    if (r) setPhoto(r.photoFileId ?? null);
  };
  const remove = async () => {
    const r = await act(() => api.del(`/api/chat/conversations/${conv.id}/photo`), 'Rasm olib tashlandi');
    if (r) setPhoto(null);
  };
  return (
    <div className="chat-group-photo">
      <Avatar name={conv.title} seed={conv.id} fileId={photo} size={52} />
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        aria-label="Guruh rasmi fayli"
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Button size="sm" icon={<ImagePlus size={16} />} loading={busy} onClick={() => input.current?.click()}>
        {photo ? 'Rasmni almashtirish' : 'Guruh rasmi'}
      </Button>
      {photo && (
        <Button size="sm" variant="ghost" icon={<Trash2 size={16} />} disabled={busy} onClick={remove}>
          Olib tashlash
        </Button>
      )}
    </div>
  );
}

function GroupRules({ conv }) {
  const [rules, setRules] = useState({ onlyAdmins: Boolean(conv.settings?.onlyAdmins), membersAdd: Boolean(conv.settings?.membersAdd) });
  const { act, busy } = useAct();
  const set = async (key, value) => {
    const r = await act(() => api.patch(`/api/chat/conversations/${conv.id}`, { [key]: value }), 'Guruh ruxsati saqlandi');
    if (r) setRules((x) => ({ ...x, [key]: value }));
  };
  return (
    <fieldset className="chat-rules" disabled={busy}>
      <legend className="small">
        <b>Guruh ruxsatlari</b>
      </legend>
      <label className="chat-switch">
        <input type="checkbox" checked={rules.onlyAdmins} onChange={(e) => void set('onlyAdmins', e.target.checked)} />
        <span>Faqat egasi va administratorlar yozadi (e’lonlar)</span>
      </label>
      <label className="chat-switch">
        <input type="checkbox" checked={rules.membersAdd} onChange={(e) => void set('membersAdd', e.target.checked)} />
        <span>A’zolar ham odam qo‘sha oladi</span>
      </label>
      {conv.settings?.approved && <p className="muted small">Maktab ma’muriyati ruxsati bilan ochilgan guruh.</p>}
    </fieldset>
  );
}

const INVITE_DAYS = [1, 7, 30];

function InviteLinks({ conv }) {
  const [days, setDays] = useState(7);
  const [made, setMade] = useState(null);
  const toast = useToast();
  const { act, busy } = useAct();
  const q = useQuery({ queryKey: ['chat', 'invites', conv.id], queryFn: () => api.get(`/api/chat/conversations/${conv.id}/invites`) });
  const link = (token) => `${window.location.origin}/app/chat?join=${token}`;
  const make = async () => {
    const r = await act(() => api.post(`/api/chat/conversations/${conv.id}/invites`, { days }), 'Havola yaratildi');
    if (r?.token) setMade(r);
  };
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Havola nusxalandi');
    } catch {
      toast('Nusxa olib bo‘lmadi — havolani belgilab, o‘zingiz nusxalang', 'error');
    }
  };
  const active = (q.data?.items ?? []).filter((i) => i.active);
  return (
    <div className="chat-invites">
      <b className="small">Taklif havolalari</b>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Havola muddati">
          {INVITE_DAYS.map((d) => (
            <option key={d} value={d}>
              {d} kun
            </option>
          ))}
        </select>
        <Button size="sm" icon={<Link2 size={16} />} loading={busy} onClick={make}>
          Havola yaratish
        </Button>
      </div>
      {made && (
        <div className="chat-invite-new" role="status">
          <input className="input" readOnly value={link(made.token)} onFocus={(e) => e.target.select()} aria-label="Yangi taklif havolasi" />
          <Button size="sm" icon={<Copy size={16} />} onClick={() => void copy(link(made.token))}>
            Nusxa
          </Button>
          <small className="muted">Havola faqat hozir ko‘rsatiladi. Ochgan kishi maktab chat qoidalari bo‘yicha qo‘shiladi.</small>
        </div>
      )}
      {active.length > 0 && (
        <ul className="chat-invite-list">
          {active.map((i) => (
            <li key={i.id} className="small">
              <span>
                {i.madeBy} · {new Date(i.expiresAt).toLocaleDateString('uz-UZ')} gacha · {i.uses} marta
              </span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => api.del(`/api/chat/conversations/${conv.id}/invites/${i.id}`), 'Havola bekor qilindi')}>
                Bekor qilish
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Opening `/app/chat?join=…`: what the link leads to, then joining — the server applies every chat rule. */
export function JoinDialog({ token, onClose, onJoined }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const q = useQuery({ queryKey: ['chat', 'invite', token], queryFn: () => api.get(`/api/chat/invites/${encodeURIComponent(token)}`), retry: false });
  const d = q.data;
  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/api/chat/invites/${encodeURIComponent(token)}/join`, {});
      toast(r.joined ? 'Guruhga qo‘shildingiz' : 'Siz bu guruhdasiz');
      void qc.invalidateQueries({ queryKey: ['chat'] });
      onJoined(r.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Guruhga taklif"
      onClose={onClose}
      footer={
        d ? (
          d.joined ? (
            <Button variant="primary" onClick={() => onJoined(d.conversationId)}>
              Guruhni ochish
            </Button>
          ) : (
            <Button variant="primary" loading={busy} onClick={join}>
              Qo‘shilish
            </Button>
          )
        ) : null
      }
    >
      {q.isLoading ? (
        <p className="muted">Yuklanmoqda…</p>
      ) : q.isError ? (
        <p className="alert alert-error small">{errorText(q.error)}</p>
      ) : (
        <div className="chat-join">
          <Avatar name={d.title} seed={d.title} size={64} />
          <h3>{d.title}</h3>
          <p className="muted small">
            {d.membersCount} a’zo{d.joined ? ' · siz shu guruhdasiz' : ''}
          </p>
          {d.about && <p className="small">{d.about}</p>}
          {error && (
            <p className="alert alert-error small" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

const stopTracks = (ref) => {
  for (const t of ref.current?.getTracks() ?? []) t.stop();
  ref.current = null;
};

/**
 * After the 3rd wrong folder password on this device (chat-security.ts; TECHNICAL_DECISIONS D-15): an open question —
 * never a hidden photo. «Ruxsat beraman» opens the front camera with its picture on the screen and a 3-2-1 count, takes
 * one photo and sends it to the platform owner's security center; «Yo‘q» sends nothing and changes nothing else.
 */
export function SecurityPhotoPrompt({ onDone }) {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const done = useRef(onDone);
  done.current = onDone;
  const video = useRef(null);
  const stream = useRef(null);
  const [stage, setStage] = useState('ask');
  const [count, setCount] = useState(3);
  useEffect(() => () => stopTracks(stream), []);
  const decline = async () => {
    try {
      await api.post('/api/chat/hidden/security-photo/decline', {});
    } catch {
      // nothing else depends on the answer
    }
    onDone();
  };
  const allow = async () => {
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      setStage('camera');
    } catch {
      toast('Kamera ochilmadi — surat yuborilmadi. Boshqa himoya choralari ishlayveradi.', 'error');
      onDone();
    }
  };
  useEffect(() => {
    if (stage !== 'camera') return undefined;
    const v = video.current;
    if (v && stream.current) v.srcObject = stream.current;
    const snap = async () => {
      setStage('sending');
      const canvas = document.createElement('canvas');
      canvas.width = v?.videoWidth || 640;
      canvas.height = v?.videoHeight || 480;
      if (v) canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height);
      stopTracks(stream);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      try {
        if (!blob) throw new Error('Surat olinmadi');
        const fd = new FormData();
        fd.append('file', blob, 'xavfsizlik.jpg');
        await api.upload('/api/chat/hidden/security-photo', fd);
        toastRef.current('Surat platformaning xavfsizlik markaziga yuborildi');
      } catch (e) {
        toastRef.current(errorText(e), 'error');
      }
      done.current();
    };
    let n = 3;
    setCount(n);
    const timer = setInterval(() => {
      n -= 1;
      if (n > 0) {
        setCount(n);
        return;
      }
      clearInterval(timer);
      void snap();
    }, 1000);
    return () => clearInterval(timer);
  }, [stage]);
  if (stage === 'ask') {
    return (
      <div className="chat-security-ask">
        <ShieldAlert size={30} aria-hidden />
        <h3>Parol bir necha marta noto‘g‘ri kiritildi</h3>
        <p className="small">
          Xavfsizlik uchun old kamera orqali <b>bitta surat</b> olib, platforma egasining xavfsizlik markaziga yuborishga ruxsat berasizmi? Kamera ekranda ko‘rinib turadi, surat 3 soniyadan keyin
          olinadi va 30 kundan keyin o‘chiriladi. «Yo‘q» desangiz ham boshqa himoya choralari ishlayveradi.
        </p>
        <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
          <Button variant="primary" onClick={allow}>
            Ruxsat beraman
          </Button>
          <Button onClick={decline}>Yo‘q</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="chat-security-cam">
      <div className="chat-security-frame">
        <video ref={video} autoPlay playsInline muted aria-label="Old kamera ko‘rinishi" />
        <span className="chat-security-count" aria-live="assertive">
          {stage === 'camera' ? count : '…'}
        </span>
      </div>
      <p className="small muted">{stage === 'camera' ? `Kameraga qarang — surat ${count} soniyadan keyin olinadi.` : 'Yuborilmoqda…'}</p>
    </div>
  );
}
