import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FINALE, type RoomView } from '../shared/types.ts';
import { page } from './page.ts';

const { clear, flights, health, lanes } = await import('../client/src/finale.ts');
const { G } = await import('../client/src/state.ts');
const { renderGm, setPrompt } = await import('../client/src/ui.ts');

test('however many quests there are, all strike within their step, in order, and can be read first', () => {
  for (const n of [1, 2, 5, 20, 300]) {
    const all = flights(n, FINALE.quests / 1000);
    assert.equal(all.length, n);
    all.forEach(({ from, to }, i) => {
      assert.ok(from >= 0 && to <= FINALE.quests / 1000 && to - from >= 1.29, `${n}: ${from} to ${to}`);
      if (i) assert.ok(to > all[i - 1].to);
    });
  }
});

test('quests and heroes share the dragon between them, and only the fall ends it', () => {
  const at = (step: 'rise' | 'quests' | 'blows' | 'fall', quests: number, struck = 0, landed = 0, here = 4) =>
    health({ step, quests: Array(quests).fill('q'), struck: Array(struck).fill(1) }, landed, here);
  assert.equal(at('rise', 5), 1);
  assert.deepEqual([0, 1, 5].map((l) => Math.round(at('quests', 5, 0, l) * 100)), [100, 88, 40]);
  assert.equal(at('blows', 5), 0.4);
  assert.equal(at('blows', 0), 1, 'with no quests the heroes have all of it to do');
  assert.equal(at('blows', 0, 2), 0.5);
  assert.equal(at('blows', 0, 4), 0);
  assert.equal(at('fall', 5), 0);
});

test('quests keep on the screen and off the dragon', () => {
  for (const [w, h, half] of [[1850, 830, 135], [1280, 720, 90], [390, 780, 90], [780, 390, 90]]) {
    const dragon = { left: w / 2 - half, right: w / 2 + half, top: h / 2 - 80, bottom: h / 2 + 80 };
    const all = lanes({ left: 10, right: w - 10, top: 90, bottom: h - 60 }, dragon, 36, 340);
    assert.ok(all.length > 1);
    for (const l of all) {
      assert.ok(l.x - l.w / 2 >= 9 && l.x + l.w / 2 <= w - 9, `${w}: ${JSON.stringify(l)}`);
      assert.ok(l.x + l.w / 2 <= dragon.left || l.x - l.w / 2 >= dragon.right || l.y + 18 <= dragon.top + 0.1 || l.y - 18 >= dragon.bottom - 0.1);
    }
  }
});

test('no quest shows its words behind a box, on a phone on its side either', () => {
  const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  const screens = [
    { w: 780, h: 390, dragon: box(298, 155, 480, 308), upper: [box(10, 10, 217, 120), box(228, 10, 590, 85), box(600, 10, 770, 62)], lower: [box(10, 333, 236, 380), box(462, 318, 770, 380)] },
    { w: 390, h: 780, dragon: box(105, 345, 287, 500), upper: [box(10, 10, 208, 120), box(218, 10, 380, 60), box(10, 128, 380, 202)], lower: [box(10, 656, 380, 698), box(10, 708, 380, 768)] },
    // The list of a big party reaches most of the way down.
    { w: 1850, h: 830, dragon: box(785, 330, 1065, 565), upper: [box(12, 12, 350, 135), box(580, 12, 1270, 100), box(1510, 12, 1838, 570)], lower: [box(12, 560, 306, 818), box(1540, 745, 1838, 818)] },
  ];
  for (const { w, h, dragon, upper, lower } of screens) for (const tall of [34, 56]) {
    const all = lanes(clear(upper, lower, w, h, dragon, tall), dragon, tall, 340);
    assert.ok(all.length >= 2);
    for (const l of all) for (const b of [...upper, ...lower]) {
      const off = l.x + l.w / 2 <= b.left || l.x - l.w / 2 >= b.right || l.y + tall / 2 <= b.top || l.y - tall / 2 >= b.bottom;
      assert.ok(off, `${w}x${h}, ${tall}: ${JSON.stringify(l)} is behind ${JSON.stringify(b)}`);
    }
  }
});

const finale = { step: 'blows', ms: 5000, of: 5000, quests: [], struck: [] as number[] };
const view = (gm: string, more: object = {}) => G.room = {
  code: 'DRAKE', phase: 'adventure', gm, gmOnline: true, you: { id: 1, name: 'Ada' }, players: [{ id: 1, name: 'Ada', cls: 'mage' }],
  cards: [], topicOrder: ['a'], topicId: null, timer: null, finale: { ...finale, ...more },
} as unknown as RoomView;

test('during the finale the Game Master has one button, to skip it, and nobody else has any', () => {
  const sent: unknown[] = [];
  G.send = (m) => { sent.push(m); return true; };
  renderGm(view('Ada'));
  const buttons = page.gm.querySelectorAll('button');
  assert.deepEqual(buttons.map((b) => b.textContent), ['Skip to the Chronicle >']);
  buttons[0].fire('click');
  assert.deepEqual(sent, [{ t: 'skipFinale' }]);
  renderGm(view('Bo'));
  assert.equal(page.gm.hidden, true);
});

test('the prompt asks for a blow until yours is given', () => {
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }) });
  view('Bo'); setPrompt(null);
  assert.deepEqual([page.prompt.hidden, page.prompt.textContent], [false, 'SPACE — Fireball!']);
  view('Bo', { struck: [1] }); setPrompt(null);
  assert.equal(page.prompt.hidden, true);
  view('Bo', { step: 'quests' }); setPrompt(null);
  assert.equal(page.prompt.hidden, true);
});
