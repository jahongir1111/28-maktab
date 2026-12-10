# Android ilova: serverni o‘zi topadi va o‘zini yangilaydi

> Google Play’ga chiqarish — [`docs/GOOGLE_PLAY.md`](GOOGLE_PLAY.md) (Play versiyasi: o‘z-o‘zini yangilashsiz, yopiq ilovadan
> joylashuvsiz, tashqi to‘lov yo‘lisiz).

## 1. Server — to‘g‘ridan-to‘g‘ri (Wi-Fi’da avtomatik)

Maktabning o‘z serveri (domeni) hali yo‘q ekan, server — `npm run hammasi` (yoki `npm run telefon`) ishlab turgan
kompyuter. Ilova manzil yozdirmaydi:

- Kirish sahifasi ochilganda ilova telefonning Wi-Fi tarmog‘idagi qo‘shnilarini (192.168.x.1–254, 4000–4002 portlar)
  so‘raydi va **28-Global maktab serveri deb javob bergan birinchi kompyuterni** o‘zi saqlaydi («Server topildi:
  192.168.1.5:4000»). Faqat shu Wi-Fi’dagi xususiy manzillar; yuboriladigan yagona narsa — `/api/health` so‘rovi.
- Router kompyuterga yangi manzil bersa, ilova ochilganda eski manzil javob bermasa, yana o‘zi topadi.
- Topilmasa — sababi yoziladi (kompyuterda buyruq ishlab turibdimi, telefon o‘sha Wi-Fi’dami) va «Qayta qidirish».
  «Server» oynasida ham «Wi-Fi’dan avtomatik topish» va qo‘lda yozish bor.
- Windows birinchi marta so‘rasa — «Ruxsat berish» (Node.js, xususiy tarmoqlar), aks holda telefon kompyuterga ulana olmaydi.
- Keyin domenli server bo‘lsa: APK’ni `api_url` bilan yig‘ing (GitHub → Actions → «Ilova — yig‘ish» → Run workflow →
  «Sayt manzili» = `https://domeningiz`) — ilova to‘g‘ridan-to‘g‘ri o‘sha serverga ulanadi.
- **2026-12-09 dan**: «Sayt manzili» bo‘sh qolsa APK `https://28-globalmaktab.uz` bilan yig‘iladi (sayt ishlayapti);
  Wi-Fi’dagi kompyuter bilan sinash uchun `wifi` deb yozing. `claude/**` shoxobchasiga push ham APK yig‘adi va uni
  `ilova-apk` shoxobchasiga 45 MB bo‘laklarda qo‘yadi (GitHub sayti ochilmaydigan joydan olish uchun):
  `cat 28-maktab-*.apk.part* > ilova.apk`, keyin `sha256sum -c SHA256SUMS.txt`.

## 2. Ilova o‘zini yangilaydi

1. Yangi APK: GitHub → Actions → «Ilova — yig‘ish» → oxirgi muvaffaqiyatli ish → **Artifacts** →
   `28-maktab-android-…` (ZIP ichida APK).
2. Saytda (kompyuterda): **Ma’muriyat → Maktab va sozlamalar → «Mobil ilova (Android) yangilanishi»** → APK’ni tanlang →
   «Serverga qo‘yish». Server versiyani fayl ichidan o‘qiydi; faqat shu ilova (`uz.maktab28.app`) va faqat yangiroq
   versiya qabul qilinadi.
3. Har telefondagi ilova ochilganda (va har 3 soatda qayta ochilganda) serverdan so‘raydi; yangisi bo‘lsa —
   «Ilovaning yangi versiyasi» → **«Yangilash»**: yuklab olinadi, hajmi va MD5 summasi tekshiriladi, Android o‘rnatish
   oynasi ochiladi → «O‘rnatish». Birinchi marta telefon «Shu manbadan ruxsat berish»ni so‘raydi — yoqing.
   Ma’lumotlar (kirish, sozlamalar, saqlangan server) o‘chmaydi.

**Muhim:**
- Android hech bir ilovaga o‘zini **jimgina** o‘rnatishga ruxsat bermaydi — bitta «O‘rnatish» bosishi shart (bu telefon
  xavfsizligi). Google Play’dagi ilovalarni Play o‘zi yangilaydi (Play uchun yig‘ilgan AAB’da bu funksiya yo‘q).
- Yangi versiya **eski bilan bir xil imzo kaliti** bilan imzolangan bo‘lishi kerak, aks holda Android «Ilova o‘rnatilmadi»
  deydi. Hozir CI APK’ni sinov (debug) kaliti bilan imzolaydi — u har yig‘ishda bir xil, yangilanish ishlaydi; lekin bu
  kalit hammaga ma’lum. O‘z kalitingizni bir marta qo‘shing (`ANDROID_KEYSTORE_*` maxfiy kalitlari, `mobile/README.md`) —
  keyin ilovani bir marta o‘chirib, yangisini o‘rnatish kerak bo‘ladi; shundan keyin hammasi o‘z kalitingiz bilan yangilanadi.
- **Xavfsizlik (penetratsion sinov, 2026-11-26):** sinov kaliti Expo/React Native shablonlari bilan hammaga tarqatilgan
  (SHA-256 `FA:C6:17:45:…:3B:9C`). U bilan imzolangan ilovani istalgan kishi o‘z «yangilanishi» bilan almashtira oladi:
  Wi-Fi’da (http, shifrlanmagan) shu tarmoqdagi qurilma serverga o‘xshab javob bersa yoki ma’muriyat hisobi o‘g‘irlansa.
  Shuning uchun server sinov kaliti bilan imzolangan APK’ni qabul qiladi, lekin «Maktab va sozlamalar → Mobil ilova»da
  ma’muriyatga ogohlantirish ko‘rsatadi (ochiq javobda bu ko‘rinmaydi). O‘quvchilarga tarqatishdan oldin: o‘z kalitingiz
  (yuqoridagi `ANDROID_KEYSTORE_*`) va https manzilli server (`docs/ORACLE.md`). Wi-Fi rejimi — faqat sinov uchun.
- Bu funksiya 2026-11-25 dan keyingi APK’larda bor: telefondagi eski ilovani (№45 yoki eskiroq) **bir marta qo‘lda**
  yangisi bilan almashtiring — keyingi versiyalar o‘zi keladi.
- iPhone’da sayt Safari’dan ilova sifatida o‘rnatiladi (PWA) — u har ochilganda o‘zi yangi bo‘ladi.

## 3. iPhone (iOS) ilovasi

Kod tayyor (bitta Expo loyihasi; iOS uchun mahalliy tarmoq ruxsati va Wi-Fi’dagi kompyuterga http — `NSLocalNetworkUsageDescription`,
`NSAllowsLocalNetworking`). Yig‘ish GitHub’da 2026-11-25 sinab ko‘rildi: **yetishmaydi** — `EXPO_TOKEN` maxfiy kaliti va
`EAS_PROJECT_ID` o‘zgaruvchisi. Bularni faqat repozitoriy egasi qo‘sha oladi (hisob ochish va to‘lov — sizning ishingiz):

1. **Apple Developer Program** — https://developer.apple.com/programs/ (yiliga 99 USD; Apple ID bilan; tasdiqlash 1–2 kun).
   Usiz iPhone’ga ilova o‘rnatib bo‘lmaydi (App Store yoki TestFlight orqaligina).
2. **Expo hisobi** (bepul) — https://expo.dev → Account settings → **Access tokens** → token yarating →
   GitHub → repozitoriy → Settings → Secrets and variables → Actions → **New repository secret**: `EXPO_TOKEN`.
3. Kompyuterda bir marta (mobile papkasida): `npx eas-cli login`, `npx eas-cli init` → chiqqan **project ID** ni GitHub →
   Variables → `EAS_PROJECT_ID`.
4. Bir marta: `npx eas-cli credentials -p ios` (Apple hisobingiz bilan kiring — sertifikat va profilni EAS o‘zi yaratadi).
5. GitHub → Actions → «Ilova — yig‘ish» → Run workflow → **iOS** belgisi. Tayyor IPA’ni `npx eas-cli submit -p ios`
   bilan **TestFlight**’ga yuboring: foydalanuvchilar TestFlight ilovasi orqali havola bilan o‘rnatadi.

iPhone’da ilova o‘zini APK kabi yangilay olmaydi (Apple bunga ruxsat bermaydi) — yangilanishlar TestFlight/App Store
orqali o‘zi keladi. To‘lovsiz yo‘l: sayt iPhone’da Safari → «Ulashish» → «Bosh ekranga qo‘shish» (PWA); u har ochilganda
yangi.

**iPhone o‘rnatish fayli (2026-12-09)** — `GET /api/public/app/iphone.mobileconfig` (bosh sahifa → «Mobil» → iPhone →
«O‘rnatish fayli»): Apple’ning konfiguratsiya profili, ichida bitta «web clip» — platforma nomi va belgisi bilan, sayt
to‘liq ekranda ilova kabi ochiladi (`/app`). O‘rnatish: Safari’da havolani oching → «Ruxsat berish» → Sozlamalar →
«Profil yuklab olindi» → «O‘rnatish» (telefon paroli). Profil imzolanmagan — iOS «Tasdiqlanmagan» deb yozadi; u faqat
belgi qo‘shadi (qurilmani boshqarmaydi, hech narsani kuzatmaydi), o‘chirish: Sozlamalar → Umumiy → «VPN va qurilmani
boshqarish». Telegram ichidagi brauzerdan emas, Safari’dan ochilishi kerak. Identifikatorlari sayt manzilidan olinadi —
qayta o‘rnatilsa eskisini almashtiradi, ikkinchi belgi paydo bo‘lmaydi. Lekin server https bo‘lmaguncha (Wi-Fi’dagi kompyuter, http) iPhone’da kamera (efir qilish) va bildirishnomalar
ishlamaydi — ko‘rish va eshitish ishlaydi.

## 4. API

| Yo‘l | Kim | Nima |
|---|---|---|
| `GET /api/public/app/android` | hamma (kirishdan oldin) | serverdagi APK: `versionCode`, `versionName`, hajmi, SHA-256, MD5, izoh |
| `GET /api/public/app/android.apk` | hamma | aynan shu APK fayli |
| `GET/POST/DELETE /api/admin/app/android` | platforma asosiy maktabi ma’muriyati | APK qo‘yish (fayl ichidan versiya o‘qiladi) / olib tashlash |
| `GET /api/public/app/iphone.mobileconfig` | hamma | iPhone o‘rnatish fayli (web clip profili: platforma nomi, belgisi, `PUBLIC_ORIGIN/app`) |

Bosh sahifadagi «Mobil» bo‘limi: serverda APK bo‘lsa — Android «Yuklab olish» (versiya va hajmi bilan), iPhone —
«O‘rnatish fayli»; brauzer orqali o‘rnatish (PWA) ham qoladi.

Testlar: `server/src/test/app-release.test.ts` (APK manifesti — UTF-8 va UTF-16 satrlar; boshqa ilova, APK emas,
eski yoki xuddi shu versiya rad etiladi; yuklangan fayl SHA-256 bilan aynan bir xil; faqat ma’muriyat). Haqiqiy
telefonda sinalmagan — Wi-Fi qidiruvi va o‘rnatish oynasini telefonda tekshiring.
