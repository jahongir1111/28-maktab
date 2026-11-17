import { createContext, useContext, useEffect, useMemo } from 'react';
import { Languages } from 'lucide-react';
import cyrillic from '../i18n/uz-Cyrl.json';
import { useToast } from './toast';

/**
 * Tillar (BCP 47). Manba tili — o‘zbek (lotin): kodda matn `tr('…')` bilan yoziladi va o‘sha matn kalit
 * bo‘ladi; `uz-Cyrl` lug‘ati (`web/src/i18n/uz-Cyrl.json`) har kalitning kirill yozuvini saqlaydi (imlo
 * qoidalari bilan tayyorlanadi va tekshiriladi: `npm run i18n:check`). Faqat `ready` tillar tanlanadi;
 * qolganlari joriy tilda «Tez orada qo‘shiladi» deydi va interfeys o‘zgarmaydi. Tanlov brauzerda saqlanadi,
 * tanlanganda sahifa shu tilda qayta ochiladi (hamma matn — menyu, sana, xato — bir xil tilda bo‘ladi).
 */
export const LANGUAGES = [
  { code: 'uz-Latn', label: 'O‘zbekcha (lotin)', short: 'UZ', ready: true },
  // Kirill: lug‘at va hamma sahifalar tayyor bo‘lganda (ko‘p tillilik bosqichi) ready: true bo‘ladi.
  { code: 'uz-Cyrl', label: 'Ўзбекча (кирилл)', short: 'ЎЗ', ready: false },
  { code: 'ru', label: 'Русский', short: 'RU', ready: false },
  { code: 'en', label: 'English', short: 'EN', ready: false },
  { code: 'kk', label: 'Қазақ тілі', short: 'KK', ready: false },
  { code: 'ky', label: 'Кыргызча', short: 'KY', ready: false },
  { code: 'tg', label: 'Тоҷикӣ', short: 'TG', ready: false },
  { code: 'tk', label: 'Türkmençe', short: 'TK', ready: false },
  { code: 'tr', label: 'Türkçe', short: 'TR', ready: false },
  { code: 'az', label: 'Azərbaycanca', short: 'AZ', ready: false },
  { code: 'de', label: 'Deutsch', short: 'DE', ready: false },
  { code: 'fr', label: 'Français', short: 'FR', ready: false },
  { code: 'es', label: 'Español', short: 'ES', ready: false },
  { code: 'ar', label: 'العربية', short: 'AR', ready: false },
  { code: 'zh-Hans', label: '中文', short: 'ZH', ready: false },
  { code: 'ko', label: '한국어', short: 'KO', ready: false },
  { code: 'ja', label: '日本語', short: 'JA', ready: false },
  { code: 'hi', label: 'हिन्दी', short: 'HI', ready: false },
];
const KEY = 'm28-lang';
const DICT = { 'uz-Cyrl': cyrillic };

function startLanguage() {
  try {
    const saved = localStorage.getItem(KEY);
    if (LANGUAGES.some((l) => l.code === saved && l.ready)) return saved;
  } catch {
    // private mode: the device's language decides
  }
  const wanted = typeof navigator !== 'undefined' ? (navigator.languages ?? [navigator.language]) : [];
  return wanted.some((l) => /^uz-Cyrl/i.test(l)) ? 'uz-Cyrl' : 'uz-Latn';
}

/** The language of this page load (a change reloads the page). */
export const LANG = startLanguage();
export const isCyrillic = LANG === 'uz-Cyrl';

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

/** Chooses a language: a ready one is saved and the page opens in it; another one says «Tez orada qo‘shiladi». */
export function setLanguage(code) {
  if (!LANGUAGES.some((l) => l.code === code && l.ready)) return false;
  try {
    localStorage.setItem(KEY, code);
  } catch {
    // private mode: the choice lasts for this visit only
  }
  if (code !== LANG) window.location.reload();
  return true;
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

/** Language picker: a not-ready language answers «Tez orada qo‘shiladi» in the current language and nothing changes. */
export function LanguageSwitcher({ compact }) {
  const toast = useToast();
  return (
    <label className={`lang-switch${compact ? ' compact' : ''}`}>
      <Languages size={16} aria-hidden />
      <span className="sr-only">{t('lang.label')}</span>
      <select
        className="select"
        value={LANG}
        aria-label={t('lang.label')}
        data-testid="language"
        onChange={(e) => {
          const next = LANGUAGES.find((l) => l.code === e.target.value);
          if (!next) return;
          if (!setLanguage(next.code)) {
            e.target.value = LANG;
            toast(`${next.label}: ${t('lang.soon')}`);
          }
        }}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {compact ? l.short : `${l.label}${l.ready ? '' : ` — ${t('lang.soon')}`}`}
          </option>
        ))}
      </select>
    </label>
  );
}
