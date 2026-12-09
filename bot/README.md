# 28-MAKTAB — Telegram botlar

Telegram bot **ma’muriyat**, **o‘qituvchi**, **o‘quvchi** va **ota-ona** uchun — bitta alohida dastur (grammY, Node.js).
Eng oddiy holat: **bitta bot hamma rollar uchun** (`TELEGRAM_BOT_TOKEN`) — har kim hisobini ulagach o‘z menyusini ko‘radi,
ikki rolli odam `/rol` bilan almashadi. Xohlasangiz har bir rolga alohida bot ham bo‘ladi (`BOT_<ROL>_TOKEN`); to‘rttala
rolning o‘z boti bo‘lsa, `TELEGRAM_BOT_TOKEN` — **5-bot: yordam boti** (pastda). Sayt bilan
**bitta PostgreSQL bazasi** va **bitta fayllar papkasini** ishlatadi, shuning uchun saytdagi va botdagi ma’lumotlar har doim
bir xil. Umumiy qoidalar — `packages/core` da.

## Nima qiladi

| Bot | Menyu |
|---|---|
| **O‘quvchi** | 📅 Bugungi darslar · 🗓 Dars jadvali (kunlar, vaqt, o‘qituvchi, xona, PDF) · 📝 Uy vazifalari (ochish, materialni yuklab olish, javob yuborish: matn + 5 tagacha rasm/PDF, albom) · ⭐ Baholar · 📚 Mavzular · 📋 Davomat · 🏅 Sertifikatlar · 📄 Hisobot (PDF) · 📢 E’lonlar · 🔔 Bildirishnomalar |
| **Ota-ona** | 👨‍👩‍👧 Farzandlarim (har bir farzand: bugun, hafta, vazifalar + o‘qituvchi izohi, baholar, davomat, mavzular, sertifikatlar, hisobot PDF) · 🔗 Farzandni bog‘lash (bir martalik kod) · 📢 · 🔔 |
| **O‘qituvchi** | 📅 Bugungi darslarim · 🗓 Dars jadvali · 📝 Vazifa berish (sinf → mavzu → sarlavha → muddat tugmasi → tavsif) · 📥 Topshiriqlar (fayllar, baho 1–5, izoh, qaytarish) · ✅ Davomat · ⭐ Baho qo‘yish · 📚 Mavzular (+ PDF yuklash) · 📊 Sinf hisoboti (PDF) · 🏅 · 📢 · 🔔 |
| **Ma’muriyat** | 📊 Statistika · 📥 Import (Excel/CSV, AI bo‘lsa PDF/rasm: oldindan ko‘rish → tasdiqlash → himoyalangan login varaqalari PDF) · 🗓 Jadvallar + 🔔 qo‘ng‘iroqlar · 📈 Hisobotlar (PDF) · 🏅 Sertifikatlarni tasdiqlash/rad etish · 📢 E’lon yuborish · 🧾 So‘nggi amallar · 🔎 Foydalanuvchi qidirish |
| **Yordam boti** (5-bot) | 🔗 Telegramni ulash · 🤖 Rol botlari (havolalar) · 📝 Hisob qanday ochiladi · 🔑 Kirish va parol · ☎️ Aloqa (maktab profilidan) · 🌐 Sayt. Saytdagi ulash kodini yuborsangiz — o‘sha kod bilan to‘g‘ri rol botini ochadigan tugma (hisobni rol boti ulaydi, kod ishlatilmay qoladi). Maktab yozuvlarini ko‘rsatmaydi, shaxsiy ma’lumot so‘ramaydi |
| **@user28_cod_bot** (`TELEGRAM_BOT_TOKEN`) | akkauntni Telegram orqali tasdiqlash: saytdagi bir martalik havola → login yoki telefon (parol hech qachon so‘ralmaydi) → 6 xonali kod (5 daqiqa, bir marta, 5 urinish) → sayt yoki ilovaga kiritiladi |
| **@super_adminuz_bot** (`TELEGRAM_ADMIN_BOT_TOKEN`) | **Xaridor:** 💎 Premium obuna olish → «Necha muddatga obuna olmoqchisiz?» (25 000 / 45 000 / 240 000 / 600 000 so‘m) → buyurtma va karta → chek → kutilmoqda → tasdiq yoki sababli rad · 📄 Buyurtmalarim · «Sizning ID raqamingiz». **Super Admin** (faqat `TELEGRAM_ADMIN_CHAT_ID` chatida, faol SUPER_ADMIN hisobiga ulangan akkaunt): 🔎 ID orqali boshqarish (topish — ichki ID yoki Telegram ID, username emas; Premium berish, uzaytirish, muddatni o‘zgartirish, bekor qilish, obuna tarixi, ma’lumot) · 💎 Obunalar · 🗂 To‘lov arizalari · 📥 Kutilayotgan cheklar · 📊 Statistika · 🤖 Botlar holati · 🏷 Tariflar · 💳 Karta · 🧾 Audit tarixi |
| **Hamma rollar** | 🤖 **Ziyo AI** (`/ziyo`) — savollarga sayt va ilovadagi bilan bir xil AI javob beradi: javobni **sayt serveri** yozadi (AI kalitlari faqat o‘sha yerda, botda kalit kerak emas), suhbatlar saytda ham ko‘rinadi |

Har bir tugma serverdagi haqiqiy amalni bajaradi va ruxsatni qayta tekshiradi (soxta yoki eskirgan tugma ma’lumoti rad
etiladi). Bildirishnomalar (yangi vazifa, baho, davomat, javob tekshirildi, sertifikat, e’lon, jadval, muddat eslatmasi)
egasining o‘z roli botiga keladi. Saytda yaratilgan bildirishnoma bu dasturga PostgreSQL `LISTEN/NOTIFY` orqali darhol yetadi;
bot o‘chiq bo‘lsa, qayta yoqilganda oxirgi 6 soatdagi yuborilmaganlari yuboriladi.

## Talablar

- **Node.js ≥ 22.12** (tavsiya 22) va **PostgreSQL ≥ 14** — saytniki bilan **bir xil baza**.
- Bitta bot tokeni (@BotFather → `/newbot`) — hamma rollar uchun yetadi. Har bir rolga alohida bot ham mumkin
  (tokeni bo‘sh rol umumiy botdan foydalanadi; umumiy bot ham bo‘lmasa — o‘chiq).
- Foydalanuvchilar botni **sayt** orqali ulaydi (Profil → Telegramni ulash → bir martalik kod), shuning uchun sayt ham ishlab
  turishi kerak. Fayllar (vazifa javoblari, PDF’lar, sertifikatlar) sayt bilan **bir papkada** saqlanadi (`UPLOAD_DIR`).

## Eng oson: to‘liq loyihada `npm run dev`

To‘liq loyihada (sayt + botlar bitta papkada) botlar uchun alohida buyruq shart emas: `bot/.env` ga tokenni yozing

```
TELEGRAM_BOT_TOKEN=123456789:AA...
```

va loyiha ildizida `npm install`, so‘ng `npm run dev` — u bazani, saytni va botlarni (polling rejimida, sayt bilan bir
xil bazada) birga ishga tushiradi; botlar holati terminaldagi ramkada. Alohida bot paketida esa `npm run dev` faqat
botlarni ishga tushiradi va `bot/.env` dagi `DATABASE_URL` (saytning bazasi) kerak — pastdagi bo‘limlarga qarang.

## Windows — Git Bash: `./bot.sh`

```bash
./bot.sh
```

Skript tartib bilan: Node.js’ni tekshiradi → kutubxonalarni o‘rnatadi → **saytning sozlamalarini o‘zi topadi** (shu papkadagi
`server/.env`, yoki yonidagi `28-maktab-sayt` / `28-maktab-sayt-va-bot` papkasi; topilmasa — sayt papkasini so‘raydi yoki PostgreSQL’ni
alohida kiritasiz) → **bot tokenini** so‘raydi: bitta bot hamma rollar uchun yetadi (`TELEGRAM_BOT_TOKEN`); «Har bir rolga
alohida bot ham kerakmi?» savoliga «h» desangiz, ma’muriyat, o‘qituvchi, o‘quvchi va ota-ona botlarini ham so‘raydi
(bo‘sh qolgan rol umumiy botdan foydalanadi; bitta tokenni ikki joyga yozib bo‘lmaydi). Token yozganda ko‘rinmaydi va
Telegram’da `getMe` bilan tekshirilib, botning `@username` i ko‘rsatiladi → `bot/.env` ni yozadi (sayt bilan bir xil baza,
bir xil fayllar papkasi, saytning AI kalitlari — PDF/rasm importi uchun, `TELEGRAM_MODE=polling`) → bazani tekshiradi →
yig‘adi → botni ishga tushiradi. Keyingi safar savolsiz ishga tushadi; tokenni almashtirish — `./bot.sh --setup` (Enter —
avvalgisi qoladi, `-` — o‘chirish).

Tokenlar faqat `bot/.env` da turadi (fayl huquqi 600) va hech qachon ekranga chiqmaydi. Ishga tushganini ko‘rish: har bir bot
uchun `[bot:admin] @… ready (polling)` qatori (umumiy bot — `[bot:all] @… ready (polling) — umumiy bot: …`). Hisobni botga
ulash: saytda Profil → «Telegramni ulash» → «Telegramda ochish» (yoki kodni botga yuboring).

**Tekshiruv:** `npm run tekshir` — tokenni Telegram’ning o‘zida tekshiradi (`getMe`), webhook qolib ketmaganini va shu token
bilan boshqa joyda bot ishlamayotganini aytadi; token faqat yashirilgan holda ko‘rsatiladi (`123456789:…abcd`).

| Xabar | Yechim |
|---|---|
| `Telegram bu tokenni tanimadi` / `Token noto‘g‘ri (401 Unauthorized)` | token xato ko‘chirilgan yoki @BotFather’da almashtirilgan: `/mybots` → bot → «API Token» (bo‘sh joy va qo‘shtirnoqsiz) |
| `Telegram serveriga ulanib bo‘lmadi (…)` | internet, VPN yoki proksi; bot o‘zi qayta urinib turadi va ulanishi bilan ishlaydi |
| `Bu token bilan boshqa joyda bot ishlab turibdi (409 Conflict)` | shu token bilan bot boshqa joyda (boshqa kompyuter, server, ikkinchi oyna) ham ishlayapti — bittasini to‘xtating; bot 30 soniyada qayta urinadi |
| `bu bot shu bazaga ulangan boshqa jarayonda ishlab turibdi …` | shu bazadagi boshqa bot jarayoni (ikkinchi oyna, `npm run dev`) bu botni ishlatyapti — bu jarayon kutadi va u to‘xtasa 10 soniyada o‘zi ulanadi. Ikkinchisi kerak bo‘lmasa, to‘xtating |
| `4100-port band` | botlar boshqa oynada ishlab turibdi yoki `bot/.env` da `BOT_PORT=4180` |
| «🤖 Ziyo AI» — «sayt serveri hozir ishlamayapti» | javobni sayt serveri yozadi: sayt ishlab turishi va unda AI kaliti bo‘lishi kerak (saytda «AI sozlamalari») |

## Ishga tushirish (qo‘lda)

```bash
npm install
cp bot/.env.example bot/.env        # DATABASE_URL, PUBLIC_ORIGIN, UPLOAD_DIR, TELEGRAM_BOT_TOKEN, TELEGRAM_MODE
npm run build:bot
npm run start:bot                    # migratsiyalar avtomatik; /health: http://localhost:4100/health
```

Ishlab chiqishda: `npm run dev:bot` (o‘zgarishda qayta yuklanadi).
Bazada birinchi administrator hali yo‘q bo‘lsa: `npm run create-admin -- --login direktor --name "Ism Familiya"`
(alohida bot paketida `db:migrate` va `create-admin` `bot/.env` ni o‘qiydi; `db:migrate` baza yo‘q bo‘lsa uni yaratadi).

Windows — Git Bash: buyruqlar xuddi shu. Faqat `create-admin` parolni o‘zi yashirin so‘ray olmaydi (mintty npm’dan ishga
tushgan dasturga terminal bermaydi) — parolni bash so‘raydi:
`read -rsp "Admin paroli: " ADMIN_PASSWORD; echo; export ADMIN_PASSWORD`, so‘ng `npm run create-admin -- …` va `unset ADMIN_PASSWORD`.
Botni to‘xtatish — shu oynada Ctrl+C. `bot/.env` ni Notepad’da tahrirlash mumkin (BOM va CRLF to‘g‘ri o‘qiladi).

Ishga tushganini tekshirish: logda har bir bot uchun `[bot:student] @username ready (polling)` chiqadi; `/health` da
`"listening": true` (saytdan keladigan bildirishnomalarni tinglayapti) va har bir botning holati; saytdagi
**Bosh panel → Tizim holati** ham shu holatni ko‘rsatadi.

## Sozlamalar (`bot/.env`)

| O‘zgaruvchi | Izoh |
|---|---|
| `DATABASE_URL` | saytniki bilan bir xil baza (majburiy) |
| `PUBLIC_ORIGIN` | saytning manzili — xabarlar va PDF’lardagi havolalar |
| `UPLOAD_DIR` | sayt bilan **bir xil** fayllar papkasi (nisbiy yo‘l loyiha ildiziga nisbatan) |
| `TELEGRAM_BOT_TOKEN` | @BotFather tokeni — bitta bot hamma rollar uchun (`BOT_TOKEN` nomi ham qabul qilinadi); to‘rttala rol tokeni bo‘lsa — yordam boti |
| `BOT_ADMIN_TOKEN`, `BOT_TEACHER_TOKEN`, `BOT_STUDENT_TOKEN`, `BOT_PARENT_TOKEN` | ixtiyoriy: rolning alohida boti; bo‘sh = umumiy bot (u ham bo‘lmasa — o‘chiq) |
| `TELEGRAM_MODE` | `polling` — HTTPS kerak emas (lokal / bitta server) · `webhook` — prod · `off` |
| `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_WEBHOOK_BASE_URL` | faqat webhook’da: `openssl rand -hex 32` va shu dasturga yetadigan HTTPS manzil |
| `BOT_HOST`, `BOT_PORT` | `/health` va webhook HTTP serveri (standart `0.0.0.0:4100`) |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `AI_EXTRACT_MODEL`, `OPENAI_EXTRACT_MODEL`, `GEMINI_EXTRACT_MODEL` | ixtiyoriy: ma’muriyat botiga yuborilgan PDF/rasm jadvallarini AI orqali o‘qish (avval Claude, keyin zaxiradagilar — sayt bilan bir xil; bepul Gemini kaliti ham o‘qiydi, Groq hujjat o‘qimaydi). «Ziyo» uchun botda kalit **kerak emas** — javobni sayt serveri yozadi |
| `TEMP_PASSWORD_DAYS` | bot importi yaratgan hisoblarning vaqtinchalik paroli necha kun amal qiladi — saytniki bilan bir xil bo‘lsin (standart 7) |
| `TELEGRAM_ADMIN_BOT_TOKEN` | @super_adminuz_bot: Premium xaridi va Super Admin paneli (maktab rol botlaridan boshqa bot) |
| `TELEGRAM_ADMIN_CHAT_ID` | Super Admin paneli javob beradigan yagona chat (egasining shaxsiy chati ID’si); bo‘sh = panel o‘chiq, xaridorlar qismi ishlaydi |
| `TELEGRAM_API_ROOT` | faqat o‘z Bot API serveringiz yoki test uchun (standart `https://api.telegram.org`) |

Tokenlar faqat shu dasturda turadi — sayt ularni hech qachon olmaydi. Token ochiq joyga tushgan bo‘lsa (masalan, chatga
yozilgan), @BotFather’da `/revoke` qilib yangisini oling va `./kalit.sh bot` bilan kiriting. `/health` har bir rol boti,
yordam/kod boti (`general`) va Premium/Super Admin boti (`platform`) ning haqiqiy holatini ko‘rsatadi; tokeni yo‘q bot
`configured: false` — hech qachon «running» emas.

## Webhook rejimi (prod)

Telegram `POST {TELEGRAM_WEBHOOK_BASE_URL}/api/telegram/webhook/{admin|teacher|student|parent|all}` ga yuboradi (`all` —
umumiy bot). Reverse proxy shu
yo‘lni bot dasturiga (`BOT_PORT`, standart 4100), qolganini saytga yo‘naltiradi. Caddy misoli:

```
28maktab.uz {
	handle /api/telegram/webhook/* {
		reverse_proxy 127.0.0.1:4100
	}
	handle {
		reverse_proxy 127.0.0.1:4000
	}
}
```

`X-Telegram-Bot-Api-Secret-Token` tekshiriladi (noto‘g‘ri bo‘lsa 401), bir `update_id` faqat bir marta qayta ishlanadi, uzoq
ishlar (fayl yuklash, PDF) 9 soniyadan keyin ham fonda davom etadi — Telegram qayta yubormaydi.

## Docker

```bash
docker build -f bot/Dockerfile -t maktab28-bot .        # loyiha ildizidan
docker run -d --name maktab28-bot --env-file bot/.env -v /srv/maktab28/uploads:/app/data/uploads -p 4100:4100 maktab28-bot
```

Sayt bilan bitta serverda hammasini birga ko‘tarish uchun to‘liq loyihadagi `docker-compose.yml` ishlatiladi
(`site` va `bot` alohida konteynerlar, umumiy baza va `uploads` volume).

## Testlar

```bash
npm test                 # core unit testlari + bot testlari (alohida TEST bazasida, nomida "test" bo‘lishi shart)
```

Bot testlari to‘rtta botni haqiqiy handler’lari va haqiqiy baza bilan ishlatadi; Telegram API o‘rnida uni aynan
tekshiradigan lokal HTTP o‘rinbosar (`src/test/fake-telegram.ts`: HTML, 4096/1024 limitlari, 64 baytlik callback,
bo‘sh klaviatura qatorlari, har bir tugma bosilishiga javob) turadi. Baza: `TEST_BOT_DATABASE_URL`
(standart `postgres://postgres@localhost:5433/maktab28_bot_test`).

## Kod tuzilmasi

```
bot/src/
├── index.ts        # ishga tushirish: migratsiya, HTTP (/health, webhook), botlar, LISTEN, fon ishlari
├── config.ts       # bot sozlamalari (core sozlamalari ustiga)
├── registry.ts     # botlarni yaratish/to‘xtatish, holatni bazaga yozish, Telegramga yetkazish
├── general.ts      # 5-bot: yordam boti (hisob, kirish, Telegramni ulash, rol botlariga yo‘naltirish)
├── account-verify.ts # @user28_cod_bot: Telegram akkauntini tasdiqlash kodi
├── premium-bot.ts  # @super_adminuz_bot: Premium xaridi (tarif, buyurtma, karta, chek)
├── platform-bot.ts # @super_adminuz_bot: Super Admin menyusi, kirish nazorati, holat
├── premium-admin-bot.ts # Super Admin: Premium’ni ID orqali boshqarish, ro‘yxatlar, tariflar, karta, audit
├── notify.ts       # PostgreSQL LISTEN (saytdan keladigan bildirishnomalar), qayta ulanish
├── jobs.ts         # 30 s sweep, heartbeat, muddat eslatmalari, tozalash
├── handlers.ts     # umumiy middleware: faqat shaxsiy chat, takroriy update, navbat, xatolar
├── roles/          # admin.ts, teacher.ts, student.ts, parent.ts, shared.ts
├── ui.ts, render.ts, format.ts, flow.ts, files.ts, brand.ts
└── test/           # bots.test.ts, fake-telegram.ts, school.ts
```
