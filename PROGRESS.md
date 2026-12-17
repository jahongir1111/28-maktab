# 28-MAKTAB — ish jurnali (PROGRESS)

Har bosqich oxirida yoziladi: nima haqiqatan qilindi, qaysi buyruqlar ishga tushirildi va natijasi. Rejalar —
`IMPLEMENTATION_PLAN.md`, holatlar — `AUDIT.md`.

Eski checkpointlar (28-bosqich va undan oldingilari) — `docs/archive/PROGRESS_ARCHIVE.md`. Joriy holat — `PROJECT_STATUS.md`, keyingi ishlar — `NEXT_TASKS.md`.

## CHECKPOINT — 2026-12-17 ~15:00, v31 SAYTGA JOYLANDI — VERIFIED

- Egasi (2026-12-17 14:44–14:54): «ha, hammasini joyla», «hammasini tekshiribolgan bolsen qiliber».
- Deploy: `sayt-yangilanish` (dd4c1cf) — `m28-yangilanish-31.zip` (3426 fayl, v30→v31) + `m28-deploy31.sh` (SHA tekshirildi,
  CHECKSUM-OK). cPanel host9906 Terminal’da (egasi kirgan brauzer, Eskiz SSO; parol kiritilmadi).
- Natija (deploy log): CORE/SERVER/BOT/WEB exit 0000; NEW_SCHEMA t (0051–0053: chat_invites, chat_security_events,
  chat_group_requests, photo_file_id/settings/password_hash/unlocked_session/chat_settings, file_kind='security_photo');
  SITE 200, EMOJI_INDEX 200, SECURITY_EVENTS 401, PUPIL_FOLDERS 401, BOT 200; FAILS 0. Zaxira `m28-before31-*` (fayl+baza).
- Qamrab olingan ishlar: 31b chat ULTIMATE bo‘shliqlari, E emoji, o‘quvchi maxfiy papkasi (D-38), raqamli kod (D-37),
  joylashuv qatori ixcham (D-39).
- Qolgani: mobil ilova qismi (32), bildirishnoma/profil emoji (40).

## CHECKPOINT — 2026-12-17, 31b-bosqich: chat ULTIMATE bo‘shliqlari + E (emoji) — TESTED (lokal; saytga joylanmagan, egasining ruxsati kutilmoqda)

- So‘rov (egasi, 2026-12-17 08:44 va 09:09): «NEXT_TASKS 3b ni bajar» (31b deb tushunildi), «ULTIMATE CHAT SYSTEM
  UPDATE» + «APPLE iOS EMOJI DESIGN» — «to‘xtagan joyidan davom et».
- Qilindi (sayt, API, baza):
  - maxfiy papka ichida «Yangi maxfiy chat» (faqat kattalar; o‘quvchi qatnashgan suhbat maxfiy bo‘lmaydi);
  - papka sahifadan chiqqanda (worker orqali), boshqa bo‘limga o‘tganda va 60 s fonda qolganda yopiladi;
  - «Yangi chat» menyusi: shaxsiy, maxfiy, guruh, sinf guruhi, o‘qituvchi bilan, ota-ona bilan;
  - qidiruv: login va @username, guruhlar, ochiq papkada «Maxfiy» alohida; «Odamlar» — kamida 2 belgidan;
  - guruh rasmi, «faqat egasi va adminlar yozadi», «a’zolar odam qo‘sha oladi», taklif havolalari (1/7/30 kun, 10 tagacha,
    bekor qilish; qo‘shilishda barcha chat qoidalari; bazada tokenning faqat xeshi);
  - aralash yosh guruhi (2–7 + 8–11) — faqat direktor ruxsati bilan; 1-sinf guruhga qo‘shilmaydi;
  - xavfsizlik surati (D-15): 3 xatodan keyin ochiq so‘rov, rozilik bo‘lsa — ko‘rinadigan kamera, 3-2-1, bitta surat;
    «Yo‘q» — hech narsa olinmaydi; surat faqat SUPER_ADMIN’ga, har ko‘rish audit, 30 kundan keyin o‘chadi;
  - SUPER_ADMIN «Xavfsizlik markazi»: kim, maktab, ID, qurilma, IP, surat, «Ko‘rib chiqildi»;
  - emoji (D-20): Apple qurilmalarida native, boshqalarida Microsoft Fluent Emoji 3D (MIT) — 3372 ta 64 px WebP o‘z
    serverimizda; chat xabari (1–3 emoji — katta), reaksiyalar, emoji paneli, ro‘yxat va qidiruv.
- Sinov bilan topilgan eski xatolar tuzatildi: «o‘qildi» aylanishi (429), yuborish poygasi, worker sahifasida chiqish
  qulfi (TEST_REPORT 49).
- Baza: 0053_chat_groups_security (faqat qo‘shuvchi; yangi jadvallar RLS + FORCE).
- Testlar: unit RLS (core 180, server 345, bot 68, web 9, ilova 1), forced 344 + 1 — 0 xato; build, typecheck, lint —
  PASS; `e2e:chat` 128/0, `e2e:ai` 23/23, stack smoke 108, modules 232/0, mobile 223/0, live 99/0.
- 13:03 qo‘shimcha (egasi): maxfiy papka kodi — o‘zi qo‘yadigan 4–8 raqam (raqam klaviaturasi), har safar so‘raladi,
  oson kodlar rad etiladi, har 5 xato — borgan sari uzoqroq qulf (D-37).
- 13:37–13:38 (egasi): o‘quvchida ham — faqat o‘quvchilar o‘zaro suhbati, katta odam qo‘shilsa suhbat papkadan chiqadi;
  kim kim bilan ekanini faqat SUPER_ADMIN ko‘radi (xabar matnini emas, audit bilan); kamera so‘rovi yo‘q (D-38).
- 14:33 (egasi): joylashuv qatori ixcham — tepada ingichka qator, batafsil holat Profilga ko‘chdi (D-39); yashirin
  kuzatuv rad etildi. `e2e:location` 43/0.
- Qolgani: ilova qismi (AppState qulfi, menyu, guruh sozlamalari, kamera, emoji) — 32; bildirishnoma va profillarda emoji — 40.

## CHECKPOINT — 2026-12-17, 31-bosqich: chat ADVANCED (maxfiy papka o‘z paroli bilan, yosh guruhlari, sinflararo guruh ruxsat bilan, Telegram kabi qidiruv) + kontekst tizimi — TESTED (lokal; saytga joylanmagan, egasining ruxsati kutilmoqda)

- So‘rov (egasi, 2026-12-16 14:24–14:48): «BARCHA QOLGAN ISHLARNI YAKUNLASH» (14 bo‘lim), «CHAT SYSTEM — ADVANCED
  UPDATE» (15 band), «ULTIMATE CHAT SYSTEM UPDATE» (12 bo‘lim), «APPLE iOS EMOJI DESIGN»; «maxfiy chat hech kimga
  ko‘rinmasin, faqat sayt egasiga»; «hozircha production serverga joylama». 2026-12-17 — «TOKEN & CONTEXT
  OPTIMIZATION»: kontekstni qisqartirish, `PROJECT_CONTEXT/STATUS`, `TECHNICAL_DECISIONS`, `NEXT_TASKS` fayllari.
- Qarorlar (egasiga aytildi; `TECHNICAL_DECISIONS.md` D-11…D-15, D-20, D-30…D-33): maxfiy papka faqat kattalar uchun
  (o‘quvchili suhbat va sinf chati hech qachon), 3 xato → SUPER_ADMIN va hisob egasiga ogohlantirish, 5 → 15 daq. qulf;
  1-sinfda tengdosh va sinf chati yo‘q; o‘quvchining sinflararo guruhi — direktor ruxsati bilan; kamera surati faqat
  ochiq rozilik va ko‘rinadigan 3-2-1 bilan (hali qilinmagan); emoji — Apple’da native, boshqalarda Fluent Emoji 3D (MIT).
- Qilindi (CHANGELOG «2026-12-16 (kechqurun)»): migratsiyalar `0051_chat_privacy`, `0052_chat_folder_session`
  (qo‘shuvchi; `chat_group_requests` RLS + FORCE); `services/chat-privacy.ts`, `services/chat-requests.ts` (yangi),
  `chat.ts` (yosh guruhlari, `checkGroupPupils`, papka faqat shu sessiyada ochiq, «oxirgi marta» maxfiyligi),
  `chat-profile.ts`; `/api/chat/hidden/*`, `/api/chat/settings`, `/api/chat/group-requests*`,
  `/api/admin/chat/group-requests*`; sayt: lupani 3 s bosish, `HiddenDialog`, «Ruxsat so‘rash», maxfiylik sozlamalari,
  «Chat nazorati → Guruh so‘rovlari», iPhone uchun MP4 ovoz.
- Kontekst tizimi (CHANGELOG «2026-12-17»): 4 ta qisqa indeks fayli; `CLAUDE.md` — o‘qish tartibi va tejash qoidalari;
  28-bosqich va undan oldingi checkpointlar → `docs/archive/PROGRESS_ARCHIVE.md`, TEST_REPORT 1–43 →
  `docs/archive/TEST_REPORT_ARCHIVE.md` (matn o‘zgarmagan, skript bilan tekshirildi).
- Holat: **TESTED** (TEST_REPORT 48) — unit RLS (core 180, server 336, bot 68, web 9, ilova 1) va forced (335 + 1),
  build/typecheck/lint PASS, `e2e:chat` 96/0, `e2e:ai` 23/23, smoke 108, modules 232/0, mobile 223/0, live 99/0.
- Yurgizilmagan: haqiqiy Telegram orqali tiklash kodi, haqiqiy iPhone’da MP4 ovoz; saytga joylash (ruxsat kerak).
- **Next exact task:** `NEXT_TASKS.md` → 31b (maxfiy papkada yangi chat, chiqishda qulf, o‘quvchi ID bo‘yicha qidiruv,
  «Yangi chat» menyusi, guruh rasmi va taklif havolasi, Xavfsizlik markazi, rozilik bilan kamera surati), so‘ng E (emoji)
  va 32 (mobil ilova chati).

## REJA — 2026-12-16 14:31, «BARCHA QOLGAN ISHLARNI YAKUNLASH» + «CHAT SYSTEM — ADVANCED UPDATE» (egasining ikki topshirig‘i)

- Egasi: «Hozircha production serverga joylama… testlardan o‘tkaz, ZIP fayllarni tayyorla va mening ruxsatimni kut».
  **Saytga faqat egasining ruxsati bilan.** «faqat maxfiy chat hech kimga ko‘rinmasligi kerak…» — savolga javob sifatida
  ADVANCED UPDATE (15 band) keldi: lupani 3 s bosib turish → parol oynasi, birinchi kirishda parol yaratish,
  maxfiylik papkasi, username qidiruvi, 2–7 va 8–11-sinflar alohida, sinflararo guruh faqat ruxsat bilan, noto‘g‘ri
  parol — audit + SUPER_ADMIN’ga xavfsizlik bildirishnomasi, maxfiylik sozlamalari, parolni xavfsiz tiklash;
  o‘quvchi suhbatlari nazoratsiz yashirilmaydi; kamera bilan yashirin surat — taqiqlangan.
- Egasiga aytilgan qarorlar: maxfiy papka faqat kattalarda (o‘quvchida yo‘q, o‘quvchili suhbat kirmaydi); 3 xato →
  egasiga va hisob egasiga ogohlantirish, 5 xato → 15 daqiqa qulf; tiklash — Telegram kodi yoki hisob paroli; 1-sinf —
  tengdoshlar chati va sinf chati yo‘q; o‘quvchi sinflararo guruhni direktor ruxsati bilan ochadi.
- Bosqichlar (har biri: kod → unit/e2e → commit → ZIP egasiga):
  - **31** chat ADVANCED (yuqoridagi 15 band; backend, API, sayt) + iPhone ovoz formati (mp4 afzal, ijro bo‘lmasa
    yuklab olish).
  - **32** mobil ilova: yangi chat (ro‘yxat, suhbat, guruh, media, javob/reaksiya/tahrir/o‘chirish, qidiruv, profil,
    maxfiy papka) + APK.
  - **33** Stories (rasm/video/matn, 24 soat, ko‘rishlar soni va ro‘yxati, avtomatik arxiv; sayt + ilova) + GIF
    qidiruvi (GIPHY adapteri; kalit egasidan).
  - **34** tuman/viloyat direktorlari maktablararo guruhlari (platforma darajasidagi suhbat).
  - **35** push bildirishnomalar (expo-notifications + Expo push; Android uchun Firebase fayli egasidan).
  - **36** ma’lumotlarni saqlash: SUPER_ADMIN uchun oxirgi 3 oy, eski ma’lumot arxivi, o‘chirish faqat egasining
    tasdig‘i bilan; zaxira/tiklash sinovi.
  - **37** rollar auditi (SUPER_ADMIN, ADMIN, TEACHER, STUDENT, PARENT) va topilgan kamchiliklar.
  - **38** Ziyo AI auditi (OpenAI, Anthropic, Gemini, Groq; almashtirish, kalitlar, tarix, ovoz, admin ovoz
    sozlamalari, halol xatolar).
  - **39** Telegram botlar auditi. **40** dizayn (Liquid Glass, 3D, moslashuv, holatlar). **41** yakuniy testlar,
    GitHub, to‘liq va update ZIP, migratsiyalar, deploy skripti, hisobot → **egasining ruxsatini kutish**.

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

