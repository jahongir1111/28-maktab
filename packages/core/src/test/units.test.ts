import { deflateSync } from 'node:zlib';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import { checkPassword, passwordProblem } from '../lib/password.js';
import { detectMime, pdfPageCount, pdfRisk, stripJpegMetadata, stripPngMetadata, stripWebpMetadata } from '../lib/filetype.js';
import { classKey, loginFromName, matchKey, normalizePhone, parseClassName, parseLessonNumber, parseTimeRange, parseWeekday, tidyPersonName, tidyText } from '../lib/text.js';
import { extractRows, splitLessonCell } from '../import/specs.js';
import { readSpreadsheet, zipGuard } from '../import/tabular.js';
import { matchTeacher } from '../import/plan.js';
import { TEST_PDF } from '../testing/fixtures.js';
import { loadEnvFile } from '../config.js';
import { databaseTarget, describeStartupError } from '../lib/startup.js';

describe('text normalization', () => {
  it('parses class names in Latin, Cyrillic and loose formats', () => {
    expect(parseClassName('7-A')).toEqual({ name: '7-A', grade: 7 });
    expect(parseClassName('7a')).toEqual({ name: '7-A', grade: 7 });
    expect(parseClassName(' 7 «b» sinf ')).toEqual({ name: '7-B', grade: 7 });
    expect(parseClassName('5-В')).toEqual({ name: '5-V', grade: 5 }); // Cyrillic Ve → V
    expect(parseClassName('11-А')).toEqual({ name: '11-A', grade: 11 }); // Cyrillic A
    expect(parseClassName('12-A')).toBeNull();
    expect(parseClassName('Matematika')).toBeNull();
    expect(classKey('7-а')).toBe(classKey('7-A'));
  });

  it('recognises weekdays in Uzbek, Russian and English', () => {
    expect(parseWeekday('Dushanba')).toBe(1);
    expect(parseWeekday('ПОНЕДЕЛЬНИК')).toBe(1);
    expect(parseWeekday('Chor')).toBe(3);
    expect(parseWeekday('Пайшанба')).toBe(4);
    expect(parseWeekday('Fri')).toBe(5);
    expect(parseWeekday('6')).toBe(6);
    expect(parseWeekday('Yakshanba')).toBeNull();
    expect(parseWeekday('s')).toBeNull();
  });

  it('parses times and lesson numbers', () => {
    expect(parseTimeRange('8:00-8:45')).toEqual({ start: '08:00', end: '08:45' });
    expect(parseTimeRange('08.50 – 09.35')).toEqual({ start: '08:50', end: '09:35' });
    expect(parseTimeRange('09:00-08:00')).toBeNull();
    expect(parseLessonNumber('3-dars')).toBe(3);
    expect(parseLessonNumber('IV')).toBe(4);
    expect(parseLessonNumber('11')).toBeNull();
  });

  it('normalizes names, apostrophes, logins and phones', () => {
    expect(tidyText("O'zbek  tili")).toBe('O‘zbek tili');
    expect(tidyText("Ma'lumot")).toBe('Ma’lumot');
    expect(tidyPersonName('ALIYEV VALI')).toBe('Aliyev Vali');
    expect(matchKey("G'ulomov")).toBe(matchKey('G‘ulomov'));
    expect(loginFromName("G'ulomov Shaxzod")).toBe('gulomov.shaxzod');
    expect(loginFromName('Ўткиров Ғайрат')).toBe('otkirov.gayrat');
    // The school may choose «ism.familiya»: first name, then surname (the patronymic is never used).
    expect(loginFromName('Esanov Rustam Akmalovich', 'ism.familiya')).toBe('rustam.esanov');
    expect(loginFromName("G'ulomov Shaxzod", 'ism.familiya')).toBe('shaxzod.gulomov');
    expect(loginFromName('Ўткиров Ғайрат', 'ism.familiya')).toBe('gayrat.otkirov');
    expect(loginFromName('Madinabonu', 'ism.familiya')).toBe('madinabonu');
    expect(loginFromName('  Esanov   Rustam  ', 'familiya.ism')).toBe('esanov.rustam');
    expect(loginFromName('Ab', 'ism.familiya')).toBe('userab');
    expect(normalizePhone('90 123-45-67')).toBe('+998901234567');
    expect(normalizePhone('+998 (91) 000 11 22')).toBe('+998910001122');
    expect(normalizePhone('12345')).toBeNull();
  });
});

describe('password choice', () => {
  it('refuses the most used passwords, common words with digits and the login', () => {
    for (const weak of ['parol123', 'Maktab2026', 'qwerty1234', 'maktab7777', 'Salom2024', 'x9184736', 'P@ssw0rd', 'aaaa1111']) expect(passwordProblem(weak), weak).toMatch(/topish oson/);
    expect(passwordProblem('valiyev2026', 'valiyev.ali')).toMatch(/login/);
    expect(passwordProblem('Ali.2026x', 'valiyev.ali')).toBeNull(); // a login part shorter than 4 letters is fine
    for (const ok of ['Quyosh-Daryo-77', 'Tog7Olma3', 'k8Z!mq2Wx', 'Yashil olma 5 ta']) expect(passwordProblem(ok), ok).toBeNull();
    expect(passwordProblem('short1')).toMatch(/kamida 8/);
  });

  it('refuses a password made of the login, not one that only contains it beside a word of its own', () => {
    const login = 'rustamov.jahongir';
    // What someone who knows the login tries first: the login with digits, signs, a short ending or an easy word.
    for (const made of ['Jahongir2026', 'Rustamov.Jahongir1', 'Jahongir@uz7', 'JahongirMaktab28', 'Jahongirbek90', 'Jahongirasdf1', 'JAHONGIRJAHONGIR9']) {
      expect(passwordProblem(made, login), made).toMatch(/loginingizga/);
    }
    // The message names the part of the login, so the person sees why.
    expect(passwordProblem('Jahongir2026', login)).toContain('«jahongir»');
    // The login next to a real word of its own is a password, not a guess (this used to be refused).
    for (const ok of ['Jahongir-Quyosh-77', 'Jahongir_Sevara_12', 'Mening ismim Jahongir 7']) expect(passwordProblem(ok, login), ok).toBeNull();
    // The letters of a login with a number («jahongir2») count too; a three-letter login only as the whole letters.
    expect(passwordProblem('Jahongir1990', 'rustamov.jahongir2')).toMatch(/loginingizga/);
    expect(passwordProblem('Ali2026!', 'ali')).toMatch(/loginingizga/);
    expect(passwordProblem('Alibek-Kitob-5', 'ali')).toBeNull();
    // Without a login nothing is compared with it.
    expect(passwordProblem('Jahongir2026')).toBeNull();
  });

  it('gives forms short words and the server the whole rule', () => {
    expect(checkPassword('qisqa1')).toEqual({ code: 'too_short', message: 'Kamida 8 belgi' });
    expect(checkPassword('faqatharflar')?.code).toBe('no_digit');
    expect(checkPassword('12345678901')?.code).toBe('no_letter');
    expect(checkPassword(`a1${'x'.repeat(127)}`)?.code).toBe('too_long');
    expect(passwordProblem('qisqa1')).toMatch(/kamida 8 belgidan/);
    expect(checkPassword('Jahongir2026', 'jahongir')?.code).toBe('like_login');
    expect(checkPassword('Quyosh-Daryo-77', 'jahongir')).toBeNull();
  });
});

describe('file checks', () => {
  it('detects types by content, not by name', () => {
    expect(detectMime(TEST_PDF)).toBe('application/pdf');
    expect(detectMime(Buffer.from('<html><script>alert(1)</script>'))).toBeNull();
    expect(pdfPageCount(TEST_PDF)).toBe(1);
    expect(pdfRisk(TEST_PDF)).toBeNull();
    expect(pdfRisk(Buffer.from('%PDF-1.4 1 0 obj<</S/JavaScript/JS(app.alert(1))>>'))).toMatch(/skript/);
    // A name written with #xx escapes is the same name: /J#53 is /JS.
    expect(pdfRisk(Buffer.from('%PDF-1.4 1 0 obj<</S/Java#53cript/J#53(app.alert(1))>>'))).toMatch(/skript/);
    // A script action hidden inside a compressed object stream is found too.
    const hidden = deflateSync(Buffer.from('2 0 << /S /JavaScript /JS (app.alert(1)) >>'));
    const objstm = Buffer.concat([
      Buffer.from(`%PDF-1.5\n5 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${hidden.length} >>\nstream\n`, 'latin1'),
      hidden,
      Buffer.from('\nendstream\nendobj\n'),
    ]);
    expect(pdfRisk(objstm)).toMatch(/skript/);
    // The same object stream with harmless dictionaries passes; an image stream is not unpacked.
    const harmless = deflateSync(Buffer.from('2 0 << /Type /Page /Parent 1 0 R >>'));
    const clean = Buffer.concat([
      Buffer.from(`%PDF-1.5\n5 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${harmless.length} >>\nstream\n`, 'latin1'),
      harmless,
      Buffer.from('\nendstream\nendobj\n'),
    ]);
    expect(pdfRisk(clean)).toBeNull();
    // An object stream that cannot be unpacked is refused (it could hide anything).
    const broken = Buffer.from('%PDF-1.5\n5 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length 5 >>\nstream\nxxxxx\nendstream\nendobj\n', 'latin1');
    expect(pdfRisk(broken)).toMatch(/tekshirib bo‘lmadi/);
    expect(pdfRisk(Buffer.from('%PDF-1.7 1 0 obj<</Names<</EmbeddedFiles 2 0 R>>>>'))).toMatch(/fayl joylangan/);
    expect(pdfRisk(Buffer.from('%PDF-1.7 1 0 obj<</AcroForm<</XFA 3 0 R>>>>'))).toMatch(/XFA/);
  });

  it('strips EXIF/XMP from JPEG but keeps the orientation', () => {
    const exif = Buffer.concat([
      Buffer.from('Exif\0\0', 'latin1'),
      Buffer.from('MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0', 'latin1'),
      Buffer.from('GPS-SECRET-48.1N', 'latin1'),
    ]);
    const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), exif]);
    app1.writeUInt16BE(exif.length + 2, 2);
    const app0 = Buffer.from([0xff, 0xe0, 0, 6, 0x4a, 0x46, 0x49, 0x46]);
    const sos = Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1, app0, sos]);
    const clean = stripJpegMetadata(jpeg);
    expect(clean.includes(Buffer.from('GPS-SECRET'))).toBe(false);
    expect(clean.subarray(0, 4)).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xe0])); // JFIF stays first
    const orientationAt = clean.indexOf(Buffer.from([0x01, 0x12]));
    expect(orientationAt).toBeGreaterThan(0);
    expect(clean.readUInt16BE(orientationAt + 8)).toBe(6);
    expect(clean.subarray(-9)).toEqual(sos);
  });

  it('strips PNG text/EXIF chunks and WebP EXIF/XMP chunks', () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
    const text = Buffer.from('Comment\0GPS 41.3N', 'latin1');
    const chunk = Buffer.alloc(12 + text.length);
    chunk.writeUInt32BE(text.length, 0);
    chunk.write('tEXt', 4, 'latin1');
    text.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + text.length)), 8 + text.length);
    const iend = png.length - 12;
    const dirty = Buffer.concat([png.subarray(0, iend), chunk, png.subarray(iend)]);
    expect(stripPngMetadata(dirty)).toEqual(png);

    const vp8x = Buffer.alloc(18);
    vp8x.write('VP8X', 0, 'latin1');
    vp8x.writeUInt32LE(10, 4);
    vp8x[8] = 0x0c;
    const exifChunk = Buffer.concat([Buffer.from('EXIF', 'latin1'), Buffer.from([4, 0, 0, 0]), Buffer.from('GPS!', 'latin1')]);
    const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), vp8x, exifChunk]);
    const webp = Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.from([0, 0, 0, 0]), body]);
    webp.writeUInt32LE(body.length, 4);
    const cleanWebp = stripWebpMetadata(webp);
    expect(cleanWebp.includes(Buffer.from('GPS!'))).toBe(false);
    expect(cleanWebp[20]! & 0x0c).toBe(0);
    expect(cleanWebp.readUInt32LE(4)).toBe(cleanWebp.length - 8);
  });

  it('rejects ZIP archives that would unpack to a huge size', () => {
    // Central directory entry claiming a 2 GB uncompressed member.
    const cd = Buffer.alloc(46 + 1);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt32LE(2_000_000_000, 24);
    cd.writeUInt16LE(1, 28);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(4, 16);
    const zip = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), cd, eocd]);
    expect(() => zipGuard(zip)).toThrow(/katta/);
  });
});

describe('spreadsheet reading and column recognition', () => {
  it('reads semicolon CSV in Windows-1251 and detects the students layout', async () => {
    const csv = 'ФИО;Класс;Телефон\nАлиев Вали;7-А;90 123 45 67\n';
    const win1251 = Buffer.from(new Uint8Array([...csv].map((ch) => (ch.charCodeAt(0) >= 0x410 && ch.charCodeAt(0) <= 0x44f ? ch.charCodeAt(0) - 0x410 + 0xc0 : ch.charCodeAt(0)))));
    const { source, tables } = await readSpreadsheet(win1251);
    expect(source).toBe('csv');
    const d = extractRows(tables);
    expect(d.ok && d.data.kind).toBe('students');
    if (d.ok) expect(d.data.rows[0]).toMatchObject({ fullName: 'Алиев Вали', className: '7-А', phone: '90 123 45 67' });
  });

  it('recognises a timetable grid with merged day cells', async () => {
    const xlsx = await writeXlsxFile([
      ['Dars jadvali 2026/2027', null, null, null, null],
      ['Kun', '№', 'Vaqt', '5-A', '5-B'],
      ['Dushanba', '1', '08:00-08:45', 'Matematika\nAliyev V.\n204', 'Ona tili / Karimova N. / 205'],
      [null, '2', '08:50-09:35', 'Fizika (Aliyev V.) 204', '—'],
      ['Seshanba', '1', '08:00-08:45', 'Kimyo\nKarimova N.', null],
    ]).toBuffer();
    const { tables } = await readSpreadsheet(xlsx);
    const d = extractRows(tables, 'timetable');
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(d.data.format).toBe('grid');
    expect(d.data.rows).toHaveLength(4);
    expect(d.data.rows[0]).toMatchObject({ className: '5-A', weekday: 'Dushanba', lesson: '1', time: '08:00-08:45', subject: 'Matematika', teacher: 'Aliyev V.', room: '204' });
    expect(d.data.rows.find((r) => r.subject === 'Fizika')).toMatchObject({ weekday: 'Dushanba', lesson: '2', teacher: 'Aliyev V.', room: '204' });
    expect(d.data.rows.find((r) => r.subject === 'Kimyo')).toMatchObject({ weekday: 'Seshanba', className: '5-A', room: '' });
  });

  it('recognises a grid with a single class column only when the header names the day and lesson columns', async () => {
    const one = await writeXlsxFile([
      ['Kun', '№', '7-A'],
      ['Dushanba', '1', 'Matematika\nAliyev V.\n204'],
      [null, '2', 'Ona tili / Karimova N. / 205'],
    ]).toBuffer();
    const d = extractRows((await readSpreadsheet(one)).tables, 'timetable');
    expect(d.ok && d.data.rows.map((r) => [r.className, r.weekday, r.lesson, r.subject])).toEqual([
      ['7-A', 'Dushanba', '1', 'Matematika'],
      ['7-A', 'Dushanba', '2', 'Ona tili'],
    ]);
    // A class name as a title above an unlabelled table is not taken for a timetable column.
    const title = await writeXlsxFile([
      [null, null, '7-A'],
      ['1', 'Dushanba', 'Matematika'],
      ['2', 'Seshanba', 'Fizika'],
    ]).toBuffer();
    expect(extractRows((await readSpreadsheet(title)).tables, 'timetable').ok).toBe(false);
  });

  it('splits lesson cells and matches teachers by initials', () => {
    expect(splitLessonCell('Ingliz tili | Toshmatova D. | 3-xona')).toEqual({ subject: 'Ingliz tili', teacher: 'Toshmatova D.', room: '3' });
    expect(splitLessonCell('-')).toBeNull();
    const t = (id: string, fullName: string) => ({ id, role: 'teacher' as const, login: id, fullName, phone: null, classId: null, isActive: true, isNew: false, parts: matchKey(fullName).split(' ') });
    const teachers = [t('a', 'Aliyev Vali Karimovich'), t('b', 'Aliyev Bobur'), t('c', 'G‘ulomova Nodira')];
    const byLogin = new Map(teachers.map((x) => [x.login, x]));
    expect(matchTeacher('Aliyev V.', teachers, byLogin)).toEqual({ ok: teachers[0] });
    expect(matchTeacher('Aliyev V.K.', teachers, byLogin)).toEqual({ ok: teachers[0] });
    expect(matchTeacher("G'ulomova N.", teachers, byLogin)).toEqual({ ok: teachers[2] });
    expect('error' in matchTeacher('Aliyev', teachers, byLogin)).toBe(true); // ambiguous
    expect('error' in matchTeacher('Saidov S.', teachers, byLogin)).toBe(true);
  });

  it('refuses legacy .xls with a helpful message', async () => {
    await expect(readSpreadsheet(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]))).rejects.toThrow(/xlsx/);
  });
});

describe('local setup on Windows (Git Bash)', () => {
  it('reads .env files written with a byte-order mark and CRLF line endings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'm28-env-'));
    const file = join(dir, '.env');
    writeFileSync(file, '\uFEFFDATABASE_URL=postgres://postgres:p%40ss@localhost:5432/maktab28\r\nPORT=4000\r\n# izoh\r\nEMPTY=\r\nUPLOAD_DIR=D:/maktab/uploads\r\n');
    const target: NodeJS.ProcessEnv = { PORT: '4080' };
    loadEnvFile(file, target);
    expect(target.DATABASE_URL).toBe('postgres://postgres:p%40ss@localhost:5432/maktab28');
    expect(target.PORT).toBe('4080'); // already set in the environment: kept
    expect(target.EMPTY).toBe('');
    expect(target.UPLOAD_DIR).toBe('D:/maktab/uploads');
    expect(Object.keys(target).some((k) => k.charCodeAt(0) === 0xfeff)).toBe(false);
  });

  it('explains common startup problems without revealing the password', () => {
    const url = 'postgres://postgres:Juda%23Maxfiy1@localhost:5432/maktab28';
    const cases: [unknown, RegExp][] = [
      [Object.assign(new Error('connect ECONNREFUSED ::1:5432'), { code: 'ECONNREFUSED' }), /ulanib bo‘lmadi \(localhost:5432\/maktab28\).*services\.msc/],
      [Object.assign(new AggregateError([Object.assign(new Error('x'), { code: 'ECONNREFUSED' })]), {}), /ulanib bo‘lmadi/],
      [Object.assign(new Error('password authentication failed for user "postgres"'), { code: '28P01' }), /paroli noto‘g‘ri \(foydalanuvchi «postgres»\)/],
      [Object.assign(new Error('database "maktab28" does not exist'), { code: '3D000' }), /Baza topilmadi: «maktab28».*npm run db:migrate/],
      [new Error('SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string'), /parol yo‘q/],
      [Object.assign(new TypeError('Invalid URL'), { code: 'ERR_INVALID_URL' }), /URL-kodlang/],
      [Object.assign(new Error('listen EADDRINUSE: address already in use 127.0.0.1:4000'), { code: 'EADDRINUSE', syscall: 'listen' }), /4000-port band.*findstr :4000/],
      [Object.assign(new Error('listen EACCES: permission denied 0.0.0.0:4000'), { code: 'EACCES', syscall: 'listen' }), /excludedportrange/],
    ];
    for (const [err, expected] of cases) {
      const hint = describeStartupError(err, { databaseUrl: url, port: 4000 });
      expect(hint).toMatch(expected);
      expect(hint).not.toContain('Maxfiy');
    }
    expect(describeStartupError(new Error('something else'), { databaseUrl: url })).toBeNull();
    expect(databaseTarget(url)).toEqual({ where: 'localhost:5432/maktab28', user: 'postgres', database: 'maktab28' });
  });
});
