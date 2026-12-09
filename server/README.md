# 28-MAKTAB — veb-sayt va API

Saytning ikki qismi:

- **`web/`** — React 19 (JSX) + Vite (PWA): ochiq bosh sahifa va 4 rol kabineti (ma’muriyat, o‘qituvchi, o‘quvchi, ota-ona),
  «Ziyo» AI yordamchi.
- **`server/`** — Fastify API. Production’da `web/dist` ni ham o‘zi beradi (sayt va API bitta domenda, CORS kerak emas).
  Mobil ilova ham shu API’ga ulanadi.

Telegram botlar **alohida dastur** (`bot/`) — sayt ularsiz ham to‘liq ishlaydi; bot tokenlari saytga berilmaydi.
Ikkalasi **bitta PostgreSQL bazasi** va **bitta fayllar papkasidan** (`UPLOAD_DIR`) foydalanadi. Umumiy qoidalar — `packages/core`.

## Bo‘limlar

| Rol | Sahifalar |
|---|---|
| Ma’muriyat | Bosh panel (statistika, sozlash qadamlari, tizim va botlar holati), Foydalanuvchilar, **Import (Excel/CSV/PDF/rasm)**, Sinflar (smena, **guruhlar**), Fanlar va biriktiruv (sinf yoki guruh, o‘qituvchini almashtirish), **Mavzular**, Dars jadvali + **qo‘ng‘iroqlar jadvali**, **Sertifikatlar**, **Hisobotlar (PDF)**, E’lonlar, Maktab ma’lumotlari, Audit jurnali |
| O‘qituvchi | Bosh sahifa (bugungi darslar, tekshirilmagan javoblar), Sinf yoki guruh jurnali, Uy vazifalari (+ mavzu) va **javoblarni tekshirish**, Dars jadvali, **Mavzular va PDF**, **Hisobotlar**, Sertifikatlarim, E’lonlar |
| O‘quvchi | Bosh sahifa, Dars jadvali (+ PDF), Uy vazifalari va **javob topshirish**, Baholar va hisobot, Davomat, **Mavzular**, **Sertifikatlar**, E’lonlar |
| Ota-ona | Farzandlarim (jadval, vazifalar + izoh, baholar, davomat, mavzular, sertifikatlar, hisobot), farzandni kod bilan bog‘lash |

Hammaga: bildirishnomalar, Profil (parol, Telegramni ulash, faoliyat tarixi), kunduzgi/tungi rejim, «Ziyo» (kalit bo‘lsa).

## Ishga tushirish

### Eng oson: `npm install` va `npm run dev`

Faqat **Node.js ≥ 22.12** kerak (tavsiya — 22 yoki 24 LTS) — PostgreSQL’ni o‘rnatish shart emas. Loyiha papkasida
istalgan terminalda (Git Bash, PowerShell, cmd):

```bash
npm install
npm run dev
```

`npm run dev` loyiha ichida o‘z PostgreSQL’ini ishga tushiradi (`data/postgres`, faqat 127.0.0.1; `server/.env` da
`DATABASE_URL` bo‘lsa — o‘sha baza), jadvallarni tayyorlaydi, API’ni (:4000) va saytni (**http://localhost:5173**, Vite —
kod o‘zgarsa darhol yangilanadi) ishga tushirib, brauzerni ochadi. Birinchi marta — «Administrator yarating» sahifasi:
terminaldagi bir martalik kod havola orqali o‘zi to‘ldiriladi. To‘xtatish: **Ctrl+C**; oynasi yopilib ketgan bo‘lsa —
`npm run dev -- --stop`. Port band bo‘lsa, keyingi bo‘sh port olinadi (manzillar terminaldagi ramkada). Parametrlar:
`--no-open` (brauzersiz), `--stop`. Ma’lumotlar `data/` da (`data/postgres`, `data/uploads`); boshidan boshlash —
to‘xtatilgan paytda `data/` ni o‘chirish (**hamma ma’lumot o‘chadi**).

| Terminaldagi xabar | Yechim |
|---|---|
| «Microsoft Visual C++ Redistributable kerak» (Windows) | [vc_redist.x64.exe](https://aka.ms/vs/17/release/vc_redist.x64.exe) ni o‘rnating, so‘ng `npm run dev` |
| «Node.js … juda eski» | Node.js 22 yoki 24 LTS o‘rnating, terminalni qayta oching |
| «… o‘rnatilmagan. Avval loyiha papkasida: npm install» | `npm install` (internet kerak; ichki PostgreSQL paketi ~40 MB) |
| «npm run dev allaqachon ishlab turibdi» | o‘sha oynada Ctrl+C; oyna yopilib ketgan bo‘lsa — `npm run dev -- --stop` |
| «PostgreSQL root foydalanuvchisi nomidan ishlamaydi» (Linux) | oddiy foydalanuvchi bilan ishga tushiring yoki `server/.env` da `DATABASE_URL` yozing |
| «… uchun ichki PostgreSQL yo‘q» (masalan, Windows ARM) | PostgreSQL 14+ o‘rnating, `server/.env` da `DATABASE_URL=postgres://postgres:PAROL@localhost:5432/maktab28` |
| «Jadvallarni tayyorlab bo‘lmadi» | yuqoridagi «→» izohini o‘qing (odatda `DATABASE_URL` dagi parol xato yoki PostgreSQL ishlamayapti) |

Telegram botlar bu paketda yo‘q — ular alohida dastur (`28-maktab-bot`). Sayt va botlar birga — `28-maktab-sayt-va-bot`
paketi (`./sayt-bot.sh`) yoki to‘liq loyiha (`28-maktab-hammasi`): u yerda `npm run dev` botlarni ham birga ishga tushiradi.

### Direktor (bosh administrator)

Kodda hech qanday parol yo‘q. Birinchi ishga tushirishda brauzerdagi `/setup` sahifasida yaratasiz, yoki `server/.env` ga
yozasiz — sayt ishga tushganda hisob o‘zi yaratiladi (bor bo‘lsa — paroli o‘rnatiladi):

```
DIRECTOR_LOGIN=direktor
DIRECTOR_PASSWORD=...
DIRECTOR_NAME=Familiya Ism
```

Saytda keyin parolni o‘zgartirsangiz, yangisi o‘z kuchida qoladi; parol esdan chiqsa — `DIRECTOR_PASSWORD` ni yangisiga
o‘zgartirib, saytni qayta ishga tushiring.

### AI «Ziyo» — Claude, ChatGPT, Gemini

`server/.env` ga bor kalitlaringizni yozing — bittasi ham yetadi:

```
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
GEMINI_API_KEY=AIza...
```

Sayt ishga tushganda har bir kalit bitta kichik savol bilan haqiqatan tekshiriladi (`[ai] … ulandi ✓` yoki `✗` va sababi:
kalit noto‘g‘ri, hisobda mablag‘ yo‘q, model nomi xato…). Asosiy va zaxira xizmat, modellar, «Ulanishni tekshirish»,
xatolar va sarflangan tokenlar — Ma’muriyat → **«AI sozlamalari»**. Asosiy xizmat javob bera olmasa, keyingisi javob beradi;
hammasi ishlamasa, foydalanuvchi aniq xabar oladi (soxta javob emas). Kalitlar faqat serverda qoladi — brauzer, mobil ilova
va Telegram bot ularni ko‘rmaydi (botdagi «Ziyo» savollariga ham shu server javob beradi).

**Tekshiruv:** `npm run tekshir` — AI kalitlarini (yashirilgan holda ko‘rsatib, har biriga bitta kichik savol) va bazani shu
kompyuterda haqiqiy so‘rov bilan tekshiradi.

### Windows — Git Bash’da bitta buyruq (o‘rnatilgan PostgreSQL bilan)

Talablar: **Node.js ≥ 22.12** (tavsiya — 22 yoki 24 LTS), **PostgreSQL ≥ 14**.

Bir marta o‘rnating:

1. **Node.js LTS** — <https://nodejs.org> → «LTS» → Windows Installer (`.msi`). O‘rnatgach Git Bash oynasini yopib, qayta oching.
2. **PostgreSQL 16** (14+ ham bo‘ladi) — <https://www.postgresql.org/download/windows/> → EDB installer. O‘rnatishda
   `postgres` foydalanuvchisi uchun **parol** so‘raladi — uni eslab qoling. Port `5432` qolsin; Stack Builder shart emas.
3. **Git for Windows** (Git Bash shu bilan keladi) — <https://git-scm.com/download/win>.

So‘ng loyiha papkasini oching (ZIP’ni chiqaring yoki `git clone`), papka ichida sichqonchaning o‘ng tugmasi →
**Open Git Bash here**, va:

```bash
./sayt.sh
```

Skript hammasini tartib bilan o‘zi qiladi, faqat kerakli narsani so‘raydi:

| Qadam | Nima bo‘ladi |
|---|---|
| Node.js | versiya tekshiriladi (kamida 22.12) |
| Kutubxonalar | `npm ci` — birinchi marta 1–3 daqiqa, internet kerak |
| Sozlamalar | PostgreSQL foydalanuvchisi (`postgres`), **paroli** (yozganda ko‘rinmaydi), manzil, port, baza nomi, sayt porti → `server/.env` |
| Baza | baza yo‘q bo‘lsa yaratiladi, jadvallar tayyorlanadi; parol xato bo‘lsa — sababi yoziladi va qayta so‘raladi |
| Administrator | birinchi admin: login, familiya-ism, parol (ikki marta, ko‘rinmaydi) |
| Yig‘ish | `npm run build:site` — kod o‘zgarganda o‘zi qayta yig‘adi |
| Ishga tushirish | **http://localhost:4000** — brauzer o‘zi ochiladi; to‘xtatish: shu oynada **Ctrl+C** |

Telegram botlar — ikkinchi oynada `./bot.sh`, telefondagi ilova — uchinchi oynada `./ilova.sh` (ular sayt sozlamalarini o‘zi
topadi; batafsil — loyihaning asosiy README’sida). Keyingi safar ham faqat `./sayt.sh` (tekshiradi va darhol ishga tushiradi). Parametrlar: `--setup` (PostgreSQL parolini
yoki portni qayta kiritish), `--build` (majburan qayta yig‘ish), `--no-open` (brauzer ochilmasin), `--help`.
Skript Linux terminalida ham xuddi shunday ishlaydi (macOS uchun ham yozilgan, lekin u yerda sinalmagan).

`server/.env` ni skript shunday yozadi: `NODE_ENV=production`, `HOST=127.0.0.1` (sayt faqat shu kompyuterda ochiladi),
`PUBLIC_ORIGIN=http://localhost:4000`, paroli URL-kodlangan `DATABASE_URL`. Faylda qo‘shgan boshqa qatorlaringiz
(masalan `ANTHROPIC_API_KEY`) `--setup` da saqlanib qoladi.

### Xuddi shu — qo‘lda (Git Bash, PowerShell, Linux, macOS)

```bash
npm ci
cp server/.env.example server/.env
#   server/.env ni tahrirlang (Notepad ham bo‘ladi):
#     DATABASE_URL=postgres://postgres:PAROLINGIZ@localhost:5432/maktab28
#     PUBLIC_ORIGIN=http://localhost:4000
#     HOST=127.0.0.1
#   Paroldagi @ : / # ? % belgilarini URL-kodlang (masalan # → %23) — ./sayt.sh buni o‘zi qiladi.
npm run db:migrate                      # baza yo‘q bo‘lsa yaratadi va jadvallarni tayyorlaydi

# Birinchi administrator. Git Bash’da parolni bash o‘zi yashirin so‘raydi:
read -rsp "Admin paroli: " ADMIN_PASSWORD; echo; export ADMIN_PASSWORD
npm run create-admin -- --login direktor --name "Familiya Ism"
unset ADMIN_PASSWORD

npm run build:site
npm run start:site                      # http://localhost:4000 · to‘xtatish: Ctrl+C
```

Nega `read -rsp`: Git Bash (mintty) npm orqali ishga tushgan dasturga terminal bermaydi, shuning uchun
`create-admin` parolni o‘zi yashirin so‘ray olmaydi va buni aytib, aynan shu uch qatorni ko‘rsatadi. PowerShell
yoki cmd’da `npm run create-admin -- --login direktor --name "Familiya Ism"` parolni o‘zi yashirin so‘raydi (ikki marta).

`db:migrate` va `create-admin` `server/` papkasidan ishlaydi — sayt bilan bir xil `server/.env` ni o‘qiydi
(u bo‘lmasa — loyiha ildizidagi `.env` ni).

### Muammo chiqsa

| Xabar | Sabab va yechim |
|---|---|
| `node: command not found` | Node.js o‘rnatilmagan yoki Git Bash undan oldin ochilgan — o‘rnating va Git Bash’ni qayta oching |
| `PostgreSQL’ga ulanib bo‘lmadi … ECONNREFUSED` | PostgreSQL xizmati ishlamayapti: Win+R → `services.msc` → `postgresql-x64-16` → Start |
| `PostgreSQL paroli noto‘g‘ri` | `./sayt.sh --setup` → o‘rnatishda kiritgan parol |
| `DATABASE_URL da parol yo‘q` | `DATABASE_URL` ga parol qo‘shing: `postgres://postgres:PAROL@localhost:5432/maktab28` |
| `DATABASE_URL noto‘g‘ri yozilgan` | paroldagi maxsus belgilar URL-kodlanmagan — `./sayt.sh --setup` ularni o‘zi kodlaydi |
| `4000-port band` | sayt boshqa oynada ishlab turibdi (o‘sha oynada Ctrl+C) yoki `server/.env` da `PORT=4080` |
| `4000-portni ochishga ruxsat berilmadi` | Windows bu portni Hyper-V/WSL uchun band qilgan — `PORT` ni boshqasiga o‘zgartiring |
| `npm ci` → `EPERM` / `EBUSY` | fayl band: ishlab turgan saytni to‘xtating, `node_modules` ochiq oynalarni yoping (antivirus ham to‘sishi mumkin), qayta urinib ko‘ring |
| `$'\r': command not found` | `sayt.sh` Windows qator oxirlari (CRLF) bilan saqlangan: `sed -i 's/\r$//' sayt.sh` (loyihadagi `.gitattributes` buni oldini oladi) |
| Windows Firewall oynasi | faqat `HOST=0.0.0.0` bo‘lsa chiqadi. «Bekor qilish» — sayt shu kompyuterda baribir ochiladi |

Sayt manzili — aynan **http://localhost:4000** (`127.0.0.1` ham bo‘ladi). `NODE_ENV=production` da kirish cookie’si faqat HTTPS
yoki localhost’da saqlanadi; telefon brauzeridan Wi-Fi orqali sinash uchun `server/.env` da `HOST=0.0.0.0` va
`NODE_ENV=development` qiling (mobil ilovaga bu shart emas — u token bilan kiradi, faqat `HOST=0.0.0.0` kerak).

### Ishlab chiqish va Docker

Ishlab chiqish: `npm run dev` (hammasi birga, yuqoriga qarang) yoki qismlarni alohida — `npm run dev:server` (API, :4000)
va `npm run dev:web` (Vite, :5173, `/api` → 4000); bunda `PUBLIC_ORIGIN=http://localhost:5173`.

Docker: `docker build -t maktab28-site .` (loyiha ildizidan). Alohida sayt paketida `docker-compose.yml` PostgreSQL +
sayt + Caddy’ni (HTTPS) ko‘taradi (`cp deploy/production.env.example .env`, so‘ng `docker compose up -d --build`;
admin: brauzerda `/setup` va `docker compose logs site` dagi «Sozlash kodi», yoki
`docker compose exec site node packages/core/dist/scripts/create-admin.js --login direktor --name "Ism Familiya"`).
To‘liq loyihadagi `docker-compose.yml` esa sayt va botni birga (alohida konteynerlarda) ko‘taradi.

Git Bash’da Docker: `docker compose exec` terminal so‘raydigan buyruqlar oldiga **`winpty`** qo‘shing
(`winpty docker compose exec site node packages/core/dist/scripts/create-admin.js --login direktor --name "Ism Familiya"`),
aks holda «the input device is not a TTY» xatosi chiqadi.

## Sozlamalar (`server/.env`)

| O‘zgaruvchi | Izoh |
|---|---|
| `DATABASE_URL` | majburiy; bot bilan bir xil baza |
| `PUBLIC_ORIGIN` | saytning aniq manzili (CSRF Origin tekshiruvi, cookie, havolalar) |
| `NODE_ENV` | `production` da cookie `Secure` + `__Host-`, HSTS |
| `HOST`, `PORT` | standart `0.0.0.0`, `4000` |
| `SESSION_TTL_DAYS`, `RATE_LIMIT_PER_MIN` | standart 14 va 600 |
| `LOG_LEVEL` | so‘rovlar logi: standart `info` (prod) / `debug`; `./sayt.sh` `warn` ishlatadi (terminal tinch) |
| `UPLOAD_DIR`, `MAX_UPLOAD_MB` | fayllar papkasi (bot bilan bir xil), standart `data/uploads` va 20 MB |
| `TZ_SCHOOL` | standart `Asia/Tashkent` |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | ixtiyoriy AI «Ziyo» va PDF/rasm importini o‘qish (Claude, ChatGPT, Gemini — bittasi ham yetadi; import avval Claude, keyin admin paneldagi tartibda zaxiraga o‘tadi). Kalitlar faqat serverda |
| `AI_PROVIDER`, `AI_FALLBACK` | asosiy va zaxira xizmat, admin panelda tartib saqlanmaguncha (standart `anthropic` va `openai,gemini`) |
| `ANTHROPIC_MODEL`, `OPENAI_MODEL`, `GEMINI_MODEL` | modellar (standart `claude-haiku-5-5`, `gpt-5.6-luna`, `gemini-3.8-flash`; admin panelda ham o‘zgartiriladi) |
| `DIRECTOR_LOGIN`, `DIRECTOR_PASSWORD`, `DIRECTOR_NAME` | ixtiyoriy: direktor (bosh administrator) hisobi sozlamadan — sayt ishga tushganda yaratiladi yoki paroli o‘rnatiladi (faqat qiymat yangi bo‘lsa; saytda o‘zgartirilgan parol saqlanadi). Bo‘sh = `/setup` |
| `AI_ENABLED`, `AI_EXTRACT_MODEL`, `AI_MAX_OUTPUT_TOKENS`, `AI_DAILY_LIMIT`, `AI_TIMEOUT_MS` | `off` — AI o‘chiq; import modeli (Claude); javob uzunligi; kunlik limit (sayt, ilova va bot birga); kutish vaqti |
| `OPENAI_EXTRACT_MODEL`, `GEMINI_EXTRACT_MODEL` | zaxiradagi import o‘quvchilari (bo‘sh = `OPENAI_MODEL` / `GEMINI_MODEL`) |
| `TEMP_PASSWORD_DAYS` | vaqtinchalik parol necha kun amal qiladi (standart 7, 1–90); bot bilan bir xil bo‘lsin |

## API qisqacha

`/api/auth/*` (kirish: cookie yoki mobil bearer token, parol almashtirish) · `/api/admin/*` (foydalanuvchilar, sinflar, fanlar,
biriktiruv, jadval, import, tizim holati, audit) · `/api/teacher/*` (jurnal, vazifalar, baholar, davomat, kutilayotgan javoblar) ·
`/api/topics`, `/api/materials`, `/api/files/:id` (faqat ruxsati borga) · `/api/homework/:id`, `/api/submissions/*` ·
`/api/certificates` · `/api/timetable/*`, `/api/lesson-times` · `/api/reports/*` (`?format=pdf`) · `/api/notifications`,
`/api/announcements` · `/api/telegram/*` (ulash kodi, holat) · `/api/public/*` (ochiq sahifa) · `/api/ai/*` ·
`/api/me/verification/*` (SMS kod bilan tasdiqlash) · `/api/me/telegram-identity` + `/start|confirm|cancel|unlink` (Telegram
orqali tasdiqlash, @user28_cod_bot) · `/api/plans`, `/api/me/subscription` (tariflar, holat, tarix) · `/api/me/payment-requests`
(Premium bo‘limi: holat, tariflar, buyurtmalar), `/api/me/premium/bot-link` (Premium boti uchun bir martalik havola) ·
`/api/admin/plans|payments|subscriptions|integrations|payment-requests|payment-settings` (to‘lov shlyuzi va uning callback’lari yo‘q) ·
`/api/events` (jonli yangilanish, Server-Sent Events: `ready`, `notification` {id, kind, title}, `location`, `payment`;
chiqishda va sessiya tugaganda yopiladi) · `/api/client-errors` (sayt va ilova o‘z xatolarini yuboradi; 20/daqiqa) ·
`/api/admin/monitoring`, `/api/admin/monitoring/errors/:id/resolve`, `/api/admin/backups` (GET holat va ro‘yxat,
POST — hozir zaxira nusxa + tiklash sinovi; fayllarning o‘zi sayt orqali berilmaydi) (direktor).

Guruhlar (direktor): `GET /api/admin/classes/:id/groups` → {items, divisions, students[].groups},
`POST /api/admin/classes/:id/groups` {name, division?}, `POST /api/admin/classes/:id/groups/split` {parts: 2–4, division?},
`PATCH /api/admin/classes/:id/divisions` {from, to} (bo‘linish nomi; birlashtirish — 409), `PATCH /api/admin/groups/:id`
{name?, division?} (boshqa bo‘linishga o‘tkazish: a’zolar va dars vaqtlari tekshiriladi), `DELETE /api/admin/groups/:id`
(fan biriktirilgan guruh o‘chirilmaydi — 409), `PUT /api/admin/groups/:id/members` {studentIds, move} (bo‘linishdagi boshqa
guruhdan o‘quvchi faqat `move: true` bilan o‘tadi, aks holda 409 `group_move_required`).
Biriktiruv: `POST /api/admin/assignments` {teacherId, classId, subjectId, groupId?}, `PATCH /api/admin/assignments/:id`
{teacherId} (o‘qituvchini almashtirish; baholar, vazifalar, davomat saqlanadi), `DELETE` — tarixi bo‘lsa 409
`assignment_has_history`. Jadval: `PUT /api/admin/schedule` {assignmentId, weekday, lessonNumber, room, replaceId?} —
`replaceId` tahrirlanayotgan darsni aniq ko‘rsatadi (faqat o‘sha dars almashadi); butun sinf darsi va guruh darslari bir
vaqtda bo‘lmaydi, o‘qituvchi/xona bandligi 409 bilan sababi aytiladi. `GET /api/schedule?classId=` va
`/api/timetable/class/:id` o‘quvchi va ota-onaga faqat butun sinf darslari va o‘z (farzandi) guruhining darslarini
beradi. Import xatolari: `GET /api/admin/imports/:id/issues.xlsx` (va `.csv`). Importni orqaga qaytarish:
`GET /api/admin/imports/:id/rollback` (natijasi oldindan, hech narsa o‘zgarmaydi) va `POST …/rollback` (bitta tranzaksiya, audit;
ikkinchi marta — 409). Oldindan ko‘rishda tuzatish: `GET /api/admin/imports/:id/rows?row=&sheet=` (qator, ustunlar,
xatolar) va `PATCH /api/admin/imports/:id/rows/:index` {values?, excluded?} — fayl qayta tekshiriladi. Hisobni o‘chirish:
`DELETE /api/admin/users/:id` — faqat ishlatilmagan hisob (aks holda 409 `account_in_use`, faolsizlantiriladi).
Hisob yaratish: `POST /api/admin/users` {role, fullName, login?, phone?, classId?} — `login` bo‘lmasa maktab qoidasidagi
keyingi bo‘sh login (`familiya.ism` yoki `ism.familiya`) beriladi (`GET /api/admin/users/login-suggestion?fullName=` —
formada oldindan ko‘rsatish uchun); band login — 409. Javobda vaqtinchalik parol faqat shu bir marta keladi; o‘quvchiga
maktabning umumiy boshlang‘ich paroli berilsa — parol o‘rnida `commonPassword: true`. O‘quvchilar hisoblari (faqat
administrator): `GET /api/admin/settings/student-accounts` (qoida, umumiy parol bor-yo‘qligi — parol ham, xeshi ham
qaytarilmaydi, hali kirmagan o‘quvchilar soni), `PUT …/login-style` {loginStyle}, `PUT …/password` {password} (10/15 daq;
faqat xesh saqlanadi), `DELETE …/password`, `POST …/apply` {password, logins} (hali kirmagan o‘quvchilarga; umumiy parolsiz
`password: true` — 409 `no_common_password`). `POST /api/auth/change-password` umumiy parolni yangi parol sifatida qabul
qilmaydi (400 `common_password`). AI o‘qigan importni saqlash:
`POST /api/admin/imports/:id/commit` {reviewed: true} — `reviewed`siz 409 `ai_review_required`. O‘quvchilar ro‘yxati:
`GET /api/admin/students/export.pdf?classId=&groupId=&q=&inactive=0|1&columns=lastName,firstName,…` (faqat administrator,
30/daqiqa; noma’lum ustun — 400; parol ustuni yo‘q; audit `students.export`). Muddati o‘tgan vaqtinchalik parol bilan
kirish — 403 `temp_password_expired` (faqat parol to‘g‘ri bo‘lsa).

Har bir so‘rovda rol va obyekt darajasidagi ruxsat serverda tekshiriladi; o‘zgartiruvchi so‘rovlar `x-m28-csrf: 1` sarlavhasi
va Origin tekshiruvidan o‘tadi.

## Testlar

```bash
npm test                                  # core unit + API testlari (alohida TEST bazasida)
npm run e2e:web                           # brauzer E2E (Playwright, production build, bir martalik baza)
npm run e2e:groups                        # sinf guruhlari brauzerda (bir martalik baza)
npm run e2e:phase4                        # AI zaxirasi + tasdiq, PDF ro‘yxat, hisob yaratish/o‘chirish, parol muddati
```
