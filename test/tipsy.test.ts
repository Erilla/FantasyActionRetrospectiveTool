import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { HIC_REST, nextHic, stagger } from '../client/src/secrets.ts';
import { found, join, moveTo, saved, startServer, tempDataDir, type Hero } from './helpers.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tipsy = (h: Hero) => h.view.players.filter((p) => p.tipsy).map((p) => p.name).join();
const beer = (h: Hero) => h.view.players.find((p) => p.id === h.view.you.id)!.beer;
const save = (dataDir: string, code: string, more: object) =>
  fs.writeFileSync(path.join(dataDir, `${code}.json`), JSON.stringify({ code, phase: 'muster', gm: 'Aldric', cards: [], actions: [], xp: { Aldric: 0, Brynn: 0 }, topicOrder: [], topicIndex: 0, ...more }));
/** Four beers down. */
const four = { drained: 4, until: 0 };

async function order(h: Hero) {
  await wait(270);
  h.send({ t: 'poke', what: 'beer' });
  await h.sees('a beer', () => beer(h) === 5);
}
async function sip(h: Hero, times: number) {
  for (let i = 0; i < times; i++) {
    const left = beer(h) - 1;
    await wait(270);
    h.send({ t: 'poke', what: 'sip' });
    await h.sees('a sip gone', () => beer(h) === left);
  }
}
/** What a sip changes may wait a moment to be shown. A mood stone never does, and brings it along before the emote. */
const fresh = (h: Hero, ...others: Hero[]) => { h.send({ t: 'mood', v: 3 }); return h.settle(...others); };
const drain = async (h: Hero) => { await order(h); await sip(h, 5); };

describe('one beer too many', { concurrency: 4 }, () => {
test('the last sip of every fifth beer makes a hero tipsy for a while, for everyone to see', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t, undefined, { TIPSY_MS: '1500' });
  const gm = await found(t, server, 'HICS', 'Aldric');
  const brynn = await join(t, server, 'HICS', 'Brynn');
  await moveTo('muster', gm, brynn);
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++) await drain(brynn);
    await order(brynn);
    await sip(brynn, 4);
    await brynn.settle(gm);
    assert.equal(tipsy(gm), '', 'not before the last sip');
    await sip(brynn, 1);
    for (const h of [gm, brynn]) await h.sees('Brynn tipsy', () => tipsy(h) === 'Brynn');
    await gm.sees('Brynn sober', () => tipsy(gm) === '');
  }
  assert.ok(!gm.raw.some((m) => m.includes('drained')), 'nobody is told the count');
});

test('beers that go flat or are cleared away do not count, and nor do sips from an empty hand', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'FLAT', { tipsy: { Brynn: four } });
  const server = await startServer(t, dataDir, { BEER_MS: '2000' });
  const gm = await join(t, server, 'FLAT', 'Aldric');
  const brynn = await join(t, server, 'FLAT', 'Brynn');
  await order(brynn);
  await sip(brynn, 4);
  await wait(1200);
  brynn.send({ t: 'poke', what: 'sip' });
  await brynn.sees('it gone flat', () => beer(brynn) === 0);
  for (let i = 0; i < 6; i++) { await wait(270); brynn.send({ t: 'poke', what: 'sip' }); }
  brynn.sendRaw(JSON.stringify({ t: 'tipsy' }));
  brynn.sendRaw(JSON.stringify({ t: 'poke', what: 'tipsy' }));
  await fresh(brynn, gm);
  assert.equal(tipsy(gm), '');
  await order(brynn);
  await sip(brynn, 4);
  await moveTo('gather', gm, brynn);
  await brynn.sees('it cleared away', () => beer(brynn) === 0);
  await wait(270);
  brynn.send({ t: 'poke', what: 'sip' });
  await fresh(brynn, gm);
  assert.equal(tipsy(gm), '');
  await moveTo('muster', gm, brynn);
  await drain(brynn);
  await gm.sees('Brynn tipsy', () => tipsy(gm) === 'Brynn');
});

test('toasts neither count as a beer nor get in the way of one', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'TOAST', { tipsy: { Aldric: four, Brynn: four } });
  const server = await startServer(t, dataDir);
  const gm = await join(t, server, 'TOAST', 'Aldric');
  const brynn = await join(t, server, 'TOAST', 'Brynn');
  await Promise.all([order(gm), order(brynn)]);
  await Promise.all([sip(gm, 4), sip(brynn, 4)]);
  await wait(270);
  brynn.send({ t: 'poke', what: 'cheers' });
  await gm.until('the toast', () => gm.fx.some((f) => f.k === 'poke' && f.what === 'cheers'));
  await fresh(brynn, gm);
  assert.deepEqual([beer(gm), beer(brynn), tipsy(gm)], [1, 1, '']);
  await sip(brynn, 1);
  await gm.sees('Brynn tipsy', () => tipsy(gm) === 'Brynn');
});

test('coming back is no cure, and neither it nor a restart loses the count', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'AGAIN', { tipsy: { Brynn: { drained: 3, until: 0 } } });
  let server = await startServer(t, dataDir);
  let gm = await join(t, server, 'AGAIN', 'Aldric');
  let brynn = await join(t, server, 'AGAIN', 'Brynn');
  await drain(brynn);
  await saved(server, 'AGAIN', (s) => s.tipsy.Brynn.drained === 4);
  await server.stop('SIGKILL');
  server = await startServer(t, dataDir);
  gm = await join(t, server, 'AGAIN', 'Aldric', gm.token);
  brynn = await join(t, server, 'AGAIN', 'Brynn', brynn.token);
  await order(brynn);
  brynn.disconnect();
  await gm.sees('Brynn gone', (v) => v.players.length === 1);
  brynn = await join(t, server, 'AGAIN', 'Brynn', brynn.token);
  await drain(brynn);
  await gm.sees('Brynn tipsy', () => tipsy(gm) === 'Brynn');
  brynn.disconnect();
  await gm.sees('Brynn gone', (v) => v.players.length === 1);
  brynn = await join(t, server, 'AGAIN', 'Brynn', brynn.token);
  for (const h of [gm, brynn]) await h.sees('Brynn still tipsy', () => tipsy(h) === 'Brynn');
});

test('a duel ends it, and it does not begin in one', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'RING', { tipsy: { Aldric: four, Brynn: four } });
  const server = await startServer(t, dataDir);
  const gm = await join(t, server, 'RING', 'Aldric');
  const brynn = await join(t, server, 'RING', 'Brynn');
  await drain(gm);
  await brynn.sees('Aldric tipsy', () => tipsy(brynn) === 'Aldric');
  await order(brynn);
  gm.send({ t: 'challenge', to: brynn.view.you.id });
  await brynn.sees('the challenge', (v) => !!v.challenge);
  brynn.send({ t: 'answer', yes: true });
  await brynn.sees('the duel', (v) => !!v.duel);
  assert.equal(tipsy(brynn), '');
  await sip(brynn, 5);
  await fresh(brynn, gm);
  assert.equal(tipsy(gm), '');
  brynn.send({ t: 'forfeit' });
  await gm.sees('the end', (v) => !v.duel);
  assert.equal(tipsy(gm), '', 'nor does it come back');
});

test('nobody is tipsy while the dragon is there', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const card = { id: 'm1', kind: 'monster', text: 'Slow builds', author: 'Brynn', votes: {}, created: 1, cheers: 0 };
  save(dataDir, 'WYRM', { phase: 'adventure', cards: [card], topicOrder: ['m1'], tipsy: { Brynn: { drained: 5, until: Date.now() + 60_000 } } });
  const server = await startServer(t, dataDir);
  const gm = await join(t, server, 'WYRM', 'Aldric');
  await join(t, server, 'WYRM', 'Brynn');
  await gm.sees('Brynn tipsy', () => tipsy(gm) === 'Brynn');
  gm.send({ t: 'phase', phase: 'chronicle' });
  await gm.sees('the dragon', (v) => !!v.finale);
  assert.equal(tipsy(gm), '');
});

test('realms saved before it, or with nonsense in its place, start from nothing', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'OLD', {});
  save(dataDir, 'ODD', { tipsy: { Aldric: null, Brynn: { drained: 'lots', until: 'later' } } });
  save(dataDir, 'NIL', { tipsy: null });
  const server = await startServer(t, dataDir);
  for (const code of ['OLD', 'ODD', 'NIL']) {
    const gm = await join(t, server, code, 'Aldric');
    assert.equal(tipsy(gm), '');
    await drain(gm);
    await gm.settle();
    assert.equal(tipsy(gm), '');
    await saved(server, code, (s) => s.tipsy.Aldric.drained === 1 && !s.tipsy.Brynn);
  }
});
});

test('the sway is slight and even-handed, and hiccups come at uneven times', () => {
  const lean = Array.from({ length: 6000 }, (_, i) => stagger(i / 100));
  assert.ok(Math.max(...lean) <= 3 && Math.min(...lean) >= -3);
  assert.ok(Math.abs(lean.reduce((a, b) => a + b) / lean.length) < 0.2);
  assert.ok(nextHic(0.9, false) - nextHic(0, false) > 3);
  assert.ok(nextHic(0, true) > nextHic(0.99, false), 'rarer with reduced motion');
  assert.ok(HIC_REST >= 2);
});
