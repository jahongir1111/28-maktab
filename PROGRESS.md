# 28-MAKTAB — ish jurnali (PROGRESS)

Har bosqich oxirida yoziladi: nima haqiqatan qilindi, qaysi buyruqlar ishga tushirildi va natijasi. Rejalar —
`IMPLEMENTATION_PLAN.md`, holatlar — `AUDIT.md`.

## CHECKPOINT — 2026-12-16 (kech), 30-bosqich: Telegram darajasidagi chat (o‘quvchilar, guruhlar, sinf chatlari, media, «Maxfiy chat», moderatsiya) va AI sahifasi dizayni — VERIFIED (saytda, v30 joylandi 14:22)

- So‘rov (egasi, 09:23–13:11): «chat tizimini qilmabsan, hammasini to‘g‘rilab ber»; «dizaynlari buzilib ketyapti… chat
  tizimini, yashirin chatni va o‘quvchilar uchun ham chat tizimini»; master prompt qayta yuborildi (§11–§17: chat,
  media, profil, Stories, GIF, «Maxfiy chat», ruxsatlar); «tayyor».
- Qarorlar (egasiga aytildi): o‘quvchilar chatda — faqat o‘z maktabida, o‘quvchi ↔ o‘quvchi, o‘z ota-onasi, o‘z sinfi
  o‘qituvchisi, ma’muriyat; o‘quvchining xodim bilan shaxsiy yozishmasini ota-onasi faqat o‘qiydi (ikkala tomonga
  yozuv); «Maxfiy chat» faqat kattalar uchun, o‘quvchi suhbati va sinf chati hech qachon (KI-86 yangilandi); xodim +
  bitta o‘quvchi «guruhi» ochilmaydi. Keyinga: Stories (KI-89), maktablararo direktor guruhlari (KI-90), GIF qidiruvi
  (KI-91, kalit), ilovada yangi chat ekranlari (KI-92), iPhone’da webm ovoz (KI-93).
- Qilindi (CHANGELOG «2026-12-16 (kech)»): migratsiyalar `0049_chat_v2`, `0050_chat_video` (faqat qo‘shuvchi, 6 yangi
  jadval RLS + FORCE); `services/chat.ts` qayta yozildi, `chat-profile.ts`, `chat-moderation.ts`; `/api/chat/*`,
  `/api/admin/chat/reports*`, `/api/platform/chat/reports*`; sayt: `pages/Chat.jsx` + `pages/chat/*` (ro‘yxat, suhbat,
  yozish maydoni, oynalar), `ChatReports.jsx` (direktor «Chat shikoyatlari», egasi «Chat moderatsiyasi»), `chat.css`;
  o‘quvchi menyusida chat; bot media yorliqlari; AI sahifasi qisqa oynada (894×495) — `.enter` `backwards`, AI sahifasi
  kirishi faqat shaffoflik, balandliklar ekranga moslashadi.
- Holat: **TESTED** (TEST_REPORT 47) — unit RLS (core 180, server 331, bot 68, web 9, ilova 1) va forced (330 + 1),
  build/typecheck/lint, `e2e:chat` 79/0, `e2e:ai` 23/23, smoke 108, `e2e:mobile` 223/0, `e2e:live` 99/0,
  `e2e:modules` 232/0. Saytga chiqishdan oldin 6 ta xato topilib tuzatildi (video turi 0050, media xabarida
  commit’dan oldingi e’lon, «Hammasi» papkasi, sinf almashganda eski sinf chati, sarlavhada farzand nomi, shikoyat
  qilingan fayl).
- Oraliq ZIP egasiga yuborildi: `28-maktab-hammasi_23.zip` (commit `3d8be6c`, testlar tugashidan oldin).
- Tayyor (2026-12-16 14:15): commit `da21ca6` push qilindi; `m28-yangilanish-30.zip` (88 fayl, `e644b481…`; v26
  daraxti + ZIP serverdagidek yig‘ildi: core, server, bot, web — 0), `m28-deploy30.sh` (`9728f4f9…`), SHA256SUMS,
  README → `sayt-yangilanish` `2cb6efd`; GitHub’dagi nusxalar SHA bilan tekshirildi; yuklash parchasi
  `/tmp/upload-deploy30.js`. Egasiga yuborildi: `m28-yangilanish-30.zip`, `28-maktab-hammasi_24.zip` (`1f59196b…`).
  Eskiz kabineti avval kirilmagan edi (saqlangan parol bilan men kirmayman) — egasi 14:20 da kirdi.
- **Saytga joylandi (2026-12-16 14:21–14:22, egasining brauzeridagi Eskiz SSO → cPanel; birinchi SSO urinishi cPanel
  kirish sahifasiga tushdi — parol kiritilmadi, ikkinchi urinish o‘tdi):** yuklash SHA bilan (ZIP 678 264 bayt, skript
  8 445); `~/m28-deploy30.log`: fayllar zaxirasi 88 (12 yangi), baza zaxirasi 2 356 971 bayt, 94 jadval (oldingisi
  2 317 665), PostgreSQL 13.23, MIGRATIONS 49 → 51, CORE/SERVER/BOT/WEB 0, SITE 200, NEW_SCHEMA t (6 jadval, `users.
  username`, `kind`, `reply_to_id`, `video` tekshiruvda), CHAT_FORCED 6 × true/true, CHAT_EXISTING direct=4 xabar=10
  (eski suhbatlar saqlangan), PLATFORM_CARD set=true on=false, BOT 200, CHAT_LIST/CHAT_HIDDEN/CHAT_REPORTS_ADMIN/
  CHAT_REPORTS_OWNER 401, PAYSET_OWNER 401, AI_OWNER 401, APPLY 200, INDEX = DIST = `index-Bp2PilGt.js`, CHUNKS chat=2
  chatreports=1. Zaxira: `m28-before30-20261216-142148`. Egasining sessiyasida: brauzer yangi versiyada
  (`index-Bp2PilGt.js`), menyuda «Chat moderatsiyasi», sahifa ochiladi (`/api/platform/chat/reports` 200, shikoyat 0),
  egasiga maktab chati 403 (qoida bo‘yicha); saytdagi `Assistant-D0iDWcRt.css` da `.assistant.enter{animation-name:
  fade-in}`, global `.enter` — `backwards`. Direktor/o‘qituvchi/o‘quvchi sessiyasi bilan saytda men kirmadim (ularning
  paroli) — bu yo‘llar `e2e:chat` da tekshirilgan.
- Next exact task: egasi saytda maktab hisobi bilan (direktor, o‘qituvchi yoki o‘quvchi) «Chat»ni ochib ko‘radi; keyingi
  chat bosqichi — mobil ilovada yangi chat ekranlari (KI-92) va Stories (KI-89); karta orqali to‘lov hali o‘chiq
  (PLATFORM_CARD on=false) — egasi «Karta to‘lovlari»da yoqadi.

## CHECKPOINT — 2026-12-16, 29-bosqich: Premium, to‘lovlar va AI provayderlari faqat SUPER_ADMIN’da; karta xatosi; pulni qaytarish — VERIFIED (saytda, v29 joylandi 09:21)

- So‘rov (egasi, 2026-12-15 17:33): ikki topshiriq — «28-MAKTAB GLOBAL — ULTIMATE AI, TELEGRAM DARAJASIDAGI CHAT VA
  SUPER_ADMIN PLATFORMASI» va «28-MAKTAB — GLOBAL SUPER_ADMIN, AI VOICE, PREMIUM VA GLOBAL CHAT INTEGRATSIYASI»
  («avval audit, qayta yozma, dublikat modul qilma, bajarilmaganni tayyor dema») + Telegram chat ro‘yxati skrinshoti
  (faqat dizayn namunasi).
- Reja (bosqichma-bosqich, har biri test va joylash bilan): **29** — SUPER_ADMIN: Premium, to‘lov, karta, AI
  provayderlari (shu checkpoint); **30** — muloyim bot matnlari (zona misoli), «Platformani kim yaratgan?» javobi faqat
  egasi tasdiqlagan matn bilan, AI ko‘rsatmalari; **31** — AI’ga rasm va fayllar (PDF, DOCX, XLSX, PPTX, rasm, kamera;
  serverda tekshiruv); **32** — Telegram darajasidagi chat (profil, sinf chatlari, guruhlar, media, reaksiya, tahrir,
  pin, qidiruv, arxiv); **33** — ovoz (server TTS, ovoz kutubxonasi, ovozli rejim; rozilik bilan klonlash) — kalit
  kerak (KI-87).
- Qilindi (CHANGELOG «2026-12-16»): bitta platforma kartasi (0048) — «karta noto‘g‘ri yuboriladi / yo‘qoladi» sababi
  (har maktabda alohida karta, bot faqat 28-maktabnikini yozardi) yo‘qotildi; to‘lov arizalari, chek, karta, tariflar,
  to‘lovlar, obunalar, integratsiyalar, Premium boshqaruvi, AI provayderlari/kalitlari → `/api/platform/…` (faqat
  SUPER_ADMIN), direktor menyusidan olib tashlandi (server 403); chek xabari va botdagi tasdiq — faqat egasiga;
  direktorda — «AI qoidalari»; **pulni qaytarish** (karta to‘lovi; sabab, Premium to‘xtaydi, sayt va bot xabari,
  tarix, audit); xabar matnlari muloyimroq; mobil ilovada qaytarilgan buyurtma qizil belgida.
- Holat:
  - **TESTED** (TEST_REPORT 46): unit (RLS va forced), `e2e:premium` 146/0, `e2e:ai` 22/22, `e2e:all-bots` 16/0,
    `e2e:location` 43/0, smoke 108, `e2e:mobile` 223/0, `e2e:live` 99/0, `e2e:modules` 232/0. Uchta eskirgan e2e
    kutilishi tuzatildi (Gemini zaxira modeli, maktab nomi «28-Maktab», «Telefon olgan vaqt») — kod xatosi emas.
  - **Saytda emas**: v27, v28 va v29 serverga joylanmagan — Eskiz’ga egasi o‘zi kirishi kerak (parolni men kiritmayman).
  - **Qarorlar**: «Maxfiy chat» (lupa → kod → yashirin suhbatlar) — qilinmaydi, bolalar xavfsizligi (KI-86); nom —
    egasi tanlaydi (KI-85); server ovozi — kalit kerak (KI-87); botda «Qaytarish» tugmasi yo‘q (KI-88).
- Bajarildi (2026-12-16): commit `581da44` + `3b2875a` push qilindi; GitHub Actions run 49715115647 — **APK 68**
  (`28-maktab-0.1.0-68-sinov.apk`, 66 118 409 bayt, SHA-256 `53df0c7a…87b7d5ec`, bundle’da `refunded`) — egasiga
  yuborildi. ZIP’lar: `m28-yangilanish-29.zip` (63 fayl, `f2503f84…`; v26 daraxti + ZIP serverdagidek yig‘ildi: core,
  server, bot, web — 0), `28-maktab-hammasi_22.zip` (`ca3b3125…`) — yuborildi. `sayt-yangilanish` (`7f90a15`): ZIP,
  `m28-deploy29.sh` (`33c139e8…`), SHA256SUMS, README; GitHub’dagi nusxalar SHA bilan tekshirildi. Yuklash parchasi:
  `/tmp/upload-deploy29.js`. Eskiz kabineti kirilmagan holatda (kirish sahifasi) — egasi o‘zi kiradi.
- **Saytga joylandi (2026-12-16 09:20–09:21, egasining brauzeridagi Eskiz SSO → cPanel):** yuklash SHA bilan
  (ZIP 520 497 bayt, skript 7 995); `~/m28-deploy29.log`: fayllar zaxirasi 63 (19 yangi), baza zaxirasi 2 317 665
  bayt, 91 jadval (oldingisi 2 222 554), MIGRATIONS 45 → 49, CORE/SERVER/BOT/WEB 0, SITE 200, NEW_SCHEMA t,
  SUPPORT_FORCED true/true, APPLICATIONS_COUNTRY UZ=4/4, **PLATFORM_CARD set=true on=false** (28-maktab kartasi
  ko‘chdi; karta orqali to‘lov avval ham o‘chiq edi — egasi «Karta to‘lovlari»da yoqadi), BOT 200, DOCTOR 401,
  GPS_STATUS 403 (CSRF — yo‘l bor), PAYSET_OWNER 401, AI_OWNER 401, PAYSET_OLD 404, APPLY 200, FLAGS_FONT 200,
  INDEX = DIST = `index-By3U0lCl.js` (lokal yig‘ish bilan bir xil). Zaxira: `m28-before29-20261216-092041`.
  Direktor sessiyasida tekshirildi: menyuda «Karta to‘lovlari», «Obuna va to‘lovlar» yo‘q, «AI qoidalari» bor;
  `/api/platform/{payment-settings,payment-requests,payments,ai}` — 403, eski `/api/admin/payment-settings`,
  `/api/admin/payments` — 404, `/api/admin/ai/policy` — 200. Egasining sahifalari egasi kirganda ko‘rinadi
  (egasining paroli bilan men kirmayman).
- Next exact task: egasi SUPER_ADMIN bilan kirib «Karta to‘lovlari» → kartani tekshirib «yoqilgan» qiladi → 30-bosqich.
- Eski reja (bajarildi): o‘zgarishlar git’ga (`claude/ilova-22`; mobil o‘zgarish — APK yig‘iladi) → `m28-yangilanish-29.zip`
  (runtime fayllar `git diff 96a9a61..HEAD`, testsiz) va `m28-deploy29.sh` → `sayt-yangilanish` → egasi «kirdim» desa:
  cPanel (Eskiz SSO) → yuklash → `nohup bash ~/m28-deploy29.sh` → `~/m28-deploy29.log`da TAMOM (NEW_SCHEMA t,
  PLATFORM_CARD set/on, PAYSET_OWNER 401, AI_OWNER 401, INDEX = DIST) → saytda egasining «To‘lov so‘rovlari» va karta →
  30-bosqich.

## CHECKPOINT — 2026-12-15 (kech), 28-bosqich: GPS aniqligi, arizada barcha davlatlar, GLOBAL MAKTAB to‘liq auditi — TESTED (shu muhit; haqiqiy telefon va saytga v28 — keyingi qadam)

- So‘rov (egasi, 11:00 va 15:19 da bir xil): «GLOBAL MAKTAB» master prompti («HOZIRCHA KOD YOZISHNI BOSHLAMA… avval
  to‘liq audit… men tasdiqlamagunimcha katta kod o‘zgarishlarini boshlama») + o‘zining ikki aniq talabi: «CRITICAL
  REQUIREMENT — REAL GPS LOCATION ACCURACY» va «ARIZA QOLDIRISH — BARCHA DAVLATLAR RO‘YXATI» («ishlayotgan ariza
  topshirish tizimini buzma»).
- Qilindi (CHANGELOG «2026-12-15 (kech)»):
  - **GPS:** telefon → backend → baza → API → xarita zanjiri tekshirildi; 5 sabab topilib tuzatildi (`AUDIT.md` M14,
    `ARCHITECTURE.md` 6-bo‘lim): Android «Balanced» nuqtalari, qurilma vaqti yo‘qligi, saytning IP taxmini, Telegram
    statik nuqtasi, belgining 1 px siljishi va aniqlikka mos bo‘lmagan masshtab. Mock va (0,0) rad, GPS va aloqa holati,
    «Taxminiy hudud». Migratsiya 0046.
  - **Davlatlar:** 250 ta ISO 3166-1, bayroq/nom/kod, qidiruv, telefon kodi davlatga moslashadi, `country_code` bazada,
    eski forma ishlaydi. Migratsiya 0047 (eski «O‘zbekiston» yozuvlariga `UZ`).
  - **Audit:** `AUDIT.md` (23 modul × 14 band, o‘lchangan raqamlar), `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`
    (Phase 0–9, egasining 11 qarori D1–D11), `KNOWN_ISSUES.md` (KI-80…KI-84; KI-02/03/04/16/76 yangilandi).
    Avtomatik dublikat skaneri (`npx jscpd`) muhitning avtomatik rejimi tomonidan to‘xtatildi — dublikatlar kodni o‘qib
    yozildi.
- Holat (master prompt §29 belgilari):
  - **TESTED**: GPS (emulyatsiya qilingan GPS, e2e 43/0), davlatlar (e2e 27/0), barcha to‘plamlar (TEST_REPORT 45).
  - **VERIFIED emas**: GPS — haqiqiy telefonda 8 stsenariy (KI-80); yangi APK kerak (GitHub Actions push bilan yig‘adi).
  - **NOT STARTED** (egasi tasdiqlashini kutadi): GLOBAL MAKTAB brendi, SOS, push, o‘qituvchining «Sinflar» tizimi,
    messenger guruhlari, server TTS, AI’ga fayllar va boshqalar — `IMPLEMENTATION_PLAN.md`.
- Muhim: hosting 01.01.2027 da tugaydi (KI-83) — to‘lovni egasi qiladi.
- Bajarildi (16:05): commit `048405d` push qilindi; GitHub Actions run 49523565472 — **APK 67** (`ilova-apk`,
  `28-maktab-0.1.0-67-sinov.apk`, 66 118 393 bayt, SHA-256 `c48a4f38…63ae88`; bundle’da `location/push/status` va
  «Taxminiy hudud» bor) — egasiga yuborildi. ZIP’lar: `28-maktab-hammasi_21.zip`, `m28-yangilanish-28.zip`
  (41 fayl, `78e3a8f7…`) — yuborildi; `sayt-yangilanish` shoxobchasida ZIP va `m28-deploy28.sh` (`73370fa0…`).
  Saytga joylash **qilinmadi**: Chrome yon paneli suhbatga ulanmagan edi. Yuklash parchasi tayyor:
  `/tmp/upload-deploy28.js` (cPanel tabida: GitHub’dan ikkala fayl, SHA-256 tekshiruvi, Fileman’ga yuklash).
- Next exact task: o‘zgarishlarni git’ga (`claude/ilova-22`, APK yig‘ilishi boshlanadi) → `m28-yangilanish-28.zip`
  (v27 + v28, runtime fayllar `git diff 96a9a61..HEAD`) va `m28-deploy28.sh` → cPanel (Eskiz SSO) → `nohup bash
  ~/m28-deploy28.sh` → `~/m28-deploy28.log`da TAMOM (NEW_SCHEMA t, SUPPORT_FORCED t/t, GPS_STATUS 401, APPLY 200,
  FLAGS_FONT 200, INDEX = DIST) → saytda ariza sahifasi va ota-ona xaritasi → yangi APK’ni egasiga yuborish →
  egasining tasdig‘i bilan Phase 1.

## CHECKPOINT — 2026-12-15, 27-bosqich: «Eng katta administrator bilan aloqa» va Global Support Center — VERIFIED (shu muhit; saytga v27 — keyingi qadam)

- v26 saytga qo‘yildi (2026-12-15 09:57; zaxira `m28-before26-20261215-095709`, baza 2 222 554 bayt, `pg_restore` ro‘yxati
  91; SITE/BOT/IPHONE/PLANS 200, DOCTOR 401, INDEX = DIST). Egasining tabida: `/api/public/plans` 200, ovoz tugmasi bundle’da.
- So‘rov (egasi, «GLOBAL SUPER_ADMIN CHAT»): har profilda «Eng katta administrator bilan aloqa»; egasida kuchli Global
  Support Center — turlar, holatlar, muhimlik, ichki izoh, qidiruv/filtrlar, real vaqt, o‘qilgan/o‘qilmagan, qayta
  yuborish va takrorsiz saqlash, fayllar, AI yordamchi (o‘zi yubormaydi), maktablararo maxfiylik, audit.
- Qilindi (CHANGELOG «2026-12-15»): baza (`support_tickets`, `support_messages`, `0045_support.sql`), xizmat
  `services/support.ts`, API `routes/support.ts` (foydalanuvchi: 8 yo‘l; egasi: 7 yo‘l), sahifalar `pages/Support.jsx`,
  `pages/platform/SupportCenter.jsx`, `styles/support.css`, menyu va nishonchalar (`AppShell.jsx`), jonli yangilanish
  (`live.js`, hodisa `support`), egasiga bildirishnoma havolasi (`platform-alerts.ts` `link`).
  Tuzatishlar: «Maktablar» yiqilishi (kesh kaliti shakli), «Xabarnomalar» sinflari, eski chunk — bir marta yangilash,
  chet skript xatolari Doctor’ga tushmaydi, egasining yuqori paneli uslublari (`CommandPalette.jsx` → `control.css`).
- Holat:
  - **WORKING**: barcha tekshiruvlar (TEST_REPORT 44) — yangi e2e 82/0, server testlari RLS va forced rejimda.
  - **PARTIAL**: Telegram’ga javob xabari — umumiy bildirishnoma yo‘li (bot jarayoni, Telegram ulagan foydalanuvchilar)
    orqali; bu bosqich e2e’sida Telegram yetkazilishi tekshirilmagan. Botning o‘zida murojaatga javob yozish — yo‘q.
  - **NOT_IMPLEMENTED**: mobil ilovaning o‘z ekrani (hozir ilovadagi sayt sahifasi orqali); fayllarni sudrab tashlash.
- Serverga yuklandi (2026-12-15, cPanel Fileman, sha256 tekshirildi): `~/m28-yangilanish-27.zip` (5cb19837…),
  `~/m28-deploy27.sh` (34aea46b…). Ishga tushirilmagan — brauzer ilovasi suhbatdan uzildi.
- Next exact task: cPanel → Terminal: `bash -n ~/m28-deploy27.sh && (nohup bash ~/m28-deploy27.sh > /dev/null 2>&1 &) ;
  echo started27` → `~/m28-deploy27.log`da TAMOM (SUPPORT_TABLES t, SUPPORT_FORCED …=t/t, SUPPORT_USER 401,
  SUPPORT_OWNER 401, INDEX = DIST) → saytda Doctor’dagi 3 ta tuzatilgan xatoni «hal qilindi» deb belgilash →
  28-bosqich (til arizalari).

## CHECKPOINT — 2026-12-10 (kech), 26-bosqich: Ziyo AI ovozli o‘qish — VERIFIED (shu muhit; saytga v26 — keyingi qadam)

- So‘rov (egasi): «ZIYO AI — SMART VOICE READER… barcha AI javoblarida matnni ovoz chiqarib o‘qib beradigan maxsus
  tugma… bitta bosish — ovoz boshlanadi, gapirayotganida yana bitta bosish — to‘xtaydi… bir vaqtda faqat bitta ovoz».
  Shu xabarga yana 3 ta topshiriq biriktirilgan: Global Control Center, tillar va til arizalari, SUPER_ADMIN chati.
- Qilindi (CHANGELOG «2026-12-10 (kech)»): `lib/markdown-parse.js` (chat parseri alohida, `markdown.jsx` undan
  foydalanadi), `lib/speech-text.js` (nima o‘qiladi, til, ovoz), `lib/speech.js` (Web Speech API, bitta ovoz, gapma-gap,
  ajratish, xatolar), `components/SpeakButton.jsx` (tugma va «Ovoz sozlamalari»), `styles/speech.css`; tugma —
  `Assistant.jsx`, `PlatformAi.jsx` (4 joy), `ZiyoMaterial.jsx`.
- Holat:
  - **WORKING**: barcha tekshiruvlar (TEST_REPORT 43) — yangi e2e 37/0 (ovoz dvigateli yozib oluvchi o‘rinbosar bilan).
  - **PARTIAL**: haqiqiy ovoz sifati va o‘zbekcha ovoz mavjudligi — foydalanuvchi qurilmasiga bog‘liq (KI-76).
  - **NOT_IMPLEMENTED**: mobil ilovada (Expo, `expo-speech`) — keyingi APK.
- Keyingi bosqichlar (tekshirildi — nima bor, nima yo‘q):
  - 27: **Global SUPER_ADMIN chati / Support Center** — yo‘q (maktab ichidagi chat bor, `/api/chat`; real vaqt
    `/api/events` bor).
  - 28: **Til arizalari** — yo‘q («Yangi til taklif qilish», ariza raqami, holatlar, takrorlar, audit); tillar katalogi
    (265), maktab tillari, profilda tanlash, egasining «Tarjimalar» bo‘limi — bor.
  - 29: **Control Center qolgani** — maktablar reytingi (metodika bilan), maktab bo‘yicha jonli foydalanuvchilar
    (bugun/7/30 kun), hisobotlar (CSV/XLSX/PDF), server CPU/RAM/disk; KPI, 14 kunlik grafiklar, faoliyat lentasi,
    Doctor, katalog tuzatishlari, xatolar — bor.
- Next exact task: brauzer ulanganda — cPanel SSO → `m28-yangilanish-26.zip` (v25 + v26) va `m28-deploy26.sh` →
  `nohup bash ~/m28-deploy26.sh` → jonli tekshiruv (SUPER_ADMIN’da `/api/public/plans` 200, Ziyo javobida ovoz
  tugmasi) → 27-bosqich.

## CHECKPOINT — 2026-12-10 (kun), 25-bosqich: saytga v24; ochiq sahifalar SUPER_ADMIN uchun, tarjima qilingan sahifa — VERIFIED (shu muhit; v25 saytga — keyingi qadam)

- So‘rov (egasi): «domen yozib kirgan odam uchun 28-Maktab bo‘lib turmasligi kerak, 28-Global Maktab bo‘lib turishi
  kerak… (maktablar sahifasi) nima uchun bunaqa bo‘lib turibdi, shuni to‘g‘rilab ber».
- Saytga qo‘yildi (v24, 80 fayl): `~/m28-deploy24.sh` — fayllar zaxirasi `~/m28-before24-20261210-080653.tgz`, baza
  zaxirasi `.dump` (2 067 475 bayt, 87 jadval ma’lumoti, `pg_restore --list` va `pg_restore -f /dev/null` o‘tdi), core/
  server/bot/web yig‘ish — 0/0/0/0, `SITE 200`, `BOT 200`, `IPHONE 200`, `PLATFORM_FIELD 1`, `INDEX == DIST`.
  Jonli tekshiruv: sarlavha va H1 «28-Global Maktab…», `/api/platform/health` → `tenant.isolation = forced`,
  «Maktablar»da «Ajratish baza darajasida yoqilgan», System Doctor 88 «Yaxshi», 28-Maktab ma’lumotlari joyida (1 367 /
  73 / 755).
- Doctor ko‘rsatgan va tuzatilgan (bu muhitda): `/api/public/plans` platforma rejimida 500; tarjima qilingan /login
  yiqilishi; bosh sahifadagi 404 so‘rov; `route-security`dagi unutilgan manzil.
- Holat:
  - **WORKING**: barcha tekshiruvlar (TEST_REPORT 42); yangi `public-site.test.ts` tuzatishsiz yiqiladi (500), tuzatish
    bilan o‘tadi.
  - **PARTIAL**: v25 (6 fayl, `m28-yangilanish-25.zip`, `m28-deploy25.sh` — zaxira endi `app.platform=on` va
    `--enable-row-security` bilan) — saytga hali qo‘yilmadi (brauzer ulanishi uzildi).
  - **OPEN**: KI-72 (e2e «Hozir onlayn» 3/4) — avvalgidek.
- Next exact task: cPanel’ga SSO → `m28-yangilanish-25.zip` va `m28-deploy25.sh`ni Fileman orqali yuklash →
  `nohup bash ~/m28-deploy25.sh` → `m28-deploy25.log` (DB_BACKUP ok, 0/0/0/0, SITE/BOT 200, APPS_FIELD 1, PLANS 200) →
  SUPER_ADMIN sessiyasida `/api/public/plans` 200 → Doctor’dagi 2 ochiq xatoni «Hal qilindi».

## CHECKPOINT — 2026-12-10, 24-bosqich: Google Play’ga tayyorgarlik — PARTIAL (AAB egasining imzo kalitini kutadi)

- So‘rov (egasi): «endi qanday Play Market’ga qo‘yaman».
- Qilindi: Play versiyasi (`mobile/app.config.ts` `PLAY`, `mobile/src/lib/store.ts`, `mobile/plugins/play-store.js`,
  `backgroundLocation.ts`, `premium.tsx`, `telegram.tsx`, `more.tsx`, `features.tsx`); hamma Android yig‘ishida
  `SYSTEM_ALERT_WINDOW` bloklandi; workflow — `ikkalasi` AAB’ni Play rejimida alohida yig‘adi (`…-play.aab`);
  `docs/GOOGLE_PLAY.md` (yo‘riqnoma, matnlar, Data safety); `mobile/store/play-assets.mjs` (belgi, banner,
  8 skrinshot); saytda `/privacy#hisobni-ochirish`; ilovadagi eski domen satrlari.
- Holat:
  - **WORKING**: Play/APK rejimlari `expo config` bilan, Play manifesti `expo prebuild` bilan tekshirildi; mobil `tsc`,
    mobil web e2e 223/0; store rasmlari yasaldi (o‘lchamlari Play talabiga mos).
  - **PARTIAL**: AAB — egasi Play Console hisobini ochishi va imzo kalitini GitHub sirlariga qo‘shishi kerak; Play
    versiyasining o‘zi (Android’dagi `PLAY_STORE` shartlari) telefonda sinalmagan.
  - **NOT_IMPLEMENTED**: Google Play Billing (Play ichida Premium sotish); Play’da yopiq ilovadan joylashuv.
- Next exact task: egasi sirlarni qo‘shgach — Actions → «Ilova — yig‘ish» → `aab` (shoxobcha `claude/ilova-22`) →
  AAB’ni tekshirish (manifest: `REQUEST_INSTALL_PACKAGES`, fon joylashuvi yo‘q) → Play Console’da yopiq sinov.
  Sayt hamon `m28-yangilanish`ni kutadi (endi v24).

## CHECKPOINT — 2026-12-09 (kech), 23-bosqich: Android APK va iPhone o‘rnatish fayli — VERIFIED (shu muhit; sayt — egasining faylini kutadi)

- So‘rov (egasi): «shuni serverda ishlaydigan qilish kerak va ilovasini faylini tashlab ber — Android uchun alohida va
  iPhone uchun alohida bo‘lsin, hamma funksiyasi juda zo‘r ishlashi kerak».
- Qilindi:
  - GitHub `jahongir1111/28-maktab`: yangi shoxobcha `claude/ilova-22` (main’ga tegilmadi) — 22-bosqichgacha to‘liq
    loyiha (main 2026-11-18 holatida edi; PR #3 qo‘shgan qatorlar mahalliy daraxtda borligi tekshirildi);
    «Ilova — yig‘ish»: standart sayt manzili `https://28-globalmaktab.uz` (`wifi` — Wi-Fi’dan topish), `claude/**`
    push APK yig‘adi va `ilova-apk` shoxobchasiga 45 MB bo‘laklarda qo‘yadi (bu muhitdan Actions sahifasi ochilmaydi,
    `gh` tokeni yaroqsiz — git esa ishlaydi).
  - iPhone: `iphoneProfile()` (`services/app-release.ts`) va `GET /api/public/app/iphone.mobileconfig`; tayyor fayl
    `28-global-maktab-iphone.mobileconfig` (https://28-globalmaktab.uz uchun).
  - Bosh sahifa «Mobil»: Android va iPhone kartochkalari (`Home.jsx`, `home.css`).
  - Hujjatlar: `docs/ILOVA.md`, CHANGELOG, FEATURE_STATUS, TEST_REPORT 40.
- Holat:
  - **WORKING**: iPhone profili (server testi, qurilgan server, `plistlib`); bosh sahifa kartochkalari (skrinshot);
    mobil TypeScript va Android JS to‘plami (Hermes) mahalliy.
  - **WORKING**: APK №65 — GitHub Actions (ish 48329212171) yig‘di, `ilova-apk`dan olindi, SHA-256 va manifest
    tekshirildi (`uz.maktab28.app`, 0.1.0, 63 MB, `https://28-globalmaktab.uz`), egasiga yuborildi (TEST_REPORT 40).
  - **PARTIAL**: saytga qo‘yish — egasi `m28-yangilanish-23.zip`ni chatga biriktirishini kutadi; APK sinov kaliti bilan
    imzolangan (o‘z kalit — egasining `ANDROID_KEYSTORE_*` sirlari).
  - **NOT_IMPLEMENTED**: native iPhone ilovasi (App Store/TestFlight) — Apple Developer (yiliga 99 USD) va `EXPO_TOKEN`
    faqat egasi tomonidan; haqiqiy iPhone/Android telefonda sinov.
- Next exact task: `git ls-remote origin refs/heads/ilova-apk` → `git fetch` → bo‘laklarni birlashtirish →
  `sha256sum -c` → APK manifestini o‘qish (paket `uz.maktab28.app`, versionCode) → egasiga yuborish; so‘ng sayt (80 fayl,
  `/home/claude/tools/files19-23.txt`).

## CHECKPOINT — 2026-12-09, 22-bosqich: ko‘p maktab umumiy hostingda (FORCE RLS, `m28_app` rolisiz) — VERIFIED (shu muhit; saytga qo‘yish — keyingi qadam)

- So‘rov (egasi, `28-globalmaktab.uz/app/schools`dan): «Baza maktablarni ajrata olmaydi (m28_app roli yo‘q) — faqat bitta
  maktab ishlaydi… shu ishlashi kerak hamma maktablar uchun… ariza qoldirganlarning hammasini qo‘shishim kerak».
- Sabab (tekshirildi): Eskiz cPanel PostgreSQL foydalanuvchisi rol yarata olmaydi → `m28_app` yo‘q → `single-school`:
  ikkinchi maktabni faollashtirish, direktor taklifi va maktab nusxasi rad etiladi.
- Qilindi (CHANGELOG «2026-12-09», `docs/MULTI_SCHOOL.md` 2- va 6-band, «Production»):
  - migratsiya `0044_forced_rls`: RLS yoqilgan har bir jadvalga `<jadval>_platform` siyosati (`app.platform = 'on'`) va
    `FORCE ROW LEVEL SECURITY`; egasi bo‘lmagan jadval o‘tkazib yuboriladi (sayt to‘xtamaydi, bitta maktab rejimida qoladi);
  - `db/index.ts`: uch rejim — `rls` / `forced` / `single-school`, avtomatik aniqlash; platforma ulanishi
    `app.platform = 'on'`, maktab ulanishi uni o‘chiradi; `schoolsIsolated()`;
  - `schools.ts`, `school-invites.ts`, `school-template.ts` — `schoolsIsolated()`; `platform.ts`, `system-doctor.ts` (FORCE va
    platforma siyosatini tekshirish va tuzatish), `backup.ts` + `scripts/backup.ts` (`--enable-row-security`,
    `PGOPTIONS`), `testing/global-setup.ts`; `routes/platform.ts` (izoh); web `Platform.jsx` (`isolated()`,
    `data-isolation`), `ControlCenter.jsx`;
  - testlar: `forced-isolation.test.ts` (yangi), `rls-coverage`, `control-center`, `multi-school` (rejimga qarab);
    `e2e/control-center.mts` (tekshiruv ulanishi platforma rejimida), `e2e/modules.mjs` (xato bo‘lsa sabab yoziladi);
  - hujjatlar: README, `docs/MULTI_SCHOOL.md`, KNOWN_ISSUES KI-71, KI-72, FEATURE_STATUS, TEST_REPORT 39.
- Holat jadvali:
  - **WORKING**: oddiy baza egasi bilan (superuser emas, `CREATEROLE`’siz) ko‘p maktab — API va baza darajasida ajratilgan;
    ariza → tasdiq → taklif/vaqtinchalik parol → faollashtirish; maktab nusxasi; zaxira va tiklash sinovi; Doctor tekshiruvi
    va «Jadvalga RLS» tuzatishi; `rls` rejimi avvalgidek.
  - **PARTIAL**: superuser yoki `BYPASSRLS` foydalanuvchida himoya ishlamaydi → sayt `single-school`da qoladi (atayin);
    qo‘lda psql/phpPgAdmin — jadvallar bo‘sh ko‘rinadi, `set app.platform = 'on'` kerak (KI-71).
  - **NOT_IMPLEMENTED**: — (bu bosqich doirasida yo‘q).
- Changed files: `packages/core/drizzle/0044_forced_rls.sql` (+ `meta/0044_snapshot.json`, `_journal.json`),
  `packages/core/src/{db/index.ts,services/{schools,school-invites,school-template,platform,system-doctor,backup}.ts,
  scripts/backup.ts,testing/global-setup.ts}`, `server/src/routes/platform.ts`, `web/src/pages/platform/{Platform,
  ControlCenter}.jsx`; testlar `server/src/test/{forced-isolation (yangi),rls-coverage,control-center,multi-school}.test.ts`,
  `e2e/{control-center.mts,modules.mjs}`; hujjatlar.
- Tests passed — TEST_REPORT 39-bo‘lim: server `rls` **301/301**, `forced` **300 + 1 o‘tkazildi**; core · bot ikkala
  rejimda **177 · 68**; e2e `control-center.mts` `forced` **77/77** va `rls` **77/77**; smoke **106/0**; modules **229/1**
  (KI-72 — 21-bosqich kodida ham bir xil, A/B bilan tasdiqlandi); typecheck, lint (613 fayl), production build.
- Not run: saytga qo‘yish; haqiqiy telefonlar; mobile to‘plami (mobil kod o‘zgarmadi).
- *Next exact task*: 19–22-bosqichlarni 28-globalmaktab.uz’ga qo‘yish — 77 fayl (`/home/claude/tools/files19-22.txt`,
  paket `m28-yangilanish-22.zip`): oldin baza nusxasi (`pg_dump`) va fayllar zaxirasi, keyin `~/m28-deploy12.sh`
  (yig‘ish → qayta ishga tushirish; migratsiyalar `0042`–`0044` server ishga tushganda o‘zi bajariladi), keyin
  `/app/schools`da `data-isolation="forced"`, bosh sahifada «28-Global Maktab», ariza qoldirgan maktablarni egasi bilan
  faollashtirish. Orqaga qaytarish: fayllar zaxirasi + `ALTER TABLE … NO FORCE ROW LEVEL SECURITY`.

## CHECKPOINT — 2026-12-08 (tun), 21-bosqich: Global Super Admin markazi, AI System Doctor, ko‘p maktabli arizalar va takliflar — VERIFIED (shu muhit; saytga hali qo‘yilmagan)

- So‘rov: «GLOBAL SUPER ADMIN PANEL — AI CONTROL CENTER» + ilova «GLOBAL SUPER ADMIN PANEL VA KO‘P MAKTABLI
  BOSHQARUV TIZIMI»: yagona SUPER_ADMIN paneli (barcha maktablar, arizalar, tasdiqlash/rad etish, alohida tenant va
  direktor hisobi, foydalanuvchi/obuna/faollik/tizim holati, ma’lumotlar ajratilishi); AI System Doctor (frontend,
  backend, API, PostgreSQL, server, kirish/ro‘yxatdan o‘tish, Telegram bot, tenant ajratilishi, sekin sahifa/API,
  ishlamayotgan funksiya, sozlama xatolari — sabab va tuzatish rejasi; aniqlash → tahlil → reja → xavfsizlik → test
  muhiti → egasi tasdig‘i → qo‘llash → qayta tekshirish → audit; zaxirasiz xavfli o‘zgarish yo‘q); AI Control Center
  bo‘limlari va AI bilan chat (haqiqiy log va monitoringdan); ultra-premium dizayn (Liquid Glass, 3D, animatsiya,
  kunduzgi/tungi, mobil); faqat bazadagi statistika; maktab kartasi va amallari; arizalar markazi (5 holat, sabab
  majburiy); direktorga bir martalik taklif; maktab nomi, logotipi va ranglari; xavfsizlik; «hech qanday soxta AI,
  statistika yoki demo yo‘q»; PARTIAL / NOT_IMPLEMENTED belgilansin.
- Avvalgi holat (audit): 19–20-bosqichda «Maktablar», «Arizalar» (3 holat), «Kirishlar», «AI yordamchi» (2 amal),
  «Platforma brendi» bor edi; maktab kodi, direktor bog‘lanishi, taklif, maktab tariflari, arxiv, umumiy boshqaruv
  sahifasi, diagnostika, sahifa tezligi o‘lchovi, maktab rangi yo‘q edi; arizachi holatni ko‘ra olmasdi.
- Qilindi (CHANGELOG «2026-12-08 (tun)», `docs/MULTI_SCHOOL.md` «Boshqaruv markazi va AI Control Center»):
  - baza: migratsiya `0043_control_center` — `schools.code/country/school_number/director_user_id/archived_at`,
    `archived` holati, `school_code_seq` (eski maktablarga kod: asosiy `MK0028`, qolganlari `MK1001…`), direktorlarni
    to‘ldirish, arizaga yangi maydonlar va `needs_info`, `school_invites` (RLS, siyosatsiz — faqat platforma),
    `school_subscriptions` (RLS, maktab siyosati), `doctor_fixes`, `school_settings.brand_color`, `m28_app` huquqlari;
  - core: `platform-insights.ts` (markaz ko‘rsatkichlari, 14 kunlik qatorlar, qidiruv), `school-invites.ts`,
    `school-subscriptions.ts`, `system-doctor.ts` (10 soha tekshiruvlari, ball, 7 tuzatish katalogi, chat),
    `platform.ts` (kuzatish tokeni, savol/javob, yangi maydonlar), `schools.ts` (karta, tahrirlash, direktor, arxiv),
    `users.ts` (direktori yo‘q maktabning birinchi ADMIN’i — direktor), `branding.ts` (maktab rangi), `reminders.ts`
    (`runJobNow`), audit yorliqlari;
  - server: markaz, qidiruv, doctor (tekshiruv, savol, izoh, xatolar tarixi, tuzatishlar: taklif/sinov/qo‘llash/qayta
    tekshirish/rad), maktab kartasi, takliflar, tariflar, ochiq kuzatish va taklif yo‘llari (`no-store`),
    `POST /api/client-metrics` + `PageMetrics`, so‘rov metrikasida «ishlamayotgan yo‘llar», maktab rangi;
  - web: `ControlCenter.jsx` (ko‘rsatkichlar, SVG grafiklar, Three.js tizim yadrosi + CSS zaxira), `PlatformAi.jsx`
    («AI Control Center»), `SchoolDetail.jsx`, `CommandPalette.jsx` (Ctrl/⌘ K, bildirishnomalar markazi),
    `charts.jsx`, `styles/control.css`; ochiq `/ariza/:token` va `/taklif/:token` sahifalari, kengaytirilgan ariza
    shakli; `lib/vitals.js`; «Maktab rangi»; ikki bosqichli tasdiq tugmasi (`ConfirmButton`) brauzer `confirm()`
    o‘rniga; egasining sahifalari alohida yuklanadi (asosiy to‘plam 657 → 611 kB).
- Holat jadvali:
  - **WORKING**: SUPER_ADMIN markazi (haqiqiy sonlar, grafiklar, qidiruv, bildirishnomalar); arizalar 5 holat,
    savol-javob, kuzatish sahifasi; tasdiqlash → maktab + kod → taklif yoki vaqtinchalik parol → faollashish; maktab
    kartasi (tahrirlash, direktor, to‘xtatish/qayta yoqish, arxiv/qaytarish, tarix); maktab tariflari (qo‘lda qayd,
    RLS); AI System Doctor (tekshiruvlar, ball, katalog tuzatishlari sinov → tasdiq → qo‘llash → qayta tekshirish →
    audit; xavfsizlik tuzatishi faqat yangi zaxiradan keyin); chat (bepul AI yoki qoidalar, shaxsiy ma’lumotsiz);
    sahifa tezligi o‘lchovi; maktab rangi (sayt kabineti); kunduzgi/tungi, telefon/planshet/kompyuter.
  - **PARTIAL**: «ishlamayotgan tugma»ni Doctor faqat brauzer xatosi yoki 4xx/5xx orqali biladi (KI-68); maktab rangi
    mobil ilova va PDF’da yo‘q (KI-70); SUPER_ADMIN 2FA bor, lekin majburiy emas — Doctor ogohlantiradi.
  - **NOT_IMPLEMENTED**: taklifni SMS/email bilan avtomatik yuborish (havola — nusxa, Telegram/SMS ilovasi yoki
    kuzatish sahifasi); maktab tariflari uchun onlayn to‘lov; maktabni butunlay o‘chirish (atayin — arxiv); AI’ning
    dastur kodini o‘zi o‘zgartirishi (atayin — faqat katalog tuzatishlari) (KI-69).
- Changed files: `packages/core/src/{db/schema.ts,services/{platform,platform-insights,school-invites,
  school-subscriptions,system-doctor,schools,school,users,branding,access,audit,director,live-relay,reminders,
  school-template,platform-assistant}.ts,testing/db.ts}`, `packages/core/drizzle/0043_control_center.sql` (+journal,
  snapshot); `server/src/{metrics.ts,auth/session.ts,routes/{platform,admin,auth,monitoring,seo}.ts}`; `web/src/{App.jsx,
  main.jsx,components/{AppShell,CommandPalette,SystemCore,charts,SiteBrand,ui,HeroCrest}.jsx,three/systemCore.js,
  lib/{vitals,format}.js,lib/{brand,i18n}.jsx,i18n/uz-Cyrl.json,pages/Public.jsx,pages/platform/{ControlCenter,
  PlatformAi,SchoolDetail,Platform}.jsx,styles/{control,app,modules,platform}.css}`; testlar
  `server/src/test/{control-center (yangi),branding,rls-coverage,route-security}.test.ts`, `e2e/{control-center.mts
  (yangi),owner-branding.mts,modules.mjs}`, `package.json` (`e2e:owner`, `e2e:control-center`); hujjatlar.
- Tests passed — TEST_REPORT 38-bo‘lim: core · server · bot **177 · 296 · 68**; e2e `control-center.mts` **77/77**,
  `owner-branding.mts` **62/62**, smoke **106/0**, modules **230/0 (bir yurishda «onlayn 3/4» — mobil to‘plam yig‘ilayotgan paytda; tinch qayta yurishda o‘tdi)**, mobile **223/0**; typecheck, lint (612 fayl),
  production build.
- Not run: haqiqiy telefonlar; **saytga qo‘yish** — egasining aniq ruxsatini kutyapti (19–21-bosqichlar, 68 fayl,
  deploy paketi tayyor: `/home/claude/tools/hunks.json`, ro‘yxat `/home/claude/tools/files19-21.txt`).
- *Next exact task*: egasi ruxsat bersa — 19–21-bosqichni 28-globalmaktab.uz’ga qo‘yish (hunks → Fileman, SHA tekshiruv,
  `~/m28-deploy11.sh`; migratsiya `0042`, `0043` server ishga tushganda o‘zi bajariladi), keyin jonli tekshiruv:
  `/app` boshqaruv markazi, `/api/platform/doctor` 401 begonaga, ariza → kuzatish havolasi.

## CHECKPOINT — 2026-12-08 (kech), 20-bosqich: platforma nomi va maktab nomi/logotipi ajratildi — VERIFIED (shu muhit; saytga hali qo‘yilmagan)

- So‘rov: «28-MAKTAB — MAKTAB NOMI VA LOGOTIPINI BOSHQARISH»: bosh sahifa (28-globalmaktab.uz) doimo «28-Global
  Maktab», uni faqat SUPER_ADMIN o‘zgartiradi (direktor, ADMIN, o‘qituvchi, o‘quvchi, ota-ona — yo‘q); direktor o‘z
  maktabining nomi va logotipini o‘zgartiradi — shu maktabning barcha profillari, ichki panel, mobil ilova,
  bildirishnoma va hujjatlarida; boshqa maktabga ta’sir yo‘q; PNG/JPEG/WebP, oldindan ko‘rish, almashtirish,
  standartga qaytarish, saqlash, 512×512 shakli buzilmasdan; `school_id` bo‘yicha bazada; ruxsat serverda; qayta
  yuklamasdan yangilanish; kesh; mavjud funksiyalar buzilmasin.
- Avvalgi holat (tekshirildi): «sayt nomi» = joriy maktabning `school_settings.name` — mehmon uchun asosiy maktabniki,
  shuning uchun 28-maktab direktori nomni o‘zgartirsa **bosh sahifa ham o‘zgarardi**; logotip manzili hamma maktabga
  bir xil (`/api/public/logo`) — ilova va kesh maktablarni aralashtirishi mumkin edi; kirgandan keyin bir daqiqagacha
  platforma nomi ko‘rinardi (kirish javobida maktab yo‘q edi).
- Qilindi (CHANGELOG, `docs/MULTI_SCHOOL.md` «Nom va logotip»):
  - `platform_branding` jadvali (migratsiya `0042`, `m28_app` huquqi), `services/branding.ts` qayta yozildi:
    `platformBrand/setPlatformName/setPlatformLogo/clearPlatformLogo`, `schoolBrand/currentBrand`, maktab logotipi
    `/api/public/schools/:id/logo?v=…`, platformaniki `/api/public/platform-logo?v=…`;
  - `routes/platform.ts`: `GET/PUT /api/platform/branding`, `POST/DELETE /api/platform/branding/logo` (super_admin);
  - `routes/public.ts`: `/api/public/info` → `platform` + tomoshabinga qarab `school` (eski APK ham to‘g‘ri), kirganlarga
    `private, no-store`, mehmonga `public, no-cache` + ETag, `Vary`; eski `/api/public/logo` saqlandi;
  - sessiya va kirish javobi: `schoolName`, `schoolLogoUrl`; `services/school.ts`: nom — `schools.name`, `checkedName`,
    o‘zgarishda jonli hodisa; `events.ts`/`realtime.ts`: `{s: schoolId|'*'}` — maktab (yoki butun platforma) sahifalariga;
  - PDF (`pdf.ts`): sarlavhada maktab nomi va logotipi (PNG/JPEG), muallif — maktab; kirish kartochkalari ham;
  - umumiy bot salomi — platforma nomi; `index.html` va bosh sahifa sarlavhasi — «28-Global Maktab»;
  - web: `lib/brand.jsx` (`usePlatformBrand`, maktabga qarab `useBrand`, tab ikonkasi sahifaga qarab), `Logo platform`
    bosh/ochiq/kirish sahifalarida, kabinet sarlavhasi va tab nomi — maktab; `SiteBrand.jsx` → «Maktab nomi va
    logotipi» (oldindan ko‘rish → saqlash/bekor qilish, almashtirish, standartga qaytarish, og‘ir rasm → WebP) va
    egasining «Platforma brendi» sahifasi; `lib/live.js` — `brand` hodisasi; mobil `lib/live.ts` (keyingi APK);
  - asosiy maktab nomi: «28-Global maktab»/«28-MAKTAB» qolgan bo‘lsa — «28-Maktab» (direktor o‘zgartiradi).
- Changed files: `packages/core/src/services/{branding,school,events,pdf,access,ai-jobs,audit}.ts`, `db/schema.ts`,
  `drizzle/0042_platform_branding.sql` (+journal, snapshot), `testing/db.ts`; `server/src/{auth/session.ts,
  http/file-tickets.ts,realtime.ts,routes/{auth,platform,public}.ts}`; `bot/src/general.ts`; `web/index.html`,
  `web/src/{App.jsx,components/{AppShell,Crest,SiteBrand}.jsx,lib/{brand.jsx,live.js,i18n.jsx},i18n/uz-Cyrl.json,
  pages/{Home,Login,Public}.jsx,pages/platform/Platform.jsx,styles/platform.css}`; `mobile/src/{lib/{brand,live}.ts,
  components/Brand.tsx}`; testlar `server/src/test/{branding,platform,route-security,live}.test.ts`,
  `e2e/{owner-branding.mts (yangi),modules.mjs,mobile-web.mjs,resilience.mjs}`; hujjatlar.
- Tests passed — TEST_REPORT 37-bo‘lim: core · server · bot **177 · 284 · 68**; e2e `owner-branding.mts` **62/62**,
  smoke **106/0**, modules **230/0**, mobile **223/0**; typecheck, lint.
- Not run: haqiqiy telefonlar; **saytga qo‘yish** — Chrome yon paneli javob bermadi (deploy paketi tayyor:
  `/home/claude/tools/hunks.json`, v11 asosiga nisbatan 41 fayl).
- Halol cheklovlar (KI-66): ilova ikonkasi APK bilan; ilovada darhol yangilanish — keyingi APK; server rasmni qayta
  kodlamaydi (brauzer 512×512 qiladi); PDF’ga faqat PNG/JPEG; maktab ichida alohida «direktor» roli yo‘q (maktab
  ADMIN’lari); bot nomlari platformaniki.
- *Next exact task*: 19 + 20-bosqichni saytga qo‘yish (hunks → Fileman, `~/m28-deploy11.sh`), keyin jonli tekshiruv:
  bosh sahifa «28-Global Maktab», `/api/public/info` → `platform`, `/api/platform/branding` → 401/403 begonaga.

## CHECKPOINT — 2026-12-08 (kech), 19-bosqich: katta admin panel — «Maktab qo‘shish», «Kirishlar», «AI yordamchi» — VERIFIED (shu muhit; saytga hali qo‘yilmagan)

- So‘rov (egasining qo‘shimchasi): arizalar keladigan katta admin panel, hamma maktabga moslanadigan — shu maktab
  nusxasini boshqa maktab uchun qilish, «Maktab qo‘shish», kim kirgani va kim onlayn, va tekin sun’iy intellekt:
  boshqaradigan, xavflarni aytadigan, xatolarni tuzatadigan, egasi o‘rniga javob bera oladigan.
- Qilindi: `services/school-template.ts` (nusxa: fanlar, qo‘ng‘iroqlar, sozlamalar, AI qoidalari, ixtiyoriy sinflar —
  odamlar/karta/logotip yo‘q; faqat qo‘shadi; RLS’siz yopiq), `POST /api/platform/schools`, `…/:id/prepare`;
  `services/platform-activity.ts` (kirishlar jurnali audit’dan, IP yashirilgan, bugungi jami), `hub.people()` +
  `GET /api/platform/online`; `services/platform-assistant.ts` (faktlar → qoidalar → bepul AI so‘zlari; ikki xavfsiz
  amal; AI’ga login/ism/IP yo‘q), `ai/provider.ts` `getFreeAiProvider` (zanjirdan faqat Groq/Gemini); web: «Maktab
  qo‘shish» oynasi, faollashtirishda nusxa tanlovi, arizani tasdiqlagach darhol tayyorlash, `SignIns.jsx`,
  `PlatformAi.jsx`, ariza uchun javob qoralamasi (nusxa, Telegram, SMS, email — egasi o‘zi yuboradi).
- Halol: AI server kodini o‘zgartirmaydi va xatoni o‘zi tuzatmaydi — topadi, tushuntiradi, xavfsiz amalni taklif
  qiladi; hech narsani o‘zi yubormaydi (KI-67). Testlar — 20-bosqich bilan birga (yuqorida).

## CHECKPOINT — 2026-12-08, 18-bosqich: jonli efir LiveKit kalitlarisiz, maktab efiri, yozuvlar hostingda — VERIFIED (shu muhit + 28-globalmaktab.uz’ga qo‘yildi; haqiqiy telefonlarda — egasi)

- So‘rov: «28-MAKTAB — O‘QITUVCHI, ADMIN VA OTA-ONALAR UCHUN TO‘LIQ JONLI EFIR TIZIMI»: o‘qituvchi profilidan jonli
  dars (telefon old/orqa kamerasi, noutbuk/kompyuter veb-kamerasi, kamera/mikrofon yoqish-o‘chirish va almashtirish,
  boshlash / vaqtincha to‘xtatish / tugatish, tanlangan sinfga, o‘quvchi o‘z profilidan kiradi); ADMIN efiri (butun
  maktab yoki tanlangan sinflar, yozib olish); ota-onalar majlisi (sinf, xabar, telefon/kompyuter kamerasi, to‘liq
  yozuv, kelmaganlar keyin ko‘radi, kim ko‘rgani); yozuvlar (xavfsiz saqlash, davomiylik va sifat, ruxsat serverda);
  **LiveKit yoki pullik kalitsiz**; «Bajarilmagan funksiyani ishlaydi deb ko‘rsatma».
- Arxitektura qarori: Eskiz cPanel (CloudLinux, faqat 80/443, Passenger, EP cheklovi) — WebRTC media server (LiveKit,
  mediasoup) ham, TURN ham (UDP/TCP portlar, doimiy jarayon) bu hostingda ishga tushmaydi. Bepul tashqi kalitsiz
  ishonchli yo‘l — **relay**: efir o‘tkazuvchi qurilma kamerani ~2 s lik mustaqil bo‘laklarda (MediaRecorder) HTTPS
  orqali yuboradi, server bo‘laklarni diskda qisqa saqlaydi (oxirgi 30 ta), tomoshabinlar MediaSource bilan bitta video
  qilib ko‘radi. LIVEKIT_* to‘ldirilsa — avvalgidek LiveKit (WebRTC); bo‘sh bo‘lsa — relay, «sozlanmagan» xatosi yo‘q.
- Qilindi (CHANGELOG 2026-12-08, `docs/LIVE.md` «0» va «0.1»):
  - `services/live-relay.ts` (yangi): xona bo‘yicha navbat, oqim raqami (`sid`) — boshqa oyna/qurilma efirni oladi,
    eskisi `409 relay_replaced` bilan to‘xtaydi va yozuvini saqlaydi; kechikkan bo‘lak holatni buzmaydi; huquq javobi
    5 s keshlanadi; eski xonalar soatlik tozalanadi; bo‘laklar zaxiraga kirmaydi (`backup.ts`).
  - `routes/live.ts`: `POST /api/live/relay/:kind/:id/:seq`, `GET …/state`, `GET …/:seq` (204 — hali yo‘q, faqat keyingi
    bo‘lak uchun ≤ 800 ms kutiladi, uzoq ushlanmaydi — EP); dars, majlis va maktab efiri uchun bir xil.
  - `components/RelayRoom.jsx` (yangi): efir o‘tkazuvchi — old/orqa kamera, veb-kamera, kamera/mikrofon, **Pauza**,
    tugatish; kamera almashganda bo‘lak rasm va ovoz bilan birga yopiladi; efir boshlangach yozuv o‘zi boshlanadi.
    Tomoshabin — kechikishga qarab tezlik, MediaSource/ManagedMediaSource yoki bo‘lakma-bo‘lak ijro, «qotib qolish»
    kuzatuvchisi, yangi oqimda pleyer qayta ochiladi, «Yozib olinmoqda» belgisi.
  - Majlis relay’da: «gapira olaman» roziligi so‘ralmaydi (ota-ona ko‘radi/eshitadi); `liveConfigured` doim `true`.
  - **Maktab efiri** (yangi `services/broadcasts.ts`, `pages/Broadcasts.jsx`, migratsiya `0041_school_broadcasts`):
    butun maktab yoki sinflar × o‘quvchilar/o‘qituvchilar/ota-onalar; faqat ular xabar, banner, efir va yozuvni oladi;
    bir vaqtda bitta efir; 6 soatdan keyin o‘zi yopiladi; «Efirni ko‘rganlar»; menyuda «Maktab efiri».
  - Yozuvlar ffmpeg’siz: davomiylik va 720p ko‘rsatiladi, 360p nusxa bo‘lmasa bepul kunlarda asl fayl o‘ynaydi
    (avval 402 berardi); relay yozuv bitreyti 1,2 Mbit/s.
- Changed files: `packages/core/src/services/{live-relay,broadcasts}.ts` (yangi), `live.ts`, `live-recordings.ts`,
  `recording-access.ts`, `meetings.ts`, `online-lessons.ts`, `backup.ts`, `db/schema.ts`, `drizzle/0041_*` (+snapshot,
  journal); `server/src/routes/live.ts`, `server/src/jobs.ts`, testlar `live.test.ts`, `backup.test.ts`,
  `broadcasts.test.ts` (yangi); `web/src/components/{RelayRoom.jsx (yangi),AppShell.jsx}`, `web/src/pages/{Broadcasts.jsx
  (yangi),LivePage.jsx,Lessons.jsx,Meetings.jsx,admin/School.jsx}`, `web/src/lib/{recorder,live,i18n}.js(x)`,
  `web/src/i18n/uz-Cyrl.json`, `web/src/styles/live.css`; `server/src/app.ts` (HTTPS yo‘naltirish), `bot/src/config.ts`
  (faqat format); `e2e/live-relay.mts` (yangi), `e2e/mobile-web.mjs` (eski «sozlanmagan» tekshiruvlari relay holatiga),
  `e2e/stack-suites.mts`; `docs/LIVE.md`, `CHANGELOG.md`,
  `KNOWN_ISSUES.md` (KI-65), `TEST_REPORT.md` (36-bo‘lim). Mobil ilova kodi — o‘zgarmadi.
- Tests passed — TEST_REPORT 36-bo‘lim: `npm test` core · server · bot **177 · 277 · 68**; `e2e/live-relay.mts`
  **63/63** (haqiqiy Chromium, soxta kamera/mikrofon, LiveKit ham ffmpeg ham yo‘q: o‘qituvchi kompyuterda va telefonda,
  old→orqa kamera, kamera/mikrofon o‘chirish, pauza, boshqa qurilma efirni olishi, 2 o‘quvchi, majlis + ota-ona + yozuv +
  «ko‘rganlar», admin telefondan butun maktabga efir, auditoriyadan tashqaridagi 403/404); ilova e2e (stack, Expo web)
  **221/0**; build, typecheck, lint (590 fayl).
- Yo‘lda topilgan regressiya (2026-12-02 dan): production’da HTTP doim https’ga yo‘naltirilardi — `./sayt.sh` bilan
  o‘rnatilgan maktab kompyuteri (http) ochilmasdi, stack e2e ham yiqilardi. `server/src/app.ts`: faqat `PUBLIC_ORIGIN`
  https bo‘lsa (28-globalmaktab.uz — 301 avvalgidek, tekshirildi). Saytga keyingi deploy bilan qo‘yiladi.
- Serverga qo‘yildi (28-globalmaktab.uz, cPanel Terminal, `~/m28-deploy11.sh`): core/server/web build 0, sayt 200,
  bot 200, `/api/live/status` → `relay`, `/api/broadcasts` → 200 (migratsiya 0041 qo‘llandi). Fileman o‘qish API’si
  `<header` bor fayllarga `<meta charset>` qo‘shib qaytarar ekan — tekshiruv `update_html_document_encoding=0` bilan;
  31 fayl diskda SHA-256 bo‘yicha tasdiqlandi.
- Not run: haqiqiy telefonlar (Android Chrome, iOS Safari, ilova WebView’i), 30+ tomoshabin yuklamasi hostingda; jonli
  saytda haqiqiy efir boshlanmadi (egasining kamerasi va xabarlar — egasining roziligisiz yoqilmaydi).
- Halol cheklovlar (KI-65): 3–5 s kechikish; bir tomonlama (tomoshabin gapira olmaydi); har tomoshabin ~0,9 Mbit/s —
  30 kishi ≈ 27 Mbit/s; silliq ijro iOS 17.1+ (eski iOS’da sakrab); eski telefonda ikki kodlovchi; ffmpeg yo‘q — 360p
  nusxa yo‘q. **TURN relay’da kerak emas** (hammasi HTTPS 443); TURN/coturn faqat LiveKit rejimi uchun VPS’da.
- Mobil ilova: dars va majlis efiri ilovada WebView orqali sayt sahifasini ochadi (`/api/live/ticket` → relay xona),
  APK qayta yig‘ish shart emas; «Maktab efiri» ekrani ilovada yo‘q — sayt/PWA orqali.
- *Next exact task*: super-admin (platforma egasi) paneli — «Maktab qo‘shish» (arizadan yoki to‘g‘ridan-to‘g‘ri, shu
  maktab sozlamalari nusxasi bilan), kirishlar jurnali va «hozir onlayn» ro‘yxati, bepul AI yordamchi (tahdidlar
  xulosasi, xavfsiz amallar, arizalarga javob qoralamasi). Egasi: telefonda va kompyuterda efirni sinab ko‘radi.

## CHECKPOINT — 2026-12-01, 17-bosqich: cPanel uchun build — VERIFIED (shu muhit; haqiqiy cPanel’da — yo‘q)

- So‘rov: «`28-maktab` loyihasini to‘liq tekshir va cPanel hostingda build bo‘lishiga tayyorla» — `pdf.ts`
  (`isEvalSupported`, `destroy()`), `backup.ts` (`ReadEntry.resume()`); `npm run build:site` haqiqatan o‘tsin.
- Completed: sabab — versiya siljishi (unpdf ≥ 1.8 = PDF.js 6, tar 8), CHANGELOG (2026-12-01, tun), KI-63. `pdf.ts` PDF.js
  6 ga; `@m28/core` → `unpdf ^1.8.1` (lock: bitta nusxa 1.9.1); tar 7 da qoldi (kod o‘zgarmadi — tar 8 ga moslash xatoni
  yashirardi); Node ≥ 22.12 hamma tekshiruvda; `tsc --singleThreaded`; `docs/CPANEL.md`.
- Changed files: `packages/core/src/import/test-file/pdf.ts`, `packages/core/package.json`, `server/package.json`,
  `bot/package.json`, `package.json`, `package-lock.json`, `scripts/dev.mjs`, `scripts/launcher.sh`, `scripts/doctor.ts`,
  `sayt.sh`, `sayt-bot.sh`, `hammasi.sh`, `README.md`, `server/README.md`, `bot/README.md`, `KNOWN_ISSUES.md`,
  `TEST_REPORT.md`, `CHANGELOG.md`; yangi — `docs/CPANEL.md`. Baza, migratsiyalar, foydalanuvchilar — tegilmadi.
- Tests passed — TEST_REPORT 35-bo‘lim: `build:site` (lock bilan `npm ci`; lock’siz `npm install`; Node 22.12 / 22.23 /
  24.23; 1 GB, 768 MB, 512 MB+`GOMEMLIMIT` chegarada), `npm run build`, `typecheck`, `lint` (584 fayl), `npm test`
  174 / 273 / 67; production server (toza baza, migratsiyalar, `/`, `/api/health`, `require()` orqali ishga tushish).
- Tests failed: yo‘q. Not run: e2e to‘plamlari (UI o‘zgarmadi), haqiqiy cPanel/Passenger (KI-64).
- *Next exact task*: egasi Eskiz cPanel’da `docs/CPANEL.md` bo‘yicha — Node 22.x/24.x ilova, PostgreSQL baza, terminaldan
  `npm ci` va `npm run build:site`; natija (yoki xato matni) bilan keyingi chat — ishga tushirish (`.env`, domen, Passenger).

## CHECKPOINT — 2026-12-01, 16-bosqich: Android’da klaviatura yozish maydonini yopmaydi — FIXED (kod, to‘plam, e2e; telefonda — egasi)

- So‘rov (2 ta skrinshot): chat → «Xabar yozing…» bosilganda klaviatura ochiladi, yozish maydoni yo‘qoladi; «hamma xato va
  kamchiliklarni to‘g‘rila, hamma funksiya zo‘r ishlasin, bag bo‘lmasin».
- Sabab va tuzatish — CHANGELOG (2026-12-01, kech), KI-62: `components/KeyboardRoom.tsx` (padding + sarlavha balandligi,
  ikkala platforma) — chat, Ziyo, barcha `Screen` (endi doim), kirish, pastki oynalar; klaviatura ochiq paytda yozish
  maydoni ostidagi tizim panel bo‘shlig‘i olib tashlanadi; chat oxirgi xabarni ko‘rsatib turadi.
- Tekshiruvlar — TEST_REPORT 34-bo‘lim: mobil tsc, Android va veb to‘plami, lint; e2e mobile 221, chat 40, premium 133,
  security 44, i18n 28, web 119, live 99 — 0 muammo; CI APK run #64.
- *Next exact task*: egasi APK 64 ni o‘rnatib chatda yozib ko‘radi (maydon klaviatura ustida), shakllar (e’lon, vazifa,
  test javobi) va Ziyo’da ham. Keyin — kutubxona page-flip reader.

## CHECKPOINT — 2026-12-01, 15-bosqich: sinf rahbari o‘qituvchi kartasidan, «Hozir onlayn» — VERIFIED (shu muhit; telefonda — yo‘q)

- So‘rov (handoff PDF bilan): «admin panelda sinf rahbarini sinflariga biriktirsa bo‘ladigan qilish kerak — bitta
  o‘qituvchining ustiga bossa, keyin sinfga bog‘lab qo‘ysa, sinf rahbari bo‘ladi; saytga va ilovasiga (APK); saytdan
  nechta odam foydalanayotganini ko‘rsatib turishi kerak va har doim kirib turishi kerak».
- Talqin: «har doim» — son doim ko‘rinib turadi (har sahifaning yuqori paneli) va o‘zi yangilanib turadi (jonli
  hodisa); «nechta odam» — hozir sayt yoki ilovani ochib turgan, kirgan odamlar (taxminsiz, KI-61).
- Qilindi: `services/homeroom.ts` (faqat faol o‘qituvchi, sinf qatori qulfi, `409 homeroom_taken` + `replace`, xabarlar,
  audit `class.homeroom`), `GET|POST /api/admin/teachers/:id/homeroom`, `DELETE …/homeroom/:classId`; «Sinflar» formasi ham
  shu qoidada; `GET /api/admin/users` → `homeroomClasses`. Sayt: `HomeroomModal.jsx` («Foydalanuvchilar» → o‘qituvchi ismi
  / «Sinf rahbari»), «Sinflar» kartasida «tayinlash». Ilova: «Hisoblar» → o‘qituvchi → «Sinf rahbari qilish» → sinf.
  «Hozir onlayn»: `server/src/realtime.ts` (oqimda rol, maktab, sayt/ilova; `GET /api/presence`, `GET /api/public/online`;
  `presence` hodisasi 2 s da ko‘pi bilan bir marta), sayt `OnlineNow.jsx` (yuqori panel, ma’muriyat va egasi paneli,
  bosh sahifa va ochiq sahifalar pastida), ilova `OnlineNow.tsx` (bosh ekran paneli, ma’muriyat/egasi kartasi).
  Sahifa yoki ilova oqimi ochilganda («ready») son qayta so‘raladi — sahifa almashganda ham o‘zi sanaladi. Migratsiya yo‘q.
- Kutubxona page-flip reader (oldingi urinish: migratsiya 0041 sxemasi) shu bosqich uchun chetga olindi — ZIP’da yo‘q;
  keyingi bosqich.
- Tekshiruvlar — TEST_REPORT 33-bo‘lim: build, typecheck, lint, mobil tsc + expo export, `npm test` 174 / 273 / 67, e2e
  modules 228, mobile 221, smoke 106, crawl 654, groups 114 — 0 muammo; CI APK run #63.
- *Next exact task*: kutubxona page-flip reader (reading_progress, bookmark, sevimlilar; qo‘shuvchi migratsiya 0041);
  egasi — APK’ni GitHub Actions’da `claude/homeroom-online` shoxobchasidan yig‘ib, telefonda «Hisoblar» → o‘qituvchi →
  «Sinf rahbari qilish» va «Hozir onlayn»ni ko‘radi.

## CHECKPOINT — 2026-12-01, 14-bosqich: joylashuvni faqat ota-ona to‘xtatadi, sinf rahbari HA / YO‘Q, haqiqiy batareya — VERIFIED (shu muhit; telefonda — yo‘q)

- So‘rov (Ultimate PDF bilan): «APK’ni tashlab ber; o‘quvchi jonli lokatsiyani o‘zi to‘xtatolmasin, faqat bog‘langan ota-ona
  to‘xtatsin; maktab hududidan chiqsa sinf rahbariga «dars tugadimi» deb HA / YO‘Q — YO‘Q bosilsa ota-onaga ogohlantirish, HA
  bosilsa «uyga qaytayapti»; telefon zaryadi foizi, yolg‘on ma’lumotsiz; PDF’dagi hamma funksiya, 1-o‘rinda shular; yangi
  chatda esga tushadigan PDF yoz».
- Qilindi (PDF §18–21): rozilik `2026-12` — qabul qilinishi bilan doimiy ulashish, o‘quvchi to‘xtata olmaydi (sayt, ilova,
  Telegram, server 403), ota-ona pauza / qayta yoqish / butunlay bekor qilish; pauza nuqta, batareya va Telegram nuqtalarini
  ham to‘xtatadi; oldingi roziliklar o‘z va’dasida. Ishonchli chiqish: aniqlik, chet, 50 m/s sakrash, ketma-ket 2 nuqta
  (`uncertain`). Sinf rahbari: «Hududdan chiqishlar» (sayt + ilova), Telegram HA/YO‘Q tugmalari, chiqish nuqtasi xaritasi;
  ota-onaga PDF matnlari; qaror auditda; sinf rahbari yo‘q / 20 daqiqa javobsiz — oddiy fakt. Batareya: `expo-battery` va
  brauzer Battery API, «mavjud emas» / «Oxirgi ma’lum qiymat»; 30 daqiqa jim telefon xabari; hudud o‘zgarishlari tarixi;
  APK uchun «draft_release». Migratsiya `0040_parent_controls_teacher_alert` (qo‘shuvchi). i18n katalogi yangilandi
  (`source.json`: +228 / −32).
- Yangi fayllar: `web/src/pages/teacher/ZoneExits.jsx`, `mobile/src/app/(app)/zone-exits.tsx`, `mobile/src/lib/battery.ts`,
  `battery.web.ts`, `packages/core/drizzle/0040_*.sql` (+snapshot), `docs/HANDOFF.pdf` (yangi chat uchun, sirsiz).
- Tekshiruvlar — TEST_REPORT 32-bo‘lim: build, typecheck, lint, mobil `tsc` + `expo export` (android, web), `npm test`
  174 / 269 / 67, e2e (smoke 106, modules 205, live 99, mobile 208, premium 133, security 44, web 119, i18n 28, groups 114,
  import 37, phase4 26, exam-files 61, telegram 13, chat 40, resilience 18, bots 31/31, all-bots 16, ai 22/22,
  live-media 54, crawl 654) — 0 muammo; e2e mobile birinchi yurishda 13-bosqichdan qolgan eskirgan qadamni topdi
  («Jonli efir rejalashtirish» tugmasi nomi o‘zgargan edi) — e2e yangilandi, qayta: 208/0. CI: APK run #61 PASS
  (`28-maktab-0.1.0-61-sinov.apk`, expo-battery moduli ichida), PR tekshiruvlari.
- *Next exact task*: egasi APK 61 ni ikki telefonga o‘rnatib `docs/LIVE.md` 10-bo‘lim 12–14-qatorlarini sinaydi (sinfga
  sinf rahbari biriktirilgan bo‘lsin). Keyin Ultimate PDF bo‘shliqlari: kutubxona page-flip reader (reading_progress,
  bookmark, sevimlilar), sinf/guruh/maktab chatlari + fayl, push (Firebase kaliti), mamlakat sozlamalari, hudud poligoni
  (FEATURE_STATUS.md oxiridagi jadval).

## CHECKPOINT — 2026-11-26, 13-bosqich: jonli efir bitta tugmada, bepul AI kaliti, maktab hududi — VERIFIED (shu muhit; telefonda — yo‘q)

- So‘rov: «APK’ni tayyorla; hamma funksiya zo‘r ishlasin; serverga qo‘yganimda avtomatik olsin; sun’iy intellekt uchun bepul
  API kalitini qo‘yish mumkin bo‘lsin; jonli efir telefonda old kamerada, noutbuk/kompyuterda kamerasi orqali, juda oson;
  joylashuvga ilovada va saytda ruxsat so‘rasin; maktab radiusi — undan chiqsa ota-onadan ruxsat, ruxsatdan keyin o‘chmasin».
- Qilindi: «Hozir jonli efir» (sayt + ilova, `POST /api/lessons/live-now`, server soati, takror bosish o‘sha efirga);
  ilovada Wi-Fi (http) serverda kamera — `mobile/modules/m28-local-proxy` (localhost yo‘naltirgich, KI-45 qisman);
  «Ziyo’ni bepul ulash — 3 qadam» (Groq/Gemini, kalit ko‘rinishi kartada, haqiqiy tekshiruv); maktab hududi (migratsiya
  `0039_school_zone`, `services/school-zone.ts`, administrator kartasi, ota-ona javobi sayt/ilova/Telegram, xodimlar va
  audit jurnaliga hech narsa); «O‘zim to‘xtatmagunimcha» (oxiri suriladi, ilova fon yuborishni o‘zi qayta yoqadi, to‘xtatilsa
  ota-onaga xabar); rozilikdan keyin joylashuv ruxsati darhol so‘raladi (ilova va sayt).
- Tekshiruvlar: `npm test` 174/265/67, build, typecheck, lint, mobil tsc, `expo export`, barcha e2e (0 muammo; birinchi
  yurishda topilgan 390 px tugma va AI kartasidagi 400 tuzatildi), CI 4/4 + APK run #57 — TEST_REPORT 31-bo‘lim.
- Server avtomatik: hozir APK Wi-Fi’dagi kompyuterni o‘zi topadi; https domenli server bo‘lganda GitHub’da
  `EXPO_PUBLIC_API_URL` o‘zgaruvchisi bilan yig‘ilgan APK o‘sha serverga o‘zi ulanadi, o‘rnatilgan ilovalar esa serverga
  qo‘yilgan yangi APK’ni o‘zi taklif qiladi (`docs/ILOVA.md`).
- *Next exact task*: egasi APK’ni (Actions → «28-maktab-android-57») telefonga o‘rnatib, `docs/LIVE.md` 10–12-qatorlarini
  sinaydi; administrator «Maktab va sozlamalar» → «Maktab hududi»ni joylaydi; AI — «AI sozlamalari» → «Ziyo’ni bepul ulash».

## CHECKPOINT — 2026-11-26, 12-bosqich: penetratsion sinov, zaifliklar yopildi — VERIFIED (shu muhit)

- So‘rov: «hamma funksiyalari ishlashi kerak, xatosi bo‘lmasin; kiber hujum qil, zaifligini top va o‘sha zaiflikni yop».
- Hujum o‘z nusxamizga: kod ko‘rigi + `inject` va production build’ga HTTP so‘rovlar. 9 topilma (`AUDIT.md` 12-bo‘lim):
  P-1 soxta token bilan cheklovlarni chetlab o‘tish (yuqori), P-2 `X-Forwarded-For` (KI-01), P-3 anonim xato xabarlari
  bilan egaga ogohlantirish oqimi, P-4 CSV injection, P-5 qulfni xotira bilan ochish, P-6 hisobni qulflash (DoS),
  P-7 APK ZIP bomba — **yopildi**; P-8 APK ochiq sinov kaliti — ogohlantirish qo‘shildi, to‘liq yechim egasida (KI-54);
  P-9 Wi-Fi rejimi — BY DESIGN (KI-55).
- Yangi fayllar: `server/src/auth/device.ts`, `packages/core/src/lib/csv.ts`, `server/src/test/pentest.test.ts`,
  `packages/core/src/test/throttle.test.ts`. Sozlama: `TRUST_PROXY` (standart 0, Docker’da 1). Migratsiya yo‘q.
- Tekshiruvlar: build, typecheck, lint, `npm test` 174/259/66, barcha e2e (jumladan bots 31/31, crawl 646, security 44)
  va yuklama sinovi — 0 muammo (TEST_REPORT 30-bo‘lim). Oldingi bosqichdan qolgan xato topildi va tuzatildi
  (bots/load sinov parollari «login + raqam» edi).
- *Next exact task*: egasi `mobile/README.md` bo‘yicha o‘z Android imzo kalitini GitHub Secrets’ga qo‘shadi (KI-54),
  o‘quvchilar uchun https domenli server (`docs/ORACLE.md`).

## CHECKPOINT — 2026-11-26, 11-bosqich: parol almashtirishdagi «Parolda login bo‘lmasin» xatosi — VERIFIED (shu muhit)

- So‘rov (skrinshot bilan): «to‘g‘ri login bilan parol kiritsam ham shunaqa chiqaryapti — to‘g‘irlab ber». Sabab: 5-bosqichda
  qo‘shilgan qoida loginning istalgan 4+ harfli qismi parol ichida bo‘lsa rad etardi; sayt/ilova formasi bu qoidani bilmasdi,
  xato faqat «Saqlash»dan keyin chiqardi va joriy parol tekshirilishidan oldin edi.
- Qilindi: qoida `packages/core/src/shared/password-rules.ts` da (importsiz, server + sayt + ilova bitta fayl). Faqat
  logindan yasalgan parol rad etiladi (login qismi + raqam/belgi, ≤3 harfli qo‘shimcha, oson so‘z yoki klaviatura qatori);
  login yonida o‘z so‘zi bo‘lsa — qabul. Formalar yozish paytida aytadi va «Saqlash»ni o‘chirib turadi; majburiy sahifada
  login ko‘rsatiladi; server avval joriy parolni tekshiradi («Vaqtinchalik parol noto‘g‘ri — …»). «Profil»da «Joriy parol».
  Setup sahifasi va `create-admin` ham login bilan. Metro `watchFolders` ga `packages/core/src/shared`. i18n: `source.json`
  yangilandi (extract), 5 ta yangi matnga en/ru/ar tarjima (`seed.tsv`).
- Tekshiruvlar: `units.test.ts` (+2), `api.test.ts` (+1: joriy parol avval, ««jahongir»», «Jahongir-Quyosh-77» qabul);
  `npm test` 171/250/66, build, typecheck, lint, mobil `tsc`, `expo export` (Android) — PASS; e2e smoke 106 (yangi: login
  ko‘rinadi, logindan yasalgan parol yozish paytida rad, «Saqlash» o‘chiq — 3 rol), modules 205, live 96, mobile 205,
  web 119, security 41, i18n 28, crawl 646 — 0 muammo (TEST_REPORT 29-bo‘lim).
- *Next exact task*: foydalanuvchi yangilangan ZIP’dan ishga tushiradi (`npm run dev`); APK keyingi yig‘ilishda ilova
  formasi ham shu qoidani ko‘rsatadi.

## CHECKPOINT — 2026-11-25, 10-bosqich: «Sayt yaratuvchisi» — VERIFIED (shu muhit)

- So‘rov: saytda yaratuvchini (Telegram/Instagram/telefon bilan) ko‘rsatish. Platforma egasi «Platforma holati»da ism va
  ixtiyoriy aloqalarni kiritadi; har bir ochiq sahifa pastida «Sayt yaratuvchisi: …» (maktab ma’muriyati o‘zgartira olmaydi).
  Migratsiya `0038_site_credit` (bitta qator, platformaniki). `GET /api/public/info` → `credit`, `GET/PUT /api/platform/credit`.
- Tekshiruvlar: `site-credit.test.ts` — PASS; build, typecheck, lint, e2e smoke — PASS.
- Egasi bergan ma’lumot standart qilib qo‘yildi: Jahongir Rustamov, @Jahongir_master_developer, +998334508681 (panelda
  o‘zgartiriladi). «Xato yoki kamchilik — yozing» havolasi: sayt pastida, ichki menyuda, xato sahifasida, mobil «Yana»da,
  botlar /help’ida. Testlar: site-credit, bot 66 — PASS.
- *Next exact task*: yangi APK (mobil «Yana» bo‘limidagi havola uchun) va serverga yangilash.

## CHECKPOINT — 2026-11-25, 9-bosqich: ilova serverni Wi-Fi’da o‘zi topadi va o‘zini yangilaydi — VERIFIED (shu muhit; telefonda — yo‘q)

- So‘rov: «APK’ni ishga tushirib ber, o‘zini avtomatik yangilasin, serverni to‘g‘ridan-to‘g‘ri olsin»; foydalanuvchi: «serverim
  hali yo‘q» (kompyuterda ishlatadi).
- Qo‘shildi: ilova kirish sahifasida Wi-Fi’dagi kompyuterni o‘zi topadi (telefon IP’sining /24 tarmog‘i, 4000–4002 portlar,
  `/api/health`), manzil o‘zgarsa qayta topadi; o‘z-o‘zini yangilash: ma’muriyat «Maktab va sozlamalar»da APK qo‘yadi
  (versiya fayl ichidagi AndroidManifest’dan o‘qiladi; faqat `uz.maktab28.app`, faqat yangiroq), ilova ochilganda taklif
  qiladi → yuklaydi (hajmi va MD5) → Android o‘rnatish oynasi (bitta bosish). CI: standart ichki manzil endi bo‘sh;
  `REQUEST_INSTALL_PACKAGES` faqat APK’da. `docs/ILOVA.md`.
- Tekshiruvlar: `app-release.test.ts` 2 + route-security — PASS (haqiqiy APK manifesti ham lokal tekshirildi);
  mobil `tsc` va `expo export` (Android JS) — PASS; build, typecheck, lint — PASS; e2e smoke 97, mobile 205, crawl 646 — 0.
- *Next exact task*: APK yig‘ilishi (CI), foydalanuvchi uni bir marta qo‘lda o‘rnatadi; keyingilari ilova ichidan.

## CHECKPOINT — 2026-11-25, 8-bosqich: to‘liq tekshiruv va topilgan xatolar — VERIFIED (shu muhit; CI — push’dan keyin)

- Hamma e2e to‘plamlari yangi build bilan: smoke 97, modules 205, live 96, mobile 205, web 119, groups 114, import 37,
  phase4 26, exam-files 61, telegram 13, premium 97, chat 40, i18n 28, live-media 54, resilience 18, bots 31/31,
  all-bots 16, ai 21/21, security 41, crawl 646 — 0 muammo; `npm test` 169/246/66; build, typecheck (+ mobil), lint — PASS.
- Topilib tuzatildi: 5-bosqichdagi `cap_drop: ALL` CI’da `kochirish.sh` ni buzgan (chown) — root uchun faqat CHOWN, FOWNER,
  DAC_OVERRIDE qaytarildi (ilova baribir `node` foydalanuvchisi, `no-new-privileges`); yangi parol qoidasi bilan zid
  TEST-ONLY parollar (live, ai, multi-school); `SECRETS_KEY` sxemada; pullik provayder: `.env` dagi kalit ham ruxsat
  (aks holda PDF importi to‘xtardi); docker-compose va `.env` namunalarida standart tartib endi bepul: gemini → groq;
  botda ham paneldagi kalitlar o‘qiladi (PDF import).
- *Next exact task*: foydalanuvchi serverda yangilaydi (migratsiyalar 0036–0037 o‘zi o‘tadi; `SECRETS_KEY` o‘rnatuvchi
  yaratadi), «AI sozlamalari»da Gemini/Groq bepul kalitini kiritadi va sinovni boshlaydi; haqiqiy telefonda
  «Ulanishni tekshirish» va `docs/LIVE.md` 10-bo‘lim ro‘yxati.

## CHECKPOINT — 2026-11-25, 7-bosqich: AI — bepul provayderlar, paneldan kalit, 1 oylik sinov, hisobot va qaror — VERIFIED (shu muhit, lokal AI o‘rinbosari)

- Bepul limitlar tekshirildi (2026-11): Gemini — loyiha bo‘yicha, kunlik limit Tinch okeani yarim tunida tiklanadi,
  2025-12 da keskin kamaytirilgan; Groq — tashkilot va model bo‘yicha, kartasiz. Aniq raqamlar o‘zgaruvchan — sayt ularni
  o‘ylab topmaydi, haqiqiy natijani yozadi (`docs/AI.md`).
- Qo‘shildi: panelda kalit (AES-256-GCM, `SECRETS_KEY`; darhol bitta savol bilan tekshiriladi, provayder rad etsa
  saqlanmaydi; faqat «…ab12» va manba); pullik provayder faqat tasdiq bilan; limit tugasa keyingi provayder + ma’muriyatga
  kuniga bir xabar; maktab qoidalari (yoqish, rollar, kunlik limit) — sayt, ilova va Telegram uchun serverda; 1 oylik sinov
  (ixtiyoriy qatnashchilar), hisobot (jurnaldan), 👍/👎, qaror A/B faqat sinovdan keyin va tasdiq bilan, B: Premium yoki
  ma’muriyat bergan AI ruxsati (narxni ma’muriyat belgilaydi, avtomatik to‘lov yo‘q). Migratsiya `0037_ai_policy`
  (4 ta yangi jadval, 3 tasida RLS). Mobil ilovada «AI yordamchi hozircha yopiq» sababi bilan.
- Tuzatildi (oldingi bosqichdan qolgan): `SECRETS_KEY` sozlamalar sxemasida yo‘q edi (`env-docs` testi), `multi-school`
  testining paroli yangi parol qoidasiga zid edi.
- Tekshiruvlar: `ai-policy.test.ts` 5 — PASS; `npm test` — core 169, server 246, bot 66 — PASS (multi-school tuzatilgach
  qayta yurgizildi); typecheck (+ mobil), lint, build — PASS.
- *Next exact task*: barcha e2e to‘plamlari, hujjatlar, commit, ZIP, APK, yakuniy hisobot.

## CHECKPOINT — 2026-11-25, 6-bosqich: jonli efir — qurilmalar, davomiylik, tik/yotiq, «Ulanishni tekshirish» — VERIFIED (shu muhit)

- Sabab tahlili («efir nega ishlamaydi»): kod yo‘li (WebRTC/LiveKit, old kamera, ruxsatlar, qayta ulanish) haqiqiy LiveKit
  bilan ishlaydi (e2e). Ishlamasligining haqiqiy sabablari muhitda: (1) `LIVEKIT_*` sozlanmagan; (2) telefon saytni
  `http://<Wi-Fi IP>` orqali ochadi — brauzer kamerani faqat https sahifaga beradi (telefondan efir faqat serverda, domen
  bilan); (3) `live.<domen>` DNS/sertifikat; (4) UDP 7882 / TCP 7881 / UDP 3478 yopiq (Oracle’da Security List ham);
  (5) TURN/TLS yo‘q (LiveKit uni 443-portda talab qiladi, u yerda Caddy) — faqat 443 ochiq tarmoqlar. Bularni endi
  foydalanuvchi o‘zi ko‘radi: **«Ulanishni tekshirish»** (LiveKit’ning haqiqiy sinovi shu serverga qarshi, alohida
  tasodifiy xonada — `POST /api/live/check`, 10 daqiqa, soatiga 6), natija o‘zbekcha va «Texnik tafsilotlar».
- Qo‘shildi: «Qurilmalar» (kamera, mikrofon, karnay ro‘yxati; kamera ko‘rinishi; mikrofon ovoz chizig‘i; efirda
  almashtirish), efir davomiyligi (server vaqtidan), tik rasm uchun balandroq oyna, ko‘zgu faqat o‘z old kamerasida
  (haqiqiy `facingMode` bo‘yicha), «Dars hali boshlanmadi», LiveKit alohida `livekit` chunk (faqat efir sahifasida yuklanadi).
- Tekshiruvlar: typecheck, lint (546 fayl), build — PASS; `live.test.ts` yangi test — PASS; `e2e:live-media` **54/54**
  (haqiqiy LiveKit 1.13.11 + Chromium soxta kamera: tekshiruv hukmi, signal, WebRTC, UDP/TCP o‘lchovi, mikrofon va kamera;
  davomiylik o‘sadi; qurilmalar ro‘yxati, ko‘rinish, ovoz chizig‘i, efirda almashtirish). Haqiqiy telefon/noutbukda
  sinalmagan — `docs/LIVE.md` 10-bo‘lim ro‘yxati bo‘yicha qo‘lda.
- *Next exact task*: AI 1 oylik sinov, bepul provayderlar (Gemini/Groq), kalitlarni paneldan xavfsiz kiritish.

## CHECKPOINT — 2026-11-25, 5-bosqich: xavfsizlik (ikki bosqichli himoya, hujumchi ko‘zi bilan e2e) — VERIFIED (shu muhit)

- Foydalanuvchi: «saytni 0 dan tekshir, xatolarini tuzat, hakerlar buzib kirmasligi uchun qattiq himoya» + yangi talablar
  (haqiqiy jonli efir, AI 1 oylik sinov, bepul API). Bu bosqich — xavfsizlik.
- Tekshirildi (mavjud himoya joyida): helmet + qat’iy CSP, HSTS, permissions-policy, API javoblari keshlanmaydi, per-sessiya
  /IP limitlar, login uchun IP+login va akkaunt bo‘yicha cheklov, scrypt, cookie HttpOnly/Secure/SameSite=Strict, har
  /api yo‘lini aylanib chiqadigan ruxsat testi, yuklamalar mazmuni bo‘yicha tekshiriladi; `npm audit --omit=dev` — 0.
- Qo‘shildi: **ikki bosqichli himoya (TOTP)** — «Profil»da QR kod bilan yoqish, kod bir marta ishlaydi, 10 ta zaxira kod
  (faqat xeshi saqlanadi), kirishda parol to‘g‘ri bo‘lsa ham sessiya faqat koddan keyin (sayt va ilova), 5 xato kod —
  qaytadan parol, ma’muriyat o‘z maktabidagi odamniki uchun o‘chira oladi (audit + xabar). Bazadagi sirlar shifrlanadi
  (`lib/secret-box.ts`, AES-256-GCM, kalit `SECRETS_KEY` — bazadan tashqarida; o‘rnatuvchi yo‘q bo‘lsa yaratadi).
  Migratsiya `0036_two_factor` (faqat ustun qo‘shadi). `e2e/security-e2e.mts` (`npm run e2e:security`).
- Tekshiruvlar: `two-factor.test` 4 (RFC 6238 vektorlari bilan), `route-security` 5 — PASS; `e2e:security` **41/41**
  (saqlangan XSS e’lon/chat/fan nomida — skript ishlamaydi; SQL injection; path traversal; boshqa bola ma’lumoti (IDOR);
  CSRF; parol taxmini → 429; chiqqandan keyingi cookie; PNG niqobidagi HTML; katta so‘rov; sarlavhalar; brauzerda 2FA);
  lint, typecheck (+ mobil), build — PASS.
- *Next exact task*: jonli efir (kamera/mikrofon tanlash, ulanish sifati, davomiylik, tik/yotiq, o‘z-o‘zini tekshirish).

## CHECKPOINT — 2026-11-25, 4-bosqich: saytni to‘liq tekshirish va tuzatishlar — VERIFIED (shu muhit; CI — pastda)

- Qilindi: hamma 18 ta e2e to‘plami har biri o‘z bir martalik bazasida yurgizildi; buning uchun `e2e/stack-suites.mts`
  (`npm run e2e:stack` — smoke, modules, live, mobile: server, SMS va LiveKit o‘rinbosarlari bilan) va yangi crawler
  `e2e/crawl.mts` (`npm run e2e:crawl` — 5 rol × menyudagi har sahifa × kompyuter/telefon). Jonli efirga yangi tekshiruvlar:
  kamera old kamera sifatida so‘raladi; brauzer kamerani rad etsa — aniq xabar, odam xonada qoladi. Tuzatildi: «Chat»da
  sarlavha yo‘qligi; «E’lonlar» formasi har safar 403 olishi; «Maktab va sozlamalar» telefonda yon tomonga chiqishi; bitta
  tilda til tanlagich ko‘rinishi; Windows CI’da ffmpeg o‘rnatilishi; e2e to‘plamlari yangi til siyosatiga moslandi.
- Tekshiruvlar: typecheck, lint (536 fayl), build — PASS; `npm test` — core 168, server 231, bot 66; e2e — smoke 97, modules
  205, mobile 205, live 96, live-media 43, web 119, groups 114, import 37, phase4 26, exam-files 61, telegram 13, premium 97,
  resilience 18, bots 31, all-bots 16, ai 21, chat 40, i18n 28, crawl 646 — hammasi 0 muammo (TEST_REPORT §27).
- CI (PR #6, `9e115a6`): Server Docker, Ilova yig‘ish, Jonli efir (Linux va Windows — haqiqiy LiveKit, video va ovoz),
  iPhone (WebKit, 7 to‘plam) — **4/4 success**. APK: run `45578112563` → `28-maktab-android-37` (37,5 MB, `21f0148`).
- *Next exact task*: foydalanuvchi serverda yangilaydi (migratsiyalar 0033–0035 o‘zi o‘tadi), APK’ni GitHub Actions’dan
  yuklab o‘rnatadi; platforma egasi «Tarjimalar»da kerakli tillarni AI bilan to‘ldirib, inson tekshiradi.

## CHECKPOINT — 2026-11-25, 3-bosqich: dunyo tillari (BCP 47 katalog, tarjima paketlari, RTL) — VERIFIED (shu muhit)

- Qilindi: til katalogi `packages/core/src/i18n/locales.json` — 265 ta til (CLDR’dan `scripts/i18n/build-catalog.mjs`;
  yozuv va mintaqa variantlari alohida: uz-Latn/uz-Cyrl/uz-Arab, kaa/kaa-Cyrl, pt-BR/pt-PT, zh-Hans/zh-Hant…; nomi,
  avtonim, o‘zbekcha nomi, LTR/RTL — 29 ta RTL). Tarjima kalitlari — matnning normal shakli xeshi (`i18n/keys.ts`, sonlar
  `{0}`); manba ro‘yxati `i18n/source.json` — 4212 ta matn (sayt, ilova, botlar, server; `scripts/i18n/extract.mjs`).
  Paketlar `i18n/packs/{en,ru,ar}.json` (251/251/184 ta, «avtomatik»); holatlar: manba til / avtomatik / tekshirilgan /
  to‘liq emas (foiz bilan, 100 % ga yaxlitlanmaydi). Migratsiya `0035_translations` (til tekshiruvlari BCP 47 shakliga
  kengaydi — ma’lumot o‘zgarmaydi; `translations` jadvali). API: `/api/i18n/catalog`, `/api/i18n/messages/:tag` (ETag),
  platforma egasi `/api/platform/translations/*` (tahrir, «tekshirildi», AI bilan to‘ldirish — «avtomatik», JSON eksport).
  Sayt: har qanday katalog tilini maktab yoqadi (to‘liq emasini — ogohlantirib), tarjima sahifada ko‘rsatiladi, tarjimasiz
  matn o‘zbekcha qoladi va pastda «to‘liq emas (x %)» kartasi; RTL (`styles/rtl.css`, menyu o‘ngda); sana/son/valyuta
  Intl bilan; egasi uchun «Tarjimalar» sahifasi. Botlar — qatorma-qator tarjima, tarjima qilingan tugmalar ishlaydi, /til
  to‘liq emasligini aytadi. Ilova — `Txt`/`useTr` tarjima bilan, paket telefonda saqlanadi, RTL keyingi ochilishda.
  Qidiruv kirill ↔ lotin (`lib/search.ts`, KI-50 (2) yopildi). Topilgan xato tuzatildi: sessiya yuklanguncha ochiq sahifa
  tillari (60 s keshlangan) hisobga olinib, til almashganda sahifa qayta-qayta yuklanardi — endi faqat mehmon uchun va
  10 soniyada ko‘pi bilan 3 marta.
- Tekshiruvlar: `npm test` — core 168, server 231, bot 66 PASS (i18n.test 7, languages.test 4, bot inglizcha menyu);
  typecheck (hamma + mobil), biome, build — PASS; `e2e/i18n-e2e.mts` — 28/28 (inglizcha, arabcha RTL kompyuter va telefon,
  ochiq sahifa, egasining «Tarjimalar»i), kutilmagan 4xx/5xx yo‘q.
- Qolgan: paketlar to‘liq emas (en/ru ~6 %, ar ~4 %) — egasi «Tarjimalar»da AI bilan to‘ldirib, inson tekshiradi; ilova
  RTL qayta ochilganda qo‘llanadi.
- *Next exact task*: saytni to‘liq tekshirish (hamma e2e to‘plamlari, yo‘llar bo‘yicha crawler, xavfsizlik), hujjatlar,
  ZIP va APK.

## CHECKPOINT — 2026-11-25, 2-bosqich: jonli efir kamerasi, yozuvlar boshqaruvi, ilovada xarita — VERIFIED (shu muhit; `5b7dc50`)

- Qilindi: jonli efirda telefon old kamerasi standart, kamerani almashtirish (`restartTrack`), ruxsat rad etilsa / kamera yo‘q
  bo‘lsa aniq xabar va muqobil; boshlovchida mikrofon/kamera holati; yozuv — tasdiq oynasi, 3 soniyalik ogohlantirish va
  doimiy «YOZIB OLINMOQDA». Yozuvlar: nomi, «Asosiy material» (auditoriyaga Premium’siz SD), guruhga biriktirish
  (migratsiya `0034_recording_manage`, URL taxmin qilinsa 404), hajmi va holati. Joylashuv: o‘quvchi kim ko‘rayotganini
  ko‘radi; ilovada ota-onaga OSM xaritasi.
- Tekshiruvlar: server live.test 15/15, typecheck, biome, build — PASS.

## CHECKPOINT — 2026-11-25, 1-bosqich: chat (ota-ona ↔ o‘qituvchi ↔ ma’muriyat) — VERIFIED (shu muhit)

- Foydalanuvchi (25-noyabr): «PDF’dagi yangi talablarni qil (jonli efir kamera, rozilik bilan yozib olish, dunyo tillari,
  ilovada jonli joylashuv), chat tizimi qolib ketgan — uni ham qil, saytni to‘liq tekshir, xatolarni tuzat».
- Qilindi: migratsiya `0033_chat` (3 jadval, RLS + grant); `core/services/chat.ts` (kim kimga yoza oladi — har so‘rovda
  serverda; o‘quvchi va platforma egasida chat yo‘q; 15 daqiqada o‘chirish; shikoyat — ma’muriyat faqat shu xabarni ko‘radi;
  20 xabar/daqiqa; Telegram ogohlantirishi — har «jim» davrda bitta, o‘qiyotgan odamga yo‘q); API `/api/chat/*`; sayt
  «Chat» sahifasi (ro‘yxat + suhbat, real vaqt, o‘qildi belgilari, nishon); ilova «Ko‘proq» → «Chat» (3 ekran);
  botlar «💬 Chat», ogohlantirish ostida «✍️ Javob yozish»; Telegram toifasi «Chat xabarlari».
- Tekshiruvlar: `server` chat.test 5/5, rls-coverage 1/1 (hamma `school_id` jadvallari RLS ostida); `bot` 65/65
  (chat-bot 2 bilan); typecheck (core, server, bot, mobile), biome — PASS; `e2e/chat-e2e.mts` (haqiqiy brauzer, production
  build, throwaway baza) — 40/40, konsol xatosi va kutilmagan 4xx/5xx yo‘q.
- *Next exact task*: PDF bo‘limlari — jonli efir (kamera), yozuv roziligi, yozuvlarni boshqarish, ko‘p tilli arxitektura,
  ilovadagi joylashuv; keyin saytni to‘liq tekshirish.

## CHECKPOINT — 2026-11-24, «28-Global maktab» + sayt nomi va logotipi (admin) + qo‘llanma video — VERIFIED (shu muhit)

- Qilindi: nom hamma joyda «28-Global maktab» (sayt, ilova, botlar, rasmlar; identifikatorlar o‘zgarmadi; SMS shabloni
  Eskiz tasdig‘i uchun o‘zgarmadi); «Maktab va sozlamalar» → «Sayt nomi va logotip» (nom + logotip yuklash/qaytarish), sayt,
  ilova va ochilish animatsiyasi shu nom/logotipni ko‘rsatadi; migratsiya 0032; qo‘llanma video 3:46.
- Tekshiruvlar: TEST_REPORT §26.
- *Next exact task*: foydalanuvchi serverda yangilaydi (migratsiya 0032 o‘zi o‘tadi), admin profilida logotipini yuklaydi;
  APK’ni o‘rnatib ko‘radi; rus/ingliz tarjimasi — alohida bosqich.

## CHECKPOINT — 2026-11-19 23:15, 3D logotip + 3D kirish animatsiyasi, xavfsizlik, tillar (uz-Latn, uz-Cyrl) — VERIFIED (shu muhit, CI); telefon va haqiqiy Telegram — sinalmagan

- Foydalanuvchi: «hammasini va xavfsizligini tekshir; hamma tillar o‘quvchi, o‘qituvchi, ota-ona profilida ishlasin, admin
  yoqsin; ZIP va APK tashla; botlar, ilova, sayt zo‘r ishlasin; logotip 3D; telefondagi ilova 3D logotip bilan zo‘r animatsiyada
  kirsin; tekin serverga o‘zing ulab ber».
- Qilindi: 3D logotip (`335ab90`); ilovaning 3D kirish animatsiyasi (`mobile/src/components/Intro.tsx`, 36 ta 3D render);
  Permissions-Policy, zaif paketlar (prod audit 0), sarlavhalar testi (`c6e0eab`); tillar — ma’muriyat yoqadi, har kim
  profilida tanlaydi, Ўзбекча (кирилл) sayt/ilova/botlarda, Ziyo ham (`0d03119` + tuzatishlar). Rus/ingliz — tarjima yo‘q,
  yoqilmaydi (KI-50).
- Tekshiruvlar: typecheck, lint, build — PASS; `npm test` — core 167, server 213, bot 63 PASS; e2e (alohida nusxa) — 15 to‘plam
  PASS (TEST_REPORT §25); CI PR #6 — 4/4 success (`c6e0eab`, `0d03119`); APK — `28-maktab-android-24` (c6e0eab),
  `28-maktab-android-25` (0d03119).
- Server: Oracle hisobini (karta, shaxs tasdig‘i) foydalanuvchi o‘zi ochadi — `docs/ORACLE.md`; o‘rnatuvchi tayyor va sinalgan
  (§24). Men bu yerdan uning kartasi bilan hisob ocha olmayman.
- *Next exact task*: foydalanuvchi APK’ni telefonda sinaydi (animatsiya, kirill); Oracle serverni ochib `deploy/ornatish.sh`
  ni ishga tushiradi; rus/ingliz tarjimasi — alohida bosqich (to‘liq lug‘at + ko‘rib chiqish).

## CHECKPOINT — 2026-11-19 14:30, bepul server (Oracle Cloud Always Free, Arm) — o‘rnatuvchi VERIFIED (Arm runner, Oracle firewall, Docker’siz); haqiqiy Oracle — foydalanuvchi qiladi

- Foydalanuvchi: «hammasi ishlaydimi? hozir serverga qo‘yish kerak, menga tekin server topib ber; limit tugashidan oldin
  doim ZIP tashlab ber; hamma funksiya ishlashi kerak».
- Tanlov (rasmiy manbalar bo‘yicha): **Oracle Cloud Always Free** — Ampere A1 (Arm) jami 2 OCPU / 12 GB (2026-yil 15-iyundan;
  oldin 4/24), 200 GB disk, oyiga 10 TB trafik, muddatsiz. Boshqalar to‘g‘ri kelmaydi: Google Cloud bepul serveri 1 GB,
  AWS (2025-yil iyulidan) va Azure — vaqtinchalik kredit.
- Qilindi (branch `claude/live-video`, PR #6): `deploy/ornatish.sh` Oracle Ubuntu firewall’ida (`rules.v4`, `REJECT`)
  portlarni o‘zi ochadi; `docs/ORACLE.md` — ro‘yxatdan o‘tishdan tekshirishgacha; `server-docker.yml` — Arm runner,
  Oracle qoidalari, Docker’siz toza server, tashqi mijoz, xotira sarfi.
- Tekshiruvlar: Arm (`aarch64`, 2 yadro) — o‘rnatuvchi Docker 29.10 ni o‘zi o‘rnatdi, Oracle qoidalari bilan butun stek,
  tashqi mijozdan sayt / jonli efir signali / 7881 tcp / 3478 udp (STUN), zaxira + tiklash, ko‘chirish — **success**
  (runlar `44493943628`, `44496012574`); x86 PR run ham. Tinch holatda stek ~0,27 GB, protsessor < 1% (Oracle «bo‘sh server»
  qoidasi — KI-46). Ilova, sayt, server, bot kodi bu bosqichda o‘zgarmadi. `npm test` 435/435 (core 164, server 209,
  bot 62), typecheck, lint (482), build. «Jonli efir» Windows bir marta konsol xabarlari bilan yiqildi (37/37 o‘tgan) —
  tugatilgan xonaning qayta ulanish xabarlari; test aniqlashtirildi (KI-47), mahalliy 37/37. «iPhone» (WebKit) bir marta
  premium 97/97 + 3 «page error» — sahifa qayta ochilganda WebKit bekor qilgan o‘z-manzil so‘rovlari (KI-48), tuzatildi;
  mahalliy Chromium premium 97, web 119.
- **Keyingi aniq vazifa:** foydalanuvchi `docs/ORACLE.md` bo‘yicha: Oracle hisobi (kartani o‘zi kiritadi) → A1 2 OCPU / 12 GB
  Ubuntu 24.04 → Security List portlari → DNS (`@`, `www`, `live`) → `scp` ZIP (+ zaxira) → `sudo bash deploy/ornatish.sh`
  → `kochirish.sh` → kompyuterdagi `npm run dev` ni to‘xtatish. Natijani (o‘rnatuvchi oxirgi qatorlari, xatosiz) kutish;
  muammo bo‘lsa — log asosida tuzatish. PR #6 merge — foydalanuvchi so‘rasa.

## CHECKPOINT — 2026-11-18 19:30, jonli efir sayt ichida — haqiqiy video va ovoz VERIFIED (shu muhit, Windows CI); telefonda — sinalmagan

- Foydalanuvchi: «Zoom’ga o‘tib ketmasin, faqat saytimda ulanib qolsin». Platformaning o‘z jonli efiri (LiveKit) bor edi,
  video-serveri esa hech qayerda ishga tushirilmagan va haqiqiy media sinalmagan edi (KI-29).
- Qilindi (branch `claude/live-video`, PR #6 — #4 va #5 ni ham o‘z ichiga oladi):
  - `scripts/lib/livekit.mjs` + `scripts/dev.mjs`: `npm run dev` / `telefon` / `hammasi` LiveKit 1.13.11 ni bir marta yuklaydi
    (SHA-256 kodda), kesh papkasida saqlaydi, har safar yangi kalit, telefon rejimida Wi-Fi manzilida, imzolangan so‘rov bilan
    tekshiradi; ilova xonasi uchun `web/dist` o‘zi yig‘iladi; Windows’dagi zararsiz «CPU monitoring» xatosi yashiriladi.
  - `deploy/ornatish.sh`: kalit/sir, `COMPOSE_PROFILES=live`, ufw, `live.<domen>` DNS, LiveKit javobi — o‘zi.
  - Xona: http (Wi-Fi) sahifada kamera/mikrofon yo‘qligini ochiq aytadi (KI-45), ilovada butun ekran; yangi darsda Zoom tanlovi yo‘q.
- Tekshiruvlar: `e2e:live-media` **37/37** (shu muhitda — `E2E_PHONE_HOST`, muhit brauzeri o‘z tarmoq manziliga WebSocket
  ocholmaydi); **Windows GitHub runner’ida 37/37 haqiqiy tarmoq manzilida** va `npm run telefon` (LiveKit for Windows
  yuklab olindi, SHA-256, sahifa va CSP, sir konsolda yo‘q, `--stop`); Docker o‘rnatuvchi — LiveKit Caddy orqali, sayt kaliti
  bilan tekshirdi; `npm test` 434/434 (+14 livekit-local), typecheck, lint, build; e2e smoke 97, modules 173, mobile 194,
  live 96, web 119 — xatosiz. APK o‘zgarmadi (ilova xonani serverdan ochadi) — yangi APK shart emas.
- **Keyingi aniq vazifa:** foydalanuvchi yangi `28-maktab-hammasi.zip` ni papkasiga ochadi (`data/`, `.env` saqlanadi),
  `npm install`, `npm run telefon` → xulosada «Jonli efir: ✓»; kompyuterda o‘qituvchi efirni boshlaydi, telefonda (APK, «Server»)
  o‘quvchi ko‘radi va eshitadi. Natijani kutish; so‘ng PR #6 merge (so‘rasa), VPS.

## CHECKPOINT — 2026-11-18 13:00, foydalanuvchi kompyuterida `npm run telefon` — ishladi; manzil xatosi tuzatildi

- Foydalanuvchi natijasi (Windows, Git Bash, loyiha OneDrive papkasida): baza migratsiyasi o‘tdi, sayt, **6 ta botning hammasi
  haqiqiy Telegram’ga ulandi** (`ready (polling)`), API `0.0.0.0:4000`. Lekin «Telefon: http://192.168.56.1:4000» — VirtualBox
  adapteri (KI-44). Foydalanuvchiga: `ipconfig` → Wi-Fi IPv4 → ilovada `http://<ip>:4000` (qayta ishga tushirish shart emas).
- Tuzatildi: `scripts/lib/common.mjs` `pickLanIps()` (apparat manzili, Wi-Fi birinchi, .1 va 192.168.56/99 oxirida), xulosada
  boshqa manzillar; test `lan-ip.test.ts` 5/5 (eski mantiq 192.168.56.1 ni tanlardi — tekshirildi); core 150/150, typecheck, lint.
- Ogohlantirishlar (foydalanuvchi kompyuterida): bo‘sh xotira 0.2/3.8 GB; loyiha OneDrive’da (baza fayllari sinxronlanadi —
  `C:\28-maktab` ga ko‘chirish tavsiya); AI kalitlari `server/.env.example` da (o‘qilmaydi — «Ziyo» o‘chiq; `./kalit.sh`).
- **Keyingi aniq vazifa:** foydalanuvchi telefonda Wi-Fi manzili bilan kirishini tasdiqlashi; so‘ng AI kalitlarini `.env` ga
  ko‘chirish, papkani OneDrive’dan chiqarish; PR #5 merge (so‘rasa); VPS.

## CHECKPOINT — 2026-11-18 12:15, ilovada «Server» manzili va `npm run telefon` — VERIFIED (web eksport, CI), telefonda — sinalmagan

- Foydalanuvchi: «hozircha APK ishlasin — to‘g‘ri login va parol bilan kirishda xato chiqmasin». Tushuntirildi: ilova to‘g‘ri,
  `28maktab.uz` da hali maktab serveri yo‘q (boshqa sayt 404 qaytaradi) — server bo‘lmaguncha hech qanday ilova kira olmaydi.
- Qilindi (branch `claude/server-address`, PR #5 — PR #4 ni ham o‘z ichiga oladi): kirish oynasida «Server» manzili
  (`mobile/src/lib/server.ts`: internetda faqat https, http faqat shaxsiy tarmoqqa, faqat `/api/health` 28-MAKTAB serveri
  deb javob bersa saqlanadi, «Standart»), boshqa sayt javob bersa tushunarli xabar (KI-43), fonda joylashuv o‘z serverini
  saqlaydi, `plugins/lan-http.js`, `npm run telefon` (API Wi-Fi’ga ochiladi, manzil chiqadi; sayt paketida ham).
- Tekshiruvlar: `e2e:mobile` 194/194 (+14), `npm test` 416/416, typecheck (+ mobil), lint 478; `npm run telefon` bir martalik
  bazada — API tarmoq manzilida javob berdi; APK #8 **success** (`28-maktab-0.1.0-8-sinov.apk`), link foydalanuvchiga.
  ZIP’lar yangilandi (tokenlar faqat `bot/.env` da — skaner).
- Ma’lum: do‘kondagi Expo Go endi faqat SDK 58 (KI-42) — QR yo‘li vaqtincha ishlamaydi.
- **Keyingi aniq vazifa:** foydalanuvchi yangi ZIP’ni papkasiga ko‘chiradi (avval papka nusxasi; `data/`, `.env` saqlanadi),
  `npm install`, `npm run telefon` → telefonda APK #8: «Server» → chiqqan manzil → kirish. Natijani kutish; PR #5 merge
  (so‘rasa); VPS «tayyor» bo‘lsa — docs/VPS.md.

## CHECKPOINT — 2026-11-18 10:00, iPhone: sayt Safari motorida (WebKit) sinaldi — VERIFIED (GitHub runner); o‘zgarishlar main’da, yangi APK

- Foydalanuvchi: «to‘liq ishlaydigan qilib ber, iPhone uchun ham». Tushuntirildi: telefondan kirish uchun VPS kerak (buni
  faqat foydalanuvchi qila oladi), App Store ilovasi — Apple Developer akkaunti (yiliga 99 $). Foydalanuvchi iPhone uchun
  **saytni ilova sifatida** (bepul, Safari → «Bosh ekranga qo‘shish») tanladi.
- PR #2 va PR #3 foydalanuvchi so‘rovi bilan main’ga (`16ba44e`); APK #7 avtomatik — `28-maktab-0.1.0-7-sinov.apk`,
  `BUILD SUCCESSFUL in 16m 1s`, link foydalanuvchiga yuborildi (2026-12-18 gacha). Docker sinovi #6 (main) — success.
- iPhone sinovi (branch `claude/iphone-safari`, PR #4): `.github/workflows/iphone-safari.yml` — WebKit 26.6, sayt HTTPS
  orqali (bir martalik test CA), telefon o‘lchamlari iPhone Safari user-agent bilan. Yo‘lda topilgan va tuzatilgan sinov
  muammolari: DevTools faqat Chromium’da (→ Playwright hodisalari), http’da Safari production qoidalari (→ HTTPS front),
  kirishdan keyin darhol o‘tish yarim yuklangan kodni to‘xtatardi (→ settle). Run #5 — **success**: exam-files 61,
  premium 97, groups 114, telegram 13, web 119, import 37, phase4 26 — muammo 0. Mahalliy Chromium — o‘zgarmadi (7 to‘plam, 0).
- Sinalmagan: haqiqiy iPhone (VPS kerak); iPhone’dagi saytda fonda joylashuv yo‘q (faqat sahifa ochiq turganda).
- **Keyingi aniq vazifa:** foydalanuvchi PR #4 ni merge qilishni xohlasa — merge; VPS «tayyor» bo‘lsa — docs/VPS.md bo‘yicha
  o‘rnatish, so‘ng Android APK va iPhone (Safari → «Bosh ekranga qo‘shish») bilan haqiqiy domenda kirib tekshirish.

## CHECKPOINT — 2026-11-18 07:52, hamma funksiyalar qayta tekshirildi; ikki poyga tuzatildi — VERIFIED (haqiqiy Telegram va VPS — sinalmagan)

- Foydalanuvchi savoli: «hamma funksiyalari ishlayaptimi — Telegram bot va boshqa narsalar».
- Oxirgi kod (`claude/vps-deploy`) ustida hammasi qayta ishga tushirildi: build, typecheck (tokens/core/server/bot + mobil),
  lint, `npm test` (yakuniy: **416/416**), 15 ta E2E to‘plam (sayt, ilova ekranlari, 6 bot, Premium, jonli efir, import, AI, guruhlar, imtihonlar).
- Topildi va tuzatildi:
  - **KI-41** — test topshirish (sayt + telefon ilovasi): internetsiz «Topshirish» → aloqa qaytganda saqlash va topshirish
    bir vaqtda ketardi, saqlash ba’zan 409 olardi (`e2e:exam-files` ushladi). Endi «Topshirish» bosilgach alohida saqlash
    to‘xtaydi (`hold`/`release`). E2E’ga yangi tekshiruv qo‘shildi; u eski ilova yig‘masida **yiqiladi**, yangisida o‘tadi.
  - **KI-40** — `live.test.ts` poygasi (xabarnoma `ready` dan bir lahza keyin yoziladi): test kutadi; dastur o‘zgarmadi.
- Bu muhitdan tekshirib bo‘lmaydi: haqiqiy Telegram (`api.telegram.org` yopiq — botlar Bot API o‘rinbosarida sinalgan),
  `28maktab.uz` (allowlist’da yo‘q), LiveKit media (KI-29), telefonda fon joylashuvi (KI-30), Eskiz SMS, APK bilan kirish (VPS kerak).
- Foydalanuvchi muhitida hozir: sayt va botlar faqat kompyuterda `npm run dev` ishlab tursa; telefon ilovasi VPS’siz kira olmaydi.
- **Keyingi aniq vazifa:** foydalanuvchi kompyuterida `npm run tekshir` (tokenlar, AI kalitlari, SMS, baza — niqoblangan
  natija); VPS «tayyor» bo‘lsa — docs/VPS.md bo‘yicha o‘rnatish va haqiqiy domen bilan sayt/ilova/botlarni tekshirish.

## CHECKPOINT — 2026-11-18 00:30, serverga (VPS) o‘rnatish va ko‘chirish — VERIFIED (GitHub Docker), haqiqiy VPS kutilmoqda

- Muammo: telefondagi APK «The page could not be found» — ilova `https://28maktab.uz` ga ulanadi, u yerda server yo‘q
  (boshqa xosting javob beradi; serverimiz 404 da «Topilmadi» deydi). Server faqat kompyuterda (`npm run dev`).
- Foydalanuvchi tanlovi: **VPS**. Unga VPS (Ubuntu 24.04, 2–4 GB) va DNS (A yozuvi) haqida aytildi; «tayyor» deb
  yozishi kutilmoqda (IP va parolni yubormaslik aytildi).
- Kod (branch `claude/vps-deploy`, PR #3 → main, PR #2 ni ham o‘z ichiga oladi): `deploy/ornatish.sh`, `deploy/kochirish.sh`,
  `docs/VPS.md`, `.github/workflows/server-docker.yml`; Docker PostgreSQL 18; compose sozlamalari; tuzatishlar KI-37/38/39.
- Tekshiruvlar: GitHub «Server — Docker sinovi» run #3 — **success** (o‘rnatish 6/6, direktor kirishi, ilova tokeni,
  zaxira 74 jadval/50 qator + tiklash sinovi, ko‘chirish 5/5, keyin: ma’lumot nusxadan, eski baza saqlangan, huquqlar
  joyida). Run #1 (bo‘sh M28_SETUP_CODE) va #2 (restore RLS’da) — xatolar topilib tuzatildi. Mahalliy: `npm test`
  416/416 (core 145, server 209, bot 62), `restore-grants.test.ts` (tuzatishsiz yiqiladi — tekshirildi), CLI backup →
  restore RLS rejimida, actionlint + shellcheck toza, lint, typecheck.
- **Keyingi aniq vazifa:** foydalanuvchi «tayyor» desa — docs/VPS.md bo‘yicha boshqarish: kompyuterda zaxira (PostgreSQL 18
  Command Line Tools + «Hozir zaxira nusxa olish»), `scp`, `bash deploy/ornatish.sh`, `bash deploy/kochirish.sh …`,
  so‘ng sayt/ilova/botlarni haqiqiy domen bilan tekshirish; xato chiqsa — `docker compose logs` dan tuzatish.

## CHECKPOINT — 2026-11-17 23:40, o‘quvchilar: `ism.familiya` loginlar va umumiy boshlang‘ich parol — VERIFIED

- Foydalanuvchi so‘rovi: «o‘quvchilarning hammasining paroli bir xil bo‘lsin, logini `rustam.esanov` kabi».
- Qaror: parol kodga yozilmadi (CLAUDE.md) — administrator saytda o‘zi kiritadi, serverda faqat xesh. Login qoidasi
  **maktab sozlamasi** (ko‘p maktabli platforma: boshqa maktablar `familiya.ism` da qoladi). Umumiy parol — vaqtinchalik:
  birinchi kirishda almashtirish majburiy, `TEMP_PASSWORD_DAYS` kun, o‘ziniki qilib bo‘lmaydi. «Ularga qo‘llash» faqat
  hali kirmagan o‘quvchilarga; o‘z parolini qo‘yganlar va qo‘lda yozilgan loginlar o‘zgarmaydi (xavfsizlik).
- Kod: `packages/core/src/services/student-accounts.ts` (yangi), `lib/text.ts` (`loginFromName(fullName, style)`),
  `services/school.ts` (getterlar), `services/users.ts`, `import/plan.ts`, `services/imports.ts`, `services/pdf.ts`,
  `services/audit.ts`; `server/src/routes/admin.ts`, `routes/auth.ts`; `web/src/pages/admin/School.jsx` (karta),
  `Users.jsx`; `drizzle/0030_student_accounts.sql`; testlar `server/src/test/student-accounts.test.ts`, `units.test.ts`,
  `e2e/live.mjs`.
- Tekshiruvlar: `npm test` 415/415 (core 145, server 208, bot 62); typecheck, build, lint (472 fayl) — o‘tdi; drift yo‘q;
  eski reliz bazasi → 0030 zaxira+tiklash bilan 17/17; RLS bitta maktab rejimi 5/5; e2e smoke 97, modules 172, live 96
  (+16 yangi: kompyuter va telefon), import 37, phase4 26, bots 31, web 119.
- Mobil ilova va Telegram botlar o‘zgarmadi (ilova xatoni serverdan o‘zi ko‘rsatadi; bot login varaqasi PDF’i yangi
  holatni ham chiqaradi).
- **Keyingi aniq vazifa:** foydalanuvchi yangi ZIP’ni o‘rnatadi (`server/.env`, `data/` saqlanadi; migratsiya 0030 o‘zi
  ishlaydi), saytda `ism.familiya` ni tanlaydi, umumiy parolni kiritadi va «Ularga qo‘llash» ni bosadi; GitHub — PR.

## CHECKPOINT — 2026-11-17 22:25, foydalanuvchi ZIP’i → GitHub `main`

- Foydalanuvchi o‘z kompyuteridagi papkani yubordi («28-maktab-hammasi (2).zip», 30 620 fayl, 619 MB) va «yuklab ber»
  dedi. Tarkibi: `node_modules` 530 MB (Windows), `data/` 74 MB (lokal baza), `bot/.env`, `server/.env`, tashqi papkada
  `28-maktab-launcher` package.json.
- GitHub’dagi branch bilan solishtirildi (`.gitignore` qo‘llangan holda): **605 manba fayl — ro‘yxat bir xil**; mazmunda
  faqat 2 farq: `package-lock.json` (npm metama’lumoti: 26 ta `@esbuild/*` da `peer` belgisi; versiyalar o‘zgarmagan) va
  `server/.env.example` — **4 ta AI kaliti haqiqiy qiymat bilan yozilgan** (ANTHROPIC/OPENAI/GEMINI/GROQ). Ikkalasi ham
  yuklanmadi: `.env.example` bo‘sh qiymatlarda qoldi, foydalanuvchiga kalitlarni `server/.env` ga ko‘chirish aytildi.
- GitHub’ga yuklanmaydi (ataylab): `node_modules`, `data/` (maktab ma’lumotlari), `.env` fayllar (tokenlar, kalitlar).
- PR #1 foydalanuvchi so‘rovi bilan `main` ga merge qilindi (e19bd35) → `main` ga push — APK avtomatik yig‘ildi:
  run #5 (push, `main`) **success** — `BUILD SUCCESSFUL in 33m 51s`, `28-maktab-0.1.0-5-sinov.apk` (64,9 MB), artifact
  `28-maktab-android-5` (2026-12-17 gacha). PR tekshiruvi #4 — success.
- **Keyingi aniq vazifa:** APK’ni telefonda sinash; Google Play uchun imzo kaliti secret’lari.

## CHECKPOINT — 2026-11-17 18:10, GitHub’ga yuklash va birinchi APK yig‘ish — VERIFIED (telefon — sinalmagan)

- Foydalanuvchi so‘rovi: «git hubda ishga tushurib ber, apk avtomatik ishga tushur».
- Kod: `jahongir1111/28-maktab` (private; xotirada loyiha repozitoriysi). `main` da faqat «Initial commit» (README) bor
  edi — tarix o‘chirilmadi: yangi branch `claude/ilova-build` (commit 582fba3, 605 fayl), **PR #1 → main** ochildi
  (merge — foydalanuvchida). Sirlar: skan 0 (tokenlar, bot raqamlari, egasining chat ID’si); `.env`, kalit, `data/` yo‘q.
- Workflow: `main` ga `mobile/` push → APK avtomatik (`if` va `FORMAT` o‘zgardi); `actionlint`/`shellcheck` toza, 6/6.
- Teg push (`ilova-v0.1.0`) — sessiyaning git proksisi **403** bilan rad etdi (aylanib o‘tilmadi). Yig‘ish REST API
  orqali `workflow_dispatch` bilan boshlandi (branch’dagi workflow).
- GitHub natijasi: run #1 (PR tekshiruvi) — success; **run #2 (APK) — success**: Gradle 9.3.1, NDK 27.1.12297006,
  `BUILD SUCCESSFUL in 31m 10s`, `28-maktab-0.1.0-2-sinov.apk` (64,9 MB, sinov kaliti), artifact `28-maktab-android-2`
  (https://github.com/jahongir1111/28-maktab/actions/runs/44084032100, 2026-12-17 gacha).
- Mahalliy, aynan shu commit daraxtida: build, typecheck, lint, `npm test` **411/411**; mobil `npm ci`, `tsc`,
  `expo export --platform android`, `expo prebuild` — o‘tdi.
- Bu yerdan bo‘lmadi: artifact’ni yuklab olish (`*.blob.core.windows.net` — 403) → APK chatga yuborilmadi; telefonda
  o‘rnatib sinash. Yangi kuzatuv: KI-35 (reanimated/worklets versiyasi — asl lockfile’dan beri).
- **Keyingi aniq vazifa:** foydalanuvchi PR #1 ni merge qiladi (shunda «Run workflow» tugmasi va `main` ga push’da avtomatik
  APK); APK’ni telefonda sinaydi; Google Play uchun imzo kaliti secret’lari; xato chiqsa — run logidan tuzatish.

## CHECKPOINT — 2026-11-17 17:20, mobil ilovani GitHub Actions’da yig‘ish

- Qilindi: `.github/workflows/ilova-build.yml` (tekshiruv har push/PR’da; Android APK/AAB — qo‘lda yoki `ilova-v*` teg;
  iOS — EAS, ixtiyoriy), `mobile/plugins/release-signing.js`, `mobile/eas.json`, `mobile/app.config.ts` (versiya va build
  raqami muhitdan), `mobile/.gitignore`, `mobile/README.md` (yo‘riqnoma: o‘zgaruvchi, kalit, secret’lar, iOS),
  `scripts/package-apps.mjs` (ilova ZIP’iga workflow).
- Tekshirildi: actionlint + shellcheck toza; qobiq qadamlari 6/6 (soxta Gradle); `expo prebuild` natijasi; Android JS
  to‘plami; mobil `tsc`, web eksport, `e2e:mobile` 179/179. **Gradle — bu yerda yo‘q** (KI-34): birinchi yig‘ish GitHub’da.
- Kerak bo‘ladigan sozlamalar (GitHub → Settings → Secrets and variables → Actions): variable `EXPO_PUBLIC_API_URL`;
  Google Play uchun secret’lar `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
  `ANDROID_KEY_PASSWORD`; iOS uchun `EXPO_TOKEN` + `EAS_PROJECT_ID`.
- **Keyingi aniq vazifa:** foydalanuvchi GitHub’da birinchi marta ishga tushiradi; xato bo‘lsa — ish logidan tuzatish.

## CHECKPOINT — 2026-11-17 16:40, bot tokenlari va to‘rt alohida ZIP (foydalanuvchi so‘rovi bilan)

- Foydalanuvchi 6 ta bot tokenini berdi va ularni o‘zi qo‘ya olmasligini aytib, joylashni so‘radi. **Istisno sifatida**
  (loyiha qoidasi «token ZIP’ga chiqmaydi» — foydalanuvchining aniq so‘rovi bilan) tokenlar faqat `bot/.env` ga yozildi:
  `28-maktab-bot.zip` → `28-maktab-bot/bot/.env`, `28-maktab-hammasi.zip` → `28-maktab/bot/.env` (fayl huquqi 0600).
  Yozish — loyihaning o‘z vositasi bilan (`scripts/launcher.mjs write-tokens`; Premium bot va egasining chat ID’si —
  `setLine`). Moslik: `TELEGRAM_BOT_TOKEN` — @user28_cod_bot, `BOT_ADMIN_TOKEN` — @Maktab_28_admin_uz_bot,
  `BOT_TEACHER_TOKEN` — @Maktab_28_bot, `BOT_STUDENT_TOKEN` — @Maktab_28_maktab_Oquvchilar_bot, `BOT_PARENT_TOKEN` —
  @Maktab28Otaona_bot, `TELEGRAM_ADMIN_BOT_TOKEN` — @super_adminuz_bot, `TELEGRAM_ADMIN_CHAT_ID` — egasining chat ID’si.
- Tekshirildi: 6 ta token har xil; `launcher.mjs tokens` → «all admin teacher student parent»; botning o‘z sozlama
  parseri hammasini qabul qiladi (`TELEGRAM_MODE=polling`); skan — tokenlar faqat shu ikki `bot/.env` da, `ilova` va
  `sayt` ZIP’larida yo‘q. **Telegram bilan tekshirilmagan** (bu muhitdan api.telegram.org’ga ulanish yo‘q, `check-token` → 4).
- Ishchi papkada `.env` yo‘q (tokenlar faqat yetkazilgan ZIP’larda); vaqtinchalik nusxalar o‘chirildi.
- Yetkazildi: `28-maktab-ilova.zip`, `28-maktab-sayt.zip`, `28-maktab-bot.zip`, `28-maktab-hammasi.zip`.

## CHECKPOINT — 2026-11-17 16:30, davomi (o‘sha topshiriq, 1–7-bo‘limlar) — VERIFIED (media va haqiqiy telefon — BLOCKED)

Davomdan oldin tekshirildi: `PROGRESS.md`, kod, migratsiyalar, testlar. Ishchi papka git repozitoriysi emas (asl ZIP’da
git tarixi yo‘q) — holat fayllar va testlar bo‘yicha. 10:30–15:55 orasida muhit to‘xtadi (fon regressiyasi yarim
yo‘lda qoldi, Postgres to‘xtagan edi) — yakuniy nusxada hammasi qaytadan ishga tushirildi.

### Bajarilgan ishlar (shu davomda)
1. **Boshlanishdan oldin eslatma** — `sendLiveLessonsStartingSoon` (`packages/core/src/services/online-lessons.ts`,
   10 daqiqa: barcha sinf/guruh o‘quvchilari va o‘qituvchi) va `sendMeetingsStartingSoon` (`meetings.ts`, 15 daqiqa:
   taklif qilingan ota-onalar, «Bandman» dan tashqari, va o‘tkazuvchi); fon ishi `live-soon` (`server/src/jobs.ts`, har
   daqiqa, har maktab); bir marta (`dedupeKey`); Telegram tugmasi — `bot/src/registry.ts`.
2. **Ilovada efirni rejalashtirish** — `mobile/src/app/(app)/new-live-lesson.tsx` (yangi), «Jonli efir» bo‘limidagi
   tugma (`online-lessons.tsx`), dars ekranida tasdiq bilan «Efirni bekor qilish» (`lesson/[id].tsx`), `_layout.tsx`.
3. **Ilova yopiq bo‘lsa ham joylashuv** (o‘quvchi alohida yoqadi) — `mobile/src/lib/backgroundLocation.ts` (+ `.web.ts`),
   `location.tsx`, `ShareBanner.tsx`, `auth.tsx`, `storage.ts`, `app.config.ts`; paket `expo-task-manager` ~57.0.21.
4. **Fon uchun alohida token** — migratsiya `0029_location_push_token` (faqat qo‘shuvchi), core `issueSharePushToken`,
   `revokeSharePushToken`, `recordPushedPosition` (`location.ts`), server `POST/DELETE /api/me/location/share/background`,
   `POST /api/location/push` (`server/src/routes/location.ts`).
5. Hujjatlar: `docs/LIVE.md`, `CHANGELOG.md`, `FEATURE_STATUS.md`, `KNOWN_ISSUES.md` (KI-29, KI-30, KI-32),
   `TEST_REPORT.md` §15, `KONTEKST.md`.

### Tekshiruvlar (haqiqatan ishga tushirilgan, yakuniy nusxada)
build, typecheck, lint (469 fayl), mobil `tsc`, `expo export` — o‘tdi; `npm test` **411/411** (core 145, server 204,
bot 62); migratsiya 30 ta — 16/16, bitta maktab rejimi 5/5, sxema farqi yo‘q; E2E: smoke 97 (0 muammo), modules 172,
live 80, mobile **179**, load (2xx), bots 31, web 119, groups 114, import 37, phase4 26, resilience 18, ai 21,
premium 97, telegram 13, exam-files 60, all-bots 16 — hammasi o‘tdi.

### Xatolar
- Topilgan va tuzatilgan (shu davomda): iOS’da qulflangan telefonda fon vazifasi hisob tokenini o‘qiy olmasdi (Keychain
  «qulf ochilganda») → ulashish o‘zi to‘xtab qolardi; endi alohida, faqat joylashuv yuboradigan sessiya tokeni
  («birinchi ochilgandan keyin» darajasida). `liveAudience` ustidagi takroriy izoh olib tashlandi.
- Ochiq: yo‘q (testlarda 0 ta yiqilgan).

### Qolgan vazifalar (bu muhitda bajarib bo‘lmaydi)
- **Haqiqiy video/ovoz (KI-29):** LiveKit binari va Go modullari yopiq (`proxy.golang.org`, `sum.golang.org` — 403;
  GitHub release fayllari, Docker Hub). Kerak: claude.ai → Settings → Capabilities’da shu domenlarga ruxsat **yoki**
  `livekit_1.13.11_linux_amd64.tar.gz` ni biriktirish **yoki** serverda `docker compose --profile live up -d`
  (`.env`: `LIVE_DOMAIN`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) va `docs/LIVE.md` §9.
- **Haqiqiy telefon:** fon joylashuvi, kamera/mikrofon WebView’da, native yig‘ma (EAS); Google Play «Background location»
  deklaratsiyasi (`docs/LIVE.md` §8).
- Server tomonida yozib olish (LiveKit Egress) — yo‘q, yozuv host brauzerida (KI-31); ilova chiptalari jarayon xotirasida
  (KI-33).
- ULTIMATE prompt ketma-ketligidan (bu topshiriqqa kirmaydi): ikki til (uz-Cyrl to‘liq), dizayn bosqichi.

**Keyingi aniq vazifa:** LiveKit bilan haqiqiy media sinovi (binari biriktirilsa yoki domenlarga ruxsat berilsa — shu
yerda: LiveKit’ni ishga tushirib, `e2e/live.mjs` ga ikki brauzer orasida haqiqiy video/ovoz tekshiruvini qo‘shish);
aks holda serverda `docs/LIVE.md` §9. Davom ettirish uchun fayllar: `server/src/routes/live.ts`, `web/src/components/LiveRoom.jsx`,
`e2e/live.mjs`, `packages/core/src/testing/fake-livekit.ts`.

## CHECKPOINT — 2026-11-17 09:45, jonli efir, ota-onalar majlisi, Premium sinov, jonli joylashuv — VERIFIED (media — BLOCKED)

Topshiriq: «JONLI EFIR, OTA-ONALAR MAJLISI, PREMIUM VA LIVE LOCATION». Batafsil — `docs/LIVE.md`, testlar —
`TEST_REPORT.md` §14, holatlar — `FEATURE_STATUS.md`, cheklovlar — `KNOWN_ISSUES.md` KI-29…KI-33.

### Bajarilgan ishlar
- **Baza:** migratsiya `0028_live_meetings` (faqat qo‘shuvchi; jonli efir, yozuvlar va ko‘rish tarixi, majlislar, takliflar,
  ishtirok, joylashuv sessiyalari — hammasi RLS bilan, jami 57 jadval; `live_recordings_open_uq` — bir efirda bitta yozuv,
  `subscriptions_trial_uq` — bitta sinov). Mavjud ma’lumot o‘chirilmagan; ma’lumotli bazada 0025 → 0028 sinovi 16/16.
- **Jonli efir:** LiveKit (WebRTC SFU) — server tokeni (host/speaker/viewer, 2 soat), xona maktab bo‘yicha, simulcast va
  adaptiv sifat, qayta ulanish, mikrofon/kamera/ovoz/to‘liq ekran/ekran ulashish, webhook (imzo). Sozlanmagan bo‘lsa
  hamma joyda ochiq aytiladi. O‘qituvchi menyusida **«Jonli efir»** (`/app/live`, ilovada «Boshqa» → «Jonli efir»):
  rejalashtirish (sinf + qo‘shimcha sinf/guruhlar, sana, vaqt), boshlash, tugatish, «Efirda qatnashganlar». Faqat tanlangan
  sinf o‘quvchilari ko‘radi; boshlanganda ochiq sahifa o‘zi xonaga o‘tadi, Telegram’da «🔴 Jonli darsga kirish».
- **Yozib olish:** host brauzerida, 5 s bo‘laklar, takrorga chidamli yuklash, ffmpeg (MP4 H.264 + 360p), saqlash muddati
  (ADMIN sozlaydi), ko‘rish tarixi, o‘chirish. Kirish: xodimlar — hammasi; Premium/sinov — yuqori sifat va yuklab olish;
  Premiumsiz — 360p, 3 kun, keyin Premium sahifasi.
- **Premium:** bir martalik 3 kunlik bepul sinov (kartasiz, pullikka aylanmaydi, 1 kun oldin ogohlantirish); mavjud
  tariflar va to‘lov tartibi o‘zgarmadi; huquq har so‘rovda serverda tekshiriladi.
- **Ota-onalar majlisi:** ADMIN yoki sinf rahbari belgilaydi (sayt, ilova; bot — ko‘rish va javob); taklif faqat sinfning
  bog‘langan ota-onalariga (sinf, vaqt, mavzu, «Majlisga qo‘shilish»); «Qatnashaman»/«Bandman» (sayt, ilova, Telegram);
  o‘zgartirish/bekor qilish xabari; avtomatik ochilish; yozib olish faqat oldindan aytilganda va rozilik bilan; qatnashmaganlarga
  yozuv havolasi va ko‘rmaguncha kunlik eslatma; yozuv faqat shu majlis ota-onalariga, Premium shart emas.
- **Jonli joylashuv:** ota-ona so‘rovi → o‘quvchida «Ota-onam joylashuvimni ko‘rishiga ruxsat berish» (profil, har sahifa va
  ekran tepasida, Telegram) → rozilik (istalgan vaqtda bekor); sessiya 15 daqiqa – 12 soat, doimiy qizil chiziq,
  harakatda yangilanish, GPS/internet/ruxsat holati, eski nuqta jonli emas, faqat oxirgi nuqta, faqat tasdiqlangan ota-ona.
- **Mobil ilova:** jonli xona (WebView + bir martalik chipta), majlislar (ro‘yxat, sahifa, yangi majlis, bekor qilish tasdiq
  bilan), «Jonli efir» bo‘limi, yozuv pleyeri, Premium sinov, joylashuv sessiyasi va chiziqlar, kamera/mikrofon ruxsatlari,
  bildirishnomadan majlis/joylashuv ekrani.
- **Telegram:** majlis kartasi va javob tugmalari, «👪 Majlislar» / `/majlis`, jonli dars va yozuv kartalari, eslatmalar;
  takroriy xabar yo‘q (`dedupeKey`), yuborilmagani 30 soniyalik navbat bilan qayta yuboriladi.
- **Hujjatlar:** `docs/LIVE.md` (yangi), `docs/MULTI_SCHOOL.md`, `README.md`, `CHANGELOG.md`, `TEST_REPORT.md` §13–14,
  `FEATURE_STATUS.md`, `KNOWN_ISSUES.md`.

### Tekshiruvlar (shu nusxada, haqiqatan ishga tushirilgan)
`npm run build`, `npm run typecheck`, `npm run lint` (466 fayl), mobil `tsc` va `expo export` — o‘tdi; `npm test` **408/408**
(core 145, server 201, bot 62); migratsiya 16/16 va 5/5, sxema farqi yo‘q; E2E: live **80/80**, mobile **169/169**,
smoke **97** (0 muammo), modules **172/172**, bots 31/31, web 119/119, groups 114/114, import 37/37, phase4 26/26,
resilience 18/18, ai 21/21, premium 97/97, telegram 13/13, exam-files 60/60, all-bots 16/16, load — hammasi 2xx.

### Topilgan va tuzatilgan xatolar
- «Maktab va sozlamalar»da ikkinchi «Saqlash» tugmasi (smoke yiqildi) → «Muddatlarni saqlash».
- Ulashish boshlangach profil kartasi va ilova ekrani «joylashuv yuborilmagan» deb qolardi → yuborilgan nuqta holatga yoziladi.
- Ilovada media server sozlanmagan majlisni bekor qilib bo‘lmasdi → bekor qilish har doim (tasdiq dialogi bilan).
- Ilovada majlis va joylashuv bildirishnomasi hech narsa ochmasdi → majlis / «Joylashuv» ekrani ochiladi.
- O‘quvchiga so‘rov topshiriqdagi so‘zlar bilan ko‘rsatilmasdi → «Ota-onam joylashuvimni ko‘rishiga ruxsat berish» (server, sayt,
  ilova, bot; testlar bilan).
- O‘qituvchi menyusida alohida «Jonli efir» bo‘limi yo‘q edi → `/app/live` va ilovada «Jonli efir».
- Sinovlar: telefon o‘lchamidagi xarita tekshiruvi kesilgan plitkalarni xato deb hisoblardi; `exam-files` rasm tekshiruvi
  dangasa yuklanadigan rasmni kutmasdi (birinchi yugurishda 59/60) — ikkalasi sinovda tuzatildi.

### Qolgan vazifalar va ochiq masalalar
- **Haqiqiy video/ovoz (WebRTC media) bu muhitda sinalmagan** (KI-29): LiveKit binari va image’ini yuklab bo‘lmadi. Serverda
  `docker compose --profile live up -d` → `docs/LIVE.md` §9 bo‘yicha qo‘lda sinash. (`livekit_1.13.11_linux_amd64.tar.gz`
  biriktirilsa — shu muhitda ham haqiqiy media E2E qo‘shiladi.)
- Haqiqiy telefon (GPS, kamera, WebView, native yig‘ma) va haqiqiy Telegram — sinalmagan (o‘rinbosarlar bilan sinalgan).
- Server tomonida yozib olish (LiveKit Egress) yo‘q — yozuv host brauzerida (KI-31).
- Ilovada efirni rejalashtirish yo‘q (saytda) (KI-32); ilova chiptalari jarayon xotirasida (KI-33).
- Orqa fonda joylashuv yuborilmaydi — ataylab (KI-30).
- ULTIMATE prompt ketma-ketligidan qolganlar: U2 ikki til (uz-Cyrl to‘liq tarjima), U4 dizayn bosqichi, §17–§18, §22, §29,
  §33 PARTIAL bandlari (pastdagi «REJA YANGILANDI» bo‘limi).

**Keyingi aniq vazifa:** LiveKit bilan haqiqiy media sinovi (binari biriktirilsa — shu yerda E2E; aks holda serverda §9);
keyin ULTIMATE ketma-ketligi: ikki til (uz-Cyrl) va dizayn bosqichi.

## CHECKPOINT — 2026-11-16 15:40, ko‘p maktabli tizim (3-bosqich) — VERIFIED (yakunlandi 2026-11-17, `TEST_REPORT.md` §13)

**Bajarildi (kodda, testlangan):**
- Migratsiyalar `0026_multi_school` (`schools`, 28-MAKTAB standart maktab, 50 jadvalga `school_id`, maktab bo‘yicha
  noyoblik, egasi maktabsiz: `users_school_role_chk`) va `0027_tenant_rls` (`m28_app` roli, 50 jadvalda RLS; `schools` —
  faqat o‘z qatori; `school_applications`, `platform_owner` — faqat platforma rejimida). Yangi bazada ham ishlaydi (enum
  qiymati matn sifatida solishtiriladi).
- `packages/core/src/db/tenant.ts` (AsyncLocalStorage: `withSchool`, `asPlatform`, `inSchoolOf`, `requireSchoolId`),
  `db/index.ts` pool o‘ramasi (har ulanish maktabga tayyorlanadi; `tenantIsolation()`), migratsiya va test tozalash —
  platforma rejimida.
- Server: har so‘rov konteksti (onRequest + preValidation), sessiya va login — barcha maktablar bo‘yicha, faol bo‘lmagan
  maktab rad etiladi (`school_inactive|school_suspended|school_rejected`); fon ishlari — har maktab uchun yoki platforma
  bo‘yicha; zaxira nusxa — platforma rejimida; start’da `assertSchoolsIsolated`.
- Bot: rol botlari yuboruvchining maktabida ishlaydi, to‘xtatilgan maktabga rad; Premium bot (xaridor va tasdiqlovchi —
  buyurtma maktabida), platforma boti — platforma rejimida; bildirishnoma yetkazish — platforma rejimida.
- SUPER_ADMIN: `services/schools.ts` + `/api/platform/schools*` (ro‘yxat, faollashtirish birinchi ADMIN bilan, to‘xtatish,
  qayta yoqish, rad etish); arizani tasdiqlash maktabni yaratadi (`approved`).
- Testlar: `server/src/test/multi-school.test.ts` (5 ta: API va baza darajasida izolyatsiya, to‘xtatish, faollashtirish).
  Server 185+5, bot 58 — PASS.

**Qolgan (shu bosqich):** sayt UI (Platforma → «Maktablar»), core testlarini qayta ishga tushirish, migratsiya sinovi
ma’lumotli bazada (0025 → 0027, zaxira bilan), E2E regressiya, hujjatlar, ZIP, hisobot.
**Yakunlandi (2026-11-17):** «Maktablar» sahifasi (`e2e:modules`), core 145/145, migratsiya 16/16 va 5/5 (0028 bilan),
butun E2E regressiya, `docs/MULTI_SCHOOL.md`, `CHANGELOG.md`; ZIP — jonli efir bosqichi bilan birga.

## REJA YANGILANDI — 2026-11-16 14:15, ULTIMATE promptning to‘liq matni keldi (§17.1 davomi … §37)

Ustuvorlik — promptning §35 tartibi: 3) auth, rollar, **tenant izolyatsiyasi** → 4) admin va asosiy modullar →
5) import va testlar → 6) onlayn darslar → 7) Telegram botlar → 8) Premium va to‘lov → 9) Ziyo AI → 10) mobil →
11) **ko‘p tillilik va dizayn** → 12) yakuniy test. Shuning uchun kirill bosqichi oxirga suriladi.

Kirill ishi to‘xtatilgan holat (davom ettirish uchun): `packages/core/src/i18n/cyrillic.ts` (lotin → kirill, imlo
qoidalari va o‘zlashmalar, 35 test `src/test/cyrillic.test.ts`), `web/src/lib/i18n.jsx` (BCP 47, 18 til ro‘yxati,
`tr()`, tanlov saqlanadi, sahifa qayta ochiladi; `uz-Cyrl` hozircha `ready: false` — yarim tarjima ko‘rsatilmaydi),
`web/src/i18n/uz-Cyrl.json` (menyu matnlari), `scripts/i18n/wrap-texts.mjs` (sayt matnlarini `tr()` ga o‘raydigan
vosita: sinov nusxasida 67 fayl, 2832 joy, 2152 kalit, 140 qo‘lda ko‘riladigan joy). Ishlatilmagan.

Yangi bo‘limlar bo‘yicha qolgan ishlar (kod bilan solishtirilgan):
- **§5/§24–26 Ko‘p maktabli tizim** — NOT_IMPLEMENTED (keyingi bosqich, dizayn — `docs/MULTI_SCHOOL.md`).
- **§17.1** @user28_cod_bot rol menyulari ro‘yxat bo‘yicha (STUDENT/TEACHER/PARENT/ADMIN/SUPER_ADMIN), yangi akkaunt va
  Telegram bog‘lash so‘rovlari ADMIN’ga (User ID, Telegram ID, rol, vaqt, holat; tasdiq/rad), @super_adminuz_bot
  yaratadigan bir martalik, maqsadga va akkauntga bog‘langan ID — PARTIAL (menyular bor, ro‘yxat bilan solishtirilmagan).
- **§17.2** to‘lov holatlari nomlari (CREATED … EXPIRED), tarifni ADMIN ruxsat doirasida o‘zgartirishi — PARTIAL.
- **§18** Premium’ni **vaqtincha to‘xtatish / qayta faollashtirish**; TEACHER va ADMIN akkauntlariga ham (hozir rol
  bo‘yicha bepul) — NOT_IMPLEMENTED; tarix 3 kun / 3 oy — bor (tekshiriladi).
- **§22** bildirishnoma sozlamalari — bor (`notification_preferences`), email kanali — NOT_IMPLEMENTED.
- **§29** @user28_cod_bot hodisalari (bog‘lash, verification, yangi so‘rov) adminlarga — PARTIAL.
- **§33** admin sozlamalari: logo, ranglar, tariflar, Premium imkoniyatlari, Telegram, bildirishnoma, davomat, import,
  saqlash muddatlari, til — PARTIAL (maktab ma’lumotlari, karta, AI, test davomiyligi bor).
- **§6–7** dizayn va ikki til — 11-bosqich.

## CHECKPOINT — 2026-11-16, ULTIMATE prompt 1-bosqich (VERIFIED)

**Completed:** «Test boshlandi» va tugash oldidan eslatma (`sendExamNotices`, har daqiqa; `exam.opened`,
`exam.closing`; bot kartalari); ADMIN standart test davomiyligi (migratsiya `0025_exam_defaults`,
`/api/admin/settings/exams`, «Maktab va sozlamalar» → «Test sozlamalari»); ADMIN va platforma egasi saytda Premium
boshqaradi (`server/src/routes/premium-manage.ts`, `web/src/pages/admin/PremiumManage.jsx`, `searchPremiumUsers`);
ikki bot modeli holati to‘g‘ri (`generalSummary` umumiy botni ham ko‘rsatadi; `npm run dev`, «Botlar holati»);
`/register` sahifasi.

**Tests passed:** build, typecheck, lint; `npm test` 353/353; E2E hammasi (all-bots 16/16, premium 97/97, smoke 97,
modules 156, mobile 112, bots 31, web 119, groups 114, import 37, phase4 26, resilience 18, ai 21, telegram 13,
exam-files 60, load); `npm run dev` ikki bot bilan 13/13. Batafsil — `TEST_REPORT.md` §12.

**Tests failed:** yo‘q. **Blocked:** haqiqiy Telegram, haqiqiy to‘lov, haqiqiy telefon.

**Next exact task:** 2-bosqich — ikki til. Reja: (1) `web/src/lib/i18n.jsx` ni hamma sahifaga yoyish — matnlarni
kalitlarga ko‘chirish (avtomatik ajratish skripti + qo‘lda tekshirish), (2) uz-Cyrl lug‘ati (to‘g‘ri imlo: «ц», «ё», «ю»,
«я», «ъ», «ь», oy nomlari, rus o‘zlashmalari), (3) boshqa tillar ro‘yxati — tanlansa joriy tilda «Tez orada qo‘shiladi /
Тез орада қўшилади», til o‘zgarmaydi, (4) sana/son formatlari locale bo‘yicha, (5) ilova va bot xabarlari, (6) E2E:
kirill rejimida sahifalarda lotin matn qolmaganini tekshirish.

## REJA — 2026-11-16, «28-MAKTAB — ULTIMATE MASTER PROMPT» (fayl §17.1 da uzilgan: 803 qator)

Solishtiruv natijasi (kod bo‘yicha tekshirildi):
- **Bor:** 5 rol; public sahifalar (Home, About, Features, Pricing, FAQ, Contact, Login, Privacy, Terms, Apply); ADMIN
  menyusi (foydalanuvchilar, import + rollback, sinflar, fanlar, mavzular, jadval — o‘qituvchi va xona to‘qnashuvi
  tekshiriladi, testlar, kutubxona, onlayn darslar, sertifikatlar, hisobotlar, e’lonlar, bog‘lash arizalari, karta
  to‘lovlari, obunalar, maktab, AI sozlamalari, audit, monitoring); davomat (LEFT_EARLY bilan); fayldan testlar (fayldagi
  davomiylik o‘qiladi, natijalarda topshirgan/topshirmaganlar); onlayn darslar (scheduled/live/ended/cancelled); 2 bot
  modeli kodda bor (`TELEGRAM_BOT_TOKEN` rol botlari yo‘q bo‘lsa hamma rollarga xizmat qiladi); Telegram uzish — parol
  bilan; til arxitekturasi (`web/src/lib/i18n.jsx`, faqat menyu kalitlarda, uz-Cyrl tayyor emas).
- **Yo‘q:** ko‘p maktabli tizim (schools, school_id, tenant izolyatsiyasi; arizada ACTIVE/SUSPENDED yo‘q); uz-Cyrl to‘liq
  tarjima va barcha matnlar kalitlarda; ADMIN’ning saytda Premium berishi/uzaytirishi/bekor qilishi; testning ADMIN
  belgilaydigan standart davomiyligi; «test boshlandi» va «tugashiga oz qoldi» xabarlari; Register sahifasi; yangi dizayn.

Bosqichlar:
1. **Mavjud modullardagi bo‘shliqlar** — test: ADMIN standart davomiyligi, «test boshlandi» va tugash oldidan eslatma
   (sayt/ilova + Telegram, faqat o‘sha sinf/guruh); ADMIN saytda Premium boshqaradi (topish, berish, uzaytirish,
   muddatni o‘zgartirish, bekor qilish, tarix); 2 bot modeli E2E bilan; Register sahifasi.
2. **Ikki til** — uz-Latn va uz-Cyrl to‘liq (sayt, ilova, bot), boshqa tillar «Tez orada qo‘shiladi / Тез орада қўшилади».
3. **Ko‘p maktabli tizim** — maktablar, ariza holatlari (PENDING…REJECTED, ACTIVE, SUSPENDED), school_id, tenant
   izolyatsiyasi backend va baza darajasida (zaxira + tiklash sinovi bilan).
4. **Dizayn** — Liquid Glass, yumshoq 3D, responsive va tungi rejim tekshiruvi.
5. Promptning qolgan qismi (§17.1 dan keyin) kelganda.

## CHECKPOINT — 2026-11-16 (4-bosqich yakuni + «PREMIUM OBUNA, FOYDALANUVCHI ID ORQALI BOSHQARUV VA BARCHA TELEGRAM BOTLARI»)

**Completed — 4-bosqich (testlar fayldan, VERIFIED):** migratsiya `0023_exams_from_files`; o‘quvchi
`packages/core/src/import/test-file/` (DOCX, PDF, XLSX, CSV, TXT; format baytlardan; yaroqsiz fayl aniq sabab bilan;
100 savol, 8 variant; skanerlangan PDF — faqat AI bilan, har javob tasdiqqa), `services/exam-import.ts` (rasmlar
`exam_image`, 24 soatlik tozalash), `exams.ts` (`scheduleExam`, holat `examPhase` server vaqtida, `closeDueExams` har
daqiqa, Telegram kartasi); API `POST /api/exams/import`, `POST /api/exams/schedule`; sayt `web/src/pages/ExamImport.jsx`;
ilova — rasmlar (`AuthImage`), oflayn javoblar (`mobile/src/lib/exam-offline.ts`), natija xabari urinish sahifasini ochadi.

**Completed — Premium va ID orqali boshqaruv (VERIFIED, lokal Telegram o‘rinbosari bilan):** migratsiya
`0024_premium_admin_grants` (faqat qo‘shuvchi: `premium_events`; `subscriptions.plan_id`/`payment_id` bo‘sh bo‘lishi
mumkin; `source`, `granted_by`, `grant_reason`, `cancelled_by`); `packages/core/src/services/premium-admin.ts` (topish —
ichki ID / Telegram ID, username rad; bepul berish, uzaytirish, muddatni o‘zgartirish, bekor qilish; bir martalik
`op_key`, `FOR UPDATE`; tarix, ro‘yxatlar, statistika, audit); to‘lov tasdig‘i `PAID` yozadi; bot
`bot/src/premium-admin-bot.ts` (Super Admin paneli), `platform-bot.ts` (menyu, kirish nazorati, «Botlar holati»),
`premium-bot.ts` («💎 Premium obuna olish» → «Necha muddatga…», ID qatori, PIN/CVV/SMS ogohlantirishi); sayt va ilova —
«Sizning ID raqamingiz» va bepul belgisi; `scripts/dev.mjs` — har bot alohida qatorda, tokeni yo‘q — «o‘chiq»;
`scripts/lib/common.mjs` — `TELEGRAM_ADMIN_BOT_TOKEN` va `TELEGRAM_ADMIN_CHAT_ID` bot jarayoniga uzatiladi;
bot `/health` → `platform` ham `{configured, state, username, problem}`. Yangi E2E `e2e/bots-premium-e2e.ts`
(`npm run e2e:all-bots`).

**Tests passed:** build, typecheck, lint (427 fayl, 0 xato), mobil `tsc`, `expo export`; `npm test` 349/349 (core 110,
server 181, bot 58); E2E: `e2e:all-bots` 13/13, `e2e:exam-files` 60/60, `e2e:premium` 79/79, `e2e:mobile` 112/112,
`e2e:modules` 156/156, `e2e:bots` 31/31, `e2e:web` 119/119, `e2e:groups` 114/114, `e2e:import` 37/37, `e2e:phase4` 26/26,
`e2e:resilience` 18/18, `e2e:ai` 21/21, `e2e:telegram` 13/13, `e2e:smoke` 97 (0 muammo), `e2e:load` (hammasi 2xx);
`npm run dev` hayot sikli 40/40 (ishga tushish → 6 bot → Ctrl+C → hech narsa qolmaydi → qayta ishga tushish);
migratsiya 0022 → 0024 ma’lumotli bazada 16/16. Batafsil — `TEST_REPORT.md` §11.

**Tests failed:** yakunda yo‘q. Jarayonda topilib tuzatilganlar — `TEST_REPORT.md` §11 oxirida.

**Blocked:** haqiqiy Telegram (Bot API o‘rinbosarida sinalgan), haqiqiy to‘lov (test arizalari bilan), haqiqiy AI bilan
skanerlangan PDF, Windows’da Ctrl+C (Linux psevdo-terminalida sinalgan), haqiqiy telefon.

**Decisions:** maktab ADMIN’ining chekni tasdiqlashi saqlandi, Super Admin ham tasdiqlaydi (KI-23); Super Admin paneli
bitta chatda (KI-25); ID orqali tahrir faqat botda, sayt va ilova natijani ko‘rsatadi (KI-24).

**Next exact task:** foydalanuvchi kompyuterida haqiqiy tokenlar bilan: `npm run tekshir` → `npm run dev` (ramkada 6 bot
`✓`) → Super Admin saytdan kod olib @super_adminuz_bot’ni `TELEGRAM_ADMIN_CHAT_ID` chatida ulaydi → pul o‘tkazmasdan sinov
(buyurtma, istalgan rasm chek sifatida, sabab bilan rad; o‘z sinov hisobiga bepul berish → uzaytirish → bekor qilish).
So‘ng KI-23 bo‘yicha qaror; keyin ko‘p maktabli rejim (`KONTEKST.md` §8).

## CHECKPOINT — 2026-11-12 kechqurun («TELEGRAM BOTLAR, PREMIUM, ONLAYN DARSLAR VA TESTLAR» master prompti)

Bosqichlar: 1) `@user28_cod_bot` — Telegram bog‘lash; 2) Premium faqat `@super_adminuz_bot` orqali (Payme/Click/Uzcard/
Humo interfeysdan olib tashlanadi); 3) onlayn darslar — video yuklash/YouTube, pleer, holat, Telegram xabar; 4) testlar
fayldan (DOCX/PDF/XLSX/CSV/TXT). Bot tokenlari: `@user28_cod_bot` = `TELEGRAM_BOT_TOKEN`, `@super_adminuz_bot` =
`TELEGRAM_ADMIN_BOT_TOKEN` (yangi bot yaratilmaydi).

**Completed — 1-bosqich (Telegram bog‘lash, VERIFIED):** migratsiya `0020_telegram_identity` (faqat qo‘shuvchi:
`telegram_identities`, `telegram_verifications`, `telegram_outbox`, `telegram_bot_profiles`, `users.telegram_verified_at`);
`packages/core/src/services/telegram-identity.ts`; API `/api/me/telegram-identity` (+ `/start`, `/confirm`, `/cancel`,
`/unlink`); bot `bot/src/account-verify.ts` (umumiy va yordam botida), `bot/src/outbox.ts` (5 s); sayt
`web/src/components/TelegramIdentity.jsx` (Profil); ilova `mobile/src/app/(app)/telegram.tsx`. Bog‘langan Telegram
akkaunt tasdiqlangan hisoblanadi (SMS kabi); direktor tasdiqni bekor qilsa, bog‘lanish ham uziladi.
Oqim: saytdan bir martalik deep-link (15 daq., faqat xesh) → botda login yoki telefon (parol hech qachon so‘ralmaydi,
5 urinish) → 6 xonali kod (crypto, 5 daq., 5 urinish, bir marta, faqat tuzli xesh, logga yozilmaydi) → saytga/ilovaga
kiritiladi → Telegram ID bog‘lanadi (bitta Telegram — bitta akkaunt), bot «muvaffaqiyatli» deb yozadi. Uzish va boshqa
akkauntga almashtirish — parol qayta so‘raladi. Har qadam auditda.

**Bugungi tuzatishlar ham kiritildi:** GPU’siz kompyuterda bosh sahifa qotmaydi (statik gerb), brauzer testlari Chromium 153
da osilmaydi (`e2e/lib/settle.mjs` — DevTools protokoli), `.env.example` da kalit bo‘lsa `npm run dev`/`tekshir`
ogohlantiradi, `deploy/backup.sh` +x.

**Tests passed (1-bosqich):** typecheck, lint, build; `npm test` 317/317 (core 102, server 165, bot 50; yangi:
`env-example-secrets` 2, `telegram-identity` 8, `account-verify` 3); `npm run e2e:telegram` 13/13; mobil `tsc` 0 xato.

**Completed — 2-bosqich (Premium faqat `@super_adminuz_bot` orqali, VERIFIED):** migratsiya `0021_premium_bot_orders`
(faqat qo‘shuvchi: `payment_request_status` ga created/waiting_for_receipt/receipt_submitted/expired, `payment_requests`
ga `source`, `telegram_user_id`, `receipt_submitted_at`, `expires_at`; `premium_bot_links`; ochiq buyurtma bittaligi —
advisory lock). `services/payment-requests.ts` (bot buyurtmasi, chek, tasdiq/rad, muddati o‘tishi, tasdiqlovchi chatlar),
`bot/src/premium-bot.ts` (Premium boti: tarif → buyurtma → karta → chek → ADMIN/SUPER_ADMIN tugmalari), sayt
`Premium.jsx` (bot havolasi, holat, tarix), `Requests.jsx` (karta faqat oxirgi 4 raqam, «Tekshirish kerak»),
`admin/Payments.jsx` (shlyuz UI o‘rniga «Botlar va SMS»), ilova `premium.tsx` (bot havolasi). Payme/Click/Uzcard/Humo
kodi, sozlamalari, callback’lari va CSRF istisnosi olib tashlandi; hujjatlar yangilandi.

**Tests passed (2-bosqich):** typecheck, lint (0 xato/ogohlantirish), build, mobil `tsc`; `npm test` 315/315 (core 102,
server 160, bot 53); E2E: `e2e:premium` 74/74, `e2e:telegram` 13/13, `e2e:modules` 139/139, `e2e:mobile` 83/83,
`e2e:smoke` 97/97, `e2e:bots` 30/30, `e2e:web` 119/119; migratsiya ma’lumotli bazada 0019 → 0021: 6/6 (hamma yozuv saqlandi).

**Completed — 3-bosqich (onlayn darslar, VERIFIED, 2026-11-13):** migratsiya `0022_online_lessons_video` (faqat
qo‘shuvchi: `online_lessons` ga `topic`, `chapter`, `video_url`, `video_file_id`, `notify_parents`, `notified_at`,
`meeting_url` endi ixtiyoriy; `online_lesson_materials`; `notifications.link`; `file_kind` ga `lesson_video`,
`lesson_material`; fayl turlari tekshiruvi MP4/WebM/DOCX/PPTX/XLSX bilan kengaydi; eski darslar «xabar berilgan» deb
belgilanadi — qayta xabar ketmaydi). `services/online-lessons.ts` qayta yozildi: holat va tugma serverda
(`lessonPhase`, Asia/Tashkent, 10 daqiqa oldin ochiladi), ko‘rinish (o‘quvchi — sinf/guruh, ota-ona — tasdiqlangan
farzand, o‘qituvchi — o‘z darsi, ma’muriyat — hammasi), video kutubxona (qidiruv, filtr, saralash), video oqim bilan
diskka (`storeVideoStream`, turi mazmunidan, `VIDEO_MAX_MB` / `VIDEO_STORAGE_GB` + 1 GB disk zaxirasi), materiallar
(makrosli Office rad), «ONLAYN DARS» xabari (`lessonCardLines`, dedupe, video kelguncha kutadi — 15 daqiqadan keyin
baribir xabar beradi). API `server/src/routes/lessons.ts` (Range 206/416, ilova uchun 4 soatlik video havolasi,
`POST /api/lessons/video-check` — dars yaratilishidan oldin joy tekshiruvi). Bot: «ONLAYN DARS» kartasi —
50 MB gacha MP4 `sendVideo` (file_id keshlanadi), aks holda xabar + dars sahifasi tugmasi. Sayt: `Lessons.jsx`
(yaqin darslar, video kutubxona, tahrirlovchi — foizli yuklash, qayta bosishda ikkinchi dars yaratilmaydi),
`VideoPlayer.jsx` (o‘z pleeri, YouTube ichki oynada), ota-onaga «Onlayn darslar» menyusi, bildirishnomada «Ochish».
Ilova: dars sahifasi (`lesson/[id].tsx`, `expo-video`, YouTube — `react-native-webview`), kutubxona qidiruvi va
saralash, bildirishnoma darsni ochadi, ota-onaga ham bo‘lim. Zaxira: video darslar standart kunlik arxivga kirmaydi
(`BACKUP_VIDEOS`, KI-21); fayli yo‘q video — aniq 404.

**Tests passed (3-bosqich):** build, typecheck, lint (406 fayl, 0 xato), mobil `tsc`, `expo export --platform web`;
`npm test` 325/325 (core 102, server 170 — yangi `online-lessons.test.ts` 9 ta, `backup.test.ts` +1; bot 53);
E2E: `e2e:modules` 156/156 (saytdan video yuklash, pleerda o‘ynaydi, 206 Range, ota-ona ko‘radi, tahrirlovchi
maketi), `e2e:mobile` 91/91 (ilova pleeri havola orqali, bildirishnoma darsni ochadi), `e2e:bots` 31/31 (yangi
qadam: «ONLAYN DARS» o‘quvchi va ota-onaga video bo‘lib, YouTube darsi havola bilan), `e2e:web` 119, `e2e:groups` 114,
`e2e:import` 37, `e2e:phase4` 26, `e2e:resilience` 18, `e2e:ai` 21/21, `e2e:smoke` 97 (0 muammo), `e2e:load` (hammasi
2xx), `e2e:premium` 74, `e2e:telegram` 13; migratsiya ma’lumotli bazada 0021 → 0022: 10/10 (hamma yozuv saqlandi,
eski darslar o‘zgarmadi, qayta xabar ketmaydi).

**Tests failed:** yakunda yo‘q. Jarayonda topilib tuzatilganlar: yangi dars videosi uchun joy tekshiruvi dars
yaratilgandan keyin edi (xato bo‘lsa qayta bosish ikkinchi dars yaratardi) — endi oldin, qayta urinish o‘sha darsni
davom ettiradi; tahrirlovchining standart vaqti 23:xx da o‘tgan kunga tushardi; dars sahifasida o‘zini ochadigan
ortiqcha tugma va mavzu satri; ikki qator maydonlar cho‘zilib ketardi (`.field`).

**Blocked:** haqiqiy Telegram (`sendVideo` lokal Bot API o‘rinbosarida sinalgan), haqiqiy telefonda `expo-video`
(Expo web eksportida sinalgan), iPhone’da WebM (KI-19).

**In progress:** 4-bosqich — testlar fayldan.

**Next exact task:** 4-bosqich: o‘qituvchi DOCX/PDF/XLSX/CSV/TXT fayldan test yuklaydi → savollar ajratiladi, xatolar
(javobsiz savol, takror variant, to‘g‘ri javob yo‘q) ko‘rsatiladi, o‘qituvchi tasdiqlaydi; faqat sana va vaqt
(Asia/Tashkent) beriladi — test o‘zi ochiladi/yopiladi; o‘quvchida taymer va oflayn saqlash (qayta ulanganda
yuboriladi); natijalar; Telegram «YANGI TEST REJALASHTIRILDI» xabari — sayt, ilova, bot va testlar bilan.

## CHECKPOINT — 2026-11-12 (ULTIMATE COMPLETE MASTER PROMPT)

**Completed** (har biri: UI + endpoint + DB + validatsiya + ruxsat + xato holatlari + test):
- Backend (commit `289afb5`, `d09bdd9`, `f84eb53`): migratsiya 0017–0019 (faqat qo‘shuvchi); imtihon/test, kutubxona,
  karta orqali to‘lov (chek → ADMIN, §21), ota-onaning bog‘lanish arizasi (§17), onlayn darslar, yakuniy baholar va
  o‘zgarish sababi, davomat `left_early` + izoh, SUPER_ADMIN + maktab arizalari, bildirishnoma sozlamalari, sertifikat
  raqami + QR tekshiruvi, XLSX/CSV eksport, tarif nomi/muddati/imkoniyatlari.
- Sayt (`3f088b6`, `f84eb53`): yuqoridagilarning sahifalari, SUPER_ADMIN paneli, ochiq sahifalar, til tanlash, Liquid Glass.
- Telegram (`acb7e90`): rol botlarida testlar, onlayn darslar, kutubxona, Premium; ADMIN botida karta to‘lovlari;
  platforma boti testlari (ikki marta javob berish xatosi topildi va tuzatildi).
- Mobil (`0c22ecc`): testlar, onlayn darslar, kutubxona, karta to‘lovi, farzand testlari/darslari, sozlamalar, til,
  jurnalda «Erta ketdi», SUPER_ADMIN bosh sahifasi; native yig‘ma qadamlari `mobile/README.md` da.

**In progress:** yo‘q (shu bosqich yopildi).

**Blocked** (bu muhitda tekshirib bo‘lmaydi): haqiqiy Telegram, AI provayderlar, Payme/Click, SMS, haqiqiy telefon va
native yig‘ma (EAS), Windows, Replit, Docker Hub.

**Not started:** ko‘p maktabli rejim (`schools`, `school_id`, tenant guard), guruh arxivi, parolni o‘zi tiklash, 2FA,
chat, push, ovozli AI, uz-Cyrl/ru/en tarjimalari, `TRUST_PROXY` (KI-01).

**Changed files:** 29 ta yangi, 53 ta o‘zgargan fayl (`git diff --stat d5257fe~1..HEAD`); ro‘yxat — CHANGELOG.

**Tests passed:** core 100, server 157, bot 47; `e2e:modules` 138/138; `e2e:mobile` 67/67; to‘liq regressiya —
`TEST_REPORT.md` 9-bo‘lim (bots 30, ai 21, web 119, groups 114, import 37, phase4 26, resilience 18, smoke 97, premium 54,
`npm run dev` 23). **Tests failed:** yakunda yo‘q (regressiyada `e2e:groups` 1 xato topdi — tuzatildi, qayta 114/114).

**Next exact task:** 3-bosqich — `schools` jadvali va `school_id` (avval NULL ustun, zaxira + tiklash sinovi bilan).

## 2026-11-11 — 1-bosqich: to‘liq audit va birinchi xavfsiz tuzatishlar

### Bajarildi
- Papkalar, barcha `package.json` va konfiguratsiyalar, frontend/backend/bot/mobil arxitekturasi, PostgreSQL sxemasi
  (48 jadval) va 17 migratsiya, 165 API yo‘li, login va rollar, Telegram botlar, Ziyo AI ko‘rib chiqildi.
- Bazaviy tekshiruv o‘zgartirishdan oldin: build, typecheck, lint, 277 unit/API/bot testi — hammasi o‘tdi; `npm audit`.
- Hujjatlar: `AUDIT.md` (oldingi `REPOSITORY_AUDIT.md` o‘rnida, git tarixi saqlangan), `ARCHITECTURE.md`,
  `KNOWN_ISSUES.md`, `IMPLEMENTATION_PLAN.md`, shu fayl; README (hujjatlar havolalari, Secret nomlari, Replit, health),
  `FEATURE_STATUS.md`, `TEST_REPORT.md` (8-bo‘lim), `CHANGELOG.md`.
- Eng muhim 10 muammo — `AUDIT.md` 10-bo‘lim.

### Tuzatildi / qo‘shildi (kichik, ma’lumotga tegmaydi, migratsiyasiz)

| # | Nima | Sabab | Fayllar |
|---|---|---|---|
| 1 | `GET /health` + kengaytirilgan `/api/health`: baza, AI, Telegram, sozlamalar (faqat nomlar), HTTP 503 faqat baza ishlamasa | §4 talab qiladi; avval faqat `select 1` edi | `packages/core/src/services/health.ts` (yangi), `ai-monitor.ts` (`aiHealth`), `bots.ts` (`telegramHealth`), `monitoring.ts` (`dbPing`), `server/src/app.ts` |
| 2 | Kirish auditi: `auth.login` (sayt/ilova), mavjud hisobga `auth.login_failed` (login, sabab, IP; javobni kechiktirmaydi) | §33; avval kirish umuman yozilmasdi | `server/src/routes/auth.ts`, `packages/core/src/services/audit.ts`, `web/src/pages/admin/Audit.jsx` |
| 3 | Groq API kaliti xato matnlarida niqoblanadi | serverning o‘z sirlari ro‘yxatida yo‘q edi — so‘zga yopishgan kalit monitoringga ochiq saqlanardi | `packages/core/src/services/monitoring.ts` |
| 4 | `/robots.txt`, `/sitemap.xml`, Open Graph | §9 SEO | `server/src/routes/seo.ts` (yangi), `web/index.html`, `web/vite.config.js` (dev proksi) |
| 5 | Hosting Secret nomlari: `TELEGRAM_USER_BOT_TOKEN`, `APP_BASE_URL`, `WEBHOOK_SECRET` | §37 «mavjud konfiguratsiyaga moslashtirilsin» | `packages/core/src/lib/env-files.ts`, `scripts/lib/common.mjs`, `scripts/launcher.mjs`, `scripts/doctor.ts` |

Yangi testlar: `server/src/test/health.test.ts` (6 ta: health holatlari, sirlar chiqmasligi, AI/Telegram faqat haqiqiy
natijadan, `missingConfig`, robots/sitemap, kirish auditi), `ai.test.ts` (+1: Secret nomlari, platforma boti
`BOT_ADMIN_TOKEN` ga aylanmasligi), `realtime.test.ts` (Groq kaliti holati — tuzatishsiz yiqilishi tekshirildi).

### Test natijalari

| Tekshiruv | Oldin | Keyin |
|---|---|---|
| `npm run build` | ✓ | ✓ |
| `npm run typecheck`, skriptlar `tsc` | ✓ | ✓ |
| `npm run lint` (Biome) | 0 xato | 0 xato |
| `npm test` | 277/277 | **284/284** (core 100, server 146, bot 38) |
| `npm run dev` noldan (pty E2E) / band portlar | — | 23/23 · 3/3 |
| `e2e:bots` (sayt + 5 bot alohida jarayonlarda, lokal Telegram) | — | 30/30 |
| `e2e:ai` (4 provayder o‘rinbosari, bot, brauzer) | — | 21/21 |
| `e2e:web` / `e2e:groups` / `e2e:import` / `e2e:phase4` / `e2e:resilience` | — | 119 / 114 / 37 / 26 / 18 — 0 muammo |
| Barcha rollar smoke / Premium (SMS, Payme, Click, joylashuv) | — | 97 ✓ / 54 ✓ |
| Yuklama (`e2e:load`), shu muhitda, mashina bo‘sh | eski kod: 240 so‘rov/s, p50 10–14,5 ms, p95 57–103 ms (2 marta) | yangi kod: 240 so‘rov/s, p50 7,9 ms, p95 38,1 ms; 60 parallel p95 338 ms (eski kod: 294–324 ms) — sekinlashish yo‘q |

Yuklama haqida: bu muhit 2026-11-05 dagidan sekinroq va o‘zgaruvchan (o‘sha kuni p95 19,4 ms edi). Shuning uchun eski
kod (HEAD) shu muhitda ikki marta qayta o‘lchandi — yangi kod uning oralig‘ida yoki yaxshiroq. Birinchi to‘liq
regressiyadagi p95 344 ms yuklama testi bilan bir vaqtda unit testlar ishlagani sababli (CPU raqobati) — hisobga olinmadi.

**Tekshirilmagan (bu muhitda imkonsiz):** haqiqiy Telegram, haqiqiy AI kalitlari, Payme/Click kassalari, SMS, telefon,
Windows kompyuterining o‘zi, Replit, Docker image yig‘ish (`KNOWN_ISSUES.md`, «Muhit cheklovlari»).

### Holatlar (AUDIT.md, 3-bo‘lim, 36 bo‘lim)
WORKING — 3 (§31, §34, §35) · aralash WORKING/PARTIAL — 2 (§22, §36) · PARTIAL — 26 · NOT_IMPLEMENTED — 5 (§6, §8,
§21, §23, §26) · BROKEN — 0 · NEEDS_SECURITY_REVIEW bandlari — `KNOWN_ISSUES.md` KI-01…KI-03 (+ KI-04 2FA yo‘q).

### Qolgan ishlar
`IMPLEMENTATION_PLAN.md` dagi 2–10-bosqichlar; avval Q1–Q5 qarorlari (ayniqsa Q1 — qo‘lda chek tasdiqlash).

### Keyingi bosqich (2-bosqich)
1. Fayl ombori adapteri (disk + S3-mos / Replit Object Storage) — fayllar faqat ruxsatli route orqali qoladi.
2. `TRUST_PROXY` sozlamasi va testi (KI-01).
3. `og:url`/`og:image` ni server orqali mutlaq manzil bilan (KI-14); yordam boti holati `/health` da (KI-15).
4. Replit hujjatini tekshirib `.replit` va deployment yo‘riqnomasi (Q2 qaroridan keyin), foydalanuvchi Replit’da sinaydi.
