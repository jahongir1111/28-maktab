# 28-MAKTAB — bosqichma-bosqich amalga oshirish rejasi

Sana: 2026-yil 11-noyabr. Asos: topshiriqning 40-bo‘limi (10 bosqich) va `AUDIT.md` natijalari. Bu — **reja**, bajarilgan
ishlar emas (bajarilgani: `PROGRESS.md`). Har bosqich: avval ta’sirni tushunish → migratsiya (faqat qo‘shuvchi, oldin
zaxira) → core servis (ruxsat bilan) → API → sayt → bot → mobil → testlar → hujjat → hisobot. Har bosqich oxirida to‘liq
regressiya (unit + E2E). Ma’lumot o‘chiradigan migratsiya, `DROP`/`TRUNCATE`, `npm audit fix --force` — yo‘q.

## Qaror kerak (kod yozishdan oldin)

| # | Savol | Nega muhim | Tavsiya |
|---|---|---|---|
| Q1 | **Hal qilindi (2026-11-12):** yangi topshiriq §21 qo‘lda karta to‘lovini talab qildi — amalga oshirildi. Asl savol: §19 qo‘lda chek tasdiqlash qo‘shilsinmi? Avvalgi qoida buni taqiqlaydi (KI-07) | Premium faollashishining yagona qoidasi bo‘lishi kerak | ikkalasi birga: Payme/Click — avtomatik; qo‘lda — faqat ADMIN, chek maxfiy, ikki marta tasdiqlanmaydi, audit. Siz tasdiqlamaguningizcha yozilmaydi |
| Q2 | Asosiy joy: Windows kompyuter, VPS (Docker) yoki Replit? | Replit uchun fayl ombori adapteri va boshqa deployment kerak | hozir ishlaydigani — Windows va Docker; Replit — 2-bosqichdan keyin |
| Q3 | Multi-school qachon? | eng katta migratsiya (har bir jadvalga `school_id`) | 3-bosqich, zaxira va sinov nusxasida mashqdan keyin |
| Q4 | Bot hozirgidek core orqali qolsinmi (KI-08)? | §20 iborasi «faqat API orqali» | qolsin: ruxsatlar bir xil kod |
| Q5 | Qaysi tillar birinchi: rus, ingliz, o‘zbek kirill? | tarjima hajmi | arxitektura hammasiga; to‘liq tarjima qilinmagani «Tez orada qo‘shiladi» |

## Bosqichlar

### 1-bosqich — To‘liq audit · **bajarildi** (2026-11-11)
`AUDIT.md`, `ARCHITECTURE.md`, `KNOWN_ISSUES.md`, shu reja, `PROGRESS.md`; eng muhim 10 muammo; birinchi xavfsiz
tuzatishlar (health, kirish auditi, Groq kalitini niqoblash, SEO asoslari, Secret nomlari).

### 2-bosqich — Asosiy barqarorlik va hosting tayyorligi
| Vazifa | Tafsilot | Qabul mezoni |
|---|---|---|
| Fayl ombori adapteri | `UPLOAD_DIR` (disk) yonida S3-mos / Replit Object Storage drayveri; fayllar hozirgidek faqat ruxsatli route orqali | mavjud fayllar o‘zgarmaydi; ikkala drayverda testlar |
| `TRUST_PROXY` sozlamasi (KI-01) | standart 1 hop; README’da proxy talabi | soxta `X-Forwarded-For` bilan cheklovni chetlab bo‘lmasligi testi |
| Replit konfiguratsiyasi | Replit hujjatini tekshirib `.replit`: `npm run build` → `npm start`; ma’lumotlar bazasi — Replit PostgreSQL (`DATABASE_URL`); bot — Reserved VM (polling) yoki webhook; fon ishlari uchun Scheduled varianti | Replit’da foydalanuvchi sinovi; bepul rejada 24/7 va’da qilinmaydi |
| `og:url`, `og:image`, `canonical` (KI-14) | `PUBLIC_ORIGIN` ni server `index.html` ga qo‘yadi | E2E: sahifa manbasida mutlaq manzillar |
| Health kengaytmasi | yordam boti holati (KI-15) | `health.test.ts` |

### 3-bosqich — Auth, rollar, multi-school · **qisman** (2026-11-12: SUPER_ADMIN va maktab arizalari bor; `schools`/`school_id`, 2FA, parolni o‘zi tiklash — yo‘q)
| Vazifa | Tafsilot |
|---|---|
| `schools` jadvali | `id, name, slug (unikal), logo, address, phone, email, status (PENDING, UNDER_REVIEW, APPROVED, ACTIVE, SUSPENDED, REJECTED), subscription, created_at, updated_at`; 28-MAKTAB `school_settings` dan **ACTIVE** yozuv sifatida |
| `school_id` | tenant jadvallarga (users, classes, subjects, schedule_entries, homework, grades, attendance, announcements, notifications, audit_logs, import_jobs, certificates, topics, files, payments, subscriptions…) avval **NULL bo‘ladigan** ustun → partiyalab 28-MAKTAB id bilan to‘ldirish → tekshiruv → alohida migratsiyada `NOT NULL` + indekslar. Har qadamdan oldin zaxira + tiklash sinovi; orqaga qaytarish SQL’i hujjatda |
| `SUPER_ADMIN` | `user_role` enumiga qiymat qo‘shish; maktabsiz hisob; yaratish — parolsiz standart yo‘q: CLI (parol so‘raladi) yoki direktor kabi sozlama. Shaxsiy yozishma va GPS’ga avtomatik kirish yo‘q |
| Tenant guard | `SessionUser.schoolId`; har bir servis so‘rovi `access.ts` dagi markaziy filtr orqali; **avtomatik test**: ikki maktab, A foydalanuvchisi B ning har bir ID’siga — 403/404 |
| Maktab arizasi | ochiq forma → `school_applications` → SUPER_ADMIN ko‘rib chiqadi (avtomatik faollashmaydi) → ADMIN taklifi; audit |
| 2FA (TOTP) administratorlar uchun, parolni o‘zi tiklash (SMS/Telegram) | KI-04, KI-06 |
| Audit ustunlari | `audit_logs.school_id`, `result` (KI-11) |

### 4-bosqich — Maktab boshqaruvi va ochiq sayt · **asosan bajarildi** (2026-11-12; guruh arxivi — yo‘q)
O‘quvchilar/o‘qituvchilar/ota-onalar/guruhlar/fanlar/jadval — bor; qo‘shiladi: guruhni arxivlash, ota-onaning «ariza →
ADMIN tasdig‘i» bog‘lash oqimi (kod usuli ham qoladi), XLSX/CSV eksport (KI-13). Ochiq sahifalar: About, Features,
Pricing (tariflar bazadan), FAQ, Contact, Privacy Policy, Terms of Service, School application — har biri sitemap’ga.

### 5-bosqich — Ta’lim imkoniyatlari · **bajarildi** (2026-11-12: davomat, baho turlari, testlar, kutubxona, sertifikat QR, onlayn darslar)
| Vazifa | Migratsiya (qo‘shuvchi) |
|---|---|
| Davomat: `LEFT_EARLY`, izoh, har bir o‘quvchi bo‘yicha eski → yangi audit (KI-10) | `attendance_status` ga qiymat, `attendance.note` |
| Baholar: dars/chorak/semestr/yillik, o‘zgartirish sababi (majburiy), reyting faqat haqiqiy baholardan | `grades.kind`, `grades.term` (standart `lesson`) |
| Imtihon va testlar: bir/ko‘p javobli, to‘g‘ri-noto‘g‘ri, qisqa javob; vaqt va urinish chegarasi; server baholaydi; takroriy topshirish va baholashdan himoya | `exams`, `exam_questions`, `exam_attempts`, `exam_answers` |
| Kutubxona: katalog, fan bo‘yicha, qidiruv, filtr, guruhga cheklangan fayllar | `library_items` |
| Sertifikat yaratish: raqam + QR → `/verify/<tasodifiy token>` (QR ichida shaxsiy ma’lumot yo‘q) | `certificates` ga ustunlar yoki `issued_certificates` |
| Onlayn darslar: dars, vaqt, havola, status, kirish huquqi; video provayder interfeysi (sozlanmagan bo‘lsa — ishlayapti deb ko‘rsatilmaydi) | `online_lessons` |

### 6-bosqich — To‘lov va Premium · **bajarildi** (2026-11-12: karta + chek → ADMIN tasdig‘i, tarif muddati/imkoniyatlari)
Tarif muddati, imkoniyatlari va tarix saqlash muddatini panelda o‘zgartirish (KI-12); obuna statuslari
(PENDING/ACTIVE/EXPIRED/CANCELLED/REJECTED); Q1 tasdiqlansa — `payment_requests` + `payment_receipts` (statuslar PENDING,
UNDER_REVIEW, APPROVED, REJECTED, CANCELLED; chek fayli maxfiy, tur/hajm tekshiruvi, tasodifiy nom; tasdiqlash qatorni
qulflab, idempotent; obuna shu tranzaksiyada; har qaror auditda). Payme/Click — hozirgidek.

### 7-bosqich — Telegram · **bajarildi** (2026-11-12, lokal Telegram o‘rinbosari bilan sinalgan; webhook hujjati — mavjud bo‘lim)
Platforma egasining boti (`TELEGRAM_ADMIN_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`): maktab arizalari, tasdiqlash/rad etish
(qo‘shimcha tasdiq bilan), statistika, to‘lov arizalari, xavfsizlik ogohlantirishlari, server holati; har buyruqda
SUPER_ADMIN server tomonda tekshiriladi, audit. Foydalanuvchi botida Premium va to‘lov holati bo‘limi. Replit/Autoscale
uchun webhook rejimi hujjati.

### 8-bosqich — Ziyo AI
Xarajat/token limitlari (provayder va maktab bo‘yicha), ADMIN uchun faqat ruxsat etilgan, umumlashtirilgan ma’lumot
tahlili, fan dasturi mavzulariga bog‘langan o‘quvchi tutori. Mavjud zanjir, zaxira va monitoring saqlanadi.

### 9-bosqich — Mobil, PWA, til · **qisman** (2026-11-12: til tanlash + uz-Latn; ilovaga testlar, darslar, kutubxona, to‘lov; tarjimalar, push, EAS — yo‘q)
Markazlashgan i18n (yengil lug‘at + `t()`; yangi og‘ir kutubxonasiz), til tanlash — tayyor bo‘lmagan til «Tez orada
qo‘shiladi»; mobil ilovada saytdagi bo‘limlar (KI-16), push-bildirishnomalar; PWA’da oflaynga xavfsiz sahifalar.
Android APK/AAB va iOS (EAS Build) — alohida hujjat bilan.

### 10-bosqich — Yakuniy QA
CI (GitHub Actions — push huquqi kerak), bog‘liqliklarni nishonli yangilash (KI-02, KI-03), Docker image yig‘ish,
haqiqiy servislar bilan sinov (Telegram, AI, Payme/Click test kassalari, SMS) foydalanuvchi kompyuterida, yakuniy hisobot.
