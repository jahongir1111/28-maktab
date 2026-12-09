/**
 * The camera and the microphone in live rooms (components/LiveRoom.jsx, LiveDevices.jsx, LiveCheck.jsx):
 * plain-words explanations of what the browser answered. The browser (or the phone) decides about
 * permissions — the pages only ask and explain; they never work around them.
 */

/** What went wrong with the camera or the microphone, in plain words, and what to do instead. */
export function mediaProblem(e, what) {
  const name = e?.name ?? '';
  const msg = String(e?.message ?? '');
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError' || /permission|denied|not allowed/i.test(msg))
    return {
      title: `${what} uchun ruxsat berilmadi`,
      text: 'Brauzer manzil satridagi qulf (yoki kamera) belgisini bosing → «Ruxsat berish», keyin «Qayta urinish». Telefonda: Sozlamalar → brauzer (Chrome/Safari) → Kamera va Mikrofon → Ruxsat.',
    };
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError' || /not found|requested device/i.test(msg))
    return {
      title: `${what} topilmadi`,
      text:
        what === 'Kamera'
          ? 'Kompyuterga web-kamera ulang yoki efirni telefondan oching. Hozircha ovoz va ekran ulashish bilan davom etishingiz mumkin.'
          : 'Mikrofon yoki quloqchin ulang. Hozircha kamera va ekran bilan davom etishingiz mumkin (o‘quvchilar chatda yozadi).',
    };
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError' || /could not start|in use|busy/i.test(msg))
    return { title: `${what} band yoki ishlamayapti`, text: `${what}ni boshqa dastur (Zoom, Telegram, kamera ilovasi) ishlatayotgan bo‘lishi mumkin — uni yoping va «Qayta urinish»ni bosing.` };
  return { title: `${what} yoqilmadi`, text: msg ? `Brauzer javobi: ${msg}. «Qayta urinish»ni bosing yoki sahifani yangilang.` : '«Qayta urinish»ni bosing yoki sahifani yangilang.' };
}

/** The browser can send sound to a chosen speaker or headphones (Chrome, Edge, Firefox; not every Safari). */
export const SPEAKER_SELECTABLE = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

/**
 * Which way a camera track looks: 'user' (front — the picture is shown mirrored to its owner, as in a mirror),
 * 'environment' (back) or null when the device does not say (web cameras: treated as facing the person).
 */
export function facingOf(track) {
  try {
    return track?.mediaStreamTrack?.getSettings?.().facingMode || null;
  } catch {
    return null;
  }
}

/** h:mm:ss (or m:ss under an hour). */
export function duration(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
