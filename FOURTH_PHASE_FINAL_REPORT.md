# 4-BOSQICH — YAKUNIY HISOBOT

Sana: 2026-yil 4-noyabr · asos: `011abc1` (import rollback) · bu hisobotdagi o‘zgarishlar shu commit ustida.

## Xulosa

**4-bosqich: COMPLETE** — uchala qolgan vazifa (AI zaxirasi, login/parol tizimi, o‘quvchilar ro‘yxati PDF) va
qolgan tekshiruvlar bajarildi; bu muhitda ishga tushirish mumkin bo‘lgan barcha testlar o‘tdi (raqamlar pastda va
`TEST_REPORT.md` da).

**Bitta istisno — BLOCKED:** PDF/rasmni **haqiqiy** Claude, ChatGPT va Gemini API’lari bilan o‘qish sinab ko‘rilmadi:
bu muhitda birorta ham AI kaliti yo‘q, OpenAI va Google manzillari esa tarmoq tomonidan yopiq (`CONNECT 403`). Kod
uchala API’ning formatini aynan gapiradigan lokal o‘rinbosarda to‘liq sinalgan. Haqiqiy kalitlar bilan o‘z
kompyuteringizda bitta buyruq: `npm run tekshir:pdf -- hujjat.pdf` (pastda).

Holat belgilari: **VERIFIED** — avtomatik test va brauzer/E2E bilan tasdiqlangan · **TESTED** — unit/API testi bilan ·
**IMPLEMENTED** — kod bor, alohida testsiz · **BLOCKED** — tashqi kalit/servis yo‘qligi sababli sinab bo‘lmadi.

---

## 1. Vazifalar va holati

### A. 4-bosqichni yakunlash

| № | Talab | Holat | Dalil |
|---|---|---|---|
| 1 | Claude ishlamasa PDF/rasm uchun zaxira AI (ChatGPT, Gemini) | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy API) | `ai-extract.test.ts` 8/8, `features.test.ts`, `e2e:phase4` («ChatGPT read it after Claude failed») |
| 2 | Provayderlar ishlamasa aniq xato; noto‘g‘ri o‘qilgan ma’lumot avtomatik tasdiqlanmaydi | VERIFIED | hammasi o‘qiy olmasa har birining sababi; tasdiqsiz saqlash — 409 `ai_review_required`; brauzerda saqlash tugmasi o‘chiq |
| 3 | Yangi o‘quvchiga xavfsiz login va parol | VERIFIED | `credentials.test.ts`, `e2e:phase4` |
| 4 | Loginlar takrorlanmaydi | VERIFIED | 12 ta adash → `aliyev.vali`, `aliyev.vali2`…; bir vaqtda 5 ta yaratish — 5 xil login; band login — 409 |
| 5 | Parollar xavfsiz xeshda | VERIFIED | scrypt (N=2¹⁵, r=8, p=1); import, audit va `users` jadvalida ochiq parol yo‘qligi test bilan |
| 6 | Vaqtinchalik parol ota-ona va boshqalarga ko‘rsatilmaydi | VERIFIED | ota-ona API’larida parol yo‘q; tiklash va login varaqalari — 403 (`credentials.test.ts`) |
| 7 | Birinchi kirishda parolni almashtirish | VERIFIED | serverda majburiy (`session.ts`); `credentials.test.ts`, `e2e:web` |
| 8 | O‘quvchilar ro‘yxati PDF | VERIFIED | `student-export.test.ts` 4/4, `e2e:phase4` (kompyuter va 320 px telefon) |
| 9 | Ustunlarni tanlash; parol hech qachon eksport qilinmaydi | VERIFIED | «password» ustuni — 400; PDF matnida parol/xesh yo‘q (test) |
| 10 | Hisobni o‘chirish tugmasi brauzerda to‘liq sinalsin | VERIFIED | `e2e:phase4`: tasdiq oynasi, ishlatilmagan hisob o‘chdi, ishlatilgani sababi bilan rad etildi va qoldi; `e2e:import` |
| 11 | Rollback, qatorni tuzatish, guruhlar, jadval regressiyasi | VERIFIED | `e2e:import` 37/37, `e2e:groups` 114/114, `e2e:web` 119/119 |

### «4-BOSQICHNI YAKUNLASH» — batafsil talablar

**1. PDF/rasm zaxira AI**

| Talab | Holat |
|---|---|
| Claude bilan PDF import saqlanadi; ishlamasa sozlangan OpenAI yoki Gemini’ga avtomatik o‘tadi | VERIFIED (lokal o‘rinbosar) |
| Provayderlar uchun yagona adapter tizimi | IMPLEMENTED — `ai/extract-format.ts` (umumiy so‘rov, sxema, qatorlar), `ai/extract-providers.ts` (OpenAI, Gemini), `ai/anthropic-extract.ts`; tartib — «AI sozlamalari»dagi zanjir |
| PDF va rasmlardan o‘quvchi ma’lumotini o‘qish | VERIFIED (lokal o‘rinbosar: PDF — `input_file`/`document`, rasm — `input_image`/`inlineData`) |
| Natija importdan oldin ko‘rsatiladi | VERIFIED |
| Noaniq ism, familiya, sinf yoki guruh avtomatik tasdiqlanmaydi | VERIFIED — AI qatorlari faqat «asl hujjat bilan solishtirdim» tasdig‘i bilan; noaniq qator xato/ogohlantirish va «Tuzatish» bilan |
| API kalitlari faqat serverda | VERIFIED — brauzer va telefonga yuborilmaydi; loglarda yo‘q (`e2e:ai`) |
| Haqiqiy API bilan test | **BLOCKED** — kalit yo‘q, OpenAI/Google manzillari yopiq. Vosita tayyor: `npm run tekshir:pdf` |

**2. Login va parol**

| Talab | Holat |
|---|---|
| Avtomatik noyob login (import va endi qo‘lda yaratishda ham) | VERIFIED |
| Xavfsiz tasodifiy vaqtinchalik parol (`crypto.randomInt`) | VERIFIED |
| Kuchli xesh | VERIFIED |
| Birinchi kirishda almashtirish | VERIFIED |
| Parolni tiklash jarayoni (administrator boshlaydi, sessiyalar yopiladi, yangi muddat) | VERIFIED |
| Administrator parolni ko‘ra olmaydi, faqat tiklashni boshlaydi | VERIFIED — bazada faqat xesh; ro‘yxat API’sida parol/xesh yo‘q. Tiklashda yangi **vaqtinchalik** parol bir marta ko‘rsatiladi (shaxsan berish uchun); foydalanuvchi qo‘ygan parolni hech kim bilmaydi |
| Ota-ona faqat tasdiqlangan farzandining loginini ko‘radi, parolini emas | TESTED |
| Adashlar faqat ism bo‘yicha birlashtirilmaydi | TESTED — boshqa sinfdagi adash: yangi hisob + ogohlantirish; bir sinfdagi ikki adash: xato, login so‘raladi |
| Importda mavjud hisob qayta yaratilmaydi | TESTED — xuddi shu fayl qayta: 0 ta yangi |
| Login qoidalari hujjatlashtirilgan | IMPLEMENTED — README «Loginlar va vaqtinchalik parollar» |
| Login ma’lumotini xavfsiz yetkazish | IMPLEMENTED — login varaqalari PDF (1 soat, faqat import tasdiqlangan joyda, Telegram’da `protect_content`), shaxsan berish tavsiyasi, `TEMP_PASSWORD_DAYS` muddati |

**3. O‘quvchilar ro‘yxati PDF**

| Talab | Holat |
|---|---|
| Butun maktab / sinf / guruh / qidiruv natijasi | VERIFIED |
| Ustunlarni tanlash | VERIFIED |
| O‘zbek harflari to‘g‘ri | VERIFIED (Noto Sans; «O‘tkirova Gʻuncha» PDF matnidan tekshirilgan) |
| Sahifa raqami, sana, maktab nomi | VERIFIED |
| Professional ko‘rinish, katta ro‘yxat avtomatik sahifalarga | VERIFIED — 1 200 o‘quvchi: 20+ sahifa, sarlavha har sahifada, 20 s dan kam |
| Faqat ruxsat etilgan ma’lumot; parol va maxfiy ma’lumot yo‘q | VERIFIED — faqat administrator; o‘qituvchi/ota-ona/o‘quvchi — 403; audit ismsiz |

---

## 2. Yangi va o‘zgargan fayllar

**Yangi:** `packages/core/src/ai/extract-format.ts`, `packages/core/src/ai/extract-providers.ts`,
`packages/core/src/services/student-export.ts`, `packages/core/drizzle/0016_temp_password_expiry.sql` (+ snapshot),
`web/src/components/StudentExport.jsx`, `scripts/check-pdf.ts`, `e2e/phase4-e2e.mts`, testlar
(`packages/core/src/test/ai-extract.test.ts`, `server/src/test/credentials.test.ts`, `server/src/test/student-export.test.ts`),
hisobotlar (`FOURTH_PHASE_FINAL_REPORT.md`, `FIFTH_PHASE_REPORT.md`, `TEST_REPORT.md`, `FEATURE_STATUS.md`, `CHANGELOG.md`).

**O‘zgargan (asosiylari):** `packages/core/src/ai/{extract,anthropic-extract,errors,provider}.ts`,
`packages/core/src/services/{users,imports,pdf,audit,director}.ts`, `packages/core/src/import/plan.ts`,
`packages/core/src/{config,db/schema}.ts`, `packages/core/src/testing/fake-ai.ts`,
`server/src/routes/{admin,auth,imports}.ts`, `web/src/pages/admin/{Users,Import}.jsx`, `web/src/styles/features.css`,
`bot/src/{render,roles/admin}.ts`, `docker-compose.yml`, `.env` namunalari, `README.md`, `server/README.md`,
`scripts/package-apps.mjs`, `package.json` (`e2e:phase4`, `tekshir:pdf`), `server/package.json` (`unpdf` — faqat test uchun).

## 3. Ma’lumotlar bazasi

- Migratsiya `0016_temp_password_expiry`: `users.temp_password_expires_at` ustuni qo‘shiladi — **faqat qo‘shuvchi**,
  hech narsa o‘chmaydi. Mavjud hisoblarda qiymat bo‘sh (muddat cheklanmagan) — avvalgi xatti-harakat saqlanadi.
- Sinaldi: test bazasi (PostgreSQL 16) va `npm run dev` ichki PostgreSQL 18 (mavjud bazaga qo‘llanishi).
- Hech qanday ma’lumot o‘chirilmadi; hech qanday mavjud jadval o‘zgartirilmadi.

## 4. API o‘zgarishlari

- `POST /api/admin/imports/:id/commit` {reviewed} — AI o‘qigan import uchun `reviewed: true` majburiy (aks holda 409).
- `GET /api/admin/students/export.pdf` — o‘quvchilar ro‘yxati (administrator, 30/daqiqa).
- `POST /api/admin/users` — `login` ixtiyoriy (avtomatik `familiya.ism`); `GET /api/admin/users/login-suggestion`.
- `POST /api/auth/login` — muddati o‘tgan vaqtinchalik parol: 403 `temp_password_expired` (faqat parol to‘g‘ri bo‘lsa).
- Import hisobotida `ai.provider` va `ai.failed` (qaysi AI o‘qidi, qaysilari nima sababdan o‘qiy olmadi).

## 5. Testlar (qisqacha; batafsil — `TEST_REPORT.md`)

Hammasi shu muhitda haqiqatan ishga tushirilgan:

- Unit + API: **core 44, server 134, bot 30 — 208/208**; typecheck (tokens, core, server, bot, mobil), lint, build — o‘tdi.
- Brauzer va jarayonlar E2E (yangilangan nusxada, production build): `npm run dev` 23/23 · bot+sayt 28/28 ·
  AI «Ziyo» 17/17 · sayt 119/119 · guruhlar 114/114 · import (tuzatish, rollback) 37/37 · **4-bosqich 26/26** ·
  barcha rollar smoke 96/0 · Premium 54/54 · yuklama (60 foydalanuvchi, 240 so‘rov/s, p95 25,9 ms, xatosiz).
- Regressiyadan keyingi kichik o‘zgarishlar uchun yakuniy kodda qayta: unit/API 208/208, `e2e:phase4` 26/26,
  `e2e:bots` 28/28.

## 6. Ma’lum cheklovlar

- Haqiqiy AI API bilan PDF o‘qish — BLOCKED (yuqorida).
- Botda PDF/rasm import zaxirasi bot jarayonidagi kalitlar bilan ishlaydi (`bot/.env` yoki Docker’da umumiy `.env`);
  botda faqat Claude kaliti bo‘lsa, zaxira yo‘q — saytda uchalasi ishlaydi.
- Vaqtinchalik parolni administratorni chetlab, to‘g‘ridan-to‘g‘ri SMS/Telegram orqali yuborish — qilinmagan (5.7).
- `unpdf` faqat testlarda (PDF matnini o‘qish uchun), ishlab chiqarish kodiga kirmaydi.

## 7. Kerakli sozlamalar

`server/.env` (va kerak bo‘lsa `bot/.env`): `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` (kamida bittasi —
PDF/rasm uchun), ixtiyoriy `AI_EXTRACT_MODEL`, `OPENAI_EXTRACT_MODEL`, `GEMINI_EXTRACT_MODEL`, `TEMP_PASSWORD_DAYS`
(standart 7). Excel/CSV import va boshqa hamma narsa kalitsiz ishlaydi.

## 8. Haqiqiy API bilan tekshirish (sizning kompyuteringizda)

```bash
# server/.env ga kalitlarni yozing, keyin:
npm run tekshir                              # har bir kalitga bitta kichik savol
npm run tekshir:pdf -- ~/Desktop/royxat.pdf  # har bir xizmat shu PDF ni alohida o‘qiydi
npm run tekshir:pdf -- jadval.jpg --tur jadval
```

## 9. Keyingi qadam

5-bosqich — `FIFTH_PHASE_REPORT.md`: audit va bosqichma-bosqich reja. Birinchi modul: **5.1 — o‘quvchi va ota-ona
uchun o‘zlashtirish statistikasi.**
