import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sameName } from '../server/heroes.ts';
import { clean, fit, isGlitch } from '../shared/text.ts';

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

// ---------- glitch text ----------

/** Piles marks on every letter, as the "Zalgo" generators do. */
const ABOVE = '\u030d\u030e\u0304\u0305\u033f\u0311\u0306\u0310\u0352\u0357\u0351\u0307\u0308\u030a\u0342\u0343\u0344\u034a\u034b\u034c';
const BELOW = '\u0316\u0317\u0318\u0319\u031c\u031d\u031e\u031f\u0320\u0324\u0325\u0326\u0329\u032a\u032b\u032c\u032d\u032e\u032f\u0330';
const zalgo = (s: string, n = 6) => [...s].map((c, i) => c + Array.from({ length: n }, (_, k) => (k % 3 === 2 ? '\u0337' : (k % 2 ? BELOW : ABOVE)[(i * 7 + k * 3) % 20])).join('')).join('');
/** From real generators, at several strengths. */
const GLITCH = [
  'H̸̡̪̯ͨ͊̽̅̾̎Ȩ̬̩̾͛ͪ̈́̀́͘ ̶̧̨̱̹̭̯ͧ̾ͬC̷̙̲̝͖ͭ̏ͥͮ͟Oͮ͏̮̪̝͍M̲̖͊̒ͪͩͬ̚̚͜Ȇ̴̟̟͙̞ͩ͌͝S̨̥̫͎̭ͯ̿̔̀ͅ', 'Z̴̢͙̈́ă̸̭͝l̵̰̆g̷̳̽o̶̯͐', 'B̷̢̛o̷͔͝b̵̰̈́', zalgo('Bob', 3), zalgo('Bob', 20), zalgo('A card about the builds', 8),
  `Deploys were ${zalgo('slow', 9)} this sprint`, `x${'\u0301'.repeat(40)}`, `ก${'็'.repeat(20)}`, `ส${'้็'.repeat(10)}`, zalgo('Привет', 6), zalgo('123', 6), 'B\u200d\u0337\u200d\u0322\u200d\u031b\u200d\u0354\u200d\u035d\u0301ob',
];
const REAL: Record<string, string[]> = {
  accents: ['José Muñoz, façade, naïve, Çelik, Łódź, Åse, Žižek, Ő', 'Ǖ ǘ ǚ ǜ (pinyin nǚ, lǜ)', 'āēīōū ṛṝḷḹ ṃḥ ñ ṭḍṇ śṣ', 'ḗ ṍ ȭ ǭ', 'Ẹ kú àárọ̀, ẹ̀kọ́ ọ̀rọ̀ yorùbá', "Diné bizaad: ą́ą́ ę́ į́ ǫ́", 'to̍͘h pe̍h-ōe-jī bo̍͘h', 'i̇́ ė̃ lietuvių į̃'],
  Vietnamese: ['Trần Thị Ngọc Ánh', 'Nguyễn Hữu Phước ở Đà Nẵng: ế ề ể ễ ệ ố ồ ổ ỗ ộ ứ ừ ử ữ ự', 'Một hai ba, chuyện đã rồi thì phải chấp nhận'],
  Greek: ['ᾧ ᾇ ᾗ ᾴ ἄνθρωπος', 'τῇ ᾠδῇ, ᾱ̔́ ῑ̓́'],
  phonetics: ['/ˈɹɛtɹəˌspɛktɪv/ t̪ʰ d̪ ɔ̃̀ː n̩ ŋ̊ ẽ̞́', 'r̥̄́ in Vedic'],
  Thai: ['สวัสดีครับ ผู้ใหญ่ที่นี่ ก็ได้ น้ำ ปั๊ม เก๊', 'ดีีีีมากกก'],
  Lao: ['ສະບາຍດີ ຂໍ້ມູນ ນ້ຳ'],
  Hindi: ['नमस्ते, कैसे हैं? हिन्दी में र्क्ष्मीं', 'अरेेेे यार', 'हाँ, क़िस्मत ज़्यादा'],
  Tamil: ['வணக்கம் நண்பர்களே'], Burmese: ['မင်္ဂလာပါ ကျွန်ုပ်တို့'], Khmer: ['សួស្តី ខ្ញុំ ស្ត្រី'], Tibetan: ['བཀྲ་ཤིས་བདེ་ལེགས། བསྒྲུབས་', 'ཧྐྵྨླྺྼྻྂ'],
  Arabic: ['مُحَمَّدٌ رَسُولُ', 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', 'لَّا إِلَٰهَ', 'می‌خواهم'],
  Hebrew: ['בְּרֵאשִׁית בָּרָא אֱלֹהִים', 'בְּרֵאשִׁ֖ית בָּרָ֣א אֱלֹהִ֑ים אֵ֥ת הַשָּׁמַ֖יִם', 'שּׁׁ֣'],
  Korean: ['안녕하세요', 'ㅋㅋㅋ'], Japanese: ['がぎぐ パピプ 葛󠄀城 ゙'], Cyrillic: ['Йо́сиф ё й ї', 'г҃ гд҇ь'],
  emoji: ['👨‍👩‍👧‍👦🏴󠁧󠁢󠁥󠁮󠁧󠁿🇬🇧 1️⃣2️⃣3️⃣ ❤️‍🔥 👍🏽 #️⃣*️⃣', '👩🏽‍❤️‍💋‍👨🏽'.repeat(5)],
  plain: ['', 'Bob', 'x² ≠ y', 'a\u0338=b', '¯\\_(ツ)_/¯', 'ಠ_ಠ ( ͡° ͜ʖ ͡°)', 's̶t̶r̶u̶c̶k̶ ̶o̶u̶t̶', 'u̲n̲d̲e̲r̲'],
};
const marksOn = (s: string) => Math.max(0, ...(s.match(/\p{Mn}+/gu) ?? []).map((m) => [...m].length));

test('glitch text is recognised at any strength', () => {
  for (const s of GLITCH) assert.equal(isGlitch(s), true, JSON.stringify(s));
});

test('no real script, accent or emoji is taken for glitch text, however it is encoded', () => {
  for (const [script, list] of Object.entries(REAL)) {
    for (const s of list) for (const form of [s, s.normalize('NFC'), s.normalize('NFD')]) {
      assert.equal(isGlitch(form), false, `${script}: ${s}`);
      assert.equal(clean(form, 280), clean(s.normalize('NFC'), 280), `${script}: ${s}`);
    }
  }
  // Untouched, but for the drawn-out vowels, which would climb out of their line.
  for (const s of [...REAL.accents, ...REAL.Vietnamese, ...REAL.Greek, ...REAL.Arabic, ...REAL.Hebrew, ...REAL.Tibetan, ...REAL.emoji]) assert.equal(clean(s, 280), s.normalize('NFC'));
});

test('glitch text is trimmed so that it still looks odd but cannot spill', () => {
  for (const s of GLITCH) {
    const out = clean(s, 280);
    assert.ok(marksOn(out) >= 1 && marksOn(out) <= 5, `${marksOn(out)} marks in ${JSON.stringify(out)}`);
    assert.equal(clean(out, 280), out, 'trimming twice changes nothing');
  }
  assert.equal(clean(`Trần ${zalgo('x', 30)}`, 280).startsWith('Trần x'), true);
});

test('the marks do not use up the limit', () => {
  const name = clean(zalgo('Bartholomew Long', 12), 16);
  assert.equal(name.normalize('NFD').replace(/\p{M}/gu, ''), 'Bartholomew Long');
  assert.equal(clean(zalgo('Bartholomew Longer', 12), 16).normalize('NFD').replace(/\p{M}/gu, ''), 'Bartholomew Long');
  // Nor can they be piled on without end.
  assert.ok(clean(zalgo('x'.repeat(280), 60), 280).length <= 280 * 5);
});

test('the box a player types in keeps to the limit, and leaves the glitch to be noticed', () => {
  for (const s of GLITCH) assert.equal(isGlitch(fit(s, 280)), true, JSON.stringify(s));
  assert.equal(fit('two\nlines  ', 280), 'two\nlines  ');
  assert.equal(fit('x'.repeat(300), 280).length, 280);
  assert.equal(fit(`${'x'.repeat(279)}😀`, 280).length, 279);
  const most = fit(('\u0ba8' + '\u1ab0'.repeat(100)).repeat(300), 280);
  assert.ok(new TextEncoder().encode(JSON.stringify(most)).length < 15_000, 'a full box fits in one message');
});

test('a glitched name counts as the name underneath; real names that differ by a mark stay apart', () => {
  const same = (a: string, b: string) => sameName(clean(a, 16), isGlitch(a), clean(b, 16), isGlitch(b));
  for (const g of ['B̷̢̛o̷͔͝b̵̰̈́', zalgo('Bob', 3), zalgo('Bob', 20), zalgo('b o b', 9), `Bo${'\u0301'.repeat(9)}b`, 'B̶o̶b̶']) {
    assert.ok(same(g, 'Bob') && same('bob', g) && same(g, zalgo('BOB', 7)), JSON.stringify(g));
    assert.equal(same(g, 'Rob'), false);
  }
  assert.ok(same(zalgo('José', 9), 'José') && same(zalgo('Jose', 9), 'José') && same(zalgo('Йосиф', 9), 'Йосиф'));
  for (const [a, b] of [['José', 'Jose'], ['ọ̀', 'ọ'], ['Bảo', 'Bao'], ['บ้า', 'บา'], ['की', 'कि'], ['שָׁם', 'שֵׁם'], ['مَلِك', 'مُلْك'], ['が', 'か'], ['Ёж', 'Еж']]) {
    assert.equal(same(a, b), false, `${a} and ${b}`);
  }
  assert.ok(same('José', 'Jose\u0301') && same(`ก${'็'.repeat(9)}`, 'ก็'));
});
