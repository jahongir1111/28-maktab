# Test hisoboti (TEST_REPORT)

Sana: 2026-yil 4-noyabr (oxirgi bo‘lim — 38, 2026-12-08). **Bu yerda faqat haqiqatan ishga tushirilgan testlar** — raqamlar dastur chiqishidan olingan.
Ishga tushirilmagan yoki tashqi sabab bilan to‘silgan sinovlar alohida bo‘limda.

Muhit: Linux (2 yadroli virtual mashina), Node.js 22, PostgreSQL 16.15 (testlar), ichki PostgreSQL 18.4 (`npm run dev`),
Chromium (Playwright). Tashqi servislar (Telegram, Claude/ChatGPT/Gemini, Eskiz, Payme, Click) o‘rnida — ularning API
formatini aynan gapiradigan lokal o‘rinbosarlar va TEST-ONLY kalitlar. Haqiqiy talaba ma’lumoti ishlatilmagan.

## 1. Yakuniy kod ustida (ishchi nusxa, commit oldidan)

| Tekshiruv | Buyruq | Natija |
|---|---|---|
| Unit — core | `npm test` | **44/44** (4 fayl; shundan `ai-extract.test.ts` 8) |
| API — server (alohida TEST bazasi) | `npm test` | **134/134** (19 fayl; `credentials` 5, `student-export` 4, `features` 12) |
| Bot (soxta Telegram API) | `npm test` | **30/30** |
| Typecheck | `npm run typecheck` + `mobile: tsc --noEmit` | o‘tdi (tokens, core, server, bot, mobil) |
| Lint + format | `npx biome check .` | 0 xato (335 fayl) |
| Production build | `npm run build` | o‘tdi |
| 4-bosqich brauzer E2E | `npm run e2e:phase4` | **26/26** |
| Bot + sayt alohida jarayonlar | `npm run e2e:bots` | **28/28** |
| `npm run tekshir:pdf` (lokal o‘rinbosarga qarshi) | qo‘lda | Claude — kalit xatosi aniq sabab bilan, ChatGPT va Gemini — 2 qatordan; kalitsiz, PDF bo‘lmagan fayl, noto‘g‘ri `--tur` — tushunarli xabar |

## 2. To‘liq regressiya (yangilangan nusxada, 2026-11-04, 03:38–03:51 UTC)

Ishchi nusxa alohida papkaga ko‘chirildi (`npm install` bilan — lock fayl o‘zgargan), ketma-ket:

| Bosqich | Natija |
|---|---|
| Production build | o‘tdi |
| `npm run dev` noldan (oddiy foydalanuvchi, psevdo-terminal, ichki PostgreSQL 18, 0016 migratsiyasi) | **23/23** |
| Bot + sayt E2E (`e2e:bots`) | **28/28** |
| AI «Ziyo» E2E (`e2e:ai`, 3 provayder o‘rinbosari) | **17/17** |
| Sayt brauzer E2E (`e2e:web`) | **119/119** |
| Guruhlar brauzer E2E (`e2e:groups`) | **114/114** |
| Import: tuzatish va orqaga qaytarish (`e2e:import`) | **37/37** |
| 4-bosqich (`e2e:phase4`) | **26/26** |
| Barcha rollar smoke | **96 tekshiruv, 0 muammo** |
| Premium (SMS, Payme, Click, joylashuv) | **54/54** |
| Yuklama (`e2e:load`, 60 foydalanuvchi) | xatosiz — pastda |

Yuklama natijasi (shu mashinada server, PostgreSQL va sinov dasturi birga): doimiy 240 so‘rov/s — p50 6,3 ms, p95
25,9 ms, p99 57,3 ms, hammasi 200; 60 ta parallel × 5 — p50 196 ms, p95 302 ms; baho 60/60 ochiq sahifaga 31 ms ichida
yetdi; 60 sahifa bir zumda qayta yuklanganda p95 344 ms, 0–2 s ga yoyilganda p95 13 ms.

Regressiyadan keyin o‘zgargan kod (AI o‘qish modullarini sof modulga ajratish, `tekshir:pdf`, bot matni, hujjatlar)
uchun 1-bo‘limdagi testlar yakuniy kodda **qayta** ishga tushirildi.

## 3. 4-bosqich testlari nimani tekshiradi

- `ai-extract.test.ts` (8): Claude PDF’ni `document` sifatida o‘qiydi; Claude xato → ChatGPT (`input_file`, qat’iy JSON
  sxema, `store: false`); Claude va ChatGPT xato → Gemini rasmni `inlineData` bilan; rasm Claude’ga `image` blok,
  ChatGPT’ga `input_image`; xato sabablari ma’muriyat tilida; hammasi xato — har birining sababi; provayder yo‘q —
  aniq xabar; xavfsizlik filtri rad etgan javob ma’lumot sifatida o‘tmaydi; JSON bo‘lmagan javob — xato, bo‘sh qator emas.
- `features.test.ts`: AI import tasdiqsiz — 409 `ai_review_required`, tasdiq bilan saqlanadi; hisobotda provayder va
  xatolar.
- `credentials.test.ts` (5): 12 adash → noyob loginlar, transliteratsiya, band login — 409, qayta import 0 ta yangi;
  qo‘lda yaratishda avtomatik login (adash — `…2`, bir vaqtda 5 ta — 5 xil, faqat administrator); parol shakli, scrypt,
  ochiq parol hech qayerda yo‘q; birinchi kirishda almashtirish; muddat tugashi (403 faqat to‘g‘ri parolda), tiklash;
  ota-ona login ko‘radi, parol — yo‘q, tiklash/varaqalar — 403.
- `student-export.test.ts` (4): sinf, guruh, qidiruv, butun maktab, faolsizlar; o‘zbek harflari, sana, sahifa raqami;
  parol yo‘q, faqat administrator, noma’lum ustun — 400, audit ismsiz; 1 200 o‘quvchi — 20+ sahifa, sarlavha har
  sahifada, 20 s dan kam.
- `e2e:phase4` (26): brauzerda AI PDF import (Claude xato → ChatGPT), tasdiqsiz saqlab bo‘lmaydi, tarix holati
  yangilanadi, saqlandi; PDF ro‘yxat (fayl nomi, ustunlar, harflar, parolsiz); qo‘lda hisob yaratish — avtomatik login
  oldindan ko‘rinadi, parol bir marta; ishlatilmagan hisob o‘chdi, ishlatilgani sababi bilan qoldi; muddati o‘tgan parol
  (320 px, tungi rejim); telefonda eksport oynasi va yuklab olish; har bir ekran kengligi tekshirildi.

## 4. Ishga tushirilmagan / to‘silgan sinovlar

| Sinov | Holat | Sabab |
|---|---|---|
| PDF/rasmni haqiqiy Claude, ChatGPT, Gemini bilan o‘qish | **BLOCKED** | bu muhitda AI kaliti yo‘q; `api.openai.com` va `generativelanguage.googleapis.com` tarmoqda yopiq (`CONNECT 403`). O‘z kompyuteringizda: `npm run tekshir:pdf -- hujjat.pdf` |
| Haqiqiy Telegram, Eskiz, Payme, Click | BLOCKED | token va kassa yo‘q (lokal o‘rinbosarlar bilan sinalgan) |
| Haqiqiy telefon (Expo ilova) | BLOCKED | qurilma yo‘q; mobil kod `tsc` bilan tekshirildi |
| Haqiqiy Windows + Git Bash | BLOCKED | Windows yo‘q |
| Docker image’larini yig‘ish | BLOCKED | Docker Hub’ga ulanib bo‘lmaydi; `docker compose config` o‘tadi |
| Jonli efirning haqiqiy video/ovoz oqimi (LiveKit, WebRTC) — 2026-11-17 | BLOCKED | LiveKit binari (GitHub releases) va image (Docker Hub) yuklab bo‘lmaydi; token, xona, yozuv zanjiri o‘rinbosar bilan sinalgan (§14). Qo‘lda: `docs/LIVE.md` §9 |

## 5. `.env` va ishga tushirishni tuzatish (2026-11-04, kech)

| Tekshiruv | Natija |
|---|---|
| Unit + API (`npm test`) | 208/208 (core 44, server 134, bot 30) |
| Typecheck, lint, build | o‘tdi |
| `npm run dev` E2E (psevdo-terminal, oddiy foydalanuvchi, ichki PostgreSQL 18) | **23/23** |
| `npm run dev` foydalanuvchi sozlamasi bilan (ildizdagi `.env` da namuna `DATABASE_URL`, 5 bot tokeni, 3 AI kaliti — TEST-ONLY, lokal o‘rinbosarlar) | **7/7**: namuna qatori nomi bilan aytildi va e’tiborsiz qoldirildi; API `/api/health`, sayt, `/setup`; 4 rol boti polling’da `/start` ga javob berdi; bot 3 AI kalitini oldi; Claude «mablag‘ tugagan» → ChatGPT/Gemini ✓, server to‘xtamadi; terminalda kalit/token yo‘q |
| `./bot.sh` (psevdo-terminal) | bitta umumiy token 6/6, rollar bo‘yicha botlarga o‘tish 2/2, bazasiz `bot/.env` 1/1 |
| `./sayt.sh` namuna `DATABASE_URL` bilan | 1/1 — PostgreSQL so‘raldi, boshqa sozlamalar saqlandi, sayt ishga tushdi |
| Xotira (`npm run dev`, shu mashina) | jami ~0,9–1,2 GB (API ~220–300 MB, bot ~210–320 MB, sayt ~180–200 MB, PostgreSQL ~180–390 MB, ishga tushiruvchi ~70 MB); 6 000 so‘rovdan keyin o‘sish yo‘q, xato 0 |
| `npm run doctor` haqiqiy kalitlar bilan | Claude: kalit qabul qilindi, javob — «credit balance is too low» (mablag‘ yo‘q). ChatGPT, Gemini, Telegram: **BLOCKED** — bu muhitdan ularga tarmoq yopiq (ENOTFOUND) |

## 6. NEXT-GEN P0 — barqarorlik (2026-11-04, kechqurun)

Yakuniy kod ustida (ishchi nusxa):

| Tekshiruv | Natija |
|---|---|
| Unit + API + bot (`npm test`) | **229/229** — core 61 (`env-docs` 6, `env-merge` 11 yangi), server 135, bot 33 (`polling-lock` 3 yangi) |
| Typecheck (`npm run typecheck`, mobil `tsc`, skriptlar `tsc`) | o‘tdi |
| Lint + format (`npx biome check .`) | 0 xato (342 fayl) |
| Production build | o‘tdi |

Regressiya (alohida nusxalarda, 14:03–18:21 UTC; kod o‘zgargan joylar qayta ishga tushirilgan):

| Bosqich | Natija |
|---|---|
| `npm run dev` noldan (psevdo-terminal, oddiy foydalanuvchi) | **23/23** — botlar uchun qulf qo‘shilgandan keyin ham qayta: 23/23 |
| `npm run dev`: 4000 va 5173 portlarini boshqa dastur egallagan | **3/3** — bo‘sh portlar tanlandi, sayt, API va proksi javob berdi, Ctrl+C |
| Bot + sayt E2E (`e2e:bots`) | **29/29** — yangi: shu bazadagi ikkinchi bot jarayoni kutadi, «Tizim holati» buzilmaydi, birinchisi to‘xtasa o‘zi ulanadi |
| AI «Ziyo» E2E (`e2e:ai`) | **17/17** (tuzatishdan keyin 3 marta) — tuzatishdan oldin 7 ishga tushirishdan 5 tasida ota-ona bosqichi yiqilgan; sabab va tuzatish pastda |
| Sayt brauzer E2E (`e2e:web`) | **119/119** (tuzatishdan keyin ham) |
| Guruhlar (`e2e:groups`) | **114/114** |
| Import (`e2e:import`) | **37/37** |
| 4-bosqich (`e2e:phase4`) | **26/26** |
| Server ishlamaganda (`e2e:resilience`) | **18/18** — `/app` va `/login` tushunarli xabar, 320 px, server qaytsa o‘zi tiklanadi, ochiq oqim bilan SIGTERM — exit 0 |
| Barcha rollar smoke | **97 tekshiruv, 0 muammo** (yangi: monitoringdagi fon vazifalari va kirish holati) |
| Premium (SMS, Payme, Click, joylashuv) | **54/54** |
| Yuklama (`e2e:load`, bo‘sh mashinada) | 240 so‘rov/s — p50 5,7 ms, p95 22,2 ms, p99 80,4 ms, hammasi 200; 60 parallel — p50 175 ms, p95 243 ms; baho 60/60 sahifaga 20 ms ichida |
| `npm run tekshir` TEST-ONLY zid `.env` fayllari bilan | sayt va bot boshqa bazada — ✗ xato; `TZ_SCHOOL` farqi — ✗; `PORT` ikki faylda — ogohlantirish (qaysi biri ishlatilishi bilan); `ANTROPIC_API_KEY` — noma’lum nom; qiymatlar chiqmadi |
| `npm run dev` va E2E loglari | kutilmagan xato (`TypeError`, `unhandled`, `fatal`…) topilmadi — faqat testlar ataylab yaratgan holatlar |

Yuklama haqida: shu sinov boshqa testlar bilan bir vaqtda ham ishga tushirilgan (p95 101,5 ms) — mashina band bo‘lgani
sababli; yuqoridagi raqamlar mashinada boshqa ish yo‘q paytda o‘lchangan.

**Topilgan va tuzatilgan xato (AI E2E orqali):** yangi suhbatning birinchi savolida «Ziyo» javobi qayta yuklanmaguncha
ko‘rinmay qolardi. Server loglari va bazadan aniqlandi: suhbatning birinchi yuklanishi (`GET /api/ai/conversations/:id`)
javob saqlanishidan 11 ms oldin bajarilgan, javobdan keyingi yangilash esa hali kelmagan o‘sha so‘rovni kutib qolgan
(TanStack Query ma’lumotsiz so‘rovni bekor qilmaydi). Tuzatish: javob tugagach avval o‘sha so‘rov bekor qilinadi, keyin
suhbat qayta so‘raladi (sayt va mobil ilova). E2E endi shu holatni ataylab yaratadi (model 0,7 s o‘ylaydi, suhbat
javobi 1,5 s kechikadi): tuzatishsiz — yiqildi, tuzatish bilan — 3/3 o‘tdi.

Ishga tushirilmagan / to‘silgan: 4-bo‘limdagidek (haqiqiy Telegram, Claude/ChatGPT/Gemini, Eskiz, Payme, Click,
telefon, Windows + Git Bash, Docker image). Mobil ilovadagi tuzatish — faqat `tsc` bilan tekshirildi.

## 7. Bepul AI kaliti, `./kalit.sh`, `npm run hammasi`, 5-bot (2026-11-05)

Yakuniy kod ustida (ishchi nusxa):

| Tekshiruv | Natija |
|---|---|
| Unit + API + bot (`npm test`) | **277/277** — core 99 (`ai.test.ts` 17 → 37: Groq, Google bepul limitlari, zaxira model, mamlakat; `kalit.test.ts` 17 yangi; `ai-extract` +1), server 140 (faqat bepul kalitlar bilan sayt — 5 yangi), bot 38 (yordam boti — 5 yangi) |
| Typecheck (`npm run typecheck`, mobil `tsc`, skriptlar `tsc`) | o‘tdi |
| Lint + format (`npx biome check .`) | 0 xato |
| `shellcheck` (`kalit.sh`, `bot.sh`, `sayt.sh`, `ilova.sh`, `scripts/launcher.sh`) | 0 ogohlantirish |
| Production build | o‘tdi |

Regressiya va yangi E2E (alohida nusxalarda, 2026-11-05):

| Bosqich | Natija |
|---|---|
| `./kalit.sh` + `npm run hammasi` (psevdo-terminal, oddiy foydalanuvchi, TEST-ONLY kalit/tokenlar, lokal Telegram va AI o‘rinbosarlari) | **8/8** — Groq kaliti xizmatda tekshirilib `server/.env` ga; 5 token Telegram getMe bilan tekshirilib `bot/.env` ga; bitta buyruqda baza + API + sayt + 4 rol boti + yordam boti + «Groq ✓» + Expo; QR kod `exp://IP:8081` ga dekodlandi; API Wi-Fi manzilida javob berdi; Expo manifest `hostUri` to‘g‘ri, Android bundle (7,4 MB) ichida API manzili; yordam boti `/start`, `/botlar` (4 havola); Ctrl+C — hammasi to‘xtadi, portlar bo‘sh. Mobil kutubxonalar birinchi marta o‘zi o‘rnatildi (24 s) |
| `./sayt-bot.sh` — `28-maktab-sayt-va-bot.zip` noldan ochilib (bo‘sh joyli papkada, oddiy foydalanuvchi) | **3/3** — Node.js tekshirildi, kutubxonalar o‘zi o‘rnatildi (`npm ci`), bitta oynada ichki baza + API + sayt + 4 rol boti + yordam boti ✓, Ctrl+C — hammasi to‘xtadi, portlar bo‘sh |
| `./hammasi.sh` — to‘liq loyihada | **4/4** — yuqoridagilar + mobil ilova `exp://IP:8081` (QR), Ctrl+C |
| Oyna xatoda yopilib ketmaydi (Explorer’dan ikki marta bosish holati) | xato → «Oynani yopish uchun Enter bosing», Ctrl+C bilan oddiy to‘xtash — so‘ramaydi |
| ZIP’lar: `28-maktab-hammasi`, `28-maktab-sayt-va-bot`, `28-maktab-sayt`, `28-maktab-bot`, `28-maktab-ilova` | yig‘ildi, sir/ortiqcha fayl skaneri toza; yonma-yon ochilganda bot va ilova sayt sozlamalarini topdi (Extract All qo‘shaloq papkasi bilan ham) |
| Bot + sayt E2E (`e2e:bots`) — besh bot | **30/30** — yangi: yordam boti ishga tushadi, saytdagi ulash kodini ota-ona botiga o‘sha kod bilan yo‘naltiradi, ota-ona boti shu kod bilan ulaydi |
| AI «Ziyo» E2E (`e2e:ai`) | **21/21** — yangi 5-bo‘lim: sayt faqat Gemini + Groq kalitlari bilan; sozlamalar sahifasida kalit qayerdan olinishi, nimasi bepul, shartlar; Gemini bepul limiti → zaxira bepul model javob berdi (kartada aytildi); ikkala Gemini modeli kunlik limitda → Groq javob berdi; hammasi limitda → «bugungi limiti tugadi — ertaga» |
| `npm run dev` noldan | **23/23** |
| `npm run dev`: band portlar | **3/3** |
| Sayt brauzer E2E (`e2e:web`) | **119/119** |
| Guruhlar (`e2e:groups`) | **114/114** |
| Import (`e2e:import`) | **37/37** |
| 4-bosqich (`e2e:phase4`) | **26/26** |
| Server ishlamaganda (`e2e:resilience`) | **18/18** |
| Barcha rollar smoke | **97 tekshiruv, 0 muammo** |
| Premium (SMS, Payme, Click, joylashuv) | **54/54** |
| Yuklama (`e2e:load`) | 240 so‘rov/s — p50 5,3 ms, p95 19,4 ms, p99 67 ms, hammasi 200; 60 parallel — p50 161 ms, p95 214 ms; baho 60/60 sahifaga ~21 ms ichida |
| `npm run tekshir` bepul kalitlar bilan (lokal o‘rinbosar) | Gemini: «haqiqiy javob keldi» + «javob zaxira bepul modeldan keldi»; Groq kunlik limitda: «Bepul tarif limiti (kunlik) tugadi — 8 daqiqadan so‘ng tiklanadi…»; kalitlar faqat yashirilgan |
| Sizning 5 ta tokeningiz (maxfiy paket) | format to‘g‘ri, 5 tasi har xil; `./kalit.sh bot PAPKA` bilan vaqtinchalik loyiha nusxasiga yozildi (Windows «Extract All» joylashuvi bilan ham); ekranga token chiqmadi. Telegram’da tekshirish — **BLOCKED** (bu muhitdan api.telegram.org yopiq) |

**Topilgan va tuzatilgan xatolar:**
- Google’ning bepul limit javobi uzun: «bu model bepul tarifda yo‘q» izohi 400 belgilik tafsilot oxiriga qo‘shilib, kesilib
  ketardi — shu sababli zaxira bepul modelga o‘tish ishlamasdi. Endi bu alohida belgi va tafsilot boshida (test yiqildi →
  tuzatildi → o‘tdi).
- `scripts/check-pdf.ts`: Groq kaliti bo‘lsa uni Gemini o‘rnida hujjat o‘qitardi (`tsc` topdi).
- Mobil ilova paketi (`28-maktab-mobil-ilova.zip`): `launcher.mjs` endi `keys.mjs` va `env-merge.mjs` ni ham yuklaydi —
  paket ro‘yxatiga qo‘shilmaganida `./ilova.sh` u paketda ishlamay qolardi. Qo‘shildi; paketlar qayta yig‘ilib tekshirildi.
- `npm run tekshir` bepul limit xatosini umumiy «so‘rovlar limiti» deb ko‘rsatardi — endi aniq izoh.

Ishga tushirilmagan / to‘silgan: haqiqiy Telegram (5 ta tokeningiz), haqiqiy Gemini va Groq bepul kalitlari (bu muhitdan
Google va Groq serverlari yopiq), haqiqiy telefon (Expo Go), Windows + Git Bash — bularni o‘z kompyuteringizda
`npm run tekshir` va `npm run hammasi` ko‘rsatadi. Claude, ChatGPT, Eskiz, Payme, Click, Docker image — 4-bo‘limdagidek.

## 8. To‘liq audit va birinchi xavfsiz tuzatishlar (2026-11-11)

O‘zgartirishdan oldin (HEAD `d97abd4`): build ✓, typecheck ✓, lint 0 xato, `npm test` **277/277**. Shu bosqichda: to‘liq
`/health`, kirish auditi, Groq kalitini niqoblash, robots.txt/sitemap.xml/Open Graph, hosting Secret nomlari
(`PROGRESS.md`).

Yakuniy kod ustida (ishchi nusxa):

| Tekshiruv | Natija |
|---|---|
| Unit + API + bot (`npm test`) | **284/284** — core 100 (+1: Secret nomlari), server 146 (+6: `health.test.ts`; `realtime.test.ts` da Groq kaliti holati), bot 38 |
| Typecheck (`npm run typecheck`, skriptlar `tsc`) | o‘tdi |
| Lint + format (Biome, 349 fayl) | 0 xato |
| Production build | o‘tdi |
| Tuzatishsiz sinov | `monitoring.ts` dan `GROQ_API_KEY` olib tashlanganda `realtime.test.ts` yiqiladi (kalit monitoringga ochiq yozilardi) — tuzatish qaytarilgach o‘tadi |

Regressiya (alohida nusxalarda, 2026-11-11, 12:21–12:46 UTC):

| Bosqich | Natija |
|---|---|
| `npm run dev` noldan (pty) / band portlar | **23/23** · **3/3** |
| Bot + sayt E2E (`e2e:bots`, besh bot) | **30/30** |
| AI «Ziyo» E2E (`e2e:ai`) | **21/21** |
| Sayt brauzer E2E (`e2e:web`) | **119/119** (ikki marta: kirish auditi o‘zgarishidan oldin va keyin) |
| Guruhlar / Import / 4-bosqich / Server ishlamaganda | **114/114** · **37/37** · **26/26** · **18/18** |
| Barcha rollar smoke | **97 tekshiruv, 0 muammo** (ikki marta) |
| Premium (SMS, Payme, Click, joylashuv) | **54/54** |
| Yuklama (`e2e:load`), mashina bo‘sh | 240 so‘rov/s — p50 7,9 ms, p95 38,1 ms, p99 89 ms, hammasi 200; 60 parallel — p50 242 ms, p95 338 ms; baho 60/60 sahifaga ~31 ms ichida |
| Yuklama — eski kod (HEAD) shu muhitda, solishtirish uchun | 1-marta: p50 10 ms, p95 57 ms; 2-marta: p50 14,5 ms, p95 103 ms; 60 parallel p95 294–324 ms. Xulosa: o‘zgarishlar sekinlashtirmagan; bu muhit 11-05 dagidan sekinroq va o‘zgaruvchan |

Ishga tushirilmagan / to‘silgan: 4-bo‘limdagidek (haqiqiy Telegram, AI kalitlari, Eskiz, Payme, Click, telefon, Windows,
Docker image) + Replit (sozlanmagan).

## 9. ULTIMATE COMPLETE MASTER PROMPT — yangi modullar (2026-11-12)

Yakuniy kod ustida (ishchi nusxa):

| Tekshiruv | Natija |
|---|---|
| Unit + API + bot (`npm test`) | **304/304** — core 100, server 157 (`modules.test.ts`: testlar, kutubxona va 2 daqiqalik havola, karta to‘lovi, bog‘lash arizasi, SUPER_ADMIN, baho turlari, davomat izohi, onlayn darslar, sozlamalar, QR, tarif tahriri, eksport), bot 47 (`platform-bot.test.ts` 4, `modules-bot.test.ts` 5) |
| Typecheck (`npm run typecheck`, `mobile: tsc --noEmit`) | o‘tdi |
| Lint + format (Biome) | 0 xato |
| Production build; `expo export` (android, web) | o‘tdi |
| `e2e:modules` (yangi modullar, 1440/768/375, yorug‘/qorong‘i; har ekranda kenglik, «NaN/undefined/null» va bosilgan tugma kontrasti) | **138/138** |
| `e2e:mobile` (Expo web eksporti, 390×844 telefon o‘lchami — telefon emas) | **67/67** |
| QR kod | yaratilgan SVG OpenCV bilan dekodlandi — havola aynan chiqdi |
| Migratsiyalar mavjud bazada | 0016 dagi bazaga ma’lumot yozib, 0017–0019 qo‘llandi: foydalanuvchi, baho (`lesson`), davomat, ota-ona bog‘lanishi (`code`) saqlandi; mavjud sertifikatlarga 1001, 1002 raqam berildi, yangisi davom etdi |
| Tuzatishsiz sinovlar | platforma botining ikki marta javob berishi — yangi bot testi yiqildi, tuzatish bilan o‘tdi; bosilgan tugma kontrasti — tuzatishsiz 2 xato (1,0:1), tuzatish bilan 0 |

To‘liq regressiya (alohida nusxada, 2026-11-12, 08:06–08:35 UTC):

| Bosqich | Natija |
|---|---|
| `npm run dev` noldan (pty) / band portlar | **23/23** · **3/3** |
| Bot + sayt E2E (`e2e:bots`, besh bot) | **30/30** |
| AI «Ziyo» E2E (`e2e:ai`) | **21/21** |
| Sayt brauzer E2E (`e2e:web`) | **119/119** (ikki marta) + uslub tuzatishlaridan keyin yana **119/119** |
| Guruhlar (`e2e:groups`) | regressiyada **95 + 1 xato** (320 px’da «Guruhlar» oynasi ochilmadi — `preserve-3d`), tuzatishdan keyin **114/114** |
| Import / 4-bosqich / Server ishlamaganda | **37/37** · **26/26** · **18/18** |
| Barcha rollar smoke | **97 tekshiruv, 0 muammo** (ikki marta) |
| Premium (SMS, Payme, Click, joylashuv) | **54/54** |
| Yangi modullar / mobil (nusxada) | **111/111** · **67/67** |
| Yuklama (`e2e:load`) | ~237–240 so‘rov/s, hammasi 200; 60 parallel p95 288–301 ms; baho 60/60 sahifaga ~33–38 ms ichida |

Ishga tushirilmagan / to‘silgan: haqiqiy Telegram, AI kalitlari, Eskiz, Payme, Click, haqiqiy telefon va native yig‘ma
(EAS), Windows, Docker image, Replit. Telegram botlari va to‘lov tizimlari — ularning API’sini aynan gapiradigan lokal
o‘rinbosarlar bilan.

## 10. «TELEGRAM BOTLAR, PREMIUM, ONLAYN DARSLAR VA TESTLAR» — 3-bosqich: onlayn darslar (2026-11-13)

Yakuniy kod ustida (ishchi nusxa; har E2E o‘z bir martalik `…_e2e` bazasida):

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck`, `npm run lint` (406 fayl), mobil `tsc`, `expo export --platform web` | o‘tdi |
| `npm test` | **325/325** — core 102, server 170 (`online-lessons.test.ts` 9: havola va ism, holat qoidalari, joy chegarasi, xabar shabloni, ko‘rinish va guruh, video yuklash + Range + havola + almashtirish, kechikkan e’lon, materiallar va makros; `backup.test.ts` — videolar arxivga kirmaydi), bot 53 |
| `e2e:modules` | **156/156** — o‘qituvchi saytdan jonli darsni va video darsni (haqiqiy 4 soniyalik WebM) joylaydi, o‘quvchi pleerda o‘ynatadi (vaqt yuradi), video 206 bilan bo‘laklab keladi, ota-ona ko‘radi, tahrirlovchi va ro‘yxat maketi |
| `e2e:mobile` | **91/91** — ilova dars sahifasida video havola orqali yuklanadi, «Darsga kirish» jonli havolani ochadi, «ONLAYN DARS» bildirishnomasi «Ochish» bilan dars sahifasini ochadi |
| `e2e:bots` | **31/31** — saytda joylangan video dars o‘quvchi va ota-onaga `sendVideo` bilan (karta qatorlari tekshiriladi), YouTube darsi xabar + havola bilan; bildirishnoma ro‘yxatida dars havolasi |
| `e2e:web` / `e2e:groups` / `e2e:import` / `e2e:phase4` / `e2e:resilience` | **119/119** · **114/114** · **37/37** · **26/26** · **18/18** |
| `e2e:ai` / `e2e:smoke` / `e2e:load` | **21/21** · **97 tekshiruv, 0 muammo** · hamma so‘rov 2xx |
| `e2e:premium` / `e2e:telegram` | **74/74** · **13/13** |
| Migratsiya ma’lumotli bazada 0021 → 0022 | **10/10** — hamma yozuv saqlandi, eski darslar (havola, holat, izoh, vaqt) o‘zgarmadi, `notified_at = created_at` (qayta xabar yo‘q), yangi ustunlar bo‘sh, video yozish mumkin, boshqa fayl turlari hamon rad |

Ishga tushirilmagan / to‘silgan: haqiqiy Telegram (`api.telegram.org` yopiq — Bot API o‘rinbosari), haqiqiy telefonda
`expo-video` va YouTube WebView (Expo web eksportida sinalgan), iPhone Safari’da WebM.

## 11. 4-bosqich (testlar fayldan) va «Premium, ID orqali boshqaruv, barcha botlar» (2026-11-16)

Yakuniy kod ustida (ishchi nusxa; har E2E o‘z bir martalik `…_e2e` bazasida; Telegram — Bot API’ni aynan gapiradigan
lokal o‘rinbosar, to‘lov — test arizalari, haqiqiy pul yo‘q):

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck`, `npm run lint` (427 fayl, 0 xato), mobil `tsc`, `expo export --platform web` | o‘tdi |
| `npm test` | **349/349** — core 110 (`test-file.test.ts` 8: matn ko‘rinishlari, kirill, kalit qatori, xatolar ro‘yxati, 100 savol chegarasi, DOCX raqamlash/formatlash/rasm, PDF va skanerlangan PDF (AI o‘rinbosari, har javob tasdiqqa), Excel/CSV, yaroqsiz fayllar), server 181 (`exam-import.test.ts` 3, `premium-admin.test.ts` 8: ID qoidalari va username rad etilishi, muddat va sana tahlili, bepul berish — to‘lovsiz, API `source: free`, bildirishnoma va Telegram navbati; uzaytirish — tugash sanasiga qo‘shiladi, ketma-ket va **bir vaqtda** ikki marta bosish bir marta hisoblanadi; to‘lovdan keyin uzaytirish; muddatni uzaytirish/qisqartirish/o‘tgan sana/o‘sha sana; bekor qilish to‘lovni saqlaydi; tarix va audit; rol cheklovi), bot 58 (`premium-admin-bot.test.ts` 5: panelning barcha oqimlari, ro‘yxatlar, narxlar, karta, kirish nazorati, `PAID` tarixi; `premium-bot.test.ts` — «💎 Premium obuna olish», ID qatori, PIN/CVV/SMS ogohlantirishi) |
| `e2e:all-bots` (yangi) | **13/13** — 6 bot (4 rol boti, @user28_cod_bot, @super_adminuz_bot) ishlab chiqarish buildida, sayt/API alohida jarayon: har bot `getMe` + polling, `/health` da har biri «running»; har biri `/start` ga javob beradi (o‘lchangan javob vaqti: 4–11 ms, lokal o‘rinbosar bilan); tasdiqlash kodi Telegram’da keladi, noto‘g‘ri kod sanaladi, kod ikkinchi marta ishlamaydi, bog‘lanish sayt (cookie) va ilova (Bearer) uchun bir xil; egasi saytdan kod olib Super Admin botini ulaydi; «💎 Premium obuna olish» → «Necha muddatga…» → 25 000 / 45 000 / 240 000 / 600 000 → buyurtma va karta → chek → `receipt_submitted`, chekning o‘zi Premium bermaydi → Super Admin’ga keladi → tasdiq → sayt va ilovada faol, to‘lovli, 25 000 → to‘lovchiga xabar → qayta tasdiq «allaqachon ko‘rib chiqilgan», 1 to‘lov va 1 `PAID`; ichki ID bilan topish (username rad etiladi), karta maydonlari, bepul 1 oy (`1 oy (bepul)`, to‘lov yo‘q, odamga xabar); Telegram ID bilan topib +2 oy (eski tugash sanasiga qo‘shildi), ikkinchi bosish «Bu amal allaqachon bajarilgan»; muddatni qisqartirish (ochiq aytiladi) va sababli bekor qilish — sayt va ilova darhol; tarix va audit (kim, qanday topilgan, sabab); sababli rad; statistika (to‘lovli 1, bepul 0; tasdiqlangan 1, rad etilgan 1), «Tasdiqlangan» ro‘yxati, «Botlar holati»da har bot «ishlayapti»; bot jarayoni SIGTERM bilan toza to‘xtaydi (exit 0) va qayta ishga tushib 6 bot yana javob beradi; loglarda token yo‘q |
| `npm run dev` hayot sikli (loyiha nusxasida, oddiy foydalanuvchi, psevdo-terminal, TEST-ONLY `.env`, Telegram o‘rinbosari) | **40/40** — ikki marta: «28-MAKTAB ishlayapti» ramkasida 6 botning har biri `✓ @…` alohida qatorda (Premium va Super Admin boti, tasdiqlash kodlari boti, 4 rol boti); API `/api/health` va sayt javob beradi; har bot `/start` ga javob beradi; terminalda token yo‘q; **Ctrl+C** 1 soniyada hammasini to‘xtatadi — port ochiq qolmaydi, jarayon qolmaydi (botlar, API, sayt, ichki PostgreSQL), `dev.lock` va `postmaster.pid` bo‘shaydi; birinchi ishga tushish 9 soniya (yangi ichki baza va migratsiyalar bilan), ikkinchisi 5 soniyada xuddi shunday |
| Migratsiya ma’lumotli bazada 0022 → 0024 | **16/16** — 25 migratsiya; hamma yozuv saqlandi; eski Premium davrlari (tarif, to‘lov, boshlanish, tugash) o‘zgarmadi va `source = payment`; to‘lov arizalari (kutilayotgan chek ham) o‘zgarmadi; tariflar 25 000 / 45 000 / 240 000 / 600 000; test savollari o‘zgarmadi, rasm yo‘q; `exam_image` turi; `premium_events` bo‘sh; savol rasmi va bepul davr yoziladi; bir xil tasdiq kaliti ikkinchi marta yozilmaydi; **yangi kod eski ma’lumotda**: eski xaridorning Premium’i faol va to‘lovli, bepul oy to‘lovli davr tugagach qo‘shiladi |
| `e2e:exam-files` (yangi) | **60/60** — haqiqiy brauzerda DOCX (rasm bilan) yuklash, tekshirish va tuzatish, rejalashtirish, boshlanguncha yopiq, vaqtida ochiladi, tugaganda yopiladi, rasm faqat ruxsati borga |
| `e2e:premium` | **79/79** — oldingi tekshiruvlar + Premium sahifasida o‘z ID’si (`data-testid="user-id"`) va nusxalash tugmasi; Super Admin bekor qilgan to‘lovli oy to‘lovini saqlaydi; bepul oy «1 oy (bepul) — administrator bergan (to‘lovsiz)» |
| `e2e:mobile` | **112/112** — oflayn test javoblari, natija xabari urinish sahifasini ochadi; Premium ekranida o‘z ID’si va «Nusxalash»; bepul Premium «Bepul — administrator bergan» |
| `e2e:modules` / `e2e:bots` / `e2e:web` / `e2e:groups` | **156/156** · **31/31** · **119/119** · **114/114** |
| `e2e:import` / `e2e:phase4` / `e2e:resilience` / `e2e:ai` / `e2e:telegram` | **37/37** · **26/26** · **18/18** · **21/21** · **13/13** |
| `e2e:smoke` / `e2e:load` | **97 tekshiruv, 0 muammo** · hamma so‘rov 2xx (masalan `GET /api/notifications` p95 12,6 ms) |

Jarayonda topilib tuzatilganlar: 4–5 xonali (eski) Telegram ID «ID tanilmadi» deb rad etilardi; faqat
`TELEGRAM_ADMIN_BOT_TOKEN` yozilganda `npm run dev` bot jarayonini ishga tushirmasdi; saytdagi Premium holatida tugash
sanasi oldidagi belgi alohida qatorga tushardi; ikki lint ogohlantirishi. Oxirgi kichik CSS tuzatishi (tugash sanasi
qatori) dan keyin `e2e:premium` va `e2e:mobile` qayta ishga tushirildi; qolgan E2E’lar shu tuzatishdan oldingi buildda
o‘tgan (tuzatish faqat Premium sahifasidagi bitta qatorga tegadi).

Ishga tushirilmagan / to‘silgan: haqiqiy Telegram (`api.telegram.org` bu muhitdan yopiq — Bot API o‘rinbosari), haqiqiy
to‘lov (test arizalari), haqiqiy AI bilan skanerlangan PDF (AI o‘rinbosari), Windows’ning o‘zida `npm run dev` va Ctrl+C
(Linux psevdo-terminalida sinalgan), haqiqiy telefon (Expo web eksportida sinalgan).

## 12. ULTIMATE prompt, 1-bosqich (2026-11-16)

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck`, `npm run lint` (430 fayl, 0 xato) | o‘tdi |
| `npm test` | **353/353** — core 110, server 185 (yangi `exam-notices-premium-web.test.ts` 4: standart davomiylikni faqat ADMIN o‘zgartiradi (5–300), audit `from 30 → to 45`, fayldan davomiylik yo‘q — standart taklif qilinadi, davomiyliksiz rejalashtirilgan test 45 daqiqa; «Test boshlandi» — ochilishdan oldin 0, ochilganda sinfdagi 2 o‘quvchiga, qayta 0, boshqa sinf va o‘qituvchiga yo‘q, 3 soat kechikkan server eskirgan xabar yubormaydi; eslatma — 30 daqiqalik testda 10 daqiqa qolganda, topshirgan o‘quvchiga yo‘q, bir marta; Premium saytda — o‘qituvchi va o‘quvchiga 403, ism/ID bo‘yicha topish, qisqa sabab 400, berish → qayta bosish `already`, uzaytirish +10 kun (bir marta), muddatni qisqartirish, bekor qilish, 4 voqea `found_by = name`, to‘lov yozuvi yo‘q, o‘qituvchiga berib bo‘lmaydi), bot 58 |
| `e2e:all-bots` | **16/16** — oldingi 13 + **ikki bot modeli**: rol botlari tokensiz qayta ishga tushirilganda hamma rol @user28_cod_bot’da, rol botlariga birorta so‘rov yo‘q; bog‘langan o‘quvchi va ota-ona `/start` → o‘z menyusi; «Botlar holati»da «Tasdiqlash kodlari va rollar boti (…) — ishlayapti», «o‘chiq» yo‘q; yangi o‘quvchining tasdiqlash kodi va menyusi; test sinfga: «YANGI TEST REJALASHTIRILDI», ochilish daqiqasida «TEST BOSHLANDI» (fan, sinf, test havolasi), 6 daqiqa qolganda «TESTNING TUGASHIGA 6 DAQIQA QOLDI» — ikkala o‘quvchiga, ota-onaga hech narsa |
| `npm run dev` ikki bot bilan (loyiha nusxasi, oddiy foydalanuvchi, psevdo-terminal) | **13/13** — ramkada «✓ @… — Premium va Super Admin boti» va «✓ @… — tasdiqlash kodlari va rollar boti (Ma’muriyat, O‘qituvchi, O‘quvchi, Ota-ona)», «o‘chiq» yo‘q; ikkala bot `/start` ga javob beradi; terminalda token yo‘q; Ctrl+C 1 soniyada hammasini to‘xtatadi, jarayon va port qolmaydi |
| `e2e:premium` | **97/97** — oldingi 79 + «Premium boshqaruvi»: login bilan topish, kartada ichki ID, maxsus 10 kun uzaytirish → yakuniy tasdiq matni → «Premium uzaytirildi» → tugash sanasi +10 kun, tarixda sabab; o‘quvchiga API 403; telefon (tungi rejim) ko‘rinishi; «Test sozlamalari» 40 daqiqa; `/register` sahifasi (kirish va ariza havolalari); har sahifada gorizontal toshib chiqish yo‘q |
| Migratsiya 0024 → 0025 ma’lumotli bazada | **4/4** — 26 migratsiya; maktab sozlamalari qatori (nom, manzil, karta) o‘zgarmadi; standart davomiylik 30; 5–300 dan tashqari qiymatni baza rad etadi |
| Yangi ZIP toza nusxada | `npm ci`, `npm run build`, `npm run typecheck`, `npm run lint` — o‘tdi; sir skani — 0 |
| Qolgan E2E | smoke **97** (0 muammo), modules **156/156**, mobile **112/112**, bots **31/31**, web **119/119**, groups **114/114**, import **37/37**, phase4 **26/26**, resilience **18/18**, ai **21/21**, telegram **13/13**, exam-files **60/60**, load (hammasi 2xx) |

Jarayonda topilib tuzatilganlar: ikki bot modelida @user28_cod_bot `npm run dev` va Super Admin panelida «o‘chiq» deb
ko‘rinardi; Premium kartasida «(bepul)» ikki marta chiqardi; «Maktab va sozlamalar» sahifasida ikkita bir xil «Saqlash»
tugmasi (ikkinchisi — «Davomiylikni saqlash», smoke testi aniq nom bilan izlaydi).

Ishga tushirilmagan / to‘silgan: haqiqiy Telegram va haqiqiy to‘lov (o‘rinbosar va test arizalari), haqiqiy telefon.

## 13. Ko‘p maktabli tizim (2026-11-16 … 17)

| Tekshiruv | Natija |
|---|---|
| `multi-school.test.ts` (server) | **5/5** — API va baza darajasida izolyatsiya (boshqa maktab qatorini o‘qish va yozish rad), to‘xtatilgan maktabga kirish rad va sessiyalar o‘chadi, faollashtirish birinchi ADMIN bilan, ariza → maktab |
| `multi-school-bot.test.ts` (bot) | o‘tdi — rol botlari yuboruvchining maktabida, to‘xtatilgan maktabga rad |
| Migratsiya 0025 → 0028 ma’lumotli bazada (`/tmp/m28-run2/migr27.mts`) | **16/16** — 29 migratsiya, bitta maktab 28-MAKTAB (`active`, sozlamadagi nom), **57 jadval** RLS ostida, boshqa maktab yoki maktabsiz ulanish hech narsa ko‘rmaydi, boshqa maktabga yozish rad, migratsiyani qayta ishga tushirish hech narsani o‘zgartirmaydi |
| Huquqi past baza foydalanuvchisi (`migr27-lowpriv.mts`) | **5/5** — `m28_app` roli yaratilmasa bitta maktab rejimi; bitta faol maktab bilan server ishga tushadi; izolyatsiyasiz ikki faol maktab bilan ishga tushmaydi |
| `drizzle-kit generate` (sxema ↔ migratsiya) | «No schema changes» |
| E2E | `e2e:modules` («Maktablar» sahifasi, yangi maktab ADMIN’i faqat o‘zini ko‘radi) va butun regressiya (§14) |

## 14. Jonli efir, ota-onalar majlisi, yozuvlar, Premium sinov, joylashuv sessiyasi (2026-11-17)

Hammasi bitta yakuniy nusxada ishga tushirildi (09:16–09:43, Asia/Tashkent; «Muddatlarni saqlash» tuzatishidan keyin
smoke, live va exam-files qayta ishga tushirildi). Media server o‘rnida — tokenni
tekshiradigan lokal o‘rinbosar (`packages/core/src/testing/fake-livekit.ts`); haqiqiy video/ovoz oqimi — §4 va
`KNOWN_ISSUES.md` KI-29.

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck`, `npm run lint` (466 fayl, 0 xato), mobil `tsc --noEmit`, `expo export --platform web` | o‘tdi |
| `npm test` | **408/408** — core 145, server 201 (yangi `live.test.ts` 11: sozlanmagan holat ochiq aytiladi; token huquqlari (host/speaker/viewer) va boshqa sinfga rad; haqiqiy VP8/Opus webm bo‘laklari → ffmpeg MP4 + 360p → byte-range; bir vaqtda bitta yozuv, eskirgan yozuv; majlis taklifi, RSVP, rozilik va rollar; yozib olish faqat oldindan aytilganda, ko‘rmaguncha kunlik eslatma, ko‘rgach to‘xtash; bekor qilish va avtomatik yopish; 3 kunlik sinov (bir marta, ogohlantirish); joylashuv sessiyasi; ilova chiptasi bir marta; imzolangan webhook. `location.test.ts` 4 — so‘rov matni «Ota-onam joylashuvimni ko‘rishiga ruxsat berish», bildirishnoma havolasi), bot 62 (yangi `meetings-bot.test.ts` 3; joylashuv so‘rovi matni) |
| Migratsiya sinovlari | 16/16, 5/5 (§13) |
| `e2e:live` (yangi, Chromium soxta kamera/mikrofon bilan, kompyuter va telefon o‘lchami) | **80/80** — «Jonli efir» menyusi va bo‘limi, «Jonli efir rejalashtirish» (platforma efiri, videosiz), 10-A + 10-B, boshqa sinf ko‘rmaydi; kutish holati; host tokeni (publish, room admin) va o‘quvchi tokeni (viewer) LiveKit manziliga beriladi, xona «ulanib bo‘lmadi» deb ochiq aytadi; ochiq sahifa efirga o‘zi o‘tadi; brauzerda haqiqiy yozib olish → bo‘laklab yuklash → ffmpeg → ijro; Premiumsiz — 360p, sinov boshlangach yuqori sifat va «Saqlab olish»; majlis: taklif matni (sinf, vaqt, mavzu), «Qatnashaman» serverda, boshlanganda avtomatik ochilish, rozilik bilan gapirish; joylashuv: har sahifada so‘rov chizig‘i, profil kartasida so‘rov, rozilik, 30 daqiqalik sessiya, yuborilgan nuqta kartada, banner boshqa sahifalarda, ota-ona jonli nuqtani ko‘radi, to‘xtatish → nuqta o‘chadi, o‘qituvchiga 403; ADMIN — server holati va saqlash muddati |
| `e2e:mobile` (ilova, Expo web eksport, telefon o‘lchami) | **169/169** — oldingi bo‘limlar + sinf rahbari ilovada majlis belgilaydi (1 ota-onaga taklif), media server yo‘qligi ochiq aytiladi, taklif matni, o‘quvchi majlisni ocha olmaydi (404), ota-ona «Qatnashaman» → «Bandman» (serverda), host sahifasida javob, bekor qilish tasdiq bilan va ota-onaga xabar; «Jonli efir» menyusi; joylashuv: so‘rov chizig‘i har ekranda → «Joylashuv» ekrani, rozilik, GPS/internet/ruxsat holati, 15 daqiqalik sessiya, telefon geolokatsiyasi serverga «app» manbasi bilan, ota-ona jonli nuqtani ko‘radi, o‘qituvchiga 403, to‘xtatish, sessiyadan tashqari nuqta 409, rozilikni bekor qilish → nuqta yo‘q; Premium sinov — bir bosishda, 3 kun, ikkinchi marta 409 |
| Qolgan E2E (o‘sha nusxada) | smoke **97** (0 muammo), modules **172/172**, bots **31/31**, web **119/119**, groups **114/114**, import **37/37**, phase4 **26/26**, resilience **18/18**, ai **21/21**, premium **97/97**, telegram **13/13**, exam-files **60/60**, all-bots **16/16**, load (4802 + 300 + 60 + 120 so‘rov, hammasi 2xx, jonli yangilanish 60/60) |

Jarayonda topilib tuzatilganlar: «Maktab va sozlamalar»da ikkinchi «Saqlash» tugmasi (smoke yiqildi) — «Muddatlarni
saqlash»; ulashish boshlangach profil kartasi va ilova ekrani «joylashuv yuborilmagan» deb qolardi; ilovada media server
sozlanmagan majlisni bekor qilib bo‘lmasdi; ilovada majlis va joylashuv bildirishnomasi hech narsa ochmasdi; o‘quvchiga
so‘rov aniq «Ota-onam joylashuvimni ko‘rishiga ruxsat berish» deb ko‘rsatilmasdi; o‘qituvchi menyusida alohida «Jonli
efir» bo‘limi yo‘q edi; telefon o‘lchamidagi xarita sinovi kesilgan plitkalarni «toshib chiqdi» deb hisoblardi (sinov
tuzatildi); `exam-files` rasm tekshiruvi dangasa yuklanadigan rasmni bir marta ko‘rardi (endi yuklanishini 10 soniyagacha
kutadi; birinchi yugurishda 59/60, qayta 60/60).

Ishga tushirilmagan / to‘silgan: **haqiqiy LiveKit bilan video va ovoz** (server binari va image yuklab bo‘lmadi —
`docs/LIVE.md` §9 bo‘yicha qo‘lda), haqiqiy telefon (GPS, kamera, WebView), haqiqiy Telegram.

## 15. Davomi: eslatmalar, ilovada efir rejalashtirish, ilova yopiq bo‘lsa ham joylashuv (2026-11-17, 16:00–16:25)

Yakuniy nusxada (fon tokeni va migratsiya 0029 bilan) hammasi qayta ishga tushirildi. Ertalabki fon regressiyasi muhit
to‘xtaganda (10:30 dan keyin) yarim yo‘lda qolgan edi — shu sababli qism-qism, har biri oldingi ekranda, qaytadan.

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck`, `npm run lint` (469 fayl, 0 xato), mobil `tsc --noEmit`, `expo export --platform web` (web to‘plamida `expo-task-manager` yo‘q — `.web.ts` o‘rinbosari) | o‘tdi |
| `npm test` | **411/411** — core 145, server 204 (yangi: jonli dars 10 daqiqa va majlis 15 daqiqa oldin eslatma — bir marta, faqat boshlanishdan oldin, yangi belgilangani va «Bandman» deganlarga yo‘q; fon tokeni — faqat ilova sessiyasi uchun, faqat joylashuv, bazada faqat xesh, soxta/bo‘sh token 401, imkon o‘chirilsa/muddat tugasa/yangi sessiya/«To‘xtatish» — ishlamaydi), bot 62 |
| Migratsiya 0025 → 0029 ma’lumotli bazada | **16/16** — 30 migratsiya, 57 RLS jadval; bitta maktab rejimi **5/5**; sxema farqi yo‘q |
| `expo config --type introspect` | iOS `UIBackgroundModes: location`, «Har doim» ruxsati matni; Android `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION` |
| E2E | smoke **97** (0 muammo), modules **172/172**, live **80/80**, mobile **179/179** (yangi: o‘qituvchi ilovada efir rejalashtiradi — sinf, nom, mavzu, ertangi 09:00; server — platforma efiri; o‘quvchi ko‘radi; dars sahifasi kutadi; tasdiq bilan bekor qilish va o‘quvchiga xabar), load (hammasi 2xx), bots 31/31, web 119/119, groups 114/114, import 37/37, phase4 26/26, resilience 18/18, ai 21/21, premium 97/97, telegram 13/13, exam-files 60/60, all-bots 16/16 |

Ishga tushirilmagan / to‘silgan: ilova yopiq bo‘lsa ham joylashuv — **haqiqiy telefonda** (native yig‘ma kerak; web
eksportda bu imkon yo‘q); haqiqiy LiveKit bilan video va ovoz (KI-29: `proxy.golang.org`, `sum.golang.org` — proxy
siyosati 403, GitHub release fayllari va Docker Hub yopiq).

## 16. Mobil ilovani GitHub Actions’da yig‘ish (2026-11-17, 17:00–17:20)

| Tekshiruv | Natija |
|---|---|
| `actionlint` 1.7.12 + `shellcheck` 0.11.0 (`.github/workflows/ilova-build.yml`) | toza (bitta SC2035 tuzatildi) |
| Android ishining qobiq qadamlari, soxta `gradlew`/`sdkmanager` bilan (`/tmp/m28-wf/simulate.py`) | **6/6**: kalitsiz apk → `assembleRelease`, `28-maktab-0.1.0-7-sinov.apk`; kalitsiz aab → aniq xato; kalitsiz ikkalasi → faqat APK; teg `ilova-v1.2.0` + kalit → `assembleRelease bundleRelease`, `28-maktab-1.2.0-7.apk/.aab`; kalit bor, parol yo‘q → xato; noto‘g‘ri teg → xato |
| `expo prebuild --platform android` (`M28_VERSION_CODE=42`, `M28_APP_VERSION=1.2.0`) | `versionCode 42`, `versionName "1.2.0"`, `signingConfigs.release` (muhitdan) va `release` turi kalit bo‘lsa unga, bo‘lmasa debug’ga |
| `expo export --platform android` | Hermes to‘plami (3,7 MB) yig‘ildi |
| `keytool` (README’dagi buyruq) + base64 qaytarish | o‘tdi |
| Mobil `tsc`, `expo export --platform web`, `e2e:mobile` | o‘tdi, **179/179** |
| Gradle (APK/AAB) | **ishga tushirilmadi** — Android SDK yo‘q, Google Maven / Maven Central — 403 (KI-34); birinchi haqiqiy yig‘ish GitHub’da |


## 17. GitHub’ga yuklash va birinchi haqiqiy APK yig‘ish (2026-11-17, 17:20–18:10)

Kod: `jahongir1111/28-maktab` (private), branch `claude/ilova-build`, PR #1 → `main`. Yuklashdan oldin aynan shu commit
daraxti (`git archive`) alohida papkada tekshirildi.

| Tekshiruv | Natija |
|---|---|
| Sir skaneri (605 fayl, index): foydalanuvchining 6 ta bot tokeni, bot raqamlari, tokenlarning maxfiy qismi, egasining chat ID’si, eski 28maktab-uz commit’idagi qiymatlar; umumiy sir shakllari | **0** topildi; bitta sir shaklidagi satr — `packages/core/src/test/ai.test.ts` (asl sintetik test qiymati); `.env`, kalit, `data/` — yo‘q |
| Ildiz: `npm ci`, `npm run build`, `npm run typecheck`, `npm run lint` (Biome, 471 fayl) | o‘tdi |
| `npm test` (`maktab28_test`, `maktab28_bot_test`) | **411/411** (core 145, server 204, bot 62) |
| `mobile/`: `npm ci`, `tsc --noEmit`, `expo export --platform android`, `expo prebuild --platform android` | o‘tdi (Hermes to‘plami 3,8 MB; imzo bloki, ruxsatlar joyida) |
| `actionlint` + `shellcheck`; qobiq qadamlari simulyatsiyasi | toza; **6/6** |
| GitHub run #1 — `pull_request` (tekshiruv ishi) | **success** (1 daq 16 s) |
| GitHub run #2 — Run workflow (`android: apk`) | **success**: tekshiruv 1 daq 16 s; Android 32 daq 06 s — Gradle 9.3.1, NDK 27.1.12297006 o‘zi o‘rnatildi, `BUILD SUCCESSFUL in 31m 10s`; `28-maktab-0.1.0-2-sinov.apk` 64 850 558 bayt + `SHA256SUMS.txt`; artifact `28-maktab-android-2` (36,5 MB, 2026-12-17 gacha) |
| GitHub izohlari (annotations) | ogohlantirishlar: «Imzo kaliti yo‘q» (kutilgan); `upload-artifact@v4`, `setup-gradle@v4` — Node 20 → Node 24 da ishga tushirildi; bitta Java deprecation (kutubxona ichida). Xato yo‘q |
| Teg push `ilova-v0.1.0` (Release uchun) | **bu muhitdan rad etildi** — sessiyaning git proksisi HTTP 403; aylanib o‘tilmadi |
| Artifact’ni bu yerga yuklab olish | **rad etildi** — `*.blob.core.windows.net` proksi orqali 403; APK fayli shu sababli chatga yuborilmadi |
| APK’ni haqiqiy telefonda o‘rnatish | **sinalmagan** (qurilma yo‘q) |

## 18. O‘quvchilar: `ism.familiya` loginlar va umumiy boshlang‘ich parol (2026-11-17, 23:00–23:40)

| Tekshiruv | Natija |
|---|---|
| `server/src/test/student-accounts.test.ts` — qoida tanlash (taklif, qo‘lda, import, mavjudlari o‘zgarmaydi); faqat administrator; umumiy parol (faqat xesh, javob/audit’da yo‘q, qo‘lda va importda beriladi, varaqa/CSV yozuvi, birinchi kirishda majburiy almashtirish, o‘ziniki qilib bo‘lmaydi, muddati o‘tadi, o‘chirilganda yana tasodifiy); hali kirmaganlarga qo‘llash (adashlar 2/3, boshqa maktabdagi band login, qo‘lda yozilgan login, o‘z paroli bor va faolsiz o‘quvchi tegilmaydi, audit) | **4/4** |
| `packages/core/src/test/units.test.ts` — `loginFromName` ikki ko‘rinishda (kirill, apostrof, bir so‘zli ism) | o‘tdi |
| `npm test` | **415/415** (core 145, server 208, bot 62) |
| `npm run typecheck`, `npm run build`, `npx biome check .` (472 fayl), drizzle drift | o‘tdi; drift yo‘q |
| Eski reliz bazasi (0000–0025 + ma’lumot) → zaxira → tiklash → migratsiya 0030 | **17/17** (barcha qatorlar saqlandi; `login_style = familiya.ism`, parol xeshi yo‘q) |
| RLS: bitta maktab rejimi (past huquqli foydalanuvchi) | 5/5 |
| e2e smoke / modules / live / import / phase4 / bots / web | 97 / 172 / **96** (+16 yangi) / 37 / 26 / 31 / 119 — muammo 0 |
| e2e live yangi qismi: karta (kompyuter va telefon, gorizontal toshish yo‘q), `ism.familiya` tanlash, parolni saqlash (sahifada ko‘rinmaydi), «Ularga qo‘llash», ro‘yxat; o‘quvchi telefonda umumiy parol bilan kiradi → faqat parol almashtirish, umumiy parolni qoldira olmaydi, o‘zinikini qo‘yib kiradi | o‘tdi |
| Mobil ilova, Telegram botlar | o‘zgarmadi — alohida sinalmadi |

## 19. Serverga (VPS) o‘rnatish va ma’lumotlarni ko‘chirish (2026-11-18, 00:00–00:30)

| Tekshiruv | Natija |
|---|---|
| GitHub Actions «Server — Docker sinovi» run #1 | **failure** — sayt ishga tushmadi: compose bo‘sh `M28_SETUP_CODE` uzatadi, sozlama uni xato derdi → tuzatildi |
| run #2 | **failure** — o‘rnatish, kirish, zaxira o‘tdi; `backup.js --restore` RLS’da «permission denied to create database» → tuzatildi (`asPlatform`) |
| run #3 (`724f0a2`) | **success** (2 daq 19 s): `deploy/ornatish.sh` 6/6 (Docker 29.4, PostgreSQL 18.7, Caddy HTTPS); direktor saytga kiradi, `/api/admin/users` (m28_app huquqlari); mobil ilova kabi token bilan `/api/auth/me`; zaxira 74 jadval / 50 qator + tiklash sinovi; `deploy/kochirish.sh` 5/5 (qatorlar soni mos, eski baza `maktab28_eski_…` saqlangan); keyin: zaxiradan keyingi yozuv yo‘q, eski bazada bor, loglarda «permission denied» yo‘q |
| `server/src/test/restore-grants.test.ts` | o‘tdi; tuzatish o‘chirilganda **yiqiladi** (sinov to‘g‘ri ekani tekshirildi) |
| Mahalliy CLI: `backup.ts` → zaxira + tiklash sinovi → `--restore --into … --files-into …` (RLS rejimi, PostgreSQL 16) | o‘tdi (74 jadval, 37 qator, 1 fayl) |
| `npm test` | **416/416** (core 145, server 209, bot 62) |
| `actionlint` (ikkala workflow), `shellcheck` (`ornatish.sh`, `kochirish.sh`), `npx biome check .`, `npm run typecheck` | toza / o‘tdi |
| Haqiqiy VPS, haqiqiy domen (Let’s Encrypt), Telegram webhook, Windows’dagi zaxira (PostgreSQL 18 Command Line Tools) | **sinalmagan** — foydalanuvchi VPS’ni tayyorlagach |

## 20. Hamma funksiyalar qayta tekshiruvi (2026-11-18, 06:50–07:52)

Foydalanuvchi savoli: «hamma funksiyalari ishlayaptimi — Telegram bot va boshqa narsalar». Hammasi oxirgi kod ustida,
bir martalik `*_test` / `*_e2e` bazalarda.

| Tekshiruv | Natija |
|---|---|
| `npm run build` | o‘tdi (tuzatishdan oldin va keyin) |
| `npm run typecheck` (tokens, core, server, bot), `mobile: npm run typecheck`, `npm run lint` (474 fayl) | o‘tdi |
| `npm test`, 1-urinish | core 145/145; server **208/209** — `live.test.ts` «records while on air…» yiqildi (KI-40); bot ishga tushmadi (`&&` zanjiri) |
| server qayta (`vitest run`) / `live.test.ts` alohida / bot | 209/209 / 14/14 / 62/62 |
| KI-40 isboti | xabarnomani ataylab 1,5 s sekinlashtirganda test aynan 313-qatorda yiqildi (`expected [] to have a length of 1`); tuzatilgan test shu holatda ham o‘tadi; sekinlashtirish olib tashlandi (fayl git bilan bir xil) |
| E2E (tuzatishdan oldin) | smoke 97, modules 172, mobile 179, live 96, web 119, groups 114, import 37, resilience 18, phase4 26, premium 97, ai 21/21, bots 31/31, all-bots 16/16, telegram 13 — muammo 0; **exam-files 60 + 1 muammo**: `409 PUT /api/exam-attempts/…/answers` (KI-41) |
| E2E (tuzatishdan keyin) | exam-files **61/61** (yangi tekshiruv bilan) — 2 marta; mobile **180/180**; modules 172; web 119 — muammo 0 |
| Yangi E2E tekshiruvi «faqat topshirish ketadi» — eski ilova yig‘masida | **yiqildi** (aloqa qaytganda alohida `PUT …/answers` ketdi) — tekshiruv xatoni ushlashi isbotlandi |
| `npm test` (yakuniy kod) | **416/416** (core 145, server 209, bot 62) |
| Haqiqiy Telegram, `28maktab.uz`, LiveKit media, Eskiz SMS, telefonda APK | **sinalmagan** — bu muhitdan yopiq / VPS kerak |

## 21. iPhone: sayt Safari motorida (WebKit), HTTPS orqali (2026-11-18, 08:10–10:00)

Foydalanuvchi iPhone uchun saytni ilova sifatida tanladi. WebKit bu muhitda o‘rnatilmaydi (Playwright yuklash manzillari
yopiq), shuning uchun GitHub Actions’da: `.github/workflows/iphone-safari.yml`, WebKit 26.6, har to‘plam o‘z `*_e2e`
bazasida, sayt `https://localhost` orqali (runner uchun bir martalik test CA), telefon o‘lchamlari iPhone Safari user-agent bilan.

| Urinish | Natija |
|---|---|
| run #1 | **failure** — `newCDPSession` faqat Chromium’da (sinov vositasi) → `settle.mjs` WebKit’da Playwright hodisalari bilan |
| run #2 | **failure** — kirish sahifasi chiqmadi: sinov http’da edi, Safari production qoidalarini (`upgrade-insecure-requests`, `Secure` cookie) qat’iy qo‘llaydi → `https-front.mjs` (maktab serveridagi kabi HTTPS) |
| run #3 | barcha tekshiruvlar o‘tdi (467); 22 ta konsol xatosi «Importing a module script failed» — hammasi `/app` da, kirishdan so‘ng darhol boshqa sahifa ochilganda |
| run #4 | kirishdan keyin `settle()` → 22 → 1 (qolgani telegram-link’da xuddi shu holat) — sabab tasdiqlandi: sinov ilovaning yarim yuklangan kodini to‘xtatgan |
| run #5 (`d76721f`) | **success** (14 daq): exam-files **61**, premium **97**, groups **114**, telegram **13**, web **119**, import **37**, phase4 **26** — muammo **0** |
| Mahalliy, Chromium (http, standart) — o‘zgarishlardan keyin | import 37, telegram 13, groups 114, premium 97, exam-files 61, phase4 26, web 119 — muammo 0 |
| Mahalliy, Chromium + `E2E_HTTPS=1` | import 37, telegram 13, exam-files 61, premium 97 — muammo 0 |
| Haqiqiy iPhone (Safari, bosh ekranga o‘rnatilgan sayt) | **sinalmagan** — VPS kerak |

## 22. Ilovada «Server» manzili va `npm run telefon` (2026-11-18, 10:20–12:00)

Foydalanuvchi: «hozircha APK ishlasin — to‘g‘ri login va parol bilan xato chiqmasin». Sabab: `28maktab.uz` da hali
maktab serveri yo‘q (boshqa sayt 404 JSON qaytaradi), ilova uning matnini ko‘rsatardi.

| Tekshiruv | Natija |
|---|---|
| `mobile: npm run typecheck`, `npm run lint` (478 fayl), `npm run typecheck` | o‘tdi |
| `expo config --type introspect` | `android:usesCleartextTraffic="true"` (plugins/lan-http.js) |
| `npm run telefon` (bir martalik `maktab28_devphone_e2e` bazada) | xulosada `Telefon: http://<tarmoq manzili>:4000 …`; shu manzilda `/api/health` → `ok` (API tarmoqqa ochiq); Ctrl+C — hammasi to‘xtadi; baza o‘chirildi |
| `e2e:mobile` (Expo web eksport) | **194/194** (+14): server ko‘rsatiladi; dialog ochiladi; `http://example.com` rad etiladi; boshqa sayt (Vercel kabi 404 JSON) saqlanmaydi va «28-MAKTAB serveri ishlamayapti» deb nomlanadi; haqiqiy server tekshirilib saqlanadi, «(o‘zgartirilgan)» belgisi, telefonda saqlangan; manzilda boshqa sayt bo‘lsa kirishda tushunarli xabar, «The page could not be found» ko‘rsatilmaydi; 2 skrinshot (390 px) |
| `npm test` | **416/416** (core 145, server 209, bot 62) |
| APK yig‘ish (GitHub, `workflow_dispatch`, `claude/server-address`) | «Ilova — yig‘ish» #8 **success** — `BUILD SUCCESSFUL in 24m 41s`, `28-maktab-0.1.0-8-sinov.apk` (64,9 MB, versionCode 8); PR tekshiruvlari: TS/JS to‘plami #9 success, iPhone WebKit #7 success |
| Haqiqiy telefonda Wi-Fi orqali kirish | **sinalmagan** — bu muhitda telefon yo‘q |
| Foydalanuvchi kompyuteri (Windows) — `npm run telefon` | baza, sayt, API (`0.0.0.0:4000`), **6 ta bot haqiqiy Telegram’da `ready (polling)`**; «Telefon» manzili noto‘g‘ri (VirtualBox, KI-44) → tuzatildi |
| `packages/core/src/test/lan-ip.test.ts` | 5/5; eski mantiq foydalanuvchidagi holatda `192.168.56.1` ni tanlashi alohida tekshirildi; core 150/150 |

## 23. Jonli efir sayt ichida: kompyuterda o‘z LiveKit serveri, haqiqiy video va ovoz (2026-11-18, 17:20–19:30)

Foydalanuvchi: «Zoom’ga o‘tib ketmasin, faqat saytimda ulanib qolsin». Platformaning o‘z jonli efiri (LiveKit) bor edi, video-
serveri esa hech qayerda ishga tushirilmagan va haqiqiy media sinalmagan edi (KI-29). Bu muhitda GitHub releases endi ochiq:
LiveKit 1.13.11 rasmiy relizi yuklab olindi, `checksums.txt` dagi SHA-256 bilan mos keldi.

| Tekshiruv | Natija |
|---|---|
| `packages/core/src/test/livekit-local.test.ts` | **14/14**: reliz fayllari va SHA-256 (compose’dagi LiveKit qatori bilan bir xil), kesh papkasi (Windows, Linux, macOS), zip (data descriptor bilan) va tar/PAX ochish, buzilgan arxiv va noto‘g‘ri SHA rad, hech narsa saqlanmaydi, `LIVEKIT_SERVER_BIN` → kesh → PATH tartibi, sozlamalar (faqat kompyuter / telefon), API tokeni `livekit-server-sdk` `TokenVerifier` bilan, Windows’dagi zararsiz xato qatorlari yashiriladi, band UDP port |
| Kutubxona haqiqiy relizda | Windows zip’dan `livekit-server.exe` (57 849 856 bayt, `MZ`), Linux tar’dan dastur — `tar -x` natijasi bilan bayt-bayt bir xil; yuklab olish → SHA-256 → kesh → ikkinchi marta keshdan; noto‘g‘ri SHA rad; LiveKit ishga tushdi, shu ishga tushish kaliti bilan imzolangan `ListRooms` → 200, boshqa sir → 401 |
| `npm run telefon` (shu muhitda, bir martalik `maktab28_devlive_e2e` baza) | `web/dist` o‘zi yig‘ildi; «Jonli efir: ✓ … (LiveKit 1.13.11, ws://<tarmoq manzili>:7880)»; telefon manzilida `/live/lesson/…` → 200 (sayt), CSP `connect-src` LiveKit manzilini ruxsat etadi, `upgrade-insecure-requests` yo‘q; `data/livekit/livekit.yaml` — 600; **sir konsolda yo‘q**; to‘xtatilganda LiveKit ham to‘xtadi |
| **`e2e/live-media.mts`** (haqiqiy LiveKit, Chromium, soxta kamera/mikrofon) | **37/37**: o‘qituvchi (localhost) efirga chiqdi; o‘quvchi ilova yo‘li bilan (chipta, http sahifa — `isSecureContext=false`): video 1280×720, 2 s da 42 kadr yechildi va ko‘rsatildi, rasm bo‘sh emas (yorqinlik farqi 72), ovoz 100 paket/2 s, energiya > 0; saytdagi o‘quvchi ham; xonada 3 kishi; chat (data channel); kamera o‘chdi → «kuting», yondi → rasm qaytdi; xonaning o‘zini yozib olish → ffmpeg → tayyor (MP4 + 360p); webhook bo‘yicha ikkala o‘quvchi qatnashganlar ro‘yxatida; tugatish → ilovada «Efir yakunlandi», saytda «Efir tugagan»; majlis: kompyuterdagi ota-ona gapirdi (o‘tkazuvchi uning video va ovozini oldi), telefondagi (http) ota-ona ko‘rdi/eshitdi, «Bu manzil xavfsiz emas…» va mikrofon tugmasi yo‘q; LiveKit siri sahifa va server logida yo‘q |
| Bu muhit cheklovi | muhit brauzeri kompyuterning o‘z tarmoq manziliga WebSocket ocholmaydi (403 — muhit tarmog‘idan: LiveKit va oddiy Node server bunday so‘rovni olmadi, curl esa yetib bordi). Shu sabab bu yerda `E2E_PHONE_HOST=telefon.test` (sahifa hali http, signal va media loopback); haqiqiy tarmoq manzili yo‘li — GitHub Actions (pastda) |
| `e2e`: smoke, modules, mobile, live (o‘rinbosar), web | **97 / 173 / 194 / 96 / 119**, xatosiz; modules: yangi darsda faqat «Jonli darssiz» / «Platformada jonli efir», oldingi havolali dars «Darsga kirish» bilan |
| `npm test` | **434/434** (core 163, server 209, bot 62); typecheck, lint (482 fayl), build |
| GitHub Actions «Server — Docker sinovi» (`deploy/ornatish.sh`, domen localhost) | **success**: kalit va sir yaratildi, `livekit/livekit-server:v1.13` ishga tushdi, o‘rnatuvchi «jonli efir serveri (LiveKit) ishlayapti» dedi; Caddy orqali `https://live.localhost/` → OK, sayt LiveKit’ni o‘z kaliti bilan tekshirdi (`live.state = ok`), sir loglarda yo‘q; ko‘chirish ham o‘tdi |
| GitHub Actions «Jonli efir» — Linux, haqiqiy video (`e2e:live-media`) | **37/37** runner’ning haqiqiy tarmoq manzilida (`10.1.0.216`): LiveKit relizdan yuklab olindi va SHA-256 tekshirildi; telefon sahifasi (http) **1280×720**, 2 s da 42 kadr, rasm farqi 72, ovoz 88 paket/2 s, energiya > 0; sayt, majlis, yozuv (ffmpeg) — hammasi. Birinchi urinishda `apt-get install ffmpeg` so‘rov kutib qoldi (Ubuntu 24.04) — endi so‘rovsiz va vaqt chegarasi bilan |
| GitHub Actions «Jonli efir» — Windows, haqiqiy video (`e2e:live-media`) | **37/37** runner’ning haqiqiy tarmoq manzilida (telefon sahifasi `http://10.1.0.101:4300`, LiveKit for Windows `ws://10.1.0.101:7880`): video 320×180, 2 s da 40 kadr, rasm farqi 72, ovoz 100 paket/2 s va energiya > 0; sayt, chat, kamera, yozuv → ffmpeg (Windows), webhook, tugatish, majlis — hammasi; konsolda «CPU monitoring» qatori yo‘q. Keyingi urinishda 36/37: efir tugaganda telefon sahifasida server xabari («Efir tugagan») LiveKit xabaridan («Efir yakunlandi») oldin keldi — ikkalasi ham to‘g‘ri tugash holati; test endi ikkalasini qabul qiladi. **Oxirgi commit (`fc288cc`): Linux 37/37 (`10.0.140.128`), Windows 37/37 (`10.1.0.140`, telefon 640×360), Docker o‘rnatuvchi, APK tekshiruvi — success** |
| GitHub Actions «Jonli efir» — Windows, `npm run telefon` | **success**: ichki PostgreSQL, `web/dist`, LiveKit for Windows yuklab olindi va SHA-256 tekshirildi (`%LOCALAPPDATA%\28-maktab\livekit\1.13.11\livekit-server.exe`), «Jonli efir: ✓ … ws://10.1.0.101:7880», telefon manzilida sahifa va CSP, sir konsolda yo‘q, `--stop` LiveKit’ni ham to‘xtatdi. Windows’da LiveKit «CPU monitoring unsupported» xatosini stek bilan chiqargani ko‘rildi (zararsiz) — endi konsolda yashiriladi |

## 24. Bepul server: Oracle Cloud «Always Free» (Arm) uchun o‘rnatuvchi (2026-11-19, 13:00–14:30)

Foydalanuvchi: «hozir serverga qo‘yish kerak, menga tekin server topib ber». Tanlov — Oracle Cloud Always Free: Ampere A1
(**Arm**, 2026-yil iyunidan 2 OCPU / 12 GB). Haqiqiy Oracle hisobini ochish (karta) va server yaratish — foydalanuvchining
o‘zi qiladigan ish; bu yerda o‘rnatuvchi Oracle serveriga eng yaqin sharoitda sinaldi: GitHub’ning **Arm runner’i**
(`ubuntu-24.04-arm`), Oracle Ubuntu image’idagi firewall qoidalari (`/etc/iptables/rules.v4`: faqat SSH, qolgani `REJECT`,
`FORWARD` ham `REJECT`) va Docker’siz toza holat.

| Tekshiruv | Natija |
|---|---|
| `server-docker.yml` — Arm, Oracle firewall (run `44493943628`, `0ebaa7f`) | **success**: `aarch64`, 2 yadro, 7,9 GB; o‘rnatuvchi «Oracle Cloud firewall (iptables): 80, 443, 7881, 7882, 3478 ochildi (saqlangan qoidalarda ham)» dedi; tekshiruv: har port `REJECT` dan oldin — hozirgi qoidalarda ham, `rules.v4` da ham, faylda Docker qoidalari yo‘q; Arm image’lari yig‘ildi (`node:22-alpine`, `postgresql18-client`, ffmpeg, vite build); sayt, kirish (sayt + ilova tokeni), LiveKit Caddy orqali (`live.state = ok`, sir logda yo‘q), zaxira + tiklash, ko‘chirish — hammasi |
| `server-docker.yml` — Arm, Oracle firewall, **Docker’siz toza server** (run `44496012574`, `d33ba7b`) | **success**: runner’dagi Docker (28.0.4) va uning barcha iptables qoidalari olib tashlandi; o‘rnatuvchi Docker’ni o‘zi o‘rnatdi (`get.docker.com` → Docker 29.10.0, compose v2.4.2) — Docker o‘z qoidalarini Oracle’ning `FORWARD REJECT` qatoridan oldin qo‘ydi, konteynerlar internetga chiqdi (npm ci, rasmlar); o‘rnatish **1 daq 50 s** (Docker o‘rnatish + yig‘ish + ishga tushirish) |
| Tashqi mijoz (o‘sha run va x86 PR run `44496000769`) | **success**: alohida tarmoq nomlar fazosidagi «boshqa kompyuter» serverning manziliga ulandi — `https://localhost/api/health` (`ok: true`), `https://live.localhost/` → `OK` (jonli efir signali), TCP 7881 ochiq (LiveKit ICE/TCP), UDP 3478 — STUN Binding so‘roviga LiveKit TURN javob berdi (`0x0101`, tranzaksiya ID mos). Ya’ni Oracle qoidalari va Docker yo‘naltirishi birga ishlaydi |
| Tinch holatdagi sarf (Arm / x86) | konteynerlar: sayt ~102 MiB, bot ~86–91 MiB, PostgreSQL ~49 MiB, LiveKit ~15 MiB, Caddy ~13 MiB — jami **~0,27 GB**; protsessor < 1%. 12 GB Oracle serverida bu 20% dan ancha past — Oracle’ning «7 kun bo‘sh turgan server» qoidasi (protsessor, tarmoq, xotira — uchalasi < 20%) tegishi mumkin; `docs/ORACLE.md` 8-bo‘limda yozildi |
| PR runlar (`d33ba7b`) | «Server — Docker sinovi» (x86, tashqi mijoz bilan) va «Ilova — yig‘ish» — **success**. «Jonli efir» (Linux + Windows) va «iPhone» har commit’da PR #6 da qayta ishlaydi; bu bosqichda kod (sayt, server, bot, ilova) o‘zgarmadi — o‘zgargani `deploy/ornatish.sh`, CI va hujjatlar |
| «Jonli efir» Windows — bir marta 37/37, lekin «4 problem(s)» (`d33ba7b`, run `44496000672`) | hamma 37 tekshiruv o‘tdi; test brauzer konsolidagi 4 ta xatoni sanadi — barchasi o‘qituvchi **tugatgan** dars xonasiga tegishli: efir tugaganda LiveKit hammaning ulanishini yopdi, «leave» xabari kelishidan bir lahza oldin brauzerlar qayta ulanishni boshlagan edi va kutubxona buni bir necha soniyadan keyin xato darajasida yozdi («Received leave request while trying to (re)connect», signal kutish vaqti, `…/rtc/v1?…` WebSocket → 500). Foydalanuvchiga ko‘rinadigan natija to‘g‘ri edi (ilovada «Efir yakunlandi», saytda «Efir tugagan»). Keyingi commit’da (`730700b`) Windows va Linux — 37/37, muammosiz. Test aniqlashtirildi (KI-47): bunday xabarlar faqat **tugatilgan xonani** nomi yoki signal manzilidagi tokeni bilan ko‘rsatsa kutiladi; boshqa xonada — muammo. Tekshirildi: o‘sha 3 xil xabar xona tugaguncha ham, boshqa xona uchun ham ushlanadi; mahalliy `e2e:live-media` — 37/37, 0 muammo |
| «iPhone» (WebKit) — Premium 97/97, lekin «3 problems» (`730700b`, run `44498123926`) | qolgan 6 to‘plam muammosiz (exam-files 61, groups 114, telegram 13, web 119, import 37, phase4 26). 3 «page error» — ota-ona telefonida (`mobile/dark`) `/api/notifications?limit=1`, `/api/me/subscription`, `/api/me/payment-requests` uchun WebKit’ning «Fetch API cannot load … due to access control checks.» qatori: administrator to‘lovni tasdiqlagach jonli yangilanish shu so‘rovlarni qayta yubordi va test o‘sha lahzada sahifani qayta ochdi — WebKit eski sahifaning so‘rovlarini bekor qiladi va shunday yozadi (Playwright uni «page error» qiladi). Ilova kodi bu so‘rovlarni react-query orqali ushlaydi; o‘z manzilidagi so‘rovda «access control» tekshiruvi umuman yo‘q. Test aniqlashtirildi (KI-48): bu qator faqat **saytning o‘z manzili** uchun bekor qilish deb hisoblanadi; boshqa manzil yoki boshqa xato — hamon muammo (tekshirildi: 4 ijobiy, 4 salbiy holat). Mahalliy Chromium: premium 97, web 119 — 0 muammo |
| Sinalmagan | haqiqiy Oracle hisobi, VCN Security List, Oracle’ning haqiqiy tarmog‘ida UDP 7882 orqali video (bu yerda UDP — 3478 orqali STUN bilan, video esa `e2e:live-media` da), domen va Let’s Encrypt sertifikati (CI’da `localhost`, Caddy ichki sertifikati) |

## 25. 3D logotip, ilovaning 3D kirish animatsiyasi, xavfsizlik va tillar (2026-11-19, 16:40–23:10)

Foydalanuvchi: «hammasini va xavfsizligini tekshir; hamma tillar o‘quvchi, o‘qituvchi va ota-ona profilida ishlashi, admin
tomonidan yoqilishi kerak; ZIP va APK tashla; ilova va sayt logotipi 3D; telefondagi ilova 3D logotip bilan zo‘r animatsiyada
ochilsin». Commit’lar: `335ab90` (3D logotip), `c6e0eab` (kirish animatsiyasi, Permissions-Policy, zaif paketlar),
`0d03119` (tillar), so‘ng tuzatishlar (katakcha darhol belgilanadi, kirill sarlavhalar uchun shrift).

| Tekshiruv | Natija |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | **PASS** (har commit’dan oldin) |
| `npm test` (test bazalari `maktab28_test`, `maktab28_bot_test`) | **PASS**: core 167, server 213, bot 63 (yangi: `languages.test.ts` — 3, Cyrillic `toCyrillicText` — 3, bot «the person’s language» — 1, xavfsizlik sarlavhalari — 1) |
| `npm audit --omit=dev` | **0** zaiflik (lockfile’da faqat zaif paketlar yangilandi; dev’da `drizzle-kit` → eski `esbuild`, KI-49) |
| Xavfsizlik sarlavhalari | CSP (`default-src 'self'`, `frame-ancestors 'none'`, skriptlarda inline/eval yo‘q), `nosniff`, `no-referrer`, `x-powered-by` yo‘q, yangi `Permissions-Policy` — test bilan |
| Sirlar | ZIP’lar va commit’lar skanerlandi: bot tokenlari faqat `bot/.env` da (hammasi va bot ZIP’lari), boshqa joyda yo‘q; kod/testdagi kalitga o‘xshash qiymatlar — faqat `TEST-ONLY` |
| Kirish animatsiyasi (`Intro.tsx`) | haqiqiy komponent react-native-web’da, telefon o‘lchamida (390×844, Playwright, to‘xtatilgan soat bilan 30 kadr/s): splash bilan bir xil boshlanadi, gerb 3D’da aylanadi (0,12–1,47 s), nur va halqalar, «28-MAKTAB» 0,9 s da, 1,75–2,1 s da ilova ochiladi; konsolda xato yo‘q. Telefonning o‘zida (Android native driver) — **sinalmagan** |
| E2E, alohida nusxa (Chromium), `0d03119` | smoke **PASS**; mobile **199/199** (yangi: ota-ona kirillni tanlaydi — ilova darhol kirillda, tanlov serverda); live **96/96**; web **119/119**; groups **114/114**; import **37/37**; resilience **18/18**; phase4 **26/26**; exam-files **61/61**; premium **97/97**; ai **21/21**; bots **31/31**; all-bots **16/16**; telegram **13/13** |
| E2E modules, `0d03119` | **FAIL** 93 o‘tdi, 1 muammo: «Tillar» katakchasi server javobini kutib turdi (Playwright «bosish holatni o‘zgartirmadi») — UI kamchiligi: endi katakcha va profildagi tanlov darhol belgilanadi, server rad etsa qaytadi. Tuzatishdan keyin: **195/195** (ma’muriyat kirillni yoqadi; o‘quvchi, o‘qituvchi va ota-ona profilda tanlaydi — sahifa kirillda, `lang=uz-Cyrl`, loginlar o‘zgarmaydi, sarlavha/menyu/tugmalarda lotin o‘zbekcha qolmaydi; qaytadan lotin; ochiq sahifa tillari; o‘chirish) |
| CI (PR #6) | `c6e0eab`: Ilova, Server Docker (Arm’siz x86, zaxira+tiklash), Jonli efir, iPhone (WebKit) — **4/4 success**; `0d03119`: Ilova, Server Docker (migratsiya 0031 bilan), Jonli efir, iPhone (WebKit) — **4/4 success** |
| CI (PR #6), `d88f277` | Ilova, Server Docker, Jonli efir — success; iPhone (WebKit) — 7 to‘plamdan 6 tasi muammosiz, `groups` 113/114: test guruhlarga bo‘lishdan keyin oynadagi tablarni darhol sanagan (WebKit sekinroq chizadi) — dastur xatosi emas; test kutadigan qilindi (KI-51), mahalliy groups **114/114**, keyingi commit’da CI qayta |
| APK | `c6e0eab` → run `44572395174`, `28-maktab-android-24` (37 MB) **success**; `0d03119` → run `44578809120`, `28-maktab-android-25` (37 MB) **success**; yakuniy commit — quyida |
| Sinalmagan | haqiqiy telefon (APK’ni o‘rnatish, animatsiya, kirill), haqiqiy Telegram (bot tokenlari bilan), haqiqiy Oracle serveri — bu muhitdan imkonsiz |

## 26. «28-Global maktab», sayt nomi va logotipi, qo‘llanma video (2026-11-24)

Foydalanuvchi: «28-Maktab emas, 28-Global maktab bo‘lsin; admin profilida sayt nomi va logotipini o‘zgartirish; saytdan
foydalanishni bitta videoda hamma uchun tushuntir».

| Tekshiruv | Natija |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | **PASS** |
| `npm test` | **PASS**: core 168, server 216 (yangi `branding.test.ts` — 3: standart nom va 3D gerb, nomni o‘zgartirish, logotip yuklash/almashtirish/qaytarish, ETag/304, `nosniff`; soxta fayl, 16 px, > 1 MB, o‘qituvchi va CSRF’siz so‘rov rad etiladi; platforma egasi ham ko‘radi), bot 63 |
| E2E modules (alohida nusxa) | **205/205** — yangi «brand» bo‘limi (10 ta): standart «28-Global maktab», admin nomni o‘zgartiradi, logotip yuklaydi → ochiq sahifada yangi nom, logotip (512×512), sahifa nomi, brauzer yorlig‘i belgisi; standartga qaytarish |
| E2E mobile | **199/199** (ochilish animatsiyasi «28-Global maktab» bilan; birinchi urinishda platforma egasi uchun `/api/public/info` 500 berdi — tuzatildi, `inPublicSchool`) |
| E2E smoke | **PASS** (bosh sahifa «28-Global maktab») |
| Telegram rasmlar | `bot/assets/telegram/*` qayta yaratildi: «28-GLOBAL MAKTAB · RASMIY BOT» |
| Qo‘llanma video | `28-Global-maktab-qollanma.mp4`: 1280×720, 30 kadr/s, H.264, 3:46, 23,5 MB; 41 sahna: kirish, admin (bosh panel, sayt nomi va logotip, tillar, foydalanuvchilar, import, sinflar, jadval, e’lonlar), o‘qituvchi, o‘quvchi, ota-ona, telefon ilovasi (haqiqiy ochilish animatsiyasi), botlar. Saytning o‘zi sinov bazasida (`maktab28_video_e2e`, namuna ma’lumot — videoda aytilgan) suratga olindi; kadrlar ko‘zdan kechirildi |
| Sinalmagan | haqiqiy telefonda logotip almashishi va animatsiya, haqiqiy Telegram, foydalanuvchining serveridagi migratsiya 0032 |

## 27. Chat, jonli efir kamerasi va yozuvga rozilik, yozuvlarni boshqarish, dunyo tillari, saytni to‘liq tekshirish (2026-11-25)

Foydalanuvchi: yangi talablar PDF’i (jonli efir old kamera / web-kamera bilan, rozilik bilan yozib olish, yozuvlarni
boshqarish, butun dunyo tillari, mobil ilovada jonli joylashuv) va «chat tizimi qolib ketgan — uni ham qil, saytni to‘liq
tekshir, xatolarni tuzat». Commit’lar: `e2b2e1d` (chat), `5b7dc50` (jonli efir, yozuvlar, xarita), `5e6131a` + `ed2a74c`
(tillar), so‘ng shu bo‘limdagi tuzatishlar.

| Tekshiruv | Natija |
|---|---|
| `npm run typecheck` (hamma paketlar + mobil), `npm run lint` (biome), `npm run build` | **PASS** |
| `npm test` (test bazalari `maktab28_test`, `maktab28_bot_test`) | **PASS**: core 168, server 231 (yangi: `chat.test` 5, `rls-coverage` 1, `i18n.test` 7, `languages.test` 4, `live.test` 15), bot 66 (yangi: chat-bot 2, inglizcha menyu 1) |
| E2E — har biri o‘z bir martalik bazasida, Chromium, production build | smoke **97** ✓ · modules **205/205** · mobile **205/205** · live **96/96** · live-media **43/43** (haqiqiy LiveKit, media loopback orqali — `E2E_PHONE_HOST`; yangi: old kamera so‘ralishi, brauzer kamerani rad etsa aniq xabar va xonada qolish) · web **119/119** · groups **114/114** · import **37/37** · phase4 **26/26** · exam-files **61/61** · telegram **13/13** · premium **97/97** · resilience **18/18** · bots **31/31** · all-bots **16/16** · ai **21/21** · chat **40/40** · i18n **28/28** |
| Crawler (`e2e/crawl.mts`, yangi): 5 rol × menyudagi har sahifa × kompyuter (kunduzgi) va telefon (tungi) — sahifa ochiladi (boshqa joyga otilmaydi), xato ekrani yo‘q, sarlavha bor, yon tomonga chiqmaydi, konsol xatosi va kutilmagan 4xx/5xx yo‘q | birinchi o‘tishda **11 muammo** topildi va tuzatildi (pastda); tuzatishlardan keyin **646/646** |
| CI (PR #6), `ed2a74c` | Ilova yig‘ish, Server Docker, iPhone (WebKit, 7 to‘plam), Jonli efir — Linux **success**; Jonli efir — Windows **failure**: runner’da ffmpeg yo‘q edi (`ffmpeg: command not found`, kodga bog‘liq emas) — workflow tuzatildi (Chocolatey + PATH) |
| CI (PR #6), `9e115a6` (yakuniy) | Server Docker, Ilova yig‘ish, Jonli efir (Linux **va Windows**), iPhone (WebKit) — **4/4 success**; APK `28-maktab-android-37` (37,5 MB) — **success** |

**Topilgan va tuzatilgan xatolar**

1. Til almashganda sahifa qayta-qayta yuklanardi (sessiya yuklanguncha 60 s keshlangan ochiq sahifa tillari hisobga olinardi) —
   endi faqat mehmonga, va 10 soniyada ko‘pi bilan 3 marta.
2. «Chat» sahifasida sarlavha (h1) yo‘q edi — ekran o‘quvchilar uchun qo‘shildi.
3. «E’lonlar»: yozish formasi administratorda ham, o‘qituvchida ham ikkala ro‘yxatni so‘rardi — har safar 403; endi har rol
   faqat o‘zinikini so‘raydi.
4. «Maktab va sozlamalar» telefonda (390 px) yon tomonga 19 px chiqib ketardi (fieldset va uzun holat belgisi) — tuzatildi.
5. Kirillda yozilgan qidiruv lotin ma’lumotni topmasdi (KI-50 (2)) — 6 ta qidiruv ikki yozuvda qidiradi.
6. Til tanlagich maktab bitta til taklif qilganda ham ko‘rinardi va telefondagi sarlavhani siqardi — endi faqat tanlov bo‘lsa.
7. E2E to‘plamlari eski til siyosatini kutardi («Tez orada qo‘shiladi») — yangi siyosatga (istalgan til, holati foiz bilan)
   moslashtirildi.

**Sinalmagan (bu muhitdan imkonsiz)**: haqiqiy telefonda old kamera va ilovadagi RTL, haqiqiy Telegram (tokenlar bilan), haqiqiy
AI kaliti bilan tarjimani to‘ldirish (lokal o‘rinbosar bilan sinaldi), foydalanuvchi serveridagi migratsiyalar 0033–0035.

## 28. Xavfsizlik, haqiqiy jonli efir vositalari, AI 1 oylik sinov (2026-11-25, kechqurun)

Shu muhitda haqiqatan yurgizildi (Linux, PostgreSQL 16, Node 22, Chromium; LiveKit 1.13.11 — haqiqiy server; AI —
lokal o‘rinbosar `testing/fake-ai.ts`, chunki bu yerda haqiqiy Gemini/Groq kaliti yo‘q):

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck` (+ `mobile tsc`), `npm run lint` (550 fayl) | PASS |
| `npm test` — core / server / bot | 169 / 246 / 66 — PASS |
| `server/src/test/ai-policy.test.ts` | 5 — PASS (kalit shifrlanishi, rad etilgan kalit, pullik tasdiq, rollar va limitlar, sinov, qaror A/B, ruxsat, hisobot, 👍/👎, limit tugashi xabari — pullik hisob va Gemini bepul kunlik limiti) |
| `live.test.ts` | 16 — PASS («Ulanishni tekshirish» tokeni: alohida xona, 10 daqiqa, qatnashuvga yozilmaydi) |
| e2e: smoke · modules · live · mobile | 97 · 205 · 96 · 205 — 0 muammo |
| e2e: web · groups · import · phase4 · exam-files · telegram | 119 · 114 · 37 · 26 · 61 · 13 — 0 muammo |
| e2e: premium · chat · i18n · resilience · bots · all-bots · ai | 97 · 40 · 28 · 18 · 31/31 · 16 · 21/21 — 0 muammo |
| e2e: **live-media** (haqiqiy LiveKit, soxta kamera/mikrofon) | **54** — 0 muammo (ulanish tekshiruvi hukmi, signal, WebRTC, UDP/TCP o‘lchovi, mikrofon, kamera; davomiylik; «Qurilmalar») |
| e2e: **security** · **crawl** (5 rol × har sahifa × kompyuter/telefon) | **41** · **646** — 0 muammo |

Birinchi to‘liq yurgizishda topilib tuzatildi: `live`, `ai`, `multi-school` sinovlaridagi TEST-ONLY parollar yangi parol
qoidasiga (login qismi bo‘lmasin) zid edi; `phase4`/`exam-files` — pullik provayder standart holati (endi `.env` dagi kalit
ham ma’muriyat ruxsati); `ai` — «Saqlash» tugmasi ikkita bo‘lib qolgan (endi «Qoidalarni saqlash»); `env-docs` —
`SECRETS_KEY` sxemada yo‘q edi; CI «Server — Docker sinovi» — `cap_drop: ALL` `kochirish.sh` dagi `chown` ni to‘sgan
(endi faqat CHOWN/FOWNER/DAC_OVERRIDE root uchun qaytarildi). Haqiqiy telefon/noutbukda va haqiqiy AI kalitlari bilan
sinalmagan — `docs/LIVE.md` 10-bo‘lim, `docs/AI.md` (KI-53).

## 29. Parol almashtirish: logindan yasalgan parol qoidasi va formadagi jonli tekshiruv (2026-11-26, tun)

Sabab: egasi majburiy parol almashtirishda to‘g‘ri ma’lumot bilan ham «Parolda login (yoki uning qismi) bo‘lmasin» xatosini
ko‘rdi. Shu muhitda haqiqatan yurgizildi (Linux, PostgreSQL 16, Node 22, Chromium):

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck` (+ `mobile tsc`), `npm run lint` (563 fayl) | PASS |
| `npm test` — core / server / bot | 171 / 250 / 66 — PASS |
| `units.test.ts` — logindan yasalgan parol (7 holat rad), login + o‘z so‘zi (3 holat qabul), «jahongir2», 3 harfli login, qisqa so‘zlar | PASS |
| `api.test.ts` — joriy parol avval tekshiriladi («Vaqtinchalik parol noto‘g‘ri»), «Jahongir2026» → ««jahongir»», «Jahongir-Quyosh-77» → 200 | PASS |
| e2e: smoke · modules · live · mobile | **106** · 205 · 96 · 205 — 0 muammo (smoke’da yangi: sahifada login ko‘rinadi, logindan yasalgan parol yozish paytida rad etiladi va «Saqlash» o‘chiq — o‘qituvchi, o‘quvchi, ota-ona) |
| e2e: web · security · i18n · crawl | 119 · 41 · 28 · 646 — 0 muammo |
| `mobile: npx expo export --platform android` | PASS — qoida fayli Hermes bundle’ida (Metro `watchFolders` orqali) |

Haqiqiy telefonda sinalmagan (ilova formasi keyingi APK yig‘ilishida chiqadi).

## 30. Penetratsion sinov va zaifliklarni yopish (2026-11-26, ertalab)

Egasining so‘rovi: «hamma funksiyalar ishlasin, xato bo‘lmasin; kiber hujum qil, zaiflikni top va yop». Hujum faqat shu
muhitdagi o‘z nusxamizga (lokal server, sinov bazalari). Topilmalar va tuzatishlar — `AUDIT.md`, 12-bo‘lim. Haqiqatan
yurgizilgan tekshiruvlar (Linux, PostgreSQL 16, Node 22, Chromium):

| Tekshiruv | Natija |
|---|---|
| Hujum testlari **tuzatishdan oldin** (`pentest.test.ts`) | 4 tasi yiqildi — zaiflik tasdiqlandi: soxta tokenli 7 ariza qabul qilindi (5 bo‘lishi kerak); 80 anonim xato xabari → egaga 79 ogohlantirish; `issues.csv` da `=1+1` formula bo‘lib qoldi |
| Xuddi shu testlar tuzatishdan keyin + yangilari | `pentest.test.ts` 7/7, `throttle.test.ts` 3/3, `app-release.test.ts` 4/4 (ZIP bomba 200 MB, sinov kaliti aniqlanishi) — PASS |
| `npm run build`, `npm run typecheck`, `npm run lint` (567 fayl) | PASS |
| `npm test` — core / server / bot | 174 / 259 / 66 — PASS |
| e2e: smoke · modules · live · mobile | 106 · 205 · 96 · 205 — 0 muammo |
| e2e: security (production build, proksisiz) | 44 — 0 muammo (yangi: soxta `X-Forwarded-For` qulfni ochmaydi; soxta `Bearer` tokenlar yangi limit bermaydi; «bu brauzer avval kirgan» cookie HttpOnly / SameSite=Strict / Secure) |
| e2e: web · i18n · groups · import · phase4 · exam-files · telegram · premium · chat · resilience | 119 · 28 · 114 · 37 · 26 · 61 · 13 · 97 · 40 · 18 — 0 muammo |
| e2e: bots · all-bots · ai · live-media · crawl | 31/31 · 16 · 21/21 · 54 · 646 — 0 muammo |
| Yuklama sinovi (`e2e/load.mjs`, lokal production, 60 o‘quvchi) | 4793 so‘rov hammasi 200 (p95 82.8 ms), bir lahzada 300 ta — 200, jonli yangilanish 60/60, 429 yo‘q |

Topilgan qo‘shimcha xato (oldingi bosqichdan): `create-admin` endi parolni login bilan tekshiradi, `e2e/bots-e2e.ts` va
`e2e/load.mjs` dagi TEST-ONLY parollar esa «login + raqam» edi — e2e:bots administratorsiz to‘xtardi. Sinov parollari
almashtirildi, ikkala sinov qayta yurgizildi va o‘tdi. Haqiqiy telefon va haqiqiy GitHub imzo kaliti bilan sinalmagan.

## 31. Jonli efir bitta tugmada, Ziyo’ga bepul kalit, maktab hududi va ota-ona ruxsati (2026-11-26, kunduzi)

Egasining so‘rovi: APK; jonli efir telefonda old kamera, noutbuk/kompyuterda veb-kamera bilan juda oson; sun’iy intellekt
uchun bepul kalit qo‘yish; joylashuvga ilovada va saytda ruxsat so‘rash; maktab radiusi, undan chiqsa ota-onadan ruxsat,
ruxsatdan keyin o‘chmasin. Haqiqatan yurgizilgan tekshiruvlar (Linux, PostgreSQL 16, Node 22, Chromium; CI — GitHub):

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck`, `npm run lint` (573 fayl), mobil `tsc --noEmit`, `expo export --platform android` | PASS |
| `npm test` — core / server / bot | 174 / 265 / 67 — PASS (yangi: «Hozir jonli efir» — server soati, bitta xabar, takror bosish o‘sha efirga, faqat sinf o‘qituvchisi, jonli video o‘chiq bo‘lsa hech narsa saqlanmaydi; `school-zone.test.ts` 5 — chegaradagi tebranish va noaniq nuqta chiqish emas, faqat administrator, hafta kuni/vaqt, ota-ona javobi bolaga, qaytish, xodimlar va audit jurnalida hech narsa yo‘q, «o‘zim to‘xtatmagunimcha» oxiri suriladi va to‘xtatilsa xabar; Telegram: «✅ Ruxsat beraman» tugmasi, begona ota-ona — rad) |
| e2e: smoke · modules · live · mobile | 106 · 205 · 96 · 205 — 0 muammo (live birinchi yurishda **1 muammo topdi**: telefon kengligida (390 px) «Joyimni aniqlash (men hozir maktabdaman)» tugmasi ekrandan chiqib ketardi — matn qisqartirildi, qayta yurgizildi: 96, 0 muammo) |
| e2e: security · web · i18n · groups · import · phase4 · exam-files · telegram · chat · resilience | 44 · 119 · 28 · 114 · 37 · 26 · 61 · 13 · 40 · 18 — 0 muammo |
| e2e: premium | 116 — 0 muammo (yangi 20: administrator hududni joylaydi — «lat, lng» bir maydonga, xaritada doira; o‘quvchi saytda rozi bo‘ladi va «O‘zim to‘xtatmagunimcha»ni yoqadi; hududdan chiqish → ota-onaga savol, xabar havolasi «Joylashuv»ni ochadi, «Ruxsat beraman» → bola ko‘radi; direktor javobida hech narsa yo‘q; to‘xtatilsa ota-onaga xabar) |
| e2e: ai | 22/22 (birinchi yurishda **2 qadam yiqildi**: noto‘g‘ri ko‘rinishdagi kalit serverga yuborilib 400 qaytardi. Endi karta kalit ko‘rinishini o‘zi tekshiradi va aytadi («Bu Groq kalitiga o‘xshamaydi — «gsk_…»»), provayder rad etgan kalit — «saqlanmadi», ishlaydigan kalit — «Ziyo ulandi — haqiqiy javob keldi», Ziyo shu xizmat bilan javob beradi; kalitlar sahifada va loglarda yo‘q) |
| e2e: bots · all-bots · live-media · crawl | 31/31 · 16 · 54 · 646 — 0 muammo (crawl ham o‘sha 390 px xatoni topgan edi — tuzatishdan keyin 646, 0) |
| GitHub CI (commit `7f48fa8`) | Server Docker, Ilova (PR tekshiruvi), iPhone Safari (WebKit — premium bilan), Jonli efir haqiqiy video (Linux + Windows) — 4/4 PASS; **APK yig‘masi** (workflow_dispatch, run #57) — `Android (apk)` 26 daq, PASS (yangi `m28-local-proxy` Kotlin moduli bilan) |

Sinalmagan (bu muhitda imkoni yo‘q): haqiqiy telefonda old kamera Wi-Fi (http) serverda, haqiqiy GPS bilan hududdan chiqish,
telefon qayta yonganda fon ulashishning davom etishi — `docs/LIVE.md` qo‘lda sinov jadvali (10–12-qatorlar), KI-45, KI-56.

## 32. Joylashuvni faqat ota-ona to‘xtatadi, sinf rahbari HA / YO‘Q, haqiqiy batareya (2026-12-01)

Egasining so‘rovi (Ultimate PDF §18–21): o‘quvchi joylashuvni o‘zi to‘xtata olmasin, faqat bog‘langan ota-ona; maktab
hududidan chiqilsa sinf rahbariga HA / YO‘Q, javob ota-onaga; telefonning haqiqiy zaryadi; APK; yangi chat uchun PDF.
Haqiqatan yurgizilgan tekshiruvlar (Linux, PostgreSQL 16, Node 22, Chromium; CI — GitHub):

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck`, `npm run lint` (577 fayl), mobil `tsc --noEmit`, `expo export` (android, web) | PASS |
| `npm test` — core / server / bot | 174 / 269 / 67 — PASS. Yangi va qayta yozilgan: `school-zone.test.ts` 8 (bitta nuqta qaror qilmaydi — noaniq, chet, GPS sakrashi; faqat administrator, tarix; ikki aniq tashqi nuqta → sinf rahbariga ism, sinf, aniqlik, HA/YO‘Q; ro‘yxatda faqat chiqish nuqtasi; boshqa o‘qituvchi 404, ota-ona/o‘quvchi/direktor 403; YO‘Q va HA — PDF matnlari aynan (regex), audit `zone.exit_*`, GPS hodisasi auditda yo‘q; qaytish; sinf rahbari yo‘q — darhol, 20 daqiqa — bir marta; pauza/qayta yoqish, o‘quvchi qayta boshlay olmaydi, qurilma almashganda ota-onaga takror xabar yo‘q; batareya — yo‘q / yangi / eski / fon tokeni bilan / Premium tugasa yashirin; jim telefon — bir marta, qayta qurollanadi, pauzada yo‘q), `location.test.ts` 5 (o‘quvchi to‘xtata olmaydi — 403 uch yo‘lda; oldingi rozilik — to‘xtata oladi, ota-ona uni yoqa olmaydi), `live.test.ts` (oldingi rozilik bilan), `bots.test.ts` (o‘quvchida «⏹» yo‘q, soxta `lc:x` rad, ota-ona «⏸ To‘xtatish» — Telegram nuqtalari ham to‘xtaydi, «▶️ Qayta yoqish»; sinf rahbari botida `zt:d`/`zt:a`, begona o‘qituvchi — «Hodisa topilmadi») |
| e2e: smoke · modules · live · mobile | 106 · 205 · 99 · 208 — 0 muammo (mobile birinchi yurishda **1 muammo topdi** — 13-bosqichda ilovadagi «Jonli efir rejalashtirish» tugmasi «Jonli efir: hozir yoki rejalashtirish» bo‘lgan, e2e yangilanmagan edi; qadam yangilandi, qayta: 208, 0) |
| e2e: premium | 133 — 0 muammo (yangi: sinfga sinf rahbari; hudud tarixi; o‘quvchi saytda rozi bo‘ladi — ulashish o‘zi yoqiladi, «To‘xtatish» yo‘q, server 403; bitta tashqi nuqta — `uncertain`; ikkinchisi — sinf rahbari; ota-onada «Zaryad: 75%»; sinf rahbari sahifasi: ism · sinf, aniqlik, xaritada nuqta va maktab doirasi; YO‘Q → ota-onaga PDF matni; HA → «uyga qaytmoqda»; audit; o‘quvchi javobni ko‘radi; ota-ona pauza → o‘quvchi ko‘radi → qayta yoqish) |
| e2e: security · web · i18n · groups · import · phase4 · exam-files · telegram · chat · resilience | 44 · 119 · 28 · 114 · 37 · 26 · 61 · 13 · 40 · 18 — 0 muammo |
| e2e: bots · all-bots · ai · live-media · crawl | 31/31 · 16 · 22/22 · 54 · 654 — 0 muammo |
| GitHub CI (commit `74d688b`) | Ilova PR tekshiruvi, Server Docker — PASS; **APK yig‘masi** (workflow_dispatch + `draft_release`, run #61) — PASS, `28-maktab-0.1.0-61-sinov.apk` (66 MB, SHA-256 `689beec0…14ec3`), qoralama relizdan yuklab olindi, ichida `expo/modules/battery` va yangi ekran matnlari tekshirildi |

Sinalmagan (bu muhitda imkoni yo‘q): haqiqiy telefonda GPS bilan hududdan chiqish, haqiqiy BatteryManager qiymati, fon
yuborish va «Har doim» ruxsati, telefon bildirishnomasi — `docs/LIVE.md` 10-bo‘lim (12–14-qatorlar), KI-56, KI-58.

## 33. Sinf rahbari o‘qituvchi kartasidan, «Hozir onlayn» (2026-12-01, kechqurun)

Egasining so‘rovi: admin panelda o‘qituvchini bosib, sinfga bog‘lasa — sinf rahbari bo‘lsin (sayt va ilova/APK); saytdan
nechta odam foydalanayotgani doim ko‘rinib tursin. Haqiqatan yurgizilgan tekshiruvlar (Linux, PostgreSQL 16, Node 22,
Chromium 158):

| Tekshiruv | Natija |
|---|---|
| `npm run build`, `npm run typecheck`, `npm run lint` (583 fayl), mobil `tsc --noEmit`, `expo export` (android, web) | PASS |
| `npm test` — core / server / bot | 174 / 273 / 67 — PASS. Yangi: `homeroom-presence.test.ts` 4 — o‘qituvchi kartasidan biriktirish, takror — xabarsiz, band sinf `409 homeroom_taken` (kim ekani bilan) → `replace` → ikkalasiga xabar, ikki sinf, «Ozod qilish» (faqat o‘z sinfi — `409 not_homeroom`), audit 4 yozuv, faqat ADMIN (o‘qituvchi/o‘quvchi 403), o‘quvchi id — 400/404, faolsiz — `teacher_inactive`; «Sinflar» formasi — xabar, audit, xonani saqlash faolsiz rahbarni tekshirmaydi, yangi faolsiz — 400; «Hozir onlayn» — oddiy so‘rov sanalmaydi, o‘quvchi 2 oyna + ilova = 1 kishi (ilova), rollar va sayt/ilova faqat ma’muriyatga, boshqalarga faqat son, ochiq `GET /api/public/online` (`no-store`), ochiq sahifalarga `presence` hodisasi (ma’muriyatga batafsil), oyna yopilsa va chiqilsa kamayadi; boshqa maktab ko‘rinmaydi, egasi — maktablar nomi bilan, o‘zi sanalmaydi. `route-security` — yangi ochiq yo‘l ro‘yxatda |
| e2e: modules | **228 — 0 muammo** (yangi 23: yuqori panelda «Hozir onlayn» — ma’muriyat (bosiladi) va o‘qituvchi (faqat son); panel o‘zini ham sanaydi, sahifa almashgandan keyin ham; o‘qituvchi ismi → sinf → «Sinf rahbari qilish»; ro‘yxatda «8-M · sinf rahbari»; o‘qituvchiga xabar; sinf hisoboti ochiladi; band sinf — «… hozir — Karimova Dilnoza» → «Almashtirish»; avvalgisiga xabar; telefon o‘lchamida oyna va panel; bosh sahifada «Hozir onlayn») |
| e2e: mobile | 1-yurish: 218 — **1 muammo**: «the parent withdrew the consent» — test tugma bosilgach serverni javobni kutmay so‘ragan (oldindan bor vaqt poygasi; dastur xatosi emas) — test 6 soniyagacha kutadigan qilindi. Yangi build bilan (muhit bir marta qayta ishga tushgandan keyin to‘liq qayta): **221 — 0 muammo** (yangi 13: ilova panelida «Hozir onlayn» batafsil, yuqori panelda pill, 320 px telefonda hech narsa ekrandan chiqmaydi; «Hisoblar» → o‘qituvchi → «Hali sinf rahbari emas» → «Sinf rahbari qilish» → «9-B sinfi» → «Endi 9-B sinf rahbari», ro‘yxatda 9-B, server tasdig‘i, o‘qituvchiga xabar; keyin sinf rahbari majlis belgilaydi — o‘tdi) |
| e2e: smoke · crawl · groups | **106 · 654 · 114 — 0 muammo** (crawl: har rolning har sahifasi kompyuter va telefonda — yuqori paneldagi «Hozir onlayn» bilan; groups: 320 px telefon sahifalari) |
| GitHub CI (commit `3c5f2cd`, shoxobcha `claude/homeroom-online`) | Ilova tekshiruvi (TypeScript + JS to‘plami) — PASS; APK yig‘masi — run #63 (natija quyida) |

Sinalmagan: APK haqiqiy telefonda (qurilma yo‘q); haqiqiy Telegram’da sinf rahbariga xabar (umumiy `dispatchNotifications`
yo‘li, bot testlari bilan sinalgan, lekin haqiqiy Telegram bu muhitdan yetib bo‘lmaydi).

## 34. Android: klaviatura yozish maydonini yopmaydi (2026-12-01, kech)

Egasining xabari: telefonda chatga yozmoqchi bo‘lganda klaviatura ochiladi va yozish maydoni ko‘rinmay qoladi (skrinshot).
Sabab — edge-to-edge Android’da oyna klaviatura uchun qisqarmaydi, `KeyboardAvoidingView` Android’da sarlavhasiz hisob
bilan `height` rejimida edi (React Native 0.86 manbasida tekshirildi: komponent o‘zini ota-elementga nisbatan o‘lchaydi —
sarlavha balandligi `keyboardVerticalOffset` sifatida berilishi shart). Haqiqatan yurgizilgan tekshiruvlar:

| Tekshiruv | Natija |
|---|---|
| mobil `tsc --noEmit`, `expo export` (android, web), `npm run lint` (584 fayl) | PASS |
| e2e: mobile (yangi to‘plam bilan) | **221 — 0 muammo** |
| e2e: chat · premium · security · i18n · web · live | 40 · 133 · 44 · 28 · 119 · 99 — **0 muammo** (oldingi bosqichning server o‘zgarishlaridan keyin ham) |
| GitHub CI (commit `c6cf100`) | Ilova tekshiruvi — PASS; APK yig‘masi — run #64 |

Sinalmagan: klaviaturali haqiqiy Android telefon (bu muhitda qurilma yo‘q; brauzer e2e klaviaturani ko‘rsatmaydi) —
egasi APK 64 da tekshiradi (KI-62).



## 35. cPanel uchun build: kutubxona versiyalari, Node 22.12, kam xotira (2026-12-01, tun)

Egasi yuborgan xatolar (`pdf.ts`: `isEvalSupported`, `destroy()`; `backup.ts`: `ReadEntry.resume()`) lock faylsiz
`npm install` da (unpdf 1.9.1) va tar 8 o‘rnatilganda aynan takrorlandi; lock bilan `npm ci` da build avval ham o‘tardi.
Haqiqatan yurgizilgan tekshiruvlar (Linux, PostgreSQL 16.15, Node 22.23.5 — boshqasi alohida yozilgan):

| Tekshiruv | Natija |
|---|---|
| `npm run build:site` — toza `npm ci` (yangi lock) | PASS (0 TS xato) |
| `npm run build:site` — lock’siz `npm install` (unpdf 1.9.1, tar 7.5.24) — egasining xatolari chiqqan holat | PASS |
| `npm run build:site` — Node 22.12.0 va 24.23.0 | PASS · PASS |
| `npm run build` (core, server, bot, web), `npm run typecheck`, `npm run lint` (584 fayl) | PASS |
| `npm test` — core · server · bot | **174 · 273 · 67 — 0 xato** |
| `readPdf` (build qilingan `dist`, unpdf 1.9.1): oddiy 3 bet; parolli → `file_protected`; 81 bet → `file_too_large`; buzuq → `file_corrupt`; ketma-ket 60 marta | PASS (osilmaydi, heap ~30 MB); Node 22.12 va 24.23 da ham. Node 20.20.2 — hamma PDF `file_corrupt` (PDF.js 6: `Iterator is not defined`) |
| `tar.t()` `resume()` siz (tar 7.5.22, 40 fayl / 40 MB) | oxirigacha o‘qiydi; tar 8.0.4 da `tar.c({ file })` → `the file option needs the fs option` (shuning uchun tar 7) |
| Production server (`node server/dist/index.js`, toza baza): migratsiyalar, `/` (sayt), `/api/health`, `/assets/*`, SIGTERM | PASS — Node 22.12 · 22.23 · 24.23; `require('./dist/index.js')` (Passenger usuli) — PASS 22.12 · 24.23 |
| `build:site` cgroup chegarasida (100 jarayon+oqim) | eski: 1 GB → OOM (137). Yangi (`--singleThreaded`): 1 GB PASS (eng ko‘pi 795 MB keshi bilan), 768 MB PASS, 640/512 MB → 137; `GOMEMLIMIT=400MiB` 640 MB PASS, `300MiB` 512 MB PASS |
| `--singleThreaded` chiqishi | core 263, server 41, bot 29 fayl — standart rejim bilan **bayt-bayt bir xil** |
| Setup Node.js App taqlidi | `node_modules` symlink → npm 10 uni papka bilan almashtiradi (workspace havolalari ishlaydi); virtual muhit papkasidan npm — 283 o‘rniga 20 paket (workspace’lar yo‘q) |

## 36. Jonli efir LiveKit kalitlarisiz (relay), maktab efiri, yozuvlar ffmpeg’siz (2026-12-08)

Haqiqatan yurgizilgan tekshiruvlar (Linux, PostgreSQL 16, Node 22.23, Chromium — Playwright; LIVEKIT_* bo‘sh,
ffmpeg yo‘q — Eskiz hostingdagi holat):

| Tekshiruv | Natija |
|---|---|
| `npm run typecheck` (tokens, core, server, bot) | PASS |
| `npm run lint` (590 fayl) | PASS — oldingi bosqichdan qolgan bitta format xatosi (`bot/src/config.ts`) tuzatildi |
| `npm test` — core · server · bot | **177 · 277 · 68 — 0 xato** (server: 44 fayl, `live`, `backup`, yangi `broadcasts`) |
| `e2e/live-relay.mts` (yangi) | **63/63**: o‘qituvchi kompyuterda «Hozir jonli efir» → o‘quvchi videoni ko‘radi (kadr o‘zgaradi, ovoz bor); telefon o‘lchamida old→orqa kamera, kamera/mikrofon o‘chirish-yoqish, **Pauza** (tomoshabinda «to‘xtatildi»), boshqa qurilma efirni oladi (eski oyna `relay_replaced`, yozuvi saqlanadi), 2 o‘quvchi bir vaqtda; majlis — ota-ona kiradi, yozuv tayyor bo‘ladi, davomiylik/720p, «ko‘rganlar»; admin telefondan butun maktabga efir — banner, xabar, yozuv; auditoriyadan tashqaridagilar 403/404 |
| `e2e/stack-suites.mts mobile` (ilova, Expo web eksporti, telefon o‘lchamidagi Chromium) | **221/0**. Eski ikki «server sozlanmagan» tekshiruvi relay holatiga moslandi (majlisda «Majlisni boshlash» bor, «Jonli efir»da ogohlantirish yo‘q) — ikkalasi o‘tdi |
| Birinchi yurish: stack-suites server ishga tushmadi (`/api/health` → 301) | **topilgan regressiya (2026-12-02 dan):** production’da HTTP doim https’ga yo‘naltirilardi — `./sayt.sh` bilan o‘rnatilgan maktab kompyuteri (`http://localhost:…`) ham ochilmay qolardi. Tuzatish (`server/src/app.ts`): yo‘naltirish faqat `PUBLIC_ORIGIN` https bo‘lsa. Tekshiruv: `PUBLIC_ORIGIN=https://28-globalmaktab.uz` → 301 (sayt avvalgidek), `http://localhost:…` → 200 |
| Serverga qo‘yish (28-globalmaktab.uz, cPanel Terminal) | core/server/web build 0; sayt 200, bot 200; `/api/live/status` → `relay`, `configured: true`; `/api/broadcasts` → 200 (migratsiya 0041); 31 fayl diskda SHA-256 bo‘yicha tasdiqlandi |

Yurgizilmagan: haqiqiy telefonlar (Android Chrome, iOS Safari, ilova WebView’i), hostingda 30+ tomoshabin yuklamasi,
jonli saytda haqiqiy efir (egasining kamerasi va maktabga xabarlar — egasining roziligi bilan). Cheklovlar — KI-65.

## 37. Katta admin panel va nom/logotip ikki darajada (2026-12-08, kech)

Haqiqatan yurgizilgan tekshiruvlar (Linux, PostgreSQL 16, Node 22, Chromium — Playwright; AI javoblari mahalliy
stand-in’dan: zanjirda avval PULLIK Claude, keyin BEPUL Groq):

| Tekshiruv | Natija |
|---|---|
| `npm run typecheck`, `npm run lint` (597 fayl), mobil `tsc` | PASS |
| `npm test` — core · server · bot | **177 · 284 · 68 — 0 xato** (server: 45 fayl; yangi `platform-admin.test.ts` 6, qayta yozilgan `branding.test.ts` 4) |
| `branding.test.ts` | asosiy sayt «28-Global Maktab»; direktor faqat o‘z maktabini qayta nomlaydi — o‘qituvchi va ADMIN ko‘radi, mehmon va bosh sahifa yo‘q; kirganlarga `private, no-store`, mehmonga `public, no-cache` + ETag 304; logotip maktab manzilida (`/api/public/schools/:id/logo`); platforma nomi/logotipi faqat SUPER_ADMIN (direktor, o‘quvchi, mehmon — 403/401), audit platforma jurnalida; ikki maktab: B ning nomi/logotipi/PDF muallifi faqat B’da, jonli `brand` hodisasi faqat B sahifalariga |
| `platform-admin.test.ts` | «Maktab qo‘shish» faqat sozlamalarni ko‘chiradi (karta, logotip, hudud markazi, sinov muddati, odamlar — yo‘q), darhol faollashtirish; arizadan tayyorlash, takror nusxa faqat qo‘shadi; «Kirishlar» filtrlari va yashirilgan manzil; «Hozir kim onlayn»; AI’siz qoidalar, bepul AI’ga login/ism/IP bormaydi, amallar faqat egasi bosganda |
| `e2e/owner-branding.mts` (yangi) | **62/62**: bosh sahifa «28-Global Maktab»; direktor qayta nomlaydi — direktor, o‘qituvchi (kompyuter), o‘quvchi va ota-ona (telefon) ochiq sahifalarida **qayta yuklamasdan** yangilanadi; logotip oldindan ko‘rish → saqlash, 512×512, tab ikonkasi; bosh sahifa o‘zgarmaydi; PDF muallifi — maktab; direktorga platforma nomi 403; «Maktab qo‘shish» (2 ta fan ko‘chdi, odam yo‘q), B maktab o‘z nomini ko‘radi va o‘zgartiradi — A’ga ta’sir yo‘q; «Platforma brendi» — nom va logotip bosh sahifada, keyin qaytarildi; «Kirishlar» — 5 noto‘g‘ri urinish, `127.0.0.x`; «Hozir kim onlayn» ism va maktab bilan; «AI yordamchi» — hisobot faqat Groq’dan (Claude zanjirda birinchi bo‘lsa ham), xavfli topilma → «Barcha sessiyalarini yopish» → o‘qituvchi chiqarildi; savol-javob; javob qoralamasi; ariza → qoralama → tasdiqlash → faollashtirish; egasining 4 sahifasi telefonda yon tomonga siljimaydi |
| `e2e/stack-suites.mts smoke modules mobile` | smoke **106/0**; modules **230/0** (brend bloki yangi qoidalarga moslandi; birinchi yurishda «onlayn 3/4» bir marta — server testlari bilan bir vaqtda, qayta yurishda o‘tdi); mobile **223/0** (yangi: ilovaning kirish ekrani «28-Global Maktab», kirgandan keyin maktab nomi) |
| `live.test.ts` | relay tozalash testi oldingi yurishdan qolgan eski xonalarni ham sanardi — test tuzatildi (avval eskilarini supuradi) |

Yurgizilmagan: haqiqiy telefonlar; jonli saytga qo‘yish (Chrome yon paneli bu safar javob bermadi — keyingi qadam).
Cheklovlar — KI-66, KI-67.

## 38. Global Super Admin markazi va AI System Doctor (2026-12-08, tun)

Haqiqatan yurgizilgan tekshiruvlar (Linux, PostgreSQL 16, Node 22, Chromium — Playwright; AI javoblari mahalliy
stand-in’dan — faqat bepul Groq):

| Tekshiruv | Natija |
|---|---|
| Typecheck (core, server, bot), `npx biome check .` (612 fayl), `npm run build:site` | PASS (to‘plam ogohlantirishsiz; egasining sahifalari alohida bo‘lak) |
| `npm test` — core · server · bot | **177 · 296 · 68 — 0 xato** (server: 46 fayl; yangi `control-center.test.ts` 11, `branding.test.ts` +1 — maktab rangi) |
| `control-center.test.ts` | savol → kuzatish sahifasida javob → maktab formadan yaratiladi; taklif bilan faollashtirish bir marta; bekor qilingan/eskirgan/yopiq maktab taklifi — sababi bilan rad; tariflar (uzaytirish, bekor qilish, maktab faqat o‘zinikini ko‘radi — RLS); karta: tahrirlash, kod noyobligi, direktor faqat shu maktab ADMIN’i, **birinchi ADMIN avtomatik direktor**, arxiv faqat kod bilan, ma’lumot saqlanadi, qaytarish; markaz faqat haqiqiy yozuvlarni sanaydi, 14 kun, faqat egasi; qidiruv (kod, ariza raqami, login); Doctor: barcha sohalar, brauzer o‘lchagan sekin sahifa nomi bilan; tuzatish sinovda o‘zgarmaydi → egasi bosganda qo‘llanadi → tekshiriladi → audit; RLS’siz jadval topiladi, sinov o‘zgartirmaydi, qo‘llash yangi zaxirasiz rad; chat AI’siz qoidalar bilan va bepul AI bilan — login va manzilsiz |
| `rls-coverage.test.ts` | `school_invites` ham faqat platformaga yopiq (siyosatsiz RLS), `school_subscriptions` — maktab siyosati bilan |
| `e2e/control-center.mts` (yangi) | **77/77**: ariza (telefon) → kuzatish havolasi; markaz: maktablar 1, kutilayotgan ariza 1, direktorlar 1 (bazadan), grafiklar, 3D yadro, salomatlik; kunduzgi/tungi; bildirishnomalar markazida «Yangi maktab arizasi»; Ctrl+K qidiruv arizani topadi; «Ma’lumot so‘rash» → arizachi savolni ko‘radi, javob beradi → «Ko‘rib chiqilmoqda»; ikki bosqichli tasdiq → maktab `MK1001`, `approved` → taklif havolasi; arizachi «Tasdiqlandi» va taklifni ko‘radi → direktor login/parol tanlaydi (mos kelmagan parol ushlanadi) → maktab `active`, havola ikkinchi marta 409; direktor kabinetida o‘z maktab nomi; «Maktab rangi» → kabinet yashil (`--primary` #15803D), tungi rejimda ochroq matn, boshqa maktab standart ko‘k; karta: direktor, Premium 12 oy, tarixda taklif va tarif; markaz: faol maktablar 2, kutilayotgan 0; Doctor: ball, 3 ta eskirgan sessiya topildi → sinov (o‘zgarmadi) → tasdiq → qo‘llandi va tekshirildi, audit 4 qadam; chat — bepul AI, login/telefon/manzil yo‘q; telefonda 5 sahifa yon tomonga siljimaydi; brauzer tezlik o‘lchovlari server tomonidan qabul qilindi (204) |
| `e2e/owner-branding.mts` | **62/62** (faollashtirish oynasi endi taklif bilan ochiladi — test «Vaqtinchalik parol bilan hozir»ni tanlaydi; tasdiq ikki bosqichli) |
| `e2e/stack-suites.mts` | smoke **106/0**; modules **230/0 (bir yurishda «onlayn 3/4» — mobil to‘plam yig‘ilayotgan paytda; tinch qayta yurishda o‘tdi)** (egasining bloki yangi markaz va ikki bosqichli tasdiqqa moslandi); mobile **223/0** |

Yurgizilmagan: haqiqiy telefonlar; jonli saytga qo‘yish (egasining ruxsati kutilmoqda). Cheklovlar — KI-68, KI-69, KI-70.

## 39. Ko‘p maktab umumiy hostingda — FORCE RLS, `m28_app` rolisiz (2026-12-09)

Haqiqatan yurgizilgan tekshiruvlar (Linux, PostgreSQL 16, Node 22, Chromium — Playwright). Ikki baza foydalanuvchisi bilan:
`postgres` (superuser → `rls` rejimi) va `m28_forced` (LOGIN, superuser emas, `CREATEROLE`/`BYPASSRLS` yo‘q, `m28_app`
a’zosi emas — Eskiz cPanel kabi; zaxira tiklash sinovi uchun `CREATEDB` berilgan → `forced` rejimi).

| Tekshiruv | Natija |
|---|---|
| Typecheck (core, server, bot), `npx biome check .` (613 fayl), `npm run build:site` | PASS |
| Server to‘plami — `rls` (superuser) | **301/301** (47 fayl) |
| Server to‘plami — `forced` (oddiy egasi, `TEST_EXPECT_ISOLATION=forced`) | **300 + 1 o‘tkazildi** (o‘tkazilgani — `restore-grants`: faqat `m28_app` huquqlari haqida, `rls` rejimiga xos) |
| Core · bot — ikkala rejimda | **177 · 68** — 0 xato |
| `forced-isolation.test.ts` (yangi, 4) | rejim aniqlanadi; maktab faqat o‘z sinflarini ko‘radi va yozadi, platforma ikkalasini; maktab faqat o‘z `schools` qatorini ko‘radi, `school_applications`ni ko‘rmaydi, unga yoza olmaydi, maktab nomini o‘zgartira olmaydi; hech narsa demagan xom ulanish **0 qator** ko‘radi (fail-closed), `app.school_id` bilan — faqat o‘sha maktabni |
| `rls-coverage.test.ts` | har bir RLS jadval FORCE va `<jadval>_platform` siyosatiga ega; 4 ta faqat-platforma jadvali joyida |
| `control-center.test.ts`, `multi-school.test.ts`, `backup.test.ts` | Doctor RLS tuzatishi siyosat + platforma siyosati + FORCE qo‘yadi (`affected: 4`); faollashtirish, taklif, nusxa ikkala rejimda; zaxira `pg_dump --enable-row-security` bilan, tiklash sinovi platforma rejimida |
| `e2e/control-center.mts` — `forced` (oddiy egasi) | **77/77**: ariza → savol-javob → tasdiq → taklif havolasi → direktor login/parol tanlaydi → maktab `active`, «Faol maktablar» = 2; tekshiruvdan keyin bazada: 73 RLS jadval — hammasi FORCE, egasi `m28_forced`, `m28_app` a’zosi emas |
| `e2e/control-center.mts` — `rls` | **77/77** |
| `e2e/stack-suites.mts` | smoke **106/0**; modules **229/1** — «Hozir onlayn» 3/4 (KI-72): **21-bosqich kodida ham aynan shunday** (A/B: 21-bosqich nusxasi alohida yig‘ilib, shu bazada yurgizildi → 228/2, xuddi shu tekshiruvlar) — 22-bosqich o‘zgarishi emas |

Yurgizilmagan: jonli saytga qo‘yish (keyingi qadam); haqiqiy telefonlar; mobile to‘plami (22-bosqichda mobil kod o‘zgarmadi).
Cheklovlar — KI-71, KI-72.

## 40. Android APK va iPhone o‘rnatish fayli (2026-12-09, kech)

| Tekshiruv | Natija |
|---|---|
| `server/src/test/app-release.test.ts` | **6/6** (yangi 2: iPhone profili — `application/x-apple-aspen-config`, web clip, to‘liq ekran, olib tashlanadigan, platforma nomi, `PUBLIC_ORIGIN/app`, PNG belgi, ikki xil va har safar bir xil UUID (v5 ko‘rinishi), yopilgan `dict`/`array`; nomdagi `& < >` qochiriladi, belgisiz holat) |
| Qurilgan server (`server/dist`) | `GET /api/public/app/iphone.mobileconfig` → 200, `application/x-apple-aspen-config; charset=utf-8`, 42 KB |
| Tayyor fayl (https://28-globalmaktab.uz) | Python `plistlib` o‘qidi: `Configuration` / `com.apple.webClip.managed`, Label «28-Global Maktab», URL `https://28-globalmaktab.uz/app`, FullScreen, IsRemovable, PNG belgi 180×180 |
| Bosh sahifa «Mobil» (Chromium, 1280×900 va 390×844) | APK yo‘q — «tez orada»; APK bor (sinov fayli) — «Yuklab olish», versiya va hajm; iPhone — «O‘rnatish fayli»; telefonda tugma to‘liq kenglikda |
| Mobil: `npx tsc --noEmit -p .`, `npx expo export --platform android` | PASS (Hermes to‘plami 4,1 MB) |
| Typecheck (core, server), `npx biome check .` | PASS |
| APK (GitHub Actions, `claude/ilova-22`, ish 48329212171, №65) | **yig‘ildi**: `uz.maktab28.app`, versionCode 65 / 0.1.0, 66 111 381 bayt (63 MB), `ilova-apk` shoxobchasidan olindi, bo‘laklar birlashtirildi, SHA-256 `be55ce49…a413` — `sha256sum -c` OK; manifest loyihaning o‘z `apkManifest()` bilan o‘qildi; ABI: arm64-v8a, armeabi-v7a; Hermes to‘plamida `https://28-globalmaktab.uz` bor; imzo — hammaga ma’lum sinov (debug) kaliti `fac61745…3b9c` (o‘rnatiladi va oldingi CI APK’lari ustidan yangilanadi; keng tarqatish uchun o‘z kalit — `ANDROID_KEYSTORE_*`) |

Yurgizilmagan: haqiqiy iPhone’ga profil o‘rnatish; haqiqiy Android telefonda APK. Ilovadagi eski domen zaxira satrlari
(YouTube `baseUrl`, xarita `User-Agent`, server maydoni namunasi) `https://28-globalmaktab.uz`ga almashtirildi — keyingi
APK’da (`npx tsc` PASS).

## 41. Google Play’ga tayyorgarlik (2026-12-10)

| Tekshiruv | Natija |
|---|---|
| `M28_ANDROID_FORMAT=aab npx expo config` | ruxsatlar: CAMERA, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, COARSE/FINE_LOCATION; bloklangan: SYSTEM_ALERT_WINDOW, ACCESS_BACKGROUND_LOCATION, FOREGROUND_SERVICE_LOCATION, REQUEST_INSTALL_PACKAGES, READ/WRITE_EXTERNAL_STORAGE; `extra.store = play`, `selfUpdate = false`; expo-location: fon va xizmat — o‘chiq |
| `npx expo config` (APK) | avvalgidek (o‘z-o‘zini yangilash, fon joylashuvi) + SYSTEM_ALERT_WINDOW bloklangan |
| `M28_ANDROID_FORMAT=aab npx expo prebuild --platform android` | `AndroidManifest.xml`: yuqoridagi ruxsatlar `tools:node="remove"`, `expo.modules.location.services.LocationTaskService` — `tools:node="remove"`; boshqa foreground service yo‘q (yaratilgan `android/` o‘chirildi) |
| APK №65 manifesti (avvalgi yig‘ish) | 21 ta ruxsat qatori o‘qildi — Play uchun muammoli: fon joylashuvi, joylashuv xizmati, REQUEST_INSTALL_PACKAGES, SYSTEM_ALERT_WINDOW → Play rejimida olib tashlandi |
| Mobil: `npx tsc --noEmit -p .` | PASS |
| `e2e/stack-suites.mts mobile` (yangi web eksport bilan) | **223/0** |
| Sayt: `npm run build -w web`, `npx biome check .` (616 fayl) | PASS |
| Store rasmlari (`mobile/store/play-assets.mjs`) | belgi 512×512 RGBA, banner 1024×500 RGB, 8 skrinshot 1080×1920 (9:16) |

Yurgizilmagan: AAB yig‘ish (imzo kaliti yo‘q); Play versiyasini telefonda sinash; Play Console’ga yuklash.


## 42. Saytga v24; ochiq sahifalar SUPER_ADMIN uchun, tarjima qilingan sahifa, bosh sahifa (2026-12-10, kun)

| Tekshiruv | Natija |
|---|---|
| Saytga v24 (`~/m28-deploy24.sh`, 28-globalmaktab.uz) | baza zaxirasi 2 067 475 bayt, 87 jadval ma’lumoti, `pg_restore --list` + `pg_restore -f /dev/null` o‘tdi; yig‘ish core/server/bot/web 0/0/0/0; SITE 200, BOT 200, IPHONE 200, DOCTOR 401 (kirishsiz — to‘g‘ri), PLATFORM_FIELD 1, INDEX = DIST |
| Jonli sayt (egasining brauzeri) | sarlavha «28-Global Maktab — raqamli maktab», H1 «28-Global Maktab — Ta’lim, texnologiya va kelajak birgalikda.», eski nom 0 marta; `/api/health` ok (db up); `/api/platform/health` → `tenant.isolation = forced`; «Maktablar» — «Ajratish baza darajasida yoqilgan»; Doctor 88 «Yaxshi», `tenant` — ok |
| Jonli saytda topilgan | `GET /api/public/plans` SUPER_ADMIN sessiyasida **500** (mehmonga 200) — xatolar ro‘yxati: `requireSchoolId ← manualPaymentSettings`; Doctor: /login’da `insertBefore` (eski to‘plam, 3 kunda ×2) |
| `public-site.test.ts` (yangi, 1) — tuzatishsiz | **yiqiladi**: `expected 500 to be 200` (platforma egasi, `/api/public/plans`) |
| `public-site.test.ts` — tuzatish bilan, `rls` va `forced` | o‘tadi: mehmon va egasi — asosiy maktab yangiligi va 4 tarif, egasiga `private, no-store` + `Vary: Cookie`, mehmonga `public, max-age=60`; boshqa maktab foydalanuvchisi — o‘z yangiligi |
| `npm run build` · `typecheck` · `lint` (618 fayl) | PASS · PASS · PASS |
| `npm test` — core · server · bot | **177 · 304 · 68 — 0 xato** (server: 48 fayl; `app-release` — `/api/public/info` → `apps.android` null / reliz, imzo ma’lumoti yo‘q; `route-security` — iPhone profili ochiq ro‘yxatda) |
| Server to‘plami — `forced` (`m28_forced`, `TEST_EXPECT_ISOLATION=forced`) | **303 + 1 o‘tkazildi** (o‘tkazilgani — `restore-grants`, `rls`ga xos) |
| `e2e/stack-suites.mts smoke` | **PASS, 0 muammo** — yangi: «translated login page: a wrong password shows the message and the page keeps working» (forma matnlari `<font><font>` bilan almashtiriladi, «Kirish» → xabar ko‘rinadi, sahifa yiqilmaydi), «Kirish» qayta ishlatsa bo‘ladi; avvalgi yurishda bosh sahifadagi `404 /api/public/app/android` muammo sifatida yiqitardi — endi yo‘q |
| `e2e/stack-suites.mts modules` | **229 / 1** — yiqilgani KI-72 («Hozir onlayn» 3/4), avvalgidek |

Yurgizilmagan: v25ni saytga qo‘yish (brauzer ulanishi uzildi); haqiqiy Chrome «Tarjima» bilan qo‘lda sinov (e2e uning DOM o‘zgarishini takrorlaydi).

## 43. Ziyo AI ovozli o‘qish (2026-12-10, kech)

| Tekshiruv | Natija |
|---|---|
| `npm run test -w web` — `speech-text.test.mjs` (yangi, 9) | **9/0**: Markdown belgilari, kod (o‘tkazish / qatorma-qator), «havola», emoji, jadval qatorlari va ularning kaliti, gaplarga bo‘lish (3.5 bo‘linmaydi, uzun gap vergulda), til (uz-Latn, uz-Cyrl, ru, en, raqamlar), kirill → lotin o‘qish, ovoz tanlash (o‘z tanlovi, eng tabiiysi, yo‘q — null) |
| `e2e/voice-reader.mts` (yangi; ovoz dvigateli — yozib oluvchi o‘rinbosar, AI — mahalliy TEST-ONLY o‘rinbosar) | **37/0**: javob yozilayotganda tugma kulrang va bosilmaydi, tayyor javobda bitta tugma; bosish — o‘qiydi (`aria-pressed`, to‘lqinlar, birinchi gap sahifada ajratilgan), yana bosish — darhol to‘xtaydi (qolgani o‘qilmaydi, ajratish yo‘qoladi); butun javob 7 gapda, Markdown/kod/manzilsiz, «Microsoft Madina Online (Natural)» `uz-UZ`; tugagach o‘zi oddiy holatga, qayta bosish — birinchi gapdan; ikkinchi javob bosilsa birinchisi to‘xtaydi, ruscha — ruscha ovoz; yangi savol va boshqa sahifa — to‘xtatadi; «Ovoz sozlamalari»: Madina/Sardor ro‘yxati, tezlik 1.5×, balandlik 60%, «Sinab ko‘rish» shu ovoz bilan, saqlanadi, javoblar tanlangan ovozda; o‘zbekcha ovoz yo‘q — xabar va hech narsa o‘qilmaydi; TTS xatosi — xabar, qayta bosish mumkin; ovozsiz brauzer — tugma shuni ko‘rsatadi va bosilganda sababini aytadi; telefon — tugma ≥ 32 px, bosish/to‘xtatish, eniga sig‘adi |
| `e2e/control-center.mts` | **78/0** (+1: «AI bilan suhbat» javobida bitta tayyor ovoz tugmasi) |
| `npm run build` · `typecheck` · `lint` (625 fayl) | PASS · PASS · PASS |
| `npm test` — core · server · bot · web | **177 · 304 · 68 · 9 — 0 xato** |
| `e2e/stack-suites.mts smoke` | **PASS, 0 muammo** |
| Skrinshotlar (`e2e/shots/voice/`) | o‘qish holati (kompyuter, yorug‘; telefon, tungi) va sozlamalar oynasi ko‘rib chiqildi; topilgan va tuzatilgan: sichqoncha tugma ustida turganda o‘qish paytida belgi ko‘k fonda ko‘rinmay qolardi (hover rangi) |

Yurgizilmagan: haqiqiy ovoz bilan qo‘lda sinov (bu muhitda ovoz yo‘q); mobil ilova (hali qilinmagan).

## 44. «Eng katta administrator bilan aloqa» va Global Support Center (2026-12-15)

| Tekshiruv | Natija |
|---|---|
| `server/src/test/support.test.ts` (yangi, 6) — RLS rejimi | **6/6**: rollar va ko‘rinish (yozgan odam va egasi; o‘z direktori — 404), javob/ichki izoh/holatlar (audit `support.note`, `support.reply`, `support.priority`, `support.status`, platforma darajasida), ikkinchi maktab ajratilgan, PNG ilova — ruxsat bor/yo‘q, soxta va `.exe` fayl rad etiladi, «AI tahlil» qoidalar bilan va hech narsa yubormaydi, eshiklar va tekshiruv xabarlari («Murojaat turini tanlang») |
| Forced rejim (`m28_forced`, `TEST_EXPECT_ISOLATION=forced`) — server testlari | **309 o‘tdi + 1 o‘tkazildi (310)**, shu jumladan `support`, `rls-coverage`, `route-security` |
| `e2e/support.mts` (yangi; AI — mahalliy TEST-ONLY bepul provayder o‘rinbosari) | **82/0**: to‘rt rol menyusida bo‘lim; turi yo‘q murojaat rad etiladi; o‘qituvchi rasm bilan yuboradi → #1001 «Yangi»; egasida nishoncha, ro‘yxatda ism/rol/maktab; ochilganda o‘qituvchi sahifasida o‘zi «Ko‘rib chiqilmoqda» va «o‘qildi»; rasm egasida ochiladi; ichki izoh o‘qituvchiga (sahifa ham, API ham) ko‘rinmaydi; «AI tahlil» — bepul AI xulosasi, qoralama faqat o‘qish uchun, ism/login AI’ga ketmaydi, hech narsa yuborilmaydi, «Javob maydoniga qo‘yish» — yubormaydi; javob o‘qituvchiga jonli keladi («Platforma administratori», bitta ovoz tugmasi, «Javob berildi»), egasida «o‘qildi», bildirishnoma, ro‘yxat va menyu nishonchalari tozalanadi; internet yo‘q — «Yuborilmadi» + «Qayta yuborish» → bir marta saqlanadi, egasiga jonli; bir xil `clientId` ikki marta — bitta xabar; «Shoshilinch», «Hal qilindi» (jonli + bildirishnoma), yozilsa qayta ochiladi, «Yopildi» → javob maydoni o‘rniga xabar, API 409; audit; ikkinchi maktab direktori va o‘qituvchining o‘z direktori murojaatni ham, rasmni ham ko‘rmaydi, Support Center API — 403; «Maktab nomidan»; filtr (maktab), qidiruv (#raqam, ism, foydalanuvchi ID); telefon: forma, bitta panel, javob maydoni ekranda, Ziyo tugmasi yopmaydi, yon aylantirish yo‘q (o‘quvchi, ota-ona, egasi); tungi rejim |
| `npm run build` · `typecheck` · `lint` (632 fayl) | PASS · PASS · PASS |
| `npm test` — core · server · bot · web | **177 · 310 · 68 · 9 — 0 xato** |
| `e2e/stack-suites.mts smoke` | **PASS, 0 muammo** |
| `e2e/control-center.mts` · `e2e/voice-reader.mts` | **78/0** · **37/0** |
| Skrinshotlar (`e2e/shots/support/`) | ko‘rib chiqildi; topilgan va tuzatilgan: AI paneli xabarlar maydonini siqib qo‘yardi (endi xabarlarga kamida 150 px, panel yopiladi); telefonda ochiq murojaat sahifa sarlavhasi ostida qolardi (endi sarlavha yashiriladi, javob maydoni ekranda); egasining telefonida javob tugmasi pastki menyu ostida qolardi; egasining yuqori panelidagi qidiruv tugmasi uslubsiz edi (`control.css` faqat Boshqaruv markazi bilan yuklanardi); suzuvchi Ziyo tugmasi «Yuborish»ni yopardi; ichki izoh belgisi alohida qatorga tushardi |

Yurgizilmagan: Telegram’ga yetkazish (bot jarayoni bu e2e’da yo‘q); haqiqiy telefon; `e2e:modules` (o‘zgarmagan modullar).

## 45. GPS aniqligi, arizada barcha davlatlar, GLOBAL MAKTAB auditi (2026-12-15, kech)

| Tekshiruv | Natija |
|---|---|
| `server/src/test/location-accuracy.test.ts` (yangi, 7) | **7/7**: qoidalar (aniqlik darajasi, `judgeFix`, `fixTime`); janubiy yarimsharni ham o‘z ichiga olgan aniq aylanib kelish (telefon → baza → API, 6+ xona); kechikkan va keshdagi nuqta «hozir» deb saqlanmaydi; yomonroq nuqta yaxshisini bosmaydi; IP taxmini (sayt, > 1000 m), mock (409), (0,0) va 24 soatdan eski nuqta rad; GPS holati, maxfiylik (begona ota-ona, o‘qituvchi), pauza |
| `server/src/test/application-country.test.ts` (yangi, 3) | **3/3**: Qozog‘iston — `KZ`, «Qozog‘iston», +7 raqamlar bazada, egasining ro‘yxatida; milliy raqamga tanlangan davlat kodi (Germaniya), ro‘yxatda yo‘q kod va noto‘g‘ri raqam rad (misol bilan); eski forma (davlat matn bilan) — `UZ` |
| `packages/core/src/i18n/country.test.ts` (yangi, 3) | **3/3**: 250 qator, kodlar va nomlar, qidiruv (uz/ru/en, ISO, «+7»), telefon qoidalari («998 90 …», «00 …», milliy «0», Italiya) |
| `bot/src/test/bots.test.ts` (yangilangan) | jonli joylashuv qabul qilinadi; qo‘lda tanlangan statik nuqta, joy (venue) va uzatilgan joylashuv rad etiladi, o‘quvchiga sababi yoziladi |
| `mobile/src/lib/fixes.test.mts` (yangi, `npm run test:mobile-lib`) | **1/1** (fon rejimidagi bir nechta nuqtadan eng yaxshisi) |
| `e2e/location-accuracy.mts` (yangi, `npm run e2e:location`) — bola telefoni (emulyatsiya qilingan GPS), ota-ona kompyuter va telefonda | **43/0**: A nuqta bazada aynan (41.311081, 69.240562, ±12 m), API va sahifada 6 xona, xaritadagi belgi uchi koordinataga mos (plitkalar bilan mustaqil hisob), masshtab 17; B nuqtaga ko‘chish jonli keladi; ±18 km nuqta yuborilmaydi va ogohlantirish chiqadi; server rad etishlari; GPS o‘chirilgani; oxirgi ma’lum joy (15 daqiqa oldingi) «joriy» deb ko‘rsatilmaydi; ota-ona internetsiz — banner; ±2,5 km — belgi o‘rniga hudud, masshtab ≤ 12; begona 404, o‘qituvchi va direktor 403; telefon ko‘rinishi |
| `e2e/apply-country.mts` (yangi, `npm run e2e:country`) — kompyuter va telefon | **27/0**: standart 🇺🇿 O‘zbekiston +998 va viloyatlar ro‘yxati; 250 ta qator, saralash, tanlangan belgisi; qidiruv («germ», «Казах», «qozog», «+44», «jp»), natija yo‘q xabari; ↓ Enter, Esc; Qozog‘iston: +7, hudud matn bilan, misol raqam; ariza qabul qilinadi, bazada `KZ`, «Qozog‘iston», ikkala raqam +7 bilan; telefonda pastki oyna (to‘liq kenglik, animatsiyadan keyin o‘lchandi), yon aylantirish yo‘q, bosib tanlash |
| `npm run build` · `typecheck` · `lint` (644 fayl) · `mobile` `tsc` | PASS · PASS · PASS · PASS |
| `npm test` — core · server · bot · web · ilova yordamchisi (RLS) | **180 · 320 · 68 · 9 · 1 — 0 xato** |
| Forced rejim (`m28_forced`, `TEST_EXPECT_ISOLATION=forced`) — server testlari | **319 o‘tdi + 1 o‘tkazildi (320)** |
| `e2e/stack-suites.mts smoke` · `support` · `control-center` · `voice-reader` | **PASS (108)** · **82/0** · **78/0** · **37/0** |
| Skrinshotlar (`e2e/shots/location-accuracy/`, `e2e/shots/apply-country/`) | ko‘rib chiqildi: davlatlar ro‘yxati (bayroqlar Twemoji shrifti bilan, kod, tanlangan belgisi), telefondagi pastki oyna; xarita fonining plitkalari bu muhitda yopiq (OpenStreetMap — 403), shuning uchun fon kulrang — belgi joyi plitkalar hisobi bilan tekshirildi |

Yurgizilmagan: haqiqiy telefon (GPS — KI-80), haqiqiy Telegram, `e2e:modules`, `e2e:premium`, `e2e:mobile`
(o‘zgarmagan modullar).

## 46. Premium, to‘lovlar va AI provayderlari faqat platforma egasida; karta xatosi; pulni qaytarish (2026-12-16)

| Tekshiruv | Natija |
|---|---|
| `server/src/test/payments.test.ts` (yangilangan, 14) | **14/14**: tasdiqlovchi — faqat egasi, faqat egasining chatida; o‘chirilgan egasi tasdiqlay olmaydi; karta faqat `/api/platform` orqali, niqoblangan; direktor rad (403), eski yo‘l 404; chek haqida xabar egasiga, direktorga emas; **yangi:** pulni qaytarish — faqat egasi (direktor va to‘lovchi 403), sabab majburiy (400), Premium darhol to‘xtaydi, to‘lov `refunded`, obuna bekor, to‘lovchida va egasining ro‘yxatida «Pul qaytarilgan», sayt xabari va Premium boti xabari, tarixda `REFUNDED` (oldingi/keyingi tugash), audit egasi nomidan, ikkinchi marta `already_refunded`, tasdiqlanmagan buyurtma `not_approved` |
| `multi-school.test.ts` (5) | **5/5**: hech bir direktor (28-maktabniki ham) platformaning AI/to‘lov/Premium yo‘llariga kira olmaydi; **egasi saqlagan karta ikkinchi maktab o‘quvchisining bot buyurtmasida aynan chiqadi**; egasining ro‘yxatida maktab nomi |
| `modules.test.ts` (10) · `ai-admin.test.ts` (16) · `ai-policy.test.ts` (5) · `exam-notices-premium-web.test.ts` (4) · `route-security.test.ts` | **10/10 · 16/16 · 5/5 · 4/4 · o‘tdi**: karta va tasdiqlash egasida, chek egasining yo‘li orqali (direktor `/api/files` — 404); AI kalitlari, tartib va tekshiruv — egasida, direktor va o‘qituvchi 403; limit xabari egasiga (`/app/ai-providers`); Premium boshqaruvi — egasida, direktor/o‘qituvchi/o‘quvchi 403 |
| `bot/src/test/premium-bot.test.ts` (3) | **3/3**: chek egasiga keladi, egasi o‘z chatida tasdiqlaydi/rad etadi; direktorga chek kelmaydi, uning tugmalariga «Ruxsat yo‘q»; xodimga «Premium … bepul — sotib olishingiz shart emas» |
| `npm test` (RLS) va forced rejim — pulni qaytarishdan **oldin** | core **180**, server **320**, bot **68**, web **9**, ilova yordamchisi **1** — 0 xato · forced: **319 + 1 o‘tkazildi (320)** |
| `npm test` (RLS) va forced rejim — pulni qaytarish **bilan** (yakuniy) | core **180**, server **321**, bot **68**, web **9**, ilova yordamchisi **1** — 0 xato · forced: **320 + 1 o‘tkazildi (321)** |
| `npm run build` · `typecheck` · `lint` (644 fayl) · `mobile` `tsc` | PASS · PASS · PASS · PASS |
| `e2e:premium` | **146/0**: direktor menyusida to‘lov sahifalari yo‘q, «AI qoidalari» bor, `/api/platform/payment-settings` — 403; karta, navbat, tasdiqlash va rad etish — egasining sahifasida (maktab nomi bilan); tariflar, to‘lovlar, obunalar, botlar, Premium boshqaruvi (kompyuter va telefon) — egasida; **pulni qaytarish brauzerda**: sabab va belgisiz tugma o‘chiq, «Qaytarildi deb belgilandi», qatorda «Pul qaytarilgan», Premium botiga xabar, ota-onada Premium o‘chdi va tarixda «Pul qaytarilgan», ota-ona va direktor API’si 403; olib tashlangan yo‘llar 404 |
| `e2e:ai` | **22/22**: AI provayderlari sahifasi egasida (kompyuter va telefon), direktor `/api/platform/ai` — 403, eski yo‘l — 404; tartib va «Hammasini tekshirish» egasida; chat va bosh sahifa jadvali direktorda. Birinchi yurgizishda 21/22: test kutgan «Gemini → ChatGPT» tartibi eskirgan — bu to‘plam oxirgi marta yurgizilgandan keyin qo‘shilgan qoida bo‘yicha Gemini «server band» xatosida avval o‘zining zaxira bepul modelini bir marta so‘raydi; kutilgan tartib «Gemini → Gemini (zaxira) → ChatGPT» deb yangilandi |
| `e2e:all-bots` | **16/0**: karta egasi tomonidan (direktor 403), egasi botda tasdiqlaydi. Birinchi yurgizishda 12/4: kartochkadagi «Maktab: 28-Global maktab» kutilishi 0042-migratsiyadan beri eskirgan (maktabning o‘z nomi «28-Maktab», «28-Global maktab» — platforma nomi); qolgan 3 tasi shundan kelib chiqqan |
| `e2e:location` | **43/0** (Premium egasi tomonidan beriladi) |
| `e2e:stack-suites` smoke · mobile · live · modules | **PASS (108)** · **223/0** · **99/0** · **232/0**. Birinchi yurgizishda: live 98/1 — 28-bosqichdan beri ota-ona panelida «Telefon olgan vaqt» (eski matn «Oxirgi yangilanish» kutilgan edi; tuzatildi); modules — tariflarni tahrirlash qadami hali direktor sahifasida edi (egasiga ko‘chirildi; direktorga 403 tekshiruvi qo‘shildi); keyingi yurgizishda bir marta «Hozir onlayn» raqami 8 soniya ichida 4 ga yetmadi (API o‘sha paytda 4 ni ko‘rsatdi — vaqt bilan bog‘liq), qayta yurgizishda **232/0** |
| Skrinshotlar (`e2e/shots/premium/`) | ko‘rib chiqildi: pulni qaytarish oynasi — ogohlantirish, sabab, «kartaga qaytarildi» belgisi, tugmalar |

Yurgizilmagan: haqiqiy Telegram va haqiqiy saytdagi to‘lov (soxta to‘lov qilinmaydi), haqiqiy telefon.


## 47. Telegram darajasidagi chat: o‘quvchilar, guruhlar, sinf chatlari, media, «Maxfiy chat», moderatsiya; AI sahifasi dizayni (2026-12-16, kech)

| Tekshiruv | Natija |
|---|---|
| `server/src/test/chat-v2.test.ts` (yangi, 10) | **10/10**: o‘quvchi kontaktlari (sinfdosh birinchi; boshqa sinf o‘qituvchisi va begona ota-ona yo‘q, ikki tomonga ham 403), egasi chatga kira olmaydi, eski ro‘yxat (`all=1` siz) faqat shaxsiy; **ota-ona farzandining xodim bilan yozishmasini faqat o‘qiydi** (ro‘yxatda «Vali ↔ Anvar», yozish va reaksiya 403, o‘qish iz qoldirmaydi), boshqa ota-ona 404, o‘quvchi ↔ o‘quvchi suhbati ota-onaga ko‘rinmaydi, o‘quvchili suhbat yashirilmaydi; **guruh**: xodim + bitta o‘quvchi — 400 `use_direct_chat`, ruxsatsiz a’zo 403, tizim xabari, admin qilish, nomini o‘zgartirish, chiqib ketgach ikki kishi qolsa yozish to‘xtaydi, qayta uch kishi — yoziladi; **sinf chati**: o‘quvchi va o‘qituvchida bitta, boshqa sinf 404, sinfi o‘zgargan o‘quvchi darhol kiradi/chiqadi, a’zo qo‘shib va yashirib bo‘lmaydi; **xabarlar**: yuborildi → yetkazildi → o‘qildi, reaksiya (to‘plamdan tashqari 400, qayta bosish olib tashlaydi), tahrir (faqat o‘ziniki, tarix saqlanadi), qadash, qidiruv (begonaga bo‘sh), uzatish (muallif nomi), «men uchun» va «hamma uchun» o‘chirish, arxiv/qadash va yangi xabar arxivdan qaytaradi; **bloklash** ikki tomonga, kontakt va guruhdan chiqadi, blokdan chiqarish; **profil**: @username (yagona, 409; noto‘g‘ri 400), qidiruv `@vali`, karta, rasm (GIF rad), eski rasm o‘chadi; **media**: PNG, GIF, webm ovoz, **mp4 video**, dumaloq video; skript «rasm» va «ovoz» bo‘lmagan fayl 400 `file_type`, 90 s dan uzun dumaloq video va ovozga izoh 400; fayl — faqat ishtirokchilarga (ma’muriyatga ham 404), video uzatilsa fayl bir xil; «hamma uchun» o‘chirilgan xabar fayli yopiladi; **maxfiy chat**: Telegram’siz 409, ro‘yxat va qidiruvdan yo‘qoladi, suhbat 423 `chat_locked`, bildirishnoma va o‘qilmaganlar yo‘q, o‘quvchiga `available: false` va 403, kod hisob botiga, bazada 64 belgili xesh, noto‘g‘ri kod, to‘g‘risi ochadi, ikkinchi marta `code_expired`, «Yopish», 5 noto‘g‘ri urinishdan keyin `too_many_attempts`, audit; **moderatsiya**: ma’muriyat va egasining qo‘ng‘irog‘i, faqat shikoyat qilingan xabar, o‘qituvchi/o‘quvchi/direktorga boshqa sahifa 403, «ban 3 kun» — xabar o‘chdi, yozish 403, sharh matni sharhlovchida qoldi; egasi barcha maktabni maktab nomi bilan ko‘radi va rad etadi; audit 2; shikoyat qilingan rasm — sharhlovchi faqat shu faylni ochadi (alohida yo‘l, audit), suhbat va `/api/files` 404 |
| `chat.test.ts` (yangilangan, 5) · `rls-coverage.test.ts` (6 yangi jadval) · `route-security.test.ts` | **5/5 · o‘tdi · o‘tdi**: ota-ona kontaktlarida o‘z farzandi; o‘quvchining chat API’si endi 200; eski API shakllari va xatti-harakati o‘zgarmagan; yangi jadvallar RLS + FORCE + platforma siyosati; har rol o‘z hududida (`/api/admin/chat` — faqat direktor, `/api/platform/chat` — faqat egasi, `/api/chat` — egasiga yopiq) |
| `npm test` (RLS) | core **180**, server **331**, bot **68**, web **9**, ilova yordamchisi **1** — 0 xato |
| `npm test -w server` (forced, shared hosting rejimi) | **330 + 1 o‘tkazildi (331)** — 0 xato |
| `npm run build` · `typecheck` · `lint` (653 fayl) | PASS · PASS · PASS |
| `e2e:chat` (qayta yozildi) | **79/0**: ota-ona telefonda o‘qituvchiga yozadi (fan nomi, o‘z farzandi taklif qilinadi; begona ota-ona va boshqa bola yo‘q); o‘qituvchida nishon «1», sarlavhada «Aliyev Vali (7-A)», Enter bilan javob, nishon yo‘qoladi; ota-onada javob jonli va ko‘k belgi; «Hamma uchun o‘chirish» ikkala tomonda; shikoyat → direktor menyusida «Chat shikoyatlari», faqat o‘sha xabar; egasining «Chat moderatsiyasi» (maktab nomi bilan) — rad etish; o‘quvchi: sinf chati, lupa yo‘q, sinfdosh «Sinfdosh (7-A)», matn va rasm, sinfdosh o‘qiydi va rasmni ko‘radi; o‘qituvchi o‘quvchiga yozadi — ogohlantirish; ota-ona «Hammasi»da «faqat ko‘rish» bilan o‘qiydi, yozish maydoni yo‘q; boshqa ota-ona 404; guruh yaratiladi va sinfdoshning ro‘yxatida jonli chiqadi; ota-onada lupa → Telegram ulanmagani aytiladi; telefon (bitta panel, orqaga tugmasi), kompyuter (ikki panel), **894×495 oyna** — yozish maydoni pastki menyu ustida; hech narsa ekrandan chiqmaydi |
| `e2e:ai` | **23/23** (yangi qadam: **894×495 oyna** — savol maydoni pastki menyu ustida, tarix paneli yopiq holda butunlay yashirin, ochilganda butun va to‘liq balandlikda). Birinchi yurgizishda 22/23: panel hali 10 px chiqib turardi va 303 px balandlikda edi — sahifaning kirish animatsiyasi davomida `transform` uni o‘ziga bog‘lardi; animatsiya faqat shaffoflikka o‘tkazildi, keyin 23/23 |
| `e2e:stack-suites` smoke · mobile · live · modules | **PASS (108)** · **223/0** · **99/0** · **232/0**. Modules birinchi yurgizishda 231/1 — «Hozir onlayn» raqami 8 soniyada yangilanmadi (API 4 ni ko‘rsatdi; 29-bosqichdagi vaqt bilan bog‘liq holat), qayta yurgizishda 232/0 |
| Topilgan va tuzatilgan xatolar (saytga chiqishdan oldin) | 1) video xabar turi 0049 tekshiruvida yo‘q edi — video yuborish 500 berardi → `0050_chat_video`, testda mp4; 2) media xabarlarda jonli yangilanish va Telegram ogohlantirishi tranzaksiya tugamasdan ketardi → endi commit’dan keyin; 3) «Hammasi» papkasida ota-onaning faqat ko‘rish suhbatlari ko‘rinmasdi; 4) sinfi o‘zgargan o‘quvchi eski sinf chatida qolardi; 5) ota-ona ↔ o‘qituvchi sarlavhasida farzand nomi va guruh tavsifi ko‘rinmasdi; 6) shikoyat qilingan faylni sharhlovchi ocha olmasdi |
| Skrinshotlar (`e2e/shots/chat/`, `e2e/shots/ai/`) | ko‘rib chiqildi: kompyuter (qorong‘i), telefon (o‘quvchi, qorong‘i), ota-onaning faqat ko‘rish oynasi (yorug‘), 894×495 chat va AI sahifasi; ro‘yxatdagi belgilar matn bilan bir qatorda |

| **Saytda (v30, 2026-12-16 14:22)** | `m28-deploy30.log`: MIGRATIONS 49 → 51, yig‘ish 0/0/0/0, SITE 200, NEW_SCHEMA t, CHAT_FORCED 6 × true/true, eski suhbatlar saqlangan (4 ta, 10 xabar), chat yo‘llari sessiyasiz 401, INDEX = DIST; egasining sessiyasida «Chat moderatsiyasi» ochiladi (200), egasiga maktab chati 403; AI sahifasi tuzatishi saytdagi CSS’da bor |

Yurgizilmagan: haqiqiy Telegram (kod yetkazilishi — navbatga yozilishi tekshirildi), haqiqiy telefon kamerasi va mikrofoni (dumaloq video va ovoz yozish — brauzer API; fayl yuborish yo‘li testda), iPhone’da webm ovoz (KI-93), mobil ilovaning yangi chat ekranlari (KI-92).
