# Google Play’ga chiqarish — 28-Global Maktab (Android)

Ikki xil Android ilova bor, ikkalasi bitta koddan yig‘iladi (`.github/workflows/ilova-build.yml`):

| | APK — saytdan | AAB — Google Play |
|---|---|---|
| Qanday o‘rnatiladi | sayt → «Mobil» → «Yuklab olish» yoki fayl | Play Market |
| Yangilanish | o‘zi (serverdagi yangi APK, `docs/ILOVA.md`) | Google Play |
| Joylashuv ulashish | ilova ochiq va yopiq turganda (rozilik bilan) | faqat ilova ochiq turganda |
| Premium sotib olish yo‘li (@super_adminuz_bot, karta) | ko‘rsatiladi | ko‘rsatilmaydi — faqat holat va imkoniyatlar |
| Imzo | sinov kaliti yoki o‘z kalitingiz | faqat o‘z kalitingiz (upload key) |

Play versiyasi Google qoidalari uchun shunday (`mobile/app.config.ts` → `M28_ANDROID_FORMAT=aab`, `mobile/src/lib/store.ts`):

- ilova o‘zini o‘zi yangilamaydi va `REQUEST_INSTALL_PACKAGES` ruxsati yo‘q — Play o‘zi yangilaydi;
- yopiq ilovadan joylashuv yo‘q: `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION` va expo-location’ning
  xizmati manifestdan olib tashlangan (`mobile/plugins/play-store.js`) — Play bularni alohida ko‘rib chiqadi va ta’lim
  ilovasida ko‘pincha rad etadi;
- ilova ichida tashqi to‘lovga (Telegram bot, karta) yo‘naltiruvchi qadam va matn yo‘q — Google Play’da ilova ichida
  ochiladigan raqamli imkoniyat uchun faqat Google Play Billing ruxsat etiladi; boshqa joyda olingan Premium ilovada
  ishlayveradi;
- «ustiga chiqish» (`SYSTEM_ALERT_WINDOW`) va eski xotira ruxsatlari yo‘q.

Bir telefonda ikkalasi birga turmaydi: imzolari har xil. Saytdan APK o‘rnatgan kishi Play versiyasiga o‘tish uchun
avval APK’ni o‘chiradi.

## 1. Siz qiladigan ishlar

### 1.1. Play Console hisobi

1. https://play.google.com/console — Google hisobingiz bilan kiring, «Shaxsiy» yoki «Tashkilot» turini tanlang.
2. Bir martalik to‘lov — **25 USD** (Visa, Mastercard, American Express, Visa Electron). Pasport va karta bir xil
   ismda bo‘lishi kerak; Google shaxsni (hujjat), email va telefonni tasdiqlaydi — bir necha kun oladi.
3. Tur farqi:
   - **Shaxsiy** hisob (2023-11-13 dan keyin ochilgan): ilovani hammaga chiqarishdan oldin **yopiq sinov** — kamida
     **12 kishi** ketma-ket **14 kun** sinovda qatnashadi (ularning Gmail manzillari kerak), keyin «Production’ga
     ruxsat» so‘rovi yuboriladi;
   - **Tashkilot** hisobi: yopiq sinov talabi yo‘q, lekin **D-U-N-S** raqami kerak (Dun & Bradstreet’da bepul);
     davlat tashkiloti D-U-N-S’siz ham tasdiqlanishi mumkin.

### 1.2. Imzo kaliti (upload key) — bir marta

Kalit va parolni faqat o‘zingiz yaratasiz va saqlaysiz (yo‘qotmang; Play App Signing yoqilgani uchun yo‘qolsa
Google orqali almashtirsa bo‘ladi). Java o‘rnatilgan kompyuterda:

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore upload.keystore -alias upload \
  -keyalg RSA -keysize 2048 -validity 10000
# Linux/macOS:
base64 -w0 upload.keystore > upload.keystore.b64      # macOS: base64 -i upload.keystore -o upload.keystore.b64
# Windows (PowerShell):
[Convert]::ToBase64String([IO.File]::ReadAllBytes("upload.keystore")) | Out-File upload.keystore.b64 -NoNewline
```

GitHub → `jahongir1111/28-maktab` → Settings → Secrets and variables → Actions → **New repository secret** (to‘rtta):

| Nomi | Qiymati |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `upload.keystore.b64` faylining ichidagi matn |
| `ANDROID_KEYSTORE_PASSWORD` | keystore paroli |
| `ANDROID_KEY_ALIAS` | `upload` |
| `ANDROID_KEY_PASSWORD` | kalit paroli (keytool bir xil parolni taklif qiladi) |

### 1.3. AAB’ni yig‘ish

GitHub → Actions → «Ilova — yig‘ish» → **Run workflow** → «Android» = `aab` (yoki `ikkalasi` — APK ham, Play
uchun AAB ham) → ish tugagach Artifacts’dagi `28-maktab-…-play.aab`. Versiya raqami (versionCode) har yig‘ishda
o‘zi o‘sadi; Play eski raqamni qabul qilmaydi. `ilova-v1.0.0` tegi qo‘yilsa, APK va AAB birga yig‘ilib, GitHub
Release’ga ham qo‘yiladi.

### 1.4. Play Console’da ilova

1. **Create app**: nomi `28-Global Maktab`, standart til — o‘zbekcha (uz), App, Free; shartlarga rozilik.
2. **App content** (har biri bir marta):

| Bo‘lim | Javob |
|---|---|
| Privacy policy | `https://28-globalmaktab.uz/privacy` (sayt yangilangach — «Hisobni va ma’lumotni o‘chirish» bo‘limi bilan) |
| App access | ilovaga login bilan kiriladi → «All or some functionality is restricted»: sinov uchun **o‘quvchi va ota-ona** hisobining login va parolini yozing (shu maqsadda alohida sinov hisoblari oching, haqiqiy bolalarnikini bermang) |
| Ads | Yo‘q (reklama yo‘q) |
| Content rating | so‘rovnoma: toifa — ta’lim; zo‘ravonlik, qimor va h.k. — yo‘q; foydalanuvchilar o‘zaro yozishadi — **ha** (chat, e’lonlar); joylashuvni boshqa foydalanuvchiga ko‘rsatadi — **ha** (rozilik bilan, faqat ota-onaga) |
| Target audience | o‘quvchilar 6–17 yosh, ota-onalar va o‘qituvchilar — barcha mos yosh guruhlarini belgilang; 13 yoshdan kichiklar tanlansa Google «Families» talablari qo‘llanadi (reklama yo‘q, maxfiylik siyosati bor — ilova mos) |
| News app / COVID-19 / Government app | Yo‘q |
| Financial features | Yo‘q |
| Health | Yo‘q |
| Data safety | 3-bo‘limdagi jadval |
| Account deletion | hisoblarni maktab ochadi (ilovada ro‘yxatdan o‘tish yo‘q); havola: `https://28-globalmaktab.uz/privacy#hisobni-ochirish` |

3. **Store listing**: 2-bo‘limdagi matnlar va `play-assets.mjs` yasagan rasmlar (512×512 belgi, 1024×500 banner,
   1080×1920 skrinshotlar), toifa — **Education**, aloqa emaili.
4. **Testing → Closed testing** (shaxsiy hisob): track yarating, AAB’ni yuklang, 12+ sinovchining Gmail’ini ro‘yxatga
   qo‘shing, havolani yuboring — har biri havolani ochib «Become a tester» bosadi va ilovani o‘rnatadi. 14 kun
   davomida yangi versiyalarni ko‘p yuklamang. 14 kundan keyin: Dashboard → **Apply for production** (savollarga
   sinovda nima o‘rganganingizni yozasiz).
5. **Production** → yangi reliz → AAB → ko‘rib chiqishga yuborish (bir necha soatdan bir necha kungacha).

## 2. Store listing matnlari

### O‘zbekcha (uz) — standart

- **Nomi** (≤30): `28-Global Maktab`
- **Qisqa tavsif** (≤80): `Baholar, davomat, testlar va onlayn darslar — butun maktab bitta ilovada`
- **To‘liq tavsif**:

```
28-Global Maktab — maktabning raqamli platformasi: o‘quvchi, ota-ona, o‘qituvchi va ma’muriyat uchun bitta ilova.

O‘QUVCHI UCHUN
• Bugungi darslar, uy vazifalari va baholar — bosh sahifada
• Onlayn testlar: belgilangan kun va vaqtda ochiladi, javoblar o‘zi saqlanadi — internet uzilsa ham
• Onlayn darslar, jonli efir va dars yozuvlari
• Kutubxona: darsliklar va fayllar
• Ziyo — sun’iy intellekt yordamchisi (maktab ruxsat bergan bo‘lsa)

OTA-ONA UCHUN
• Farzandingizning baholari, davomati va test natijalari
• Maktab e’lonlari va ota-onalar majlisi — qatnashishni bir bosishda bildirasiz
• Farzand roziligi bilan joylashuvni ulashish (Premium; ilova ochiq turganda)

O‘QITUVCHI UCHUN
• Sinf jurnali: davomat va baholar bir joyda
• Uy vazifasi, test va e’lon yaratish, natijalarni ko‘rish
• Onlayn dars va jonli efir boshlash

XAVFSIZLIK VA MAXFIYLIK
• Hisobni maktab beradi; har bir ruxsat serverda tekshiriladi
• Ota-ona faqat tasdiqlangan farzandini ko‘radi
• Reklama yo‘q

Kunduzgi va tungi rejim, katta tugmalar, o‘zbek (lotin va kirill) va rus tillari.
Hisob uchun maktabingiz ma’muriyatiga murojaat qiling.
```

### Русский (ru-RU)

- **Название**: `28-Global Maktab`
- **Краткое описание**: `Оценки, посещаемость, тесты и онлайн-уроки — вся школа в одном приложении`
- **Полное описание**:

```
28-Global Maktab — цифровая платформа школы: одно приложение для ученика, родителя, учителя и администрации.

УЧЕНИКУ
• Уроки на сегодня, домашние задания и оценки — на главном экране
• Онлайн-тесты открываются в назначенное время, ответы сохраняются автоматически — даже без интернета
• Онлайн-уроки, прямые эфиры и записи уроков
• Библиотека: учебники и файлы
• Ziyo — помощник на основе ИИ (если школа его включила)

РОДИТЕЛЮ
• Оценки, посещаемость и результаты тестов ребёнка
• Объявления школы и родительские собрания — участие одним нажатием
• Обмен геолокацией с согласия ребёнка (Premium; пока приложение открыто)

УЧИТЕЛЮ
• Классный журнал: посещаемость и оценки в одном месте
• Домашние задания, тесты, объявления и результаты
• Онлайн-уроки и прямые эфиры

БЕЗОПАСНОСТЬ
• Учётную запись выдаёт школа; каждое право проверяется на сервере
• Родитель видит только подтверждённого ребёнка
• Без рекламы

Светлая и тёмная тема, крупные кнопки, узбекский (латиница и кириллица) и русский языки.
Чтобы получить учётную запись, обратитесь в администрацию школы.
```

## 3. Data safety — javoblar (Play versiyasi bo‘yicha)

Umumiy: ma’lumot yig‘iladi — **ha**; uzatishda shifrlanadi — **ha** (HTTPS); o‘chirishni so‘rash mumkin — **ha**
(maktab ma’muriyati orqali, `…/privacy#hisobni-ochirish`). Uchinchi tomonlarga **sotilmaydi** va reklama uchun
berilmaydi. AI savollari tanlangan AI provayderga (xizmat ko‘rsatuvchi) faqat javob olish uchun yuboriladi.

| Turi | Yig‘iladi | Majburiy | Maqsad |
|---|---|---|---|
| Ism (Personal info → Name) | ha | ha | hisob, ilova ishlashi |
| Telefon raqami | ha | yo‘q | hisobni tasdiqlash, bildirishnoma |
| Foydalanuvchi ID (login) | ha | ha | hisob |
| Taxminiy va aniq joylashuv | ha | yo‘q | ota-onaga ulashish (rozilik bilan, ilova ochiq turganda) |
| Ilova ichidagi xabarlar (chat, e’lonlar, Ziyo savollari) | ha | yo‘q | ilova ishlashi |
| Fayllar va hujjatlar (uy vazifasi, materiallar) | ha | yo‘q | ilova ishlashi |
| Video va ovoz (jonli dars va majlisda efirga chiqqanda; yozuvlar) | ha | yo‘q | ilova ishlashi |
| Boshqa foydalanuvchi kontenti (test javoblari) | ha | yo‘q | ilova ishlashi |
| Crash logs (xato matni, ekran; shaxsiy ma’lumotsiz) | ha | yo‘q | ilova ishlashi, nosozlikni tuzatish |

Yig‘ilmaydi: email, kontaktlar, kalendar, SMS, qurilma identifikatorlari (AAID), biometrik ma’lumot, moliyaviy
ma’lumot (Play versiyasida to‘lov yo‘q).

## 4. Keyin

- Saytdan tarqatilgan APK’lar uchun ham 2027-yildan Android «developer verification» butun dunyoda kuchga kiradi:
  Play Console’da shaxsingiz tasdiqlangach, «Android developer verification» sahifasida `uz.maktab28.app`ni ham
  ro‘yxatdan o‘tkazing — aks holda sertifikatlangan telefonlar ro‘yxatdan o‘tmagan ilovani o‘rnatishga qo‘shimcha
  to‘siq qo‘yadi.
- Play’da Premium sotish kerak bo‘lsa — Google Play Billing (alohida ish).
- Yopiq ilovadan joylashuv Play versiyasida kerak bo‘lsa — Play Console’da «Location permissions» deklaratsiyasi va
  video bilan alohida so‘rov.

Rasmlarni qayta yasash: `node mobile/store/play-assets.mjs [papka]` (`PLAYWRIGHT_MODULE` — Playwright yo‘li; manba
skrinshotlar — `e2e/mobile-web.mjs` yurgizilgandan keyin `e2e/shots/stack-mobile`).
