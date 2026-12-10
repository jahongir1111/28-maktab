import { useEffect, useState, useSyncExternalStore } from 'react';
import { Settings2, Volume2, VolumeX } from 'lucide-react';
import '../styles/speech.css';
import { Button, Field, Modal } from './ui';
import { SPEECH_LANGS } from '../lib/speech-text';
import { DEFAULT_VOICE_SETTINGS, noVoiceText, readVoiceSettings, saveVoiceSettings, speak, speechSnapshot, speechSupported, stopSpeech, subscribeSpeech, voiceChoices } from '../lib/speech';
import { useToast } from '../lib/toast';

const UNSUPPORTED = 'Bu brauzer matnni ovoz chiqarib o‘qiy olmaydi. Chrome, Edge yoki Safari’ning yangi versiyasida oching.';

/** Which answer is being read right now, and how far (shared by every speaker button). */
export const useSpeech = () => useSyncExternalStore(subscribeSpeech, speechSnapshot, speechSnapshot);

/**
 * The one speaker button of an AI answer (Ziyo voice reader). Grey and not pressable while the answer is still being
 * written (`ready` false); one press reads it aloud — the button lights up with moving sound waves and the sentence being
 * read is highlighted; another press stops it at once; after the end a press reads it again from the start. Starting one
 * answer stops any other, and an answer that leaves the screen stops speaking.
 */
export function SpeakButton({ id, text, ready = true, size = 16 }) {
  const toast = useToast();
  const snap = useSpeech();
  const status = snap.id === id ? snap.status : 'idle';
  const playing = status === 'speaking' || status === 'loading';
  const supported = speechSupported();

  useEffect(
    () => () => {
      if (speechSnapshot().id === id) stopSpeech();
    },
    [id],
  );

  const press = async () => {
    if (!ready) return;
    if (playing) return stopSpeech();
    if (!supported) return toast(UNSUPPORTED, 'error');
    try {
      await speak(id, text, { onError: (e) => toast(e.message, 'error') });
    } catch (e) {
      toast(e?.message || 'Ovozni o‘qib bo‘lmadi. Qayta urinib ko‘ring.', 'error');
    }
  };

  const label = !ready ? 'Javob tayyor bo‘lgach ovoz chiqarib o‘qish mumkin' : !supported ? UNSUPPORTED : playing ? 'O‘qishni to‘xtatish' : 'Ovoz chiqarib o‘qish';
  return (
    <button
      type="button"
      className="speak-btn"
      data-state={!ready ? 'waiting' : !supported ? 'unsupported' : status}
      aria-pressed={ready && supported ? playing : undefined}
      aria-label={label}
      title={label}
      disabled={!ready}
      onClick={() => void press()}
      data-testid="speak-btn"
    >
      {ready && !supported ? <VolumeX size={size} aria-hidden /> : <Volume2 size={size} aria-hidden />}
      <span className="speak-waves" aria-hidden>
        <i />
        <i />
        <i />
        <i />
      </span>
    </button>
  );
}

const SAMPLE = {
  'uz-Latn': 'Salom! Men Ziyo — 28-Global Maktab yordamchisiman. Javoblarimni shu ovozda o‘qib beraman.',
  'uz-Cyrl': 'Салом! Мен Зиё — 28-Global Мактаб ёрдамчисиман. Жавобларимни шу овозда ўқиб бераман.',
  ru: 'Привет! Я Зиё, помощник платформы 28-Global Maktab. Так будут звучать мои ответы.',
  en: 'Hello! I am Ziyo, the 28-Global Maktab assistant. This is how my answers will sound.',
};

/** «Ovoz sozlamalari»: speed, volume, voice per language, reading language, code blocks — kept in this browser. */
export function VoiceSettingsButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)} aria-haspopup="dialog" data-testid="voice-settings">
        <Settings2 size={16} aria-hidden /> <span className="as-hide-sm">Ovoz</span>
      </button>
      {open && <VoiceSettings onClose={() => setOpen(false)} />}
    </>
  );
}

function VoiceSettings({ onClose }) {
  const toast = useToast();
  const snap = useSpeech();
  const [s, setS] = useState(readVoiceSettings);
  const [voiceLang, setVoiceLang] = useState(s.lang === 'auto' || s.lang === 'uz-Cyrl' ? 'uz-Latn' : s.lang);
  const [choices, setChoices] = useState(null);
  const supported = speechSupported();

  useEffect(() => {
    let live = true;
    setChoices(null);
    voiceChoices(voiceLang).then((c) => live && setChoices(c));
    return () => {
      live = false;
    };
  }, [voiceLang]);

  const change = (patch) => {
    const next = { ...s, ...patch };
    setS(next);
    saveVoiceSettings(next);
  };
  const sampleLang = s.lang === 'auto' ? voiceLang : s.lang;
  const sampling = snap.id === 'voice-sample' && snap.status !== 'idle';
  const sample = async () => {
    if (sampling) return stopSpeech();
    try {
      await speak('voice-sample', SAMPLE[sampleLang], { onError: (e) => toast(e.message, 'error') });
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Modal
      title="Ovoz sozlamalari"
      onClose={() => {
        if (sampling) stopSpeech();
        onClose();
      }}
      footer={
        <>
          <Button onClick={() => change({ ...DEFAULT_VOICE_SETTINGS })}>Standart</Button>
          <Button variant="primary" onClick={onClose}>
            Tayyor
          </Button>
        </>
      }
    >
      <div className="stack voice-settings">
        {!supported && (
          <div className="alert alert-error" role="alert">
            {UNSUPPORTED}
          </div>
        )}
        <Field label="O‘qish tili" htmlFor="vs-lang" hint="«Avto» — javob qaysi tilda yozilgan bo‘lsa, shu tilda o‘qiladi.">
          <select id="vs-lang" className="select" value={s.lang} onChange={(e) => change({ lang: e.target.value })}>
            <option value="auto">Avto (javob tiliga qarab)</option>
            {Object.entries(SPEECH_LANGS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="row voice-pick">
          <Field label="Ovoz — qaysi til uchun" htmlFor="vs-vlang">
            <select id="vs-vlang" className="select" value={voiceLang} onChange={(e) => setVoiceLang(e.target.value)}>
              <option value="uz-Latn">O‘zbekcha</option>
              <option value="ru">Ruscha</option>
              <option value="en">Inglizcha</option>
            </select>
          </Field>
          <Field label="Ovoz" htmlFor="vs-voice">
            <select
              id="vs-voice"
              className="select"
              value={s.voices?.[voiceLang] ?? ''}
              disabled={!choices?.length}
              onChange={(e) => change({ voices: { ...s.voices, [voiceLang]: e.target.value || undefined } })}
            >
              <option value="">{choices === null ? 'Ovozlar yuklanmoqda…' : choices.length ? 'Avto — eng tabiiysi' : 'Ovoz yo‘q'}</option>
              {choices?.map((v) => (
                <option key={v.uri} value={v.uri}>
                  {v.name}
                  {v.local === false ? ' (internet)' : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {choices !== null && choices.length === 0 && supported && (
          <p className="small muted" role="status">
            {noVoiceText(voiceLang)}
          </p>
        )}
        <Field label={`Tezlik — ${s.rate.toFixed(1)}×`} htmlFor="vs-rate">
          <input id="vs-rate" type="range" min={0.5} max={2} step={0.1} value={s.rate} onChange={(e) => change({ rate: Number(e.target.value) })} />
        </Field>
        <Field label={`Ovoz balandligi — ${Math.round(s.volume * 100)}%`} htmlFor="vs-vol">
          <input id="vs-vol" type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => change({ volume: Number(e.target.value) })} />
        </Field>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={s.readCode} onChange={(e) => change({ readCode: e.target.checked })} />
          <span>Kod bloklarini ham o‘qish (odatda o‘tkazib yuboriladi)</span>
        </label>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <Button onClick={() => void sample()} icon={<Volume2 size={16} />} disabled={!supported} data-testid="voice-sample">
            {sampling ? 'To‘xtatish' : 'Sinab ko‘rish'}
          </Button>
          <span className="tiny muted">Sozlamalar shu brauzerda saqlanadi.</span>
        </div>
      </div>
    </Modal>
  );
}
