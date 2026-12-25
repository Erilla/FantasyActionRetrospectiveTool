import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Fx } from '../shared/types.ts';
import { FIRE, SPAWN, T, findPath } from '../shared/map.ts';
import { march, roundFire, tread, type File, type Walker } from '../server/revels.ts';
import { found, join, moveTo, saved, startServer, type Hero, type TestServer } from './helpers.ts';

type Point = [number, number];
const HEARTH: Point = [FIRE.x * T + 8, FIRE.y * T + 10];
const about = (deg: number, r = 40): Point => [HEARTH[0] + Math.cos((deg * Math.PI) / 180) * r, HEARTH[1] + Math.sin((deg * Math.PI) / 180) * r];
const at = ([x, y]: Point) => ({ x, y });

// ---------- a single file, by a clock of its own ----------

/** Points a tenth of a second's walk apart along the way through `stops`. */
function way(...stops: Point[]) {
  const out: Point[] = [stops[0]];
  for (const [tx, ty] of stops.slice(1)) {
    for (;;) {
      const [x, y] = out.at(-1)!, d = Math.hypot(tx - x, ty - y);
      if (d < 1) break;
      const k = Math.min(1, 11.8 / d);
      out.push([x + (tx - x) * k, y + (ty - y) * k]);
    }
  }
  return out;
}
const route = (from: Point, to: Point) => way(from, ...findPath(...from, ...to));
/** Heroes walk the same way, each `gap` tenths of a second behind the last. Says when the dance began and ended, in seconds. */
function parade(steps: Point[], heroes: number, gap: number, opts: { aside?: number; quit?: { id: number; at: number }; lost?: number } = {}) {
  const walkers: Walker[] = Array.from({ length: heroes }, (_, id) => ({ id, x: 0, y: 0, moving: false, trail: [], trod: 0 }));
  let file: File | null = null, began = -1, ended = -1;
  for (let tick = 0; tick < steps.length + heroes * gap + 40; tick++) {
    walkers.forEach((w, i) => {
      const k = tick - i * gap;
      const [x, y] = steps[Math.max(0, Math.min(steps.length - 1, k))];
      w.moving = k > 0 && k < steps.length;
      tread(w, x, y + (opts.aside ?? 0) * i);
    });
    const here = walkers.filter((w) => !(opts.quit && w.id === opts.quit.id && tick >= opts.quit.at));
    if (tick % 3) continue;
    file = march(file, here, tick * 100, opts.lost === undefined ? -1e9 : tick >= opts.lost ? opts.lost * 100 : -1e9);
    if (file?.dancing && began < 0) began = tick / 10;
    if (!file?.dancing && began >= 0 && ended < 0) ended = tick / 10;
  }
  return { began, ended };
}
const LOOP: Point[] = [[384, 420], [440, 420], [440, 470], [330, 470], [330, 420], [440, 420], [440, 470], [330, 470], [330, 420], [440, 420], [440, 470], [330, 470]];

test('no walk between two places starts a conga, however neatly the party files along', () => {
  const places: Point[] = [[SPAWN.x, SPAWN.y], [6 * T + 8, 6 * T], [11 * T, 13 * T], [34 * T + 8, 6 * T], [39 * T, 13 * T], [24 * T, 28 * T], [10 * T, 22 * T + 8], [31 * T + 8, 31 * T], [38 * T, 25 * T + 8], [22 * T + 8, 8 * T + 8]];
  for (const [i, a] of places.entries()) for (const b of places.slice(i + 1)) for (const gap of [2, 3, 5]) assert.equal(parade(route(a, b), 5, gap).began, -1, `${a} to ${b}`);
});

test('three heroes winding about in single file dance until the line breaks', () => {
  const { began, ended } = parade(way(...LOOP), 3, 3);
  assert.ok(began >= 4 && began < 7, `began at ${began}`);
  assert.ok(ended > way(...LOOP).length / 10, `ended at ${ended}`);
  // So does once round the village.
  const round: Point[] = [[170, 264], [384, 300], [510, 264], [516, 410], [384, 440], [160, 440], [170, 264], [384, 300]];
  assert.ok(parade(way(...round), 4, 3).began > 0);
  // Two are no line, and nor are heroes on top of each other, side by side or strung out.
  assert.equal(parade(way(...LOOP), 2, 3).began, -1);
  assert.equal(parade(way(...LOOP), 4, 0).began, -1);
  assert.equal(parade(way(...LOOP), 4, 0, { aside: 20 }).began, -1);
  assert.equal(parade(way(...LOOP), 3, 12).began, -1);
});

test('a line that loses one of three soon breaks, but waits a little for a dropped connection', () => {
  const all = way(...LOOP).length;
  const walked = parade(way(...LOOP), 3, 3, { quit: { id: 2, at: 80 } });
  assert.ok(walked.ended > 8 && walked.ended < 10, `ended at ${walked.ended}`);
  const dropped = parade(way(...LOOP, ...LOOP), 3, 3, { quit: { id: 2, at: 80 }, lost: 80 });
  assert.ok(dropped.ended > 13 && dropped.ended < 16, `ended at ${dropped.ended}`);
  // With enough others the gap is closed up, and nobody stops.
  assert.ok(parade(way(...LOOP), 5, 3, { quit: { id: 2, at: 80 } }).ended > all / 10);
});

test('a hero whose reports come late or in bunches keeps their place in the line', () => {
  const loop = way([330, 420], [440, 420], [440, 470], [330, 470], [330, 420]).slice(0, -1);
  /** Four heroes walk for half a minute. Hero `who`'s report of each moment is `late` by so many ms. Gives every line that danced. */
  const lines = (who: number, late: (ms: number) => number, quit = Infinity) => {
    const walkers: Walker[] = Array.from({ length: 4 }, (_, id) => ({ id, x: loop[0][0], y: loop[0][1], moving: false, trail: [], trod: 0 }));
    const reports = walkers.map((_, i) => Array.from({ length: 300 }, (_, k) => ({ at: k * 100 + (i === who ? late(k * 100) : 0), k: k - i * 3 })).filter((r) => r.k > 0));
    let file: File | null = null;
    const seen: { now: number; line: string }[] = [];
    for (let now = 0; now < 30_000; now += 250) {
      walkers.forEach((w, i) => { while (reports[i].length && reports[i][0].at <= now) { w.moving = now < quit || i !== who; tread(w, ...loop[reports[i].shift()!.k % loop.length]); } });
      file = march(file, walkers, now, -1e9);
      if (file?.dancing) seen.push({ now, line: file.ids.join() });
    }
    return seen;
  };
  // A report late enough makes a hero seem to be overtaken for a moment, but it never puts them out of a line that has formed.
  const allIn = (seen: { line: string }[]) => seen.length > 90 && seen.slice(4).every((s) => s.line.split(',').length === 4);
  assert.ok(lines(0, () => 0).every((s) => s.line === '0,1,2,3'));
  for (const who of [0, 1, 2, 3]) {
    assert.ok(allIn(lines(who, (ms) => 300 - (ms % 300))), `hero ${who}, in threes`);
    assert.ok(allIn(lines(who, (ms) => (ms >= 12_000 && ms < 12_500 ? 12_500 - ms : 0))), `hero ${who}, held up once`);
  }
  // Whoever really stops is soon out of it, and the rest dance on.
  const left = lines(0, () => 0, 15_000).filter((s) => s.now > 15_000);
  const gone = left.find((s) => s.line === '1,2,3')!;
  assert.ok(gone.now >= 15_500 && gone.now <= 17_000, `out at ${gone.now}`);
  assert.equal(left.at(-1)!.line, '1,2,3');
});

test('the fire is only stood round if someone is on every side of it', () => {
  assert.equal(roundFire([0, 120, 240].map((d) => at(about(d)))), true);
  assert.equal(roundFire([0, 120, 240].map((d) => at(about(d, 90)))), false);
  assert.equal(roundFire([150, 180, 210].map((d) => at(about(d)))), false, 'the crowd where heroes arrive');
});

// ---------- on the server ----------

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const heard = (hero: Hero, k: Fx['k']) => hero.fx.filter((f) => f.k === k).length;
const go = (hero: Hero, [x, y]: Point, moving = false) => hero.send({ t: 'move', x, y, dir: 0, moving });
/** Walks up to a spot by the fire: two reports, as the first is where a hero appears. */
const gather = (heroes: Hero[]) => heroes.forEach((h, i) => { go(h, about(i * (360 / heroes.length), 50)); go(h, about(i * (360 / heroes.length))); });
async function party(t: Parameters<typeof startServer>[0], server: TestServer, realm: string, n = 3) {
  const heroes = [await found(t, server, realm, 'Aldric')];
  for (const name of ['Brynn', 'Cora', 'Dain', 'Edda'].slice(0, n - 1)) heroes.push(await join(t, server, realm, name));
  return heroes;
}

// Each has a server of its own and mostly waits.
describe('revels', { concurrency: 3 }, () => {
  test('the party sings when all of it stands round the fire, until someone leaves', { timeout: 60_000 }, async (t) => {
    const server = await startServer(t);
    const [gm, brynn, cora] = await party(t, server, 'SONG');
    gather([gm, brynn]);
    go(cora, about(240, 50)); go(cora, [HEARTH[0] - 200, HEARTH[1]]);
    await wait(2800);
    await gm.settle();
    assert.equal(gm.view.song, false, 'one is elsewhere');
    go(cora, about(240));
    for (const h of [gm, brynn, cora]) await h.sees('the song', (v) => v.song);
    assert.equal(heard(cora, 'song'), 1);

    // Someone who has only just arrived does not stop it, until they walk off.
    const dain = await join(t, server, 'SONG', 'Dain');
    await dain.sees('the song', (v) => v.song);
    go(dain, [SPAWN.x - 40, SPAWN.y]);
    await wait(700);
    await dain.settle(gm);
    assert.equal(gm.view.song, true);
    go(dain, [SPAWN.x - 60, SPAWN.y]);
    await gm.sees('silence', (v) => !v.song);
    // It isn't struck up again at once.
    go(dain, about(300));
    await wait(3000);
    await gm.settle();
    assert.equal(gm.view.song, false);
  });

  test('a dropped connection does not stop the song if it is soon back, and does if it is not', { timeout: 60_000 }, async (t) => {
    const server = await startServer(t);
    const [gm, brynn, cora] = await party(t, server, 'DROP');
    gather([gm, brynn, cora]);
    await gm.sees('the song', (v) => v.song);
    cora.disconnect();
    await gm.sees('Cora gone', (v) => v.players.length === 2);
    await wait(1500);
    const back = await join(t, server, 'DROP', 'Cora', cora.token);
    go(back, about(240));
    await wait(6500);
    await gm.settle();
    assert.deepEqual([gm.view.song, heard(gm, 'song')], [true, 1], 'it never stopped');
    back.disconnect();
    await gm.sees('silence', (v) => !v.song && v.players.length === 2);
  });

  test('nobody sings or dances in the adventure, and a song on the way there stops', { timeout: 60_000 }, async (t) => {
    const server = await startServer(t);
    const heroes = await party(t, server, 'HUSH');
    const [gm] = heroes;
    gather(heroes);
    await gm.sees('the song', (v) => v.song);
    await moveTo('adventure', gm);
    assert.equal(gm.view.song, false);
    // Twice as long as a dance takes to begin.
    const until = Date.now() + 9000;
    await dance(heroes, 'the end of the walk', () => Date.now() >= until);
    assert.ok(heroes[0].states.every((v) => !v.conga.length));
    gather(heroes);
    await wait(3000);
    await gm.settle();
    assert.deepEqual([gm.view.song, heard(gm, 'song'), heard(gm, 'conga')], [false, 1, 0]);
  });

  test('a conga is seen by all, takes in whoever joins the end, and stops with the walking', { timeout: 60_000 }, async (t) => {
    const server = await startServer(t);
    const heroes = await party(t, server, 'CONGA', 4);
    const [gm] = heroes, ids = heroes.map((h) => h.view.you.id);
    const [,,, last] = heroes;
    const step = await dance(heroes.slice(0, 3), 'a conga', () => last.view.conga.length > 0);
    assert.deepEqual(last.view.conga, ids.slice(0, 3));
    // The fourth only falls in behind them now.
    await dance(heroes, 'the fourth in line', () => last.view.conga.length > 3, step);
    assert.deepEqual([last.view.conga, heard(last, 'conga')], [ids, 1]);
    await gm.sees('the end of it', (v) => !v.conga.length);
    assert.deepEqual(heroes.map((h) => gm.view.stats[h.name]?.congas), [1, undefined, undefined, undefined], 'whoever led it is remembered');
  });

  test('when everyone toasts together the barkeep joins in, and the bunting stays up for the stage', { timeout: 60_000 }, async (t) => {
    const server = await startServer(t);
    const [gm, brynn, ...others] = await party(t, server, 'ROUND');
    let [cora] = others;
    await moveTo('muster', gm);
    const bar: Point = [10 * T, 23 * T];
    for (const h of [gm, brynn, cora]) { go(h, bar); go(h, [bar[0] + 4, bar[1]]); }
    const order = (...hs: Hero[]) => hs.forEach((h) => h.send({ t: 'poke', what: 'beer' }));
    const toast = async (h: Hero) => {
      const n = h.fx.length;
      h.send({ t: 'poke', what: 'cheers' });
      await h.until('the toast', () => h.fx.slice(n).some((f) => f.k === 'poke' && f.what === 'cheers' && f.by === h.view.you.id));
    };
    // Coming back where they stood, they count again as soon as they have a beer.
    cora.disconnect();
    await gm.sees('Cora gone', (v) => v.players.length === 2);
    cora = await join(t, server, 'ROUND', 'Cora', cora.token);
    go(cora, [bar[0] + 4, bar[1]]);
    order(gm, brynn);
    await gm.sees('two beers', (v) => v.players.filter((p) => p.beer).length === 2);
    await wait(300);
    await toast(gm); await toast(brynn);
    await gm.settle();
    assert.equal(gm.view.bunting, false, 'two are not a party');
    order(cora);
    await gm.sees('three beers', (v) => v.players.every((p) => p.beer));
    await wait(5000);
    await toast(cora);
    await toast(gm);
    await gm.settle();
    assert.equal(gm.view.bunting, false, 'Brynn\'s toast was long ago');
    await toast(brynn);
    for (const h of [gm, brynn, cora]) await h.sees('the bunting', (v) => v.bunting);
    await wait(1300);
    await toast(gm); await toast(brynn); await toast(cora);
    await gm.settle();
    assert.equal(heard(gm, 'round'), 1);
    // It is there for whoever comes later, and after a restart, and comes down with the stage.
    assert.equal((await join(t, server, 'ROUND', 'Dain')).view.bunting, true);
    await saved(server, 'ROUND', (s) => s.bunting === true);
    await moveTo('vote', gm);
    assert.equal(gm.view.bunting, false);
  });
});

/** Once round the farm and back to where it began, so that walking it again and again never takes a leap. */
const RING = way([330, 420], [440, 420], [440, 470], [330, 470], [330, 420]).slice(0, -1);
/**
 * Heroes wind about in single file until `done`, then stop. Nobody takes a step before the server has seen everyone's
 * last: a slow machine makes for a slow walk, but never breaks the line. `from` goes on from where another walk ended.
 */
async function dance(heroes: Hero[], what: string, done: () => boolean, from = 0): Promise<number> {
  const t0 = Date.now();
  let step = from;
  while (!done()) {
    assert.ok(Date.now() - t0 < 30_000, `Timed out waiting for ${what}. The line is ${JSON.stringify(heroes[0].view.conga)}`);
    step++;
    const round = wait(100);
    heroes.forEach((h, i) => { if (step > i * 3) go(h, RING[(step - i * 3) % RING.length], true); });
    await Promise.all(heroes.map((h) => h.settle()));
    await round;
  }
  heroes.forEach((h, i) => go(h, RING[Math.max(0, step - i * 3) % RING.length]));
  return step;
}
