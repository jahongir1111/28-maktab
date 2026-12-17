import { EmojiText, emojiOnly } from '../../lib/emoji';
import { fileUrl } from '../../lib/api';
import { initials } from '../../lib/format';

/** One query key family for the chat (live.js refreshes ['chat', …] on every chat event). */
export const chatKeys = {
  list: ['chat', 'list'],
  unread: ['chat', 'unread'],
  conversation: (id) => ['chat', 'conversation', id],
  members: (id) => ['chat', 'members', id],
  contacts: (q) => ['chat', 'contacts', q],
  profile: ['chat', 'profile'],
  user: (id) => ['chat', 'user', id],
  hidden: ['chat', 'hidden'],
  search: (q, c) => ['chat', 'search', q, c ?? 'all'],
  blocks: ['chat', 'blocks'],
};

export const KIND_LABEL = { image: 'Rasm', file: 'Fayl', voice: 'Ovozli xabar', video: 'Video', video_note: 'Dumaloq video' };
export const ROLE_NAME = { admin: 'Ma’muriyat', teacher: 'O‘qituvchi', student: 'O‘quvchi', parent: 'Ota-ona' };

const pad = (n) => String(n).padStart(2, '0');
export const hhmm = (iso) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const WEEKDAY = ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'];
const MONTH = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** List time: today «14:05», this week «Sesh», older «12.11.26». */
export function listTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return hhmm(iso);
  if (days < 7) return WEEKDAY[d.getDay()];
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
}

/** A day separator in a conversation: «Bugun», «Kecha», «12-noyabr». */
export function dayLabel(iso) {
  const d = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  if (days === 0) return 'Bugun';
  if (days === 1) return 'Kecha';
  const year = d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()}-${MONTH[d.getMonth()]}${year}`;
}

/** «onlayn» / «hozirgina edi» / «oxirgi marta 14:05 da» / «oxirgi marta kecha» / «oxirgi marta 12-noyabr». */
export function seenText(person) {
  if (!person) return '';
  if (person.online) return 'onlayn';
  if (!person.lastSeenAt) return 'yaqinda bo‘lgan';
  const at = new Date(person.lastSeenAt);
  const mins = (Date.now() - at.getTime()) / 60_000;
  if (mins < 2) return 'hozirgina edi';
  const days = Math.round((startOfDay(new Date()) - startOfDay(at)) / 86_400_000);
  if (days === 0) return `oxirgi marta ${hhmm(at)} da`;
  if (days === 1) return `oxirgi marta kecha ${hhmm(at)} da`;
  return `oxirgi marta ${dayLabel(at)}`;
}

export const fmtDuration = (sec) => {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
};

const PALETTE = ['#2f80ed', '#16a085', '#e67e22', '#9b51e0', '#eb5757', '#219653', '#f2994a', '#56ccf2'];
export function avatarColor(seed = '') {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** A round picture: the person's photo, else coloured initials (groups: the first letters of the name). */
export function Avatar({ name = '', fileId = null, seed, size = 44, online = false, className = '' }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38), background: fileId ? undefined : avatarColor(seed ?? name) };
  return (
    <span className={`chat-avatar ${className}`.trim()} style={style} aria-hidden>
      {fileId ? <img src={fileUrl(fileId)} alt="" loading="lazy" /> : <span>{initials(name) || '?'}</span>}
      {online && <i className="chat-online-dot" />}
    </span>
  );
}

/** Text with web links made clickable (opened in a new tab, without passing this page along). */
export function Linkified({ text }) {
  if (!text) return null;
  const parts = text.split(/(https?:\/\/[^\s<>"']+)/g);
  // 1–3 emoji and nothing else: shown big, as Telegram does.
  const only = emojiOnly(text);
  const nodes = parts.map((p, i) =>
    /^https?:\/\//.test(p) ? (
      <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow">
        {p}
      </a>
    ) : (
      <span key={i}>
        <EmojiText text={p} />
      </span>
    ),
  );
  return only ? <span className={`chat-jumbo chat-jumbo-${only}`}>{nodes}</span> : nodes;
}

/** The best recording format this browser offers (Chrome/Firefox: WebM/Opus; Safari: MP4/AAC). */
/**
 * The recording format: MP4 (AAC / H.264) first wherever the browser can write it — iPhones and Macs play it, and
 * every other browser too; otherwise WebM/Ogg (Chrome, Firefox and Android write these; an iPhone may not play them —
 * the message then offers the file to download).
 */
export function recorderType(video) {
  const list = video
    ? ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'];
  if (typeof MediaRecorder === 'undefined') return null;
  return list.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
}

/** 30 common emoji for the composer (no outside library, no tracking). */
export const EMOJI = ['😀', '😂', '🥰', '😍', '😎', '🤔', '😢', '😡', '👍', '👎', '👏', '🙏', '💪', '🔥', '❤️', '💯', '🎉', '✅', '❌', '⭐', '📚', '✏️', '🏫', '⏰', '📌', '👋', '🤝', '😴', '🥳', '🙂'];
