import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { ClientMsg, RoomView } from '../shared/types.ts';
import { found, join, refused, saved, startServer, tempDataDir, type Hero, type TestServer } from './helpers.ts';

const hashOf = (realm: string, hero: Hero) => createHash('sha256').update(`${realm}:${hero.token}`).digest('hex');
const files = (server: TestServer) => fs.readdirSync(server.dataDir);
/** Waits until the hero's place in the realm has been given up. */
const leaves = async (hero: Hero, watcher: Hero) => {
  const here = (v: RoomView) => v.players.some((p) => p.name === hero.name);
  // Not having heard of them yet looks the same as their being gone.
  await watcher.sees(hero.name, here);
  hero.disconnect();
  await watcher.sees(`${hero.name} gone`, (v) => !here(v));
};

test('a taken hero name is refused while that hero is online, the Game Master included', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'NAMES', 'Aldric');
  const brynn = await join(t, server, 'NAMES', 'Brynn');
  await brynn.addCard('monster', 'Hers alone');
  for (const name of ['Aldric', 'ALDRIC', 'al dric', 'Aldric.', 'Al\u200bdric', 'Brynn', 'brynn']) {
    assert.equal(await refused(t, server, 'NAMES', name), 'name', JSON.stringify(name));
  }
  // Both are still connected, and the Game Master still leads.
  await brynn.settle(gm);
  await gm.settle(brynn);
  assert.deepEqual(gm.view.players.map((p) => p.name), ['Aldric', 'Brynn']);
  gm.send({ t: 'phase', phase: 'muster' });
  await brynn.sees('the muster', (v) => v.phase === 'muster' && v.gm === 'Aldric');
});

test('a hero turned away from another hero\'s name stays where they were', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'STAY', 'Aldric');
  const brynn = await join(t, server, 'STAY', 'Brynn');
  const attempts: Partial<Extract<ClientMsg, { t: 'join' }>>[] = [{ name: 'Aldric' }, { room: 'NOWHERE' }, { create: true }, { room: '!' }];
  for (const attempt of attempts) brynn.send({ t: 'join', room: 'STAY', name: 'Brynn', cls: 'mage', token: brynn.token, ...attempt });
  await brynn.until('every refusal', () => brynn.refusals.length === attempts.length);
  assert.deepEqual(brynn.refusals.map((r) => r.why), ['name', 'missing', 'taken', 'invalid']);
  await brynn.settle(gm);
  assert.deepEqual(gm.view.players.map((p) => [p.name, p.cls]), [['Aldric', 'knight'], ['Brynn', 'knight']]);
  assert.ok(gm.states.every((v) => v.players.length < 2 || v.players.some((p) => p.name === 'Brynn')));
  assert.deepEqual(files(server), ['STAY.json']);
});

test('an offline hero\'s name is kept for them, over a restart too', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'AWAY', 'Aldric');
  const brynn = await join(t, first, 'AWAY', 'Brynn');
  await brynn.addCard('treasure', 'Hers alone');
  await leaves(gm, brynn);
  assert.equal(await refused(t, first, 'AWAY', 'aldric'), 'name');
  // The same browser comes back, spelling it differently, and is the same hero.
  const again = await join(t, first, 'AWAY', 'Aldric', gm.token);
  assert.equal(again.view.gm, 'Aldric');
  await saved(first, 'AWAY', (save) => save.heroes?.length === 2 && save.cards.length === 1);
  await first.stop('SIGKILL');

  const second = await startServer(t, dataDir);
  assert.equal(await refused(t, second, 'AWAY', 'Aldric'), 'name');
  assert.equal(await refused(t, second, 'AWAY', 'Brynn', { token: gm.token }), 'name');
  const gmBack = await join(t, second, 'AWAY', 'Aldric', gm.token);
  const brynnBack = await join(t, second, 'AWAY', 'Brynn', brynn.token);
  assert.equal(brynnBack.card('Hers alone').mine, true);
  gmBack.send({ t: 'phase', phase: 'muster' });
  await brynnBack.sees('the muster', (v) => v.phase === 'muster');
});

test('the same browser in a second window takes over from the first', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TABS', 'Aldric');
  const second = await join(t, server, 'TABS', 'Aldric', gm.token);
  assert.equal(await gm.closed, 4000);
  assert.equal(second.view.gm, 'Aldric');
});

test('the Game Master can release an absent hero; nobody else can', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'FREE', 'Aldric');
  const brynn = await join(t, server, 'FREE', 'Brynn');
  const cora = await join(t, server, 'FREE', 'Cora');
  await brynn.addCard('quest', 'Hers alone');
  gm.send({ t: 'release', name: 'Brynn' });
  await gm.until('that Brynn is here', () => gm.errors.some((e) => e.includes('Brynn is in the realm')));
  await leaves(brynn, gm);
  await gm.sees('Brynn away', (v) => v.away.join() === 'Brynn');

  cora.send({ t: 'release', name: 'Brynn' });
  await cora.settle(gm);
  assert.deepEqual(cora.view.away, []);
  assert.equal(await refused(t, server, 'FREE', 'Brynn'), 'name');

  gm.send({ t: 'release', name: 'Brynn' });
  await cora.until('the release', () => cora.errors.some((e) => e.includes('Aldric released the name Brynn')));
  const elsewhere = await join(t, server, 'FREE', 'Brynn');
  assert.equal(elsewhere.card('Hers alone').mine, true);
  // One release lets in one browser, and the first one still works.
  assert.equal(await refused(t, server, 'FREE', 'Brynn'), 'name');
  await join(t, server, 'FREE', 'Brynn', brynn.token);
});

test('whoever takes the staff cannot lock the old Game Master out of their hero', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'STAFF', 'Aldric');
  const brynn = await join(t, server, 'STAFF', 'Brynn');
  await leaves(gm, brynn);
  brynn.send({ t: 'claimGm' });
  await brynn.sees('the staff', (v) => v.gm === 'Brynn');
  brynn.send({ t: 'release', name: 'Aldric' });
  await brynn.settle();
  const impostor = await join(t, server, 'STAFF', 'Aldric');
  const back = await join(t, server, 'STAFF', 'Aldric', gm.token);
  assert.equal(await impostor.closed, 4000);
  assert.equal(back.view.gm, 'Brynn');
});

test('the Game Master can hand the staff to a hero who is here; nobody else can', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'HAND', 'Aldric');
  const brynn = await join(t, server, 'HAND', 'Brynn');
  const cora = await join(t, server, 'HAND', 'Cora');
  // A stand-in takes over while the Game Master is away, then gives the staff back.
  await leaves(gm, brynn);
  brynn.send({ t: 'claimGm' });
  await brynn.sees('the staff', (v) => v.gm === 'Brynn');
  const back = await join(t, server, 'HAND', 'Aldric', gm.token);
  const aldric = back.view.you.id;
  cora.send({ t: 'giveGm', to: cora.view.you.id });
  back.send({ t: 'giveGm', to: aldric });
  brynn.send({ t: 'giveGm', to: 9999 });
  for (const hero of [cora, back, brynn]) await hero.settle(brynn);
  assert.equal(brynn.view.gm, 'Brynn');

  brynn.send({ t: 'giveGm', to: aldric });
  await back.sees('the staff again', (v) => v.gm === 'Aldric');
  await cora.until('the news', () => cora.errors.some((e) => e.includes('Brynn hands the GM staff to Aldric')));
  brynn.send({ t: 'phase', phase: 'muster' });
  await brynn.settle(back, cora);
  assert.equal(back.view.phase, 'gather');
  back.send({ t: 'phase', phase: 'muster' });
  await brynn.sees('the muster', (v) => v.phase === 'muster');
});

test('no secret or hash reaches any client', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'HUSH', 'Aldric');
  const brynn = await join(t, server, 'HUSH', 'Brynn');
  await refused(t, server, 'HUSH', 'Brynn');
  await leaves(brynn, gm);
  gm.send({ t: 'release', name: 'Brynn' });
  await gm.settle();
  const again = await join(t, server, 'HUSH', 'Brynn');
  await again.settle(gm);
  await saved(server, 'HUSH', (save) => save.heroes.some((h: { hashes: string[] }) => h.hashes.length === 2));
  const save = fs.readFileSync(path.join(server.dataDir, 'HUSH.json'), 'utf8');
  const heroes = [gm, brynn, again];
  for (const hero of heroes) {
    assert.ok(save.includes(hashOf('HUSH', hero)), 'the save holds the hash');
    assert.ok(!save.includes(hero.token), 'but not the secret');
  }
  for (const reader of heroes) {
    for (const raw of reader.raw) {
      for (const hero of heroes) assert.ok(!raw.includes(hero.token) && !raw.includes(hashOf('HUSH', hero)), raw);
      assert.doesNotMatch(raw, /"(heroes|hashes|token)"|[0-9a-f]{64}/);
    }
  }
});

test('an unknown code is refused and creates nothing; founding creates it, once', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const server = await startServer(t, dataDir);
  assert.equal(await refused(t, server, 'TYPO', 'Aldric'), 'missing');
  assert.equal(await refused(t, server, 'TYPO', 'Aldric'), 'missing');
  assert.deepEqual(files(server), []);

  const gm = await found(t, server, 'TYPO', 'Aldric');
  // No waiting for the save: the realm and its founder's claim are on disk before the founder hears of it.
  await server.stop('SIGKILL');
  assert.equal(gm.view.gm, 'Aldric');
  const second = await startServer(t, dataDir);
  assert.equal(await refused(t, second, 'TYPO', 'Aldric'), 'name');
  assert.equal(await refused(t, second, 'TYPO', 'Brynn', { create: true }), 'taken');
  assert.equal(await refused(t, second, 'TYPO', 'Aldric', { create: true, token: gm.token }), 'taken');
  const back = await join(t, second, 'TYPO', 'Aldric', gm.token);
  assert.deepEqual([back.view.gm, back.view.players.length], ['Aldric', 1]);
});

test('a damaged save is refused and left as it is', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const damaged: Record<string, string> = { NOGM: '{"gm":null,"cards":[],"actions":[],"xp":{}}', CUT: '{"code":"CUT","gm":"Aldric","cards":[{"id"', EMPTY: '', OTHER: '{"hello":1}', KEYS: '{"cards":[],"actions":[],"xp":{},"heroes":7}' };
  for (const [realm, text] of Object.entries(damaged)) fs.writeFileSync(path.join(server.dataDir, `${realm}.json`), text);
  for (const realm of Object.keys(damaged)) {
    assert.equal(await refused(t, server, realm, 'Aldric'), 'unreadable', realm);
    assert.equal(await refused(t, server, realm, 'Aldric', { create: true }), 'unreadable', realm);
  }
  // Outlast the delay before a save, which another realm's save shows has passed.
  const gm = await found(t, server, 'FINE', 'Aldric');
  await gm.addCard('monster', 'Saved later');
  await saved(server, 'FINE', (save) => save.cards.length === 1);
  for (const [realm, text] of Object.entries(damaged)) assert.equal(fs.readFileSync(path.join(server.dataDir, `${realm}.json`), 'utf8'), text);
});

test('in a save from before secrets, the first to join as a hero claims them', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  fs.writeFileSync(path.join(server.dataDir, 'OLDEN.json'), JSON.stringify({
    code: 'OLDEN', phase: 'gather', gm: 'Aldric', actions: [], xp: { Aldric: 120 }, topicOrder: [], topicIndex: 0,
    cards: [{ id: 'card0001', kind: 'monster', text: 'An old monster', author: 'Aldric', votes: {}, created: 1, cheers: 0 }],
  }));
  const gm = await join(t, server, 'OLDEN', 'Aldric');
  assert.equal(gm.card('An old monster').mine, true);
  assert.equal(await refused(t, server, 'OLDEN', 'aldric'), 'name');
});

test('a page from before secrets is told to refresh, until it does', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'STALE', 'Aldric');
  // What such a page sends: a join with no secret, on a connection of its own.
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  t.after(() => ws.close());
  const heard: { t: string; msg?: string }[] = [];
  await new Promise<void>((resolve) => {
    ws.onmessage = (e) => { heard.push(JSON.parse(String(e.data))); if (heard.length === 2) resolve(); };
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', room: 'STALE', name: 'Aldric', cls: 'knight' }));
  });
  for (const msg of heard) assert.deepEqual([msg.t, /out of date/.test(msg.msg ?? '')], ['error', true]);
  await gm.settle();
  assert.equal(gm.view.players.length, 1);
});

test('when two heroes reach for the staff at once, one gets it and everyone is told who', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'GRAB', 'Aldric');
  const ann = await join(t, server, 'GRAB', 'Ann');
  const bob = await join(t, server, 'GRAB', 'Bob');
  gm.disconnect();
  for (const hero of [ann, bob]) await hero.sees('the Game Master gone', (v) => !v.gmOnline);
  ann.send({ t: 'claimGm' });
  bob.send({ t: 'claimGm' });
  await ann.settle(bob);
  await bob.settle(ann);
  const winner = ann.view.gm;
  assert.ok(['Ann', 'Bob'].includes(winner));
  assert.equal(bob.view.gm, winner);
  for (const hero of [ann, bob]) assert.deepEqual(hero.errors, [`${winner} takes the GM staff while Aldric is away.`]);
});
