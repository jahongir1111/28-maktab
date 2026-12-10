/**
 * Ziyo's voice reader — plays an AI answer with the browser's Web Speech API (speechSynthesis). One answer speaks at a
 * time: starting another stops the first; leaving the page stops it too. Each sentence is its own utterance, so the
 * sentence being read is known (and highlighted on screen with the CSS Custom Highlight API where the browser has it)
 * and long answers do not hit the engines' ~15-second limit. Nothing is faked: a device without a voice for the
 * answer's language says so, and an engine error is reported, not hidden.
 */
import { bestVoice, SPEECH_LANGS, speechSegments, squash, voicesFor } from './speech-text';

const KEY = 'm28.voice.v1';
export const DEFAULT_VOICE_SETTINGS = { rate: 1, volume: 1, lang: 'auto', readCode: false, voices: {} };
const HIGHLIGHT = 'm28-speech';

export class SpeechError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';

/** The reader's own settings, kept in this browser (a missing or broken value → the defaults). */
export function readVoiceSettings() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!v || typeof v !== 'object') return { ...DEFAULT_VOICE_SETTINGS };
    const num = (x, lo, hi, d) => (Number.isFinite(Number(x)) ? Math.min(hi, Math.max(lo, Number(x))) : d);
    return {
      rate: num(v.rate, 0.5, 2, 1),
      volume: num(v.volume, 0, 1, 1),
      lang: v.lang === 'auto' || SPEECH_LANGS[v.lang] ? v.lang : 'auto',
      readCode: v.readCode === true,
      voices: v.voices && typeof v.voices === 'object' ? v.voices : {},
    };
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export function saveVoiceSettings(next) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode / storage off: the settings apply to this visit only.
  }
}

// ---- state shared by every speaker button (useSyncExternalStore) ----

let snapshot = { id: null, status: 'idle', index: -1 };
const listeners = new Set();
const emit = (next) => {
  snapshot = { ...snapshot, ...next };
  for (const l of listeners) l();
};
export const subscribeSpeech = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const speechSnapshot = () => snapshot;

let token = 0;
let session = null; // { token, utterances, watch } — utterances are kept so the engine's events still arrive (Chrome)

/** The voices this device has; Chrome fills the list a moment after the page opens. */
export function loadVoices(timeoutMs = 1500) {
  if (!speechSupported()) return Promise.resolve([]);
  const synth = window.speechSynthesis;
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      synth.removeEventListener?.('voiceschanged', done);
      clearTimeout(timer);
      resolve(synth.getVoices());
    };
    const timer = setTimeout(done, timeoutMs);
    synth.addEventListener?.('voiceschanged', done);
  });
}

const ENGINE_ERRORS = {
  network: 'Internet bilan bog‘liq xato: ovoz yuklanmadi. Qayta urinib ko‘ring.',
  'synthesis-unavailable': 'Qurilmada ovoz xizmati ishlamayapti.',
  'synthesis-failed': 'Ovoz xizmati matnni o‘qiy olmadi. Qayta urinib ko‘ring.',
  'language-unavailable': 'Bu til uchun ovoz yo‘q.',
  'voice-unavailable': 'Tanlangan ovoz endi mavjud emas — «Ovoz sozlamalari»dan boshqasini tanlang.',
  'audio-busy': 'Qurilma ovozi band (boshqa ilova ishlatyapti).',
  'audio-hardware': 'Qurilmada ovoz chiqmayapti.',
  'not-allowed': 'Brauzer ovozni to‘xtatib qo‘ydi. Sahifani bir marta bosib, qayta urinib ko‘ring.',
  'text-too-long': 'Matn juda uzun.',
};

/** Words a reader sees when nothing can be read in that language here. */
export function noVoiceText(lang) {
  const what = { 'uz-Latn': 'o‘zbekcha', 'uz-Cyrl': 'o‘zbekcha', ru: 'ruscha', en: 'inglizcha' }[lang] ?? 'bu tildagi';
  const uz = lang === 'uz-Latn' || lang === 'uz-Cyrl';
  return `Bu qurilmada ${what} ovoz topilmadi. «Ovoz sozlamalari»dan mavjud ovozlardan birini tanlang${
    uz ? ' yoki kompyuterda Microsoft Edge brauzerida oching — unda o‘zbekcha tabiiy ovozlar (Madina, Sardor) bor' : ''
  }.`;
}

function clearHighlight() {
  try {
    globalThis.CSS?.highlights?.delete(HIGHLIGHT);
  } catch {
    // no Custom Highlight API: nothing was highlighted
  }
}

/**
 * Where each sentence is on screen, inside the element marked `data-speech-id`: the text is compared without spaces
 * (a line break or a table cell joins words), searching forward from the previous sentence. A sentence that is not
 * found (or a browser without the Highlight API) is simply read without a highlight.
 */
function locate(id, segments) {
  if (typeof document === 'undefined' || !globalThis.CSS?.highlights || typeof globalThis.Highlight !== 'function') return [];
  const root = document.querySelector(`[data-speech-id="${CSS.escape(id)}"]`);
  if (!root) return [];
  const chars = []; // [node, offset] for every non-space character
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('[data-speech-skip]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let text = '';
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const v = n.nodeValue ?? '';
    for (let i = 0; i < v.length; i++) {
      if (/\s/.test(v[i])) continue;
      chars.push([n, i]);
      text += v[i];
    }
  }
  let from = 0;
  return segments.map((s) => {
    const key = s.key ?? squash(s.show);
    if (!key) return null;
    const at = text.indexOf(key, from);
    if (at < 0) return null;
    from = at + key.length;
    const [sn, so] = chars[at];
    const [en, eo] = chars[at + key.length - 1];
    const r = document.createRange();
    r.setStart(sn, so);
    r.setEnd(en, eo + 1);
    return r;
  });
}

function finish(my) {
  if (my !== token) return;
  token++;
  if (session?.watch) clearInterval(session.watch);
  session = null;
  clearHighlight();
  emit({ id: null, status: 'idle', index: -1 });
}

/** Stops whatever is being read (nothing — nothing happens). */
export function stopSpeech() {
  token++;
  if (session?.watch) clearInterval(session.watch);
  session = null;
  if (speechSupported()) window.speechSynthesis.cancel();
  clearHighlight();
  if (snapshot.id !== null || snapshot.status !== 'idle') emit({ id: null, status: 'idle', index: -1 });
}

/**
 * Reads `markdown` aloud as answer `id` (the element with `data-speech-id={id}` gets the highlight). Rejects with a
 * SpeechError when it cannot: `unsupported`, `empty`, `no_voice` (with the language), `engine` (the engine's error).
 * `onError` is called for an engine error that happens after reading started.
 */
export async function speak(id, markdown, { onError } = {}) {
  stopSpeech();
  if (!speechSupported()) throw new SpeechError('unsupported', 'Bu brauzer matnni ovoz chiqarib o‘qiy olmaydi. Chrome, Edge yoki Safari’ning yangi versiyasida oching.');
  const settings = readVoiceSettings();
  const { lang, segments } = speechSegments(markdown, { code: settings.readCode, lang: settings.lang === 'auto' ? undefined : settings.lang });
  if (!segments.length) throw new SpeechError('empty', 'O‘qiladigan matn yo‘q.');
  const my = ++token;
  emit({ id, status: 'loading', index: -1 });
  const voices = await loadVoices();
  if (my !== token) return; // stopped (or another answer started) while the voices were loading
  const voice = bestVoice(voices, lang, settings.voices?.[lang === 'uz-Cyrl' ? 'uz-Latn' : lang]);
  if (!voice) {
    finish(my);
    throw new SpeechError('no_voice', noVoiceText(lang));
  }
  const synth = window.speechSynthesis;
  if (synth.speaking || synth.pending) {
    synth.cancel();
    await new Promise((r) => setTimeout(r, 60)); // Chrome drops an utterance queued in the same tick as cancel()
    if (my !== token) return;
  }
  const ranges = locate(id, segments);
  const utterances = segments.map((seg, i) => {
    const u = new window.SpeechSynthesisUtterance(seg.say);
    u.voice = voice;
    u.lang = voice.lang || SPEECH_LANGS[lang].bcp;
    u.rate = settings.rate;
    u.volume = settings.volume;
    u.onstart = () => {
      if (my !== token) return;
      emit({ id, status: 'speaking', index: i });
      const r = ranges[i];
      try {
        if (r) globalThis.CSS.highlights.set(HIGHLIGHT, new globalThis.Highlight(r));
        else clearHighlight();
      } catch {
        clearHighlight();
      }
    };
    u.onend = () => {
      if (i === segments.length - 1) finish(my);
    };
    u.onerror = (e) => {
      if (my !== token) return;
      // Our own stop (or the next answer) cancels the queue: that is not an error.
      if (e.error === 'interrupted' || e.error === 'canceled') return;
      stopSpeech();
      onError?.(new SpeechError('engine', ENGINE_ERRORS[e.error] ?? 'Ovozni o‘qib bo‘lmadi. Qayta urinib ko‘ring.'));
    };
    return u;
  });
  session = { token: my, utterances, watch: null };
  emit({ id, status: 'speaking', index: 0 });
  for (const u of utterances) synth.speak(u);
  // Some engines (older Android WebViews) do not send the last «end»: when the queue has been empty for a while, done.
  let idle = 0;
  session.watch = setInterval(() => {
    if (my !== token) return;
    idle = synth.speaking || synth.pending ? 0 : idle + 1;
    if (idle >= 4) finish(my);
  }, 500);
}

/** The voices a reader can choose from for a language (for the settings). */
export async function voiceChoices(lang) {
  return voicesFor(await loadVoices(), lang).map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang, local: v.localService }));
}

if (typeof window !== 'undefined') {
  // Closing or leaving the page stops the voice (some browsers keep speaking after the tab is gone).
  window.addEventListener('pagehide', () => stopSpeech());
}
