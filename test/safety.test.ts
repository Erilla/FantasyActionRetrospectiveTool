import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { found, join, moveTo, saved, startServer, tempDataDir } from './helpers.ts';

/** Names that every plain object already has a property for. */
const RESERVED = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty'];

test('a hero named after a built-in property is a hero like any other, over a restart too', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'PROTO', 'Aldric');
  const elsewhere = await found(t, first, 'OTHER', 'Brynn');
  const odd = [];
  for (const name of RESERVED) odd.push(await join(t, first, 'PROTO', name));
  await gm.addCard('monster', 'Flaky builds');
  const { id } = gm.card('Flaky builds');

  for (const [i, hero] of odd.entries()) {
    hero.send({ t: 'mood', v: 5 });
    await hero.sees('the mood stone', (v) => v.myMood === 5 && v.mood[4] === i + 1);
    assert.deepEqual(hero.view.stats[hero.name], { moods: 1 }, hero.name);
  }
  // Nothing rubs off on anyone else, here or in another realm.
  await gm.settle(...odd);
  assert.equal(gm.view.myMood, 0);
  const newcomer = await join(t, first, 'PROTO', 'Cora');
  newcomer.send({ t: 'mood', v: 1 });
  await newcomer.sees('their first stone', (v) => v.stats.Cora?.moods === 1);
  elsewhere.send({ t: 'mood', v: 1 });
  await elsewhere.sees('their first stone', (v) => v.stats.Brynn?.moods === 1);

  await moveTo('muster', gm);
  await moveTo('vote', gm, ...odd);
  for (const hero of odd) {
    hero.send({ t: 'vote', id, coin: 'gold', d: 1 });
    await hero.sees('the coin spent', (v) => v.you.left.gold === 0 && v.cards[0].my.gold === 1);
  }
  await moveTo('adventure', gm, ...odd);
  assert.deepEqual(gm.card('Flaky builds').coins, { gold: RESERVED.length, silver: 0, copper: 0 });
  for (const [i, hero] of odd.entries()) {
    gm.send({ t: 'addAction', text: `Quest ${i}`, owner: hero.name, cardId: null });
    const before = await gm.sees('the quest', (v) => v.actions.length === i + 1);
    const xp = before.players.find((p) => p.name === hero.name)!.xp;
    gm.send({ t: 'toggleAction', id: before.actions[i].id });
    await gm.sees('its owner rewarded', (v) => v.players.find((p) => p.name === hero.name)!.xp === xp + 50);
  }
  await saved(first, 'PROTO', (save) => save.actions.filter((a: { done: boolean }) => a.done).length === RESERVED.length);
  const before = gm.view;
  await first.stop('SIGKILL');

  const second = await startServer(t, dataDir);
  for (const hero of odd) {
    const back = await join(t, second, 'PROTO', hero.name, hero.token);
    const { xp } = before.players.find((p) => p.name === hero.name)!;
    assert.equal(back.view.players.find((p) => p.name === hero.name)!.xp, xp);
    assert.equal(back.view.myMood, 5);
    assert.equal(back.view.stats[hero.name].moods, 1);
    assert.equal(back.view.you.left.gold, 0);
    // The loaded data is as safe to write to as it was before.
    back.send({ t: 'mood', v: 4 });
    await back.sees('a new stone', (v) => v.myMood === 4 && v.stats[hero.name].moods === 2);
  }
  const fresh = await join(t, second, 'PROTO', 'Dorn');
  fresh.send({ t: 'mood', v: 1 });
  await fresh.sees('their first stone', (v) => v.stats.Dorn?.moods === 1);
});

test('a save never replaces the old one until it is whole', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const file = path.join(dataDir, 'WHOLE.json');
  const server = await startServer(t, dataDir);
  const gm = await found(t, server, 'WHOLE', 'Aldric');
  // A big realm, so a write in place would be caught half done.
  for (let i = 0; i < 30; i++) gm.send({ t: 'addCard', kind: 'monster', text: `${i} ${'x'.repeat(270)}` });
  await gm.sees('the cards', (v) => v.cards.length === 30);
  await saved(server, 'WHOLE', (save) => save.cards.length === 30);
  // A file replaced by a rename is a different file; one written over is the same one.
  const before = fs.statSync(file, { bigint: true }).ino;
  gm.send({ t: 'mood', v: 3 });
  await saved(server, 'WHOLE', (save) => save.mood.Aldric === 3);
  assert.notEqual(fs.statSync(file, { bigint: true }).ino, before);
  assert.deepEqual(fs.readdirSync(dataDir), ['WHOLE.json'], 'no temporary file is left');
});

test('a temporary file left by a crash is never taken for a realm, and does not stop saving', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'CRASH', 'Aldric');
  await first.stop('SIGKILL');
  // The crash came while the next save was being written, and another realm's very first one.
  fs.writeFileSync(path.join(dataDir, 'CRASH.json.tmp'), '{"code":"CRASH","cards":[{"id');
  fs.writeFileSync(path.join(dataDir, 'GHOST.json.tmp'), JSON.stringify({ code: 'GHOST', phase: 'gather', gm: 'Nobody', cards: [], actions: [], xp: {}, heroes: [] }));

  const second = await startServer(t, dataDir);
  const back = await join(t, second, 'CRASH', 'Aldric', gm.token);
  await back.addCard('treasure', 'Safe and sound');
  await saved(second, 'CRASH', (save) => save.cards.length === 1);
  const ghost = await found(t, second, 'GHOST', 'Brynn');
  assert.equal(ghost.view.gm, 'Brynn');
  assert.deepEqual(fs.readdirSync(dataDir).sort(), ['CRASH.json', 'GHOST.json']);
});

test('a save that fails is tried again', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const server = await startServer(t, dataDir);
  const gm = await found(t, server, 'RETRY', 'Aldric');
  // A folder where the temporary file should go makes every save fail until it is gone.
  const inTheWay = path.join(dataDir, 'RETRY.json.tmp');
  fs.mkdirSync(inTheWay);
  await gm.addCard('monster', 'Unsaved');
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'RETRY.json'), 'utf8')).cards.length, 0, 'the old save is untouched');
  fs.rmdirSync(inTheWay);
  await saved(server, 'RETRY', (save) => save.cards.length === 1);
});
