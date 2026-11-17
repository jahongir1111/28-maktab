# 28-MAKTAB — ma’lum muammolar va cheklovlar

Sana: 2026-yil 11-noyabr (yangilangan: 17-noyabr). Har bir band kodni o‘qib yoki shu muhitda buyruq ishga tushirib aniqlangan. Yetishmayotgan
katta modullar (multi-school, imtihonlar, i18n…) — `AUDIT.md` 3-bo‘lim va `IMPLEMENTATION_PLAN.md`; bu yerda —
xavfsizlik bandlari, qaror kutayotgan ziddiyatlar, ma’lum kamchiliklar va muhit cheklovlari.

## Xavfsizlik

| ID | Holat | Muammo | Ta’siri | Taklif |
|---|---|---|---|---|
| KI-01 | NEEDS_SECURITY_REVIEW | `server/src/app.ts`: production’da `trustProxy: true` — Fastify `X-Forwarded-For` ning eng chap (mijoz yozishi mumkin bo‘lgan) manzilini oladi | Caddy (Docker) ortida xavfsiz: Caddy kelgan sarlavhaga ishonmay o‘zi yozadi. Lekin proxy’siz production’da (`npm start` to‘g‘ridan-to‘g‘ri internetga) mijoz IP’ni soxtalashtirib IP bo‘yicha cheklovlarni (kirish: 15 daqiqada 8 xato) chetlab o‘tishi mumkin | `TRUST_PROXY` sozlamasi (standart: 1 hop), README’da proxy talabi. Ishlab turgan Docker o‘rnatishiga ta’sir qilgani uchun alohida, testlar bilan (3-bosqich) |
| KI-02 | NEEDS_SECURITY_REVIEW | `npm audit --omit=dev` (ildiz): 4 moderate — `fast-uri` (Fastify JSON sxemasi orqali), `glob`/`minimatch` (`@fastify/static` orqali) | hujum foydalanuvchi bergan URI/glob naqshini talab qiladi; loyihada bunday yo‘l topilmadi | nishonli yangilash + to‘liq regressiya (10-bosqich). `npm audit fix --force` ishlatilmaydi |
| KI-03 | NEEDS_SECURITY_REVIEW | `mobile/`: 16 advisory (6 high, 9 moderate, 1 low). Ko‘pi `@expo/cli`, `@expo/config` (ishlab chiqish vositalari: `zod`, `node-forge`, `glob`). Ilova ichiga tushadigani: `expo-router` → `query-string` → `decode-uri-component` (noto‘g‘ri kodlangan havola bilan DoS) | telefondagi ilovada xavf past (maxsus deep link kerak); vositalar faqat ishlab chiqaruvchi kompyuterida | Expo SDK yangilanishi bilan birga (ba’zisi major versiya talab qiladi); alohida bosqichda, telefonda sinov bilan |
| KI-04 | NOT_IMPLEMENTED | administrator va direktor uchun 2 bosqichli kirish (TOTP) yo‘q | administrator hisobi o‘g‘irlansa — butun maktab ma’lumoti | 3-bosqich |
| KI-05 | PARTIAL | kirish cheklovi (`FailureThrottle`) jarayon xotirasida: qayta ishga tushganda nolga tushadi, bir nechta server nusxasi o‘rtasida umumiy emas | bitta jarayonli o‘rnatishda yetarli | bir nechta nusxa yoki SUPER_ADMIN bilan birga bazaga ko‘chirish |
| KI-06 | NOT_IMPLEMENTED | parolni o‘zi tiklash (SMS/Telegram) yo‘q — faqat administrator tiklaydi | qulaylik; xavfsizlik nuqtai nazaridan zararsiz | 3-bosqich |

## Qaror kutayotgan ziddiyatlar

| ID | Ziddiyat | Hozirgi holat | Kerakli qaror |
|---|---|---|---|
| KI-07 | **YECHILDI (2026-11-12)** — yangi topshiriqning §21 bandi qo‘lda tekshiriladigan karta to‘lovini aniq talab qildi; amalga oshirildi: faqat ADMIN, chek maxfiy, ikki marta tasdiqlanmaydi, har qaror auditda (`modules.test`, `e2e:modules`, `modules-bot.test`). Avvalgi ziddiyat: §19 «karta orqali qo‘lda tekshiriladigan to‘lov, chek yuklash, ADMIN tasdig‘i» ↔ avvalgi qoida: «To‘lov faqat haqiqiy to‘lov tizimi orqali tasdiqlangandan keyin obuna faollashsin. Soxta to‘lov yoki qo‘lda tasdiqlash orqali premium ochilmasin» | Premium faqat Payme/Click serverga tasdiq yuborganda ochiladi; qo‘lda tasdiqlash kodi **yozilmagan** | qaysi qoida amal qiladi? Agar qo‘lda tasdiqlash kerak bo‘lsa — faqat ADMIN, chek fayli maxfiy, ikki marta tasdiqlanmaydi, har qaror auditda (6-bosqich rejasi) |
| KI-08 | §20 «Bot faqat backend API orqali ma’lumot olsin» ↔ bot `packages/core` servislarini to‘g‘ridan-to‘g‘ri chaqiradi | ruxsat tekshiruvlari sayt bilan bir xil kod (`access.ts`), bot bazaga sayt bilan bir xil huquq bilan ulanadi | arxitekturani saqlash tavsiya etiladi (kamroq qism, bir xil qoidalar). HTTP’ga o‘tkazish — katta ish, xavfsizlikka qo‘shimcha foyda bermaydi |
| KI-09 | §9 «Register» ↔ hisoblarni maktab ochadi (soxta yoki begona hisob yo‘q) | o‘zi ro‘yxatdan o‘tish yo‘q | multi-school bilan: maktab **arizasi** (SUPER_ADMIN tasdiqlaydi) — ha; o‘quvchi/ota-onaning o‘zi ro‘yxatdan o‘tishi — tavsiya etilmaydi |
| KI-23 | Chekni kim tasdiqlaydi: oldingi topshiriq «Super Admin» ↔ maktab ADMIN’i ham tasdiqlay olardi | **Hal bo‘ldi (16-noyabr, ULTIMATE prompt §4):** ADMIN o‘z doirasida Premium beradi, uzaytiradi, bekor qiladi — chek tasdig‘i ham ADMIN’da qoladi, Super Admin ham tasdiqlaydi | — |

## Ma’lum kamchiliklar

| ID | Holat | Kamchilik |
|---|---|---|
| KI-10 | YOPILDI (2026-11-12): har o‘quvchi bo‘yicha davomat auditi va baho o‘zgarishi sababi qo‘shildi (`modules.test`). Oldingi holat: PARTIAL | davomat auditi faqat «sana, nechta yozuv» — har bir o‘quvchi bo‘yicha eski → yangi holat yozilmaydi (§11). Baho auditida eski → yangi bor, sabab yo‘q (§17) |
| KI-11 | PARTIAL (2026-11-16: `school_id` qo‘shildi — maktab jurnali faqat o‘z maktabini ko‘radi, platforma hodisalari hech qaysi maktabda emas) | `audit_logs` da `result` ustuni yo‘q (§33) |
| KI-12 | YOPILDI (2026-11-12): nom, muddat, imkoniyatlar ham panelda (`modules.test`, `e2e:modules`). Oldingi holat: PARTIAL | tariflar: panelda faqat narx va yoqish/o‘chirish; muddat, imkoniyatlar, tarix saqlash muddati — kodda (§18) |
| KI-13 | YOPILDI (2026-11-12): XLSX/CSV eksport — foydalanuvchilar, baholar, davomat (`modules.test`, `e2e:modules`). Oldingi holat: NOT_IMPLEMENTED | eksport faqat PDF; XLSX/CSV eksport yo‘q (import xatolari CSV/XLSX — bor) (§16) |
| KI-14 | PARTIAL | `og:image`, `og:url`, `canonical` — mutlaq manzil kerak (`PUBLIC_ORIGIN` HTML’ga qo‘yilishi kerak); hozir yo‘q |
| KI-15 | PARTIAL | `/health` dagi Telegram holati 4 rol botini hisoblaydi; @user28_cod_bot (yordam/kod boti) va @super_adminuz_bot holati — bot jarayonining o‘z `/health` ida (`general`, `platform`), `npm run dev` xulosasida va Super Admin «🤖 Botlar holati»da |
| KI-17 | PARTIAL | mobil ilova uchun fayl havolalari (`POST /api/library/:id/ticket`) server jarayoni xotirasida: bir nechta server nusxasida ishlamaydi (bitta jarayonda yetarli) — KI-05 bilan birga bazaga ko‘chirish |
| KI-18 | NOT_IMPLEMENTED | guruh arxivi (§11), chat, ovozli AI, tarjimalar (uz-Cyrl/ru/en). (Ko‘p maktabli rejim — 2026-11-16 qo‘shildi, `docs/MULTI_SCHOOL.md`) |
| KI-27 | BY DESIGN (2026-11-16) | ko‘p maktab cheklovlari: ochiq sayt va `/setup` — 28-MAKTAB’niki; bitta Telegram akkaunti har botda butun platformada bitta hisobga (ikki maktabdagi farzandlari bor ota-ona bitta ota-ona botida bitta hisobni ulaydi); ota-onani bog‘lash — maktab ichida; platforma botidagi karta menyusi — 28-MAKTAB kartasi; maktabni ma’lumoti bilan o‘chirish yo‘q (faqat to‘xtatish) |
| KI-28 | DECISION (2026-11-16) | AI provayderlari, tartibi va ulanish tekshiruvi butun platforma uchun umumiy (kalitlar platformaniki): ularni faqat 28-MAKTAB ma’muriyati o‘zgartiradi, boshqa maktab ADMIN’i holat va o‘z maktabi sarfini ko‘radi. Platforma egasining sahifasiga ko‘chirish — keyingi bosqich |
| KI-16 | PARTIAL | mobil ilovada hali yo‘q: uy vazifasiga fayl yuklash, sertifikatlar, mavzular/PDF, import, test tuzish, **dars joylash** (o‘qituvchi saytda joylaydi); push-bildirishnomalar yo‘q. (2026-11-12 qo‘shildi: testlar, onlayn darslar, kutubxona, karta to‘lovi, sozlamalar — `e2e:mobile`; 2026-11-13: dars sahifasi va video pleer) |
| KI-19 | BY DESIGN | video serverda qayta kodlanmaydi (transkod yo‘q): o‘qituvchi yuklagan fayl o‘zicha beriladi. Hamma telefon va brauzerda ochilishi uchun **MP4 (H.264 + AAC)** tavsiya; WebM ba’zi qurilmalarda (ayniqsa eski iPhone) ochilmasligi mumkin — pleer buni aniq yozadi va «Qayta urinish» beradi |
| KI-20 | BY DESIGN | Telegram bot 50 MB dan katta faylni yubora olmaydi (Bot API cheklovi): bunday darsda xabar dars sahifasi havolasi bilan boradi (havola matnda doim bor; tugma — `PUBLIC_ORIGIN` haqiqiy domen bo‘lsa: localhost yoki IP manzilni Telegram tugmada qabul qilmaydi) |
| KI-21 | BY DESIGN | onlayn dars videolari kunlik zaxira arxiviga standart kirmaydi (`BACKUP_VIDEOS=false`): saqlanadigan har zaxirada hammasi qayta bo‘lib, diskni to‘ldirishi mumkin edi. Videolarni alohida nusxalang (`UPLOAD_DIR`) yoki `BACKUP_VIDEOS=true` qiling. Fayli yo‘q video so‘ralsa — aniq 404 «Video fayli serverda topilmadi» |
| KI-22 | PARTIAL | `POST /api/lessons/:id/video-ticket` (ilova pleeri havolasi, 4 soat) — KI-17 dagi kabi server jarayoni xotirasida |
| KI-24 | FIXED | Premium’ni boshqarish endi saytda ham bor: «Premium boshqaruvi» (ADMIN va platforma egasi) — topish (ism, login, ichki ID, Telegram ID), berish, uzaytirish, muddatni o‘zgartirish, bekor qilish, tarix; @super_adminuz_bot paneli ham ishlayveradi |
| KI-25 | BY DESIGN | Super Admin paneli bitta chatda ishlaydi (`TELEGRAM_ADMIN_CHAT_ID`) va faqat faol SUPER_ADMIN hisobiga ulangan Telegram akkauntiga javob beradi; bir nechta egasi uchun bir nechta chat — keyin (kerak bo‘lsa) |
| KI-26 | DECISION | ULTIMATE prompt §4: «Yangi ADMIN hisoblari ham obuna tizimida qatnashadi», TEACHER menyusida «Premium». Hozir o‘qituvchi va ma’muriyat Premium’i rol bo‘yicha bepul (berib/olib bo‘lmaydi). Buni ko‘p maktabli bosqichda maktab obunasi (maktab to‘laydi yoki SUPER_ADMIN imtiyoz beradi) sifatida qilish rejalashtirilgan; xodimlardan Premium’ni olib qo‘yish — egasining qarori |
| KI-29 | BLOCKED (2026-11-17) | **Jonli efirning haqiqiy video/ovoz oqimi (WebRTC media) bu muhitda sinalmagan**: LiveKit binari va Docker image’ini yuklab bo‘lmadi (GitHub releases, Docker Hub yopiq); manbadan yig‘ish uchun Go 1.24 bor, lekin `proxy.golang.org` va `sum.golang.org` proxy siyosati bilan yopiq (403) — aylanib o‘tilmadi. Token, huquqlar, xona nomi, webhook imzosi, yozuvning butun zanjiri (brauzer → bo‘laklar → ffmpeg → ijro), majlis va joylashuv — sinalgan. Ochish yo‘llari: claude.ai → Settings → Capabilities’da shu domenlarga ruxsat, yoki `livekit_1.13.11_linux_amd64.tar.gz` ni biriktirish, yoki serverda `docker compose --profile live up -d` dan keyin `docs/LIVE.md` §9 bo‘yicha qo‘lda |
| KI-30 | PARTIAL (2026-11-17, yangilandi) | ilova yopiq bo‘lsa ham joylashuv — **endi bor**, lekin faqat o‘quvchi «Ilova yopiq bo‘lsa ham yuborish» ni yoqsa va telefon «Har doim» ruxsatini bersa; telefon buni doim bildirishnoma/belgi bilan ko‘rsatadi, sessiya tugashi bilan to‘xtaydi (`mobile/src/lib/backgroundLocation.ts`). **Haqiqiy telefonda sinalmagan** (qurilma yo‘q; web eksportda bu imkon yo‘q); native yig‘ma (EAS) va Google Play «Background location» deklaratsiyasi kerak. Saytda (brauzer) — faqat sahifa ochiq turganda |
| KI-31 | PARTIAL (2026-11-17) | efir yozuvi o‘qituvchi (host) brauzerida yoziladi va bo‘laklab yuklanadi: host internetining yuklash tezligiga bog‘liq; host sahifasi yopilsa yozuv yuklangan joyigacha saqlanadi. Server tomonida yozish (LiveKit Egress) — keyingi bosqich (alohida xizmat va resurs talab qiladi) |
| KI-32 | FIXED (2026-11-17) | ilovada efirni rejalashtirish endi bor («Jonli efir» → «Jonli efir rejalashtirish», dars ekranida tasdiq bilan bekor qilish; `e2e:mobile`). Ilovadagi jonli xona WebView ichida ochiladi (iOS 14.3+ WKWebView kamera/mikrofonni qo‘llaydi) — haqiqiy telefonda sinalmagan |
| KI-33 | PARTIAL (2026-11-17) | ilovaning jonli xona chiptasi (`POST /api/live/ticket`, bir martalik) — KI-17 dagi kabi server jarayoni xotirasida: bir nechta server nusxasida ishlamaydi |
| KI-34 | FIXED (2026-11-17 18:05) | GitHub Actions orqali Android yig‘ish **haqiqiy GitHub runner’ida o‘tdi**: `jahongir1111/28-maktab`, run #2 (Run workflow, `apk`) — Gradle 9.3.1, NDK 27.1.12297006 o‘zi o‘rnatildi, `BUILD SUCCESSFUL in 31m 10s`, `28-maktab-0.1.0-2-sinov.apk` (64,9 MB, sinov kaliti), Artifacts’da. Qolgani: APK **haqiqiy telefonda o‘rnatib sinalmagan**; imzo kaliti secret’lari qo‘yilmagan (AAB/Play — kalit bilan); bu muhitdan teg push (`ilova-v*`) va artifact yuklab olish proksi tomonidan 403 — Release’ni foydalanuvchi o‘zi yaratadi. Ogohlantirish: `upload-artifact@v4`, `setup-gradle@v4` Node 20 da yozilgan — GitHub ularni Node 24 da ishga tushiryapti (ishlaydi) |
| KI-35 | OPEN (2026-11-17) | mobil `package-lock.json` (asl ZIP’dan beri): `expo-router` ixtiyoriy peer sifatida `react-native-reanimated` 4.7.1 + `react-native-worklets` 0.13.0 ni o‘rnatadi; Expo SDK 57 kutgani — 4.5.1 / 0.10.1 (`npm ls` — «invalid» peer ogohlantirishi). Ilova kodi ularni ishlatmaydi; native yig‘ma o‘tdi. Telefonda ilova ochilishida xato chiqsa — birinchi gumon shu: `mobile/` da `react-native-reanimated@~4.5.1 react-native-worklets@0.10.1` ni aniq qo‘yib, qayta yig‘ish |

## Muhit cheklovlari (bu muhitda tekshirib bo‘lmaydi)

| Nima | Sabab | Qanday tekshiriladi |
|---|---|---|
| Haqiqiy Telegram | `api.telegram.org` bu muhitdan yopiq; testlarda Bot API’ni aynan gapiradigan lokal o‘rinbosar | foydalanuvchi kompyuterida `npm run tekshir`, keyin botga `/start` |
| Haqiqiy AI (Claude, ChatGPT, Gemini, Groq) | kalit yo‘q, Google/OpenAI manzillari yopiq; testlarda formatlarni aynan gapiradigan o‘rinbosar | «AI sozlamalari» → «Hammasini tekshirish» |
| Eskiz SMS | Eskiz akkaunti va tasdiqlangan shablon kerak | `npm run tekshir`, «Botlar va SMS» → «Ulanishni tekshirish» |
| Ikkala bot haqiqiy Telegram’da (@user28_cod_bot, @super_adminuz_bot) | `api.telegram.org` yopiq; Bot API o‘rinbosarida sinalgan | tokenlar bilan `npm run tekshir`, botlarga `/start`, saytdan «Telegram akkauntini bog‘lash» va «Premium sotib olish» |
| Telefon (Expo Go), Android/iOS build | qurilma yo‘q; EAS Build — Expo akkaunti | `./hammasi.sh` → QR; EAS Build — alohida |
| Windows kompyuteri | Linux’da pty bilan sinalgan, Windows’ning o‘zida emas | `./sayt-bot.sh` yoki `./hammasi.sh` ni ishga tushirib, chiqqan xabarni yuborish |
| Replit | sozlanmagan, sinalmagan (`ARCHITECTURE.md` 10-bo‘lim) | 2-bosqich rejasidan keyin Replit’da |
| Docker image yig‘ish | Docker Hub bu muhitdan yopiq | serverda `docker compose build` |
| Jonli efir media (LiveKit, WebRTC) | LiveKit binari (GitHub releases) va image (Docker Hub) yopiq; testlarda tokenni tekshiradigan o‘rinbosar | serverda `docker compose --profile live up -d`, `docs/LIVE.md` §9 |
| GitHub’ga push | repozitoriyga yozish huquqi bu sessiyada yo‘q | foydalanuvchi o‘zi push qiladi (maxfiy fayllar Git’da yo‘qligini tekshirib) |

## Shu bosqichda yopilganlar

| Muammo | Sabab | Tuzatish | Dalil |
|---|---|---|---|
| Groq API kaliti xato matnlarida niqoblanmasligi mumkin edi | `monitoring.ts` dagi serverning o‘z sirlari ro‘yxatida `GROQ_API_KEY` yo‘q edi; shakl bo‘yicha niqob faqat odatiy `gsk_…` ko‘rinishini topadi | ro‘yxatga qo‘shildi | `realtime.test.ts`: kalit so‘zga yopishgan holatda ham saqlanmaydi; tuzatishsiz test yiqilishi tekshirildi |
| Kirish va kirish xatolari auditda yo‘q edi (§33) | `POST /api/auth/login` faqat `last_login_at` ni yangilardi | `auth.login` (sayt/ilova) va mavjud hisobga noto‘g‘ri urinish `auth.login_failed` (login, sabab, IP); noma’lum login va yozilgan matn saqlanmaydi | `health.test.ts` → «sign-in audit» |
| `/api/health` faqat bazani tekshirardi (§4) | — | `/health` + `/api/health`: baza, AI, Telegram, sozlamalar (faqat nomlar) | `health.test.ts` |
