# O‘zgarishlar tarixi (CHANGELOG)

Sanalar — commit sanalari. Har bir bosqichning test natijalari `TEST_REPORT.md` va `README.md` («Tekshiruvlar va testlar»)
da.


## 2026-12-17 — v31 saytga joylandi (~15:00)

- 31/31b: chat ULTIMATE, emoji (Fluent 3D/Apple native), o‘quvchi maxfiy papkasi, raqamli kod, ixcham joylashuv qatori.
- Migratsiyalar 0051–0053 (qo‘shuvchi) bajarildi. Deploy log: build 0000, NEW_SCHEMA t, SITE 200, EMOJI_INDEX 200, BOT 200.
- Zaxira: `m28-before31-*` (fayl + baza). Deploy branch `sayt-yangilanish` dd4c1cf.

## 2026-12-17 — Chat ULTIMATE bo‘shliqlari (31b) va emoji (saytga chiqmagan)

- Maxfiy papkada «Yangi maxfiy chat»; papka sahifadan chiqqanda yopiladi; «Yangi chat» menyusi; login/@username va
  guruh bo‘yicha qidiruv, «Maxfiy» natijalar alohida.
- Guruh: rasm, yozish va qo‘shish ruxsatlari, taklif havolalari; aralash yosh — direktor ruxsati bilan.
- Rozilik bilan xavfsizlik surati va SUPER_ADMIN «Xavfsizlik markazi»; migratsiya `0053_chat_groups_security`.
- Emoji: Apple qurilmalarida native, boshqalarida Microsoft Fluent Emoji 3D (MIT), o‘z serverimizda.
- Tuzatildi: «o‘qildi» aylanishi (429), ketma-ket yuborishda xabar yo‘qolishi, worker sahifasida chiqish qulfi.
- Maxfiy papka kodi — o‘zi qo‘yadigan 4–8 raqam, har safar so‘raladi; har 5 xato — 15 daq., 1, 6, 24 soat qulf.
- O‘quvchilarga ham maxfiy papka: faqat o‘quvchilar o‘zaro suhbati; kim kim bilan — faqat SUPER_ADMIN’ga (matn emas).
- Joylashuv: har sahifa tepasida ixcham qator; batafsil holat Profil «Joylashuv» kartasida (ko‘rinishi saqlanadi).

## 2026-12-17 — Kontekst tizimi: qisqa indeks fayllari, eski jurnallar arxivda (tokenlarni tejash)

- Yangi: `PROJECT_CONTEXT.md` (loyiha, stek, buyruqlar, qoidalar), `PROJECT_STATUS.md` (holat), `TECHNICAL_DECISIONS.md`
  (qarorlar D-01…D-33), `NEXT_TASKS.md` (egasining 2026-12-16 dagi to‘rt topshirig‘i bitta ro‘yxatda, takrorlarsiz).
- `CLAUDE.md`: o‘qish tartibi (avval `PROJECT_CONTEXT.md` va `NEXT_TASKS.md`), katta jurnallar faqat `grep` bilan, testlar
  va tool chaqiruvlarini tejash qoidalari.
- `PROGRESS.md` 1436 → 153 qator: 28-bosqich va undan oldingi checkpointlar `docs/archive/PROGRESS_ARCHIVE.md` ga;
  `TEST_REPORT.md` 965 → 100 qator: 1–43-bo‘limlar `docs/archive/TEST_REPORT_ARCHIVE.md` ga. Matn o‘zgarmagan (skript
  bilan tekshirildi), bo‘lim raqamlari saqlangan. `KONTEKST.md` boshida eslatma: boshidagi holat sanasi eskirgan.
- Kod va baza o‘zgarmagan.

## 2026-12-16 (kechqurun) — Chat ADVANCED: maxfiy papka o‘z paroli bilan, yosh guruhlari, sinflararo guruh faqat ruxsat bilan, Telegram kabi qidiruv — saytga hali joylanmagan (egasining ruxsatini kutadi)

- **Maxfiy papka** (egasining «CHAT SYSTEM — ADVANCED UPDATE» topshirig‘i): ekranda hech qanday tugma yo‘q — qidiruv
  lupasini **3 soniya bosib turish** parol oynasini ochadi (sichqoncha, barmoq yoki klaviaturada Enter/Probel).
  Birinchi kirishda parol yaratiladi va takrorlanadi (4–64 belgi; 1234, 0000 kabi oson parol qabul qilinmaydi), bazada
  faqat scrypt xeshi. Parol papkani **faqat shu qurilmada** (shu kirish sessiyasida) ochadi; boshqa qurilmada yopiq
  qoladi; o‘zi yopiladi (1/5/15/30 daqiqa — sozlamada). Papka yopiq bo‘lsa — ichidagi suhbatlar ro‘yxatda, qidiruvda,
  o‘qilmaganlar sonida va bildirishnomalarda yo‘q, nechta ekani ham aytilmaydi. «Maxfiy papkaga qo‘yish» menyusi
  faqat papka ochiq bo‘lganda ko‘rinadi.
- **Faqat kattalar** (ma’muriyat, o‘qituvchi, ota-ona): o‘quvchida papka yo‘q (lupani bosib turish hech narsa
  ochmaydi), o‘quvchi qatnashgan suhbat va sinf chati papkaga qo‘yilmaydi — serverda.
- **Noto‘g‘ri parol**: har urinish auditda (parolning o‘zi emas); 3-xato — platforma egasiga xavfsizlik bildirishnomasi
  (kim, qaysi maktab, necha marta) va hisob egasiga ogohlantirish (bildirishnoma va Telegram); 5-xato — papka 15
  daqiqaga yopiladi (to‘g‘ri parol ham kutadi); noto‘g‘ri urinish ochiq papkani ham yopadi.
- **Parolni tiklash**: Telegram’ga bir martalik 6 xonali kod (5 daqiqa, 5 urinish, faqat xesh) yoki saytga kiradigan
  hisob paroli bilan; parolni almashtirish — avval eskisi. Har tiklash va almashtirish auditda va hisob egasiga xabar.
- **Maxfiylik sozlamalari** (Profil → «Maxfiylik»): «onlayn / oxirgi marta» — hammaga yoki hech kimga; maxfiy papka
  o‘zi yopiladigan vaqt (papka ochiq bo‘lganda ko‘rinadi).
- **Yosh guruhlari**: 2–7-sinflar va 8–11-sinflar alohida — o‘quvchi faqat o‘z guruhidagi o‘quvchilar bilan yozishadi
  va guruhda bo‘ladi; 1-sinf o‘quvchisi boshqa o‘quvchilar bilan yozishmaydi (ota-onasi, o‘qituvchilari, ma’muriyat bor).
  Sinf chatlari 2–11-sinflar uchun (1-sinf chati ochilmaydi; avval ochilgan bo‘lsa — xabarlar saqlanadi, a’zolar
  chiqariladi). Ikki yosh guruhi aralash guruh — hech kim ochmaydi.
- **Sinflararo guruh faqat ruxsat bilan**: o‘quvchi o‘z sinfdoshlari bilan guruhni o‘zi ochadi; boshqa sinf o‘quvchisi
  qo‘shilsa — «Ruxsat so‘rash»: so‘rov direktorga boradi («Chat nazorati» → «Guruh so‘rovlari», a’zolar sinfi bilan),
  ruxsat berilsa — guruh o‘sha zahoti ochiladi («Maktab ma’muriyati ruxsati bilan» yozuvi), rad etilsa — sabab bilan
  xabar; o‘quvchi so‘rovni bekor qila oladi; bir vaqtda 5 tagacha ochiq so‘rov. O‘qituvchi va direktor bunday guruhni
  o‘zi ochadi (bitta yosh guruhi ichida). Direktor menyusidagi «Chat shikoyatlari» → «Chat nazorati».
- **Telegram kabi qidiruv**: bitta qidiruv — «Chatlar», «Odamlar» (ism yoki @username bo‘yicha, faqat yozish mumkin
  bo‘lganlar; bosilsa suhbat ochiladi) va «Xabarlar».
- **iPhone uchun ovoz**: brauzer qo‘llasa ovozli xabar va dumaloq video MP4’da yoziladi (iPhone o‘ynatadi); qurilma
  formatni o‘ynata olmasa — «yuklab olib tinglang» havolasi.
- Kamera faqat odam o‘zi bosganda ishlaydi — yashirin surat olish yo‘q (o‘zgarmagan qoida).
- Baza (faqat qo‘shuvchi): `0051_chat_privacy` (`chat_unlocks` — parol xeshi, xato urinishlar, qulf, ogohlantirish
  vaqti; `users.chat_settings`; yangi `chat_group_requests` — RLS + FORCE + platforma siyosati), `0052_chat_folder_session`
  (papka qaysi qurilmada ochilgani). Telegram kodi bilan ochiladigan avvalgi «maxfiy chat» o‘rniga parol: avval
  yashirilgan suhbatlar saqlanadi — egasi birinchi parolni yaratganda papkada ko‘rinadi.
- API: `/api/chat/hidden` (holat), `/hidden/password` (yaratish), `/hidden/unlock`, `/hidden/lock`,
  `/hidden/password/change`, `/hidden/reset/code`, `/hidden/reset`; `/api/chat/settings` (GET/PUT);
  `/api/chat/group-requests` (POST, GET, DELETE `:id`); `/api/admin/chat/group-requests` (GET),
  `/api/admin/chat/group-requests/:id/decide`. Avvalgi `/hidden/code` olib tashlandi (saytning o‘zi ishlatardi).
- Mobil ilova — keyingi bosqich (32).


## 2026-12-16 (kech) — Telegram darajasidagi chat: o‘quvchilar, guruhlar, sinf chatlari, media, «Maxfiy chat», moderatsiya; AI sahifasi dizayni tuzatildi

- **O‘quvchilar endi chatda** — faqat o‘z maktabida, qoidalar serverda har so‘rovda: o‘quvchi ↔ o‘quvchi (shaxsiy va
  guruh; sinfdoshlar ro‘yxat boshida), o‘quvchi ↔ o‘z ota-onasi, o‘quvchi ↔ o‘z sinfida dars beradigan o‘qituvchi yoki
  sinf rahbari, o‘quvchi ↔ ma’muriyat. Boshqa sinf o‘qituvchisi va begona ota-ona — yo‘q.
- **Ota-ona farzandining xodim (o‘qituvchi, ma’muriyat) bilan shaxsiy yozishmasini o‘qiy oladi — faqat o‘qish**;
  ikkala tomonda «Bu yozishmani o‘quvchining ota-onasi ko‘ra oladi.» yozuvi turadi. Bitta xodim + bitta o‘quvchidan
  iborat «guruh» ochilmaydi (bu shaxsiy suhbat — ota-onaga ochiq); guruh shunday ikki kishiga qolsa, yozish to‘xtaydi.
- **Sinf chatlari** — har sinf uchun avtomatik: sinf o‘quvchilari va shu sinfda dars beradigan o‘qituvchilar, sinf
  rahbari — administrator. Sinfga qo‘shilgan yoki boshqa sinfga ko‘chgan o‘quvchi darhol kiradi/chiqadi.
- **Guruhlar** (≤ 200 kishi): nomi va tavsifi, a’zo qo‘shish/chiqarish, administrator qilish, chiqib ketish (egasi
  chiqsa — boshqasiga o‘tadi). Kim qo‘shilishi — yaratuvchi yoza oladigan odamlar (serverda).
- **Xabarlar**: javob (reply), 8 ta reaksiya, tahrirlash (24 soat; oldingi matn faqat moderator uchun saqlanadi),
  o‘chirish «Faqat men uchun» yoki «Hamma uchun» (o‘zi — 15 daqiqa, guruh admini — istalgan vaqt), xabarni qadash,
  uzatish (≤ 10 suhbatga, muallif nomi bilan), suhbat ichida va hamma suhbatlardan qidirish, «yozmoqda…», onlayn /
  «oxirgi marta …», belgilar: yuborildi ✓ / yetkazildi ✓✓ / o‘qildi (ko‘k ✓✓).
- **Media**: rasm va GIF, video, dumaloq video (≤ 90 s), ovozli xabar, fayl (PDF, Word, Excel, PowerPoint). Turi
  fayl nomidan emas, **mazmunidan** aniqlanadi; makrosli Office va skriptli PDF rad etiladi; rasmdagi joylashuv va
  kamera ma’lumoti olib tashlanadi. Faylni faqat suhbat ishtirokchilari ochadi; «hamma uchun» o‘chirilgan xabar fayli
  yopiladi.
- **Ro‘yxat**: papkalar (Hammasi, Shaxsiy, Guruhlar, Sinflar; o‘qituvchida «O‘quvchilar» va «Ustozlar», ota-onada
  «Farzandim»), har papkada o‘qilmaganlar soni, yuqoriga qadash (≤ 5), ovozsiz, arxiv (yangi xabar kelsa qaytadi),
  bloklash (ikki tomonga yozish to‘xtaydi, kontaktlardan chiqadi).
- **Profil**: rasm (JPG, PNG, WEBP), @username (platformada yagona), qisqa bio; boshqa odam kartasi — sinfi, onlayn
  holati, «Yozish», «Bloklash».
- **«Maxfiy chat»** (KI-86 qarori yangilandi) — **faqat kattalar** (o‘qituvchi, ma’muriyat, ota-ona); o‘quvchi
  qatnashgan suhbat va sinf chati **hech qachon** yashirilmaydi. Suhbat oddiy ro‘yxatdan olinadi (o‘chirilmaydi) →
  lupa → Telegram’ga **bir martalik 6 xonali kod** (hisob boti; 5 daqiqa, 5 urinish, bazada faqat tuzli xesh) → 15
  daqiqaga ochiladi, «Yopish» bilan darhol yopiladi. Yashirin suhbatdan bildirishnoma kelmaydi. Telegram ulanmagan
  bo‘lsa — nima qilish kerakligi aytiladi.
- **Moderatsiya**: shikoyat → maktab ma’muriyati **«Chat shikoyatlari»** va platforma egasi **«Chat moderatsiyasi»**
  (barcha maktablar, maktab nomi bilan). Faqat shikoyat qilingan xabar (oldingi tahrirlari bilan) va uning fayli
  (alohida yo‘l, auditga yoziladi) ko‘rinadi — butun suhbat emas. Qaror: «Hamma uchun o‘chirish», «O‘chirish va
  yozishni 1–30 kunga cheklash» yoki «Rad etish» — auditda.
- **Dizayn**: AI sahifasi qisqa oynada (masalan 894×495 — Chrome yon paneli ochiq) buzilardi: suhbatlar tarixi paneli
  10 px chiqib turardi va pastgacha yetmasdi, yozish maydoni pastki menyu ostida qolardi. Sabab — kirish animatsiyasi
  (`animation-fill-mode: both` — tugagandan keyin ham `transform` qolib, `position: fixed` panelni o‘ziga bog‘lardi) va
  qattiq minimal balandliklar (520/560 px). Tuzatildi: `.enter` → `backwards` (global), balandlik ekranga moslashadi,
  past ekranda bo‘sh holat ixchamlashadi; chat sahifasi ham shu qoidada.
- Telegram bot: chatdagi media xabarlar «🖼 Rasm», «📎 Fayl», «🎤 Ovozli xabar», «🎬 Video», «⏺ Dumaloq video» deb
  ko‘rsatiladi.
- Mobil ilova: eski chat ekranlari ishlashda davom etadi (API orqaga mos); yangi imkoniyatlar ilovada — keyingi bosqich
  (KI-92).
- Baza (faqat qo‘shuvchi): `0049_chat_v2` — `users` (username, bio, avatar, last_seen), suhbat turi (direct/group/
  class), a’zo roli va holatlari (qadash, arxiv, yashirin, yetkazildi), xabar turi, fayl, javob, uzatish, tahrir
  tarixi; yangi jadvallar `chat_reactions`, `chat_hidden_messages`, `chat_blocks`, `chat_reports`, `chat_bans`,
  `chat_unlocks` (RLS + FORCE + platforma siyosati); fayl turlari `chat`, `avatar`, GIF va audio MIME. `0050_chat_video`
  — video xabar turi (0049 tekshiruvida tushib qolgan edi; saytga chiqishdan oldin topildi).
- API: `/api/chat/*` (ro‘yxat `?all=1`, kontaktlar, qidiruv, profil, avatar, foydalanuvchi kartasi, bloklar, maxfiy
  chat kodi, guruhlar, a’zolar, holat, qadash, o‘qildi/yetkazildi, yozmoqda, xabar, media, tahrir, o‘chirish, reaksiya,
  uzatish, shikoyat), `/api/admin/chat/reports*`, `/api/platform/chat/reports*`. Eski yo‘llar va javob shakllari
  saqlangan (bot va ilova uchun).
- Qolganlar (KNOWN_ISSUES): Stories (KI-89), maktablararo direktorlar guruhlari (KI-90), GIF qidiruvi — kalit kerak
  (KI-91), ilovada yangi chat ekranlari (KI-92), iPhone’da webm ovozli xabar (KI-93).


## 2026-12-16 — Premium, to‘lovlar va AI provayderlari faqat platforma egasida (SUPER_ADMIN); karta xatosi tuzatildi

- **«Karta raqami noto‘g‘ri yuboriladi yoki yo‘qoladi» — sababi topildi va tuzatildi.** Karta har maktabning o‘z
  sozlamasida (`school_settings`) turardi, @super_adminuz_bot esa har doim 28-maktab kartasini yozardi: boshqa maktab
  o‘quvchisi botda yo «karta yoqilmagan» xatosini, yo o‘z direktorining eski kartasini olardi; saytdagi direktor
  sahifasi boshqa karta qo‘ya olardi. Endi karta **bitta — platformaniki** (`platform_payment_settings`, migratsiya
  0048): bot, sayt va buyurtma bir joydan o‘qiydi; mavjud 28-maktab kartasi (16 xonali bo‘lsa) o‘zi ko‘chiriladi.
  Ikkinchi maktab o‘quvchisi buyurtmasida aynan egasining kartasi — testda tekshirildi.
- **Faqat platforma egasida** (direktor menyusidan olib tashlandi, server 403 beradi): karta orqali to‘lov arizalari
  (ko‘rish, tekshiruvga olish, tasdiqlash, rad etish), chekni ochish, to‘lov kartasi, tariflar, to‘lovlar, obunalar,
  integratsiyalar, Premium boshqaruvi (berish, uzaytirish, bekor qilish), AI provayderlari, kalitlari, tartibi va
  tekshiruvi. Yangi chek haqida xabar — egasiga (sayt va @super_adminuz_bot), direktorga emas; botda tasdiqlash ham
  faqat egasining chatida. AI limiti tugagani haqidagi xabar ham egasiga. Direktorda qoladi — o‘z maktabining
  **«AI qoidalari»** (yoqish, rollar, limitlar, sinov).
- **Pulni qaytarish** (karta orqali to‘lovlar): egasi «To‘lov so‘rovlari» → tasdiqlangan buyurtma → «Pulni qaytarish»
  → sabab va «kartaga qaytarildi» belgisi → «Qaytarildi deb belgilash». To‘lov `refunded` bo‘ladi, shu to‘lov
  bo‘yicha Premium darhol to‘xtaydi (keyingi davrlar oldinga suriladi), to‘lovchiga saytda va Premium botida sabab
  bilan xabar boradi; Premium tarixida «To‘lov qaytarildi», auditda — egasining nomidan. Ikki marta qaytarilmaydi;
  tasdiqlanmagan buyurtma qaytarilmaydi. Payme/Click (eski) — faqat to‘lov tizimining o‘zida.
- Xabarlar matni muloyimroq: karta yoqilmaganda «Iltimos, birozdan keyin qayta urinib ko‘ring», rad etilganda
  «saytdagi yoki ilovadagi «Murojaat» bo‘limi orqali yozishingiz mumkin»; Premium botida xodimga «Premium o‘qituvchilar
  va maktab ma’muriyati uchun bepul — sotib olishingiz shart emas».
- API: `/api/admin/payment-requests*`, `/api/admin/payment-settings`, `/api/admin/plans*`, `/api/admin/payments`,
  `/api/admin/subscriptions`, `/api/admin/integrations*`, `/api/admin/premium/*`, `/api/admin/ai` (kalitlar, tartib,
  tekshiruv) → `/api/platform/…` (faqat SUPER_ADMIN; eski yo‘llar — 404). Yangi:
  `GET /api/platform/payment-requests/:id/receipt`, `POST /api/platform/payment-requests/:id/refund`.
  Maktabning `/api/admin/ai/policy*` — direktorda.
- Ichki: egasining so‘rovlari platforma rejimida ishlaydi — buyurtma o‘z maktabida o‘zgartiriladi (`inOrderSchool`);
  egasiga xabarlar platforma rejimida yoziladi; egasi tekshirgan AI xatosi endi sababi bilan saqlanadi (maktabsiz
  so‘rov `ai_requests`ga yozilmaydi, holat yangilanadi).
- Testlar: egasi uchun `ownerClient` (server testlari), e2e harness’da `owner`; `payments`, `modules`, `multi-school`,
  `ai-admin`, `ai-policy`, `exam-notices-premium-web`, bot `premium-bot` testlari va `e2e:premium`, `e2e:modules`,
  `e2e:mobile`, `e2e:live`, `e2e:location`, `e2e:ai`, `e2e:all-bots` egasi orqali qayta yozildi; pulni qaytarish —
  yangi test va e2e qadami.

## 2026-12-15 (kech) — GPS aniqligi, arizada barcha davlatlar, GLOBAL MAKTAB to‘liq auditi

- **Ota-ona xaritasida joy endi telefonning haqiqiy GPS nuqtasi.** Topilgan sabablar va tuzatishlar: Android’da fon
  rejimi va har 60 soniyalik «yurak urishi» «Balanced» (Wi-Fi/minora, yuzlab metr xato) aniqlikda ishlab, GPS nuqtasini
  bosib ketardi — endi «High»; telefon nuqtaning **o‘z vaqtini** yuboradi (kechikkan yoki keshdagi nuqta «hozir» deb
  saqlanmaydi; soati noto‘g‘ri telefon ham to‘g‘ri — server vaqtiga keltiriladi); yomonroq nuqta yaxshisini bosmaydi
  (2 daqiqadan yangi yoki joyi aniq o‘zgargan bo‘lsa — almashtiradi); kompyuter brauzerining IP bo‘yicha taxmini
  (km xato), 1000 m dan yomon sayt nuqtasi, soxta GPS (mock), (0,0) va 24 soatdan eski nuqta rad etiladi; Telegram’da
  qo‘lda tanlangan statik nuqta qabul qilinmaydi (faqat «jonli joylashuv», o‘quvchiga sababi yoziladi). Xaritada:
  koordinatalar, aniqlik («±12 m», yaxshi/o‘rta/yomon), oxirgi yangilanish, GPS holati (yoqilgan / o‘chirilgan / ruxsat
  yo‘q / signal yo‘q), aloqa holati, ota-onaning internet holati; aniqlik yomon bo‘lsa belgi o‘rniga «Taxminiy hudud»
  doirasi, masshtab aniqlikka mos; belgi uchi aynan nuqtada (1 px siljish tuzatildi). Eski APK’lar uchun ham server
  qoidalari ishlaydi; qurilma vaqti va GPS holati — yangi APK bilan. Haqiqiy telefonda tekshiruv — KI-80.
- **Maktab arizasida barcha davlatlar** (250, ISO 3166-1): bayroq, nom, xalqaro telefon kodi; o‘zbekcha, ruscha,
  inglizcha nom, ISO kodi yoki «+7» bo‘yicha qidiruv; klaviatura bilan tanlash; telefonda pastdan chiqadigan oyna.
  🇺🇿 O‘zbekiston standart. Telefon maydonlari tanlangan davlat kodi bilan boshlanadi (milliy «0» tashlanadi, Italiyada
  saqlanadi; «998 90 …» va «00 …» ham to‘g‘ri tushadi). O‘zbekistonda viloyat ro‘yxati, boshqa davlatda hudud matn bilan.
  Davlat kodi va nomi ariza bilan bazaga yoziladi; egasining ro‘yxatida bayroq va kod. Eski forma (davlat matn bilan)
  ishlayveradi.
- Baza (faqat qo‘shuvchi): `0046_location_accuracy.sql` (`location_shares`: `gps_state`, `gps_state_at`,
  `last_contact_at` + CHECK), `0047_application_country.sql` (`school_applications.country_code` + CHECK; eski
  «O‘zbekiston» yozuvlariga `UZ`).
- API: `POST /api/me/location/status`, `POST /api/location/push/status` (GPS holati); joylashuv yo‘llari `at`, `sentAt`,
  `mocked` qabul qiladi; arizada `countryCode`.
- **GLOBAL MAKTAB master prompti bo‘yicha to‘liq audit**: `AUDIT.md` (23 modul × 14 band, o‘lchangan raqamlar),
  `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md` (Phase 0–9, egasining 11 qarori), `KNOWN_ISSUES.md` (KI-80…KI-84;
  KI-02/03/04/16/76 yangilandi). Katta GLOBAL MAKTAB o‘zgarishlari egasi tasdiqlaguncha boshlanmaydi.
- Testlar: `location-accuracy.test.ts`, `application-country.test.ts`, `country.test.ts`, `mobile/src/lib/fixes.test.mts`,
  `e2e/location-accuracy.mts` (`npm run e2e:location`), `e2e/apply-country.mts` (`npm run e2e:country`).

## 2026-12-15 — «Eng katta administrator bilan aloqa» va Global Support Center; saytga v26 qo‘yildi

- **28-globalmaktab.uz’ga v26 qo‘yildi** (25–26-bosqichlar: ovozli o‘qish, ochiq sahifalar tuzatishlari): oldin fayllar
  va baza zaxirasi (2,2 MB, `pg_restore` bilan o‘qilishi tekshirildi), to‘rtala paket yig‘ildi, sayt/bot/Doctor/iPhone
  tekshiruvlari 200/401 — kutilgandek.
- **«Eng katta administrator bilan aloqa»** (direktor, o‘qituvchi, o‘quvchi, ota-ona menyusida; `pages/Support.jsx`):
  murojaat turi (12 ta: texnik xato, sayt ishlamayapti, mobil ilova, AI, login/parol, dars jadvali, o‘quvchilar,
  o‘qituvchilar, taklif, til qo‘shish, boshqa, oddiy xabar), mavzu, matn, rasm yoki hujjat (JPG/PNG/WEBP/PDF/Word/Excel/
  PowerPoint, 10 MB; fayl imzosi tekshiriladi). Har murojaatga raqam (#1001…), holat («Yangi», «Ko‘rib chiqilmoqda»,
  «Javob berildi», «Javobingiz kutilmoqda», «Hal qilindi», «Yopildi»), «o‘qildi» belgisi, yuborilmagan xabar —
  «Yuborilmadi» va «Qayta yuborish» (bir xil identifikator — ikki marta saqlanmaydi). Direktor «Maktab nomidan» yozishi
  mumkin. Javob saytda, ilovada va Telegram’da bildirishnoma bo‘lib keladi; ochiq sahifa o‘zi yangilanadi (SSE).
  Administrator javobini Ziyo ovozida eshitish mumkin. Murojaatni faqat yozgan odam va platforma egasi ko‘radi — o‘z
  direktori ham, boshqa maktab ham ko‘rmaydi (backendda tekshiriladi; baza darajasida RLS).
- **Global Support Center** (SUPER_ADMIN, `pages/platform/SupportCenter.jsx`): barcha maktablar murojaatlari — holat
  bo‘yicha bo‘limlar (sonlari bilan), qidiruv (maktab, ism, foydalanuvchi ID, #raqam), maktab/tur/muhimlik/sana filtrlari;
  murojaatda yozgan odam, roli, maktabi (karta havolasi), oldingi murojaatlari; holat va muhimlik (Oddiy/O‘rta/Muhim/
  Shoshilinch); **ichki izoh** (foydalanuvchiga ko‘rinmaydi); javob bilan birga holat tanlash; **«AI tahlil»** — bepul AI
  (ism va login yuborilmaydi): xulosa, taklif qilingan tur va muhimlik, serverdagi o‘xshash xatolar, boshqa maktablardan
  o‘xshash murojaatlar, javob qoralamasi. AI hech narsani o‘zi yubormaydi — qoralama faqat javob maydoniga qo‘yiladi.
  Menyuda kutayotganlar soni; yangi murojaat — bildirishnoma (endi murojaatning o‘ziga havola bilan). Har javob, izoh,
  holat va muhimlik o‘zgarishi audit jurnalida.
- Baza: `support_tickets`, `support_messages` (migratsiya `0045_support.sql`, faqat qo‘shuvchi; RLS + FORCE, `m28_app`
  huquqlari), `file_kind`ga `support`.
- **Tuzatildi — «Maktablar» sahifasi yiqilishi** («e.filter is not a function», System Doctor’da 3 marta): Boshqaruv
  markazi va «Maktablar» bir xil kesh kalitida har xil shakl saqlardi. «Xabarnomalar»dagi sinflar ro‘yxati — xuddi shunday.
- **Tuzatildi — yangilanishdan keyin eski sahifa** («Failed to fetch dynamically imported module»): yangi versiya
  chiqqanda brauzer sahifani bir marta o‘zi yangilaydi.
- Chet skriptlar (Google Tarjima, kengaytmalar) xatolari endi System Doctor’ga «sayt xatosi» bo‘lib tushmaydi.
- Platforma egasining yuqori paneli (qidiruv, bildirishnomalar) Boshqaruv markazidan boshqa sahifa to‘g‘ridan-to‘g‘ri
  ochilganda ham to‘g‘ri ko‘rinadi (oldin kulrang oddiy tugma edi). Murojaat sahifalarida suzuvchi Ziyo tugmasi
  «Yuborish»ni yopmaydi.
- Test: `server/src/test/support.test.ts` (6, RLS va forced rejimda), yangi e2e `e2e/support.mts` (82: to‘rt rol, jonli
  yangilanish, ichki izoh, AI qoralama yuborilmasligi, internet uzilishi va qayta yuborish, maktablararo maxfiylik,
  telefon va tungi rejim), `npm run e2e:support`, `npm run e2e:voice`.

## 2026-12-10 (kech) — Ziyo AI ovozli o‘qish (Smart Voice Reader)

- **Har bir AI javobida bitta ovoz tugmasi** (`components/SpeakButton.jsx`): Ziyo chati (o‘quvchi, o‘qituvchi, ota-ona,
  direktor), SUPER_ADMIN «AI Control Center» (AI tavsiyalari, «AI tushuntirsin», «AI bilan suhbat», javob qoralamasi) va
  o‘qituvchining «Ziyo material» oynasi. Javob yozilayotganda tugma kulrang va bosilmaydi; bir bosish — o‘qiydi (tugma
  yonadi, ovoz to‘lqinlari, o‘qilayotgan gap sahifada ajratiladi — CSS Custom Highlight API), yana bosish — darhol
  to‘xtaydi; tugagach — oddiy holatga qaytadi, qayta bosilsa boshidan o‘qiydi.
- **Bir vaqtda bitta ovoz** (`lib/speech.js`): boshqa javob bosilsa avvalgisi to‘xtaydi; yangi savol yuborilsa, javob
  qayta yozilsa, boshqa sahifaga o‘tilsa yoki sahifa yopilsa — to‘xtaydi.
- **Nima o‘qiladi** (`lib/speech-text.js`, `lib/markdown-parse.js` — chat ko‘rsatadigan bloklarning o‘zi): Markdown
  belgilari, havola manzillari («havola»), emoji o‘qilmaydi; kod bloki — «Kod qismi o‘tkazib yuborildi» (sozlamada
  yoqilsa — qatorma-qator); har gap alohida (uzun javob ham uzilmaydi).
- **Til va ovoz**: javob tili aniqlanadi (o‘zbek lotin/kirill, rus, ingliz); o‘zbek kirill o‘zbekcha ovoz bilan lotinga
  o‘girib o‘qiladi; eng tabiiy ovoz tanlanadi («Natural/Neural/Online»). Qurilmada shu tilga ovoz bo‘lmasa — aniq
  xabar va nima qilish (boshqa ovoz tanlash; kompyuterda Microsoft Edge — o‘zbekcha Madina, Sardor). TTS xatosi va ovozli
  o‘qishni bilmaydigan brauzer — aniq aytiladi, soxta o‘qish yo‘q.
- **«Ovoz sozlamalari»** (chat sarlavhasida): o‘qish tili (avto yoki tanlangan), har til uchun ovoz, tezlik 0.5–2×, ovoz
  balandligi, kod bloklarini o‘qish, «Sinab ko‘rish»; shu brauzerda saqlanadi.
- Test: `web` paketida birinchi testlar (`speech-text.test.mjs`, 9; ildizdagi `npm test`ga qo‘shildi), yangi e2e
  `e2e/voice-reader.mts` (37), `e2e/control-center.mts` (+1).

## 2026-12-10 (kun) — saytga v24 qo‘yildi; SUPER_ADMIN uchun ochiq sahifalar, tarjima qilingan sahifa, bosh sahifa

- **28-globalmaktab.uz’ga v24 (19–24-bosqichlar) qo‘yildi**: bosh sahifa «28-Global Maktab», «Maktablar» — «Ajratish baza
  darajasida yoqilgan» (`forced`), «3-makatb»ni faollashtirish mumkin. Oldin baza zaxirasi (2 MB, 87 jadval, o‘qilishi
  `pg_restore` bilan tekshirildi). Sabab topildi: serverdagi `.env` Windows qator oxirlari (CRLF) bilan — skript `\r`ni
  kesadi va parolni `.env`dagi `PGPASSWORD`dan oladi (ilova kabi).
- **Tuzatildi — `GET /api/public/plans` SUPER_ADMIN kirganida 500** (System Doctor topdi): platforma rejimida maktab
  sozlamasi maktabsiz o‘qilardi. Endi tariflar va yangiliklar `inPublicSchool` ichida — mehmon va platforma egasiga
  asosiy maktabniki (barcha maktablarniki emas), maktab foydalanuvchisiga o‘z maktabiniki; kirgan foydalanuvchi javobi
  `private, no-store` + `Vary: Cookie`.
- **Tuzatildi — tarjima qilingan sahifa yiqilishi** («Sahifada xatolik yuz berdi», `insertBefore`, /login): Chrome
  «Tarjima» matn tugunlarini `<font>` bilan almashtiradi, «Kirish» bosilganda tugma aylanuvchi belgini olib tashlangan
  matn oldiga qo‘yardi. `web/src/lib/dom-guard.js`: bunday chaqiruv brauzer baribir rad etadigan holatdagina to‘g‘rilanadi
  (o‘ramdan oldin / oxiriga; o‘ralgan tugunni o‘ramidan olib tashlash).
- **Bosh sahifa**: Android kartochkasi ma’lumotini `/api/public/info` → `apps.android` dan oladi — APK hali yo‘q paytda har
  bir mehmonning konsolida `404 /api/public/app/android` chiqmaydi (ilovalar uchun bu manzil avvalgidek).
- Test: `route-security` ro‘yxatiga iPhone profili manzili qo‘shildi (23-bosqichda unutilgan edi).

## 2026-12-10 — Google Play’ga tayyorgarlik

- **Play versiyasi** (`M28_ANDROID_FORMAT=aab`, `mobile/src/lib/store.ts`): o‘zini yangilamaydi (`REQUEST_INSTALL_PACKAGES`
  yo‘q), yopiq ilovadan joylashuv yo‘q (`ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION` va expo-location
  xizmati manifestdan olib tashlanadi — `mobile/plugins/play-store.js`), Premium sahifasida va Telegram sahifasida tashqi
  to‘lovga yo‘naltiruvchi qadam va matn yo‘q (holat va imkoniyatlar qoladi), eski xotira ruxsatlari yo‘q.
- Barcha Android yig‘ishlarida `SYSTEM_ALERT_WINDOW` (shablon qo‘shgan, ishlatilmaydi) olib tashlandi.
- «Ilova — yig‘ish»: `ikkalasi` endi APK’ni (to‘liq) va AAB’ni (Play rejimida, alohida prebuild) yig‘adi; AAB nomi
  `…-play.aab`; `ilova-apk` shoxobchasiga AAB ham qo‘yiladi.
- Ilovadagi eski domen zaxira satrlari → `https://28-globalmaktab.uz`.
- `docs/GOOGLE_PLAY.md`: qadam-baqadam yo‘riqnoma (hisob, imzo kaliti, AAB, App content, yopiq sinov), o‘zbekcha va
  ruscha store matnlari, Data safety javoblari; `mobile/store/play-assets.mjs` — 512×512 belgi, 1024×500 banner va
  1080×1920 skrinshotlar (ilovaning haqiqiy ekranlaridan).
- Sayt: Maxfiylik siyosatiga «Hisobni va ma’lumotni o‘chirish» bo‘limi (`/privacy#hisobni-ochirish`) — platforma
  hozir qanday ishlashi bo‘yicha (ishlatilmagan hisob o‘chiriladi, ishlatilgani faolsizlantiriladi).

## 2026-12-09 (kech) — Android ilovasi (APK) va iPhone o‘rnatish fayli

- **Android**: «Ilova — yig‘ish» endi standart holda `https://28-globalmaktab.uz` bilan yig‘adi (`wifi` — Wi-Fi’dan
  topish); `claude/**` shoxobchasiga push APK yig‘adi va uni `ilova-apk` shoxobchasiga ham qo‘yadi (45 MB bo‘laklar).
- **iPhone**: `GET /api/public/app/iphone.mobileconfig` — Apple konfiguratsiya profili (bitta web clip: platforma nomi va
  belgisi, sayt to‘liq ekranda `/app`); native App Store/TestFlight ilovasi uchun Apple Developer (pullik) kerak —
  `docs/ILOVA.md` 3-bo‘lim.
- **Bosh sahifa → «Mobil»**: Android va iPhone uchun alohida kartochkalar — serverda APK bo‘lsa «Yuklab olish» (versiya,
  hajmi), iPhone uchun «O‘rnatish fayli»; brauzer orqali o‘rnatish (PWA) ham qoldi.

## 2026-12-09 — ko‘p maktab umumiy hostingda ham ishlaydi (FORCE RLS, `m28_app` rolisiz)

- **Muammo**: cPanel (Eskiz) bazasi foydalanuvchisi yangi rol yarata olmaydi — `m28_app` rolisiz platforma «bitta maktab»
  rejimida qolardi: ikkinchi maktabni faollashtirish, direktor taklifini qabul qilish va maktab nusxasi rad etilardi
  («Baza maktablarni ajrata olmaydi (m28_app roli yo‘q)…»).
- **Yechim — `forced` rejimi** (migratsiya `0044_forced_rls`): RLS yoqilgan har bir jadval `FORCE ROW LEVEL SECURITY`
  (siyosatlar jadval egasini ham bog‘laydi) va platforma uchun alohida siyosat `<jadval>_platform`
  (`app.platform = 'on'`). Maktab kodi baza egasi sifatida ishlaydi, lekin faqat o‘z `school_id` qatorlarini ko‘radi va
  yozadi; platforma rejimi `app.platform = 'on'` qo‘yadi; hech narsa demagan ulanish **hech narsa ko‘rmaydi**
  (fail-closed). `CREATEROLE` kerak emas.
- Rejimni sayt o‘zi aniqlaydi (`db/index.ts`): `rls` (rol bor) → `forced` (hamma RLS jadval FORCE + platforma siyosati,
  foydalanuvchi superuser/`BYPASSRLS` emas) → `single-school`. Faollashtirish, taklif, maktab nusxasi —
  `schoolsIsolated()` (`rls` yoki `forced`).
- Zaxira: `pg_dump --enable-row-security` + `PGOPTIONS='-c app.platform=on'`; tiklash sinovi ham platforma rejimida.
- AI System Doctor: «Maktablar ajratilishi» FORCE va platforma siyosatini ham tekshiradi; «Jadvalga RLS» tuzatishi endi
  maktab siyosati + platforma siyosati + FORCE qo‘yadi.
- Panel: `/app/schools` ogohlantirishi va Boshqaruv markazi izohi yangilandi (`data-isolation`).
- Jadvallardan biri boshqa foydalanuvchiniki bo‘lsa, migratsiya uni o‘tkazib yuboradi (sayt ishga tushadi, bitta maktab
  rejimida qoladi) — to‘xtab qolmaydi.

## 2026-12-08 (tun) — Global Super Admin markazi, AI System Doctor, ko‘p maktabli arizalar va takliflar

- **Boshqaruv markazi** (`/app`, SUPER_ADMIN): 14 ta ko‘rsatkich (maktablar, arizalar, direktorlar, o‘qituvchi, o‘quvchi,
  ota-ona, Premium, tugayotgan obunalar, server, baza, xatolar, faollik), 14 kunlik SVG grafiklar, salomatlik halqasi,
  Three.js «tizim yadrosi» (WebGL yo‘q yoki sekin qurilmada — CSS shar), muammoli maktablar, oxirgi hodisalar, tizim
  jurnali; global qidiruv (Ctrl/⌘ K) va bildirishnomalar markazi; kunduzgi/tungi rejim, telefon/planshet/kompyuter.
  `services/platform-insights.ts`, `GET /api/platform/control-center`, `GET /api/platform/search`.
- **Arizalar**: yangi maydonlar (maktab raqami, mamlakat, direktor F.I.Sh. va telefoni, o‘qituvchilar soni), holat
  «Qo‘shimcha ma’lumot kutilmoqda» (savol majburiy), ariza beruvchining shaxsiy kuzatish sahifasi `/ariza/<token>`
  (holat, savol, javob yuborish, tasdiqlangach direktor taklifi), egasiga «Arizaga javob keldi» bildirishnomasi.
- **Direktor taklifi** (`school_invites`, `services/school-invites.ts`): bir martalik havola `/taklif/<token>` — direktor
  login va parolini o‘zi tanlaydi, maktab faollashadi; muddat, bekor qilish, bir marta ishlatish, audit. Faollashtirish
  oynasi endi taklif bilan ochiladi (vaqtinchalik parol — ikkinchi yo‘l).
- **Maktab kartasi** `/app/schools/:id`: kod (`schools.code`, `MK1001`…), raqam, mamlakat, direktor (`director_user_id`,
  almashtirish), odamlar va kirishlar, tarif, takliflar, tarix; tahrirlash, arxivlash (`archived`, kod bilan tasdiq,
  ma’lumot saqlanadi) va qaytarish. Direktori yo‘q maktabning birinchi ADMIN’i avtomatik direktor bo‘ladi.
- **Maktab tariflari** (`school_subscriptions`, RLS): Sinov/Asosiy/Standart/Premium, muddat, chegara, narx, to‘lov
  belgisi, uzaytirish, bekor qilish; maktab o‘zinikini ko‘radi.
- **AI Control Center — AI System Doctor** (`services/system-doctor.ts`): 10 soha bo‘yicha haqiqiy tekshiruvlar, sabab va
  qadamlar, salomatlik bali, xatolar tarixi, muammoli maktablar; tuzatishlar katalogi — reja → sinov (bekor qilinadigan
  tranzaksiya) → egasi tasdig‘i → qo‘llash (xavfsizlik tuzatishi — yangi tekshirilgan zaxiradan keyin) → qayta
  tekshirish → audit (`doctor_fixes`); chat (bepul AI yoki qoidalar, shaxsiy ma’lumotsiz).
- **Sahifa tezligi**: `web/src/lib/vitals.js` → `POST /api/client-metrics` (LCP/FCP, yuklanish, TTFB; faqat raqam va yo‘l)
  → «Sekin sahifalar» tekshiruvi.
- **Maktab rangi**: direktor 9 ta kontrastli rangdan birini tanlaydi — shu maktab kabinetidagi tugma, havola va menyu
  (`school_settings.brand_color`, `PUT /api/admin/school/color`, `lib/brand.jsx`, `styles/app.css`).
- Migratsiya `0043_control_center` (kod ketma-ketligi, eski maktablarga kod, direktorlarni to‘ldirish, `m28_app` huquqlari, RLS).
- Unumdorlik: egasining sahifalari va qidiruv oynasi endi alohida yuklanadi (maktab foydalanuvchilarining asosiy to‘plami
  657 → 611 kB); kabinetdagi kechiktirib yuklanadigan sahifalar menyuni yashirmaydi (skelet faqat mazmun joyida).

## 2026-12-08 (kech) — platforma nomi va maktab nomi/logotipi ajratildi

- **Ikki daraja** (`services/branding.ts`, `docs/MULTI_SCHOOL.md` «Nom va logotip»):
  - **platforma (asosiy sayt)** — bosh sahifa, ochiq sahifalar, kirish sahifasi, ilovaning kirish ekrani: «28-Global
    Maktab» va 3D gerb; faqat SUPER_ADMIN o‘zgartiradi (yangi `platform_branding` jadvali, migratsiya `0042`,
    `GET/PUT /api/platform/branding`, `POST/DELETE /api/platform/branding/logo`, sahifa «Platforma brendi»);
    direktor, ADMIN, o‘qituvchi, o‘quvchi, ota-ona — 403;
  - **maktab** — har maktabning o‘z nomi va logotipi (`schools.name` + `school_settings`, `school_id` bo‘yicha):
    direktor «Maktab va sozlamalar» → «Maktab nomi va logotipi»da o‘zgartiradi; shu maktabning barcha kabinetlari
    (direktor, ADMIN, o‘qituvchi, o‘quvchi, ota-ona), mobil ilova, PDF hujjatlar ko‘rsatadi; boshqa maktabga va
    bosh sahifaga ta’sir qilmaydi. Maktab sessiyadan aniqlanadi — boshqa maktabni o‘zgartirib bo‘lmaydi.
- Logotip: tanlash → **oldindan ko‘rish** → «Logotipni saqlash» / «Bekor qilish», almashtirish, «Standart logotipga
  qaytarish». Brauzer 512×512 kvadratga to‘liq sig‘diradi (kesilmaydi, cho‘zilmaydi), og‘ir rasm WebP’ga o‘tadi;
  server PNG/JPEG/WebP’ni baytidan tekshiradi. Har maktab logotipi o‘z manzilida (`/api/public/schools/:id/logo`),
  platformaniki `/api/public/platform-logo` — kesh maktablarni aralashtirmaydi.
- **Qayta yuklamasdan yangilanish**: yangi `{s: schoolId|'*'}` jonli hodisasi (`events.ts`, `realtime.ts`) — nom
  yoki logotip o‘zgarsa shu maktabning ochiq sahifalari (va ilova — keyingi APK bilan) darhol yangilanadi.
  Kirish javobi ham maktab nomi/logotipini beradi (avval bir daqiqagacha platforma nomi ko‘rinardi).
- `/api/public/info`: `platform` maydoni; `school` — mehmonga platformaniki, kirgan maktab foydalanuvchisiga o‘z
  maktabiniki (o‘rnatilgan eski APK ham to‘g‘ri ishlaydi); kirganlarga `private, no-store`, mehmonga
  `public, no-cache` + ETag (304), `Vary: Cookie, Authorization`.
- PDF hujjatlar sarlavhasida maktab nomi va logotipi (PNG/JPEG), muallif — maktab; kirish kartochkalarida ham.
- Umumiy bot salomida platforma nomi (bitta maktabniki emas). Bosh sahifa sarlavhasi va `index.html` — «28-Global
  Maktab». Asosiy maktab nomi: «28-Global maktab»/«28-MAKTAB» qolgan bo‘lsa «28-Maktab» (direktor o‘zgartiradi).
- Testlar: server `branding.test.ts` (4 — platforma faqat egasi, ikki maktab aralashmaydi, jonli hodisa faqat o‘z
  maktabiga, PDF muallifi), `route-security`, `platform`; e2e `owner-branding.mts` 62/62.

## 2026-12-08 (kech) — katta admin panel: «Maktab qo‘shish», «Kirishlar», «AI yordamchi»

- **«Maktab qo‘shish»** (`services/school-template.ts`): maktabni to‘g‘ridan-to‘g‘ri qo‘shish yoki arizadan
  tasdiqlangandan keyin — tanlangan maktab (standart: 28-Maktab) sozlamalari nusxasi: fanlar, qo‘ng‘iroq jadvali,
  sozlamalar (test vaqti, yozuv muddati, login ko‘rinishi, tillar, hudud soatlari), Ziyo AI qoidalari, ixtiyoriy
  sinflar ro‘yxati. Odamlar, baholar, to‘lov kartasi, logotip, maktab matnlari **ko‘chirilmaydi**; mavjud narsa
  ustidan yozilmaydi. «Darhol faollashtirish» — birinchi ADMIN, vaqtinchalik parol bir marta ko‘rsatiladi.
  `POST /api/platform/schools`, `POST /api/platform/schools/:id/prepare`.
- **«Kirishlar»** (`/app/sign-ins`): barcha maktablar bo‘yicha kim qachon kirgani (sayt/ilova), noto‘g‘ri
  urinishlar (manzilning oxirgi qismi yashirilgan), filtrlar (davr, natija, rol, maktab, qidiruv); «Hozir kim
  onlayn» — ism, rol, maktab, sayt/ilova, qachondan beri (`GET /api/platform/sign-ins`, `GET /api/platform/online`).
- **«AI yordamchi»** (`/app/platform-ai`, `services/platform-assistant.ts`): haqiqiy holat (kirishlar, hujumlar,
  xatolar, botlar, fon ishlari, zaxira, AI, arizalar) → qat’iy qoidalar bilan topilmalar → **faqat bepul AI**
  (Groq/Gemini; zanjirdagi pullik kalit hech qachon ishlatilmaydi — `getFreeAiProvider`) oddiy so‘zlarda hisobot,
  savol-javob, «Mening nomimdan javob» qoralamasi (arizaga ham). AI’ga login, ism, IP yuborilmaydi. Amal faqat
  egasi bosganda: «Barcha sessiyalarini yopish», «Eski xatolarni hal qilindi deb belgilash». Platforma hech narsa
  o‘zi yubormaydi.
- Testlar: server `platform-admin.test.ts` (6), e2e `owner-branding.mts` (yuqorida).

## 2026-12-08 — jonli efir LiveKit kalitlarisiz (sayt orqali), maktab efiri, yozuvlar hostingda

- **Jonli efir kalitsiz** (`services/live-relay.ts`, `components/RelayRoom.jsx`, `routes/live.ts`): LIVEKIT_* bo‘sh
  bo‘lsa «Jonli efir serveri sozlanmagan» xatosi yo‘q — efir o‘tkazuvchining telefoni yoki kompyuteri kamerani ~2 s
  bo‘laklarda HTTPS orqali yuboradi, tomoshabinlar MediaSource bilan bitta video qilib ko‘radi (3–5 s kechikish, bir
  tomonlama, TURN va port kerak emas). Dars, ota-onalar majlisi va maktab efiri uchun. Old/orqa kamera, veb-kamera,
  mikrofon, kamera, **Pauza**, tugatish; efir boshlangach yozuv o‘zi boshlanadi, tomoshabin «Yozib olinmoqda»ni ko‘radi.
  Boshqa oyna yoki qurilmada ochilsa efir o‘sha yerga o‘tadi (oqim raqami, eski oyna to‘xtaydi va yozuvini saqlaydi).
  Kamera almashganda bo‘lak rasm va ovoz bilan birga yopiladi (tomoshabin videosi qotib qolmaydi); tomoshabinda
  «qotib qolish» kuzatuvchisi va yangi oqimda pleyer qayta ochiladi. Server so‘rovni uzoq ushlamaydi (CloudLinux EP),
  huquq javobi 5 s keshlanadi, eski xonalar soatlik tozalanadi, bo‘laklar zaxiraga kirmaydi (aks holda zaxira
  «to‘liq emas» deb buzilardi).
- **Majlis relay rejimida:** «gapira olaman» roziligi so‘ralmaydi (ota-ona faqat ko‘radi/eshitadi), sahifa relay xonani
  ochadi; `m.liveConfigured` matnlari olib tashlandi. Admin → «Maktab va sozlamalar»: «sayt orqali ishlaydi».
- **Maktab efiri** (yangi: `services/broadcasts.ts`, `pages/Broadcasts.jsx`, migratsiya `0041_school_broadcasts`):
  ma’muriyat butun maktabga yoki tanlangan sinflarga efir; o‘quvchilar / o‘qituvchilar / ota-onalar tanlanadi; faqat
  ular xabar va banner oladi, efir va yozuvga faqat ular kiradi; bir vaqtda bitta efir; 6 soatdan keyin o‘zi yopiladi;
  «Efirni ko‘rganlar». Menyuda «Maktab efiri».
- **Yozuvlar ffmpeg’siz hostingda:** davomiylik (brauzer o‘lchagani; server yopgan qism — bo‘laklar vaqtidan) va sifat
  (720p) ko‘rsatiladi; 360p nusxa bo‘lmasa Premium’siz o‘quvchi bepul kunlarda asl faylni ko‘radi (avval hech qachon
  ko‘ra olmasdi). Yozuv bitreyti relay’da 1,2 Mbit/s. `ffmpegAvailable()` yo‘l bo‘yicha tekshiriladi.
- **Deploy:** cPanel Fileman o‘qish API’si `<header` bor fayllarga `<meta charset>` qo‘shib qaytarar ekan
  (`update_html_document_encoding`) — fayllar diskda toza; tekshiruv endi `update_html_document_encoding=0` bilan.
- **HTTPS yo‘naltirish faqat https saytda** (`server/src/app.ts`): 2026-12-02 dan beri production’da har HTTP so‘rov
  https’ga yo‘naltirilardi — `./sayt.sh` bilan maktab kompyuteriga o‘rnatilgan sayt (`http://localhost:…`, Wi-Fi
  server) ochilmay qolardi. Endi yo‘naltirish faqat `PUBLIC_ORIGIN` https bo‘lsa (28-globalmaktab.uz — avvalgidek 301).
- Ilova e2e (`e2e/mobile-web.mjs`): eski «Jonli efir serveri sozlanmagan» tekshiruvlari relay holatiga moslandi.
- Testlar: server 277/277 (`live`, `backup`, yangi `broadcasts`), core 177, bot 68; e2e `live-relay.mts` 63/63
  (haqiqiy Chrome, soxta kamera/mikrofon, LiveKit ham ffmpeg ham yo‘q), ilova e2e 221/0. Serverga qo‘yildi:
  core/server/web build 0, sayt 200, bot 200, `/api/live/status` → `relay`, `/api/broadcasts` → 200.


## 2026-12-03 — akkaunt tasdiqlash faqat @user28_cod_bot orqali; Eskiz (SMS) ko‘rinmaydi

- **Profil → «Akkauntni tasdiqlash»** (`web/src/components/VerificationCard.jsx`): SMS (Eskiz) haqida hech narsa
  ko‘rsatilmaydi — 3 qadam: «Telegram akkauntini bog‘lash» → @user28_cod_bot da «Start» → login yoki telefon →
  bot bergan 6 xonali kod shu sahifaga. SMS faqat serverda haqiqatan Eskiz sozlangan bo‘lsa chiqadi (ESKIZ_*).
- **«Telegram akkaunti» kartasi** (`TelegramIdentity.jsx`): har doim ko‘rinadi; bot ishlamayotgan bo‘lsa tugma
  kutadi va sababini aytadi (avval kartaning o‘rniga eski rol-bot kartasi chiqib, tugma umuman ko‘rinmasdi).
- **Admin → Obuna va to‘lovlar → «Botlar»** (`admin/Payments.jsx`): «Botlar va SMS» → «Botlar»; Eskiz kartasi faqat
  SMS sozlangan bo‘lsa; bot kutilayotgan nomi (@user28_cod_bot / @super_adminuz_bot) va token qayerga yozilishi.
- **Xato tuzatildi — `services/integrations.ts`:** tasdiqlash botining nomi yo‘q bo‘lsa ham «ishlayapti» deb
  ko‘rsatardi (bot jarayoni tirik bo‘lgani uchun). Endi nom yo‘q → «hali ishga tushmagan», vaqt ko‘rsatilmaydi. Test qo‘shildi.
- **Mobil ilova** (`mobile/src/app/(app)/verify.tsx`): xuddi shunday — SMS yo‘q, 3 qadam va «Telegram akkauntini
  bog‘lash» tugmasi; Telegram orqali tasdiqlanganlarga «SMS bilan tasdiqlangan» deb noto‘g‘ri yozilmaydi. (Ilovada
  ko‘rinishi uchun yangi build kerak.) `e2e/premium.mjs` yangi tab nomiga moslandi.
- Tekshiruv: server testlari (payments, verification, telegram-identity) 31/31, web build, mobil `tsc` toza, biome toza.
  Serverda yig‘ildi va qayta ishga tushdi: sayt 200, bot 200, yangi sahifa ko‘rinishi tekshirildi.


## 2026-12-02 (tun, 4) — AI xizmatlari: noto‘g‘ri «5xx» xabari tuzatildi, Gemini band bo‘lsa zaxira model

Serverda haqiqiy so‘rovlar bilan tekshirildi (kalitlar chiqarilmadi):
- **ChatGPT (OpenAI) — xato tuzatildi (`ai/openai.ts`, `ai/errors.ts`):** OpenAI «200 OK» dan keyin xatoni stream ichida
  `error {error: {type, code, message}}` ko‘rinishida yuboradi. Kod esa `code`/`message` ni yuqori darajadan o‘qirdi →
  bo‘sh xato → «Provayder serverida vaqtinchalik nosozlik (5xx)». Asl sabab: **hisobda kredit yo‘q**
  (`insufficient_quota` / `credit_balance_exhausted`). Endi `streamErrorStatus()` xato kodini HTTP ma’nosiga aylantiradi:
  panel «Hisobda mablag‘ yoki oylik limit tugagan» deydi. Groq stream xatolari ham shu yo‘l bilan (`ai/groq.ts`).
- **Gemini (`ai/gemini.ts`):** tanlangan model band bo‘lsa (503 «high demand», har qanday 5xx) savol bir marta zaxira
  bepul modelga (`gemini-3.5-flash-lite`) o‘tadi — avval faqat bepul limit tugaganda o‘tardi. Serverda: `gemini-3.8-flash`
  ning bepul kunlik limiti (20 so‘rov) tugagan, javobni zaxira model beryapti.
- **Claude (Anthropic):** «Your credit balance is too low» — hisobga kredit qo‘shish kerak (kod to‘g‘ri aniqlaydi).
- Testlar: core 177/177, server 273/273 (backup testlari PG16 bilan), bot 68/68; typecheck, biome toza.
  `health.test.ts` va `route-security.test.ts` yangi Referrer-Policy (`strict-origin-when-cross-origin`) ga moslandi.


## 2026-12-02 (tun, 3) — jonli efir haqiqiy WebRTC bilan sinaldi; telefon kamerasi testi; keep-alive

- **Jonli efir — haqiqiy video bilan e2e** (`e2e/live-media.mts`, lokal LiveKit 1.13.11 + Chromium soxta kamera bilan):
  **66/66 o‘tdi**. O‘qituvchi efirga chiqadi; o‘quvchilar (ilova va sayt) 1280×720 videoni (2 soniyada ~40 kadr) va
  ovozni oladi; chat, kamera o‘chirish/yoqish, yozib olish (ffmpeg MP4 + 360p), ota-onalar majlisi (ota-ona gapiradi),
  kameraga ruxsat berilmasa tushuntirish, LiveKit sirri hech qayerga chiqmaydi.
- **Yangi tekshiruv — telefondagi o‘qituvchi:** «Hozir jonli efir» telefondan; xona **old kamerani** so‘raydi
  (`facingMode: user`), «Almashtirish» → **orqa kamera** (`environment`) → yana old; o‘quvchi havola orqali kiradi va
  almashtirishdan keyin ham video keladi; telefonda Kamera/Mikrofon tugmalari ishlaydi.
- **Bot — `GET /api/telegram/webhook/health`** (`bot/src/index.ts`): hosting panelida (cPanel sub-URI) tashqaridan
  tekshirish va keep-alive uchun oddiy `{ ok: true }` (botlar haqida hech narsa oshkor qilmaydi).
- **Serverda cron (har 5 daqiqa):** `/api/health` va `/api/telegram/webhook/health` — Passenger sayt va botni
  uxlatib qo‘ymasin (saytdan Telegramga xabarlar kechikmasin).


## 2026-12-02 (tun, 2) — botlar webhook’da ishga tushdi; bitta token ikki botda — tuzatildi

- **Botlar jonli** (webhook, `28-globalmaktab.uz/api/telegram/webhook/<rol>`): @Maktab_28_admin_uz_bot,
  @Maktab_28_bot, @Maktab_28_maktab_Oquvchilar_bot, @Maktab28Otaona_bot va @super_adminuz_bot (platforma egasi).
  Telegram `getWebhookInfo`: navbatda 0 ta xabar, xato yo‘q. Maxfiy belgisiz POST — 401.
- **Xato tuzatildi — `bot/src/registry.ts`:** `TELEGRAM_BOT_TOKEN` (yordam/akkaunt boti) `TELEGRAM_ADMIN_BOT_TOKEN` bilan
  bir xil bo‘lsa, bitta bot ikki jarayonda ishga tushardi — webhook’ni oxirgi bo‘lib o‘rnatgani hamma xabarni olardi
  (har qayta ishga tushishda boshqasi). Endi platforma egasining tokeni maktab botlaridan chiqarib tashlanadi va
  ogohlantirish yoziladi (rol tokeni uchun ham). `platform-bot.ts`: «akkaunt boti» nomi platforma botining o‘zini
  ko‘rsatsa, u tozalanadi — sayt «Akkaunt boti hozircha ishga tushmagan» deydi, noto‘g‘ri botga yubormaydi.
  Test qo‘shildi (`bots.test.ts`); bot testlari: 68/68 o‘tdi, typecheck va biome toza.
- Hali kerak: @user28_cod_bot tokeni `.env` dagi `TELEGRAM_BOT_TOKEN` qatoriga (Telegram akkauntini bog‘lash shu bot orqali).


## 2026-12-02 (tun) — Telegram botlar uchun cPanel ilovasi, maxfiy kalit yo‘li tuzatildi

- **Bot — ikkinchi Node.js ilova** (cPanel): ildiz `~/28-maktab/botapp` (faqat `app.js` — loyihadagi
  `bot/dist/index.js` ni ishga tushiradi), URL `28-globalmaktab.uz/api/telegram/webhook`, rejim Production.
  Sinaldi: Passenger yo‘lni to‘liq beradi (`POST /api/telegram/webhook/admin` botga yetadi), sayt buzilmadi.
  `.env`: `TELEGRAM_MODE=webhook`; tokenlar kiritilgach webhook’lar o‘zi ro‘yxatdan o‘tadi.
- **Xato tuzatildi — `packages/core/src/lib/secret-box.ts`:** kalit fayli (`<UPLOAD_DIR>/.keys/secret-box.key`) joriy
  papkaga nisbatan qidirilardi (`resolve(env.UPLOAD_DIR)`), loyiha ildiziga emas. Sayt va bot har xil papkadan
  ishlaganda har xil kalit yaratilib, bot paneldagi AI kalitlarini ocha olmasdi («SECRETS_KEY boshqa»). Endi
  `resolve(PROJECT_ROOT, env.UPLOAD_DIR)` — `lib/storage.ts` dagi `UPLOAD_ROOT` bilan bir xil. Serverda sinaldi: bot
  Gemini kalitini ochdi.
- Serverda ffmpeg yo‘q — jonli dars yozuvlarini qayta ishlash bu hostingda ishlamaydi (efirning o‘zi ishlaydi).


## 2026-12-02 (kech) — xavfsizlik tekshiruvi, HTTPS majburlash, bot Passenger’ga moslandi

- **Xavfsizlik tekshiruvi (nozararli, jonli saytga)** — 38 tekshiruv o‘tdi. Auth (401), CSRF (403), SQL-injection
  (toza rad, xato oshkor emas), path traversal (bloklangan), stack-trace yo‘q, rate-limit (9-urinishda 429),
  xavfsizlik sarlavhalari (HSTS, CSP, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, frame-ancestors).
  `/.env`, `/.git`, `/server/.env` — 403; `/data/uploads/`, `/data/backups/` web’dan o‘qib bo‘lmaydi (SPA index.html
  qaytadi, haqiqiy fayl 404) — zaxiralar oshkor emas.
- **HTTPS majburlash** (`server/src/app.ts`): production’da plain-HTTP so‘rov 301 bilan https’ga yo‘naltiriladi
  (`X-Forwarded-Proto`, `TRUST_PROXY=1` bilan ishonchli). HSTS bilan birga.
- **`TRUST_PROXY=1`** (.env) — Passenger bitta proksi; endi rate-limit haqiqiy mijoz IP (X-Forwarded-For) bo‘yicha,
  hamma 127.0.0.1 deb hisoblanmaydi.
- **Bot Passenger’ga moslandi** (`bot/src/config.ts`): `BOT_PORT` endi `process.env.PORT` ga tushadi (cPanel «Setup
  Node.js App» tayinlagan port) — bot ikkinchi Node.js ilova sifatida Passenger ostida tirik turadi. cPanel uchun
  **webhook rejimi** tavsiya etiladi (`TELEGRAM_MODE=webhook`): Telegram yangiliklarni o‘zi yuboradi, 24/7 polling shart emas.


## 2026-12-02 — Eskiz cPanel’ga joylandi (28-globalmaktab.uz), xarita tuzatildi

- **Xarita «Access blocked» (403) — tuzatildi.** helmet standart `Referrer-Policy: no-referrer` yuborardi, OpenStreetMap
  tile serverlari esa Referer’siz so‘rovni rad etadi. `server/src/app.ts`: `referrerPolicy: strict-origin-when-cross-origin`
  (boshqa saytlarga faqat sayt manzili ketadi, sahifa yo‘li emas). Serverda tekshirildi: sarlavha yangilandi, xarita ochildi.
- **Haqiqiy cPanel (CloudLinux) topilmalari (KI-64):** `~/nodevenv/.../bin/npm` — CloudLinux wrapper, terminalda ham paketlarni
  virtual muhitga o‘rnatadi (20 paket, workspace’lar yo‘q). Ishlagan yo‘l: haqiqiy npm —
  `PATH=/opt/alt/alt-nodejs22/root/usr/bin:$PATH npm ci && npm run build:site` (283 paket, build o‘tdi). Startup
  `server/dist/index.js` Passenger’da ishga tushdi (Node 22.23.5). Baza paroli `.env` da `PGPASSWORD` bilan
  (`DATABASE_URL` parolsiz) — maxsus belgilar URL’ni buzmaydi. Server PostgreSQL vositalari 13-versiya: migratsiyalar o‘tdi.
- Domen DNS: `ns1/ns2.eskiz.uz` va `dns1/dns2.eskiz.uz` → `45.138.159.4`; SSL — cPanel AutoSSL (Let’s Encrypt).


## 2026-12-01 (tun) — cPanel uchun build: kutubxona versiyalari, Node 22.12, kam xotira

Egasining so‘rovi: «`28-maktab` loyihasini to‘liq tekshir va cPanel hostingda build bo‘lishiga tayyorla» — uchta build xatosi
(`pdf.ts`: `isEvalSupported`, `PDFDocumentProxy.destroy()`; `backup.ts`: `ReadEntry.resume()`), «xatoni yashirma».

- **Sabab:** loyiha kodi lock fayldagi versiyalar bilan to‘g‘ri edi (`npm ci` → build o‘tardi); xatolar lock faylsiz yoki
  `@latest` o‘rnatishda chiqadi. `unpdf` ≥ 1.8 ichida PDF.js 6: `eval`/`new Function` yo‘li va `isEvalSupported` opsiyasi
  butunlay olib tashlangan, `PDFDocumentProxy.destroy()` ham yo‘q — runtime’da ham (`finally` dagi `TypeError` har PDF
  javobini 500 ga aylantirardi). tar 8.0 (2026-11-28) — boshqa API: `ReadEntry` endi oqim emas, `tar.c/x/t({ file })` `fs`
  opsiyasini talab qiladi. `@m28/core` da `unpdf ^1.4.0` (lock’da ichki 1.4.0 = PDF.js 5.4, `eval` bor) va server’da
  `^1.8.1` — ikki nusxa edi.
- **`packages/core/src/import/test-file/pdf.ts`:** `isEvalSupported` olib tashlandi (PDF.js 6 da `eval` yo‘li yo‘q),
  hujjat `doc.loadingTask.destroy()` bilan yopiladi (PDF.js ning hamma versiyasida bor). Node 20 uchun
  `Promise.withResolvers` polifili olib tashlandi — PDF.js 6 Node 20 da baribir `Iterator is not defined` bilan to‘xtaydi.
- **`packages/core/package.json`:** `unpdf ^1.8.1` — `eval` li eski PDF.js endi o‘rnatilmaydi; lock’da bitta nusxa (1.9.1,
  PDF.js 6.4.299), ichki 1.4.0 olib tashlandi. Boshqa paketlar o‘zgarmadi.
- **`backup.ts` o‘zgarmadi:** `entry.resume()` tar 7 uchun to‘g‘ri (loyiha — `tar ^7.5.22`). Uni olib tashlash tar 8 da
  build’ni o‘tkazardi, lekin zaxira nusxa runtime’da yiqilardi (`the file option needs the fs option`) — bu xatoni yashirish
  bo‘lardi. Yechim — lock fayl bo‘yicha o‘rnatish (`npm ci`, tar 7.5.22).
- **Node.js ≥ 22.12:** `package.json` `engines`, `scripts/dev.mjs`, `scripts/launcher.sh`, `scripts/doctor.ts`, `sayt.sh`,
  `sayt-bot.sh`, `hammasi.sh`, README’lar (avval 20.12). Sabab: PDF.js 6, Vite 8, `cookie@2`, `content-disposition@3`.
- **Kam xotira:** `@m28/core`, `server`, `bot` build’i — `tsc -p tsconfig.build.json --singleThreaded` (TypeScript 7):
  chiqish fayllari bayt-bayt bir xil, xotira 30–50 % kam (core 1024 → 695 MB). 1 GB chegarada oldin OOM (137) edi, endi
  768 MB da o‘tadi; 512 MB — `GOMEMLIMIT=300MiB` bilan.
- **`docs/CPANEL.md` (yangi):** talablar, terminaldan `npm ci` + `npm run build:site`, «Run NPM Install» workspace’larni
  o‘rnatmasligi, `node_modules` symlink, xatolar jadvali. KI-63, KI-64.

## 2026-12-01 (kech) — ilovada klaviatura yozish maydonini yopmaydi (Android)

Egasining xabari (telefon skrinshotlari bilan): chatda «Xabar yozing…» maydoniga bosilganda klaviatura ochiladi va yozish
maydoni ko‘rinmay qoladi — «to‘g‘rilash kerak; hamma xato va kamchiliklarni to‘g‘rila».

- **Sabab:** Expo SDK 54 dan Android ilova ekran chetigacha (edge-to-edge) chiziladi — tizim klaviatura ochilganda oynani
  qisqartirmaydi. Chat va Ziyo ekranlari Android’da `KeyboardAvoidingView` ni `height` rejimida, sarlavha balandligini
  hisobga olmay ishlatardi: ko‘tarilish sarlavha balandligicha (~100 dp) kam bo‘lib, yozish maydoni klaviatura ostida
  qolardi. Shakllar (`Screen keyboard`) va kirish ekranida Android uchun umuman joy ochilmasdi.
- **Tuzatish:** `components/KeyboardRoom.tsx` — ikkala platformada `padding` rejimi va ekran sarlavhasi balandligi
  (o‘zi topiladi); oyna o‘zi qisqarsa ham ikki marta ko‘tarilmaydi. Qo‘llandi: chat suhbati, Ziyo (tab va alohida
  ekran), barcha standart ekranlar (`Screen` — endi doim: shakldagi pastki maydon va «Yuborish» paneli klaviatura
  ustida), kirish ekrani, pastdan chiqadigan oynalar (server manzili). Klaviatura ochilganda yozish maydoni ostidagi
  tizim panel bo‘shlig‘i olib tashlanadi; chat va Ziyo eng oxirgi xabarni ko‘rsatib turadi.

## 2026-12-01 (kechqurun) — sinf rahbarini o‘qituvchi kartasidan biriktirish, «Hozir onlayn»

Egasining so‘rovi (handoff PDF bilan): «admin panelda sinf rahbarini sinflariga biriktirsa bo‘ladigan qilish kerak —
bitta o‘qituvchining ustiga bossa, keyin sinfga bog‘lab qo‘ysa, sinf rahbari bo‘ladi; saytga va ilovasiga (APK); saytdan
nechta odam foydalanayotganini ko‘rsatib turishi kerak va har doim kirib turishi kerak».

- **Sinf rahbari — o‘qituvchi kartasidan (sayt):** «Foydalanuvchilar»da o‘qituvchi ismi (yoki «Sinf rahbari» tugmasi)
  «Sinf rahbari» oynasini ochadi: rahbarlik qilayotgan sinflari (o‘quvchilar soni bilan) va «Ozod qilish»; «Sinfga
  biriktirish» ro‘yxatida har sinf yonida hozirgi sinf rahbari yoki «sinf rahbari yo‘q». Band sinf tanlansa oyna kim
  ekanini aytadi va tugma «Almashtirish» bo‘ladi — jimgina tortib olinmaydi. Ro‘yxatda o‘qituvchi yonida «7-A · sinf
  rahbari». «Sinflar» sahifasida rahbarsiz sinf kartasida «tayinlanmagan — tayinlash», formada boshqa sinflarini boshqarayotgan
  o‘qituvchilar belgilanadi, joriy (faolsizlantirilgan) rahbar ham ko‘rinadi.
- **Ilova (APK):** «Hisoblar» → o‘qituvchi → «Sinf rahbari qilish» → sinfni bosish (bo‘sh sinf — darhol; band sinf —
  «Sinf rahbari almashtirilsinmi?»); rahbarlik qilayotgan sinflari va «Ozod qilish»; ro‘yxatda «9-B sinf rahbari».
- **Server (`services/homeroom.ts`):** `GET|POST /api/admin/teachers/:id/homeroom`, `DELETE …/homeroom/:classId` — faqat
  ADMIN; faqat shu maktabning **faol** o‘qituvchisi; sinf qatori qulflanadi (ikki administrator bir vaqtda tanlasa ham
  bittasi); band sinf `replace` siz — `409 homeroom_taken` (kim ekanini aytadi); takroriy tanlash hech narsani o‘zgartirmaydi
  va qayta xabar yubormaydi. Yangi va avvalgi sinf rahbariga xabar (sayt, ilova, Telegram): «Siz 7-A sinfining sinf
  rahbarisiz …», «7-A sinfi rahbarligi o‘zgardi»; audit `class.homeroom` (kim, avval kim edi). «Sinflar» formasi
  (`PATCH /api/admin/classes/:id`) ham shu qoidada: xabar, audit, faqat yangi tanlangan o‘qituvchi faol bo‘lishi shart
  (xonani saqlash joriy rahbarni tekshirmaydi). `GET /api/admin/users` — o‘qituvchiga `homeroomClasses`. Sinf rahbari
  bo‘lishi bilan sinf hisoboti, ota-onalar majlisi va «Hududdan chiqishlar» darhol ochiladi (sahifalar o‘zi yangilanadi).
- **«Hozir onlayn»:** sayt yoki ilovani hozir ochib turgan, kirgan odamlar soni — jonli oqimlardan (`/api/events`, bir
  kishi bir nechta oynada — bitta, ilova orqa fonda — sanalmaydi). Har sahifaning yuqori panelida «● 12 onlayn» (hamma
  rollar, o‘z maktabi; telefonda faqat son), ma’muriyat panelida va oynasida rollar hamda «Saytda / Ilovada» bo‘yicha,
  platforma egasida maktablar bo‘yicha, bosh sahifa va ochiq sahifalar pastida «Hozir onlayn: N». Son o‘zgarganda ochiq
  sahifalarga `presence` hodisasi (2 soniyada ko‘pi bilan bir marta, o‘zgarmagan auditoriyaga yuborilmaydi) — so‘rovsiz
  yangilanadi; zaxira — har daqiqada. Ilovada bosh ekran panelida va ma’muriyat/egasi kartasida. `GET /api/presence`,
  `GET /api/public/online` (bitta son, `no-store`, daqiqasiga 120 tagacha). Cheklovlar — KI-61.
- Testlar: `server/src/test/homeroom-presence.test.ts` (4), `route-security` (yangi ochiq yo‘l), `e2e:modules` va
  `e2e:mobile` ga yangi qadamlar. i18n katalogi: `source.json` +65 / −3.

## 2026-12-01 — joylashuvni faqat ota-ona to‘xtatadi, sinf rahbari HA / YO‘Q, telefonning haqiqiy batareyasi

Egasining so‘rovi (Ultimate PDF bilan): «o‘quvchi jonli lokatsiyani o‘zi to‘xtatolmasin, faqat unga bog‘langan ota-ona
to‘xtatsin; maktab hududidan chiqsa sinf rahbariga «dars tugadimi» deb HA / YO‘Q tugmalari bilan xabar borsin — YO‘Q
bosilsa ota-onaga ogohlantirish, HA bosilsa «uyga qaytayapti»; telefon zaryadi necha foizligi ko‘rinsin, yolg‘on ma’lumot
bo‘lmasin; APK’ni tashlab ber; yangi chatda esga tushadigan PDF yoz».

- **Faqat ota-ona to‘xtatadi (rozilik 2026-12):** rozilik qabul qilinishi bilan ulashish o‘zi yoqiladi (doimiy sessiya,
  qaysi qurilmada qabul qilingan bo‘lsa — o‘sha). O‘quvchida «To‘xtatish», muddat tanlash, rozilikni bekor qilish yo‘q
  (sayt, ilova, Telegram) — server ham rad etadi (`403 parent_controls`). Ota-ona: «Ulashishni to‘xtatish» (pauza: nuqta,
  batareya va Telegram nuqtalari ham to‘xtaydi; o‘quvchiga xabar) va «Qayta yoqish»; «Kuzatishni butunlay bekor qilish» —
  alohida. O‘quvchi ulashish yoqilganini va kim to‘xtatganini doim ko‘radi. Ilova sayt boshlagan sessiyani o‘ziga oladi,
  tugagan sessiyani qayta yoqadi (pauza qilinganini — hech qachon), «Har doim» ruxsati bor bo‘lsa fon yuborishni o‘zi
  yoqadi; telefon bildirishnomasida «Uni faqat ota-onangiz to‘xtatadi». 2026-12 dan oldingi roziliklar o‘z va’dasida qoladi
  (o‘quvchi to‘xtata oladi; ota-ona ularni o‘zi yoqa olmaydi — faqat o‘z pauzasini qaytaradi).
- **Ishonchli chiqish (PDF §19):** aniqlik 150 m dan yomon, panjara chetidagi 25 m va 50 m/s dan tez «sakrash» hech narsani
  hal qilmaydi; birinchi aniq tashqi nuqta — `uncertain` (hech kimga xabar yo‘q), ketma-ket ikkinchisi — ishonchli chiqish.
- **Sinf rahbari HA / YO‘Q (PDF §20):** o‘quvchi ismi, sinfi, chiqish vaqti, aniqlik, oxirgi yangilanish va faqat chiqish
  nuqtasining xaritasi (joriy joylashuv emas) — saytda yangi «Hududdan chiqishlar» sahifasi, ilovada shu ekran, Telegram’da
  tugmalar bilan xabar. HA → ota-onaga: «Farzandingiz [ism] maktab hududidan [vaqt] da ruxsat bilan chiqdi. Sinf rahbari
  uning uyga qaytayotganini tasdiqladi. Oxirgi joylashuv yangilanishi: [vaqt].» YO‘Q → «… chiqib ketgani aniqlandi. Sinf
  rahbari bu holatni ruxsatsiz chiqish ehtimoli sifatida tekshirmoqda. Iltimos, maktab bilan bog‘laning.» Qaror bazaga va
  audit jurnaliga yoziladi (`zone.exit_approved` / `zone.exit_denied`); GPS hodisasining o‘zi audit qilinmaydi va o‘quvchini
  «qochdi» deb belgilamaydi. Sinf rahbari yo‘q bo‘lsa — ota-onaga darhol oddiy fakt; 20 daqiqa javob bo‘lmasa — bir marta.
  Ota-onaning oldingi «Ruxsat beraman / bermayman» tugmalari olib tashlandi.
- **Haqiqiy batareya (PDF §21):** telefonning o‘z qiymati (`expo-battery` — Android BatteryManager; saytda brauzerning
  Battery API, batareyasiz qurilmaning «100%» i yuborilmaydi) har nuqta bilan, fon vazifasida ham. Ota-onada: «Zaryad: 76%
  (quvvatlanmoqda)», eski bo‘lsa «Oxirgi ma’lum qiymat — 76% (vaqt)», yo‘q bo‘lsa «Batareya holati mavjud emas» — faqat
  joylashuvni ko‘ra oladigan ota-onaga. Faqat oxirgi qiymat saqlanadi.
- **Telefon jim qolsa:** doimiy sessiyadan 30 daqiqa nuqta kelmasa ota-onaga bir marta «Joylashuv kelmayapti» (oxirgi joy
  va zaryad vaqti bilan); telefon yana yuborsa qayta qurollanadi.
- **Administrator:** «Maktab hududi» kartasida o‘zgarishlar tarixi (kim, qachon, radius, vaqt — audit jurnalidan);
  `GET /api/admin/settings/zone/history`.
- **APK:** `ilova-build.yml` ga «draft_release» tanlovi — fayllar yopiq qoralama reliz «ilova-qoralama»ga ham yuklanadi.
- Migratsiya `0040_parent_controls_teacher_alert` (faqat qo‘shuvchi: `device_battery_snapshots` RLS bilan, pauza va jim
  ogohlantirish ustunlari, chiqish nuqtasi/sinf/sinf rahbari ustunlari, holatlar ro‘yxati faqat kengaydi).
- API: `POST /api/parent/children/:id/location/pause|resume`, `GET /api/teacher/zone-exits`,
  `POST /api/teacher/zone-exits/:id`; `battery` — `POST /api/me/location` va `/api/location/push` da; rozilik qabul qilishda
  `{ source }`. Olib tashlandi: `POST /api/parent/children/:id/location/exits/:exitId`.
- Testlar: `school-zone.test.ts` qayta yozildi (8), `location.test.ts` (+1), `live.test.ts` (eski rozilik bilan),
  `bots.test.ts` (2 qayta yozildi), e2e `premium`, `live`, `mobile-web` yangi oqimga.

## 2026-11-26 (kunduzi) — jonli efir bitta tugmada, Ziyo’ga bepul kalit, maktab hududi va ota-ona ruxsati

Egasining so‘rovi: «APK’ni tayyorla; jonli efirni telefonda old kamerada, noutbuk va kompyuterda kamerasi orqali juda oson
qilsin; sun’iy intellekt uchun bepul API kalitini qo‘yish mumkin bo‘lsin; joylashuvga ilovada ham, saytda ham ruxsat
so‘rasin; maktab radiusi bo‘lsin, undan tashqariga chiqsa ota-onadan ruxsat so‘rasin, ruxsat berilgandan keyin o‘chmasin».

- **«Hozir jonli efir»** (sayt va ilova): sinfni tanlab bitta bosish — dars serverning soati bo‘yicha shu daqiqada yaratiladi
  va darhol efirga chiqadi, xona kamera va mikrofon bilan ochiladi (telefonda old kamera, noutbuk/kompyuterda veb-kamera).
  Sinfga bitta xabar («Jonli dars boshlandi»); takror bosish yangi dars yaratmaydi — o‘sha efirga qaytaradi. Faqat sinf
  o‘qituvchisi; jonli video sozlanmagan bo‘lsa hech narsa saqlanmaydi. `POST /api/lessons/live-now`.
- **Ilovada Wi-Fi’dagi serverda ham kamera:** xona telefonning o‘zidagi `http://localhost:<port>` orqali ochiladi (ilova
  ichidagi `m28-local-proxy` moduli faqat 127.0.0.1 da tinglaydi va baytlarni o‘zgartirmay kompyuterga uzatadi) — brauzer
  qoidasi bo‘yicha bu xavfsiz sahifa, shuning uchun old kamera va mikrofon ishlaydi (KI-45 qisman yopildi; telefonda sinalmagan).
- **«Ziyo’ni bepul ulash — 3 qadam»** (AI sozlamalari): Groq yoki Gemini sahifasi → kalit yaratish → shu yerga qo‘yib «Ulash va
  tekshirish». Server bitta kichik savol bilan haqiqiy javobni tekshiradi; provayder rad etgan kalit saqlanmaydi; o‘chirib
  qo‘yilgan bepul xizmat yoqiladi; pullik xizmat — faqat administratorning alohida roziligi bilan. AI ulanmagan bo‘lsa Ziyo
  sahifasi va bot shu yo‘lni ko‘rsatadi.
- **Maktab hududi:** administrator «Maktab va sozlamalar»da xaritada markazni bosadi (yoki «Joyimni aniqlash», yoki
  koordinatani qo‘yadi), radius (50–5000 m), vaqt va hafta kunlarini belgilaydi. Joylashuvni ulashayotgan o‘quvchi shu vaqtda
  hududdan aniq chiqsa (GPS tebranishi va noaniq nuqta hisobga olinmaydi), uning joylashuvini ko‘radigan ota-onaga «Maktab
  hududidan chiqdi — ruxsat berasizmi?» boradi: saytda va ilovada «Ruxsat beraman» / «Ruxsat bermayman», Telegram’da shu
  tugmalar. Javob o‘quvchiga darhol ko‘rinadi, qaytganda ota-onaga xabar. O‘qituvchi, direktor va audit jurnaliga hech narsa
  bormaydi; chiqishlar 7 kundan keyin o‘chiriladi. Migratsiya `0039_school_zone` (faqat qo‘shuvchi, row level security bilan).
- **«O‘zim to‘xtatmagunimcha»:** ulashish muddatsiz — telefon yuborib turganda tugamaydi; ilova qayta ochilganda (telefon
  qayta yonganda ham) fon yuborish o‘zi qayta yoqiladi; to‘xtatilsa ota-onaga xabar. Rozilik berilgach ilova va sayt
  joylashuv ruxsatini darhol so‘raydi.
- Testlar: `live.test.ts` (+1), `school-zone.test.ts` (5), `bots.test.ts` (+1), `e2e:premium` (+20 tekshiruv), `e2e:ai` (+1 qadam).

## 2026-11-26 (ertalab) — penetratsion sinov: topilgan zaifliklar yopildi

Egasining so‘rovi: «kiber hujum qil, zaifligini top va yop». O‘z nusxamizga hujum (kod ko‘rigi + haqiqiy so‘rovlar), har
topilma avval hujum testi bilan tasdiqlandi, keyin yopildi. To‘liq jadval — `AUDIT.md`, 12-bo‘lim.

- **P-1 (yuqori):** cheklovlar endi faqat server tekshirgan sessiya bo‘yicha (aks holda IP) — tasodifiy `Bearer` token
  bilan anonim cheklovlarni (kirish, ariza, xato xabari, sertifikat, 2FA) chetlab o‘tib bo‘lmaydi.
- **P-2:** `TRUST_PROXY` (standart 0): proksisiz serverda mijozning `X-Forwarded-For` sarlavhasiga ishonilmaydi;
  Docker (Caddy) — `TRUST_PROXY: 1`. KI-01 yopildi.
- **P-3:** kirmagan foydalanuvchining xato xabarlari egaga ogohlantirish yubormaydi va bazani to‘ldirmaydi; egaga xato
  ogohlantirishlari soatiga 10 ta + bitta umumiy.
- **P-4:** import hisobotlari va kirish ma’lumotlari CSV’sida formula ishga tushmaydi (CSV injection).
- **P-5, P-6:** kirish qulfi soxta urinishlar oqimi bilan ochilmaydi; loginni bilgan odam egani o‘z brauzeridan qulflab
  qo‘ya olmaydi (imzolangan «bu brauzer avval kirgan» cookie, parol baribir kerak).
- **P-7, P-8:** APK yuklashda ZIP bomba ochilmaydi; hammaga ma’lum sinov kaliti bilan imzolangan APK ma’muriyatga
  ogohlantiriladi (to‘liq yechim — o‘z imzo kaliti, KI-54).
- Testlar: `pentest.test.ts` (7), `throttle.test.ts` (3), `app-release.test.ts` (+2), `security-e2e` (+3).
- To‘liq e2e oldingi bosqichdagi xatoni ham topdi: `create-admin` endi login bilan tekshiradi, `e2e/bots-e2e.ts` dagi TEST-ONLY
  administrator paroli esa «login + raqam» edi — e2e:bots boshlanmasdan to‘xtardi. Sinov paroli almashtirildi.
- `e2e/load.mjs` va server test mijozi endi ikki cookie’ni ham saqlaydi (sessiya + «bu brauzer avval kirgan»).

## 2026-11-26 (tun) — parol almashtirish: «Parolda login bo‘lmasin» xatosi tuzatildi

Sabab: egasi vaqtinchalik parolni almashtirayotganda to‘g‘ri ma’lumot kiritsa ham «Parolda login (yoki uning qismi)
bo‘lmasin» chiqayotganini aytdi. Qoida loginning istalgan 4+ harfli qismi parol ichida bo‘lsa rad etardi («Jahongir-Quyosh-77»
ham), sayt va ilova esa bu qoidani bilmasdi — xato faqat saqlashdan keyin, tushunarsiz holda chiqardi.

- Qoida aniqlashtirildi: faqat **logindan yasalgan** parol rad etiladi — login (yoki uning qismi) + raqam/belgi, qisqa
  qo‘shimcha yoki oson so‘z («Jahongir2026», «Rustamov.Jahongir1», «JahongirMaktab28»). Login yonida o‘z so‘zi bo‘lsa
  («Jahongir-Quyosh-77») — qabul qilinadi. Raqamli login («jahongir2») harflari va 3 harfli login ham hisobga olinadi.
- Qoida bitta faylda (`packages/core/src/shared/password-rules.ts`) — server, sayt va mobil ilova aynan bir qoidani
  ishlatadi: «Yangi parol» maydoni yozish paytida nima noto‘g‘riligini aytadi («Parol loginingizga («jahongir») juda
  o‘xshash …»), xato bo‘lsa «Saqlash» bosilmaydi. Majburiy almashtirish sahifasida login ko‘rsatiladi.
- Server avval joriy parolni tekshiradi: noto‘g‘ri yozilgan bo‘lsa «Vaqtinchalik parol noto‘g‘ri — tizimga kirishda yozgan
  parolingizni kiriting» (yangi parol haqidagi xato bilan aralashmaydi).
- «Profil»dagi forma endi «Joriy parol» deydi («vaqtinchalik» faqat majburiy sahifada); o‘rnatish sahifasi va
  `create-admin` ham login bilan tekshiradi; yangi matnlar uchun inglizcha, ruscha, arabcha tarjimalar.
- CI («Jonli efir», Windows): Chocolatey ffmpeg’ni bera olmasa (2026-11-25 dagi feed nosozligi), BtbN/FFmpeg-Builds’ning
  GitHub’dagi statik build’i yuklanadi.

## 2026-11-25 (tun) — «Sayt yaratuvchisi»

- Har bir ochiq sahifa pastida «Sayt yaratuvchisi: …» va ixtiyoriy Telegram, Instagram, telefon, sayt — platforma egasi
  «Platforma holati» sahifasida kiritadi. Migratsiya `0038_site_credit`.
- Standart qiymat (egasi so‘raganidek): Jahongir Rustamov, Telegram @Jahongir_master_developer, +998 33 450 86 81.
- «Xato yoki kamchilik topsangiz — yozing»: sayt pastida, kirgandan keyingi menyuda, xato sahifasida, mobil ilovaning
  «Yana» bo‘limida va botlarning /help javobida — dasturchining Telegram’i ochiladi (sahifa va vaqt birinchi xabarda).

## 2026-11-25 (tun) — Android ilova: serverni o‘zi topadi va o‘zini yangilaydi

- Ilova Wi-Fi’dagi maktab kompyuterini o‘zi topadi (manzil yozish shart emas), manzil o‘zgarsa qayta topadi.
- O‘z-o‘zini yangilash: APK «Maktab va sozlamalar»da serverga qo‘yiladi, telefonlar ochilganda «Yangilash»ni taklif
  qiladi (yuklash, tekshirish, Android o‘rnatish oynasi). `GET /api/public/app/android(.apk)`, `/api/admin/app/android`.
- CI: ilovaning standart ichki manzili bo‘sh (server bo‘lmaguncha); `docs/ILOVA.md`.

## 2026-11-25 (kechqurun) — xavfsizlik (2FA), haqiqiy jonli efir vositalari, AI 1 oylik sinov va bepul provayderlar

Sabab: foydalanuvchi «saytni 0 dan tekshir, xatolarni tuzat, hakerlardan qattiq himoya» va «HAQIQIY JONLI EFIR, AI 1 OYLIK
SINOV VA BEPUL API INTEGRATSIYASI» hujjatini berdi.

- **Xavfsizlik**: ikki bosqichli himoya (TOTP, zaxira kodlar), bazadagi sirlar AES-256-GCM bilan (`SECRETS_KEY`), parol
  qoidasi (ko‘p ishlatiladigan parollar va login qismlari), `e2e:security` (XSS, SQLi, IDOR, CSRF, traversal…).
- **Jonli efir**: «Qurilmalar» (kamera, mikrofon, karnay; ko‘rinish va ovoz chizig‘i, efirda almashtirish), efir
  davomiyligi, tik/yotiq rasm, ko‘zgu faqat o‘z old kamerasida, «Ulanishni tekshirish» (LiveKit’ning haqiqiy sinovi
  alohida tasodifiy xonada: signal, WebRTC, TURN, UDP/TCP, tiklanish, mikrofon, kamera), «Dars hali boshlanmadi»,
  `docs/LIVE.md` — «efir nega ishlamayapti» jadvali va haqiqiy qurilmalar ro‘yxati.
- **AI**: kalitlar `.env` yoki panel orqali (shifrlangan, darhol tekshiriladi, faqat «…ab12» ko‘rinadi); pullik provayder
  faqat ma’muriyat tasdig‘i bilan; limit tugasa — keyingi provayder va ma’muriyatga kuniga bir xabar; maktab qoidalari
  (yoqish/o‘chirish, rollar, kunlik limitlar), 1 oylik sinov (ixtiyoriy qatnashchilar), hisobot (jurnaldan: so‘rovlar,
  xatolar, o‘rtacha vaqt, tokenlar, limit xatolari, 👍/👎, taxminiy xarajat — kiritilgan narxlar bo‘yicha), qaror A/B
  faqat sinovdan keyin va tasdiq bilan, o‘quvchiga AI ruxsati (B) — avtomatik to‘lov yo‘q. Migratsiya `0037_ai_policy`
  (faqat yangi jadvallar). `docs/AI.md`.
- Tuzatildi: `SECRETS_KEY` sozlamalar sxemasida va `.env.example` da; `multi-school` testi yangi parol qoidasiga moslandi.

## 2026-11-25 — chat; jonli efirda kamera va yozuvga rozilik; yozuvlarni boshqarish; dunyo tillari; ilovada xarita

Sabab: foydalanuvchi yangi talablar PDF’ini berdi («jonli efir telefon old kamerasi yoki kompyuter kamerasi bilan, yozib
olish rozilik bilan, yozuvlarni boshqarish, butun dunyo tillari, mobil ilovada jonli joylashuv») va «chat tizimi qolib ketgan —
uni ham qil, saytni to‘liq tekshir, xatolarni tuzat» dedi.

### Qo‘shildi
- **Chat** (`e2b2e1d`): ota-ona ↔ farzandining o‘qituvchisi, xodimlar o‘zaro, ma’muriyat ↔ hamma; o‘quvchi va platforma
  egasida yo‘q. Kim kimga yoza olishi serverda har so‘rovda tekshiriladi. Sayt «Chat» (ro‘yxat + suhbat, real vaqt, o‘qildi
  belgilari), ilova «Ko‘proq» → «Chat», botlarda «💬 Chat» va ogohlantirish ostida «✍️ Javob yozish»; 15 daqiqada o‘chirish,
  shikoyat (ma’muriyat faqat shu xabarni ko‘radi), 20 xabar/daqiqa. Migratsiya `0033_chat` (RLS bilan).
- **Jonli efir kamerasi** (`5b7dc50`): telefonda old kamera standart, kamerani almashtirish; ruxsat rad etilsa, kamera yoki
  mikrofon yo‘q/band bo‘lsa — aniq xabar va muqobil; boshlovchida qatnashchilarning mikrofon/kamera holati.
- **Yozuvga rozilik**: «Yozib olish» doim tasdiq oynasi bilan, qatnashchilarga 3 soniya oldin ogohlantirish, keyin doimiy
  «YOZIB OLINMOQDA».
- **Yozuvlarni boshqarish**: nomi, «Asosiy material» (auditoriya uchun Premium’siz), darsning bitta sinf/guruhiga cheklash
  (boshqalarga — URL taxmin qilinsa ham 404), hajmi va holati ko‘rinadi. Migratsiya `0034_recording_manage`.
- **Ilovada xarita**: ota-ona farzandining oxirgi joylashuvini xaritada (aniqlik doirasi, oxirgi yangilanish) ko‘radi; o‘quvchi
  kim ko‘rayotganini ko‘radi.
- **Dunyo tillari** (`5e6131a`): 265 tilli BCP 47 katalog (yozuv va mintaqa variantlari alohida, LTR/RTL), matn kalitlari va
  4212 ta manba matn, en/ru/ar tarjima paketlari («avtomatik», to‘liq emas — foizi ko‘rsatiladi), tarjimasiz matn o‘zbekcha
  (lotin) qoladi; ma’muriyat istalgan tilni yoqadi, har kim profilida tanlaydi (sayt, ilova, botlar); arabcha kabi tillarda
  sahifa o‘ngdan chapga; sana, son, valyuta — tilning o‘z qoidasi bilan; platforma egasi uchun «Tarjimalar» (tahrir,
  «Tekshirildi», AI bilan to‘ldirish, JSON eksport). Migratsiya `0035_translations` (til tekshiruvi BCP 47 shakliga kengaydi —
  ma’lumot o‘zgarmaydi).
- `npm run e2e:chat`, `e2e:i18n`; `e2e/stack-suites.mts` (smoke, modules, live, mobile — har biri yangi bir martalik bazada);
  `e2e/crawl.mts` (har rolning har menyu sahifasi, kompyuter va telefon).

### Tuzatildi
- Til almashganda sahifa qayta-qayta yuklanardi: sessiya yuklanguncha ochiq sahifaning (60 soniya keshlangan) tillar ro‘yxati
  hisobga olinardi. Endi u faqat mehmonga qo‘llanadi; bundan tashqari 10 soniyada ko‘pi bilan 3 marta qayta yuklanadi.
- Kirillda yozilgan qidiruv lotin yozuvidagi ma’lumotni topmasdi (KI-50 (2)) — foydalanuvchilar, chat, kutubxona, onlayn
  darslar, Premium va eksport qidiruvlari ikki yozuvda qidiradi.

## 2026-11-24 — «28-Global maktab»; sayt nomi va logotipini ma’muriyat o‘zgartiradi; qo‘llanma video

Sabab: foydalanuvchi «28-Maktab emas, 28-Global maktab bo‘lishi kerak; logotipni o‘zgartirsa bo‘ladigan qil — admin profilida
sayt nomi va logotipi; saytdan foydalanishni bitta videoda hamma uchun tushuntirib ber» dedi.

### O‘zgardi
- Nom hamma joyda **«28-Global maktab»**: sayt (sarlavhalar, sahifa nomi, manifest), ilova (nomi, kirish, ochilish
  animatsiyasi), 6 bot (matnlar va rasmlar — `bot/assets/telegram` qayta yaratildi), PDF hisobotlar. Kirill interfeysida ham
  shu nom yozilganicha qoladi. Identifikatorlar (paket nomi, bundle id, bazalar, fayl nomlari) o‘zgarmadi — ilova yangilanishi
  buzilmaydi.
- SMS tasdiqlash matni o‘zgarmadi: u Eskiz’da tasdiqlangan shablon (yangi nom bilan shablonni Eskiz’da tasdiqlatgach
  `.env`dagi `SMS_CODE_TEXT`ni almashtirish mumkin).

### Qo‘shildi
- **«Maktab va sozlamalar» → «Sayt nomi va logotip»** (ma’muriyat): sayt nomi va o‘z logotipini yuklash
  (`POST/DELETE /api/admin/school/logo`, audit). Logotip saytning hamma sarlavhalarida, kirish sahifasida, brauzer yorlig‘ida,
  ilovada (logo, kirish ekrani, ochilish animatsiyasi — logotip 3D’da burilib chiqadi) ko‘rinadi; «Standart logotipga
  qaytarish» — 3D gerb qaytadi. Faqat haqiqiy PNG/JPEG/WebP (baytlari bo‘yicha), ≤ 1 MB, 64–4096 px, metama’lumot
  o‘chiriladi; brauzer rasmni 512×512 kvadratga to‘liq sig‘diradi. Ochiq: `GET /api/public/logo?v=…`, `/api/public/info` →
  `school.logoUrl`.
- Migratsiya `0032_site_brand` (qo‘shuvchi): `school_settings.logo_key/logo_mime/logo_updated_at`, standart nom
  «28-Global maktab»; nomi hali eski standart («28-MAKTAB») bo‘lgan maktab yangi nomga o‘tadi (ma’muriyat yozgan nomga
  tegilmaydi).
- **Qo‘llanma video** (`28-Global-maktab-qollanma.mp4`, ~4 daqiqa): saytga kirish, ma’muriyat, o‘qituvchi, o‘quvchi,
  ota-ona, telefon ilovasi va botlar — o‘zbekcha izohlar bilan; sinov (namuna) ma’lumotlarida, videoning boshida aytilgan.

### Tuzatildi
- `/api/public/info` platforma egasi kirganda 500 qaytarardi (platforma rejimi) — endi platformaning o‘z maktabi
  ma’lumotini beradi (`inPublicSchool`).

## 2026-11-19 — tillar: ma’muriyat yoqadi, har kim o‘z profilida tanlaydi; Ўзбекча (кирилл) — sayt, ilova, botlar

Sabab: foydalanuvchi «hamma tillar o‘quvchi, o‘qituvchi va ota-ona profilida ishlashi kerak, admin tomonidan yoqilishi
kerak, hamma tillari juda zo‘r ishlashi kerak» dedi.

### Qo‘shildi
- **Ma’muriyat tillarni yoqadi**: «Maktab va sozlamalar» → «Tillar» (`GET/PUT /api/admin/settings/languages`, audit
  «Interfeys tillari o‘zgartirildi»). O‘zbekcha (lotin) doim yoqilgan; tarjimasi tayyor bo‘lmagan til (rus, ingliz) yoqilmaydi —
  server ham rad etadi (`language_not_ready`).
- **Har kim o‘z profilida tanlaydi** (o‘quvchi, o‘qituvchi, ota-ona, ma’muriyat): saytda «Profil» → «Til» va sarlavhadagi til
  tanlagich, ilovada «Ko‘proq» → «Til», botlarda `/til`. Tanlov serverda (`PUT /api/me/language`, `users.language`) — sayt,
  ilova va 6 bot bir xil tilda; maktab tilni o‘chirsa — hamma O‘zbekcha (lotin)da, qayta yoqsa — tanlov qaytadi.
- **Ўзбекча (кирилл)** — butun interfeys: saytning hamma sahifalari (menyu, tugmalar, jadval, xabarlar, sarlavha, placeholder),
  ilovaning hamma ekranlari (matnlar, sarlavhalar, tablar, maydonlar), botlarning hamma xabarlari, tugmalari, bildirishnomalari
  va qalqib chiquvchi javoblari; kirillda bosilgan menyu tugmalari ishlaydi; Ziyo (AI) ham kirillda javob beradi. Imlo —
  `packages/core/src/i18n/cyrillic.ts` qoidalari (е/э, ё/ю/я, ц, ь, ъ, ўзлашган сўзлар). Loginlar, parol va kodlar, fayl
  nomlari, @username, havolalar va o‘zbekcha bo‘lmagan matnlar (inglizcha mashq) yozilganicha qoladi (KI-50).
- Ochiq sahifalarda til tanlagich maktab yoqqan tillarni ko‘rsatadi (`/api/public/info` → `languages`).
- Migratsiya `0031_languages` (faqat qo‘shuvchi): `users.language`, `school_settings.languages` + CHECK cheklovlari.

### O‘zgardi
- Til ro‘yxatida faqat server biladigan tillar qoldi: O‘zbekcha (lotin), Ўзбекча (кирилл), Русский, English (oldingi 14 ta
  «tez orada» belgisi hech qachon ishlamagan edi).

### Tuzatildi (o‘sha kun)
- «Tillar» katakchasi va profildagi til tanlovi bosilganda darhol belgilanadi (server rad etsa — qaytadi); oldin server
  javobini kutib turardi (`e2e:modules` topdi).
- Space Grotesk shriftida kirill harflari yo‘q: kirill sarlavhalar saytda ham, ilovada ham Manrope bilan chiqadi (oldin ilova
  sarlavhasi tizim shriftiga tushardi).
- Platforma egasining «Muvaffaqiyatsiz kirishlar» jadvalidagi loginlar kirillga o‘tmaydi.

### Hali yo‘q
- Rus va ingliz tillari — to‘liq tarjima kerak (yarim tarjima ko‘rsatilmaydi), KI-50.

## 2026-11-19 — 3D logotip, ilovaning 3D kirish animatsiyasi, xavfsizlik tekshiruvi

Sabab: foydalanuvchi «ilovaning logotipi 3D, juda zo‘r bo‘lsin», «telefondagi ilovada logotip 3D bo‘lsin va juda zo‘r
animatsiya bilan kirsin» va «hammasini, xavfsizligini tekshir» dedi.

### Qo‘shildi
- **3D logotip** — bitta Three.js sahnasidan (oltin qalqon, ko‘k emal, «28» medali, ochiq kitob, bitiruvchi qalpoqchasi):
  ilova belgisi (Android adaptive — old qatlam, fon, monoxrom «themed» belgi), splash, sayt belgilari (favicon, PWA,
  maskable, apple-touch, `icon.svg`), Telegram botlarning avatar va xush kelibsiz rasmlari. Qayta yaratish —
  `scripts/brand/README.md`.
- **Ilovaning kirish animatsiyasi** (`mobile/src/components/Intro.tsx`): ilova ochilganda gerb 3D’da bir marta to‘liq
  aylanadi (yon tomoni, oltin orqasi, yana old tomoni — 36 ta haqiqiy 3D render, 10° oralig‘ida, qo‘shni kadrlar yumshoq
  almashadi) va ozgina o‘tib, joyiga qaytadi; orqada ko‘k nur va ikki oltin halqa tarqaladi, so‘ng «28-MAKTAB — Raqamli
  maktab platformasi» yozuvi chiqadi va ekran ilovaga ochiladi. Splash bilan bir xil boshlanadi (o‘sha rang, gerb o‘sha
  joyda va o‘lchamda; splash birinchi kadr chizilgandan keyin yopiladi — sakrash yo‘q). ~2 soniya, faqat ilova ishga
  tushganda, bosilsa o‘tkazib yuboriladi; telefonda «Harakatni kamaytirish» yoqilgan bo‘lsa ko‘rsatilmaydi; hamma harakat
  native driver’da. Sayt versiyasida yo‘q (`Intro.web.tsx`). Kadrlar: `scripts/brand/render-intro.mjs`,
  `compose-intro.py` → `mobile/assets/intro/`.
- Server javoblarida **`Permissions-Policy`**: kamera, mikrofon, joylashuv, ekran ulashish va to‘liq ekran — faqat
  saytning o‘zi uchun (begona sahifa yoki iframe so‘ray olmaydi), to‘lov API — hech kimga.
- Xavfsizlik sarlavhalari testi (`server/src/test/health.test.ts`): CSP (`default-src 'self'`, `frame-ancestors 'none'`,
  skriptlarda `unsafe-inline`/`unsafe-eval` yo‘q), `nosniff`, `referrer-policy: no-referrer`, `x-powered-by` yo‘q,
  `Permissions-Policy`.

### Xavfsizlik
- `npm audit --omit=dev` (saytga, serverga, botlarga kiradigan paketlar): **0** zaiflik. Lockfile’da faqat zaif
  bog‘liqliklar yangilandi: `fast-uri`, `@fastify/send`, `@fastify/static`, `brace-expansion`, `minimatch`, `glob`,
  `path-scurry` (+ `@isaacs/nonrecursive-glob-match`); boshqa paketlarga tegilmadi, `--force` ishlatilmadi.
- Qolgani faqat ishlab chiquvchi kompyuterida: `drizzle-kit` ichidagi eski `esbuild` (moderate, faqat esbuild
  dev-server rejimida; serverga va ZIP’ning ishlaydigan qismiga kirmaydi) — tuzatish `drizzle-kit`ni eski versiyaga
  tushiradi, shuning uchun qoldirildi (KI-49).

## 2026-11-19 — bepul server: Oracle Cloud «Always Free» (Arm) uchun o‘rnatuvchi va qo‘llanma

Sabab: foydalanuvchi «hozir serverga qo‘yish kerak, menga tekin server topib ber» dedi. Muddatsiz bepul variantlardan
butun platformaga (sayt, 6 bot, PostgreSQL, jonli efir) yetadigani — Oracle Cloud Always Free: Ampere A1 (Arm), 2026-yil
iyunidan **2 OCPU / 12 GB** (oldin 4/24 edi). Google Cloud bepul serveri 1 GB, AWS va Azure — vaqtinchalik kredit.

### Qo‘shildi
- `docs/ORACLE.md` — boshidan oxirigacha: ro‘yxatdan o‘tish (karta faqat tekshirish uchun, uni foydalanuvchi o‘zi
  kiritadi), `VM.Standard.A1.Flex` 2 OCPU / 12 GB, Security List portlari (80, 443 tcp/udp, 7881/tcp, 7882/udp, 3478/udp),
  DNS, PowerShell’dan ZIP, zaxira va (ixtiyoriy) AI kalitlarini yuborish, o‘rnatish, ko‘chirish, tekshirish, «bo‘sh server»
  qoidasi va bepul qolish. README va `docs/VPS.md` dan havola.
- `deploy/ornatish.sh`: Oracle Ubuntu’ning o‘z firewall’i (`/etc/iptables/rules.v4`, oxirida `REJECT`) bo‘lsa — kerakli
  portlarni `REJECT` dan oldin ochadi, hozir va saqlangan qoidalarda (faylga faqat shu qatorlar; Docker qoidalari yozilmaydi).
- `server-docker.yml` (qo‘lda): `runner` (masalan `ubuntu-24.04-arm`), `oracle_firewall`, `fresh_docker` (runner’dagi
  Docker va uning qoidalari olib tashlanadi — o‘rnatuvchi Docker’ni o‘zi o‘rnatadi). Har safar: boshqa tarmoq nomlar
  fazosidagi «tashqi kompyuter» serverga ulanadi (sayt, LiveKit signali, 7881/tcp, TURN 3478/udp — STUN javobi) va tinch
  holatdagi xotira/protsessor sarfi yoziladi.

### Tuzatildi
- `e2e:live-media` (sinov): tugatilgan xonaning qayta ulanish xabarlari (LiveKit kutubxonasi, Windows’da ba’zan) endi
  muammo sanalmaydi — faqat o‘sha xona nomi yoki tokeni bilan; boshqa xonada hamon muammo (KI-47).
- WebKit (iPhone) sinovlari: sahifa qayta ochilganda WebKit bekor qilgan o‘z-manzil so‘rovlari («… due to access control
  checks.») endi xato sanalmaydi; boshqa manzil yoki boshqa xabar — hamon xato (KI-48, `e2e/lib/browser.mjs`).

## 2026-11-18 (kechqurun) — jonli efir sayt ichida: kompyuterda o‘z video-serveri, haqiqiy video sinovi

Sabab: foydalanuvchi «Zoom’ga o‘tib ketmasin, faqat mening saytimda ulanib qolsin» dedi. Platformaning o‘z jonli efiri
(LiveKit — darslar va ota-onalar majlisi sayt va ilova ichida) bor edi, lekin video-serveri hech qayerda ishga tushirilmagan
va haqiqiy video oqimi sinalmagan edi (KI-29).

### Qo‘shildi
- `npm run dev` / `npm run telefon` / `npm run hammasi` kompyuterning o‘z jonli efir serverini ishga tushiradi
  (`scripts/lib/livekit.mjs`): LiveKit 1.13.11 rasmiy relizi bir marta yuklanadi va kodda yozilgan SHA-256 bilan tekshiriladi
  (mos kelmasa ishga tushirilmaydi), foydalanuvchining kesh papkasida saqlanadi; har safar yangi kalit (konsolga chiqmaydi);
  telefon rejimida Wi-Fi manzilida; imzolangan so‘rov bilan tekshirilgach xulosada «Jonli efir: ✓ …» yoki aniq sabab.
  O‘chirish: `--no-live`. `server/.env` da boshqa LiveKit yozilgan bo‘lsa — o‘sha ishlatiladi.
- Telefon rejimida ilovaning jonli xona sahifasi uchun sayt (`web/dist`) o‘zi yig‘iladi (yo‘q bo‘lsa yoki kod yangilansa).
- `deploy/ornatish.sh` jonli efirni o‘zi sozlaydi: tasodifiy kalit va sir, `COMPOSE_PROFILES=live`, ufw portlari, `live.<domen>`
  DNS tekshiruvi, oxirida LiveKit javobi; mavjud qiymatlarga tegmaydi (`M28_LIVE=0` — jonli efirsiz).
- `e2e/live-media.mts` (`npm run e2e:live-media`) — haqiqiy LiveKit bilan haqiqiy video va ovoz sinovi; GitHub Actions
  `jonli-efir.yml` (Linux va Windows); `server-docker.yml` o‘rnatuvchining LiveKit’ini ham tekshiradi.

### O‘zgardi
- Yangi darsda tashqi havola (Zoom, Meet…) tanlovi yo‘q — jonli dars faqat platformada; oldin havola bilan yaratilgan
  darslar o‘zgarmaydi.
- Jonli xona http sahifada (telefon Wi-Fi orqali) kamera va mikrofon ishlamasligini ochiq aytadi va ularning tugmalarini
  ko‘rsatmaydi (brauzer qoidasi, KI-45); ilovada xona butun ekranni egallaydi (bo‘sh chiziqlarsiz).
- Ma’muriyat sahifasida «Jonli efir serveri: sozlanmagan» izohi — `npm run dev` / `deploy/ornatish.sh` uni o‘zi ishga tushirishini aytadi.
- Sayt va sayt+bot paketlarida `scripts/lib/livekit.mjs`; sayt paketining `docker-compose.yml` `LIVEKIT_*` ni uzatadi.


## 2026-11-18 (tushdan keyin) — ilovada «Server» manzili, `npm run telefon`, tushunarli kirish xatosi

Sabab: foydalanuvchi «hozircha APK ishlasin — to‘g‘ri login va parol bilan xato chiqmasin» dedi. APK `28maktab.uz` ga ulanadi,
u yerda hali maktab serveri yo‘q (boshqa sayt javob beradi) — server bo‘lmaguncha hech qanday ilova kira olmaydi.

### Qo‘shildi
- Ilova: kirish oynasida «Server: …  O‘zgartirish» — boshqa 28-MAKTAB serveriga ulash (`mobile/src/lib/server.ts`). Internetda
  faqat https; http faqat shaxsiy tarmoq manziliga (192.168.…, 10.…, 172.16–31.…); manzil faqat `/api/health` 28-MAKTAB serveri
  deb javob bersa saqlanadi; «Standart: 28maktab.uz». Fonda joylashuv yuborish o‘z serverini token yonida saqlaydi.
- `npm run telefon` — sayt, botlar va API ishga tushadi, API Wi-Fi’ga ochiladi va telefonga yoziladigan manzil chiqadi.
- Android: `plugins/lan-http.js` (shaxsiy tarmoqdagi server uchun http; internet manzillariga ilovaning o‘zi ruxsat bermaydi).

### Tuzatildi
- Kirishda boshqa sayt javob bersa ilova uning matnini («The page could not be found») sabab deb ko‘rsatardi — endi
  «… manzilida 28-MAKTAB serveri ishlamayapti» deydi va «Server» tugmasini ko‘rsatadi (KI-43).
- `npm run telefon` / `npm run hammasi` Windows’da VirtualBox adapterining manzilini (192.168.56.1) ko‘rsatardi — endi virtual
  adapterlar apparat manzili bo‘yicha ham chetlanadi, Wi-Fi birinchi; boshqa manzillar va `ipconfig` maslahati ham chiqadi (KI-44).

### Ma’lum
- Do‘kondagi Expo Go endi faqat SDK 58 ni ochadi; ilova SDK 57 da — QR yo‘li vaqtincha ishlamaydi (KI-42).

## 2026-11-18 (kunduzi) — iPhone: sayt Safari motorida (WebKit) sinaldi; o‘zgarishlar main’da, yangi APK

Sabab: foydalanuvchi «to‘liq ishlaydigan qilib ber, iPhone uchun ham» dedi va iPhone uchun **saytni ilova sifatida**
(bepul; App Store ilovasi uchun Apple Developer akkaunti kerak bo‘lardi) tanladi. Sayt allaqachon PWA edi, lekin faqat
Chromium’da sinalgan edi.

### Qo‘shildi
- `.github/workflows/iphone-safari.yml` — GitHub’da Safari motori (WebKit) o‘rnatiladi; sayt **HTTPS orqali** (shu runner
  uchun bir martalik test sertifikati) ochiladi, telefon o‘lchamlari iPhone Safari sifatida; 7 ta brauzer to‘plami.
- `e2e/lib/browser.mjs` (`E2E_BROWSER=webkit`, `E2E_HTTPS`), `e2e/lib/https-front.mjs` (sinov serveri oldida HTTPS, Caddy kabi).

### O‘zgardi
- `e2e/lib/settle.mjs` — so‘rovlarni kuzatish WebKit’da Playwright hodisalari bilan (DevTools protokoli faqat Chromium’da).
- Brauzer sinovlari kirishdan keyin sahifa to‘liq yuklanishini kutadi: darhol boshqa sahifaga o‘tish ilovaning yarim
  yuklangan kodini to‘xtatardi, Safari buni «Importing a module script failed» deb yozardi (22 → 0); konsol xatosida skript joyi.

### Main
- PR #2 va PR #3 foydalanuvchi so‘rovi bilan main’ga qo‘shildi (`16ba44e`); APK #7 avtomatik yig‘ildi
  (`28-maktab-0.1.0-7-sinov.apk`, bugungi tuzatishlar bilan).

## 2026-11-18 (ertalab) — hamma funksiyalar qayta tekshirildi, ikki poyga tuzatildi

Sabab: foydalanuvchi «hamma funksiyalar ishlayaptimi — Telegram bot va boshqalar» deb so‘radi. Barcha avtotestlar va E2E
to‘plamlar oxirgi kod ustida qayta ishga tushirildi (natijalar — `TEST_REPORT.md` §20).

### Tuzatildi
- Test topshirish (sayt va telefon ilovasi): «Topshirish» internetsiz bosilsa, aloqa qaytganda javoblarni saqlash
  (`PUT …/answers`) va topshirish (`POST …/submit`) bir vaqtda ketardi; topshirish oldin yetsa, saqlash 409 olardi. Baho
  to‘g‘ri edi — ortiqcha so‘rov va bir lahzalik «Urinish yakunlangan». Endi «Topshirish» bosilgach alohida saqlash to‘xtaydi;
  topshirish aloqadan boshqa sabab bilan rad etilsa, saqlash davom etadi va har 15 soniyalik xato urinishlar to‘xtaydi (KI-41).
- `server/src/test/live.test.ts` ba’zan yiqilardi: «Dars yozuvi tayyor» xabarnomasi holat `ready` bo‘lgandan bir lahza keyin
  yoziladi, test esa darhol tekshirardi. Endi test kutadi; dastur kodi o‘zgarmadi (KI-40).

## 2026-11-18 — serverga (VPS) o‘rnatish va ma’lumotlarni ko‘chirish

Sabab: mobil ilova `https://28maktab.uz` ga ulanadi, lekin server faqat kompyuterda ishlardi.

### Qo‘shildi
- `deploy/ornatish.sh` — Ubuntu VPS’ga bitta buyruq: Docker, `.env` (bot tokenlari `bot/.env` dan, AI kalitlari
  `server/.env` dan — ekranga chiqmaydi; baza paroli va webhook siri tasodifiy), kichik serverda swap, DNS va portlar,
  `docker compose up`, sog‘liq tekshiruvi.
- `deploy/kochirish.sh` — kompyuterdagi zaxira yangi bazaga tiklanadi (qatorlar soni solishtiriladi), fayllar qo‘shiladi,
  so‘ng asosiy baza bo‘ladi; oldingi baza o‘chirilmaydi.
- `docs/VPS.md` — Windows’dan qadamma-qadam qo‘llanma.
- `.github/workflows/server-docker.yml` — o‘rnatish, kirish (sayt va ilova tokeni), zaxira va ko‘chirish GitHub’da Docker bilan.

### O‘zgardi
- Docker: PostgreSQL **18** (`npm run dev` bazasi bilan bir xil), sayt image’ida `postgresql18-client`, `PG_BIN_DIR`;
  compose botga `TELEGRAM_ADMIN_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`, `GROQ_*`, saytga `SUPER_ADMIN_*`, `M28_SETUP_CODE` ni uzatadi.

### Tuzatildi
- Tiklangan bazada `m28_app` huquqlari yo‘q edi → sayt har ishga tushishda ularni beradi (KI-37).
- `npm run backup -- --restore` RLS’da baza yarata olmasdi (KI-38).
- Bo‘sh `M28_SETUP_CODE` saytni to‘xtatardi.
- `student-accounts.ts` formatlash (PR #2; avvalgi hisobotdagi «lint o‘tdi» shu fayl o‘zgarishidan oldin olingan edi).

## 2026-11-17 (tun, 2) — o‘quvchilar: `ism.familiya` loginlar va umumiy boshlang‘ich parol

### Qo‘shildi
- Ma’muriyat → «Maktab va sozlamalar» → **«O‘quvchilar: login va boshlang‘ich parol»**:
  - yangi loginlar ko‘rinishi — `familiya.ism` (standart) yoki `ism.familiya` («Esanov Rustam» → `rustam.esanov`); import,
    qo‘lda yaratish va login taklifi shu qoidaga amal qiladi; mavjud loginlar o‘z-o‘zidan o‘zgarmaydi;
  - **o‘quvchilar uchun umumiy boshlang‘ich parol** — faqat scrypt xeshi saqlanadi; yangi o‘quvchilarga vaqtinchalik parol
    sifatida beriladi (birinchi kirishda almashtiriladi, `TEMP_PASSWORD_DAYS` kun amal qiladi, o‘ziniki qilib bo‘lmaydi);
    login varaqasi/CSV’da parol o‘rnida «maktabning umumiy boshlang‘ich paroli»;
  - **«Ularga qo‘llash»** — hali kirmagan o‘quvchilarga umumiy parol va/yoki avtomatik loginlarni yangi qoidaga o‘tkazish;
    o‘zgargan loginlar ro‘yxati (ekran + CSV), har o‘zgarish auditda.
- API: `GET/PUT /api/admin/settings/student-accounts…`, `POST …/apply`; `change-password` → 400 `common_password`.
- Migratsiya `0030_student_accounts.sql` (faqat qo‘shuvchi): `school_settings.login_style`, `student_password_hash`,
  `student_password_set_at`.

### Tekshirildi
- `student-accounts.test.ts` (4), `units.test.ts`; `npm test` 415/415; e2e: smoke 97, modules 172, live 96, import 37,
  phase4 26, bots 31, web 119; eski reliz bazasi → 0030 (zaxira + tiklash) 17/17.

## 2026-11-17 (tun) — loyiha GitHub `main` da

### Jarayon
- Foydalanuvchi yuborgan papka GitHub nusxasi bilan solishtirildi: kod bir xil (605 fayl). Faqat `server/.env.example`
  dagi haqiqiy AI kalitlari va `package-lock.json` metama’lumoti farq qildi — yuklanmadi. PR #1 `main` ga qo‘shildi.

## 2026-11-17 (kech) — GitHub’ga yuklash va APK’ni avtomatik yig‘ish

### O‘zgardi
- `.github/workflows/ilova-build.yml`: `main`/`master` ga `mobile/` (yoki `packages/tokens/`, workflow) o‘zgarishi push
  qilinganda **APK avtomatik yig‘iladi** (Artifacts’da). Format: Run workflow → tanlangan; `ilova-v*` teg → APK + AAB
  (AAB kalit bilan); `main` ga push → APK. Pull request’larda — avvalgidek faqat tez tekshiruv.
- `mobile/README.md` — shu xatti-harakat yozildi.

### Tekshirildi
- Loyiha `jahongir1111/28-maktab` ga yuklandi (branch `claude/ilova-build`, PR #1). GitHub’da birinchi yig‘ish o‘tdi:
  `28-maktab-0.1.0-2-sinov.apk` (Gradle 31 daq). Batafsil — `TEST_REPORT.md` §17, `KNOWN_ISSUES.md` KI-34, KI-35.

## 2026-11-17 — mobil ilovani GitHub Actions’da yig‘ish

### Qo‘shildi
- `.github/workflows/ilova-build.yml` — «Ilova — yig‘ish»: har push/PR’da (mobile/) tez tekshiruv (TypeScript + Android
  JS to‘plami); qo‘lda (Run workflow) yoki `ilova-v1.2.3` tegi bilan **Android APK/AAB** GitHub serverida (Expo hisobisiz):
  `expo prebuild` → Gradle (`armeabi-v7a`, `arm64-v8a`) → Artifacts (30 kun), tegda — GitHub Release. Sayt manzili —
  `EXPO_PUBLIC_API_URL` o‘zgaruvchisi. Imzo kaliti secret’lardan (bo‘lmasa APK sinov kaliti bilan, `…-sinov.apk`; AAB
  kalitsiz yig‘ilmaydi). iOS — ixtiyoriy, Expo EAS Build orqali (`EXPO_TOKEN`, `EAS_PROJECT_ID`, Apple Developer).
- `mobile/plugins/release-signing.js` — Expo config plugin: reliz o‘z kalit bilan imzolanadi (faqat yig‘ish paytidagi
  muhit o‘zgaruvchilaridan; kalit repozitoriyga tushmaydi).
- `mobile/eas.json` — EAS profillari (preview — APK, production — AAB, build raqamlarini EAS oshiradi).

### O‘zgardi
- `mobile/app.config.ts`: versiya `M28_APP_VERSION` dan (tegdan), Android `versionCode` / iOS `buildNumber` —
  `M28_VERSION_CODE` dan (har yig‘ishda oshadi), `EAS_PROJECT_ID` (EAS uchun); signing plugin ulandi.
- `mobile/.gitignore`: `android/`, `ios/` (prebuild yaratadi), `*.keystore`. `mobile/README.md` — yig‘ish yo‘riqnomasi.
- `scripts/package-apps.mjs`: `28-maktab-ilova.zip` ga workflow ham qo‘shiladi (paket alohida repozitoriy bo‘la oladi).

## 2026-11-17 (davomi) — eslatmalar, ilovada efir rejalashtirish, ilova yopiq bo‘lsa ham joylashuv

### Qo‘shildi
- **Boshlanishdan oldin eslatma**: platforma jonli darsi — 10 daqiqa oldin o‘quvchilarga (barcha sinf/guruhlari) va
  o‘qituvchiga; ota-onalar majlisi — 15 daqiqa oldin taklif qilingan ota-onalarga («Bandman» deganlardan tashqari) va
  o‘tkazuvchiga. Sayt, ilova va Telegram («🔴 Jonli darsga kirish», «🎥 Majlisga qo‘shilish»); har kishiga bir marta;
  boshlangan yoki 10 daqiqa ichida belgilangan bo‘lsa — yo‘q. Fon ishi `live-soon` (har daqiqa, har maktab).
- **Ilovada efirni rejalashtirish** (o‘qituvchi): «Jonli efir» → «Jonli efir rejalashtirish» — sinf, qo‘shimcha sinf/guruhlar,
  nom, mavzu, sana, vaqt, davomiylik, ota-onalarga xabar; dars ekranida tasdiq bilan «Efirni bekor qilish».
- **Ilova yopiq bo‘lsa ham joylashuv** (faqat telefon ilovasi, o‘quvchi alohida yoqadi): «Har doim» ruxsati so‘raladi,
  telefon doim bildirishnoma (Android) / belgi (iOS) ko‘rsatadi, sessiya tugashi, «To‘xtatish», rozilik bekor qilinishi,
  chiqish yoki server rad etishi bilan o‘zi to‘xtaydi. Paket: `expo-task-manager` ~57.0.21 (Expo SDK 57 bilan mos).
  Fonda hisob tokeni emas, sessiyaning alohida tokeni ishlatiladi: `POST/DELETE /api/me/location/share/background`,
  `POST /api/location/push` (`x-m28-share-token`); migratsiya `0029_location_push_token` (faqat qo‘shuvchi:
  `location_shares.push_token_hash`, noyob indeks; bazada faqat xesh).

### O‘zgardi
- `mobile/app.config.ts`: fon joylashuvi yoqildi (`isIosBackgroundLocationEnabled`, `isAndroidBackgroundLocationEnabled`,
  `isAndroidForegroundServiceEnabled`), «Har doim» ruxsati matnlari.

### Testlar
- `live.test.ts` 14 (yangi: 10/15 daqiqa oldin eslatmalar; fon tokeni — faqat ilova sessiyasi, faqat joylashuv, muddat,
  bekor qilish, yangi sessiya), `e2e:mobile` 179 (yangi: ilovada efir rejalashtirish va bekor qilish); migratsiya 30 ta.

## 2026-11-17 — Jonli efir (LiveKit), ota-onalar majlisi, yozuvlar, 3 kunlik Premium sinov, joylashuv sessiyasi

Batafsil — `docs/LIVE.md`. Haqiqiy video/ovoz oqimi bu muhitda sinalmagan (LiveKit serverini yuklab bo‘lmadi) —
`KNOWN_ISSUES.md` KI-29.

### Qo‘shildi
- **Jonli efir** — haqiqiy WebRTC (LiveKit SFU, o‘z serverda: `docker compose --profile live`). Server 2 soatlik
  imzolangan token beradi (host / speaker / viewer), kalit va sir faqat serverda. Simulcast + adaptiv sifat, qayta
  ulanish, mikrofon, kamera, ovoz, to‘liq ekran, ekran ulashish, ulanish holati. Sozlanmagan bo‘lsa sahifalar buni aytadi.
- **O‘qituvchi «Jonli efir» bo‘limi** (menyu, `/app/live`; ilovada «Boshqa» → «Jonli efir»): «Jonli efir rejalashtirish» —
  sinf va qo‘shimcha sinf/guruhlar (8 tagacha), sana, vaqt; «Efirni boshlash» (1 soat oldindan), «Efirni tugatish»;
  «Efirda qatnashganlar». Efirni faqat tanlangan sinf(lar) o‘quvchilari ko‘radi; boshlanganda ochiq sahifa o‘zi xonaga o‘tadi,
  Telegram’da «🔴 Jonli darsga kirish».
- **Efirni yozib olish**: host brauzerida kompozitsiya + MediaRecorder, 5 soniyalik bo‘laklar, takrorga chidamli yuklash,
  ffmpeg — H.264 MP4 va 360p nusxa; saqlash muddati (ADMIN: dars 90, majlis 60 kun), ko‘rish tarixi, o‘chirish.
  Kirish: xodimlar — hammasi; Premium/sinov — yuqori sifat va «Saqlab olish»; Premiumsiz — 360p, 3 kun, keyin Premium sahifasi.
- **3 kunlik bepul Premium sinov** — har foydalanuvchiga bir marta, kartasiz, pullik obunaga aylanmaydi, tugashdan bir kun
  oldin ogohlantirish (sayt, ilova, Telegram).
- **Ota-onalar majlisi** (`/app/meetings`, ilova, bot «👪 Majlislar» / `/majlis`): ADMIN yoki sinf rahbari — sinf, sana,
  vaqt, davomiylik, mavzu, kun tartibi, «yozib olinadi». Taklif faqat sinfning bog‘langan ota-onalariga (sinf, vaqt, mavzu,
  «Majlisga qo‘shilish»); «✅ Qatnashaman» / «🚫 Bandman»; o‘zgartirish va bekor qilish xabari; boshlanganda avtomatik
  ochilish. Yozib olish faqat oldindan aytilganda, kirishda rozilik (rozi — gapiradi, rozi emas — tinglaydi).
  Qatnashmaganlarga yozuv havolasi va ko‘rmaguncha kuniga bir eslatma; yozuv faqat shu majlis ota-onalariga, Premiumsiz.
- **Jonli joylashuv sessiyasi**: o‘quvchi muddat tanlaydi (15 daqiqa – 12 soat), ulashish davomida qizil chiziq doim
  ko‘rinadi, «To‘xtatish»; GPS, internet va telefon ruxsati holati; sessiyadan tashqari nuqta rad etiladi. So‘rov matni:
  **«Ota-onam joylashuvimni ko‘rishiga ruxsat berish»** (profil, har sahifa va ekran tepasida, Telegram).
- Mobil ilova: jonli xona (WebView + bir martalik chipta → 6 soatlik sessiya), majlislar (ro‘yxat, sahifa, yangi majlis,
  bekor qilish tasdiq bilan), yozuvlar pleyeri, Premium sinov, joylashuv sessiyasi; kamera/mikrofon ruxsatlari;
  bildirishnomadan majlis va joylashuv ekrani ochiladi.
- Migratsiya `0028_live_meetings` (faqat qo‘shuvchi; yangi jadvallar RLS bilan, jami 57).
- Server: `routes/live.ts` (`/api/live/*`, `/api/lessons/:id/live/*`, `/api/meetings*`, `/api/recordings*`,
  `/hooks/livekit`), `POST /api/me/premium/trial`, `POST/DELETE /api/me/location/share`, `GET/PUT /api/admin/settings/recordings`.

### O‘zgardi
- Joylashuv endi faqat ulashish sessiyasi ichida qabul qilinadi (oldin rozilikdan keyin har doim).
- Sayt CSP `connect-src` ga LiveKit manzili qo‘shiladi (`LIVEKIT_URL` bo‘lsa).
- «Maktab va sozlamalar» — «Jonli efir va yozuvlar» (server holati, saqlash muddatlari; tugma «Muddatlarni saqlash»).

### Tuzatildi (sinov paytida topilgan)
- Ulashish boshlangandan keyin profil kartasi va ilova ekrani «Hozircha joylashuv yuborilmagan» deb qolardi (yuborilgan
  nuqta holatga yozilmasdi).
- Ilovada media server sozlanmagan majlisni bekor qilib bo‘lmasdi (tugma faqat sozlanganda chiqardi); endi tasdiq bilan.
- «Maktab va sozlamalar»da ikkita «Saqlash» tugmasi (smoke testi) — yozuv muddatlari tugmasi «Muddatlarni saqlash».

### Testlar
- Yangi: `server/src/test/live.test.ts` (11), `bot/src/test/meetings-bot.test.ts` (3), `e2e/live.mjs` (soxta kamera bilan),
  `e2e/mobile-web.mjs` ga majlis, «Jonli efir», joylashuv, sinov bo‘limlari; `packages/core/src/testing/fake-livekit.ts`.

## 2026-11-16 — Ko‘p maktabli tizim (tenant, Row Level Security)

Batafsil — `docs/MULTI_SCHOOL.md`.

### Qo‘shildi
- `schools` jadvali, standart maktab **28-MAKTAB** (mavjud ma’lumot shu maktabga), 50 jadvalga `school_id`, maktab bo‘yicha
  noyoblik (`0026_multi_school`); PostgreSQL Row Level Security va `m28_app` roli (`0027_tenant_rls`).
- Kontekst (AsyncLocalStorage): har HTTP so‘rov, bot yangilanishi va fon ishi o‘z maktabida; SUPER_ADMIN — platforma rejimi.
- SUPER_ADMIN: «Maktablar» sahifasi va `/api/platform/schools*` — arizadan yaratish, faollashtirish (birinchi ADMIN,
  vaqtinchalik parol bir marta), to‘xtatish (sessiyalar o‘chadi), qayta yoqish, rad etish. Maktab avtomatik faollashmaydi.
- RLS imkoni bo‘lmasa — bitta maktab rejimi (ikkinchi maktab faollashtirilmaydi, server izolyatsiyasiz ko‘p maktab bilan
  ishga tushmaydi).

### Testlar
- `multi-school.test.ts` (5), `multi-school-bot.test.ts`; migratsiya 0025 → 0027 ma’lumotli bazada 16/16 (zaxira +
  tiklash), bitta maktab rejimi 5/5.

## 2026-11-16 — ULTIMATE prompt, 1-bosqich: test xabarlari, ADMIN Premium’ni saytda boshqaradi, ikki bot modeli

### Qo‘shildi
- **«Test boshlandi»** — oldindan rejalashtirilgan test ochilganda o‘sha sinf yoki guruh o‘quvchilariga sayt/ilova
  bildirishnomasi va Telegram kartasi «TEST BOSHLANDI» (fan, sinf, davomiylik, tugash vaqti, «Testni boshlash» havolasi).
  Har kishiga bir marta; server soatlab o‘chiq bo‘lib qolsa, eskirgan xabar yuborilmaydi (2 soatdan keyin).
- **Tugash oldidan eslatma** — test yopilishiga uning uzunligining uchdan biri qolganda (5–60 daqiqa) testni hali
  topshirmaganlarga: «Testning tugashiga N daqiqa qoldi»; topshirganlarga yuborilmaydi. Har daqiqalik fon ishi.
- **Testning standart davomiyligi — ADMIN belgilaydi** («Maktab va sozlamalar» → «Test sozlamalari», 5–300 daqiqa).
  Faylda davomiylik yozilgan bo‘lsa — o‘sha, aks holda shu; o‘qituvchi faqat kun va vaqtni tanlaydi. Audit:
  `school.exam_defaults`.
- **ADMIN saytda Premium boshqaradi** («Premium boshqaruvi», platforma egasida ham): ism, login, ichki ID yoki Telegram ID
  bilan topish (faqat o‘quvchi va ota-onalar), karta (ichki ID nusxalash bilan), bepul berish, uzaytirish (1 oy, 2 oy,
  1 yil, 3 yil yoki maxsus kun/oy), tugash sanasini o‘zgartirish, bekor qilish — har biri sabab va yakuniy tasdiq bilan;
  bir dialog — bir martalik kalit (qayta bosish o‘zgartirmaydi); obuna tarixi. Server rolni har so‘rovda tekshiradi.
  @super_adminuz_bot paneli bilan bir xil xizmat: tarix, audit, odamga xabar.
- **Ro‘yxatdan o‘tish sahifasi** (`/register`): hisobni maktab yaratadi (nega shunday — xavfsizlik), ota-ona farzandni
  kod yoki ariza bilan ulaydi, maktab ariza bilan ulanadi — har biri haqiqiy sahifaga olib boradi; kirish sahifasida va
  saytning pastki qismida havola; sitemap’da.

### O‘zgardi
- **Ikki bot modeli** (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_ADMIN_BOT_TOKEN`): @user28_cod_bot tasdiqlash kodlari bilan birga
  hamma rollarga xizmat qiladi. `npm run dev` ramkasi, bot `/health` (`general.shared`) va Super Admin «🤖 Botlar holati»
  uni bitta qatorda «tasdiqlash kodlari va rollar boti (Ma’muriyat, O‘qituvchi, O‘quvchi, Ota-ona)» deb ko‘rsatadi.
- Menyuda «Maktab ma’lumotlari» → «Maktab va sozlamalar».
- Migratsiya `0025_exam_defaults` (faqat qo‘shuvchi): `school_settings.exam_default_minutes` (standart 30, 5–300).

### Tuzatildi
- Faqat ikki bot yozilganda (rol botlari yo‘q) `npm run dev` va Super Admin paneli @user28_cod_bot’ni «o‘chiq —
  TELEGRAM_BOT_TOKEN yo‘q» deb ko‘rsatardi (bot aslida ishlab turgan bo‘lsa ham).

### Testlar
- Yangi `exam-notices-premium-web.test.ts` (4); `e2e:all-bots` 16/16 (yangi: ikki bot modeli — rol menyulari, yangi
  tasdiqlash, «Botlar holati», «YANGI TEST REJALASHTIRILDI» / «TEST BOSHLANDI» / «tugashiga N daqiqa qoldi» faqat sinfga);
  `e2e:premium` (ADMIN Premium sahifasi kompyuter va telefonda, test sozlamalari, Register); `npm run dev` ikki bot bilan:
  13/13. Natijalar — `TEST_REPORT.md` §12.


## 2026-11-16 — Premium: foydalanuvchi ID orqali boshqaruv, Super Admin paneli; 6 bot va `npm run dev` bitta tekshiruvda

### Qo‘shildi
- **Super Admin paneli (`@super_adminuz_bot`)** — menyu: «🔎 ID orqali boshqarish», «💎 Obunalar», «🗂 To‘lov arizalari»
  (kutilayotgan / tasdiqlangan / rad etilgan), «📥 Kutilayotgan cheklar», «📊 Statistika», «🤖 Botlar holati»,
  «🏷 Tariflar», «💳 Karta», «🧾 Audit tarixi» (buyruqlar ham: `/boshqarish`, `/id`, `/obunalar`, `/cheklar`,
  `/statistika`, `/botlar`, `/tariflar`, `/karta`, `/audit`, `/bekor`). Faqat `TELEGRAM_ADMIN_CHAT_ID` chatida va faol
  SUPER_ADMIN hisobiga ulangan Telegram akkauntida; har yangilanishda qayta tekshiriladi; boshqa chatdan kelgan tugma —
  «Ruxsat yo‘q».
- **Foydalanuvchini ID orqali boshqarish:** ichki ID (UUID) yoki Telegram ID bilan topish; username identifikator sifatida
  qabul qilinmaydi (bot sababini aytadi). Karta: ism, ichki ID, Telegram ID, username, rol, maktab, akkaunt holati,
  Premium holati, boshlanish va tugash sanasi → «▶️ Davom etish» → muddat → sabab → yakuniy tasdiq.
- **Bepul Premium (`ADMIN_GRANTED`):** 1 oy, 2 oy, 1 yil, 3 yil yoki maxsus muddat («10 kun», «3 oy»; 1–1100 kun yoki
  1–36 oy). Kim bergani, sababi, boshlanish va tugash yoziladi; to‘lov yozuvi yaratilmaydi; statistika to‘lovli va
  bepulni alohida sanaydi; odamga sayt/ilova bildirishnomasi va Telegram xabari.
- **Uzaytirish** — hozirgi tugash sanasiga qo‘shiladi (Premium tugagan bo‘lsa — hozirdan), hech qachon qisqarmaydi.
  **Muddatni o‘zgartirish** — yangi tugash sanasi (kun oxiri, Toshkent vaqti); qisqarsa, bot buni ochiq aytadi.
  **Bekor qilish** — sabab majburiy, yakuniy tasdiq; to‘lovlar va tarix o‘chirilmaydi.
- **Tarix va audit:** har amal `premium_events` jadvalida (kimga, qanday topilgan — ichki ID / Telegram ID, kim, qachon,
  muddat, oldingi → yangi tugash sanasi, to‘lovli yoki bepul, ariza raqami, sabab); chek tasdiqlanganda ham (`PAID`);
  audit jurnalida o‘zbekcha nomlar.
- **Ikki marta bajarilmaslik:** har tasdiq tugmasi bir martalik kalit bilan (`premium_events.op_key` noyob) — ikkinchi
  bosish «Bu amal allaqachon bajarilgan»; odamning yozuvi tranzaksiyada qulflanadi (`FOR UPDATE`); chekni ikki marta
  tasdiqlab bo‘lmaydi.
- **Xaridor oqimi botda:** «💎 Premium obuna olish» → «Necha muddatga obuna olmoqchisiz?» → 25 000 / 45 000 / 240 000 /
  600 000 so‘m → buyurtma va karta → chek → kutilmoqda → tasdiq yoki sababli rad. Botda «Sizning ID raqamingiz» va
  «karta PIN-kodi, CVV yoki SMS kodni hech kimga bermang — bot ularni so‘ramaydi» ogohlantirishi; «📄 Buyurtmalarim».
- **Sayt va ilova:** Premium sahifasida «Sizning ID raqamingiz» (nusxalash tugmasi); bepul Premium to‘lov summasisiz,
  «administrator bergan» deb ko‘rsatiladi (saytda «1 oy (bepul) — administrator bergan (to‘lovsiz)», ilovada «Bepul —
  administrator bergan»); Premium bildirishnomasi Premium sahifasini ochadi; sahifa jonli yangilanadi.

### O‘zgardi
- `npm run dev` yakuniy ramkasi har botni alohida ko‘rsatadi: Premium va Super Admin boti, tasdiqlash kodlari boti, rol
  botlari; tokeni yo‘q bot «o‘chiq — <O‘ZGARUVCHI> yo‘q» deb chiqadi (hech qachon «ishlayapti» emas). Bot jarayonining
  `/health` javobida `platform` boshqa botlar kabi `{configured, state, username, problem}`.
- Migratsiya `0024_premium_admin_grants` (faqat qo‘shuvchi): `premium_events` jadvali; `subscriptions.plan_id` va
  `payment_id` bepul davr uchun bo‘sh bo‘lishi mumkin; yangi ustunlar `source` (standart `payment`), `granted_by`,
  `grant_reason`, `cancelled_by`. Eski davrlar to‘lovli bo‘lib qoladi.

### Tuzatildi
- Faqat `TELEGRAM_ADMIN_BOT_TOKEN` yozilgan bo‘lsa (yoki u `server/.env` da bo‘lsa), `npm run dev` bot jarayonini
  ishga tushirmasdi yoki tokenni unga bermasdi — Super Admin boti ishlamasdi. Endi token va `TELEGRAM_ADMIN_CHAT_ID`
  boshqa bot tokenlari kabi uzatiladi.
- Qisqa (eski, masalan 4 xonali) Telegram ID’lar Telegram ID deb tanilmasdi.
- Lint ogohlantirishlari: test fayli o‘quvchisida ishlatilmagan o‘zgaruvchi, `forEach` ichida qaytariladigan qiymat.

### Testlar
- Yangi: `premium-admin.test.ts` (8), `premium-admin-bot.test.ts` (5); yangilangan: `premium-bot.test.ts`,
  `platform-bot.test.ts`, `e2e:premium`, `e2e:mobile` (ID va «bepul» belgisi). Yangi `e2e:all-bots` — 6 bot (soxta
  Telegram API) va sayt/API ishlab chiqarish buildlari: 13/13. `npm run dev` hayot sikli (ishga tushish → 6 bot javob
  beradi → Ctrl+C hammasini to‘xtatadi → qayta ishga tushish): 40/40. Migratsiya 0022 → 0024 ma’lumotli bazada: 16/16.
  To‘liq natijalar: `TEST_REPORT.md`.


## 2026-11-13…16 — Testlar fayldan (DOCX/PDF/XLSX/CSV/TXT), rejalashtirish, avtomatik ochilish va yopilish

### Qo‘shildi
- **Fayldan test** (sayt, o‘qituvchi va ma’muriyat): DOCX, PDF, XLSX, CSV, TXT, 10 MB gacha. Format nomdan emas, baytlardan
  aniqlanadi; bo‘sh, buzilgan, parolli fayl, eski .doc/.xls, hujjat o‘rniga rasm yoki arxiv — aniq sabab bilan rad
  etiladi. Savollar raqam bilan («1.»), variantlar harf bilan («A)» …), to‘g‘ri javob «*» bilan yoki «Javoblar: 1-B 2-A …»
  qatori; Excel/CSV’da «Savol», «A»…«D», «Javob», «Ball» ustunlari; kirill yozuvlar, raqamli variantlar, qisqa javob.
  100 tagacha savol (ko‘pi bo‘lsa — ochiq aytiladi), 8 tagacha variant.
- **Har savol tekshiriladi:** matnsiz savol, kam yoki takror variant, javobsiz yoki ikki xil javob, takror savol — ro‘yxat
  bilan; o‘qituvchi ko‘rib chiqadi va tuzatadi. Word formatlashidan topilgan javob tasdiqlash uchun belgilanadi.
  Skanerlangan PDF (matn qatlamisiz) faqat AI sozlangan bo‘lsa o‘qiladi va har javob o‘qituvchi tasdig‘ini kutadi.
- **DOCX’dagi rasmlar** savolga biriktiriladi (`exam_image`), faqat testni ko‘ra oladiganlarga beriladi (begona — 404);
  ishlatilmay qolgan rasmlar 24 soatdan keyin tozalanadi.
- **Rejalashtirish:** sinf (guruh), fan, sana va boshlanish vaqti (Toshkent, server vaqti), davomiylik (standart 30 daqiqa).
  Boshlanguncha yopiq («Rejalashtirilgan»), vaqtida ochiladi («Ochiq»), tugaganda har daqiqalik fon ishi bilan o‘zi
  yopiladi («Yakunlangan»), tugatilmagan urinishlar yakunlanadi (audit `exam.auto_close`).
- **Xabarlar:** sinfga sayt/ilova bildirishnomasi va Telegram kartasi «YANGI TEST REJALASHTIRILDI» (Fan, Sinf, Mavzu,
  O‘qituvchi, Sana, Boshlanish vaqti, Davomiyligi, Savollar); vaqt o‘zgarsa — «TEST VAQTI O‘ZGARDI». Natija xabari urinish
  sahifasini ochadi (`/app/exam-attempts/:id`).
- **Mobil ilova:** testlar ro‘yxati va topshirish (rasmlar bilan, himoyalangan yuklash), o‘qituvchi natijalari; javoblar
  telefonda saqlanadi — internet uzilsa ham yo‘qolmaydi, qayta ulanganda yuboriladi (vaqtinchalik xatolarda qayta
  uriniladi), topshirilgach mahalliy nusxa o‘chiriladi.
- Migratsiya `0023_exams_from_files` (faqat qo‘shuvchi): `exams.topic`, `exams.source_name`,
  `exam_questions.image_file_id`, fayl turi `exam_image`, indekslar.
- Yangi bog‘liqliklar (sababi bilan, mavjudlari yangilanmadi): `packages/core` — `unpdf` `^1.4.0` (PDF’ning matn
  qatlamini o‘qish) va `fflate` `^0.8.3` (DOCX/XLSX ichini ochish; lock’da avval ham bilvosita bor edi); ilova —
  `expo-file-system` `~57.0.7` (Expo SDK 57 moduli: test javoblarini telefonning o‘zida saqlash).

### Testlar
- `test-file.test.ts` (8), `exam-import.test.ts` (3); yangi `e2e:exam-files` (60 tekshiruv, haqiqiy brauzerda DOCX rasm
  bilan, rejalashtirish, ochilish va yopilish, ruxsatlar); `e2e:modules`, `e2e:mobile` yangilandi (oflayn javoblar).


## 2026-11-13 — Onlayn darslar: video yuklash, YouTube, pleer, materiallar, Telegram «ONLAYN DARS»

### Qo‘shildi
- **Dars joylash (sayt, o‘qituvchi va ma’muriyat):** sinf (guruh) va fan, nomi, mavzu, bob, sana va boshlanish vaqti
  (Toshkent vaqti — server o‘zi hisoblaydi), davomiylik; video — **kompyuterdan yuklash** (MP4/WebM, standart 500 MB,
  foizli yuklash, bekor qilish), **YouTube yoki video havola**, yoki videosiz; jonli dars havolasi (Zoom/Meet/Teams/Jitsi);
  **materiallar** (PDF, Word, PowerPoint, Excel, rasm; makrosli fayl rad etiladi; bitta darsga 10 tagacha). Saqlash,
  tahrirlash, «Hozir boshlash», «Tugatish», bekor qilish (sinfga xabar boradi), vaqt o‘zgarsa — xabar.
- **Dars sahifasi** (`/app/lessons/:id`, ilovada `lesson/[id]`): video platformaning o‘zida — saytda o‘z pleeri (ijro/
  pauza, ovoz, vaqt va davomiylik, siljitish, to‘liq ekran, klaviatura, yuklanish va «Qayta urinish»li xato holati;
  video bo‘laklab — HTTP Range 206/416), ilovada telefonning pleeri (`expo-video`, to‘liq ekran, PiP) qisqa muddatli
  havola orqali, YouTube — `youtube-nocookie` ichki oynasida. Video bo‘lmasa — halol matn («hali boshlanmagan»,
  «yozuv yo‘q»), soxta video yo‘q.
- **Tugma holati serverda** (Asia/Tashkent): «Rejalashtirilgan» → boshlanishiga 10 daqiqa qolganda «Darsga kirish» →
  «Jonli darsga kirish» → tugagach «Yozuvni ko‘rish» (yozuv bo‘lsa) yoki «Dars tugagan».
- **Video kutubxona:** qidiruv, fan / sinf / o‘qituvchi / sana / holat filtri, «faqat yozuvi borlar», saralash, sahifalash
  (sayt va ilova).
- **Ruxsatlar:** o‘quvchi — o‘z sinfi va guruhi, ota-ona — faqat tasdiqlangan farzandi (ota-onaga sayt menyusida va
  ilovada «Onlayn darslar»), o‘qituvchi — o‘z darslari, ma’muriyat — hammasi; video va materiallar ham shu tekshiruv bilan
  (begona dars — 404).
- **Telegram «ONLAYN DARS»** (Fan, Sinf, Mavzu, O‘qituvchi, Sana, Boshlanish vaqti, Davomiyligi, Holati, Video dars,
  «Darsni ko‘rish» havolasi): sinf/guruh o‘quvchilariga va (ixtiyoriy) ota-onalarga; 50 MB gacha MP4 — videoning o‘zi
  (`sendVideo`, `protect_content`), aks holda xabar va dars sahifasi tugmasi; takrorlanmaydi (dedupe), yuborilmagani qayta
  yuboriladi, xatolar logda. Video yuklanayotgan dars video kelganda e’lon qilinadi (kelmasa — 15 daqiqadan keyin).
  Saytdagi va ilovadagi bildirishnoma «Ochish» bilan dars sahifasini ochadi.
- Sozlamalar: `VIDEO_MAX_MB` (500), `VIDEO_STORAGE_GB` (20), `BACKUP_VIDEOS` (false).
- Migratsiya **0022** (faqat qo‘shuvchi; ma’lumotli bazada 0021 → 0022 sinaldi: hamma yozuv saqlandi, eski darslarga
  qayta xabar ketmaydi).

### O‘zgardi
- Kunlik zaxira: onlayn dars videolari standart arxivga kirmaydi (`BACKUP_VIDEOS=false`) — 14 ta zaxiraning har birida
  hamma videolar diskni to‘ldirishi mumkin edi; «Zaxira nusxalar» sahifasida yozilgan. Fayli yo‘q video so‘ralsa — aniq 404.
- Formalar: bir qatordagi maydonlardan biri izohli bo‘lsa, qolganlari endi cho‘zilmaydi (`.field`).

### Testlar
- `online-lessons.test.ts` (9), `backup.test.ts` (+1), `modules-bot.test.ts`; E2E: `e2e:modules`, `e2e:mobile`,
  `e2e:bots` (yangi qadamlar) va to‘liq regressiya — `PROGRESS.md`.

## 2026-11-12 (kech) — Premium faqat `@super_adminuz_bot` orqali; to‘lov shlyuzlari olib tashlandi

### O‘zgardi
- **Premium xaridi faqat Premium botida** (`TELEGRAM_ADMIN_BOT_TOKEN`): sayt va ilovadagi «Premium sotib olish» tanlangan
  tarif bilan bir martalik havola ochadi (15 daqiqa, bir marta, faqat o‘sha Telegram akkaunt). Bot tasdiqlangan Telegram
  akkauntni taniydi → buyurtma (noyob raqam, foydalanuvchi, Telegram ID, tarif, summa, vaqt) → karta ma’lumoti (faqat botda)
  → chek JPG/PNG/PDF (10 MB, turi mazmunidan) → ADMIN/SUPER_ADMIN’ga «Tasdiqlash / Rad etish / Ma’lumot» → tasdiq bir marta,
  tranzaksiyada; rad — sabab majburiy. Holatlar: CREATED, WAITING_FOR_RECEIPT, RECEIPT_SUBMITTED, UNDER_REVIEW, APPROVED,
  REJECTED, CANCELLED, EXPIRED (chek yuborilmagan buyurtma 24 soatda yopiladi). Bir foydalanuvchida bitta ochiq buyurtma.
  Migratsiya **0021** (faqat qo‘shuvchi; ma’lumotli bazada 0019 → 0021 sinaldi, hamma yozuv saqlandi).
- Sayt va ilovadagi **Premium** bo‘limi: holat, tarif, boshlanish/tugash, buyurtma holati, to‘lovlar tarixi; Telegram
  bog‘lanmagan bo‘lsa avval bog‘lash so‘raladi. Saytga karta raqami hech qachon kelmaydi (sozlamalar API’si faqat oxirgi
  4 raqamni qaytaradi, saqlashda ham).
- Ma’muriyat: «Karta to‘lovlari» — «Tekshirish kerak» filtri (yangi va eski cheklar), buyurtma manbai va chek vaqti;
  «Obuna va to‘lovlar» — buyurtma raqami, tekshiruvdagi cheklar soni, **Botlar va SMS** (ikkala bot holati faqat bot
  jarayonining o‘z signalidan).
- Ochiq «Narxlar» sahifasi: sotib olish tartibi (oldin olib tashlangan maydonni o‘qib, sahifa xato berardi — tuzatildi).

### Olib tashlandi
- Payme, Click, Uzcard, Humo: tanlovlar, sozlamalar (merchant/service ID, kalitlar, callback manzillari), «Hali
  sozlanmagan» holatlari, `PAYME_*`/`CLICK_*`/`PAYMENT_CARD_GATEWAY`, callback yo‘llari va ularning CSRF istisnosi,
  `fake-checkout` test o‘rinbosari. Eski yozuvlar (agar bo‘lsa) tarixda «(eski)» belgisi bilan ko‘rinadi.

### Testlar
- `payments.test.ts` (13), `premium-bot.test.ts` (3), `modules.test.ts` (bot oqimiga o‘tkazildi); `e2e:premium` qayta
  yozildi (74 tekshiruv: sayt brauzerda, botlar tomoni core orqali); `e2e:modules` va `e2e:mobile` Premium qismi bot
  oqimiga o‘tkazildi (ilovada Telegram bog‘lash ham).

## 2026-11-12 (kechqurun) — Telegram akkauntini `@user28_cod_bot` orqali bog‘lash; tekshiruv tuzatishlari

### Qo‘shildi
- **Telegram akkauntini bog‘lash** (sayt Profil, ilova «Telegram»): saytdan bir martalik deep-link → botda login yoki
  ro‘yxatdagi telefon (o‘z kontaktini ulashish ham mumkin; parol so‘ralmaydi) → botdagi 6 xonali kod saytga kiritiladi →
  Telegram ID bog‘lanadi. Kod 5 daqiqa, 5 urinish, bir marta; deep-link 15 daqiqa; faqat xeshlar saqlanadi. Bitta Telegram
  — bitta akkaunt. Uzish va almashtirish parol bilan. Bog‘langan akkaunt tasdiqlangan hisoblanadi. Migratsiya 0020.
- `telegram_outbox` — botlarning o‘z xabarlari (masalan, «muvaffaqiyatli ulandi») bot jarayoni orqali, qayta urinish bilan.
- `npm run e2e:telegram` — brauzer sinovi (13 tekshiruv).

### Tuzatildi
- Bosh sahifadagi 3D gerb GPU’siz kompyuterda sahifani 6–7 soniyagacha qotirardi — endi statik gerb.
- Brauzer testlari Chromium 153 da «still loading» bilan to‘xtardi — `e2e/lib/settle.mjs` DevTools protokoli orqali.
- `.env.example` ga kalit yozilsa `npm run dev` va `npm run tekshir` ogohlantiradi (qiymatni chiqarmaydi).
- `deploy/backup.sh` bajariladigan (+x).

## 2026-11-12 — ULTIMATE COMPLETE MASTER PROMPT: yangi modullar sayt, Telegram va mobil ilovada

Commit’lar: `289afb5`, `d09bdd9` (backend), `3f088b6` (sayt), `acb7e90` (Telegram), `0c22ecc` (mobil), `f84eb53` (QR,
eksport, tariflar). Migratsiyalar **0017–0019** — faqat qo‘shuvchi (jadval/ustun/enum qiymati qo‘shiladi, hech narsa
o‘chirilmaydi); 0019 mavjud sertifikatlarga raqam beradi (sinab ko‘rildi: eski yozuvlar 1001, 1002…).

### Qo‘shildi
- **Imtihon va testlar** (sayt, ilova; botda ro‘yxat va natija): 4 xil savol, taymer, avtosaqlash, server baholaydi,
  qisqa javobni qo‘lda baholash, urinishlar, ota-ona natijani ko‘radi.
- **Kutubxona** (sayt, bot — fayl chatga, ilova — 2 daqiqalik havola `POST /api/library/:id/ticket`), **onlayn darslar**
  (haqiqiy havola), **karta orqali to‘lov** (chek → ADMIN tasdig‘i yoki sabab bilan rad; sayt, ADMIN boti, ilova),
  **ota-onaning bog‘lanish arizasi** (ADMIN tasdig‘i bilan).
- **SUPER_ADMIN**: sozlamadan yaratiladigan platforma egasi, panel (holat, maktab arizalari, xavfsizlik, monitoring),
  **platforma Telegram boti** (faqat sozlangan chat, bog‘langan faol egasi, ikkinchi «Ha», sabab bilan rad etish).
- **Ochiq sahifalar**: Biz haqimizda, Imkoniyatlar, Narxlar (bazadan), Savol-javob, Aloqa, Maxfiylik, Shartlar, Maktabni
  ulash arizasi; sitemap yangilandi.
- **Jurnal**: «Erta ketdi» + izoh, chorak/yarim yillik/yillik baho, o‘zgartirish sababi. **Bildirishnoma sozlamalari**.
- **Sertifikat raqami va QR tekshiruvi** (`/verify/…`, qisqa ism, `noindex`, ulashish to‘xtatiladi).
- **Eksport XLSX/CSV**: foydalanuvchilar (parolsiz), jurnal baholari va davomati; formula zararsizlantiriladi; audit.
- **Tariflarni tahrirlash**: narx, nom, muddat (1–36 oy), imkoniyatlar ro‘yxati.
- **Til tanlash**: uz-Latn; boshqa tillar «Tez orada qo‘shiladi». **Liquid Glass** uslubi (`glass.css`, `modules.css`).
- Mobil ilova: testlar, onlayn darslar, kutubxona, karta to‘lovi (`expo-document-picker`), farzandning testlari va
  darslari, bildirishnoma sozlamalari, til ekrani, jurnalda «Erta ketdi» + izoh, platforma egasining bosh sahifasi.
- Testlar: `platform-bot.test.ts`, `modules-bot.test.ts`, `modules.test.ts` (yangi holatlar); `e2e/modules.mjs`
  (`npm run e2e:modules`), `e2e/mobile-web.mjs` (`npm run e2e:mobile`).

### Tuzatildi
- Platforma boti tasdiqlashda tugma bosilishiga ikki marta javob berardi — Telegram ikkinchisini rad etgani uchun
  «allaqachon hal qilingan» ogohlantirishi egasiga ko‘rinmasdi (yangi bot testi topdi).
- Kutubxona kartasida fayl hajmi «NaN MB» ko‘rinardi (noto‘g‘ri maydon nomi) — E2E skrinshotidan topildi; endi E2E har
  ekranda «NaN/undefined/null» yo‘qligini tekshiradi.
- Liquid Glass kartalaridagi `transform-style: preserve-3d` sabab, egilgan (hover) kartaning ichidagi tugma bosilmasdi —
  320 px’da «Guruhlar» oynasi ochilmadi (`e2e:groups` regressiyasi topdi; Chromium 3D tekisligini tugmadan ustun
  hisoblardi). `preserve-3d` olib tashlandi — `e2e:groups` yana 114/114.
- Bosilgan tugma oq fonda oq yozuv bo‘lib ko‘rinmasdi: holat filtrlari («Yangi»), jurnalda «Erta ketdi» va **«1» bahosi**
  (oxirgisi avvaldan bor edi). Endi har bosilgan tugmaning rangi bor; E2E bosilgan tugma va tanlangan tab kontrastini
  (≥ 3:1) tekshiradi — tuzatishsiz 2 ta xato (1,0:1) topdi, tuzatish bilan 0.
- Ma’muriyatning «Obuna va to‘lovlar» sahifasida «qo‘lda tasdiqlash yo‘q» degan eskirgan matn — karta o‘tkazmalari
  qo‘lda tekshirilishi to‘g‘ri yozildi.

### Qilinmagan (halol)
- Ko‘p maktabli rejim (tenant, `school_id`), guruh arxivi, chat, push, ovozli AI, Face ID (faqat hujjatda), tarjimalar.

## 2026-11-11 — To‘liq audit (ULTIMATE MASTER PROMPT, 1-bosqich) va birinchi xavfsiz tuzatishlar

### Hujjatlar
- **`AUDIT.md`** (oldingi `REPOSITORY_AUDIT.md` o‘rnida): topshiriqning har bir bo‘limi bo‘yicha holat (WORKING / PARTIAL /
  NOT_IMPLEMENTED / NEEDS_SECURITY_REVIEW), 165 API yo‘li, baza jadvallari solishtiruvi, xatolar guruhlari, eng muhim
  10 muammo. Yangi: **`ARCHITECTURE.md`**, **`KNOWN_ISSUES.md`**, **`IMPLEMENTATION_PLAN.md`** (10 bosqich va kerakli
  qarorlar), **`PROGRESS.md`**. README: hujjatlar havolalari, hosting (Replit Secrets) nomlari jadvali, Replit holati
  (halol: sozlanmagan, sinalmagan), holat tekshiruvi.

### Qo‘shildi
- **`GET /health`** (va kengaytirilgan `GET /api/health`): baza, AI, Telegram, sozlamalar — qiymatlarsiz. AI va Telegram
  holati faqat haqiqiy natijadan (oxirgi javob yoki tekshiruv; bot jarayonining o‘z hisoboti) — kalit yozilgani «ok»
  emas. Production’da `PUBLIC_ORIGIN` yo‘q bo‘lsa — `missingConfig` da nomi. Baza ishlamasa HTTP 503; eski `ok`/`db`
  maydonlari saqlangan (launcher’lar, Docker health check).
- **Kirish auditi:** kirish (sayt / ilova) va mavjud hisobga noto‘g‘ri urinish (login, sabab, IP) audit jurnaliga yoziladi;
  noma’lum login va yozilgan matn saqlanmaydi; noto‘g‘ri urinish yozuvi javobni kechiktirmaydi (javob vaqtidan hisob borligi
  bilinmasin). Audit jurnalida «Kirish» bo‘limi, foydalanuvchining «Faollik tarixi»da o‘z kirishlari.
- **`/robots.txt`, `/sitemap.xml`** (`PUBLIC_ORIGIN` dan mutlaq manzillar, faqat ochiq sahifalar; `/app`, `/api`, `/setup`
  indekslanmaydi) va **Open Graph** teglari.
- Hosting qo‘llanmalaridagi nomlar qabul qilinadi: `TELEGRAM_USER_BOT_TOKEN` → `TELEGRAM_BOT_TOKEN`, `APP_BASE_URL` →
  `PUBLIC_ORIGIN`, `WEBHOOK_SECRET` → `TELEGRAM_WEBHOOK_SECRET`. Platforma egasining boti (`TELEGRAM_ADMIN_BOT_TOKEN`) hech
  qachon maktab ma’muriyatining boti (`BOT_ADMIN_TOKEN`) sifatida olinmaydi.

### Tuzatildi
- **Groq API kaliti** monitoringga saqlanadigan xato matnlarida odatiy bo‘lmagan joyda (masalan, so‘zga yopishgan) kelsa
  niqoblanmasdi: serverning o‘z sirlari ro‘yxatida yo‘q edi (test tuzatishsiz yiqilishi tekshirildi).

## 2026-11-05 — Bepul AI kaliti, `./kalit.sh`, `npm run hammasi`, 5-bot (yordam boti)

### Qo‘shildi
- **Bepul kalit bilan «Ziyo».** Yangi xizmat **Groq** (`GROQ_API_KEY`, bepul model `openai/gpt-oss-120b`; faqat savol-javob,
  PDF/rasm importini o‘qimaydi). Google AI Studio’ning bepul **Gemini** kaliti to‘g‘ri tushuniladi: bepul limit tugashi
  endi «hisobda pul yo‘q» yoki «sozlamada muammo» emas — foydalanuvchiga «hozir band, taxminan N soniyadan so‘ng» yoki
  «bugungi limit tugadi — ertaga» deyiladi, administratorga «Bepul tarif limiti (daqiqalik/kunlik) tugadi — … dan so‘ng
  tiklanadi; ko‘proq kerak bo‘lsa …». Limit tugasa Gemini avval o‘zining **zaxira bepul modeliga** (`GEMINI_FALLBACK_MODEL`,
  standart `gemini-3.5-flash-lite`) o‘tadi — savolda ham, PDF importida ham; bepul tarifi yo‘q model («limit: 0») — «bu
  model bepul tarifda yo‘q, bepul modelni tanlang». Xizmat server turgan mamlakatdan ishlamasa — shuni aytadi («kalit
  noto‘g‘ri» emas). Groq’ning daqiqalik token limitiga sig‘maydigan uzun suhbatda eng eski xabarlar tashlab qayta
  so‘raladi; bir necha soniyalik limit bir marta kutib o‘tiladi (foydalanuvchi to‘xtatsa — darhol to‘xtaydi).
- **AI sozlamalari sahifasida** har bir xizmat uchun: kalit qayerdan olinadi (havola), nimasi bepul, xizmat shartlari
  (Gemini API — 18 yoshdan kattalar uchun; bepul tarifda matnni Google o‘qishi mumkin). «Ulanishni tekshirish» javob
  zaxira bepul modeldan kelganini aytadi.
- **`./kalit.sh`** (Git Bash) — AI kalitlari (Gemini, Groq, Claude, ChatGPT) va Telegram bot tokenlarini kiritish: yozganda
  ko‘rinmaydi, avval xizmatning o‘zida tekshiriladi (modellar ro‘yxati / Telegram getMe — bepul, hech narsa sarflanmaydi),
  so‘ng joyida yoziladi: kalit bor bo‘lgan har bir faylda (fayllar bir-biriga zid bo‘lmaydi), yo‘q bo‘lsa `server/.env`
  (yo‘q bo‘lsa `.env`), tokenlar — `bot/.env`; boshqa sozlamalar va izohlar o‘zgarmaydi, avval `data/env-backups` ga nusxa.
  Boshqa xizmatning kaliti, bo‘sh joyli kalit, bir xil token ikki joyda — rad etiladi. Ekranga faqat yashirilgan ko‘rinish.
- **`npm run hammasi`** — bitta buyruq: baza + API + sayt + Telegram botlar + **mobil ilova (Expo)**. Ilova kutubxonalari
  yo‘q bo‘lsa o‘rnatadi, API ni Wi-Fi tarmog‘iga ochadi, ilovaga shu kompyuter API manzilini beradi, ramkada QR kod chizadi
  (Expo Go bilan skanerlanadi). Wi-Fi yo‘q yoki o‘rnatish muvaffaqiyatsiz bo‘lsa — sababini aytadi, sayt va botlar
  ishlayveradi. Ctrl+C hammasini, Expo’ni ham to‘xtatadi.
- **5-bot — yordam boti.** To‘rttala rolning o‘z boti bo‘lsa, `TELEGRAM_BOT_TOKEN` endi bo‘sh turmaydi: hisob qanday
  ochiladi, saytga kirish, parolni tiklash, Telegramni ulash, rol botlariga havolalar, maktab aloqalari. Saytdagi ulash
  kodini unga yuborsangiz, o‘sha kod bilan to‘g‘ri rol botini ochadigan tugma beradi (hisobni rol boti ulaydi). Maktab
  yozuvlarini ko‘rsatmaydi, guruhlarda jim. `/health`, `npm run dev` ramkasi va `npm run tekshir` uning holatini ko‘rsatadi.

- **Tayyor ishga tushirish fayllari** (Git Bash’da `./fayl.sh` yoki Windows’da ikki marta bosish): **`./sayt-bot.sh`** —
  sayt va Telegram botlar bitta oynada (= `npm run dev`), **`./hammasi.sh`** — yana mobil ilova bilan (= `npm run hammasi`).
  Ikkalasi Node.js’ni tekshiradi, kutubxonalar yo‘q yoki eskirgan bo‘lsa o‘zi o‘rnatadi, PostgreSQL o‘rnatishni talab
  qilmaydi; xato bilan to‘xtasa oyna yopilib ketmaydi. Alohida `./sayt.sh`, `./bot.sh`, `./ilova.sh` — avvalgidek.
- **ZIP’lar nomi:** `28-maktab-hammasi` (hammasi; ichida `28-maktab/`), yangi **`28-maktab-sayt-va-bot`** (sayt + botlar,
  ilovasiz — `./sayt-bot.sh` bilan), alohida `28-maktab-sayt`, `28-maktab-bot`, `28-maktab-ilova`. Hammasini
  `npm run package:apps` yig‘adi. Bot va ilova yonidagi sayt papkasini yangi nomlar bilan ham (eski nomlar bilan ham) topadi.

### Tuzatildi
- `scripts/check-pdf.ts`: Groq kaliti bo‘lsa uni Gemini deb hujjat o‘qitishga urinardi — endi «hujjat o‘qimaydi» deydi.
- Kalit tekshiruvi va importda bepul tarif limiti xatolari pul/sozlama xatosi deb ko‘rsatilardi.

### Testlar
- Unit/API: Groq adapteri (oqim, tokenlar, xatolar, limitlar, kutish, uzun suhbatni qisqartirish), Google’ning bepul limit
  javoblari (daqiqalik, kunlik, «limit: 0»), zaxira bepul model (savol va PDF), mamlakat cheklovi, `kalit.test.ts` (14:
  `scripts/lib/keys.mjs`, launcher buyruqlari va `./kalit.sh` o‘zi), yordam boti (5), faqat bepul kalitlar bilan sayt (5).
- E2E: `e2e:bots` — besh bot (yordam boti kodni rol botiga yo‘naltiradi), `e2e:ai` — brauzerda faqat bepul kalitlar
  (zaxira model, Groq javobi, «ertaga» xabari); `./kalit.sh` + `npm run hammasi` — psevdo-terminalda (QR kod, Expo
  manifest va Android bundle’dagi API manzili, Ctrl+C).

## 2026-11-04 (kechqurun) — NEXT-GEN P0: barqarorlik

Repository auditi va P0 holati: `REPOSITORY_AUDIT.md` (2026-11-11 dan — `AUDIT.md`).

### Qo‘shildi
- **Server ishlamaganda sayt qulamaydi:** kirgan foydalanuvchi kirish sahifasiga otilmaydi — «Server bilan aloqa yo‘q»
  ekrani (sababi oddiy so‘zlarda, «Qayta urinish», har 15 soniyada o‘zi tekshiradi); kirish sahifasida ogohlantirish;
  502/503/504 javoblari «server javob bermayapti» deb tushuntiriladi; server qaytsa ochiq sahifa o‘zi tiklanadi.
- **Fon vazifalari holati:** monitoring sahifasida «Fon vazifalari va kirish» — har bir vazifaning oxirgi ishlashi,
  davomiyligi va xatosi (sirlardan tozalangan), «Ziyo» savollari navbati, faol sessiyalar va faol administratorlar;
  bot `/health` ham vazifalarni ko‘rsatadi. Sekin vazifa ustma-ust ikki marta ishlamaydi.
- **`npm run env:yangila -- PAPKA`** — boshqa nusxadagi `.env` qiymatlarini fayllarni almashtirmasdan olib kiradi:
  qiymat joyida yoziladi, izohlar va boshqa sozlamalar saqlanadi, bo‘sh qiymat mavjudini o‘chirmaydi, namunadagi
  qiymatlar olib kirilmaydi, avval `data/env-backups/<vaqt>/` ga nusxa; sayt va botni turli bazaga ajratadigan
  o‘zgarish rad etiladi; `--faqat-korsat` — faqat ko‘rsatadi. Ekranga faqat sozlama nomlari chiqadi.
- `npm run tekshir`: bir nom bir necha `.env` faylida har xil qiymat bilan yozilgan bo‘lsa (qaysi dastur qaysi
  faylnikini olishi bilan), sayt va bot uchun bir xil bo‘lishi shart sozlamalar farq qilsa — xato; dasturlar
  o‘qimaydigan nomlar (`ANTROPIC_API_KEY` kabi). `npm run dev` ham bunday farq borligini aytadi.
- **Bitta bot — bitta polling jarayoni (shu baza).** Ikkinchi bot jarayoni o‘sha tokenni ulamaydi, sababini aytib
  kutadi va birinchisi to‘xtasa 10 soniya ichida o‘zi ulanadi (PostgreSQL advisory lock; jarayon o‘lsa ham bo‘shaydi,
  yo‘qolgan kompyuterni server ~1 daqiqada sezadi). Kutayotgan jarayon saytdagi «Tizim holati»ni buzmaydi. Avval ikki
  jarayon Telegram’da navbatma-navbat 409 olib, odamlarga qaysidir biri javob berardi.
- Testlar: `env-docs.test.ts` (har bir sozlama hujjatlangan, ortiqcha nom va sir yo‘q), `env-merge.test.ts` (11),
  `polling-lock.test.ts` (3), monitoring testi; `e2e:bots` ga ikki jarayon bosqichi; brauzer E2E
  `npm run e2e:resilience` (server o‘chiq/qaytdi, ochiq oqim bilan SIGTERM).

### Tuzatildi
- **«Ziyo» javobi ko‘rinmay qolardi (sayt va mobil ilova).** Yangi suhbatning birinchi savolida javob tez tugasa yoki
  internet sekin bo‘lsa, savol ko‘rinib, javob sahifa qayta yuklanmaguncha chiqmasdi: suhbatning birinchi yuklanishi
  javob saqlanishidan oldin boshlanib, keyin kelardi va javobdan keyingi yangilashni «yutib» yuborardi. Endi tugagan
  javobdan keyin suhbat serverdan albatta qayta so‘raladi. AI E2E endi shu holatni ataylab yaratadi (sekin tarmoq +
  o‘ylaydigan model): tuzatishsiz yiqiladi, tuzatish bilan o‘tadi. (Bu muhitda AI E2E 7 marta ishga tushirilganda 5 tasida
  shu sabab bilan yiqilgan edi.)
- Dasturlar o‘qiydigan 14 ta sozlama (`AI_TIMEOUT_MS`, `DB_POOL_MAX`, `M28_SETUP_CODE`, `TELEGRAM_API_ROOT` …) hech bir
  `.env.example` da yo‘q edi — hujjatlandi.

## 2026-11-04 (kech) — `.env` va ishga tushirish

### Tuzatildi
- **`DATABASE_URL: hali namunadagidek (USER:PASSWORD)`.** `.env.example` fayllaridagi namuna qatori endi `#` bilan yopiq
  (nusxa olinsa xato bermaydi). `npm run dev` namuna qatorini e’tiborsiz qoldirib ichki PostgreSQL’ni ishlatadi va qaysi
  faylda ekanini aytadi; `./sayt.sh` va `./bot.sh` bunday (yoki bazasiz) faylda PostgreSQL ma’lumotlarini so‘raydi /
  saytdan oladi, boshqa sozlamalar saqlanadi. Xato matni ham nima qilishni aytadi.
- `npm run dev` xulosasidagi AI qatori endi har bir xizmatning **haqiqiy** javobini ko‘rsatadi (masalan «Claude ✗ Hisobda
  mablag‘ … tugagan · ChatGPT ✓»), avval esa kalit yozilgan bo‘lsa ✓ qo‘yardi.
- Google AI Studio’ning yangi «AQ.» kalitlari Gemini kaliti sifatida taniladi va loglarda yashiriladi.
- `npm run dev` botga saytning AI kalitlari, modellari va `TEMP_PASSWORD_DAYS` ni beradi (botga yuborilgan PDF/rasm ham
  zaxira AI bilan o‘qiladi); bot ishga tushganda `[bot] PDF/rasm importi: …` qatorini yozadi.

### Qo‘shildi
- Xotira tashxisi: `npm run tekshir` va `npm run dev` RAM (jami/bo‘sh), Node.js arxitekturasi (32-bit ogohlantirish) va
  loyiha OneDrive ichida ekanini ko‘rsatadi; «out of memory / Zone Allocation failed» bo‘lsa — sababi va qadamlar.
  `NODE_OPTIONS` qo‘shilmadi (bu xatoni tuzatmaydi).

## 2026-11-04 — 4-bosqich yakuni

### Qo‘shildi
- **PDF/rasm importida AI zaxirasi.** Avval Claude; u o‘qiy olmasa — admin paneldagi tartib bo‘yicha ChatGPT (OpenAI
  Responses API: `input_file`/`input_image`, qat’iy JSON sxema, `store: false`), keyin Gemini (`generateContent`,
  `inlineData`, `responseSchema`). Bitta adapter tizimi (`packages/core/src/ai/extract-providers.ts`), har bir urinish
  AI monitoringiga yoziladi. Oldindan ko‘rishda qaysi AI o‘qigani va avvalgilari nima sababdan o‘qiy olmagani
  (ma’muriyat uchun tushunarli sabab: kalit, limit, server…) ko‘rsatiladi; hammasi o‘qiy olmasa — har birining sababi
  bilan xato. Yangi sozlamalar: `OPENAI_EXTRACT_MODEL`, `GEMINI_EXTRACT_MODEL`.
- **AI o‘qigan qatorlar faqat tasdiq bilan saqlanadi:** saytda «Har bir qatorni asl hujjat bilan solishtirdim» belgisi,
  botda «Asl hujjat bilan solishtirdim — saqlash» tugmasi; server `reviewed`siz `409 ai_review_required` qaytaradi.
- **Vaqtinchalik parol muddati:** `TEMP_PASSWORD_DAYS` (standart 7). Muddati o‘tgan parol bilan kirish — aniq xabar
  (faqat parol to‘g‘ri bo‘lsa). Migratsiya `0016_temp_password_expiry` (faqat ustun qo‘shadi).
- **Qo‘lda yaratishda avtomatik login:** login bo‘sh qolsa keyingi bo‘sh `familiya.ism` beriladi (bir vaqtda
  yaratilganda ham takrorlanmaydi); forma saqlashdan oldin qaysi login berilishini ko‘rsatadi
  (`GET /api/admin/users/login-suggestion`).
- **O‘quvchilar ro‘yxati PDF:** butun maktab / sinf / guruh / qidiruv, faolsizlantirilganlar ixtiyoriy, ustunlar
  tanlanadi; maktab nomi, sana, «1 / N» sahifa raqamlari, har sahifada sarlavha; parol eksport qilinmaydi; audit.
  `GET /api/admin/students/export.pdf`.
- Testlar: `ai-extract.test.ts` (8), `credentials.test.ts` (5), `student-export.test.ts` (4), `features.test.ts` ga AI
  tasdig‘i; brauzer E2E `npm run e2e:phase4` (26 tekshiruv).

### O‘zgardi
- `./bot.sh` (Git Bash): avval **bitta bot tokenini** so‘raydi — hamma rollar uchun bitta bot (`TELEGRAM_BOT_TOKEN`);
  har bir rolga alohida bot faqat «h» desangiz. Avval faqat rol tokenlarini so‘rardi va umumiy token bilan har safar
  qayta so‘rardi. Bitta token ikki joyga yozilsa rad etiladi (o‘z botlari Telegram’da to‘qnashmasligi uchun). Bot
  sozlamasiga saytning AI kalitlari, modellari va `TEMP_PASSWORD_DAYS` o‘tadi.
- Import tarixi har bir import holati o‘zgarganda yangilanadi (avval «AI o‘qimoqda» qo‘lda yangilamaguncha qolardi).
- Bot import hisobotida ham qaysi AI o‘qigani va qaysilari o‘qiy olmagani yoziladi.
- `docker-compose.yml`: bot konteyneriga import uchun zaxira AI kalitlari va `TEMP_PASSWORD_DAYS` uzatiladi.
- Hujjatlar: login qoidalari, vaqtinchalik parol, login ma’lumotini yetkazish tavsiyasi, PDF eksport, yangi sozlamalar.
- `npm run tekshir:pdf -- hujjat.pdf` — PDF/rasmni har bir kalitli AI bilan alohida, haqiqiy API orqali o‘qib ko‘rsatadi
  (bazaga yozmaydi); AI o‘qish formati sof modulga ajratildi (`ai/extract-format.ts`).

## 2026-11-03 — import xavfsizligi, guruhlar, narxlar
- `011abc1` Importni orqaga qaytarish (oldindan natija, bitta tranzaksiya, ishlatilgan narsa saqlanadi), oldindan
  ko‘rishda qatorni tuzatish va chiqarib qo‘yish, ishlatilmagan hisobni xavfsiz o‘chirish.
- `11311e5` Guruh bo‘linishlari: sinfning har bir bo‘linishida o‘quvchi bitta guruhda.
- `0165cf2` Sinf guruhlari: guruh fanlari, bitta vaqtda guruh darslari, guruhni taniydigan import.
- `d9c09ed` Yangi narxlar, 3 kunlik bepul tarix, har kungi zaxira nusxa va tiklash sinovi.
- `f5f41bd` Jonli yangilanish (SSE), xatolar monitoringi, yuklama sinovi.

## 2026-10-31 — Premium, SMS, Ziyo rollar bo‘yicha
- `7f883cf` «Ziyo» rollar bo‘yicha: o‘qituvchiga test va topshiriq qoralamasi, ota-onaga natijalar tushuntirishi.
- `32bb1fb` Premium obuna (Payme/Click) va ota-ona uchun jonli joylashuv (rozilik bilan).
- `4820af2` Akkauntni SMS kod bilan tasdiqlash (Eskiz.uz).
- `d2ba61d` Direktor himoyalangan sozlamadan, ichki parolsiz.
- `503670b`, `484b544` Bitta Telegram bot hamma rollar uchun; uchta AI provayder.

## 2026-10-30 — JSX sayt va `npm run dev`
- `0e23b9f` Sayt React JSX ga o‘tkazildi.
- `24d7b13` Birinchi administrator brauzerda (`/setup`, bir martalik kod).
- `8366076`, `a134591` `npm run dev`: baza, API, sayt va botlar bitta buyruq bilan (Windows ham).

## 2026-10-20 … 10-22 — asosiy platforma
- `3473606` Bot, sayt+API va umumiy core alohida paketlar; alohida Docker image’lar.
- `c2c7717` Sayt: import, qo‘ng‘iroqlar jadvali, mavzular va PDF, javoblar va tekshirish, sertifikatlar, hisobotlar.
- `3c3c4ea`, `dcdb00d` Telegram botlar va ularning E2E sinovi.
- `b181026`, `0452f1e` Server: fayllar, mavzular, javoblar, sertifikatlar, import, hisobotlar va PDF; testlar.
- `b5c5bcd`, `c1184be` Git Bash (Windows) uchun `./sayt.sh`, `./bot.sh`, `./ilova.sh`.
- `bba4522` Platforma tiklandi (yetkazilgan ZIP holati).
