# 28-MAKTAB — arxitektura

Sana: 2026-yil 11-noyabr. Bu hujjat — **hozirgi kod qanday tuzilgani** (rejalar emas). Rejalar: `IMPLEMENTATION_PLAN.md`,
modullar holati: `AUDIT.md`, ma’lum muammolar: `KNOWN_ISSUES.md`. Hammasi kodni o‘qib yozilgan; raqamlar — shu muhitda
ishga tushirilgan buyruqlar natijasi.

## 1. Umumiy ko‘rinish

```
  Brauzer (sayt, PWA)        Telefon (Expo ilova)          Telegram foydalanuvchilari
        │  HTTPS: REST + SSE        │  HTTPS: REST + SSE (bearer)          │  Telegram Bot API
        ▼                           ▼                                      ▼
 ┌──────────────────────────────────────────────┐        ┌───────────────────────────────────────┐
 │ server/  — Fastify 5 API (+ web/dist ni ham  │        │ bot/  — grammY: 4 ta rol boti + 5-bot │
 │ beradi): auth, ruxsatlar, fayllar, to‘lov    │        │ (yordam boti); polling yoki webhook   │
 │ callback’lari, «Ziyo» AI navbati, fon ishlari│        │ har bir bot uchun PostgreSQL qulfi    │
 └───────────────┬──────────────────────────────┘        └──────────────────┬────────────────────┘
                 │      ikkalasi ham bitta kutubxonani chaqiradi:            │
                 ▼                                                           ▼
        ┌──────────────────────────────────────────────────────────────────────────┐
        │ packages/core — Drizzle sxema + migratsiyalar, servislar (ruxsatlar bilan │
        │ access.ts), AI provayderlar zanjiri, import, SMS, Premium buyurtma, zaxira│
        └───────────────────────────────────┬──────────────────────────────────────┘
                                            ▼
                         PostgreSQL (bitta baza) + LISTEN/NOTIFY (jonli xabarlar)
```

- **Bitta backend, bitta baza.** Sayt va mobil ilova `server/` API’siga murojaat qiladi. Bot esa HTTP orqali emas,
  `packages/core` servislarini to‘g‘ridan-to‘g‘ri chaqiradi — ruxsat tekshiruvlari ikkala yo‘lda **bir xil kod**
  (`packages/core/src/services/access.ts`). Bu topshiriqning «bot faqat backend API orqali» degan iborasidan farq qiladi;
  sababi va xavfsizlik bahosi — `KNOWN_ISSUES.md` (KI-08).
- **Jonli yangilanishlar:** jarayonlar o‘rtasida PostgreSQL `LISTEN/NOTIFY`, brauzer va ilovaga SSE (`GET /api/events`).
- **Bitta maktab.** `school_settings` — bitta yozuv; jadvallarda `school_id` yo‘q. Ko‘p maktabli (SaaS) tuzilish
  hali yo‘q — reja: `IMPLEMENTATION_PLAN.md`, 3-bosqich.

## 2. Papkalar

| Papka | Texnologiya | Vazifasi |
|---|---|---|
| `web/` | React 19 (JSX), Vite 8, TanStack Query, react-router | sayt: ochiq bosh sahifa, kirish, birinchi sozlash, 4 rol kabineti (31 sahifa) |
| `server/` | Node.js 22/24, Fastify 5, zod | REST API, SSE, fayl yuklash, fon ishlari, AI navbati |
| `bot/` | grammY | Telegram: admin, o‘qituvchi, o‘quvchi, ota-ona botlari + yordam boti; `/health` |
| `mobile/` | Expo SDK 57, expo-router, TypeScript | Android/iOS ilova (25 ta ekran, `src/app`); alohida `package-lock.json` |
| `packages/core/` | Drizzle ORM 0.45, zod | 48 jadval, 17 migratsiya (`drizzle/0000…0016`), biznes-mantiq, AI, import, SMS, to‘lovlar, zaxira |
| `packages/tokens/` | CSS/TS | sayt va ilova uchun umumiy dizayn tokenlari (ranglar, shriftlar) |
| `scripts/` | Node.js | `npm run dev`/`hammasi`, `npm run tekshir`, `env:yangila`, `kalit.sh`, launcher’lar, ZIP paketlar |
| `e2e/` | Playwright, tsx | brauzer va jarayonlararo E2E stsenariylar |
| `deploy/`, `Dockerfile`, `docker-compose*.yml` | Docker, Caddy | serverga joylash (avtomatik HTTPS) |

## 3. Jarayonlar va ishga tushirish

| Buyruq | Nima ishga tushadi |
|---|---|
| `npm run dev` / `./sayt-bot.sh` | loyiha ichidagi PostgreSQL 18 (`data/postgres`, `DATABASE_URL` bo‘lmasa), migratsiyalar, API, Vite (sayt), tokenlar bo‘lsa botlar. Portlar bo‘sh bo‘lganidan tanlanadi |
| `npm run hammasi` / `./hammasi.sh` | yuqoridagilar + Expo (mobil ilova, QR kod) |
| `./sayt.sh`, `./bot.sh`, `./ilova.sh` | har bir qism alohida (alohida ZIP paketlar uchun) |
| `npm run build` → `npm start` | production: `server/dist` API’ni va `web/dist` saytni bitta portda beradi |
| `docker compose up -d` | `db` (PostgreSQL 16), `site`, `bot`, `caddy` (HTTPS); zaxiralar va yuklanganlar — volume’larda |

API ishga tushishda: migratsiyalar (faqat qo‘shuvchi), direktor hisobini sozlamadan qo‘llash, yuklash papkasini tekshirish,
keyin fon ishlari (`server/src/jobs.ts`): uy vazifasi muddati eslatmalari, Premium tugash ogohlantirishlari va to‘lanmagan
buyurtmalarni yopish, eskirgan joylashuvlarni o‘chirish, kunlik zaxira + tiklash sinovi, har soatda eskirgan sessiyalar,
importlar, AI jurnali va xatolarni tozalash. Botdan
kelgan «Ziyo» savollariga ham API jarayoni javob beradi (botda AI kalitlari yo‘q). To‘xtatish (SIGTERM): ochiq SSE
oqimlari yopiladi, jarayon darhol chiqadi.

## 4. Autentifikatsiya va ruxsatlar

- **Parollar:** scrypt (tuzli xesh); ochiq parol hech qayerda saqlanmaydi va eksport qilinmaydi.
- **Sessiyalar:** `sessions` jadvali, token faqat SHA-256 ko‘rinishida. Sayt — httpOnly + `SameSite=Strict` cookie
  (production’da `secure`), ilova — bearer token.
- **CSRF:** o‘zgartiruvchi so‘rovlarda `x-m28-csrf` sarlavhasi + `Origin` tekshiruvi (`PUBLIC_ORIGIN` yoki shu host).
- **Cheklovlar:** global rate limit (sessiya yoki IP bo‘yicha), kirish: IP+login bo‘yicha 15 daqiqada 8 xato.
- **Rollar:** `admin`, `teacher`, `student`, `parent` (`user_role` enum). **Direktor** — alohida rol emas: bosh
  administrator (`DIRECTOR_LOGIN`/`DIRECTOR_PASSWORD` sozlamasidan yoki `/setup` sahifasida birinchi administrator).
  Bu topshiriqning «DIRECTOR alohida role emas, ADMIN huquqlari bilan ishlaydi» talabiga mos. `SUPER_ADMIN` — yo‘q.
- **Obyekt darajasidagi tekshiruv:** har bir route `requireRole` + `access.ts` (`assertCanViewStudent` va h.k.): o‘qituvchi
  faqat biriktirilgan sinf/fan, ota-ona faqat tasdiqlangan farzand (bir martalik kod yoki maktab importi — ism bo‘yicha emas).
- **Audit:** `audit_logs` (kim, amal, obyekt, meta). Shu bosqichdan boshlab kirish va real hisobga noto‘g‘ri urinishlar ham.

## 5. Ziyo AI

Zanjir: admin panelda tanlangan tartib (standart: Claude → ChatGPT → Gemini → Groq; `AI_PROVIDER`, `AI_FALLBACK`).
Kalitlar faqat serverda (`server/.env`), brauzer/ilova/botga yuborilmaydi; admin panelda niqoblangan holda ko‘rinadi.
Har bir urinish `ai_requests` ga yoziladi, provayder holati `ai_provider_status` da (haqiqiy javob va ulanish
tekshiruvi natijasidan). Kunlik limit (`AI_DAILY_LIMIT`), timeout, bepul tarif limitlarini tanish (Gemini zaxira modeli,
Groq so‘rov hajmi). AI baho, davomat yoki boshqa rasmiy qarorni o‘zgartirmaydi; PDF/rasmdan o‘qilgan import faqat
inson tasdig‘idan keyin saqlanadi.

## 6. Telegram

- Tokenlar `bot/.env` da: `BOT_ADMIN_TOKEN`, `BOT_TEACHER_TOKEN`, `BOT_STUDENT_TOKEN`, `BOT_PARENT_TOKEN`, `TELEGRAM_BOT_TOKEN`
  (yolg‘iz bo‘lsa — hamma rollar uchun bitta bot; rol botlari bilan birga — 5-bot, yordam boti).
- Hisob bog‘lash: bir martalik kod (saytda yoki ilovada olinadi) — username yoki ism bo‘yicha emas.
- Rejim: `TELEGRAM_MODE=polling` (standart) yoki `webhook` (`TELEGRAM_WEBHOOK_BASE_URL`, `TELEGRAM_WEBHOOK_SECRET`).
  Bitta token ikki jarayonda polling qilmasligi uchun PostgreSQL advisory lock.
- Bot jarayoni har daqiqada holatini `bot_status` ga yozadi; API uni admin panelda va `/health` da ko‘rsatadi.
- Platforma egasining alohida SUPER_ADMIN boti (`TELEGRAM_ADMIN_BOT_TOKEN`) — **yo‘q**; u maktab ma’muriyatining rol
  boti (`BOT_ADMIN_TOKEN`) bilan bir narsa emas va bunday deb qabul qilinmaydi.

## 7. Fayllar, to‘lovlar, zaxira

- **Fayllar:** `UPLOAD_DIR` (diskda). Faqat ruxsat tekshiradigan route’lar orqali beriladi — public URL yo‘q. Turi
  (imzo bo‘yicha) va hajmi (`MAX_UPLOAD_MB`) tekshiriladi.
- **To‘lovlar:** Premium faqat @super_adminuz_bot orqali: karta o‘tkazmasi → chek → ADMIN/SUPER_ADMIN tasdig‘i
  (`services/payment-requests.ts`; `payment_requests` holatlari CREATED … EXPIRED, tasdiq qator qulfi bilan bir marta).
  To‘lov shlyuzi va uning callback’lari yo‘q. Karta ma’lumoti bazada; sayt API’si faqat oxirgi 4 raqamni beradi.
- **Ikki bot:** @user28_cod_bot (`TELEGRAM_BOT_TOKEN`) — faqat tasdiqlash (`telegram_verifications`, `telegram_identities`);
  @super_adminuz_bot (`TELEGRAM_ADMIN_BOT_TOKEN`) — faqat Premium. Server tokenni bilmaydi: bot jarayoni o‘z username’ini
  `telegram_bot_profiles` ga yozadi, bot xabarlari `telegram_outbox` orqali (har bot o‘z navbatini 5 soniyada yuboradi).
- **Zaxira:** har kuni `pg_dump` + fayllar, har bir nusxa `_restore_test_` bazaga tiklab tekshiriladi (`backup_runs`).

## 8. Sozlamalar (.env) va sirlar

Har bir dastur avval o‘z faylini (`server/.env`, `bot/.env`), keyin ildizdagi `.env` ni o‘qiydi; muhitdagi o‘zgaruvchilar
ustun. Hammasi `.env.example` fayllarida hujjatlangan (`env-docs.test.ts` majbur qiladi). Boshqa nomlar ham qabul qilinadi
(`applyEnvAliases`): masalan `BOT_TOKEN`, `GOOGLE_API_KEY`, `AI_API_KEY`, va shu bosqichdan — hosting qo‘llanmalaridagi
`TELEGRAM_USER_BOT_TOKEN` → `TELEGRAM_BOT_TOKEN`, `APP_BASE_URL` → `PUBLIC_ORIGIN`, `WEBHOOK_SECRET` → `TELEGRAM_WEBHOOK_SECRET`.
Xato matnlari saqlanishdan oldin sirlardan tozalanadi (kalit/token shakli bo‘yicha va serverning o‘z kalitlari ro‘yxati bo‘yicha).

## 9. Holat tekshiruvi (health)

| Yo‘l | Kim uchun | Nima beradi |
|---|---|---|
| `GET /health`, `GET /api/health` (API) | monitoring, Docker/hosting health check, launcher’lar | `ok` (API + baza), `status` (`ok`/`degraded`/`down`), `checks`: `backend`, `database`, `ai`, `telegram`, `config`; `missingConfig` (faqat nomlar). Baza ishlamasa — HTTP 503 |
| `GET /health` (bot jarayoni, `BOT_PORT`) | bot monitoringi | rejim, har bir bot holati, yordam boti |
| `GET /api/admin/monitoring` | faqat administrator | baza kechikishi, xotira, xatolar, fon ishlari, AI navbati, so‘rovlar tezligi |

`ai` va `telegram` holatlari faqat haqiqiy natijadan: AI — oxirgi javob yoki ulanish tekshiruvi; Telegram — bot
jarayonining o‘z hisoboti. Kalit yoki token yozilgani «ok» degani emas (`unknown`, `not_configured`).

## 10. Joylashtirish variantlari va Replit

| Variant | Holat |
|---|---|
| Windows kompyuter (Git Bash): `./sayt-bot.sh`, `./hammasi.sh` | asosiy yo‘l; launcher’lar shu muhitda pty bilan tekshirilgan, Windows’ning o‘zida emas |
| Server (VPS) + Docker + Caddy | `docker-compose.yml`; image yig‘ish bu muhitda tekshirilmagan (Docker Hub yopiq) |
| Replit | **sozlanmagan va sinalmagan** (`.replit` yo‘q). Muhim cheklovlar — pastda |

Replit uchun ma’lum bo‘lganlar (Replit hujjatlaridan, 2026-noyabr): Autoscale deployment ish bo‘lmaganda nolgacha
kichrayadi — polling bot va API ichidagi fon ishlari (eslatmalar, zaxira) uxlab qoladi; doim ishlaydigan jarayon uchun
Reserved VM («never sleeps»); davriy vazifalar uchun Scheduled deployment. Published ilovaning fayl tizimi doimiy emas
(«resets every time you publish») — `UPLOAD_DIR` va zaxiralar uchun doimiy saqlash (Object Storage yoki boshqa) adapteri
kerak, u hali yo‘q. Bepul rejada 24/7 ishlash kafolatlanmaydi. Reja: `IMPLEMENTATION_PLAN.md`, 2- va 7-bosqich.

PWA (saytning `manifest.webmanifest` + `sw.js`) va Expo ilovasi — **boshqa-boshqa narsa**: PWA brauzerdan o‘rnatiladi,
native ilova Expo orqali (Android APK/AAB, iOS — EAS Build, alohida jarayon; bu muhitda yig‘ilmagan).
