import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { BEER_SIPS, CLOSED } from '../shared/types.ts';
import { found, join, moveTo, saved, startServer, tempDataDir, type Hero } from './helpers.ts';

test('/healthz says ok', { timeout: 30_000 }, async (t) => {
  const { port } = await startServer(t);
  const res = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(10_000) });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'ok');
});

test('the bar is shut in the gather and open from the muster', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TAVERN', 'Aldric');
  const brynn = await join(t, server, 'TAVERN', 'Brynn');
  const beerOf = (name: string) => gm.view.players.find((p) => p.name === name)?.beer;

  brynn.send({ t: 'poke', what: 'beer' });
  await brynn.until('the bar is shut', () => brynn.errors.includes(CLOSED.bar));
  await brynn.settle(gm);
  assert.equal(beerOf('Brynn'), 0);

  await moveTo('muster', gm, brynn);
  // The GM orders this time: a hero has to pause between pokes, even a refused one.
  gm.send({ t: 'poke', what: 'beer' });
  await gm.sees('a full tankard', () => beerOf('Aldric') === BEER_SIPS);
});

test('a hero with a beer is quietly refused another until it is drunk', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'ONEBEER', 'Aldric');
  const brynn = await join(t, server, 'ONEBEER', 'Brynn');
  await moveTo('muster', gm, brynn);
  const beer = () => gm.view.players.find((p) => p.name === 'Brynn')?.beer;
  const poured = () => gm.fx.filter((f) => f.k === 'poke' && f.what === 'beer').length;
  // A hero has to pause between pokes.
  const poke = async (what: 'beer' | 'sip') => { await new Promise((r) => setTimeout(r, 300)); brynn.send({ t: 'poke', what }); await brynn.settle(gm); };

  await poke('beer');
  await gm.sees('a full tankard', () => beer() === BEER_SIPS);
  await poke('sip');
  await gm.sees('a sip gone', () => beer() === BEER_SIPS - 1);
  const xp = () => gm.view.players.find((p) => p.name === 'Brynn')?.xp;
  const before = xp(), errors = brynn.errors.length;
  await poke('beer');
  // The next sip brings fresh news of the realm: had the order gone through, it would show.
  await poke('sip');
  await gm.sees('another sip gone', () => beer() === BEER_SIPS - 2);
  assert.equal(poured(), 1);
  assert.equal(gm.view.stats.Brynn.beers, 1);
  assert.equal(xp(), before);
  assert.equal(brynn.errors.length, errors, 'nothing is said about it');

  for (let left = BEER_SIPS - 3; left >= 0; left--) { await poke('sip'); await gm.sees(`${left} sips left`, () => beer() === left); }
  await poke('beer');
  await gm.sees('a fresh tankard', () => beer() === BEER_SIPS);
  assert.equal(gm.view.stats.Brynn.beers, 2);
});

test('a beer gone flat makes way for a new one', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t, undefined, { BEER_MS: '600' });
  const gm = await found(t, server, 'FLAT', 'Aldric');
  await moveTo('muster', gm);
  gm.send({ t: 'poke', what: 'beer' });
  await gm.sees('a beer', (v) => v.players[0].beer === BEER_SIPS);
  await new Promise((r) => setTimeout(r, 700));
  gm.send({ t: 'poke', what: 'beer' });
  await gm.sees('a second beer', (v) => v.stats.Aldric.beers === 2 && v.players[0].beer === BEER_SIPS);
});

test('duels are shut in the gather, open from the muster, and one at a time', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'RING', 'Aldric');
  const brynn = await join(t, server, 'RING', 'Brynn');
  const cora = await join(t, server, 'RING', 'Cora');
  const dain = await join(t, server, 'RING', 'Dain');
  const eira = await join(t, server, 'RING', 'Eira');
  const party = [gm, brynn, cora, dain, eira];

  gm.send({ t: 'challenge', to: brynn.view.you.id });
  await gm.until('the ring is shut', () => gm.errors.includes(CLOSED.ring));
  await gm.settle(brynn);
  assert.equal(gm.view.challenging, null);
  assert.equal(brynn.view.challenge, null);

  await moveTo('muster', gm, brynn, cora, dain, eira);
  // Two challenges wait at once; the first to be accepted takes the ring and calls the other off.
  gm.send({ t: 'challenge', to: brynn.view.you.id });
  await brynn.sees('Aldric\'s challenge', (v) => v.challenge?.name === 'Aldric');
  cora.send({ t: 'challenge', to: dain.view.you.id });
  await dain.sees('Cora\'s challenge', (v) => v.challenge?.name === 'Cora');
  brynn.send({ t: 'answer', yes: true });
  for (const hero of party) await hero.sees('the duel', (v) => v.duel?.names.join() === 'Aldric,Brynn');
  assert.equal(dain.view.challenge, null);

  // Neither a late answer nor a new challenge starts a second one.
  dain.send({ t: 'answer', yes: true });
  await dain.settle(...party);
  eira.send({ t: 'challenge', to: dain.view.you.id });
  await eira.until('the ring is taken', () => eira.errors.some((e) => e.includes('ring is taken')));
  await eira.settle(...party);
  assert.equal(dain.view.challenge, null);
  for (const hero of party) {
    assert.deepEqual(hero.view.duel?.names, ['Aldric', 'Brynn']);
    assert.equal(hero.fx.filter((f) => f.k === 'duelStart').length, 1);
  }

  // Once it is over, the ring is free again.
  gm.send({ t: 'forfeit' });
  await eira.sees('the ring empty', (v) => v.duel === null);
  eira.send({ t: 'challenge', to: dain.view.you.id });
  await dain.sees('Eira\'s challenge', (v) => v.challenge?.name === 'Eira');
  dain.send({ t: 'answer', yes: true });
  await gm.sees('the second duel', (v) => v.duel?.names.join() === 'Eira,Dain');
});

test('unticking a quest takes back exactly what ticking it paid, from the same heroes', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'TICK', 'Aldric');
  const brynn = await join(t, first, 'TICK', 'Brynn');
  await moveTo('adventure', gm, brynn);
  gm.send({ t: 'addAction', text: 'For everyone', owner: '', cardId: null });
  gm.send({ t: 'addAction', text: 'For Brynn', owner: 'Brynn', cardId: null });
  const [shared, hers] = (await gm.sees('both quests', (v) => v.actions.length === 2)).actions.map((a) => a.id);
  const xp = (hero: Hero) => Object.fromEntries(hero.view.players.map((p) => [p.name, p.xp]));
  const toggle = async (hero: Hero, id: string, done: boolean) => {
    hero.send({ t: 'toggleAction', id });
    await hero.sees(`the quest ${done ? 'ticked' : 'unticked'}`, (v) => v.actions.find((a) => a.id === id)!.done === done);
  };
  const before = xp(gm);
  await toggle(gm, shared, true);
  await toggle(gm, hers, true);
  assert.deepEqual(xp(gm), { Aldric: before.Aldric + 15, Brynn: before.Brynn + 65 });

  // Brynn leaves and Cora arrives; a restart comes in between. Still only those who were paid pay it back.
  brynn.disconnect();
  await gm.sees('Brynn gone', (v) => v.players.length === 1);
  await saved(first, 'TICK', (save) => save.actions.every((a: { done: boolean }) => a.done) && save.xp.Brynn === before.Brynn + 65);
  await first.stop('SIGKILL');
  const second = await startServer(t, dataDir);
  const cora = await join(t, second, 'TICK', 'Cora');
  await toggle(cora, shared, false);
  await toggle(cora, hers, false);
  const gmBack = await join(t, second, 'TICK', 'Aldric', gm.token);
  const brynnBack = await join(t, second, 'TICK', 'Brynn', brynn.token);
  assert.deepEqual(xp(brynnBack), { Cora: 0, ...before });
  // Nor does going round again add up to anything.
  for (const done of [true, false, true, false]) await toggle(gmBack, shared, done);
  assert.deepEqual(xp(gmBack), { Cora: 0, ...before });
});

test('removing a quest takes back what pledging and ticking it paid, from whoever was paid', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'REMOVE', 'Aldric');
  const brynn = await join(t, server, 'REMOVE', 'Brynn');
  const cora = await join(t, server, 'REMOVE', 'Cora');
  await moveTo('adventure', gm, brynn, cora);
  const xp = () => Object.fromEntries(gm.view.players.map((p) => [p.name, p.xp]));
  const before = xp();
  // Pledged by Brynn, ticked by Cora and removed by the Game Master: ticked or not, for one hero or for all.
  for (const [owner, ticked, paid] of [
    ['', false, { Aldric: 0, Brynn: 5, Cora: 0 }],
    ['Cora', true, { Aldric: 0, Brynn: 5, Cora: 50 }],
    ['', true, { Aldric: 15, Brynn: 20, Cora: 15 }],
  ] as const) {
    brynn.send({ t: 'addAction', text: 'A quest', owner, cardId: null });
    const { id } = (await cora.sees('the quest', (v) => v.actions.length === 1)).actions[0];
    if (ticked) cora.send({ t: 'toggleAction', id });
    await gm.sees('the quest as it should be', (v) => v.actions[0]?.done === ticked);
    assert.deepEqual(xp(), Object.fromEntries(Object.entries(before).map(([name, n]) => [name, n + paid[name as keyof typeof paid]])));
    gm.send({ t: 'delAction', id });
    await cora.sees('no quest', (v) => v.actions.length === 0);
    await gm.settle();
    assert.deepEqual(xp(), before);
  }
});

test('removing a quest from an older save takes back what is known, and never more than a hero has', { timeout: 30_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  // Ticked before payments were noted down, one of them pledged by someone the realm no longer knows.
  const quest = (id: string, by: string | undefined, owner: string) => ({ id, text: id, owner, by, cardId: null, done: true });
  fs.writeFileSync(path.join(dataDir, 'OLDXP.json'), JSON.stringify({
    code: 'OLDXP', phase: 'adventure', gm: 'Aldric', cards: [], topicOrder: [], topicIndex: 0,
    actions: [quest('owned', 'Aldric', 'Brynn'), quest('shared', 'Brynn', ''), quest('orphan', undefined, '')],
    xp: { Aldric: 100, Brynn: 52 },
  }));
  const server = await startServer(t, dataDir);
  const gm = await join(t, server, 'OLDXP', 'Aldric');
  await join(t, server, 'OLDXP', 'Brynn');
  await gm.sees('both heroes', (v) => v.players.length === 2);
  const remove = async (id: string) => {
    gm.send({ t: 'delAction', id });
    await gm.sees(`"${id}" gone`, (v) => !v.actions.some((a) => a.id === id));
    return Object.fromEntries(gm.view.players.map((p) => [p.name, p.xp]));
  };
  assert.deepEqual(await remove('owned'), { Aldric: 95, Brynn: 2 });
  assert.deepEqual(await remove('shared'), { Aldric: 95, Brynn: 0 });
  assert.deepEqual(await remove('orphan'), { Aldric: 95, Brynn: 0 });
  await saved(server, 'OLDXP', (save) => save.actions.length === 0 && Object.keys(save.xp).join() === 'Aldric,Brynn');
});

test('a hero is told which quests they may remove, and only those can be', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'STRIKE', 'Aldric');
  const [brynn, cora, dorn] = [await join(t, server, 'STRIKE', 'Brynn'), await join(t, server, 'STRIKE', 'Cora'), await join(t, server, 'STRIKE', 'Dorn')];
  await moveTo('adventure', gm, brynn, cora, dorn);
  brynn.send({ t: 'addAction', text: 'Pledged by Brynn', owner: 'Cora', cardId: null });
  for (const [hero, can] of [[gm, true], [brynn, true], [cora, true], [dorn, false]] as const) {
    const { actions } = await hero.sees('the quest', (v) => v.actions.length === 1);
    assert.equal(actions[0].removable, can, hero.name);
  }
  dorn.send({ t: 'delAction', id: dorn.view.actions[0].id });
  await dorn.settle(gm);
  assert.equal(gm.view.actions.length, 1);
  cora.send({ t: 'delAction', id: cora.view.actions[0].id });
  await gm.sees('no quest', (v) => v.actions.length === 0);
});

test('tallies reach everyone even when the realm is saved before they are sent', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TALLY', 'Aldric');
  const brynn = await join(t, server, 'TALLY', 'Brynn');
  await gm.addCard('monster', 'Bugs');
  await moveTo('muster', gm, brynn);
  await moveTo('vote', gm, brynn);
  // More than once: the tallies go out every three seconds, and that may happen to fall before the save.
  for (let n = 1; n <= 3; n++) {
    brynn.send({ t: 'emote', e: 1 });
    // Only the voter is told about a vote, but it saves the realm.
    brynn.send({ t: 'vote', id: gm.card('Bugs').id, coin: 'copper', d: 1 });
    await saved(server, 'TALLY', (s) => s.stats.Brynn?.emotes === n);
    await gm.sees(`${n} emotes`, (v) => v.stats.Brynn?.emotes === n);
  }
});

test('nothing done in the Chronicle changes the awards; after stepping back it counts again', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'STILL', 'Aldric');
  const emotes = () => gm.view.stats.Aldric?.emotes ?? 0;
  gm.send({ t: 'emote', e: 1 });
  await gm.sees('the first emote counted', () => emotes() === 1);
  await moveTo('chronicle', gm);
  const told = JSON.stringify(gm.view.stats);
  gm.send({ t: 'emote', e: 1 });
  gm.send({ t: 'mood', v: 3 });
  await gm.sees('the stone in the well', (v) => v.mood[2] === 1);
  // Longer than tallies take to be sent.
  await new Promise((r) => setTimeout(r, 3500));
  await gm.settle();
  assert.equal(JSON.stringify(gm.view.stats), told);
  await moveTo('adventure', gm);
  gm.send({ t: 'emote', e: 1 });
  await gm.sees('the next emote counted', () => emotes() === 2);
});

test('only its author can burn a card, Game Master or not, and a refusal says nothing', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'BURN', 'Aldric');
  const brynn = await join(t, server, 'BURN', 'Brynn');
  const cora = await join(t, server, 'BURN', 'Cora');
  const party = [gm, brynn, cora];
  await gm.addCard('monster', 'By the Game Master');
  await brynn.addCard('monster', 'By Brynn');
  await cora.addCard('quest', 'By Cora');
  for (const hero of party) await hero.sees('all three cards', (v) => v.cards.length === 3);

  const texts = (hero: Hero) => hero.view.cards.map((c) => c.text);
  const all = texts(gm);
  for (const [hero, text] of [[gm, 'By Brynn'], [gm, 'By Cora'], [brynn, 'By Cora'], [brynn, 'By the Game Master']] as const) {
    hero.send({ t: 'delCard', id: hero.card(text).id });
    await hero.settle(...party);
    for (const each of party) {
      assert.deepEqual(texts(each), all, `${hero.name} burning "${text}"`);
      assert.deepEqual(each.errors, []);
    }
  }

  // Authors still can, the Game Master included.
  for (const [hero, text, left] of [[gm, 'By the Game Master', ['By Brynn', 'By Cora']], [brynn, 'By Brynn', ['By Cora']]] as const) {
    hero.send({ t: 'delCard', id: hero.card(text).id });
    for (const each of party) {
      await each.sees(`"${text}" burned`, (v) => !v.cards.some((c) => c.text === text));
      assert.deepEqual(texts(each), left);
    }
  }
});

test('a card dragged from one group to another leaves the first one tidy', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'GROUPS', 'Aldric');
  for (const text of ['flaky tests', 'slow tests', 'too many meetings']) await gm.addCard('monster', text);
  await moveTo('muster', gm);
  gm.send({ t: 'group', id: gm.card('slow tests').id, into: gm.card('flaky tests').id });
  gm.send({ t: 'nameGroup', id: gm.card('flaky tests').id, name: 'Testing' });
  await gm.sees('the name', (v) => v.cards.some((c) => c.title === 'Testing'));

  gm.send({ t: 'group', id: gm.card('slow tests').id, into: gm.card('too many meetings').id });
  await gm.sees('the move', () => gm.card('slow tests').parentId === gm.card('too many meetings').id);
  // The arena would have shown the lone card as "Testing", with its own words nowhere to be seen.
  assert.equal(gm.card('flaky tests').title, undefined);
});

test('a pack that loses a monster is measured again', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'SHRINK', 'Aldric');
  await gm.addCard('monster', 'flaky tests');
  await gm.addCard('monster', 'slow tests');
  await moveTo('muster', gm);
  gm.send({ t: 'group', id: gm.card('slow tests').id, into: gm.card('flaky tests').id });
  await moveTo('adventure', gm);
  assert.equal(gm.card('flaky tests').maxHp, 60);
  await moveTo('muster', gm);
  gm.send({ t: 'ungroup', id: gm.card('slow tests').id });
  await moveTo('adventure', gm);
  assert.equal(gm.card('flaky tests').maxHp, 40);
});

test('a living monster is measured again when the coins on it change, but not after a look at the Chronicle', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'COINS', 'Aldric');
  for (const text of ['first', 'second']) await gm.addCard('monster', text);
  const strength = (text: string) => [gm.card(text).hp, gm.card(text).maxHp];
  await moveTo('adventure', gm);
  assert.deepEqual(strength('first'), [40, 40]);
  gm.send({ t: 'slay', id: gm.card('first').id });
  gm.send({ t: 'topic', d: 1 });
  await gm.sees('the second', (v) => v.topicId === gm.card('second').id);
  gm.send({ t: 'addAction', text: 'strike', owner: '', cardId: gm.card('second').id });
  await gm.sees('the blow', () => gm.card('second').hp === 26);

  await moveTo('chronicle', gm);
  await moveTo('adventure', gm);
  assert.deepEqual(strength('second'), [26, 40], 'as it was left');

  await moveTo('vote', gm);
  for (const [coin, n] of [['gold', 1], ['silver', 2], ['copper', 1]] as const) {
    for (let i = 0; i < n; i++) gm.send({ t: 'vote', id: gm.card('second').id, coin, d: 1 });
  }
  await gm.sees('the coins spent', (v) => v.you.left.gold === 0 && v.you.left.silver === 1 && v.you.left.copper === 4);
  await moveTo('adventure', gm);
  assert.equal(gm.view.topicId, gm.card('second').id);
  assert.deepEqual(strength('second'), [120, 120]);
  assert.ok(gm.card('first').slain && gm.card('first').hp === 0, 'a slain one stays down');
});

test('only the Game Master can slay a monster at once, only the one in front, and it earns nobody an award', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'SLAY', 'Aldric');
  const brynn = await join(t, server, 'SLAY', 'Brynn');
  await gm.addCard('monster', 'front');
  await gm.addCard('monster', 'behind');
  await gm.addCard('quest', 'a quest');
  const [front, behind, quest] = ['front', 'behind', 'a quest'].map((text) => gm.card(text).id);
  await moveTo('vote', gm, brynn);
  gm.send({ t: 'slay', id: front });
  await gm.settle(brynn);
  assert.ok(!gm.card('front').slain, 'not before the adventure');
  await moveTo('adventure', gm, brynn);
  brynn.send({ t: 'slay', id: front });
  gm.send({ t: 'slay', id: behind });
  await brynn.settle(gm);
  await gm.settle(brynn);
  assert.ok(!gm.card('front').slain && !gm.card('behind').slain);
  const xp = brynn.view.players.map((p) => p.xp);
  gm.send({ t: 'slay', id: front });
  gm.send({ t: 'slay', id: front });
  await brynn.sees('it slain', (v) => v.cards.some((c) => c.id === front && c.slain && c.hp === 0));
  await gm.settle(brynn);
  assert.deepEqual(brynn.view.players.map((p) => p.xp), xp.map((n) => n + 20), 'everyone is paid once, as for any monster');
  for (const s of Object.values(gm.view.stats)) assert.ok(!s.kills && !s.monsterDmg && !s.bigHit);
  gm.send({ t: 'topic', d: 1 });
  gm.send({ t: 'topic', d: 1 });
  await gm.sees('the quest', (v) => v.topicId === quest);
  gm.send({ t: 'slay', id: quest });
  await gm.settle();
  assert.ok(!gm.card('a quest').slain);
});

test('a living monster brings a slain one back, whichever is dragged; slain ones alone stay down', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'REVIVE', 'Aldric');
  for (const text of ['first', 'second', 'third']) await gm.addCard('monster', text);
  const id = (text: string) => gm.card(text).id;
  /** Goes to the arena and slays the topic in front, pledge by pledge. */
  const slayFirst = async () => {
    await moveTo('adventure', gm);
    for (let i = 0; i < 3; i++) gm.send({ t: 'addAction', text: 'strike', owner: '', cardId: gm.view.topicId });
    await gm.sees('it slain', (v) => !!v.cards.find((c) => c.id === v.topicId)!.slain);
    await moveTo('muster', gm);
  };
  const group = async (from: string, into: string) => {
    gm.send({ t: 'group', id: id(from), into: id(into) });
    await gm.sees('the pack', () => gm.card(from).parentId === id(into));
  };
  await slayFirst();
  assert.ok(gm.card('first').slain);

  await group('second', 'first');
  assert.ok(!gm.card('first').slain, 'a living one dragged on to a slain one');
  await moveTo('adventure', gm);
  assert.deepEqual([gm.card('first').hp, gm.card('first').maxHp], [60, 60]);
  await moveTo('muster', gm);

  await slayFirst();
  // Both fell with the pack: split and put together again, they are still down.
  gm.send({ t: 'ungroup', id: id('second') });
  await gm.sees('the split', () => !gm.card('second').parentId);
  assert.ok(gm.card('first').slain && gm.card('second').slain);
  await group('first', 'second');
  assert.ok(gm.card('second').slain);
  await moveTo('adventure', gm);
  assert.equal(gm.card('second').hp, 0);
  await moveTo('muster', gm);

  await group('second', 'third');
  assert.ok(!gm.card('third').slain, 'a slain pack dragged on to a living one');
  await moveTo('adventure', gm);
  assert.deepEqual([gm.card('third').hp, gm.card('third').maxHp], [80, 80]);
});

test('cards changed after stepping back are faced as they now are, even if the chronicle comes before the adventure', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TOPICS', 'Aldric');
  await gm.addCard('monster', 'old');
  for (const phase of ['adventure', 'chronicle', 'gather'] as const) await moveTo(phase, gm);
  gm.send({ t: 'delCard', id: gm.card('old').id });
  await gm.addCard('monster', 'new');
  // Straight past the adventure, and then back into it.
  await moveTo('chronicle', gm);
  await moveTo('adventure', gm);
  assert.deepEqual(gm.view.topicOrder, [gm.card('new').id]);
  assert.equal(gm.view.topicId, gm.card('new').id);
});

test('a proposed quest stops being accepted once every quest pledged for it is removed', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'ACCEPT', 'Aldric');
  await gm.addCard('quest', 'pair more');
  await moveTo('adventure', gm);
  const cardId = gm.card('pair more').id;
  for (const text of ['pair on Mondays', 'pair on Fridays']) gm.send({ t: 'addAction', text, owner: '', cardId });
  await gm.sees('both quests', (v) => v.actions.length === 2);
  gm.send({ t: 'delAction', id: gm.view.actions[0].id });
  await gm.sees('one quest', (v) => v.actions.length === 1);
  assert.equal(gm.card('pair more').accepted, true);
  gm.send({ t: 'delAction', id: gm.view.actions[0].id });
  await gm.sees('no quests', (v) => v.actions.length === 0);
  assert.ok(!gm.card('pair more').accepted);
});

test('a proposed quest is accepted once, however many accept it at the same instant', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TWICE', 'Aldric');
  const brynn = await join(t, server, 'TWICE', 'Brynn');
  for (const text of ['pair more', 'mob more']) await gm.addCard('quest', text);
  await moveTo('muster', gm, brynn);
  // The group's lead speaks for it: a quest for any of its cards is a quest for the group.
  const lead = gm.card('pair more').id, member = gm.card('mob more').id;
  gm.send({ t: 'group', id: member, into: lead });
  await moveTo('adventure', gm, brynn);
  const texts = () => gm.view.actions.map((a) => a.text);
  const xp = (name: string) => gm.view.players.find((p) => p.name === name)!.xp;
  const before = xp('Brynn');

  gm.send({ t: 'addAction', text: 'pair more', owner: '', cardId: lead, accept: true });
  await gm.settle(brynn);
  // Brynn's Accept was on its way already: reworded, given an owner, and in glitch text.
  const glitch = `P${'\u0301'.repeat(6)}air on Mondays`;
  for (const [cardId, text] of [[member, 'pair on Mondays'], [lead, glitch]]) brynn.send({ t: 'addAction', text, owner: 'Cora', cardId, accept: true });
  await brynn.settle(gm);
  assert.deepEqual(texts(), ['pair more']);
  assert.equal(brynn.errors.length, 2);
  assert.match(brynn.errors[0], /already been accepted/);
  assert.deepEqual(brynn.turnedDown, [{ text: 'pair on Mondays', owner: 'Cora', cardId: member }, { text: glitch, owner: 'Cora', cardId: lead }], 'what was typed comes back');
  assert.equal(xp('Brynn'), before, 'no XP');
  assert.equal(gm.fx.filter((f) => f.k === 'quest').length, 1, 'no fanfare');
  assert.ok(!gm.fx.some((f) => f.k === 'cultist'), 'no whispers');

  // A double click is one Accept too.
  gm.send({ t: 'addAction', text: 'pair more', owner: '', cardId: lead, accept: true });
  await gm.settle();
  assert.deepEqual(texts(), ['pair more']);

  // Another quest may still be pledged on purpose. A page from before `accept` says neither, and still can.
  brynn.send({ t: 'addAction', text: 'pledged', owner: '', cardId: lead, accept: false });
  brynn.send({ t: 'addAction', text: 'from an old page', owner: '', cardId: lead });
  await gm.sees('three quests', (v) => v.actions.length === 3);

  // Once every quest is removed it can be accepted again, even in the same breath, and again only once.
  for (const { id } of gm.view.actions) gm.send({ t: 'delAction', id });
  for (const text of ['first', 'second']) gm.send({ t: 'addAction', text, owner: '', cardId: lead, accept: true });
  await gm.settle();
  await gm.sees('the first', (v) => v.actions.length === 1);
  assert.deepEqual(texts(), ['first']);
});

test('a card, or new words for one, that the realm turns down comes back to whoever wrote it', { timeout: 30_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const card = (id: number) => ({ id: `c${id}`, kind: 'monster', text: `card ${id}`, author: 'Aldric', votes: {}, created: 0, cheers: 0 });
  fs.writeFileSync(path.join(dataDir, 'BRIM.json'), JSON.stringify({
    code: 'BRIM', phase: 'gather', gm: 'Aldric', cards: Array.from({ length: 299 }, (_, i) => card(i)), topicOrder: [], topicIndex: 0, actions: [], xp: {},
  }));
  const server = await startServer(t, dataDir);
  const gm = await join(t, server, 'BRIM', 'Aldric');
  const brynn = await join(t, server, 'BRIM', 'Brynn');
  await brynn.addCard('treasure', 'Good coffee');
  const { id } = brynn.card('Good coffee');

  const typed = ' Slow\n builds ';
  brynn.send({ t: 'addCard', kind: 'monster', text: typed });
  await brynn.settle(gm);
  assert.match(brynn.errors[0], /realm is full/);
  assert.deepEqual(brynn.returned, [{ kind: 'monster', text: typed }], 'as it was typed');

  await moveTo('muster', gm, brynn);
  brynn.send({ t: 'addCard', kind: 'quest', text: 'Pair more' });
  await brynn.settle(gm);
  assert.match(brynn.errors[1], /Too late/);
  assert.deepEqual(brynn.returned[1], { kind: 'quest', text: 'Pair more' });

  await moveTo('vote', gm, brynn);
  brynn.send({ t: 'editCard', id, text: 'Great coffee' });
  // Not hers to reword: nothing is said, which would hint at who wrote it.
  brynn.send({ t: 'editCard', id: 'c0', text: 'Mine now' });
  await brynn.settle(gm);
  assert.match(brynn.errors[2], /before the tribute/);
  assert.deepEqual(brynn.returned.slice(2), [{ kind: 'treasure', id, text: 'Great coffee' }]);
  assert.equal(brynn.errors.length, 3);
  assert.equal(brynn.view.cards.length, 300);
  assert.equal(brynn.card('Good coffee').id, id);
  assert.ok(!gm.raw.some((m) => /Slow|Pair more|Great coffee/.test(m)), 'nobody else hears of it');
});
