# CLAUDE.md — 28-MAKTAB

Claude Code shu papkada ochilganda bu faylni o‘zi o‘qiydi. To‘liq kontekst (nima qilingan, holat, keyingi qadam) —
**`KONTEKST.md`**, oxirgi checkpoint va *Next exact task* — **`PROGRESS.md`**.

- Foydalanuvchi bilan **o‘zbek tilida (lotin)** gaplashing; kod va identifikatorlar inglizcha.
- Boshlashdan oldin: `KONTEKST.md`, `PROGRESS.md`; kerak bo‘lsa `FEATURE_STATUS.md`, `KNOWN_ISSUES.md`, `AUDIT.md`.
- Tugatishdan oldin: `npm run build`, `npm run typecheck`, `npm run lint`, `npm test` (test bazasi nomida `test`) va tegishli
  `npm run e2e:*`. Faqat haqiqatan ishga tushirilgan va o‘tgan tekshiruv PASS / VERIFIED deb yoziladi.
- Hisobot: BAJARILDI / O‘ZGARTIRILGAN FAYLLAR / YANGI FAYLLAR / DATABASE / API / SAYT / TELEGRAM / MOBILE / TEST NATIJALARI /
  QOLGAN ISHLAR / KEYINGI QADAM; `PROGRESS.md` va `CHANGELOG.md` yangilanadi.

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
