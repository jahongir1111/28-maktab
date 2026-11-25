/**
 * Bootstrap the first administrator (no default accounts exist).
 *   npm run create-admin -- --login direktor --name "Ism Familiya" [--phone +998…]
 *   npm run create-admin -- --exists        is there an active administrator already?
 *
 * The password comes from, in this order: `--password-stdin` (one line on standard input, as
 * ./sayt.sh passes it — pipes are never rewritten by Git Bash, unlike arguments and environment
 * values that look like paths), the ADMIN_PASSWORD environment variable, or a hidden prompt when
 * the program runs in an interactive terminal. Git Bash on Windows (mintty) does not give
 * programs started through npm a terminal, so there bash's own `read -s` asks for it.
 *
 * Exit codes: 0 done · 1 error (database, settings) · 2 no administrator yet (--exists) ·
 *             3 invalid input (password rules, login taken or invalid) — ask again.
 */
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { and, eq } from 'drizzle-orm';
import { env } from '../config.js';
import { db, pool } from '../db/index.js';
import { users } from '../db/schema.js';
import { runMigrations } from '../db/migrate.js';
import { AppError } from '../lib/errors.js';
import { passwordProblem } from '../lib/password.js';
import { reportStartupError } from '../lib/startup.js';
import { createUser } from '../services/users.js';

class InputError extends Error {}

/** Double-quotes a value for a bash command line shown to the user. */
const shellQuote = (v: string) => `"${v.replace(/(["\\$`])/g, '\\$1')}"`;

function noTerminalHelp(login: string, name: string): string {
  return [
    'Parolni yashirin so‘rash uchun interaktiv terminal kerak — bu yerda u yo‘q',
    '(Git Bash / mintty’da npm orqali ishga tushgan dasturlarga terminal berilmaydi).',
    'Git Bash’da parolni bash o‘zi yashirin so‘raydi — shu uch qatorni bajaring:',
    '',
    '  read -rsp "Admin paroli: " ADMIN_PASSWORD; echo; export ADMIN_PASSWORD',
    `  npm run create-admin -- --login ${shellQuote(login)} --name ${shellQuote(name)}`,
    '  unset ADMIN_PASSWORD',
    '',
    'yoki hammasini o‘zi so‘raydigan buyruq: ./sayt.sh',
  ].join('\n');
}

async function promptHidden(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const out = rl as unknown as { _writeToOutput?: (s: string) => void; output: NodeJS.WriteStream };
  out._writeToOutput = (s: string) => {
    if (s.includes(question)) out.output.write(s);
  };
  return new Promise((resolve) =>
    rl.question(question, (a) => {
      rl.close();
      process.stdout.write('\n');
      resolve(a);
    }),
  );
}

async function readStdinLine(): Promise<string> {
  if (process.stdin.isTTY) throw new InputError('--password-stdin: parolni pipe orqali bering, masalan: printf "%s\\n" "$PAROL" | npm run create-admin -- … --password-stdin');
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '');
}

async function readPassword(login: string, name: string, fromStdin: boolean): Promise<string> {
  if (fromStdin) return readStdinLine();
  const fromEnv = process.env.ADMIN_PASSWORD;
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  if (!process.stdin.isTTY) throw new InputError(noTerminalHelp(login, name));
  const first = await promptHidden('Parol: ');
  const weak = passwordProblem(first, login);
  if (weak) throw new InputError(weak);
  const second = await promptHidden('Parolni takrorlang: ');
  if (first !== second) throw new InputError('Parollar bir xil emas');
  return first;
}

async function activeAdmins(): Promise<number> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
  return rows.length;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: { login: { type: 'string' }, name: { type: 'string' }, phone: { type: 'string' }, exists: { type: 'boolean' }, 'password-stdin': { type: 'boolean' } },
  });
  await runMigrations();

  if (values.exists) {
    const count = await activeAdmins();
    console.log(count ? `Administrator bor (${count} ta).` : 'Administrator hali yo‘q.');
    return count ? 0 : 2;
  }

  const login = values.login?.trim() ?? '';
  const name = values.name?.trim() ?? '';
  if (!login || name.length < 3) {
    throw new InputError('Foydalanish: npm run create-admin -- --login <login> --name "<Familiya Ism>" [--phone <telefon>]');
  }
  const password = await readPassword(login, name, values['password-stdin'] === true);
  const weakPassword = passwordProblem(password, login);
  if (weakPassword) throw new InputError(weakPassword);
  const { user } = await createUser(null, { role: 'admin', login, fullName: name, phone: values.phone ?? null, password });
  console.log(`Administrator yaratildi: ${user.login} (${user.fullName})`);
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    if (err instanceof InputError || (err instanceof AppError && err.statusCode < 500)) {
      console.error(err.message);
      process.exitCode = 3;
    } else {
      reportStartupError('create-admin', err, { databaseUrl: env.DATABASE_URL });
      process.exitCode = 1;
    }
  })
  .finally(() => pool.end());
