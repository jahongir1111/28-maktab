# Bepul server: Oracle Cloud «Always Free» bilan 28-MAKTAB

Muddatsiz bepul server: sayt + API (mobil ilova ham), 6 ta Telegram bot, PostgreSQL, HTTPS va **jonli efir**
(darslar va ota-onalar majlisi sayt ichida) — hammasi bitta serverda, `deploy/ornatish.sh` bilan. Umumiy yo‘l —
[`docs/VPS.md`](VPS.md); bu fayl — Oracle Cloud’ga xos qadamlar, boshidan oxirigacha.

## Nima beriladi (Oracle hujjati, 2026-yil iyun holati)

| Resurs | Bepul miqdor | 28-MAKTAB uchun |
|---|---|---|
| Ampere A1 (Arm) server | **2 OCPU + 12 GB RAM** jami (oyiga 1 500 OCPU-soat, 9 000 GB-soat) | yetarli — sayt, botlar, baza, jonli efir |
| Disk (Block Volume) | 200 GB jami | server diski ~50 GB |
| Internet trafigi (chiquvchi) | oyiga 10 TB | jonli efir uchun ham ko‘p |

> 2026-yil 15-iyundan Oracle bepul Arm miqdorini **4 OCPU / 24 GB dan 2 OCPU / 12 GB ga** tushirdi. Eski
> qo‘llanmalardagi «4 yadro, 24 GB» endi bepul emas. Serverni **aynan 2 OCPU / 12 GB** qilib yarating — ko‘pi pullik
> yoki o‘chirib qo‘yiladi.

## 0. Kerak bo‘ladi

- Email va telefon raqam.
- **Xalqaro Visa yoki Mastercard** (kredit karta yoki kredit kartadek ishlaydigan debet karta, internetda to‘lov
  yoqilgan). Oracle **virtual, bir martalik, prepaid** va PIN so‘raydigan debet kartalarni qabul qilmaydi; Humo/Uzcard
  ishlamaydi. Karta faqat tekshirish uchun: vaqtincha kichik summa ushlanadi va bank uni 3–5 kunda qaytaradi.
  **Karta ma’lumotlarini faqat Oracle sahifasiga o‘zingiz kiritasiz** — hech kimga (menga ham) yubormang.
- Domen paneli (`28maktab.uz` DNS sozlamalari).
- Windows kompyuter: PowerShell’da `ssh` va `scp` bor (Windows 10/11 ichida).
- Yangi `28-maktab-hammasi.zip`.

## 1. Ro‘yxatdan o‘tish

1. https://signup.oraclecloud.com → Country: **Uzbekistan**, ism, email → emailga kelgan havola.
2. Parol, **Home Region**. Diqqat: Home Region keyin **o‘zgarmaydi**, bepul server faqat shu hududda bo‘ladi.
   O‘zbekistonga yaqin va aloqasi yaxshi hudud tanlang — masalan **Germany Central (Frankfurt)**.
3. Manzil, telefon (SMS kod), karta (tekshirish) → «Start my free trial». Hisob 5–15 daqiqada tayyor bo‘ladi.
   Birinchi 30 kun $300 sinov krediti ham beriladi; undan keyin «Always Free» qismi muddatsiz davom etadi.

## 2. Server yaratish

Oracle Cloud Console → ☰ → **Compute → Instances → Create instance**:

| Maydon | Qiymat |
|---|---|
| Name | `28-maktab` |
| Image | **Canonical Ubuntu 24.04** («Change image» → Ubuntu) |
| Shape | «Change shape» → **Ampere** → `VM.Standard.A1.Flex` → **OCPUs: 2**, **Memory: 12 GB** («Always Free-eligible» yozuvi chiqsin) |
| Networking | «Create new virtual cloud network» va «public subnet» (standart), **Assign a public IPv4 address: Yes** |
| Add SSH keys | **Generate a key pair for me** → **Save private key** (`ssh-key-….key` fayli yuklanadi — uni yo‘qotmang, hech kimga bermang) |
| Boot volume | o‘zgartirmang (standart ~47–50 GB) |

**Create** → 1–2 daqiqada «Running». Sahifadagi **Public IP address** ni yozib oling (masalan `130.61.x.x`).

> «Out of capacity for shape VM.Standard.A1.Flex» chiqsa — bu Oracle’da bo‘sh Arm server qolmagani: boshqa
> «Availability domain» (AD-1/AD-2/AD-3) ni tanlab qayta urining yoki bir necha soatdan keyin yana bosing. Bu tez-tez
> bo‘ladi, sabr kerak.

## 3. Portlarni ochish (Oracle tarmog‘i)

Oracle serverga tashqaridan faqat SSH (22) ni o‘tkazadi. Instance sahifasi → **Primary VNIC → Subnet** havolasi →
**Security** (yoki «Security Lists») → **Default Security List for …** → **Add Ingress Rules**. Har biri uchun
*Source CIDR* `0.0.0.0/0`:

| IP Protocol | Destination Port Range | Nima uchun |
|---|---|---|
| TCP | `80` | HTTPS sertifikati va yo‘naltirish |
| TCP | `443` | sayt, API, mobil ilova |
| UDP | `443` | HTTP/3 (tezroq) |
| TCP | `7881` | jonli efir (UDP yopiq tarmoqlar uchun) |
| UDP | `7882` | jonli efir video va ovoz |
| UDP | `3478` | jonli efir (TURN) |

Serverning o‘z firewall’ini (Oracle Ubuntu’dagi iptables) o‘rnatuvchi **o‘zi ochadi** — qo‘lda hech narsa qilmang.

## 4. Domen (DNS)

Domen panelida (eski Vercel yozuvlarini o‘chirib):

| Turi | Nomi | Qiymati |
|---|---|---|
| A | `@` | serverning Public IP |
| A | `www` | serverning Public IP |
| A | `live` | serverning Public IP (jonli efir) |

O‘zgarish bir necha daqiqadan bir necha soatgacha tarqaladi; o‘rnatuvchi uni tekshiradi va aytadi.

## 5. ZIP’ni serverga yuborish va ulanish

PowerShell’ni kompyuterdagi **28-maktab** papkasida oching (papkada Shift + o‘ng tugma → «Open PowerShell window here»).
Kalit (`ssh-key-….key`) va ZIP *Yuklanmalar* (Downloads) papkasida deb hisoblaymiz; `IP` o‘rniga serveringiz manzilini,
kalit nomini o‘zingiznikiga almashtiring:

```powershell
$key = "$HOME\Downloads\ssh-key-2026-11-19.key"
scp -i $key "$HOME\Downloads\28-maktab-hammasi.zip" ubuntu@IP:~
```

Birinchi ulanishda «Are you sure you want to continue connecting» → `yes`. «UNPROTECTED PRIVATE KEY FILE» chiqsa,
kalitni faqat o‘zingizga ochiq qiling va qayta urining:

```powershell
icacls $key /inheritance:r /grant:r "$($env:USERNAME):R"
```

Kompyuterdagi ma’lumotlarni (o‘quvchilar, baholar…) ham ko‘chirsangiz — zaxira fayllarini ham yuboring (zaxira olish —
[`docs/VPS.md`](VPS.md) 2-bo‘lim):

```powershell
ssh -i $key ubuntu@IP "mkdir -p ~/zaxira"
scp -i $key data\backups\maktab28-20261118-101500.* ubuntu@IP:~/zaxira/
```

(`20261118-101500` o‘rniga o‘z zaxirangiz nomi: `.dump`, `.files.tgz`, `.json` — uchala fayl.)

AI kalitlari ham ko‘chsin desangiz (ixtiyoriy) — kompyuterdagi `server\.env` ni ham (o‘rnatuvchi kalitlarni birinchi
o‘rnatishda undan oladi, ekranga chiqarmaydi):

```powershell
scp -i $key server\.env ubuntu@IP:~/server.env
```

So‘ng serverga kiring:

```powershell
ssh -i $key ubuntu@IP
```

## 6. O‘rnatish (server ichida)

```bash
sudo apt-get update && sudo apt-get install -y unzip
unzip -o -q 28-maktab-hammasi.zip
cd 28-maktab
[ -f ~/server.env ] && install -m 600 ~/server.env server/.env && rm ~/server.env
sudo bash deploy/ornatish.sh
```

- Domenni so‘raydi: `28maktab.uz` (Enter).
- Docker’ni o‘rnatadi, sozlamalarni yozadi (bot tokenlari ZIP’dagi `bot/.env` dan; jonli efir kalitlari tasodifiy
  yaratiladi — ekranga chiqmaydi), Oracle firewall’ini ochadi, hammasini yig‘adi va ishga tushiradi. Birinchi marta
  taxminan **5–10 daqiqa** (sinovdagi 2 yadroli Arm serverda yig‘ish va ishga tushirish ~1,5 daqiqa oldi; Docker’ni
  o‘rnatish va internet tezligi qo‘shiladi).
- Oxirida «Tayyor: https://28maktab.uz» va har qism holati.

AI kalitini keyinroq qo‘shish: serverda `sudo nano ~/28-maktab/.env` → kalit qatorini yozing (masalan
`GEMINI_API_KEY=…`) → `cd ~/28-maktab && sudo docker compose up -d`.

Ma’lumotlarni ko‘chirish (5-qadamda zaxira yuborgan bo‘lsangiz):

```bash
sudo bash deploy/kochirish.sh ~/zaxira/maktab28-20261118-101500.json
```

## 7. Tekshirish

1. **https://28maktab.uz** → kirish → «Maktab va sozlamalar» → «Jonli efir va yozuvlar»: **«Jonli efir serveri: ishlayapti»**.
2. Telefondagi ilova (APK) o‘z manzili bilan o‘zi ulanadi — «Server» ni o‘zgartirish shart emas (avval Wi-Fi manzilini
   yozgan bo‘lsangiz: «Server» → «Standart»). iPhone: Safari’da sayt → «Ulashish» → «Bosh ekranga qo‘shish».
3. Jonli efir: o‘qituvchi efirni boshlaydi — endi **telefondan ham gapirish mumkin** (https).
4. **Kompyuterdagi `npm run dev` / `npm run telefon` ni to‘xtating** — botlar endi serverda; ikkalasi birga ishlasa
   Telegram «409 conflict» beradi.

Kundalik buyruqlar (server ichida, `cd ~/28-maktab`): holat — `sudo docker compose ps`; loglar —
`sudo docker compose logs -f site`; yangi versiya — yangi ZIP’ni yuborib `unzip -o` va `sudo bash deploy/ornatish.sh`.

## 8. Bepul qolish uchun

- Ampere A1 serverlari **jami 2 OCPU va 12 GB** dan oshmasin; boshqa pullik narsa yaratmang (Console’da faqat
  «Always Free-eligible» yozuvi borlarini).
- **«Bo‘sh turgan» serverni Oracle to‘xtatishi mumkin:** 7 kun davomida protsessor (95-persentil), tarmoq va xotira —
  uchalasi ham 20% dan past bo‘lsa. Bu sizga tegishi ehtimoli bor: sinovda butun platforma tinch holatda **~0,3 GB
  xotira va 1% dan kam protsessor** ishlatdi — 12 GB serverda 20% dan ancha past. Avval email ogohlantirish keladi,
  server to‘xtatiladi (o‘chirilmaydi — disk va ma’lumotlar joyida): Console → Instances → `28-maktab` → **Start**.
  Server yoqilganda sayt, botlar va jonli efir o‘zi ishga tushadi (hamma xizmat `restart: unless-stopped`). Oracle’ning o‘zi taklif qiladigan yechim — hisobni **Pay As You Go** ga o‘tkazish: o‘shanda
  to‘xtatilmaydi va «Always Free» miqdorida qolsangiz pul olinmaydi. Bu qaror sizniki: PAYG’da limitdan oshgan
  narsa kartadan yechiladi — o‘tsangiz, Console’da «Budgets» bilan oylik chegara va ogohlantirish qo‘ying.
- Zaxira nusxalarni vaqti-vaqti bilan kompyuteringizga ham yuklab oling (`sudo sh deploy/backup.sh`, README →
  «Zaxira nusxa va tiklash»).

Oracle shartlari o‘zgarib turadi (2026-yilda ham o‘zgardi): yangi narsa yaratishdan oldin Console’dagi «Always Free»
yozuviga qarang.

## Nima sinalgan

GitHub Actions’da (`.github/workflows/server-docker.yml`, qo‘lda ishga tushiriladi): **Arm (aarch64, 2 yadro)** server,
Docker’siz toza holat (o‘rnatuvchi Docker’ni o‘zi o‘rnatadi), Oracle Ubuntu’ning firewall qoidalari (`REJECT`) bilan —
o‘rnatish, sayt va ilova bilan kirish, jonli efir serveri, tashqi kompyuterdan 443, 7881/tcp va 3478/udp, zaxira, tiklash
va ko‘chirish. Haqiqiy Oracle hisobi, uning tarmog‘i (Security List) va domen bu yerdan sinalmagan — ularni siz
qilasiz (yuqoridagi 1–4-qadamlar).
