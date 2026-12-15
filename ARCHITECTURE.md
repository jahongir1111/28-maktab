# GLOBAL MAKTAB (hozirgi nomi «28-Global Maktab») — arxitektura

Sana: 2026-yil 15-dekabr (oldingi nusxa — 2026-11-11, git tarixida). 1–9-bo‘limlar — **hozirgi kod qanday tuzilgani**
(o‘lchovlar shu muhitda buyruqlar bilan olingan, `AUDIT.md` 15-bo‘lim). 10-bo‘lim — **maqsadli arxitektura** (reja,
hali yo‘q). Modullar holati — `AUDIT.md`, bosqichlar — `IMPLEMENTATION_PLAN.md`, muammolar — `KNOWN_ISSUES.md`.

## 1. Umumiy ko‘rinish

```
 Brauzer (sayt, PWA)          Android ilova (Expo, native)        Telegram foydalanuvchilari
      │ HTTPS: REST + SSE            │ HTTPS: REST + SSE (bearer)            │ Telegram Bot API (webhook)
      ▼                              ▼                                       ▼
 ┌────────────────────────────────────────────────┐        ┌─────────────────────────────────────────┐
 │ server/ — Fastify 5: 432 HTTP yo‘l (27 fayl),  │        │ bot/ — grammY: 6 bot — 4 rol boti,       │
 │ web/dist ni ham beradi; SSE (/api/events);      │        │ kod/yordam boti, Premium va Super Admin  │
 │ fon ishlari; AI oqimlari; fayllar; zaxira       │        │ boti; polling (advisory lock) / webhook  │
 └───────────────────────┬────────────────────────┘        └───────────────────┬─────────────────────┘
                         │      ikkalasi ham bitta kutubxonani chaqiradi:        │
                         ▼                                                       ▼
        ┌──────────────────────────────────────────────────────────────────────────────────┐
        │ packages/core — Drizzle sxema (92 jadval) + 48 migratsiya, 81 servis (ruxsatlar   │
        │ access.ts da), AI provayderlari, import, SMS, to‘lovlar, joylashuv, Doctor, zaxira│
        └──────────────────────────────────────┬───────────────────────────────────────────┘
                                               ▼
                 PostgreSQL (bitta baza, FORCE ROW LEVEL SECURITY) + LISTEN/NOTIFY (jonli xabarlar)
```

- **Bitta backend, bitta baza.** Sayt va ilova `server/` API’siga murojaat qiladi. Bot HTTP orqali emas,
  `packages/core` servislarini to‘g‘ridan-to‘g‘ri chaqiradi — ruxsat qoidalari bir xil kod (KI-08).
- **Ko‘p maktabli (tenant):** 72 jadvalda `school_id`; 75 jadvalda RLS yoqilgan va majburiy (FORCE), 146 siyosat.
  Rejimlar: `rls` (alohida `m28_app` roli) va `forced` (umumiy hosting — baza egasining o‘zida FORCE; KI-71). Platforma
  ishlari `asPlatform(...)`, maktab ishlari `inSchoolOf(...)` ichida; `rls-coverage.test.ts` har yangi jadvalni tekshiradi.
- **Jonli yangilanishlar:** jarayonlar o‘rtasida `LISTEN/NOTIFY`, brauzer va ilovaga SSE. Redis va WebSocket yo‘q.
- **Joylashish (production):** Eskiz cPanel umumiy hostingi (CloudLinux, Passenger), domen `28-globalmaktab.uz`;
  yangilanish — ZIP + skript (zaxira → build → qayta ishga tushirish → tekshiruvlar). Muqobil: VPS + Docker + Caddy
  (`docker-compose.yml`, `deploy/`), Oracle Always Free (`docs/ORACLE.md`).

## 2. Papkalar

| Papka | Texnologiya | Vazifasi | O‘lcham |
|---|---|---|---|
| `web/` | React 19 (JSX), Vite 8, TanStack Query, react-router 8 | ochiq sahifalar, `/app/*` rol kabinetlari, egasining markazi | 143 fayl, 46 338 qator |
| `server/` | Node.js ≥ 22.12, Fastify 5, zod | REST API, SSE, fayllar, fon ishlari, AI oqimlari | 42 fayl, 6 303 qator (+52 test fayli) |
| `bot/` | grammY | Telegram botlari | 29 fayl, 6 867 qator |
| `mobile/` | Expo SDK 57, React Native 0.86.3, expo-router | Android ilova (iOS — kod bor, yig‘ma yo‘q); alohida `package-lock.json` | 102 fayl, 14 917 qator, 46 ekran |
| `packages/core/` | TypeScript, Drizzle ORM | sxema, migratsiyalar, servislar, AI, i18n, lib | 148 fayl, 36 748 qator |
| `packages/tokens/` | CSS/TS | sayt va ilova uchun umumiy dizayn tokenlari | 5 fayl |
| `e2e/` | Playwright, tsx | brauzer va jarayonlararo E2E (33 to‘plam) | 13 820 qator |
| `scripts/` | Node.js | ishga tushirgichlar, `doctor`, generatorlar (`gen-countries.mjs`, i18n) | 17 fayl |
| `deploy/`, `Dockerfile`, `docker-compose*.yml` | Docker, Caddy | VPS’ga joylash | — |

## 3. Ma’lumotlar bazasi

- 92 jadval, 240 tashqi kalit, 230 indeks, 73 CHECK, 29 enum; 48 migratsiya — **faqat qo‘shuvchi**, ishga tushishda o‘zi
  qo‘llanadi (`db/migrate.ts`, `m28_app` huquqlari ham tiklanadi — KI-37).
- Yangi jadvalga majburiy: `school_id` (maktabniki bo‘lsa), RLS + maktab siyosati + `<jadval>_platform` siyosati + FORCE.
- Zaxira: har kuni `pg_dump` + fayllar, har nusxa vaqtinchalik bazaga tiklab tekshiriladi (`backup_runs`).
  FORCE RLS rejimida qo‘lda `pg_dump` — `PGOPTIONS='-c app.platform=on' --enable-row-security` (KI-71).
- Ma’lum qarz: 150 tashqi kalitda tayanch indeks yo‘q (KI-82).

## 4. Autentifikatsiya va ruxsatlar

- Parollar — scrypt; sessiya tokeni bazada faqat SHA-256; sayt — httpOnly + `SameSite=Strict` cookie, ilova — bearer.
- CSRF: `x-m28-csrf` sarlavhasi + `Origin`. Cheklovlar: global rate limit (tekshirilgan sessiya yoki IP), kirish qulfi
  (`lib/throttle.ts`, «bu brauzer avval kirgan» cookie — P-6).
- 2FA: TOTP + tiklash kodlari (`services/two-factor.ts`), sayt va ilovada; ixtiyoriy.
- Rollar: `admin` (maktab ma’muriyati; birinchi ADMIN — direktor), `teacher`, `student`, `parent`, `super_admin`
  (platforma egasi, maktabsiz). Har yo‘l `requireRole` (277 joyda) + obyekt darajasi `access.ts`; har ro‘yxatdan o‘tgan
  yo‘l `route-security.test.ts` bilan avtomatik tekshiriladi (31 ta ataylab ochiq yo‘l).
- O‘qituvchi o‘quvchini faqat dars biriktirilgan sinfda ko‘radi (`teacherTeachesClass`); ota-ona — faqat bog‘langan
  farzandni (bir martalik kod, maktab importi yoki ADMIN tasdiqlagan ariza; ism bo‘yicha avtomatik emas).
- Audit: `audit_logs` (kim, amal, obyekt, meta, maktab).

## 5. AI

- Provayderlar: Anthropic (Claude), OpenAI, Google Gemini, Groq — tartib va zaxira; kalitlar faqat serverda
  (`ai_keys` — shifrlangan), brauzer/ilova/botga chiqmaydi.
- Chat: `POST /api/ai/chat` — SSE oqim (minutiga 20, bir vaqtda bitta), tarix (`ai_conversations`, `ai_messages`),
  qayta yaratish, baholash, rolga mos ma’lumot (`useMyData`); javob tili — interfeys tili yoki foydalanuvchi yozgan til.
- Bepul provayderlar (Groq, Gemini) — Doctor, Support tahlili va egasining yordamchisi uchun (pullik kalit ishlatilmaydi).
- Import: PDF va rasmdan jadval o‘qish (`ai/extract-providers.ts`) — natija faqat inson tasdig‘idan keyin saqlanadi.
- Ovoz: sayt — brauzerning Web Speech API (`web/src/lib/speech.js`); server TTS yo‘q.

## 6. Joylashuv (shu bosqichda yangilangan oqim)

```
 telefon GPS (expo-location High, 10 s / 10 m; fon — High, 60 s)     sayt (getCurrentPosition/watch, highAccuracy)
   │ lat, lng, accuracy, at (qurilma vaqti), sentAt, mocked, battery     │ ≤ 1000 m bo‘lmasa yuborilmaydi
   ▼                                                                       ▼
 POST /api/me/location  ·  POST /api/location/push (ilova tokeni)  ·  Telegram jonli joylashuv (statik nuqta — rad)
   ▼
 recordPosition: (0,0) → 422 · mock → 409 · sayt > 1000 m → 422 · 24 soatdan eski → 422
   │ at = server vaqti − (sentAt − at)     (soatlari farq qiladigan telefon ham to‘g‘ri)
   │ judgeFix(oldingi, yangi): eskisi saqlanadi / yaxshiroq aniqlik / 2 daqiqadan yangi / doiralar ajralgan (ko‘chgan)
   ▼
 location_positions (oxirgi nuqta) → maktab hududi (trackZone, faqat saqlanganda) → SSE 'location' → ota-ona xaritasi
                                    location_shares: gps_state, gps_state_at, last_contact_at (GPS va aloqa holati)
```

Ota-ona xaritasi: koordinatalar 6 xona, aniqlik va daraja (yaxshi ≤ 100 m, o‘rta ≤ 1000 m, yomon), oxirgi yangilanish,
GPS va aloqa holati, internet holati; yomon aniqlikda belgi o‘rniga «Taxminiy hudud» doirasi; masshtab aniqlikka mos.
Maxfiylik: faqat o‘z farzandi (begona — 404, xodimlar — 403); tarix saqlanmaydi (faqat oxirgi nuqta).

## 7. Telegram

- Tokenlar faqat `.env` da: `BOT_ADMIN_TOKEN`, `BOT_TEACHER_TOKEN`, `BOT_STUDENT_TOKEN`, `BOT_PARENT_TOKEN`,
  `TELEGRAM_BOT_TOKEN` (kod/yordam boti), `TELEGRAM_ADMIN_BOT_TOKEN` (Premium va Super Admin paneli).
- Rejim: `TELEGRAM_MODE=polling` (bitta token — bitta jarayon, advisory lock) yoki `webhook` (cPanel’da sayt manzili
  ostida `/api/telegram/webhook`, sir majburiy). Takroriy update himoyasi — `telegram_processed_updates`; chiquvchi
  xabarlar — `telegram_outbox`.

## 8. Fayllar, to‘lovlar, jonli efir

- Fayllar: `UPLOAD_DIR` (diskda), faqat ruxsat tekshiradigan yo‘llar orqali; tur mazmundan, hajm cheklovi.
- Premium: karta o‘tkazmasi → chek → ADMIN yoki SUPER_ADMIN tasdig‘i (qator qulfi, bir marta); Payme/Click callback’lari
  kodda bor.
- Jonli efir: LiveKit (VPS yoki LiveKit Cloud) yoki umumiy hosting uchun relay (HTTPS bo‘laklar, bir tomonlama — KI-65).

## 9. Holat tekshiruvi

`GET /health`, `/api/health` — baza, AI, Telegram, sozlamalar (faqat nomlar, sir yo‘q); egasining «Tizim holati» va
AI System Doctor (`services/system-doctor.ts`) — o‘lchangan ma’lumotdan diagnostika va katalogdagi tuzatishlar.

## 10. Maqsadli arxitektura (GLOBAL MAKTAB) — reja, hali qilinmagan

Prompt §3 dagi 17 qism mavjud tuzilishga **qo‘shiladi** — yangi texnologiya faqat sababi bo‘lsa:

| Qism | Qanday qo‘shiladi | Nega shunday |
|---|---|---|
| Push (Android FCM, iOS APNs, Web Push) | `push_devices` + `telegram_outbox` kabi navbat; Expo Notifications | mavjud outbox namunasi — takror va qayta urinish allaqachon yechilgan |
| Messenger guruhlari, fayllar | mavjud `chat_*` jadvallariga qo‘shuvchi ustunlar + yangi jadvallar; SSE | umumiy hostingda WebSocket kafolatlanmagan; SSE bor va sinalgan |
| «yozmoqda», onlayn holat | SSE + qisqa muddatli xotira (bitta jarayon) | Redis — faqat bir nechta server jarayoni bo‘lganda |
| Server TTS | `POST /api/tts` + kesh; provayder (Azure Speech uz-UZ) serverda | kalit frontendga chiqmaydi; takroriy o‘qishga pul to‘lanmaydi |
| SOS | `sos_events` + yetkazish navbati (SSE, Telegram, push) + ilovada `tel:102` | 102 ga avtomatik joylashuv — rasmiy integratsiyasiz va’da qilinmaydi |
| O‘qituvchining sinflari | `teacher_class_grants` + `access.ts` dagi markaziy tekshiruv | mavjud biriktiruvlar o‘zgarmaydi |
| Joylashuv tarixi | `location_history` + saqlash muddati + kunlik tozalash + ko‘rish auditi | maxfiylik: muddat cheklangan |
| Device Control Center | `sessions` ga qurilma ustunlari; egasiga MFA bilan | yashirin kuzatuv yo‘q |
| Analytics, Ranking | kunlik yig‘ma jadvallar (fon ishi) | umumiy hostingda og‘ir so‘rovlardan qochish |
| iOS ilova | mavjud Expo kodi + EAS Build | bitta kod bazasi (Android bilan) |

Mobil ilova WebView’ga aylantirilmaydi (prompt talabi; hozir ham native — React Native + Expo).
