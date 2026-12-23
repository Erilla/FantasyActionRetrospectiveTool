import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clean } from '../shared/text.ts';

const FAMILY = '👨‍👩‍👧‍👦', ENGLAND = '🏴󠁧󠁢󠁥󠁮󠁧󠁿', SCOTS = '🇬🇧';

test('ordinary writing in any script is kept as it is', () => {
  for (const s of [
    'Flaky builds', 'José Muñoz', 'Trần Thị Ngọc Ánh', 'สวัสดีครับ ผู้ใหญ่', 'नमस्ते, कैसे हैं?', 'مُحَمَّد', 'בְּרֵאשִׁית', 'می‌خواهم', '日本語のテスト', '葛󠄀城',
    `${FAMILY} ${ENGLAND} ${SCOTS} 1️⃣ ❤️ 👍🏽`, 'x² + y² ≠ z²', '<b>&amp;</b> | `code` \\', '__proto__',
  ]) assert.equal(clean(s, 280), s);
});

test('blank and invisible text counts as nothing', () => {
  for (const s of ['', ' ', '\t\n\r', '\u00a0\u3000', '\u200b\u200b', '\u200d', '\u2060\ufeff', '\u3164', '\u2800\u2800', '\u202e\u202c', '\u0000\u0007', '\ud800', '\ufe0f', '\u{e0041}\u{e0042}', '\u0301\u0302']) {
    assert.equal(clean(s, 280), '', JSON.stringify(s));
  }
});

test('line breaks, tabs and runs of spaces become one space', () => {
  assert.equal(clean('  a\r\n\tb\u2028c\u0085d   e  ', 280), 'a b c d e');
});

test('characters that hide or reorder other text are dropped', () => {
  assert.equal(clean('a\u0000b\u001b[31mc\u007f', 280), 'ab[31mc');
  assert.equal(clean('safe\u202egnp.exe\u202c \u2067x\u2069', 280), 'safegnp.exe x');
  assert.equal(clean('Al\u200bdr\u00adic\ufeff', 280), 'Aldric');
  assert.equal(clean('Hi\u{e0068}\u{e0069}', 280), 'Hi');
  assert.equal(clean('a\ud800b\udc00c', 280), 'abc');
});

test('text is cut at its limit, and never through a character', () => {
  assert.equal(clean('x'.repeat(16), 16), 'x'.repeat(16));
  assert.equal(clean('x'.repeat(17), 16), 'x'.repeat(16));
  assert.equal(clean(`${'x'.repeat(15)}😀`, 16), 'x'.repeat(15));
  assert.equal(clean(`${'x'.repeat(14)}😀`, 16), `${'x'.repeat(14)}😀`);
  assert.equal(clean(`${'x'.repeat(10)}${FAMILY}`, 16), 'x'.repeat(10));
  assert.equal(clean(`${'x'.repeat(13)}${SCOTS}`, 16), 'x'.repeat(13));
  assert.equal(clean(`${'x'.repeat(13)} ${'y'.repeat(9)}`, 14), 'x'.repeat(13));
  // One "character" longer than the whole limit still leaves something well formed.
  const chain = clean(Array(20).fill('👩').join('\u200d'), 16);
  assert.ok(chain.length > 0 && chain.length <= 16 && !/\p{Cs}/u.test(chain) && !chain.endsWith('\u200d'), JSON.stringify(chain));
});

test('letters with accents typed as separate marks are joined, so they count once', () => {
  assert.equal(clean('e\u0301'.repeat(16), 16), 'é'.repeat(16));
});

test('anything that is not text counts as nothing', () => {
  for (const v of [undefined, null, 5, NaN, true, [], ['a'], {}, { toString: 1 }]) assert.equal(clean(v, 280), '');
});
