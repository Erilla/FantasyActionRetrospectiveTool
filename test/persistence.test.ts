import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { LAMP_COUNT } from '../shared/types.ts';
import { found, join, moveTo, saved, startServer, tempDataDir } from './helpers.ts';

test('a realm survives a restart', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'KEEP', 'Aldric');
  await gm.addCard('monster', 'Flaky builds');
  await gm.addCard('monster', 'Slow builds');
  await moveTo('muster', gm);
  gm.send({ t: 'group', id: gm.card('Slow builds').id, into: gm.card('Flaky builds').id });
  await gm.sees('the pack', (v) => v.cards.some((c) => c.parentId));
  await moveTo('vote', gm);
  gm.send({ t: 'vote', id: gm.card('Flaky builds').id, coin: 'gold', d: 1 });
  await gm.sees('the coin spent', (v) => v.you.left.gold === 0);
  await saved(first, 'KEEP', (save) => save.cards[0].votes.Aldric?.gold === 1);
  const before = gm.view;
  // No warning, as in a crash: only what was already saved can come back.
  await first.stop('SIGKILL');

  const second = await startServer(t, dataDir);
  const back = await join(t, second, 'KEEP', 'Aldric', gm.token);
  assert.equal(back.view.phase, 'vote');
  assert.equal(back.view.gm, 'Aldric');
  assert.deepEqual(back.view.cards, before.cards);
  assert.deepEqual(back.view.you.left, before.you.left);
  assert.equal(back.view.players[0].xp, before.players[0].xp);
});

test('a change made just before a clean shutdown is saved', {
  timeout: 45_000,
  skip: process.platform === 'win32' && 'Windows cannot deliver SIGTERM to node (it just ends the process); CI runs this on Linux',
}, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'LAST', 'Aldric');
  await gm.addCard('treasure', 'Saved at the last moment');
  // Straight away, well inside the second the server waits before it saves.
  const ended = await first.stop('SIGTERM');
  assert.deepEqual(ended, { code: 0, signal: null });
  assert.equal(await gm.closed, 1012, 'the client is told the server is restarting');

  const second = await startServer(t, dataDir);
  const back = await join(t, second, 'LAST', 'Aldric', gm.token);
  assert.equal(back.card('Saved at the last moment').mine, true);
});

test('a realm that is never still is saved all the same, but not for every change', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'BUSY', 'Aldric');
  await moveTo('adventure', gm);
  gm.send({ t: 'addAction', text: 'Pledged at the start', owner: '', cardId: null });
  await gm.sees('the quest', (v) => v.actions.length === 1);
  const file = path.join(server.dataDir, 'BUSY.json');
  // A change every tenth of a second, well inside the time the server waits before it saves.
  let changes = 0;
  const writes = new Set<bigint>();
  const play = setInterval(() => gm.send({ t: 'mood', v: 1 + (changes++ % 5) }), 100);
  // The file may be about to be replaced, and on Windows cannot be looked at just then.
  const look = setInterval(() => { try { writes.add(fs.statSync(file, { bigint: true }).mtimeNs); } catch { /* look again */ } }, 10);
  try {
    await saved(server, 'BUSY', (save) => save.actions.length === 1);
    assert.ok(changes < 50, `it took ${changes} changes to be saved once`);
    writes.clear();
    changes = 0;
    await gm.until('forty more changes', () => changes >= 40);
  } finally {
    clearInterval(play);
    clearInterval(look);
  }
  assert.ok(writes.size > 1, 'it goes on being saved');
  assert.ok(writes.size < changes / 3, `${writes.size} saves for ${changes} changes`);
});

test('a save from before the newer fields still loads and plays on', { timeout: 30_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  // The shape of the very first version's saves: sprints, and no groups, lamps, moods, felled trees or stats.
  fs.writeFileSync(path.join(dataDir, 'OLDEN.json'), JSON.stringify({
    code: 'OLDEN', sprint: 2, phase: 'gather', gm: 'Aldric',
    cards: [
      { id: 'card0001', kind: 'monster', text: 'An old monster', author: 'Aldric', votes: {}, created: 1, cheers: 0 },
      { id: 'card0002', kind: 'treasure', text: 'An old treasure', author: 'Brynn', votes: {}, created: 2, cheers: 0 },
    ],
    actions: [{ id: 'act00001', text: 'An old action', owner: 'Brynn', by: 'Aldric', cardId: null, done: false, sprint: 1 }],
    xp: { Aldric: 120, Brynn: 30 }, topicOrder: [], topicIndex: 0,
    archive: [{ sprint: 1, endedAt: '2025-01-01T00:00:00.000Z', cards: [], actions: [] }],
  }));
  const server = await startServer(t, dataDir);
  const gm = await join(t, server, 'OLDEN', 'Aldric');
  assert.equal(gm.view.gm, 'Aldric');
  assert.deepEqual(gm.view.cards.map((c) => [c.text, c.mine, c.parentId]), [['An old monster', true, null], ['An old treasure', false, null]]);
  assert.equal(gm.view.actions[0].text, 'An old action');
  assert.equal(gm.view.players[0].xp, 120);
  assert.deepEqual(gm.view.lamps, Array(LAMP_COUNT).fill(false));
  assert.deepEqual(gm.view.mood, [0, 0, 0, 0, 0]);
  assert.deepEqual([gm.view.felled, gm.view.stats], [{}, {}]);

  // The fields it lacked work from here on.
  gm.send({ t: 'lamp', i: 0 });
  gm.send({ t: 'mood', v: 4 });
  await gm.sees('the lamp and the mood', (v) => v.lamps[0] && v.mood[3] === 1 && v.stats.Aldric?.moods === 1);
  await moveTo('muster', gm);
});
