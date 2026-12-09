# Jonli efir, ota-onalar majlisi, yozuvlar, Premium sinov va jonli joylashuv

Holat (2026-11-18): **kodda to‘liq, testlangan, haqiqiy video va ovoz oqimi sinalgan** — haqiqiy LiveKit 1.13.11 serveri
bilan, Chromium brauzerlar orasida (soxta kamera va mikrofon): o‘qituvchi efirga chiqadi, o‘quvchi xonani ilova kabi ochadi
(bir martalik chipta, kompyuterning Wi-Fi manzili, oddiy http) va saytdan; chat, kamerani o‘chirib-yoqish, yozib olish, kim
qatnashgani (LiveKit webhook), efirni tugatish; ota-onalar majlisida ota-ona gapiradi — hammasi brauzer **haqiqatan qabul
qilgan** narsa bo‘yicha tekshiriladi (WebRTC statistikasi: kadrlar, ovoz paketlari va energiyasi; rasm bo‘sh emas) —
`e2e/live-media.mts`, `TEST_REPORT.md` §23. **Haqiqiy telefonlarda (Android WebView, iPhone Safari) hali sinalmagan.**

**Zoom kerak emas:** jonli dars va majlis sayt va ilova ichida ochiladi, hech kim tashqi saytga yuborilmaydi. Yangi darsda
tashqi havola (Zoom, Meet…) tanlovi yo‘q; oldin havola bilan yaratilgan dars havolasi bilan qoladi.

## 0. Ikki rejim: kalitsiz «sayt orqali» (asosiy) va LiveKit (ixtiyoriy)

Holat (2026-12-08): **LiveKit kalitlari endi majburiy emas.** `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
bo‘sh bo‘lsa (Eskiz cPanel kabi oddiy hostingda), jonli efir **saytning o‘zi orqali** ishlaydi — hech qanday tashqi
server, kalit, TURN yoki qo‘shimcha port kerak emas. Kalitlar yozilsa, avvalgidek LiveKit ishlatiladi (ikki tomonlama).

**Qanday ishlaydi (relay):** efir o‘tkazuvchining brauzeri (telefon yoki kompyuter) kamera va mikrofonni MediaRecorder
bilan ~2 soniyalik mustaqil bo‘laklarga yozadi (har biri kalit kadr bilan boshlanadi) va HTTPS orqali saytga yuboradi
(`POST /api/live/relay/:kind/:id/:seq`). Server bo‘laklarni fayl sifatida saqlaydi (oxirgi 30 tasi, ~1 daqiqa) —
`packages/core/src/services/live-relay.ts`. Tomoshabinlar bo‘laklarni navbat bilan oladi va MediaSource (iPhone’da
ManagedMediaSource) orqali bitta uzluksiz videoga ulaydi; bu mumkin bo‘lmagan brauzerda har bo‘lak alohida qisqa video
bo‘lib ketma-ket o‘ynaladi. Har so‘rov xonaga kirish bilan bir xil huquqlarni tekshiradi (o‘quvchi — faqat o‘z darsi,
ota-ona — faqat o‘z sinfi majlisi, maktab efiri — faqat tanlangan auditoriya).

- **Kamera:** telefonda avval old kamera, «Almashtirish» — orqa kamera va qaytib; kompyuterda veb-kamera (bir nechta
  bo‘lsa — navbat bilan). Kamera, mikrofon, **Pauza** («Tanaffus — efir tez orada davom etadi», ovoz o‘chadi),
  efirni tugatish. Kamera almashganda joriy bo‘lak rasm va ovoz bilan birga yopiladi — tomoshabin videosida «teshik» yo‘q.
- **Yozib olish:** efir boshlangach (~8 s) o‘zi boshlanadi (dars; e’lon qilingan majlis; «Yozib olish» tanlangan maktab
  efiri), tomoshabinlar «Yozib olinmoqda» belgisini ko‘radi. Yozuv — alohida uzluksiz fayl (`lib/recorder.js`, 1,2 Mbit/s,
  ~0,6 GB/soat), efir tugaganda saqlanadi. Serverda ffmpeg bo‘lmasa (hosting) yozuv yozilganicha (MP4/WebM) qoladi:
  davomiyligi brauzer o‘lchaganidan, sifati (720p) yozilgan o‘lchamidan ko‘rsatiladi; 360p nusxa yo‘q, shuning uchun
  Premium’siz o‘quvchi bepul kunlarda shu faylni ko‘radi.
- **Boshqa oyna/qurilma:** o‘qituvchi efirni boshqa qurilmada ochsa, efir u yerga o‘tadi; eski oyna «Efir boshqa oynada
  yoki qurilmada davom etmoqda» deydi, video yubormaydi va o‘z yozuvini saqlaydi (ikki oqim navbatlashmaydi).
- **Hosting cheklovlariga moslangan:** server hech bir so‘rovni uzoq ushlamaydi (tomoshabin keyingi bo‘lakni u kelishi
  kerak bo‘lgan paytda so‘raydi, server yangisi qancha oldin kelganini aytadi); huquq javobi 5 s qayta ishlatiladi;
  bir necha soat hech narsa kelmagan xonalar soatlik tozalashda o‘chiriladi; bo‘laklar zaxira nusxaga kirmaydi.

**Real cheklovlar (halol):**

- Kechikish **3–5 soniya** (bo‘laklar 2 s). Savol-javob uchun yetarli, lekin «real-time» emas.
- **Bir tomonlama:** efir o‘tkazuvchi ko‘rinadi va eshitiladi; o‘quvchi yoki ota-ona kamera/mikrofon yoqa olmaydi
  (majlisda rozilik so‘ralmaydi — ota-ona faqat ko‘radi va eshitadi). Ikki tomonlama kerak bo‘lsa — LiveKit (pastda).
- **Tomoshabinlar soni hosting tezligiga bog‘liq:** har tomoshabin ~0,9 Mbit/s oladi; 30 kishi ≈ 27 Mbit/s chiquvchi
  trafik. Bir sinf (30–50) uchun mos; butun maktab bir vaqtda yuqori sifatda ko‘rsa, hosting tarifining tezligi va
  CPU/EP chegaralari yetmasligi mumkin.
- iPhone: iOS 17.1+ da ManagedMediaSource bilan silliq; eskisida bo‘laklar alohida o‘ynaladi (orada qisqa uzilish).
- Telefonda efir + yozuv bir vaqtda ikki kodlovchi ishlatadi — juda eski telefon qizishi yoki kadr tushirishi mumkin.

**TURN haqida:** relay rejimida **TURN kerak emas** — hamma narsa oddiy HTTPS (443-port) orqali ketadi, shuning uchun
qattiq tarmoqlar (maktab Wi-Fi, mobil operator) ham to‘smaydi. TURN faqat LiveKit (WebRTC) rejimida, UDP to‘silgan
tarmoqlar uchun kerak bo‘ladi: LiveKit Cloud’da tayyor; o‘z VPS’ingizda — `coturn` (yoki LiveKit’ning ichki TURN’i)
3478/udp va 443/tcp (TLS) bilan, `livekit.yaml` dagi `turn:` bo‘limi (domen, sertifikat). Oddiy cPanel hostingda TURN
ham, LiveKit ham ishga tushirib bo‘lmaydi (faqat 80/443 kiruvchi portlar).

**Tekshiruv:** `e2e/live-relay.mts` — haqiqiy Chrome, soxta kamera va mikrofon, LiveKit ham ffmpeg ham yo‘q: 63 tekshiruv
(video o‘lchami, soati va kadrlari harakatlanadi, rasm qora emas, ovoz darajasi, MediaSource, pauza, kamera, telefon
o‘tib olishi, old/orqa kamera, yozuvlar, majlis, maktab efiri). `server/src/test/live.test.ts`, `broadcasts.test.ts`.

## 0.1. Maktab efiri (ma’muriyat)

«Maktab efiri» (`/app/broadcasts`, `services/broadcasts.ts`): ma’muriyat xodimi (direktor ham) profilidan — telefon yoki
kompyuter kamerasi bilan — **butun maktabga** yoki **tanlangan sinflarga** efirga chiqadi va kimlar ko‘rishini tanlaydi:
o‘quvchilar, o‘qituvchilar (shu sinflarda dars beradigan yoki sinf rahbari), ota-onalar (shu sinflar o‘quvchilarining
bog‘langan ota-onalari). Faqat ular xabar oladi («Maktab jonli efiri boshlandi» — sayt, ilova, Telegram), har sahifasi
tepasida «Efirda» banneri chiqadi va efirni ko‘ra oladi; boshqalarga efir ham, yozuvi ham ko‘rinmaydi («topilmadi»).
Bir maktabda bir vaqtda bitta efir; unutilgan efir 6 soatdan keyin o‘zi yopiladi. Yozuv auditoriyaga Premium’siz ochiq,
ma’muriyat «Efirni ko‘rganlar» (ism, rol, qancha ko‘rgan) ro‘yxatini ko‘radi. Migratsiya `0041_school_broadcasts`
(qo‘shuvchi: `live_kind` ga `broadcast`, `school_broadcasts` jadvali, maktablar bo‘yicha RLS).

## 1. Texnologiya (LiveKit rejimi)

- **LiveKit** (ochiq kodli WebRTC SFU, o‘zimizning serverda; yoki LiveKit Cloud). Soxta video oynasi yo‘q: brauzer va
  ilova LiveKit’ga to‘g‘ridan-to‘g‘ri ulanadi, server faqat **2 soatlik imzolangan token** beradi (kalit va sir faqat
  serverda, brauzerga yuborilmaydi).
- Sifat internetga qarab o‘zi moslashadi: `adaptiveStream` + `dynacast`, kamera **simulcast** (180p / 360p / 720p),
  ekran ulashish 1080p 15 fps. Ulanish uzilsa — qayta ulanish, holat ko‘rsatiladi («Ulanmoqda…», «Qayta ulanmoqda…»).
- Xona nomi: `m28.<maktab_id>.<lesson|meeting>.<id>` — maktablar aralashmaydi.
- Rollar (token ichida): **host** (o‘qituvchi / majlis o‘tkazuvchi: mikrofon, kamera, ekran, xona admini), **speaker**
  (majlisda rozilik bergan ota-ona), **viewer** (o‘quvchi jonli darsda; rozilik bermagan ota-ona — faqat tinglaydi).
- Boshqaruv: mikrofon, kamera, ovoz (balandlik / o‘chirish), to‘liq ekran, ekran ulashish (host), ulanish holati,
  ishtirokchilar soni, efirni tugatish (host). Telefon, planshet va kompyuter brauzerlarida; mobil ilovada — xona WebView
  ichida (pastga qarang).

## 2. Ishga tushirish

### 2.1. Kompyuterda — `npm run dev`, `npm run telefon`, `npm run hammasi` (o‘zi)

Hech narsa sozlash shart emas: server/.env da `LIVEKIT_URL` yozilmagan bo‘lsa, ishga tushiruvchi kompyuterning o‘z jonli efir
serverini ishga tushiradi (`scripts/lib/livekit.mjs`):

- LiveKit’ning rasmiy dasturi (v1.13.11, Apache-2.0) **bir marta** GitHub’dan yuklanadi (~20 MB) va **SHA-256 bilan
  tekshiriladi** (raqamlar kodda yozilgan, relizning `checksums.txt` bilan bir xil) — mos kelmagan fayl ishga tushirilmaydi.
  Saqlanadigan joy — foydalanuvchining kesh papkasi (Windows: `%LOCALAPPDATA%\28-maktab\livekit\`, Linux:
  `~/.cache/28-maktab/livekit/`): yangi ZIP ochilganda qayta yuklanmaydi, OneDrive uni sinxronlamaydi. macOS’da LiveKit
  Homebrew’dan: `brew install livekit`.
- Har ishga tushishda **yangi kalit va sir** (faqat xotirada va `data/livekit/livekit.yaml` da, faqat shu foydalanuvchi
  o‘qiy oladi); ular konsolga chiqmaydi. Ishga tushgach imzolangan so‘rov bilan tekshiriladi — xulosada
  «Jonli efir: ✓ sayt va ilova ichida — o‘z video-serveri …» yoki aniq sabab bilan «✗ o‘chiq» (qolgani ishlayveradi).
- `npm run dev` — faqat shu kompyuter (127.0.0.1). `npm run telefon` / `npm run hammasi` — Wi-Fi manzilida ham, telefonlar
  ulanadi; ilova xonani kompyuterdan ochishi uchun sayt `web/dist` ga o‘zi yig‘iladi (kod o‘zgarganda qayta).
- **Telefon Wi-Fi orqali (http).** Brauzerlar kamera va mikrofonni faqat xavfsiz sahifaga beradi (https yoki qurilmaning
  o‘zidagi localhost). **Mobil ilova (APK, 2026-11-26 dan)** xonani telefonning o‘zidagi `http://localhost:<port>` orqali
  ochadi (ilova ichidagi yo‘naltirgich — `mobile/modules/m28-local-proxy`: faqat 127.0.0.1 da tinglaydi va baytlarni
  o‘zgartirmay Wi-Fi’dagi kompyuterga uzatadi), shuning uchun ilovada **old kamera va mikrofon Wi-Fi’da ham ishlaydi**
  (haqiqiy telefonda hali sinalmagan — KI-45). Telefon **brauzeri** va boshqa noutbuklar `http://192.168…` sahifasida baribir
  faqat ko‘radi va eshitadi — xonada buni ochiq aytadi («Bu manzil xavfsiz emas…»); serverning o‘z kompyuteri
  (localhost) va maktab serveri (https) — kamera bilan.
- Windows Firewall «livekit-server» uchun so‘rasa — «Ruxsat berish» (Private). O‘chirish: `npm run dev -- --no-live`
  (yoki `M28_LIVE=0`). Boshqa joydagi dastur: `LIVEKIT_SERVER_BIN=…`; kesh papkasi: `M28_CACHE_DIR=…`.

### 2.2. Serverda (VPS) — `bash deploy/ornatish.sh` (o‘zi)

O‘rnatuvchi jonli efirni ham o‘zi sozlaydi (`docs/VPS.md`): `.env` ga tasodifiy `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`,
`LIVE_DOMAIN=live.<domen>`, `LIVEKIT_URL=wss://live.<domen>` va `COMPOSE_PROFILES=live` (docker compose LiveKit’ni har safar
o‘zi ishga tushiradi); ufw’da UDP 7882, TCP 7881, UDP 3478; `live.<domen>` DNS’ini tekshiradi; oxirida LiveKit javobini
tekshiradi. **Qo‘lda qiladigan yagona ish:** domen panelida `live.<domen>` uchun ham shu server IP’si bilan A yozuvi
(va hosting panelida firewall bo‘lsa — o‘sha portlar). Jonli efirsiz: `M28_LIVE=0 bash deploy/ornatish.sh`. `.env` da
boshqa LiveKit (masalan LiveKit Cloud) yozilgan bo‘lsa yoki `COMPOSE_PROFILES` qo‘lda yozilgan bo‘lsa — tegilmaydi.

### 2.3. Qo‘lda (boshqa server yoki LiveKit Cloud)

1. `.env` (yoki `deploy/production.env`):
   ```
   LIVE_DOMAIN=live.28maktab.uz
   LIVEKIT_URL=wss://live.28maktab.uz
   LIVEKIT_API_KEY=<o‘zingiz yarating>
   LIVEKIT_API_SECRET=<kamida 32 belgi, o‘zingiz yarating>
   # RECORDING_MAX_MB=1800
   ```
   Kalit va sirni hech qayerga (chat, Telegram, log) yubormang. `LIVEKIT_API_URL` — Docker ichida `http://livekit:7880`
   (compose o‘zi qo‘yadi).
2. DNS: `LIVE_DOMAIN` uchun alohida A yozuv shu serverga.
3. Firewall: **UDP 7882** (media), **TCP 7881** (UDP yopiq tarmoqlar uchun), **UDP 3478** (TURN). 80/443 — Caddy.
4. `docker compose --profile live up -d` — `livekit` xizmati (`livekit/livekit-server:v1.13`) va Caddy’da
   `wss://LIVE_DOMAIN` (sertifikat avtomatik). Webhook: LiveKit → `http://site:4000/hooks/livekit` (imzosi tekshiriladi).
5. Tekshirish: «Maktab va sozlamalar» → «Jonli efir va yozuvlar» — «Jonli efir serveri: sozlangan». `GET /api/live/status`.

Sozlanmagan bo‘lsa sahifalar buni ochiq aytadi («Jonli efir serveri hali sozlanmagan…»), ishlamaydigan tugma ko‘rsatilmaydi.
Yozuvlarni MP4 ga aylantirish uchun serverda **ffmpeg** kerak (Docker image’da bor).

## 3. O‘qituvchi: «Jonli efir»

- **«Hozir jonli efir» — bitta tugma** (saytda «Jonli efir» bo‘limi tepasida; ilovada «Jonli efir» → «Hozir boshlash»):
  sinfni tanlaysiz (nom va davomiylik ixtiyoriy) → «Efirni boshlash». Dars **serverning soati** bo‘yicha shu daqiqada
  yaratiladi va darhol efirga chiqadi (telefon soati noto‘g‘ri bo‘lsa ham), xona kamera va mikrofon bilan ochiladi:
  telefonda **old kamera**, noutbuk/kompyuterda uning veb-kamerasi (ruxsat so‘raladi). Sinfga bitta xabar boradi («Jonli dars
  boshlandi»). Ikkinchi bosish (ilova yopilib qolgan, ikki marta bosilgan) yangi dars yaratmaydi — o‘sha efirga qaytaradi.
  Faqat o‘sha sinfning o‘qituvchisi (administrator — yo‘q); jonli video sozlanmagan bo‘lsa hech narsa saqlanmaydi.
  `POST /api/lessons/live-now`.
- Menyu: **Jonli efir** (`/app/live`; mobil ilovada «Boshqa» → «Jonli efir»). «Jonli efir rejalashtirish» — dars
  muharriri «Platformada jonli efir» rejimida ochiladi: sinf (fan biriktiruvi), **yana qaysi sinflar/guruhlar uchun**
  (8 tagacha, shu o‘qituvchining boshqa sinflari), sana va vaqt (Toshkent), davomiylik, materiallar.
- Ilovada ham: «Boshqa» → «Jonli efir» → «Jonli efir rejalashtirish» (sinf, qo‘shimcha sinf/guruhlar, nom, mavzu, sana,
  vaqt, davomiylik, ota-onalarga xabar); dars ekranida «Efirni boshlash» va tasdiq bilan «Efirni bekor qilish».
- Efirni faqat tanlangan sinf(lar) o‘quvchilari ko‘radi (server tekshiradi; boshqa sinf — 403). O‘quvchiga va ota-onaga
  sayt, ilova va Telegram orqali xabar boradi. **Boshlanishidan 10 daqiqa oldin** o‘quvchilar va o‘qituvchiga eslatma
  («Jonli dars 10 daqiqadan keyin», Telegram’da «🔴 Jonli darsga kirish») — bir marta; dars hozirgina belgilangan bo‘lsa
  (10 daqiqa ichida) yoki efir boshlangan bo‘lsa — yuborilmaydi.
- «Efirni boshlash» — boshlanishidan 1 soat oldindan. Efir boshlanganda o‘quvchilarning ochiq sahifasi o‘zi xonaga o‘tadi,
  Telegram’da «Jonli darsga kirish» tugmasi keladi. «Efirni tugatish» — hamma uchun.
- Ishtirok: kim, qachon kirdi/chiqdi, jami vaqti — dars sahifasida «Efirda qatnashganlar».
- Xonada: mikrofon va kamera yoqish/o‘chirish, **«Almashtirish»** (telefonda old ↔ orqa kamera, kompyuterda keyingi
  kamera), **«Qurilmalar»** — kamera, mikrofon va (brauzer ruxsat bersa) karnay/quloqchinni ro‘yxatdan tanlash, kamera
  ko‘rinishi va mikrofon ovoz chizig‘i bilan; efir davomida almashtiriladi. Sarlavhada: aloqa holati va sifati, xonadagilar
  soni, **efir davomiyligi** (server boshlagan vaqtdan), boshlovchining mikrofon/kamera holati.
- Telefonni **tik yoki yotiq** ushlab efir qilish mumkin: rasm o‘z shaklida keladi (`object-fit: contain` — kesilmaydi);
  tik rasm kelsa, dars sahifasidagi oyna balandroq bo‘ladi. O‘z old kamerangiz sizga ko‘zgudagidek ko‘rinadi, o‘quvchilarga
  — to‘g‘ri tomoni bilan; orqa kamera ko‘zgulanmaydi.
- O‘quvchi: «Jonli darsga kirish», ovoz balandligi, to‘liq ekran, aloqa holati, «Qayta ulanish»; dars boshlanmagan
  bo‘lsa — «Dars hali boshlanmadi» (sana va vaqt bilan), tugagan bo‘lsa — «Efir tugagan» va yozuvlar.

## 4. Yozib olish

- Host brauzerida: kanvasda kompozitsiya (ekran yoki kamera + burchakda kamera), ovozlar aralashmasi, MediaRecorder —
  5 soniyalik bo‘laklar. Bo‘laklar ketma-ket yuklanadi (`PUT /api/recordings/:id/chunks/:seq`, 16 MB gacha): takror yuborish
  zararsiz, tartib buzilsa server `nextSeq` ni aytadi, internet uzilsa navbat saqlanib qayta urinadi.
- Tugagach server ffmpeg bilan **H.264 MP4 (faststart)** va **360p** nusxa yaratadi. Bitta efirda bir vaqtda bitta yozuv.
  30 daqiqa yangilanmagan yozuv — bor qismi qayta ishlanadi, bo‘sh bo‘lsa o‘chiriladi.
- Saqlash: `UPLOAD_DIR` (ommaviy havola yo‘q; fayl faqat sessiya yoki 2 daqiqalik chipta bilan, byte-range bilan beriladi).
- Saqlash muddati: ADMIN — «Jonli efir va yozuvlar» (standart: dars 90 kun, majlis 60 kun); muddati o‘tgani o‘chiriladi.

**Kim ko‘radi:**

| Yozuv | Kim | Nima |
|---|---|---|
| Jonli dars | o‘qituvchi, ADMIN | hammasi, yuklab olish, o‘chirish, ko‘rish tarixi |
| Jonli dars | Premium yoki sinovdagi o‘quvchi/ota-ona | yuqori sifat + 360p + «Saqlab olish» |
| Jonli dars | Premiumsiz | 360p, darsdan keyin 3 kun; keyin Premium sahifasi taklif qilinadi (402 `premium_required`) |
| Majlis | shu majlisga taklif qilingan ota-onalar | ikkala sifat, **Premium shart emas**; yuklab olish yo‘q |
| Majlis | boshqa sinf ota-onasi, o‘quvchi, boshqa o‘qituvchi | yo‘q (404) |

## 5. Ota-onalar majlisi

- **ADMIN** yoki **sinf rahbari**: «Ota-onalar majlisi» → sinf, sana, boshlanish vaqti, davomiylik, mavzu, kun tartibi,
  «Majlis yozib olinadi» (ixtiyoriy). Saytda `/app/meetings`, ilovada «Ota-onalar majlisi» → «+», botda «👪 Majlislar».
- Taklif — sinfning **tizimga bog‘langan (tasdiqlangan)** ota-onalariga: sayt, ilova, Telegram. Matnda sinf, sana, vaqt,
  davomiylik, mavzu, yozib olinishi (oldindan) va **«Majlisga qo‘shilish»** havolasi; Telegram’da «✅ Qatnashaman» /
  «🚫 Bandman» tugmalari. Oxirgi javob hisoblanadi; «Bandman» — qatnashmaslik qayd etiladi.
- O‘zgartirish va bekor qilish ham hammaga xabar qilinadi. **Boshlanishidan 15 daqiqa oldin** eslatma («Majlis 15 daqiqadan
  keyin») — taklif qilingan ota-onalarga («Bandman» deganlardan tashqari) va o‘tkazuvchiga, bir marta. Majlis boshlanganda
  ochiq sahifa o‘zi efirga o‘tadi va «Majlis boshlandi» xabari keladi. Majlisga faqat shu sinf ota-onalari kira oladi
  (token server tomonida tekshiriladi).
- **Yozib olish faqat oldindan aytilgan bo‘lsa** (`recordingPlanned`). Kirishda rozilik so‘raladi: rozi bo‘lgan — gapira
  oladi, rozi bo‘lmagan — faqat tinglaydi (mikrofon/kamera huquqi tokenda yo‘q). Rozilik vaqti saqlanadi.
- Majlisdan keyin: qatnashmagan (10 daqiqadan kam yoki yarmidan kam bo‘lgan) taklif qilingan ota-onalarga yozuv havolasi,
  keyin **kuniga bir marta** (09:00–20:00) eslatma — yozuvni ko‘rmaguncha yoki yozuv o‘chirilguncha. Ko‘rgach
  (oxirigacha yoki kamida 1 daqiqa/yarmi) eslatmalar to‘xtaydi. Ko‘rish tarixi (kim, qachon, qancha) — host uchun.
- Takroriy xabar yo‘q: har xabar `dedupeKey` bilan; yuborilmagan Telegram xabari navbatda qayta urinadi.

## 6. Premium va 3 kunlik bepul sinov

- Har foydalanuvchiga (o‘quvchi, ota-ona) **bir marta** 3 kunlik sinov: Premium sahifasida «Bepul sinovni boshlash».
  Karta so‘ralmaydi, **pullik obunaga aylanmaydi**, tugashidan 1 kun oldin ogohlantirish (sayt, ilova, Telegram).
  Faol Premium bo‘lsa sinov boshlanmaydi; ikkinchi marta — rad (409). Bazada qisman noyob indeks (bitta sinov).
- Tariflar va narxlar — avvalgidek (Premium bot orqali to‘lov, ADMIN tasdiqlaydi). Huquqlar har so‘rovda serverda
  tekshiriladi (`hasPremium`).

## 7. Jonli joylashuv

- Ota-ona (tasdiqlangan, Premium) farzandi kartasida «Joylashuv» → «Rozilik so‘rash». O‘quvchida so‘rov chiqadi:
  **«Ota-onam joylashuvimni ko‘rishiga ruxsat berish»** — saytda Profil va har sahifa tepasida, ilovada har ekran tepasida
  va «Joylashuv» ekranida, Telegram botda «📍 Joylashuv». «Roziman» / «Rad etish». Rozilik matnida aniq yozilgan:
  ulashish o‘zi yoqiladi, uni faqat ota-ona to‘xtatadi, o‘quvchi uni doim ko‘radi, telefon zaryadi ham ko‘rinadi, dars
  vaqtida hududdan chiqilsa sinf rahbariga faqat vaqt va o‘sha nuqta haqida xabar boradi.
- **Rozilik 2026-12 (`consent_version`): faqat ota-ona to‘xtatadi.** Qabul qilinishi bilan doimiy sessiya ochiladi
  (qabul qilingan qurilmadan — ilova yoki sayt). O‘quvchida «To‘xtatish», muddat tanlash va rozilikni bekor qilish yo‘q
  (sayt, ilova, Telegram) — server ham rad etadi (`403 parent_controls`). Qizil chiziq doim: «Joylashuvingiz ota-onangizga
  ulashilmoqda — doimiy, faqat ota-onangiz to‘xtatadi». Ota-ona: **«Ulashishni to‘xtatish»** (pauza — nuqta, batareya va
  Telegram nuqtalari ham to‘xtaydi; o‘quvchiga va boshqa ota-onaga xabar; audit `location.pause`), **«Qayta yoqish»**
  (`location.resume`), alohida — «Kuzatishni butunlay bekor qilish» (rozilik tugaydi). O‘quvchi pauzani qayta yoqa olmaydi
  (`403 paused_by_parent`) va kim to‘xtatganini ko‘radi.
- Ilova sessiyani o‘zi olib boradi: sayt boshlagan sessiyani o‘ziga oladi (ota-onaga qayta xabar bermasdan), tugagan
  sessiyani qayta yoqadi (pauza qilinganini — hech qachon), telefon «Har doim» ruxsatini bergan bo‘lsa fon yuborishni
  so‘ramasdan qayta yoqadi; rozilik berilganda «Har doim» ruxsati darhol so‘raladi.
- **Oldingi roziliklar (2026-12 dan oldin)** o‘z va’dasida qoladi: o‘quvchi sessiyani o‘zi boshlaydi (15 daqiqa – 12 soat
  yoki «O‘zim to‘xtatmagunimcha») va to‘xtatadi; ota-ona ularni o‘zi yoqa olmaydi — faqat o‘z pauzasini qaytaradi
  (`409 child_controls`).
- GPS, internet va telefon ruxsati holati ko‘rsatiladi. Internet/GPS bo‘lmasa yangi nuqta kelmaydi — ota-ona oxirgi
  yangilanish vaqtini ko‘radi; 10 daqiqadan eski nuqta **jonli deb ko‘rsatilmaydi**. Doimiy sessiyadan **30 daqiqa** nuqta
  kelmasa ota-onaga bir marta «Joylashuv kelmayapti» (oxirgi joy va zaryad vaqti bilan).
- **Batareya** — faqat telefonning o‘z qiymati (`expo-battery`: Android BatteryManager; saytda brauzerning Battery API;
  batareyasiz qurilmaning «100%» i yuborilmaydi) har nuqta bilan, fon vazifasida ham (`device_battery_snapshots`, faqat
  oxirgisi). Ota-onada: «Zaryad: 76% (quvvatlanmoqda)», 15 daqiqadan eski — «Oxirgi ma’lum qiymat — 76% (vaqt)», yo‘q —
  «Batareya holati mavjud emas». Faqat joylashuvni ko‘ra oladigan ota-onaga.
- Faqat rozilik bergan, bog‘langan ota-ona ko‘radi (o‘qituvchi, ADMIN, SUPER_ADMIN, boshqa ota-ona — 403). Faqat **oxirgi
  nuqta** saqlanadi (tarix yo‘q); rozilik bekor qilinsa yoki hech kim ko‘ra olmasa — darhol o‘chiriladi. Sessiyadan
  tashqari nuqta qabul qilinmaydi (409 `sharing_off`).
- **Maktab hududi** (administrator: «Maktab va sozlamalar» → «Maktab hududi», radius 50–5000 m, soat va kunlar, o‘zgarishlar
  tarixi): aniqligi 150 m dan yomon nuqta, chegaradan 25 m (yoki aniqlik) ichidagi tebranish va 50 m/s dan tez «sakrash»
  hech narsani hal qilmaydi. Birinchi aniq tashqi nuqta — `uncertain` (hech kimga xabar yo‘q); ketma-ket ikkinchisi —
  ishonchli chiqish: **sinf rahbariga** xabar (ism, sinf, vaqt, aniqlik, oxirgi yangilanish, faqat chiqish nuqtasining
  xaritasi) va **HA** («ruxsat bilan chiqdi, uyga qaytyapti») / **YO‘Q** («ruxsat yo‘q, tekshirish kerak») — saytda
  «Hududdan chiqishlar», ilovada «Boshqa» → «Hududdan chiqishlar», Telegram’da tugmalar. Ota-onaga PDF §20 dagi aynan
  matnlar boradi; qaror bazaga va audit jurnaliga (`zone.exit_approved` / `zone.exit_denied`). GPS hodisasining o‘zi audit
  qilinmaydi va o‘quvchini «qochdi» deb belgilamaydi. Sinf rahbari biriktirilmagan bo‘lsa — ota-onaga darhol oddiy fakt;
  20 daqiqa javob bo‘lmasa — bir marta. Qaytganda xabar berilganlarga «Maktab hududiga qaytdi». Chiqishlar 7 kun saqlanadi.
- **Ilova yopiq bo‘lsa ham** (faqat telefon ilovasida): telefon joylashuvga «Har doim» ruxsatini so‘raydi (rad etilsa ochiq
  aytiladi va faqat ilova ochiq turganda yuboriladi). Ishlab turganda telefon buni doim ko‘rsatadi — Android’da «Joylashuv
  ulashilmoqda» bildirishnomasi (foreground service; 2026-12 roziligida: «Uni faqat ota-onangiz to‘xtatadi»), iOS’da
  joylashuv belgisi. Har 25 m / 30 s da yangilanadi; sessiya tugashi, ota-ona pauzasi, rozilikni bekor qilish, hisobdan
  chiqish yoki server «ulashish yo‘q» deyishi bilan **o‘zi to‘xtaydi** (`mobile/src/lib/backgroundLocation.ts`). Saytda
  (brauzerda) bu imkon yo‘q — sahifa ochiq turganda yuboriladi.
- Fonda telefon hisob tokenini emas, **shu sessiyaning alohida tokenini** ishlatadi (`POST /api/me/location/share/background`
  beradi, `POST /api/location/push` + `x-m28-share-token` qabul qiladi): u faqat joylashuv (va batareya) yuboradi, faqat shu
  ilova sessiyasi uchun va muddati tugaguncha; bazada faqat sha256 xeshi. Yangi sessiya, pauza, «To‘xtatish» (oldingi
  rozilik) yoki chiqish uni darhol bekor qiladi. Telefonda u Keychain’da «birinchi ochilgandan keyin» darajasida saqlanadi.

## 8. Mobil ilova

- Jonli xona: ilova serverdan bir martalik chipta oladi (`POST /api/live/ticket`), WebView `/live/<kind>/<id>?t=…` ni
  ochadi, chipta 6 soatlik sayt sessiyasiga almashtiriladi (bir marta ishlaydi). Android’da kamera/mikrofon ruxsati
  gapirishdan oldin so‘raladi; iOS’da `NSCameraUsageDescription`, `NSMicrophoneUsageDescription` matnlari bor.
  Xona butun ekranni egallaydi: tepada sarlavha, o‘rtada video (qolgan balandlikning hammasi), pastda boshqaruv.
- Server `http://…` (kompyuter Wi-Fi’da, `npm run telefon`) bo‘lsa — ilova xonani telefonning o‘zidagi
  `http://localhost:<port>` orqali ochadi (2.1), shuning uchun kamera va mikrofon ishlaydi; yo‘naltirgich bo‘lmagan eski
  APK’da — faqat ko‘radi va eshitadi. Maktab serverida (https) yo‘naltirgich ishlatilmaydi.
- Yozuvlar — ilovaning o‘z pleyeri (expo-video) chipta bilan. Majlislar, RSVP, yangi majlis, efirni rejalashtirish va bekor
  qilish, Premium sinov, joylashuv — ilovaning o‘z ekranlari. Bildirishnomani bosish majlis/dars/joylashuv ekranini ochadi.
- **Fon joylashuvi uchun native yig‘ma kerak** (GitHub Actions — `.github/workflows/ilova-build.yml`, yoki EAS Build;
  Expo Go’da ishlamasligi mumkin). Do‘konlar uchun: Google Play
  Console’da «Background location» deklaratsiyasi (maqsad: ota-ona so‘rovi va bola roziligi bilan, bola yoqqan muddatli
  ulashish; video-namoyish talab qilinadi), App Store’da `NSLocationAlwaysAndWhenInUseUsageDescription` matni bor
  (`app.config.ts`). Bu sozlamalarsiz ham ilova ishlaydi — faqat ilova ochiq turganda yuboradi.

## 9. Ulanishni tekshirish va «efir nega ishlamayapti?»

**«Ulanishni tekshirish»** — dars sahifasida (efir boshlanmasdan oldin; o‘qituvchi va o‘quvchi) va xona «ulanib
bo‘lmadi» / «Aloqa uzildi» deganda. Server shu odam uchun alohida, tasodifiy nomli xona tokenini beradi
(`POST /api/live/check`: 10 daqiqa, soatiga 6 marta; xona hech qaysi dars/majlisga tegishli emas, qatnashuvga
yozilmaydi) va brauzer LiveKit’ning o‘z sinovini shu serverga qarshi yurgizadi: signal (wss), WebRTC, TURN, UDP va TCP
(kechikish, tezlik, yo‘qolgan paketlar), uzilgandan keyin tiklanish; o‘qituvchi/ota-onada — mikrofon va kamera (qora
kadrlar ham). Natija o‘zbekcha, LiveKit’ning asl xabarlari «Texnik tafsilotlar»da. Hech kim ko‘rmaydi, hech narsa yozilmaydi.

| Belgi | Sabab | Nima qilish kerak |
|---|---|---|
| «Jonli efir serveri hali sozlanmagan» | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` yo‘q | 2-bo‘lim; serverda `bash deploy/ornatish.sh` |
| Telefonda kamera/mikrofon tugmalari yo‘q, «Bu manzil xavfsiz emas» | sayt `http://192.168.…` (Wi-Fi, `npm run telefon`) orqali ochilgan — brauzerlar kamerani faqat **https** sahifaga beradi | telefondan efir qilish uchun saytni serverda (https, domen bilan) oching; Wi-Fi rejimida o‘qituvchi kompyuterdan (localhost) efir qiladi, telefonlar ko‘radi |
| Tekshiruv: «Server bilan aloqa» o‘tmadi | LiveKit ishlamayapti, `live.<domen>` DNS A yozuvi yoki sertifikati yo‘q | `docker compose --profile live ps`, `docker compose logs livekit caddy`; DNS’da `live.<domen>` → server IP |
| «Ulanmoqda…» da qoladi; tekshiruv: «Video-aloqa (WebRTC)» o‘tmadi | UDP 7882 / TCP 7881 / UDP 3478 yopiq | ufw/iptables (o‘rnatuvchi ochadi) **va** bulut paneli: Oracle — Security List (docs/ORACLE.md), boshqa hosting — firewall |
| «Kamera uchun ruxsat berilmadi» / «band» | brauzer yoki telefon sozlamasi rad etgan; kamerani boshqa dastur ishlatyapti | manzil satridagi qulf → Ruxsat; Zoom/Telegram/kamera ilovasini yoping; «Qayta urinish» |
| Tekshiruv: «TURN faqat UDP orqali (TLS’siz)» | LiveKit’ning TURN/TLS’i 443-portni talab qiladi, u yerda esa Caddy (sayt) turibdi | odatiy internetda ta’sir qilmaydi (UDP 7882 yoki TCP 7881 ishlaydi); faqat 443 ochiq tarmoqlar uchun — alohida IP yoki L4 proksi bilan TURN/TLS (KNOWN_ISSUES) |
| Ovoz yo‘q, «Ovozni yoqish» tugmasi | brauzer avtomatik ovozni to‘sgan | tugmani bosing (bir marta) |

## 10. Qo‘lda tekshirish (haqiqiy telefonlar bilan)

Video va ovoz yo‘li avtomatik sinalgan (11-bo‘lim); haqiqiy telefon va haqiqiy tarmoq **bu muhitda yo‘q** — quyidagilar
serverda (https, domen bilan) qo‘lda tekshiriladi. Har qurilmada avval «Ulanishni tekshirish» natijasini yozib oling.

| # | Qurilma / holat | Kutilgan natija |
|---|---|---|
| 1 | Android (Chrome yoki ilova): o‘qituvchi efir | ruxsat so‘raladi → **old kamera** o‘zi tanlanadi; o‘quvchilarda tasvir va ovoz; «Almashtirish» → orqa kamera |
| 2 | iPhone (Safari yoki PWA): o‘qituvchi efir | xuddi shunday; telefonni yotiq qilganda o‘quvchida rasm aylanadi, kesilmaydi |
| 3 | Windows noutbuk: ichki web-kamera | o‘zi topiladi; «Qurilmalar»da kamera/mikrofon ro‘yxati, ko‘rinish, ovoz chizig‘i |
| 4 | Tashqi USB kamera | «Qurilmalar»dan tanlanadi; efir uzilmasdan almashadi |
| 5 | Bir nechta o‘quvchi bir vaqtda (5–30) | xonadagilar soni to‘g‘ri; har biri o‘z internetiga mos sifatda oladi |
| 6 | Kamera/mikrofon ruxsatini rad etish | aniq xabar va «Qayta urinish»; odam xonada qoladi |
| 7 | Internetni uzib-ulash (Wi-Fi → mobil) | «Qayta ulanmoqda…» → o‘zi tiklanadi; bo‘lmasa «Qayta ulanish» |
| 8 | Yozib olish → saqlash → ko‘rish | «YOZIB OLINMOQDA» hammada; dars sahifasida yozuv ijro bo‘ladi |
| 9 | Boshqa sinf o‘quvchisi | darsni ko‘rmaydi, kira olmaydi (403/404) |
| 10 | Ilova (yangi APK), server — kompyuter Wi-Fi’da (`npm run telefon`): «Jonli efir» → «Hozir boshlash» | bitta bosish → efir boshlanadi, telefon kamera/mikrofon ruxsatini so‘raydi → **old kamera**; o‘quvchilarda tasvir va ovoz; ilovani yopib qayta «Hozir boshlash» — o‘sha efirga qaytadi |
| 11 | Noutbuk (server kompyuterining o‘zi, `http://localhost:4000`): «Hozir jonli efir» | veb-kamera va mikrofon ruxsati → efir; boshqa noutbukda `http://192.168…` — faqat ko‘radi (https kerak) |
| 12 | Maktab hududi: administrator radiusni qo‘yadi, sinfga sinf rahbari biriktirilgan; o‘quvchi (yangi APK, rozilik, «Har doim» ruxsati) dars vaqtida maktabdan chiqadi | sinf rahbariga «Maktab hududidan chiqdi — ruxsat bilanmi?» (ilova, sayt, Telegram) chiqish nuqtasi xaritasi bilan; YO‘Q → ota-onaga ogohlantirish, HA → «uyga qaytmoqda»; qaytganda xabar; telefonni qayta yoqib ilovani ochganda ulashish o‘zi davom etadi |
| 13 | O‘quvchi telefonida ulashishni o‘chirishga urinish | ilovada, saytda va botda «To‘xtatish» yo‘q; telefon bildirishnomasida «Uni faqat ota-onangiz to‘xtatadi»; ota-ona «Ulashishni to‘xtatish» → o‘quvchida «… to‘xtatgan — faqat ota-onangiz qayta yoqadi», «Qayta yoqish» → yana yuboriladi |
| 14 | Batareya: telefonni quvvatga ulash / uzish, 20% dan past | ota-onada «Zaryad: N% (quvvatlanmoqda)» haqiqiy qiymat bilan; telefon o‘chirilsa — «Oxirgi ma’lum qiymat — N% (vaqt)» va 30 daqiqadan keyin «Joylashuv kelmayapti» |

1. Kompyuterda `npm run telefon` — xulosada «Jonli efir: ✓». (Serverda — «Jonli efir serveri: sozlangan».)
2. Kompyuterda o‘qituvchi: «Jonli efir» → efir rejalashtiring → «Efirni boshlash» → kamera/mikrofon ruxsati → «Yozib olish».
3. Telefonda (sayt va ilova) shu sinf o‘quvchisi: efir o‘zi ochiladi, video va ovoz keladi; internetni sekinlashtiring —
   sifat tushadi, uzilmaydi. Boshqa sinf o‘quvchisi kira olmasligini tekshiring.
4. Efirni tugating → yozuv «tayyorlanmoqda» → MP4 ijro bo‘ladi; Premiumsiz akkauntda 360p, Premium/sinovda yuqori sifat.
5. Majlis: rozilik bergan ota-ona gapira oladi, bermagan — faqat tinglaydi; qatnashmagan ota-onaga yozuv havolasi keladi.

## 11. Avtomatik testlar

- `server/src/test/live.test.ts` (17: shu jumladan «Ulanishni tekshirish» tokeni, 10/15 daqiqa oldin eslatmalar va fon tokeni), `location.test.ts` (5),
  `school-zone.test.ts` (8: ishonchli chiqish, sinf rahbari HA/YO‘Q va PDF matnlari, audit, 20 daqiqa, pauza/qayta yoqish, batareya, jim telefon),
  `bot/src/test/meetings-bot.test.ts` (3), bot joylashuv oqimi `bots.test.ts` ichida; migratsiya sinovlari (30 migratsiya,
  57 RLS jadval).
- `e2e/live.mjs` (Playwright, soxta kamera/mikrofon, telefon va kompyuter o‘lchamlari): rejalashtirish, kim ko‘radi, efir
  tokeni (LiveKit o‘rnini bosuvchi imzoni tekshiradi va ulanishni rad etadi — xona «ulanib bo‘lmadi» deb ochiq aytadi),
  brauzerda haqiqiy yozib olish → bo‘laklab yuklash → ffmpeg → ijro, Premium sinov, majlis (taklif, javob, rozilik,
  avtomatik ochilish), joylashuv (so‘rov, rozilik ulashishni yoqadi, banner, o‘quvchida «To‘xtatish» yo‘q, ota-ona pauzasi).
- `e2e/mobile-web.mjs` — ilova (web eksport): majlis belgilash, RSVP, bekor qilish (tasdiq bilan), «Jonli efir» bo‘limi,
  efirni rejalashtirish va bekor qilish, joylashuv sessiyasi (brauzer geolokatsiyasi), Premium sinov. Fon joylashuvi web
  eksportda yo‘q (brauzer) — u faqat native yig‘mada, haqiqiy telefonda tekshiriladi.
- Media server (`packages/core/src/testing/fake-livekit.ts`) — faqat `e2e/live.mjs` uchun: tokenni tekshiradi, media yo‘q.
- **`e2e/live-media.mts` (`npm run e2e:live-media`) — haqiqiy LiveKit bilan, haqiqiy video va ovoz** (54 tekshiruv;
  shu jumladan «Ulanishni tekshirish» — LiveKit’ning haqiqiy sinovi shu serverga qarshi: signal, WebRTC, UDP/TCP
  o‘lchovlari, mikrofon va kamera; efir davomiyligi; «Qurilmalar» — ro‘yxat, ko‘rinish, ovoz chizig‘i, efirda almashtirish):
  LiveKit `npm run telefon` dagi kabi (yuklab olish + SHA-256, shu ishga tushish kaliti, Wi-Fi manzili), sayt development
  rejimida tarmoqqa ochiq. O‘qituvchi (localhost) efirga chiqadi; o‘quvchi xonani ilova kabi ochadi (chipta, `http://<Wi-Fi
  manzil>` — xavfsiz sahifa emas) va saytdan: video o‘lchami, 2 soniyada yechilgan/ko‘rsatilgan kadrlar, rasm bo‘sh emasligi
  (yorqinlik farqi), ovoz paketlari va energiyasi — WebRTC statistikasidan. Chat (data channel), kamera o‘chib-yonishi, xonadagi
  odamlar soni, xonaning o‘zini yozib olish → ffmpeg → tayyor yozuv, webhook bo‘yicha qatnashganlar, efirni tugatish; majlis:
  kompyuterdagi ota-ona gapiradi (o‘tkazuvchi uning video va ovozini oladi), telefondagi ota-ona ko‘radi/eshitadi va
  «xavfsiz emas» izohini ko‘radi; LiveKit siri sahifa va logda yo‘q.
- GitHub Actions `.github/workflows/jonli-efir.yml`: Linux’da shu sinov runner’ning haqiqiy tarmoq manzilida; Windows’da
  `npm run telefon` o‘zi (LiveKit for Windows yuklab olinib tekshiriladi, sayt telefon manzilida, CSP, sir konsolda yo‘q,
  `--stop` LiveKit’ni ham to‘xtatadi) va shu haqiqiy video sinovi. `.github/workflows/server-docker.yml` — o‘rnatuvchi
  LiveKit’ni o‘zi sozlagani (kalit, `COMPOSE_PROFILES=live`, Caddy orqali `wss://live.…`, sayt uni kaliti bilan tekshiradi).
- `packages/core/src/test/livekit-local.test.ts` (13): reliz fayllari va SHA-256, kesh papkasi, zip/tar ochish, buzilgan va
  noto‘g‘ri yuklab olishni rad etish, sozlamalar, API tokeni (livekit-server-sdk bilan tekshiriladi), band UDP port.
