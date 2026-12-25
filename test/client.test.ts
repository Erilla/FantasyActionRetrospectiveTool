import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { SPAWN, T, blocked, findPath, follow } from '../shared/map.ts';
import type { ActionView, CardView, RoomView } from '../shared/types.ts';

/** Gives the page a storage area holding `items`, or one that throws whenever it is touched. */
function storage(name: 'localStorage' | 'sessionStorage', items: Record<string, string> | 'blocked') {
  const map = new Map(Object.entries(items === 'blocked' ? {} : items));
  Object.defineProperty(globalThis, name, { configurable: true, get() {
    if (items === 'blocked') throw new Error('SecurityError');
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } };
  } });
  return map;
}
storage('localStorage', {});
storage('sessionStorage', {});
const { chronicle } = await import('../client/src/ui.ts');
const { firstToChoose, lettered, spread } = await import('../client/src/labels.ts');
import type { Fonts, LabelBox } from '../client/src/labels.ts';
const { outbox } = await import('../client/src/outbox.ts');
const { local, secret, session, takeRefusal } = await import('../client/src/store.ts');
afterEach(() => { storage('localStorage', {}); storage('sessionStorage', {}); });

test('a page whose storage is blocked still works, and remembers until it is closed', () => {
  storage('localStorage', 'blocked');
  storage('sessionStorage', 'blocked');
  local.set('rq.name', 'Bob');
  assert.equal(local.get('rq.name'), 'Bob');
  assert.equal(local.get('rq.other'), null);
  session.remove('rq.refused');
  assert.equal(takeRefusal(), null);
  const first = secret();
  assert.match(first, /^[\w-]{16,128}$/);
  assert.equal(secret(), first);
});

test('a good secret is kept; a damaged one, which could never join, is replaced', () => {
  const kept = 'abcdefghijklmnop_-1234';
  storage('localStorage', { 'rq.token': kept });
  assert.equal(secret(), kept);
  for (const bad of ['', 'short', 'x'.repeat(129), 'has spaces in the middle of it', 'null', '{"a":1}']) {
    const map = storage('localStorage', { 'rq.token': bad });
    const made = secret();
    assert.match(made, /^[\w-]{16,128}$/, JSON.stringify(bad));
    assert.equal(map.get('rq.token'), made);
  }
});

test('a saved refusal is shown once, and a damaged one is ignored', () => {
  const good = { t: 'refused', why: 'name', room: 'ABC', msg: 'Taken' };
  const map = storage('sessionStorage', { 'rq.refused': JSON.stringify(good) });
  assert.deepEqual(takeRefusal(), good);
  assert.equal(map.size, 0);
  for (const bad of ['', '{', 'null', '5', '[]', '{}', '{"room":5,"msg":"x","why":"name"}', '{"room":"ABC"}']) {
    storage('sessionStorage', { 'rq.refused': bad });
    assert.equal(takeRefusal(), null, bad);
  }
});

const purse = { gold: 0, silver: 0, copper: 0 };
const card = (id: string, text: string, more: Partial<CardView> = {}): CardView => ({ id, kind: 'monster', text, mine: false, parentId: null, my: purse, coins: purse, score: 0, cheers: 0, ...more });
const action = (id: string, text: string, owner = '', cardId: string | null = null): ActionView => ({ id, text, owner, cardId, done: false, removable: false });
const room = (more: Partial<RoomView>) => ({ code: 'ABC', phase: 'chronicle', cards: [], actions: [], mood: [0, 0, 0, 0, 0], stats: {}, ...more }) as unknown as RoomView;
/** The export's lines, without the headings and blank lines that are always there. */
const lines = (r: RoomView) => chronicle(r).split('\n').filter((l) => /^\s*-/.test(l) && !l.includes('(none)'));

test('Markdown in a card, action or name is written so that it reads as typed', () => {
  const cases: [string, string][] = [
    ['# Not a heading', '\\# Not a heading'], ['- not a list', '\\- not a list'], ['+ nor this', '\\+ nor this'], ['1. nor this', '1\\. nor this'], ['2) nor this', '2\\) nor this'],
    ['---', '\\---'], ['===', '\\==='], ['> no quote', '\\> no quote'], ['[x] done', '\\[x\\] done'],
    ['**bold** _slanted_ ~~gone~~', '\\*\\*bold\\*\\* \\_slanted\\_ \\~\\~gone\\~\\~'], ['`code` ```fence', '\\`code\\` \\`\\`\\`fence'], ['a | b', 'a \\| b'],
    ['[click](javascript:alert(1))', '\\[click\\](javascript:alert(1))'], ['![img](x)', '!\\[img\\](x)'], ['<img src=x onerror=alert(1)>', '\\<img src=x onerror=alert(1)\\>'],
    ['back\\slash', 'back\\\\slash'], ['&lt; & &#60;', '\\&lt; & \\&#60;'],
    // What needs no help is left easy to read.
    ['snake_case and v1.2 - fine, 50% #1!', 'snake_case and v1.2 - fine, 50% #1!'],
  ];
  for (const [typed, written] of cases) {
    const out = lines(room({ cards: [card('a', typed, { score: 3 })], actions: [action('1', typed, typed, 'a')] }));
    assert.deepEqual(out, [`- ${written} (3 points)`, `  - Action: ${written} — ${written}`, `- [ ] ${written} — ${written}`]);
  }
});

test('a web address is written so that it links and reads as typed in every Markdown reader', () => {
  const cases: [string, string][] = [
    // An ordinary address stays bare, with or without punctuation after it.
    ...['https://example.com/a?x=1', 'see https://example.com/a_b/v1.2-x?x=1&y=2#z, or (http://x.y/a), "http://x.y/b".', 'http://x.y/a; http://x.y/b: http://x.y/c! http://x.y/d?', 'www.x.y/a_b, ftp://x.y/a HTTPS://x.y/A'].map((s): [string, string] => [s, s]),
    ['https://example.com/~me?x=1&y=2_', '<https://example.com/~me?x=1&y=2_>'],
    // One that would be escaped or formatted goes in brackets, and nothing in it is escaped, wherever it stands.
    ...['*b*', '*b', 'a*b', 'b*', '**b**', '_b_', '_b', 'b_', '__b__', '~b~', '~~b~~', 'a|b', '[b]', '(_b_)', 'Foo_(bar)', 'a_b/*c*', 'é_', '![a](b)'].map((path): [string, string] => [`http://x.y/${path}`, `<http://x.y/${path}>`]),
    ['HTTPS://x.y/*b* ftp://x.y/_c_', '<HTTPS://x.y/*b*> <ftp://x.y/_c_>'],
    // The sentence around it stays out of the link, and is escaped as ever.
    ['(see http://x.y/Foo_(bar)), http://x.y/*a*.', '(see <http://x.y/Foo_(bar)>), <http://x.y/*a*>.'],
    ['**http://x.y/a**', '\\*\\*<http://x.y/a>\\*\\*'], ['**see http://x.y/a_b.** http://x.y/c', '\\*\\*see <http://x.y/a_b>.\\*\\* http://x.y/c'], ['_http://x.y/a_', '\\_<http://x.y/a>\\_'],
    ['http://x.y/*a http://x.y/b*', '<http://x.y/*a> <http://x.y/b*>'],
    ['`http://x.y/a` "http://x.y/b"', '\\`<http://x.y/a>\\` "http://x.y/b"'], ['http://x.y/\\*b*', '<http://x.y/>\\\\\\*b\\*'],
    // GitHub would take a curly quote into the link.
    ['“http://x.y/a” http://x.y/"b"', '“<http://x.y/a>” <http://x.y/>"b"'],
    ['[bank](http://x.y/a) ![i](http://x.y/b)', '\\[bank\\](http://x.y/a) !\\[i\\](http://x.y/b)'],
    ['<http://x.y/a> http://x.y/<b>', '\\<<http://x.y/a>\\> <http://x.y/>\\<b\\>'],
    ['http://x.y/?a&copy;=1&#42;b', '<http://x.y/?a&copy%3B=1&#42%3Bb>'],
    // An address without http:// gets one with the brackets, which do not link it otherwise.
    ['www.x.y/*b* **www.x.y**', '<http://www.x.y/*b*> \\*\\*<http://www.x.y>\\*\\*'],
    ['_www.~~ www.x.y<b> www.~~http://x.y/~~', '\\_www\\.\\~\\~ <http://www.x.y>\\<b\\> www\\.\\~\\~<http://x.y/>\\~\\~'],
    // Not addresses. The long s is a letter that some patterns take for an s.
    ['http://*b* http:// xhttp://x.y/*b* http\u017f://x.y/*b*', 'http://\\*b\\* http:// xhttp://x.y/\\*b\\* http\u017f://x.y/\\*b\\*'],
  ];
  for (const [typed, written] of cases) {
    const out = chronicle(room({
      cards: [card('a', typed, { title: typed, score: 3 }), card('b', typed, { parentId: 'a' })], actions: [action('1', typed, typed, 'a')], stats: { [typed]: { beers: 2 } },
    }));
    for (const line of [`- **${written}** (3 points)`, `  - ${written}`, `  - Action: ${written} — ${written}`, `- [ ] ${written} — ${written}`, `- **Thirstiest Hero:** ${written}, 2 beers`]) {
      assert.ok(out.includes(`\n${line}\n`), `${line} in:\n${out}`);
    }
  }
});

test('group names and award winners cannot break the export either', () => {
  const out = chronicle(room({
    cards: [card('a', 'Lead\n# two', { title: '**x** | <b>' }), card('b', '- member', { parentId: 'a' })],
    stats: { '# *Bob*': { beers: 2 }, ['__proto__x']: { beers: 1 } },
  }));
  assert.ok(out.includes('\n- **\\*\\*x\\*\\* \\| \\<b\\>** (0 points)\n  - Lead # two\n  - \\- member\n'), out);
  assert.ok(out.includes('\n- **Thirstiest Hero:** \\# \\*Bob\\*, 2 beers\n'), out);
  assert.deepEqual(out.split('\n').filter((l) => l.startsWith('#')).length, 6, out);
});

test('heroes who tie for an award share it', () => {
  const out = chronicle(room({ stats: {
    Cy: { beers: 2, trees: 1, distance: 1604 }, Ada: { beers: 2, trees: 1, distance: 1600 }, Bo: { beers: 1, trees: 1, gongs: 3 },
  } }));
  for (const line of ['**Thirstiest Hero:** Ada and Cy, 2 beers each', '**Lumberjack:** Ada, Bo and Cy, 1 tree each', '**Bell Ringer:** Bo, 3 gongs', '**Wanderer:** Ada and Cy, 100 m each']) {
    assert.ok(out.includes(`\n- ${line}\n`), `${line} in:\n${out}`);
  }
});

test('secret awards appear only for those who earned them, and none is a second prize for the same thing', () => {
  const told = (stats: RoomView['stats']) => chronicle(room({ stats })).split('\n').filter((l) => l.startsWith('- **'));
  assert.deepEqual(told({ Ada: { faced: 1, monsterDmg: 3 }, Bo: { faced: 1 }, Cy: {} }), ['- **Monster Slayer:** Ada, 3 damage', '- **Pacifist:** Bo, faced the monsters and never struck one']);
  assert.deepEqual(told({ Ada: { swords: 1, ducks: 2 }, Bo: { ducks: 1, congas: 1 } }),
    ['- **Once and Future Hero:** Ada, pulled the sword from the stone', '- **Fowl Play:** Ada, 2 ducks provoked', '- **Head of the Conga:** Bo, 1 conga led']);
  // Lighting far more lamps than anyone else is told in place of the Lamplighter, not beside it.
  assert.deepEqual(told({ Ada: { lamps: 12 }, Bo: { lamps: 6 } }), ['- **Afraid of the Dark:** Ada, 12 lamps lit']);
  assert.deepEqual(told({ Ada: { lamps: 12 }, Bo: { lamps: 7 } }), ['- **Lamplighter:** Ada, 12 lamps lit']);
  assert.deepEqual(told({ Ada: { lamps: 5 } }), ['- **Lamplighter:** Ada, 5 lamps lit']);
  assert.deepEqual(told({ Ada: { lamps: 9 }, Bo: { lamps: 9 } }), ['- **Lamplighter:** Ada and Bo, 9 lamps lit each']);
});

test('a hero sent to a spot gets there, however slowly the page draws', () => {
  // From the square to the Treasure Trove. The game never counts a frame as longer than a twentieth of a second.
  for (const fps of [20, 25, 30, 45, 60, 144, 240]) {
    let { x, y } = SPAWN;
    const path = findPath(x, y, 8 * T + 8, 10 * T + 8);
    const length = path.length * T, step = 118 / fps;
    let frames = 0;
    while (path.length && frames < 10_000) {
      const [dx, dy] = follow(path, x, y, step);
      assert.ok(Math.hypot(dx, dy) <= step + 1e-9, `${fps} fps: no faster than walking`);
      x += dx; y += dy;
      assert.ok(!blocked(x, y), `${fps} fps: never into a wall`);
      frames++;
    }
    assert.equal(path.length, 0, `${fps} fps: arrived`);
    assert.ok(Math.hypot(x - (8 * T + 8), y - (10 * T + 10)) < 1.5, `${fps} fps: at the right spot`);
    assert.ok(frames / fps < (length / 118) * 1.3 + 0.5, `${fps} fps: took ${frames / fps} s`);
  }
});

test('name labels in a crowd make room for each other, and leave a hero on their own alone', () => {
  const clash = (b: { x: number; y: number; w: number; h: number }[]) => b.some((p, i) => b.some((q, j) => i < j
    && Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.min(p.y, q.y) > Math.max(p.y - p.h, q.y - q.h)));
  // Fifteen heroes round the boss, on the tiles nearest to it.
  const crowd = [[22, 17], [26, 17], [24, 18], [21, 16], [27, 16], [23, 18], [25, 18], [22, 18], [26, 18], [21, 17], [27, 17], [23, 17], [25, 17], [24, 19], [22, 19]]
    .map(([x, y], i) => ({ x: x * 16 + 8, y: y * 16 - 21, w: 24 + (i * 7) % 22, h: 10 }));
  const move = (b: typeof crowd, s: [number, number][]) => b.map((p, i) => ({ ...p, x: p.x + s[i][0], y: p.y + s[i][1] }));
  assert.ok(clash(crowd), 'they would overlap where they stand');
  const shifts = spread(crowd);
  assert.ok(!clash(move(crowd, shifts)), 'no label covers another');
  assert.deepEqual(shifts[0], [0, 0], 'the first to choose stays put');
  assert.deepEqual(spread(crowd, shifts), shifts, 'nobody moves while nothing changes');
  assert.deepEqual(spread([crowd[0], { ...crowd[1], x: 700 }]), [[0, 0], [0, 0]]);
});

test('text that a dying connection swallowed is sent again, once, and never twice over', () => {
  const at = (more: Partial<RoomView>) => room({ phase: 'gather', ...more });
  const add = { t: 'addCard', kind: 'monster', text: '  Staging  was down ' } as const;
  const mine = (id: string) => card(id, 'Staging was down', { mine: true });
  const empty = at({});

  let box = outbox();
  box.sent(add, empty, 0);
  assert.deepEqual(box.back(empty, 100), { again: [add], late: [] }, 'it never arrived: send it again');
  assert.deepEqual(box.back(at({ cards: [mine('a')] }), 200), { again: [], late: [] }, 'now it has');
  box.sent(add, empty, 0);
  assert.deepEqual(box.back(at({ cards: [mine('a')] }), 100).again, [], 'it arrived just before the connection went');
  box.sent(add, empty, 0);
  assert.deepEqual(box.back(at({ cards: [card('b', 'Staging was down')] }), 100).again, [add], "someone else's card in the same words isn't yours");

  // The same words twice are two cards.
  box = outbox();
  box.sent(add, at({ cards: [mine('a')] }), 0);
  box.sent(add, at({ cards: [mine('a')] }), 1);
  assert.deepEqual(box.back(at({ cards: [mine('a'), mine('b')] }), 100).again, [add]);

  // Seen while still connected: done with, even if the card is reworded or burned later.
  box = outbox();
  box.sent(add, empty, 0);
  box.seen(at({ cards: [mine('a')] }), 50);
  assert.deepEqual(box.back(empty, 100).again, []);
  // Turned down by the realm (it goes on without it): not brought up again later.
  box.sent(add, empty, 0);
  box.seen(empty, 60_000);
  assert.deepEqual(box.back(empty, 60_100).again, []);

  // Rewording a card, and pledging a quest.
  box = outbox();
  const edit = { t: 'editCard', id: 'a', text: 'Down for two days' } as const;
  box.sent(edit, at({ cards: [mine('a')] }), 0);
  assert.deepEqual(box.back(at({ cards: [mine('a')] }), 100).again, [edit]);
  assert.deepEqual(box.back(at({ cards: [card('a', 'Down for two days', { mine: true })] }), 200).again, []);
  const pledge = { t: 'addAction', text: 'Fix it', owner: 'Bob', cardId: 'a' } as const;
  box.sent(pledge, at({ phase: 'adventure' }), 0);
  assert.deepEqual(box.back(at({ phase: 'adventure' }), 100).again, [pledge]);
  assert.deepEqual(box.back(at({ phase: 'adventure', actions: [action('1', 'Fix it', 'Bob', 'a')] }), 200).again, []);

  // An Accept that came second was turned down, not lost: it is not sent again, however soon the connection drops.
  box = outbox();
  const accept = { ...pledge, accept: true } as const;
  box.sent(accept, at({ phase: 'adventure' }), 0);
  assert.deepEqual(box.back(at({ phase: 'adventure' }), 100).again, [accept], 'lost before the realm answered');
  box.turnedDown({ text: 'Fix it', owner: 'Bob', cardId: 'a' });
  assert.deepEqual(box.back(at({ phase: 'adventure' }), 200), { again: [], late: [] });
  // Another quest pledged for the same card is still waited for.
  box.sent({ ...pledge, accept: false }, at({ phase: 'adventure' }), 0);
  box.turnedDown({ text: 'Fix it', owner: 'Bob', cardId: 'a' });
  assert.equal(box.back(at({ phase: 'adventure' }), 100).again.length, 1);

  // A card the realm gave back is not sent again, but the same words sent twice are two cards.
  box = outbox();
  box.sent(add, empty, 0);
  box.sent(add, empty, 1);
  box.givenBack({ kind: 'monster', text: add.text });
  assert.deepEqual(box.back(empty, 100), { again: [add], late: [] });
  box.givenBack({ kind: 'monster', text: add.text });
  assert.deepEqual(box.back(empty, 200), { again: [], late: [] });
  // When only the first of two is given back, the second is done with once it shows.
  box.sent(add, empty, 0);
  box.sent(add, empty, 1);
  box.givenBack({ kind: 'monster', text: add.text });
  assert.deepEqual(box.back(at({ cards: [mine('a')] }), 100).again, []);
  box.sent(edit, at({ cards: [mine('a')] }), 0);
  box.givenBack({ kind: 'monster', id: 'b', text: edit.text });
  assert.equal(box.back(at({ cards: [mine('a')] }), 100).again.length, 1, 'another card');
  box.givenBack({ kind: 'monster', id: 'a', text: edit.text });
  assert.deepEqual(box.back(at({ phase: 'vote', cards: [mine('a')] }), 200), { again: [], late: [] });

  // The party moved on meanwhile: the player is told what was lost, once.
  box = outbox();
  box.sent(add, empty, 0);
  assert.deepEqual(box.back(at({ phase: 'muster' }), 100), { again: [], late: ['Staging was down'] });
  assert.deepEqual(box.back(at({ phase: 'muster' }), 200), { again: [], late: [] });
  // Walking, votes and the like are not text, and are let go.
  box.sent({ t: 'vote', id: 'a', coin: 'gold', d: 1 }, empty, 0);
  assert.deepEqual(box.back(empty, 100), { again: [], late: [] });
});

test('fifteen named heroes round the boss can all be read, whoever is looking', () => {
  const ring = [[22, 17], [26, 17], [24, 18], [21, 16], [27, 16], [23, 18], [25, 18], [22, 18], [26, 18], [21, 17], [27, 17], [23, 17], [25, 17], [24, 19], [22, 19], [26, 19]];
  const names = ['Priya', 'Tom', 'Elena', 'Marcus', 'Yuki', 'Dev', 'Hannah', 'Olu', 'Sofia', 'Ben', 'Ingrid', 'Rafael', 'Mei', 'Jonas', 'Nadia'];
  for (const badge of [7, 11]) for (const [me] of names.entries()) for (const start of [0, 5, 9]) {
    const crowd = names.map((n, i) => { const [x, y] = ring[(i + start) % ring.length]; return { n, id: i, rank: i === me ? 0 : i ? 2 : 1, x: x * 16 + 8, y: y * 16 + 8 - 31, w: badge + 4 + n.length * 4, h: 10 }; })
      .sort(firstToChoose);
    const at = spread(crowd).map(([dx, dy], i) => ({ ...crowd[i], x: crowd[i].x + dx, y: crowd[i].y + dy }));
    at.forEach((p, i) => at.slice(0, i).forEach((q) => assert.ok(Math.abs(p.x - q.x) >= (p.w + q.w) / 2 || Math.abs(p.y - q.y) >= p.h, `${names[me]} sees ${p.n} over ${q.n}`)));
  }
});

test('an action stays with its card when that card is grouped under another afterwards', () => {
  // Pledged against "slow" in the arena; then the party stepped back and grouped it under "flaky".
  const out = lines(room({ cards: [card('a', 'flaky'), card('b', 'slow', { parentId: 'a' })], actions: [action('1', 'buy a build server', 'Dev', 'b')] }));
  assert.deepEqual(out, ['- **flaky** (0 points)', '  - slow', '  - Action: buy a build server — Dev', '- [ ] buy a build server — Dev']);
});

test('the export carries the day on the clock of whoever exports it', () => {
  // By name: deleting TZ again would leave the last zone in force.
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const cases: [zone: string, now: string, day: string][] = [
    ['Asia/Tokyo', '2026-01-05T14:59:00Z', '2026-01-05'], // 23:59
    ['Asia/Tokyo', '2026-01-05T15:01:00Z', '2026-01-06'], // 00:01, still the 5th in UTC
    ['America/New_York', '2026-01-01T04:59:00Z', '2025-12-31'], // 23:59, already next year in UTC
    ['America/New_York', '2026-01-01T05:01:00Z', '2026-01-01'], // 00:01
  ];
  try {
    for (const [zone, now, day] of cases) {
      process.env.TZ = zone;
      mock.timers.enable({ apis: ['Date'], now: new Date(now) });
      assert.equal(chronicle(room({})).split('\n')[2], `Exported ${day}.`, `${now} in ${zone}`);
      mock.timers.reset();
    }
  } finally {
    mock.timers.reset();
    process.env.TZ = own;
  }
});

test('names keep off the monster, the signs and your hero', () => {
  const monster = { x: 384, y: 260, w: 78, h: 78 };
  const over = (a: LabelBox, b: LabelBox) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && a.y > b.y - b.h && b.y > a.y - a.h;
  const at = (box: LabelBox, [dx, dy]: [number, number]) => ({ ...box, x: box.x + dx, y: box.y + dy });
  for (const y of [262, 268, 276, 284]) for (const x of [360, 384, 400]) {
    // the name of a hero whose feet are at (x, y)
    const mine = { x, y: y - 31, w: 82, h: 10 };
    const [shift] = spread([mine], [], [monster]);
    assert.ok(!over(at(mine, shift), monster), `standing at ${x},${y}`);
    const body = { x, y, w: 14, h: 27 };
    assert.ok(!over(at(mine, shift), body), 'nor over the hero it belongs to');
    assert.deepEqual(spread([mine], [shift], [monster]), [shift], 'and it stays there');
  }
  assert.deepEqual(spread([{ x: 100, y: 100, w: 80, h: 10 }], [], [monster]), [[0, 0]], 'far away nothing moves');
});

test('a name drawn before its letters have loaded is drawn again once they have', () => {
  const asked: string[] = [], heard: (() => void)[] = [];
  const fonts = { load: async (_font: string, text = '') => { asked.push(text); return []; }, addEventListener: (name: string, fn: () => void) => { assert.equal(name, 'loadingdone'); heard.push(fn); } };
  let drawn = 0;
  const picture = lettered<number>(fonts as unknown as Fonts), name = (text: string) => picture(text, '8px x', text, () => ++drawn);
  assert.deepEqual([name('Борис'), name('Борис'), name('Ελένη')], [1, 1, 2], 'kept while nothing loads');
  assert.deepEqual(asked, ['Борис', 'Ελένη'], 'each asks for its own letters, once');
  heard.forEach((fn) => fn());
  assert.deepEqual([name('Борис'), name('Борис')], [3, 3]);
  assert.equal(lettered<number>(undefined)('a', '8px x', 'a', () => 7), 7, 'and it does without a page');
});
