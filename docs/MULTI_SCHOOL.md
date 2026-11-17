# Ko‘p maktabli tizim (tenant)

Holat: **ishlaydi** (ULTIMATE prompt §5, §24–26; §35 bo‘yicha 3-bosqich, 2026-11-16). Tekshiruvlar — `TEST_REPORT.md` §13.

## Nima beradi

- Har maktab — alohida bo‘lim (tenant): o‘quvchi, o‘qituvchi, ota-ona, sinf, jadval, baho, davomat, test, kutubxona,
  to‘lov, Premium, bildirishnoma, Telegram bog‘lanishi va sozlamalar boshqa maktabga **ko‘rinmaydi va yozilmaydi** —
  backend’da ham, **bazaning o‘zida ham** (PostgreSQL Row Level Security).
- Maktab ariza bilan keladi: ochiq saytdagi ariza → SUPER_ADMIN tasdiqlaydi (maktab yaratiladi, holati `approved`, hech kim
  kira olmaydi) → SUPER_ADMIN **faollashtiradi** (birinchi ADMIN hisobi yaratiladi) → `active`. Keyin `suspended` ⇄ `active`;
  faollashtirilmagan maktab `rejected` bo‘lishi mumkin. **Maktab hech qachon avtomatik faollashmaydi.**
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
2. **Row Level Security** (`0027_tenant_rls`). Har maktab jadvalida siyosat `school_id = app.school_id` (`USING` va
   `WITH CHECK`). Ilova so‘rovlari `m28_app` roli bilan bajariladi (`NOLOGIN`, `BYPASSRLS` emas): pool’dan ulanish
   olinganda u chaqirgan kodning maktabiga tayyorlanadi (`set_config('app.school_id', …)`, `set_config('role', 'm28_app')`
   — `packages/core/src/db/index.ts`). `schools` — maktab faqat o‘z qatorini o‘qiydi; `school_applications` va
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
     odamning maktabida** bajariladi (`inPersonSchool`, `inApproverSchool`). Maktab ADMIN’i faqat o‘z maktabida ishlaydi.
5. **Maktab bo‘yicha noyob:** sinf nomi, fan nomi, qo‘ng‘iroq jadvali, `school_settings` (maktabga bitta qator, kalit —
   `school_id`). **Platformada noyob:** login (avtomatik login boshqa maktab loginlarini ham hisobga oladi; import boshqa
   maktab loginini na qayta ishlatadi, na yangilaydi), Telegram akkaunti har bot uchun bitta hisobga.
6. **RLS ishlatib bo‘lmasa** (baza foydalanuvchisi `m28_app` rolini yarata olmasa yoki unga a’zo bo‘la olmasa):
   migratsiya baribir o‘tadi, platforma **bitta maktab rejimida** qoladi (`tenantIsolation() = 'single-school'`):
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

## Ishga tushirish (production)

- Migratsiyani bajaradigan baza foydalanuvchisi `m28_app` rolini yaratishi kerak: superuser yoki `CREATEROLE`. Agar bunday
  huquq berilmasa, DBA oldindan yaratib qo‘yadi: `CREATE ROLE m28_app NOLOGIN; GRANT m28_app TO <ilova_foydalanuvchisi>;`
  — keyin migratsiya huquqlar va siyosatlarni o‘zi qo‘yadi.
- Jadvallar egasi — ilova foydalanuvchisi (migratsiyani u bajaradi): platforma rejimi egasi sifatida RLS’dan o‘tadi.
  `FORCE ROW LEVEL SECURITY` ishlatilmaydi.
- Zaxira nusxa (`pg_dump`) va tiklash sinovi platforma rejimida, barcha maktablarni qamraydi.

## Cheklovlar (keyingi ishlar)

- Ochiq sayt va `/setup` — 28-MAKTAB’niki; har maktabga alohida ochiq sahifa/domen hali yo‘q.
- Bitta Telegram akkaunti har botda bitta hisobga ulanadi — butun platforma bo‘yicha (ikki maktabdagi ikki farzandi
  bor ota-ona bitta ota-ona botida faqat bitta hisobni ulay oladi; ikkinchisini ulash birinchisini ko‘chiradi).
- Ota-onani farzandga bog‘lash — faqat bitta maktab ichida (kod o‘sha maktabda topiladi).
- Platforma botidagi «💳 To‘lov kartasi» menyusi — 28-MAKTAB kartasi; boshqa maktab kartasini o‘z ADMIN’i saytda o‘zgartiradi.
- Maktabni o‘chirish (ma’lumotlari bilan) yo‘q — faqat to‘xtatish.
