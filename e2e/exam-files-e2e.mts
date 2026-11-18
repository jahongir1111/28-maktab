/**
 * «Fayldan test» (4-bosqich) in a real browser against the PRODUCTION build, on a THROWAWAY database
 * (its name must contain "e2e"). Every step goes through the website as a person does it; the API is
 * used only to prepare accounts and to double-check what the server stored.
 *
 *  - a broken Word file gets a clear reason;
 *  - a teacher uploads a real .docx (automatic numbering, a picture, a bold answer, mistakes): the
 *    questions come back with what is wrong in each; nothing can be saved until the mistakes are fixed
 *    and the formatting-based answer is confirmed; the teacher sets only the day and the start time;
 *  - the class gets «Yangi test rejalashtirildi»; the Telegram card has Fan, Sinf, Mavzu, O‘qituvchi …;
 *  - before its time the student sees the card but no questions, and the server refuses to start it;
 *    another class's student does not even see it; the question picture is closed to students;
 *  - at the start time the student's page opens the test by itself («Testni boshlash»); answers are
 *    kept while the internet is off and sent when it is back; «Topshirish» pressed offline goes by
 *    itself; the server grades; the teacher sees who submitted, who did not, right / wrong counts;
 *  - a scanned PDF is read by AI (local stand-in speaking the real API format, TEST-ONLY keys) and every
 *    answer waits for the teacher.
 * Desktop (teacher) and phone (students). Invented people only; passwords are TEST-ONLY.
 *
 *   npm run build
 *   E2E_EXAMS_DB=postgres://…/maktab28_exams_e2e PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs npm run e2e:exam-files
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import PDFDocument from 'pdfkit';
import { startFakeAi } from '../packages/core/src/testing/fake-ai.ts';
import { buildDocx, TEST_PNG } from '../packages/core/src/testing/test-files.ts';
import { createHarness } from './lib/harness.mjs';

type Page = import('playwright').Page;
type Locator = import('playwright').Locator;
type Res = { status: number; data: any };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_EXAMS_DB ?? 'postgres://postgres@localhost:5433/maktab28_exams_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_EXAMS_DB: the database name must contain "e2e" (it is wiped)');
process.env.DATABASE_URL = DB;
const PW = 'TEST-ONLY-ExamFiles-Direktor1';
const NEWPW = 'TEST-ONLY-ExamFiles-Yangi1';

const fake = await startFakeAi();
// Claude refuses the key, ChatGPT reads the scan (the chain the platform uses for scanned files).
fake.mode = { anthropic: 'auth', openai: 'ok', gemini: 'ok', groq: 'ok' };
fake.reply.openai = JSON.stringify({
  rows: [
    { question: 'Yorug‘lik tezligi taxminan qancha?', A: '300 000 km/s', B: '300 km/s', C: '3 000 km/s', D: '', E: '', F: '', answer: 'A' },
    { question: 'Tovush vakuumda tarqaladimi?', A: 'Ha', B: 'Yo‘q', C: '', D: '', E: '', F: '', answer: '' },
  ],
  notes: '',
});

const h = await createHarness({
  root: ROOT,
  db: DB,
  out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/exam-files'),
  adminPassword: PW,
  newPassword: NEWPW,
  extraEnv: {
    AI_ENABLED: 'auto',
    AI_STARTUP_CHECK: 'off',
    ANTHROPIC_API_KEY: 'sk-ant-test-only',
    ANTHROPIC_BASE_URL: `${fake.url}/anthropic`,
    OPENAI_API_KEY: 'sk-test-only',
    OPENAI_BASE_URL: `${fake.url}/openai/v1`,
  },
});
const { BASE, check, file, newPage, login, firstLogin, settle, inspect, visible, btn, fetchInfo } = h;

/** JSON call through the signed-in page; marked as a probe, so a refusal it provokes is expected. */
const call = (p: Page, method: string, url: string, body?: unknown): Promise<Res> =>
  p.evaluate(
    async ({ method, url, body }) => {
      const r = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json', 'x-e2e-probe': '1', ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}) },
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      });
      return { status: r.status, data: await r.json().catch(() => null) };
    },
    { method, url, body },
  );
/** A question picture is fetched with the session and drawn lazily: wait for it (up to 10 s) instead of looking once. */
const imageShown = (img: Locator): Promise<boolean> =>
  img.evaluate(
    (el: HTMLImageElement) =>
      (el.complete && el.naturalWidth > 0) ||
      new Promise<boolean>((done) => {
        el.addEventListener('load', () => done(el.naturalWidth > 0), { once: true });
        el.addEventListener('error', () => done(false), { once: true });
        setTimeout(() => done(el.complete && el.naturalWidth > 0), 10_000);
      }),
  );
async function must(p: Page, method: string, url: string, body?: unknown) {
  const r = await call(p, method, url, body);
  if (r.status >= 300) throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

/** The school's clock (Asia/Tashkent, UTC+5 all year). */
function tashkent(d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function scannedPdf(): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4' });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  doc.image(TEST_PNG, 50, 50, { width: 400 });
  doc.end();
  return done;
}

const TITLE = 'Fizika: kuch va harakat';
const TOPIC = 'Nyuton qonunlari';
const LIST = [{ id: 1, levels: [{ fmt: 'decimal' as const, text: '%1.' }] }];
const q = (text: string, picture = false) => ({ runs: [text], list: { id: 1 }, picture });
const DOCX = buildDocx(
  [
    TITLE,
    `Mavzu: ${TOPIC}`,
    'Vaqt: 15 daqiqa',
    q('Kuch birligi nima?'),
    'A) Joul',
    '*B) Nyuton',
    'C) Vatt',
    'D) Paskal',
    q('Rasmda qaysi asbob tasvirlangan?', true),
    { runs: [{ text: 'A) Dinamometr', bold: true }] },
    'B) Termometr',
    'C) Barometr',
    q('Tezlanish formulasi qaysi?'),
    'A) a = v / t',
    'B) a = F · m',
    'C) a = m / F',
    q('Massa birligi qaysi?'),
    'A) kilogramm',
    'B) kilogramm',
    'C) metr',
    q('Kuch birligi nima?'),
    'A) Joul',
    '*B) Nyuton',
    'C) Vatt',
    'D) Paskal',
  ],
  LIST,
);

try {
  await h.start();
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', PW);
  const cls = (await must(admin, 'POST', '/api/admin/classes', { name: '7-B', gradeLevel: 7 })).item;
  const other = (await must(admin, 'POST', '/api/admin/classes', { name: '7-C', gradeLevel: 7 })).item;
  const subj = (await must(admin, 'POST', '/api/admin/subjects', { name: 'Fizika' })).item;
  const teacher = await must(admin, 'POST', '/api/admin/users', { role: 'teacher', login: 'qa.fizik', fullName: 'Toshmatov Bekzod' });
  const s1 = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'qa.javohir', fullName: 'Ergashev Javohir', classId: cls.id });
  await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'qa.madina', fullName: 'Saidova Madina', classId: cls.id });
  const stranger = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'qa.boshqa', fullName: 'Qodirov Anvar', classId: other.id });
  await must(admin, 'POST', '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id });
  check(true, 'administrator: classes 7-B and 7-C, Fizika, a teacher, three students, the teaching assignment');

  const tch = await newPage('desktop', 'light');
  tch.on('dialog', (d) => void d.accept());
  await firstLogin(tch, 'qa.fizik', teacher.temporaryPassword);
  const stu = await newPage('mobile', 'light');
  stu.on('dialog', (d) => void d.accept());
  await firstLogin(stu, 'qa.javohir', s1.temporaryPassword);
  const out = await newPage('mobile', 'dark');
  await firstLogin(out, 'qa.boshqa', stranger.temporaryPassword);

  console.log('\nA broken file gets a clear reason');
  await tch.goto(`${BASE}/app/exams`);
  await settle(tch);
  await btn(tch, 'Fayldan test').click();
  const modal = tch.locator('.modal');
  await modal.locator('#imp-file').setInputFiles(file('buzilgan.docx', DOCX.subarray(0, 300)));
  await h.expecting(tch, [400], async () => {
    await btn(tch, 'Faylni o‘qish').click();
    check(await visible(tch.getByText('Word fayli buzilgan', { exact: false })), 'a truncated .docx: «Word fayli buzilgan …» — nothing is guessed from it');
  });

  console.log('\nA real Word file: questions, mistakes, a picture, an answer to confirm');
  await modal.locator('#imp-file').setInputFiles(file('fizika-test.docx', DOCX));
  await btn(tch, 'Faylni o‘qish').click();
  await modal.locator('.import-summary').waitFor({ timeout: 30_000 });
  const summary = (await modal.locator('.import-summary').innerText()).replace(/\s+/g, ' ');
  check(
    ['Word · fizika-test.docx', '5 ta savol', '3 ta xato', '1 ta javobni tasdiqlang', '1 ta rasm'].every((t) => summary.includes(t)),
    'the review: 5 questions, 3 with mistakes, 1 answer to confirm, 1 picture',
    summary,
  );
  check((await modal.locator('#imp-title').inputValue()) === TITLE && (await modal.locator('#imp-topic').inputValue()) === TOPIC, 'title and topic taken from the file');
  check(await visible(modal.getByText('15 daqiqa (fayldan)', { exact: false })), 'the length is taken from the file («Vaqt: 15 daqiqa»)');
  const card = (n: number) => modal.locator('li.import-question').nth(n);
  const issues = async (n: number) => (await card(n).innerText()).replace(/\s+/g, ' ');
  check((await issues(0)).includes('Belgidan') && (await card(0).getAttribute('data-state')) === 'ok', '1: the answer marked with «*» is taken as it is');
  check((await card(1).getAttribute('data-state')) === 'confirm' && (await issues(1)).includes('shriftidan'), '2: an answer found only from bold text waits for the teacher');
  const picture = card(1).locator('img.question-image');
  await picture.scrollIntoViewIfNeeded();
  check(await imageShown(picture), '2: the picture from the Word file is shown');
  check((await issues(2)).includes('To‘g‘ri javob belgilanmagan'), '3: no right answer in the file — not invented, shown as a mistake');
  check((await issues(3)).includes('Variantlar takrorlangan'), '4: repeated options are shown');
  check((await issues(4)).includes('1-savol bilan bir xil'), '5: a repeated question is shown');
  const save = btn(tch, 'Testni saqlash');
  check(await save.isDisabled(), 'saving is impossible while there are mistakes');
  await inspect(tch, 'exam-import-review-desktop');

  // The teacher fixes everything on the page.
  await card(2).getByText('a = v / t', { exact: false }).click();
  await card(3).getByRole('button', { name: 'Tahrirlash' }).click();
  const editing = modal.locator('li.import-question[data-state="editing"]');
  await editing.getByLabel('4-savol, B variant').fill('tonna');
  await editing.getByLabel('A — to‘g‘ri javob').check();
  await editing.getByRole('button', { name: 'Tayyor' }).click();
  await modal.getByRole('button', { name: '5-savolni o‘chirish' }).click();
  check((await modal.locator('.import-status').innerText()).includes('1 ta javob tasdiqlanmagan'), 'after fixing, only the answer to confirm stops saving');
  await card(1).getByRole('button', { name: 'Javob to‘g‘ri — tasdiqlash' }).click();
  check((await modal.locator('.import-status').innerText()).trim() === 'Tayyor', 'everything fixed and confirmed: «Tayyor»');

  // Only the day and the start time — a minute or two from now, so the test opens during this run.
  const opensAtMs = Math.ceil((Date.now() + 80_000) / 60_000) * 60_000;
  const slot = tashkent(new Date(opensAtMs));
  await modal.locator('#imp-date').fill(slot.date);
  await modal.locator('#imp-time').fill(slot.time);
  await save.click();
  check(await visible(tch.getByText(`${slot.time} da o‘zi ochiladi`, { exact: false })), `saved: «… ${slot.time} da o‘zi ochiladi — o‘quvchilarga xabar yuborildi»`);
  await settle(tch);
  const listed = (await must(tch, 'GET', '/api/exams')).items;
  const examId: string = listed[0].id;
  check(
    listed[0].phase === 'scheduled' && listed[0].questions === 4 && listed[0].sourceName === 'fizika-test.docx',
    'the server: scheduled, 4 questions, the file name kept',
    JSON.stringify(listed[0]).slice(0, 300),
  );
  check(await visible(tch.locator('.exam-card, article', { hasText: TITLE }).getByText('Rejalashtirilgan')), 'teacher: the card says «Rejalashtirilgan»');
  await inspect(tch, 'exams-teacher-scheduled-desktop');
  const detail = await must(tch, 'GET', `/api/exams/${examId}`);
  check(
    JSON.stringify(detail.questions.map((x: { correct: number[] }) => x.correct)) === '[[1],[0],[0],[0]]' && detail.questions[3].options.join('|') === 'kilogramm|tonna|metr',
    'stored exactly as fixed and confirmed (answers B, A, A, A; «tonna»)',
    JSON.stringify(detail.questions.map((x: { correct: number[]; options: string[] }) => [x.correct, x.options])),
  );
  check(detail.exam.opensAt && new Date(detail.exam.opensAt).getTime() === opensAtMs && detail.exam.timeLimitMin === 15, 'opens at the chosen Tashkent time, lasts 15 minutes');
  const imageUrl: string = detail.questions[1].imageUrl;
  const teacherImage = await fetchInfo(tch, imageUrl);
  check(teacherImage.status === 200 && teacherImage.type.startsWith('image/png'), 'the question picture opens for its teacher', `${teacherImage.status} ${teacherImage.type}`);

  // The Telegram card the bot sends (bot/src/registry.ts uses exactly these lines).
  const core = await import(pathToFileURL(resolve(ROOT, 'packages/core/dist/services/exams.js')).href);
  const tg = await core.examTelegramCard(examId);
  const lines = Object.fromEntries(tg.lines);
  check(
    tg.heading === 'YANGI TEST REJALASHTIRILDI' &&
      lines.Fan === 'Fizika' &&
      lines.Sinf === '7-B' &&
      lines.Mavzu === TOPIC &&
      lines['O‘qituvchi'] === 'Toshmatov B.' &&
      lines['Boshlanish vaqti'] === slot.time &&
      lines.Davomiyligi === '15 daqiqa' &&
      lines.Savollar === '4 ta' &&
      tg.path === `/app/exams/${examId}`,
    'Telegram card: «YANGI TEST REJALASHTIRILDI» — Fan, Sinf, Mavzu, O‘qituvchi, Sana, Boshlanish vaqti, Davomiyligi, Savollar',
    JSON.stringify(tg),
  );

  console.log('\nBefore its time: the card, no questions, the server refuses');
  const notes = (await must(stu, 'GET', '/api/notifications')).items as { kind: string; title: string; link: string | null }[];
  check(
    notes.some((n) => n.kind === 'exam.new' && n.title === 'Yangi test rejalashtirildi' && n.link === `/app/exams/${examId}`),
    'student: «Yangi test rejalashtirildi» with the test’s page',
    JSON.stringify(notes.map((n) => [n.kind, n.title, n.link])),
  );
  await stu.goto(`${BASE}/app/exams/${examId}`);
  await settle(stu);
  const page1 = (await stu.locator('main').innerText()).replace(/\s+/g, ' ');
  check(
    ['Rejalashtirilgan', TOPIC, 'Toshmatov Bekzod', '7-B', slot.time, 'o‘zi ochiladi'].every((t) => page1.includes(t)),
    'student (the notification’s page): subject, topic, teacher, class, day and time, «Rejalashtirilgan»',
    page1.slice(0, 400),
  );
  check(!(await stu.getByRole('link', { name: /Testni boshlash/ }).count()), 'student: no «Testni boshlash» before the start time');
  await inspect(stu, 'exam-student-scheduled-mobile');
  const early = await call(stu, 'POST', `/api/exams/${examId}/start`);
  check(early.status === 409 && /hali ochilmagan/.test(early.data?.error?.message ?? ''), 'the server refuses to start it early (409 «Test hali ochilmagan»)', JSON.stringify(early));
  const mine = await call(stu, 'GET', '/api/me/exams');
  check(!JSON.stringify(mine.data).includes('Kuch birligi') && !JSON.stringify(mine.data).includes('"correct"'), 'the student’s list carries no questions and no answers');
  const closedImage = await fetchInfo(stu, imageUrl);
  // Like every file a user may not open, it answers «not found» (its existence is not confirmed either).
  check(closedImage.status === 404, 'the question picture is closed to a student before the test (404)', String(closedImage.status));
  check(
    (await call(out, 'GET', `/api/me/exams/${examId}`)).status === 404 && (await call(out, 'POST', `/api/exams/${examId}/start`)).status === 404,
    'another class’s student: «not found» (does not even learn it exists)',
  );
  check(!(await call(out, 'GET', '/api/me/exams')).data.items.length, 'another class’s student: the test is not in the list');

  console.log('\nA scanned PDF: read by AI, every answer waits for the teacher');
  await btn(tch, 'Fayldan test').click();
  await modal.locator('#imp-file').setInputFiles(file('skaner.pdf', await scannedPdf()));
  await btn(tch, 'Faylni o‘qish').click();
  await modal.locator('.import-summary').waitFor({ timeout: 60_000 });
  check(await visible(modal.getByText('savollarni AI o‘qidi', { exact: false })), 'the review says the scan was read by AI — compare with the original');
  check(
    fake.requests.some((r) => r.provider === 'openai'),
    'the AI stand-in received the scan (Claude refused, ChatGPT read it)',
  );
  check((await card(0).getAttribute('data-state')) === 'confirm' && (await issues(0)).includes('AI o‘qidi'), 'an answer the AI read is not taken until the teacher confirms it');
  check((await issues(1)).includes('To‘g‘ri javob belgilanmagan'), 'no answer in the scan — none is invented');
  check(await btn(tch, 'Testni saqlash').isDisabled(), 'the AI-read test cannot be saved yet');
  await inspect(tch, 'exam-import-ai-desktop');
  await card(0).getByRole('button', { name: 'Javob to‘g‘ri — tasdiqlash' }).click();
  await card(1).locator('label.option-pick', { hasText: 'Yo‘q' }).click();
  await modal.locator('#imp-title').fill('Optika — skaner');
  const tomorrow = tashkent(new Date(Date.now() + 86_400_000)).date;
  await modal.locator('#imp-date').fill(tomorrow);
  await modal.locator('#imp-time').fill('09:00');
  await btn(tch, 'Testni saqlash').click();
  check(await visible(tch.getByText('09:00 da o‘zi ochiladi', { exact: false })), 'the AI-read test, confirmed, is scheduled for tomorrow 09:00');

  console.log('\nAt the start time the test opens by itself');
  await stu.goto(`${BASE}/app/exams`);
  await settle(stu);
  const startLink = stu.getByRole('link', { name: /Testni boshlash/ });
  const opened = await visible(startLink, Math.max(10_000, opensAtMs - Date.now() + 25_000));
  check(opened, 'student: «Testni boshlash» appears at the start time without reloading the page');
  await inspect(stu, 'exam-student-open-mobile');
  await startLink.first().click();
  await stu.waitForURL(/\/take$/);
  await settle(stu);
  check(await visible(stu.locator('.exam-take-bar .badge')), 'the timer is shown (from the server’s deadline)');
  const take = (n: number) => stu.locator('.question-take').nth(n);
  const choose = (n: number, text: string) => take(n).locator('label.option-pick', { hasText: text }).click();
  const shown = take(1).locator('img.question-image');
  await shown.scrollIntoViewIfNeeded();
  check(await imageShown(shown), 'the question picture is shown to the student during the test');
  await choose(0, 'Nyuton');
  await choose(1, 'Dinamometr');
  await stu.getByText('Saqlangan').first().waitFor({ timeout: 10_000 });

  // The internet goes away: the answer stays on the phone and goes when it is back.
  await stu.context().setOffline(true);
  await choose(2, 'a = v / t');
  check(await visible(stu.getByText('Internet yo‘q — javoblar shu qurilmada saqlandi', { exact: false })), 'offline: «javoblar shu qurilmada saqlandi»');
  const kept = await stu.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('m28.exam.'))
      .map((k) => JSON.parse(localStorage.getItem(k) ?? '{}')),
  );
  check(kept.length === 1 && kept[0].dirty === true && Object.keys(kept[0].answers).length === 3, 'offline: the three answers are kept on the device, marked unsent');
  await inspect(stu, 'exam-take-offline-mobile');
  await stu.context().setOffline(false);
  await stu.getByText('Saqlangan').first().waitFor({ timeout: 20_000 });
  const again = await must(stu, 'POST', `/api/exams/${examId}/start`);
  check(Object.keys(again.attempt.answers).length === 3, 'back online: the server has all three answers (the same attempt continues)');

  // The last answer is wrong on purpose; «Topshirish» is pressed without internet.
  await choose(3, 'metr');
  await stu.getByText('Saqlangan').first().waitFor({ timeout: 10_000 });
  await stu.context().setOffline(true);
  await btn(stu, 'Topshirish').click();
  // From the press on, the submit carries the answers: no separate save may start (it would race the submit — 409).
  const savesAfterSubmit: string[] = [];
  const onSave = (r: import('playwright').Request) => {
    if (r.method() === 'PUT' && /\/api\/exam-attempts\/[0-9a-f-]{36}\/answers$/.test(r.url())) savesAfterSubmit.push(r.url().replace(BASE, ''));
  };
  stu.on('request', onSave);
  check(await visible(stu.getByText('Test topshirilishi kutilmoqda', { exact: false })), 'offline submit: «Test topshirilishi kutilmoqda — aloqa tiklanishi bilan o‘zi yuboriladi»');
  await stu.context().setOffline(false);
  await stu.waitForURL(/\/app\/exam-attempts\//, { timeout: 30_000 });
  stu.off('request', onSave);
  check(savesAfterSubmit.length === 0, 'back online: only the submit is sent (it carries the answers) — no separate save racing it', savesAfterSubmit.join(', '));
  await settle(stu);
  const result = (await stu.locator('main').innerText()).replace(/\s+/g, ' ');
  check(result.includes('75%') && result.includes('To‘g‘ri: 3') && result.includes('Noto‘g‘ri: 1'), 'graded by the server: 3 of 4 = 75%, right 3, wrong 1', result.slice(0, 300));
  check(!(await stu.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('m28.exam.')))), 'after submitting nothing of the test stays on the device');
  await inspect(stu, 'exam-result-mobile');
  const resultNote = ((await must(stu, 'GET', '/api/notifications')).items as { kind: string; link: string | null }[]).find((n) => n.kind === 'exam.result');
  check(resultNote?.link === stu.url().replace(BASE, ''), '«Test natijasi» opens this result', JSON.stringify(resultNote));
  await stu.goto(`${BASE}/app/exams`);
  await settle(stu);
  check(await visible(stu.locator('article', { hasText: TITLE }).getByText('Topshirilgan')), 'student history: «Topshirilgan» with the result');

  console.log('\nThe teacher: who submitted, who did not, right and wrong');
  await tch.goto(`${BASE}/app/exams/${examId}`);
  await settle(tch);
  const board = (await tch.locator('main').innerText()).replace(/\s+/g, ' ');
  check(board.includes('1 / 2') && board.includes('Saidova Madina') && board.includes('Topshirmagan'), 'summary 1 / 2 submitted; Saidova Madina — «Topshirmagan»', board.slice(0, 500));
  const row = tch.locator('tr', { hasText: 'Ergashev Javohir' });
  const cells = (await row.innerText()).replace(/\s+/g, ' ');
  check(/\b3\b/.test(cells) && /\b1\b/.test(cells) && cells.includes('3 / 4'), 'Ergashev Javohir: right 3, wrong 1, 3 / 4 points', cells);
  await inspect(tch, 'exam-results-teacher-desktop');
  const samples = await fetchInfo(tch, '/namuna/test-namuna.docx');
  check(samples.status === 200 && samples.head.startsWith('PK'), 'the sample Word file downloads');
} catch (e) {
  check(false, 'run without an unexpected error', e instanceof Error ? (e.stack ?? e.message).slice(0, 800) : String(e));
} finally {
  await h.finish('Fayldan test E2E');
  await fake.close();
}
