import { useEffect, useState } from 'react';

/**
 * One emoji look on every device (APPLE iOS EMOJI DESIGN; TECHNICAL_DECISIONS D-20). Apple's own emoji pictures are not
 * copied (licence): Apple devices show their own Apple Color Emoji; everywhere else (Android, Windows, Linux) the emoji
 * are drawn with Microsoft Fluent Emoji 3D (MIT, web/public/emoji, 64 px) — the closest licensed look, the same on all
 * of them. Text stays text: a picture's alt is the emoji itself, so copying, search and screen readers keep working.
 */
export const NATIVE_APPLE = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Macintosh|Mac OS X/.test(navigator.userAgent);

let files = null;
let loading = null;
function loadManifest() {
  if (NATIVE_APPLE) return Promise.resolve(null);
  if (!loading) {
    loading = fetch('/emoji/index.json', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((m) => {
        files = m;
        return m;
      });
  }
  return loading;
}

/** Re-renders once the emoji list is in (a moment after the first page load; cached afterwards). */
export function useEmojiReady() {
  const [ready, setReady] = useState(NATIVE_APPLE || files !== null);
  useEffect(() => {
    if (ready) return undefined;
    let alive = true;
    void loadManifest().then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [ready]);
  return ready;
}

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const PICTO = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const PRESENTATION = /\p{Emoji_Presentation}/u;
const graphemes = (text) => (segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : Array.from(text));
/** An emoji, not a text symbol: «©» or «↔» alone stay text; with U+FE0F, in a sequence, or emoji by default — emoji. */
const isEmoji = (g) => PICTO.test(g) && (g.includes('\uFE0F') || Array.from(g).length > 1 || PRESENTATION.test(g));
const keyOf = (g) =>
  Array.from(g)
    .map((c) => c.codePointAt(0).toString(16))
    .filter((h) => h !== 'fe0f')
    .join('-');
const fileOf = (g) => (files && !NATIVE_APPLE && isEmoji(g) ? (files[keyOf(g)] ?? null) : null);

/** One emoji (reactions, the picker): a Fluent 3D picture off Apple devices, the device's own emoji on them. */
export function Emoji({ char, size = 22 }) {
  useEmojiReady();
  const file = fileOf(char);
  if (!file) {
    return (
      <span className="emoji-native" style={{ fontSize: size }}>
        {char}
      </span>
    );
  }
  return <img className="emoji emoji-fixed" src={`/emoji/${file}.webp`} alt={char} style={{ width: size, height: size }} draggable={false} loading="lazy" decoding="async" />;
}

/** Text with its emoji drawn the same way everywhere; everything else stays plain text. */
export function EmojiText({ text }) {
  useEmojiReady();
  if (!text || NATIVE_APPLE || !files || !PICTO.test(text)) return text ?? null;
  const out = [];
  let plain = '';
  let n = 0;
  for (const g of graphemes(text)) {
    const file = fileOf(g);
    if (!file) {
      plain += g;
      continue;
    }
    if (plain) out.push(plain);
    plain = '';
    n += 1;
    out.push(<img key={n} className="emoji" src={`/emoji/${file}.webp`} alt={g} draggable={false} loading="lazy" decoding="async" />);
  }
  if (plain) out.push(plain);
  return out;
}

/** A message of 1–3 emoji and nothing else is shown big, as Telegram does: how many (0 — not such a message). */
export function emojiOnly(text) {
  if (!text || text.length > 40 || !PICTO.test(text)) return 0;
  const gs = graphemes(text.trim()).filter((g) => g.trim());
  return gs.length > 0 && gs.length <= 3 && gs.every(isEmoji) ? gs.length : 0;
}
