import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ServerMsg } from '../shared/types.ts';
import { found, join, moveTo, saved, startServer, type Hero } from './helpers.ts';

/** So long between two updates that whatever a test does falls between them: only what may not wait is sent. */
const NEVER = { SYNC_MS: '60000' };
const LONG = { SYNC_MS: '1500' };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const told = (hero: Hero) => hero.raw.map((raw) => JSON.parse(raw) as ServerMsg).filter((m) => m.t !== 'pos');
/** What this hero was told straight after the first event for which `is` holds. */
const after = (hero: Hero, is: (m: ServerMsg) => boolean) => { const all = told(hero); return all[all.findIndex(is) + 1]; };

/** A party facing a treasure (which can be cheered for ever), or whatever else is written on the cards. */
async function party(t: TestContext, realm: string, names: string[], env: Record<string, string>, kind: 'treasure' | 'monster' = 'treasure') {
  const server = await startServer(t, undefined, env);
  const gm = await found(t, server, realm, 'Aldric');
  const others: Hero[] = [];
  for (const name of names) others.push(await join(t, server, realm, name));
  await gm.addCard(kind, 'the topic');
  return { server, gm, others };
}
const cheers = (hero: Hero) => hero.card('the topic').cheers;

test('the first change after a quiet spell is sent at once, and the last of those that follow is always sent', async (t) => {
  const { gm, others: [brynn, corin] } = await party(t, 'FIRST', ['Brynn', 'Corin'], LONG);
  await moveTo('muster', gm); await moveTo('vote', gm); await moveTo('adventure', gm, brynn, corin);
  await wait(1700);

  brynn.send({ t: 'attack' });
  await brynn.settle(gm);
  assert.equal(cheers(gm), 1, 'it was there before the emote sent straight after it');

  const before = gm.states.length;
  corin.send({ t: 'attack' });
  gm.send({ t: 'attack' });
  await corin.settle(gm);
  await gm.settle();
  assert.equal(cheers(gm), 1, 'what follows closely waits');
  assert.equal(gm.fx.filter((f) => f.k === 'cheer').length, 3, 'though everyone sees and hears it at once');
  await gm.sees('every cheer', () => cheers(gm) === 3);
  assert.equal(gm.states.length, before + 1, 'both came together');
  await brynn.sees('every cheer', () => cheers(brynn) === 3);
});

test('a party in full swing is told about ten times a second, and nothing is missed', async (t) => {
  const names = Array.from({ length: 11 }, (_, i) => `Hero ${i}`);
  const { gm, others } = await party(t, 'SWING', names, {});
  await moveTo('muster', gm); await moveTo('vote', gm); await moveTo('adventure', gm, ...others);
  const from = gm.states.length, start = performance.now();
  for (let round = 0; round < 6; round++) {
    for (const hero of others) { hero.send({ t: 'attack' }); await wait(20); }
    await wait(100);
  }
  await Promise.all(others.map((hero) => hero.settle(gm)));
  const sent = gm.fx.filter((f) => f.k === 'cheer').length;
  await gm.sees('all of the cheers', () => cheers(gm) === sent);
  const secs = (performance.now() - start) / 1000, updates = gm.states.length - from;
  assert.ok(sent > 40, `${sent} cheers`);
  // One more for each end of the time, and one for each sweep of the tallies.
  assert.ok(updates <= secs * 10 + 2 + Math.ceil(secs / 3), `${updates} updates in ${secs.toFixed(1)} s`);
  assert.ok(updates >= 5, 'and they keep coming');
});

test('what a player does on purpose never waits, and takes along what did', async (t) => {
  const { gm, others: [brynn] } = await party(t, 'QUICK', ['Brynn'], NEVER);
  /** Something that waits, and then something that must not. */
  const both = async (what: string, act: () => void, seen: () => boolean) => {
    act();
    await gm.settle(brynn);
    await brynn.settle(gm);
    assert.ok(seen(), `${what} had to be there at once`);
  };
  const lamp = async (i: number) => { await wait(260); brynn.send({ t: 'lamp', i }); await brynn.settle(gm); };
  await lamp(0);
  assert.equal(gm.view.lamps[0], false, 'a lamp waits');
  await both('a card', () => gm.send({ t: 'addCard', kind: 'monster', text: 'beast' }), () => brynn.view.cards.length === 2);
  assert.equal(brynn.view.lamps[0], true, 'and comes along with the next thing sent');
  const beast = gm.card('beast').id, topic = gm.card('the topic').id;
  await both('new words', () => gm.send({ t: 'editCard', id: beast, text: 'big beast' }), () => brynn.view.cards.some((c) => c.text === 'big beast'));
  await both('being ready', () => gm.send({ t: 'ready', yes: true, phase: 'gather' }), () => brynn.view.players.some((p) => p.ready));
  await both('a class', () => gm.send({ t: 'setClass', cls: 'mage' }), () => brynn.view.players.some((p) => p.cls === 'mage'));
  await both('a timer', () => gm.send({ t: 'timer', act: 'start', secs: 60 }), () => !!brynn.view.timer);
  await both('a second beast', () => gm.send({ t: 'addCard', kind: 'monster', text: 'cub' }), () => brynn.view.cards.length === 3);
  await both('the muster', () => gm.send({ t: 'phase', phase: 'muster' }), () => brynn.view.phase === 'muster');
  await both('a group', () => gm.send({ t: 'group', id: gm.card('cub').id, into: beast }), () => brynn.view.cards.some((c) => c.parentId === beast));
  await both('a beer', () => gm.send({ t: 'poke', what: 'beer' }), () => brynn.view.players.some((p) => p.beer === 5));
  await both('the tribute', () => gm.send({ t: 'phase', phase: 'vote' }), () => brynn.view.phase === 'vote');
  await both('a coin', () => brynn.send({ t: 'vote', id: topic, coin: 'gold', d: 1 }), () => brynn.view.you.left.gold === 0);
  await both('the adventure', () => gm.send({ t: 'phase', phase: 'adventure' }), () => brynn.view.phase === 'adventure');
  await both('a quest', () => brynn.send({ t: 'addAction', text: 'do it', owner: '', cardId: null }), () => gm.view.actions.length === 1);
  await both('a tick', () => gm.send({ t: 'toggleAction', id: gm.view.actions[0].id }), () => brynn.view.actions[0].done);
  await both('the next topic', () => gm.send({ t: 'topic', d: 1 }), () => brynn.view.topicId === beast);
});

test('someone who joins is shown everything at once, and leaving is seen at once', async (t) => {
  const { server, gm, others: [brynn] } = await party(t, 'COMES', ['Brynn'], NEVER);
  brynn.send({ t: 'lamp', i: 2 });
  await brynn.settle(gm);
  assert.equal(gm.view.lamps[2], false);
  const corin = await join(t, server, 'COMES', 'Corin');
  assert.equal(told(corin)[0].t, 'state', 'before anything else');
  assert.equal(corin.states[0].lamps[2], true);
  await gm.sees('Corin and the lamp', (v) => v.players.length === 3 && v.lamps[2]);

  // Taken over from another window: that one is shown everything, and nobody sees two of them.
  await wait(260);
  brynn.send({ t: 'lamp', i: 3 });
  await brynn.settle(gm);
  const again = await join(t, server, 'COMES', 'Corin', corin.token);
  await corin.closed;
  assert.equal(again.states[0].lamps[3], true);
  await gm.sees('one Corin', (v) => v.players.length === 3 && v.players.some((p) => p.id === again.view.you.id));
  again.disconnect();
  await gm.sees('Corin leave', (v) => v.players.length === 2);
});

test('great events are followed by the realm they changed, before anything else', { timeout: 60_000 }, async (t) => {
  const { gm, others: [brynn] } = await party(t, 'ORDER', ['Brynn'], NEVER, 'monster');
  await moveTo('muster', gm, brynn);

  // A bout: its start, its blows (which wait) and its end.
  for (const hero of [gm, brynn]) hero.send({ t: 'setClass', cls: 'mage' });
  gm.send({ t: 'challenge', to: brynn.view.you.id });
  await brynn.sees('the challenge', (v) => !!v.challenge);
  brynn.send({ t: 'answer', yes: true });
  for (const hero of [gm, brynn]) await hero.sees('the bout', (v) => !!v.duel);
  const begun = after(brynn, (m) => m.t === 'fx' && m.fx.k === 'duelStart');
  assert.ok(begun.t === 'state' && begun.s.duel);
  let blows = 0;
  const struck = () => gm.fx.filter((f) => f.k === 'duelHit').length;
  while (gm.view.duel) {
    gm.send({ t: 'duelHit' });
    await gm.until('a blow', () => struck() > blows);
    blows = struck();
    if (!gm.fx.some((f) => f.k === 'duelEnd')) assert.deepEqual(gm.view.duel?.hp, [100, 100], 'the blows wait');
    else await gm.sees('the end', (v) => !v.duel);
    await wait(960);
  }
  await brynn.sees('the end', (v) => !v.duel);
  const over = after(brynn, (m) => m.t === 'fx' && m.fx.k === 'duelEnd');
  assert.ok(over.t === 'state' && !over.s.duel && over.s.players.find((p) => p.name === 'Aldric')!.xp >= 10);

  // A monster struck down by blows.
  await moveTo('vote', gm, brynn); await moveTo('adventure', gm, brynn);
  const from = brynn.states.length;
  let hits = 0;
  while (!gm.fx.some((f) => f.k === 'slain')) {
    gm.send({ t: 'attack' }); brynn.send({ t: 'attack' });
    await gm.until('the blow', () => gm.fx.filter((f) => f.k === 'hit').length > hits || gm.fx.some((f) => f.k === 'slain'));
    hits = gm.fx.filter((f) => f.k === 'hit').length;
    await wait(260);
  }
  await brynn.sees('it slain', (v) => !!v.cards[0].slain);
  assert.ok(hits > 3 && brynn.states.length - from === 1, 'the blows waited');
  const dead = after(brynn, (m) => m.t === 'fx' && m.fx.k === 'slain');
  assert.ok(dead.t === 'state' && dead.s.cards[0].slain && dead.s.cards[0].hp === 0);

  // The finale: the first blow waits, and the last one takes it along to the next step.
  gm.send({ t: 'phase', phase: 'chronicle' });
  await gm.sees('the time to strike', (v) => v.finale?.step === 'blows');
  gm.send({ t: 'strike' });
  await gm.settle(brynn);
  assert.deepEqual(brynn.view.finale?.struck, []);
  brynn.send({ t: 'strike' });
  await brynn.settle(gm);
  assert.equal(brynn.view.finale?.step, 'fall');
  const last = after(gm, (m) => m.t === 'fx' && m.fx.k === 'blow' && m.fx.by === brynn.view.you.id);
  assert.ok(last.t === 'state' && last.s.finale?.step === 'fall' && last.s.finale.struck.length === 2);
});

test('an update that waited shows each hero only what is theirs to see', async (t) => {
  const { gm, others: [brynn, corin] } = await party(t, 'SECRET', ['Brynn', 'Corin'], LONG);
  await brynn.addCard('monster', 'from Brynn');
  await moveTo('muster', gm); await moveTo('vote', gm, brynn, corin);
  brynn.send({ t: 'vote', id: gm.card('the topic').id, coin: 'gold', d: 1 });
  brynn.send({ t: 'mood', v: 1 });
  await corin.sees('a stone in the well', (v) => v.mood[0] === 1);
  corin.send({ t: 'lamp', i: 0 });
  for (const hero of [gm, brynn, corin]) await hero.sees('the lamp', (v) => v.lamps[0]);
  for (const hero of [gm, corin]) {
    assert.deepEqual(hero.card('the topic').my, { gold: 0, silver: 0, copper: 0 });
    assert.equal(hero.view.you.left.gold, 1);
    assert.equal(hero.view.myMood, 0);
    assert.equal(hero.card('from Brynn').mine, false);
    assert.ok(!hero.view.stats.Brynn?.moods);
  }
  assert.equal(brynn.card('the topic').my.gold, 1);
  assert.equal(brynn.view.myMood, 1);
  assert.equal(brynn.card('from Brynn').mine, true);
  for (const hero of [gm, brynn, corin]) assert.ok(hero.view.cards.every((c) => c.coins === null && c.score === null));
});

test('what waits is saved without waiting, and kept when everyone leaves', async (t) => {
  const { server, gm, others: [brynn] } = await party(t, 'KEPT', ['Brynn'], { ...NEVER, EMPTY_REALM_MS: '0' });
  brynn.send({ t: 'lamp', i: 1 });
  await brynn.settle(gm);
  await saved(server, 'KEPT', (s) => s.lamps[1]);
  assert.equal(gm.view.lamps[1], false, 'it still waits');
  await wait(260);
  brynn.send({ t: 'lamp', i: 4 });
  await brynn.settle(gm);
  brynn.disconnect();
  gm.disconnect();
  await saved(server, 'KEPT', (s) => s.lamps[4]);
  // Long enough for the realm to be dropped from memory and read again.
  await wait(3500);
  const back = await join(t, server, 'KEPT', 'Aldric', gm.token);
  assert.deepEqual([back.view.lamps[1], back.view.lamps[4]], [true, true]);
});

test('what waits when the host stops the server is sent before the goodbye, and saved', {
  skip: process.platform === 'win32' && 'Windows cannot deliver SIGTERM to node (it just ends the process); CI runs this on Linux',
}, async (t) => {
  const { server, gm, others: [brynn] } = await party(t, 'STOPS', ['Brynn'], NEVER);
  brynn.send({ t: 'lamp', i: 1 });
  await brynn.settle(gm);
  assert.equal(gm.view.lamps[1], false);
  await server.stop('SIGTERM');
  assert.equal(await gm.closed, 1012);
  assert.equal(gm.view.lamps[1], true);
  assert.match(gm.errors.at(-1)!, /restarting/);
  assert.equal(told(gm).at(-1)!.t, 'error', 'the goodbye comes last');
  await saved(server, 'STOPS', (s) => s.lamps[1]);
});
