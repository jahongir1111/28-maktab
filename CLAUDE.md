# CLAUDE.md — 28-MAKTAB

Claude Code shu papkada ochilganda bu faylni o‘zi o‘qiydi.

## Avval o‘qing (shu tartibda; qolgani — kerak bo‘lganda)

1. **`PROJECT_CONTEXT.md`** — loyiha, stek, ish joylari, buyruqlar, asosiy qoidalar (qisqa).
2. **`NEXT_TASKS.md`** — keyingi ishlar: egasining barcha topshiriqlari bitta ro‘yxatda.
3. Kerak bo‘lsa: `PROJECT_STATUS.md` (holat, saytdagi versiya), `TECHNICAL_DECISIONS.md` (qabul qilingan qarorlar —
   qayta muhokama qilinmaydi).

`PROGRESS.md`, `TEST_REPORT.md`, `CHANGELOG.md`, `KONTEKST.md`, `FEATURE_STATUS.md`, `KNOWN_ISSUES.md`, `AUDIT.md`,
`README.md` to‘liq o‘qilmaydi: `grep -n` bilan kerakli bo‘lim, keyin `Read` (offset/limit). Eski yozuvlar — `docs/archive/`.

## Tokenlarni tejash

- Har bir tool chaqiruvi butun kontekstni qayta o‘qiydi: bog‘liq bo‘lmagan buyruqlarni bitta chaqiruvga birlashtiring,
  bir faylni qayta o‘qimang, natijadan faqat keragini chiqaring (`grep`, `tail`, `cut`).
- Katta kod fayli (masalan `packages/core/src/services/chat.ts`, ~1600 qator) — avval `grep -n`, keyin faqat kerakli
  oraliq; butun repo bo‘ylab qidiruv — faqat zarur bo‘lsa.
- O‘zgartirish — `Edit` bilan faqat kerakli joy; ishlab turgan fayl to‘liq qayta yozilmaydi.
- Testlar: ish davomida faqat tegishli fayl (`npx vitest run src/test/<fayl>.test.ts`); to‘liq to‘plam va e2e — bosqich
  oxirida (ZIP/deploydan oldin) bir marta, fonda; logdan faqat xulosa qatorlari.
- Skrinshot va brauzer — faqat dizayn yoki saytni tekshirish kerak bo‘lganda.
- Javob qisqa va aniq; hisobotda faqat tegishli bo‘limlar.
- Egasining yangi topshirig‘i → `NEXT_TASKS.md` ga birlashtiriladi (takrorlarsiz); bajarilgani → `PROJECT_STATUS.md`,
  yangi qaror → `TECHNICAL_DECISIONS.md`.

## Ish tartibi

- Foydalanuvchi bilan **o‘zbek tilida (lotin)** gaplashing; kod va identifikatorlar inglizcha.
- Tugatishdan oldin: `npm run build`, `npm run typecheck`, `npm run lint`, `npm test` (test bazasi nomida `test`) va tegishli
  `npm run e2e:*`. Faqat haqiqatan ishga tushirilgan va o‘tgan tekshiruv PASS / VERIFIED deb yoziladi.
- Hisobot: BAJARILDI / O‘ZGARTIRILGAN FAYLLAR / YANGI FAYLLAR / DATABASE / API / SAYT / TELEGRAM / MOBILE / TEST NATIJALARI /
  QOLGAN ISHLAR / KEYINGI QADAM — faqat tegishlilari, qisqa.
- Bosqich oxirida yangilanadi: `PROJECT_STATUS.md`, `NEXT_TASKS.md`, `PROGRESS.md` (qisqa checkpoint, eng yangisi tepada),
  `CHANGELOG.md`, `TEST_REPORT.md`.
- Saytga (production) joylash — faqat egasining aniq ruxsati bilan.

## Hech qachon

- Token, API kaliti yoki parolni kodga, logga, hisobotga, ZIP’ga, javobga chiqarmang; `.env` commit qilinmaydi va ustidan
  yozilmaydi; kalitlar frontendga yuborilmaydi.
- `DROP DATABASE`, `TRUNCATE`, reset — faqat nomida `test` / `e2e` bo‘lgan bazalarda. `data/postgres`, migratsiyalar va
  ishlayotgan modullar o‘chirilmaydi; yangi migratsiya faqat qo‘shuvchi, xavfli qadamdan oldin zaxira + tiklash sinovi.
- `npm audit fix --force`, sababsiz paket yangilash, git tarixini o‘chirish — yo‘q.
- Soxta ma’lumot, soxta AI javobi, soxta to‘lov, soxta statistika, yolg‘on «Connected» holati — yo‘q.
- Ota-onani ism bo‘yicha avtomatik bog‘lash, maktabni avtomatik tasdiqlash, GPS’ni xodimlar yoki SUPER_ADMIN’ga ochish — yo‘q.
- Har ruxsat backendda tekshiriladi (yashirin tugma xavfsizlik emas).

Batafsil qoidalar — `KONTEKST.md`, 7-bo‘lim.
