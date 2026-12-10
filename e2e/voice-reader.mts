/**
 * Browser end-to-end test of Ziyo's voice reader (26-bosqich), on the PRODUCTION build, in the director's Ziyo chat:
 * the answer's one speaker button is grey while the answer is being written, a press reads it (sound waves, the
 * sentence highlighted), a second press stops it, after the end a press reads it again from the start; only one answer
 * speaks at a time; leaving the page stops it; Markdown, code and link addresses are not read; the voice follows the
 * answer's language; no voice for the language / an engine error / a browser without speech — said plainly; speed,
 * volume and voice from «Ovoz sozlamalari»; phone layout.
 *
 * The browser's speech engine is replaced by a recording stand-in (addInitScript): it keeps what it was asked to say,
 * with which voice, speed and volume, and plays each sentence for a fixed time — no sound in CI. The AI is the local
 * TEST-ONLY stand-in (packages/core/src/testing/fake-ai.ts). Throwaway database (name must contain "e2e").
 *
 *   npm run build
 *   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs npx tsx e2e/voice-reader.mts
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeAi } from '../packages/core/src/testing/fake-ai.ts';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_VOICE_DB ?? 'postgres://postgres@localhost:5433/maktab28_voice_e2e';
const PASSWORD = 'VoiceE2eDirektor2026'; // throwaway database only

const UZ_ANSWER = [
  '## Kasrlar haqida',
  '',
  '**Kasr** — butunning bir qismi. Masalan, 1/2 — yarmi.',
  '',
  '- Surat — yuqoridagi son',
  '- Maxraj — pastdagi son',
  '',
  '```js',
  'const kasr = 1 / 2;',
  '```',
  '',
  'Batafsil: https://28-globalmaktab.uz/kasr 🎉',
].join('\n');
const UZ_SPOKEN = [
  'Kasrlar haqida.',
  'Kasr — butunning bir qismi.',
  'Masalan, 1/2 — yarmi.',
  'Surat — yuqoridagi son.',
  'Maxraj — pastdagi son.',
  'Kod qismi o‘tkazib yuborildi.',
  'Batafsil: havola.',
];
const RU_ANSWER = 'Дробь — это часть целого. Например, половина — это 1/2.';

const fake = await startFakeAi();
fake.mode = { anthropic: 'auth', openai: 'ok', gemini: 'auth', groq: 'auth' };
fake.reply.openai = UZ_ANSWER;
const h = await createHarness({
  root: ROOT,
  db: DB,
  out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/voice'),
  adminPassword: PASSWORD,
  newPassword: 'Yakuniy26Parol2026',
  extraEnv: { AI_ENABLED: 'auto', AI_STARTUP_CHECK: 'off', OPENAI_API_KEY: 'sk-test-only', OPENAI_BASE_URL: `${fake.url}/openai/v1` },
});
const { BASE, check, newPage, login, settle, inspect, visible } = h;

type Spoken = { text: string; voice: string | null; lang: string; rate: number; volume: number };
type Tts = { spoken: Spoken[]; cancels: number; noUz: boolean; failWith: string | null; msPerUtterance: number };
type P = Awaited<ReturnType<typeof newPage>>;

/**
 * A recording speech engine instead of the browser's, set up before the app's code runs. Plain JavaScript text (not a
 * function): tsx would add its `__name` helper to named functions inside, which does not exist in the page.
 */
const RECORDING_VOICE = `(() => {
  const cfg = { spoken: [], cancels: 0, noUz: false, failWith: null, msPerUtterance: 350 };
  window.__tts = cfg;
  const all = [
    { name: 'Microsoft Madina Online (Natural) - Uzbek (Latin, Uzbekistan)', lang: 'uz-UZ', voiceURI: 'madina', localService: false, default: false },
    { name: 'Microsoft Sardor Online (Natural) - Uzbek (Latin, Uzbekistan)', lang: 'uz-UZ', voiceURI: 'sardor', localService: false, default: false },
    { name: 'Google русский', lang: 'ru-RU', voiceURI: 'g-ru', localService: false, default: false },
    { name: 'Google US English', lang: 'en-US', voiceURI: 'g-en', localService: false, default: true },
  ];
  let queue = [];
  let current = null;
  let timer;
  function Utterance(text) {
    this.text = text;
    this.voice = null;
    this.lang = '';
    this.rate = 1;
    this.volume = 1;
    this.pitch = 1;
  }
  function next() {
    current = queue.shift() || null;
    if (!current) return;
    const u = current;
    cfg.spoken.push({ text: u.text, voice: u.voice ? u.voice.voiceURI : null, lang: u.lang, rate: u.rate, volume: u.volume });
    setTimeout(() => {
      if (current !== u) return;
      if (u.onstart) u.onstart({});
      if (cfg.failWith) {
        current = null;
        queue = [];
        if (u.onerror) u.onerror({ error: cfg.failWith });
        return;
      }
      timer = setTimeout(() => {
        if (current !== u) return;
        current = null;
        if (u.onend) u.onend({});
        next();
      }, cfg.msPerUtterance);
    }, 20);
  }
  const synth = {
    get speaking() { return Boolean(current) || queue.length > 0; },
    get pending() { return queue.length > 0; },
    paused: false,
    getVoices() { return cfg.noUz ? all.filter((v) => !v.lang.startsWith('uz')) : all; },
    addEventListener() {},
    removeEventListener() {},
    speak(u) { queue.push(u); if (!current) next(); },
    cancel() {
      cfg.cancels++;
      const was = [current, ...queue].filter(Boolean);
      queue = [];
      current = null;
      clearTimeout(timer);
      for (const u of was) if (u.onerror) u.onerror({ error: 'interrupted' });
    },
    pause() {},
    resume() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = Utterance;
})();`;
/** A browser without speech: no SpeechSynthesisUtterance. */
const NO_VOICE_API = 'window.SpeechSynthesisUtterance = undefined;';

async function withRecordingVoice(page: P, opts: { unsupported?: boolean } = {}) {
  await page.context().addInitScript(opts.unsupported ? NO_VOICE_API : RECORDING_VOICE);
}

const tts = (page: P) => page.evaluate(() => (window as unknown as { __tts: Tts }).__tts);
const setTts = (page: P, patch: Partial<Tts>) => page.evaluate((p) => Object.assign((window as unknown as { __tts: Tts }).__tts, p), patch);
const highlighted = (page: P) =>
  page.evaluate(() => {
    const hl = (globalThis as unknown as { CSS: { highlights?: Map<string, Set<Range>> } }).CSS.highlights?.get('m28-speech');
    return hl ? [...hl].map((r) => r.toString()).join(' | ') : null;
  });

async function ask(page: P, question: string) {
  await page.fill('#as-input', question);
  await page.keyboard.press('Enter');
}

try {
  await h.start();
  const page = await newPage('desktop', 'light');
  await withRecordingVoice(page);
  await login(page, 'direktor', PASSWORD);
  await page.goto(`${BASE}/app/assistant`);
  await settle(page);

  console.log('\nWhile the answer is being written, its speaker waits (grey, not pressable)');
  fake.delayMs.openai = 2500;
  await ask(page, 'Kasr nima?');
  const liveBtn = page.locator('.as-msg.as-bot[aria-busy="true"] [data-testid=speak-btn]');
  await liveBtn.waitFor({ timeout: 10_000 });
  check((await liveBtn.getAttribute('data-state')) === 'waiting' && (await liveBtn.isDisabled()), 'the speaker of an answer still being written is grey and disabled');
  await liveBtn.click({ force: true, timeout: 2_000 }).catch(() => undefined);
  check((await tts(page)).spoken.length === 0, 'pressing it then reads nothing');
  await page.locator('.as-msg.as-bot[aria-busy="true"]').waitFor({ state: 'detached', timeout: 30_000 });
  fake.delayMs.openai = 0;
  const first = page.locator('.as-msg.as-bot').last();
  const btn1 = first.locator('[data-testid=speak-btn]');
  check(await visible(btn1), 'the finished answer has one speaker button');
  check((await first.locator('[data-testid=speak-btn]').count()) === 1, 'exactly one speaker per answer');
  check((await btn1.getAttribute('data-state')) === 'idle' && !(await btn1.isDisabled()), 'it becomes pressable when the answer is complete');

  console.log('\nOne press reads, a second press stops');
  await setTts(page, { msPerUtterance: 1200 });
  await btn1.click();
  await page.waitForFunction(() => document.querySelector('.as-msg.as-bot:last-child [data-testid=speak-btn]')?.getAttribute('data-state') === 'speaking');
  check((await btn1.getAttribute('aria-pressed')) === 'true', 'the button is pressed while reading');
  check(await visible(first.locator('.speak-waves i').first()), 'the sound waves are shown while reading');
  await page.waitForTimeout(150);
  const hl = await highlighted(page);
  check(hl === 'Kasrlar haqida', 'the sentence being read is highlighted on the page', String(hl));
  await inspect(page, 'voice-speaking-desktop-light');
  await btn1.click();
  await page.waitForFunction(() => document.querySelector('.as-msg.as-bot:last-child [data-testid=speak-btn]')?.getAttribute('data-state') === 'idle');
  let t = await tts(page);
  check(t.cancels >= 1, 'the second press stops the voice at once (engine cancelled)', String(t.cancels));
  check(t.spoken.length <= 2, 'the rest of the answer is not read after stopping', String(t.spoken.length));
  check((await highlighted(page)) === null, 'the highlight goes away');

  console.log('\nWhat is read: no Markdown, code or addresses; the answer’s language and voice');
  await setTts(page, { spoken: [], msPerUtterance: 120 });
  await btn1.click();
  await page.waitForFunction(() => document.querySelector('.as-msg.as-bot:last-child [data-testid=speak-btn]')?.getAttribute('data-state') === 'idle', null, { timeout: 15_000 });
  t = await tts(page);
  check(
    JSON.stringify(t.spoken.map((s) => s.text)) === JSON.stringify(UZ_SPOKEN),
    'the whole answer is read, sentence by sentence, without Markdown, code or the address',
    JSON.stringify(t.spoken.map((s) => s.text)),
  );
  check(
    t.spoken.every((s) => s.voice === 'madina' && s.lang === 'uz-UZ'),
    'Uzbek is read with the most natural Uzbek voice',
    JSON.stringify(t.spoken.map((s) => `${s.voice}/${s.lang}`)),
  );
  check((await btn1.getAttribute('data-state')) === 'idle', 'after the end the button is back to normal by itself');

  console.log('\nAfter the end a press reads it again from the start');
  await setTts(page, { spoken: [] });
  await btn1.click();
  await page.waitForFunction(() => (window as unknown as { __tts: Tts }).__tts.spoken.length > 0);
  check((await tts(page)).spoken[0]?.text === UZ_SPOKEN[0], 'a new press starts from the first sentence', (await tts(page)).spoken[0]?.text);
  await page.waitForFunction(() => document.querySelector('.as-msg.as-bot:last-child [data-testid=speak-btn]')?.getAttribute('data-state') === 'idle', null, { timeout: 15_000 });

  console.log('\nOnly one answer speaks at a time; a new question stops the voice');
  fake.reply.openai = RU_ANSWER;
  await ask(page, 'А по-русски?');
  await page.locator('.as-msg.as-bot').nth(1).locator('[data-testid=speak-btn][data-state=idle]').waitFor({ timeout: 30_000 });
  const second = page.locator('.as-msg.as-bot').nth(1);
  const btn2 = second.locator('[data-testid=speak-btn]');
  const firstAgain = page.locator('.as-msg.as-bot').nth(0).locator('[data-testid=speak-btn]');
  await setTts(page, { spoken: [], msPerUtterance: 1500 });
  await firstAgain.click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=speak-btn][data-state=speaking]').length === 1);
  await btn2.click();
  await page.waitForFunction(() => document.querySelectorAll('.as-msg.as-bot')[1]?.querySelector('[data-testid=speak-btn]')?.getAttribute('data-state') === 'speaking');
  const speakingNow = await page.locator('[data-testid=speak-btn][data-state=speaking]').count();
  check(speakingNow === 1 && (await firstAgain.getAttribute('data-state')) === 'idle', 'starting the second answer stops the first: one voice at a time', String(speakingNow));
  t = await tts(page);
  check(t.spoken.at(-1)?.voice === 'g-ru' && t.spoken.at(-1)?.text === 'Дробь — это часть целого.', 'a Russian answer is read with a Russian voice', JSON.stringify(t.spoken.at(-1)));
  const cancelsBefore = t.cancels;
  fake.reply.openai = UZ_ANSWER;
  await ask(page, 'Yana bir savol');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=speak-btn][data-state=speaking]').length === 0);
  check((await tts(page)).cancels > cancelsBefore, 'sending a new question stops the answer being read');
  await page.locator('.as-msg.as-bot').nth(2).locator('[data-testid=speak-btn][data-state=idle]').waitFor({ timeout: 30_000 });

  console.log('\nLeaving the page stops the voice');
  await setTts(page, { msPerUtterance: 2000 });
  await page.locator('.as-msg.as-bot').nth(2).locator('[data-testid=speak-btn]').click();
  await page.waitForFunction(() => (window as unknown as { __tts: { speaking?: boolean } }).__tts && window.speechSynthesis.speaking);
  const before = (await tts(page)).cancels;
  await page.evaluate(() => {
    history.pushState({}, '', '/app');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.waitForFunction(() => !location.pathname.startsWith('/app/assistant'));
  await page.waitForTimeout(300);
  check((await tts(page)).cancels > before && !(await page.evaluate(() => window.speechSynthesis.speaking)), 'going to another page stops the voice');

  console.log('\nSettings: speed, volume, voice');
  await page.goto(`${BASE}/app/assistant`);
  await settle(page);
  await page.locator('.as-conv').first().click();
  await page.locator('.as-msg.as-bot [data-testid=speak-btn][data-state=idle]').first().waitFor({ timeout: 15_000 });
  await page.locator('[data-testid=voice-settings]').click();
  const modal = page.locator('.modal', { hasText: 'Ovoz sozlamalari' });
  await modal.waitFor();
  await modal.locator('#vs-voice option', { hasText: 'Sardor' }).waitFor({ state: 'attached' });
  const options = await modal.locator('#vs-voice option').allInnerTexts();
  check(options.some((o) => o.includes('Madina')) && options.some((o) => o.includes('Sardor')), 'the Uzbek voices of this device are listed', options.join(' / '));
  await modal.locator('#vs-voice').selectOption('sardor');
  const setRange = (sel: string, value: number) =>
    page.evaluate(
      ({ sel: s, value: v }) => {
        const el = document.querySelector(s) as HTMLInputElement;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, String(v));
        el.dispatchEvent(new Event('input', { bubbles: true }));
      },
      { sel, value },
    );
  await setRange('#vs-rate', 1.5);
  await setRange('#vs-vol', 0.6);
  check(await visible(modal.getByText('Tezlik — 1.5×')), 'the speed shows 1.5×');
  await inspect(page, 'voice-settings-desktop-light');
  await setTts(page, { spoken: [], msPerUtterance: 80 });
  await modal.locator('[data-testid=voice-sample]').click();
  await page.waitForFunction(() => (window as unknown as { __tts: Tts }).__tts.spoken.length > 0);
  t = await tts(page);
  check(
    t.spoken[0]?.voice === 'sardor' && t.spoken[0]?.rate === 1.5 && Math.abs((t.spoken[0]?.volume ?? 0) - 0.6) < 0.001,
    '«Sinab ko‘rish» uses the chosen voice, speed and volume',
    JSON.stringify(t.spoken[0]),
  );
  await modal.getByRole('button', { name: 'Tayyor' }).click();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('m28.voice.v1') ?? 'null'));
  check(stored?.rate === 1.5 && stored?.voices?.['uz-Latn'] === 'sardor', 'the settings are kept in this browser', JSON.stringify(stored));
  await setTts(page, { spoken: [] });
  await page.locator('.as-msg.as-bot').first().locator('[data-testid=speak-btn]').click();
  await page.waitForFunction(() => (window as unknown as { __tts: Tts }).__tts.spoken.length > 0);
  check((await tts(page)).spoken[0]?.voice === 'sardor', 'answers are read with the chosen voice');
  await page.evaluate(() => localStorage.removeItem('m28.voice.v1'));
  await page.waitForTimeout(800);

  console.log('\nNo voice for the language, an engine error: said plainly');
  await page.reload();
  await settle(page);
  await page.locator('.as-msg.as-bot [data-testid=speak-btn][data-state=idle]').first().waitFor({ timeout: 15_000 });
  await setTts(page, { noUz: true });
  await page.locator('.as-msg.as-bot').first().locator('[data-testid=speak-btn]').click();
  check(await visible(page.getByText('Bu qurilmada o‘zbekcha ovoz topilmadi', { exact: false })), 'no Uzbek voice on the device → the reader is told and shown what to do');
  check((await tts(page)).spoken.length === 0, '…and nothing is read with a wrong voice');
  check((await page.locator('.as-msg.as-bot').first().locator('[data-testid=speak-btn]').getAttribute('data-state')) === 'idle', 'the button is back to normal');
  await setTts(page, { noUz: false, failWith: 'synthesis-failed' });
  await page.locator('.as-msg.as-bot').first().locator('[data-testid=speak-btn]').click();
  check(await visible(page.getByText('Ovoz xizmati matnni o‘qiy olmadi', { exact: false })), 'an engine error is reported, not hidden');
  await page.waitForFunction(() => document.querySelector('.as-msg.as-bot [data-testid=speak-btn]')?.getAttribute('data-state') === 'idle');
  check(true, 'after the error the button can be pressed again');

  console.log('\nA browser without speech');
  const old = await newPage('desktop', 'dark');
  await withRecordingVoice(old, { unsupported: true });
  await login(old, 'direktor', PASSWORD);
  await old.goto(`${BASE}/app/assistant`);
  await settle(old);
  await old.locator('.as-conv').first().click();
  const oldBtn = old.locator('.as-msg.as-bot').first().locator('[data-testid=speak-btn]');
  await oldBtn.waitFor({ timeout: 15_000 });
  check((await oldBtn.getAttribute('data-state')) === 'unsupported', 'the button shows that this browser cannot read aloud');
  await oldBtn.click();
  check(await visible(old.getByText('Bu brauzer matnni ovoz chiqarib o‘qiy olmaydi', { exact: false })), 'pressing it says why and what to use instead');

  console.log('\nPhone');
  const phone = await newPage('mobile', 'dark');
  await withRecordingVoice(phone);
  await login(phone, 'direktor', PASSWORD);
  await phone.goto(`${BASE}/app/assistant`);
  await settle(phone);
  await phone.getByRole('button', { name: 'Suhbatlar tarixi' }).first().click();
  await phone.locator('.as-conv').first().click();
  const phoneBtn = phone.locator('.as-msg.as-bot').first().locator('[data-testid=speak-btn]');
  await phoneBtn.waitFor({ timeout: 15_000 });
  const box = await phoneBtn.boundingBox();
  check(Boolean(box && box.width >= 32 && box.height >= 32), 'the speaker is big enough to tap on a phone', JSON.stringify(box));
  await setTts(phone, { msPerUtterance: 1500 });
  await phoneBtn.tap();
  await phone.waitForFunction(() => document.querySelector('.as-msg.as-bot [data-testid=speak-btn]')?.getAttribute('data-state') === 'speaking');
  check(true, 'a tap on the phone starts reading');
  await inspect(phone, 'voice-speaking-mobile-dark');
  await phoneBtn.tap();
  await phone.waitForFunction(() => document.querySelector('.as-msg.as-bot [data-testid=speak-btn]')?.getAttribute('data-state') === 'idle');
  check(true, 'a second tap stops it');
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Voice reader E2E');
  await fake.close();
}
