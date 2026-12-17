# NEXT_TASKS — keyingi ishlar (tartib bilan; egasining barcha topshiriqlari shu yerga birlashtirilgan)

Manbalar: «BARCHA QOLGAN ISHLARNI YAKUNLASH» (14 bo‘lim), «CHAT SYSTEM — ADVANCED UPDATE» (15 band),
«ULTIMATE CHAT SYSTEM UPDATE» (12 bo‘lim), «APPLE iOS EMOJI DESIGN» — 2026-12-16. Saytga joylash — faqat egasining
ruxsati bilan (oxirida). Har bosqich: kod → tegishli testlar → commit/push → ZIP egasiga.
Belgilar: [ ] qilinmagan · [~] qisman · [x] bajarilgan (lokal).

## 31 — chat ADVANCED (sayt, API) — [x] (2026-12-16; saytga chiqmagan)
- [x] maxfiy papka (lupa 3 s, parol, sessiya, avto-qulf, 3/5 xato, tiklash, faqat kattalar)
- [x] yosh guruhlari 2–7/8–11, sinf chatlari 2–11, sinflararo guruh — direktor ruxsati, Telegram kabi qidiruv,
      maxfiylik sozlamalari, iPhone uchun MP4 ovoz

## 31b — ULTIMATE bo‘shliqlari (sayt, API, baza) — [x] (2026-12-17; saytga chiqmagan)
- [x] Maxfiy papka ichida «Yangi maxfiy chat» (suhbat ochilib darhol papkaga tushadi; papka yopiq bo‘lsa — parol)
- [x] Sahifadan chiqilganda papka qulflanadi (web: `pagehide` — service worker orqali, boshqa bo‘limga o‘tish, 60 s fon);
      ilova (AppState) — 32
- [x] Qidiruv: o‘quvchi ID (login) bo‘yicha, guruhlar bo‘yicha, ochiq papkada «Maxfiy» natijalar alohida
- [x] «Yangi chat» menyusi: shaxsiy, maxfiy, guruh, sinf guruhi (o‘z sinf chatiga o‘tish), o‘qituvchi bilan, ota-ona bilan
- [x] Yosh guruhlari aralash guruhi — faqat direktor ruxsati bilan (so‘rov oqimi; shaxsiy chat aralash yosh — yo‘q)
- [x] Guruh rasmi; taklif havolasi (token, muddat, bekor qilish; qo‘shilishda barcha chat qoidalari); guruh ruxsatlari
      (faqat adminlar yozadi / a’zo qo‘sha oladimi)
- [x] Kamera xavfsizlik surati (D-15): rozilik oynasi, ko‘rinadigan 3-2-1, yuklash, 30 kun, audit (web; ilovada — 32)
- [x] SUPER_ADMIN «Xavfsizlik markazi»: maxfiy papka hodisalari, noto‘g‘ri urinishlar, suratlar (rozilik bilan),
      foydalanuvchi/akkaunt ID, qurilma (user agent), vaqt, ko‘rib chiqildi belgisi, audit jurnali
- [x] O‘quvchilar faqat tasdiqlangan (faol) akkauntlar bilan — qoida tekshiruvi va test

## 31c — egasi (2026-12-17 13:03): «maxfiy chat hamma profillarda; har safar kirganda Telegram kodi emas — o‘zi qo‘ygan raqamli kod» — [x]
- [x] Kod faqat raqamlar (4–8), oson kodlar (1234, 9876, 0000, 2580…) qabul qilinmaydi, raqam klaviaturasi; Telegram — faqat
      kodni unutganda. Har 5 xato → papka 15 daq., keyin 1 / 6 / 24 soat yopiladi (D-37)
- [x] Barcha profillar: direktor/ADMIN, o‘qituvchi, ota-ona (SUPER_ADMIN’da maktab chati yo‘q) va o‘quvchi (13:37–13:38):
      o‘quvchi papkasida faqat o‘quvchilar o‘zaro suhbati; kim kim bilan — faqat SUPER_ADMIN’ga (matn emas); kamera yo‘q (D-38)
- [ ] Saytda ko‘rinishi uchun — joylash (egasining ruxsati bilan)

## E — emoji (D-20) — [~] web chat bajarildi (2026-12-17)
- [x] `@lobehub/fluent-emoji-3d` → `web/public/emoji/*.webp` (3372 ta, 64 px, 6,2 MB), litsenziya matni; Apple qurilmasida native
- [x] `<Emoji>`/matn renderer: chat xabari (1–3 emoji — katta), reaksiyalar, emoji paneli, ro‘yxat va qidiruv
- [ ] Stories (33), bildirishnomalar va profillar (40)
- [ ] mobil: Android’da rasm bilan, iOS’da native (32)

## 32 — mobil ilova (Android/iOS)
- [ ] yangi chat: ro‘yxat (papkalar), suhbat (media, javob, reaksiya, tahrir, o‘chirish, qadash, uzatish), qidiruv, guruh,
      sinf chati, profil va maxfiylik, maxfiy papka (lupa 3 s, parol), kamera ruxsati, ovozli xabar; APK; `e2e:mobile`
- [ ] 31b/E ning ilova qismi: chiqqanda papka qulfi (AppState), «Yangi chat» menyusi, guruh rasmi/ruxsatlari/taklif
      havolasi, xavfsizlik surati (faqat rozilik bilan), emoji (Android — Fluent rasm, iOS — native)

## 33 — Stories + GIF
- [ ] Stories: rasm/video/matn, 24 soat, ko‘rishlar soni va ko‘rganlar ro‘yxati (faqat muallifga), avto-arxiv; kim ko‘radi
      = kim yozishi mumkin (D-10); sayt + ilova + API + testlar
- [ ] GIF qidiruvi: server orqali GIPHY (kalit egasidan), tanlangan GIF serverga saqlanadi (mazmun tekshiruvi)

## 34 — tuman/viloyat direktorlari maktablararo guruhlari (platforma darajasidagi suhbat modeli)
## 35 — push bildirishnomalar (expo-notifications + Expo push; Firebase fayli egasidan)
## 36 — ma’lumotlarni saqlash: SUPER_ADMIN uchun oxirgi 3 oy, eski ma’lumot arxivi, o‘chirish faqat egasi tasdig‘i bilan;
##      zaxira/tiklash sinovi
## 37 — rollar auditi (SUPER_ADMIN, ADMIN, TEACHER, STUDENT, PARENT panellari; har biri faqat o‘z ma’lumoti)
## 38 — Ziyo AI auditi (OpenAI, Anthropic, Gemini, Groq; almashtirish, kalitlar, tarix, ovozli o‘qish, admin ovoz sozlamalari)
## 39 — Telegram botlar auditi (bog‘lash, tasdiqlash, menyular, bildirishnomalar, premium, cheklar, media, sinxron)
## 40 — dizayn (Liquid Glass, 3D, animatsiya, moslashuv, Loading/Empty/Error holatlari, yagona dizayn tizimi)
## 41 — yakuniy: barcha testlar (unit, RLS, API, security, e2e, mobile, build), GitHub, to‘liq ZIP, update ZIP + deploy
##      skripti, CHANGELOG/PROGRESS, hisobot → **egasining ruxsatini kutish**
