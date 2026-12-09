/**
 * npm run env:yangila -- PAPKA [--faqat-korsat] [--loyiha LOYIHA]
 *
 * Brings the settings of another copy of the .env files (PAPKA/.env, PAPKA/server/.env, PAPKA/bot/.env —
 * an unpacked archive, an older copy of the project) into this project's .env files without replacing
 * them: only the values are written in place, everything else (other settings, comments) stays, an
 * empty value never erases one, the current files are copied to data/env-backups/<time>/ first.
 * Prints setting NAMES only — never a value. The rules: scripts/lib/env-merge.mjs.
 *
 *   --faqat-korsat   shows what would change, writes nothing (also --dry-run)
 *   --loyiha DIR     another project folder instead of this one (e.g. the separate website or bot package)
 *
 * Exit code 0 done (or nothing to do) · 1 nothing written: wrong folder, a value that cannot be written
 * intact, or the change would leave the website and the bots with different values of a setting they share.
 */
import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { conflictText, ROOT } from './lib/common.mjs';
import { applyPlan, MergeError, planMerge, sourceRoot } from './lib/env-merge.mjs';

const COLOR = !process.env.NO_COLOR && Boolean(process.stdout.isTTY || process.env.MSYSTEM || process.env.FORCE_COLOR);
const paint = (code, text) => (COLOR ? `\x1b[${code}m${text}\x1b[0m` : text);
const out = (line = '') => console.log(line);

function report(project, planned, written, backup) {
  const will = (done, todo) => (written ? done : todo);
  for (const p of planned.plan) {
    if (p.action === 'no-program') out(`${p.rel} — bu paketda ${p.program === 'bot' ? 'bot' : 'sayt'} yo‘q, o‘tkazib yuborildi`);
    else if (p.action === 'not-needed') out(`${p.rel} — ${will('yaratilmadi', 'yaratilmaydi')}: undagi ${p.count} ta qiymat dasturlarga boshqa fayldan allaqachon yetadi`);
    else if (p.action === 'create') {
      out(`${p.rel} — ${paint(32, will('yaratildi', 'yaratiladi'))} (${p.count} ta sozlama)`);
      if (p.commentedSample) out(`   ${paint(33, '!')} namunadagi DATABASE_URL (USER:PASSWORD) # bilan yopildi`);
    } else {
      out(`${p.rel}${p.action === 'same' ? ' — o‘zgarish yo‘q' : ''}`);
      if (p.updated.length) out(`   ${paint(32, '✓')} ${will('yangilandi', 'yangilanadi')}: ${p.updated.join(', ')}`);
      if (p.added.length) out(`   ${paint(32, '✓')} ${will('qo‘shildi', 'qo‘shiladi')}: ${p.added.join(', ')}`);
      if (p.unchanged.length) out(`   — o‘zgarmadi: ${p.unchanged.length} ta`);
      if (p.kept.length) out(`   — manbada bo‘sh, bu yerdagi qiymat saqlandi: ${p.kept.join(', ')}`);
      if (p.sample.length) out(`   ${paint(33, '!')} namunadagi qiymat olib kirilmadi: ${p.sample.join(', ')}`);
      if (p.commentedSample) out(`   ${paint(33, '!')} namunadagi DATABASE_URL (USER:PASSWORD) # bilan yopildi — ./sayt.sh va npm run start unda to‘xtardi`);
    }
  }
  if (backup) out(`\nOldingi nusxalar: ${relative(project, backup).replaceAll('\\', '/')}/`);
  out('');
  if (planned.conflicts.length === 0) out(`${paint(32, '✓')} Fayllar orasida zid qiymat yo‘q`);
  for (const c of planned.conflicts) out(`${c.split ? paint(31, '✗') : paint(33, '!')} ${conflictText(c)}`);
}

function main(argv) {
  const args = [...argv];
  const dryRun = args.some((a) => a === '--faqat-korsat' || a === '--dry-run');
  let project = ROOT;
  const at = args.indexOf('--loyiha');
  if (at >= 0) {
    if (!args[at + 1]) throw new MergeError('--loyiha dan keyin loyiha papkasini yozing');
    project = resolve(args[at + 1]);
    args.splice(at, 2);
  }
  const folder = args.find((a) => !a.startsWith('-'));
  const help = args.includes('--help') || args.includes('-h');
  if (!folder || help) {
    out('Foydalanish: npm run env:yangila -- PAPKA [--faqat-korsat]');
    out('  PAPKA ichidagi .env, server/.env, bot/.env (bittasi ham yetadi) qiymatlari shu loyihaning .env');
    out('  fayllariga yoziladi; boshqa sozlamalar va izohlar saqlanadi, avval nusxa olinadi (data/env-backups).');
    return help ? 0 : 1;
  }
  const given = resolve(folder);
  if (!existsSync(given)) throw new MergeError(`papka topilmadi: ${folder}`);
  if (given === resolve(project)) throw new MergeError('bu loyihaning o‘z papkasi — sozlamalar olinadigan boshqa papkani yozing');
  const from = sourceRoot(given);
  if (!from) throw new MergeError(`${folder} ichida .env, server/.env yoki bot/.env topilmadi`);
  out(paint(1, `\n28-Global maktab — sozlamalarni olib kirish${dryRun ? ' (faqat ko‘rsatish — hech narsa yozilmaydi)' : ''}`));
  out(`Manba:  ${from}\nLoyiha: ${project}\n`);
  const planned = planMerge(project, from);
  if (planned.plan.length === 0) throw new MergeError(`${folder} ichida bu loyiha uchun fayl yo‘q`);
  if (planned.newSplits.length) {
    report(project, planned, false, null);
    out(paint(31, `\nHech narsa yozilmadi: ${planned.newSplits.map((c) => c.key).join(', ')} sayt va botda har xil bo‘lib qolardi. Manbadagi fayllarda bir xil qiling va qayta bering.`));
    return 1;
  }
  const backup = dryRun ? null : applyPlan(project, planned);
  report(project, planned, !dryRun, backup);
  out(`\nHech qanday qiymat ekranga chiqarilmadi.${dryRun ? '' : ' O‘zgarishlar dasturlar qayta ishga tushganda kuchga kiradi. Tekshirish: npm run tekshir'}`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(paint(31, `✗ ${err instanceof Error ? err.message : err}`));
  process.exitCode = 1;
}
