# GLOBAL MAKTAB — bosqichma-bosqich amalga oshirish rejasi

Sana: 2026-yil 15-dekabr. Asos: master prompt §27 (Phase 0–9) va `AUDIT.md` (2026-12-15) natijalari. Oldingi reja
(2026-11-11, 10 bosqich) — git tarixida; uning 1–7-bosqichlari asosan bajarilgan.

Bu — **reja**. Master prompt §28 ga ko‘ra: **egasi tasdiqlamaguncha katta kod o‘zgarishlari boshlanmaydi.** Har bosqich
tartibi: ta’sirni tushunish → zaxira → migratsiya (faqat qo‘shuvchi) → core servis (ruxsat bilan) → API → sayt → bot →
ilova → testlar (unit, API, tenant, E2E) → hujjatlar → hisobot → joylash (qaytarish yo‘li bilan). Holatlar: NOT STARTED /
IN PROGRESS / IMPLEMENTED / TESTED / VERIFIED / BLOCKED. Murakkablik: S ≤ 1 kun, M 2–4 kun, L 1–2 hafta, XL 2+ hafta
(taxminiy, testlari bilan).

## Egasining qarorlari (kod yozishdan oldin)

| # | Savol | Nega muhim | Tavsiya |
|---|---|---|---|
| D1 | Hostingni uzaytirish (01.01.2027 da tugaydi) | uzaytirilmasa hammasi to‘xtaydi | egasi Eskiz’da to‘laydi (Claude to‘lov qilmaydi) |
| D2 | Brend: aniq yozilishi («GLOBAL MAKTAB»), logotip, ilova belgisi; domen qoladimi | 1-bosqich shunga bog‘liq | domen `28-globalmaktab.uz` qoladi; paket nomi `uz.maktab28.app` o‘zgarmaydi |
| D3 | O‘qituvchi biriktirilmagan sinfda nimani ko‘radi | voyaga yetmaganlar ma’lumoti | ro‘yxat, jadval, umumiy statistika; profil va alohida baho — faqat direktor bergan ruxsat bilan |
| D4 | O‘quvchilar chati (o‘quvchi ↔ o‘quvchi, o‘quvchi ↔ o‘qituvchi) | bolalar xavfsizligi | avval faqat sinf guruhlari (o‘qituvchi moderator) + shikoyat/bloklash; shaxsiy o‘quvchi ↔ o‘quvchi — keyinroq, alohida qaror |
| D5 | Joylashuv tarixi saqlanadimi va qancha muddat | maxfiylik | 7 kun, har bir ko‘rish auditda |
| D6 | SOS kimga boradi | yetkazish zanjiri | ota-onalar + sinf rahbari + maktab ma’muriyati; 102 — faqat telefonning qo‘ng‘iroq oynasi |
| D7 | Server TTS provayderi va to‘lovi | prompt §9 «o‘zbekcha ovoz topilmadi» xabarini taqiqlaydi | Microsoft Azure Speech (uz-UZ Madina, Sardor); kalitni egasi oladi |
| D8 | iOS: Apple Developer Program, Expo akkaunti | native iOS yig‘ma | egasi ro‘yxatdan o‘tadi; shu paytgacha iPhone — sayt |
| D9 | Push: Firebase loyihasi (FCM), Expo | telefon yopiq turganda xabar | egasi yaratadi; kalitlar GitHub/hosting secret’larida |
| D10 | Android imzo kaliti (KI-54) | soxta yangilanish xavfi | egasi o‘z kompyuterida yaratadi, 4 secret’ni GitHub’ga qo‘yadi |
| D11 | Direktor o‘z maktabi murojaatlarini ko‘radimi (prompt §12) | hozir maxfiylik uchun yo‘q (KI-79) | faqat «maktab nomidan» yozilganlari |

## PHASE 0 — To‘liq audit · **TESTED** (2026-12-15)

`AUDIT.md`, `ARCHITECTURE.md`, shu reja, `KNOWN_ISSUES.md`, `PROGRESS.md`. Shu bilan birga egasining aniq talabi bilan
ikki ish bajarildi: GPS aniqligi (M14) va arizadagi barcha davlatlar (M22) — v28 bilan saytga chiqadi.

## PHASE 1 — Core foundation

| Vazifa | Modul | Qabul mezoni | Murakkablik |
|---|---|---|---|
| v27 + v28 ni saytga joylash, yangi APK | M12, M14, M22 | sayt tekshiruvi (kirish, ariza, xarita), Doctor’da yangi xato yo‘q | S |
| «GLOBAL MAKTAB» / «GLOBAL MAKTAB AI» brendi | M1 | foydalanuvchiga ko‘rinadigan joyda eski nom yo‘q (test), tarjima kalitlari ko‘chirilgan | M |
| SUPER_ADMIN uchun majburiy MFA, «Mening sessiyalarim» + bekor qilish | M2, M16 | 2FA’siz egasi faqat 2FA sozlash sahifasini ochadi; bekor qilingan sessiya 401 | M |
| Markaziy vakolat qatlami (`can`) | M2 | mavjud testlar o‘zgarmay o‘tadi + vakolat matritsasi | M |
| Indeksiz 150 FK uchun indekslar (partiyalab) | M21 | migratsiya zaxiradan keyin, `EXPLAIN` bilan tekshiruv | S |
| `react-router` 8.5.1 | — | build + E2E | S |
| Mobil fayl yuklash (`lib/upload.ts` ni ulash) | M6 | uy vazifasi, sertifikat, chek ilovadan | M |

Bog‘liqlik: D1, D2, D10.

## PHASE 2 — Web platforma

| Vazifa | Modul | Qabul mezoni | Murakkablik |
|---|---|---|---|
| O‘qituvchining «Sinflar» sahifasi va sinf sahifasi, direktor beradigan vakolat | M3 | vakolat matritsasi testi; telefon/planshet/kompyuter E2E | L |
| Rol kabinetlaridagi bo‘shliqlar (ota-ona menyusi va h.k.) | M4 | E2E | M |
| Dizayn tizimi (Liquid Glass), `AppShell` bo‘lagini rol bo‘yicha bo‘lish | M5 | bo‘lak < 300 KB; skrinshot E2E | L |

Bog‘liqlik: D3, Phase 1 (vakolat qatlami).

## PHASE 3 — Mobil ilovalar

| Vazifa | Modul | Qabul mezoni | Murakkablik |
|---|---|---|---|
| Push: Android (FCM), Web Push; keyin iOS (APNs) | M19 | o‘rinbosar bilan test; haqiqiy telefonda qo‘lda | L |
| Biometrik kirish, deep link’lar, Android Glass UI | M6 | haqiqiy telefonda qo‘lda | M |
| iOS: EAS Build, TestFlight, iOS Glass UI | M7 | TestFlight’da o‘rnatildi | L (BLOCKED: D8) |
| Expo SDK 58 (KI-42, advisory’lar) | M6 | to‘liq regressiya, APK sinovi | M |

Bog‘liqlik: D8, D9, D10.

## PHASE 4 — GLOBAL MAKTAB AI

| Vazifa | Modul | Qabul mezoni | Murakkablik |
|---|---|---|---|
| Chatga rasm, PDF, DOCX, XLSX, TXT; video — model qo‘llasa | M8 | tur/hajm/xato testlari; qo‘llanmaydigan — ochiq aytiladi | L |
| Formulalar (KaTeX), «davom ettirish» | M8 | E2E | S |
| Server TTS + zaxira, ilovada ovozli o‘qish | M9 | o‘rinbosar provayder testi; Android/iOS/Windows’da qo‘lda | M + M |
| Doctor: qo‘shimcha tekshiruvlar (to‘lov, fayllar, ilova, bildirishnomalar) | M18 | test | M |

Bog‘liqlik: D7, AI kalitlari (egasi).

## PHASE 5 — Joylashuv va qurilmalar

| Vazifa | Modul | Qabul mezoni | Murakkablik |
|---|---|---|---|
| Haqiqiy telefonda GPS tekshiruvi (KI-80 dagi 8 stsenariy) | M14 | **VERIFIED** — dalil (skrinshot, koordinatalar) | S (egasi bilan) |
| Joylashuv tarixi (muddat, sana filtri, xarita), har ko‘rish auditi | M14 | test: muddatdan eski o‘chadi, begona 404 | M |
| Maktab hududi: kirish xabari, «Siz maktabdasiz» | M13 | test (barqarorlik qoidalari) | M |
| SOS | M15 | test + **haqiqiy Android va iOS** | L |
| Device Control Center, Security Center (MFA bilan) | M16 | ruxsat va audit testlari | M–L |

Bog‘liqlik: D5, D6, Phase 3 (push).

## PHASE 6 — Global aloqa

| Vazifa | Modul | Qabul mezoni | Murakkablik |
|---|---|---|---|
| Messenger: guruhlar, fayllar, reply/forward/edit, reaksiya, qidiruv, pin, idempotency, bloklash | M11 | ruxsat matritsasi, idempotency, moderatsiya testlari, E2E | XL |
| O‘quvchilar chati (D4 ga ko‘ra) | M11 | moderatsiya, shikoyat, bloklash | M |
| Support: bir nechta fayl, video, ilovada ekran | M12 | test | M |
| Til arizalari | M10 | holatlar, faqat egasi tasdiqlaydi | M |

Bog‘liqlik: D4, D11, Phase 3 (push).

## PHASE 7 — SUPER_ADMIN

| Vazifa | Modul | Qabul mezoni | Murakkablik |
|---|---|---|---|
| Global Analytics (kunlik/haftalik/oylik), modul ishlatilishi | M17 | bo‘sh bazada 0, soxta raqam yo‘q | L |
| School Ranking (faqat foydalanish ko‘rsatkichlari) | M17 | formula ochiq yozilgan | M |
| Reports, Global Notifications, Audit Logs sahifasi, 3 oylik ko‘rinish + arxiv | M17 | arxivni o‘chirish — alohida tasdiq va audit | L |

## PHASE 8 — Integratsiya va testlar

Unit, integratsiya, E2E, mobil, API, tenant isolation, xavfsizlik, yuklama, joylashuv, SOS, TTS, chat, fayl yuklash
testlari — har bosqich o‘z testlarini qo‘shadi; bu bosqichda — umumiy regressiya, yuklama (`e2e:load`), xavfsizlik
(`e2e:security`, penetratsion sinov takrori), haqiqiy qurilmalar ro‘yxati bo‘yicha qo‘lda sinov.

## PHASE 9 — Production release

Hosting (D1) yoki VPS; migratsiyalar (zaxira + tiklash sinovi); monitoring; domen va SSL; Android (imzo kaliti — D10) va
iOS (D8) yig‘malari; Google Play / App Store tayyorgarligi (`docs/GOOGLE_PLAY.md`); har relizda qaytarish yo‘li
(oldingi ZIP + baza zaxirasi).

## Ustuvorlik (qisqa)

1. **Hostingni uzaytirish** (D1) — 01.01.2027 gacha.
2. v27 + v28 ni joylash, yangi APK, GPS’ni haqiqiy telefonda tekshirish.
3. Phase 1: brend, MFA, sessiyalar, vakolat qatlami, ilovadan fayl yuklash, indekslar.
4. Phase 2: o‘qituvchining sinflari.
5. Phase 3 (push) → Phase 5 (SOS, tarix) → Phase 6 (messenger) — push ularning asosi.
6. Phase 4 (AI fayllar, TTS) — D7 ga bog‘liq, parallel ketishi mumkin.
7. Phase 7 → 8 → 9.
