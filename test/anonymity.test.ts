import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { CARD_BONUS, TRIBUTE_BONUS, type RoomView } from '../shared/types.ts';
import { found, join, moveTo, saved, startServer, tempDataDir, type Hero } from './helpers.ts';

/** Everything in a view but the cards, and but the emotes that `settle` sends. */
function besidesCards({ cards: _c, ...rest }: RoomView) {
  const stats = Object.entries(rest.stats).map(([name, { emotes: _e, ...s }]) => [name, s] as const).filter(([, s]) => Object.keys(s).length);
  return { ...rest, stats: Object.fromEntries(stats) };
}
const xpOf = (hero: Hero) => Object.fromEntries(hero.view.players.map((p) => [p.name, p.xp]));
const levelUps = (hero: Hero) => hero.fx.flatMap((f) => (f.k === 'levelUp' ? [f.name] : []));

/** Does something as `hero`, and gives what each of the `watchers` was sent because of it. */
async function witness(hero: Hero, watchers: Hero[], act: () => void) {
  const from = watchers.map((w) => ({ view: w.view, states: w.states.length, fx: w.fx.length, errors: w.errors.length }));
  act();
  await hero.settle(...watchers);
  return watchers.map((w, i) => ({
    before: from[i].view,
    states: w.states.slice(from[i].states),
    fx: w.fx.slice(from[i].fx).filter((f) => f.k !== 'emote'),
    errors: w.errors.slice(from[i].errors),
  }));
}

test('adding, editing or burning a card changes nothing but the cards', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'HUSH', 'Aldric');
  const brynn = await join(t, server, 'HUSH', 'Brynn');
  const cora = await join(t, server, 'HUSH', 'Cora');
  const party = [gm, brynn, cora];
  // One who has said they are ready stays so, whatever they then do to their cards.
  brynn.send({ t: 'ready', yes: true, phase: 'gather' });
  for (const hero of party) await hero.sees('the party', (v) => v.players.length === 3 && v.players.some((p) => p.ready));

  const check = async (what: string, act: () => void, fx: unknown[]) => {
    for (const seen of await witness(brynn, party, act)) {
      assert.ok(seen.states.length > 0, `nobody heard about ${what}`);
      for (const view of seen.states) assert.deepEqual(besidesCards(view), besidesCards(seen.before), `${what} changed more than the cards`);
      assert.deepEqual([seen.fx, seen.errors], [fx, []], `${what} was announced with more than the kind of card`);
    }
  };
  for (const text of ['One', 'Two', 'Three']) {
    await check(`adding "${text}"`, () => brynn.send({ t: 'addCard', kind: 'monster', text }), [{ k: 'card', kind: 'monster' }]);
  }
  await check('editing a card', () => brynn.send({ t: 'editCard', id: brynn.card('Two').id, text: 'Two again' }), []);
  await check('burning a card', () => brynn.send({ t: 'delCard', id: brynn.card('One').id }), []);
  // The cards keep their places, and look the same to everyone who didn't write them.
  assert.deepEqual(gm.view.cards.map((c) => c.text), ['Two again', 'Three']);
  assert.deepEqual(gm.view.cards, cora.view.cards);

  // A card can still be reworded in the muster.
  await moveTo('muster', gm, brynn, cora);
  await check('editing in the muster', () => brynn.send({ t: 'editCard', id: brynn.card('Three').id, text: 'Three again' }), []);
});

test('everyone who added a card gets the same bonus, once, when the gather ends', { timeout: 30_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'BONUS', 'Aldric');
  const names = ['Finn', 'Eira', 'Dain', 'Cora', 'Brynn'];
  const [finn, eira, dain, cora, brynn] = await Promise.all(names.map((n) => join(t, first, 'BONUS', n)));
  await gm.sees('everyone', (v) => v.players.length === 6);
  // Not in the order of their names, so the order of the level-ups can be told apart from the order of the cards.
  await finn.addCard('monster', 'By Finn, who then leaves');
  await eira.addCard('monster', 'By Eira, who then burns it');
  eira.send({ t: 'delCard', id: eira.card('By Eira, who then burns it').id });
  await eira.settle();
  await cora.addCard('monster', 'By Cora');
  for (let i = 0; i < 10; i++) await brynn.addCard('quest', `By Brynn ${i}`);
  finn.disconnect();
  await gm.sees('Finn gone', (v) => v.players.length === 5);
  assert.deepEqual(xpOf(gm), { Aldric: 0, Brynn: 0, Cora: 0, Dain: 0, Eira: 0 });

  await moveTo('muster', gm, brynn, cora, dain, eira);
  const paid = { Aldric: 0, Brynn: CARD_BONUS, Cora: CARD_BONUS, Dain: 0, Eira: CARD_BONUS };
  for (const hero of [gm, brynn, cora, dain, eira]) {
    assert.deepEqual(xpOf(hero), paid);
    assert.deepEqual(levelUps(hero), ['Brynn', 'Cora', 'Eira', 'Finn'], 'the order of the level-ups must not follow the cards');
  }
  const back = await join(t, first, 'BONUS', 'Finn', finn.token);
  assert.equal(xpOf(back).Finn, CARD_BONUS, 'an author who had left is paid too');

  // Back and forth, across a crash: only the hero with a first card gets anything.
  await saved(first, 'BONUS', (save) => save.phase === 'muster' && save.xp.Brynn === CARD_BONUS);
  await first.stop('SIGKILL');
  const second = await startServer(t, dataDir);
  const gm2 = await join(t, second, 'BONUS', 'Aldric', gm.token);
  const brynn2 = await join(t, second, 'BONUS', 'Brynn', brynn.token);
  const dain2 = await join(t, second, 'BONUS', 'Dain', dain.token);
  await moveTo('gather', gm2, brynn2, dain2);
  await brynn2.addCard('monster', 'Another by Brynn');
  await dain2.addCard('monster', 'The first by Dain');
  await moveTo('muster', gm2, brynn2, dain2);
  assert.deepEqual(xpOf(gm2), { Aldric: 0, Brynn: CARD_BONUS, Dain: CARD_BONUS });

  // The record of who has been paid (and so who wrote something) stays on the server.
  const known = new Set(['code', 'phase', 'gm', 'gmOnline', 'players', 'cards', 'actions', 'topicOrder', 'topicId', 'pastTopics', 'away', 'you', 'lamps', 'mood', 'myMood', 'felled', 'stats', 'duel', 'challenge', 'challenging', 'duck', 'sword', 'song', 'conga', 'bunting', 'timer', 'finale']);
  for (const hero of [gm, brynn, dain, gm2, brynn2, dain2]) {
    for (const view of hero.states) assert.deepEqual(Object.keys(view).filter((k) => !known.has(k)), [], 'an unexpected field: check that it gives nobody away, then add it here');
    for (const raw of hero.raw) assert.ok(!raw.includes('bonuses'));
  }
});

test('a vote tells nobody else anything, and earns no more XP than not voting', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'URN', 'Aldric');
  const dain = await join(t, server, 'URN', 'Dain');
  const cora = await join(t, server, 'URN', 'Cora');
  const brynn = await join(t, server, 'URN', 'Brynn');
  const party = [gm, brynn, cora, dain];
  await gm.addCard('monster', 'First');
  await gm.addCard('treasure', 'Second');
  await moveTo('vote', gm, brynn, cora, dain);
  const start = xpOf(gm);

  const vote = async (hero: Hero, text: string, coin: 'gold' | 'silver' | 'copper', d: 1 | -1 = 1) => {
    const id = hero.card(text).id;
    for (const seen of await witness(hero, party.filter((h) => h !== hero), () => hero.send({ t: 'vote', id, coin, d }))) {
      // A state may still come from the server's own clock, but it must say nothing new.
      for (const view of seen.states) {
        assert.deepEqual(besidesCards(view), besidesCards(seen.before));
        assert.deepEqual(view.cards, seen.before.cards);
      }
      assert.deepEqual([seen.fx, seen.errors], [[], []]);
    }
  };
  // Dain spends much, Cora one coin, Brynn takes theirs back and the Game Master spends nothing.
  for (const coin of ['gold', 'silver', 'silver', 'silver', 'copper', 'copper'] as const) await vote(dain, 'First', coin);
  await vote(cora, 'Second', 'copper');
  await vote(brynn, 'Second', 'gold');
  await vote(brynn, 'Second', 'gold', -1);

  await moveTo('adventure', gm, brynn, cora, dain);
  const after = Object.fromEntries(Object.entries(start).map(([name, xp]) => [name, xp + TRIBUTE_BONUS]));
  for (const hero of party) {
    assert.deepEqual(xpOf(hero), after);
    assert.deepEqual(levelUps(hero).filter((n) => n !== 'Aldric'), ['Brynn', 'Cora', 'Dain'], 'the order of the level-ups must not follow the votes');
  }

  // A second tribute shows what changed on each card, so XP must not show who changed it.
  await moveTo('vote', gm, brynn, cora, dain);
  await vote(brynn, 'Second', 'gold');
  await moveTo('adventure', gm, brynn, cora, dain);
  for (const hero of party) assert.deepEqual(xpOf(hero), after);
});

test('heroes of an older save who were paid by the card or the coin are not paid again', { timeout: 30_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const old = {
    phase: 'gather', gm: 'Aldric', actions: [], topicOrder: [], topicIndex: 0, xp: { Aldric: 10, Brynn: 0 },
    cards: [{ id: 'card0001', kind: 'monster', text: 'An old monster', author: 'Aldric', votes: { Aldric: { gold: 1, silver: 0, copper: 0 } }, created: 1, cheers: 0 }],
  };
  // One realm still in its first gather, and one whose votes had been paid for when its adventure began.
  fs.writeFileSync(path.join(dataDir, 'EARLY.json'), JSON.stringify({ ...old, code: 'EARLY' }));
  fs.writeFileSync(path.join(dataDir, 'LATER.json'), JSON.stringify({ ...old, code: 'LATER', topicOrder: ['card0001'] }));
  const server = await startServer(t, dataDir);
  for (const [realm, tribute] of [['EARLY', TRIBUTE_BONUS], ['LATER', 0]] as const) {
    const gm = await join(t, server, realm, 'Aldric');
    const brynn = await join(t, server, realm, 'Brynn');
    await gm.addCard('monster', 'A new one by Aldric');
    await brynn.addCard('monster', 'The first by Brynn');
    await moveTo('muster', gm, brynn);
    assert.deepEqual(xpOf(gm), { Aldric: 10, Brynn: CARD_BONUS }, realm);
    await moveTo('vote', gm, brynn);
    await moveTo('adventure', gm, brynn);
    assert.deepEqual(xpOf(gm), { Aldric: 10 + tribute, Brynn: CARD_BONUS + tribute }, realm);
  }
});

test('nothing sent to the others says whose mood stone is whose', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'MOODS', 'Aldric');
  const brynn = await join(t, server, 'MOODS', 'Brynn');
  const cora = await join(t, server, 'MOODS', 'Cora');
  await gm.sees('everyone', (v) => v.players.length === 3);
  await gm.settle(brynn, cora);
  const from = [gm.states.length, gm.fx.length];
  brynn.send({ t: 'mood', v: 1 });
  await gm.sees('a stormy stone', (v) => v.mood[0] === 1);
  cora.send({ t: 'mood', v: 5 });
  await gm.sees('a sunny stone', (v) => v.mood[4] === 1);
  assert.deepEqual(gm.fx.slice(from[1]), [{ k: 'poke', by: 0, what: 'splash' }, { k: 'poke', by: 0, what: 'splash' }]);
  for (const view of gm.states.slice(from[0])) assert.deepEqual(Object.keys(view.stats), ['Aldric']);
  await brynn.sees('both stones', (v) => v.mood[0] === 1 && v.mood[4] === 1);
  assert.equal(brynn.view.stats.Brynn.moods, 1, 'your own is no secret from you');
  // The award for it is given at the end, when the stones are all in.
  await moveTo('chronicle', gm, brynn, cora);
  assert.deepEqual([gm.view.stats.Brynn.moods, gm.view.stats.Cora.moods], [1, 1]);
});
