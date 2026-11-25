import { createContext, useContext, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Languages } from 'lucide-react';
import cyrillic from '../i18n/uz-Cyrl.json';
import { api, ApiError } from './api';
import { useAuth } from './auth';
import { startCyrillic } from './cyrillic-dom';
import { useToast } from './toast';

/**
 * Tillar (BCP 47). Manba tili — o‘zbek (lotin): kodda matn `tr('…')` yoki to‘g‘ridan-to‘g‘ri yoziladi.
 * Maktab ma’muriyati tillarni yoqadi («Maktab va sozlamalar» → «Tillar»), har kim o‘z profilida tanlaydi —
 * tanlov serverda (`PUT /api/me/language`) saqlanadi va sayt, ilova, botlarda bir xil bo‘ladi.
 * `uz-Cyrl`: butun sahifa kirillda (lib/cyrillic-dom.js; menyu — `web/src/i18n/uz-Cyrl.json` lug‘ati).
 * Rus va ingliz tillari to‘liq tarjima qilinmaguncha yoqilmaydi va «Tez orada qo‘shiladi» deydi.
 * Tanlov shu brauzerda ham eslab qolinadi; til almashganda sahifa shu tilda qayta ochiladi.
 */
export const LANGUAGES = [
  { code: 'uz-Latn', label: 'O‘zbekcha (lotin)', short: 'UZ', ready: true },
  { code: 'uz-Cyrl', label: 'Ўзбекча (кирилл)', short: 'ЎЗ', ready: true },
  { code: 'ru', label: 'Русский', short: 'RU', ready: false },
  { code: 'en', label: 'English', short: 'EN', ready: false },
];
const KEY = 'm28-lang';
const DICT = { 'uz-Cyrl': cyrillic };
const isReady = (code) => LANGUAGES.some((l) => l.code === code && l.ready);

function startLanguage() {
  try {
    const saved = localStorage.getItem(KEY);
    if (isReady(saved)) return saved;
  } catch {
    // private mode: O‘zbekcha (lotin)
  }
  return 'uz-Latn';
}

/** The language of this page load (a change reloads the page). */
export const LANG = startLanguage();
export const isCyrillic = LANG === 'uz-Cyrl';
// Before React's first render, so the Latin text never shows.
if (isCyrillic) startCyrillic();

/**
 * A text in the current language: `tr('Saqlash')`, `tr('{n} kun qoldi', { n })`. The values put into
 * `{…}` (names, numbers, titles typed by people) are shown as they are.
 */
export function tr(text, params) {
  const s = DICT[LANG]?.[text] ?? text;
  return params ? s.replace(/\{(\w+)\}/g, (m, k) => (params[k] === undefined || params[k] === null ? m : String(params[k]))) : s;
}

/** Older menu keys (`nav.users`) → the source text, then the current language. */
const KEYS = {
  'nav.dashboard': 'Bosh panel',
  'nav.home': 'Bosh sahifa',
  'nav.users': 'Foydalanuvchilar',
  'nav.import': 'Import (Excel/CSV)',
  'nav.classes': 'Sinflar',
  'nav.curriculum': 'Fanlar va biriktiruv',
  'nav.topics': 'Mavzular',
  'nav.schedule': 'Dars jadvali',
  'nav.exams': 'Imtihon va testlar',
  'nav.library': 'Kutubxona',
  'nav.lessons': 'Onlayn darslar',
  'nav.meetings': 'Ota-onalar majlisi',
  'nav.chat': 'Chat',
  'nav.live': 'Jonli efir',
  'nav.certificates': 'Sertifikatlar',
  'nav.myCertificates': 'Sertifikatlarim',
  'nav.reports': 'Hisobotlar',
  'nav.announcements': 'E’lonlar',
  'nav.school': 'Maktab va sozlamalar',
  'nav.payments': 'Obuna va to‘lovlar',
  'nav.paymentRequests': 'Karta to‘lovlari',
  'nav.premiumManage': 'Premium boshqaruvi',
  'nav.linkRequests': 'Bog‘lash arizalari',
  'nav.aiSettings': 'AI sozlamalari',
  'nav.audit': 'Audit jurnali',
  'nav.monitoring': 'Tizim monitoringi',
  'nav.journal': 'Sinf jurnali',
  'nav.homework': 'Uy vazifalari',
  'nav.grades': 'Baholar',
  'nav.attendance': 'Davomat',
  'nav.premium': 'Premium',
  'nav.children': 'Farzandlarim',
  'nav.ai': 'AI yordamchi',
  'nav.platform': 'Platforma holati',
  'nav.schools': 'Maktablar',
  'nav.applications': 'Arizalar',
  'nav.security': 'Xavfsizlik',
  'nav.health': 'Monitoring',
  'nav.notifications': 'Bildirishnomalar',
  'nav.profile': 'Profil va Telegram',
  'nav.personal': 'Shaxsiy',
  'nav.menu': 'Menyu',
  'action.logout': 'Chiqish',
  'lang.soon': 'Tez orada qo‘shiladi',
  'lang.label': 'Til',
};
const t = (key) => tr(KEYS[key] ?? key);

/**
 * Opens the page in another language: remembered in this browser, then the page reloads. Without browser
 * storage (private mode) the page cannot remember it, so it does not reload over and over.
 */
function openIn(code) {
  if (code === LANG) return true;
  try {
    localStorage.setItem(KEY, code);
    if (localStorage.getItem(KEY) !== code) return false;
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** Chooses a language on the public pages (from those the school offers); signed in, the profile keeps it. */
export function setLanguage(code) {
  if (!isReady(code)) return false;
  return openIn(code);
}

/**
 * The language follows the account: signed in on a new browser, or changed in the app or a bot, the site
 * opens in the person's language; a language the school turned off falls back to O‘zbekcha (lotin).
 */
export function useLanguageSync() {
  const { user } = useAuth();
  const offered = useOfferedLanguages();
  useEffect(() => {
    if (user?.language) {
      if (isReady(user.language) && user.language !== LANG) openIn(user.language);
    } else if (!user && offered && !offered.includes(LANG)) openIn('uz-Latn');
  }, [user, offered]);
}

/** The languages one can choose here: the account's school's (signed in) or the public page's school's. */
function useOfferedLanguages() {
  const { user } = useAuth();
  const info = useQuery({ queryKey: ['public-info'], queryFn: () => api.get('/api/public/info'), staleTime: 5 * 60_000, enabled: !user });
  if (user) return user.languages ?? ['uz-Latn'];
  return info.data?.languages ?? null;
}

const I18nContext = createContext({ lang: LANG, t, tr, setLang: setLanguage });

export function I18nProvider({ children }) {
  useEffect(() => {
    document.documentElement.lang = LANG;
  }, []);
  const value = useMemo(() => ({ lang: LANG, t, tr, setLang: setLanguage }), []);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);

/**
 * Language picker. Signed in, the choice is saved in the profile (the app and the bots follow it); on the
 * public pages it is kept in this browser. Only the languages the school turned on are offered; a language
 * that is not translated yet answers «Tez orada qo‘shiladi» in the current language and nothing changes.
 */
export function LanguageSwitcher({ compact }) {
  const toast = useToast();
  const { user, refresh } = useAuth();
  const offered = useOfferedLanguages() ?? ['uz-Latn'];
  const shown = LANGUAGES.filter((l) => offered.includes(l.code) || !l.ready);
  return (
    <label className={`lang-switch${compact ? ' compact' : ''}`}>
      <Languages size={16} aria-hidden />
      <span className="sr-only">{t('lang.label')}</span>
      <select
        className="select"
        value={LANG}
        aria-label={t('lang.label')}
        data-testid="language"
        // Each language's own name, in its own script.
        translate="no"
        onChange={async (e) => {
          const next = LANGUAGES.find((l) => l.code === e.target.value);
          const select = e.target;
          select.value = LANG;
          if (!next) return;
          if (!next.ready) return void toast(`${next.label}: ${t('lang.soon')}`);
          if (!user) return void (setLanguage(next.code) || toast(tr('Brauzer tanlovni saqlay olmadi'), 'error'));
          try {
            await saveLanguage(next.code);
            await refresh();
            if (!openIn(next.code)) toast(tr('Til saqlandi — sahifani qayta oching'));
          } catch (err) {
            toast(err instanceof ApiError ? err.message : tr('Tilni saqlab bo‘lmadi'), 'error');
          }
        }}
      >
        {shown.map((l) => (
          <option key={l.code} value={l.code}>
            {compact ? l.short : `${l.label}${l.ready ? '' : ` — ${t('lang.soon')}`}`}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Saves one's own language (from those the school offers); the answer is the language now in use. */
export async function saveLanguage(code) {
  return (await api.put('/api/me/language', { language: code })).language;
}
