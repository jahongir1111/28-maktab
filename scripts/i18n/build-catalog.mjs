// Til katalogi (BCP 47 / ISO 639): packages/core/src/i18n/locales.json ni Node’ning o‘z Intl (CLDR) ma’lumotlaridan
// yasaydi — har til uchun teg, til, yozuv, mintaqa, inglizcha nomi, o‘z nomi (avtonim), o‘zbekcha nomi va yo‘nalishi
// (LTR/RTL). Yozuv va mintaqa variantlari (uz-Latn / uz-Cyrl / uz-Arab, pt-BR / pt-PT, zh-Hans / zh-Hant…) alohida til.
// Ishga tushirish: node scripts/i18n/build-catalog.mjs   (natija commit qilinadi; Node 20.12+ to‘liq ICU bilan)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../../packages/core/src/i18n/locales.json', import.meta.url));

// Every ISO 639-1 language CLDR can name, plus widely used ISO 639-2/3 ones (Karakalpak first: it is Uzbekistan’s).
const EXTRA = [
  'kaa',
  'fil',
  'haw',
  'ceb',
  'yue',
  'ckb',
  'crh',
  'chr',
  'ast',
  'gsw',
  'nso',
  'sah',
  'kbd',
  'krc',
  'ady',
  'mzn',
  'sat',
  'mni',
  'kok',
  'mai',
  'bho',
  'dsb',
  'hsb',
  'fur',
  'sco',
  'nqo',
  'syr',
];
// Languages written in more than one script: only the explicit variants are listed for the first group; the
// second keeps the bare tag (its usual script) and adds the other script.
const SCRIPTS_ONLY = { uz: ['Latn', 'Cyrl', 'Arab'], sr: ['Cyrl', 'Latn'], zh: ['Hans', 'Hant'], az: ['Latn', 'Cyrl'] };
const SCRIPTS_EXTRA = { bs: ['Cyrl'], kk: ['Latn'], mn: ['Mong'], pa: ['Arab'], ks: ['Deva'], sd: ['Deva'], ms: ['Arab'], kaa: ['Cyrl'], ff: ['Adlm'], tt: ['Latn'], ug: ['Cyrl'] };
const REGIONS = [
  'en-US',
  'en-GB',
  'en-AU',
  'en-CA',
  'en-IN',
  'es-ES',
  'es-MX',
  'es-419',
  'pt-BR',
  'pt-PT',
  'fr-FR',
  'fr-CA',
  'fr-CH',
  'fr-BE',
  'de-DE',
  'de-AT',
  'de-CH',
  'it-CH',
  'nl-BE',
  'zh-Hans-CN',
  'zh-Hant-TW',
  'zh-Hant-HK',
  'ar-EG',
  'ar-SA',
  'ar-AE',
  'ar-MA',
  'sw-KE',
  'sw-TZ',
  'bn-BD',
  'bn-IN',
  'ta-IN',
  'ta-LK',
  'ur-PK',
  'ur-IN',
  'fa-IR',
  'fa-AF',
  'ps-AF',
  'uz-Arab-AF',
  'ru-KZ',
  'tr-CY',
];
// Deprecated or macro codes that would only duplicate another entry.
const SKIP = new Set(['in', 'iw', 'ji', 'jw', 'mo', 'sh', 'tl', 'no', 'zh', 'uz', 'sr', 'az']);

const en = (type) => new Intl.DisplayNames(['en'], { type, languageDisplay: 'standard', fallback: 'none' });
const enLang = en('language');
const enRegion = en('region');
const enScript = en('script');
const uzLang = new Intl.DisplayNames(['uz-Latn'], { type: 'language', languageDisplay: 'standard', fallback: 'none' });
// The project spells Uzbek with ‘ and ’ (o‘, g‘, ma’no); CLDR uses the modifier letters ʻ and ʼ.
const uzSpelling = (s) => s?.replace(/ʻ/g, '‘').replace(/ʼ/g, '’');

function autonym(tag, language) {
  try {
    const dn = new Intl.DisplayNames([tag], { type: 'language', languageDisplay: 'standard', fallback: 'none' });
    // Without CLDR data for the language itself the names come back in English: no autonym then.
    if (new Intl.Locale(dn.resolvedOptions().locale).language !== language) return null;
    const name = dn.of(tag);
    if (!name) return null;
    return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
  } catch {
    return null;
  }
}

function direction(tag) {
  const loc = new Intl.Locale(tag);
  const info = typeof loc.getTextInfo === 'function' ? loc.getTextInfo() : loc.textInfo;
  if (info?.direction) return info.direction;
  return ['Arab', 'Hebr', 'Thaa', 'Syrc', 'Nkoo', 'Adlm', 'Rohg'].includes(loc.maximize().script) ? 'rtl' : 'ltr';
}

const tags = new Set();
for (let a = 97; a <= 122; a++) {
  for (let b = 97; b <= 122; b++) {
    const code = String.fromCharCode(a, b);
    if (!SKIP.has(code) && enLang.of(code) && enLang.of(code) !== code) tags.add(code);
  }
}
for (const code of EXTRA) if (enLang.of(code)) tags.add(code);
for (const [lang, scripts] of Object.entries(SCRIPTS_ONLY)) for (const s of scripts) tags.add(`${lang}-${s}`);
for (const [lang, scripts] of Object.entries(SCRIPTS_EXTRA)) {
  if (tags.has(lang)) for (const s of scripts) tags.add(`${lang}-${s}`);
}
for (const t of REGIONS) tags.add(t);

const out = [];
const seen = new Set();
for (const raw of tags) {
  const [tag] = Intl.getCanonicalLocales(raw);
  if (seen.has(tag)) continue;
  seen.add(tag);
  const loc = new Intl.Locale(tag);
  const name = enLang.of(tag);
  if (!name) continue;
  const entry = {
    tag,
    language: loc.language,
    script: loc.script ?? null,
    region: loc.region ?? null,
    name,
    autonym: autonym(tag, loc.language),
    uz: uzSpelling(uzLang.of(tag)) ?? null,
    dir: direction(tag),
    scriptName: loc.script ? (enScript.of(loc.script) ?? null) : null,
    regionName: loc.region ? (enRegion.of(loc.region) ?? null) : null,
  };
  out.push(entry);
}
// The two Uzbek scripts keep the names the platform has always shown.
for (const e of out) {
  if (e.tag === 'uz-Latn') Object.assign(e, { autonym: 'O‘zbekcha (lotin)', uz: 'O‘zbekcha (lotin)' });
  if (e.tag === 'uz-Cyrl') Object.assign(e, { autonym: 'Ўзбекча (кирилл)', uz: 'O‘zbekcha (kirill)' });
  if (e.tag === 'uz-Arab') Object.assign(e, { uz: e.uz ?? 'O‘zbekcha (arab)' });
  // CLDR has no Karakalpak names yet.
  if (e.tag === 'kaa') Object.assign(e, { autonym: 'Qaraqalpaqsha', uz: 'Qoraqalpoqcha' });
  if (e.tag === 'kaa-Cyrl') Object.assign(e, { autonym: 'Қарақалпақша', uz: 'Qoraqalpoqcha (kirill)' });
  // A list label starts with a capital letter («Ruscha», «Inglizcha»).
  if (e.uz) e.uz = e.uz.charAt(0).toLocaleUpperCase('uz') + e.uz.slice(1);
}
out.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
const rtl = out.filter((e) => e.dir === 'rtl').map((e) => e.tag);
console.log(`${out.length} ta til → ${OUT}\nRTL (${rtl.length}): ${rtl.join(' ')}\nAvtonimsiz: ${out.filter((e) => !e.autonym).length}`);
