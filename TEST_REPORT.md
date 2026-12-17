# Test hisoboti (TEST_REPORT)

Sana: 2026-yil 4-noyabr (oxirgi bo‘lim — 49, 2026-12-17). **Bu yerda faqat haqiqatan ishga tushirilgan testlar** — raqamlar dastur chiqishidan olingan.
Ishga tushirilmagan yoki tashqi sabab bilan to‘silgan sinovlar alohida bo‘limda.

Muhit: Linux (2 yadroli virtual mashina), Node.js 22, PostgreSQL 16.15 (testlar), ichki PostgreSQL 18.4 (`npm run dev`),
Chromium (Playwright). Tashqi servislar (Telegram, Claude/ChatGPT/Gemini, Eskiz, Payme, Click) o‘rnida — ularning API
formatini aynan gapiradigan lokal o‘rinbosarlar va TEST-ONLY kalitlar. Haqiqiy talaba ma’lumoti ishlatilmagan.

1–43-bo‘limlar — `docs/archive/TEST_REPORT_ARCHIVE.md` (raqamlar o‘zgarmagan). Bu yerda — 44-bo‘limdan.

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

## 48. Chat ADVANCED: maxfiy papka o‘z paroli bilan, yosh guruhlari, sinflararo guruh ruxsat bilan, Telegram kabi qidiruv (2026-12-16, kechqurun – 2026-12-17)

| Tekshiruv | Natija |
|---|---|
| `server/src/test/chat-v2.test.ts` (15; yangi fixture: 7-A, 6-B, 9-V, 1-A) · `chat.test.ts` (5) | **20/20** (RLS): maxfiy papka — parol yaratish, faqat shu qurilmada ochiq, noto‘g‘ri parol urinishlari va qulf (429), tiklash, parol almashtirish; yosh guruhlari 2–7 / 8–11 va 1-sinf; o‘quvchi guruhi faqat sinfdoshlar bilan, aks holda 409 `needs_permission` → so‘rov → direktor ruxsati; «oxirgi marta» — hech kim |
| forced rejim: chat testlari + `rls-coverage` (`chat_group_requests`) + `route-security` | **27/27** |
| `npm test` (RLS) | core **180**, server **336**, bot **68**, web **9**, ilova yordamchisi **1** — 0 xato |
| `npm test -w server` (forced, shared hosting rejimi) | **335 + 1 o‘tkazildi** — 0 xato |
| `npm run build` · `typecheck` · `lint` | PASS · PASS · PASS |
| `e2e:chat` | **96/0**: guruh so‘rovi va direktor ruxsati; maxfiy papka — lupani 3 s bosish, parol yaratish, chatni papkaga ko‘chirish, yopish, qayta ochish, boshqa qurilmada yopiq, papkadan chiqarish; o‘quvchida bosib turish hech narsa ochmaydi |
| `e2e:ai` · `e2e:stack-suites` smoke · modules · mobile · live (31-bosqichdan keyin qayta yurgizildi) | **23/23** · **PASS (108)** · **232/0** · **223/0** · **99/0** — birinchi yurgizishda. Bu muhitda OpenStreetMap xarita plitkalari tarmoqdan bloklangan (403) — natijaga ta’sir qilmadi |
| Skrinshotlar (`e2e/shots/chat/`) | ko‘rib chiqildi: maxfiy papka yaratish (telefon), guruh so‘rovlari (kompyuter) |

Yurgizilmagan: haqiqiy Telegram orqali tiklash kodi yetkazilishi, haqiqiy iPhone’da MP4 ovoz yozish va ijro. Saytga joylanmagan (egasining ruxsati kerak).

## 49. Chat ULTIMATE bo‘shliqlari (31b) va emoji (E) (2026-12-17)

| Tekshiruv | Natija |
|---|---|
| `server/src/test/chat-31b.test.ts` (yangi, 9) · `chat-v2.test.ts` · `chat.test.ts` | **29/29** (RLS): maxfiy papka ichida yangi chat (faqat kattalar); guruh ruxsatlari va rasmi; taklif havolalari (muddat, bekor qilish, qo‘shilishda chat qoidalari); aralash yosh — direktor ruxsati bilan; Xavfsizlik markazi (boshqa qurilma so‘ralmaydi, surat faqat egasiga, har ko‘rish audit, «ko‘rib chiqildi», 30 kunlik tozalash); suratdan voz kechish; login bo‘yicha qidiruv; nofaol akkauntlar; «o‘qildi» — har yangi xabarga bir marta |
| `npm test` (RLS) | core **180**, server **345**, bot **68**, web **9**, ilova yordamchisi **1** — 0 xato |
| `npm test -w server` (forced, shared hosting rejimi) | **344 + 1 o‘tkazildi** — 0 xato |
| `npm run build` · `typecheck` · `lint` | PASS · PASS · PASS (660 fayl) |
| `e2e:chat` (service worker yoqiq — saytdagidek) | **128/0**: «Yangi chat» menyusi (o‘quvchida maxfiy yo‘q), «Yangi maxfiy chat», 3 noto‘g‘ri paroldan keyin ochiq so‘rov (kamera faqat «Ruxsat beraman»dan keyin; «Yo‘q» — hech narsa olinmaydi), «faqat egasi va adminlar yozadi», taklif havolasi (bir marta ko‘rsatiladi), boshqa ota-ona qoida bo‘yicha qo‘shilmaydi, sahifadan chiqqanda papka yopiladi, sinf guruhi, SUPER_ADMIN Xavfsizlik markazi, emoji (Fluent rasm, yolg‘iz emoji — katta) |
| `e2e:ai` · stack smoke · modules · mobile · live | **23/23** · **PASS (108)** · **232/0** · **223/0** · **99/0** |
| 13:03 qo‘shimcha — raqamli kod (D-37): chat unit testlari (yangi: borgan sari uzoqroq qulf) · forced | **30/30** · **30/30** |
| … keyin `npm test` (RLS) · `build` · `typecheck` · `lint` · `e2e:chat` | core **180**, server **346**, bot **68**, web **9**, ilova **1** — 0 xato · PASS · PASS · PASS · **128/0** |
| 13:37–13:38 qo‘shimcha — o‘quvchi papkasi (D-38): chat unit testlari · forced | **31/31** · **31/31**: o‘quvchi kodi va sinfdosh bilan maxfiy chat; o‘qituvchi bilan — yo‘q (yangi ham, ko‘chirish ham); o‘quvchilar guruhi papkaga tushadi, katta odam qo‘shilsa — chiqadi; SUPER_ADMIN ro‘yxati (ism, sinf; xabar matni yo‘q; audit); direktor, o‘qituvchi, o‘quvchi — 403; o‘quvchiga kamera so‘rovi yo‘q |
| … keyin `npm test` (RLS) · `build` · `typecheck` · `lint` · `e2e:chat` | core **180**, server **347**, bot **68**, web **9**, ilova **1** — 0 xato · PASS · PASS · PASS · **131/0** (o‘quvchi: lupa → kod o‘rnatish, sahifadan chiqqach yana kod, «Yangi maxfiy chat — faqat o‘quvchilar bilan»; SUPER_ADMIN: «O‘quvchilar maxfiy papkalari») |
| Stack e2e (smoke/modules/mobile/live) | bu ikki qo‘shimchadan keyin qayta yurgizilmagan (o‘zgarish faqat chat va Xavfsizlik markazida) |
| 14:33 — joylashuv qatori ixcham (D-39): `e2e:location` · `build` · `typecheck` · `lint` | **43/0** · PASS · PASS · PASS (o‘zgarish faqat `web` joylashuv qatori) |

Sinov bilan topilgan va tuzatilgan:
- **«O‘qildi» aylanishi** (30-bosqichdan qolgan): ikki oyna ochiq bo‘lsa, har «o‘qildi» ikkinchi oynada yangisini
  chaqirardi — sessiya daqiqasiga 600 so‘rovdan oshib, 429 olardi. Server faqat yangi xabar bo‘lsa yozadi (D-34), web
  effekti faqat yangi xabar yoki ko‘rinish o‘zgarganda ishlaydi.
- **Yuborish poygasi**: xabar ketayotganda yozilgan keyingi xabar o‘chib ketardi, «Yuborish» o‘rniga chiqqan mikrofon
  bosilardi. Endi maydon darhol bo‘shaydi, xabarlar navbat bilan ketadi, xato bo‘lsa matn qaytadi (D-36).
- **Chiqishda qulf**: alohida Playwright sinovi — `pagehide` dagi keepalive so‘rovi worker’siz darhol keladi (1/1), service
  worker boshqaradigan sahifada esa kelmaydi (0; keyinroq, worker to‘xtaganda keladi), `sendBeacon` ham shunday; worker
  orqali yuborilsa — darhol. Endi so‘rovni worker yuboradi (D-35).
- **Test muhiti**: Playwright/CDP service worker sahifalarida `/api/chat/delivered` (fon tasdig‘i) so‘rovini server 3 ms
  da javob berganidan keyin ham «ochiq» ko‘rsatdi — `settle` bu fon tasdig‘ini kutmaydi (`/api/events` kabi).

Yurgizilmagan: haqiqiy telefonda kamera surati; mobil ilova qismlari (32-bosqich). Saytga joylanmagan (egasining ruxsati kerak).
