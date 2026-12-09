# cPanel hostingda build (Setup Node.js App, CloudLinux)

Holat: **2026-12-01**. Pastdagi buyruqlar shu muhitda haqiqatan sinaldi: Linux, Node.js 22.12 / 22.23 / 24.23, toza
`npm ci` va lock faylsiz `npm install`; CloudLinux cheklovlari cgroup bilan taqlid qilindi (xotira 1 GB / 768 MB / 512 MB,
100 ta jarayon+oqim) va Setup Node.js App’ning `node_modules` symlink tuzilishi. **Haqiqiy cPanel serverida (Passenger
bilan) hali sinalmagan** — birinchi joylashda natijani shu hujjatga yozing.

## Talablar

| Nima | Qancha | Nega |
|---|---|---|
| Node.js | **≥ 22.12** — Setup Node.js App’da eng so‘nggi **22.x** yoki **24.x** | PDF o‘qish (PDF.js 6, `unpdf` ≥ 1.8) Node 20 da `Iterator is not defined` bilan to‘xtaydi; Vite 8, `cookie@2`, `content-disposition@3` ham 22+ talab qiladi. Node 20 ning muddati 2026-04-30 da tugagan |
| Build uchun xotira (LVE «PMEM») | **≥ 768 MB** (512 MB da — `GOMEMLIMIT` bilan, pastda) | TypeScript 7 (Go) `--singleThreaded` rejimida eng og‘ir qadam — `@m28/core` ~700 MB |
| Baza | **PostgreSQL ≥ 14** (cPanel → «PostgreSQL Databases») | loyiha faqat PostgreSQL bilan ishlaydi — MySQL/MariaDB bilan emas |
| Terminal (SSH) | cPanel → «Terminal» | build buyruqlari terminaldan beriladi (pastdagi «Run NPM Install» izohiga qarang) |

Root (VPS) huquqi bo‘lsa, ishonchliroq yo‘l — Docker bilan: [VPS.md](VPS.md).

## Build qadamlari

1. **Setup Node.js App → Create Application**: Node.js version — eng so‘nggi 22.x yoki 24.x; Application mode —
   Production; Application root — `28-maktab`; Application startup file — `server/dist/index.js`.
   Ilova **`npm ci` dan oldin** yaratiladi: Setup Node.js App ildizida `node_modules` papkasi bor ilovani yaratmaydi.
2. **File Manager**: ZIP’ni `~/28-maktab` ga yuklang va oching (ZIP’da `node_modules`, `dist`, `.env`, `data/` yo‘q — to‘g‘ri).
3. **Terminal** (birinchi qator — Setup Node.js App sahifasining tepasida ko‘rsatilgan buyruq, versiya raqami sizdagi):

   ```bash
   source ~/nodevenv/28-maktab/22/bin/activate
   cd ~/28-maktab
   node --version          # v22.12.0 yoki yangiroq
   npm ci                  # package-lock.json dagi aniq versiyalar (tar 7.5.22, unpdf 1.9.1, typescript 7.0.2 …)
   npm run build:site      # tokenlar → @m28/core → server → web
   ```

   Muvaffaqiyat belgisi — oxirida `✓ built in …`; natija: `packages/core/dist`, `server/dist`, `web/dist`.
4. Sozlamalar: loyiha ildizida `.env` (namuna — `server/.env.example`; kamida `DATABASE_URL`, `PUBLIC_ORIGIN`,
   `NODE_ENV=production`) yoki Setup Node.js App → «Environment variables». So‘ng **Restart**.
   Server migratsiyalarni o‘zi qo‘llaydi (faqat qo‘shuvchi) — mavjud baza va foydalanuvchilar o‘chirilmaydi.

## Qilmang

- **«Run NPM Install» tugmasini bosmang.** U paketlarni ilovaning virtual muhitiga (`~/nodevenv/…`) o‘rnatadi; npm o‘sha
  papkadan ishlaganda workspace papkalari (`packages/*`, `server`, `web`) topilmaydi va jimgina o‘tkazib yuboriladi (shu
  muhitda taqlid qilindi: 283 o‘rniga 20 ta paket) — build `@m28/core` ni topmaydi. Faqat 3-qadamdagi `npm ci`.
- `npm update`, `npm install <paket>@latest`, `npm audit fix --force` — **yo‘q**, `package-lock.json` ni o‘chirmang.
  Aynan shular 2026-12-01 dagi build xatolarini chiqargan (pastdagi jadval).

## `node_modules` haqida

npm 10 `node_modules` symlink’ini haqiqiy papka bilan almashtiradi (shu muhitda tekshirildi) — `npm ci` dan keyin ilova
ildizida haqiqiy `node_modules` bo‘ladi va Setup Node.js App sozlamalarni tahrirlashda «Cloudlinux NodeJS Selector demands
to store node modules … symlink» deb ogohlantirishi mumkin. Server bundan qat’i nazar o‘sha `node_modules` dan ishlaydi:
Passenger startup faylini `require()` qiladi — `server/dist/index.js` Node 22.12 va 24 da shu yo‘l bilan ishga tushdi,
`/api/health` → `ok` (shu muhitda; Passenger’ning o‘zi bilan sinalmagan).

## Xotira yetmasa — `Killed`, `exit 137`

Hosting jarayonni xotira chegarasida o‘ldirgan. Build allaqachon tejamkor rejimda (`tsc … --singleThreaded`: natija
bir xil, xotira 30–50 % kam). Chegara 768 MB dan past bo‘lsa:

```bash
GOMEMLIMIT=300MiB npm run build:site     # taqlidda 512 MB chegarada o‘tdi (~12 s)
```

Bo‘lmasa — build’ni kompyuterda qiling va `packages/core/dist`, `server/dist`, `web/dist` papkalarini yuklang.

## Xatolar va sabablari

| Xato | Sabab | Yechim |
|---|---|---|
| `pdf.ts`: `'isEvalSupported' does not exist in type 'DocumentInitParameters'` | `unpdf` ≥ 1.8 ichida PDF.js 6 — `eval` yo‘li butunlay olib tashlangan, opsiya ham | kod yangilandi (2026-12-01); `@m28/core` endi `unpdf ^1.8.1` — eski, `eval` li PDF.js o‘rnatilmaydi |
| `pdf.ts`: `Property 'destroy' does not exist on type 'PDFDocumentProxy'` | PDF.js 6 da bu metod yo‘q (runtime’da ham — eski kod har PDF’da 500 berardi) | `doc.loadingTask.destroy()` — hamma versiyada bor |
| `backup.ts`: `Property 'resume' does not exist on type 'ReadEntry'` | **tar 8** o‘rnatilgan (2026-11-28 da chiqqan, API boshqa; `package.json` — `^7.5.22`) | `npm ci` (lock: tar 7.5.22). Kodni tar 8 ga «moslab» xatoni yashirib bo‘lmaydi: tar 8 da `tar.c/x/t({ file })` `fs` opsiyasisiz runtime’da yiqiladi — zaxira nusxa buziladi |
| `Node.js … juda eski: kamida 22.12 kerak` | Setup Node.js App’da eski versiya tanlangan | ilova sozlamasida 22.x/24.x tanlang, terminalda `source …/22/bin/activate` |
| `Killed` / `exit 137` | LVE xotira chegarasi | yuqoridagi `GOMEMLIMIT` |
