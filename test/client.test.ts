import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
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
    ['see https://example.com/a_b/~me?x=1&y=2_', 'see https://example.com/a_b/~me?x=1&y=2_'],
  ];
  for (const [typed, written] of cases) {
    const out = lines(room({ cards: [card('a', typed, { score: 3 })], actions: [action('1', typed, typed, 'a')] }));
    assert.deepEqual(out, [`- ${written} (3 points)`, `  - Action: ${written} — ${written}`, `- [ ] ${written} — ${written}`]);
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
