/**
 * Live lessons, parents' meetings, recordings, the free Premium trial and location sharing — in a real
 * browser (Chromium with a fake camera and microphone, phone and desktop layouts), against the production
 * build and a THROWAWAY database. Accounts are prepared through the API; everything a person does goes
 * through the website.
 *
 *   E2E_BASE, E2E_ADMIN_LOGIN, E2E_ADMIN_PASSWORD (a school administrator)
 *   E2E_SMS_STANDIN — the local Eskiz stand-in (packages/core/src/testing/fake-sms.ts): accounts are
 *                     verified with the codes it "received"
 *   E2E_LIVEKIT_STANDIN — the local LiveKit stand-in (packages/core/src/testing/fake-livekit.ts); the server
 *                     runs with LIVEKIT_URL / LIVEKIT_API_URL pointing to it and TEST-ONLY key and secret
 *
 * What is real here: the website, the server, PostgreSQL, the browser's camera/microphone recording
 * (MediaRecorder), the upload in pieces, ffmpeg, the player and its byte ranges, the SMS codes, the
 * browser's geolocation. What is NOT: the media server — the stand-in checks the token the browser presents
 * and refuses the connection, so the room shows its honest «could not connect» state (a real LiveKit server
 * is needed for video; docs/LIVE.md).
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.E2E_BASE ?? 'http://localhost:4000';
const OUT = process.env.E2E_OUT ?? 'e2e/shots/live';
const {
  E2E_ADMIN_LOGIN: ADMIN_LOGIN,
  E2E_ADMIN_PASSWORD: ADMIN_PASSWORD,
  E2E_OWNER_LOGIN: OWNER_LOGIN,
  E2E_OWNER_PASSWORD: OWNER_PASSWORD,
  E2E_SMS_STANDIN: SMS,
  E2E_LIVEKIT_STANDIN: LK,
} = process.env;
// The platform owner gives the parent Premium for the location part (only the owner manages Premium — 2026-12-15).
if (!ADMIN_LOGIN || !ADMIN_PASSWORD || !OWNER_LOGIN || !OWNER_PASSWORD || !SMS || !LK)
  throw new Error('Set E2E_ADMIN_LOGIN, E2E_ADMIN_PASSWORD, E2E_OWNER_LOGIN, E2E_OWNER_PASSWORD, E2E_SMS_STANDIN, E2E_LIVEKIT_STANDIN');
mkdirSync(OUT, { recursive: true });

const NEW_PASSWORD = 'QaEfir-Yangi-2026';
/** TEST-ONLY: the school's common first password for students, and a student's own password after it. */
const COMMON_PASSWORD = 'TestOnly-Umumiy-2026';
const OWN_PASSWORD = 'TestOnly-Shaxsiy-77';
const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const passed = [];
const problems = [];
const check = (ok, label, detail = '') => {
  if (ok) passed.push(label);
  else problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${ok ? '✓' : '✗'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  return ok;
};
// The room's failed connection to the stand-in is expected and shown on the page; its console lines are not problems.
const EXPECTED_CONSOLE = /livekit|signal connection|websocket|\/rtc|could not establish|ConnectionError|NegotiationError/i;

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });

async function newPage(kind = 'desktop', extra = {}) {
  const ctx = await browser.newContext({ ...VIEWPORTS[kind], locale: 'uz-UZ', ...extra });
  const page = await ctx.newPage();
  await trackRequests(page);
  page.on('dialog', (d) => void d.accept(d.type() === 'prompt' ? 'E2E: sabab' : undefined));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource') && !EXPECTED_CONSOLE.test(m.text())) problems.push(`[console ${kind}] ${m.text().slice(0, 200)} @ ${page.url()}`);
  });
  page.on('pageerror', (e) => {
    if (!EXPECTED_CONSOLE.test(e.message)) problems.push(`[pageerror ${kind}] ${e.message.slice(0, 200)} @ ${page.url()}`);
  });
  page.on('response', (r) => {
    const probe = r.request().headers()['x-e2e-probe'] === '1';
    if (r.url().startsWith(BASE) && (r.status() >= 500 || (r.status() >= 400 && !probe && !page.__expect4xx))) problems.push(`[${r.status()} ${kind}] ${r.request().method()} ${r.url()}`);
  });
  return page;
}

async function api(page, method, url, body) {
  return page.evaluate(
    async ({ method, url, body }) => {
      const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-e2e-probe': '1', ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}) },
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    { method, url, body },
  );
}
async function must(page, method, url, body) {
  const r = await api(page, method, url, body);
  if (r.status >= 300) throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
async function login(page, user, password) {
  await page.goto(`${BASE}/login`);
  await page.fill('#login', user);
  await page.fill('#password', password);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/(app|change-password)/, { timeout: 15_000 });
  if (page.url().includes('change-password')) {
    await page.fill('#cur', password);
    await page.fill('#new', NEW_PASSWORD);
    await page.fill('#rep', NEW_PASSWORD);
    await page.click('form button[type=submit]');
    await page.waitForURL(/\/app$/, { timeout: 15_000 });
  }
}
async function settle(page) {
  await waitForQuiet(page);
  await page.waitForFunction(() => !document.querySelector('.skeleton'), null, { timeout: 10_000 }).catch(() => undefined);
}
async function shot(page, name) {
  await settle(page);
  // Nothing may stick out sideways (phone layouts). Same rule as smoke.mjs: an element wider than the viewport is fine
  // only inside an intentional scroller / clipping box that itself fits the viewport (e.g. the map's tile layer).
  const offenders = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue;
      if (getComputedStyle(el).position === 'fixed' && el.closest('[aria-hidden="true"], [inert]')) continue;
      let a = el.parentElement;
      let contained = false;
      while (a && a !== document.body && a !== document.documentElement) {
        if (getComputedStyle(a).overflowX !== 'visible' && a.getBoundingClientRect().right <= vw + 1) {
          contained = true;
          break;
        }
        a = a.parentElement;
      }
      if (!contained) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} right=${Math.round(r.right)}`);
    }
    return { vw, out: out.slice(0, 4) };
  });
  check(offenders.out.length === 0, `${name}: nothing overflows the screen width`, `vw=${offenders.vw}: ${offenders.out.join(', ')}`);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}
const seen = async (page, text, timeout = 10_000) => {
  try {
    await page.getByText(text, { exact: false }).first().waitFor({ timeout });
    return true;
  } catch {
    return false;
  }
};
/** The school's clock (Asia/Tashkent) `ms` from now: the date and HH:MM a person types. */
const schoolClock = (ms) => {
  const d = new Date(Date.now() + ms);
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(d),
    time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d),
  };
};
async function smsCode(phone) {
  for (let i = 0; i < 50; i++) {
    const { messages } = await (await fetch(`${SMS}/__test__/messages`)).json();
    const m = [...messages].reverse().find((x) => x.phone === phone);
    const code = m && /\b(\d{6})\b/.exec(m.text)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no SMS for ${phone}`);
}
async function verifyAccount(page, phone) {
  await page.goto(`${BASE}/app/profile`);
  await page.locator('#verify-phone').waitFor({ timeout: 10_000 });
  await page.fill('#verify-phone', phone.replace(/^998(\d\d)(\d{3})(\d\d)(\d\d)$/, '+998 $1 $2 $3 $4'));
  await page.getByRole('button', { name: 'SMS kod olish' }).click();
  await page.locator('#verify-code').waitFor({ timeout: 10_000 });
  await page.fill('#verify-code', await smsCode(phone));
  await page.getByRole('button', { name: 'Tasdiqlash', exact: true }).click();
  await page.getByText('Akkauntingiz SMS kod bilan tasdiqlangan').waitFor({ timeout: 10_000 });
}
const lkCalls = async () => (await (await fetch(`${LK}/__test__/calls`)).json()).calls;
const joinsFor = async (suffix) => (await lkCalls()).filter((c) => c.kind === 'join' && c.claims?.video?.room?.endsWith(suffix));

// The browser recorder exactly as the room uses it, for driving it with the fake camera (the room itself
// cannot connect without a media server).
const recorderBundle = (await build({ entryPoints: [join(ROOT, 'web/src/lib/recorder.js')], bundle: true, write: false, format: 'iife', globalName: 'M28Rec', logLevel: 'silent' })).outputFiles[0]
  .text;

try {
  // ======================================================== the school prepares accounts (API)
  const admin = await newPage();
  await login(admin, ADMIN_LOGIN, ADMIN_PASSWORD);
  const cls = (await must(admin, 'POST', '/api/admin/classes', { name: '10-A', gradeLevel: 10 })).item;
  const cls2 = (await must(admin, 'POST', '/api/admin/classes', { name: '10-B', gradeLevel: 10 })).item;
  const other = (await must(admin, 'POST', '/api/admin/classes', { name: '9-C', gradeLevel: 9 })).item;
  const subj = (await must(admin, 'POST', '/api/admin/subjects', { name: 'Fizika' })).item;
  const teacher = await must(admin, 'POST', '/api/admin/users', { role: 'teacher', login: 'live-teacher', fullName: 'Karimov Rustam' });
  const student = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'live-student', fullName: 'Aliyev Vali', classId: cls.id });
  const student2 = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'live-student2', fullName: 'Toshev Bek', classId: cls2.id });
  const outsider = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'live-outsider', fullName: 'Begona Bola', classId: other.id });
  const parent = await must(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'live-parent', fullName: 'Aliyeva Malika' });
  await must(admin, 'POST', '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id });
  await must(admin, 'POST', '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls2.id, subjectId: subj.id });
  await must(admin, 'PATCH', `/api/admin/classes/${cls.id}`, { homeroomTeacherId: teacher.user.id });
  check(true, 'administrator: classes 10-A and 10-B for one physics teacher (homeroom of 10-A), students and a parent');

  const tch = await newPage('desktop', { permissions: ['camera', 'microphone'] });
  await login(tch, 'live-teacher', teacher.temporaryPassword);
  const stu = await newPage('mobile', { permissions: ['geolocation'], geolocation: { latitude: 41.311081, longitude: 69.240562, accuracy: 12 } });
  await login(stu, 'live-student', student.temporaryPassword);
  const stu2 = await newPage('mobile');
  await login(stu2, 'live-student2', student2.temporaryPassword);
  const out = await newPage('mobile');
  await login(out, 'live-outsider', outsider.temporaryPassword);
  const par = await newPage('mobile', { permissions: ['camera', 'microphone'] });
  await login(par, 'live-parent', parent.temporaryPassword);

  // Verified accounts (SMS), the parent linked to the child.
  await verifyAccount(stu, '998901230011');
  await verifyAccount(par, '998901230011');
  const { code } = await must(admin, 'POST', `/api/admin/students/${student.user.id}/parent-code`);
  await must(par, 'POST', '/api/parent/link', { code });
  check(true, 'student and parent verified by SMS on the profile page; the parent linked with the school’s code');

  // ======================================================== the teacher plans a live lesson for 10-A and 10-B
  const soon = schoolClock(12 * 60_000);
  await tch.goto(`${BASE}/app`);
  await settle(tch);
  await tch.getByRole('link', { name: 'Jonli efir' }).first().click();
  await tch.waitForURL(/\/app\/live$/);
  await settle(tch);
  check(await seen(tch, 'Rejalashtirilgan jonli efir yo‘q'), 'teacher: the «Jonli efir» section in the menu (nothing planned yet)');
  await tch.getByRole('button', { name: 'Jonli efir rejalashtirish' }).click();
  const pressed = async (group, name) => (await tch.getByRole('group', { name: group }).getByRole('button', { name }).getAttribute('aria-pressed')) === 'true';
  check((await pressed('Jonli dars', 'Platformada jonli efir')) && (await pressed('Video manbasi', 'Videosiz')), 'teacher: the editor opens as a platform stream with no video to upload');
  await tch.fill('#ls-t', 'Yorug‘lik sinishi — jonli dars');
  await tch.fill('#ls-topic', 'Optika');
  await tch.fill('#ls-date', soon.date);
  await tch.fill('#ls-time', soon.time);
  await tch.getByLabel('10-B · Fizika').check();
  await shot(tch, 'lesson-editor-live-desktop');
  await tch.locator('.modal').getByRole('button', { name: 'Darsni joylash' }).click();
  check(await seen(tch, 'Dars joylandi'), 'teacher: a lesson streamed on the platform, for 10-A and also 10-B, on the school’s date and time');
  const lessons = await must(tch, 'GET', '/api/lessons?scope=upcoming');
  const lesson = lessons.items.find((l) => l.title.startsWith('Yorug‘lik sinishi'));
  check(lesson?.liveMode === 'platform' && /10-B/.test(lesson.extraAudience ?? ''), 'the lesson is saved as a platform stream with the extra class', JSON.stringify(lesson ?? {}).slice(0, 200));
  check(await seen(tch, 'Yorug‘lik sinishi — jonli dars'), 'teacher: the planned stream is listed under «Jonli efir»');
  await shot(tch, 'live-section-teacher-desktop');

  // Who sees it: both classes' students; another class does not.
  const seenBy = async (page) => (await must(page, 'GET', '/api/lessons?scope=upcoming')).items.some((l) => l.id === lesson.id);
  check((await seenBy(stu)) && (await seenBy(stu2)), 'students of 10-A and 10-B see the lesson');
  check(!(await seenBy(out)), 'a student of another class (9-C) does not see it');

  await stu.goto(`${BASE}/app/live`);
  await settle(stu);
  check(await seen(stu, 'Yorug‘lik sinishi — jonli dars'), 'student: the stream is in their «Jonli efir» section');
  await shot(stu, 'live-section-student-mobile');

  // Before the stream: an honest waiting state for the student.
  await stu.goto(`${BASE}/app/lessons/${lesson.id}`);
  await settle(stu);
  check(await seen(stu, 'Dars hali boshlanmadi'), 'student: «Dars hali boshlanmadi» before the teacher goes on air');
  await shot(stu, 'lesson-waiting-mobile');

  // ======================================================== the teacher goes on air
  await tch.goto(`${BASE}/app/lessons/${lesson.id}`);
  await settle(tch);
  await shot(tch, 'lesson-before-air-desktop');
  await tch.locator('.lesson-stage-empty').getByRole('button', { name: 'Efirni boshlash' }).click();
  check(await seen(tch, 'Jonli efirga ulanib bo‘lmadi', 20_000), 'teacher: the room opens and says honestly it cannot reach the media server (stand-in)');
  await shot(tch, 'live-room-no-media-desktop');
  let hostJoin = (await joinsFor(`.lesson.${lesson.id}`)).find((c) => c.claims.sub === teacher.user.id);
  check(
    Boolean(hostJoin?.claims?.video?.roomAdmin && hostJoin.claims.video.canPublish),
    'the browser presented the teacher’s signed host token (publish, room admin) to the LiveKit address',
    JSON.stringify(hostJoin?.claims ?? null),
  );
  check(JSON.parse(hostJoin?.claims?.metadata ?? '{}').liveRole === 'host', 'the token says «host»');

  // The student's open page switches by itself and the student enters as a viewer.
  // (The open page opens the room by itself; «Jonli darsga kirish» is there when it did not.)
  const switched = await Promise.race([seen(stu, 'Dars jonli efirda', 20_000), seen(stu, 'Jonli efirga ulanib bo‘lmadi', 20_000)]);
  check(switched, 'student: the open lesson page switches to the stream at once (live event)');
  const enterBtn = stu.getByRole('button', { name: 'Jonli darsga kirish' });
  if (await enterBtn.isVisible().catch(() => false)) await enterBtn.click();
  check(await seen(stu, 'Jonli efirga ulanib bo‘lmadi', 20_000), 'student: enters the room (no media server here → honest message)');
  const viewer = (await joinsFor(`.lesson.${lesson.id}`)).find((c) => c.claims.sub === student.user.id);
  check(
    viewer && viewer.claims.video.canPublish === false && viewer.claims.video.canSubscribe === true,
    'the student’s token: watch only (no camera, no microphone)',
    JSON.stringify(viewer?.claims ?? null),
  );
  await shot(stu, 'live-room-student-mobile');
  // The parent is told that only students watch.
  await par.goto(`${BASE}/app/lessons/${lesson.id}`);
  await settle(par);
  check(await seen(par, 'Jonli darsni shu dars o‘quvchilari ko‘radi'), 'parent: told that only the lesson’s students watch the stream');
  par.__expect4xx = true;
  const parentJoin = await api(par, 'POST', `/api/lessons/${lesson.id}/live/join`);
  par.__expect4xx = false;
  check(parentJoin.status === 403 && parentJoin.data?.error?.code === 'students_only', 'the server refuses a parent’s join', `${parentJoin.status}`);
  out.__expect4xx = true;
  const outJoin = await api(out, 'POST', `/api/lessons/${lesson.id}/live/join`);
  out.__expect4xx = false;
  check(outJoin.status === 404, 'the server refuses another class’s student', `${outJoin.status}`);

  // ======================================================== recording on the teacher's device (fake camera and microphone)
  await tch.evaluate(recorderBundle);
  const rec = await tch.evaluate(async (id) => {
    const media = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: true });
    const [v] = media.getVideoTracks();
    const [a] = media.getAudioTracks();
    const r = new window.M28Rec.LiveRecorder({ startUrl: `/api/lessons/${id}/recordings`, getMain: () => v, getAudio: () => [a] });
    const started = await r.start();
    await new Promise((res) => setTimeout(res, 8000));
    const res = await r.stop();
    const saved = await r.finish(true);
    for (const t of media.getTracks()) t.stop();
    return { mime: window.M28Rec.pickRecordingMime(), id: started.id, bytes: res.bytes, durationSec: res.durationSec, error: res.error?.message ?? null, status: saved.status };
  }, lesson.id);
  check(rec.bytes > 50_000 && !rec.error && rec.status === 'processing', 'teacher’s browser: 8 s recorded with MediaRecorder and uploaded in pieces while on air', JSON.stringify(rec));
  let ready = null;
  for (let i = 0; i < 120 && !ready; i++) {
    const items = (await must(tch, 'GET', `/api/lessons/${lesson.id}/recordings`)).items;
    ready = items.find((x) => x.id === rec.id && x.status === 'ready');
    if (!ready) await new Promise((r) => setTimeout(r, 1000));
  }
  check(Boolean(ready && ready.hasSd && ready.durationSec >= 5), 'server: made playable by ffmpeg (H.264 MP4) with a 360p copy', JSON.stringify(ready ?? {}).slice(0, 200));

  // The teacher ends the stream from the lessons list.
  await tch.goto(`${BASE}/app/lessons`);
  await settle(tch);
  await tch.locator('.lesson-card', { hasText: 'Yorug‘lik sinishi' }).getByRole('button', { name: 'Efirni tugatish' }).click();
  check(await seen(tch, 'Efir tugatildi'), 'teacher: «Efirni tugatish» ends it for everyone');
  const deleted = (await lkCalls()).find((c) => c.kind === 'api' && c.path.endsWith('/DeleteRoom') && c.body?.room?.endsWith(`.lesson.${lesson.id}`));
  check(Boolean(deleted?.claims), 'the server closed the room on the LiveKit address (signed API call)');

  // ======================================================== the student watches the recording; Premium and the free trial
  await stu.goto(`${BASE}/app/lessons/${lesson.id}`);
  await settle(stu);
  check(await seen(stu, 'Efir yozuvi'), 'student: the stream’s recording is on the lesson page');
  check(await seen(stu, 'Standart sifatda ko‘ryapsiz'), 'student without Premium: the standard copy, with the way to Premium');
  const src = await stu.locator('video').first().getAttribute('src');
  check(src?.includes(`/api/recordings/${rec.id}/file?q=sd`), 'the player plays the 360p copy', src ?? '');
  await stu.evaluate(() => document.querySelector('video').play());
  await stu.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 2, null, { timeout: 20_000 });
  await stu.evaluate(() => document.querySelector('video').pause());
  await shot(stu, 'recording-free-mobile');
  let views = [];
  for (let i = 0; i < 20 && !views.length; i++) {
    views = (await must(tch, 'GET', `/api/recordings/${rec.id}/views`)).items;
    if (!views.length) await new Promise((r) => setTimeout(r, 500));
  }
  check(views[0]?.userId === student.user.id && views[0].watchedSec >= 1, 'teacher: sees that the student watched and for how long', JSON.stringify(views));
  stu.__expect4xx = true;
  const hq = await stu.evaluate(async (u) => (await fetch(u)).status, `/api/recordings/${rec.id}/file?q=hq`);
  stu.__expect4xx = false;
  check(hq === 402, 'the server refuses high quality without Premium (402)', String(hq));

  await stu.goto(`${BASE}/app/premium`);
  await settle(stu);
  check(await seen(stu, '3 kun Premium — bepul'), 'student: the free 3-day trial is offered once');
  await shot(stu, 'premium-trial-mobile');
  await stu.getByRole('button', { name: 'Bepul sinovni boshlash' }).click();
  check(await seen(stu, 'Bepul sinov boshlandi'), 'student: the trial starts (no card, ends by itself)');
  const sub = await must(stu, 'GET', '/api/me/subscription');
  check(sub.premium.active && sub.premium.source === 'trial' && sub.trial.available === false, 'the server: Premium from the trial, not available again', JSON.stringify(sub.premium));
  await stu.goto(`${BASE}/app/lessons/${lesson.id}`);
  await settle(stu);
  check(await stu.getByRole('button', { name: 'Yuqori sifat' }).isVisible(), 'with the trial: high quality to choose');
  check(await stu.getByRole('link', { name: 'Saqlab olish' }).isVisible(), 'with the trial: «Saqlab olish» (download)');
  await shot(stu, 'recording-premium-mobile');

  // ======================================================== parents' meeting: invitation, answers
  const tomorrow = schoolClock(86_400_000);
  await tch.goto(`${BASE}/app/meetings`);
  await settle(tch);
  await tch.getByRole('button', { name: 'Ota-onalar majlisi' }).click();
  await tch.fill('#mt-t', 'Chorak yakunlari');
  await tch.fill('#mt-d', tomorrow.date);
  await tch.fill('#mt-time', '18:00');
  await tch.getByLabel(/Majlis yozib olinadi/).check();
  await shot(tch, 'meeting-editor-desktop');
  await tch.getByRole('button', { name: 'Majlis belgilash' }).click();
  check(await seen(tch, 'ota-onaga taklif yuborildi'), 'teacher (homeroom): «Ota-onalar majlisi» — class, day, time, topic; the class’s linked parents invited');
  await tch.waitForURL(/\/app\/meetings\/[0-9a-f-]{36}$/);
  const meetingId = tch.url().split('/').pop();
  check(await seen(tch, 'Aliyeva Malika'), 'teacher: the invited parent is listed with «Javob bermagan»');
  const notes = await must(par, 'GET', '/api/notifications?limit=20');
  const invite = notes.items.find((n) => n.kind === 'meeting.invite');
  check(
    Boolean(invite?.body.includes('Sinf: 10-A') && invite.body.includes('18:00') && invite.body.includes('Chorak yakunlari')),
    'parent: the invitation names the class, the time and the topic',
    invite?.body ?? '',
  );

  await par.goto(`${BASE}/app/meetings`);
  await settle(par);
  check(await seen(par, 'Chorak yakunlari'), 'parent: sees the meeting');
  await par.getByRole('button', { name: 'Qatnashaman' }).first().click();
  check(await seen(par, 'Javobingiz qayd etildi: Qatnashaman'), 'parent: «Qatnashaman» recorded');
  check((await must(par, 'GET', `/api/meetings/${meetingId}`)).myRsvp === 'going', 'the server: the parent’s answer is stored');
  await shot(par, 'meetings-parent-mobile');
  await tch.reload();
  await settle(tch);
  check(await tch.locator('.invite-table').getByText('Qatnashaman').isVisible(), 'teacher: the answer appears in the list');
  await shot(tch, 'meeting-host-desktop');

  // ======================================================== a meeting starting now: auto-opened, consent, speaker
  const now = schoolClock(10 * 60_000);
  await tch.goto(`${BASE}/app/meetings`);
  await settle(tch);
  await tch.getByRole('button', { name: 'Ota-onalar majlisi' }).click();
  await tch.fill('#mt-t', 'Shoshilinch majlis');
  await tch.fill('#mt-d', now.date);
  await tch.fill('#mt-time', now.time);
  await tch.getByLabel(/Majlis yozib olinadi/).check();
  await tch.getByRole('button', { name: 'Majlis belgilash' }).click();
  await tch.waitForURL(/\/app\/meetings\/[0-9a-f-]{36}$/);
  const liveId = tch.url().split('/').pop();
  await par.goto(`${BASE}/app/meetings/${liveId}`);
  await settle(par);
  check(await seen(par, 'Majlis hali boshlanmagan'), 'parent: the meeting page waits for the start');
  await tch.getByRole('button', { name: 'Majlisni boshlash' }).click();
  check(await seen(tch, 'Jonli efirga ulanib bo‘lmadi', 20_000), 'teacher: «Majlisni boshlash» opens the room (stand-in: honest message)');
  // The parent's open page opens it by itself — first asking about the announced recording.
  check(await seen(par, 'Majlis yozib olinmoqda', 20_000), 'parent: the page opens by itself and asks for consent to the announced recording');
  await shot(par, 'meeting-consent-mobile');
  await par.getByRole('button', { name: 'Roziman — gapira olaman' }).click();
  check(await seen(par, 'Jonli efirga ulanib bo‘lmadi', 20_000), 'parent: enters the room');
  const speaker = (await joinsFor(`.meeting.${liveId}`)).find((c) => c.claims.sub === parent.user.id);
  check(
    speaker?.claims?.video?.canPublish === true && JSON.stringify(speaker.claims.video.canPublishSources) === '["microphone","camera"]',
    'the parent’s token after consent: may speak (microphone, camera), no screen sharing',
    JSON.stringify(speaker?.claims ?? null),
  );
  hostJoin = (await joinsFor(`.meeting.${liveId}`)).find((c) => c.claims.sub === teacher.user.id);
  check(Boolean(hostJoin?.claims?.video?.roomAdmin), 'the teacher’s meeting token: host');
  await must(tch, 'POST', `/api/meetings/${liveId}/end`);
  check((await must(par, 'GET', `/api/meetings/${liveId}`)).status === 'ended', 'the meeting ended');

  // ======================================================== location sharing: request, consent (starts it), always visible, only a parent stops it
  const premiumOwner = await newPage('desktop');
  await login(premiumOwner, OWNER_LOGIN, OWNER_PASSWORD);
  await must(premiumOwner, 'POST', `/api/platform/premium/users/${parent.user.id}/grant`, { duration: { months: 1 }, reason: 'E2E: joylashuv sinovi', opKey: randomUUID(), foundBy: 'user_id' });
  await premiumOwner.close();
  await par.goto(`${BASE}/app/child/${student.user.id}`);
  await settle(par);
  await par.getByRole('tab', { name: 'Joylashuv' }).click();
  await par.getByRole('button', { name: 'Rozilik so‘rash' }).click();
  check(await seen(par, 'So‘rov farzandingizga yuborildi'), 'parent: asks the child for permission to see the location');
  await stu.goto(`${BASE}/app`);
  await settle(stu);
  check(await seen(stu, 'Joylashuv so‘rovi: «Ota-onam joylashuvimni ko‘rishiga ruxsat berish»'), 'student: an unanswered request shows on every page');
  await stu.goto(`${BASE}/app/profile`);
  await settle(stu);
  check(await seen(stu, 'joylashuvingizni ko‘rishni so‘radi'), 'student: the request is on the profile page');
  check(await seen(stu, 'Ota-onam joylashuvimni ko‘rishiga ruxsat berish'), 'student: it reads «Ota-onam joylashuvimni ko‘rishiga ruxsat berish»');
  await stu.getByRole('button', { name: 'Roziman' }).click();
  check(await seen(stu, 'ga ulashilmoqda —'), 'student: accepting starts the sharing and says so');
  check(await seen(stu, 'doimiy, faqat ota-onangiz to‘xtatadi'), 'student: it is on without an end — only a parent stops it');
  let pos = null;
  for (let i = 0; i < 30 && !pos; i++) {
    pos = (await must(par, 'GET', `/api/parent/children/${student.user.id}/location`)).position;
    if (!pos) await new Promise((r) => setTimeout(r, 500));
  }
  check(pos?.live === true && Math.abs(pos.lat - 41.311081) < 0.001 && pos.source === 'web', 'the browser’s position reaches the parent, live', JSON.stringify(pos));
  check(
    (await seen(stu, 'Oxirgi yuborilgan joylashuv: hozirgina')) && !(await seen(stu, 'Hozir joylashuv yuborilmayapti', 1500)),
    'student: the profile card shows the point just sent (no stale «yuborilmayapti»)',
  );
  await stu.goto(`${BASE}/app/grades`);
  await settle(stu);
  check(await seen(stu, 'ga ulashilmoqda —'), 'student: the sharing strip stays visible on other pages');
  await shot(stu, 'location-sharing-banner-mobile');
  await par.goto(`${BASE}/app/child/${student.user.id}`);
  await settle(par);
  await par.getByRole('tab', { name: 'Joylashuv' }).click();
  // Since 2026-12-15 the time is the phone's own fix time («Telefon olgan vaqt»), not when the server got it.
  check(await seen(par, 'Telefon olgan vaqt'), 'parent: sees the point with its time');
  await shot(par, 'location-parent-mobile');
  check((await stu.getByRole('button', { name: 'To‘xtatish', exact: true }).count()) === 0, 'student: no «To‘xtatish» for the child (parent control)');
  await par.getByRole('button', { name: 'Ulashishni to‘xtatish' }).click();
  check(await seen(par, 'Ulashish to‘xtatildi — farzandingizga xabar berildi'), 'parent: «Ulashishni to‘xtatish» pauses it at once');
  check((await must(par, 'GET', `/api/parent/children/${student.user.id}/location`)).position === null, 'the parent no longer sees the point (deleted)');
  await stu.goto(`${BASE}/app/profile`);
  await settle(stu);
  check(await seen(stu, 'uni faqat ota-onangiz qayta yoqadi'), 'student: sees that the parent paused it');
  const staffSees = await api(tch, 'GET', `/api/parent/children/${student.user.id}/location`);
  check(staffSees.status === 403, 'a teacher cannot see a child’s location', String(staffSees.status));

  // ======================================================== the administrator: live video status and keeping periods
  await admin.goto(`${BASE}/app/school`);
  await settle(admin);
  check(await admin.locator('#rec-settings-title').isVisible(), 'administrator: «Jonli efir va yozuvlar» settings');
  check(await seen(admin, 'ishlayapti'), 'administrator: the live-video server answers (signed health call to the stand-in)');
  await admin.fill('#rec-lesson', '30');
  await admin.getByRole('button', { name: 'Muddatlarni saqlash' }).click();
  check(await seen(admin, 'Yozuvlarni saqlash muddati yangilandi'), 'administrator: recordings of lessons kept 30 days from now on');
  await shot(admin, 'admin-live-settings-desktop');

  // ======================================================== the administrator: students' logins and the common first password
  const jasurA = await must(admin, 'POST', '/api/admin/users', { role: 'student', fullName: 'Qobilov Jasur Anvarovich' });
  const jasurB = await must(admin, 'POST', '/api/admin/users', { role: 'student', fullName: 'Qobilov Jasur' });
  check(
    jasurA.user.login === 'qobilov.jasur' && jasurB.user.login === 'qobilov.jasur2',
    'namesakes get «familiya.ism» logins until the school chooses otherwise',
    `${jasurA.user.login}, ${jasurB.user.login}`,
  );
  await admin.reload();
  await settle(admin);
  check(await admin.locator('#student-accounts-title').isVisible(), 'administrator: «O‘quvchilar: login va boshlang‘ich parol» card');
  await admin.getByRole('button', { name: 'ism.familiya', exact: true }).click();
  check(await seen(admin, 'Yangi loginlar endi «rustam.esanov» ko‘rinishida'), 'administrator: new logins become «ism.familiya»');
  await admin.fill('#student-pass', COMMON_PASSWORD);
  await admin.getByRole('button', { name: 'Parolni saqlash' }).click();
  check(await seen(admin, 'Umumiy boshlang‘ich parol saqlandi'), 'administrator: the common first password is saved');
  check(await seen(admin, 'o‘rnatilgan'), 'the card shows it as set');
  check(!(await admin.content()).includes(COMMON_PASSWORD), 'the page never shows the password once saved');
  await admin.getByRole('button', { name: 'Ularga qo‘llash' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Qo‘llash' }).click();
  check(await seen(admin, 'ta o‘quvchiga qo‘llandi'), 'administrator: applied to the students who have not signed in yet');
  check(await seen(admin, 'jasur.qobilov2'), 'the renamed logins are listed (the namesake gets 2)');
  await shot(admin, 'admin-student-accounts-desktop');
  const adminPhone = await newPage('mobile');
  await login(adminPhone, ADMIN_LOGIN, ADMIN_PASSWORD);
  await adminPhone.goto(`${BASE}/app/school`);
  await settle(adminPhone);
  await adminPhone.locator('#student-accounts-title').scrollIntoViewIfNeeded();
  check(await adminPhone.getByRole('button', { name: 'Ularga qo‘llash' }).isVisible(), 'administrator (phone): the card fits and works on a phone');
  await shot(adminPhone, 'admin-student-accounts-mobile');
  await adminPhone.context().close();
  const jasur = (await must(admin, 'GET', '/api/admin/users?q=Qobilov&role=student')).items.find((u) => u.fullName === 'Qobilov Jasur');
  check(/^jasur\.qobilov2?$/.test(jasur?.login ?? ''), 'the student’s login is now «ism.familiya»', jasur?.login);

  const first = await newPage('mobile');
  await first.goto(`${BASE}/login`);
  await first.fill('#login', jasur.login);
  await first.fill('#password', COMMON_PASSWORD);
  await first.click('form button[type=submit]');
  await first.waitForURL(/change-password/, { timeout: 15_000 });
  check(first.url().includes('change-password'), 'student: the common password opens only the password change');
  first.__expect4xx = true;
  await first.fill('#cur', COMMON_PASSWORD);
  await first.fill('#new', COMMON_PASSWORD);
  await first.fill('#rep', COMMON_PASSWORD);
  await first.click('form button[type=submit]');
  check(await seen(first, 'Yangi parol eskisidan farq qilishi kerak'), 'student: cannot keep the common password as their own');
  first.__expect4xx = false;
  await first.fill('#new', OWN_PASSWORD);
  await first.fill('#rep', OWN_PASSWORD);
  await first.click('form button[type=submit]');
  await first.waitForURL(/\/app$/, { timeout: 15_000 });
  check(first.url().endsWith('/app'), 'student: sets their own password and enters');
  await shot(first, 'student-first-sign-in-mobile');
  await first.context().close();
  // Back to the defaults.
  await must(admin, 'DELETE', '/api/admin/settings/student-accounts/password');
  await must(admin, 'PUT', '/api/admin/settings/student-accounts/login-style', { loginStyle: 'familiya.ism' });
} catch (e) {
  problems.push(`crash: ${e?.stack ?? e}`);
  console.error(e);
} finally {
  await browser.close();
}

console.log(`\n${passed.length} passed, ${problems.length} problems`);
for (const p of problems) console.log(`  ✗ ${p}`);
process.exit(problems.length ? 1 : 0);
