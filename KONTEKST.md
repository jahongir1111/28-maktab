# 28-MAKTAB — yangi chat uchun kontekst

> **2026-12-17:** bu fayl — batafsil, qisman eskirgan tavsif (quyidagi «Holat sanasi» — 2026-11-17). Joriy qisqa
> kontekst — `PROJECT_CONTEXT.md`, holat — `PROJECT_STATUS.md`, qarorlar — `TECHNICAL_DECISIONS.md`, keyingi ishlar —
> `NEXT_TASKS.md`. 7-bo‘lim (qoidalar) amalda.

Holat sanasi: **2026-11-17**. Oxirgi commit — **`1a6251b`** (52-commit, `main`). Undan keyingi ish — master prompt
«TELEGRAM BOTLAR, PREMIUM OBUNA, ONLAYN DARSLAR VA TESTLAR» ning **1–4-bosqichlari** va «PREMIUM OBUNA, FOYDALANUVCHI ID
ORQALI BOSHQARUV VA BARCHA TELEGRAM BOTLARI» topshirig‘i, «ULTIMATE MASTER PROMPT» ning 1-bosqichi (test xabarlari,
ADMIN standart davomiyligi, ADMIN saytda Premium boshqaradi, ikki bot modeli, Register), **ko‘p maktabli tizim** (tenant,
RLS) va **«JONLI EFIR, OTA-ONALAR MAJLISI, PREMIUM VA LIVE LOCATION»** (LiveKit, yozuvlar, 3 kunlik sinov, joylashuv
sessiyasi — `docs/LIVE.md`) — commit qilinmagan: kod ZIP’da (`28-maktab-hammasi-…zip`). ULTIMATE promptning keyingi
bosqichlari: uz-Latn + uz-Cyrl, dizayn. Batafsil — `PROGRESS.md` (birinchi CHECKPOINT) va `CHANGELOG.md`.

> **Yangi chatda:** shu faylni va loyiha ZIP’ini (`28-maktab-hammasi.zip`) biriktiring, keyin yozing:
> «KONTEKST.md ni o‘qi, PROGRESS.md dagi *Next exact task* dan davom et». Oldingi chatning ish muhiti (papkalar, test
> bazasi, yordamchi skriptlar) yangi chatga o‘tmaydi — kod faqat ZIP’da va sizning kompyuteringizda.
>
> ZIP’da git tarixi yo‘q. To‘liq tarix (barcha commitlar) — `28-maktab-git.bundle`: `git clone 28-maktab-git.bundle 28-maktab`.
> Birinchi commit (`bba4522`) ZIP’dan tiklangan, ya’ni bu tarix GitHub’dagi `main` ning davomi bo‘lmasligi mumkin. GitHub’ga
> faqat **yangi branch** sifatida yuklang: `git remote add github https://github.com/jahongir1111/28-maktab.git`, so‘ng
> `git push github main:claude-2026-11-12`. `main` ustidan majburan yozmang (`--force` ishlatmang).

---

## 1. Foydalanuvchi va ish tartibi

- Javoblar **o‘zbek tilida (lotin)**; kod, identifikatorlar va texnik nomlar — inglizcha.
- Kompyuter: **Windows + Git Bash**, papka `C:\Users\ASUS\OneDrive\Desktop\28-maktab-toliq-loyiha1\28-maktab`.
- GitHub: `jahongir1111/28-maktab` (private) — bulut muhitidan **push bloklangan edi**; kod ZIP orqali yetkaziladi.
- Bosqichma-bosqich ishlash; har bosqich oxirida halol hisobot (§40 formati):
  **BAJARILDI / O‘ZGARTIRILGAN FAYLLAR / YANGI FAYLLAR / DATABASE / API / SAYT / TELEGRAM / MOBILE / TEST NATIJALARI
  (Passed / Failed / Not run) / QOLGAN ISHLAR / KEYINGI QADAM**. `PROGRESS.md` — §39 formatida (Completed / In progress /
  Blocked / Not started / Changed files / Tests passed / Tests failed / Next exact task).
- Modul faqat UI + endpoint + DB + validatsiya + ruxsat + xato/loading/empty holatlari + test + hujjat bo‘lsa «tayyor»;
  aks holda **PARTIAL**. Tekshirilmagan narsa hech qachon PASS/VERIFIED deb yozilmaydi.
- Asosiy topshiriq: «28-MAKTAB — ULTIMATE COMPLETE MASTER PROMPT» (0–42 bo‘limlar). Bo‘lim raqamlari (§21, §17…) shundan.

## 2. Loyiha tuzilmasi

| Papka | Nima |
|---|---|
| `web/` | Sayt — React 19 **JSX** + Vite; Liquid Glass uslubi (`styles/glass.css`, `styles/modules.css`) |
| `server/` | API — Fastify 5 (`src/routes/*`), sessiya (cookie) + mobil uchun bearer token, CSRF |
| `bot/` | Telegram — grammY: 4 rol boti (admin, teacher, student, parent; bitta `TELEGRAM_BOT_TOKEN` bilan ham ishlaydi) + 5-bot — yordam boti + **platforma boti** (`platform-bot.ts`, alohida token) |
| `mobile/` | Expo SDK 57, expo-router — **native** ilova (PWA emas), alohida `package-lock.json` |
| `packages/core` | Drizzle 0.45 + PostgreSQL: sxema, migratsiyalar (`drizzle/0000…0022`), servislar, ruxsatlar (`services/access.ts`) |
| `packages/tokens` | Dizayn tokenlari (sayt va ilova uchun) |
| `scripts/`, `e2e/`, `deploy/`, `Dockerfile` | ishga tushirish, brauzer/bot testlari, Docker + Caddy, zaxira skripti |

- Sayt, botlar va ilova **bitta backend va bitta bazada** ishlaydi (botlar `packages/core` servislarini chaqiradi — ruxsatlar
  sayt bilan bir xil kod; bu qaror saqlangan, KI-08).
- Rollar: `admin`, `teacher`, `student`, `parent` (maktab) va **`super_admin`** (platforma egasi). DIRECTOR alohida rol emas.
  `requireUser` — faqat maktab rollari (super_admin’ga 403), `requireAnyUser` — hammasi.
- Ishga tushirish: `npm install` → **`npm run dev`** (ichki PostgreSQL `data/postgres`, migratsiyalar o‘zi qo‘llanadi);
  `npm run hammasi` (+ mobil ilova, QR); `npm run tekshir` (sozlamalar, Telegram, AI tekshiruvi); `./kalit.sh` (kalit kiritish).
  Git Bash skriptlari: `sayt.sh`, `bot.sh`, `ilova.sh`, `sayt-bot.sh`, `hammasi.sh`.
- ZIP’lar: `npm run package:apps` → `dist-packages/` da 5 ta: `hammasi`, `sayt-va-bot`, `sayt`, `bot`, `ilova` (`.env` va
  `data/` hech qachon kirmaydi).

## 3. Nima qilingan

**Avvalgi bosqichlar (2026-10-20 … 11-05):** 4 rol boti + yordam boti (bitta token bilan ham ishlaydi); sayt (4 rol
kabineti); Excel/CSV/PDF(AI) import — oldindan ko‘rish, tasdiqlash, tuzatish, orqaga qaytarish; loginlar `familiya.ism`
(2026-11-17 dan maktab `ism.familiya` ni tanlashi mumkin; o‘quvchilar uchun umumiy boshlang‘ich parol — faqat xesh),
vaqtinchalik parollar (faqat xesh, muddatli), login varaqalari PDF; sinflar, guruhlar va bo‘linishlar, dars jadvali va
ziddiyatlar; uy vazifasi va javoblar; mavzular + PDF; sertifikatlar; hisobotlar PDF; e’lonlar, bildirishnomalar (sayt +
Telegram), jonli yangilanish (SSE); «Ziyo» AI — Claude, ChatGPT, Gemini, Groq (zaxira tartibi, bepul Gemini limitlari);
Premium — faqat @super_adminuz_bot orqali (karta o‘tkazmasi, chek, ADMIN yoki Super Admin tasdig‘i; shlyuzlar yo‘q;
Super Admin foydalanuvchi ID orqali bepul beradi, uzaytiradi, muddatini o‘zgartiradi, bekor qiladi), tasdiqlash —
Telegram (@user28_cod_bot) yoki SMS (Eskiz); 1 oy 25 000, 2 oy 45 000, 1 yil 240 000,
3 yil 600 000 so‘m; bepul — oxirgi 3 kunlik baholar va davomat, Premium — 3 oygacha tarix; ota-onaga jonli joylashuv
(rozilik bilan); monitoring, zaxira nusxa + tiklash sinovi; `npm run dev` ichki PostgreSQL bilan; ZIP’lar.

**2026-11-12 … 13 — master prompt «TELEGRAM BOTLAR, PREMIUM, ONLAYN DARSLAR VA TESTLAR» (commit qilinmagan, ZIP’da):**
1) `@user28_cod_bot` orqali Telegram bog‘lash (migratsiya 0020, kod saytga/ilovaga kiritiladi); 2) Premium faqat
`@super_adminuz_bot` orqali, Payme/Click/Uzcard/Humo olib tashlandi (0021); 3) **onlayn darslar** (0022): video yuklash
(MP4/WebM, oqim bilan, kvota), YouTube/video havola, jonli dars havolasi, materiallar, saytda o‘z pleeri (Range),
ilovada `expo-video`, holat serverda (Asia/Tashkent), video kutubxona, Telegram «ONLAYN DARS» (50 MB gacha — video).
4) **fayldan testlar** (0023): DOCX/PDF/XLSX/CSV/TXT → savollar, har savol tekshiriladi, DOCX rasmlari, rejalashtirish
(boshlanguncha yopiq, vaqtida ochiladi, o‘zi yopiladi), Telegram «YANGI TEST REJALASHTIRILDI», ilovada oflayn javoblar.

**2026-11-16 — Premium’ni ID orqali boshqarish va barcha botlar (commit qilinmagan, ZIP’da):** Super Admin paneli
@super_adminuz_bot’da (ichki ID yoki Telegram ID bilan topish, username emas; bepul `ADMIN_GRANTED`, uzaytirish, muddatni
o‘zgartirish, sababli bekor qilish, tarix `premium_events` (0024), audit, obunalar, arizalar, cheklar, statistika, tariflar,
karta, botlar holati); ikki marta bajarilmaydi; sayt va ilovada «Sizning ID raqamingiz» va «bepul» belgisi; `npm run dev`
har botni alohida ko‘rsatadi; 6 bot E2E (`e2e:all-bots`) va `npm run dev` / Ctrl+C / qayta ishga tushish sinovi.

**2026-11-11 — `df23371`:** to‘liq audit (`AUDIT.md`, `ARCHITECTURE.md`, `KNOWN_ISSUES.md`, `IMPLEMENTATION_PLAN.md`,
`PROGRESS.md`), `/health`, kirish auditi, SEO (robots, sitemap), Groq kalitini niqoblash.

**2026-11-12 — ULTIMATE prompt modullari:**

| Commit | Nima |
|---|---|
| `289afb5` | migratsiya 0017: testlar, kutubxona, maktab arizalari, platforma egasi, baho turlari, davomat izohi |
| `d09bdd9` | migratsiya 0018 + backend: karta to‘lovi (chek → ADMIN), bog‘lash arizalari, onlayn darslar, SUPER_ADMIN, platforma boti, bildirishnoma sozlamalari |
| `3f088b6` | sayt sahifalari: testlar, kutubxona, onlayn darslar, karta to‘lovi, bog‘lash arizalari, SUPER_ADMIN paneli, ochiq sahifalar, til tanlash, jurnal yangiliklari |
| `acb7e90` | Telegram: rol botlarida testlar, onlayn darslar, kutubxona (fayl chatga), Premium; ADMIN botida karta to‘lovlari; platforma boti testlari |
| `0c22ecc` | mobil: testlar (taymer, avtosaqlash), onlayn darslar, kutubxona, chek yuklash, farzand testlari, sozlamalar, til, SUPER_ADMIN bosh sahifasi |
| `f84eb53` | migratsiya 0019: sertifikat raqami + QR tekshiruvi; XLSX/CSV eksport; tarif nomi/muddati/imkoniyatlari |
| `1a6251b` | regressiya topgan xatolar tuzatildi + barcha hujjatlar |

Batafsil: `CHANGELOG.md` (2026-11-12), `FEATURE_STATUS.md`, `TEST_REPORT.md` §9.

## 4. Hozirgi holat

| Modul | Holat |
|---|---|
| Testlar/imtihonlar (4 xil savol, taymer, server baholaydi, qo‘lda baholash) | VERIFIED (sayt, ilova; botda ro‘yxat/natija) |
| Kutubxona | VERIFIED |
| Onlayn darslar: video yuklash/YouTube/jonli havola, materiallar, pleer (sayt + ilova), kutubxona, «ONLAYN DARS» Telegram | VERIFIED (Telegram — lokal o‘rinbosar; telefon — Expo web eksporti) |
| Telegram bog‘lash (`@user28_cod_bot`) va Premium (`@super_adminuz_bot`) | VERIFIED (lokal Bot API o‘rinbosari) |
| Karta orqali to‘lov (§21): chek → ADMIN tasdiqlaydi / sabab bilan rad, ikki marta tasdiqlanmaydi, audit | VERIFIED (sayt, ADMIN boti, ilova) |
| Bog‘lash arizasi (§17) — faqat ADMIN tasdig‘i, ism bo‘yicha avtomatik emas | VERIFIED |
| Jurnal: «Erta ketdi» + izoh, chorak/yarim yillik/yillik baho, o‘zgartirish sababi | VERIFIED |
| Sertifikat raqami + QR (`/verify/<kod>`, qisqa ism, noindex, to‘xtatiladi) | VERIFIED |
| Eksport XLSX/CSV (foydalanuvchilar parolsiz, baholar, davomat; audit) | VERIFIED |
| SUPER_ADMIN paneli + platforma boti (faqat sozlangan chat, ikkinchi «Ha») | VERIFIED (lokal Telegram o‘rinbosari) |
| Ochiq sahifalar (About, Features, Pricing, FAQ, Contact, Privacy, Terms, maktab arizasi) | VERIFIED (Terms/Privacy — beta matn) |
| Til tanlash | uz-Latn (manba) va uz-Cyrl — to‘liq; 265 til katalogi, en/ru/ar — qisman (foiz bilan) — VERIFIED (`e2e:i18n`) |
| Mobil ilova | VERIFIED Expo web eksportida (telefon o‘lchamidagi brauzer) · haqiqiy telefon va EAS yig‘ma — BLOCKED |
| Ko‘p maktab (tenant: `schools`, `school_id`, Row Level Security) | **VERIFIED** (2026-11-16) — `docs/MULTI_SCHOOL.md`; SUPER_ADMIN faollashtiradi/to‘xtatadi |
| Jonli efir (LiveKit), «Jonli efir» bo‘limi (sayt va ilovada rejalashtirish), yozib olish, ota-onalar majlisi, 10/15 daqiqa oldin eslatmalar, 3 kunlik Premium sinov, joylashuv sessiyasi | **VERIFIED** (2026-11-17, `docs/LIVE.md`) — haqiqiy video/ovoz oqimi **BLOCKED** (LiveKit binari va Go modullari yuklab bo‘lmadi; KI-29) |
| Ilova yopiq bo‘lsa ham joylashuv (doimiy bildirishnoma, sessiya oxirida yoki ota-ona pauzasida to‘xtaydi) | IMPLEMENTED — haqiqiy telefonda sinalmagan (KI-30) |
| **Joylashuv 2026-12** (2026-12-01): rozilik ulashishni o‘zi yoqadi, **faqat bog‘langan ota-ona** to‘xtatadi/qayta yoqadi; maktab hududidan ishonchli chiqish (ketma-ket 2 aniq nuqta, `uncertain`) → **sinf rahbari HA / YO‘Q** (sayt «Hududdan chiqishlar», ilova, Telegram) → ota-onaga PDF matnlari, qaror auditda; **haqiqiy batareya** (`expo-battery`, Battery API); 30 daqiqa jim telefon xabari; hudud o‘zgarishlari tarixi; migratsiya 0040 | **VERIFIED** (server/bot testlari, e2e premium/live/mobile) — haqiqiy telefonda sinalmagan (KI-56, KI-58) |
| Mobil ilovani GitHub Actions’da yig‘ish (Android APK/AAB; iOS — EAS) — `.github/workflows/ilova-build.yml`, `mobile/README.md`; kod — `jahongir1111/28-maktab` (`main`, PR #1 qo‘shilgan) | **VERIFIED** (2026-11-17: GitHub’da APK yig‘ildi — run #2 va `main` dagi avtomatik run #5) — telefonda o‘rnatib sinalmagan; `main` ga push → APK avtomatik |
| O‘quvchilar hisoblari: login qoidasi `familiya.ism` / `ism.familiya`, umumiy boshlang‘ich parol (faqat xesh, vaqtinchalik), hali kirmaganlarga qo‘llash — «Maktab va sozlamalar»; migratsiya 0030 | **VERIFIED** (2026-11-17: `student-accounts.test.ts` 4/4, e2e live +16 tekshiruv) |
| Serverga (VPS) o‘rnatish: `deploy/ornatish.sh`, ko‘chirish `deploy/kochirish.sh`, qo‘llanma `docs/VPS.md`; Docker PostgreSQL 18 | **VERIFIED** GitHub Docker sinovida (2026-11-18, run #3) — haqiqiy VPS va domen hali sinalmagan; mobil ilova shu serverga (`https://28maktab.uz`) ulanadi |
| Chat (ota-ona ↔ o‘qituvchi, xodimlar, ma’muriyat ↔ hamma) | VERIFIED (2026-11-25) — sinf/guruh/maktab chatlari, fayl biriktirish yo‘q |
| **Sinf rahbari o‘qituvchi kartasidan** (2026-12-01, kech): sayt «Foydalanuvchilar» → o‘qituvchi ismi → sinfni tanlash → «Sinf rahbari qilish» (band sinf — «Almashtirish» tasdig‘i); ilova «Hisoblar» → o‘qituvchi → «Sinf rahbari qilish» → sinfni bosish; «Ozod qilish»; faqat faol o‘qituvchi; yangi/avvalgi rahbarga xabar, audit `class.homeroom` — `services/homeroom.ts`, `GET/POST /api/admin/teachers/:id/homeroom`, `DELETE …/homeroom/:classId` | **VERIFIED** (`homeroom-presence.test.ts`, e2e modules + mobile) |
| **«Hozir onlayn»** (2026-12-01, kech): sayt/ilovani ochib turgan kirgan odamlar soni — jonli oqimlardan; har sahifa yuqori panelida (hamma rollar), ma’muriyat panelida rollar va sayt/ilova bo‘yicha, platforma egasida maktablar bo‘yicha, ochiq sahifalarda bitta son; `presence` SSE hodisasi — `server/src/realtime.ts`, `GET /api/presence`, `GET /api/public/online`; cheklovlar KI-61 | **VERIFIED** (`homeroom-presence.test.ts`, e2e modules + mobile + crawl) |
| Guruh arxivi, push, ovozli AI, parolni o‘zi tiklash, 2FA, Face ID, kutubxona page-flip reader, mamlakat sozlamalari, hudud poligoni | NOT IMPLEMENTED |

## 5. Testlar (oxirgi natijalar)

- **2026-12-01 (14-bosqich, joylashuv / sinf rahbari / batareya):** `npm test` **174 / 269 / 67**; e2e smoke 106, modules 205,
  live 99, mobile 208, premium 133, security 44, web 119, i18n 28, groups 114, import 37, phase4 26, exam-files 61,
  telegram 13, chat 40, resilience 18, bots 31/31, all-bots 16, ai 22/22, live-media 54, crawl 654 — 0 muammo; APK run #61.
  `TEST_REPORT.md` §32.

- **2026-11-17 (jonli efir bosqichi va davomi):** `npm test` **411/411** (core 145, server 204, bot 62); E2E live 80,
  mobile 179, smoke 97 (0 muammo), modules 172, bots 31, web 119, groups 114, import 37, phase4 26, resilience 18, ai 21,
  premium 97, telegram 13, exam-files 60, all-bots 16, load — hammasi 2xx; migratsiya 0025 → 0029 16/16 (30 ta),
  bitta maktab rejimi 5/5. `TEST_REPORT.md` §13–15.

- **2026-11-13 (3-bosqich):** `npm test` **325/325** (core 102, server 170, bot 53); E2E modules 156, mobile 91, bots 31,
  web 119, groups 114, import 37, phase4 26, resilience 18, ai 21, smoke 97, premium 74, telegram 13, load — hammasi 2xx;
  migratsiya 0021 → 0022 ma’lumotli bazada 10/10. Batafsil — `TEST_REPORT.md` §10. Quyida — 2026-11-12 holati.

- `npm test` → **304/304** (core 100, server 157, bot 47). Test bazasi nomida `test` bo‘lishi shart (`TEST_DATABASE_URL`,
  `TEST_BOT_DATABASE_URL`); E2E bazalari nomida `e2e`.
- E2E (production build’da): modules **138/138**, mobile **67/67**, bots 30/30, ai 21/21, web 119/119, groups 114/114,
  import 37/37, phase4 26/26, resilience 18/18, smoke 97/97, premium 54/54, `npm run dev` 23/23 + band portlar 3/3, load — hammasi 200.
- Yangi E2E: `npm run e2e:modules` (server ishlab turganda; `E2E_BASE`, `E2E_ADMIN_LOGIN/PASSWORD`, `E2E_OWNER_LOGIN/PASSWORD`),
  `npm run e2e:mobile` (`expo export --platform web` + `E2E_API`, `E2E_MOBILE_DIST`). Ikkalasi har ekranda gorizontal
  toshib ketish va «NaN / undefined / null» ni, `e2e:modules` bosilgan tugma kontrastini (≥ 3:1) ham tekshiradi.
- Migratsiyalar ma’lumoti bor bazada sinalgan (0016 → 0019: hamma yozuv saqlandi).
- **Sinalmagan (bu muhitda imkonsiz):** haqiqiy Telegram, AI kalitlari, SMS, telefon, Windows, Docker image, Replit.

**Regressiyada topilgan va tuzatilgan xatolar (takrorlamang):**
1. Kartalarga `transform-style: preserve-3d` qo‘yilsa, egilgan kartadagi tugma bosilmaydi (Chromium hit-test) — olib tashlangan.
2. `.seg` bosilgan tugmasi rangsiz bo‘lsa — oq ustida oq; endi standart fon bor (`app.css`).
3. Telegram’da bitta tugma bosilishiga **bir martadan ortiq** `answerCallbackQuery` qilinmaydi.
4. Maydon nomlarini tekshiring (`file.size`, `sizeBytes` emas) — E2E «NaN» ni ushlaydi.

## 6. Muhim qarorlar

- **Premium faqat @super_adminuz_bot orqali** (2026-11-12 master topshiriq §3): karta o‘tkazmasi, chek, ADMIN/SUPER_ADMIN
  tasdig‘i yoki sababli rad; idempotent, audit; Payme/Click/Uzcard/Humo va ularning sozlamalari olib tashlangan.
- **Ikki bot:** @user28_cod_bot (`TELEGRAM_BOT_TOKEN`) faqat tasdiqlash; @super_adminuz_bot (`TELEGRAM_ADMIN_BOT_TOKEN`)
  faqat Premium. Tokenlar almashtirilmaydi.
- **SUPER_ADMIN** sozlamadan yaratiladi: `SUPER_ADMIN_LOGIN`, `SUPER_ADMIN_PASSWORD`, `SUPER_ADMIN_NAME` (kodda parol yo‘q).
  Maktab foydalanuvchilari, baholar, davomat, GPS — **403**; maktab ro‘yxatida ko‘rinmaydi.
- **Platforma boti** — alohida token: `TELEGRAM_ADMIN_BOT_TOKEN` + `TELEGRAM_ADMIN_CHAT_ID` (maktabning `BOT_ADMIN_TOKEN`
  boti bilan adashtirmang). Mavjud 5 ta bot birlashtirilmaydi va o‘chirilmaydi.
- Mobil ilovada PDF 2 daqiqalik havola bilan ochiladi (`POST /api/library/:id/ticket`; server xotirasida — bitta jarayon).
- Eksportda parol, xesh, vaqtinchalik parol hech qachon chiqmaydi; CSV’da formula zararsizlantiriladi.
- API yo‘llari: 236 ta (`AUDIT.md` §4).

## 7. Qat’iy qoidalar (har doim)

- **Sirlar:** API kalitlari, tokenlar, parollar hech qachon kodga, logga, hisobotga, ZIP’ga, chatga chiqmaydi; faqat
  `.env` / server tomonida; frontendga yuborilmaydi. Foydalanuvchining haqiqiy Telegram tokenlari oldingi chatda
  berilgan — **hech qachon takrorlanmaydi**. ZIP va commitlarda haqiqiy bot ID’lari (tokenning «:» dan oldingi qismi)
  ham bo‘lmasligi kerak — yetkazishdan oldin skanerlanadi. Direktor paroli hech qayerda bo‘lmasin; testlarda faqat
  TEST-ONLY qiymatlar.
- **Ma’lumot:** `DROP DATABASE`, `TRUNCATE`, reset — faqat nomida `test`/`e2e` bo‘lgan bir martalik bazalarda.
  `data/postgres`, mavjud `.env` fayllar, migratsiyalar, ishlayotgan modullar o‘chirilmaydi/ustidan yozilmaydi.
  Migratsiyalar faqat qo‘shuvchi; xavfli o‘zgarishdan oldin zaxira + tiklash sinovi.
- `npm audit fix --force` ishlatilmaydi; paketlar sababsiz yangilanmaydi; keraksiz `.env` yaratilmaydi; bir bot uchun
  bitta polling jarayoni; foydalanuvchi nomidan hech qanday to‘lov yoki pullik servis yo‘q.
- Soxta ma’lumot, soxta AI javobi, soxta to‘lov, soxta statistika, «Connected» deb yolg‘on holat — yo‘q.
- Ota-onani ism bo‘yicha avtomatik bog‘lamaslik; maktabni avtomatik faollashtirmaslik; AI rasmiy baho/davomatni
  o‘zgartirmaydi; biometrika standart o‘chiq; GPS’ga xodimlar va SUPER_ADMIN avtomatik kira olmaydi.
- **Joylashuv (egasining qarori, 2026-12-01, Ultimate PDF §18–21):** 2026-12 roziligidan keyin o‘quvchi ulashishni to‘xtata
  olmaydi — faqat bog‘langan ota-ona pauza qiladi/qayta yoqadi; o‘quvchi ulashish yoqilganini doim ko‘radi (yashirin
  kuzatuv yo‘q), faqat oxirgi nuqta saqlanadi. Eski roziliklar o‘z va’dasida (o‘quvchi to‘xtata oladi). Sinf rahbari faqat
  o‘z sinfi o‘quvchisining **chiqish nuqtasini** ko‘radi (joriy joylashuvni emas); qarori audit qilinadi, GPS hodisasining
  o‘zi «qochdi» deb belgilamaydi. Batareya — faqat telefonning o‘z qiymati, taxmin yo‘q.
- Yashirin tugma xavfsizlik emas — har ruxsat backendda tekshiriladi.

## 8. Qolgan ishlar va keyingi qadam

**Keyingi aniq vazifa (2026-12-01, kech — 15-bosqichdan keyin):** kutubxona page-flip reader (Ultimate PDF §25): reja —
qo‘shuvchi migratsiya `0041` (`library_favorites`, `library_progress`, `library_bookmarks`, RLS bilan), `pdfjs-dist` bilan
saytda ikki sahifali / telefonda bir sahifali o‘quvchi, bookmark, sevimlilar, «qayerda to‘xtadim». Bu ZIP’da hali yo‘q.
Egasi: yangi APK’da «Hisoblar» → o‘qituvchi → «Sinf rahbari qilish»ni va «Hozir onlayn»ni telefonda ko‘radi.

**Oldingi keyingi aniq vazifa (2026-12-01):** egasi yangi APK’ni ikki telefonga o‘rnatib joylashuv, pauza, batareya va sinf
rahbari HA/YO‘Q oqimini `docs/LIVE.md` 10-bo‘lim (12–14-qatorlar) bo‘yicha sinaydi. Keyin Ultimate PDF bo‘shliqlari:
kutubxona page-flip reader (reading_progress, bookmark, sevimlilar), sinf/guruh/maktab chatlari va fayl biriktirish,
push (Firebase kaliti kerak), mamlakat sozlamalari, hudud poligoni. Yangi chat uchun: `docs/HANDOFF.pdf`.

**Oldingi «keyingi vazifa»:** jonli efirning haqiqiy media sinovi (LiveKit: serverda `docker compose --profile live up -d`,
`docs/LIVE.md` §9; yoki `livekit_1.13.11_linux_amd64.tar.gz` biriktirilsa — shu muhitda E2E). Keyin ULTIMATE promptning
ikki til bosqichi (reja: `PROGRESS.md`). Parallel
ravishda foydalanuvchi kompyuterida haqiqiy tokenlar bilan tekshiruv: `npm run tekshir`, so‘ng `npm run dev`
— yakuniy ramkada 6 botning har biri `✓ @…`; Super Admin saytdan bir martalik kod olib @super_adminuz_bot’ni
`TELEGRAM_ADMIN_CHAT_ID` chatida ulaydi; pul o‘tkazmasdan sinash: buyurtma → sinov cheki (istalgan rasm) → sabab bilan rad
etish; o‘z sinov hisobiga bepul berish → uzaytirish → bekor qilish. Keyin — KI-23 bo‘yicha qaror (chekni maktab ADMIN’i ham tasdiqlay oladimi). Aniq ro‘yxat — `PROGRESS.md`.

**Ko‘p maktabli rejim — bajarildi (2026-11-16):** `docs/MULTI_SCHOOL.md`. Yangi kod yozganda: maktab yozuvlari
avtomatik joriy maktabga tushadi (RLS); maktab aniq bo‘lmagan joyda (login, bot yuboruvchisi, fon ishi) —
`asPlatform` bilan topib, keyin `withSchool`/`inSchoolOf`. Drizzle so‘rovi dangasa: kontekst runner’i ichida `await` qiling.

**Keyin:** guruh arxivi (§11), 2FA va parolni o‘zi tiklash, `TRUST_PROXY` (KI-01), chat, push-bildirishnomalar, tarjimalar
(uz-Cyrl/ru/en), mobil ilovada uy vazifasiga fayl yuklash / sertifikatlar / mavzular / test tuzish, EAS yig‘ma (APK/AAB/iOS),
Replit sozlamasi, bog‘liqliklarni nishonli yangilash (KI-02, KI-03).

## 9. Hujjatlar xaritasi

`README.md` (ishga tushirish, sozlamalar, imkoniyatlar) · `PROGRESS.md` (oxirgi checkpoint, *Next exact task*) ·
`FEATURE_STATUS.md` (har funksiya holati + dalil) · `AUDIT.md` (bo‘limlar bo‘yicha holat, API ro‘yxati) ·
`KNOWN_ISSUES.md` (KI-01…KI-33) · `IMPLEMENTATION_PLAN.md` (bosqichlar) · `TEST_REPORT.md` (§14 — oxirgi natijalar) ·
`docs/LIVE.md` (jonli efir, majlis, sinov, joylashuv) · `docs/MULTI_SCHOOL.md` (ko‘p maktab) ·
`CHANGELOG.md` · `ARCHITECTURE.md` · `mobile/README.md` (native yig‘ma qadamlari) · `FOURTH_PHASE_FINAL_REPORT.md`,
`FIFTH_PHASE_REPORT.md` (avvalgi bosqichlar) · `CLAUDE.md` (Claude Code loyiha papkasida ochilganda o‘zi o‘qiydigan qisqa
qoidalar).
