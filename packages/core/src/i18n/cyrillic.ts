/**
 * O‘zbek tili: lotin yozuvidagi matnni kirill yozuviga to‘g‘ri imlo bilan o‘tkazish (1995-yilgi alifbo
 * mosligi + kirill imlosi qoidalari). Bu translation lug‘atini (`uz-Cyrl`) TAYYORLASH vositasi: natija
 * lug‘atga yoziladi va o‘qib tekshiriladi; foydalanuvchi kiritgan ma’lumot (ism, test matni) bilan
 * ishlatilmaydi.
 *
 * Harfma-harf almashtirish yetmaydigan joylar alohida hal qilinadi:
 *  - «е»/«э»: so‘z boshida va unlidan keyin «э» (эълон, поэзия), qolgan joyda «е»;
 *  - «ё», «ю», «я», «е» (yo, yu, ya, ye), lekin «yo‘» → «йў» (йўқ);
 *  - tutuq belgisi (’) → «ъ» (таълим, санъат); «s’h» → «сҳ» (Исҳоқ);
 *  - rus tilidan o‘zlashgan so‘zlar: «ц» (функция, интеграция), «ь» (пароль, сентябрь, компьютер), «ъ»
 *    (объект), «йо» (район) — so‘zlar ro‘yxati bo‘yicha (qo‘shimchalar bilan ham);
 *  - brendlar va qisqartmalar (Telegram, YouTube, PDF, ID, AI…), havolalar, email, `{o‘rinbosar}` va HTML
 *    teglar o‘zgarmaydi.
 */

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'ў', 'а', 'е', 'и', 'о', 'у', 'э', 'я', 'ю', 'ё']);
/** o‘ / g‘ belgisi (turli klaviaturalarda). */
const TURNED = new Set(['‘', 'ʻ', '`', "'", '’']);
/** Tutuq belgisi. */
const TUTUQ = new Set(['’', 'ʼ', "'", '‘', 'ʻ']);

/** O‘zgarmaydigan so‘zlar: brendlar, mahsulot va texnologiya nomlari, qisqartmalar. */
const KEEP = new Set([
  'Telegram',
  'YouTube',
  'Google',
  'Gmail',
  'Excel',
  'Word',
  'PowerPoint',
  'Android',
  'iPhone',
  'iOS',
  'Expo',
  'Claude',
  'ChatGPT',
  'OpenAI',
  'Anthropic',
  'Gemini',
  'Payme',
  'Click',
  'Uzcard',
  'Humo',
  'Eskiz',
  'PostgreSQL',
  'Docker',
  'Windows',
  'Linux',
  'macOS',
  'Chrome',
  'Safari',
  'GitHub',
  'BotFather',
  'HEMIS',
  'Face',
  'MAKTAB',
  'PDF',
  'DOCX',
  'DOC',
  'XLSX',
  'XLS',
  'CSV',
  'TXT',
  'PNG',
  'JPG',
  'JPEG',
  'WEBP',
  'MP4',
  'MB',
  'KB',
  'GB',
  'ID',
  'AI',
  'API',
  'SMS',
  'PIN',
  'CVV',
  'QR',
  'URL',
  'HTTPS',
  'HTTP',
  'GPS',
  'UTC',
  'CPU',
  'RAM',
  'JSON',
  'HTML',
  'UZ',
  'RU',
  'EN',
  'OK',
  'IT',
  'TEST-ONLY',
  'Email',
  'email',
  'E-mail',
  'e-mail',
]);

/**
 * So‘z boshlanishi (o‘zak) → kirill o‘zagi: o‘zlashma so‘zlar, qo‘shimchalar bilan ham ishlaydi
 * («funksiyalar» → «функциялар»). Uzunroq o‘zak birinchi tekshiriladi.
 */
const STEMS: [string, string][] = [
  ['autentifikatsiya', 'аутентификация'],
  ['avtorizatsiya', 'авторизация'],
  ['identifikatsiya', 'идентификация'],
  ['verifikatsiya', 'верификация'],
  ['sertifikatsiya', 'сертификация'],
  ['sinxronizatsiya', 'синхронизация'],
  ['transliteratsiya', 'транслитерация'],
  ['konfiguratsiya', 'конфигурация'],
  ['optimizatsiya', 'оптимизация'],
  ['lokalizatsiya', 'локализация'],
  ['dokumentatsiya', 'документация'],
  ['prezentatsiya', 'презентация'],
  ['kommunikatsiya', 'коммуникация'],
  ['organizatsiya', 'организация'],
  ['registratsiya', 'регистрация'],
  ['konstitutsiya', 'конституция'],
  ['notifikatsiya', 'нотификация'],
  ['kvalifikatsiya', 'квалификация'],
  ['klassifikatsiya', 'классификация'],
  ['modernizatsiya', 'модернизация'],
  ['avtomatizatsiya', 'автоматизация'],
  ['konsultatsiya', 'консультация'],
  ['integratsiya', 'интеграция'],
  ['informatsiya', 'информация'],
  ['deklaratsiya', 'декларация'],
  ['navigatsiya', 'навигация'],
  ['animatsiya', 'анимация'],
  ['instruksiya', 'инструкция'],
  ['migratsiya', 'миграция'],
  ['operatsiya', 'операция'],
  ['situatsiya', 'ситуация'],
  ['konferensiya', 'конференция'],
  ['kompetensiya', 'компетенция'],
  ['tendensiya', 'тенденция'],
  ['kvitansiya', 'квитанция'],
  ['litsenziya', 'лицензия'],
  ['kolleksiya', 'коллекция'],
  ['funksiya', 'функция'],
  ['reaksiya', 'реакция'],
  ['seksiya', 'секция'],
  ['stansiya', 'станция'],
  ['aksiya', 'акция'],
  ['fraksiya', 'фракция'],
  ['litsey', 'лицей'],
  ['sitata', 'цитата'],
  ['sikl', 'цикл'],
  ['sentr', 'центр'],
  ['sentabr', 'сентябр'],
  ['oktabr', 'октябр'],
  ['kompyuter', 'компьютер'],
  ['obyekt', 'объект'],
  ['subyekt', 'субъект'],
  ['rayon', 'район'],
  ['mayor', 'майор'],
];

/** Faqat so‘zning o‘zi (qo‘shimchasiz) — oxirida «ь» bo‘ladigan o‘zlashmalar va boshqa istisnolar. */
const EXACT: Record<string, string> = {
  parol: 'пароль',
  profil: 'профиль',
  rol: 'роль',
  model: 'модель',
  medal: 'медаль',
  film: 'фильм',
  portfel: 'портфель',
  avtomobil: 'автомобиль',
  mebel: 'мебель',
  detal: 'деталь',
  nol: 'ноль',
  panel: 'панель',
  shrift: 'шрифт',
  pult: 'пульт',
  kontrol: 'контроль',
  yanvar: 'январь',
  fevral: 'февраль',
  aprel: 'апрель',
  iyun: 'июнь',
  iyul: 'июль',
  sentyabr: 'сентябрь',
  oktyabr: 'октябрь',
  sentabr: 'сентябрь',
  oktabr: 'октябрь',
  noyabr: 'ноябрь',
  dekabr: 'декабрь',
};

const SIMPLE: Record<string, string> = {
  a: 'а',
  b: 'б',
  c: 'ц',
  d: 'д',
  f: 'ф',
  g: 'г',
  h: 'ҳ',
  i: 'и',
  j: 'ж',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  q: 'қ',
  r: 'р',
  s: 'с',
  t: 'т',
  u: 'у',
  v: 'в',
  w: 'в',
  x: 'х',
  y: 'й',
  z: 'з',
};

/** Kichik harfli lotin so‘zni (o‘zak qoldig‘ini) kirillga: `prev` — oldingi harf (unli/undoshni bilish uchun). */
function rules(word: string, prev = ''): string {
  let out = '';
  let last = prev;
  for (let i = 0; i < word.length; i++) {
    const c = word[i]!;
    const n = word[i + 1] ?? '';
    const push = (s: string, letter: string) => {
      out += s;
      last = letter;
    };
    if ((c === 'o' || c === 'g') && TURNED.has(n)) {
      push(c === 'o' ? 'ў' : 'ғ', c === 'o' ? 'ў' : 'ғ');
      i++;
      continue;
    }
    if (c === 's' && TUTUQ.has(n) && word[i + 2] === 'h') {
      push('сҳ', 'h');
      i += 2;
      continue;
    }
    if (c === 's' && n === 'h') {
      push('ш', 'ш');
      i++;
      continue;
    }
    if (c === 'c' && n === 'h') {
      push('ч', 'ч');
      i++;
      continue;
    }
    if (c === 'y') {
      if (n === 'o' && TURNED.has(word[i + 2] ?? '')) {
        push('йў', 'ў');
        i += 2;
        continue;
      }
      const pair: Record<string, string> = { o: 'ё', u: 'ю', a: 'я', e: 'е' };
      if (pair[n]) {
        push(pair[n]!, n);
        i++;
        continue;
      }
      push('й', 'y');
      continue;
    }
    if (c === 'e') {
      push(last === '' || VOWELS.has(last) ? 'э' : 'е', 'e');
      continue;
    }
    if (TUTUQ.has(c)) {
      // Tutuq belgisi harflar orasida → «ъ»; so‘z chetida — qo‘shtirnoq sifatida qoladi.
      if (out && /[a-z]/.test(n)) push('ъ', '');
      else out += c;
      continue;
    }
    const s = SIMPLE[c];
    if (s) push(s, c);
    else out += c;
  }
  return out;
}

const sortedStems = [...STEMS].sort((a, b) => b[0].length - a[0].length);

function applyCase(cyr: string, mode: 'upper' | 'title' | 'lower'): string {
  if (mode === 'upper') return cyr.toUpperCase();
  if (mode === 'title') return cyr.charAt(0).toUpperCase() + cyr.slice(1);
  return cyr;
}

const isName = (w: string) => KEEP.has(w) || (/[A-Z]/.test(w.slice(1)) && w !== w.toUpperCase()) || /^[A-Z0-9]{2,}$/.test(w);

/** Bitta so‘z (harflar, o‘‘, tutuq va chiziqcha ichida emas). */
export function wordToCyrillic(word: string): string {
  if (KEEP.has(word)) return word;
  // Nom yoki qisqartma + qo‘shimcha: «Telegram’ga» → «Telegram’га», «PDF’dan» → «PDF’дан».
  const suffixed = /^([A-Za-z0-9]+)([’'ʼ])([a-z‘ʻ`’]+)$/.exec(word);
  if (suffixed && isName(suffixed[1]!)) return suffixed[1]! + suffixed[2]! + rules(suffixed[3]!, 'x');
  const letters = word.replace(/[‘ʻ`'’ʼ]/g, '');
  if (!/[A-Za-z]/.test(letters)) return word;
  // iPhone, ChatGPT, YouTube: ichida katta harfi bor aralash yozuv — nom, o‘zgarmaydi.
  const upper = letters === letters.toUpperCase();
  if (!upper && /[A-Z]/.test(letters.slice(1))) return word;
  if (upper && letters.length > 1 && KEEP.has(letters)) return word;
  const mode: 'upper' | 'title' | 'lower' = upper && letters.length > 1 ? 'upper' : /^[A-Z]/.test(letters) ? 'title' : 'lower';
  const lower = word.toLowerCase();
  const exact = EXACT[lower.replace(/[’ʼ']/g, '')];
  if (exact) return applyCase(exact, mode);
  for (const [stem, cyr] of sortedStems) {
    if (lower.startsWith(stem)) return applyCase(cyr + rules(lower.slice(stem.length), stem.at(-1)), mode);
  }
  return applyCase(rules(lower), mode);
}

/** Himoyalanadigan bo‘laklar: o‘rinbosar, HTML teg, havola, email, @username, yo‘l, kod. */
// The platform's own name «28-Global maktab» stays as written in Cyrillic too (like the logo), suffixes included.
const PROTECTED =
  /(\{[^{}]*\}|<[^<>]+>|https?:\/\/[^\s<>«»"]+|[\w.+-]+@[\w-]+\.[\w.-]+|@[A-Za-z0-9_]{3,}|(?<![\w-])\/[A-Za-z0-9_\-/.:?=&%]*|`[^`]*`|\b[A-Z][A-Z0-9_]*_[A-Z0-9_]+\b|\b(?:TEST-ONLY)\b|\b28-Global maktab[A-Za-z‘ʻ`'’ʼ]*)/g;
/** So‘z: lotin harflari, ichida o‘‘/tutuq belgisi. */
const WORD = /[A-Za-z]+(?:[‘ʻ`'’ʼ][A-Za-z]+)*[‘ʻ`'’ʼ]?/g;

/** Matnni kirillga o‘tkazadi; himoyalangan bo‘laklar va raqamlar o‘zgarmaydi. */
export function toCyrillic(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(PROTECTED)) {
    out += convertPlain(text.slice(last, m.index));
    out += m[0];
    last = (m.index ?? 0) + m[0].length;
  }
  return out + convertPlain(text.slice(last));
}

function convertPlain(s: string): string {
  return s.replace(WORD, (w) => {
    // So‘z oxiridagi ‘ / ’ — qo‘shtirnoq bo‘lishi mumkin (‘matn’): o‘ yoki g‘ emas bo‘lsa, alohida qoladi.
    const tail = /[‘ʻ`'’ʼ]$/.test(w) && !/[og][‘ʻ`'’]$/i.test(w) ? w.slice(-1) : '';
    const core = tail ? w.slice(0, -1) : w;
    return wordToCyrillic(core) + tail;
  });
}

/** Matnda kirill bo‘lmagan (lotin) o‘zbekcha so‘z qolganmi — tekshiruv uchun (brend va qisqartmalardan tashqari). */
export function latinLeftovers(text: string): string[] {
  const left: string[] = [];
  const plain = text.replace(PROTECTED, ' ');
  for (const m of plain.matchAll(WORD)) {
    const w = m[0].replace(/[‘ʻ`'’ʼ]$/, '');
    if (wordToCyrillic(w) !== w) left.push(w);
  }
  return left;
}

// ---------------------------------------------------------------- interface text (website, app, bots)

/** English (or another Latin-script language) function words: a text full of them is not Uzbek. */
const FOREIGN = new Set(
  'the and of to is are was were you your with for this that what which have has will would should could from they their them she his her our who why when where how please hello thanks'.split(' '),
);
/** Uzbek Latin spelling has no «w», and «c» only in «ch». */
const NOT_UZBEK = /w|c(?!h)/i;

/** A text that is not Uzbek (an English exercise, a quotation): shown as written. */
function looksForeign(text: string): boolean {
  let words = 0;
  let foreign = 0;
  for (const m of text.matchAll(/[A-Za-z]+(?:[‘ʻ`'’ʼ][A-Za-z]+)*/g)) {
    const w = m[0];
    if (KEEP.has(w) || isName(w)) continue;
    words++;
    if (FOREIGN.has(w.toLowerCase()) || NOT_UZBEK.test(w)) foreign++;
  }
  return foreign > 0 && foreign / words >= 0.25;
}

/**
 * Pieces of interface text that must stay exactly as written: logins and file names (aliyev.jasur,
 * hisobot.xlsx), codes and passwords with digits (AB12cd, kitob2026), @usernames, HTML entities.
 */
const EXACT_TOKEN = /&(?:[a-z]+|#\d+|#x[0-9a-f]+);|(?<![\p{L}\p{N}])[\p{L}\p{N}_‘ʻ`'’ʼ-]*(?:[\p{L}][._][\p{L}\p{N}]|\p{N}[\p{L}_]|[\p{L}_]\p{N}|_)[\p{L}\p{N}._‘ʻ`'’ʼ-]*/giu;

/**
 * Interface text in Cyrillic, for someone who chose «Ўзбекча (кирилл)» (lib/languages.ts): what toCyrillic
 * does, and also — because this runs on whole screens, not only on prepared texts — leaves alone what must
 * not change: logins, codes and passwords, file names, @usernames, links and e-mails, and texts that are not
 * Uzbek at all (an English homework, a quotation). Cyrillic text comes back unchanged.
 */
export function toCyrillicText(text: string): string {
  if (!/[A-Za-z]/.test(text)) return text;
  const kept: string[] = [];
  const masked = text.replace(EXACT_TOKEN, (m) => {
    // Only real identifiers: a dot or underscore inside a word, or digits mixed with letters.
    if (!/[A-Za-z]/.test(m) && !m.startsWith('&')) return m;
    kept.push(m);
    return `${kept.length - 1}`;
  });
  if (looksForeign(masked.replace(PROTECTED, ' '))) return text;
  const out = toCyrillic(masked);
  return kept.length ? out.replace(/(\d+)/g, (_, i: string) => kept[Number(i)] ?? '') : out;
}

// ---------------------------------------------------------------- Cyrillic → Latin (search)

const TO_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  ж: 'j',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'x',
  ц: 's',
  ч: 'ch',
  ш: 'sh',
  щ: 'sh',
  ъ: '’',
  ы: 'i',
  ь: '',
  э: 'e',
  ё: 'yo',
  ю: 'yu',
  я: 'ya',
  ў: 'o‘',
  қ: 'q',
  ғ: 'g‘',
  ҳ: 'h',
};
const VOWELS_CYR = 'аеёиоуўэюяы';

/**
 * Uzbek Cyrillic → Latin: «Шаҳзода Ўринова» → «Shahzoda O‘rinova». Used so a search typed in Cyrillic finds
 * what is stored in Latin (lib/search.ts). е is «ye» at the start of a word and after a vowel or ъ/ь.
 */
export function toLatinText(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    const lower = ch.toLowerCase();
    let lat: string | undefined;
    if (lower === 'е') {
      const prev = text[i - 1]?.toLowerCase() ?? '';
      lat = !prev || !/[\p{L}]/u.test(prev) || VOWELS_CYR.includes(prev) || prev === 'ъ' || prev === 'ь' ? 'ye' : 'e';
    } else lat = TO_LATIN[lower];
    if (lat === undefined) {
      out += ch;
      continue;
    }
    if (ch !== lower && lat) {
      // Ш → «Sh», but «SH» inside an all-capitals word.
      const next = text[i + 1];
      const allCaps = next !== undefined && next !== next.toLowerCase();
      lat = allCaps ? lat.toUpperCase() : lat.charAt(0).toUpperCase() + lat.slice(1);
    }
    out += lat;
  }
  return out;
}
