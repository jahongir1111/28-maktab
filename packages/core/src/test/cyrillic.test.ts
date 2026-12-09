import { describe, expect, it } from 'vitest';
import { latinLeftovers, toCyrillic } from '../i18n/cyrillic.js';

/** Lotin → kirill: imlo qoidalari va o‘zlashma so‘zlar (lug‘at tayyorlash vositasi). */
describe('toCyrillic', () => {
  const cases: [string, string][] = [
    ['Tez orada qo‘shiladi', 'Тез орада қўшилади'],
    ['O‘zbekiston, Toshkent', 'Ўзбекистон, Тошкент'],
    ['Ma’muriyat', 'Маъмурият'],
    ['E’lonlar', 'Эълонлар'],
    ['ta’lim va san’at', 'таълим ва санъат'],
    ['yo‘q, bo‘yicha, Ro‘yxatdan o‘tish', 'йўқ, бўйича, Рўйхатдан ўтиш'],
    ['g‘olib, to‘lov, so‘m', 'ғолиб, тўлов, сўм'],
    ['Xush kelibsiz! Chiqish', 'Хуш келибсиз! Чиқиш'],
    ['Imtihon va testlar', 'Имтиҳон ва тестлар'],
    ['ega, ekran, poeziya, aeroport', 'эга, экран, поэзия, аэропорт'],
    ['yer, yetti, Yevropa', 'ер, етти, Европа'],
    ['yordam, kimyo, tayyor, ayol', 'ёрдам, кимё, тайёр, аёл'],
    ['Biologiya, iyun, iyunda', 'Биология, июнь, июнда'],
    ['16-noyabr, sentyabrda', '16-ноябрь, сентябрда'],
    ['parol, parolni, Profil, rol', 'пароль, паролни, Профиль, роль'],
    ['funksiyalar, integratsiya, kompyuterda, obyekt', 'функциялар, интеграция, компьютерда, объект'],
    ['ketsa, o‘tsa', 'кетса, ўтса'],
    ['Is’hoq', 'Исҳоқ'],
    ['YANGI TEST REJALASHTIRILDI', 'ЯНГИ ТЕСТ РЕЖАЛАШТИРИЛДИ'],
    ['TEST BOSHLANDI', 'ТЕСТ БОШЛАНДИ'],
    ['Telegram akkauntini bog‘lash', 'Telegram аккаунтини боғлаш'],
    ['Telegram’ga, PDF’dan, Excel’ni', 'Telegram’га, PDF’дан, Excel’ни'],
    ['28-Global maktab ishlayapti', '28-Global maktab ишлаяпти'],
    ['28-Global maktabga xush kelibsiz', '28-Global maktabga хуш келибсиз'],
    ['Premium boshqaruvi', 'Премиум бошқаруви'],
    ['Ziyo AI yordamchi', 'Зиё AI ёрдамчи'],
    ['{n} daqiqa qoldi', '{n} дақиқа қолди'],
    ['Salom, <b>{name}</b>!', 'Салом, <b>{name}</b>!'],
    ['Havola: https://28maktab.uz/app/premium', 'Ҳавола: https://28maktab.uz/app/premium'],
    ['Email: info@maktab.uz, bot @user28_cod_bot', 'Email: info@maktab.uz, бот @user28_cod_bot'],
    ['`.env` faylida TELEGRAM_BOT_TOKEN', '`.env` файлида TELEGRAM_BOT_TOKEN'],
    ['Ota-ona va o‘qituvchi', 'Ота-она ва ўқитувчи'],
    ['Shahar, mehnat, Hisobot', 'Шаҳар, меҳнат, Ҳисобот'],
    ['«Saqlash» tugmasi', '«Сақлаш» тугмаси'],
    ['iPhone, YouTube, ChatGPT', 'iPhone, YouTube, ChatGPT'],
  ];
  it.each(cases)('%s', (lat, cyr) => {
    expect(toCyrillic(lat)).toBe(cyr);
  });

  it('finds Latin words left in a text (names and abbreviations are fine)', () => {
    expect(latinLeftovers('Сақлаш Telegram PDF iPhone')).toEqual([]);
    expect(latinLeftovers('Сақлаш tugmasi')).toEqual(['tugmasi']);
  });
});

describe('toCyrillicText (whole screens)', () => {
  it('writes the interface in Cyrillic', async () => {
    const { toCyrillicText } = await import('../i18n/cyrillic.js');
    expect(toCyrillicText('Dars jadvali')).toBe('Дарс жадвали');
    expect(toCyrillicText('Bugun 3 ta dars bor')).toBe('Бугун 3 та дарс бор');
    expect(toCyrillicText('O‘quvchilar ro‘yxati')).toBe('Ўқувчилар рўйхати');
    expect(toCyrillicText('Дарс жадвали')).toBe('Дарс жадвали');
  });

  it('keeps logins, codes, passwords, file names, usernames, links and HTML entities as written', async () => {
    const { toCyrillicText } = await import('../i18n/cyrillic.js');
    expect(toCyrillicText('Login: aliyev.jasur')).toBe('Логин: aliyev.jasur');
    expect(toCyrillicText('Vaqtinchalik parol: kitob2026')).toMatch(/^Вақтинчалик пароль: kitob2026$/);
    expect(toCyrillicText('Kod: AB12cd')).toBe('Код: AB12cd');
    expect(toCyrillicText('hisobot.xlsx yuklandi')).toBe('hisobot.xlsx юкланди');
    expect(toCyrillicText('Bot: @maktab28_bot')).toBe('Бот: @maktab28_bot');
    expect(toCyrillicText('Sayt: https://28maktab.uz/app')).toBe('Сайт: https://28maktab.uz/app');
    expect(toCyrillicText('Savol &amp; javob &quot;tez&quot;')).toBe('Савол &amp; жавоб &quot;тез&quot;');
    // A class letter is part of the reading text: «5-А синф».
    expect(toCyrillicText('5-A sinf')).toBe('5-А синф');
  });

  it('leaves texts that are not Uzbek alone', async () => {
    const { toCyrillicText } = await import('../i18n/cyrillic.js');
    expect(toCyrillicText('Read the text and answer the questions')).toBe('Read the text and answer the questions');
    expect(toCyrillicText('Homework: write a letter to your friend')).toBe('Homework: write a letter to your friend');
    expect(toCyrillicText('Telegram orqali yuborildi')).toBe('Telegram орқали юборилди');
  });
});
