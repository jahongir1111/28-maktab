# «Ziyo» AI: bepul provayderlar, kalitlar, 1 oylik sinov va ma’muriyat qarori

Sayt, mobil ilova va Telegram bot «Ziyo»si bitta server orqali ishlaydi. Kalitlar **faqat serverda** — brauzerga,
ilovaga, botga, logga, hisobotga, ZIP’ga hech qachon chiqmaydi. Bu hujjat — ma’muriyat uchun.

## 1. Provayderlar: bepul va pullik

| Provayder | Tarif | Kalit olish | Eslatma |
|---|---|---|---|
| **Gemini (Google)** | bepul tarif bor (kunlik va daqiqalik limit bilan) | https://aistudio.google.com/apikey | limitlar **loyiha** bo‘yicha (kalit bo‘yicha emas); kunlik limit Tinch okeani vaqti bilan yarim tunda tiklanadi; 18 yoshgacha foydalanuvchilar bo‘yicha Google qoidasi panelda ko‘rsatiladi |
| **Groq** | bepul tarif bor (kartasiz) | https://console.groq.com/keys | limitlar tashkilot va **model** bo‘yicha (daqiqada/kunda so‘rov va token); limit tugasa 429 qaytaradi |
| Claude (Anthropic) | pullik | https://platform.claude.com/ | har javob hisobdan yechiladi |
| ChatGPT (OpenAI) | pullik | https://platform.openai.com/api-keys | har javob hisobdan yechiladi |

**Aniq bepul limitlar tez-tez o‘zgaradi** (2025-yil dekabrida Gemini bepul limitlari keskin kamaytirilgan) — shuning
uchun sayt ularni o‘ylab topmaydi: o‘zingizning haqiqiy limitingiz Google AI Studio’da («Rate limit» sahifasi) va Groq
konsolida («Limits») ko‘rinadi. Sayt haqiqiy natijani yozadi: har provayderning bugungi/haftalik so‘rovlari, xatolari,
tokenlari, «limit tugadi» xatolari (AI sozlamalari va hisobot).

**Pullik xizmat faqat ruxsat bilan.** Claude yoki ChatGPT’ni panelda yoqishda panel ogohlantiradi va tasdiq so‘raydi;
server ham tasdiqsiz saqlamaydi (`paid_confirm_required`). Ma’muriyatning o‘z serverdagi harakati ham ruxsat hisoblanadi:
pullik kalitni `.env` ga o‘zingiz yozgan yoki `AI_PROVIDER`/`AI_FALLBACK` da atagan bo‘lsangiz, u avvalgidek ishlaydi.
Panel orqali kiritilgan pullik kalit esa faqat tasdiqdan keyin ishlatiladi. Namunalar (`.env.example`) endi bepul
tariflarni birinchi qo‘yadi: `AI_PROVIDER=gemini`, `AI_FALLBACK=groq`.

## 2. Kalitlar: `.env` yoki platforma egasining paneli

- **`.env`** (serverda): `GEMINI_API_KEY=…`, `GROQ_API_KEY=…` (yoki `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`), keyin sayt
  qayta ishga tushiriladi. Kompyuterda `./kalit.sh` yordam beradi.
- **Panel** — platforma egasi (SUPER_ADMIN) → «AI provayderlari» (`/app/ai-providers`) → provayder kartasi → «Yangi
  kalit» → «Saqlash va tekshirish». Kalit serverda
  **shifrlanadi** (AES-256-GCM, kalit `SECRETS_KEY` — bazadan tashqarida; o‘rnatuvchi yaratadi) va bazaga faqat shifrlangan
  holda yoziladi; darhol bitta kichik savol bilan tekshiriladi — provayder kalitni rad etsa (401), u saqlanmaydi. Panelda
  keyin faqat oxirgi 4 belgisi («…ab12») va manbasi («panelda» / «.env») ko‘rinadi. Paneldagi kalit `.env` dagidan ustun;
  «O‘chirish» — `.env` dagisiga qaytadi. Kalitlar, provayderlar tartibi va tekshiruv — **faqat platforma egasida**
  (2026-12-16 dan; API `/api/platform/ai…`). Maktab direktori (ADMIN) ularni ko‘rmaydi va o‘zgartira olmaydi — unda faqat
  o‘z maktabining «AI qoidalari» (4-bo‘lim).
- Muhim: bazani boshqa serverga tiklasangiz, o‘sha `SECRETS_KEY` ham kerak — aks holda paneldagi kalitlarni qayta kiriting.

## 3. Limit tugasa

Provayderlar tartibi (asosiy → zaxira) «AI provayderlari»da. Asosiy provayderning limiti tugasa (masalan, Gemini’ning
kunlik bepul limiti), savol **o‘zi keyingi sozlangan provayderga** o‘tadi (masalan, Groq) va platforma egasiga kuniga bir marta
xabar boradi: «AI: Gemini limiti tugadi — savollarga endi Groq javob beryapti». Boshqa ishlaydigan provayder bo‘lmasa,
foydalanuvchi ochiq xabar oladi («AI xizmatining limiti tugadi … birozdan so‘ng yoki ertaga»), platforma egasiga esa yangi bepul
provayder kalitini qo‘shish taklifi boradi. Hech qachon soxta javob berilmaydi.

## 4. Maktab qoidalari va 1 oylik sinov

«AI qoidalari» sahifasi (`/app/ai-settings`) — **har maktabning o‘z ma’muriyati** uchun:

- **AI yoqilgan/o‘chirilgan** (butun maktab uchun).
- **Rollar**: o‘quvchi (tushuntirish), o‘qituvchi (darsga tayyorlanish, test va material), ota-ona (farzandi haqida ruxsat
  etilgan ma’lumot), ma’muriyat (ruxsat etilgan statistika) — har biri uchun ruxsat va **kunlik javoblar limiti**.
- **Sinov**: «Bugundan 30 kunlik sinov» yoki o‘z sanalari (eng ko‘pi 92 kun). Ixtiyoriy — **sinov qatnashchilari**: tanlansa,
  sinov davomida AI faqat shularga ochiq (ma’muriyatga har doim).
- Qoidalar saqlanmagan maktabda AI avvalgidek ishlaydi (hamma rollar, serverdagi `AI_DAILY_LIMIT`).
- Server har javobdan oldin tekshiradi (sayt, ilova, Telegram): yashirin tugma emas — `403/402/503` aniq sabab bilan.

## 5. Hisobot va qaror

**Hisobot** (sinov davri, sinov bo‘lmasa — so‘nggi 30 kun): provayderga so‘rovlar (zaxiraga o‘tganlari alohida),
muvaffaqiyatli, xatolar (shundan limit tugaganlari), o‘rtacha javob vaqti, tokenlar, foydalanuvchilar soni, rollar va
provayderlar bo‘yicha, kunlar bo‘yicha diagramma, 👍/👎 va izohlar, **taxminiy xarajat** — faqat siz kiritgan narxlar
bo‘yicha ($ / 1 mln token; bepul tarifda 0), kiritilmagan bo‘lsa «noma’lum». Barcha raqamlar AI jurnalidan (savol va javob
matni saqlanmaydi).

**Qaror** sinov tugagach, faqat ma’muriyat tanlaganda (tasdiq bilan) — o‘zi qabul qilinmaydi; qaror qabul qilinmaguncha
qoidalar o‘zgarmaydi:

- **A** — AI barcha rollar uchun davom etadi.
- **B** — o‘qituvchi, ota-ona va ma’muriyatda qoladi; o‘quvchilarga **Premium** obunasi bilan yoki ma’muriyat bergan
  **AI ruxsati** bilan (muddatli, «O‘quvchilarning AI ruxsati» bo‘limida). Narxni ma’muriyat belgilaydi va o‘quvchiga
  ko‘rsatiladi; **avtomatik to‘lov yo‘q** — to‘lov odatdagi tartibda (ma’muriyat tasdiqlaydi), keyin ruxsat beriladi.

Qarorni keyin o‘zgartirish mumkin; yangi sinov boshlansa, oldingi qaror sinov tugaguncha to‘xtatiladi.

## 6. API (ma’muriyat)

| Yo‘l | Kim | Nima |
|---|---|---|
| `GET /api/admin/ai` | ma’muriyat | provayderlar, holat, sarf; kalit manbasi va «…ab12» (kalit emas) |
| `PUT /api/admin/ai/settings` | platforma ma’muriyati | tartib, model, narx; pullik yoqishda `paidConfirmed: true` |
| `PUT/DELETE /api/admin/ai/keys/:provider` | platforma ma’muriyati | panel kaliti (shifrlanadi, darhol tekshiriladi) |
| `GET/PUT /api/admin/ai/policy` | maktab ma’muriyati | qoidalar, sinov, qatnashchilar, hisobot |
| `POST /api/admin/ai/policy/decision` | maktab ma’muriyati | `{ decision: 'all' \| 'premium_students', confirm: true }` |
| `POST /api/admin/ai/grants`, `DELETE /api/admin/ai/grants/:id` | maktab ma’muriyati | o‘quvchiga AI ruxsati (1–12 oy) |
| `GET /api/ai/status` | har kim | yoqilganmi, limit, `access` (ruxsat yoki sabab), `trial` |
| `POST /api/ai/messages/:id/feedback` | javob egasi | 👍 (1) / 👎 (−1) va izoh |

Testlar: `server/src/test/ai-policy.test.ts` (kalit shifrlanishi va rad etilgan kalit, pullik tasdiq, rollar va limitlar,
sinov qatnashchilari, qaror faqat sinovdan keyin va tasdiq bilan, B: Premium va ruxsat, hisobot raqamlari jurnal bilan
mos, 👍/👎 faqat o‘z javobiga, limit tugaganda zaxira javob beradi va ma’muriyatga kuniga bir xabar),
`ai-admin.test.ts`, `packages/core/src/test/ai.test.ts`, `e2e/ai-e2e.ts`.

Manbalar (2026-yil noyabr): Gemini — https://ai.google.dev/gemini-api/docs/rate-limits ; Groq —
https://console.groq.com/docs/rate-limits .
