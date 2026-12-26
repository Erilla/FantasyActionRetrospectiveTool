import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RoomView } from '../shared/types.ts';

/** Everything written on any canvas, and the font it was written in. */
const written: string[] = [], loaded: string[] = [];
function canvas() {
  const c = { width: 0, height: 0, getContext: () => ctx };
  const ctx: Record<string, unknown> = {
    font: '',
    measureText: (s: string) => ({ width: [...s].length * parseInt(String(ctx.font), 10) }),
    fillText: (s: string) => { written.push(s); },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  for (const f of ['fillRect', 'drawImage', 'putImageData', 'setTransform', 'translate', 'scale', 'save', 'restore', 'beginPath', 'rect', 'clip']) ctx[f] = () => {};
  return c;
}
Object.assign(globalThis, { document: {
  createElement: canvas,
  fonts: { load: async (_font: string, text: string) => { loaded.push(text); return []; } },
} });
const { groupPhoto, lineup, split } = await import('../client/src/photo.ts');

test('a party of any size lines up without two heroes or names meeting, or anyone leaving the picture', () => {
  for (const chars of [2, 9, 16]) for (let n = 1; n <= 100; n++) {
    const widest = (letters: number, folded: boolean) => (folded ? Math.ceil(chars / 2) : chars) * letters;
    const { scale, letters, folded, height, rows } = lineup(n, widest);
    const what = `${n} heroes, ${chars} letters`, wide = Math.max(widest(letters, folded), 24 * scale);
    assert.equal(rows.reduce((sum, r) => sum + r.xs.length, 0), n, what);
    assert.ok(height >= 900 && rows.at(-1)!.y + letters * 2 < height, what);
    for (const [i, r] of rows.entries()) {
      assert.ok(r.xs[0] - wide / 2 >= 0 && r.xs.at(-1)! + wide / 2 <= 1600, what);
      for (let k = 1; k < r.xs.length; k++) assert.ok(r.xs[k] - r.xs[k - 1] >= wide, what);
      // a head stays below the names of the row behind, and the sign
      assert.ok(r.y - 30 * scale > (i ? rows[i - 1].y + letters * (folded ? 2.4 : 1) : 150), what);
      if (i) assert.ok(r.xs.length - rows[i - 1].xs.length <= 1 && r.xs.length >= rows[i - 1].xs.length, what);
    }
  }
});

test('up to 30 heroes are drawn at least four times their size, however long their names', () => {
  for (const n of [1, 2, 8, 15, 30]) assert.ok(lineup(n, (letters) => 16 * letters).scale >= 4, String(n));
});

test('a name is folded at the space that leaves its lines most even', () => {
  assert.deepEqual(split('Garrick the Bold'), ['Garrick', 'the Bold']);
  assert.deepEqual(split('Constantinopolis'), ['Constantinopolis']);
  assert.deepEqual(split('A B C D'), ['A B', 'C D']);
});

test('the photo names the realm and the heroes, once their letters have loaded, and nothing of the cards', async () => {
  const hero = (id: number, name: string, more = {}) => ({ id, name, cls: 'mage', xp: 0, level: 3, beer: 0, cultist: false, crown: false, chicken: false, greyHat: false, ready: false, ...more });
  const room = {
    code: 'QWERT', conga: [1], topicOrder: ['m1'],
    players: [hero(1, 'Αλέξανδρος'), hero(2, 'Łucja'), hero(3, '🐉 Drake', { chicken: true }), hero(4, 'Дмитрий', { cultist: true })],
    cards: [{ id: 'm1', kind: 'monster', text: 'A secret card', title: 'A secret pack', score: 41, coins: { gold: 7, silver: 3, copper: 0 } }],
    actions: [{ id: 'a1', text: 'A secret quest', owner: 'Somebody', cardId: 'm1', done: false }],
  } as unknown as RoomView;
  const { names } = await groupPhoto(room);
  assert.deepEqual(names, room.players.map((p) => p.name));
  for (const name of names) assert.ok(loaded.includes(name), name);
  const year = String(new Date().getFullYear());
  const [date] = written.filter((w) => w.endsWith(year));
  assert.deepEqual([...new Set(written)].sort(), [...new Set([...names.flatMap((n) => (written.includes(n) ? [n] : split(n))), 'THE PARTY OF QWERT', date])].sort());
});
