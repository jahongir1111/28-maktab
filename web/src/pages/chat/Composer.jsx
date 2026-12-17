import { Emoji } from '../../lib/emoji';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Circle, FileText, Image as ImageIcon, Mic, Paperclip, Pencil, Reply, SendHorizontal, Smile, Square, Trash2, Video, X } from 'lucide-react';
import { Modal, errorText } from '../../components/ui';
import { api, uploadWithProgress } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { chatKeys, EMOJI, fmtDuration, KIND_LABEL, recorderType } from './util';

const ACCEPT = {
  image: 'image/jpeg,image/png,image/webp,image/gif',
  file: '.pdf,.docx,.pptx,.xlsx,application/pdf',
  video: 'video/mp4,video/webm',
};
const VOICE_MAX_SEC = 300;
const NOTE_MAX_SEC = 60;

/** Records sound (voice) or the front camera (round video) with the browser's MediaRecorder. */
function useRecorder(kind, maxSec, onDone) {
  const [state, setState] = useState({ on: false, sec: 0, stream: null, error: null });
  const ref = useRef(null);
  const stop = (send) => {
    const r = ref.current;
    if (!r) return;
    r.send = send;
    if (r.rec.state !== 'inactive') r.rec.stop();
  };
  const start = async () => {
    try {
      const type = recorderType(kind === 'video_note');
      if (type === null) throw new Error('Bu brauzer yozib olishni qo‘llamaydi');
      const stream = await navigator.mediaDevices.getUserMedia(kind === 'video_note' ? { audio: true, video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } } } : { audio: true });
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks = [];
      const began = Date.now();
      const tick = setInterval(() => {
        const sec = (Date.now() - began) / 1000;
        setState((s) => ({ ...s, sec }));
        if (sec >= maxSec) stop(true);
      }, 250);
      ref.current = { rec, stream, tick, began, send: false };
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        clearInterval(tick);
        for (const t of stream.getTracks()) t.stop();
        const sec = (Date.now() - began) / 1000;
        const { send } = ref.current ?? {};
        ref.current = null;
        setState({ on: false, sec: 0, stream: null, error: null });
        if (send && chunks.length && sec >= 0.6) onDone(new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' }), sec);
      };
      rec.start(500);
      setState({ on: true, sec: 0, stream, error: null });
    } catch (e) {
      setState({ on: false, sec: 0, stream: null, error: e?.name === 'NotAllowedError' ? 'Mikrofon yoki kameraga ruxsat berilmadi' : e?.message || 'Yozib olib bo‘lmadi' });
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: on leaving the page only — stop and discard a recording
  useEffect(() => () => ref.current && stop(false), []);
  return { ...state, start, stop };
}

export function Composer({ conv, replyTo, onCancelReply, editing, onCancelEdit }) {
  const [text, setText] = useState('');
  const [emoji, setEmoji] = useState(false);
  const [attach, setAttach] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const input = useRef(null);
  const fileInput = useRef(null);
  const lastTyping = useRef(0);
  const qc = useQueryClient();
  const toast = useToast();

  useEffect(() => {
    if (editing) {
      setText(editing.text ?? '');
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [editing]);
  useEffect(() => {
    if (replyTo) input.current?.focus();
  }, [replyTo]);
  // Grow with the text (up to a limit).
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again whenever the text changes
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: chatKeys.conversation(conv.id) });
    void qc.invalidateQueries({ queryKey: chatKeys.list });
  };

  const sendMedia = async (blob, kind, { name, durationSec, caption } = {}) => {
    const form = new FormData();
    form.append('kind', kind);
    if (caption) form.append('caption', caption);
    if (replyTo) form.append('replyToId', replyTo.id);
    if (durationSec) form.append('durationSec', String(Math.round(durationSec)));
    form.append('file', blob, name ?? `${kind}.${(blob.type.split('/')[1] ?? 'bin').split(';')[0]}`);
    setBusy(true);
    setProgress(0);
    try {
      await uploadWithProgress(`/api/chat/conversations/${conv.id}/media`, form, { onProgress: (p) => setProgress(p) });
      onCancelReply?.();
      refresh();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const voice = useRecorder('voice', VOICE_MAX_SEC, (blob, sec) => void sendMedia(blob, 'voice', { durationSec: sec }));

  const pick = (kind) => {
    setAttach(false);
    const el = fileInput.current;
    if (!el) return;
    el.dataset.kind = kind;
    el.accept = ACCEPT[kind];
    el.value = '';
    el.click();
  };
  const onPicked = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const kind = e.target.dataset.kind || 'file';
    const caption = text.trim();
    void sendMedia(f, kind, { name: f.name, caption }).then(() => setText(''));
  };

  // Messages go out one after another in the order they were sent, and the box empties at once (as in Telegram): the
  // next message can be typed and sent while one is on its way, and a message that fails comes back to an empty box.
  const outbox = useRef(Promise.resolve());
  const submit = async () => {
    const body = text.trim();
    if (!body || busy) return;
    if (!editing) {
      const replyToId = replyTo?.id ?? null;
      setText('');
      onCancelReply?.();
      input.current?.focus();
      const sent = outbox.current.then(() => api.post(`/api/chat/conversations/${conv.id}/messages`, { text: body, replyToId }));
      outbox.current = sent.catch(() => undefined);
      try {
        await sent;
        refresh();
      } catch (e) {
        setText((now) => (now.trim() ? now : body));
        toast(errorText(e), 'error');
      }
      return;
    }
    setBusy(true);
    try {
      await api.patch(`/api/chat/messages/${editing.id}`, { text: body });
      onCancelEdit?.();
      setText('');
      refresh();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };

  const onType = (v) => {
    setText(v);
    const now = Date.now();
    if (v && now - lastTyping.current > 3000) {
      lastTyping.current = now;
      void api.post(`/api/chat/conversations/${conv.id}/typing`, {}).catch(() => undefined);
    }
  };

  if (!conv.canWrite) return <div className="chat-cant-write">{conv.cantWriteReason ?? 'Bu suhbatga yozib bo‘lmaydi'}</div>;

  return (
    <div className="chat-composer-wrap">
      {(replyTo || editing) && (
        <div className="chat-reply-bar">
          {editing ? <Pencil size={16} aria-hidden /> : <Reply size={16} aria-hidden />}
          <div className="chat-reply-text">
            <b>{editing ? 'Tahrirlash' : (replyTo.sender?.fullName ?? (replyTo.mine ? 'Siz' : 'Javob'))}</b>
            <span>{(editing ?? replyTo).text || KIND_LABEL[(editing ?? replyTo).kind] || ''}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm"
            onClick={() => {
              if (editing) {
                onCancelEdit?.();
                setText('');
              } else onCancelReply?.();
            }}
            aria-label="Bekor qilish"
          >
            <X size={16} />
          </button>
        </div>
      )}
      {progress !== null && (
        <div className="chat-upload" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Yuklanmoqda">
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      {voice.on ? (
        <div className="chat-recording" role="status">
          <span className="chat-rec-dot" aria-hidden />
          <span>Ovoz yozilmoqda · {fmtDuration(voice.sec)}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => voice.stop(false)}>
            <Trash2 size={16} /> Bekor qilish
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => voice.stop(true)}>
            <SendHorizontal size={16} /> Yuborish
          </button>
        </div>
      ) : (
        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="chat-tool">
            <button type="button" className="btn btn-ghost btn-icon" onClick={() => setAttach((v) => !v)} aria-label="Fayl biriktirish" aria-expanded={attach} disabled={busy || Boolean(editing)}>
              <Paperclip size={20} />
            </button>
            {attach && (
              <div className="chat-pop chat-attach" role="menu">
                <button type="button" role="menuitem" onClick={() => pick('image')}>
                  <ImageIcon size={18} /> Rasm yoki GIF
                </button>
                <button type="button" role="menuitem" onClick={() => pick('video')}>
                  <Video size={18} /> Video
                </button>
                <button type="button" role="menuitem" onClick={() => pick('file')}>
                  <FileText size={18} /> Fayl (PDF, Word, Excel, PowerPoint)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttach(false);
                    setNoteOpen(true);
                  }}
                >
                  <Circle size={18} /> Dumaloq video
                </button>
              </div>
            )}
          </div>
          <textarea
            ref={input}
            rows={1}
            value={text}
            maxLength={2000}
            placeholder={editing ? 'Xabarni tahrirlang…' : 'Xabar yozing…'}
            aria-label="Xabar"
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
              if (e.key === 'Escape') {
                onCancelReply?.();
                if (editing) {
                  onCancelEdit?.();
                  setText('');
                }
              }
            }}
          />
          <div className="chat-tool">
            <button type="button" className="btn btn-ghost btn-icon" onClick={() => setEmoji((v) => !v)} aria-label="Emoji" aria-expanded={emoji}>
              <Smile size={20} />
            </button>
            {emoji && (
              <div className="chat-pop chat-emoji" role="dialog" aria-label="Emoji tanlash">
                {EMOJI.map((e) => (
                  <button
                    key=<Emoji char={e} size={26} />
                    type="button"
                    onClick={() => {
                      setText((t) => t + e);
                      input.current?.focus();
                    }}
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}
          </div>
          {text.trim() ? (
            <button key="send" type="submit" className="btn btn-primary btn-icon chat-send" disabled={busy} aria-label={editing ? 'Saqlash' : 'Yuborish'}>
              <SendHorizontal size={20} />
            </button>
          ) : (
            <button key="voice" type="button" className="btn btn-primary btn-icon chat-send" disabled={busy || Boolean(editing)} onClick={voice.start} aria-label="Ovozli xabar yozish">
              <Mic size={20} />
            </button>
          )}
          <input ref={fileInput} type="file" hidden onChange={onPicked} aria-hidden tabIndex={-1} />
        </form>
      )}
      {voice.error && <p className="chat-rec-error">{voice.error}</p>}
      {noteOpen && <RoundVideo onClose={() => setNoteOpen(false)} onSend={(blob, sec) => void sendMedia(blob, 'video_note', { durationSec: sec })} />}
    </div>
  );
}

/** A round video (front camera, up to a minute) — previewed in a circle, as in Telegram. */
function RoundVideo({ onClose, onSend }) {
  const video = useRef(null);
  const rec = useRecorder('video_note', NOTE_MAX_SEC, (blob, sec) => {
    onSend(blob, sec);
    onClose();
  });
  useEffect(() => {
    if (video.current && rec.stream) {
      video.current.srcObject = rec.stream;
      void video.current.play().catch(() => undefined);
    }
  }, [rec.stream]);
  return (
    <Modal
      title="Dumaloq video"
      onClose={() => {
        rec.stop(false);
        onClose();
      }}
      footer={
        rec.on ? (
          <>
            <button type="button" className="btn" onClick={() => rec.stop(false)}>
              Bekor qilish
            </button>
            <button type="button" className="btn btn-primary" onClick={() => rec.stop(true)}>
              <Square size={16} /> To‘xtatish va yuborish
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={rec.start}>
            <Circle size={16} /> Yozishni boshlash
          </button>
        )
      }
    >
      <div className="chat-note-stage">
        <div className="chat-note-circle">{rec.on ? <video ref={video} muted playsInline /> : <span>Kamera</span>}</div>
        <p className="muted small">{rec.on ? `Yozilmoqda · ${fmtDuration(rec.sec)} / ${fmtDuration(NOTE_MAX_SEC)}` : 'Old kamera va mikrofon ishlatiladi. Eng ko‘pi 1 daqiqa.'}</p>
        {rec.error && <p className="chat-rec-error">{rec.error}</p>}
      </div>
    </Modal>
  );
}
