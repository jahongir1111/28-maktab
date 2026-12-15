# GLOBAL MAKTAB (hozirgi nomi «28-Global Maktab») — to‘liq audit

Sana: **2026-yil 15-dekabr**. Asos: «GLOBAL MAKTAB — Master Architecture, Development, AI, Mobile & Production Prompt»
(30 bo‘lim; 2-bo‘lim va 30-bo‘lim — «avval to‘liq audit»). Usul: kod o‘qildi, raqamlar **shu muhitda buyruqlar bilan
o‘lchandi** (qaysi buyruq — 15-bo‘lim). Taxmin qilingan son yo‘q; tekshirib bo‘lmagani alohida yozilgan.

Bog‘liq hujjatlar: arxitektura — `ARCHITECTURE.md`; bosqichlar rejasi — `IMPLEMENTATION_PLAN.md`; ma’lum muammolar —
`KNOWN_ISSUES.md`; ish jurnali — `PROGRESS.md`; test dalillari — `TEST_REPORT.md`, `FEATURE_STATUS.md`. Oldingi auditlar
(2026-11-04 va 2026-11-11) — git tarixida; 2026-11-26 dagi penetratsion sinov natijalari — shu faylning A ilovasida.

**Holat belgilari (master prompt §29):**

| Belgi | Ma’nosi |
|---|---|
| NOT STARTED | kod yo‘q |
| IN PROGRESS | ish boshlangan, tugamagan |
| IMPLEMENTED | kod yozilgan |
| TESTED | avtomatik testlar (unit / API / brauzer E2E) shu muhitda o‘tgan |
| VERIFIED | haqiqiy integratsiya va **haqiqiy qurilmada** dalil bilan tekshirilgan |
| BLOCKED | tashqi narsa kerak (akkaunt, kalit, qurilma, to‘lov yoki egasining qarori) |

Bu muhitda haqiqiy telefon, haqiqiy Telegram (`api.telegram.org` yopiq) va haqiqiy AI kalitlari yo‘q — shuning uchun
ko‘p modul eng ko‘pi bilan **TESTED**. Saytning o‘zi internetda ishlaydi (https://28-globalmaktab.uz, Eskiz cPanel) va
oldingi joylashlarda brauzer orqali tekshirilgan, lekin har bir modul u yerda alohida dalillanmagan.

---

## 1. Repositoryning umumiy holati

### 1.1. Hajm (o‘lchangan: `find` + qatorlar soni, `node_modules`/`dist` siz)

| Qism | Texnologiya | Manba fayllari | Qatorlar | Test fayllari | Test qatorlari |
|---|---|---|---|---|---|
| `packages/core/src` | TypeScript, Drizzle ORM | 148 | 36 748 | 14 | 2 684 |
| `server/src` | Fastify 5 | 42 | 6 303 | 52 | 12 051 |
| `bot/src` | grammY | 29 | 6 867 | 12 | 4 033 |
| `web/src` | React 19 (JSX), Vite | 143 (104 JSX, 22 JS, 17 CSS) | 46 338 | 1 | 109 |
| `mobile/src` | Expo SDK 57, React Native 0.86.3 | 102 (74 TSX, 28 TS) | 14 917 | 1 | 24 |
| `packages/tokens` | dizayn tokenlari | 5 | 552 | — | — |
| `e2e` | Playwright, tsx | 33 to‘plam | 13 820 | — | — |
| `scripts` | Node.js | 17 | 5 008 | — | — |

Migratsiyalar: **48** (`packages/core/drizzle/0000_init.sql` … `0047_application_country.sql`), hammasi qo‘shuvchi.

### 1.2. Git

- Ish nusxasi: `claude/ilova-22` (shu klonda 19 commit, birinchisi 2026-10-20). Masofaviy branchlar: `main`,
  `claude/ilova-22`, `claude/ilova-build`, `claude/homeroom-online`, `claude/iphone-safari`, `claude/live-video`,
  `claude/server-address`, `claude/student-accounts`, `claude/vps-deploy`, `ilova-apk` (yig‘ilgan APK’lar),
  `sayt-yangilanish` (hostingga yuklanadigan ZIP’lar).
- CI (GitHub Actions): `ilova-build.yml` (Android APK/AAB; iOS — qo‘lda, EAS kaliti bo‘lsa), `iphone-safari.yml`
  (WebKit E2E), `jonli-efir.yml` (LiveKit bilan haqiqiy video E2E, Linux + Windows), `server-docker.yml`.

### 1.3. Build va tekshiruvlar (shu bosqichda ishga tushirilgan)

| Tekshiruv | Natija |
|---|---|
| `npm run build` (tokens, core, server, bot, web) | PASS |
| `npm run typecheck` · `mobile/` `tsc --noEmit` | PASS · PASS |
| `npm run lint` (Biome, 644 fayl) | PASS (birinchi yurishda yangi generatsiya qilingan `countries.ts` formatlanmagan edi — tuzatildi, generator endi o‘zi formatlaydi) |
| `npm test` — RLS rejimi: core · server · bot · web · ilova yordamchisi | **180 · 320 · 68 · 9 · 1 = 578 — 0 xato** |
| Server testlari — `forced` rejim (umumiy hosting sharoiti) | **319 o‘tdi + 1 o‘tkazildi (320)** |
| E2E: `smoke` · `location-accuracy` · `apply-country` · `support` · `control-center` · `voice-reader` | **PASS (108)** · **43/0** · **27/0** · **82/0** · **78/0** · **37/0** |

Yurgizilmagan (bu bosqichda o‘zgarmagan modullar): `e2e:modules`, `e2e:premium`, `e2e:mobile`, `e2e:live-media` va
boshqalar — oxirgi natijalari `TEST_REPORT.md` da.

### 1.4. Bog‘liqliklar xavfsizligi (`npm audit --omit=dev`, 2026-12-15)

| Qayer | Natija | Izoh |
|---|---|---|
| Ildiz (server, bot, sayt) | 3: **2 high**, 1 low | `react-router` 8.4.0 (high ×2: SSR hujjat render qilishda DoS va turbo-stream deserializer) — sayt SSR va framework data rejimini ishlatmaydi, xavf past; tuzatish 8.5.1 (minor). `tar` 7.5.22 (high, ko‘p advisory — arxivni ochish) — faqat serverning **o‘z** zaxira arxivlari (`services/backup.ts` yaratadi, `scripts/backup.ts` qo‘lda tiklashda ochadi); tuzatish — tar 8 (major, KI-63 ga ko‘ra API boshqa). `minimatch` (low) |
| `mobile/` | 20: **1 critical**, 7 high, 12 moderate | asosan Expo CLI vositalari (`@expo/cli`, `cross-spawn`, `node-forge`) — ishlab chiquvchi kompyuterida; ilovaga tushadigani `expo-router` → `query-string`/`decode-uri-component` (noto‘g‘ri deep link bilan DoS). Expo SDK yangilanishi bilan (KI-03, KI-42) |

`npm audit fix --force` ishlatilmaydi (loyiha qoidasi).

### 1.5. Production holati

- Saytda **v26** ishlaydi. **v27** (Support Center, KI-77/KI-78 tuzatishlari) serverga yuklangan, ishga tushirilmagan.
  Shu bosqichdagi GPS va davlatlar ishi (v28) — hali yuklanmagan.
- Hosting: Eskiz cPanel (umumiy hosting, CloudLinux, Passenger). **Hosting muddati 01.01.2027 da tugaydi**
  (host9906) — uzaytirilmasa sayt, ilova va botlar to‘xtaydi (KI-83).
- Android: APK 65/66 (GitHub Actions); imzo — hammaga ma’lum sinov kaliti (KI-54). iOS ilova — yo‘q (sayt orqali).

---

## 2. Mavjud arxitektura (qisqacha)

Bitta backend (`server/`, Fastify 5) va bitta PostgreSQL; sayt (`web/`) va mobil ilova (`mobile/`) shu API’ga REST + SSE
orqali ulanadi; Telegram botlar (`bot/`) `packages/core` servislarini to‘g‘ridan-to‘g‘ri chaqiradi (ruxsat qoidalari bir
xil kod). Ko‘p maktabli: 72 jadvalda `school_id`, 75 jadvalda **FORCE ROW LEVEL SECURITY**, 146 siyosat. Jonli
yangilanishlar — PostgreSQL `LISTEN/NOTIFY` + SSE (Redis va WebSocket yo‘q). Fon ishlari — API jarayonining ichida.
Batafsil: `ARCHITECTURE.md`.

---

## 3. Modullar — har biri bo‘yicha 14 band

Murakkablik shkalasi (bitta dasturchi + Claude, testlari bilan, taxminiy): **S** ≤ 1 kun · **M** 2–4 kun ·
**L** 1–2 hafta · **XL** 2 haftadan ko‘p. Bajarish tartibi — `IMPLEMENTATION_PLAN.md` dagi bosqich raqami.

### M1. Brend: «GLOBAL MAKTAB» va «GLOBAL MAKTAB AI» (§1)

1. **Hozirgi holat:** IN PROGRESS — nom «28-Global Maktab»; «GLOBAL MAKTAB» va «GLOBAL MAKTAB AI» — NOT STARTED.
2. **Mavjud kod:** `packages/core/src/services/branding.ts` (`PLATFORM_NAME = '28-Global Maktab'`), `platform_branding`
   jadvali (nom, logotip), egasining sahifasi `/app/platform-brand`. Kodda qattiq yozilgan: «28-Global» — ~178 joyda
   (sayt 43, ilova 37, bot 31, core 39, server 28), «Ziyo» — ~197 joyda (sayt 63, ilova 17, bot 22, core 83, server 12);
   ilova `app.config.ts`: nom «28-Global maktab», paket `uz.maktab28.app`; domen `28-globalmaktab.uz`.
3. **Ishlaydi:** platforma nomi va logotipini SUPER_ADMIN o‘zgartiradi — sayt va ilova ichida serverdan keladi.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** bot matnlari, PDF hujjatlar, SMS/Telegram andozalari, ilova nomi va belgisi, AI nomi («Ziyo»).
6. **Database:** shart emas (nom — `platform_branding` orqali). Tarjimalar kaliti o‘zbekcha matnning o‘zi
   (`translations.key`) — matn o‘zgarsa, o‘sha kalitlar uchun ko‘chirish skripti kerak.
7. **Backend:** `PLATFORM_NAME`, AI shaxsi (`ai/prompt.ts`), PDF sarlavhalari, bildirishnoma andozalari.
8. **Frontend:** qattiq yozilgan nomlar → bitta manba (branding); «Ziyo» → «GLOBAL MAKTAB AI».
9. **Mobile:** ilova nomi, splash, belgi — yangi APK. Paket nomi (`uz.maktab28.app`) **o‘zgarmasligi kerak** —
   o‘zgarsa bu boshqa ilova bo‘ladi va o‘rnatilganlar yangilanmaydi.
10. **Testlar:** «Ziyo»/«28-Global» ni tekshiradigan unit va E2E tekshiruvlar yangilanadi; foydalanuvchiga ko‘rinadigan
    matnda eski nom qolmaganini tekshiruvchi test.
11. **Xavflar:** tarjima kalitlari yo‘qolishi; Telegram bot nomi/username’ini kod o‘zgartira olmaydi (BotFather — egasi);
    Google Play ro‘yxati.
12. **Tartib:** 1-bosqich (arzon, ko‘rinadigan).
13. **Murakkablik:** M.
14. **Bog‘liqliklar:** egasining qarori — aniq yozilishi («GLOBAL MAKTAB» / «Global Maktab»), logotip va ilova belgisi,
    domen qoladimi.

### M2. Autentifikatsiya, rollar, RBAC, tenant isolation (§4, §25)

1. **Hozirgi holat:** TESTED; production’da ishlatilmoqda.
2. **Mavjud kod:** `server/src/routes/auth.ts` (12 yo‘l), sessiyalar (sayt — httpOnly cookie, ilova — bearer), scrypt,
   CSRF (sarlavha + Origin), TOTP 2FA (`services/two-factor.ts`, tiklash kodlari, ADMIN qayta o‘rnatadi), rollar
   `admin, teacher, student, parent, super_admin`; `requireRole` — 277 joyda; obyekt darajasi — `services/access.ts`;
   RLS: 75 jadval FORCE, 146 siyosat, rejimlar `rls` va `forced` (umumiy hosting).
3. **Ishlaydi:** kirish, 2FA (ilovada ham), parolni administrator tiklaydi; direktor = maktabning birinchi ADMIN’i;
   maktablar bazada bir-birini ko‘rmaydi.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** parolni o‘zi tiklash (KI-06); SUPER_ADMIN uchun **majburiy** MFA (hozir ixtiyoriy, Doctor
   ogohlantiradi — KI-69); maktab ichida nozik vakolatlar (o‘qituvchiga qo‘shimcha sinf/fan — M3); sessiyalar ro‘yxati va
   bekor qilish (M16); `audit_logs.result` (KI-11).
6. **Database:** `teacher_class_grants` (M3); `sessions` ga `last_seen_at`, qurilma maydonlari (M16).
7. **Backend:** markaziy `can(actor, action, resource)` qatlami; SUPER_ADMIN’ga MFA majburiyligi; o‘zi tiklash
   (Telegram/SMS kodi — `telegram_identities`, `phone_verifications` bor).
8. **Frontend:** majburiy 2FA oqimi, «Mening sessiyalarim».
9. **Mobile:** xuddi shu oqimlar; eski APK’lar (65/66) bilan moslik saqlanadi.
10. **Testlar:** bor — `route-security.test.ts` (har bir ro‘yxatdan o‘tgan yo‘l; 31 ta ataylab ochiq),
    `rls-coverage.test.ts`, `forced-isolation.test.ts`, `multi-school*.test.ts`, `pentest.test.ts`. Qo‘shiladi —
    vakolatlar matritsasi.
11. **Xavflar:** auth o‘zgarishi hammaga ta’sir qiladi (qulflanib qolish); MFA’ni majburlashda zaxira yo‘l kerak.
12. **Tartib:** 1-bosqich.
13. **Murakkablik:** M.
14. **Bog‘liqliklar:** yo‘q.

### M3. Smart Teacher System — o‘z maktabidagi istalgan sinfga kirish (§5, §19)

1. **Hozirgi holat:** **NOT STARTED** (talab qilingan ko‘rinishda); poydevori IMPLEMENTED.
2. **Mavjud kod:** o‘qituvchi sahifalari `web/src/pages/teacher/` (Dashboard, Journal, Homework, Review, Schedule,
   Reports, ZoneExits); menyuda 17 band — «Sinflar» yo‘q; `access.ts → teacherTeachesClass` — o‘quvchini faqat
   **dars biriktirilgan** sinfda ko‘radi; `services/homeroom.ts` (sinf rahbari); `routes/teacher.ts` (15 yo‘l).
3. **Ishlaydi:** o‘z biriktiruvlari bo‘yicha jurnal, davomat, baho (audit bilan), vazifa, test, dars; sinf rahbari
   o‘z sinfini ko‘radi; direktor fan va sinflarni biriktiradi.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** «Sinflar» sahifasi (maktabdagi barcha sinflar kartochkalarda), sinf sahifasi (talabdagi 15 bo‘lim),
   biriktirilmagan sinfni **faqat ko‘rish**, qidiruv va filtrlar (nom, parallel, o‘quvchi, fan, sinf rahbari), direktor
   beradigan qo‘shimcha vakolat, breadcrumb va o‘tish animatsiyasi.
6. **Database:** yangi `teacher_class_grants` (school_id, teacher_id, class_id, subject_id?, huquqlar: ko‘rish /
   davomat / baho / vazifa / test / tahrir, kim berdi, qachon) + RLS + indekslar. Mavjud jadvallar o‘zgarmaydi.
7. **Backend:** `GET /api/teacher/classes` (maktabdagi sinflar), `GET /api/teacher/classes/:id` (sinf sahifasi
   ma’lumoti), yozish yo‘llarida grant tekshiruvi; ko‘rishlar auditi.
8. **Frontend:** «Sinflar» (kartochkalar, qidiruv, filtrlar), sinf sahifasi (tablar), breadcrumb, telefon/planshet/kompyuter.
9. **Mobile:** sinflar ro‘yxati va sinf ekrani.
10. **Testlar:** vakolat matritsasi (biriktirilgan / biriktirilmagan / boshqa maktab / grant), E2E (telefon va kompyuter).
11. **Xavflar:** voyaga yetmaganlar ma’lumoti ko‘proq xodimga ochiladi — biriktirilmagan sinfda **nima ko‘rinishi**
    egasining qarori (tavsiya: ro‘yxat, jadval, umumiy statistika; shaxsiy profil va alohida baholar — faqat grant bilan).
12. **Tartib:** 2-bosqich (M2 dagi vakolat qatlamidan keyin).
13. **Murakkablik:** L.
14. **Bog‘liqliklar:** M2; egasining qarori (ko‘rinish doirasi).

### M4. Rol kabinetlari: o‘quvchi, ota-ona, direktor (§17, §18, §20)

1. **Hozirgi holat:** TESTED (asosiy qismlari); bo‘shliqlar bor.
2. **Mavjud kod:** menyular (o‘lchangan): ADMIN 26 band, o‘quvchi 15, ota-ona 9 (farzand ma’lumoti bosh sahifada);
   `web/src/pages/{admin,student,parent}`, ilovada 46 ekran fayli.
3. **Ishlaydi:** o‘quvchi — jadval, vazifa, baho, test, davomat, darslar, jonli efir, kutubxona, mavzular, sertifikat,
   e’lon, Premium, murojaat, AI; ota-ona — farzand(lar) profili, davomat, baho, vazifa, jadval, e’lon, majlislar, chat
   (farzandiga dars beradigan o‘qituvchi bilan), joylashuv, murojaat; direktor — foydalanuvchilar, import, sinflar,
   fanlar, jadval, testlar, darslar, efir, e’lonlar, to‘lovlar, maktab nomi/logotipi/rangi/tillari, audit, monitoring.
4. **Ishlamaydi:** — (E2E’da vaqtga bog‘liq bitta beqaror tekshiruv — KI-72).
5. **Yetishmaydi:** o‘quvchi — chat, sinf guruhlari, SOS (M15); ota-ona — joylashuv tarixi (M14), push (M19);
   direktor — chat guruhlarini boshqarish (M11), o‘qituvchi vakolatlari (M3).
6. **Database:** tegishli modullarda.
7. **Backend:** tegishli modullarda.
8. **Frontend:** ota-ona menyusiga «Davomat», «Baholar» alohida bandlar (hozir bosh sahifada).
9. **Mobile:** fayl yuklash yo‘q (M6).
10. **Testlar:** bor — `e2e:modules`, `e2e:mobile`, `e2e:premium`, `api.test.ts` va boshqalar.
11. **Xavflar:** —
12. **Tartib:** 2-bosqich.
13. **Murakkablik:** M (M3, M11, M15 dan tashqari).
14. **Bog‘liqliklar:** M3, M11, M14, M15, M19.

### M5. Web platforma va dizayn tizimi (§7)

1. **Hozirgi holat:** TESTED.
2. **Mavjud kod:** React 19 + Vite 8 + TanStack Query; ochiq sahifalar (bosh, about, features, pricing, faq, contact,
   privacy, terms, apply, ariza kuzatuvi, sertifikat tekshiruvi), `/app/*` — rol kabinetlari; tungi/kunduzgi rejim;
   `glass-card` uslublari; 47 JS bo‘lak, `web/dist/assets` 2,9 MB.
3. **Ishlaydi:** 320–1920 px E2E skrinshotlari, loading/empty/error holatlari, PWA.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** prompt §7 dagi «Premium Liquid Glass» to‘liq dizayn tizimi; AI chatda formulalar (KaTeX yo‘q),
   «davom ettirish» tugmasi; to‘liq WCAG auditi.
6. **Database:** —
7. **Backend:** —
8. **Frontend:** asosiy bo‘lak `AppShell` **617 KB** (siqilmagan) — rol bo‘yicha bo‘lish kerak (telefon internetida
   sekin ochilish); `three` 569 KB va `livekit` 540 KB — kechiktirib yuklanadi.
9. **Mobile:** —
10. **Testlar:** `e2e:premium`, `e2e:crawl`, `e2e:mobile`, `iphone-safari.yml` (WebKit).
11. **Xavflar:** katta qayta dizayn ishlayotgan sahifalarni buzishi mumkin — bosqichma-bosqich, E2E skrinshotlar bilan.
12. **Tartib:** 2-bosqich (dizayn tizimi), keyin modulma-modul.
13. **Murakkablik:** L.
14. **Bog‘liqliklar:** M1 (brend).

### M6. Android ilova (§6)

1. **Hozirgi holat:** IMPLEMENTED; TESTED (web eksport E2E + CI’da APK yig‘ish); haqiqiy telefonda men tekshira olmadim.
2. **Mavjud kod:** `mobile/` — Expo SDK 57, React Native 0.86.3, expo-router, 46 ekran fayli. Native ilova (WebView
   faqat jonli xona va YouTube pleerida). Modullar: location + task-manager (fon joylashuvi), battery, secure-store,
   video, network, intent-launcher (o‘z-o‘zini yangilash), document-picker. Google Play varianti (fon joylashuvi va
   o‘z-o‘zini yangilashsiz — KI-73).
3. **Ishlaydi:** kirish (2FA bilan), rol ekranlari, testlar (oflayn javoblar bilan), darslar, video, kutubxona, jonli
   efir, chat, joylashuv ulashish (fon rejimi bilan), AI yordamchi, til tanlash, Telegram bog‘lash.
4. **Ishlamaydi:** **fayl yuklash** — `mobile/src/lib/upload.ts` yozilgan, lekin hech qayerda chaqirilmaydi (o‘lik kod;
   uy vazifasiga fayl, sertifikat, chek ilovadan yuborilmaydi — KI-16).
5. **Yetishmaydi:** push-bildirishnomalar, biometrik kirish, kamera modulining o‘zi (faqat jonli xonada WebView orqali),
   ovozli o‘qish, «Sinflar» (M3), SOS (M15), Glass UI (Material 3 bilan), deep link’lar to‘liq.
6. **Database:** push tokenlari jadvali (`push_devices`) — M19.
7. **Backend:** push yuborish xizmati (M19).
8. **Frontend:** —
9. **Mobile:** yuqoridagi bo‘shliqlar; imzo kaliti (KI-54); Expo SDK 58 ga o‘tish (KI-42, advisory’lar).
10. **Testlar:** `e2e:mobile` (web eksport), `fixes.test.mts`, `tsc`; haqiqiy qurilma sinovi — qo‘lda (yo‘riqnoma bor).
11. **Xavflar:** sinov kaliti bilan imzolangan APK (soxta yangilanish xavfi, KI-54); fon joylashuvi uchun Google Play
    deklaratsiyasi.
12. **Tartib:** 3-bosqich (fayl yuklash va imzo — 1-bosqichda).
13. **Murakkablik:** L (push, biometrik, upload, Glass UI).
14. **Bog‘liqliklar:** egasining imzo kaliti (GitHub secret’lari), Firebase/Expo push hisobi (M19).

### M7. iOS ilova (§6)

1. **Hozirgi holat:** **BLOCKED** — iOS yig‘masi yo‘q. Kod umumiy (Expo), `bundleIdentifier: uz.maktab28.app`,
   kamera/mikrofon ruxsat matnlari bor; CI’da iOS bosqichi faqat `EXPO_TOKEN` va `EAS_PROJECT_ID` bo‘lsa ishlaydi.
2. **Mavjud kod:** `mobile/` (Android bilan bir xil), `iphone-safari.yml` (sayt WebKit’da sinaladi), iPhone uchun
   `.mobileconfig` (saytni bosh ekranga qo‘yish).
3. **Ishlaydi:** iPhone’da sayt (Safari) — kabinetlar, testlar, joylashuv (sahifa ochiq turganda).
4. **Ishlamaydi:** native iOS ilova yo‘q.
5. **Yetishmaydi:** Apple Developer akkaunti, EAS loyihasi, iOS Liquid Glass UI, Dynamic Island, fon joylashuvi iOS
   cheklovlari bilan, push (APNs).
6. **Database:** —
7. **Backend:** APNs (M19 orqali).
8. **Frontend:** —
9. **Mobile:** EAS Build, TestFlight, iOS’ga xos UI.
10. **Testlar:** haqiqiy iPhone’da qo‘lda sinov.
11. **Xavflar:** App Store ko‘rib chiqishi (joylashuv va bolalar ma’lumoti — maxfiylik talablari).
12. **Tartib:** 3-bosqich, akkaunt bo‘lgach.
13. **Murakkablik:** L.
14. **Bog‘liqliklar:** **egasi**: Apple Developer Program (yillik to‘lov), Expo akkaunti.

### M8. GLOBAL MAKTAB AI — chat (§8)

1. **Hozirgi holat:** IMPLEMENTED / TESTED (matn); multimodal — NOT STARTED. Haqiqiy kalit bilan — bu muhitda tekshirilmagan.
2. **Mavjud kod:** `packages/core/src/ai/` (Anthropic, OpenAI, Gemini, Groq provayderlari, zanjir va zaxira, `sse.ts`),
   `server/src/routes/ai.ts` (9 yo‘l), `ai-admin.ts` (10), jadvallar `ai_conversations`, `ai_messages`, `ai_feedback`,
   `ai_requests`, `ai_usage`, `ai_policies`, `ai_student_grants`, `ai_keys` (shifrlangan); sahifa `Assistant.jsx`.
3. **Ishlaydi:** oqimli javob (SSE, minutiga 20 ta, bir vaqtda bitta oqim), suhbat tarixi, qayta yaratish
   (`/retry`), nusxa olish, baholash (👍/👎), rolga mos ma’lumot (`useMyData`, ota-ona — farzandi doirasida), kunlik
   limit, sarf hisobi, provayder holati, kalitlar faqat serverda; javob tili — interfeys tili yoki foydalanuvchi yozgan til.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** chatga rasm/PDF/DOCX/XLSX/TXT/video yuborish (savol faqat matn, ≤ 4000 belgi; rasm/PDF o‘qish
   faqat import modulida bor — `ai/extract-providers.ts`); formulalar; «davom ettirish».
6. **Database:** `ai_attachments` (fayl, tur, hajm, holat) yoki `files` ga yangi `kind`.
7. **Backend:** multimodal so‘rovlar (provayder imkoniyatiga qarab), fayl tekshiruvi, matn ajratish (PDF — `unpdf` bor;
   DOCX/XLSX — import kodida bor), video — faqat model qo‘llasa (aks holda ochiq aytiladi).
8. **Frontend:** yuklash, preview, progress, xato sababi; KaTeX; «davom ettirish».
9. **Mobile:** fayl tanlash (M6 dagi upload bilan birga).
10. **Testlar:** bor — `ai.test.ts`, `ai-admin.test.ts`, `ai-roles.test.ts`, `e2e:ai` (provayder formatini gapiradigan
    o‘rinbosar bilan). Qo‘shiladi — fayl turlari, hajm, rad etish.
11. **Xavflar:** bolalar yuklagan rasm/hujjat uchinchi tomon AI’ga ketadi (maxfiylik; Gemini shartlarida 18 yosh
    cheklovi — KI-57); xarajat.
12. **Tartib:** 4-bosqich.
13. **Murakkablik:** L.
14. **Bog‘liqliklar:** M1 (nom), egasining AI kalitlari va qarori (qaysi provayder rasm/fayl oladi).

### M9. AI Voice Reader va TTS (§9)

1. **Hozirgi holat:** sayt — IMPLEMENTED / TESTED (Web Speech API); server TTS — NOT STARTED; ilova — NOT STARTED.
2. **Mavjud kod:** `web/src/lib/speech.js`, AI javobidagi bitta ovoz tugmasi (holatlar, pauza/davom, tezlik, ovoz tanlash,
   Markdown’siz o‘qish, bir vaqtda bitta audio), `e2e/voice-reader.mts` (37 tekshiruv).
3. **Ishlaydi:** qurilmada o‘zbekcha ovoz bo‘lsa (masalan, Windows’da Microsoft Edge — Madina, Sardor) — o‘qiydi.
4. **Ishlamaydi:** o‘zbekcha ovozi yo‘q qurilmalarda (ko‘p Android telefon va Chrome) tugma «o‘zbekcha ovoz topilmadi»
   deydi (KI-76) — **master prompt §9 bu xabarni odatiy holatda taqiqlaydi**.
5. **Yetishmaydi:** server TTS (birinchi provayder + zaxira), ilovada ovozli o‘qish, kod bloklarini alohida boshqarish
   sozlamasi, xato bo‘lsa «qayta urinish».
6. **Database:** ixtiyoriy `tts_cache` (matn xeshi → audio fayl; takroriy o‘qishga pul to‘lamaslik uchun).
7. **Backend:** `POST /api/tts` (provayder serverda, kalit frontendga chiqmaydi, limit, kesh). O‘zbekcha neyron ovozi
   aniq bor provayder: **Microsoft Azure Speech** — `uz-UZ-MadinaNeural`, `uz-UZ-SardorNeural` (Edge’dagi ovozlar).
   Pullik xizmat — kalitni va tarifni egasi tanlaydi.
8. **Frontend:** avval server TTS, bo‘lmasa qurilma ovozi; o‘zbekcha matnni ruscha ovoz bilan o‘qimaslik.
9. **Mobile:** audio pleer (expo-audio yoki expo-av) + server TTS.
10. **Testlar:** `e2e:voice` (o‘rinbosar dvigatel); server TTS — o‘rinbosar provayder bilan; ovoz sifati — qo‘lda,
    Android/iOS/Windows’da.
11. **Xavflar:** xarajat (har javob uchun belgilar); javob matni uchinchi tomonga ketadi.
12. **Tartib:** 4-bosqich.
13. **Murakkablik:** M (server TTS + sayt), +M (ilova).
14. **Bog‘liqliklar:** **egasi** — Azure Speech (yoki boshqa) kaliti va to‘lov qarori.

### M10. Language Management (§10)

1. **Hozirgi holat:** IMPLEMENTED (asosiy qismi) / TESTED; til so‘rash arizalari — NOT STARTED.
2. **Mavjud kod:** til katalogi (`packages/core/src/i18n/locales.json`, 265 til, LTR/RTL), maktab 50 tagacha til
   tanlaydi, egasining «Tarjimalar» sahifasi (`/app/translations`, AI taklif qiladi → inson tasdiqlaydi; `translations`
   jadvali: holat, manba), o‘zbek kirill — avtomatik transliteratsiya (`i18n/cyrillic.ts`), `routes/i18n.ts` (8 yo‘l).
3. **Ishlaydi:** til tanlash (sayt, ilova, botlar), kirill, RTL, tarjimasiz matn — o‘zbekcha (lotin) fallback.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** tarjimalar juda kam: 4 766 manba kalitidan **ingliz 256 (~5 %), rus 256 (~5 %), arab 189 (~4 %)**
   (yetkazilgan paketlarda; qolgani bazadagi tarjimalar); barcha rollardan **yangi til arizasi** (New → Reviewing →
   Need Info → Approved/Rejected → Implementing → Completed); tarjima versiyalari.
6. **Database:** `language_requests` (+ xabarlar), `translation_versions` (yoki `translations` tarixi).
7. **Backend:** ariza CRUD, holatlar, SUPER_ADMIN qarori, audit; til faqat tasdiqdan keyin global yoqiladi.
8. **Frontend:** ariza formasi (har rol), egasining ro‘yxati va filtrlari.
9. **Mobile:** ariza formasi.
10. **Testlar:** `e2e:i18n` bor; arizalar uchun yangi.
11. **Xavflar:** AI tarjimasi «tasdiqlangan» deb belgilanmasligi (hozir ham shunday).
12. **Tartib:** 6-bosqich (Language Requests).
13. **Murakkablik:** M (arizalar); tarjimalarni to‘ldirish — L (inson tekshiruvi bilan).
14. **Bog‘liqliklar:** M1 (nom o‘zgarsa kalitlar).

### M11. Real-time Messenger (§11)

1. **Hozirgi holat:** IMPLEMENTED / TESTED — faqat **1:1 matnli** chat.
2. **Mavjud kod:** `services/chat.ts`, `routes/chat.ts` (10 yo‘l), jadvallar `chat_conversations` (user_a, user_b),
   `chat_messages` (body, deleted_at, reported_at), `chat_participants` (last_read_at, muted); `web/src/pages/Chat.jsx`,
   ilova `chat/`, bot `roles/chat.ts`; `e2e:chat`.
3. **Ishlaydi:** xodim ↔ xodim, ma’muriyat ↔ ota-ona, o‘qituvchi ↔ ota-ona (faqat farzandiga dars beradigan
   o‘qituvchi); o‘qilgan holati, ovozsiz qilish, o‘chirish, shikoyat, yuborish cheklovi, jonli yangilanish (SSE),
   Telegram xabarnomasi.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** o‘quvchi chatlari (hozir ataylab yopiq: «Chat o‘quvchilar uchun yoqilmagan»), SUPER_ADMIN bilan chat
   (Support Center bor), guruhlar (sinf, fan, o‘qituvchilar, e’lonlar), fayllar (rasm, video, PDF, DOCX, XLSX, ovozli
   xabar), reply, forward, tahrirlash, reaksiya, «yozmoqda», onlayn holat, qidiruv, pin, sana bo‘yicha qidiruv,
   idempotency kaliti (takroriy yuborish), bloklash.
6. **Database:** `chat_conversations` ga `kind` (direct/group/class/subject/announcement), `title`; `chat_participants`
   ga `role` (owner/admin/member), `chat_messages` ga `client_id` (unikal — idempotency), `reply_to`, `edited_at`,
   `forwarded_from`; yangi `chat_attachments`, `chat_reactions`, `chat_pins`, `chat_blocks`. Hammasi qo‘shuvchi.
7. **Backend:** guruh va a’zolik qoidalari (kim kimni qo‘sha oladi), fayl tekshiruvi (tur mazmundan, hajm), qidiruv
   (PostgreSQL to‘liq matn), «yozmoqda»/onlayn — SSE orqali (umumiy hostingda WebSocket emas), qayta ulanganda sinxron.
8. **Frontend:** yangi chat interfeysi (guruhlar, fayllar, reply, reaksiya, qidiruv).
9. **Mobile:** xuddi shu + push (M19).
10. **Testlar:** ruxsat matritsasi (rollar × juftliklar × maktablar), idempotency, fayl turlari, moderatsiya, E2E.
11. **Xavflar:** **bolalar xavfsizligi**: o‘quvchi ↔ o‘quvchi va o‘quvchi ↔ o‘qituvchi yozishmalari moderatsiya,
    shikoyat, bloklash va saqlash siyosatisiz ochilmasligi kerak — egasining qarori; fayllar orqali zararli kontent;
    yuklama (bitta jarayonli SSE).
12. **Tartib:** 6-bosqich.
13. **Murakkablik:** XL.
14. **Bog‘liqliklar:** M19 (push), fayl ombori, egasining qarori (o‘quvchilar chati qoidalari).

### M12. Global Support Center (§12)

1. **Hozirgi holat:** IMPLEMENTED / TESTED (82/82 E2E) — **saytda hali ishga tushirilmagan** (v27).
2. **Mavjud kod:** `services/support.ts`, `routes/support.ts` (15 yo‘l), `support_tickets` (raqam, tur, holat,
   ustuvorlik), `support_messages`; sahifalar `Support.jsx`, `SupportCenter.jsx`; migratsiya 0045.
3. **Ishlaydi:** murojaat yaratish (ID, kategoriya, tavsif, fayl, ustuvorlik), holatlar, javoblar, o‘qilgan holati,
   jonli xabarlar, qidiruv/filtr, ichki izohlar, AI tahlili va qoralama (yuborishni faqat egasi qiladi).
4. **Ishlamaydi:** —
5. **Yetishmaydi:** bitta xabarga bir nechta fayl; video fayl; mobil ilovada alohida ekran (KI-79); direktor o‘z
   maktabining murojaatlarini ko‘rishi (hozir ataylab yo‘q — maxfiylik; prompt §12 boshqacha so‘raydi — qaror kerak).
6. **Database:** —
7. **Backend:** —
8. **Frontend:** —
9. **Mobile:** native ekran.
10. **Testlar:** `e2e:support`, `support.test.ts`.
11. **Xavflar:** —
12. **Tartib:** v28 bilan saytga chiqadi; qolgani — 6-bosqich.
13. **Murakkablik:** S–M.
14. **Bog‘liqliklar:** deploy.

### M13. School Geofencing (§13)

1. **Hozirgi holat:** IMPLEMENTED / TESTED; haqiqiy telefonda — tekshirilmagan.
2. **Mavjud kod:** `services/school-zone.ts`, `location_zone_exits`, `schools.zone_*` (markaz, radius 50–5000 m, soat
   va kunlar), o‘qituvchining «Hududdan chiqishlar» sahifasi.
3. **Ishlaydi:** radiusni maktab ADMIN’i sozlaydi; chiqish ikki ketma-ket aniq nuqtadan keyin; aniqligi 150 m dan
   yomon nuqta hech narsani hal qilmaydi; sinf rahbaridan so‘raladi (HA/YO‘Q), ota-onaga xabar, audit; kuniga 6 tagacha.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** o‘quvchiga «Siz maktabdasiz» holati; **kirish** xabari («Maktab hududiga kirdingiz» — hozir faqat
   chiqish kuzatiladi); poligon (faqat radius).
6. **Database:** `location_zone_events` (kirish/chiqish) yoki mavjud jadvalga `kind`.
7. **Backend:** kirish hodisasi (xuddi shu barqarorlik qoidalari bilan), takroriy xabarlar cheklovi.
8. **Frontend:** holat belgisi, tarix.
9. **Mobile:** holat belgisi.
10. **Testlar:** `school-zone.test.ts` (8), `e2e:premium`; kirish uchun yangi.
11. **Xavflar:** noto‘g‘ri xabar (GPS shovqini) — mavjud barqarorlik qoidalari saqlanadi.
12. **Tartib:** 5-bosqich.
13. **Murakkablik:** M.
14. **Bog‘liqliklar:** M14.

### M14. Live Location (§14) — shu bosqichda aniqlik tuzatildi

1. **Hozirgi holat:** IMPLEMENTED / **TESTED** (emulyatsiya qilingan GPS bilan); **VERIFIED emas** — haqiqiy telefonda
   tekshirilishi kerak (KI-80). Joylashuv tarixi — NOT STARTED.
2. **Mavjud kod:** `services/location.ts`, `routes/location.ts` (20 yo‘l), `location_shares`, `location_positions`,
   `location_consents`, `device_battery_snapshots`; sayt `components/Location.jsx`, ilova `lib/locationShare.ts`,
   `lib/backgroundLocation.ts`, `components/TileMap.tsx`, `ParentLocation.tsx`; bot `roles/location.ts`.
3. **Ishlaydi:** o‘quvchi roziligi bilan ulashish (ilova, sayt, Telegram jonli joylashuvi), ota-ona xaritasi, aniqlik
   doirasi, oxirgi yangilanish vaqti, GPS va aloqa holati, internet holati, pauza, faqat o‘z farzandi (begona 404,
   o‘qituvchi/direktor 403). **Shu bosqichda topilgan va tuzatilgan sabablar:** (1) Android «Balanced» (Wi-Fi/minora)
   nuqtalari GPS nuqtasini bosib ketardi; (2) qurilma vaqti yo‘q edi — kechikkan yoki keshdagi nuqta «hozir» deb
   saqlanardi; (3) kompyuterdagi IP bo‘yicha taxmin (km xato) telefon GPS’ini bosib ketardi; (4) Telegram’da qo‘lda
   tanlangan statik nuqta qabul qilinardi; (5) belgi 1 px siljigan, masshtab aniqlikka mos emas edi. Endi: soxta GPS
   (mock) va (0,0) rad, eskirgan nuqta rad, yomonroq nuqta yaxshisini bosmaydi, kamroq aniq bo‘lsa xaritada belgi
   o‘rniga «Taxminiy hudud».
4. **Ishlamaydi:** —
5. **Yetishmaydi:** **joylashuv tarixi** (hozir ataylab faqat oxirgi nuqta saqlanadi — maxfiylik), har bir ko‘rishning
   auditi (hozir boshlash/to‘xtatish/so‘rov/pauza auditda, ota-onaning har bir ochishi — yo‘q), haqiqiy qurilma sinovi.
6. **Database:** (bajarildi) `location_shares` ga `gps_state`, `gps_state_at`, `last_contact_at` — migratsiya 0046.
   Tarix uchun: `location_history` (school_id, student_id, lat, lng, accuracy, recorded_at, source) + saqlash muddati
   (masalan 7–30 kun, egasining qarori) + kunlik tozalash.
7. **Backend:** (bajarildi) `judgeFix`, `fixTime`, `POST /api/me/location/status`, `POST /api/location/push/status`.
   Qoladi — tarix API (sana filtri), ko‘rish auditi.
8. **Frontend:** (bajarildi) `PositionFacts`, aniqlik doirasi, oflayn banner. Qoladi — tarix xaritasi.
9. **Mobile:** (bajarildi) GPS «High», qurilma vaqti, mock belgisi, GPS holati. **Yangi APK kerak.**
10. **Testlar:** `location-accuracy.test.ts` (7), `location.test.ts`, `school-zone.test.ts`, `bots.test.ts`,
    `e2e/location-accuracy.mts` (**43/43**), `fixes.test.mts`. Haqiqiy qurilma — prompt’dagi 8 stsenariy (KI-80).
11. **Xavflar:** tarix — bolalar harakati ma’lumoti; saqlash muddati va kirish auditi majburiy.
12. **Tartib:** v28 bilan saytga; tarix — 5-bosqich.
13. **Murakkablik:** tarix — M.
14. **Bog‘liqliklar:** yangi APK (GitHub Actions), egasining haqiqiy telefon sinovi.

### M15. SOS — favqulodda yordam (§15)

1. **Hozirgi holat:** **NOT STARTED** (kodda «sos» yoki «102» yo‘q — `grep` bilan tekshirildi).
2. **Mavjud kod:** poydevor — joylashuv (M14), bildirishnomalar, Telegram xabarlari, ota-ona bog‘lanishi.
3. **Ishlaydi:** —
4. **Ishlamaydi:** —
5. **Yetishmaydi:** hammasi: tasdiqli SOS oynasi, server hodisasi (ID, holatlar: yuborildi → yetkazildi → qabul
   qilindi / xato), ota-onaga darhol xabar + ruxsat etilgan joylashuv, ota-onaga qo‘ng‘iroq, **102** — telefonning
   rasmiy qo‘ng‘iroq oynasi (`tel:102`), operatorga aytish uchun manzil/koordinatalar ekranda; internetsiz fallback
   (SMS yoki qo‘ng‘iroq).
6. **Database:** `sos_events` (school_id, student_id, created_at, lat/lng/accuracy?, status, client_id unikal),
   `sos_deliveries` (kimga, kanal, holat, vaqt).
7. **Backend:** `POST /api/me/sos` (idempotent), yetkazish navbati (SSE, Telegram, push), qabul qilish, audit.
8. **Frontend:** o‘quvchi profilida SOS (tasodifiy bosishdan himoya), ota-ona ogohlantirish oynasi.
9. **Mobile:** asosiy joy — ilova: `tel:` havola, joylashuvni darhol olish, internetsiz holat.
10. **Testlar:** unit + E2E; **haqiqiy Android va iOS’da** majburiy (prompt).
11. **Xavflar:** yolg‘on xavfsizlik hissi — 102 ga joylashuv avtomatik **yetib bormaydi** (rasmiy integratsiya yo‘q),
    buni ekranda ochiq aytish shart; noto‘g‘ri bosishlar; bolalar ma’lumoti.
12. **Tartib:** 5-bosqich.
13. **Murakkablik:** L.
14. **Bog‘liqliklar:** M14, M19 (push), egasining qarori (kimga boradi: ota-ona, sinf rahbari, ma’muriyat).

### M16. Device Control Center va Security Center (§16, §25)

1. **Hozirgi holat:** IN PROGRESS — «Kirishlar» va «Xavfsizlik» sahifalari bor; qurilmalar va sessiyalarni boshqarish — NOT STARTED.
2. **Mavjud kod:** `/app/sign-ins` (`SignIns.jsx`: kim kirdi, real hisobga noto‘g‘ri urinishlar, hozir kim ochib
   turibdi — audit va jonli oqimlardan), `/app/security`; `sessions` jadvali: id, user_id, expires_at, created_at,
   **faqat** user_agent.
3. **Ishlaydi:** kirishlar tarixi, muvaffaqiyatsiz urinishlar, «hozir onlayn», 2FA holati.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** qurilmalar statistikasi (Android/iOS/Windows, model, OT, brauzer), faol sessiyalar ro‘yxati va
   bekor qilish (foydalanuvchining o‘zi ham), shubhali kirishlarni aniqlash, admin qurilmalarini ko‘rish uchun alohida
   ruxsat + MFA + «kim, qachon, nimani ko‘rdi» auditi.
6. **Database:** `sessions` ga `last_seen_at`, `ip_hash`, `client` (web/app), `device_os`, `device_model`, `browser`
   (user_agent’dan; ilova o‘zi yuboradi); `security_view_audit` yoki `audit_logs` dan foydalanish.
7. **Backend:** `GET /api/me/sessions`, `DELETE /api/me/sessions/:id`, egasining qurilmalar API’si (MFA bilan).
8. **Frontend:** «Mening sessiyalarim», Device Control Center.
9. **Mobile:** qurilma ma’lumotini yuborish (expo-device), sessiyalar ekrani.
10. **Testlar:** ruxsatlar (faqat SUPER_ADMIN + MFA), audit yozuvi, bekor qilingan sessiya ishlamasligi.
11. **Xavflar:** shaxsiy ma’lumot — yashirin GPS yoki fayllarga kirish **yo‘q** (prompt ham taqiqlaydi).
12. **Tartib:** 5-bosqich.
13. **Murakkablik:** M–L.
14. **Bog‘liqliklar:** M2 (majburiy MFA).

### M17. SUPER_ADMIN Control Center, Global Analytics, School Ranking (§21, §23)

1. **Hozirgi holat:** IMPLEMENTED / TESTED (`e2e:control-center` 78/0). Egasining menyusida 11 band; prompt’dagi 23 menyudan
   to‘liq yoki qisman bor — ~14 (Dashboard, All Schools, Live Users, Global Activity, AI System Doctor, AI Auto-Fix, Error
   Center, System Health, AI Control Center, Support Center, Language Management, Security Center; Server/DB/API/Bot
   monitoring — Doctor va «Tizim holati» ichida qisman), yo‘q — 6 (School Ranking, Global Analytics to‘liq ko‘rinishda,
   Device Control Center, Global Notifications, Reports, Audit Logs sahifasi).
2. **Mavjud kod:** `ControlCenter.jsx` (KPI, faollik, jurnal, e’tibor talab qiladigan maktablar), `Platform.jsx`
   (maktablar, arizalar), `SchoolDetail.jsx`, `SignIns.jsx`, `PlatformAi.jsx`, `SupportCenter.jsx`, `Translations.jsx`,
   Premium boshqaruvi, `health`, `security`; `routes/platform.ts` (54 yo‘l); servislar `platform-*`, `stats.ts`.
3. **Ishlaydi:** haqiqiy raqamlar (soxta statistika yo‘q), maktab arizasi → tasdiq → faollashtirish/to‘xtatish/arxiv,
   brend, AI, murojaatlar, tarjimalar, tizim holati, xavfsizlik.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** School Ranking (faqat foydalanish ko‘rsatkichlari bo‘yicha — sifat reytingi emas), Global Analytics
   (kunlik/haftalik/oylik faollik, modul ishlatilishi), API/DB/Telegram monitoring alohida sahifalari (qisman Doctor va
   health’da), Reports, Global Notifications, Device Control Center (M16), Audit Logs global sahifasi, 3 oylik ko‘rinish
   va arxivlash.
6. **Database:** `daily_activity` (yig‘ma statistika, kunlik), arxiv jadvallari yoki `archived_at`.
7. **Backend:** yig‘ma ishlar (fon), analitika API, ranking formulasi (ochiq yozilgan).
8. **Frontend:** yangi sahifalar, grafiklar (haqiqiy ma’lumotdan).
9. **Mobile:** — (egasining paneli saytda).
10. **Testlar:** soxta raqam yo‘qligi (bo‘sh bazada 0), maktablararo ajratish.
11. **Xavflar:** analitika so‘rovlari bazani sekinlashtirishi (umumiy hosting) — yig‘ma jadvallar.
12. **Tartib:** 7-bosqich.
13. **Murakkablik:** L.
14. **Bog‘liqliklar:** —

### M18. AI System Doctor va Auto-Fix (§22)

1. **Hozirgi holat:** IMPLEMENTED / TESTED (`control-center.test.ts`, `e2e:control-center`).
2. **Mavjud kod:** `services/system-doctor.ts` (`diagnose`, `proposeFix → applyFix → verifyFix`, `retestFix`,
   `doctorAsk`), `doctor_fixes`, `error_events`.
3. **Ishlaydi:** sohalar bo‘yicha tekshiruv (server/API xatolari, sekin yo‘llar va sahifalar, baza, kirishlar, botlar,
   maktablar ajratilishi, sozlamalar, zaxira); katalogdagi 7 tuzatish: tranzaksiyada sinov → egasi tasdig‘i → (xavfli
   bo‘lsa yangi zaxira) → qo‘llash → qayta tekshirish → audit; bepul AI faqat tushuntiradi.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** prompt §22 dagi Online lessons, Mobile, Notifications, Payments, File storage tekshiruvlari
   alohida; AI kod yozib tuzatishi — **ataylab yo‘q** (xavfsizlik; KI-68), shunday qolishi tavsiya etiladi.
6. **Database:** —
7. **Backend:** qo‘shimcha tekshiruvlar.
8. **Frontend:** —
9. **Mobile:** ilova xatolarini yuborish (hozir sayt `client-errors` yuboradi).
10. **Testlar:** bor.
11. **Xavflar:** avtomatik tuzatish ko‘lamini kengaytirish — faqat katalog va tasdiq bilan.
12. **Tartib:** 7-bosqich.
13. **Murakkablik:** M.
14. **Bog‘liqliklar:** —

### M19. Notification System va push (§3.16)

1. **Hozirgi holat:** sayt ichidagi va Telegram bildirishnomalari — TESTED; **push — NOT STARTED** (kodda `PushManager`,
   `web-push`, `expo-notifications` yo‘q).
2. **Mavjud kod:** `notifications`, `notification_preferences`, `telegram_outbox`, SSE (`/api/events`),
   `services/notifications.ts`, `reminders.ts`.
3. **Ishlaydi:** o‘qilgan/o‘qilmagan, takrorlanmaslik (unikal kalit), sozlamalar, jonli yangilanish, Telegram.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** telefon yopiq turganda xabar (push): Android (FCM), iOS (APNs), sayt (Web Push).
6. **Database:** `push_devices` (user_id, platforma, token xeshi/shifrlangan, oxirgi faollik).
7. **Backend:** push navbati (mavjud outbox namunasi bo‘yicha), qayta urinish, eskirgan tokenni o‘chirish.
8. **Frontend:** Web Push ruxsati (service worker bor).
9. **Mobile:** `expo-notifications`, EAS/FCM sozlamasi.
10. **Testlar:** o‘rinbosar push provayder bilan; haqiqiy qurilmada qo‘lda.
11. **Xavflar:** push matnida maxfiy ma’lumot (baho, joylashuv) — qisqa va umumiy matn.
12. **Tartib:** 3-bosqich (chat va SOS undan foydalanadi).
13. **Murakkablik:** L.
14. **Bog‘liqliklar:** **egasi** — Firebase loyihasi (FCM), Apple akkaunti (APNs), Expo akkaunti.

### M20. Telegram botlar (§26)

1. **Hozirgi holat:** IMPLEMENTED / TESTED (Bot API’ni aynan gapiradigan lokal o‘rinbosar bilan); haqiqiy Telegram bu
   muhitda yopiq.
2. **Mavjud kod:** `bot/src` — 6 bot: 4 rol boti (admin, o‘qituvchi, o‘quvchi, ota-ona), kod/yordam boti (@user28_cod_bot),
   Premium va Super Admin paneli boti (@super_adminuz_bot: `premium-bot.ts`, `premium-admin-bot.ts`, `platform-bot.ts`); ~225 ta handler (command, callbackQuery, hears, on); polling (advisory lock) yoki webhook
   (`/api/telegram/webhook`, cPanel’da); `telegram_outbox`, `telegram_processed_updates` (takroriy update’dan himoya).
3. **Ishlaydi:** kod bilan bog‘lash (ism bo‘yicha emas), rol menyulari, bildirishnomalar, chat, joylashuv, majlislar,
   Premium, Super Admin paneli, har botning holati.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** prompt §26 «botlar uchun alohida himoyalangan API» — bot core’ni to‘g‘ridan-to‘g‘ri chaqiradi (KI-08;
   tavsiya — shunday qoldirish); Support’ga botning o‘zida javob yozish.
6. **Database:** —
7. **Backend:** —
8. **Frontend:** —
9. **Mobile:** —
10. **Testlar:** `bots.test.ts` va boshqalar (12 fayl), `e2e:bots`, `e2e:all-bots`.
11. **Xavflar:** tokenlar faqat `.env` da (kodda yo‘q — tekshirilgan); webhook siri majburiy.
12. **Tartib:** har bosqichda tegishli bot qismi.
13. **Murakkablik:** —
14. **Bog‘liqliklar:** M1 (nom), BotFather (egasi).

### M21. Infratuzilma, database, zaxira (§24, 2.3)

1. **Hozirgi holat:** TESTED; production’da ishlaydi.
2. **Mavjud kod va o‘lchovlar:** 92 jadval, 72 tasida `school_id`, 75 jadvalda RLS **yoqilgan va majburiy**, `school_id`
   li jadvallardan RLS’siz qolgani — **0**; 146 siyosat, 240 tashqi kalit, 230 indeks, 73 CHECK, 29 enum;
   `school_id` siz 20 jadval — platformaniki (sessions, schools, ai_keys, bot_status, translations, …).
   Jonli: `LISTEN/NOTIFY` + SSE; fon ishlari API ichida; zaxira har kuni + tiklash sinovi (`backup_runs`).
3. **Ishlaydi:** migratsiyalar ishga tushishda o‘zi; tranzaksiyalar (to‘lov, import, test topshirish — qator qulfi);
   idempotentlik (to‘lov ID, Telegram update, bildirishnoma kaliti).
4. **Ishlamaydi:** —
5. **Yetishmaydi / texnik qarz:** **150 ta tashqi kalitda tayanch indeks yo‘q** (ota jadvaldan o‘chirish/yangilashda
   to‘liq skan; katta bo‘lmagan bazada sezilmaydi, o‘sganda sekinlashadi — KI-82); bitta jarayonli xotiradagi
   holatlar (chiptalar, kirish cheklovi — KI-05, KI-17, KI-33); fayllar diskda (umumiy hosting).
6. **Database:** indekslar migratsiyasi (`CREATE INDEX CONCURRENTLY` — partiyalab, zaxiradan keyin).
7. **Backend:** bir nechta jarayonga tayyorlash (holatni bazaga) — faqat kerak bo‘lsa.
8. **Frontend:** —
9. **Mobile:** —
10. **Testlar:** `backup.test.ts`, `restore-grants.test.ts`, `e2e:load` (240 so‘rov/s da p95 25,9 ms — avvalgi o‘lchov).
11. **Xavflar:** **hosting 01.01.2027 da tugaydi** (KI-83); umumiy hosting resurs chegaralari (CloudLinux LVE).
12. **Tartib:** indekslar — 1-bosqich (kichik); qolgani 9-bosqich.
13. **Murakkablik:** S (indekslar), M–L (ko‘p jarayon).
14. **Bog‘liqliklar:** egasi — hostingni uzaytirish.

### M22. Ariza qoldirish — barcha davlatlar (yangi talab, shu bosqich)

1. **Hozirgi holat:** IMPLEMENTED / **TESTED** (saytga v28 bilan chiqadi).
2. **Mavjud kod:** `packages/core/src/i18n/countries.ts` (250 qator, ISO 3166-1 + XK; generator
   `scripts/gen-countries.mjs`), `i18n/country.ts`, `lib/phone.ts` (`normalizeIntlPhone`), `components/CountryPicker.jsx`,
   `styles/country.css`, Twemoji bayroq shrifti (78 KB, CC BY 4.0), migratsiya 0047 (`school_applications.country_code`
   + eski yozuvlarni «UZ» bilan to‘ldirish).
3. **Ishlaydi:** 🇺🇿 O‘zbekiston standart; bayroq, nom, xalqaro kod; o‘zbek/rus/ingliz nomi, ISO kodi va «+7» bo‘yicha
   qidiruv; klaviatura (↓ Enter Esc); telefonda pastdan chiqadigan oyna; telefon kodi davlatga moslashadi; O‘zbekiston
   bo‘lsa viloyat ro‘yxati, boshqa davlatda hudud matn bilan; davlat kodi va nomi bazaga yoziladi; eski forma ishlaydi.
4. **Ishlamaydi:** —
5. **Yetishmaydi:** egasining ro‘yxatida davlat bo‘yicha filtr; telefon raqami boshqa davlatlarda faqat uzunlik bo‘yicha
   tekshiriladi (O‘zbekiston — aniq qoida) — KI-81.
6. **Database:** bajarildi (0047).
7. **Backend:** bajarildi.
8. **Frontend:** bajarildi.
9. **Mobile:** ilovada ariza formasi yo‘q (sayt orqali).
10. **Testlar:** `application-country.test.ts` (3), `country.test.ts` (3), `e2e/apply-country.mts` (**27/27**).
11. **Xavflar:** —
12. **Tartib:** v28.
13. **Murakkablik:** bajarildi.
14. **Bog‘liqliklar:** —

### M23. Onlayn darslar va jonli efir (§19 «kamera va mikrofon orqali dars»)

1. **Hozirgi holat:** IMPLEMENTED / TESTED (haqiqiy LiveKit bilan `e2e:live-media` 37/37; umumiy hosting uchun relay
   rejimi — KI-65); haqiqiy telefonlarda — tekshirilmagan.
2. **Mavjud kod:** `routes/live.ts` (46 yo‘l), `lessons.ts` (17), `services/live*.ts`, `meetings.ts`, `broadcasts.ts`,
   `live_recordings` va boshqalar.
3. **Ishlaydi:** dars/majlis/efir rejalashtirish, kamera va mikrofon, yozuv, ruxsatli ko‘rish, video darslar (Range),
   materiallar.
4. **Ishlamaydi:** umumiy hostingda ikki tomonlama video yo‘q (relay — bir tomonlama, 3–5 s kechikish; KI-65).
5. **Yetishmaydi:** TURN/TLS (KI-52), server tomonida yozish (KI-31).
6. **Database:** —
7. **Backend:** —
8. **Frontend:** —
9. **Mobile:** haqiqiy telefonda sinov.
10. **Testlar:** `live.test.ts`, `broadcasts.test.ts`, `e2e/live-relay.mts`, `e2e:live-media`.
11. **Xavflar:** hosting kanali (30 tomoshabin ≈ 27 Mbit/s).
12. **Tartib:** 8–9-bosqich (VPS yoki LiveKit Cloud bo‘lsa).
13. **Murakkablik:** M.
14. **Bog‘liqliklar:** egasi — VPS yoki LiveKit Cloud kaliti.

---

## 4. Ishlayotgan va ishlamayotgan funksiyalar (yig‘ma)

**Ishlaydi (TESTED, ko‘pi production’da):** ko‘p maktabli rejim va RLS; kirish, 2FA, rollar; maktab arizasi → tasdiq →
faollashtirish; foydalanuvchilar, import (XLSX/CSV/PDF/rasm), sinflar, guruhlar, fanlar, jadval; davomat; baholar
(turlari, sabab, audit); uy vazifalari; testlar (fayldan, taymer, oflayn); kutubxona; sertifikatlar + QR; onlayn
darslar va jonli efir; e’lonlar; bildirishnomalar (sayt, Telegram); 1:1 chat; Premium va to‘lov arizalari; AI chat
(matn, oqimli) va ovozli o‘qish (qurilma ovozi bilan); joylashuv va maktab hududi; Telegram botlar; SUPER_ADMIN markazi,
Doctor, tarjimalar, brend; zaxira va tiklash sinovi.

**Ishlamaydi yoki kutilganidek emas:**

| # | Nima | Sabab | Qayer |
|---|---|---|---|
| 1 | Mobil ilovadan fayl yuborish | `lib/upload.ts` hech qayerda chaqirilmaydi | M6, KI-16 |
| 2 | O‘zbekcha ovozsiz qurilmada ovozli o‘qish | faqat Web Speech API, server TTS yo‘q | M9, KI-76 |
| 3 | Saytdagi «Maktablar» sahifasi ba’zan yiqiladi; eski sahifa yangilanishdan keyin bo‘lak topmaydi | tuzatilgan (KI-77, KI-78), lekin **v27 saytda ishga tushirilmagan** | 1.5 |
| 4 | Ota-ona xaritasida joy noto‘g‘ri bo‘lishi | tuzatilgan (M14), lekin **saytga va yangi APK’ga hali chiqmagan** | M14 |
| 5 | Umumiy hostingda ikki tomonlama video | WebRTC server va TURN ishlamaydi — relay rejimi | M23, KI-65 |

## 5. Yetishmayotgan modullar

NOT STARTED: SOS (M15), push-bildirishnomalar (M19), iOS native ilova (M7 — BLOCKED), o‘qituvchining «Sinflar» tizimi
(M3), server TTS (M9), AI’ga fayl/rasm/video (M8), messenger guruhlari va fayllari (M11), joylashuv tarixi (M14),
Device Control Center (M16), til arizalari (M10), School Ranking va Global Analytics (M17), «GLOBAL MAKTAB» brendi (M1).

## 6. Kritik xatolar va xavflar (ustuvorlik bo‘yicha)

| # | Daraja | Nima | Nega kritik | Kim / nima qiladi |
|---|---|---|---|---|
| 1 | **Kritik (ekspluatatsiya)** | Hosting 01.01.2027 da tugaydi (17 kun) | sayt, ilova serveri, botlar va baza to‘xtaydi | **egasi** to‘laydi (Claude to‘lov qilmaydi) — KI-83 |
| 2 | Yuqori | GPS tuzatishlari va v27 tuzatishlari saytda emas | ota-ona noto‘g‘ri joyni ko‘rishi mumkin; «Maktablar» sahifasi yiqiladi | v28 joylash + yangi APK |
| 3 | Yuqori (xavfsizlik) | APK hammaga ma’lum sinov kaliti bilan imzolangan | soxta «yangilanish» imzolash mumkin | egasi kalit yaratadi — KI-54 |
| 4 | O‘rta (xavfsizlik) | SUPER_ADMIN uchun MFA majburiy emas | butun platformaning kaliti | M2 (1-bosqich) |
| 5 | O‘rta | `react-router` 8.4.0 va `tar` 7 advisory’lari | xavf past (SSR yo‘q; tar — o‘z arxivlarimiz) | react-router 8.5.1 (kichik); tar 8 — rejali |
| 6 | O‘rta (unumdorlik) | 150 FK indeksiz; asosiy sayt bo‘lagi 617 KB | o‘sish bilan sekinlashish; telefonda sekin ochilish | KI-82, KI-84 |

Kod darajasida **kritik dastur xatosi topilmadi**: build, typecheck, lint, barcha unit va E2E to‘plamlari o‘tdi (1.3).

## 7. Xavfsizlik

- Tasdiqlangan himoyalar: scrypt; sessiya tokenining faqat xeshi bazada; CSRF; CSP; SQL injection yo‘q (Drizzle
  parametrlari); har yo‘l avtomatik tekshiriladi (`route-security.test.ts`); maktablar RLS bilan (FORCE, 0 ta himoyasiz
  `school_id` jadvali); fayl turi mazmundan; AI va bot kalitlari faqat serverda (AI kalitlari shifrlangan); audit jurnali;
  2026-11-26 dagi penetratsion sinovda topilgan 7 zaiflik yopilgan (A ilova).
- Ochiq: KI-54 (APK imzosi), SUPER_ADMIN MFA majburiy emas (KI-69), parolni o‘zi tiklash yo‘q (KI-06), kirish cheklovi
  jarayon xotirasida (KI-05), advisory’lar (1.4), joylashuvni ko‘rishning har biri auditda emas (M14).
- Yangi modullar uchun majburiy: bolalar chatlari va SOS — moderatsiya, shikoyat, saqlash siyosati; joylashuv tarixi —
  muddat va kirish auditi; Device Center — MFA va ko‘rish auditi.

## 8. Database holati

3-bo‘lim M21 dagi o‘lchovlar. Barcha 48 migratsiya qo‘shuvchi; shu bosqichda: **0046** (`location_shares`: `gps_state`,
`gps_state_at`, `last_contact_at`, CHECK) va **0047** (`school_applications.country_code`, CHECK, eski yozuvlar uchun
«UZ»). Takrorlangan yoki noto‘g‘ri sxema topilmadi; yagona sezilarli qarz — indeksiz tashqi kalitlar (KI-82).

## 9. Android va iOS

Android — M6 (ishlaydi, fayl yuklash va push yo‘q, imzo kaliti — egasi); iOS — M7 (native yig‘ma BLOCKED: Apple va Expo
akkauntlari). Mobil ilova WebView emas (WebView faqat jonli xona va YouTube’da) — prompt talabiga mos.

## 10. Telegram botlar

M20. Ishlaydi; haqiqiy Telegram bilan bu muhitda tekshirib bo‘lmaydi; production’da webhook rejimi.

## 11. AI

M8 (chat), M9 (ovoz), M18 (Doctor). To‘rt provayder, kalitlar serverda, oqimli javob, tarix, limitlar. Multimodal va
server TTS yo‘q. «Ziyo» → «GLOBAL MAKTAB AI» — M1.

## 12. O‘qituvchi va sinflar tizimi

M3: o‘qituvchi hozir faqat **o‘ziga biriktirilgan** sinflar bilan ishlaydi; maktabning istalgan sinfini ko‘rish va
«Sinflar» sahifasi yo‘q.

## 13. Chat va aloqa tizimi

M11 (1:1 matnli chat; o‘quvchilar uchun yopiq; guruhlar va fayllar yo‘q), M12 (Support Center — tayyor, v28 bilan
saytga), M19 (push yo‘q), Telegram bildirishnomalari ishlaydi.

## 14. Takrorlangan kod va texnik qarz (2.1-bo‘limning 6–8-bandlari)

- **Avtomatik dublikat skaneri ishga tushirilmadi**: `npx jscpd` (npm’dan yuklab ishga tushirish) bu muhitning
  avtomatik rejimi tomonidan to‘xtatildi. Quyidagilar kodni o‘qib topilgan:
  - `distanceM` — `services/location.ts` va `services/school-zone.ts` da alohida;
  - `accuracyLevel` / `fitZoom` — sayt (`components/Location.jsx`) va ilova (`components/TileMap.tsx`) da alohida;
  - sayt `fullPhone` endi core’dagi `normalizeIntlPhone` ni ishlatadi (shu bosqichda bir manbaga keltirildi).
- **Ishlatilmayotgan fayl** (import grafi bo‘yicha, 607 fayl tekshirildi): `mobile/src/lib/upload.ts` (o‘lik kod — M6).
  Qolgan «topilganlar» — Metro platforma fayllari (`*.web.tsx`), vitest `global-setup.ts`, `new URL()` bilan yuklanadigan
  `tick.worker.js` — ishlatiladi.
- Texnik qarz: KI-82 (indekslar), KI-84 (bo‘lak hajmi), bitta jarayonli xotira holatlari (KI-05, KI-17, KI-33),
  Expo SDK 57 → 58 (KI-42), tar 7 (KI-63), tarjima paketlari ~5 %.

## 15. Usul — qanday o‘lchandi

| Nima | Buyruq / usul |
|---|---|
| Hajm | `os.walk` + qatorlar soni (`node_modules`, `dist`, `shots` siz) |
| Git | `git branch -a`, `git rev-list --count HEAD`, `git ls-remote --heads origin` |
| Yo‘llar | `server/src/routes/*.ts` dagi `app.get/post/put/patch/delete(` — **432** (27 fayl + `app.ts` da 2); `requireRole` — 277 |
| Database | barcha migratsiyalar qo‘llangan sinov bazasida `pg_tables`, `pg_class.relrowsecurity/relforcerowsecurity`, `pg_policies`, `information_schema.table_constraints`, `pg_indexes`, `pg_enum`; indeksiz FK — `pg_constraint` × `pg_index` |
| Menyular | `web/src/components/AppShell.jsx` dagi rol ro‘yxatlari |
| Advisory’lar | `npm audit --omit=dev --json` (ildiz va `mobile/`) |
| Ishlatilmagan fayllar | o‘z import grafi skripti (nisbiy va `@m28/*` importlar) |
| Modul mavjudligi | `grep` (masalan SOS: `\bsos\b`, `tel:102`; push: `PushManager`, `expo-notifications`) |

Tekshirib bo‘lmagani: haqiqiy telefonlar (Android, iPhone), haqiqiy Telegram, haqiqiy AI kalitlari, production bazasi
ichidagi ma’lumotlar (sirlar o‘qilmaydi), avtomatik dublikat skaneri (14-bo‘lim).

---

## A ilova. Penetratsion sinov (2026-11-26)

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
