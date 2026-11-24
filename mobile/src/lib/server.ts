import { apiUrl, BUILT_IN_API_URL, setRunApiUrl } from './config';
import { getItem, KEYS, removeItem, setItem } from './storage';

/**
 * Which 28-Global maktab server the app talks to. The built-in address is the school's site; on the sign-in
 * screen it can be changed — for the school's own server, or, until the school has one, for a computer
 * running `npm run telefon` in the same Wi-Fi. Safety rules:
 *  - on the internet only https:// (passwords never travel in the clear);
 *  - plain http:// only to a private network address (192.168.…, 10.…, 172.16–31.…) or this device;
 *  - an address is kept only after it answered as a 28-Global maktab server (its /api/health).
 */

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** A private network address (a school's or a home Wi-Fi) or this device — the only places http is allowed. */
export function isLocalHost(host: string): boolean {
  if (host === 'localhost') return true;
  const m = IPV4.exec(host);
  if (!m) return false;
  const [a, b, c, d] = [m[1], m[2], m[3], m[4]].map(Number) as [number, number, number, number];
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export type Normalized = { ok: true; url: string; host: string } | { ok: false; reason: string };

/** «192.168.1.5:4000», «28maktab.uz», «https://28maktab.uz/app» … → a clean origin, or why it cannot be used. */
export function normalizeServer(input: string): Normalized {
  const s = input.trim().replace(/\s+/g, '');
  if (!s) return { ok: false, reason: 'Server manzilini yozing.' };
  const m = /^(?:(https?):\/\/)?([a-z0-9.-]+)(?::(\d{1,5}))?(?:[/?#].*)?$/i.exec(s);
  if (!m) return { ok: false, reason: 'Manzil noto‘g‘ri yozilgan. Masalan: https://28maktab.uz yoki http://192.168.1.5:4000' };
  const host = m[2]!.toLowerCase().replace(/\.$/, '');
  if (!host || host.startsWith('.') || host.startsWith('-') || host.includes('..')) return { ok: false, reason: 'Manzil noto‘g‘ri yozilgan.' };
  const port = m[3] ? Number(m[3]) : null;
  if (port !== null && (port < 1 || port > 65535)) return { ok: false, reason: 'Port raqami noto‘g‘ri (1–65535).' };
  const local = isLocalHost(host);
  if (!local && !host.includes('.')) return { ok: false, reason: 'Manzil noto‘g‘ri yozilgan. Masalan: https://28maktab.uz' };
  const scheme = (m[1]?.toLowerCase() as 'http' | 'https' | undefined) ?? (local ? 'http' : 'https');
  if (scheme === 'http' && !local) return { ok: false, reason: 'Internetdagi server faqat https:// bilan (xavfsiz ulanish). http:// — faqat shu Wi-Fi’dagi kompyuter uchun (192.168.…, 10.…).' };
  const defaultPort = scheme === 'https' ? 443 : 80;
  return { ok: true, url: `${scheme}://${host}${port !== null && port !== defaultPort ? `:${port}` : ''}`, host };
}

/** How an address is shown to people: without «https://». */
export function displayServer(url: string): string {
  return url.replace(/^https:\/\//, '');
}

export type ServerAnswer = { ok: true; databaseDown: boolean } | { ok: false; reason: 'unreachable' | 'not_m28' | 'timeout' };

/** Asks the address whether it is a 28-Global maktab server (its /api/health answers with the server's own checks). */
export async function probeServer(url: string, timeoutMs = 8000): Promise<ServerAnswer> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${url}/api/health`, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    const data = (await res.json().catch(() => null)) as { ok?: unknown; checks?: { backend?: unknown } } | null;
    if (!data || typeof data.ok !== 'boolean' || data.checks?.backend !== 'ok') return { ok: false, reason: 'not_m28' };
    return { ok: true, databaseDown: data.ok === false };
  } catch {
    return { ok: false, reason: ctrl.signal.aborted ? 'timeout' : 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What to tell a person when an address does not answer as a 28-Global maktab server: on the sign-in screen
 * (`login`, with where to change it) or inside the address dialog itself (`dialog`).
 */
export function serverProblemText(url: string, reason: 'unreachable' | 'not_m28' | 'timeout', where: 'login' | 'dialog' = 'login'): string {
  const at = displayServer(url) || 'server';
  if (reason === 'not_m28')
    return where === 'dialog'
      ? `«${at}» manzilida 28-Global maktab serveri ishlamayapti (u yerda boshqa sayt javob beryapti). Manzilni tekshiring.`
      : `«${at}» manzilida 28-Global maktab serveri ishlamayapti (u yerda boshqa sayt javob beryapti). Server hali ishga tushirilmagan bo‘lishi mumkin — pastdagi «Server» tugmasi orqali to‘g‘ri manzilni kiriting yoki ma’muriyatga murojaat qiling.`;
  const local = /^http:\/\//.test(url);
  return local
    ? `«${at}» ga ulanib bo‘lmadi. Kompyuter yoqiqmi, unda «npm run telefon» ishlab turibdimi, telefon o‘sha Wi-Fi’dami — tekshiring.`
    : `«${at}» ga ulanib bo‘lmadi. Internetni tekshiring yoki birozdan keyin qayta urinib ko‘ring.`;
}

/** At start: the address saved on this phone (if it is still a valid one), else the built-in one. */
export async function loadSavedServer(): Promise<string> {
  const saved = await getItem(KEYS.server);
  const n = saved ? normalizeServer(saved) : null;
  setRunApiUrl(n?.ok ? n.url : BUILT_IN_API_URL);
  return apiUrl();
}

/** Keeps an address that answered as a 28-Global maktab server; the built-in one is simply «no saved address». */
export async function saveServer(url: string): Promise<void> {
  if (url === BUILT_IN_API_URL) await removeItem(KEYS.server);
  else await setItem(KEYS.server, url);
  setRunApiUrl(url);
}

export async function resetServer(): Promise<void> {
  await removeItem(KEYS.server);
  setRunApiUrl(BUILT_IN_API_URL);
}

export const isBuiltInServer = () => apiUrl() === BUILT_IN_API_URL;
