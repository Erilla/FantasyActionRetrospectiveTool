import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DUMMY, MW, POND, RING_START, SPAWN, T, TREES, at, blocked, felled, findPath, freeSpot, solidTile } from '../shared/map.ts';
import { gaze, konami, pondDuck, says, stepDuck } from '../client/src/secrets.ts';

afterEach(() => felled.clear());
const DT = 1 / 60;
const dry = (x: number, y: number) => !solidTile(Math.floor(x / T), Math.floor(y / T));

test('the duck walks after a hero the way they went, keeps a little behind, and goes home over dry land', () => {
  const duck = pondDuck(), hero = { x: POND.x, y: POND.y + 40 };
  assert.equal(stepDuck(duck, null, DT), null);
  assert.equal(stepDuck(duck, hero, DT), 'ashore');
  const route = findPath(hero.x, hero.y, SPAWN.x, SPAWN.y);
  let far = 0, wasDry = false;
  for (let i = 0; i < 900; i++) {
    const to = route[0];
    if (to) {
      const d = Math.hypot(to[0] - hero.x, to[1] - hero.y), k = Math.min(1, (118 * DT) / (d || 1));
      hero.x += (to[0] - hero.x) * k; hero.y += (to[1] - hero.y) * k;
      if (d < 2) route.shift();
    }
    assert.equal(stepDuck(duck, hero, DT), null);
    if (dry(duck.x, duck.y)) wasDry = true; else assert.ok(!wasDry, `the duck is in something solid at ${duck.x}, ${duck.y}`);
    if (i > 120) far = Math.max(far, Math.hypot(duck.x - hero.x, duck.y - hero.y));
  }
  assert.equal(route.length, 0);
  assert.ok(far < 80, `it fell ${far} behind`);
  assert.ok(Math.hypot(duck.x - hero.x, duck.y - hero.y) > 10, 'it does not stand on the hero');

  let steps = 0;
  while (stepDuck(duck, null, DT) !== 'home') assert.ok(++steps < 60 * 30, 'it never got home');
  assert.ok(Math.abs(duck.x - POND.x) <= 26 && Math.abs(duck.y - POND.y) <= 18);
  assert.equal(duck.mode, 'pond');
});

test('a duck whose hero is far off, or is taken into the ring, is there at once but stays out of the ring', () => {
  const duck = pondDuck(), hero = { x: 10 * T, y: 26 * T };
  stepDuck(duck, hero, DT);
  stepDuck(duck, hero, DT);
  assert.ok(Math.hypot(duck.x - hero.x, duck.y - hero.y) < 30);
  [hero.x, hero.y] = RING_START[0];
  for (let i = 0; i < 60; i++) stepDuck(duck, hero, DT);
  assert.ok(duck.x < 33 * T, 'it waits by the signpost');
});

test('the scarecrow watches only a hero who is alone with it', () => {
  const x = DUMMY.x * T + 8, y = DUMMY.y * T + 14;
  assert.equal(gaze({ x: x - 50, y }, []), -1);
  assert.equal(gaze({ x: x + 50, y: y + 20 }, []), 1);
  assert.equal(gaze({ x: x + 3, y: y + 30 }, []), 0);
  assert.equal(gaze({ x: x - 300, y }, []), null);
  assert.equal(gaze({ x: x - 50, y }, [{ x: x + 40, y }]), null);
  assert.equal(gaze({ x: x - 50, y }, [{ x: x + 400, y }]), -1);
});

test('the old code is known by its last ten keys, and by nothing less', () => {
  const code = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  const at = (keys: string[]) => { const heard = konami(); return keys.flatMap((k, i) => (heard(k) ? [i] : [])); };
  assert.deepEqual(at(code), [9]);
  assert.deepEqual(at(['ArrowUp', 'x', 'ArrowUp', ...code]), [12], 'whatever came before');
  assert.deepEqual(at([...code, ...code]), [9, 19]);
  assert.deepEqual(at([...code.slice(0, 8), 'B', 'A']), [9], 'capitals will do');
  assert.deepEqual(at([...code.slice(0, 9), 'x', 'a']), []);
  assert.deepEqual(at([...code].reverse()), []);
  const heard = konami();
  for (const k of code.slice(0, 9)) heard(k);
  heard(null);
  assert.equal(heard('a'), false, 'typing in a box in the middle of it starts it afresh');
});

test('"it works on my machine" is heard in any capitals and punctuation, but not in other words', () => {
  for (const text of ['It works on my machine', 'IT WORKS ON MY MACHINE!!!', '"it works... on *my* machine"', 'But it works on my machine, said everyone', 'It\u00a0works  on my-machine', 'It wo\u200brks on my machine', '\uff29t works on my machine', 'I\u0336t\u0336 \u0336w\u0336o\u0336r\u0336k\u0336s\u0336 on my machine']) assert.equal(says(text), true, text);
  for (const text of ['', 'It works', 'It works on my machines', 'It works on your machine', 'Nit works on my machine', 'It never works on my machine', 'machine my on works it']) assert.equal(says(text), false, text);
});

test('a hero whom the forest grows back round is put on open ground beside it, and nobody else is moved', () => {
  assert.equal(freeSpot(SPAWN.x, SPAWN.y), null);
  for (const i of TREES) felled.add(i);
  const stood = TREES.map((i) => [(i % MW) * T + 8, Math.floor(i / MW) * T + 10] as const);
  for (const [x, y] of stood) assert.equal(freeSpot(x, y), null);
  felled.clear();
  for (const [x, y] of stood) {
    const spot = freeSpot(x, y);
    assert.ok(spot && !blocked(...spot), `stuck at ${x}, ${y}`);
    assert.ok(Math.hypot(spot[0] - x, spot[1] - y) < 40, 'not far');
    assert.ok(findPath(spot[0], spot[1], SPAWN.x, SPAWN.y).length, 'with a way out');
  }
});
