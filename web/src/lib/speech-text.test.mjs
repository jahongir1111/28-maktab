import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bestVoice, detectSpeechLang, sayable, speechSegments, splitSentences, squash, voicesFor } from './speech-text.js';

const says = (md, opts) => speechSegments(md, opts).segments.map((s) => s.say);

describe('what the voice reader says', () => {
  it('reads the text, not the Markdown marks', () => {
    const md = [
      '## Kasrlar',
      '',
      '**Kasr** — butunning *bir qismi*. `1/2` yarmi degani.',
      '',
      '- Surat',
      '- Maxraj',
      '',
      '1. Birinchi qadam',
      '2. Ikkinchi qadam',
      '',
      '> Eslatma: [qo‘llanma](https://example.uz/kasr) bor.',
    ].join('\n');
    const out = says(md);
    assert.deepEqual(out, ['Kasrlar.', 'Kasr — butunning bir qismi.', '1/2 yarmi degani.', 'Surat.', 'Maxraj.', 'Birinchi qadam.', 'Ikkinchi qadam.', 'Eslatma: qo‘llanma bor.']);
    for (const s of out) assert.doesNotMatch(s, /[*#`>[\]()]|https?:/);
  });

  it('skips code blocks unless asked, and then reads them line by line', () => {
    const md = 'Mana misol:\n\n```js\nconst a = 1;\nconsole.log(a);\n```\n\nTamom.';
    assert.deepEqual(says(md), ['Mana misol:', 'Kod qismi o‘tkazib yuborildi.', 'Tamom.']);
    assert.deepEqual(says(md, { code: true }), ['Mana misol:', 'const a = 1;', 'console.log(a);', 'Tamom.']);
  });

  it('says «havola» for a bare address and drops emoji', () => {
    assert.equal(sayable('Batafsil: https://28-globalmaktab.uz/app 🎉✅ saytda'), 'Batafsil: havola saytda');
    assert.equal(sayable('See https://x.org now', 'en'), 'See link now');
    assert.equal(sayable('🎉🎉'), '');
  });

  it('reads a table row by row, cells with a pause; its key matches the cells side by side on screen', () => {
    const { segments } = speechSegments('| Fan | Baho |\n|---|---|\n| Matematika | 5 |');
    assert.deepEqual(
      segments.map((s) => [s.say, s.key]),
      [
        ['Fan, Baho.', 'FanBaho'],
        ['Matematika, 5.', 'Matematika5'],
      ],
    );
  });

  it('splits sentences, not decimal numbers; long sentences at a comma', () => {
    assert.deepEqual(splitSentences('Narx 3.5 ming so‘m. Keyin? Ha! Tamom…'), ['Narx 3.5 ming so‘m.', 'Keyin?', 'Ha!', 'Tamom…']);
    const long = `${'so‘z '.repeat(30).trim()}, ${'yana '.repeat(30).trim()}.`;
    const parts = splitSentences(long, 120);
    assert.ok(parts.length >= 2);
    for (const p of parts) assert.ok(p.length <= 120, p);
    assert.equal(parts.join(' '), long);
  });

  it('keys are the on-screen text without spaces (a <br> joins lines)', () => {
    const { segments } = speechSegments('Birinchi qator\nikkinchi qator.');
    assert.deepEqual(
      segments.map((s) => s.key),
      ['Birinchiqator', 'ikkinchiqator.'],
    );
    assert.equal(squash(' a \n b\tc '), 'abc');
  });
});

describe('which language and voice', () => {
  it('tells Uzbek (Latin and Cyrillic), Russian and English apart', () => {
    assert.equal(detectSpeechLang('Kasr butunning bir qismi va u ikki sondan iborat bo‘ladi.'), 'uz-Latn');
    assert.equal(detectSpeechLang('Каср бутуннинг бир қисми ва у икки сондан иборат бўлади.'), 'uz-Cyrl');
    assert.equal(detectSpeechLang('Дробь — это часть целого, и она состоит из двух чисел.'), 'ru');
    assert.equal(detectSpeechLang('A fraction is a part of the whole and it has two numbers.'), 'en');
    assert.equal(detectSpeechLang('12 + 7 = 19'), 'uz-Latn');
  });

  it('reads Uzbek Cyrillic from Latin (an Uzbek voice reads Latin script)', () => {
    const { lang, segments } = speechSegments('Салом! Бу шаҳар жуда чиройли.');
    assert.equal(lang, 'uz-Cyrl');
    assert.deepEqual(
      segments.map((s) => s.say),
      ['Salom!', 'Bu shahar juda chiroyli.'],
    );
    // …while the highlight still looks for the Cyrillic text on screen.
    assert.equal(segments[1].key, 'Бушаҳаржудачиройли.');
  });

  it('picks the reader’s voice, else the most natural one for the language, else none', () => {
    const voices = [
      { name: 'Google русский', lang: 'ru-RU', voiceURI: 'g-ru' },
      { name: 'Microsoft Madina Online (Natural) - Uzbek (Latin, Uzbekistan)', lang: 'uz-UZ', voiceURI: 'ms-madina' },
      { name: 'eSpeak uz', lang: 'uz', voiceURI: 'es-uz' },
      { name: 'Google US English', lang: 'en-US', voiceURI: 'g-en', default: true },
      { name: 'Samantha', lang: 'en_US', voiceURI: 'sam' },
    ];
    assert.deepEqual(
      voicesFor(voices, 'uz-Latn').map((v) => v.voiceURI),
      ['ms-madina', 'es-uz'],
    );
    assert.equal(bestVoice(voices, 'uz-Latn').voiceURI, 'ms-madina');
    assert.equal(bestVoice(voices, 'uz-Cyrl').voiceURI, 'ms-madina');
    assert.equal(bestVoice(voices, 'uz-Latn', 'es-uz').voiceURI, 'es-uz');
    assert.equal(bestVoice(voices, 'en', 'gone').voiceURI, 'g-en');
    assert.equal(bestVoice(voices.slice(0, 1), 'uz-Latn'), null);
    // An explicit choice of another language's voice is honoured (the reader asked for it).
    assert.equal(bestVoice(voices, 'uz-Latn', 'g-ru').voiceURI, 'g-ru');
  });
});
