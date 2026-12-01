/**
 * Every page of the menu, for every role, on a computer and on a phone — against the production build
 * (server/dist + web/dist) and a THROWAWAY database the harness drops and recreates (its name must contain "e2e"):
 * the administrator, a teacher, a pupil, a parent (linked to the pupil) and the platform owner open each link of
 * their menu; each page must open without a crash screen («Sahifada xatolik yuz berdi»), without being sent away
 * (a menu link that redirects is a broken link), with a heading, without horizontal overflow, console errors or
 * unexpected 4xx/5xx answers (the harness counts those). Desktop in the light theme, phone in the dark one.
 *
 *   E2E_CRAWL_DB=postgres://postgres@localhost:5432/maktab28_crawl_e2e npx tsx e2e/crawl.mts
 *
 * Every name and password is invented TEST-ONLY data in the throwaway database.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_CRAWL_DB ?? 'postgres://postgres@localhost:5432/maktab28_crawl_e2e';
const ADMIN_PASSWORD = 'CrawlE2eDirektor2026'; // throwaway database only
const NEW_PASSWORD = 'CrawlYangiParol2026';
const OWNER_PASSWORD = 'CrawlE2eEgasi2026';

const h = await createHarness({
  root: ROOT,
  db: DB,
  out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/crawl'),
  adminPassword: ADMIN_PASSWORD,
  newPassword: NEW_PASSWORD,
  extraEnv: { SUPER_ADMIN_LOGIN: 'platforma', SUPER_ADMIN_PASSWORD: OWNER_PASSWORD, SUPER_ADMIN_NAME: 'Platforma egasi' },
});
const { BASE, check, newPage, login, firstLogin, settle, inspect } = h;
type Page = Awaited<ReturnType<typeof newPage>>;

const post = (page: Page, url: string, body: unknown) =>
  page.evaluate(
    async ({ u, b }) => {
      const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-m28-csrf': '1', 'x-e2e-probe': '1' }, body: JSON.stringify(b) });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    { u: url, b: body },
  );

/** The menu's links (the sidebar is in the page on a phone too, closed). */
const menuLinks = (page: Page) =>
  page.evaluate(() => [...new Set([...document.querySelectorAll<HTMLAnchorElement>('.sidebar a[href^="/app"]')].map((a) => a.getAttribute('href') ?? ''))].filter(Boolean));

async function crawl(role: string, page: Page, kind: string) {
  await page.goto(`${BASE}/app`);
  await settle(page);
  const links = await menuLinks(page);
  check(links.length > 0, `${role} ${kind}: the menu has links`, String(links.length));
  for (const href of links) {
    await page.goto(`${BASE}${href}`);
    await settle(page);
    const path = new URL(page.url()).pathname;
    const where = `${role} ${kind} ${href}`;
    check(path === href || path.startsWith(`${href}/`), `${where}: opens (not sent away)`, path);
    check((await page.getByText('Sahifada xatolik yuz berdi').count()) === 0, `${where}: no crash screen`);
    check((await page.locator('main h1, main h2').count()) > 0, `${where}: has a heading`);
    await inspect(page, `${role}-${kind}-${href.replace(/^\/app\/?/, '').replace(/\//g, '-') || 'home'}`);
  }
}

try {
  await h.start();
  console.log('\nA class, a teacher, a pupil and a parent (TEST-ONLY)');
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', ADMIN_PASSWORD);
  const cls = (await post(admin, '/api/admin/classes', { name: '7-A', gradeLevel: 7 })).json.item;
  const math = (await post(admin, '/api/admin/subjects', { name: 'Matematika' })).json.item;
  const mk = async (role: string, fullName: string, extra: Record<string, unknown> = {}) => (await post(admin, '/api/admin/users', { role, fullName, ...extra })).json;
  const teacher = await mk('teacher', 'Rahimov Anvar Karimovich');
  const student = await mk('student', 'Aliyev Vali', { classId: cls.id });
  const parent = await mk('parent', 'Aliyeva Malika');
  check((await post(admin, '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: math.id })).status === 201, 'the teacher teaches mathematics in 7-A');
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  await db.query(`insert into parent_links (school_id, parent_id, student_id, via) select school_id, $1, $2, 'import' from users where id = $1`, [parent.user.id, student.user.id]);
  await db.end();

  console.log('\nAdministrator');
  await crawl('admin', admin, 'desktop');
  const adminPhone = await newPage('mobile', 'dark');
  await login(adminPhone, 'direktor', ADMIN_PASSWORD);
  await crawl('admin', adminPhone, 'phone');

  for (const [role, u] of [
    ['teacher', teacher],
    ['student', student],
    ['parent', parent],
  ] as const) {
    console.log(`\n${role}`);
    const d = await newPage('desktop', 'light');
    await firstLogin(d, u.user.login, u.temporaryPassword);
    await crawl(role, d, 'desktop');
    const p = await newPage('mobile', 'dark');
    await login(p, u.user.login, NEW_PASSWORD);
    await crawl(role, p, 'phone');
  }

  console.log('\nPlatform owner');
  const owner = await newPage('desktop', 'light');
  await login(owner, 'platforma', OWNER_PASSWORD);
  await crawl('owner', owner, 'desktop');
  const ownerPhone = await newPage('mobile', 'dark');
  await login(ownerPhone, 'platforma', OWNER_PASSWORD);
  await crawl('owner', ownerPhone, 'phone');
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Crawl E2E');
}
