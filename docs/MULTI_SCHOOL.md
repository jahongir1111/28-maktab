# Ko‘p maktabli tizim (tenant)

Holat: **ishlaydi** (ULTIMATE prompt §5, §24–26; §35 bo‘yicha 3-bosqich, 2026-11-16; boshqaruv markazi — 21-bosqich, 2026-12-08). Tekshiruvlar — `TEST_REPORT.md` §13, §38.

## Nima beradi

- Har maktab — alohida bo‘lim (tenant): o‘quvchi, o‘qituvchi, ota-ona, sinf, jadval, baho, davomat, test, kutubxona,
  to‘lov, Premium, bildirishnoma, Telegram bog‘lanishi va sozlamalar boshqa maktabga **ko‘rinmaydi va yozilmaydi** —
  backend’da ham, **bazaning o‘zida ham** (PostgreSQL Row Level Security).
- Maktab ariza bilan keladi: ochiq saytdagi ariza (ariza beruvchiga **shaxsiy kuzatish havolasi** `/ariza/<token>`) →
  SUPER_ADMIN ko‘rib chiqadi (`pending` → `under_review` / `needs_info` — savol kuzatish sahifasida, javob shu yerdan) →
  tasdiqlaydi (maktab yaratiladi, o‘z **kodi** bilan, holati `approved`, hech kim kira olmaydi) → direktorga **bir
  martalik taklif** (`/taklif/<token>`; direktor login va parolini o‘zi tanlaydi) yoki vaqtinchalik parol bilan
  faollashtirish → `active`. Keyin `suspended` ⇄ `active`; `archived` (yopilgan, ma’lumot saqlanadi); faollashtirilmagan
  maktab `rejected` bo‘lishi mumkin. **Maktab hech qachon egasining qarorisiz faollashmaydi** (taklifni egasi yaratadi).
- Faol bo‘lmagan maktab foydalanuvchisi kira olmaydi va sababini bilib oladi (faqat parolni to‘g‘ri yozganda):
  `school_inactive` — «hali faollashtirilmagan», `school_suspended` — «vaqtincha to‘xtatilgan», `school_rejected`.
  To‘xtatilganda maktabning barcha sessiyalari darhol o‘chiriladi; botlar ham shu xabar bilan rad etadi.
- Mavjud ma’lumot — standart maktab **28-MAKTAB** (`active`, doimiy ID `00000000-0000-4000-8000-000000000028`). Bu
  platformaning o‘z maktabi: ochiq sayt (bosh sahifa, yangiliklar, `/api/public/info`), direktor (`DIRECTOR_*`) va
  birinchi sozlash (`/setup`) — shu maktabniki. Uni to‘xtatib bo‘lmaydi.

## Qanday ishlaydi

1. **Bitta baza, maktab jadvallarida `school_id`** (50 jadval; `uuid`, `references schools(id)`). Standart qiymat —
   ulanishdagi maktab: `nullif(current_setting('app.school_id', true), '')::uuid`. Ilova insertda `school_id` bermaydi —
   baza o‘zi qo‘yadi. Platforma egasi (SUPER_ADMIN) hech qaysi maktabga tegishli emas: `users.school_id` bo‘sh, uning
   Telegram bog‘lanishi, kodlari, bildirishnomalari va sozlamalari ham (`users_school_role_chk`: egasi ⇔ maktabsiz).
2. **Row Level Security** (`0027_tenant_rls`, `0044_forced_rls`). Har maktab jadvalida siyosat `school_id = app.school_id`
   (`USING` va `WITH CHECK`). Har RLS jadval **FORCE** qilingan — siyosatlar jadval egasini ham bog‘laydi — va unda
   platforma rejimi uchun alohida siyosat bor (`<jadval>_platform`: `app.platform = 'on'`). Pool’dan ulanish olinganda u
   chaqirgan kodning maktabiga tayyorlanadi (`packages/core/src/db/index.ts`): maktab — `app.school_id`, `app.platform`
   bo‘sh va (iloji bo‘lsa) `m28_app` roli; platforma — `app.platform = 'on'`. Hech narsa demagan ulanish (masalan, qo‘lda
   ochilgan psql) FORCE jadvallarda **hech narsa ko‘rmaydi** (fail-closed). `schools` — maktab faqat o‘z qatorini o‘qiydi; `school_applications` va
   `platform_owner` — faqat platforma rejimida. Keyingi migratsiyalarning maktab jadvallari ham shu tartibda: masalan
   `0028_live_meetings` (jonli efir, majlis, yozuvlar, ko‘rish tarixi, joylashuv sessiyalari) — jami 57 RLS jadval.
3. **Kontekst — AsyncLocalStorage** (`packages/core/src/db/tenant.ts`):
   - `withSchool(id, fn)` — bitta maktab; `asPlatform(fn)` — platforma rejimi (RLS’siz, baza egasi sifatida);
     `inSchoolOf(id | null, fn)`; `requireSchoolId()` — maktab sozlamasi kabi joylar uchun (platforma rejimida xato).
   - **Muhim:** drizzle so‘rovi «dangasa» — `await` qilingandagina bajariladi. Shuning uchun runner’lar `fn` ni kontekst
     ichida `await` qiladi; o‘zingiz yozganda ham so‘rovni kontekstdan tashqariga qaytarmang.
   - Kontekst berilmagan kod — 28-MAKTAB (xavfsiz standart; hech qachon «hamma maktab» emas).
4. **Kim qayerda ishlaydi:**
   - HTTP so‘rov: `onRequest` kontekst ochadi (mehmon — 28-MAKTAB), sessiya **platforma rejimida** o‘qiladi va kontekst
     foydalanuvchining maktabiga (egasi — platforma rejimiga) o‘tadi; so‘rov tanasi o‘qilgach `preValidation` qayta kiradi.
     Login — butun platforma bo‘yicha (login platformada yagona). Fayl chiptasi (`?t=`) ham egasining maktabiga o‘tadi.
   - Botlar: yuboruvchi Telegram bo‘yicha (platforma rejimida) topiladi, so‘ng butun yangilanish uning maktabida
     (`bot/src/handlers.ts`, `premium-bot.ts`); platforma boti — platforma rejimida. Bog‘lash kodi, @user28_cod_bot
     tasdiqlash urinishlari — avval maktabi topiladi, keyin o‘sha maktabda.
   - Fon ishlari: maktab yozuvlarini yozadiganlari — har faol maktab uchun alohida (`forEachSchool`); muddat va
     tozalash (faqat eskirganini o‘chirish/yangilash) — platforma bo‘yicha, to‘xtatilgan maktabni ham qamraydi.
     Bildirishnomani Telegram’ga yetkazish, AI savollar navbati, zaxira nusxa — platforma rejimida (har AI savoli o‘z
     maktabida javoblanadi).
   - Platforma rejimidagi kod biror maktab hisobini o‘zgartirsa (Premium berish, to‘lovni tasdiqlash), o‘zgarish **o‘sha
     odamning maktabida** bajariladi (`inPersonSchool`, `inOrderSchool`). Maktab ADMIN’i faqat o‘z maktabida ishlaydi.
   - **Faqat platforma egasida (2026-12-16 dan):** Premium (berish, uzaytirish, bekor qilish), karta orqali to‘lov
     arizalari (tasdiqlash, rad etish, pulni qaytarish), to‘lov kartasi, tariflar, to‘lovlar va obunalar, AI provayderlari
     va kalitlari. Karta — bitta, platformaniki (`platform_payment_settings`, 0048): har maktab o‘quvchisi botda shu
     kartani ko‘radi; chek egasiga keladi (direktorga emas). Maktab direktorida — maktabning o‘z «AI qoidalari».
5. **Maktab bo‘yicha noyob:** sinf nomi, fan nomi, qo‘ng‘iroq jadvali, `school_settings` (maktabga bitta qator, kalit —
   `school_id`). **Platformada noyob:** login (avtomatik login boshqa maktab loginlarini ham hisobga oladi; import boshqa
   maktab loginini na qayta ishlatadi, na yangilaydi), Telegram akkaunti har bot uchun bitta hisobga.
6. **Ajratish rejimi** (`tenantIsolation()`, monitoring va «Maktablar» sahifasida ko‘rinadi):
   - `rls` — baza foydalanuvchisi `m28_app` roliga o‘ta oladi (o‘z serveri, `CREATEROLE` bor): maktab kodi shu rol bilan;
   - `forced` — **umumiy hosting** (cPanel: rol yaratib bo‘lmaydi): maktab kodi jadval egasi sifatida ishlaydi, lekin
     FORCE qilingan siyosatlar uni ham bog‘laydi — maktablar baribir baza darajasida ajratilgan, ko‘p maktab ishlaydi;
   - `single-school` — ikkalasi ham yo‘q (jadvallar hali FORCE qilinmagan yoki foydalanuvchi superuser/`BYPASSRLS`):
   migratsiya baribir o‘tadi, platforma **bitta maktab rejimida** qoladi:
   qatorlarda maktab saqlanadi, lekin ikkinchi maktabni faollashtirish rad etiladi (`tenant_isolation_off`), monitoring
   va «Maktablar» sahifasi buni aytadi. Bir nechta faol maktab bo‘lib qolsa — server ishga tushmaydi
   (`assertSchoolsIsolated`), izolyatsiyasiz ko‘p maktab yo‘q.

## SUPER_ADMIN uchun

- Sayt: **Platforma → Maktablar** (`/app/schools`): har maktab holati va faol hisoblar soni (faqat jami — shaxsiy yozuv
  ko‘rsatilmaydi), «Faollashtirish» (ADMIN F.I.Sh., ixtiyoriy login), «To‘xtatish» (sabab majburiy), «Qayta yoqish»,
  «Rad etish». **Arizalar** sahifasida tasdiqlash maktabni yaratadi.
- Faollashtirishda vaqtinchalik parol **faqat bir marta** ko‘rsatiladi (javob `cache-control: no-store`), hech qayerda
  saqlanmaydi va log qilinmaydi; uni maktab vakiliga shaxsan bering (Telegram yoki SMS’da yubormang). ADMIN birinchi
  kirishda o‘z parolini o‘rnatadi. Uzilgan faollashtirishni qayta bosish ikkinchi ADMIN yaratmaydi — avvalgisining
  vaqtinchalik paroli yangilanadi.
- API: `GET /api/platform/schools`, `GET /api/platform/schools/:id`, `POST /api/platform/schools/:id/activate|suspend|resume|reject`.
  Barcha qarorlar audit jurnalida — platforma hodisasi sifatida (hech qaysi maktab jurnalida emas).
- Monitoring (`/api/platform/health` → `tenant.isolation`) va «Platforma holati» (`schools`: holatlar bo‘yicha soni).

### «Maktab qo‘shish» (2026-12-08)

- **Maktablar → «Maktab qo‘shish»**: arizasiz (telefon, uchrashuv) maktab qo‘shish. Arizadan: «Tasdiqlash» bosilgach
  darhol «Faollashtirish» oynasi ochiladi. Ikkalasida ham **«Shu maktab sozlamalaridan nusxa»** — manba: istalgan faol
  maktab (standart 28-Maktab): fanlar, qo‘ng‘iroq jadvali, sozlamalar (test vaqti, yozuvlar muddati, login ko‘rinishi,
  tillar, hudud soatlari — joyi emas), Ziyo AI qoidalari, ixtiyoriy sinflar ro‘yxati (nomi, sinf, smena).
- **Ko‘chirilmaydi**: o‘quvchi, o‘qituvchi, ota-ona, baho va boshqa shaxsiy yozuvlar (to‘lov kartasi — platformaniki), logotip, maktab
  matnlari, o‘quvchilarning umumiy paroli, sinf rahbari, xona. Nusxa faqat qo‘shadi (bor narsa ustidan yozilmaydi);
  sozlamalar va AI qoidalari faqat hali faollashtirilmagan maktabga. Bitta maktab rejimida (RLS yo‘q) yopiq.
- API: `POST /api/platform/schools` (`parts`, `copyFrom`, ixtiyoriy `activate`), `POST /api/platform/schools/:id/prepare`.

### «Kirishlar» va «Hozir kim onlayn»

- `/app/sign-ins`: barcha maktablar bo‘yicha muvaffaqiyatli kirishlar (sayt/ilova) va haqiqiy hisoblarga noto‘g‘ri
  urinishlar (noto‘g‘ri parol, o‘chirilgan hisob, 2-bosqich kodi) — audit jurnalidan, yangi ma’lumot yig‘ilmaydi.
  Noto‘g‘ri urinish manzilining oxirgi qismi yashirilgan (`213.230.84.x`). Parol va kodlar hech qachon saqlanmaydi.
- «Hozir kim onlayn»: sayt yoki ilovani ochib turgan odamlar — ism, login, rol, maktab, sayt/ilova, qachondan beri
  (sahifa yoki joylashuv emas). API: `GET /api/platform/sign-ins`, `GET /api/platform/online`.

### «AI yordamchi»

- `/app/platform-ai`: haqiqiy holat → qat’iy qoidalar bilan topilmalar (AI’siz ham to‘g‘ri) → **faqat bepul AI**
  (Groq yoki Gemini; zanjirda Claude/ChatGPT kaliti bo‘lsa ham ular ishlatilmaydi) oddiy so‘zlarda hisobot beradi,
  savollarga javob beradi va «Mening nomimdan javob» qoralamasini yozadi (arizaga ham). Bepul kalit: platforma egasi →
  «AI provayderlari» → «Ziyo’ni bepul ulash».
- AI’ga faqat jami sonlar, maktab nomlari, rollar va qisqartirilgan xato matnlari boradi — login, ism, IP, parol,
  token yo‘q. AI hech narsani o‘zi bajarmaydi: amallar ro‘yxati qat’iy (`close_sessions`, `resolve_stale_errors`) va
  faqat egasi tasdiqlab bosganda. Qoralamalarni egasi o‘zi yuboradi (nusxa, Telegram, SMS, email).

### Boshqaruv markazi va AI Control Center (2026-12-08, 21-bosqich)

- **Boshqaruv markazi** (`/app` — egasining bosh sahifasi): maktablar (jami / faol / to‘xtatilgan / arxiv), arizalar
  (kutilayotgan, javob kutayotgan, rad etilgan), direktorlar, o‘qituvchi, o‘quvchi, ota-ona, Premium va maktab tariflari,
  server, baza, xatolar, faollik, 14 kunlik grafiklar (kirishlar, yangi foydalanuvchilar, arizalar, xatolar, to‘lovlar),
  oxirgi hodisalar va tizim jurnali — **faqat bazadagi haqiqiy yozuvlar**, 30 soniyada yangilanadi. Yuqorida global
  qidiruv (Ctrl/⌘ K: maktab kodi yoki nomi, ariza raqami, login) va bildirishnomalar markazi. API:
  `GET /api/platform/control-center`, `GET /api/platform/search?q=`.
- **Ariza**: maydonlar — maktab nomi va raqami, mamlakat, viloyat, tuman, manzil, telefon, email, direktor F.I.Sh. va
  telefoni, o‘quvchi va o‘qituvchi soni, qisqa ma’lumot. Holatlar: Yangi / Ko‘rib chiqilmoqda / Qo‘shimcha ma’lumot
  kutilmoqda / Tasdiqlandi / Rad etildi (sabab majburiy). Kuzatish: `GET /api/public/applications/track/:token`,
  `POST …/reply`; bazada faqat token xeshi.
- **Maktab kodi**: `schools.code` (`MK1001`, `MK1002`…; asosiy maktab — `MK0028`), egasi kartada o‘zgartira oladi (noyob).
- **Direktor taklifi** (`school_invites`): bir martalik, 1–30 kun, bazada xesh (ariza beruvchiga ko‘rsatish uchun — shifrlangan
  nusxa), bekor qilish mumkin. Qabul qilinganda: maktabda ADMIN hisobi (direktor), maktab faollashadi, audit. API:
  `POST /api/platform/schools/:id/invites`, `POST /api/platform/invites/:id/revoke`, `GET /api/public/invites/:token`,
  `POST /api/public/invites/:token/accept`.
- **Direktor**: `schools.director_user_id` — maktabning ADMIN’laridan biri. Direktori yo‘q maktabning birinchi ADMIN’i
  (sozlash, `create-admin`, vaqtinchalik parol bilan faollashtirish) avtomatik direktor bo‘ladi; egasi kartada almashtiradi.
- **Maktab kartasi** (`/app/schools/:id`): ID, kod, raqam, manzil, aloqa, direktor, o‘quvchi/o‘qituvchi/ota-ona soni, kirishlar
  (7 kun), oxirgi faollik, holat, tarif, takliflar, tarix (audit); amallar — tahrirlash, faollashtirish, to‘xtatish,
  qayta yoqish, direktorni almashtirish, arxivlash (kod yozib tasdiqlanadi, sessiyalar o‘chadi, ma’lumot saqlanadi) va
  arxivdan qaytarish. Asosiy maktabni to‘xtatib ham, arxivlab ham bo‘lmaydi. Butunlay o‘chirish yo‘q (atayin).
- **Maktab tarifi** (`school_subscriptions`, RLS bilan): Sinov / Asosiy / Standart / Premium, muddat, o‘quvchi chegarasi,
  narx, to‘langan belgisi — egasi qayd etadi (onlayn to‘lov yo‘q); uzaytirish joriy muddat tugagach boshlanadi; maktab
  ma’muriyati faqat o‘zinikini ko‘radi (`GET /api/admin/school/subscription`).
- **AI Control Center — AI System Doctor** (`/app/platform-ai`): server, API (xato va sekin yo‘llar), baza (kechikish, uzoq
  so‘rovlar, ulanishlar, migratsiyalar), frontend (brauzer xatolari, sekin sahifalar — `lib/vitals.js` o‘lchovlari),
  kirish va xavfsizlik (hujumlar, 2FA, eskirgan sessiyalar), Telegram botlar, maktablar ajratilishi (RLS siz jadval,
  maktablararo bog‘lanish), sozlamalar va zaxira — haqiqiy ma’lumotdan; har topilmaga sabab va qadamlar. Salomatlik
  bali 5–100. Tuzatish faqat **katalogdan** (sessiyalarni yopish, eski xatolarni yopish, eskirgan sessiyalarni tozalash,
  jonli efir qoldiqlari, ishni qayta ishga tushirish, zaxira olish, jadvalga RLS yoqish): taklif → reja → **sinov**
  (o‘zgartirib, keyin bekor qilinadigan tranzaksiyada) → egasi tasdiqlaydi → qo‘llash (xavfsizlikka oid tuzatish —
  faqat 1 soat ichidagi tekshirilgan zaxiradan keyin) → qayta tekshirish → audit (`platform.fix_*`). Chat: savollarga bepul
  AI (yoki AI’siz qoidalar) haqiqiy diagnostikadan javob beradi; AI’ga login, telefon, IP bormaydi. API:
  `GET /api/platform/doctor`, `POST …/doctor/ask|explain`, `GET …/doctor/errors`, `GET|POST …/doctor/fixes`,
  `POST …/doctor/fixes/:id/apply|verify|retest|reject`.

### Nom va logotip: platforma va maktab

- **Platforma (asosiy sayt)** — bosh sahifa, ochiq sahifalar, kirish sahifasi, ilovaning kirish ekrani, egasining
  sahifalari: «28-Global Maktab» va 3D gerb (`platform_branding`, bitta qator). Faqat SUPER_ADMIN: **Platforma
  brendi** (`/app/platform-brand`), `GET/PUT /api/platform/branding`, `POST/DELETE /api/platform/branding/logo`.
- **Maktab** — har maktabning o‘z nomi (`schools.name`, `school_settings.name` bilan teng) va logotipi
  (`school_settings.logo_*`, `school_id` bo‘yicha). Direktor (maktab ADMIN’i) «Maktab va sozlamalar» → «Maktab nomi
  va logotipi»da: nom, logotip tanlash → oldindan ko‘rish → saqlash, almashtirish, standartga qaytarish. Shu maktab
  odamlarining barcha kabinetlari, mobil ilova, PDF hujjatlar ko‘rsatadi; boshqa maktab va bosh sahifa o‘zgarmaydi.
- Logotip manzillari: maktabniki `/api/public/schools/:id/logo?v=…`, platformaniki `/api/public/platform-logo?v=…`
  (har o‘zgarishda yangi `v`). `/api/public/info`: `platform` — hammaga bir xil; `school` — kirgan maktab
  foydalanuvchisiga o‘z maktabi, mehmonga platforma (o‘rnatilgan eski APK ham to‘g‘ri ko‘rsatadi).
- O‘zgarish ochiq sahifalarga darhol boradi: `{"s": schoolId | "*", "k": "brand"}` jonli hodisasi.
- Bitta maktab ichida alohida «direktor» roli yo‘q: maktabning ADMIN hisoblari (direktor — `schools.director_user_id`)
  maktab nomini o‘zgartira oladi; platforma nomini hech biri o‘zgartira olmaydi.
- **Maktab rangi** (`school_settings.brand_color`): direktor «Maktab va sozlamalar» → «Maktab rangi»da 9 ta rangdan birini
  (oq matn bilan kontrast ≥ 5:1) yoki standartni tanlaydi — shu maktab kabinetidagi tugmalar, havolalar, tanlangan menyu
  (kunduzgi va tungi rejimda). Bosh sahifa va boshqa maktablar o‘zgarmaydi. API: `GET /api/admin/school/colors`,
  `PUT /api/admin/school/color`. Mobil ilovada hali qo‘llanmaydi.

## Ishga tushirish (production)

- Jadvallar egasi — ilova foydalanuvchisi (migratsiyani u bajaradi). U superuser yoki `BYPASSRLS` bo‘lmasin (aks holda
  RLS uni bog‘lamaydi va platforma bitta maktab rejimida qoladi). `CREATEROLE` **shart emas**: bo‘lsa `m28_app` roli
  yaratiladi (`rls`), bo‘lmasa FORCE qilingan siyosatlar ishlaydi (`forced`, umumiy hosting — 28-globalmaktab.uz shunday).
- Zaxira nusxa (`pg_dump --enable-row-security`, `PGOPTIONS='-c app.platform=on'`) va tiklash sinovi platforma rejimida,
  barcha maktablarni qamraydi. Bazaga qo‘lda (psql) kirib hamma maktab yozuvlarini ko‘rish uchun:
  `set app.platform = 'on';` — faqat ehtiyotkorlik bilan.
- Yangi maktab jadvali qo‘shilsa: RLS, maktab siyosati, `<jadval>_platform` siyosati va `FORCE` (sinov:
  `rls-coverage.test.ts`; System Doctor ham tekshiradi va tuzatishni taklif qiladi).

## Cheklovlar (keyingi ishlar)

- Ochiq sayt va `/setup` — platformaniki (nomi «28-Global Maktab», aloqa ma’lumotlari 28-Maktab’niki); har maktabga
  alohida ochiq sahifa/domen hali yo‘q.
- Bitta Telegram akkaunti har botda bitta hisobga ulanadi — butun platforma bo‘yicha (ikki maktabdagi ikki farzandi
  bor ota-ona bitta ota-ona botida faqat bitta hisobni ulay oladi; ikkinchisini ulash birinchisini ko‘chiradi).
- Ota-onani farzandga bog‘lash — faqat bitta maktab ichida (kod o‘sha maktabda topiladi).
- Platforma botidagi «💳 To‘lov kartasi» menyusi — 28-MAKTAB kartasi; boshqa maktab kartasini o‘z ADMIN’i saytda o‘zgartiradi.
- Maktabni butunlay o‘chirish (ma’lumotlari bilan) yo‘q — to‘xtatish yoki arxivlash (ma’lumot saqlanadi, qaytarish mumkin).
- Direktor taklifi SMS yoki email bilan o‘zi yuborilmaydi: havolani egasi nusxalaydi yoki Telegram/SMS ilovasida o‘zi
  yuboradi; ariza beruvchi uni kuzatish sahifasida ko‘radi.
- Maktab tarifi uchun onlayn to‘lov yo‘q — egasi qo‘lda qayd etadi.
