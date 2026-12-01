# 28-MAKTAB — mobil ilova (Android / iOS)

Expo SDK 57 + React Native 0.86 + expo-router. Alohida npm loyiha. Saytning API’siga ulanadi (`EXPO_PUBLIC_API_URL`) —
o‘sha hisoblar, o‘sha ma’lumotlar. Dizayn ranglari va atamalar `../packages/tokens` dan olinadi (shu papka yonida bo‘lishi kerak).

## Ekranlar

Splash va intro, onboarding, kirish, parolni tiklash yo‘riqnomasi, majburiy parol almashtirish; rolga mos bosh sahifa;
dars jadvali; uy vazifalari (o‘qituvchi — vazifa berish); baholar va davomat; sinf jurnali (o‘qituvchi — «Erta ketdi» va
izoh bilan); farzand kartasi (ota-ona — jadval, vazifa, baho, davomat, **testlar**, **onlayn darslar**, joylashuv);
foydalanuvchilar (ma’muriyat); e’lonlar va yangi e’lon; bildirishnomalar va **bildirishnoma sozlamalari**; Telegramni ulash;
profil, parol, mavzu va **til**; «Ziyo» AI chat; **Telegram akkauntini bog‘lash** (@user28_cod_bot, kod bilan); Premium
(holat, tarif, muddat, buyurtmalar tarixi; sotib olish **faqat @super_adminuz_bot** orqali: ilova botni bir martalik havola
bilan ochadi, chek botga yuboriladi, ma’muriyat tasdiqlaydi; **«Sizning ID raqamingiz»** — tanlab olinadigan matn va
«Nusxalash» tugmasi, Premium bo‘yicha murojaatda shu aytiladi; platforma egasi bergan bepul Premium «Bepul —
administrator bergan» deb ko‘rsatiladi; Premium bildirishnomasi Premium ekranini ochadi).

Yangi (2026-11): **Testlar** (o‘quvchi taymer bilan topshiradi, javoblar har o‘zgarishda serverga saqlanadi, server
baholaydi, natija va to‘g‘ri javoblar; o‘qituvchi — natijalar ro‘yxati; fayldan yuklangan testlarning rasmlari himoyalangan
yuklash bilan; holat «Rejalashtirilgan / Ochiq / Yakunlangan» serverdan; **javoblar telefonda ham saqlanadi** —
`expo-file-system` (veb’da `localStorage`), internet uzilsa yo‘qolmaydi, qayta ulanganda yuboriladi, topshirilgach
o‘chiriladi; natija bildirishnomasi urinish sahifasini ochadi), **Onlayn darslar** (yaqin darslar va video
kutubxona — qidiruv, fan, saralash; **dars sahifasi**: yuklangan video telefonning o‘z pleerida — `expo-video`, to‘liq ekran,
qisqa muddatli havola orqali; YouTube — `react-native-webview` ichida; «Darsga kirish» — o‘qituvchining Zoom/Meet/Teams
havolasi; materiallar 2 daqiqalik havola bilan; «ONLAYN DARS» bildirishnomasi «Ochish» bilan dars sahifasini ochadi), **Kutubxona** (qidiruv; PDF telefonning o‘z ko‘ruvchisida 2 daqiqalik havola orqali ochiladi),
**Platforma egasi** (SUPER_ADMIN) bosh sahifasi — faqat umumiy sonlar, maktab ichki yozuvlarisiz.

> Hali faqat **saytda / Telegramda**: test tuzish (shu jumladan fayldan) va qisqa javobni qo‘lda baholash, javob yuklash (uy vazifasi fayli),
> sertifikatlar, mavzular va PDF materiallar, import, hisobotlar.

## O‘rnatilgan ilova (APK) — server manzili

Ilova yig‘ilganda server manzili ichiga yoziladi (`EXPO_PUBLIC_API_URL`, GitHub yig‘masida `https://28maktab.uz`). Kirish
oynasining pastida **«Server: …  O‘zgartirish»** bor — boshqa 28-MAKTAB serveriga ulash uchun (`src/lib/server.ts`):

- internetdagi manzil faqat `https://` bilan; oddiy `http://` faqat shaxsiy tarmoq manziliga (`192.168.…`, `10.…`,
  `172.16–31.…`) — parollar internetda ochiq yurmaydi (Android’da http shu uchun yoqilgan: `plugins/lan-http.js`);
- manzil faqat o‘zini 28-MAKTAB serveri deb javob bersa saqlanadi (`/api/health`); u yerda boshqa sayt bo‘lsa, ilova
  «28-MAKTAB serveri ishlamayapti» deydi (boshqa saytning «The page could not be found» matnini ko‘rsatmaydi);
- «Standart: 28maktab.uz» — ichiga yozilgan manzilga qaytaradi.

**Maktab serveri hali yo‘q bo‘lsa** (VPS’gacha): kompyuterda `npm run telefon` — sayt, botlar va API ishga tushadi,
API Wi-Fi tarmog‘iga ochiladi va oxirida `Telefon: http://192.168.…:4000` chiqadi. Telefondagi ilovada «Server» → shu
manzil → «Tekshirish va saqlash» → odatdagi login va parol. Telefon va kompyuter bitta Wi-Fi’da bo‘lsin; Windows Firewall
so‘rasa — «Ruxsat berish». Kompyuter o‘chsa yoki manzili o‘zgarsa, ilova ulana olmaydi — doimiy ishlash uchun server
(`docs/VPS.md`); server ishga tushgach «Server» → «Standart» bosiladi (yoki hech narsa o‘zgartirilmagan bo‘lsa, shart emas).

> **Expo Go (2026-10-23 dan):** Play Market / App Store’dagi Expo Go endi faqat SDK 58 loyihalarini ochadi, bu ilova
> esa SDK 57 da — quyidagi `./ilova.sh` / `npm run hammasi` QR yo‘li do‘kondagi Expo Go bilan ochilmaydi (KI-42).
> Telefonda sinash uchun — APK va `npm run telefon`.

## Telefonda sinash — `./ilova.sh`

Loyiha papkasida (Git Bash — Windows, yoki Linux terminali), sayt alohida oynada ishlab turganda (`./sayt.sh`):

```bash
./ilova.sh
```

Skript: kutubxonalarni o‘rnatadi (`mobile/` ichida `npm ci`) → saytning sozlamalarini topadi (shu papkada yoki yonidagi
`28-maktab-sayt` yoki `28-maktab-sayt-va-bot` da) → sayt faqat shu kompyuterga ochiq bo‘lsa (`HOST=127.0.0.1`), uni Wi-Fi tarmog‘iga ochishni taklif
qiladi (`HOST=0.0.0.0`; keyin saytni qayta ishga tushirasiz) → kompyuterning tarmoqdagi manzilini aniqlab `mobile/.env` ga
`EXPO_PUBLIC_API_URL=http://KOMPYUTER-IP:4000` yozadi → **QR kod chizadi** (Git Bash Expo’ga terminal bermaydi, shuning
uchun Expo o‘z QR kodini ko‘rsatmaydi) → Expo’ni shu manzil bilan ishga tushiradi.

Telefonda: **Expo Go** (Play Market / App Store) → Android’da «Scan QR code», iPhone’da Kamera → QR kod. Yoki Expo Go’da
«Enter URL manually»: `exp://KOMPYUTER-IP:8081`. Ochilmasa: telefon va kompyuter bitta Wi-Fi’da bo‘lsin; Windows’da shu Wi-Fi
tarmog‘ining turi **Private** (Sozlamalar → Tarmoq → Wi-Fi → xususiyatlar) bo‘lsin; Firewall so‘rasa — «Ruxsat berish».
Kompyuterda bir nechta tarmoq bo‘lsa: `./ilova.sh --ip 192.168.1.5` (manzil: `ipconfig`).

## Ishga tushirish (qo‘lda)

```bash
cd mobile
npm install
cp .env.example .env              # EXPO_PUBLIC_API_URL=https://sizning-domeningiz (oxirida / siz)
npx expo start                    # Expo Go (telefon) yoki emulyator
```

Qo‘lda telefonda sinash: kompyuter va telefon bitta Wi-Fi’da; `EXPO_PUBLIC_API_URL=http://KOMPYUTER-IP:4000` (sayt
`./sayt.sh`, `npm run start:site` yoki Docker’ning `docker-compose.local.yml` bilan ishlab turgan bo‘lsin; `server/.env` da
`HOST=0.0.0.0`), so‘ng Expo Go’da QR kodni skanerlang. Kompyuter IP’si: Git Bash yoki cmd’da `ipconfig`. Git Bash’da `npx expo start`
QR kod ko‘rsatmaydi — `./ilova.sh` yoki PowerShell / Windows Terminal ishlating.

`EXPO_PUBLIC_*` qiymatlari ilova ichiga ochiq yoziladi — u yerga hech qachon kalit yoki parol qo‘yilmaydi.

## Tekshirish

```bash
npm run typecheck                 # TypeScript
npm run export:android            # Android bundle (dist-android) — yig‘ilishini tekshiradi
npm run export:ios                # iOS bundle (dist-ios)
npm run export:web                # web bundle (dist-web) — brauzerda sinash uchun
```

Brauzer testi (loyiha papkasidan, server ishlab turganda): `EXPO_PUBLIC_API_URL= npx expo export --platform web` bilan
yig‘ilgan papkani `E2E_MOBILE_DIST` ga bering va `npm run e2e:mobile` (`e2e/mobile-web.mjs`). Bu **telefon emas** —
react-native-web, telefon o‘lchamidagi Chromium; native modullar (xavfsiz ombor, fayl tanlash, PDF ko‘ruvchi) bu yerda
web variantida ishlaydi. Haqiqiy qurilmada sinov — Expo Go yoki quyidagi native yig‘ma bilan.

## Xavfsizlik

- Kirish `client: "mobile"` bilan → server bearer token beradi; token qurilmaning xavfsiz omborida (iOS Keychain /
  Android Keystore, `expo-secure-store`), bazada faqat xeshi. Chiqishda sessiya serverda yopiladi.
- Oflayn: oxirgi ma’lumot ko‘rinadi va «Internet yo‘q» banneri chiqadi; ulanish tiklanganda yangilanadi.

## Native yig‘ma: GitHub Actions orqali (APK / AAB)

Bu ilova **native** (React Native) — PWA emas. Android ilova GitHub’ning o‘z serverida yig‘iladi:
`.github/workflows/ilova-build.yml` (Expo hisobi kerak emas). Native papkalar (`android/`, `ios/`) repozitoriyga
qo‘shilmaydi — har yig‘ishda `expo prebuild` ularni `app.config.ts` dan qayta yaratadi.

**1. Kodni GitHub’ga yuklang** (`.github/` papkasi bilan; `mobile/` repozitoriy ildizida bo‘lsin — to‘liq loyiha yoki
`28-maktab-ilova` paketi). **Settings → Secrets and variables → Actions → Variables**:
`EXPO_PUBLIC_API_URL` = saytingiz manzili (masalan `https://28maktab.uz`, oxirida `/` siz). Bo‘sh bo‘lsa shu manzil olinadi.

**2. Yig‘ish:** **Actions → «Ilova — yig‘ish» → Run workflow** → `apk` (telefonga), `aab` (Google Play) yoki `ikkalasi`.
20–40 daqiqadan keyin tayyor fayl o‘sha ishning sahifasida, **Artifacts** bo‘limida (`28-maktab-android-N`, ZIP ichida
`.apk`/`.aab` va `SHA256SUMS.txt`), 30 kun saqlanadi. Teg bilan reliz: `git tag ilova-v1.0.0 && git push origin ilova-v1.0.0`
— fayllar GitHub **Releases** sahifasiga ham qo‘yiladi, ilova versiyasi `1.0.0` bo‘ladi. Har yig‘ishda `versionCode` (ishning
raqami) oshadi — telefon yangi APK’ni eskisining ustiga o‘rnatadi. `main`/`master` ga `mobile/` (yoki `packages/tokens/`,
workflow) o‘zgarishi push qilinganda **APK avtomatik yig‘iladi** (Artifacts’da); pull request’larda faqat tez tekshiruv
(TypeScript + JS to‘plami) ishlaydi.

**3. Imzo kaliti** (Google Play uchun **shart**; bo‘lmasa APK sinov (debug) kaliti bilan imzolanadi — nomi `…-sinov.apk`,
telefonga o‘rnatsa bo‘ladi, Play Market’ga yuklab bo‘lmaydi). Bir marta, o‘z kompyuteringizda (Java kerak):

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore 28-maktab.keystore -alias maktab28 \
  -keyalg RSA -keysize 2048 -validity 10000          # parol so‘raydi — uni unutmang
base64 -w0 28-maktab.keystore > keystore.txt          # macOS: base64 -i 28-maktab.keystore -o keystore.txt
```

**Settings → Secrets → Actions → New repository secret**: `ANDROID_KEYSTORE_BASE64` (keystore.txt ichidagi matn),
`ANDROID_KEYSTORE_PASSWORD` (parol), `ANDROID_KEY_ALIAS` (`maktab28`), `ANDROID_KEY_PASSWORD` (PKCS12 da — o‘sha parol).
`28-maktab.keystore` va parolni xavfsiz joyda saqlang (repozitoriyga **qo‘shmang**): yo‘qolsa, Play Market’dagi ilovani
yangilab bo‘lmaydi. Kalit faqat yig‘ish paytida vaqtinchalik faylga yoziladi (`plugins/release-signing.js`).

**iOS (ixtiyoriy):** faqat Expo EAS Build orqali — Apple Developer akkaunti (yiliga 99 USD) va Expo hisobi kerak.
Bir marta o‘z kompyuteringizda: `cd mobile && npx eas-cli login && npx eas-cli init` (loyiha ID’si chiqadi) va
`npx eas-cli credentials` (Apple sertifikatlari). Keyin GitHub’da: secret `EXPO_TOKEN` (expo.dev → Access tokens) va
variable `EAS_PROJECT_ID`; o‘sha ID’ni expo.dev → loyiha → Environment variables (production) ga ham `EAS_PROJECT_ID`
nomi bilan qo‘ying. Run workflow → «iOS ham» belgisi. Natija expo.dev’dagi Builds sahifasida chiqadi
(`eas submit --platform ios` — App Store Connect’ga). Build raqamlarini EAS o‘zi oshiradi (`eas.json`).

Qo‘lda (GitHub’siz) ham mumkin: `npx eas-cli build --platform android --profile preview` (sinov `.apk`) yoki
`--profile production` (`.aab`) — `eas.json` tayyor.

Ruxsatlar: joylashuv — faqat rozilik berilgan va o‘quvchi o‘zi boshlagan ulashish sessiyasida (ilova yopiq bo‘lsa ham —
faqat «Ilova yopiq bo‘lsa ham yuborish» yoqilsa, doimiy bildirishnoma bilan; `docs/LIVE.md` §7); fayl tanlash
(`expo-document-picker`) tizim oynasi orqali — alohida ruxsat so‘ramaydi.
