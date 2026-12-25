import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import type { Fx } from '../shared/types.ts';
import { FELL_HITS, GONG, MW, POND, T, TREES, choppable } from '../shared/map.ts';
import { found, join, moveTo, saved, startServer, tempDataDir, type Hero } from './helpers.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const heard = (hero: Hero, k: Fx['k']) => hero.fx.filter((f) => f.k === k);
const crowned = (hero: Hero) => hero.view.players.filter((p) => p.crown).map((p) => p.name);
const standAt = (hero: Hero, x: number, y: number) => hero.send({ t: 'move', x, y, dir: 0, moving: false });
const standBy = (hero: Hero, i: number) => standAt(hero, (i % MW) * T + 8, Math.floor(i / MW) * T + 20);
const ROCKS = [...Array(MW * 40).keys()].filter((i) => choppable(i) === 'rock');
/** A saved realm in which Aldric and Brynn have played. */
const save = (dataDir: string, code: string, more: object) =>
  fs.writeFileSync(path.join(dataDir, `${code}.json`), JSON.stringify({ code, phase: 'muster', gm: 'Aldric', cards: [], actions: [], xp: { Aldric: 0, Brynn: 0 }, topicOrder: [], topicIndex: 0, ...more }));
/** Every one of these tiles, one blow from falling. Blows are forgotten after a minute, so make it just before it is read. */
const nearlyDown = (...tiles: number[]) => Object.fromEntries(tiles.map((i) => [i, { hits: FELL_HITS - 1, at: Date.now() }]));
const down = (tiles: number[]) => Object.fromEntries(tiles.map((i) => [i, { hits: FELL_HITS, at: 1 }]));
async function skip(hero: Hero, stones: number) {
  const thrown = () => hero.fx.filter((f) => f.k === 'poke' && f.what === 'stone' && f.by === hero.view.you.id).length;
  for (let i = 0; i < stones; i++) {
    const n = thrown();
    hero.send({ t: 'poke', what: 'stone' });
    // Counted from when the server took the last one: two that reach it together are one stone.
    await hero.until('the stone', () => thrown() > n);
    await wait(270);
  }
}

// Each has a server of its own and mostly waits, so they run side by side.
describe('secrets', { concurrency: 4 }, () => {
test('the duck follows whoever skips ten stones, for a while, and then rests', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t, undefined, { DUCK_MS: '2500' });
  const gm = await found(t, server, 'DUCK', 'Aldric');
  const brynn = await join(t, server, 'DUCK', 'Brynn');
  // Stones thrown from anywhere else don't bother it, and nor do ten from two heroes.
  await skip(gm, 5);
  for (const hero of [gm, brynn]) standAt(hero, POND.x, POND.y + 40);
  await Promise.all([skip(gm, 9), skip(brynn, 9)]);
  await gm.settle(brynn);
  assert.equal(gm.view.duck, null);
  await skip(brynn, 1);
  for (const hero of [gm, brynn]) await hero.sees('the duck ashore', (v) => v.duck === brynn.view.you.id);
  // It has one enemy at a time.
  await skip(gm, 1);
  await gm.settle();
  assert.equal(gm.view.duck, brynn.view.you.id);
  await gm.sees('the duck gone home', (v) => v.duck === null);
  await skip(gm, 1);
  await skip(brynn, 1);
  await gm.settle();
  assert.equal(gm.view.duck, null, 'it is left in peace for a while');
  // Everyone starts again once it is rested.
  await wait(2500);
  await skip(gm, 10);
  await brynn.sees('the duck ashore again', (v) => v.duck === gm.view.you.id);
  gm.disconnect();
  await brynn.sees('the duck gone home at once', (v) => v.duck === null);
});

test('felling the last tree raises the spirit, and the forest grows back but the rocks stay broken', { timeout: 60_000 }, async (t) => {
  assert.ok(TREES.length > 10 && TREES.every((i) => choppable(i) === 'tree'));
  const dataDir = tempDataDir(t);
  const [last, second, ...rest] = TREES;
  save(dataDir, 'WOODS', { felled: { ...down([...rest, ROCKS[0]]), ...nearlyDown(last, second) } });
  const server = await startServer(t, dataDir);
  const gm = await join(t, server, 'WOODS', 'Aldric');
  const brynn = await join(t, server, 'WOODS', 'Brynn');
  const fell = async (i: number) => {
    standBy(gm, i);
    gm.send({ t: 'chop', i });
    await gm.until('the tree falling', () => gm.fx.some((f) => f.k === 'chop' && f.i === i && f.done));
    await wait(300);
  };
  await fell(second);
  await gm.settle(brynn);
  assert.equal(heard(brynn, 'spirit').length, 0, 'one tree is left');
  await fell(last);
  await brynn.until('the spirit', () => heard(brynn, 'spirit').length === 1);
  assert.deepEqual(heard(brynn, 'spirit'), [{ k: 'spirit', i: last }]);
  assert.equal(Object.keys(brynn.view.felled).length, TREES.length + 1, 'it has its say first');
  await brynn.until('the forest', () => heard(brynn, 'regrow').length === 1);
  await brynn.sees('the forest', (v) => Object.keys(v.felled).join() === String(ROCKS[0]));
  await saved(server, 'WOODS', (s) => Object.keys(s.felled).join() === String(ROCKS[0]));
});

test('a realm read back with no tree standing has its forest again', { timeout: 30_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'BARE', { felled: down([...TREES, ROCKS[1]]) });
  const gm = await join(t, await startServer(t, dataDir), 'BARE', 'Aldric');
  assert.deepEqual(gm.view.felled, { [ROCKS[1]]: FELL_HITS });
});

test('the gong calls a ghost only while every lamp is out, and not each time', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'GHOST', 'Aldric');
  const brynn = await join(t, server, 'GHOST', 'Brynn');
  standAt(gm, GONG.x * T + 8, GONG.y * T + 20);
  const ring = async () => {
    const n = gm.fx.filter((f) => f.k === 'poke' && f.what === 'gong').length;
    await wait(3100);
    gm.send({ t: 'poke', what: 'gong' });
    await gm.until('the gong', () => gm.fx.filter((f) => f.k === 'poke' && f.what === 'gong').length === n + 1);
    await gm.settle(brynn);
  };
  gm.send({ t: 'lamp', i: 3 });
  await gm.sees('a lamp lit', (v) => v.lamps[3]);
  await ring();
  assert.equal(heard(brynn, 'ghost').length, 0);
  await wait(300);
  gm.send({ t: 'lamp', i: 3 });
  await gm.sees('the lamp out', (v) => !v.lamps[3]);
  await ring();
  assert.equal(heard(brynn, 'ghost').length, 1);
  await ring();
  assert.equal(heard(brynn, 'ghost').length, 1);
});

/** Breaks a rock that is one blow from it. */
async function breakRock(hero: Hero, i: number) {
  standBy(hero, i);
  hero.send({ t: 'chop', i });
  await hero.until('the rock breaking', () => hero.fx.some((f) => f.k === 'chop' && f.i === i && f.done));
}

test('a lucky rock holds a sword, a lucky pull wins the crown, and there is only one of each', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'SWORD', { felled: nearlyDown(ROCKS[0], ROCKS[1]) });
  const first = await startServer(t, dataDir, { LUCK: '0' });
  const gm = await join(t, first, 'SWORD', 'Aldric');
  const brynn = await join(t, first, 'SWORD', 'Brynn');
  assert.equal(gm.view.sword, null);
  gm.send({ t: 'pull' });
  await breakRock(gm, ROCKS[0]);
  await brynn.sees('the sword', (v) => v.sword?.i === ROCKS[0] && !v.sword.out);
  assert.deepEqual(heard(brynn, 'sword'), [{ k: 'sword', i: ROCKS[0] }]);
  // From across the map there is no reaching it.
  brynn.send({ t: 'pull' });
  await brynn.settle(gm);
  assert.deepEqual([heard(gm, 'pull'), crowned(gm)], [[], []]);

  standBy(brynn, ROCKS[0]);
  brynn.send({ t: 'pull' });
  await gm.sees('the crown', () => crowned(gm).join() === 'Brynn');
  assert.deepEqual([heard(gm, 'pull'), gm.view.sword], [[{ k: 'pull', by: brynn.view.you.id, ok: true }], { i: ROCKS[0], out: true }]);
  gm.send({ t: 'pull' });
  await wait(300);
  await breakRock(gm, ROCKS[1]);
  await gm.settle(brynn);
  assert.deepEqual([heard(brynn, 'sword').length, heard(brynn, 'pull').length, crowned(brynn)], [1, 1, ['Brynn']]);

  // Both last.
  await saved(first, 'SWORD', (s) => s.crown === 'Brynn');
  await first.stop('SIGKILL');
  const back = await join(t, await startServer(t, dataDir), 'SWORD', 'Brynn', brynn.token);
  assert.deepEqual([back.view.sword, crowned(back)], [{ i: ROCKS[0], out: true }, ['Brynn']]);
});

test('without luck a rock is a rock, and the sword stays where it is however fast it is pulled', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'PLAIN', { felled: nearlyDown(ROCKS[0]) });
  save(dataDir, 'STUCK', { felled: down([ROCKS[0]]), sword: { i: ROCKS[0], out: false } });
  save(dataDir, 'WRONG', { sword: { i: 'x' }, crown: { a: 1 } });
  const server = await startServer(t, dataDir, { LUCK: '0.99' });
  const plain = await join(t, server, 'PLAIN', 'Aldric');
  await breakRock(plain, ROCKS[0]);
  await plain.settle();
  assert.equal(plain.view.sword, null);

  const gm = await join(t, server, 'STUCK', 'Aldric');
  const brynn = await join(t, server, 'STUCK', 'Brynn');
  standBy(gm, ROCKS[0]);
  for (let i = 0; i < 20; i++) gm.send({ t: 'pull' });
  await gm.settle(brynn);
  assert.deepEqual(heard(brynn, 'pull'), [{ k: 'pull', by: gm.view.you.id, ok: false }]);
  await wait(1300);
  gm.send({ t: 'pull' });
  await gm.settle(brynn);
  assert.deepEqual([heard(brynn, 'pull').length, brynn.view.sword, crowned(brynn)], [2, { i: ROCKS[0], out: false }, []]);

  const wrong = await join(t, server, 'WRONG', 'Aldric');
  assert.deepEqual([wrong.view.sword, crowned(wrong)], [null, []]);
});

test('a crown does not hold a mistyped name: it goes on with the hero, and nothing is left of the old one', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'HEIR', { felled: down([ROCKS[0]]), sword: { i: ROCKS[0], out: false } });
  const server = await startServer(t, dataDir, { LUCK: '0' });
  const gm = await join(t, server, 'HEIR', 'Aldric');
  const typo = await join(t, server, 'HEIR', 'Coar');
  standBy(typo, ROCKS[0]);
  typo.send({ t: 'pull' });
  await gm.sees('the crown', () => crowned(gm).join() === 'Coar');
  await join(t, server, 'HEIR', 'Cora', typo.token);
  await gm.sees('the crown on the right name', () => crowned(gm).join() === 'Cora');
  await moveTo('vote', gm);
  await saved(server, 'HEIR', (s) => s.crown === 'Cora' && s.phase === 'vote');
  assert.doesNotMatch(fs.readFileSync(path.join(dataDir, 'HEIR.json'), 'utf8'), /Coar/);
});
});
