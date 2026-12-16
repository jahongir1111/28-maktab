import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Languages, X } from 'lucide-react';
import cyrillic from '../i18n/uz-Cyrl.json';
import { api, ApiError } from './api';
import { useAuth } from './auth';
import { isCyrillic, isLanguageTag, isUzbek, LANG, languageName, languageState, rememberLanguage } from './locale';
import { useToast } from './toast';

/**
 * Tillar (BCP 47; katalog — core lib/languages.ts). Manba tili — o‘zbek (lotin): kodda matn `tr('…')` yoki
 * to‘g‘ridan-to‘g‘ri yoziladi. Maktab ma’muriyati tillarni yoqadi («Maktab va sozlamalar» → «Tillar»), har kim o‘z
 * profilida tanlaydi — tanlov serverda (`PUT /api/me/language`) saqlanadi va sayt, ilova, botlarda bir xil bo‘ladi.
 * `uz-Cyrl`: butun sahifa kirillda; boshqa til: matnlar tarjima paketidan (lib/locale.js), tarjimasi yo‘q matn
 * o‘zbekcha (lotin) qoladi va sahifa tilning to‘liq emasligini aytadi (LanguageNotice). Tanlov shu brauzerda ham
 * eslab qolinadi; til almashganda sahifa shu tilda qayta ochiladi.
 */
export { isCyrillic, LANG, languageName };
const DICT = { 'uz-Cyrl': cyrillic };

/** «5,5» — how much of a language is translated, never rounded up to 100 while something is missing. */
export function coveragePct(stats) {
  if (!stats || stats.translated >= stats.total) return '100';
  const pct = (stats.translated / Math.max(1, stats.total)) * 100;
  return String(pct < 10 ? Math.floor(pct * 10) / 10 : Math.min(99, Math.floor(pct))).replace('.', ',');
}
/** Marks a text for the translation catalog (scripts/i18n/extract.mjs) where the code only stores it. */
export const msg = (text) => text;
export const STATUS_TEXT = { source: msg('manba til'), auto: msg('avtomatik'), reviewed: msg('tekshirilgan'), incomplete: msg('to‘liq emas') };
export const STATUS_BADGE = { source: 'badge-blue', auto: 'badge-gold', reviewed: 'badge-green', incomplete: 'badge-orange' };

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
  'nav.zoneExits': 'Hududdan chiqishlar',
  'nav.chat': 'Chat',
  'nav.chatReports': 'Chat shikoyatlari',
  'nav.chatModeration': 'Chat moderatsiyasi',
  'nav.live': 'Jonli efir',
  'nav.broadcasts': 'Maktab efiri',
  'nav.certificates': 'Sertifikatlar',
  'nav.myCertificates': 'Sertifikatlarim',
  'nav.reports': 'Hisobotlar',
  'nav.announcements': 'E’lonlar',
  'nav.school': 'Maktab va sozlamalar',
  'nav.payments': 'Obunalar va tariflar',
  'nav.paymentRequests': 'Karta to‘lovlari',
  'nav.premiumManage': 'Premium boshqaruvi',
  'nav.linkRequests': 'Bog‘lash arizalari',
  'nav.aiSettings': 'AI sozlamalari',
  'nav.aiRules': 'AI qoidalari',
  'nav.aiProviders': 'AI provayderlari',
  'nav.audit': 'Audit jurnali',
  'nav.monitoring': 'Tizim monitoringi',
  'nav.journal': 'Sinf jurnali',
  'nav.homework': 'Uy vazifalari',
  'nav.grades': 'Baholar',
  'nav.attendance': 'Davomat',
  'nav.premium': 'Premium',
  'nav.children': 'Farzandlarim',
  'nav.ai': 'AI yordamchi',
  'nav.platform': 'Boshqaruv markazi',
  'nav.schools': 'Maktablar',
  'nav.applications': 'Arizalar',
  'nav.signIns': 'Kirishlar',
  'nav.platformAi': 'AI Control Center',
  'nav.platformBrand': 'Platforma brendi',
  'nav.security': 'Xavfsizlik',
  'nav.health': 'Monitoring',
  'nav.notifications': 'Bildirishnomalar',
  'nav.profile': 'Profil va Telegram',
  'nav.personal': 'Shaxsiy',
  'nav.menu': 'Menyu',
  'action.logout': 'Chiqish',
  'nav.translations': 'Tarjimalar',
  'nav.support': 'Eng katta administrator bilan aloqa',
  'nav.supportCenter': 'Support Center',
  'lang.label': 'Til',
};
const t = (key) => tr(KEYS[key] ?? key);

/**
 * Opens the page in another language: remembered in this browser, then the page reloads. Without browser
 * storage (private mode) the page cannot remember it, so it does not reload over and over.
 */
function openIn(code) {
  if (code === LANG) return true;
  if (!rememberLanguage(code)) return false;
  // Never a reload loop: at most 3 language reloads in 10 seconds (then the page stays as it is).
  try {
    const now = Date.now();
    const recent = (JSON.parse(sessionStorage.getItem('m28-lang-reloads') ?? '[]') ?? []).filter((t) => now - t < 10_000);
    if (recent.length >= 3) return false;
    sessionStorage.setItem('m28-lang-reloads', JSON.stringify([...recent, now]));
  } catch {
    // private mode: one reload is still fine
  }
  window.location.reload();
  return true;
}

/** Chooses a language on the public pages (from those the school offers); signed in, the profile keeps it. */
export function setLanguage(code) {
  if (!isLanguageTag(code)) return false;
  return openIn(code);
}

/**
 * The language follows the account: signed in on a new browser, or changed in the app or a bot, the site
 * opens in the person's language; a language the school turned off falls back to O‘zbekcha (lotin).
 */
export function useLanguageSync() {
  const { user, loading } = useAuth();
  const offered = useOfferedLanguages();
  useEffect(() => {
    if (user?.language) {
      if (isLanguageTag(user.language) && user.language !== LANG) openIn(user.language);
      // The public school's offer counts only once it is known nobody is signed in (not while the session
      // loads: the public list may be older than the account's language — that used to reload in a loop).
    } else if (!loading && !user && offered && !offered.includes(LANG)) openIn('uz-Latn');
  }, [user, loading, offered]);
}

/** The languages one can choose here: the account's school's (signed in) or the public page's school's. */
export function useOfferedLanguages() {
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

/** How much of each language is translated (GET /api/i18n/catalog?tags=…): tag → stats. */
export function useLanguageStats(tags) {
  const list = [...new Set(tags ?? [])].filter((t) => t !== 'uz-Latn').sort();
  const q = useQuery({
    queryKey: ['i18n-stats', list.join(',')],
    queryFn: () => api.get(`/api/i18n/catalog?tags=${encodeURIComponent(list.join(','))}`),
    enabled: list.length > 0,
    staleTime: 5 * 60_000,
  });
  return useMemo(() => new Map((q.data?.languages ?? []).map((l) => [l.tag, l])), [q.data]);
}

/**
 * Language picker. Signed in, the choice is saved in the profile (the app and the bots follow it); on the
 * public pages it is kept in this browser. Only the languages the school turned on are offered; one not fully
 * translated says how much is (its untranslated texts are shown in Uzbek).
 */
export function LanguageSwitcher({ compact }) {
  const toast = useToast();
  const { user, refresh } = useAuth();
  const offered = useOfferedLanguages() ?? ['uz-Latn'];
  const stats = useLanguageStats(offered);
  const shown = offered.includes(LANG) ? offered : [LANG, ...offered];
  // Nothing to choose while the school offers one language (the header keeps its room on a phone).
  if (shown.length < 2) return null;
  const label = (code) => {
    const s = stats.get(code);
    const name = languageName(code);
    if (compact) return code.split('-')[0].toUpperCase() + (code === 'uz-Cyrl' ? ' (КИР)' : '');
    return s?.status === 'incomplete' ? `${name} · ${coveragePct(s)} %` : name;
  };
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
          const next = e.target.value;
          const select = e.target;
          select.value = LANG;
          if (!isLanguageTag(next)) return;
          if (!user) return void (setLanguage(next) || toast(tr('Brauzer tanlovni saqlay olmadi'), 'error'));
          try {
            await saveLanguage(next);
            await refresh();
            if (!openIn(next)) toast(tr('Til saqlandi — sahifani qayta oching'));
          } catch (err) {
            toast(err instanceof ApiError ? err.message : tr('Tilni saqlab bo‘lmadi'), 'error');
          }
        }}
      >
        {shown.map((code) => (
          <option key={code} value={code}>
            {label(code)}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Says when the page's language is not fully translated (and how much is), or its translations did not load:
 * the texts not translated are shown in Uzbek (Latin) — never hidden. Closed, it stays closed in this tab.
 */
export function LanguageNotice() {
  const [closed, setClosed] = useState(() => {
    try {
      return sessionStorage.getItem('m28-lang-notice') === LANG;
    } catch {
      return false;
    }
  });
  const s = languageState.stats;
  if (isUzbek || closed || (!languageState.failed && s?.status !== 'incomplete')) return null;
  const text = languageState.failed
    ? 'Tarjimalar yuklanmadi — sahifa o‘zbek tilida (lotin) ko‘rsatilmoqda. Internetni tekshirib, sahifani qayta oching.'
    : `Bu tilga tarjima to‘liq emas (${coveragePct(s)} %). Tarjima qilinmagan matnlar o‘zbek tilida (lotin) ko‘rsatiladi.`;
  return (
    <div className="lang-notice" role="status" data-testid="language-notice">
      <span>
        <strong translate="no">{languageName(LANG)}</strong> — {text}
      </span>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        aria-label="Yopish"
        onClick={() => {
          try {
            sessionStorage.setItem('m28-lang-notice', LANG);
          } catch {
            // private mode: closed until the next page load
          }
          setClosed(true);
        }}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}

/** Saves one's own language (from those the school offers); the answer is the language now in use. */
export async function saveLanguage(code) {
  return (await api.put('/api/me/language', { language: code })).language;
}
