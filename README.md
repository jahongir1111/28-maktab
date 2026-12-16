# 28-MAKTAB — raqamli maktab platformasi

O‘quvchi, ota-ona, o‘qituvchi va ma’muriyat uchun yagona tizim. U **uchta alohida qismdan** iborat:

| Qism | Papka | Nima | Ishga tushirish |
|---|---|---|---|
| **Telegram botlar** | [`bot/`](bot/README.md) | 4 ta bot: ma’muriyat, o‘qituvchi, o‘quvchi, ota-ona | `npm run start:bot` · Docker: `bot/Dockerfile` |
| **Veb-sayt + API** | [`web/`](web/) + [`server/`](server/README.md) | Bosh sahifa, 4 rol kabineti (React + JSX, PWA), «Ziyo» AI, mobil ilova uchun API | **`npm install` → `npm run dev`** (baza ham, botlar ham — bitta buyruq) · `./sayt.sh` · `npm run start:site` · Docker: `Dockerfile` |
| **Mobil ilova** | [`mobile/`](mobile/README.md) | Android / iOS (Expo) — saytning API’siga ulanadi | `cd mobile && npx expo start` |

Bot va sayt **alohida dasturlar** (alohida jarayon, alohida Docker konteyner): biri to‘xtasa, ikkinchisi ishlayveradi.
Ammo ular **bitta PostgreSQL bazasi** va **bitta fayllar papkasidan** foydalanadi — o‘qituvchi saytda qo‘ygan baho
ota-onaga botda darhol ko‘rinadi va aksincha. Umumiy qoidalar (baza sxemasi, ruxsatlar, import, PDF) —
[`packages/core`](packages/core/README.md) da.

> Holat: **Beta**. Tizimda soxta ma’lumot yo‘q — hamma yozuvni ma’muriyat kiritadi yoki Excel/CSV’dan import qiladi.

Hujjatlar: [`AUDIT.md`](AUDIT.md) — modullar holati (WORKING / PARTIAL / NOT_IMPLEMENTED…) va eng muhim 10 muammo ·
[`ARCHITECTURE.md`](ARCHITECTURE.md) — kod qanday tuzilgan · [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) — keyingi
bosqichlar va kerakli qarorlar · [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) — ma’lum muammolar · [`PROGRESS.md`](PROGRESS.md) —
bajarilgan ishlar va tekshiruv natijalari.

---

## Imkoniyatlar

| Rol | Veb-sayt | Telegram bot |
|---|---|---|
| **Ma’muriyat** | Excel/CSV import (o‘quvchi, o‘qituvchi, ota-ona, dars jadvali, mavzular; PDF/rasm — AI orqali), foydalanuvchilar, sinflar, smenalar va **guruhlar**, fanlar va biriktiruv (butun sinfga yoki guruhga, o‘qituvchini almashtirish), dars jadvali (bir vaqtda turli guruh darslari) + qo‘ng‘iroqlar jadvali, sertifikatlarni tasdiqlash, hisobotlar (PDF), e’lonlar, audit jurnali, tizim holati (botlar holati ham) | Statistika, fayl yuborib import (oldindan ko‘rish → tasdiqlash → login varaqalari PDF), jadvallar va qo‘ng‘iroqlar, hisobotlar (PDF), sertifikatlarni tasdiqlash/rad etish, sinfga yoki hammaga e’lon, so‘nggi amallar, foydalanuvchini qidirish (ota-ona kodi, parolni tiklash, o‘chirish) |
| **O‘qituvchi** | Bugungi darslar, jadval (vaqt, xona), sinf yoki guruh jurnali (baho + davomat), mavzular va PDF materiallar, uy vazifasi (mavzu bilan), javoblarni tekshirish (baho + izoh / qaytarish), hisobotlar (PDF), sertifikatlar | Bugungi darslar, jadval + PDF, vazifa berish (mavzu, muddat tugmalari), topshiriqlarni tekshirish (fayllar, baho, izoh, qaytarish), davomat, baho qo‘yish, mavzular va PDF yuklash, sinf hisoboti (PDF) |
| **O‘quvchi** | Jadval (kun bo‘yicha, vaqt, o‘qituvchi, xona; faqat o‘z guruhining darslari) + PDF, vazifalar, javob topshirish (matn + 5 tagacha rasm/PDF), baholar va hisobot (PDF), davomat, mavzular va materiallar, sertifikatlar | Xuddi shular: jadval, vazifa ochish va javob yuborish (albom ham), baholar, davomat, mavzular, sertifikat yuklash, hisobot PDF |
| **Ota-ona** | Farzandni bir martalik kod bilan bog‘lash; har bir farzand: jadval, vazifalar (javob + o‘qituvchi izohi), baholar, davomat, mavzular, sertifikatlar, hisobot | Farzandlarim → har bir bo‘lim; farzandni kod bilan bog‘lash |

Hammaga: bildirishnomalar — sayt ichida **va Telegramda** (yangi vazifa, baho, davomat, javob tekshirildi, sertifikat, e’lon,
jadval o‘zgarishi, muddat eslatmasi). Kunduzgi/tungi rejim, telefon/planshet/kompyuterga moslashgan dizayn, PWA.

**Yangi modullar (2026-11, ULTIMATE prompt)** — sayt, Telegram botlar va mobil ilovada bitta backend orqali:

- **Imtihon va testlar** — o‘qituvchi tuzadi (bitta/bir nechta javob, to‘g‘ri-noto‘g‘ri, qisqa javob; vaqt, urinishlar,
  ochilish/yopilish), o‘quvchi taymer bilan topshiradi (javoblar har o‘zgarishda saqlanadi), **server baholaydi** — to‘g‘ri
  javoblar o‘quvchi qurilmasiga bormaydi; qisqa javobni o‘qituvchi qo‘lda baholaydi; natija ota-onaga ham ko‘rinadi.
  **Fayldan test:** DOCX, PDF, XLSX, CSV yoki TXT yuklanadi → savollar ajratiladi, har savol tekshiriladi (javobsiz, takror
  variant, ikki xil javob…), o‘qituvchi ko‘rib tuzatadi; DOCX’dagi rasmlar savolda qoladi. Faqat sana, boshlanish vaqti
  (Toshkent) va davomiylik beriladi — test vaqtida o‘zi ochiladi va tugaganda o‘zi yopiladi; sinfga xabar va Telegram
  kartasi «YANGI TEST REJALASHTIRILDI». Ilovada javoblar telefonda saqlanadi: internet uzilsa ham yo‘qolmaydi.
  Test ochilganda sinfga «TEST BOSHLANDI», tugashiga oz qolganda hali topshirmaganlarga eslatma boradi; fayldan
  davomiylik topilmasa — ADMIN belgilagan standart davomiylik («Maktab va sozlamalar» → «Test sozlamalari»).
- **Chat (Telegram darajasida, 2026-12-16)** — bitta maktab ichida: ma’muriyat, o‘qituvchilar, ota-onalar va
  **o‘quvchilar** (o‘quvchi ↔ o‘quvchi, o‘z ota-onasi, o‘z sinfining o‘qituvchilari, ma’muriyat — kim kimga yozishi
  serverda har so‘rovda). Shaxsiy suhbatlar, guruhlar, **sinf chatlari** (avtomatik); javob, reaksiya, tahrir,
  «men uchun / hamma uchun» o‘chirish, qadash, uzatish, qidiruv, «yozmoqda», onlayn, yuborildi/yetkazildi/o‘qildi;
  rasm, GIF, video, dumaloq video, ovozli xabar, PDF/Word/Excel/PowerPoint (mazmuni bo‘yicha tekshiriladi); papkalar,
  arxiv, ovozsiz, bloklash; profil (rasm, @username, bio). O‘quvchining xodim bilan shaxsiy yozishmasini **ota-onasi
  o‘qiy oladi** (faqat o‘qish, ikkala tomonga yozuv bilan). **«Maxfiy chat»** — faqat kattalar uchun, o‘quvchi suhbati
  hech qachon: lupa → Telegram’ga bir martalik kod. Shikoyat → maktab ma’muriyati «Chat shikoyatlari» va platforma egasi
  «Chat moderatsiyasi» (faqat o‘sha xabar; o‘chirish, yozishni cheklash, rad etish — auditda).
- **Kutubxona** — kitob, darslik, qo‘llanma, fayl; qidiruv va filtr; kimga ko‘rinishi (hamma / o‘quvchilar / o‘qituvchilar /
  bitta sinf). Botda fayl chatga keladi; ilovada PDF telefonning ko‘ruvchisida 2 daqiqalik havola bilan ochiladi.
- **Onlayn darslar** — o‘qituvchi dars joylaydi: nomi, mavzu va bob, sana va boshlanish vaqti (Toshkent vaqti), davomiylik;
  **video yuklaydi** (MP4/WebM, standart 500 MB gacha, foizli yuklash, turi mazmunidan tekshiriladi, joy chegarasi) yoki
  **YouTube / video havola** qo‘shadi; jonli dars uchun Zoom, Google Meet, Teams, Jitsi havolasi (soxta «xona» yaratilmaydi);
  PDF, Word, PowerPoint, Excel, rasm materiallari. Video **platformaning o‘zida** ochiladi: saytda o‘z pleeri (ijro/pauza,
  ovoz, vaqt, siljitish, to‘liq ekran, yuklanish va xato holatlari; video bo‘laklab — HTTP Range), ilovada telefonning pleeri,
  YouTube — ichki oynada. Tugma holati serverda Asia/Tashkent bo‘yicha hisoblanadi: «Rejalashtirilgan» → (10 daqiqa oldin)
  «Darsga kirish» → «Jonli darsga kirish» → «Yozuvni ko‘rish». O‘quvchi faqat o‘z sinfi/guruhi, ota-ona faqat tasdiqlangan
  farzandining darslarini ko‘radi; video fayl ham shu ruxsat bilan beriladi. **Video kutubxona** — tugagan darslar yozuvi:
  qidiruv, fan/sinf/o‘qituvchi/sana/holat bo‘yicha filtr va saralash. Yangi dars sinfga (ixtiyoriy — ota-onalarga ham)
  sayt, ilova va Telegram orqali **«ONLAYN DARS»** xabari bilan boradi: 50 MB gacha MP4 — videoning o‘zi, kattasi yoki
  havola — dars sahifasiga tugma; takrorlanmaydi, yuborilmagani qayta yuboriladi.
- **Jonli efir** (platformaning o‘zida, LiveKit/WebRTC — **Zoom kerak emas**, xona sayt va ilova ichida) — o‘qituvchining «Jonli efir» bo‘limi: sinf yoki bir nechta guruh,
  sana va vaqt; efirni faqat tanlangan sinf o‘quvchilari ko‘radi, sifat internetga qarab moslashadi; mikrofon, kamera,
  to‘liq ekran, ekran ulashish; **yozib olish** (MP4 + 360p, saqlash muddati, ko‘rish tarixi). Yozuvni yuqori sifatda ko‘rish
  va saqlab olish — Premium (yoki bir martalik **3 kunlik bepul sinov**). **Ota-onalar majlisi** — ADMIN yoki sinf rahbari
  belgilaydi, sinfning bog‘langan ota-onalariga taklif («Qatnashaman» / «Bandman»), boshlanganda avtomatik ochiladi,
  yozib olish faqat oldindan aytilganda va rozilik bilan, qatnashmaganlarga yozuv va ko‘rmaguncha kunlik eslatma.
  Video-server o‘zi ishga tushadi: kompyuterda `npm run dev` / `npm run telefon` (LiveKit bir marta yuklanadi va SHA-256
  bilan tekshiriladi), serverda `deploy/ornatish.sh`. Haqiqiy video va ovoz sinalgan (`npm run e2e:live-media`).
  Batafsil — [`docs/LIVE.md`](docs/LIVE.md).
- **Ota-onaning bog‘lanish arizasi** — farzand ismi-familiyasi va o‘z ismi bilan ariza; **ADMIN tasdiqlaydi**, ism bo‘yicha
  avtomatik bog‘lanmaydi.
- **Jurnal** — «Erta ketdi» holati va izoh (ota-onaga xabar boradi), chorak / yarim yillik / yillik baho (har biri bittadan),
  bahoni o‘zgartirish yoki o‘chirish sababi bilan (audit).
- **Sertifikat QR** — tasdiqlangan sertifikatni egasi, ota-onasi yoki ma’muriyat ixtiyoriy ulashadi: `/verify/…` sahifasi va QR
  kod (raqam, nomi, beruvchi, sana va qisqa ism — «Vali A.»); ulashish istalgan payt to‘xtatiladi.
- **Eksport (Excel/CSV)** — foydalanuvchilar (faqat ma’muriyat, **parolsiz**), jurnal baholari va davomati (o‘z o‘qituvchisi);
  har eksport audit jurnaliga yoziladi.
- **Platforma egasi (SUPER_ADMIN)** — alohida panel va bot (pastda); **ochiq sahifalar**: Biz haqimizda, Imkoniyatlar,
  Narxlar (bazadan), Savol-javob, Aloqa, Maxfiylik, Foydalanish shartlari (beta matn), **Maktabni ulash** arizasi.
- **Til** — O‘zbek (lotin) tayyor; Ўзбекча, Русский, English — «Tez orada qo‘shiladi» (yarim tarjima ko‘rsatilmaydi).


**Sinf guruhlari** («1-guruh», «2-guruh»… — chet tili, informatika va h.k.). «Sinflar → Guruhlar»: sinfni ro‘yxat
bo‘yicha 2–4 guruhga bo‘lish yoki guruhlarni qo‘lda yaratish, nomini o‘zgartirish, o‘quvchilarni belgilash. Sinfni bir necha
xil bo‘lish mumkin — **bo‘linishlar**: masalan, «Asosiy» (1-guruh, 2-guruh) va «Texnologiya» (o‘g‘il bolalar, qiz bolalar).
O‘quvchi har bir bo‘linishda bitta guruhda bo‘ladi; bo‘linish ichida boshqa guruhdan o‘tkazish faqat tasdiqlangandan keyin
(kim qaysi guruhdan o‘tishi ko‘rsatiladi). Turli bo‘linish guruhlari bir vaqtda dars o‘tmaydi (o‘quvchi ikkalasida bo‘lishi
mumkin); guruhni boshqa bo‘linishga o‘tkazish va bo‘linish nomini o‘zgartirish shu qoidalar tekshirilgandan keyingina
bajariladi, ikki bo‘linish birlashtirilmaydi. Fan butun sinfga yoki bitta guruhga biriktiriladi: guruh fanining darslari, vazifalari, baholari va
davomati faqat shu guruh o‘quvchilari va ularning ota-onalariga tegishli — sayt, mobil ilova, bot va server bir xil qoida
bilan. Jadvalda ikki guruh bir vaqtda turli darsda bo‘lishi mumkin, lekin o‘qituvchi va xona bir vaqtda faqat bitta
joyda; butun sinf darsi guruh darslari bilan bir vaqtga qo‘yilmaydi (avval birini olib tashlaysiz — hech narsa jimgina
almashtirilmaydi), ziddiyat saqlashdan oldin sababi bilan aytiladi. Tarix himoyasi: bahosi, davomati yoki vazifasi bor
biriktiruv, guruh yoki sinf o‘chirilmaydi — o‘qituvchini almashtirish mumkin (yozuvlar saqlanadi).

**Jonli yangilanish** — ochiq sahifa va mobil ilova sahifani yangilamasdan o‘zgaradi: yangi baho yoki vazifa, to‘lov
tasdig‘i, farzandning joylashuvi (bitta server ulanishi — Server-Sent Events, `/api/events`). Bir sinfga qo‘yilgan baho
hamma ochiq sahifaga bir zumda yetadi, sahifalar esa ma’lumotni 0–2 soniya ichida tasodifiy vaqtda qayta yuklaydi —
server bir lahzada ko‘milmaydi. Internet uzilsa sahifa «Internet yo‘q» deb ko‘rsatadi va oxirgi yuklangan ma’lumotni
saqlaydi; ilova fonda bo‘lsa ulanish yopiladi (batareya va trafik sarflanmaydi).

**Tizim monitoringi** (direktor) — server ishlash vaqti, bazaga javob, API javob vaqtlari (median, 95 %), so‘rovlar
daqiqasiga, jonli ulanishlar, eng sekin yo‘llar va server, bot, sayt hamda ilovadagi kutilmagan xatolar (bir xillari
bitta qatorga yig‘iladi, kalit/token/telefon/e-pochta yashiriladi, «Hal qilindi» tugmasi) va **zaxira nusxalar** (har
kuni; har biri yangi bazaga tiklab tekshiriladi). Barcha raqamlar shu daqiqada o‘lchanadi — taxminiy qiymat yo‘q.

**Akkauntni tasdiqlash** — Telegram (@user28_cod_bot) yoki SMS kod; tasdiqlanmagan akkaunt farzandni ulay olmaydi.
**Premium obuna** (o‘quvchi va ota-ona uchun): 1 oy — 25 000, 2 oy — 45 000, 1 yil — 240 000, 3 yil — 600 000 so‘m;
sotib olish **faqat @super_adminuz_bot** orqali — karta o‘tkazmasi, chek va administrator tasdig‘i (to‘lov shlyuzi yo‘q).
Bepul — oxirgi **3 kunlik** baholar va davomat; Premium — 3 oygacha tarix (3 kun, 1, 2 yoki
3 oyni tanlash), 3 oylik hisobot, Ziyo’ning 3 oylik tahlili (sayt, ilova, bot va AI bir xil qoida bilan, serverda
tekshiriladi). Obuna tugasa ham hech qanday yozuv o‘chirilmaydi — faqat qancha orqaga ko‘rinishi o‘zgaradi.
To‘lov bilan Premium **faqat** administrator pul kartaga tushganini tekshirib tasdiqlaganda yoqiladi; platforma egasi
(Super Admin) botda foydalanuvchi ID’si bo‘yicha bepul berishi, uzaytirishi, muddatini o‘zgartirishi yoki bekor qilishi
mumkin — har biri sababi bilan tarixda. Narxlar direktor tomonidan «Obuna va to‘lovlar → Tariflar»da
o‘zgartiriladi (yangilanishda direktor o‘zgartirgan narx saqlanadi). Basic / Pro / Master darajalari hali yo‘q: ularning
imkoniyatlarini maktab belgilagach qo‘shiladi.

---

## Papka tuzilmasi

```
28-maktab/
├── bot/                     # TELEGRAM BOTLAR — alohida dastur (grammY)
│   ├── src/                 # index.ts (ishga tushirish), registry, handlers, roles/ (admin, teacher, student, parent)
│   ├── assets/telegram/     # bot avatarlari va bannerlari
│   ├── Dockerfile           # bot konteyneri
│   └── .env.example
├── server/                  # SAYT API’si (Fastify) — web/dist ni ham xizmat qiladi
│   ├── src/                 # app.ts, routes/, auth/ (sessiya, CSRF), http/, jobs.ts
│   └── .env.example
├── web/                     # VEB-SAYT (React 19, JSX, Vite, PWA)
├── mobile/                  # MOBIL ILOVA (Expo SDK 57) — alohida npm loyiha
├── packages/
│   ├── core/                # UMUMIY: baza sxemasi + migratsiyalar, xizmatlar, import, AI, PDF, fayllar
│   └── tokens/              # dizayn tokenlari (sayt + ilova)
├── e2e/                     # brauzer va bot E2E testlari
├── deploy/                  # Caddyfile, production.env.example, backup.sh
├── scripts/                 # dev.mjs (npm run dev), doctor.ts (npm run tekshir), env-merge.mjs (npm run env:yangila), launcher.sh + launcher.mjs (./sayt.sh …), package-apps.mjs (ZIP’lar)
├── data/                    # npm run dev ma’lumotlari: postgres/ (ichki baza), uploads/ (fayllar) — Git’ga tushmaydi
├── sayt.sh                  # ./sayt.sh — saytni bitta buyruq bilan (Git Bash / Linux)
├── bot.sh                   # ./bot.sh — Telegram botlarni bitta buyruq bilan
├── ilova.sh                 # ./ilova.sh — telefondagi ilovani (Expo Go) bitta buyruq bilan
├── Dockerfile               # sayt + API konteyneri
├── docker-compose.yml       # PostgreSQL + sayt + bot + Caddy (HTTPS)
└── biome.jsonc              # lint + format qoidalari
```

Talablardagi nomlar bilan moslik (papka nomlari ataylab o‘zgartirilmagan — skriptlar, Docker va yo‘riqnomalar shularga tayanadi):

| Talabda | Loyihada |
|---|---|
| `BOT/` | `bot/` — faqat Telegram bot kodi |
| `WEB-SAYT/` | `web/` — faqat sayt (React JSX) |
| `ILOVA/` | `mobile/` — faqat mobil ilova (Expo) |
| `BACKEND/API` | `server/` — Fastify API (sayt, ilova va bot uchun yagona backend) |
| `BACKEND/DATABASE`, `BACKEND/MIGRATIONS` | `packages/core/src/db` (sxema) va `packages/core/drizzle` (migratsiyalar) |
| `BACKEND/AI-SERVICES` | `packages/core/src/ai` (Claude, ChatGPT, Gemini) va `packages/core/src/services/ai-*.ts` |

---

## Ishga tushirish — `npm install` va `npm run dev`

Kerak faqat **[Node.js](https://nodejs.org) ≥ 22.12** (tavsiya — 22 yoki 24 LTS). PostgreSQL’ni alohida o‘rnatish
shart emas. Loyiha papkasida istalgan terminalda (Git Bash, PowerShell, cmd, Linux/macOS):

```bash
npm install       # bir marta (va package.json o‘zgarganda): sayt, API, botlar va ichki PostgreSQL (~40 MB, internet kerak)
npm run dev       # sayt + API + baza + Telegram botlar
npm run hammasi   # yuqoridagilar + MOBIL ILOVA (Expo) telefonda — bitta buyruq bilan hammasi
```

**Yoki tayyor fayllar** — Git Bash’da `./fayl.sh`, Windows’da faylni ikki marta bosish ham bo‘ladi. Har biri Node.js’ni
tekshiradi va kutubxonalar yo‘q bo‘lsa o‘zi o‘rnatadi:

| Fayl | Nima ishga tushadi | PostgreSQL |
|---|---|---|
| **`./sayt-bot.sh`** | **sayt + Telegram botlar — bitta oynada** (= `npm run dev`) | shart emas (ichki baza) |
| **`./hammasi.sh`** | sayt + botlar + **mobil ilova** (QR kod) (= `npm run hammasi`) | shart emas (ichki baza) |
| `./sayt.sh` | faqat sayt — alohida oynada, production rejimi | kerak (PostgreSQL 14+) |
| `./bot.sh` | faqat Telegram botlar — alohida oynada (saytning bazasiga ulanadi) | saytniki |
| `./ilova.sh` | faqat mobil ilova (ishlab turgan saytga ulanadi) | — |
| `./kalit.sh` | AI kalitlari va bot tokenlarini kiritish | — |

Yuklab olinadigan ZIP’lar ham shunday nomlangan: **`28-maktab-hammasi`** (hammasi; ichida `28-maktab/` papkasi),
**`28-maktab-sayt-va-bot`** (sayt + botlar, ilovasiz), alohida **`28-maktab-sayt`**, **`28-maktab-bot`**, **`28-maktab-ilova`**.
Ularni `npm run package:apps` yig‘adi.

**Kalit va tokenlarni kiritish — `./kalit.sh`** (Git Bash). Menyudan tanlaysiz, yozganda ekranda ko‘rinmaydi; kalit
avval xizmatning o‘zida tekshiriladi (bepul so‘rov — hech narsa sarflanmaydi), so‘ng to‘g‘ri faylga yoziladi
(AI kaliti — `server/.env`, u yo‘q bo‘lsa `.env`; bot tokenlari — `bot/.env`), eski fayl `data/env-backups` ga nusxalanadi:

```bash
./kalit.sh          # menyu: 1) Gemini — bepul · 2) Groq — bepul · 3) Claude · 4) ChatGPT · 5) Telegram bot tokenlari
./kalit.sh groq     # faqat bitta kalit (gemini | groq | claude | chatgpt | bot)
```

**Bepul AI kaliti (sinash uchun)** — bittasi ham yetadi, ikkalasi bo‘lsa biri limitga yetganda ikkinchisi javob beradi:

| Xizmat | Kalit olish | Bepul | Eslatma |
|---|---|---|---|
| **Google Gemini** | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) — Google hisobi bilan, karta shart emas | `gemini-3.8-flash` (standart), `gemini-3.5-flash-lite` — daqiqalik va kunlik limit bilan | Google qoidasi: Gemini API **18 yoshdan kattalar** uchun va 18 yoshgacha bo‘lganlar foydalanadigan xizmatlarda ishlatilmasligi kerak — sinash uchun mos, o‘quvchilar bilan doimiy ishlatishdan oldin hisobga oling. Bepul tarifda yuborilgan matnni Google o‘qishi va mahsulotlarini yaxshilashga ishlatishi mumkin |
| **Groq** | [console.groq.com/keys](https://console.groq.com/keys) — ro‘yxatdan o‘tib | `openai/gpt-oss-120b` (standart) — daqiqasiga ~30 so‘rov, kunlik limit | faqat savol-javob (PDF/rasm importini o‘qimaydi); so‘rovlarni odatda saqlamaydi |

Bepul limit tugasa foydalanuvchi «hozir band — N soniyadan so‘ng» yoki «bugungi limit tugadi — ertaga» degan aniq xabar
oladi («sozlamada muammo» emas); Gemini avval o‘z zaxira bepul modeliga (`GEMINI_FALLBACK_MODEL`, standart
`gemini-3.5-flash-lite`) o‘tadi, so‘ng navbatdagi xizmatga. Groq’ning daqiqalik token limitiga sig‘maydigan uzun suhbatda
eng eski xabarlar tashlab qayta so‘raladi. Limitlar xizmatlar sahifasida o‘zgarib turadi.

`npm run dev` tartib bilan:

1. **Baza.** `server/.env` (yoki ildizdagi `.env`) da haqiqiy `DATABASE_URL` bo‘lsa — o‘sha baza (yo‘q bo‘lsa yaratiladi).
   Bo‘lmasa — loyiha ichidagi **ichki PostgreSQL**: `data/postgres` da, faqat shu kompyuterdan (127.0.0.1) ochiladi,
   paroli tasodifiy (`data/dev-postgres.json`). Birinchi marta tayyorlash 10–30 soniya.
2. **Jadvallar** — migratsiyalar avtomatik.
3. **API** (`server/`) — http://localhost:4000; kod o‘zgarsa o‘zi qayta ishga tushadi.
4. **Sayt** (`web/`, React + JSX, Vite) — **http://localhost:5173**; kod o‘zgarsa brauzerda darhol yangilanadi.
5. **Telegram bot** (`bot/`) — `bot/.env` da token bo‘lsa (polling rejimi: domen va HTTPS shart emas). Ramkada har bir
   botning **haqiqiy** holati chiqadi: `✓ @bot_nomi` yoki `✗` va sababi (token noto‘g‘ri, boshqa joyda ishlab turibdi…).
   Bitta bot bir vaqtda faqat bitta jarayonda ishlaydi (ikkinchisi kutib turadi). Yakuniy ramkada har bot alohida qatorda:
   Premium va Super Admin boti (`TELEGRAM_ADMIN_BOT_TOKEN`), tasdiqlash kodlari boti (`TELEGRAM_BOT_TOKEN`), rol botlari;
   tokeni yo‘q bot «o‘chiq — … yo‘q» deb chiqadi — hech qachon «ishlayapti» emas. **Ctrl+C** API, sayt, botlar va ichki
   PostgreSQL’ni to‘xtatadi; qayta `npm run dev` toza ishga tushadi.
6. **AI «Ziyo»** — `server/.env` dagi kalit(lar) bilan; sayt ishga tushganda har bir kalit bitta kichik savol bilan
   haqiqatan tekshiriladi (`[ai] … ulandi ✓` yoki `✗` va sababi).
7. **Brauzer** ochiladi. Birinchi marta — «Administrator yarating» sahifasi (`/setup`): bir martalik sozlash kodi terminalda
   chiqadi va havola orqali o‘zi to‘ldiriladi; login, ism va parolni yozasiz — tizimga kirasiz. Kod birinchi
   administrator yaratilishi bilan bekor bo‘ladi.

Port band bo‘lsa, keyingi bo‘sh port olinadi — haqiqiy manzillar terminaldagi ramkada. To‘xtatish: **Ctrl+C** (ichki
PostgreSQL ham to‘xtaydi). Keyingi safar faqat `npm run dev` — ma’lumotlar saqlanadi.

| Buyruq | Nima |
|---|---|
| `npm run dev -- --no-open` | brauzerni ochmasdan |
| `npm run dev -- --no-bot` | Telegram botlarsiz |
| `npm run dev -- --stop` | oynasi yopilib ketgan `npm run dev` ni va ichki PostgreSQL’ni to‘xtatadi |
| `npm run hammasi` | hammasi + **mobil ilova**: kutubxonalari yo‘q bo‘lsa o‘rnatadi (birinchi marta 2–5 daqiqa), API ni Wi-Fi tarmog‘iga ochadi, Expo’ni ishga tushiradi va ramkada **QR kod** chizadi — telefonda **Expo Go** bilan skanerlang (telefon va kompyuter bitta Wi-Fi’da). Ctrl+C hammasini, Expo’ni ham to‘xtatadi |

**`npm run hammasi` da telefon ochilmasa:** Windows’da Wi-Fi tarmog‘i «Private» bo‘lsin (Sozlamalar → Tarmoq → Wi-Fi →
xususiyatlar), Firewall so‘rasa — «Ruxsat berish» (Node.js); kompyuter Wi-Fi’ga ulanmagan bo‘lsa ilova o‘chiq qoladi (sayt va
botlar ishlayveradi). Bu rejimda API shu Wi-Fi tarmog‘idagi qurilmalarga ochiq — begona tarmoqda (kafe, mehmonxona)
ishlatmang. Bir nechta tarmoq bo‘lsa manzilni qo‘lda bering: `M28_LAN_IP=192.168.1.5 npm run hammasi`.

**Bot:** Telegram’da @BotFather → `/newbot`, so‘ng `bot/.env` fayli (namuna — [`bot/.env.example`](bot/.env.example)):

```
TELEGRAM_BOT_TOKEN=123456789:AA...
```

Bitta bot **hamma rollarga** xizmat qiladi: har kim hisobini ulagach (sayt → «Profil va Telegram» → «Telegramni
ulash») o‘z menyusini ko‘radi; ikki rolli odam `/rol` bilan almashadi. Xohlasangiz har bir rolga alohida bot ham bo‘ladi:
`BOT_ADMIN_TOKEN=…`, `BOT_TEACHER_TOKEN=…`, `BOT_STUDENT_TOKEN=…`, `BOT_PARENT_TOKEN=…` (tokeni bo‘lgan rol o‘z botini ishlatadi).
**To‘rttala rolning o‘z boti bo‘lsa**, `TELEGRAM_BOT_TOKEN` — **5-bot, yordam boti**: hisob qanday ochiladi, saytga kirish,
parolni tiklash, Telegramni ulash va rol botlariga havolalar; saytdagi «Telegramni ulash» kodini unga yuborsangiz, tugma
bilan to‘g‘ri rol botiga yo‘naltiradi (hisobni rol boti ulaydi). U maktab ma’lumotlarini ko‘rsatmaydi va shaxsiy narsa so‘ramaydi.
Tokenlarni qo‘lda yozish o‘rniga: `./kalit.sh bot` (har bir token Telegram’da tekshiriladi).

**AI «Ziyo»:** `./kalit.sh` bilan kiriting (yoki `server/.env` / ildizdagi `.env` ga o‘zingiz yozing) — bittasi ham yetadi:

```
GEMINI_API_KEY=AIza...      # bepul: aistudio.google.com/apikey
GROQ_API_KEY=gsk_...        # bepul: console.groq.com/keys
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
```

Kalitlar faqat serverda qoladi: brauzer, ilova va bot ularni ko‘rmaydi; botdagi «🤖 Ziyo AI» savollariga ham sayt serveri
javob beradi. Asosiy va zaxira xizmat, modellar, haqiqiy ulanish tekshiruvi, xatolar va sarflangan tokenlar — saytda:
platforma egasi (SUPER_ADMIN) → **«AI provayderlari»** (maktab direktorida — faqat o‘z maktabining «AI qoidalari»). Boshqa nomlar ham tushuniladi (`AI_API_KEY` + `AI_PROVIDER`, `CLAUDE_API_KEY`,
`GOOGLE_API_KEY`, `BOT_TOKEN`), token yoki kalit «noto‘g‘ri» faylga yozilgan bo‘lsa ham `npm run dev` uni topib, to‘g‘ri
dasturga uzatadi va qayerga ko‘chirish kerakligini aytadi.

**Direktor (bosh administrator):** parolni o‘zingiz tanlaysiz — kodda hech qanday parol yo‘q. Birinchi ishga tushirishda
brauzerda `/setup` sahifasida login va parol yozasiz. Yoki `server/.env` ga yozasiz — sayt ishga tushganda direktor hisobi
o‘zi yaratiladi (shu login bilan administrator bor bo‘lsa — paroli o‘rnatiladi va hisob faollashtiriladi):

```
DIRECTOR_LOGIN=direktor
DIRECTOR_PASSWORD=...
DIRECTOR_NAME=Familiya Ism
```

Terminalda `[direktor] «direktor» hisobi yaratildi` (yoki `paroli … o‘rnatildi`) chiqadi; parolning o‘zi hech qayerda
ko‘rsatilmaydi va bazada faqat tuzlangan xesh saqlanadi. Keyin saytda parolni o‘zgartirsangiz, yangisi o‘z kuchida qoladi.
Parol esdan chiqsa — `DIRECTOR_PASSWORD` ni yangi qiymatga o‘zgartirib, `npm run dev` ni qayta ishga tushiring.

**Tekshiruv:** `npm run tekshir` — shu kompyuterda haqiqiy so‘rovlar bilan tekshiradi: tokenlar va kalitlar qayerda
yozilgan, Telegram har bir tokenni qabul qiladimi (va shu token bilan boshqa joyda bot ishlab turmaydimi), har bir AI
xizmati haqiqatan javob beradimi (bitta kichik savol — bir necha token), baza. Kalitlar faqat yashirilgan holda
ko‘rsatiladi (`sk-ant-…ab12`).

**Ma’lumotlar** `data/` da: `data/postgres` — baza, `data/uploads` — yuklangan fayllar (ikkalasi Git’ga tushmaydi).
Hammasini boshidan boshlash: `npm run dev` to‘xtagan paytda `data/` ni o‘chiring — **barcha ma’lumot o‘chadi**.

**Muammo bo‘lsa:**

| Terminaldagi xabar | Yechim |
|---|---|
| «Microsoft Visual C++ Redistributable kerak» (Windows) | [vc_redist.x64.exe](https://aka.ms/vs/17/release/vc_redist.x64.exe) ni o‘rnating, so‘ng `npm run dev` |
| «Node.js … juda eski» | Node.js 22 yoki 24 LTS o‘rnating, terminalni qayta oching |
| «… o‘rnatilmagan. Avval loyiha papkasida: npm install» | `npm install` (internet kerak) |
| «npm run dev allaqachon ishlab turibdi» | o‘sha oynada Ctrl+C; oyna yopilib ketgan bo‘lsa — `npm run dev -- --stop` |
| «PostgreSQL root foydalanuvchisi nomidan ishlamaydi» (Linux) | oddiy foydalanuvchi bilan ishga tushiring yoki `server/.env` da `DATABASE_URL` yozing |
| «… uchun ichki PostgreSQL yo‘q» (masalan, Windows ARM) | PostgreSQL 14+ o‘rnating va `server/.env` da: `DATABASE_URL=postgres://postgres:PAROL@localhost:5432/maktab28` |
| «Jadvallarni tayyorlab bo‘lmadi» | yuqoridagi «→» izohini o‘qing (odatda `DATABASE_URL` dagi parol xato yoki PostgreSQL ishlamayapti) |
| `DATABASE_URL: hali namunadagidek (USER:PASSWORD)` | `.env` namunadan nusxalangan. `npm run dev` uchun `DATABASE_URL` kerak emas: `server/.env` va ildizdagi `.env` dan shu qatorni o‘chiring (yoki boshiga `#` qo‘ying) — ichki PostgreSQL ishlatiladi. `npm run dev` o‘zi bu qatorni e’tiborsiz qoldiradi va qaysi faylda ekanini aytadi; `./sayt.sh` esa PostgreSQL ma’lumotlarini so‘raydi |
| `FATAL ERROR: Zone Allocation failed - process out of memory` (yoki `JavaScript heap out of memory`) | kompyuterda bo‘sh xotira tugagan. `npm run dev` xatodan keyin sababini va hozirgi bo‘sh xotirani yozadi; `npm run tekshir` ham ko‘rsatadi. Brauzer tablari va og‘ir dasturlarni yoping; loyiha **OneDrive** ichida bo‘lsa — to‘xtatib, `C:\28-maktab` kabi joyga ko‘chiring (OneDrive `node_modules` va bazani sinxronlab xotira va diskni band qiladi); 64-bit Node.js LTS ishlating; Windows virtual xotirasi «System managed size» bo‘lsin. `NODE_OPTIONS` bilan limitni oshirish bu xatoni tuzatmaydi |
| `npm install` uzilib qoladi | internet/proksi: `npm config get proxy`; qayta urinib ko‘ring (ichki PostgreSQL paketi ~40 MB) |
| «Botlar: o‘chiq — token yo‘q» | `bot/.env` ga `TELEGRAM_BOT_TOKEN=…` yozing (Notepad «.env.txt» qilib saqlamasin) |
| «✗ … Token noto‘g‘ri (401 Unauthorized)» | @BotFather → /mybots → bot → API Token ni qayta nusxalang (bo‘sh joy va qo‘shtirnoqsiz) |
| «✗ … boshqa joyda bot ishlab turibdi (409 Conflict)» | shu token bilan boshqa kompyuter, server (hosting) yoki oynada ishlayotgan botni to‘xtating — bot o‘zi qayta ulanadi |
| «Telegram serveriga ulanib bo‘lmadi» | internet, VPN yoki proksi; bot o‘zi qayta urinib turadi |
| `[ai] … ishlamadi ✗` | sababi yonida: kalit noto‘g‘ri, hisobda mablag‘ yo‘q, model nomi xato…; `npm run tekshir` va «AI sozlamalari» sahifasi |
| «Bepul tarif limiti (daqiqalik / kunlik) tugadi» | bepul kalitning limiti: biroz (yoki ertagacha) kuting; ko‘proq kerak bo‘lsa — ikkinchi bepul xizmat qo‘shing (`./kalit.sh`: Gemini + Groq) yoki pullik tarifga o‘ting |
| «Bu model bepul tarifda yo‘q» | AI sozlamalarida bepul modelni tanlang (`gemini-3.8-flash` yoki `gemini-3.5-flash-lite`) |
| «Bu xizmat server turgan mamlakatdan ishlamaydi» | o‘sha xizmat bu mamlakatdan ruxsat bermaydi — boshqa xizmat kalitini qo‘shing |
| «N ta sozlama .env fayllarida har xil qiymat bilan yozilgan: …» | bir nom ikki faylda turlicha. `npm run tekshir` qaysi dastur qaysi fayldagisini olishini aytadi — ortiqchasini o‘chiring yoki bir xil qiling. Boshqa nusxadan olib kirish: `npm run env:yangila -- PAPKA` |
| Botga /start yubordim — «hisobingizni ulang» deydi | bu to‘g‘ri: saytga kiring → «Profil va Telegram» → «Telegramni ulash» → «Telegramda ochish» |
| Direktor paroli esdan chiqdi | `server/.env` da `DIRECTOR_PASSWORD=` ni yangi parolga o‘zgartiring va `npm run dev` ni qayta ishga tushiring |
| `[direktor] o‘rnatilmadi — …` | sababi yonida: parol qoidasi (kamida 8 belgi, harf va raqam), login ko‘rinishi yoki login boshqa foydalanuvchida band |

---

## Tez sinab ko‘rish — Docker Desktop bilan

Production’ga eng yaqin variant. Faqat [Docker Desktop](https://www.docker.com/products/docker-desktop/) kerak.

1. Loyiha papkasida terminal oching.
2. Sozlamalar fayli: `cp deploy/production.env.example .env` (Windows: `copy deploy\production.env.example .env`).
   `.env` da: `DOMAIN=localhost`, `POSTGRES_PASSWORD=` ga uzun parol (harf va raqam), bot tokenlari (bo‘lsa) va
   **`TELEGRAM_MODE=polling`** (lokal kompyuterda HTTPS yo‘q; token bo‘lmasa `off`).
3. Ishga tushirish (birinchi marta 3–5 daqiqa):
   `docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build`
4. Birinchi administrator: brauzerda **http://localhost:4000/setup**. Sozlash kodi — sayt logida:
   `docker compose logs site` → «Sozlash kodi: ….-….» qatori. (Yoki terminalda:
   `docker compose exec site node packages/core/dist/scripts/create-admin.js --login direktor --name "Ism Familiya"`;
   Git Bash’da oldiga `winpty`.)
5. Brauzer: **http://localhost:4000** → «Platformaga kirish». Botlar holati: Bosh panel → «Tizim holati».
6. Loglar: `docker compose logs -f site` va `docker compose logs -f bot`. To‘xtatish: `docker compose down`.

---

## Boshqa usullar

### Git Bash skriptlari — o‘rnatilgan PostgreSQL bilan

Har bir qism — alohida dastur, alohida oyna. Loyiha papkasida (o‘ng tugma → **Open Git Bash here**):

| Oyna | Buyruq | Nima qiladi |
|---|---|---|
| 1 | `./sayt.sh` | PostgreSQL parolini so‘raydi (ekranda ko‘rinmaydi), bazani va birinchi administratorni yaratadi, saytni yig‘ib **http://localhost:4000** da ochadi |
| 2 | `./bot.sh` | sayt sozlamalarini o‘zi topadi, bot tokenini so‘raydi (bitta bot hamma rollar uchun; xohlasangiz har bir rolga alohida; ko‘rinmaydi, Telegram’da tekshiriladi), botni ishga tushiradi |
| 3 | `./ilova.sh` | telefondagi ilovani shu kompyuterdagi saytga ulaydi va QR kod chiqaradi — telefonda **Expo Go** bilan skanerlang |

Avval 1-oyna: bot va ilova saytning sozlamalarini (baza, fayllar papkasi, port) oladi. Keyingi safar ham xuddi shu
buyruqlar — savolsiz. To‘xtatish — o‘sha oynada Ctrl+C; sozlamalarni o‘zgartirish — `--setup`. Kerak: Node.js LTS,
PostgreSQL 16 va Git for Windows (havolalar — [`server/README.md`](server/README.md#ishga-tushirish)). `./sayt.sh` yozgan
`server/.env` dagi bazani `npm run dev` ham ishlatadi.

Alohida ZIP’lar bilan ham xuddi shunday: `28-maktab-sayt`, `28-maktab-bot` va `28-maktab-ilova` ni bitta papkaga yonma-yon
oching — `./bot.sh` va `./ilova.sh` sayt papkasini o‘zi topadi (Windows’ning «Extract All» qo‘shaloq papkasini ham; eski
nomlar `28-maktab-web-sayt` va boshqalar ham taniladi). PostgreSQL o‘rnatmasdan sayt va botlar birga — `./sayt-bot.sh`. Batafsil: [sayt](server/README.md#ishga-tushirish), [botlar](bot/README.md#windows--git-bash-botsh),
[ilova](mobile/README.md#telefonda-sinash--ilovash).

### Replit

**Hali sozlanmagan va sinalmagan** (`.replit` yo‘q) — Replit’da ishlaydi deb aytilmaydi. Ma’lum cheklovlar
([batafsil](ARCHITECTURE.md#10-joylashtirish-variantlari-va-replit)): published ilovaning fayl tizimi har publish’da
tozalanadi (yuklangan fayllar va zaxiralar uchun doimiy ombor kerak — hali yo‘q); Autoscale ish bo‘lmaganda uxlaydi
(polling bot, eslatmalar va kunlik zaxira to‘xtaydi) — doim ishlashi uchun Reserved VM yoki bot uchun webhook; bepul
rejada 24/7 kafolati yo‘q. Baza — Replit PostgreSQL (`DATABASE_URL` Secret), nomlar — yuqoridagi jadval. Reja:
[`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), 2-bosqich.

### Qo‘lda va production rejimi

```bash
npm ci                            # sayt, bot, core va tokenlar (mobil ilova alohida o‘rnatiladi)
cp .env.example .env              # DATABASE_URL (# ni olib), bot tokenlari va boshqalarni yozing
npm run db:migrate                # baza yo‘q bo‘lsa yaratadi, jadvallarni tayyorlaydi (sayt va bot ishga tushganda ham avtomatik)
npm run create-admin -- --login direktor --name "Ism Familiya"   # birinchi admin (yoki brauzerda /setup)

npm run build                     # core, server, bot va web
npm run start:site                # sayt + API: http://localhost:4000 (web/dist ni o‘zi beradi)
npm run start:bot                 # botlar — alohida jarayon (/health: http://localhost:4100/health)
```

Faqat bitta qismni yig‘ish: `npm run build:site` yoki `npm run build:bot`. Qismlarni alohida ishlab chiqish rejimida:
`npm run dev:server`, `npm run dev:web`, `npm run dev:bot` (bazani `.env` dan oladi; `npm run dev` esa hammasini birga).

Git Bash’da `create-admin` parolni o‘zi yashirin so‘ray olmaydi (mintty npm’dan ishga tushgan dasturga terminal bermaydi) —
parolni bash so‘raydi: `read -rsp "Admin paroli: " ADMIN_PASSWORD; echo; export ADMIN_PASSWORD`, so‘ng `create-admin`
buyrug‘i va `unset ADMIN_PASSWORD`. Brauzerdagi `/setup` bunday muammosiz.

`.env` qayerdan o‘qiladi: har bir dastur avval o‘z papkasidagi `.env` ni (`server/.env`, `bot/.env`), bo‘lmasa
loyiha ildizidagi `.env` ni o‘qiydi; `npm run db:migrate` va `npm run create-admin` ham sayt papkasidan (`server/`)
ishlaydi. Muhitda allaqachon berilgan qiymatlar ustun turadi. Windows Notepad yoki PowerShell yozgan fayllar (UTF-8 BOM,
CRLF) ham to‘g‘ri o‘qiladi.

---

## Muhit o‘zgaruvchilari

To‘liq ro‘yxat va izohlar: [`.env.example`](.env.example) (lokal, ikkalasi uchun), [`server/.env.example`](server/.env.example),
[`bot/.env.example`](bot/.env.example), [`deploy/production.env.example`](deploy/production.env.example) (Docker).
**`.env` hech qachon Git’ga tushmaydi.**

Har bir dastur avval **o‘z faylini** (`server/.env` — sayt, `bot/.env` — bot), keyin ildizdagi `.env` ni o‘qiydi.
`npm run tekshir` bir nom bir necha faylda har xil qiymat bilan yozilganini (qaysi dastur qaysi faylnikini olishi bilan),
sayt va bot uchun bir xil bo‘lishi shart sozlamalar (`DATABASE_URL`, `UPLOAD_DIR`, `PUBLIC_ORIGIN`, `TZ_SCHOOL`,
`TEMP_PASSWORD_DAYS`) farq qilsa — xato sifatida, dasturlar o‘qimaydigan nomlarni (`ANTROPIC_API_KEY` kabi xato yozuv)
aytadi. Faqat nomlar ko‘rsatiladi, qiymatlar hech qachon.

**Sozlamalarni boshqa nusxadan olib kirish** (masalan, `.env` fayllari alohida arxivda kelgan yoki eski papkada qolgan):
fayllarni **ustidan nusxalamang** — shu buyruq qiymatlarni joyida yozadi, qolgan hamma narsa (boshqa sozlamalar,
izohlar) saqlanadi:

```bash
npm run env:yangila -- ../28-maktab-env --faqat-korsat   # avval nima o‘zgarishini ko‘ring (hech narsa yozilmaydi)
npm run env:yangila -- ../28-maktab-env                  # keyin yozing
```

Papka ichida `.env`, `server/.env`, `bot/.env` (bittasi ham yetadi). Qoidalar: bo‘sh qiymat mavjudini o‘chirmaydi;
namunadagi qiymatlar (`USER:PASSWORD`, `123456789:AA…`) olib kirilmaydi; faylda qolgan namuna `DATABASE_URL` `#` bilan
yopiladi; yo‘q fayl faqat dasturga yangi narsa bersa yaratiladi; yozishdan oldin eski fayllar `data/env-backups/<vaqt>/`
ga nusxalanadi; sayt va bot har xil bazaga ulanib qoladigan o‘zgarish — rad etiladi (hech narsa yozilmaydi). Ekranga
faqat sozlama nomlari chiqadi. Nusxalarda ham kalitlar bor: ular Git’ga va ZIP’larga tushmaydi, keraksizlarini o‘zingiz
o‘chiring.

| O‘zgaruvchi | Kim ishlatadi | Izoh |
|---|---|---|
| `DATABASE_URL` | sayt + bot | **bitta baza** — majburiy |
| `PUBLIC_ORIGIN` | sayt + bot | saytning aniq manzili (CSRF, cookie, PDF va bot xabarlaridagi havolalar) |
| `UPLOAD_DIR` | sayt + bot | yuklangan fayllar papkasi; **ikkalasi uchun bir xil** bo‘lishi shart (standart `data/uploads`, loyiha ildiziga nisbatan) |
| `MAX_UPLOAD_MB` | sayt + bot | standart 20 (Telegram botlar 20 MB dan katta faylni yuklab ololmaydi) |
| `VIDEO_MAX_MB`, `VIDEO_STORAGE_GB` | sayt | onlayn dars videosi (MP4/WebM): bitta videoning eng katta hajmi (standart 500 MB) va hamma videolar uchun joy (standart 20 GB). Chegaradan o‘tadigan yoki diskda 1 GB dan kam joy qoldiradigan video qabul qilinmaydi |
| `TZ_SCHOOL` | sayt + bot | standart `Asia/Tashkent` |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (`LIVEKIT_API_URL`, `LIVE_DOMAIN`, `RECORDING_MAX_MB`) | sayt | jonli efir va majlis (LiveKit server). Odatda **yozish shart emas**: `npm run dev` kompyuterning o‘z LiveKit’ini, `deploy/ornatish.sh` serverdagisini o‘zi sozlaydi; boshqa server (LiveKit Cloud) uchun yoziladi. Kalit va sir faqat serverda — `docs/LIVE.md` |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY` | sayt (+ bot: faqat PDF/rasm importini o‘qish; Groq o‘qimaydi) | ixtiyoriy: «Ziyo» (sayt, ilova, bot) va PDF/rasm importini o‘qish. Gemini va Groq — bepul kalit bilan ham. Kalitlar faqat serverda — brauzer va telefonga hech qachon yuborilmaydi. Kiritish: `./kalit.sh` |
| `AI_PROVIDER`, `AI_FALLBACK` | sayt | asosiy va zaxira xizmat (`anthropic`, `openai`, `gemini`, `groq`) — admin panel o‘z tartibini saqlaguncha |
| `ANTHROPIC_MODEL`, `OPENAI_MODEL`, `GEMINI_MODEL`, `GROQ_MODEL` | sayt | modellar (standart: `claude-haiku-5-5`, `gpt-5.6-luna`, `gemini-3.8-flash`, `openai/gpt-oss-120b`); admin panelda ham o‘zgartiriladi |
| `GEMINI_FALLBACK_MODEL` | sayt + bot | Gemini’ning zaxira bepul modeli: tanlangan model bepul limitiga yetsa (yoki bepul tarifi bo‘lmasa) savol bir marta shunga beriladi (standart `gemini-3.5-flash-lite`; `off` — hech qachon) |
| `AI_EXTRACT_MODEL`, `OPENAI_EXTRACT_MODEL`, `GEMINI_EXTRACT_MODEL` | sayt + bot | PDF/rasm importini o‘qiydigan modellar: Claude (standart `claude-sonnet-5-5`), zaxiradagi ChatGPT va Gemini (bo‘sh = yuqoridagi model) |
| `AI_DAILY_LIMIT`, `AI_MAX_OUTPUT_TOKENS`, `AI_TIMEOUT_MS`, `AI_STARTUP_CHECK`, `AI_ENABLED` | sayt | kunlik javoblar (40), javob uzunligi, kutish vaqti (90 s), ishga tushishda tekshiruv (`auto`/`off`), umuman o‘chirish |
| `HOST`, `PORT`, `SESSION_TTL_DAYS`, `RATE_LIMIT_PER_MIN` | sayt | standart `0.0.0.0`, `4000`, 14, 600 |
| `TRUST_PROXY` | sayt | oldidagi proksilar soni: standart 0 (mijozning `X-Forwarded-For` sarlavhasiga ishonilmaydi); Docker’da Caddy uchun 1 |
| `TEMP_PASSWORD_DAYS` | sayt + bot | vaqtinchalik parol (yangi hisob, parolni tiklash) necha kun amal qiladi: standart 7 (1–90). Ikkalasida bir xil bo‘lsin |
| `LOG_LEVEL` | sayt | so‘rovlar logi: standart `info` (prod) / `debug`; `./sayt.sh` va `npm run dev` `warn` ishlatadi |
| `M28_SETUP_CODE` | sayt | ixtiyoriy: birinchi administrator uchun `/setup` kodini o‘zingiz berasiz (8 raqam, masalan `4821-7365`); bo‘lmasa sayt tasodifiy kod yaratib, logga yozadi |
| `DIRECTOR_LOGIN`, `DIRECTOR_PASSWORD`, `DIRECTOR_NAME` | sayt | ixtiyoriy: direktor hisobi sozlamadan — sayt ishga tushganda yaratiladi yoki paroli o‘rnatiladi (faqat qiymat yangi bo‘lsa). Bo‘sh = `/setup` |
| `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `ESKIZ_FROM`, `SMS_CODE_TEXT` | sayt | akkauntni SMS kod bilan tasdiqlash (Eskiz.uz). Bo‘sh = tasdiqlash yopiq. Matn Eskiz kabinetida tasdiqlangan bo‘lishi kerak (`{code}` — kod o‘rni) |
| *(Premium to‘lovi)* | — | to‘lov shlyuzi kaliti **kerak emas**: Premium @super_adminuz_bot (`TELEGRAM_ADMIN_BOT_TOKEN`) orqali karta o‘tkazmasi bilan sotiladi; qabul qiluvchi karta saytdagi «Karta to‘lovlari» sahifasida kiritiladi (bazada, `.env`/kod/git’da emas) |
| `BACKUP_DIR`, `BACKUP_HOUR`, `BACKUP_KEEP`, `BACKUP_FILES`, `BACKUP_VIDEOS`, `PG_BIN_DIR` | sayt | zaxira nusxa: papka (`data/backups`), har kuni soat (3; `off`), nechtasi saqlanadi (14), fayllar ham (`true`), onlayn dars videolari ham (`false` — katta hajm: saqlangan har zaxirada hammasi qayta bo‘lardi; videolarni alohida nusxalang yoki `true` qiling va disk joyini hisoblang), `pg_dump`/`pg_restore` papkasi (PATH’da bo‘lmasa) |
| `TELEGRAM_BOT_TOKEN` | **faqat bot** | bitta bot hamma rollar uchun (@BotFather). Sayt uni hech qachon ko‘rmaydi |
| `BOT_ADMIN_TOKEN` … `BOT_PARENT_TOKEN` | **faqat bot** | har bir rolga alohida bot (ixtiyoriy); bo‘sh = o‘sha rol `TELEGRAM_BOT_TOKEN` ni ishlatadi |
| `TELEGRAM_MODE` | bot | `polling` (HTTPS’siz) · `webhook` (prod) · `off` |
| `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_WEBHOOK_BASE_URL` | bot | webhook’da majburiy (`openssl rand -hex 32`; HTTPS manzil) |
| `BOT_HOST`, `BOT_PORT` | bot | botning kichik HTTP serveri: `/health` va webhook (standart 4100) |

Mobil ilova uchun yagona sozlama — `mobile/.env` dagi `EXPO_PUBLIC_API_URL` (sayt manzili). U yerga hech qachon kalit qo‘yilmaydi.
Telefonda uni kirish oynasidagi «Server» bilan boshqa 28-MAKTAB serveriga almashtirish mumkin; maktab serveri hali yo‘q
bo‘lsa — kompyuterda `npm run telefon` (bir Wi-Fi’da), batafsil: `mobile/README.md`.

### Hosting qo‘llanmalaridagi nomlar (Replit Secrets va boshqalar)

Ba’zi qo‘llanmalar (masalan, Replit Secrets) boshqa nomlarni ishlatadi. Ular qabul qilinadi — bizning nom bo‘sh bo‘lsa,
qiymat avtomatik o‘tkaziladi (`npm run tekshir` buni faqat nomlar bilan aytadi). Qiymatlarni hech qachon kodga yozmang.

| Qo‘llanmadagi nom | Loyihada | Izoh |
|---|---|---|
| `DATABASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `AI_PROVIDER` | xuddi shu | |
| `AI_MODEL` | `AI_PROVIDER` ning modeli (`GEMINI_MODEL` va h.k.) | o‘tkaziladi |
| `TELEGRAM_USER_BOT_TOKEN` | `TELEGRAM_BOT_TOKEN` | o‘tkaziladi: foydalanuvchilar uchun bot (yolg‘iz bo‘lsa — hamma rollar uchun) |
| `APP_BASE_URL` | `PUBLIC_ORIGIN` | o‘tkaziladi (oxiridagi `/` olib tashlanadi) |
| `WEBHOOK_SECRET` | `TELEGRAM_WEBHOOK_SECRET` | o‘tkaziladi (faqat webhook rejimida kerak) |
| `SESSION_SECRET`, `JWT_SECRET` | — | **kerak emas**: sessiya tokeni tasodifiy, bazada faqat SHA-256 xeshi saqlanadi; JWT ishlatilmaydi |
| `TELEGRAM_ADMIN_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID` | xuddi shu | **Premium boti** (@super_adminuz_bot): Premium buyurtmasi, karta ma’lumoti, chek va ADMIN/SUPER_ADMIN tasdig‘i; `TELEGRAM_ADMIN_CHAT_ID` — platforma egasining chati («Platforma egasi» bo‘limi ham shu botda). Tasdiqlash kodi bermaydi. `BOT_ADMIN_TOKEN` bilan adashtirmang — u maktab ma’muriyatining boti |

---

## Telegram botlarni ulash

1. @BotFather’da bitta bot yarating va tokenini `TELEGRAM_BOT_TOKEN` ga yozing (hamma rollar shu botda; ikki rolli
   odam `/rol` bilan almashadi) — yoki har bir rolga alohida bot (`BOT_ADMIN_TOKEN` …). Tavsiya: `/setjoingroups` → **Disable**.
2. `npm run start:bot` (yoki `docker compose up -d bot`). Bot dasturi har bir botni ulaydi, buyruqlar menyusi, tavsif va
   (agar bo‘lmasa) rol avatarini o‘zi o‘rnatadi va holatini bazaga yozadi — saytdagi «Tizim holati» shuni ko‘rsatadi.
3. Foydalanuvchi saytda **Profil va Telegram → Telegramni ulash** (yoki mobil ilovada **Telegram bot**) orqali bir martalik
   kod oladi va o‘z roli botini `/start KOD` bilan ochadi. Bot boshqa rol kodini qabul qilmaydi.
4. Bildirishnomalar: saytda yaratilgan bildirishnoma bot dasturiga PostgreSQL `LISTEN/NOTIFY` orqali **darhol** yetadi
   (testda ~0,1 soniya). Bot o‘chiq bo‘lsa, qayta yoqilganda oxirgi 6 soatdagi yuborilmagan xabarlarni yuboradi.
5. Webhook rejimi: Telegram `POST {TELEGRAM_WEBHOOK_BASE_URL}/api/telegram/webhook/{admin|teacher|student|parent}` ga yuboradi;
   reverse proxy bu yo‘lni **bot konteyneriga** (4100) yo‘naltiradi (`deploy/Caddyfile` da tayyor). Har bir so‘rovdagi
   `X-Telegram-Bot-Api-Secret-Token` tekshiriladi, takroriy `update_id` bir marta qayta ishlanadi.
6. **Bitta bot — bitta polling jarayoni.** Shu bazaga ulangan ikkinchi bot jarayoni (masalan `npm run dev` va
   `./bot.sh` bir vaqtda) o‘sha tokenni ulamaydi: «bu bot shu bazaga ulangan boshqa jarayonda ishlab turibdi» deb kutadi
   va birinchisi to‘xtasa 10 soniya ichida o‘zi ulanadi (PostgreSQL qulfi — jarayon o‘lsa ham o‘zi bo‘shaydi). Boshqa
   bazali boshqa kompyuterdagi bot esa Telegram’ning 409 xabari bilan aniqlanadi (`npm run tekshir`, «Tizim holati»).

> Biror token ochiq joyga (chat, skrinshot, kod) tushgan bo‘lsa — @BotFather’da `/revoke` bilan yangilang.

Batafsil: [`bot/README.md`](bot/README.md).

---

## Akkauntni tasdiqlash va Premium obuna

Ikki bot, bitta backend va bitta baza; tokenlar bir-biriga almashtirilmaydi:

| Bot | Token | Vazifasi | Qilmaydi |
|---|---|---|---|
| @user28_cod_bot | `TELEGRAM_BOT_TOKEN` | akkauntni Telegram orqali tasdiqlash va bog‘lash; rol botlari yozilmagan bo‘lsa — har kimga o‘z roli menyusi (o‘quvchi, ota-ona, o‘qituvchi, ma’muriyat) va bildirishnomalar | to‘lov qabul qilmaydi, karta ko‘rsatmaydi |
| @super_adminuz_bot | `TELEGRAM_ADMIN_BOT_TOKEN` (+ `TELEGRAM_ADMIN_CHAT_ID`) | Premium: tarif, buyurtma, karta, chek, tasdiq; **Super Admin paneli** — Premium’ni foydalanuvchi ID orqali boshqarish | tasdiqlash kodi bermaydi |

Maktab uchun tavsiya etilgan sozlama — shu **ikki bot**: `.env` da faqat `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_BOT_TOKEN` va
`TELEGRAM_ADMIN_CHAT_ID`. Alohida rol botlari (`BOT_ADMIN_TOKEN` …) ixtiyoriy: yozilsa, o‘sha rol o‘z botida ishlaydi.
`npm run dev` ramkasida ikkala bot alohida qatorda `✓` bilan chiqadi.

**Tasdiqlash (Telegram).** Saytda **Profil → Telegram akkauntini bog‘lash** (ilovada **Telegram** ekrani) bir martalik,
15 daqiqalik havola yaratadi (`t.me/<bot>?start=v_…`). Bot parolni **so‘ramaydi**: login yoki maktabdagi telefon raqamini
so‘raydi va akkaunt egasi ekanini tekshirgandan keyingina 6 xonali kod beradi (kriptografik tasodifiy, 5 daqiqa, bir martalik,
5 ta urinish, bazada faqat xesh, logga yozilmaydi). Kod sayt yoki ilovaga kiritiladi → «Telegram akkaunti muvaffaqiyatli
ulandi.» va bot ham xabar beradi. Asosiy kalit — Telegram ID (username emas); bitta Telegram ID — bitta akkaunt. Uzish va
boshqa Telegram’ga almashtirish parol bilan; hammasi auditda. Telegram yoki SMS bilan tasdiqlangan akkaunt «tasdiqlangan».

**Tasdiqlash (SMS).** Foydalanuvchi saytda **Profil → Akkauntni tasdiqlash** (ilovada **Ko‘proq → Akkauntni tasdiqlash**)
da 6 xonali kod oladi: kod maktab bazasidagi raqamga (raqam bo‘lmasa — o‘zi kiritgan raqamga) Eskiz.uz orqali yuboriladi,
5 daqiqa amal qiladi, 5 ta urinish; bazada faqat tuzli xesh saqlanadi. Raqam o‘zgarsa tasdiq bekor bo‘ladi; direktor tasdiqni
bekor qila oladi, lekin **bera olmaydi** — faqat haqiqiy kod tasdiqlaydi. Ota-ona faqat tasdiqlangan akkaunt bilan va faqat
tasdiqlangan farzandni ulaydi.

**Premium — faqat @super_adminuz_bot orqali.** To‘lov shlyuzi (Payme/Click va boshqalar) **yo‘q**. Oqim:

1. Sayt yoki ilovada **Premium → Premium sotib olish**: tanlangan tarif bilan bir martalik havola (`t.me/<bot>?start=p_…`,
   15 daqiqa, faqat o‘sha Telegram akkaunt ishlata oladi). Telegram bog‘lanmagan bo‘lsa — avval bog‘lash so‘raladi.
2. Bot tasdiqlangan Telegram akkauntni taniydi (botning o‘zida ham: «💎 Premium obuna olish» → «Necha muddatga obuna
   olmoqchisiz?»), 4 tarifni ko‘rsatadi va **buyurtma** yaratadi: noyob raqam, foydalanuvchi,
   Telegram ID, tarif, summa, vaqt; holat `WAITING_FOR_RECEIPT`. Karta raqami, egasi va banki **faqat botda** ko‘rsatiladi
   (ma’muriyat saytdagi «Karta to‘lovlari» sahifasida kiritadi; sayt API’si faqat oxirgi 4 raqamni qaytaradi).
3. Foydalanuvchi bank ilovasida o‘tkazadi va **chekni** (JPG/PNG/PDF, 10 MB gacha, turi mazmunidan tekshiriladi) botga
   yuboradi → `RECEIPT_SUBMITTED`; buyurtma ADMIN va SUPER_ADMIN’ga **Tasdiqlash / Rad etish / Ma’lumot** tugmalari bilan
   boradi (chek uzatib bo‘lmaydigan qilib yuboriladi).
4. ADMIN pul kartaga tushganini tekshirib **tasdiqlaydi** (botda yoki saytda) → Premium tranzaksiya ichida yoqiladi, ikki marta
   qo‘llanmaydi; yoki **sabab bilan rad etadi** → sabab foydalanuvchiga boradi. Har bosishda vakolat va holat qayta
   tekshiriladi; hammasi auditda.

Holatlar: `CREATED`, `WAITING_FOR_RECEIPT`, `RECEIPT_SUBMITTED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `CANCELLED`,
`EXPIRED` (chek yuborilmagan buyurtma 24 soatda yopiladi). Bir foydalanuvchida bitta ochiq buyurtma. ADMIN va o‘qituvchi
uchun Premium bepul (serverda tekshiriladi).

- Tariflarning narxi, nomi, muddati (1–36 oy) va imkoniyatlar ro‘yxati «Obuna va to‘lovlar → Tariflar → Tahrirlash»da
  o‘zgartiriladi; ochilgan buyurtma o‘z summasini saqlaydi.
- Yangi xarid joriy muddat tugagach boshlanadi. Tugashidan 3 kun va 1 kun oldin, tugaganda — bildirishnoma (sayt + Telegram).
  Muddat tugagach Premium o‘zi to‘xtaydi.
- Sayt va ilovadagi **Premium** bo‘limi: holat, tarif, boshlanish va tugash sanasi, buyurtma holati va to‘lovlar tarixi
  (bitta Premium holati — sayt, ilova va botlarda bir xil).
- Direktor: **Obuna va to‘lovlar** — tasdiqlangan to‘lovlar (buyurtma raqami bilan, filtr, qidiruv, tushum, tekshiruvdagi
  cheklar soni), obunalar, tariflar, **Botlar va SMS** — ikkala botning holati faqat bot jarayonining o‘z signalidan
  («ishlayapti» — token yozilgani uchun emas). Qo‘lda «to‘landi» qilish yo‘li yo‘q: to‘lov faqat chek tasdiqlanganda paydo bo‘ladi.
- Bot karta ma’lumotini so‘ramaydi va har buyurtmada ogohlantiradi: karta PIN-kodi, CVV yoki SMS kodni hech kimga bermang.

**Premium’ni foydalanuvchi ID orqali boshqarish (Super Admin, @super_adminuz_bot).** Faqat `TELEGRAM_ADMIN_CHAT_ID`
chatida va saytdan bir martalik kod bilan faol SUPER_ADMIN hisobiga ulangan Telegram akkauntida ishlaydi (har yangilanishda
qayta tekshiriladi; boshqa chatdan kelgan tugma — «Ruxsat yo‘q»). Menyu: «🔎 ID orqali boshqarish», «💎 Obunalar»,
«🗂 To‘lov arizalari» (kutilayotgan / tasdiqlangan / rad etilgan), «📥 Kutilayotgan cheklar», «📊 Statistika»,
«🤖 Botlar holati», «🏷 Tariflar», «💳 Karta», «🧾 Audit tarixi».

- **Qidirish** — ichki ID (sayt va ilovadagi Premium sahifasida «Sizning ID raqamingiz», nusxalash tugmasi bilan; botda
  ham ko‘rsatiladi) yoki Telegram ID (faqat raqamlar). Username identifikator emas: o‘zgarishi mumkin, bot uni qabul
  qilmaydi va sababini aytadi.
- **Karta** — ism, ichki ID, Telegram ID, username, rol, maktab, akkaunt holati, Premium (faolmi, tarif, bepul yoki
  to‘lovli, boshlanish va tugash sanasi). Super Admin to‘g‘ri odam ekanini ko‘rib, «▶️ Davom etish»ni bosadi.
- **Premium berish (bepul, `ADMIN_GRANTED`)** — 1 oy, 2 oy, 1 yil, 3 yil yoki maxsus muddat (`10 kun`, `3 oy`; 1–1100 kun
  yoki 1–36 oy) → sabab → yakuniy tasdiq. To‘lov yozuvi yaratilmaydi; kim bergani va sababi saqlanadi; statistika
  to‘lovli va bepulni alohida sanaydi.
- **Uzaytirish** — hozirgi tugash sanasiga qo‘shiladi (Premium yo‘q bo‘lsa — hozirdan); hech qachon qisqartirmaydi.
- **Muddatni o‘zgartirish** — yangi tugash sanasi (`31.12.2026`, kun oxiri Toshkent vaqti bilan); qisqarsa, bot buni
  ochiq aytadi va tasdiq so‘raydi.
- **Bekor qilish** — sabab majburiy, yakuniy tasdiq; joriy va kelgusi davrlar bekor bo‘ladi, to‘lovlar va tarix
  o‘chirilmaydi.
- **Tarix va audit** — har amal (`PAID`, `ADMIN_GRANTED`, `EXTENDED`, `CHANGED`, `CANCELLED`) `premium_events` jadvalida:
  kimga, qanday topilgan (ichki ID / Telegram ID), kim, qachon, muddat, oldingi → yangi tugash sanasi, ariza raqami, sabab.
- **Ikki marta bajarilmaydi** — har tasdiq tugmasi bir martalik (ikkinchi bosish: «Bu amal allaqachon bajarilgan»),
  odamning yozuvi tranzaksiyada qulflanadi; to‘lovni ham ikki marta tasdiqlab bo‘lmaydi.
- **Saytda ham:** maktab ADMIN’i va platforma egasi «Premium boshqaruvi» sahifasida odamni ism, login, ichki ID yoki
  Telegram ID bilan topadi va xuddi shu amallarni bajaradi (sabab, yakuniy tasdiq, bir martalik kalit, tarix).
- Har amaldan keyin odamga sayt/ilova bildirishnomasi va Telegram xabari boradi; sayt va ilova darhol yangi holatni
  ko‘rsatadi (bepul bo‘lsa — «administrator bergan», to‘lov summasisiz: saytda «1 oy (bepul) — administrator bergan
  (to‘lovsiz)», ilovada «Bepul — administrator bergan»).

---

## Platforma egasi (SUPER_ADMIN)

Maktabdan alohida hisob — platformani boshqaradi, lekin **maktab ichki yozuvlariga kirmaydi** (foydalanuvchilar, baholar,
davomat, chatlar, joylashuv — 403; maktab ro‘yxatida u ko‘rinmaydi). Ishga tushishda sozlamadan yaratiladi yoki yangilanadi
(kodda parol yo‘q):

```dotenv
SUPER_ADMIN_LOGIN=platforma
SUPER_ADMIN_PASSWORD=          # kamida 10 belgi; bo‘sh = platforma egasi yaratilmaydi
SUPER_ADMIN_NAME=Platforma egasi
```

Panel (`/app`): platforma holati (faqat haqiqiy sonlar), **maktablar** (faollashtirish, to‘xtatish — pastda), **maktab
arizalari** (ko‘rib chiqish → tasdiqlash yoki sabab bilan rad etish; hech qachon avtomatik emas), xavfsizlik (noto‘g‘ri kirishlar), monitoring (AI provayderlar — kalitlarsiz, botlar,
fon vazifalari, zaxira nusxalar, ochiq xatolar). **Platforma boti** — @BotFather’dan alohida token
(`TELEGRAM_ADMIN_BOT_TOKEN`, maktab rol botlaridan boshqa bot); faqat `TELEGRAM_ADMIN_CHAT_ID` chatida va saytdan bir martalik kod bilan bog‘langan faol
egasiga javob beradi; har bir buyruqda server huquqni qayta tekshiradi; tasdiqlash — ikkinchi «Ha», rad etish — sabab bilan.
Bu o‘sha @super_adminuz_bot: Premium boshqaruvi — yuqorida, «Premium’ni foydalanuvchi ID orqali boshqarish».

### Bir nechta maktab

Har maktab — alohida bo‘lim: odamlari va yozuvlari boshqa maktabga ko‘rinmaydi va yozilmaydi — backend’da ham, bazaning
o‘zida ham (PostgreSQL Row Level Security). Mavjud ma’lumot — **28-MAKTAB** (platformaning o‘z maktabi, ochiq sayt shuniki).

1. Maktab ochiq saytda ariza beradi → **Arizalar**da tasdiqlaysiz → maktab yaratiladi, lekin hali hech kim kira olmaydi.
2. **Maktablar** (`/app/schools`) → «Faollashtirish»: birinchi ADMIN (F.I.Sh., ixtiyoriy login). Vaqtinchalik parol faqat
   bir marta ko‘rsatiladi — maktab vakiliga shaxsan bering; u birinchi kirishda o‘z parolini qo‘yadi.
3. Keyin maktab ADMIN’i o‘z o‘qituvchi, o‘quvchi va ota-onalarini qo‘shadi yoki import qiladi; login butun platformada yagona.
4. «To‘xtatish» (sabab bilan) — maktab foydalanuvchilari darhol chiqariladi va sababini ko‘radi; «Qayta yoqish» — qaytadi.

Maktablar baza darajasida ajratiladi — o‘z serverida ham, umumiy hostingda (cPanel) ham: rol yaratish huquqi bo‘lsa
`m28_app` roli bilan (`rls`), bo‘lmasa jadvallar egasining o‘zida FORCE ROW LEVEL SECURITY bilan (`forced`, migratsiya
`0044`). Faqat baza foydalanuvchisi superuser yoki `BYPASSRLS` bo‘lsa, platforma bitta maktab rejimida qoladi va ikkinchi
maktabni faollashtirish rad etiladi. Qo‘lda ulanishda (psql, phpPgAdmin) maktab jadvallari bo‘sh ko‘rinadi — bu himoya;
hammasini ko‘rish uchun avval `set app.platform = 'on';`. Batafsil — [`docs/MULTI_SCHOOL.md`](docs/MULTI_SCHOOL.md).

## Maktab ma’lumotlarini import qilish (Excel / CSV / PDF / rasm)

Saytda **Import** bo‘limi yoki ma’muriyat botiga faylni yuborish. Har doim: **yuklash → tekshirish (oldindan ko‘rish) → tasdiqlash**.
Tasdiqlamaguningizcha hech narsa saqlanmaydi; saqlash bitta tranzaksiyada (xato bo‘lsa, hech narsa o‘zgarmaydi).

| Tur | Ustunlar (sarlavhalar o‘zbek, rus yoki ingliz tilida tanib olinadi) |
|---|---|
| O‘quvchilar | F.I.Sh.\*, Sinf\*, Guruh, Login, Telefon, Ota-ona F.I.Sh., Ota-ona telefoni |
| O‘qituvchilar | F.I.Sh.\*, Login, Telefon, Fan, Sinflar (vergul bilan; guruh: «7-A (1-guruh)») |
| Ota-onalar | F.I.Sh.\*, Telefon, Login, Farzand logini yoki Farzand F.I.Sh. + Farzand sinfi |
| Dars jadvali | Sinf\*, Kun\*, Dars\*, Vaqt, Fan\*, O‘qituvchi\*, Xona, Smena, Guruh — yoki «kun × sinf» panjara (bitta sinf ustuni ham: «Kun \| № \| 7-A»), yoki har bir sinf alohida varaqda |
| Mavzular | Fan\*, Sinf\*, №, Mavzu\*, Chorak, Soat, Izoh |

- Shablonlar (Excel): saytda Import → «Shablonlar», botda Import → «Shablonlar (Excel)».
- «Avtomatik» turi ustunlardan aniqlanadi; noaniq bo‘lsa turini so‘raydi.
- Yangi hisoblarning vaqtinchalik parollari — **login varaqalari (PDF)**, faqat 1 soat va faqat import tasdiqlangan joyda
  (sayt yoki bot) yuklab olinadi, serverda saqlanmaydi. Yo‘qolsa — «Parollarni qayta yaratish».
- Dars jadvali: o‘qituvchi yoki xona bir vaqtda ikki joyda bo‘lsa, ikkala qator ham rad etiladi (tizim taxmin qilmaydi).
  Jadval sinf va hafta kunlari bo‘yicha avtomatik tartiblanadi; vaqtlar qo‘ng‘iroqlar jadvaliga yoziladi.
- **PDF va rasm (skan)** AI orqali o‘qiladi: avval Claude (`AI_EXTRACT_MODEL`); u o‘qiy olmasa (kalit noto‘g‘ri, mablag‘
  yoki limit tugagan, server javob bermadi) — «AI sozlamalari»dagi tartib bo‘yicha ChatGPT, keyin Gemini (kaliti bor
  bo‘lsa). Oldindan ko‘rishda qaysi AI o‘qigani va avvalgilari nima sababdan o‘qiy olmagani yoziladi; hech biri o‘qiy
  olmasa — har birining sababi bilan xato, hech narsa taxmin qilinmaydi. Xavfsizlik filtri rad etgan hujjat boshqa AI’ga
  yuborilmaydi. **AI o‘qigan qatorlar avtomatik saqlanmaydi:** saytda «Har bir qatorni asl hujjat bilan solishtirdim»
  belgilanmaguncha (botda — «Asl hujjat bilan solishtirdim — saqlash» tugmasi) saqlash ishlamaydi; server ham tekshiradi
  (`409 ai_review_required`). Noaniq qator (ism, sinf, guruh) oldindan ko‘rishda «Tuzatish» bilan to‘g‘rilanadi. Kalitlar
  faqat serverda. Botga yuborilgan PDF/rasmni bot jarayoni o‘qiydi: `npm run dev` va `./bot.sh` unga `server/.env` dagi
  kalitlarni o‘zi beradi (alohida qo‘lda ishga tushirsangiz — `bot/.env` ga yozing); bot ishga tushganda
  `[bot] PDF/rasm importi: …` qatorida qaysi AI’lar o‘qiy olishi yoziladi.
  **Haqiqiy API bilan tekshirish** (o‘z kompyuteringizda): `npm run tekshir:pdf -- hujjat.pdf` (`--tur jadval` va h.k.) —
  kaliti bor har bir xizmat hujjatni alohida, importdagi aynan shu so‘rov va model bilan o‘qiydi va natijani ko‘rsatadi;
  bazaga hech narsa yozilmaydi, kalit ekranga chiqmaydi.
- **Guruhlar.** «Guruh» ustunida «1», «1-guruh», «I guruh», «группа 1», «1-гуруҳ» — hammasi «1-guruh». Fayl yaratgan yangi
  guruh «Asosiy» bo‘linishiga tushadi; mavjud guruh (masalan, «Texnologiya»dagi «O‘g‘il bolalar») o‘z bo‘linishida qoladi va
  o‘quvchining boshqa bo‘linishdagi guruhini almashtirmaydi. Jadval katagida:
  «Ingliz tili (1-guruh) Karimova N. 204 / Ingliz tili (2-guruh) Aliyev B. 205», qatorlar bo‘yicha «1-gr: Karimova N. (301)»,
  yoki sinf «7-A/1». Guruhi yozilmagan bitta katakdagi ikki dars — xato (tizim taxmin qilmaydi va birini tashlab
  yubormaydi). Bir o‘qituvchi yoki xona bir vaqtda ikki guruhda bo‘lsa, ikkala dars ham rad etiladi. Yangi guruh va
  o‘quvchisi yo‘q guruh haqida ogohlantiriladi.
- **Xatolar hisoboti** — Excel (yoki CSV): har bir muammo alohida qatorda — Fayl, Varaq, Qator, Sinf, Guruh, Fan, Ustun,
  Daraja, Xato, **Tavsiya** (masalan, o‘xshash o‘qituvchi ismi: «Aliyev Bahodir» → «Aliyev Bobur»).
- **Oldindan ko‘rishda tuzatish.** Xato yoki ogohlantirish yonidagi «Tuzatish» tugmasi qatorni (fayldagi qiymatlari va
  xato sababi bilan) ochadi: katakni tuzatib «Saqlash va qayta tekshirish» — butun fayl qayta tekshiriladi, faylni qayta
  yuklash shart emas. Keraksiz qatorni «Importdan chiqarib qo‘yish» mumkin — u ro‘yxatda «chiqarib qo‘yilgan» deb qoladi
  (jimgina o‘chmaydi) va xohlansa qaytariladi. AI o‘qigan PDF/rasm qatorlari ham shunday tuzatiladi. Maktab ma’lumotlari
  faqat «Tasdiqlash va saqlash»dan keyin o‘zgaradi; audit jurnaliga qaysi ustun o‘zgargani yoziladi (qiymati emas).
  Har bir import partiya raqami (ID) bilan ko‘rsatiladi.
- **Orqaga qaytarish (rollback).** Saqlangan importni «Import → Ochish → Orqaga qaytarish» bilan bekor qilish mumkin. Avval
  aniq natija ko‘rsatiladi (bu bosqichda hech narsa o‘zgarmaydi), tasdiqlangach — bitta tranzaksiyada: import yaratgan
  hisoblar, sinflar, guruhlar, fanlar, biriktiruvlar va ota-ona bog‘lanishlari olib tashlanadi, o‘zgartirgan qiymatlari
  (telefon, sinf, guruh, mavzu matni, qo‘ng‘iroq vaqti, sinf jadvali) avvalgi holiga qaytadi. Importdan keyin ishlatilgan
  yoki o‘zgartirilgan narsa (tizimga kirgan yoki bahosi bor o‘quvchi, qo‘lda o‘zgartirilgan jadval) o‘z holicha qoladi va
  sababi bilan ko‘rsatiladi. Baholar, davomat, vazifalar, sertifikatlar va to‘lovlar hech qachon o‘chirilmaydi. Ikki marta
  qaytarib bo‘lmaydi, amal audit jurnaliga yoziladi, jadvali qaytgan sinf oilalariga bildirishnoma boradi. Bu imkoniyatdan
  oldin saqlangan importlarni avtomatik qaytarib bo‘lmaydi.
- **Fayl saqlanmaydi.** Yuklangan faylning o‘zi serverda saqlanmaydi; tekshirilgan qatorlar ham import tasdiqlangan,
  bekor qilingan yoki 24 soat o‘tgandan keyin o‘chiriladi. Shuning uchun o‘quvchini o‘chirish, faylni o‘chirish va importni
  orqaga qaytarish bir-biriga bog‘liq emas: o‘quvchi hisobi «Foydalanuvchilar»da boshqariladi — ishlatilgan hisob
  faolsizlantiriladi (yozuvlari saqlanadi), hech qayerda ishlatilmagan hisob (kirmagan; bahosi, davomati, to‘lovi yo‘q)
  «Hisobni o‘chirish» bilan o‘chiriladi; import esa orqaga qaytarish bilan boshqariladi.
- **Qayta import xavfsiz:** xuddi shu fayl qayta yuklansa hech narsa takrorlanmaydi; o‘quvchining guruhi o‘zgarsa
  oldindan ko‘rishda «guruh: 2-guruh → 1-guruh» deb ko‘rsatiladi; bo‘sh «Guruh» katagi mavjud guruhni o‘zgartirmaydi;
  faylda yo‘q o‘quvchilar o‘chirilmaydi. Dars jadvali fayli esa undagi sinflarning jadvalini to‘liq almashtiradi —
  oldindan ko‘rishda «Jadvali to‘liq almashtiriladigan sinflar: 7-A (3 → 2 dars)» deb aytiladi.

---

## Loginlar va vaqtinchalik parollar

- **Login qoidasi:** `familiya.ism` (standart) yoki `ism.familiya` — maktab tanlaydi: Ma’muriyat → «Maktab va sozlamalar» →
  «O‘quvchilar: login va boshlang‘ich parol» («Esanov Rustam» → `esanov.rustam` yoki `rustam.esanov`). Lotin harflarida
  (kirill va «ʻ/‘» o‘giriladi: «Gʻaniyev Oʻtkir» → `ganiyev.otkir` / `otkir.ganiyev`). Band bo‘lsa — `…2`, `…3`… Qoida
  o‘quvchi, o‘qituvchi va ota-onalarning **yangi** hisoblariga qo‘llanadi; mavjud loginlar o‘z-o‘zidan o‘zgarmaydi. Bazada noyob
  indeks bor: ikki hisob bitta loginni ololmaydi, bir vaqtda yaratilsa ham (sinalgan). Ruxsat etilgan belgilar: 3–40 ta
  `a-z`, `0-9`, `.`, `_`, `-`.
- **O‘quvchilar uchun umumiy boshlang‘ich parol** (ixtiyoriy, o‘sha sahifada): administrator bitta parol yozadi — serverda
  faqat uning scrypt xeshi saqlanadi (parolning o‘zi, logi, audit yozuvi yo‘q; keyin uni hech kim ko‘ra olmaydi). Yangi
  o‘quvchilar (import va qo‘lda) shu parolni **vaqtinchalik parol** sifatida oladi: birinchi kirishda o‘z parolini qo‘yishi
  shart (server boshqa hech narsaga ruxsat bermaydi), umumiy parol `TEMP_PASSWORD_DAYS` kun amal qiladi va uni o‘ziniki qilib
  qoldirib bo‘lmaydi (`common_password`). Login varaqasi va CSV’da parol o‘rnida «maktabning umumiy boshlang‘ich paroli»
  yoziladi. Xavf: bir xil parolni bilgan kishi hali kirmagan o‘quvchi nomidan kira oladi — o‘quvchilar tezroq kirib, parolini
  almashtirsin. O‘chirilsa, yangi o‘quvchilarga yana alohida tasodifiy parol beriladi.
- **«Ularga qo‘llash»** — hali kirmagan (o‘z parolini qo‘ymagan, faol) o‘quvchilarga: umumiy parol beriladi va/yoki avtomatik
  yaratilgan loginlari maktab qoidasiga o‘tkaziladi (`esanov.rustam` → `rustam.esanov`). O‘z parolini qo‘ygan o‘quvchilar va
  qo‘lda yozilgan loginlar o‘zgarmaydi; o‘zgargan loginlar ro‘yxati ekranda va CSV’da; har o‘zgarish auditda.
- **Qo‘lda yaratish** («Foydalanuvchilar» → «Yangi foydalanuvchi»): login ixtiyoriy — bo‘sh qolsa shu qoida bilan
  beriladi va forma saqlashdan oldin qaysi login berilishini ko‘rsatadi. Qo‘lda yozilgan login band bo‘lsa rad etiladi —
  mavjud hisob hech qachon qayta ishlatilmaydi yoki ustiga yozilmaydi.
- **Importda** mavjud o‘quvchi login bo‘yicha, login yo‘q bo‘lsa — **F.I.Sh. va sinf** bo‘yicha topiladi (qayta import yangi
  hisob yaratmaydi). Bir sinfda bir xil ismli ikki o‘quvchi bo‘lsa — xato: «Login» ustuniga qaysi biri ekanini yozing.
  Boshqa sinfdagi adash — faqat ism bo‘yicha birlashtirilmaydi: yangi hisob yaratiladi va ogohlantiriladi.
- **Vaqtinchalik parol:** kriptografik tasodifiy (`crypto.randomInt`: 6 harf + 4 raqam, adashtiriladigan `i l o 0 1` yo‘q; ~39 bit —
  shu sabab muddati cheklangan va kirish urinishlari IP+login bo‘yicha sekinlashtiriladi), bazada faqat scrypt xeshi.
  U **bir marta** ko‘rsatiladi: qo‘lda yaratishda yoki tiklashda — administratorga oynada; importda — login varaqalari
  PDF’ida (1 soat, faqat import tasdiqlangan joyda). Import tarixi, audit jurnali va loglarda parol yo‘q (test bilan
  tekshirilgan).
- Birinchi kirishda yangi parol o‘rnatish majburiy. Vaqtinchalik parol `TEMP_PASSWORD_DAYS` kundan (standart 7) keyin
  ishlamaydi: to‘g‘ri parol bilan kirganda «Vaqtinchalik parolning muddati tugagan. Maktab ma’muriyatidan yangi parol
  so‘rang.» (noto‘g‘ri parolda — oddiy «login yoki parol noto‘g‘ri», shuning uchun muddat haqida begona odam bilmaydi).
- **Parolni tiklash:** administrator parolni ko‘ra olmaydi — faqat «Parolni tiklash» bilan yangi vaqtinchalik parol
  beradi; o‘sha zahoti barcha qurilmalardagi sessiyalar yopiladi.
- **Ota-ona** farzandining loginini ko‘radi (faqat tasdiqlangan, bog‘langan farzand), parolini — hech qachon; parolni
  tiklay olmaydi va login varaqalarini yuklab ololmaydi (test bilan tekshirilgan).
- **Login ma’lumotini yetkazish (tavsiya):** login varaqasini chop etib, sinf rahbari orqali o‘quvchiga yoki ota-onaga
  **shaxsan** bering; messenjerda parol yubormang. Telegram’dagi login varaqalari `protect_content` bilan (forward va
  saqlash taqiqlangan). Varaqa yo‘qolsa — «Parollarni qayta yaratish» (faqat parolini hali almashtirmaganlar uchun) yoki
  bitta foydalanuvchiga «Parolni tiklash».

## O‘quvchilar ro‘yxati (PDF)

«Foydalanuvchilar» → «O‘quvchilar ro‘yxati (PDF)»: butun maktab, bitta sinf, sinfdagi guruh yoki qidiruv natijasi;
xohlasa faolsizlantirilganlar ham. Ustunlar tanlanadi: F.I.Sh., familiya, ism, otasining ismi, sinf, guruh, login, telefon,
ota-ona (ism, telefon), holat, tasdiqlangan, oxirgi kirish. Fayl maktab nomi, sana va «1 / N» sahifa raqamlari bilan;
o‘zbek harflari (oʻ, gʻ, ‘) to‘g‘ri chiqadi; katta ro‘yxat avtomatik sahifalarga bo‘linadi va sarlavha har sahifada
takrorlanadi (1 200 o‘quvchi — 20 sekunddan kam, sinalgan). **Parol va kirish kodlari hech qachon eksport qilinmaydi**
(«password» kabi ustun so‘ralsa — 400). Faqat administrator; har bir eksport audit jurnaliga yoziladi (ismlarsiz:
qaysi ustunlar va nechta o‘quvchi).

---

## Xavfsizlik

- Parollar **scrypt**; ochiq ro‘yxatdan o‘tish yo‘q; vaqtinchalik parol birinchi kirishda almashtiriladi.
- Sessiya: `HttpOnly`, `SameSite=Strict` cookie (prod’da `Secure` + `__Host-`), bazada faqat token xeshi. Mobil — bearer token, qurilmaning xavfsiz omborida.
- CSRF: `x-m28-csrf` sarlavhasi + Origin tekshiruvi.
- Har bir so‘rov serverda **rol va obyekt darajasida** tekshiriladi (o‘qituvchi — faqat o‘z sinfi, ota-ona — faqat bog‘langan farzand). Botdagi har bir tugma ham shu tekshiruvdan o‘tadi (soxta tugma ma’lumoti rad etiladi — testlangan).
- Fayllar: turi mazmunidan tekshiriladi (kengaytmasidan emas); PDF’da skript (`/JavaScript`), dastur ishga tushirish (`/Launch`) yoki ichki fayl belgisi topilsa rad etiladi (oddiy tekshiruv — siqilgan oqimlar ichini ochmaydi); rasmlardan GPS va boshqa metama’lumot o‘chiriladi; fayl faqat unga havola qilgan yozuvni ko‘rishga haqli odamga beriladi.
- Bot tokenlari faqat bot dasturida; sayt konteyneri ularni olmaydi. Login varaqalari Telegramda `protect_content` bilan (forward/saqlash taqiqlangan).
- Audit jurnali: import, baholar, sertifikatlar, hisoblar va boshqa muhim amallar.
- CSP, HSTS (prod), helmet; loglarda cookie/token yo‘q. Service worker `/api` javoblarini keshlamaydi.

---

## Tekshiruvlar va testlar

**Holat tekshiruvi:** `GET /health` (yoki `/api/health`) — monitoring va health check uchun, kalit va qiymatlarsiz:
`ok` (API va baza ishlaydi; baza ishlamasa HTTP 503), `status` (`ok` / `degraded` / `down`) va `checks` — `database`,
`ai`, `telegram`, `config`. AI va Telegram holati faqat haqiqiy natijadan olinadi (oxirgi javob yoki tekshiruv, bot
jarayonining o‘z hisoboti): kalit yozilgani «ok» degani emas (`unknown`, `not_configured`). Production’da `PUBLIC_ORIGIN`
yozilmagan bo‘lsa, `missingConfig` da nomi chiqadi. Batafsil holat — admin panel → «Tizim monitoringi».

```bash
npm run lint          # Biome: lint + format tekshiruvi
npm run typecheck     # tokens, core, server, bot (sayt — React JSX: uni lint va build tekshiradi)
npm test              # core (unit), server (API, alohida TEST bazasida), bot (soxta Telegram API bilan)
npm run build
```

Testlar alohida bazalardan foydalanadi va ularni **tozalaydi** (nomida `test` bo‘lishi shart):
`TEST_DATABASE_URL` (standart `…/maktab28_test`) va `TEST_BOT_DATABASE_URL` (standart `…/maktab28_bot_test`).

End-to-end (production build’da, bir martalik bazalarda; nomida `e2e` bo‘lishi shart):

```bash
npm run build
E2E_BOTS_DB=postgres://postgres@localhost:5432/maktab28_bots_e2e npm run e2e:bots     # sayt + bot ALOHIDA jarayonlar, soxta Telegram API
PLAYWRIGHT_MODULE=… E2E_WEB_DB=postgres://postgres@localhost:5432/maktab28_web_e2e npm run e2e:web   # brauzer (Playwright, Chromium)
PLAYWRIGHT_MODULE=… E2E_AI_DB=postgres://postgres@localhost:5432/maktab28_ai_e2e npm run e2e:ai       # «Ziyo»: 3 provayder, bot, brauzer
PLAYWRIGHT_MODULE=… E2E_GROUPS_DB=postgres://postgres@localhost:5432/maktab28_groups_e2e npm run e2e:groups   # sinf guruhlari brauzerda
PLAYWRIGHT_MODULE=… E2E_IMPORT_DB=postgres://postgres@localhost:5432/maktab28_import_e2e npm run e2e:import   # import: tuzatish, orqaga qaytarish
PLAYWRIGHT_MODULE=… E2E_PHASE4_DB=postgres://postgres@localhost:5432/maktab28_phase4_e2e npm run e2e:phase4   # AI zaxirasi + tasdiq, PDF ro‘yxat, hisob yaratish/o‘chirish, parol muddati
PLAYWRIGHT_MODULE=… E2E_RESILIENCE_DB=postgres://postgres@localhost:5432/maktab28_resilience_e2e npm run e2e:resilience   # API o‘chiq/qaytdi, ochiq oqim bilan SIGTERM
PLAYWRIGHT_MODULE=… E2E_PREMIUM_DB=postgres://postgres@localhost:5432/maktab28_premium_e2e npm run e2e:premium   # Premium brauzerda
PLAYWRIGHT_MODULE=… E2E_CHAT_DB=postgres://postgres@localhost:5432/maktab28_chat_e2e npm run e2e:chat   # chat: o‘quvchilar, ota-ona ko‘rishi, guruh, sinf chati, rasm, maxfiy chat, moderatsiya, 894×495 oyna
PLAYWRIGHT_MODULE=… E2E_TELEGRAM_DB=postgres://postgres@localhost:5432/maktab28_telegram_e2e npm run e2e:telegram   # Telegram bog‘lash
PLAYWRIGHT_MODULE=… E2E_EXAMS_DB=postgres://postgres@localhost:5432/maktab28_exams_e2e npm run e2e:exam-files   # testlar fayldan, rejalashtirish
E2E_ALLBOTS_DB=postgres://postgres@localhost:5432/maktab28_allbots_e2e npm run e2e:all-bots   # 6 bot + Premium + Super Admin paneli
# Yangi modullar (server ishlab turganda: E2E_BASE, E2E_ADMIN_LOGIN/PASSWORD, E2E_OWNER_LOGIN/PASSWORD):
PLAYWRIGHT_MODULE=… npm run e2e:modules   # testlar, kutubxona, karta to‘lovi, bog‘lash arizasi, jurnal, QR, eksport, ochiq sahifalar, SUPER_ADMIN; 1440/768/375, yorug‘/qorong‘i
# Mobil ilova — Expo web eksporti telefon o‘lchamidagi brauzerda (bu telefon emas):
(cd mobile && EXPO_PUBLIC_API_URL= npx expo export --platform web --output-dir dist-web)
PLAYWRIGHT_MODULE=… E2E_API=http://127.0.0.1:4000 E2E_MOBILE_DIST=mobile/dist-web npm run e2e:mobile
# iPhone — Safari motori (WebKit): sayt HTTPS orqali (e2e/lib/https-front.mjs), telefon o‘lchamlari iPhone Safari
# sifatida. WebKit bu muhitda yo‘q — GitHub Actions’da `iphone-safari.yml` ishlatadi (E2E_HTTPS=1 — Chromium’da ham HTTPS):
E2E_BROWSER=webkit PLAYWRIGHT_MODULE=… E2E_EXAMS_DB=postgres://postgres@localhost:5432/maktab28_exams_e2e npm run e2e:exam-files
```

`e2e:resilience` — sayt (Vite) API’siz ishga tushadi: `/app` «Server bilan aloqa yo‘q» va «Qayta urinish» ko‘rsatadi (kirish
sahifasiga otmaydi, bo‘sh sahifa emas), kirish sahifasida ogohlantirish, telefon 320 px; API yoqilganda ochiq sahifa
qayta yuklanmasdan o‘zi tiklanadi; birinchi administrator yaratilib, jonli oqim (`/api/events`) ochiq turganda API’ga
SIGTERM — jarayon toza (exit 0) to‘xtaydi va sahifa yana tushunarli xabar ko‘rsatadi. `e2e:ai` ga `E2E_LOGS=papka`
berilsa, muvaffaqiyatsiz bo‘lganda jarayonlarning to‘liq loglari shu papkaga saqlanadi.

`e2e:premium` — Premium brauzerda (o‘zi ishga tushadi, bir martalik baza: `E2E_PREMIUM_DB`, nomida `e2e`): saytdagi hamma
qadam brauzerda, botlar tomoni esa botlar chaqiradigan o‘sha core funksiyalari orqali. Tekshiradi: 4 tarif aniq narxda,
Telegram bog‘lash, bir martalik Premium havolasi (ikkinchi marta va boshqa Telegram’dan ishlamaydi), botdagi buyurtma va
karta, chek → «Chek yuborildi», bitta ochiq buyurtma, ADMIN saytda tasdiqlaydi va sabab bilan rad etadi (botga xabar
navbatda), bepul 3 kun / Premium 3 oy, ota-ona va joylashuv, direktor sahifalarida shlyuz so‘zlari va «to‘landi» tugmasi
yo‘qligi, olib tashlangan yo‘llar 404. `e2e:telegram` — Telegram bog‘lash (sayt, kompyuter va telefon).

`e2e:all-bots` — oltita bot (4 rol boti, @user28_cod_bot, @super_adminuz_bot) va sayt/API ishlab chiqarish buildlarida,
production’dagidek ikki alohida jarayon, soxta Telegram API bilan (haqiqiy Telegram va haqiqiy to‘lov yo‘q): har bot
`getMe` va polling, `/start` javobi (vaqti o‘lchanadi), tasdiqlash kodi (noto‘g‘ri kod sanaladi, kod bir marta ishlaydi),
Premium xaridi (tariflar, karta, chek → kutilmoqda → Super Admin tasdiqlaydi → sayt va ilovada yoqilgan, qayta tasdiqlab
bo‘lmaydi), ID orqali topish (username rad etiladi), bepul berish, Telegram ID bilan uzaytirish (ikki marta bosish bir
marta hisoblanadi), muddatni o‘zgartirish, sababli bekor qilish, tarix va audit, sababli rad etish, statistika va botlar
holati, bot jarayonini SIGTERM bilan to‘xtatib qayta ishga tushirish; loglarda token yo‘qligi. `e2e:exam-files` — testlar
fayldan: haqiqiy brauzerda DOCX (rasm bilan) yuklash, tekshirish va tuzatish, rejalashtirish, boshlanguncha yopiq, vaqtida
ochiladi, tugaganda yopiladi, rasm faqat ruxsati borga.

`e2e:groups` — sinf guruhlari brauzerda: sinfni 2 guruhga bo‘lish, o‘quvchini faqat tasdiq bilan o‘tkazish (bekor
qilish ham), guruh qo‘shish/nomlash/o‘chirish, har bir guruhga fan va o‘qituvchini almashtirish, bitta vaqtga ikki guruh
darsi, butun sinf darsining rad etilishi, bitta guruh darsini tahrirlash, ishlatilayotgan guruhning o‘chirilmasligi;
o‘qituvchi jurnalida faqat guruh o‘quvchilari va guruhga vazifa; har bir o‘quvchi va ota-ona faqat o‘z guruhining dars va
vazifalarini ko‘radi (API ham); jadval XLSX’dagi ziddiyat qator bo‘yicha va Excel hisobot yuklab olinadi; 320–1920 px,
kunduzgi/tungi rejim.

`e2e:load` — yuklama sinovi (faqat bir martalik bazada; «Yuklama …» degan TEST hisoblarini yaratadi): 60 ta o‘quvchi
bir vaqtda ishlaydi (har biri sekundiga 4 so‘rov), hammasi bir lahzada so‘rov yuboradi, sinfga qo‘yilgan baho 60 ta ochiq
sahifaga yetib borishi va sahifalarning qayta yuklanishi o‘lchanadi. Shu muhitda (2 yadroli virtual mashina — server,
PostgreSQL va sinov dasturi bitta mashinada) **o‘lchangan** natijalar: 240 so‘rov/s da median 6,3–6,6 ms, 95 % —
26–38 ms, birorta xatosiz; 60 ta parallel so‘rovda median 173–216 ms; baho 60/60 sahifaga 25–27 ms ichida yetdi; qayta
yuklash bir lahzada bo‘lsa 95 % — 258–328 ms, 0–2 s ga yoyilganda — 13 ms. Haqiqiy server boshqa natija beradi — o‘z
serveringizda shu buyruq bilan o‘lchang:

```bash
E2E_BASE=http://localhost:4000 E2E_ADMIN_LOGIN=… E2E_ADMIN_PASSWORD=… LOAD_USERS=60 LOAD_SECONDS=20 npm run e2e:load
```

`e2e:ai` — Claude, ChatGPT va Gemini API’larining formatini aynan gapiradigan lokal o‘rinbosar bilan (test kalitlari):
ishga tushishdagi haqiqiy tekshiruv, zaxiraga o‘tish, xato sabablari, Telegram’dagi «Ziyo» (bot → baza navbati → sayt
serveri), «AI sozlamalari» sahifasi brauzerda (kompyuter va telefon), loglarda kalit/token yo‘qligi.

**Oxirgi haqiqiy natijalar (2026-yil 4-noyabr, batafsil — [`TEST_REPORT.md`](TEST_REPORT.md)):** lint 0 xato · typecheck
(tokens, core, server, bot + mobil) o‘tdi · testlar 208/208 (core 44, server 134, bot 30) · build o‘tdi · `npm run dev`
E2E 23/23 · bot+sayt E2E 28/28 · AI «Ziyo» E2E 17/17 · sayt brauzer E2E 119/119 · guruhlar 114/114 · import (tuzatish +
orqaga qaytarish) 37/37 · 4-bosqich (AI zaxirasi, PDF ro‘yxat, hisoblar, parol muddati) 26/26 · barcha-rollar smoke
testi — 96 tekshiruv, 0 muammo · Premium E2E 54/54 · yuklama sinovi (pastda). Telegram, AI, SMS va to‘lov o‘rniga lokal
o‘rinbosarlar ishlatilgan; haqiqiy AI bilan PDF o‘qish bu muhitda sinalmagan (kalit yo‘q) — pastdagi «Holat»ga qarang.

`npm run dev` oddiy (root emas) foydalanuvchi nomidan, psevdo-terminalda, noldan sinalgan (23 tekshiruv): ichki
PostgreSQL’ni yaratish, jadvallar, API va sayt, login sahifasidagi «sozlanmagan» eslatmasi, brauzerda `/setup` (kod
havoladan, administrator yaratiladi va kabinet ochiladi), kod o‘zgarganda API’ni qayta ishga tushirish, botlar (lokal Telegram
o‘rinbosari bilan) `/start` ga javob beradi, token va AI kaliti «noto‘g‘ri» faylga yoki boshqa nom bilan yozilganda ham
to‘g‘ri dasturga uzatiladi (bitta umumiy bot `/start` ga javob beradi, AI tekshiruvi lokal o‘rinbosardan javob oladi, ekranda kalit/token
chiqmaydi), noto‘g‘ri token ramkada «✗ … Token noto‘g‘ri» deb ko‘rsatiladi, ikkinchi `npm run dev` rad etiladi, `server/.env` dagi baza ishlatiladi
(yo‘q bo‘lsa yaratiladi), `kill -9` dan keyin dasturlar o‘zi to‘xtaydi va keyingi ishga tushirish ichki bazani qayta
ishlatadi, `--stop`, oyna yopilishi (terminal uzilishi ham, Git Bash’dagidek kirish oqimi tugashi ham), chiqish yo‘qolishi,
Ctrl+C — har safar dasturlar, ichki PostgreSQL va `data/dev.lock` to‘xtaydi/o‘chadi. Alohida sayt ZIP’i (o‘sha paytdagi nomi `28-maktab-web-sayt`, endi `28-maktab-sayt`) ham
noldan sinalgan (nomida bo‘sh joy va «‘» bor papkada): `npm install` → `npm run dev` → `/setup` → Ctrl+C.

Uchta ishga tushirish skripti toza papkalarda (nomida bo‘sh joy va «‘» bor), psevdo-terminalda boshidan oxirigacha sinalgan:
- `./sayt.sh`: o‘rnatish, noto‘g‘ri parol → izoh → qayta kiritish, bazani yaratish, admin (parollar mos kelmasa / qisqa
  bo‘lsa qayta so‘rash), yig‘ish, ishga tushirish, login, Ctrl+C; qayta ishga tushirish, band port, kod o‘zgarganda qayta
  yig‘ish, Notepad (BOM + CRLF) `.env`, `--setup`, terminalsiz ishga tushirish.
- `./bot.sh` (Telegram API o‘rnida lokal o‘rinbosar): sayt sozlamalarini topadi (shu papkada va yonidagi alohida ZIP’da,
  Windows’ning qo‘shaloq «Extract All» papkasida ham), tokenlar — xato format / Telegram tanimagan / to‘g‘ri / o‘tkazib
  yuborilgan, `bot/.env` (bir xil baza va fayllar papkasi, 600), botlar `/start` ga javob beradi, sayt bot jarayonini
  «ishlayapti» deb ko‘radi, ikkinchi `./bot.sh` ishlab turganini taniydi, Ctrl+C; token hech qachon ekranga chiqmaydi.
- `./ilova.sh`: mobil kutubxonalar, saytni Wi-Fi’ga ochish (`HOST=0.0.0.0`), `mobile/.env`, Expo’ning manifesti kompyuter
  manzili bilan; terminalsiz (Git Bash holati) skript chizgan QR kod `exp://IP:8081` ga o‘qiladi; sayt shu manzilda
  javob beradi va mobil login (token) ishlaydi.

Windows paketlari: `npm ci --os=win32` (x64 va arm64) kerakli Windows binar fayllarini tanlaydi; Windows’dagi
`core.autocrlf=true` checkout’ida fayllar LF bo‘lib qoladi. Haqiqiy Windows + Git Bash kompyuterida, haqiqiy telefon,
haqiqiy Telegram serverlari va haqiqiy Claude API bilan bu muhitda sinalmagan — pastdagi «Holat»ga qarang.

---

## Serverga joylash (Docker)

Bitta VPS: `docker-compose.yml` **PostgreSQL 18**, **sayt** (`site`), **bot** (`bot`) va **Caddy**ni (Let’s Encrypt orqali
avtomatik HTTPS) ko‘taradi. Sayt va bot — alohida konteynerlar, umumiy baza va `uploads` volume. Mobil ilova ham shu
serverga (`https://DOMEN`) ulanadi.

Kerak: Ubuntu 22.04/24.04 (≥ 2 GB RAM, 20 GB disk), domen va uning **A yozuvi** server IP’siga; 80 va 443 portlar ochiq.

**Bepul server:** Oracle Cloud «Always Free» (Arm, 2 OCPU / 12 GB) — boshidan oxirigacha: [docs/ORACLE.md](docs/ORACLE.md).
O‘rnatuvchi Arm (aarch64) serverda ham, Oracle Ubuntu’ning firewall’i bilan ham sinalgan.

**cPanel hosting** (Setup Node.js App, root huquqisiz): Node.js ≥ 22.12, PostgreSQL, terminaldan `npm ci` va
`npm run build:site` — talablar, cheklovlar va xatolar: [docs/CPANEL.md](docs/CPANEL.md).

**Eng oson yo‘l — bitta buyruq** (Windows’dan qadamma-qadam: [docs/VPS.md](docs/VPS.md)):

```bash
unzip -o 28-maktab-hammasi.zip && cd 28-maktab && bash deploy/ornatish.sh   # Docker, .env, yig‘ish, ishga tushirish
bash deploy/kochirish.sh /root/zaxira/maktab28-YYYYMMDD-HHMMSS.json          # kompyuterdagi ma’lumotlarni ko‘chirish
```

`ornatish.sh` bot tokenlarini `bot/.env` dan, AI kalitlarini `server/.env` dan oladi (ekranga chiqarmaydi), baza paroli va
webhook sirini tasodifiy yaratadi, kichik serverda swap qo‘shadi, DNS’ni tekshiradi. `kochirish.sh` kompyuterda olingan zaxirani
(«Tizim monitoringi → Hozir zaxira nusxa olish» yoki `npm run backup`) yangi bazaga tiklaydi, qatorlar sonini solishtiradi,
fayllarni qo‘shadi va uni asosiy baza qiladi; serverdagi oldingi baza o‘chirilmaydi. Ikkalasi GitHub Actions’da Docker bilan
sinaladi (`.github/workflows/server-docker.yml`).

Qo‘lda (xuddi shu narsa):

```bash
curl -fsSL https://get.docker.com | sh                          # 1) Docker (bir marta)
git clone https://github.com/jahongir1111/28-maktab.git /opt/28-maktab && cd /opt/28-maktab
cp deploy/production.env.example .env && nano .env             # 2) DOMAIN, POSTGRES_PASSWORD, tokenlar, TELEGRAM_WEBHOOK_SECRET…
docker compose up -d --build                                    # 3) ishga tushirish (migratsiya va HTTPS avtomatik)
docker compose exec site node packages/core/dist/scripts/create-admin.js --login direktor --name "Ism Familiya"   # 4) admin
```

4-qadam o‘rniga brauzerda ham bo‘ladi: `https://DOMEN/setup` va `docker compose logs site` dagi bir martalik
«Sozlash kodi». Sahifa faqat administrator hali yo‘q paytda ishlaydi; noto‘g‘ri kod urinishlari cheklangan.

- **Yangilash:** `git pull && docker compose up -d --build`
- **Holat va loglar:** `docker compose ps`, `docker compose logs -f site`, `docker compose logs -f bot`
- **Faqat botni qayta ishga tushirish:** `docker compose restart bot` (sayt ishlab turadi)
- **Zaxira:** sayt har kuni soat 03:00 da (`BACKUP_HOUR`) bazani **va yuklangan fayllarni** `backups` volume’iga oladi va
  har birini yangi bazaga tiklab tekshiradi (pastdagi «Zaxira nusxa va tiklash»). Qo‘lda: `sh deploy/backup.sh`;
  server tashqarisiga nusxa: `sh deploy/backup.sh --copy-to /mnt/usb/28-maktab`.
- Docker’siz: `npm ci && npm run build`, so‘ng muhit o‘zgaruvchilari bilan `npm run start:site` va `npm run start:bot`
  (masalan, systemd yoki pm2 bilan ikkita servis). HTTPS majburiy.

> Ma’lumotlar joylashuvi: o‘quvchilarning shaxsiy ma’lumotlari saqlanadi. O‘zbekistondagi hosting — eng xavfsiz tanlov;
> aniq talablar uchun yurist bilan maslahatlashing.

---

## Zaxira nusxa va tiklash

**Nima saqlanadi:** baza (`pg_dump`, siqilgan custom format), yuklangan fayllar (`.files.tgz`) va manifest (`.json`:
har bir jadvaldagi qatorlar soni, oxirgi migratsiya, SHA-256 yig‘indilar). Qatorlar soni baza nusxasi bilan **bitta
snapshot**da sanaladi — ya’ni aynan fayldagi holat. Har kuni `BACKUP_HOUR` da (maktab vaqti; `off` — faqat qo‘lda),
eng yangi `BACKUP_KEEP` tasi (standart 14) `BACKUP_DIR` papkasida (`data/backups`) saqlanadi.

**Tiklash sinovi — har bir nusxada:** fayl **yangi, bir martalik** bazaga (`…_restore_test_…`) tiklanadi, har bir
jadvaldagi qatorlar soni va migratsiya darajasi manifest bilan solishtiriladi, fayllar arxivi oxirigacha o‘qiladi, so‘ng
sinov bazasi o‘chiriladi. Faqat shu sinovdan o‘tgan nusxa «tiklash sinovidan o‘tgan» deb ko‘rsatiladi. Ishlab turgan
baza va fayllar papkasiga hech narsa yozilmaydi. Holat — direktor sahifasida: **Tizim monitoringi → Zaxira nusxa**
(«Hozir zaxira nusxa olish» tugmasi ham shu yerda).

**Talab:** serverda `pg_dump` va `pg_restore` (PostgreSQL mijoz dasturlari), versiyasi bazanikidan **eski emas**.
Docker image’ida bor (PostgreSQL 18 — `npm run dev` ichki bazasi bilan bir xil versiya, shuning uchun kompyuterdagi nusxa
serverga to‘g‘ridan-to‘g‘ri tiklanadi). Docker’siz: PostgreSQL o‘rnatilgan bo‘lsa — PATH’da; Windows’da
`C:\Program Files\PostgreSQL\<versiya>\bin` o‘zi topiladi (faqat «Command Line Tools» ni o‘rnatish yetadi); boshqa joyda —
`PG_BIN_DIR`. `npm run dev` ichki bazasi PostgreSQL 18 — unga 18-versiya mijoz dasturlari kerak. Tiklangan bazada ilova roli
(`m28_app`) huquqlari nusxada bo‘lmaydi — sayt keyingi ishga tushishda ularni o‘zi beradi. Sinov bazasini yaratish uchun baza foydalanuvchisida `CREATEDB` huquqi bo‘lishi kerak (Docker’dagida bor).
`npm run tekshir` buni ham tekshiradi.

```bash
npm run backup                                     # baza + fayllar + tiklash sinovi
npm run backup -- --list                           # nusxalar (✓ = tiklash sinovidan o‘tgan)
npm run backup -- --test 20261103-031500           # shu nusxani yana tiklab tekshirish
npm run backup -- --restore 20261103-031500 --into maktab28_tiklangan --files-into data/uploads-tiklangan
# Docker: docker compose exec site node packages/core/dist/scripts/backup.js [xuddi shu parametrlar]
```

**Haqiqiy tiklash** (masalan, server buzilganda): 1) sayt va botni to‘xtating; 2) `--restore … --into YANGI_BAZA
--files-into YANGI_PAPKA` — dastur **yangi** baza va papka yaratadi (mavjud bazaning ustiga hech qachon yozmaydi) va
qatorlar sonini nusxa bilan solishtiradi; 3) `DATABASE_URL` va `UPLOAD_DIR` ni ularga o‘zgartirib, qayta ishga tushiring;
4) tekshirib bo‘lgach, eski bazani o‘zingiz o‘chirasiz.

> Nusxalarda o‘quvchilarning shaxsiy ma’lumotlari va parol xeshlari bor: ular sayt orqali **yuklab olinmaydi**.
> Faqat server ichida saqlangan nusxa server bilan birga yo‘qolishi mumkin — kamida kuniga bir marta **boshqa joyga**
> (boshqa server, disk) nusxalang va u yerda shifrlab saqlang (`deploy/backup.sh --copy-to …`).

---

## Holat: nima tekshirilgan, nima kerak, nima qolgan

**Tekshirilgan (shu muhitda, haqiqiy jarayonlar bilan):** «Ziyo» uchala provayder bilan (Claude, ChatGPT, Gemini —
API formatlarini aynan gapiradigan lokal o‘rinbosar orqali): ishga tushishdagi tekshiruv, zaxiraga o‘tish, xato sabablari
va tokenlar monitoringi, «AI sozlamalari» sahifasi, botdagi «Ziyo» (bot → baza navbati → sayt serveri); bitta umumiy bot
(`TELEGRAM_BOT_TOKEN`) hamma rollar uchun; loglarda kalit va token chiqmasligi. Bot va sayt alohida ishga tushadi; 4 bot `/start`, menyular, import
(CSV), jadval, mavzu + PDF, vazifa, javob topshirish (rasm, PDF, albom), tekshirish, baho, davomat, sertifikatlar, hisobot
PDF’lari, e’lonlar, qidiruv, parol tiklash; polling va webhook (secret, takroriy update); saytdan botga bildirishnoma
(LISTEN/NOTIFY), bot qayta yoqilganda kechikkan xabarlar; botga yuborilgan rasm saytda ochiladi; sayt sahifalari
telefon/kompyuter, kunduzgi/tungi rejimda. **2026-11-16:** oltita botning hammasi bir vaqtda (4 rol boti,
@user28_cod_bot, @super_adminuz_bot) — `getMe`, `/start`, tasdiqlash kodi, Premium xaridi (chek → Super Admin tasdig‘i),
Super Admin paneli (ID orqali topish, bepul berish, uzaytirish, muddatni o‘zgartirish, bekor qilish, tarix, audit), ikki
marta bajarilmasligi, bot jarayonini to‘xtatib qayta yoqish (`e2e:all-bots`); `npm run dev` → 6 bot `✓` → Ctrl+C hammasini
to‘xtatadi → qayta ishga tushadi; fayldan testlar (`e2e:exam-files`). Natijalar — `TEST_REPORT.md` §11.

**Windows / Git Bash:** `npm run dev`, `./sayt.sh`, `./bot.sh`, `./ilova.sh` va barcha `npm run …` buyruqlari Windows’ni
hisobga olib yozilgan (CRLF/BOM, mintty’da terminal yo‘qligi — shu sabab parol/tokenni bash so‘raydi va QR kodni skript
o‘zi chizadi, oyna yopilganini kirish oqimi tugashidan bilish, Git Bash yo‘l o‘zgartirishi, Windows binar paketlari,
band/Hyper-V portlari, Vite’ni 127.0.0.1 da tinglash, `pg_ctl` chiqishini faylga yozish, `taskkill /T`) va Linux’dagi
bash’da, psevdo-terminalda sinalgan. `npm ci --os=win32 --cpu=x64` lock fayldan Windows’ning ichki PostgreSQL’ini
(`initdb.exe`, `pg_ctl.exe`, `postgres.exe`) o‘rnatishi tekshirilgan; ular «Visual C++ Redistributable» (`VCRUNTIME140.dll`)
talab qiladi — bo‘lmasa `npm run dev` havolasi bilan aytadi. Haqiqiy Windows kompyuteri va telefon bu muhitda yo‘q —
birinchi ishga tushirishda chiqqan xabarni yuboring.

**Kalit yoki tashqi servis talab qiladi (kod tayyor, lekin bu yerda haqiqiy servis bilan sinalmagan):**
- Haqiqiy Telegram (bot tokeni va internet) — testlarda Telegram API’ni aynan tekshiradigan lokal o‘rinbosar ishlatilgan.
  O‘z kompyuteringizda: `npm run tekshir` tokenni Telegram’ning o‘zida tekshiradi, keyin botga `/start`.
- «Ziyo» — Claude, ChatGPT va Gemini (uchalasi ulangan; asosiy va zaxira tartibi saytda tanlanadi). Testlarda uchala
  API’ning formatini aynan gapiradigan lokal o‘rinbosar ishlatilgan. Haqiqiy kalitlar bilan: `npm run tekshir` va
  saytda platforma egasi → «AI provayderlari» → «Hammasini tekshirish» (har biriga bitta kichik savol).
- PDF/rasm importini AI orqali o‘qish — Claude, ChatGPT va Gemini (zaxira bilan). Testlarda uchala API formatini aynan
  gapiradigan lokal o‘rinbosar ishlatilgan; bu muhitda haqiqiy kalit yo‘q (OpenAI va Google manzillari bu muhitdan
  yopiq ham). Haqiqiy kalitlar bilan: `npm run tekshir:pdf -- hujjat.pdf`, keyin saytda Import.
- SMS (Eskiz.uz akkaunti va tasdiqlangan shablon). Testlarda Eskiz API’sini aynan gapiradigan lokal o‘rinbosar ishlatilgan.
- Haqiqiy Telegram: ikkala bot (@user28_cod_bot, @super_adminuz_bot) testlarda Telegram Bot API’sini aynan gapiradigan
  lokal o‘rinbosarda sinaldi (tugmalar, chek fayli, tasdiqlash). Haqiqiy tokenlar bilan: `npm run tekshir`, keyin botlarga
  `/start` va saytdan «Premium sotib olish».
- Docker image’larini yig‘ish — bu muhitda Docker Hub’ga ulanib bo‘lmadi; `docker compose config` tekshirildi, image
  qadamlari esa lokal ravishda bir xil buyruqlar bilan sinaldi.

**Hali qilinmagan:**
- Direktor paneli: login usuli tanlanadi (`familiya.ism` / `ism.familiya`, 2026-11-17). (Bor: qo‘shish, tahrirlash, sinfini
  almashtirish, faolsizlantirish/tiklash, ishlatilmagan hisobni o‘chirish, parolni tiklash, o‘quvchilar ro‘yxati PDF,
  o‘quvchilar uchun umumiy boshlang‘ich parol.)
- PDF’dan import: o‘xshash ismli o‘quvchilarni alohida ko‘rib chiqish ro‘yxati (hozir — xato/ogohlantirish qatorlarida).
  Asl fayl ataylab saqlanmaydi (shaxsiy ma’lumot), shuning uchun «asl PDF versiyalari» yo‘q.
- Bosh administrator (direktor) va boshqa administratorlarga tanlangan huquqlar.
- Bir vaqtda tahrirlashdagi ziddiyat xabarlari (jonli yangilanish — SSE — tayyor, ziddiyatni ko‘rsatish hali yo‘q).
- Administratorlar uchun 2 bosqichli kirish (TOTP), xavfsizlik paneli.
- Mobil ilovada: uy vazifasiga fayl yuklash, sertifikatlar, mavzular/PDF, import, test tuzish — saytda va botlarda bor.
  (Ilovada bor: testlarni topshirish va natijalar, onlayn darslar, kutubxona, karta to‘lovi, bildirishnoma sozlamalari.)
- Ko‘p maktabli rejim (tenant: `schools` jadvali va `school_id`), guruh arxivi, ota-ona ↔ o‘qituvchi chati, ovozli AI,
  rus/ingliz/kirill tarjimalari.
- Mobil ilovani do‘konlarga chiqarish (EAS Build, Play/App Store) va push-bildirishnomalar.
- Parolni SMS/Telegram orqali o‘zi tiklash (hozir — admin orqali).
- Bot va saytni **turli serverlarda** ishlatish uchun umumiy fayl ombori (S3 kabi) — hozir ikkalasi bitta serverda, bitta papkada.
