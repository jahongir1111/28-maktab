# Funksiyalar holati (FEATURE_STATUS)

Yangilangan: 2026-yil 1-dekabr. Dalillar — `TEST_REPORT.md` dagi haqiqatan ishga tushirilgan testlar. Topshiriq
bo‘limlari bo‘yicha modullar holati (WORKING / PARTIAL / NOT_IMPLEMENTED): `AUDIT.md`.

| Belgi | Ma’nosi |
|---|---|
| **VERIFIED** | avtomatik test **va** brauzer/E2E sinovi bilan tasdiqlangan |
| **TESTED** | unit/API testi bor va o‘tadi |
| **IMPLEMENTED** | kod bor, alohida avtomatik testi yo‘q |
| **PARTIAL** | bir qismi bor |
| **BLOCKED** | kod tayyor, lekin bu muhitda haqiqiy tashqi servis bilan sinab bo‘lmaydi (kalit/token/kassa yo‘q) |
| **NOT IMPLEMENTED** | yo‘q |

«Lokal o‘rinbosar» — tashqi servis API’sining formatini aynan gapiradigan test serveri (TEST-ONLY kalitlar bilan).
U kodning to‘g‘ri so‘rov yuborishi va javobni to‘g‘ri o‘qishini tekshiradi, lekin haqiqiy servisning o‘zini emas.

## Kirish, hisoblar, parollar

| Funksiya | Holat | Dalil |
|---|---|---|
| Kirish (sayt cookie, mobil bearer token), chiqish | VERIFIED | API testlari, `e2e:web`, smoke |
| Kirish auditi: kirish (sayt / ilova), mavjud hisobga noto‘g‘ri urinish (login, sabab, IP; javobni kechiktirmaydi); noma’lum login va yozilgan matn saqlanmaydi; «Faollik tarixi», audit jurnalida «Kirish» bo‘limi | TESTED | `health.test.ts` (sign-in audit) |
| Birinchi administrator brauzerda (`/setup`) | VERIFIED | `setup.test.ts`, `npm run dev` E2E |
| Direktor sozlamadan (ichki parolsiz) | TESTED | `director.test.ts` |
| Login qoidasi `familiya.ism`, takrorlanmasligi (import va qo‘lda, bir vaqtda ham) | VERIFIED | `credentials.test.ts`, `e2e:phase4` |
| Maktab login qoidasini tanlaydi: `familiya.ism` / `ism.familiya` (import, qo‘lda, taklif; mavjudlari o‘zgarmaydi) | VERIFIED | `student-accounts.test.ts`, `units.test.ts`, `e2e` live |
| O‘quvchilar uchun umumiy boshlang‘ich parol: faqat xesh, vaqtinchalik, birinchi kirishda almashtiriladi, o‘ziniki qilib bo‘lmaydi; varaqa/CSV’da «umumiy parol» | VERIFIED | `student-accounts.test.ts`, `e2e` live (sayt: administrator kompyuter + telefon, o‘quvchi telefon) |
| Hali kirmagan o‘quvchilarga qo‘llash: umumiy parol + avtomatik loginlarni yangi qoidaga o‘tkazish (o‘z paroli va qo‘lda yozilgan login tegilmaydi; platforma bo‘yicha noyob) | VERIFIED | `student-accounts.test.ts`, `e2e` live |
| Vaqtinchalik parol: tasodifiy, faqat scrypt xeshi, bir marta ko‘rsatiladi | VERIFIED | `credentials.test.ts`, `e2e:phase4` |
| Birinchi kirishda parolni almashtirish (serverda majburiy) | VERIFIED | `credentials.test.ts`, `e2e:web` |
| Vaqtinchalik parol muddati (`TEMP_PASSWORD_DAYS`) | VERIFIED | `credentials.test.ts`, `e2e:phase4` (telefon, tungi rejim) |
| Administrator parolni ko‘rmaydi, faqat tiklaydi (sessiyalar yopiladi) | VERIFIED | `credentials.test.ts`, `e2e:web` |
| Ota-ona farzandining loginini ko‘radi, parolini — yo‘q | TESTED | `credentials.test.ts` |
| Ishlatilmagan hisobni o‘chirish; ishlatilganini rad etish | VERIFIED | `import-rollback.test.ts`, `e2e:import`, `e2e:phase4` |
| SMS bilan tasdiqlash (Eskiz) | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Eskiz) | `verification.test.ts`, `sms.test.ts`, `e2e:premium` |
| Parolni o‘zi tiklash (SMS/Telegram) | NOT IMPLEMENTED | — |
| Administratorlar uchun 2 bosqichli kirish | NOT IMPLEMENTED | — |
| Direktor/administrator huquqlarini ajratish | NOT IMPLEMENTED | — |

## Import va eksport

| Funksiya | Holat | Dalil |
|---|---|---|
| Excel/CSV import: oldindan ko‘rish → tasdiqlash, bitta tranzaksiya | VERIFIED | API testlari, `e2e:web`, `e2e:import`, bot E2E |
| Qatorni tuzatish / chiqarib qo‘yish | VERIFIED | `import-correction.test.ts`, `e2e:import` |
| Orqaga qaytarish (rollback) | VERIFIED | `import-rollback.test.ts`, `e2e:import` |
| Guruhlarni import qilish | VERIFIED | `import-groups.test.ts`, `e2e:groups` |
| PDF/rasm — AI zaxirasi (Claude → ChatGPT → Gemini) | VERIFIED (lokal o‘rinbosar) · **BLOCKED (haqiqiy API — kalit yo‘q)** | `ai-extract.test.ts`, `features.test.ts`, `e2e:phase4` |
| AI o‘qigan qatorlar faqat «asl hujjat bilan solishtirdim» tasdig‘i bilan saqlanadi | VERIFIED | `features.test.ts` (409), `e2e:phase4`, bot test |
| Xatolar hisoboti (XLSX/CSV) | VERIFIED | API testlari, `e2e:web` |
| Login varaqalari (PDF, 1 soat) | VERIFIED | API testlari, `e2e:web` |
| O‘quvchilar ro‘yxati PDF (sinf/guruh/qidiruv, ustunlar, parolsiz) | VERIFIED | `student-export.test.ts` (1 200 o‘quvchi ham), `e2e:phase4` |
| Hisobotlar PDF (o‘quvchi, fan, sinf, maktab) | VERIFIED | API testlari, `e2e:web` |
| Eksport XLSX/CSV: foydalanuvchilar (faqat ma’muriyat, parolsiz), jurnal baholari va davomati (o‘z o‘qituvchisi); formula zararsizlantiriladi; audit | VERIFIED | `modules.test.ts`, `e2e:modules` (yuklab olingan fayl tekshirildi) |

## O‘quv jarayoni

| Funksiya | Holat | Dalil |
|---|---|---|
| Sinflar, fanlar, biriktiruvlar | VERIFIED | API testlari, `e2e:web` |
| Guruhlar va bo‘linishlar (guruh darslari bitta vaqtda) | VERIFIED | `groups.test.ts`, `e2e:groups` |
| Dars jadvali, qo‘ng‘iroqlar, smenalar, ziddiyatlar | VERIFIED | API testlari, `e2e:web`, `e2e:groups` |
| Uy vazifasi, javob yuklash (rasm/PDF), tekshirish | VERIFIED | API testlari, `e2e:web`, bot E2E |
| Baholar, davomat | VERIFIED | API testlari, `e2e:web`, bot E2E |
| Mavzular va PDF materiallar | VERIFIED | API testlari, `e2e:web` |
| Sertifikatlar | VERIFIED | API testlari, `e2e:web` |
| Sertifikat raqami (№1001…) va QR orqali ochiq tekshiruv (`/verify/…`, qisqa ism, ixtiyoriy, to‘xtatiladi) | VERIFIED | `modules.test.ts`, `e2e:modules`; QR kod OpenCV bilan dekodlandi |
| Onlayn testlar/imtihonlar: 4 xil savol, taymer, avtosaqlash, server baholaydi, qisqa javobni qo‘lda baholash, urinishlar soni | VERIFIED | `modules.test.ts`, `e2e:modules`, `e2e:mobile`, `modules-bot.test.ts` |
| Testlar fayldan (DOCX/PDF/XLSX/CSV/TXT, 10 MB, 100 savolgacha): format baytlardan aniqlanadi, yaroqsiz fayl aniq sabab bilan rad etiladi, har savol tekshiriladi, ko‘rib chiqish va tuzatish, DOCX rasmlari savolda (faqat ruxsati borga) | VERIFIED | `test-file.test.ts`, `exam-import.test.ts`, `e2e:exam-files` |
| Skanerlangan PDF (matn qatlamisiz) — AI o‘qiydi, har javob o‘qituvchi tasdig‘ini kutadi | TESTED (AI o‘rinbosari) · BLOCKED (haqiqiy AI kaliti) | `test-file.test.ts` |
| Testni rejalashtirish: sana, boshlanish vaqti (Toshkent, server vaqti), davomiylik; boshlanguncha yopiq, vaqtida ochiladi, tugaganda o‘zi yopiladi; sinfga xabar, Telegram «YANGI TEST REJALASHTIRILDI» / «TEST VAQTI O‘ZGARDI» | VERIFIED (Telegram — lokal o‘rinbosar) | `exam-import.test.ts`, `e2e:exam-files`, `e2e:modules` |
| Ilovada test javoblari telefonda saqlanadi (internet uzilsa ham), qayta ulanganda yuboriladi; natija xabari urinish sahifasini ochadi | VERIFIED (Expo web eksporti) | `e2e:mobile` |
| «Test boshlandi» va tugash oldidan eslatma (topshirmaganlarga) — sayt/ilova va Telegram, faqat test sinfi yoki guruhi, har kishiga bir marta | VERIFIED (Telegram — lokal o‘rinbosar) | `exam-notices-premium-web.test.ts`, `e2e:all-bots` |
| Testning standart davomiyligi — ADMIN belgilaydi (faylda yozilmagan bo‘lsa ishlatiladi) | VERIFIED | `exam-notices-premium-web.test.ts`, `e2e:premium` |
| O‘quvchi statistikasi (dinamika) | PARTIAL | o‘rtacha baho va davomat foizi bor |
| Ma’muriyat davomat statistikasi (dinamika) | PARTIAL | sinflar bo‘yicha foiz (maktab hisoboti) |

## Aloqa, AI, integratsiyalar

| Funksiya | Holat | Dalil |
|---|---|---|
| E’lonlar, bildirishnomalar, jonli yangilanish (SSE) | VERIFIED | `realtime.test.ts`, `e2e:web` |
| Ota-ona ↔ o‘qituvchi xabar almashish | NOT IMPLEMENTED | 5-bosqich, 5.4 |
| «Ziyo» (Claude, ChatGPT, Gemini, Groq, zaxira, limit) | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy API — bu muhitdan Google va Groq’ga ulanib bo‘lmaydi) | `ai.test.ts`, `ai-admin.test.ts`, `ai-roles.test.ts`, `e2e:ai` |
| «Ziyo» bepul kalit bilan: Gemini bepul limitlari (daqiqalik/kunlik/«limit: 0») to‘g‘ri xabar bilan, zaxira bepul model, Groq | VERIFIED (lokal o‘rinbosar Google/Groq javob formatida) · BLOCKED (haqiqiy bepul kalit) | `ai.test.ts`, `ai-extract.test.ts`, `ai-admin.test.ts` (faqat bepul kalitlar), `e2e:ai` 5-bo‘lim (brauzer) |
| Groq: uzun suhbat daqiqalik token limitiga sig‘masa eski xabarlar tashlanadi; qisqa limit kutiladi | TESTED | `ai.test.ts`, `ai-admin.test.ts` |
| `./kalit.sh`: yashirin kiritish, xizmatda tekshirish, joyida yozish, nusxa, rad etishlar | VERIFIED | `kalit.test.ts` (bash skriptning o‘zi ham), `./kalit.sh` + `npm run hammasi` psevdo-terminal E2E |
| Telegram bot (hamma rollar, polling/webhook) | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `bots.test.ts`, `e2e:bots`, `e2e:ai` |
| 5-bot — yordam boti (to‘rttala rol boti bo‘lsa): yordam, hisob, kirish, kodni rol botiga yo‘naltirish | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `bots.test.ts` (5), `e2e:bots` (besh bot), `npm run hammasi` E2E |
| Bitta bot — bitta polling jarayoni (shu baza): ikkinchisi kutadi, birinchisi to‘xtasa o‘zi ulanadi | VERIFIED | `polling-lock.test.ts`, `e2e:bots` (ikki haqiqiy jarayon) |
| «Ziyo»: yangi suhbatdagi javob sekin tarmoqda ham darhol ko‘rinadi (sayt) | VERIFIED | `e2e:ai` (sekin tarmoq + sekin model ataylab; tuzatishsiz yiqiladi) |
| «Ziyo»: xuddi shu tuzatish mobil ilovada | TESTED (kod) · BLOCKED (qurilma) | `tsc`; telefon yo‘q |
| AI kalitlari panel orqali (shifrlangan, darhol tekshiriladi, rad etilgani saqlanmaydi; faqat «…ab12») | VERIFIED (lokal o‘rinbosar) | `ai-policy.test.ts` |
| Pullik provayder faqat ma’muriyat tasdig‘i bilan (`paid_confirm_required`) | VERIFIED | `ai-policy.test.ts` |
| Limit tugasa — keyingi provayder javob beradi, platforma egasiga kuniga bir xabar (2026-12-16 gacha — 28-maktab direktoriga) | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Gemini/Groq kaliti yo‘q) | `ai-policy.test.ts` |
| Maktab AI qoidalari: yoqish/o‘chirish, rollar, kunlik limitlar (sayt, ilova, Telegram — serverda) | VERIFIED | `ai-policy.test.ts`, bot `ai-jobs` |
| AI 1 oylik sinov, qatnashchilar, hisobot (jurnaldan), 👍/👎 | VERIFIED | `ai-policy.test.ts` |
| Qaror A/B — faqat sinovdan keyin, tasdiq bilan; B: Premium yoki ma’muriyat bergan AI ruxsati; avtomatik to‘lov yo‘q | VERIFIED | `ai-policy.test.ts` |
| Jonli efir: «Qurilmalar» (kamera/mikrofon/karnay), davomiylik, tik/yotiq, «Ulanishni tekshirish» | VERIFIED (haqiqiy LiveKit + Chromium soxta qurilmalar) · BLOCKED (haqiqiy telefon/noutbuk) | `e2e:live-media` 54, `live.test.ts` |
| Jonli efir TURN/TLS (faqat 443 ochiq tarmoqlar) | NOT IMPLEMENTED | KI-52 |
| Ilova Wi-Fi’dagi kompyuter-serverni o‘zi topadi (manzil o‘zgarsa qayta) | IMPLEMENTED (tsc, JS to‘plami) · BLOCKED (haqiqiy telefon) | `docs/ILOVA.md` |
| Ilova o‘zini yangilaydi: APK serverga qo‘yiladi, ilova taklif qiladi, Android o‘rnatadi (bitta bosish) | VERIFIED (server) · BLOCKED (haqiqiy telefon) | `app-release.test.ts` |
| Telegram orqali tasdiqlash (@user28_cod_bot): bir martalik havola, login/telefon, 6 xonali kod, uzish/almashtirish parol bilan | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `telegram-identity.test.ts`, `account-verify.test.ts`, `e2e:telegram`, `e2e:mobile` |
| Premium faqat @super_adminuz_bot orqali: buyurtma, karta (faqat botda), chek, platforma egasi tasdig‘i / sababli rad (2026-12-16 gacha — ADMIN); shlyuzlar olib tashlangan | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `payments.test.ts`, `premium-bot.test.ts`, `modules.test.ts`, `e2e:premium`, `e2e:modules`, `e2e:mobile` |
| Ota-ona uchun jonli joylashuv (rozilik bilan; 2026-11-17 dan sessiya bilan — pastdagi «Jonli efir…» bo‘limi) | VERIFIED | `location.test.ts`, `e2e:premium`, `e2e:live`, `e2e:mobile` |
| Super Admin paneli (@super_adminuz_bot): foydalanuvchini ichki ID yoki Telegram ID orqali topish (username qabul qilinmaydi), karta, bepul Premium (`ADMIN_GRANTED`), uzaytirish, muddatni o‘zgartirish, sababli bekor qilish, tarix va audit, obunalar, to‘lov arizalari, cheklar, statistika, tariflar, karta, botlar holati | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `premium-admin.test.ts`, `premium-admin-bot.test.ts`, `platform-bot.test.ts`, `e2e:all-bots` |
| Premium amallari ikki marta bajarilmaydi (bir martalik tasdiq kaliti, qulf, to‘lovni qayta tasdiqlab bo‘lmaydi); har amaldan keyin odamga sayt/ilova va Telegram xabari; sayt va ilova bir xil holat | VERIFIED (lokal o‘rinbosar) | `premium-admin.test.ts` (ketma-ket va bir vaqtda), `e2e:all-bots` |
| Sayt va ilovada «Sizning ID raqamingiz» (nusxalash), bepul Premium «administrator bergan» deb, to‘lov summasisiz | VERIFIED | `e2e:premium`, `e2e:mobile`, `e2e:all-bots` (API) |
| Platforma egasi saytda Premium boshqaradi (2026-12-16 dan faqat u; direktor — 403): topish (ism, login, ichki ID, Telegram ID), berish, uzaytirish, muddatni o‘zgartirish, bekor qilish, tarix; har biri sabab va tasdiq bilan, bir marta | VERIFIED | `exam-notices-premium-web.test.ts`, `e2e:premium` (kompyuter va telefon) |
| Ikki bot modeli: @user28_cod_bot (kodlar + hamma rollar) va @super_adminuz_bot; holat har joyda to‘g‘ri | VERIFIED (lokal o‘rinbosar) | `e2e:all-bots` (7a–7c), `npm run dev` ikki bot bilan (`TEST_REPORT.md` §12) |
| Ro‘yxatdan o‘tish sahifasi (`/register`) — haqiqiy yo‘llarga olib boradi | VERIFIED | `e2e:premium` |
| Barcha 6 bot bitta jarayonda; har birining holati alohida (`/health`, `npm run dev` xulosasi, «🤖 Botlar holati»); tokeni yo‘q bot «o‘chiq» | VERIFIED (lokal o‘rinbosar) | `e2e:all-bots`, `npm run dev` hayot sikli sinovi (`TEST_REPORT.md`) |
| Zaxira nusxa va tiklash sinovi | TESTED | `backup.test.ts` |
| Xatolar monitoringi | TESTED | `realtime.test.ts` |

## Jonli efir, ota-onalar majlisi, Premium sinov, jonli joylashuv (2026-11-17, `docs/LIVE.md`)

| Funksiya | Holat | Dalil |
|---|---|---|
| Jonli efir texnologiyasi: LiveKit (WebRTC SFU), server imzolagan 2 soatlik token (host / speaker / viewer), xona maktab bo‘yicha, simulcast + adaptiv sifat, qayta ulanish | **VERIFIED (haqiqiy video va ovoz, Chromium)** — haqiqiy LiveKit 1.13.11 bilan · haqiqiy telefonlarda — sinalmagan | `live.test.ts`, `e2e:live`, **`e2e:live-media` 37/37** (WebRTC statistikasi: kadrlar, ovoz paketlari/energiyasi, rasm bo‘sh emas), TEST_REPORT §23 |
| Zoom’siz: jonli dars va majlis faqat sayt/ilova ichida; yangi darsda tashqi havola (Zoom, Meet…) tanlovi yo‘q, oldingi havolali darslar ishlayveradi | VERIFIED | `e2e:modules` (muharrirda faqat «Jonli darssiz» / «Platformada jonli efir»; oldingi havolali dars «Darsga kirish» bilan) |
| Kompyuterda o‘z jonli efir serveri: `npm run dev` / `telefon` / `hammasi` LiveKit’ni o‘zi yuklaydi (bir marta, SHA-256 tekshiruvi), har safar yangi kalit bilan ishga tushiradi, telefon uchun Wi-Fi manzilida; ilova xonasi uchun sayt o‘zi yig‘iladi; xulosada haqiqiy holat | **VERIFIED** (Linux: `npm run telefon` shu muhitda; Linux va Windows GitHub runner’larida `npm run telefon` / `e2e:live-media` 37/37) · foydalanuvchi kompyuterida — sinalmagan | `scripts/lib/livekit.mjs`, `scripts/dev.mjs`, `livekit-local.test.ts` (13) |
| Telefon Wi-Fi orqali (http): ko‘radi va eshitadi; kamera/mikrofon — faqat https’da (brauzer qoidasi), xona buni ochiq aytadi | VERIFIED (Chromium, http Wi-Fi sahifasi) | `e2e:live-media`, KI-45 |
| VPS o‘rnatuvchisi jonli efirni o‘zi sozlaydi: kalit va sir, `COMPOSE_PROFILES=live`, ufw portlari, `live.<domen>` DNS tekshiruvi, LiveKit javobi | **VERIFIED** (GitHub runner: `server-docker.yml` — LiveKit Caddy orqali, sayt kaliti bilan tekshirdi) · haqiqiy VPS’da — sinalmagan | `deploy/ornatish.sh`, TEST_REPORT §23 |
| O‘qituvchi «Jonli efir» bo‘limi (menyu, `/app/live`; ilovada «Boshqa» → «Jonli efir»): efir rejalashtirish (sinf + qo‘shimcha sinf/guruhlar, sana, vaqt) — saytda va ilovada, boshlash, tugatish, tasdiq bilan bekor qilish | VERIFIED | `live.test.ts`, `e2e:live`, `e2e:mobile` |
| Boshlanishdan oldin eslatma: jonli dars — 10 daqiqa (o‘quvchilar va o‘qituvchi), majlis — 15 daqiqa (ota-onalar, «Bandman» dan tashqari, va o‘tkazuvchi); bir marta, sayt/ilova/Telegram | VERIFIED (Telegram — lokal o‘rinbosar) | `live.test.ts` (2) |
| Efirni faqat tanlangan sinf(lar) o‘quvchilari ko‘radi va kiradi; boshqa sinf — rad | VERIFIED | `live.test.ts`, `e2e:live` |
| Efir boshlanganda o‘quvchining ochiq sahifasi o‘zi xonaga o‘tadi; sayt/ilova/Telegram xabari | VERIFIED (Telegram — lokal o‘rinbosar) | `e2e:live`, `bots` testlari |
| Boshqaruv: mikrofon, kamera, ovoz, to‘liq ekran, ekran ulashish, ulanish holati, «Efirni tugatish» | VERIFIED (kamera o‘chib-yonishi, chat, odamlar soni, tugatish — haqiqiy media bilan) · ekran ulashish — qo‘lda | `e2e:live`, `e2e:live-media` |
| Efirni yozib olish: brauzerda MediaRecorder → 5 s bo‘laklar → takrorga chidamli yuklash → ffmpeg (H.264 MP4 + 360p) → ijro (byte-range) | VERIFIED | `live.test.ts` (haqiqiy VP8/Opus webm), `e2e:live` (soxta kamera bilan to‘liq zanjir) |
| Yozuvga kirish: xodimlar — hammasi; Premium/sinov — yuqori sifat va yuklab olish; Premiumsiz — 360p, 3 kun; keyin Premium sahifasi | VERIFIED | `live.test.ts`, `e2e:live` |
| Yozuvlarni saqlash muddati (ADMIN: dars 90, majlis 60 kun standart), muddati o‘tgani o‘chiriladi; ko‘rish tarixi | VERIFIED | `live.test.ts`, `e2e:live` |
| Jonli efirda kamera (2026-11-25): telefonda old kamera standart, kamerani almashtirish, ruxsat so‘ralishi oldidan izoh; ruxsat rad etilsa / kamera yoki mikrofon yo‘q / band bo‘lsa — aniq xabar va muqobil (faqat ovoz, ko‘ruvchi bo‘lib qolish); boshlovchida har qatnashchining mikrofon/kamera holati | VERIFIED (soxta kamera bilan) · haqiqiy telefon — sinalmagan | `e2e:live-media`, `e2e:live` |
| Yozuvga rozilik: «Yozib olish» har doim tasdiq oynasi, qatnashchilarga 3 soniya oldin ogohlantirish, keyin hamma ekranida doimiy «YOZIB OLINMOQDA»; yozuv saqlanmaguncha «Tayyor» deyilmaydi; sifati, davomiyligi, hajmi, holati | VERIFIED | `live.test.ts`, `e2e:live-media` |
| Yozuvlarni boshqarish (2026-11-25): o‘qituvchi nomini o‘zgartiradi, «Asosiy material» deb belgilaydi (auditoriyaga Premium’siz SD, muddatsiz to‘siqsiz), darsning bir sinf/guruhiga cheklaydi; boshqalar URL taxmin qilsa ham 404; audit | VERIFIED | `live.test.ts` (15), migratsiya `0034` |
| Premium: bir martalik 3 kunlik bepul sinov (kartasiz, avtomatik pullikka aylanmaydi, tugashdan 1 kun oldin ogohlantirish), ikkinchi marta — rad | VERIFIED | `live.test.ts`, `e2e:live`, `e2e:mobile` |
| **Sinf rahbarini o‘qituvchi kartasidan biriktirish** (2026-12-01): sayt «Foydalanuvchilar» → o‘qituvchi ismi yoki «Sinf rahbari» → sinfni tanlash → «Sinf rahbari qilish»; ilova «Hisoblar» → o‘qituvchi → «Sinf rahbari qilish» → sinfni bosish; rahbarlik qilayotgan sinflar ro‘yxati va «Ozod qilish»; sinfda boshqa rahbar bo‘lsa — kim ekanini aytadi va «Almashtirish»ni so‘raydi (server: `409 homeroom_taken`); faqat faol o‘qituvchi; yangi va avvalgi rahbarga xabar (sayt, ilova, Telegram), audit `class.homeroom`; «Sinflar» formasi ham shu qoidada (xabar, audit, faol o‘qituvchi); foydalanuvchilar ro‘yxatida «7-A · sinf rahbari» | VERIFIED | `homeroom-presence.test.ts` (2), `e2e:modules` (sayt: kompyuter + telefon), `e2e:mobile` (ilova ekrani) |
| **«Hozir onlayn»** (2026-12-01): sayt yoki ilovani hozir ochib turgan, kirgan odamlar soni — jonli oqimlardan (taxminsiz); har sahifaning yuqori panelida (hamma rollar, o‘z maktabi), ma’muriyat panelida rollar va sayt/ilova bo‘yicha, platforma egasida maktablar bo‘yicha, ochiq sahifalarda (bosh sahifa, pastki qism) bitta umumiy son; o‘zgarganda ochiq sahifalarga `presence` hodisasi (2 soniyada ko‘pi bilan bir marta) | VERIFIED | `homeroom-presence.test.ts` (2), `route-security.test.ts` (ochiq yo‘l ro‘yxatida), `e2e:modules`, `e2e:mobile`; cheklovlar — KI-61 |
| Ota-onalar majlisi: ADMIN yoki sinf rahbari — sinf, sana, vaqt, mavzu, kun tartibi; taklif faqat sinfning bog‘langan ota-onalariga (sinf, vaqt, mavzu, «Majlisga qo‘shilish»); «Qatnashaman»/«Bandman» (sayt, ilova, Telegram) | VERIFIED (Telegram — lokal o‘rinbosar) | `live.test.ts`, `meetings-bot.test.ts`, `e2e:live`, `e2e:mobile` |
| Majlis boshlanganda avtomatik ochilish; faqat shu sinf ota-onalari kiradi; o‘zgartirish va bekor qilish xabari | VERIFIED | `live.test.ts`, `e2e:live`, `e2e:mobile` (bekor qilish tasdiq bilan) |
| Majlisni yozib olish faqat oldindan aytilganda; kirishda rozilik (rozi — gapiradi, rozi emas — tinglaydi) | VERIFIED | `live.test.ts`, `e2e:live` |
| Qatnashmagan ota-onaga yozuv havolasi, ko‘rmaguncha kuniga bir eslatma, ko‘rgach to‘xtaydi; yozuv faqat shu majlis ota-onalariga, Premium shart emas | VERIFIED | `live.test.ts` |
| Jonli joylashuv: ota-ona so‘rovi → o‘quvchida «Ota-onam joylashuvimni ko‘rishiga ruxsat berish» (profil, har sahifa/ekran tepasida, Telegram) → rozilik, bekor qilish | VERIFIED (Telegram — lokal o‘rinbosar) | `location.test.ts`, `bots.test.ts`, `e2e:live`, `e2e:mobile` |
| GPS aniqligi (2026-12-15): telefonning haqiqiy GPS nuqtasi — «High» aniqlik, qurilma vaqti, yomonroq nuqta yaxshisini bosmaydi; IP taxmini, >1000 m sayt nuqtasi, mock, (0,0), eskirgan nuqta va Telegram statik nuqtasi rad; xaritada koordinatalar, aniqlik doirasi, «Taxminiy hudud», GPS/aloqa/internet holati, oxirgi yangilanish; begona 404, xodimlar 403 | VERIFIED (emulyatsiya qilingan GPS); haqiqiy telefonda — KI-80 | `location-accuracy.test.ts` 7, `location.test.ts`, `bots.test.ts`, `e2e/location-accuracy.mts` 43/43, `fixes.test.mts` |
| **Faqat ota-ona to‘xtatadi** (2026-12-01, rozilik `2026-12`): rozilik qabul qilinishi bilan doimiy ulashish o‘zi yoqiladi; o‘quvchida «To‘xtatish», muddat, rozilikni bekor qilish yo‘q (sayt, ilova, Telegram; server `403 parent_controls`); ota-ona «Ulashishni to‘xtatish» (pauza — nuqta, batareya, Telegram nuqtalari ham) / «Qayta yoqish» / «Kuzatishni butunlay bekor qilish»; o‘quvchi pauzani yoqa olmaydi va kim to‘xtatganini ko‘radi; ilova sayt sessiyasini o‘ziga oladi, tugaganini qayta yoqadi; oldingi roziliklar — o‘quvchi to‘xtata oladi | VERIFIED (server, sayt, ilova web eksporti, Telegram — lokal o‘rinbosar) · BLOCKED (haqiqiy telefon) | `location.test.ts` (5), `school-zone.test.ts` (pauza), `live.test.ts` (oldingi rozilik), `bots.test.ts`, `e2e:premium`, `e2e:live`, `e2e:mobile` |
| **Haqiqiy batareya** (2026-12-01): telefonning o‘z qiymati (`expo-battery`; saytda Battery API, batareyasiz qurilmaning «100%» i yuborilmaydi) har nuqta va fon vazifasi bilan; ota-onada «Zaryad: N%», «Oxirgi ma’lum qiymat — N% (vaqt)», «Batareya holati mavjud emas»; faqat ko‘ra oladigan ota-onaga; faqat oxirgisi | VERIFIED (server, sayt, ilova web eksporti) · BLOCKED (haqiqiy telefon BatteryManager) | `school-zone.test.ts` (batareya), `e2e:premium` («Zaryad: 75%»), `e2e:mobile` («mavjud emas») |
| Telefon 30 daqiqa jim qolsa ota-onaga bir marta «Joylashuv kelmayapti» (oxirgi joy va zaryad vaqti bilan), yana yuborsa qayta qurollanadi; pauzada — yo‘q | TESTED | `school-zone.test.ts` (jim telefon) |
| Ulashish sessiyasi 15 daqiqa – 12 soat (oldingi roziliklar), doimiy ko‘rinadigan chiziq, harakatda yangilanish, GPS/internet/ruxsat holati, eski nuqta jonli emas, faqat oxirgi nuqta, sessiyadan tashqari nuqta rad | VERIFIED (brauzer geolokatsiyasi) · BLOCKED (haqiqiy telefon GPS) | `location.test.ts`, `e2e:live`, `e2e:mobile` |
| «O‘zim to‘xtatmagunimcha» (2026-11-26): muddatsiz ulashish — telefon yuborib turganda tugamaydi (server oxirini surib boradi, fon vazifasi ham), ilova qayta ochilganda/telefon qayta yonganda fon yuborish o‘zi qayta yoqiladi (o‘quvchi tanlagan bo‘lsa), to‘xtatilsa ota-onaga xabar; rozilik berilgach ilova va sayt joylashuv ruxsatini darhol so‘raydi | VERIFIED (server, sayt) · IMPLEMENTED (ilova: `tsc`, `expo export`) · BLOCKED (haqiqiy telefon) | `school-zone.test.ts`, `e2e:premium` (+20) |
| **Maktab hududi** (2026-11-26, 2026-12-01 da qayta qurildi): administrator xaritada markaz + radius (50–5000 m), vaqt va hafta kunlari, o‘zgarishlar tarixi (audit jurnalidan); aniqlik >150 m, chetdagi 25 m va 50 m/s «sakrash» hal qilmaydi; birinchi aniq tashqi nuqta `uncertain` (xabarsiz), ketma-ket ikkinchisi — ishonchli chiqish → **sinf rahbariga** ism, sinf, vaqt, aniqlik, oxirgi yangilanish, chiqish nuqtasi xaritasi va **HA / YO‘Q** (sayt «Hududdan chiqishlar», ilova ekrani, Telegram tugmalari) → ota-onaga PDF §20 matnlari; qaror audit jurnalida (`zone.exit_*`), GPS hodisasi — yo‘q; sinf rahbari yo‘q — ota-onaga darhol, 20 daqiqa javobsiz — bir marta; qaytganda xabar; boshqa o‘qituvchi, direktor — hech narsa; chiqishlar 7 kun. Poligon — yo‘q | VERIFIED (server, sayt, Telegram — lokal o‘rinbosar) · IMPLEMENTED (ilova ekrani: `tsc`, `expo export`) · BLOCKED (haqiqiy telefon GPS) | `school-zone.test.ts` (8), `bots.test.ts`, `e2e:premium` (sinf rahbari sahifasi, HA/YO‘Q, audit), migratsiyalar `0039`, `0040` |
| Ilova yopiq bo‘lsa ham joylashuv (o‘quvchi alohida yoqadi, «Har doim» ruxsati, doimiy bildirishnoma/belgi, sessiya oxirida o‘zi to‘xtaydi; fonda hisob tokeni emas — sessiyaning faqat joylashuv yuboradigan tokeni) | IMPLEMENTED (server tomoni VERIFIED) · BLOCKED (haqiqiy telefon, native yig‘ma) | `live.test.ts` (fon tokeni), `tsc`, `expo config --type introspect`; web eksportda yo‘q (brauzer) |
| «Hozir jonli efir» (2026-11-26): bitta tugma — sinf → efir serverning soati bo‘yicha darhol (sayt va ilova), xona kamera bilan ochiladi (telefonda old kamera, kompyuterda veb-kamera), sinfga bitta xabar, takror bosish o‘sha efirga qaytaradi, faqat sinf o‘qituvchisi | VERIFIED (server) · IMPLEMENTED (sayt build, ilova `tsc`/`expo export`) | `live.test.ts` (+1) |
| Ilovada Wi-Fi (http) serverda ham kamera: xona telefonning o‘zidagi `http://localhost` yo‘naltirgichi orqali (`mobile/modules/m28-local-proxy`, faqat 127.0.0.1) | IMPLEMENTED · CI APK yig‘masi bilan kompilyatsiya · BLOCKED (haqiqiy telefon) | `expo-modules-autolinking resolve`, GitHub `ilova-build.yml` |
| «Ziyo’ni bepul ulash — 3 qadam» (Groq/Gemini kaliti saytdan, server haqiqiy javob bilan tekshiradi, rad etilgan kalit saqlanmaydi, o‘chirilgan bepul xizmat yoqiladi; pullik — yo‘q) | VERIFIED | `e2e:ai` (+1 qadam) |
| Mobil ilova: jonli xona (WebView + bir martalik chipta), majlislar, yozuv pleyeri, Premium sinov, joylashuv, kamera/mikrofon ruxsatlari | VERIFIED (Expo web eksport) · BLOCKED (haqiqiy telefon, native yig‘ma) | `tsc`, `expo export`, `e2e:mobile` |
| Android APK/AAB’ni GitHub Actions’da yig‘ish (`.github/workflows/ilova-build.yml`, imzo kaliti secret’lardan, teg → Release, `main` ga push → APK avtomatik; iOS — EAS orqali) | **VERIFIED** (APK, GitHub runner) · AAB va imzolangan reliz — kalit secret’lari qo‘yilganda · telefonda sinalmagan | GitHub `jahongir1111/28-maktab`: run #1 (PR tekshiruvi) va run #2 (Run workflow → APK, `BUILD SUCCESSFUL in 31m 10s`, `28-maktab-0.1.0-2-sinov.apk`); mahalliy: `actionlint` + `shellcheck`, 6 stsenariy (soxta Gradle), `expo prebuild`, `expo export --platform android` |
| Ilova: kirish oynasida «Server» manzili (internetda faqat https, http faqat shaxsiy tarmoqqa, faqat 28-MAKTAB serveri ekanini tekshirgach saqlanadi), boshqa sayt javob bersa tushunarli xabar; `npm run telefon` — kompyuter bir Wi-Fi’da server bo‘ladi | **VERIFIED** (Expo web eksport, `e2e:mobile` +14 tekshiruv; `npm run telefon` — API tarmoq manzilida javob berdi) · haqiqiy telefonda Wi-Fi orqali — sinalmagan | `mobile/src/lib/server.ts`, `plugins/lan-http.js`, `scripts/dev.mjs --telefon`, TEST_REPORT §22 |
| iPhone: sayt ilova sifatida (PWA — manifest, `apple-touch-icon`, service worker, «Bosh ekranga qo‘shish» yo‘riqnomasi) — foydalanuvchi tanlovi (App Store ilovasi o‘rniga, bepul) | **VERIFIED** (Safari motori — WebKit, GitHub runner, HTTPS) · haqiqiy iPhone’da — sinalmagan (VPS kerak) · fonda joylashuv — iPhone’dagi saytda yo‘q (faqat sahifa ochiq turganda) | `.github/workflows/iphone-safari.yml`: exam-files 61, premium 97, groups 114, telegram 13, web 119, import 37, phase4 26 (TEST_REPORT §21) |
| Serverga (VPS) bitta buyruq bilan o‘rnatish (`deploy/ornatish.sh`) va kompyuterdagi ma’lumotlarni ko‘chirish (`deploy/kochirish.sh`), PostgreSQL 18 Docker’da | **VERIFIED** (GitHub runner, Docker) · haqiqiy VPS/domen — sinalmagan | `.github/workflows/server-docker.yml` run #3: o‘rnatish, kirish (sayt + ilova tokeni), zaxira + tiklash sinovi, ko‘chirish, keyingi tekshiruvlar |
| Bepul server — Oracle Cloud Always Free (Arm, 2 OCPU / 12 GB): qo‘llanma `docs/ORACLE.md`; o‘rnatuvchi Oracle Ubuntu firewall’ida portlarni o‘zi ochadi (hozir va `rules.v4` da), Docker’ni o‘zi o‘rnatadi | **VERIFIED** (GitHub Arm runner `aarch64`: Oracle firewall qoidalari, Docker’siz toza holat → Docker 29.10 o‘rnatildi, butun stek, tashqi mijozdan 443 / 7881 tcp / 3478 udp, zaxira, ko‘chirish) · haqiqiy Oracle hisobi va domen — sinalmagan (foydalanuvchi qiladi, KI-46) | `.github/workflows/server-docker.yml` (`runner`, `oracle_firewall`, `fresh_docker`), TEST_REPORT §24 |
| Tiklangan bazada ilova roli huquqlari o‘zi tiklanadi (`APP_ROLE_SQL`) | VERIFIED | `restore-grants.test.ts`, GitHub Docker sinovi |

## Platforma

| Funksiya | Holat | Dalil |
|---|---|---|
| `npm run dev` (ichki PostgreSQL, migratsiyalar, sayt, API, bot) | VERIFIED | `npm run dev` E2E (23 tekshiruv) |
| `npm run dev`: band portlar (4000, 5173) — bo‘shini o‘zi tanlaydi | VERIFIED | psevdo-terminal E2E (band portlar bilan) |
| `./sayt-bot.sh` (sayt + botlar bitta oynada), `./hammasi.sh` (+ ilova): Node.js tekshiruvi, kutubxonalarni o‘zi o‘rnatish, Ctrl+C | VERIFIED (bu muhitda) · BLOCKED (Windows’da ikki marta bosish) | psevdo-terminal E2E: `28-maktab-sayt-va-bot` ZIP’i noldan (bo‘sh joyli papkada) va to‘liq loyihada |
| ZIP’lar: hammasi, sayt-va-bot, sayt, bot, ilova; yonma-yon ochilganda bot va ilova saytni topadi (Extract All qo‘shaloq papkasi bilan ham) | VERIFIED | `npm run package:apps`, sir skaneri, `find-site` yangi va eski nomlar bilan |
| `npm run hammasi`: sayt + botlar + mobil ilova (Expo) bitta buyruqda, QR kod, ilovaga Wi-Fi’dagi API manzili, Ctrl+C | VERIFIED (bu muhitda) · BLOCKED (haqiqiy telefon) | psevdo-terminal E2E: QR dekodlandi, Expo manifest `hostUri`, Android bundle’da API manzili, API Wi-Fi manzilida javob berdi, Ctrl+C dan keyin portlar bo‘sh |
| Server ishlamaganda sayt: «Server bilan aloqa yo‘q», qayta urinish, o‘zi tiklanadi | VERIFIED | `e2e:resilience` (kompyuter va 320 px) |
| API to‘xtashi (SIGTERM, ochiq jonli oqim bilan) — toza, exit 0 | VERIFIED | `e2e:resilience`, `realtime.test.ts` |
| Health: `/health` va `/api/health` — baza, AI (haqiqiy natijadan), Telegram (bot jarayoni hisobotidan), sozlamalar (faqat nomlar), qiymatlarsiz; baza ishlamasa 503 | TESTED (yangi maydonlar) · VERIFIED (`ok`, `db` — launcher’lar va `npm run dev` E2E) | `health.test.ts` |
| Monitoring — kirish, fon vazifalari, «Ziyo» navbati, AI, bot | VERIFIED | `realtime.test.ts`, smoke (monitoring sahifasi) |
| Fon vazifasi ustma-ust ishlamaydi; xato matnlari sirlardan tozalanadi (serverning o‘z kalitlari, Groq ham) | TESTED | `realtime.test.ts` |
| `robots.txt`, `sitemap.xml` (`PUBLIC_ORIGIN` dan mutlaq manzillar, faqat ochiq sahifalar) | TESTED | `health.test.ts` |
| Open Graph teglari (sarlavha, tavsif, til); `og:image`/`og:url` — yo‘q | IMPLEMENTED | `web/index.html` |
| Hosting qo‘llanmalaridagi nomlar: `TELEGRAM_USER_BOT_TOKEN`, `APP_BASE_URL`, `WEBHOOK_SECRET` | TESTED | `ai.test.ts` (settings names) |
| `.env.example` — har bir sozlama hujjatlangan, sir yo‘q | TESTED | `env-docs.test.ts` |
| `npm run env:yangila` (qiymatlarni almashtirmasdan olib kirish, nusxa, rad etish) | TESTED | `env-merge.test.ts` (haqiqiy buyruq, vaqtinchalik papkalarda) |
| `npm run tekshir`: `.env` fayllari orasidagi zid qiymatlar, noma’lum nomlar | TESTED | `env-merge.test.ts`; TEST-ONLY fayllar bilan qo‘lda ishga tushirildi |
| Migratsiyalar mavjud bazada xavfsiz | VERIFIED | `npm run dev` E2E (0016 qo‘llandi) |
| Telefon, planshet, kompyuter; kunduzgi/tungi rejim | VERIFIED | brauzer E2E’larda 320–1920 px |
| Mobil ilova (Expo): asosiy bo‘limlar + testlar, onlayn darslar, kutubxona, karta to‘lovi, farzand testlari, sozlamalar, platforma egasi | VERIFIED (Expo web eksport, telefon o‘lchamidagi Chromium) · BLOCKED (haqiqiy telefon, native yig‘ma) | `tsc`, `expo export` (android, web), `e2e:mobile` |
| Mobil ilovada javob yuklash, sertifikatlar, mavzular | NOT IMPLEMENTED | 5-bosqich, 5.6 |
| Docker image’lari | BLOCKED | Docker Hub’ga ulanib bo‘lmaydi; `docker compose config` o‘tadi |
| Haqiqiy Windows + Git Bash | BLOCKED | bu muhitda Windows yo‘q |

## Global Super Admin markazi (21-bosqich, 2026-12-08)

| Funksiya | Holat | Dalil |
|---|---|---|
| Boshqaruv markazi: 14 ko‘rsatkich, 14 kunlik grafiklar, salomatlik, 3D yadro (WebGL’siz — CSS), hodisalar, jurnal | VERIFIED | `control-center.test.ts`, `e2e:control-center` (kompyuter, telefon, kunduzgi/tungi) |
| Global qidiruv (Ctrl/⌘ K) va bildirishnomalar markazi | VERIFIED | `e2e:control-center` |
| Arizalar: 5 holat, savol → kuzatish sahifasida javob, rad etish sababi majburiy | VERIFIED | `control-center.test.ts`, `e2e:control-center` |
| Tasdiqlash → maktab + kod → direktorga bir martalik taklif (yoki vaqtinchalik parol) → faollashish | VERIFIED | `control-center.test.ts`, `e2e:control-center`, `e2e:owner` |
| Taklifni SMS/email bilan avtomatik yuborish | NOT IMPLEMENTED | KI-69 (havola nusxasi, Telegram/SMS ilovasi, kuzatish sahifasi) |
| Maktab kartasi: tahrirlash, direktor, to‘xtatish, arxiv (kod bilan) va qaytarish, tarix | VERIFIED | `control-center.test.ts`, `e2e:control-center` |
| Maktabni butunlay o‘chirish | NOT IMPLEMENTED (atayin) | arxiv — ma’lumot saqlanadi (KI-69) |
| Maktab tariflari (qo‘lda qayd, RLS) | VERIFIED | `control-center.test.ts`, `e2e:control-center` |
| Maktab tarifi uchun onlayn to‘lov | NOT IMPLEMENTED | KI-69 |
| AI System Doctor: 10 soha, sabab va qadamlar, ball, katalog tuzatishlari (sinov → tasdiq → qo‘llash → qayta tekshirish → audit) | VERIFIED | `control-center.test.ts`, `e2e:control-center` |
| AI’ning dastur kodini o‘zi tuzatishi | NOT IMPLEMENTED (atayin) | KI-68 |
| AI chat (bepul AI yoki qoidalar, shaxsiy ma’lumotsiz) | VERIFIED | `control-center.test.ts`, `e2e:control-center` |
| Sahifa tezligi o‘lchovi (brauzer → «Sekin sahifalar») | VERIFIED | `control-center.test.ts`, `e2e:control-center` (204) |
| Maktab rangi (sayt kabineti) · mobil ilova va PDF’da | VERIFIED · PARTIAL | `branding.test.ts`, `e2e:control-center` · KI-70 |

## Premium, to‘lovlar va AI provayderlari — faqat platforma egasida (29-bosqich, 2026-12-16)

| Funksiya | Holat | Dalil |
|---|---|---|
| Bitta platforma kartasi (`platform_payment_settings`, 0048): bot, sayt va buyurtma bir joydan o‘qiydi; har maktab o‘quvchisi botda egasining kartasini ko‘radi; 28-maktab kartasi o‘zi ko‘chiriladi | VERIFIED (lokal; saytda 2026-12-16 joylandi: karta ko‘chdi, to‘lov o‘chiq — egasi yoqadi) | `multi-school.test.ts`, `payments.test.ts`, `e2e:premium`, `e2e:modules`, `e2e:all-bots` |
| To‘lov arizalari, chek, karta, tariflar, to‘lovlar, obunalar, integratsiyalar, Premium boshqaruvi, AI provayderlari va kalitlari — faqat SUPER_ADMIN; direktor menyusida yo‘q, server 403 | VERIFIED | `route-security.test.ts`, `multi-school.test.ts`, `ai-admin.test.ts`, `exam-notices-premium-web.test.ts`, `e2e:premium`, `e2e:ai` |
| Yangi chek haqida xabar va botdagi tasdiqlash — faqat egasiga (direktorga emas) | VERIFIED (Telegram — lokal o‘rinbosar) | `payments.test.ts`, `premium-bot.test.ts`, `e2e:all-bots` |
| Direktorda — maktabning o‘z «AI qoidalari» (yoqish, rollar, limitlar, sinov) | VERIFIED | `ai-policy.test.ts`, `e2e:premium` |
| Pulni qaytarish (karta orqali to‘lov): sabab + «kartaga qaytarildi» belgisi, Premium darhol to‘xtaydi, to‘lovchiga sayt va bot xabari, tarix va audit, bir marta | VERIFIED (saytda) · NOT IMPLEMENTED (botda tugma — KI-88) | `payments.test.ts`, `e2e:premium` |
| Payme/Click pulini qaytarish | atayin yo‘q — to‘lov tizimining o‘zida (KI-88) | — |

## ULTIMATE prompt modullari (2026-11-12)

| Funksiya | Holat | Dalil |
|---|---|---|
| Kutubxona: qidiruv, filtr, PDF, auditoriya (hamma / o‘quvchilar / o‘qituvchilar / sinf) | VERIFIED | `modules.test.ts`, `e2e:modules`, `modules-bot.test.ts` (fayl chatga), `e2e:mobile` (2 daqiqalik havola) |
| Onlayn darslar — o‘qituvchining haqiqiy havolasi (Zoom/Meet/Teams/Jitsi), holatlar | VERIFIED | `modules.test.ts`, `e2e:modules`, `e2e:mobile`, `modules-bot.test.ts` |
| Onlayn darslar (2026-11-13): video yuklash (MP4/WebM, oqim bilan diskka, turi mazmunidan, hajm va joy chegarasi), YouTube / video havola, mavzu va bob, materiallar (PDF/Word/PowerPoint/Excel/rasm, makrosli fayl rad) | VERIFIED | `online-lessons.test.ts` (9), `e2e:modules` (saytdan yuklash) |
| Dars sahifasi va pleer: saytda o‘z pleeri (Range 206/416), ilovada expo-video (qisqa muddatli havola), YouTube ichki oynada; holat va tugma serverda (Asia/Tashkent) | VERIFIED (Chromium, Expo web eksport) · BLOCKED (haqiqiy telefon) | `online-lessons.test.ts`, `e2e:modules` (video o‘ynaydi, 206), `e2e:mobile` (ilova pleeri, bildirishnoma darsni ochadi) |
| Ruxsatlar: o‘quvchi — o‘z sinfi/guruhi, ota-ona — tasdiqlangan farzandi, o‘qituvchi — o‘z darslari, ma’muriyat — hammasi; video va materiallar ham shu tartibda | VERIFIED | `online-lessons.test.ts` |
| Video kutubxona: qidiruv, fan/sinf/o‘qituvchi/sana/holat filtri, saralash, sahifalash | VERIFIED | `online-lessons.test.ts`, `e2e:modules` |
| Telegram «ONLAYN DARS»: sinf o‘quvchilari va (ixtiyoriy) ota-onalar; 50 MB gacha MP4 — video, aks holda havola; takrorlanmaydi, qayta urinish | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `e2e:bots` (yangi qadam), `modules-bot.test.ts`, `online-lessons.test.ts` |
| Zaxira: video darslar standart kunlik arxivga kirmaydi (`BACKUP_VIDEOS`) | VERIFIED | `backup.test.ts` |
| Karta orqali to‘lov (§21): chek → ADMIN tasdiqlaydi / sabab bilan rad etadi; ikki marta tasdiqlanmaydi | VERIFIED (sayt, bot, ilova) | `modules.test.ts`, `e2e:modules`, `e2e:mobile`, `modules-bot.test.ts` |
| Ota-onaning bog‘lanish arizasi (§17) — faqat ADMIN tasdig‘i bilan, ism bo‘yicha avtomatik emas | VERIFIED | `modules.test.ts`, `e2e:modules`, `e2e:mobile` |
| Jurnal: «Erta ketdi» + izoh, chorak/yarim yillik/yillik baho (bittadan), o‘zgartirish sababi | VERIFIED | `modules.test.ts`, `e2e:modules`, `e2e:mobile` |
| Bildirishnoma sozlamalari (Telegramga qaysilari) | VERIFIED | `modules.test.ts`, `e2e:mobile` |
| SUPER_ADMIN (platforma egasi): panel, maktab arizalari, xavfsizlik, monitoring; maktab ma’lumotlariga kirmaydi | VERIFIED | `modules.test.ts`, `e2e:modules`, `e2e:mobile` |
| Platforma Telegram boti: faqat sozlangan chat va bog‘langan faol egasi; ikkinchi «Ha»; sabab bilan rad etish | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `platform-bot.test.ts` |
| Rol botlarida: testlar, onlayn darslar, kutubxona, Premium holati; ADMIN botida karta to‘lovlari | VERIFIED (lokal o‘rinbosar) · BLOCKED (haqiqiy Telegram) | `modules-bot.test.ts` |
| Maktab arizasi (ochiq sahifa) → egasi tasdiqlaydi (maktab yaratiladi, hali faol emas) | VERIFIED | `modules.test.ts`, `multi-school.test.ts`, `e2e:modules`, `platform-bot.test.ts` |
| Arizada barcha davlatlar (2026-12-15): 250 ta ISO 3166-1, bayroq, nom, telefon kodi, uz/ru/en va kod bo‘yicha qidiruv, klaviatura, telefonda pastki oyna; telefon kodi davlatga moslashadi; `country_code` + nom bazada; eski forma ishlaydi | VERIFIED | `application-country.test.ts`, `country.test.ts`, `e2e/apply-country.mts` 27/27 |
| Ochiq sahifalar: About, Features, Pricing (narxlar bazadan), FAQ, Contact, Privacy, Terms (matn — beta) | VERIFIED | `e2e:modules` |
| Ochiq yangiliklar va tariflar platforma egasi kirganida ham asosiy maktabniki (`inPublicSchool`), kirgan foydalanuvchi javobi keshlanmaydi (2026-12-10) | VERIFIED | `public-site.test.ts` (rls va forced) |
| Ziyo AI ovozli o‘qish: har AI javobida bitta tugma (kutish → o‘qish → to‘xtatish → qayta), bir vaqtda bitta ovoz, gapni ajratish, Markdown/kod/havola o‘qilmaydi, til va ovozni aniqlash (uz-Latn/uz-Cyrl/ru/en), «Ovoz sozlamalari» (tezlik, balandlik, ovoz, til, kod); Ziyo chati, AI Control Center, Ziyo material (2026-12-10) | VERIFIED (sayt) · NOT_IMPLEMENTED (mobil ilova) | `web speech-text.test.mjs` (9), `e2e/voice-reader.mts` (37), `e2e/control-center.mts` |
| «Eng katta administrator bilan aloqa» (direktor, o‘qituvchi, o‘quvchi, ota-ona): 12 tur, mavzu, matn, rasm/hujjat, raqam (#1001…), holatlar, «o‘qildi», «Qayta yuborish» (takrorsiz), «Maktab nomidan», bildirishnoma, jonli yangilanish, ovozda tinglash; faqat yozgan odam va egasi ko‘radi (2026-12-15) | VERIFIED (shu muhit) · saytga — v27 | `support.test.ts` (6, RLS + forced), `e2e/support.mts` (82) |
| Global Support Center (SUPER_ADMIN): holat bo‘limlari va sonlari, qidiruv (maktab, ism, ID, #raqam), filtrlar (maktab, tur, muhimlik, sana), muhimlik, ichki izoh, javob bilan holat, «AI tahlil» (bepul AI, faqat qoralama), oldingi murojaatlar, menyu nishonchasi, audit (2026-12-15) | VERIFIED (shu muhit) · saytga — v27 | `support.test.ts`, `e2e/support.mts` |
| Tarjima qilingan sahifa (Chrome «Tarjima», kengaytmalar) yiqilmaydi — `dom-guard.js` (2026-12-10) | VERIFIED | `e2e:smoke` («translated login page») |
| Tarifni tahrirlash: narx, nom, muddat, imkoniyatlar (§20.1) | VERIFIED | `modules.test.ts`, `e2e:modules` |
| Tillar (2026-11-25): dunyo tillari katalogi — 265 ta BCP 47 til (yozuv va mintaqa variantlari alohida: uz-Latn/uz-Cyrl/uz-Arab, kaa, pt-BR/pt-PT, zh-Hans/zh-Hant…; nomi, avtonim, o‘zbekcha nomi, LTR/RTL). Ma’muriyat istalganini yoqadi («Maktab va sozlamalar» → «Tillar», qidiruv bilan; to‘liq tarjima qilinmaganini ogohlantirib), har kim profilida tanlaydi (sayt «Profil», ilova «Til», botlar `/til`) — tanlov serverda va qurilmada. **O‘zbekcha (lotin)** — manba, **Ўзбекча (кирилл)** — butun interfeys imlo qoidalari bilan; boshqa tillar — tarjima paketlari (en, ru, ar — «avtomatik», to‘liq emas): tarjimasiz matn o‘zbekcha (lotin) qoladi va tilning holati foiz bilan ko‘rsatiladi (manba / avtomatik / tekshirilgan / to‘liq emas). RTL (arabcha, forscha…): sahifa o‘ngdan chapga, menyu o‘ngda. Sana, son, valyuta — Intl. Qidiruv kirill ↔ lotin | VERIFIED | `server i18n.test.ts` (7), `languages.test.ts` (4), `bots.test.ts` (inglizcha menyu), `e2e:i18n` 28/28 |
| Tarjimalarni boshqarish (platforma egasi, «Tarjimalar»): har matn va tarjimasi, saralash (tarjima qilinmagan / avtomatik / tekshirilgan, sayt / ilova / bot / server), tahrir, «Tekshirildi», tahrirni qaytarish, AI bilan 40 tadan to‘ldirish («avtomatik»; AI sozlanmagan bo‘lsa aytadi), JSON paket eksporti; audit | VERIFIED (lokal o‘rinbosar AI) · BLOCKED (haqiqiy AI kaliti yo‘q) | `server i18n.test.ts`, `e2e:i18n` |
| Sayt nomi va logotipi: ma’muriyat «Maktab va sozlamalar» → «Sayt nomi va logotip»da o‘zgartiradi; sayt, ilova, ochilish animatsiyasi, brauzer yorlig‘i shu nom va logotipni ko‘rsatadi; standart — «28-Global maktab» va 3D gerb | IMPLEMENTED | `server branding.test.ts`, `e2e:modules` (brand) |
| Google Play versiyasi (AAB, `M28_ANDROID_FORMAT=aab`): o‘z-o‘zini yangilashsiz, yopiq ilovadan joylashuvsiz, tashqi to‘lov yo‘lisiz; store matnlari va rasmlari (`docs/GOOGLE_PLAY.md`) | PARTIAL | `expo config` (Play va APK rejimi) va `expo prebuild` manifesti tekshirildi (ruxsatlar `tools:node="remove"`, joylashuv xizmati olib tashlandi); mobil `tsc`; mobil web e2e 223/0. AAB hali yig‘ilmagan — egasining imzo kaliti (GitHub sirlari) kerak; Play Console’ga yuklanmagan |
| iPhone o‘rnatish fayli (`/api/public/app/iphone.mobileconfig`, web clip) va bosh sahifadagi Android/iPhone kartochkalari | VERIFIED (shu muhit) | `app-release.test.ts` (+2: profil — tur, to‘liq ekran, nom, manzil, PNG belgi, barqaror UUID; nomdagi belgilar qochiriladi), qurilgan serverdan 200 `application/x-apple-aspen-config`, `plistlib` bilan o‘qildi; bosh sahifa skrinshotlari (kompyuter, telefon). Haqiqiy iPhone’da sinalmagan |
| Ko‘p maktab (tenant): `schools`, 50 jadvalda `school_id`, Row Level Security — `m28_app` roli bilan (`rls`) yoki rolsiz umumiy hostingda FORCE RLS + platforma siyosati (`forced`, migratsiya 0044), so‘rov/bot/fon ishi konteksti | VERIFIED | `multi-school.test.ts` (5: API va baza darajasida izolyatsiya), `forced-isolation.test.ts` (4), `multi-school-bot.test.ts`, migratsiya sinovi 0025→0027 16/16 (oldingi relizning ma’lumoti, zaxira + tiklash), bitta maktab rejimi 5/5; butun server · core · bot to‘plami ikki rejimda (superuser — `rls`; oddiy egasi, `CREATEROLE`’siz — `forced`): 301 · 177 · 68; `e2e/control-center.mts` oddiy egasi bilan 77/77 (ariza → taklif → direktor → 2 ta faol maktab) |
| SUPER_ADMIN: maktablar — arizadan yaratish, faollashtirish (birinchi ADMIN, vaqtinchalik parol bir marta), to‘xtatish (sessiyalar o‘chadi), qayta yoqish, rad etish | VERIFIED | `multi-school.test.ts`, `e2e:modules` («Maktablar» sahifasi, yangi maktab ADMIN’i faqat o‘zini ko‘radi) |
| Har maktabga alohida ochiq sayt / domen | NOT IMPLEMENTED | ochiq sayt — 28-MAKTAB’niki (`docs/MULTI_SCHOOL.md`, «Cheklovlar») |
| Guruh arxivi (§11) | NOT IMPLEMENTED | — |
| Chat (2026-11-25): ota-ona ↔ farzandining o‘qituvchisi, xodimlar o‘zaro, ma’muriyat ↔ hamma (o‘quvchida yo‘q); kim kimga yoza olishi serverda har so‘rovda; real vaqt, o‘qildi belgilari, 15 daqiqada o‘chirish, shikoyat (ma’muriyat faqat shu xabarni ko‘radi), Telegram ogohlantirishi va botdan javob, ilovada 3 ekran | VERIFIED | `server chat.test.ts` (5), `bot chat-bot.test.ts` (2), `e2e:chat` 40/40 |
| Chat v2 (2026-12-16): o‘quvchilar (o‘z maktabida: o‘quvchi ↔ o‘quvchi, o‘z ota-onasi, o‘z sinfi o‘qituvchisi, ma’muriyat); ota-ona farzandining xodim bilan yozishmasini faqat o‘qiydi (ikkala tomonga yozuv); guruhlar (egasi/admin, a’zolar, chiqish); sinf chatlari (avtomatik, sinf o‘zgarsa darhol); javob, reaksiya, tahrir (tarix saqlanadi), «men uchun / hamma uchun» o‘chirish, qadash, uzatish, qidiruv, yozmoqda, onlayn/oxirgi marta, yuborildi/yetkazildi/o‘qildi; papkalar, arxiv, ovozsiz, qadash, bloklash; profil (rasm, @username, bio) | VERIFIED | `server chat-v2.test.ts` (10), `chat.test.ts` (5), `e2e:chat` 79/0 |
| Chat media: rasm, GIF, video, dumaloq video, ovozli xabar, PDF/Word/Excel/PowerPoint — mazmuni bo‘yicha tekshiruv, makros/skript rad, joylashuv ma’lumoti olib tashlanadi; faylni faqat suhbat ishtirokchilari ochadi | VERIFIED (rasm, GIF, ovoz — unit; rasm — brauzerda) · TESTED (video, dumaloq video — kod yo‘li, haqiqiy kamera qo‘lda) | `chat-v2.test.ts`, `e2e:chat` |
| «Maxfiy papka» (2026-12-16 kechqurun): tugmasiz — lupani 3 s bosib turish; o‘z paroli (yaratish, ochish, almashtirish, tiklash — Telegram kodi yoki hisob paroli); faqat shu qurilmada ochiladi, o‘zi yopiladi; 3 xato — egasiga va hisob egasiga ogohlantirish, 5 xato — 15 daqiqa qulf; faqat kattalar, o‘quvchili suhbat va sinf chati — hech qachon | VERIFIED (sayt, lokal) · **saytga joylanmagan** (egasining ruxsati kutilmoqda) · Telegram kodining haqiqiy yetkazilishi — BLOCKED (shu muhitda) | `chat-v2.test.ts` (3 test), `e2e:chat` |
| Yosh guruhlari (2–7 va 8–11 alohida; 1-sinfda tengdoshlar chati va sinf chati yo‘q); sinflararo guruh — o‘quvchi so‘raydi, direktor ruxsat beradi; Telegram kabi qidiruv (chatlar, odamlar, xabarlar); maxfiylik sozlamalari («onlayn / oxirgi marta»); iPhone uchun MP4 ovoz | VERIFIED (sayt, lokal) · **saytga joylanmagan** | `chat-v2.test.ts`, `e2e:chat` 96/0 |
| Chat moderatsiyasi: maktab ma’muriyati «Chat shikoyatlari», platforma egasi «Chat moderatsiyasi» (barcha maktablar); faqat shikoyat qilingan xabar va uning fayli (auditli); o‘chirish / yozishni 1–30 kun cheklash / rad etish | VERIFIED | `chat-v2.test.ts`, `e2e:chat` |
| Push-bildirishnomalar, ovozli AI | NOT IMPLEMENTED | — |
| Face ID davomat | NOT IMPLEMENTED (ataylab) | faqat hujjatda; biometrik kuzatuv standart o‘chiq |

## Ultimate Master Prompt (PDF, 2026-12-01) — talablar bo‘yicha xulosa

| Talab (PDF) | Holat | Izoh |
|---|---|---|
| Web platforma, PostgreSQL, yagona backend, ko‘p maktab (§1–5) | DONE | yuqoridagi jadvallar; mamlakat sozlamalari (kod, telefon kodi, vaqt zonasi, valyuta) — PARTIAL (standart Asia/Tashkent, UZS) |
| Tillar (§6) | PARTIAL | uz-Latn va uz-Cyrl to‘liq; boshqa tillar qisman tarjima foizi bilan yoqiladi — PDF «Tez orada» qoidasidan farq, egasi qarori kerak |
| Jonli efir, server yozuvlari, majlis (§12–14) | DONE · BLOCKED (telefon/noutbukda) | haqiqiy LiveKit + Chromium; TURN/TLS — yo‘q (KI-52) |
| Chat (§15) | PARTIAL (2026-12-16) | qilindi: sinf chatlari, guruhlar, o‘quvchi chatlari, media, maxfiy chat, moderatsiya; yo‘q: Stories (KI-89), maktablararo direktor guruhlari (KI-90), GIF qidiruvi (KI-91), ilovada yangi ekranlar (KI-92) |
| Bog‘lash (§16), bildirishnoma/deep link (§17) | DONE · PARTIAL | push — yo‘q (Firebase kaliti kerak) |
| Joylashuv, geofence, sinf rahbari HA/YO‘Q, batareya (§18–21) | DONE · BLOCKED (telefon) | 2026-12-01 bosqichi; poligon — yo‘q |
| Ziyo AI (§22), Premium (§23), ikki bot (§24) | DONE · BLOCKED (haqiqiy kalit/Telegram bu muhitda) | lokal o‘rinbosarlarda to‘liq |
| Kutubxona (§25) | PARTIAL | page-flip reader, bookmark, sevimlilar, reading_progress — yo‘q |
| Testlar, import/export (§26–27) | DONE | |
| Davomat, Face ID (§28) | DONE · Face ID — ataylab yo‘q | biometrika faqat alohida rozilik bilan bo‘lishi kerak |
| Sertifikat QR, backup, monitoring (§29) | DONE | |
| Android APK (§30) | PARTIAL | CI’da yig‘iladi; haqiqiy telefonda sinov, push, ilovada fayl yuklash/sertifikat/mavzular — yo‘q |
