# 5-BOSQICH — arxitektura auditi va tayyorlik hisoboti

Sana: 2026-yil 4-noyabr. Bu hisobot 5-bosqichni **boshlashdan oldingi** audit: hozir nima bor, nima yo‘q va qaysi
tartibda qilinadi. 5-bosqich modullari hali yozilmagan — topshiriqdagi «shoshilmang, avval arxitekturani tekshiring»
talabiga ko‘ra.

Holat belgilari:

| Belgi | Ma’nosi |
|---|---|
| **VERIFIED** | avtomatik test **va** brauzer/E2E sinovi bilan tasdiqlangan (natijalar `TEST_REPORT.md` da) |
| **TESTED** | unit/API testi bor va o‘tadi, brauzerda alohida sinalmagan |
| **IMPLEMENTED** | kod bor va ishlaydi, lekin alohida avtomatik testi yo‘q |
| **PARTIAL** | bir qismi bor (nima yetishmasligi yozilgan) |
| **NOT IMPLEMENTED** | yo‘q |

---

## 1. Arxitektura — hozirgi holat (tekshirildi)

- **Bitta backend, bitta baza.** `packages/core` — Drizzle sxemasi (≈45 jadval, 17 migratsiya), barcha biznes-mantiq
  (services), AI va import. `server/` (Fastify) sayt va mobil ilovaga API beradi, `bot/` (grammY) shu core’ni
  to‘g‘ridan-to‘g‘ri ishlatadi. Bitta PostgreSQL. Frontendda soxta ma’lumot yo‘q — hamma sahifa API’dan o‘qiydi.
- **Ruxsatlar serverda.** `requireRole` (rol) + `services/access.ts` (obyekt darajasi: `assertCanViewStudent`,
  `assertAssignmentAccess`). O‘qituvchi — faqat o‘z biriktiruvi/guruhi, ota-ona — faqat bog‘langan farzandi, o‘quvchi —
  o‘zi. Bot ham xuddi shu servislarni chaqiradi (soxta tugma ma’lumoti rad etiladi — testlangan).
- **Vaqtinchalik parol serverda majburlanadi:** `mustChangePassword` bo‘lsa faqat `me`, `logout`, `change-password`
  ochiq (`server/src/auth/session.ts`).
- **Jonli yangilanish:** SSE (`/api/events`) sayt va ilova uchun; PostgreSQL LISTEN/NOTIFY bot uchun.
- **Audit:** `audit_logs` — import, baholar, hisoblar, eksport, guruhlar va boshqa muhim amallar (qiymatlarsiz).
- **5-bosqich uchun xulosa:** yangi modullar shu qatlamlarga qo‘shiladi — yangi jadval (migratsiya) → core servis
  (ruxsat tekshiruvi bilan) → server route → sayt sahifasi → bot menyusi → mobil ekran → testlar. Qayta yozish kerak
  emas; asosiy xavf — xabar almashish va onlayn testlarda maxfiylik/ruxsatlar (pastda).

---

## 2. Rollar bo‘yicha holat

### O‘quvchi

| Talab | Holat | Izoh / dalil |
|---|---|---|
| Shaxsiy kabinet | VERIFIED | `/api/me/overview`, sayt «Bosh sahifa»; `e2e:web`, smoke |
| Dars jadvali (o‘z guruhi bilan) | VERIFIED | faqat butun sinf va o‘z guruhi darslari; `e2e:groups`, API testlari |
| Guruhlar va fanlar | PARTIAL | guruh dars va vazifalarda ko‘rinadi; alohida «Fanlarim va guruhlarim» sahifasi yo‘q |
| Baholar | VERIFIED | fanlar bo‘yicha o‘rtacha bilan; `e2e:web` |
| Davomat | VERIFIED | `e2e:web`, smoke |
| Uy vazifalari (javob yuklash) | VERIFIED | rasm/PDF, tekshiruv natijasi; `e2e:web`, bot E2E |
| Testlar va imtihonlar | PARTIAL | o‘qituvchi bergan test uy vazifasi sifatida keladi (javob kaliti ko‘rsatilmaydi), javob vazifa kabi yuboriladi; **onlayn topshirish, vaqt va avtomatik baholash yo‘q** |
| Materiallar (mavzular, PDF) | VERIFIED | `e2e:web`, bot E2E |
| Ziyo AI | VERIFIED | `e2e:ai` (3 provayder o‘rinbosari bilan) |
| Bildirishnomalar | VERIFIED | sayt, SSE, bot |
| Shaxsiy o‘zlashtirish statistikasi | PARTIAL | fanlar bo‘yicha o‘rtacha va davomat foizi bor; vaqt bo‘yicha dinamika (grafik) yo‘q |

### O‘qituvchi

| Talab | Holat | Izoh / dalil |
|---|---|---|
| Biriktirilgan sinf/guruhlar | VERIFIED | `/api/teacher/assignments`; `e2e:groups` |
| Dars jadvali | VERIFIED | `e2e:web` |
| Davomat | VERIFIED | `e2e:web`, bot E2E |
| Baholash | VERIFIED | `e2e:web`, bot E2E |
| Uy vazifasi berish va tekshirish | VERIFIED | `e2e:web`, bot E2E |
| Test yaratish | PARTIAL | «Ziyo» o‘z sinfi va fani uchun test (variantli) qoralamasini tuzadi, o‘qituvchi tahrirlab vazifa qilib beradi — `e2e:ai`; onlayn test (savollar bazasi, avtomatik ball) yo‘q |
| Fan bo‘yicha hisobot | VERIFIED | `/api/reports/assignment/:id` (PDF ham) |
| Ziyo yordamchisi | VERIFIED | umumiy suhbat + test/topshiriq qoralamasi (o‘quvchi ismlari AI’ga yuborilmaydi) — `e2e:ai`, `ai-roles.test.ts` |

### Ota-ona

| Talab | Holat | Izoh / dalil |
|---|---|---|
| Faqat o‘z farzandi | VERIFIED | bog‘lanish kod/import orqali, faqat ism bo‘yicha emas; API testlari, smoke |
| Baholar, davomat, vazifalar, jadval | VERIFIED | `/api/students/:id/overview`; `e2e:web` |
| Farzandining loginini ko‘rish (parolsiz) | TESTED | `credentials.test.ts` |
| O‘qituvchi bilan aloqa | **NOT IMPLEMENTED** | e’lonlar bir tomonlama; xabar almashish yo‘q |
| O‘zlashtirish hisoboti | VERIFIED | `/api/reports/student/:id` (PDF); «Ziyo» faqat shu farzandning natijalarini tushuntiradi — `e2e:ai` |
| Bildirishnomalar | VERIFIED | — |

### Ma’muriyat / direktor

| Talab | Holat | Izoh / dalil |
|---|---|---|
| O‘quvchi va o‘qituvchilar | VERIFIED | yaratish (avtomatik login), tahrirlash, faolsizlantirish, ishlatilmagan hisobni o‘chirish; `e2e:phase4` |
| Sinf va guruhlar | VERIFIED | `e2e:groups` |
| Fanlar va jadval | VERIFIED | `e2e:web`, `e2e:groups` |
| Import / eksport | VERIFIED | XLSX/CSV/PDF/rasm import, orqaga qaytarish; o‘quvchilar ro‘yxati PDF; `e2e:import`, `e2e:phase4` |
| Davomat statistikasi | PARTIAL | maktab hisobotida sinflar bo‘yicha davomat foizi (davr bilan); kunlar bo‘yicha dinamika, eng ko‘p qoldirganlar ro‘yxati yo‘q |
| O‘zlashtirish natijalari | PARTIAL | sinf/maktab hisobotlari (o‘rtacha baho); taqqoslash grafigi yo‘q |
| Hisobotlar | VERIFIED | o‘quvchi, fan, sinf, maktab (PDF) |
| Ruxsatlar va xavfsizlik | PARTIAL | rollar qat’iy (admin/o‘qituvchi/o‘quvchi/ota-ona); administratorlarga tanlangan huquqlar va 2 bosqichli kirish yo‘q |
| Audit jurnali | VERIFIED | `e2e:web` |

### Hamma rollar uchun

| Talab | Holat |
|---|---|
| Bitta backend va PostgreSQL | VERIFIED |
| Ruxsat backendda | VERIFIED (API testlari: 403/404 holatlari) |
| Xato / yuklanish / muvaffaqiyat holatlari | VERIFIED sahifalarda `Async` komponenti va toast orqali (brauzer E2E) |
| Telefon, planshet, kompyuter | VERIFIED 320–1920 px (brauzer E2E’da sahifa kengligi tekshiriladi) |
| O‘zbek lotin tili asosiy | VERIFIED |
| Mobil ilovada yangi bo‘limlar (javob yuklash, sertifikatlar, mavzular) | **NOT IMPLEMENTED** (saytda va botda bor) |
| Parolni o‘zi tiklash (SMS/Telegram) | **NOT IMPLEMENTED** (hozir — administrator orqali) |

---

## 3. 5-bosqich rejasi — modullar bosqichma-bosqich

Har bir modul alohida tugatiladi: migratsiya (faqat qo‘shuvchi, ma’lumot o‘chirmaydi) → core servis (ruxsat bilan) →
API → sayt → bot → mobil → testlar (unit, API, brauzer E2E, rollar bo‘yicha) → hujjat → hisobot. Keyingi modulga faqat
oldingisi testdan o‘tgach o‘tiladi.

| № | Modul | Nima qilinadi | Asosiy xavf va himoya |
|---|---|---|---|
| 5.1 | **O‘zlashtirish statistikasi** (o‘quvchi, ota-ona) | Fan bo‘yicha baho dinamikasi (oylar), davomat kalendari, sinf o‘rtachasi bilan taqqoslash (faqat umumiy son, boshqa o‘quvchi ismisiz) | faqat mavjud baho/davomatdan hisoblanadi; boshqa o‘quvchining ma’lumoti chiqmasligi testlanadi |
| 5.2 | **Ma’muriyat statistikasi** | Davomat: kun/hafta/sinf kesimida, eng ko‘p qoldirganlar; natijalar: sinflar va fanlar taqqoslash; PDF/XLSX eksport | og‘ir so‘rovlar — indekslar va davr cheklovi; yuklama sinovi |
| 5.3 | **Onlayn testlar va imtihonlar** | O‘qituvchi test yaratadi (qo‘lda yoki «Ziyo» qoralamasidan: savollar, variantlar, ball, vaqt), sinf/guruhga beradi; o‘quvchi topshiradi; server baholaydi; natija jurnalga (o‘qituvchi tasdig‘i bilan) | to‘g‘ri javoblar o‘quvchiga yuborilmaydi; vaqt server soatida; bitta urinish qoidasi; ball faqat serverda hisoblanadi |
| 5.4 | **Ota-ona ↔ o‘qituvchi aloqasi** | Faqat farzandining o‘qituvchilari bilan suhbat; o‘qituvchi — faqat o‘z o‘quvchilarining ota-onalari bilan; fayl ilova; bildirishnoma | a’zolik serverda tekshiriladi (ruxsatsiz a’zo bo‘lmaydi); direktor/Super Admin suhbatlarga avtomatik kira olmaydi; shikoyat va bloklash |
| 5.5 | **Ma’muriyat huquqlari va xavfsizlik** | Direktor ↔ administrator huquqlari (bo‘limlar bo‘yicha), administratorlar uchun TOTP, xavfsizlik paneli | o‘zini qulflab qo‘ymaslik (direktor tiklash yo‘li), har bir huquq API’da tekshiriladi |
| 5.6 | **Mobil ilova tengligi** | Javob yuklash, sertifikatlar, mavzular/PDF, statistika va testlar mobil ilovada | Expo SDK 57, mavjud ekranlarni buzmasdan |
| 5.7 | **Parolni o‘zi tiklash** | Tasdiqlangan telefon (SMS) yoki ulangan Telegram orqali | faqat tasdiqlangan kanal; urinishlar cheklanadi; sessiyalar yopiladi |

**Tavsiya etilgan tartib:** 5.1 → 5.2 (mavjud ma’lumotdan, xavfi past) → 5.3 → 5.4 (yangi jadvallar, maxfiylik) →
5.5 → 5.6 → 5.7.

---

## 4. 5-bosqichga tayyorlik

- 4-bosqich yakunlandi — `FOURTH_PHASE_FINAL_REPORT.md` (shartlar va test natijalari o‘sha yerda).
- Asos tayyor: ruxsatlar markazlashgan (`access.ts`), audit, SSE, bot va mobil bir xil API’dan foydalanadi, migratsiyalar
  xavfsiz qo‘llanadi (`npm run dev` ichki PostgreSQL 18 da noldan va mavjud bazada sinalgan).
- Ochiq tashqi to‘siqlar (5-bosqichni to‘xtatmaydi, lekin haqiqiy sinov uchun kerak): haqiqiy AI kalitlari, Telegram
  tokeni, Eskiz/Payme/Click kassalari, haqiqiy Windows kompyuteri va telefon bu muhitda yo‘q.
- Keyingi aniq qadam: **5.1 — o‘quvchi va ota-ona uchun o‘zlashtirish statistikasi.**
