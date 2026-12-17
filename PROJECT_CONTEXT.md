# PROJECT_CONTEXT — 28-Global maktab (qisqa, har sessiyada birinchi o‘qiladi)

> Batafsil: `KONTEKST.md` (to‘liq tavsif), `TECHNICAL_DECISIONS.md` (qarorlar), `PROJECT_STATUS.md` (holat),
> `NEXT_TASKS.md` (keyingi ishlar). Katta jurnallar (`PROGRESS.md`, `TEST_REPORT.md`, `CHANGELOG.md`) — faqat `grep`.

## Nima bu
- «28-Global maktab» (Global Maktab) — maktab platformasi: sayt https://28-globalmaktab.uz, Telegram botlar, Expo mobil
  ilova; bitta backend, ko‘p maktab (multi-tenant). Egasi va yaratuvchisi: Jahongir Rustamov (SUPER_ADMIN).
- Rollar: `super_admin` (platforma egasi), `admin` (direktor/ma’muriyat), `teacher`, `student`, `parent`.
- Til: foydalanuvchi bilan o‘zbekcha (lotin), kod va identifikatorlar inglizcha.

## Stek (monorepo)
- `packages/core` — Drizzle ORM, PostgreSQL, barcha servislar (`src/services/*`), migratsiyalar `packages/core/drizzle`
  (faqat qo‘shuvchi; hozir 0000–0052).
- `server` — Fastify 5, yo‘llar `server/src/routes/*`, realtime (`realtime.ts`), testlar `server/src/test/*` (vitest).
- `web` — React 19 + Vite + @tanstack/react-query + react-router + lucide-react; sahifalar `web/src/pages/*`,
  uslublar `web/src/styles/*` (tokenlar `--glass`, `--primary` …, light/dark).
- `bot` — grammY (hisob boti `account` + rol botlari). `mobile` — Expo (workspace emas; APK GitHub Actions’da).
- Tenant izolyatsiyasi: RLS (`app.school_id`, `app.platform`), FORCE RLS; `asPlatform`, `withSchool`, `currentTenant`.
  Yangi maktab jadvali: ENABLE RLS + `_tenant` + `_platform` siyosat + FORCE + `m28_app` GRANT (0049/0051 namunasi).

## Ish joylari (Claude muhiti)
- Ishchi nusxa: `/home/claude/src28/28-maktab` (node_modules shu yerda; testlar shu yerda).
- Git: `/home/claude/28-maktab`, branch `claude/ilova-22` (origin `jahongir1111/28-maktab`). O‘zgargan fayllar src28 →
  klonga ko‘chiriladi, commit, push. `mobile/**` o‘zgarsa push APK yig‘adi (`ilova-apk` branch, `.part00/.part01`).
- Deploy branch `sayt-yangilanish` (mahalliy `/tmp/sayt-branch`): `m28-yangilanish-NN.zip` + `m28-deployNN.sh` + SHA256SUMS.
- Bu bo‘limdagi va «Lokal test muhiti»dagi yo‘llar (src28, `/tmp/pg16`, `/home/claude/tools/pw`, `/tmp/auditscripts`) shu
  sessiya muhitiga tegishli. Yangi sessiyada: GitHub’dan `claude/ilova-22` klonlanadi (klonning o‘zi ishchi nusxa),
  `npm ci`; PostgreSQL va Playwright qayta o‘rnatiladi, buyruqlar — quyidagi «Lokal test muhiti».

## Lokal test muhiti
- Postgres 16 (pauzadan keyin to‘xtaydi):
  `su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/pg_ctl -D /tmp/pg16/data -o '-p 5434 -k /tmp/pg16' -l /tmp/pg16/log.txt start"`
- Unit (RLS): `TEST_DATABASE_URL=postgres://postgres@localhost:5434/maktab28_test TEST_BOT_DATABASE_URL=…/maktab28_bot_test npm test`
- Unit (forced, shared hosting kabi): `TEST_DATABASE_URL=postgres://m28_forced@localhost:5434/maktab28_forced_test TEST_EXPECT_ISOLATION=forced npm test -w server`
- Bitta fayl: `cd server && TEST_DATABASE_URL=… npx vitest run src/test/<fayl>.test.ts`
- E2E (`PLAYWRIGHT_MODULE=/home/claude/tools/pw/shim.mjs`, avval `npm run build`):
  chat `E2E_CHAT_DB=…/maktab28_chat_e2e npx tsx e2e/chat-e2e.mts`; AI `E2E_AI_DB=…/maktab28_ai_e2e npx tsx e2e/ai-e2e.ts`;
  smoke/modules/mobile/live `E2E_STACK_DB=…/maktab28_stack_e2e npx tsx e2e/stack-suites.mts smoke modules mobile live`.
  Ma’lum tebranish: modules «Hozir onlayn» soni — qayta yurgizilganda o‘tadi.

## Server (production)
- Eskiz cPanel `host9906` (Node ilova), PostgreSQL 13.23; cPanel `panel2.eskiz.uz:2083`; muddat 01.01.2027.
- Deploy usuli (faqat **egasining aniq ruxsati bilan**): my.eskiz.uz/hosting → «Boshqarish paneliga o‘tish» (SSO, egasi
  kirgan brauzerda) → cPanel’da JS bilan GitHub `sayt-yangilanish`dan yuklash (SHA tekshiruv) → Terminal:
  `bash -n ~/m28-deployNN.sh && (nohup bash ~/m28-deployNN.sh > /dev/null 2>&1 &)` → `~/m28-deployNN.log` → TAMOM.
  Skript: fayl + baza zaxirasi, yig‘ish, qayta ishga tushirish, tekshiruvlar. Update ZIP = `git diff 96a9a61..HEAD`
  dagi runtime fayllar (server/src, packages/core/src, packages/core/drizzle, web/src, web/public, bot/src; testsiz).

## O‘zgarmas qoidalar (qisqa; to‘liq — CLAUDE.md, KONTEKST.md 7-bo‘lim)
- Token/parol/kalit hech qayerga chiqarilmaydi; `.env` commit qilinmaydi. Parol, karta, kalitni Claude kiritmaydi;
  saqlangan parol bilan kirilmaydi (Eskiz SSO mumkin). To‘lov qilinmaydi.
- Baza reset/DROP faqat nomida `test`/`e2e` bo‘lgan bazalarda; migratsiyalar faqat qo‘shuvchi, xavfli qadamdan oldin zaxira.
- Soxta ma’lumot/AI/to‘lov/statistika yo‘q; faqat haqiqatan ishga tushirilgan tekshiruv PASS/VERIFIED.
- Bolalar xavfsizligi: o‘quvchi qatnashgan suhbat yashirilmaydi; yashirin kamera yo‘q; ota-onani ism bo‘yicha avtomatik
  bog‘lash, maktabni avtomatik tasdiqlash, GPS’ni xodim/SUPER_ADMIN’ga ochish — yo‘q.
- Har ruxsat backendda tekshiriladi. Ishlab turgan funksiya ruxsatsiz qayta yozilmaydi/o‘chirilmaydi.
- Foydalanuvchi afzalligi: loyiha ustida ishlaganda — limit tugashidan oldin eng so‘nggi ZIP yuboriladi.
