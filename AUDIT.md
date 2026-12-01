# 28-MAKTAB — loyiha auditi (ULTIMATE MASTER PROMPT, 43 bo‘lim)

Sana: 2026-yil 11-noyabr (qo‘shimchalar: 16-noyabrgacha). Asos: «28-MAKTAB — ULTIMATE MASTER DEVELOPMENT PROMPT» (43 bo‘lim, 43-bo‘lim — «Birinchi
topshiriq»). Har bir holat **kodni o‘qib va shu muhitda buyruqlarni haqiqatan ishga tushirib** belgilangan; raqamlar
dastur chiqishidan olingan. Kod qanday tuzilgani: `ARCHITECTURE.md`. Ma’lum muammolar: `KNOWN_ISSUES.md`. Bosqichlar
rejasi: `IMPLEMENTATION_PLAN.md`. Bajarilgan ishlar jurnali: `PROGRESS.md`. Funksiyalar bo‘yicha batafsil dalillar
(test nomlari, E2E): `FEATURE_STATUS.md`, `TEST_REPORT.md`.

Oldingi audit (NEXT-GEN topshirig‘i, 48 bo‘lim, 2026-11-04, P0 tuzatishlari bilan) — git tarixida `REPOSITORY_AUDIT.md`
nomi bilan; bu fayl uning o‘rnini oladi.

| Holat | Ma’nosi |
|---|---|
| **WORKING** | ishlaydi — shu muhitda avtomatik test va/yoki E2E bilan tasdiqlangan (bitta maktab doirasida) |
| **PARTIAL** | bir qismi bor va ishlaydi; nima yetishmasligi yozilgan |
| **BROKEN** | bor, lekin ishlamayapti |
| **NOT_IMPLEMENTED** | mavjud emas |
| **NEEDS_SECURITY_REVIEW** | ishlaydi, lekin xavfsizlik bo‘yicha qaror yoki chuqurroq ko‘rik kerak |

**Muhim (§42):** topshiriq modulni «tayyor» deb hisoblash uchun «tenant isolation tekshirilgan» mezonini ham talab qiladi.
**2026-11-16:** ko‘p maktabli rejim qo‘shildi — 50 jadvalda `school_id` va PostgreSQL Row Level Security; ikki maktabning
API va baza darajasida bir-birini ko‘rmasligi testlangan (`multi-school.test.ts`, `multi-school-bot.test.ts`,
`e2e:modules`). Har modul uchun alohida ikki maktabli test hali yo‘q — izolyatsiya bazada umumiy qoida sifatida ishlaydi.
Loyiha production-ready deb belgilanmaydi (haqiqiy Telegram, to‘lov va telefon sinovlari — BLOCKED).

---

> **Yangilanish — 2026-11-12.** 3-bo‘limdagi holatlar shu sanadagi kod bo‘yicha yangilandi (har qatorda «2026-11-12»
> izohi). Dalillar — `FEATURE_STATUS.md` va `TEST_REPORT.md`. Hali yo‘q: tenant (`school_id`), guruh arxivi, chat, push,
> ovozli AI, tarjimalar, parolni o‘zi tiklash, 2FA.

## 1. Bazaviy tekshiruv (o‘zgartirishdan oldin)

| Tekshiruv | Natija |
|---|---|
| `npm run build` (tokens, core, server, bot, web) | ✓ exit 0 |
| `npm run typecheck` | ✓ exit 0 |
| `npm run lint` (Biome, 349 fayl) | ✓ 0 xato |
| `npm test` | ✓ 277/277: core 99, server 140, bot 38 |
| `npm audit --omit=dev` (ildiz) | 4 moderate (`fast-uri`, `glob`, `minimatch`, `@fastify/static`) — `KNOWN_ISSUES.md` KI-02 |
| `npm audit --omit=dev` (`mobile/`) | 16: 6 high, 9 moderate, 1 low (asosan Expo CLI vositalari) — KI-03 |

Build, TypeScript, lint va testlarda xato yo‘q — **BROKEN holatidagi modul topilmadi.** Topilgan muammolar —
xavfsizlik kamchiliklari, topshiriq bilan ziddiyatlar va yetishmayotgan modullar (9-bo‘lim).

## 2. Arxitektura (qisqacha)

Bitta backend (`server/`, Fastify 5) va bitta PostgreSQL; sayt (`web/`, React 19 JSX + Vite) va mobil ilova (`mobile/`,
Expo 57) shu API’ga ulanadi; Telegram botlar (`bot/`, grammY) `packages/core` servislarini to‘g‘ridan-to‘g‘ri chaqiradi —
ruxsatlar bir xil kodda. Jonli xabarlar: LISTEN/NOTIFY + SSE. Bitta maktab. Batafsil: `ARCHITECTURE.md`.

## 3. Modullar holati — topshiriq bo‘limlari bo‘yicha

| § | Modul | Holat | Dalil / nima yetishmaydi |
|---|---|---|---|
| 4 | Ishga tushirish, health, log, shutdown | PARTIAL | bitta buyruq `npm run dev` (E2E), dev/prod ajratilgan, xavfsiz shutdown (`e2e:resilience`). **`/health` endi baza, AI, Telegram va sozlamalarni tekshiradi** (shu bosqich, `health.test.ts`). Replit konfiguratsiyasi (`.replit`) va doimiy fayl ombori — NOT_IMPLEMENTED |
| 5 | Rollar va server-side ruxsatlar | PARTIAL | admin, teacher, student, parent — WORKING (har bir route `requireRole` + `access.ts`; `api.test`, `ai-roles`, `location`). Direktor = administrator ✓. `SUPER_ADMIN` va `school_id` tekshiruvi — NOT_IMPLEMENTED **2026-11-12:** super_admin (platforma egasi) qo‘shildi — maktab yozuvlariga 403, maktab ro‘yxatida ko‘rinmaydi (`modules.test`, `e2e:modules`, `e2e:mobile`). |
| 6 | Multi-school SaaS (maktablar, arizalar, statuslar) | WORKING (2026-11-16) | maktab arizasi → egasi tasdiqlaydi (maktab yaratiladi) → faollashtiradi (birinchi ADMIN) ⇄ to‘xtatadi; hech qachon avtomatik emas; `schools`, `school_id`, RLS; faol bo‘lmagan maktab kira olmaydi. Har maktabga alohida ochiq sayt — yo‘q |
| 7 | UI/UX, dark/light, holatlar | PARTIAL | 320–1920 px E2E skrinshotlari, tungi/kunduzgi rejim, loading/empty/error (`Async`, `Empty`) ✓. «Liquid Glass» uslubi qo‘llanmagan; to‘liq WCAG auditi qilinmagan |
| 8 | Til tizimi (i18n) | PARTIAL | faqat o‘zbek lotin, matnlar komponentlarda; til tanlash yo‘q **2026-11-12:** til tanlash (sayt, ilova): uz-Latn tayyor, boshqalari «Tez orada qo‘shiladi» ✓; tarjimalar yo‘q. |
| 9 | Ochiq sayt va SEO | PARTIAL | Bosh sahifa (hero, imkoniyatlar, rollar, AI, ilova, yangiliklar, xavfsizlik, aloqa), Kirish ✓; meta title/description ✓; **Open Graph, robots.txt, sitemap.xml — shu bosqichda**. About, Pricing, FAQ, Register, School application, Privacy, Terms sahifalari; og:image/canonical — NOT_IMPLEMENTED **2026-11-12:** About, Features, Pricing (bazadan), FAQ, Contact, Privacy, Terms (beta matn), maktab arizasi ✓, sitemap ✓. |
| 10 | Admin paneli | PARTIAL | haqiqiy ko‘rsatkichlar (`/api/admin/stats`), foydalanuvchilar, sinflar/guruhlar, fanlar, jadval, sertifikatlar, to‘lovlar/tariflar, AI, import, audit, monitoring, maktab sozlamalari ✓. Imtihonlar, kutubxona — yo‘q; Telegram sozlamalari — faqat holat (tokenlar `.env` da) |
| 11 | O‘qituvchi kabineti | PARTIAL | o‘z darslari/sinflari/o‘quvchilari, jurnal, davomat, baho, vazifa, javoblarni tekshirish, mavzu/PDF ✓ (faqat biriktirilgan sinflar). Imtihon, onlayn dars — yo‘q. Audit: baho «eski → yangi» ✓, davomat faqat «sana, nechta yozuv» (har bir o‘quvchi bo‘yicha eski/yangi yo‘q) |
| 12 | O‘quvchi kabineti | PARTIAL | profil, jadval, baholar, davomat tarixi, vazifalar (javob yuklash), sertifikatlar, materiallar, bildirishnomalar, «Ziyo» ✓. Imtihon, kutubxona katalogi — yo‘q |
| 13 | Ota-ona kabineti va farzandni bog‘lash | PARTIAL | farzand profili, davomat, baho, jadval, vazifa, e’lonlar, Premium holati, hisobot, jonli joylashuv (rozilik bilan) ✓. Bog‘lash — maktab bergan bir martalik kod yoki maktab importi (ism bo‘yicha emas), audit ✓. «Ariza → administrator tasdig‘i» oqimi va o‘qituvchi bilan yozishma — yo‘q |
| 14 | Davomat | WORKING | present/absent/late/excused, dars (biriktiruv + sana) bo‘yicha bitta yozuv (unikal indeks), tarix, hisobot, ota-onaga xabar ✓. `LEFT_EARLY`, izoh (`note`), `school_id` — yo‘q. Biometrik/Face ID, geolokatsiya davomati — yo‘q (ishlayapti deb ko‘rsatilmaydi) **2026-11-12:** `left_early` + izoh, ota-onaga xabar ✓ (`modules.test`, `e2e:modules`, `e2e:mobile`). |
| 15 | Dars jadvali va guruhlar | PARTIAL | guruh yaratish/nomlash/a’zolar/bo‘lish, jadval, o‘qituvchi va xona ziddiyati tekshiruvi ✓ (`groups.test`, `e2e:groups`). Guruhni arxivlash yo‘q (o‘chirish bor) |
| 16 | XLSX/CSV import va eksport | WORKING | import: XLSX/CSV (+ PDF/rasm AI bilan), oldindan ko‘rish, qator xatolari, tuzatish, takrorlar, guruhlarni aniqlash, tranzaksiya, tarix, xavfsiz orqaga qaytarish ✓ (`e2e:import`, `e2e:phase4`). Eksport: PDF ✓; XLSX/CSV eksport (ro‘yxatlar, baholar) — yo‘q **2026-11-12:** eksport XLSX/CSV: foydalanuvchilar (parolsiz), baholar, davomat; formula zararsizlantiriladi; audit ✓. |
| 17 | Baholash va reyting | WORKING · PARTIAL (reyting) | 1–5 baho, fan/dars bo‘yicha, o‘rtacha, audit (kim, eski, yangi, sana) ✓. Chorak/semestr/yillik turlari, o‘zgartirish sababi, reyting — yo‘q **2026-11-12:** chorak/yarim yillik/yillik baho (bittadan), o‘zgartirish/o‘chirish sababi bilan ✓. |
| 18 | Premium va obuna | WORKING | 4 tarif (25 000 / 45 000 / 240 000 / 600 000 so‘m) bazadan, narx va yoqish/o‘chirish admin panelda ✓; xodimlar uchun Premium bepul ✓; tarix 3 kun / 3 oy — ko‘rish oynasi, yozuvlar o‘chirilmaydi ✓; server vaqti ✓. Muddat, imkoniyatlar, saqlash muddatini panelda o‘zgartirish; obuna statuslari ustuni — yo‘q **2026-11-12:** tarif nomi, muddati, imkoniyatlari ham tahrirlanadi ✓. **2026-11-16:** Super Admin @super_adminuz_bot’da foydalanuvchi ID (ichki yoki Telegram ID; username emas) orqali bepul beradi (`ADMIN_GRANTED`), uzaytiradi (tugash sanasiga qo‘shiladi), muddatni o‘zgartiradi, sabab bilan bekor qiladi (to‘lov va tarix saqlanadi); `premium_events` tarixi, ikki marta bajarilmaydi; sayt va ilovada ID va «bepul» belgisi ✓ (`premium-admin.test`, `premium-admin-bot.test`, `e2e:all-bots`). |
| 19 | To‘lov va chekni tasdiqlash | WORKING | Payme/Click — server tomonda tasdiqlangan to‘lov, idempotentlik (tranzaksiya ID unikal), audit ✓ (lokal o‘rinbosar bilan, `e2e:premium` 54/54). **Qo‘lda karta + chek + admin tasdig‘i — NOT_IMPLEMENTED va avvalgi qoidaga zid** («qo‘lda tasdiqlash orqali premium ochilmasin») — qaror kerak (KI-07) **2026-11-12:** §21 ziddiyati yechildi: karta o‘tkazmasi — chek → ADMIN tasdig‘i/sabab bilan rad, ikki marta tasdiqlanmaydi, audit ✓ (sayt, bot, ilova). **2026-11-16:** chekni Super Admin ham botdagi panelda tasdiqlaydi/rad etadi; qayta tasdiq rad; tasdiq `premium_events` da `PAID`; maktab ADMIN tasdig‘i saqlangan (KI-23) ✓ (`e2e:all-bots`). |
| 20 | Telegram foydalanuvchi boti | WORKING (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `/start`, kod bilan bog‘lash, jadval, baho, davomat, vazifa (+ javob yuborish), bildirishnoma, «Ziyo», yordam, sertifikat, hisobot ✓ (`bots.test` 38, `e2e:bots` 30/30 — lokal Telegram o‘rinbosari). Premium/to‘lov holati alohida bo‘limi yo‘q; ro‘yxatdan o‘tish — ataylab yo‘q (hisobni maktab ochadi); bot API orqali emas, core orqali (KI-08) **2026-11-12:** testlar, onlayn darslar, kutubxona (fayl chatga), Premium holati; ADMIN botida karta to‘lovlari ✓ (`modules-bot.test`). |
| 21 | Platforma egasining admin boti | WORKING (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `TELEGRAM_ADMIN_BOT_TOKEN` yo‘q; `BOT_ADMIN_TOKEN` — maktab ma’muriyatining rol boti, u emas **2026-11-12:** `bot/src/platform-bot.ts`: faqat sozlangan chat + bog‘langan faol egasi, ikkinchi «Ha», sabab bilan rad ✓ (`platform-bot.test`). **2026-11-16:** to‘liq Super Admin paneli: ID orqali boshqarish, obunalar, to‘lov arizalari (kutilayotgan/tasdiqlangan/rad etilgan), cheklar, statistika (to‘lovli va bepul alohida), tariflar, karta (niqoblangan), audit, har botning haqiqiy holati ✓. |
| 22 | Ziyo AI | WORKING (infratuzilma, o‘rinbosar bilan) · PARTIAL (rol imkoniyatlari) | Claude, ChatGPT, Gemini, Groq; tartib/zaxira, model, kalitlar faqat serverda, holat, timeout, kunlik limit, rate limit ✓ (`ai.test`, `ai-admin.test`, `e2e:ai` 21/21). Xarajat limiti, admin uchun tahlil, fan dasturiga bog‘langan tutor — yo‘q. Haqiqiy kalit bilan — bu muhitda tekshirib bo‘lmaydi |
| 23 | Onlayn darslar | WORKING | — **2026-11-12:** haqiqiy havola (Zoom/Meet/Teams/Jitsi), holatlar, sayt/bot/ilova ✓. |
| 24 | Chat va bildirishnomalar | PARTIAL | sayt + Telegram bildirishnomalari, o‘qilgan/o‘qilmagan, takror yo‘q (unikal kalit), jonli (SSE) ✓. Bildirishnoma sozlamalari, email, foydalanuvchilar chati — yo‘q |
| 25 | Elektron kutubxona | WORKING | fan/sinf bo‘yicha mavzular va PDF materiallar, ruxsat bilan ✓. Kitoblar katalogi, qidiruv/filtr, yuklab olish huquqlari — yo‘q **2026-11-12:** kitoblar katalogi, qidiruv/filtr, auditoriya, PDF ✓ (ilovada 2 daqiqalik havola). |
| 26 | Imtihon va testlar | WORKING | faqat AI test qoralamasi → uy vazifasi sifatida **2026-11-12:** 4 xil savol, taymer, avtosaqlash, server baholaydi, qo‘lda baholash ✓ (sayt, ilova; botda ro‘yxat/natija). **2026-11-16:** fayldan test (DOCX/PDF/XLSX/CSV/TXT, har savol tekshiriladi, DOCX rasmlari), rejalashtirish — boshlanguncha yopiq, vaqtida ochiladi, o‘zi yopiladi; Telegram «YANGI TEST REJALASHTIRILDI»; ilovada oflayn javoblar ✓ (`test-file.test`, `exam-import.test`, `e2e:exam-files`, `e2e:mobile`). |
| 27 | Sertifikatlar va QR | WORKING | o‘quvchi yuklagan sertifikat + administrator tekshiruvi ✓. Raqamli sertifikat yaratish, raqam, QR tekshirish sahifasi — yo‘q **2026-11-12:** sertifikat raqami, ixtiyoriy QR tekshiruv sahifasi (qisqa ism, noindex, to‘xtatiladi) ✓. |
| 28 | Ma’lumotlar bazasi | PARTIAL | 48 jadval, FK/unikal/indeks/vaqt belgilari, faqat qo‘shuvchi migratsiyalar (17) ✓. Yetishmaydiganlar va `school_id` — 5-bo‘lim |
| 29 | Backend API | PARTIAL | 165 yo‘l, autentifikatsiya, ruxsat, zod validatsiya, yagona xato formati `{error:{code,message}}`, rate limit ✓. Tenant isolation, yetishmayotgan modullar (schools, exams, library, lessons, telegram-admin) — yo‘q |
| 30 | Autentifikatsiya va xavfsizlik | PARTIAL · NEEDS_SECURITY_REVIEW | scrypt, sessiyalar, httpOnly, CSRF, CSP (XSS), Drizzle parametrlari (SQLi), validatsiya, rate limit, xavfsiz yuklash, audit, sirlarni boshqarish ✓; **kirish va noto‘g‘ri urinishlar endi auditda** (shu bosqich). 2FA, parolni o‘zi tiklash, email tasdiqlash — yo‘q (SMS tasdiqlash bor). `trustProxy` — KI-01 |
| 31 | Jonli joylashuv maxfiyligi | WORKING | faqat tasdiqlangan ota-ona so‘raydi, farzand rozi bo‘ladi, Premium kerak, audit, eskirgan joylashuv bir kunda o‘chadi; admin/o‘qituvchi ko‘rmaydi (`location.test.ts`) |
| 32 | Analitika va hisobotlar | PARTIAL | haqiqiy ma’lumotdan: o‘quvchi/fan/sinf/maktab hisobotlari (PDF), davomat foizi ✓; soxta grafik yo‘q. Oylik o‘sish, imtihon, to‘lovlar analitikasi — yo‘q |
| 33 | Audit log va monitoring | PARTIAL | ko‘p muhim amallar, monitoring sahifasi, fon ishlari holati ✓; **kirish/kirish xatosi — shu bosqichda**. `school_id`, `result` ustunlari, maxfiy ma’lumotni ko‘rishning to‘liq auditi — yo‘q |
| 34 | Tezlik va ishonchlilik | WORKING | indekslar, sahifalash, siqish, lazy `three`; yuklama testi: 240 so‘rov/s da p95 25,9 ms (`TEST_REPORT.md`) |
| 35 | Zaxira va tiklash | WORKING | har kuni zaxira + tiklash sinovi (`backup.test.ts`); foydalanuvchi kompyuterida haqiqiy tiklash mashqi — tekshirilmagan |
| 36 | Testlar | WORKING · PARTIAL | unit + API + bot + brauzer E2E + xavfsizlik (ruxsatsiz kirish, rol, noto‘g‘ri fayl, takroriy to‘lov callback’i) ✓. Maktablararo testlar (maktab yo‘q), CI — yo‘q |
| 37 | Secrets | PARTIAL | topshiriqdagi nomlar moslashtirildi (shu bosqich, README jadvali); `SESSION_SECRET`/`JWT_SECRET` kerak emas (5-bo‘lim); `TELEGRAM_ADMIN_*` — 21-bo‘lim bilan birga |
| 38 | Deployment | PARTIAL | Docker + Caddy hujjatlangan; Replit — sozlanmagan (`ARCHITECTURE.md` 10-bo‘lim); APK/AAB/iOS yig‘ish — bu muhitda qilinmagan |
| 39 | README | PARTIAL | Windows (Git Bash) uchun to‘liq; Replit uchun — halol «hali sozlanmagan» bo‘limi va Secrets jadvali |

## 4. API endpointlar

Jami **165 HTTP yo‘l** (shu bosqichda +3: `GET /health`, `GET /robots.txt`, `GET /sitemap.xml`). Hammasi `server/src`
dan avtomatik sanalgan:

- **admin.ts** (36): `GET /api/admin/stats` · `GET /api/admin/system` · `GET|PUT /api/admin/school` · `GET|POST /api/admin/users` · `GET /api/admin/users/login-suggestion` · `PATCH|DELETE /api/admin/users/:id` · `POST /api/admin/users/:id/reset-password` · `GET /api/admin/students/export.pdf` · `POST /api/admin/students/:id/parent-code` · `GET /api/admin/students/:id/parents` · `DELETE /api/admin/students/:id/parents/:parentId` · `GET|POST /api/admin/classes` · `PATCH|DELETE /api/admin/classes/:id` · `GET|POST /api/admin/teachers/:id/homeroom` · `DELETE /api/admin/teachers/:id/homeroom/:classId` (2026-12-01: sinf rahbari o‘qituvchi kartasidan) · `GET|POST /api/admin/classes/:id/groups` · `POST /api/admin/classes/:id/groups/split` · `PATCH /api/admin/classes/:id/divisions` · `PATCH|DELETE /api/admin/groups/:id` · `PUT /api/admin/groups/:id/members` · `GET|POST /api/admin/subjects` · `PATCH|DELETE /api/admin/subjects/:id` · `GET|POST /api/admin/assignments` · `PATCH|DELETE /api/admin/assignments/:id` · `PUT /api/admin/schedule` · `DELETE /api/admin/schedule/:id` · `GET /api/admin/audit`
- **teacher.ts** (15): `GET /api/teacher/assignments` · `GET /api/teacher/schedule` · `GET /api/teacher/classes/:id/students` · `GET /api/teacher/homeroom` · `GET|POST /api/teacher/homework` · `PATCH|DELETE /api/teacher/homework/:id` · `GET|POST /api/teacher/grades` · `PATCH|DELETE /api/teacher/grades/:id` · `GET|PUT /api/teacher/attendance` · `GET /api/teacher/assignments/:id/students`
- **content.ts** (22): mavzular (`GET /api/topics/scopes`, `GET|POST /api/topics`, `GET|PATCH|DELETE /api/topics/:id`, `POST /api/topics/:id/materials`, `DELETE /api/materials/:id`), fayllar (`GET /api/files/:id`), vazifa va javoblar (`GET /api/students/:id/homework`, `GET /api/homework/:id`, `POST /api/homework/:id/submission`, `GET /api/homework/:id/submissions`, `GET /api/submissions/:id`, `POST /api/submissions/:id/review`, `GET /api/teacher/pending-reviews`), sertifikatlar (`GET|POST /api/certificates`, `GET|DELETE /api/certificates/:id`, `GET /api/admin/certificates`, `POST /api/admin/certificates/:id/review`)
- **imports.ts** (15): `POST|GET /api/admin/imports` · `GET /api/admin/imports/:id` · `POST …/:id/commit` · `POST …/:id/cancel` · `GET …/:id/rows` · `PATCH …/:id/rows/:index` · `GET|POST …/:id/rollback` · `GET …/:id/issues.csv` · `GET …/:id/issues.xlsx` · `GET …/:id/credentials.pdf` · `GET …/:id/credentials.csv` · `POST …/:id/regenerate-passwords` · `GET /api/admin/import-templates/:kind`
- **common.ts** (13): `GET /api/schedule` · `GET /api/students/:id/overview` · `GET /api/me/overview` · `GET /api/parent/children` · `POST /api/parent/link` · `GET|POST /api/announcements` · `GET /api/notifications` · `POST /api/notifications/read` · `GET /api/me/activity` · `GET /api/telegram/status` · `POST /api/telegram/link-code` · `DELETE /api/telegram/link`
- **payments.ts** (10 + 3 callback): `GET /api/plans` · `GET /api/me/subscription` · `POST /api/me/subscription/orders` · `GET /api/me/subscription/orders/:id` · `GET /api/admin/plans` · `PATCH /api/admin/plans/:id` · `GET /api/admin/payments` · `GET /api/admin/subscriptions` · `GET /api/admin/integrations` · `POST /api/admin/integrations/sms/check` · `POST /api/payments/callback/payme` · `POST /api/payments/callback/click/prepare` · `POST /api/payments/callback/click/complete`
- **location.ts** (9): `GET|POST|DELETE /api/parent/children/:id/location` · `GET|POST|DELETE /api/me/location` · `POST /api/me/location/consents/:id/:answer` · `DELETE /api/me/location/consents/:id` · `GET /api/admin/location`
- **ai.ts** (8): `GET /api/ai/status` · `GET|DELETE /api/ai/conversations` · `GET|DELETE /api/ai/conversations/:id` · `POST /api/ai/chat` · `POST /api/ai/conversations/:id/retry` · `POST /api/ai/teacher/material`
- **reports.ts** (8): `GET /api/lesson-times` · `PUT /api/admin/lesson-times/:shift` · `GET /api/timetable/class/:id` · `GET /api/timetable/teacher/:id` · `GET /api/reports/student/:id` · `GET /api/reports/assignment/:id` · `GET /api/reports/class/:id` · `GET /api/reports/school`
- **auth.ts** (5): `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` · `GET /api/auth/session` · `POST /api/auth/change-password`
- **monitoring.ts** (5): `POST /api/client-errors` · `GET /api/admin/monitoring` · `GET|POST /api/admin/backups` · `POST /api/admin/monitoring/errors/:id/resolve`
- **verification.ts** (4): `GET /api/me/verification` · `POST /api/me/verification/send` · `POST /api/me/verification/confirm` · `POST /api/admin/users/:id/unverify`
- **ai-admin.ts** (3): `GET /api/admin/ai` · `PUT /api/admin/ai/settings` · `POST /api/admin/ai/check`
- **setup.ts** (2): `GET|POST /api/setup` · **public.ts** (2): `GET /api/public/info` · `GET /api/public/news` · **seo.ts** (2): `GET /robots.txt` · `GET /sitemap.xml` · **realtime.ts** (3): `GET /api/events` · `GET /api/presence` · `GET /api/public/online` (2026-12-01: «Hozir onlayn») · **app.ts** (2): `GET /api/health` · `GET /health`

§29 modullariga solishtirish: auth, users, students/teachers/parents (`users` + rol), groups, subjects, schedules,
attendance, grades, assignments (homework), subscriptions, payments, notifications, telegram (bog‘lash), ai, imports,
analytics (reports), settings (school), audit — **bor**; `schools`, `exams`, `library` (to‘liq), `lessons` (onlayn),
`certificates` (yaratish/QR) — **yo‘q**.

**2026-11-12 holati:** jami **221** `app.get/post/put/patch/delete` yo‘li (`server/src/routes` dan sanalgan). Qo‘shilgan:

- **exams.ts**: `GET|POST /api/exams` · `GET|PUT|DELETE /api/exams/:id` · `POST /api/exams/:id/publish|close` ·
  `POST /api/exam-attempts/:id/grade` · `GET /api/me/exams` · `POST /api/exams/:id/start` · `PUT /api/exam-attempts/:id/answers` ·
  `POST /api/exam-attempts/:id/submit` · `GET /api/exam-attempts/:id` · `GET /api/students/:id/exams`
- **library.ts**: `GET|POST /api/library` · `GET /api/library/subjects` · `GET|PATCH|DELETE /api/library/:id` ·
  `GET /api/library/:id/file` · `POST /api/library/:id/ticket` (mobil ilova, 2 daqiqa)
- **requests.ts**: karta to‘lovlari `GET|POST /api/me/payment-requests` · `DELETE /api/me/payment-requests/:id` ·
  `GET /api/admin/payment-requests` · `POST …/:id/review|approve|reject` · `GET|PUT /api/admin/payment-settings`;
  bog‘lash arizalari `GET|POST /api/parent/link-requests` · `DELETE …/:id` · `GET /api/admin/link-requests` ·
  `GET /api/admin/link-requests/suggest` · `POST …/:id/approve|reject`; onlayn darslar `GET|POST /api/lessons` ·
  `PUT /api/lessons/:id` · `POST /api/lessons/:id/status` · `GET /api/students/:id/lessons`; `GET|PUT /api/me/notification-settings`
- **platform.ts**: `POST /api/public/school-applications` · `GET /api/platform/overview|applications|applications/:id|security|errors|health` ·
  `POST /api/platform/applications/:id/review` · `POST /api/platform/errors/:id/resolve`
- **public.ts**: `GET /api/public/plans` · `GET /api/public/certificates/:code` · `GET /api/public/certificates/:code/qr.svg`
- **content.ts**: `POST|DELETE /api/certificates/:id/share`; **reports.ts**: `GET /api/admin/export/users` ·
  `GET /api/export/grades` · `GET /api/export/attendance`

Har biri: zod validatsiya, rol/egalik tekshiruvi serverda, yagona xato formati; testlar — `modules.test.ts`.

**2026-11-13 holati:** jami **236** yo‘l. Onlayn darslar `requests.ts` dan alohida **lessons.ts** ga ko‘chdi va kengaydi:
`GET|POST /api/lessons` (ro‘yxat: `scope=upcoming|library|all`, `q`, fan/sinf/o‘qituvchi/sana/holat filtri, saralash,
sahifalash) · `GET /api/lessons/filters` · `GET|PUT /api/lessons/:id` · `POST /api/lessons/:id/status` ·
`GET /api/students/:id/lessons` · `POST /api/lessons/video-check` (yangi dars uchun joy) · `POST /api/lessons/:id/video-check` ·
`POST|DELETE /api/lessons/:id/video` · `GET /api/lessons/:id/video` (Range 206/416; cookie yoki `?ticket=`) ·
`POST /api/lessons/:id/video-ticket` (ilova, 4 soat) · `POST /api/lessons/:id/materials` ·
`DELETE /api/lessons/:id/materials/:materialId` · `POST …/materials/:materialId/ticket` · `GET …/materials/:materialId/file`.
Testlar — `online-lessons.test.ts`.

## 5. Ma’lumotlar bazasi (§28 bilan solishtirish)

48 jadval (`packages/core/src/db/schema.ts`), migratsiyalar `packages/core/drizzle/0000…0016` — hammasi qo‘shuvchi
(ma’lumot o‘chiradigan migratsiya yo‘q).

| §28 jadvali | Loyihada |
|---|---|
| users, roles | `users` + `user_role` enum (admin, teacher, student, parent) — `SUPER_ADMIN` yo‘q |
| schools, school_applications | **yo‘q** (`school_settings` — bitta maktab) |
| students, teachers, parents | alohida jadval emas: `users.role` + `student_profiles` (sinf), `teaching_assignments` (o‘qituvchi) |
| parent_student_links | `parent_links` (+ `parent_link_codes` — bir martalik kodlar) |
| groups, subjects, classrooms | `classes`, `class_groups` + `class_group_members`, `subjects`; xona — `classes.room` va jadval yozuvida |
| lessons, schedules | `schedule_entries`, `lesson_times`, `teaching_assignments` |
| attendance, grades | `attendance`, `grades` (`school_id`, `note`, baho turi — yo‘q) |
| assignments, assignment_submissions | `homework`, `homework_submissions` + `submission_files` |
| exams, exam_questions, exam_attempts | **yo‘q** |
| notifications, notification_preferences | `notifications` bor; sozlamalar — **yo‘q** |
| subscriptions, subscription_plans, payments, payment_receipts | `subscriptions`, `subscription_plans`, `payments` bor; cheklar — **yo‘q** |
| ai_settings, ai_usage_logs | `ai_settings`, `ai_requests`, `ai_usage`, `ai_provider_status`, `ai_jobs`, `ai_conversations`/`ai_messages` |
| telegram_accounts, telegram_messages | `telegram_accounts`, `telegram_link_codes`, `telegram_processed_updates` (takroriy update himoyasi) |
| library_items | **yo‘q** (`topics` + `topic_materials` + `files` — dars materiallari) |
| certificates | `certificates` (yuklash + tekshiruv; raqam/QR — yo‘q) |
| audit_logs | `audit_logs` (`school_id`, `result` — yo‘q) |
| import_jobs, import_rows | `import_jobs` (qatorlar shu yozuv ichida, JSON) |
| system_settings | `school_settings`, `director_settings`, `ai_settings`, `service_status`, `bot_status` |

## 6. Login va rollar

Login + parol (scrypt), sayt — cookie sessiya, ilova — bearer token; vaqtinchalik parol muddati; birinchi kirishda parolni
almashtirish; administrator parolni ko‘rmaydi, faqat tiklaydi. Direktor — sozlamadan yoki `/setup` dagi birinchi
administrator (`director.test`, `setup.test`). Rollar faqat serverda tekshiriladi; frontenddagi yashirish — faqat qulaylik.
Shu bosqichda: muvaffaqiyatli kirish (`auth.login`, sayt/ilova) va **mavjud hisobga** noto‘g‘ri urinish
(`auth.login_failed`: login, sabab, IP) auditga yoziladi; noma’lum login va yozilgan matn saqlanmaydi.

## 7. Telegram botlar

4 rol boti + yordam boti (yoki bitta umumiy bot), polling/webhook, takroriy update himoyasi, bitta token — bitta jarayon
(advisory lock), kod bilan bog‘lash, bildirishnomalar navbati. Tekshirilgan: `bots.test.ts` (38), `polling-lock.test.ts`,
`e2e:bots` 30/30 — **lokal Telegram o‘rinbosari bilan**; haqiqiy Telegram bu muhitdan yopiq (api.telegram.org).
Yetishmaydi: platforma egasining boti (§21), Premium/to‘lov holati bo‘limi (§20). **2026-11-16:** 6 bot — 4 rol boti,
@user28_cod_bot (tasdiqlash kodlari, yordam), @super_adminuz_bot (Premium va Super Admin paneli) — bitta jarayonda, har
birining holati alohida (`/health`, `npm run dev` xulosasi, «🤖 Botlar holati»); `e2e:all-bots` 13/13 (lokal o‘rinbosar).

## 8. Ziyo AI

To‘rt provayder, admin panelda tartib, zaxira, bepul tarif limitlarini tanish, kunlik limit, monitoring, ishga tushishda
haqiqiy tekshiruv, kalitlar faqat serverda. Tekshirilgan: `ai.test.ts`, `ai-admin.test.ts`, `ai-roles.test.ts`,
`e2e:ai` 21/21 — **provayderlarning formatini aynan gapiradigan lokal o‘rinbosar bilan**; haqiqiy kalit bu muhitda yo‘q
va Google/OpenAI manzillari yopiq. Haqiqiy kalit bilan: foydalanuvchi kompyuterida `npm run tekshir` va «AI sozlamalari» →
«Hammasini tekshirish».

## 9. Xatolar guruhlari (§43.10)

| Guruh | Topilganlar |
|---|---|
| A. Build / TypeScript / lint / test | yo‘q (1-bo‘lim) |
| B. Xavfsizlik — topildi va **tuzatildi** | (1) Groq API kaliti serverning «o‘z sirlari» ro‘yxatida yo‘q edi: monitoringga saqlanadigan xato matnida kalit odatiy shaklda bo‘lmasa (masalan, so‘zga yopishgan), u niqoblanmasdi — tuzatishsiz test yiqilishi tekshirildi. (2) Kirish va kirish xatolari auditga yozilmasdi (§33) |
| C. Xavfsizlik — ko‘rik/qaror kerak | `trustProxy` production’da shartsiz (KI-01); npm advisory’lar (KI-02, KI-03); administratorlar uchun 2FA yo‘q (KI-04); kirish cheklovi xotirada (KI-05); parolni o‘zi tiklash yo‘q (KI-06) |
| D. Topshiriq bilan ziddiyat | qo‘lda chek tasdiqlash ↔ avvalgi «faqat to‘lov tizimi tasdig‘i» qoidasi (KI-07); bot core orqali ↔ «faqat backend API orqali» (KI-08); «Register» (o‘zi ro‘yxatdan o‘tish) ↔ hisoblarni maktab ochishi |
| E. Yetishmayotgan modullar | multi-school + SUPER_ADMIN, i18n, ochiq sahifalar (About…Terms), imtihonlar, onlayn darslar, chat, kutubxona katalogi, QR sertifikatlar, platforma admin boti, bildirishnoma sozlamalari, XLSX/CSV eksport, Replit konfiguratsiyasi |
| F. Bu muhitda tekshirib bo‘lmaydi | haqiqiy Telegram, AI kalitlari, Payme/Click kassalari, Eskiz SMS, telefon (Expo Go), Windows kompyuteri, Replit, Docker image yig‘ish (Docker Hub yopiq) |

## 10. Eng muhim 10 ta muammo

| # | Muammo | Nega muhim | Bosqich (`IMPLEMENTATION_PLAN.md`) |
|---|---|---|---|
| 1 | Multi-school, `SUPER_ADMIN`, tenant isolation yo‘q | §5, §6, §28, §29 va §42 mezonining asosi; eng katta va eng xavfli migratsiya | 3 |
| 2 | To‘lov qoidalari zid: §19 qo‘lda chek ↔ avvalgi «faqat haqiqiy to‘lov tizimi» qoidasi | qaror bo‘lmasa Premium modulini yakunlab bo‘lmaydi; kod yozilmadi | 6 (qaror) |
| 3 | Replit/hosting tayyor emas: `.replit` yo‘q, published fayl tizimi doimiy emas, Autoscale’da polling bot va fon ishlari uxlaydi | yuklangan fayllar va zaxiralar yo‘qolishi mumkin | 2, 7 |
| 4 | i18n yo‘q — matnlar komponentlarda | §8; keyin qo‘shish qimmatlashadi | 9 (asosi 2-da) |
| 5 | Imtihon va testlar moduli yo‘q | §26 — ta’lim yadrosi | 5 |
| 6 | Davomat/baholar talabdan orqada: `LEFT_EARLY`, izoh, baho turlari, o‘zgarish sababi, davomatning har bir o‘quvchi bo‘yicha auditi | §11, §14, §17 | 5 |
| 7 | Ochiq sahifalar yo‘q: Privacy, Terms, About, Pricing, FAQ, maktab arizasi | bolalar ma’lumoti va GPS bor — maxfiylik siyosati ayniqsa zarur | 4 |
| 8 | Platforma egasining Telegram boti yo‘q; user botda Premium/to‘lov holati yo‘q | §20, §21 | 7 |
| 9 | Xavfsizlik: 2FA, parolni o‘zi tiklash, `trustProxy`, mobil bog‘liqliklarda 6 high | administrator hisobi — eng qimmatli nishon | 3, 10 |
| 10 | Kutubxona katalogi, onlayn darslar, chat, QR sertifikatlar, bildirishnoma sozlamalari, XLSX/CSV eksport | §16, §23–§27 | 5, 7 |

## 11. Shu bosqichda qilingan tuzatishlar

Kichik va xavfsiz (ma’lumot o‘zgartirmaydi, migratsiya yo‘q): to‘liq `/health` (+ `/api/health` kengaytirildi, eski
maydonlar saqlangan), kirish auditi, Groq kalitini niqoblash, robots.txt / sitemap.xml / Open Graph, Secret nomlari
moslashtirildi. Fayllar, testlar va natijalar: `PROGRESS.md`.

## 12. Penetratsion sinov (2026-11-26)

Egasining so‘rovi: «kiber hujum qil, zaifligini top va o‘sha zaiflikni yop». Hujum shu muhitda **o‘z nusxamizga** qilindi
(lokal server, sinov bazalari; boshqa tizimga hech narsa yuborilmadi): kod ko‘rigi + haqiqiy so‘rovlar (Fastify `inject` va
production build’ga HTTP orqali). Har bir topilma avval hujum testi bilan **tasdiqlandi** (tuzatishdan oldin test yiqildi),
keyin yopildi; testlar doimiy regressiya sifatida qoldi: `server/src/test/pentest.test.ts`, `packages/core/src/test/throttle.test.ts`,
`server/src/test/app-release.test.ts`, `e2e/security-e2e.mts`.

| # | Daraja | Zaiflik | Hujum dalili (tuzatishdan oldin) | Tuzatish | Holat |
|---|---|---|---|---|---|
| P-1 | Yuqori | Har qanday cheklov «sessiya tokeni» bo‘yicha hisoblanardi — tekshirilmagan tokenga ham. Har so‘rovga tasodifiy `Authorization: Bearer …` qo‘shilsa, anonim cheklovlar (kirish 300/15 daq, maktab arizasi 5/soat, xato xabari 20/daq, sertifikat tekshiruvi, 2FA, chipta) umuman ishlamasdi | 7 ta soxta tokenli ariza — 7 tasi qabul (5 ta bo‘lishi kerak) | Cheklov kaliti faqat server **tekshirgan** sessiya (`request.sessionId`), aks holda IP; sayt fayllari cheklanmaydi (`server/src/app.ts`) | YOPILDI |
| P-2 | O‘rta | Production rejimida proksisiz (masalan, `./sayt.sh` + `HOST=0.0.0.0`, telefonlar Wi-Fi’da) mijozning o‘z `X-Forwarded-For` sarlavhasiga ishonilardi — har IP cheklovida o‘zi «manzil» tanlardi | kod tahlili: production’da `trustProxy` = «birinchi bo‘g‘inga ishon» — proksi bo‘lmasa bu mijozning o‘zi; endi production build’da e2e tekshiradi | `TRUST_PROXY` (standart 0 — sarlavhaga ishonilmaydi); `docker-compose.yml` Caddy uchun 1 qo‘yadi (KI-01 yopildi) | YOPILDI |
| P-3 | O‘rta | Kirmagan har kim `POST /api/client-errors` orqali cheksiz yangi «xato» yozib, platforma egasiga Telegram ogohlantirishlari oqimini va bazada cheksiz qatorlarni yarata olardi | 80 ta anonim xabar → egaga 79 ta ogohlantirish | Anonim xabar egaga yuborilmaydi; soatiga 30 ta yangi turdan keyin bitta «birlashtirildi» qatoriga yig‘iladi; egaga xato ogohlantirishi soatiga 10 ta + bitta «ko‘p yangi xato» (`services/monitoring.ts`) | YOPILDI |
| P-4 | O‘rta | CSV injection: import hisobotlari (`issues.csv`) va kirish ma’lumotlari (`credentials.csv`) yuklangan fayldagi `=`, `+`, `-`, `@` bilan boshlanadigan katakni o‘zgarishsiz yozardi — Excel uni formula sifatida ishga tushiradi (yonidagi parollarni `HYPERLINK` bilan tashqariga yuborishi mumkin) | `=1+1` sinf nomi `issues.csv` da formula bo‘lib qoldi | Umumiy `lib/csv.ts` (`'` bilan matnga aylantiradi) — eksport bilan bir xil | YOPILDI |
| P-5 | Past–o‘rta | Kirish qulfi xotira chegarasi (50 000 kalit) oshganda **eng eski** kalitni o‘chirardi — ko‘p soxta urinish bilan hujum qilinayotgan hisobning qulfini ochish mumkin edi | birlik testi: 500 ta soxta kalitdan keyin qulf yo‘qolardi | Qulflangan kalit hech qachon o‘chirilmaydi; avval muddati o‘tgan, keyin qulflanmagan kalitlar (`lib/throttle.ts`) | YOPILDI |
| P-6 | Past–o‘rta | Hisobni qulflash orqali xizmatdan mahrum qilish: loginni bilgan odam 4 ta manzildan 30 marta noto‘g‘ri parol yozsa, egasi ham 15 daqiqa kira olmasdi (har 15 daqiqada takrorlanadi) | sinov: 32 ta noto‘g‘ri urinishdan keyin to‘g‘ri parol bilan ham 429 | Imzolangan «bu brauzer avval kirgan» cookie (`auth/device.ts`, HttpOnly, SameSite=Strict): egasining brauzeri parol bilan kiradi; boshqalarga qulf saqlanadi | YOPILDI |
| P-7 | Past | APK yuklashda `classes.dex` to‘liq ochilardi — «ZIP bomba» server xotirasini to‘ldirishi mumkin edi (faqat asosiy maktab ma’muriyati yuklay oladi) | — | Faqat manifest ochiladi, hajmi oldindan tekshiriladi; 200 MB bomba testi | YOPILDI |
| P-8 | Yuqori (sozlama) | CI APK’ni Expo/React Native shabloni bilan **hammaga tarqatilgan** sinov kaliti bilan imzolaydi (SHA-256 `FA:C6:17:45…3B:9C`, tekshirildi): shu kalit bilan istalgan kishi soxta «yangilanish» yasay oladi — Wi-Fi (http) rejimida server o‘rniga javob bergan qurilma yoki o‘g‘irlangan ma’muriyat hisobi orqali | sertifikat shablondan olinib solishtirildi | Kodda: imzo aniqlanadi, ma’muriyatga ogohlantirish (ochiq javobda yo‘q). To‘liq yechim — egasi o‘z kalitini GitHub’ga qo‘shadi (`mobile/README.md`) | OCHIQ (KI-54) |
| P-9 | Ma’lumot | Wi-Fi rejimi (http, serverni avtomatik topish) serverning haqiqiyligini tekshira olmaydi — shu tarmoqdagi qurilma o‘zini server deb ko‘rsatishi mumkin | — | Sinov uchun mo‘ljallangan; o‘quvchilar uchun https domen (`docs/ORACLE.md`) | BY DESIGN (KI-55) |

**Tekshirilgan va zaiflik topilmagan:** SQL injection (Drizzle parametrlari, xom SQL yo‘q); saqlanadigan XSS (React, xavfsiz
Markdown, `javascript:` havolalar bloklanadi); CSRF (SameSite=Strict + maxsus sarlavha + Origin); sessiyalar (bazada xesh,
chiqish / parol almashtirish / o‘chirishda bekor); fayl yuklash (turi mazmundan, oq ro‘yxat, `nosniff`); path traversal
(server yaratgan kalitlar); maktablararo izolyatsiya (RLS) va rollar devori (280+ yo‘l, `route-security.test.ts`); Telegram
webhook siri majburiy; LiveKit webhook imzosi; AI kalitlari frontendga chiqmaydi; ochiq yo‘naltirish yo‘q; source map
chiqmaydi; `/api/health` da sir yo‘q; SSRF (tashqi manzillar faqat server sozlamasidan); prototype pollution (Fastify
JSON himoyasi); mass assignment (zod noma’lum maydonlarni tashlaydi); xatolarda stack trace yo‘q.
