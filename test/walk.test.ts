import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { FIRE, MH, MW, POND, RING_EXIT, RING_START, SPAWN, T, TREES, at, blocked, felled, findPath, follow } from '../shared/map.ts';
import { El, page } from './page.ts';
import { answer, landing, trail } from '../client/src/walk.ts';

afterEach(() => felled.clear());
const spawn = { x: SPAWN.x, y: SPAWN.y };
const sent = (x: number, y: number, from = spawn) => answer(findPath(from.x, from.y, x, y), from, { x, y });

test('a click is answered at the spot where the hero stops, which is not quite where it was', () => {
  for (const [x, y] of [[24 * T + 1, 18 * T + 1], [31 * T + 15, 20 * T + 15], [36 * T, 9 * T]]) {
    const path = findPath(spawn.x, spawn.y, x, y), said = answer(path, spawn, { x, y })!;
    assert.equal(said.ok, true);
    assert.ok(!blocked(said.x, said.y));
    assert.deepEqual([Math.floor(said.x / T), Math.floor(said.y / T)], [Math.floor(x / T), Math.floor(y / T)]);
    const hero = { ...spawn };
    for (let i = 0; i < 3000 && path.length; i++) { const [dx, dy] = follow(path, hero.x, hero.y, 2); hero.x += dx; hero.y += dy; }
    assert.ok(Math.hypot(hero.x - said.x, hero.y - said.y) < 1.5, 'the hero stops on the marker');
    assert.equal(landing(path), null, 'and it is gone on arrival');
  }
});

test('water, solid things, the fenced ring and the edge of the world are refused at the click itself', () => {
  for (const [x, y] of [[POND.x, POND.y], [FIRE.x * T + 3, FIRE.y * T + 3], RING_START[0], [-20, 50], [MW * T + 9, MH * T + 9]]) assert.deepEqual(sent(x, y), { x, y, ok: false });
});

test('a click on the tile the hero stands on is neither a walk nor a refusal', () => {
  assert.equal(sent(spawn.x + 1, spawn.y + 1), null);
});

test('a felled tree is a place to walk to; a standing one is not', () => {
  const i = TREES.find((i) => { felled.add(i); const ok = sent((i % MW) * T + 8, Math.floor(i / MW) * T + 8)?.ok; felled.clear(); return ok; })!;
  const x = (i % MW) * T + 8, y = Math.floor(i / MW) * T + 8;
  assert.equal(sent(x, y)!.ok, false);
  felled.add(i);
  assert.equal(sent(x, y)!.ok, true);
});

test('the trail shortens from the hero\'s end as they walk, and its dots stay put', () => {
  const path = findPath(spawn.x, spawn.y, 36 * T, 9 * T), hero = { ...spawn }, first = trail(path, hero), end = landing(path)!;
  assert.ok(first.length > 20);
  let before = first.length;
  while (path.length) {
    const dots = trail(path, hero);
    assert.ok(dots.length <= before);
    before = dots.length;
    dots.forEach((d, k) => {
      assert.ok(Math.hypot(d.x - first[k].x, d.y - first[k].y) < 2);
      assert.ok(Math.hypot(d.x - end.x, d.y - end.y) > 7, 'clear of the marker');
    });
    const [dx, dy] = follow(path, hero.x, hero.y, 2);
    hero.x += dx; hero.y += dy;
  }
  assert.deepEqual(trail(path, hero), []);
});

test('in the game, the marker goes with the walk, whatever ends it', async () => {
  // A picture that takes any stroke, and a clock that ticks when told to.
  const ctx = (): object => new Proxy({ measureText: () => ({ width: 8 }), createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }), getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => {}), set: () => true });
  Object.assign(El.prototype, { getContext: ctx, offsetHeight: 0 });
  const heard: Record<string, (e: object) => void> = {};
  let frame: (now: number) => void = () => {}, now = performance.now();
  Object.assign(globalThis, {
    matchMedia: () => ({ matches: false }), innerWidth: 800, innerHeight: 500, setInterval: () => 0,
    addEventListener: (name: string, fn: (e: object) => void) => { heard[name] = fn; },
    cancelAnimationFrame() {}, requestAnimationFrame: (fn: (now: number) => void) => { frame = fn; return 0; },
  });
  page.game = new El('canvas');
  const game = await import('../client/src/game.ts');
  const { G } = await import('../client/src/state.ts');
  G.send = () => true;
  game.start(page.game as unknown as HTMLCanvasElement);
  const run = (frames: number) => { for (let i = 0; i < frames; i++) frame(now += 16); };
  // The window is 400 by 250 at twice the size, with the hero in the middle, 8 above their feet.
  const click = (x: number, y: number) => { const p = game.myPos(); page.game.fire('pointerdown', { clientX: (x - p.x + 200) * 2, clientY: (y - p.y + 133) * 2 }); };
  const key = (key: string, up = false) => heard[up ? 'keyup' : 'keydown']({ key, preventDefault() {} });
  const from = (x = spawn.x, y = spawn.y) => { game.place(x, y); run(2); };
  const spot = { x: 24 * T + 8, y: 18 * T + 10 }, other = { x: 27 * T + 8, y: 19 * T + 10 };

  from(); click(spot.x + 5, spot.y - 5); run(3);
  assert.deepEqual(game.heading(), spot);
  click(other.x, other.y); run(3);
  assert.deepEqual(game.heading(), other, 'a new click moves it');
  run(200);
  assert.equal(game.heading(), null, 'arrival');
  assert.ok(Math.hypot(game.myPos().x - other.x, game.myPos().y - other.y) < 3);

  from(); click(spot.x, spot.y); run(3); key('w'); run(1); key('w', true); run(1);
  assert.equal(game.heading(), null, 'the keyboard');

  from(); click(spot.x, spot.y); run(3); click(FIRE.x * T + 8, FIRE.y * T + 8); run(1);
  assert.equal(game.heading(), null, 'a click that leads nowhere');

  from(); click(spot.x, spot.y); run(3); game.place(...RING_EXIT[0]); run(1);
  assert.equal(game.heading(), null, 'being moved');

  // A tree that comes back across the way: the hero can get no further.
  from();
  const wall = TREES.find((i) => {
    const x = (i % MW) * T + 8, y = Math.floor(i / MW) * T + 10;
    felled.add(i);
    const ok = !blocked(x - T, y) && !blocked(x + T, y) && findPath(x - T, y, x + T, y).length === 2;
    felled.clear();
    return ok;
  })!;
  const [wx, wy] = [(wall % MW) * T + 8, Math.floor(wall / MW) * T + 10];
  felled.add(at(wall % MW, Math.floor(wall / MW)));
  from(wx - T, wy);
  game.walkTo(Math.floor(wx / T) + 1, Math.floor(wy / T)); run(1);
  assert.ok(game.heading());
  felled.clear(); run(60);
  assert.equal(game.heading(), null, 'getting stuck');
});
