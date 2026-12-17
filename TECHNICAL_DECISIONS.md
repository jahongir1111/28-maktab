# TECHNICAL_DECISIONS — qabul qilingan qarorlar (qayta muhokama qilinmaydi; o‘zgarsa — shu yerda yangilanadi)

Format: **ID — qaror** (sana) · sabab · qayerda.

## Arxitektura va xavfsizlik
- **D-01 — Tenant izolyatsiyasi RLS + FORCE bilan** · ko‘p maktab, shared hostingda ilova jadval egasi bo‘lib ishlaydi ·
  `packages/core/src/db`, har yangi jadval: ENABLE + `_tenant` + `_platform` + FORCE + GRANT.
- **D-02 — Platforma rejimi faqat SUPER_ADMIN uchun** (`asPlatform`); egasining bildirishnomalari platforma rejimida.
- **D-03 — Migratsiyalar faqat qo‘shuvchi**; saytga chiqmagan migratsiyadagi xato ham yangi migratsiya bilan tuzatiladi
  (0050 — video turi). Production: 0000–0050; lokal: 0000–0052.
- **D-04 — Premium, to‘lovlar, AI provayderlari faqat SUPER_ADMIN’da** (2026-12-16, v29); direktorda faqat «AI qoidalari».
- **D-05 — Soxta narsa yo‘q**: AI javobi, to‘lov, statistika, «Connected» holati faqat haqiqiy; ishlamasa — halol xato.
- **D-06 — Deploy faqat egasining aniq ruxsati bilan** (2026-12-16 14:31 dan); update ZIP + deploy skripti (zaxira →
  yig‘ish → tekshiruv); Claude parol/kalit kiritmaydi, saqlangan parol bilan kirmaydi, Eskiz SSO mumkin.

## Chat (v30 + 31-bosqich)
- **D-10 — Kim kimga yozadi (serverda, `mayChat`)**: bitta maktab ichida; o‘quvchi ↔ o‘quvchi (bitta yosh guruhi),
  o‘z ota-onasi, o‘z sinfida dars beradigan o‘qituvchi/sinf rahbari, ma’muriyat; ota-ona ↔ farzandi, farzandining
  o‘qituvchilari, ma’muriyat; xodimlar o‘zaro.
- **D-11 — Yosh guruhlari**: 2–7 va 8–11 alohida; 1-sinf (va sinfsiz) — tengdosh chati va sinf chati yo‘q; sinf chatlari
  2–11; sinf o‘zgarsa a’zolik darhol yangilanadi (`syncMyClassChats`).
- **D-12 — Ota-ona farzandining xodim bilan shaxsiy yozishmasini faqat o‘qiydi**; ikkala tomonda yozuv. Xodim + bitta
  o‘quvchi «guruhi» ochilmaydi (`use_direct_chat`), shunday qolsa yozish to‘xtaydi.
- **D-13 — Sinflararo guruh**: o‘quvchi — direktor ruxsati bilan (`chat_group_requests`); xodim o‘zi ochadi (bitta yosh
  guruhi). Yosh guruhlari aralash guruhi — faqat direktor ruxsati bilan (ULTIMATE §5; hali qilinmagan — NEXT_TASKS).
- **D-14 — Maxfiy papka** (KI-86, egasining ADVANCED/ULTIMATE talabi): tugmasiz, lupani 3 s bosish; o‘zi qo‘ygan raqamli kod (scrypt, D-37);
  faqat shu sessiyada ochiladi (`chat_unlocks.unlocked_session`); avto-qulf; 3 xato → SUPER_ADMIN + hisob egasi
  ogohlantiriladi, har 5 xato → borgan sari uzoqroq qulf (D-37); tiklash — Telegram kodi yoki hisob paroli; kattalar va
  o‘quvchilar (D-38); katta odam va o‘quvchi uchrashgan suhbat va sinf chati hech qachon. Hech kim (direktor ham, SUPER_ADMIN ham) maxfiy suhbat mazmunini ko‘rmaydi.
- **D-15 — Kamera xavfsizlik surati** (ULTIMATE §2; web — 31b, ilova — 32): 3 xatodan keyin ochiq so‘rov va rozilik; rozilik bo‘lsa —
  ko‘rinib turadigan oldindan ko‘rish, 3-2-1, bitta surat; rad etish boshqa himoyaga ta’sir qilmaydi; surat faqat SUPER_ADMIN
  Xavfsizlik markazida, har ko‘rish audit, 30 kundan keyin o‘chadi. **Yashirin surat — hech qachon.**
- **D-16 — Moderatsiya**: sharhlovchi faqat shikoyat qilingan xabarni (va uning faylini, alohida auditli yo‘l bilan)
  ko‘radi; qaror: o‘chirish / yozishni 1–30 kun cheklash / rad etish — auditda.
- **D-17 — Media mazmuni bo‘yicha tekshiriladi** (nomi emas); makrosli Office, skriptli PDF rad; rasm metadatasi olinadi;
  ovoz/dumaloq video MP4 afzal (iPhone), ijro bo‘lmasa — yuklab olish.
- **D-18 — Eski API shakllari saqlanadi** (bot va eski mobil ilova uchun): `/api/chat/conversations` `all=1` siz — faqat shaxsiy.

## Dizayn
- **D-20 — Emoji**: Apple’ning emoji rasmlari ishlatilmaydi (litsenziya). Apple qurilmalarida — qurilmaning o‘z Apple
  emojilari; boshqalarida — Microsoft Fluent Emoji 3D (MIT, `@lobehub/fluent-emoji-3d`, 3372 WebP, 64 px), o‘z serverimizda;
  litsenziya matni loyihada. Web chat — 31b/E; ilova — 32.
- **D-21 — Liquid Glass tokenlari** (`--glass*`), light/dark; sahifa kirish animatsiyasi `.enter` — `backwards`; ichida
  `position: fixed` bo‘lgan konteynerda faqat shaffoflik animatsiyasi (AI sahifasi tuzatishi, 2026-12-16).

## Ish jarayoni va tokenlar (2026-12-17)
- **D-30 — Sessiya boshida faqat** `PROJECT_CONTEXT.md` + `NEXT_TASKS.md` (kerak bo‘lsa `PROJECT_STATUS.md`,
  `TECHNICAL_DECISIONS.md`) o‘qiladi. `PROGRESS.md`, `TEST_REPORT.md`, `CHANGELOG.md`, `KONTEKST.md` — faqat `grep` bilan
  kerakli joy. Eski yozuvlar `docs/archive/` da (o‘chirilmagan).
- **D-31 — Testlar**: ish davomida faqat tegishli test fayllari; to‘liq to‘plam — bosqich oxirida (ZIP/deploydan oldin)
  bir marta. Loglar `grep` bilan (xulosa qatorlari), to‘liq emas.
- **D-32 — Javoblar qisqa**; hisobot formati (BAJARILDI … KEYINGI QADAM) — faqat o‘zgargan bo‘limlar, bittadan qator.
- **D-33 — Egasining yangi topshiriqlari** `NEXT_TASKS.md` ga birlashtiriladi; takrorlangan talablar qayta o‘qilmaydi.

- **D-34 — «O‘qildi» faqat yangi xabar bo‘lsa yoziladi** (`markRead` — `last_read_at < last_message_at` sharti bilan;
  aks holda hech narsa yozilmaydi va hech kimga xabar ketmaydi). Ikki ochiq oyna orasidagi cheksiz «o‘qildi» aylanishi
  shu bilan yopildi (31b).
- **D-35 — Sahifadan chiqqanda papka qulfi**: `pagehide` da service worker bo‘lsa — so‘rovni worker yuboradi
  (`postMessage({ type: 'chat-lock' })`), bo‘lmasa — keepalive. Chromium worker boshqaradigan sahifaning keepalive
  so‘rovini worker to‘xtaguncha ushlab turadi (sinov bilan isbotlandi, TEST_REPORT 49). Zaxira — serverdagi avto-qulf.
- **D-36 — Chat xabarlari navbat bilan**: yuborishda maydon darhol bo‘shaydi, xabarlar yuborilgan tartibda ketadi, xato
  bo‘lsa matn qaytadi; «Yuborish» va mikrofon — alohida elementlar (bosish boshqasiga tushmaydi).
- **D-37 — Maxfiy papka kodi** (egasi, 2026-12-17): o‘zi qo‘yadigan 4–8 raqamli kod, har safar so‘raladi; oson kodlar
  (bir xil raqamlar, ketma-ket 1234/9876, 2580…) rad etiladi. 4 raqamni taxmin qilib bo‘lmasligi uchun har 5 ketma-ket
  xato papkani borgan sari uzoqroq yopadi: 15 daq., 1, 6, 24 soat; hisob faqat to‘g‘ri koddan keyin nolga tushadi.
  Telegram kodi — faqat kodni unutganda.
- **D-38 — O‘quvchining maxfiy papkasi** (egasi, 2026-12-17 13:37–13:38: «o‘quvchi profilida ham», «faqat katta adminda
  ko‘rinishi kerak»): papkaga faqat o‘quvchilarning o‘zaro suhbati tushadi; katta odam (o‘qituvchi, ota-ona, xodim)
  qatnashgan suhbat hech kimning papkasiga tushmaydi — guruhga katta odam qo‘shilsa, suhbat hammaning papkasidan chiqadi.
  Kim kim bilan ekanini faqat SUPER_ADMIN ko‘radi (Xavfsizlik markazi → «O‘quvchilar maxfiy papkalari»; ism, sinf,
  maktab — xabar matni hech qachon; har ko‘rish auditda); o‘quvchi buni oynada o‘qiydi. O‘quvchiga kamera so‘rovi yo‘q.
  Ota-ona ham, direktor ham ko‘rmaydi. Kattaning bola bilan maxfiy yozishmasi — hech qachon (bolalar xavfsizligi).
- **D-39 — Joylashuv qatori ixcham** (egasi, 2026-12-17: «boshqa joyda ko‘rsatish kerak, hamma shikoyat qilyapti»):
  har sahifaning tepasida endi faqat ingichka qizil qator (o‘quvchi ulashish yoniqligini doim ko‘radi — yashirin kuzatuv
  yo‘q, D-14/D-38 saqlanadi) va yuborilmayotgan bo‘lsa bitta ogohlantirish qatori; GPS/Internet/oxirgi yuborilgan kabi
  batafsil holat Profil → «Joylashuv» kartasiga ko‘chdi. Yuborish o‘sha tepa qatoridan davom etadi (sahifalar orasida
  uzilmaydi). **Joylashuvni o‘quvchidan butunlay yashirish rad etildi** (bolalar xavfsizligi; o‘zingiz qo‘ygan qoida).