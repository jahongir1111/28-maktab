# @m28/core — sayt va bot uchun umumiy yadro

Veb-sayt API’si (`server/`) va Telegram bot (`bot/`) — alohida dasturlar, lekin ma’lumot va qoidalar bitta. Ular shu paketni
ishlatadi:

| Papka | Ichida |
|---|---|
| `src/db/` | PostgreSQL sxemasi (Drizzle), migratsiyalarni ishga tushirish (bir nechta jarayondan xavfsiz — advisory lock) |
| `drizzle/` | SQL migratsiyalar (`npm run db:generate -w @m28/core` sxemadan yangisini yaratadi) |
| `src/services/` | Biznes-qoidalar va ruxsat tekshiruvlari: hisoblar, sinflar, jadval, mavzular, vazifa javoblari, sertifikatlar, hisobotlar, import, bildirishnomalar, bot holati |
| `src/import/` | Excel/CSV o‘qish, ustunlarni tanish, tekshirish rejasi va saqlash |
| `src/ai/` | Claude API: «Ziyo» va PDF/rasmdan jadval o‘qish |
| `src/lib/` | Fayl saqlash (turini mazmundan aniqlash, EXIF/GPS o‘chirish), parollar, matn, vaqt (maktab vaqt zonasi) |
| `src/scripts/migrate.ts` | `npm run db:migrate`: baza yo‘q bo‘lsa yaratadi, migratsiyalarni qo‘llaydi |
| `src/scripts/create-admin.ts` | Birinchi administratorni yaratish (`--exists`, `--password-stdin`) |
| `src/lib/startup.ts` | Ishga tushishdagi xatolarga (PostgreSQL, port) o‘zbekcha izoh |
| `assets/fonts/` | PDF’lar uchun shriftlar (o‘zbek lotin harflari bilan) |

Sozlamalar: `src/config.ts` — umumiy o‘zgaruvchilar (`DATABASE_URL`, `PUBLIC_ORIGIN`, `UPLOAD_DIR`, `TZ_SCHOOL`, AI…).
Sayt va bot o‘z sozlamalarini shu ro‘yxat ustiga qo‘shadi. `.env` dasturning o‘z papkasidan (`server/`, `bot/`), bo‘lmasa
loyiha ildizidan o‘qiladi; UTF-8 BOM va CRLF (Windows Notepad/PowerShell) muammo emas.

Saytdan botga bildirishnomalar: `services/notifications.ts` yangi bildirishnoma id’larini PostgreSQL `pg_notify` bilan e’lon qiladi;
bot dasturi ularni `LISTEN` qiladi.

```bash
npm run build -w @m28/core        # dist/ (+ .d.ts) — server va bot build’i shundan foydalanadi
npm run test -w @m28/core         # unit testlar (bazasiz)
npm run db:migrate                # loyiha ildizidan: server/.env bilan (bu paketning o‘zida: npm run db:migrate -w @m28/core)
npm run create-admin -- --login direktor --name "Ism Familiya"
```
