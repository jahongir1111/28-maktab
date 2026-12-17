# PROJECT_STATUS — holat (oxirgi yangilanish: 2026-12-17)

## Saytdagi versiya
- **v30** — 2026-12-16 14:22 joylangan (Telegram darajasidagi chat, AI sahifasi dizayni). Baza: 51 migratsiya
  (0000–0050). Zaxira: `m28-before30-20261216-142148`.
- **Hozir saytga hech narsa joylanmaydi** — egasi (2026-12-16 14:31): «barcha ishlarni yakunla, testla, ZIP tayyorla va
  mening ruxsatimni kut».

## Lokal, saytga chiqmagan (31-bosqich, chat ADVANCED) — TESTED
- Maxfiy papka: lupani 3 s bosib turish (tugmasiz), o‘zi qo‘ygan raqamli kod (4–8 raqam, scrypt; har safar so‘raladi), faqat shu qurilmada ochiladi, avto-qulf
  (1/5/15/30 daq.), 3 xato → SUPER_ADMIN va hisob egasiga ogohlantirish, har 5 xato → 15 daq. / 1 / 6 / 24 soat qulf, tiklash (Telegram kodi
  yoki hisob paroli); kattalar va o‘quvchilar (o‘quvchida — faqat o‘quvchilar o‘zaro suhbati, D-38).
- Yosh guruhlari 2–7 / 8–11; 1-sinfda tengdosh chati va sinf chati yo‘q; sinf chatlari 2–11.
- Sinflararo guruh: o‘quvchi so‘raydi → direktor «Chat nazorati → Guruh so‘rovlari»da ruxsat beradi.
- Telegram kabi qidiruv (chatlar/odamlar/xabarlar), maxfiylik sozlamalari («oxirgi marta»), iPhone uchun MP4 ovoz.
- Migratsiyalar 0051_chat_privacy, 0052_chat_folder_session. Testlar: unit RLS (core 180, server 336, bot 68, web 9,
  ilova 1) va forced (335 + 1) — 0 xato; build, lint, typecheck — PASS; `e2e:chat` 96/0; `e2e:ai` 23/23, smoke 108, modules 232/0, mobile 223/0, live 99/0.

## Lokal, saytga chiqmagan (31b + E: chat ULTIMATE bo‘shliqlari, emoji) — TESTED
- «Yangi maxfiy chat» (kattalar — kattalar bilan, o‘quvchi — o‘quvchilar bilan), chiqqanda papka qulfi, «Yangi chat» menyusi, login/guruh qidiruvi.
- Guruh rasmi, ruxsatlari, taklif havolalari; aralash yosh — direktor ruxsati bilan.
- Rozilik bilan xavfsizlik surati, SUPER_ADMIN «Xavfsizlik markazi»; emoji — Apple’da native, boshqalarida Fluent 3D.
- Migratsiya 0053. Testlar: unit RLS/forced 0 xato; `e2e:chat` 128/0; `e2e:ai` 23/23; stack smoke 108, modules 232/0, mobile 223/0, live 99/0 (TEST_REPORT 49).

## Bo‘limlar bo‘yicha (batafsil — FEATURE_STATUS.md)
| Bo‘lim | Holat |
|---|---|
| Ta’lim (baholar, davomat, jadval, uy vazifasi, testlar, kutubxona, online darslar) | ishlaydi (v30); rollar auditi — 37-bosqich |
| Chat (shaxsiy, guruh, sinf, media, reaksiya, javob, tahrir, maxfiy papka, moderatsiya) | v30 saytda; 31, 31b lokal |
| Stories, GIF qidiruvi, maktablararo direktor guruhlari | yo‘q (NEXT_TASKS) |
| Mobil ilova chati | eski 3 ekran; yangi chat — 32-bosqich |
| Push bildirishnomalar | yo‘q (Firebase kerak) |
| Premium, to‘lovlar, AI provayderlari | faqat SUPER_ADMIN’da (v29); karta to‘lovi o‘chiq (egasi yoqadi) |
| Ziyo AI | ishlaydi (kalitlar egasida); ovozli o‘qish — kalit kerak (KI-87) |
| Telegram botlar | ishlaydi; audit — 39-bosqich |
| SUPER_ADMIN: Support Center, Xavfsizlik, Chat moderatsiyasi | bor; maxfiy papka Xavfsizlik markazi — lokal (31b) |

## Egasidan kerak bo‘ladiganlar
- GIPHY API kaliti (GIF qidiruvi), Firebase `google-services.json` (Android push), Apple Developer (iOS push — ixtiyoriy).
- KI-85 (sayt nomi qarori), karta to‘lovini yoqish (`Karta to‘lovlari` → «O‘zgartirish»).
- Saytga joylash uchun aniq ruxsat.
