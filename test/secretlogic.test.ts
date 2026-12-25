import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DUMMY, MW, POND, RING_START, SPAWN, T, TREES, at, blocked, felled, findPath, freeSpot, solidTile } from '../shared/map.ts';
import { gaze, pondDuck, stepDuck } from '../client/src/secrets.ts';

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
