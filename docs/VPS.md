# 28-MAKTAB’ni serverga (VPS) o‘rnatish — Windows’dan, qadamma-qadam

Natija: sayt **https://28maktab.uz** da ishlaydi, mobil ilova shu serverga ulanadi, Telegram botlar kompyuter
o‘chiq bo‘lsa ham ishlaydi. Kompyuteringizdagi barcha ma’lumotlar (o‘quvchilar, baholar, fayllar, loginlar va
parollar) serverga ko‘chadi.

> **Bepul server kerakmi?** Oracle Cloud «Always Free» (Arm, 2 OCPU / 12 GB, muddatsiz) — [ORACLE.md](ORACLE.md):
> u yerda kirish `root` paroli bilan emas, kalit fayli bilan (`ubuntu` foydalanuvchisi) va portlar Oracle konsolida ochiladi.

Kerak bo‘ladigan buyruqlar Windows’ning o‘zidagi **PowerShell**da bajariladi (`ssh` va `scp` Windows 10/11 da bor).
Quyida `IP` o‘rniga serveringizning IP manzilini yozasiz. Parol, token va kalitlarni hech kimga yubormang.

---

## 0. Nima kerak

- **VPS:** Ubuntu 24.04, RAM kamida 2 GB (4 GB yaxshiroq), disk 30 GB+, public IP, `root` paroli.
- **Domen:** 28maktab.uz va uning boshqaruv paneli (domenni sotib olgan kompaniyaning sayti).
- **Kompyuteringizdagi** hozir ishlayotgan `28-maktab` papkasi va yangi `28-maktab-hammasi.zip`.

## 1. Domenni serverga yo‘naltirish

Domen panelida `28maktab.uz` uchun:

| Turi | Nomi | Qiymati |
|---|---|---|
| A | `@` | serveringiz IP manzili |
| A | `www` | serveringiz IP manzili |
| A | `live` | serveringiz IP manzili — jonli efir (darslar va ota-onalar majlisi sayt ichida) |

Eski A/CNAME yozuvlarini (masalan, Vercel’nikini) o‘chiring. O‘zgarish 5 daqiqadan bir necha soatgacha tarqaladi.
Sertifikat (HTTPS) DNS to‘g‘ri bo‘lgach o‘zi olinadi.

## 2. Kompyuterdagi ma’lumotlarning zaxira nusxasi

1. **PostgreSQL 18 buyruqlari** (bir marta): https://www.enterprisedb.com/downloads/postgres-postgresql-downloads →
   *Windows x86-64*, **18.x** → o‘rnatishda faqat **Command Line Tools** ni belgilang (serverni o‘rnatish shart emas).
   Sayt ularni `C:\Program Files\PostgreSQL\18\bin` dan o‘zi topadi.
2. Saytni odatdagidek ishga tushiring (`npm run dev`) va brauzerda kiring:
   **Ma’muriyat → Tizim monitoringi → Zaxira nusxa → «Hozir zaxira nusxa olish»**.
   Nusxa yonida **«tiklash sinovidan o‘tgan»** yozuvi chiqishini kuting.
3. Fayllar `28-maktab\data\backups\` papkasida — bir xil nomli **uchta** fayl:
   `maktab28-YYYYMMDD-HHMMSS.dump`, `.files.tgz` va `.json`.

> Saytga **dars videolari** yuklagan bo‘lsangiz: ular odatda zaxiraga kirmaydi (katta). Ko‘chishi uchun avval
> `server\.env` ga `BACKUP_VIDEOS=true` qatorini qo‘shing, `npm run dev` ni qayta ishga tushiring, so‘ng zaxira oling.

## 3. Fayllarni serverga yuborish

PowerShell’ni `28-maktab` papkasida oching (papkada Shift + o‘ng tugma → «Open PowerShell window here»):

```powershell
scp ..\28-maktab-hammasi.zip root@IP:/root/
ssh root@IP "mkdir -p /root/zaxira"
scp data\backups\maktab28-20261118-101500.dump data\backups\maktab28-20261118-101500.files.tgz data\backups\maktab28-20261118-101500.json root@IP:/root/zaxira/
```

(`20261118-101500` o‘rniga o‘z faylingiz nomini yozing; ZIP qayerda bo‘lsa, o‘sha yo‘lni bering.)
Grafik dastur yoqsa — **WinSCP** bilan ham xuddi shu fayllarni sudrab tashlash mumkin.

## 4. Serverga o‘rnatish

```powershell
ssh root@IP
```

Server ichida:

```bash
apt-get update && apt-get install -y unzip
unzip -o 28-maktab-hammasi.zip
```

AI kalitlari ham ko‘chsin desangiz (ixtiyoriy), **shu yerda** kompyuterdagi ikkinchi PowerShell oynasidan:

```powershell
scp server\.env root@IP:/root/28-maktab/server/.env
```

So‘ng server ichida:

```bash
cd 28-maktab
bash deploy/ornatish.sh
```

- «Sayt domeni» so‘ralsa — Enter (28maktab.uz).
- Skript Docker’ni o‘rnatadi, sozlamalarni yozadi (bot tokenlari ZIP ichidagi `bot/.env` dan, AI kalitlari `server/.env`
  dan olinadi — ekranga chiqmaydi), saytni yig‘adi va ishga tushiradi. Birinchi marta 5–15 daqiqa.
- **Jonli efir ham o‘zi sozlanadi** (`docs/LIVE.md` 2.2): LiveKit serveri tasodifiy kalit bilan, firewall’da UDP 7882,
  TCP 7881, UDP 3478. Hosting panelida alohida firewall bo‘lsa — u yerda ham 80, 443 va shu portlarni oching.
- Oxirida «Tayyor: https://28maktab.uz» chiqadi.

## 5. Ma’lumotlarni ko‘chirish

Server ichida, `28-maktab` papkasida:

```bash
bash deploy/kochirish.sh /root/zaxira/maktab28-20261118-101500.json
```

«Davom etilsinmi?» — `ha`. Skript nusxani avval yangi bazaga tiklaydi va har jadvaldagi qatorlar sonini nusxadagi
bilan solishtiradi, fayllarni qo‘shadi, so‘ng uni asosiy baza qiladi. Serverdagi oldingi baza o‘chirilmaydi.
Endi **kompyuterdagi login va parollaringiz** bilan kirasiz.

## 6. Tekshirish

- Brauzerda **https://28maktab.uz** → kirish → «Maktab va sozlamalar» → «Jonli efir va yozuvlar»: «Jonli efir serveri:
  ishlayapti».
- Telefondagi ilova: hech narsa sozlash shart emas (u `28maktab.uz` ga ulanadi). Oldin «Server» da kompyuter manzili
  (`npm run telefon`) kiritilgan bo‘lsa — kirish oynasida «Server» → «Standart: 28maktab.uz».
- Telefonda **28-MAKTAB ilovasi** → kirish (ilova shu manzilga ulanadi, qayta o‘rnatish shart emas).
- Telegram botlarga `/start`.
- **Kompyuterdagi `npm run dev` ni to‘xtating:** botlar endi serverda ishlaydi, ikki joyda bir vaqtda ishlay olmaydi.

---

## Keyin

- **Yangilash:** yangi ZIP’ni serverga yuborib, `unzip -o 28-maktab-hammasi.zip && cd 28-maktab && bash deploy/ornatish.sh`
  (sozlamalar — `.env` — va ma’lumotlar saqlanadi).
- **Holat va loglar:** `docker compose ps`, `docker compose logs -f site`, `docker compose logs -f bot`.
- **Zaxira:** har kuni 03:00 da avtomatik (Tizim monitoringida ko‘rinadi). Server tashqarisiga ham nusxalang:
  `sh deploy/backup.sh --copy-to /mnt/disk/28-maktab` (README → «Zaxira nusxa va tiklash»).
- **Sozlamani o‘zgartirish:** `nano .env`, so‘ng `docker compose up -d`.
- **Xavfsizlik:** `root` parolini murakkab qiling yoki SSH kalitiga o‘ting; serverga faqat siz kiring.
- **Botlar javob bermasa:** Telegram faqat haqiqiy HTTPS manzilga yozadi — DNS serverga yo‘naltirilib, sayt
  `https://28maktab.uz` da ochilgach `docker compose restart bot` ni bajaring.
- **Muammo bo‘lsa:** `docker compose logs --tail 100 site` (yoki `bot`) natijasini yuboring (unda parol va tokenlar bo‘lmaydi).
