import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { TIMER_MAX, readyCount, type RoomView } from '../shared/types.ts';
import { found, join, moveTo, saved, startServer, tempDataDir, type Hero } from './helpers.ts';

const MIN = 60_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const raw = (hero: Hero, msg: unknown) => hero.sendRaw(JSON.stringify(msg));
const ready = (view: RoomView) => view.players.filter((p) => p.ready).map((p) => p.name).sort();
const rings = (hero: Hero) => hero.fx.filter((f) => f.k === 'timeUp').length;
/** About so much time left: never more, and less only by what a slow machine takes. */
const about = (view: RoomView, ms: number) => {
  assert.ok(view.timer, 'there is no timer');
  assert.ok(view.timer.ms <= ms && view.timer.ms > ms - 10_000, `${view.timer.ms} ms left, not about ${ms}`);
};

test('only the Game Master starts, extends and cancels the timer, and everyone sees it', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'SANDS', 'Aldric');
  const brynn = await join(t, server, 'SANDS', 'Brynn');
  assert.equal(gm.view.timer, null);
  brynn.send({ t: 'timer', act: 'start', secs: 300 });
  await brynn.settle(gm);
  assert.equal(gm.view.timer, null);

  gm.send({ t: 'timer', act: 'extend', secs: 60 });
  await gm.settle(brynn);
  assert.equal(gm.view.timer, null, 'there is nothing to extend');
  gm.send({ t: 'timer', act: 'start', secs: 300 });
  for (const hero of [gm, brynn]) about(await hero.sees('the timer', (v) => !!v.timer), 5 * MIN);
  assert.equal(gm.view.timer!.up, false);

  brynn.send({ t: 'timer', act: 'extend', secs: 60 });
  brynn.send({ t: 'timer', act: 'cancel' });
  brynn.send({ t: 'timer', act: 'start', secs: 5 });
  await brynn.settle(gm);
  // A late joiner is sent a fresh view, with the time that is left now.
  await wait(1100);
  const cora = await join(t, server, 'SANDS', 'Cora');
  about(cora.view, 5 * MIN - 1000);

  gm.send({ t: 'timer', act: 'extend', secs: 60 });
  for (const hero of [gm, brynn, cora]) about(await hero.sees('more time', (v) => v.timer!.ms > 5 * MIN), 6 * MIN);
  // The staff takes the timer along.
  gm.send({ t: 'giveGm', to: brynn.view.you.id });
  await brynn.sees('the staff', (v) => v.gm === 'Brynn');
  gm.send({ t: 'timer', act: 'cancel' });
  await gm.settle(brynn);
  assert.ok(brynn.view.timer);
  brynn.send({ t: 'timer', act: 'cancel' });
  for (const hero of [gm, brynn, cora]) await hero.sees('no timer', (v) => v.timer === null);
  assert.equal(rings(gm), 0, 'a cancelled timer never rings');
});

test('a timer that makes no sense is ignored, and none runs for longer than the longest', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'ODDLY', 'Aldric');
  const odd = [undefined, null, 0, -60, 1.5, '60', [60], {}, true, 1e99, TIMER_MAX + 1];
  for (const secs of odd) raw(gm, { t: 'timer', act: 'start', secs });
  for (const act of [undefined, null, 'begin', 'toString', 5]) raw(gm, { t: 'timer', act, secs: 60 });
  await gm.settle();
  assert.equal(gm.view.timer, null);

  gm.send({ t: 'timer', act: 'start', secs: 120 });
  await gm.sees('the timer', (v) => !!v.timer);
  const before = gm.states.length;
  for (const secs of odd) raw(gm, { t: 'timer', act: 'extend', secs });
  await gm.settle();
  for (const view of gm.states.slice(before)) about(view, 2 * MIN);
  gm.send({ t: 'timer', act: 'extend', secs: TIMER_MAX });
  about(await gm.sees('a long timer', (v) => v.timer!.ms > 3 * MIN), TIMER_MAX * 1000);
  // Starting again starts over.
  gm.send({ t: 'timer', act: 'start', secs: 60 });
  about(await gm.sees('a short timer', (v) => v.timer!.ms <= MIN), MIN);
});

test('when time is up everyone is told once, and nothing else happens', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'CHIME', 'Aldric');
  const brynn = await join(t, server, 'CHIME', 'Brynn');
  await moveTo('muster', gm, brynn);
  gm.send({ t: 'timer', act: 'start', secs: 1 });
  for (const hero of [gm, brynn]) {
    const view = await hero.sees('that time is up', (v) => !!v.timer?.up);
    assert.deepEqual([view.timer, view.phase], [{ ms: 0, up: true }, 'muster']);
  }
  await wait(600);
  await gm.settle(brynn);
  assert.deepEqual([rings(gm), rings(brynn)], [1, 1]);
  assert.equal(gm.view.phase, 'muster');
  // Someone who comes later can see that it is up, but is not rung at.
  const cora = await join(t, server, 'CHIME', 'Cora');
  await cora.settle();
  assert.deepEqual([cora.view.timer, rings(cora)], [{ ms: 0, up: true }, 0]);
  // More time counts from now, and rings again when it is over.
  gm.send({ t: 'timer', act: 'extend', secs: 1 });
  await brynn.sees('more time', (v) => !!v.timer && !v.timer.up && v.timer.ms > 0);
  await brynn.until('the second ring', () => rings(brynn) === 2);
});

test('the next stage starts without the timer and with nobody ready', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'FRESH', 'Aldric');
  const brynn = await join(t, server, 'FRESH', 'Brynn');
  const phases = ['gather', 'muster', 'vote'] as const;
  for (const [i, phase] of phases.entries()) {
    gm.send({ t: 'timer', act: 'start', secs: 1 });
    brynn.send({ t: 'ready', yes: true, phase });
    await gm.sees('a ready Brynn and a timer', (v) => ready(v).join() === 'Brynn' && !!v.timer);
    // Asking for the stage they are in changes nothing.
    gm.send({ t: 'phase', phase });
    await gm.settle(brynn);
    assert.deepEqual([ready(gm.view), !!gm.view.timer], [['Brynn'], true]);
    await moveTo(phases[i + 1] ?? 'adventure', gm, brynn);
    for (const hero of [gm, brynn]) assert.deepEqual([ready(hero.view), hero.view.timer], [[], null]);
  }
  // Going back is a new stage too, and the timer works in every one.
  for (const phase of ['chronicle', 'adventure', 'vote'] as const) {
    gm.send({ t: 'timer', act: 'start', secs: 60 });
    await brynn.sees('a timer', (v) => !!v.timer);
    await moveTo(phase, gm, brynn);
    assert.equal(brynn.view.timer, null);
  }
});

test('heroes say they are ready, take it back, and are counted only while they are here', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'COUNT', 'Aldric');
  const brynn = await join(t, server, 'COUNT', 'Brynn');
  const cora = await join(t, server, 'COUNT', 'Cora');
  const party = [gm, brynn, cora];
  await gm.sees('everyone', (v) => v.players.length === 3);
  assert.deepEqual(readyCount(gm.view), { ready: 0, of: 3 });
  brynn.send({ t: 'ready', yes: true, phase: 'gather' });
  cora.send({ t: 'ready', yes: true, phase: 'gather' });
  for (const hero of party) {
    const view = await hero.sees('two ready', (v) => ready(v).join() === 'Brynn,Cora');
    assert.deepEqual(readyCount(view), { ready: 2, of: 3 });
  }
  cora.send({ t: 'ready', yes: false, phase: 'gather' });
  await gm.sees('one ready', (v) => ready(v).join() === 'Brynn');

  // Whoever leaves counts for nothing; whoever comes back in the same stage is as ready as before.
  brynn.disconnect();
  assert.deepEqual(readyCount(await gm.sees('Brynn gone', (v) => v.players.length === 2)), { ready: 0, of: 2 });
  const back = await join(t, server, 'COUNT', 'Brynn', brynn.token);
  assert.deepEqual(readyCount(back.view), { ready: 1, of: 3 });

  // Everyone being ready moves nobody on.
  gm.send({ t: 'ready', yes: true, phase: 'gather' });
  cora.send({ t: 'ready', yes: true, phase: 'gather' });
  await gm.sees('all ready', (v) => ready(v).length === 3);
  await gm.settle(back, cora);
  assert.equal(gm.view.phase, 'gather');
  // And being ready stops nobody from adding another card.
  await cora.addCard('monster', 'One more');
  assert.equal(ready(cora.view).length, 3);
});

test('odd, late and out-of-place calls of ready are ignored', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'LATER', 'Aldric');
  const brynn = await join(t, server, 'LATER', 'Brynn');
  for (const yes of [undefined, null, 1, 'true', {}]) raw(brynn, { t: 'ready', yes, phase: 'gather' });
  for (const phase of [undefined, null, 'muster', 'adventure', 'nowhere']) raw(brynn, { t: 'ready', yes: true, phase });
  await brynn.settle(gm);
  assert.deepEqual(ready(gm.view), []);
  await moveTo('muster', gm, brynn);
  // Sent before Brynn's page had heard that the gather was over.
  brynn.send({ t: 'ready', yes: true, phase: 'gather' });
  await brynn.settle(gm);
  assert.deepEqual(ready(gm.view), []);
  for (const phase of ['adventure', 'chronicle'] as const) {
    await moveTo(phase, gm, brynn);
    brynn.send({ t: 'ready', yes: true, phase });
    await brynn.settle(gm);
    assert.deepEqual(ready(gm.view), [], phase);
  }
});

test('a ready hero who puts their name right is not left behind as another', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TYPOS', 'Aldric');
  const typo = await join(t, server, 'TYPOS', 'Bryn');
  typo.send({ t: 'ready', yes: true, phase: 'gather' });
  await gm.sees('Bryn ready', (v) => ready(v).length === 1);
  await join(t, server, 'TYPOS', 'Brynn', typo.token);
  await gm.sees('Brynn, not yet ready', (v) => v.players.some((p) => p.name === 'Brynn') && !ready(v).length);
  // The next to use the old name starts afresh.
  await join(t, server, 'TYPOS', 'Bryn');
  await gm.sees('a new Bryn, not ready', (v) => v.players.length === 3 && !ready(v).length);
});

test('the timer and who is ready survive a restart, and reach whoever reconnects', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'AGAIN', 'Aldric');
  gm.send({ t: 'timer', act: 'start', secs: 300 });
  gm.send({ t: 'ready', yes: true, phase: 'gather' });
  await saved(first, 'AGAIN', (save) => save.ready?.length === 1 && !!save.timer);
  await first.stop('SIGKILL');
  const second = await startServer(t, dataDir);
  const back = await join(t, second, 'AGAIN', 'Aldric', gm.token);
  about(back.view, 5 * MIN);
  assert.deepEqual(ready(back.view), ['Aldric']);
});

test('older and damaged saves load without a timer or anyone ready, and an old timer does not ring', { timeout: 30_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const save = (code: string, more: object) => fs.writeFileSync(path.join(dataDir, `${code}.json`), JSON.stringify({ code, phase: 'gather', gm: 'Aldric', cards: [], actions: [], xp: { Aldric: 0 }, topicOrder: [], topicIndex: 0, ...more }));
  save('OLDER', {});
  save('BROKE', { timer: { until: 'soon' }, ready: 'Aldric' });
  save('WORSE', { timer: 5, ready: [5, null] });
  save('ENDED', { timer: { until: Date.now() - MIN, rung: false } });
  const server = await startServer(t, dataDir);
  for (const code of ['OLDER', 'BROKE', 'WORSE']) {
    const gm = await join(t, server, code, 'Aldric');
    assert.deepEqual([gm.view.timer, ready(gm.view)], [null, []], code);
    gm.send({ t: 'timer', act: 'start', secs: 60 });
    gm.send({ t: 'ready', yes: true, phase: 'gather' });
    await gm.sees('both working', (v) => !!v.timer && ready(v).length === 1);
  }
  const late = await join(t, server, 'ENDED', 'Aldric');
  await wait(600);
  await late.settle();
  assert.deepEqual([late.view.timer, rings(late)], [{ ms: 0, up: true }, 0]);
});
