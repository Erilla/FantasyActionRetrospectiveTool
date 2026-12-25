import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test, type TestContext } from 'node:test';
import { FELL_HITS, MW, POND, T, choppable } from '../shared/map.ts';
import type { RoomView } from '../shared/types.ts';
import { hardHat } from '../client/src/secrets.ts';
import { awards } from '../client/src/ui.ts';
import { connect, found, join, moveTo, saved, startServer, tempDataDir, type Hero, type TestServer } from './helpers.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ROCK = [...Array(MW * 40).keys()].find((i) => choppable(i) === 'rock')!;
const save = (dataDir: string, code: string, more: object) =>
  fs.writeFileSync(path.join(dataDir, `${code}.json`), JSON.stringify({ code, phase: 'muster', gm: 'Aldric', cards: [], actions: [], xp: { Aldric: 0 }, topicOrder: [], topicIndex: 0, ...more }));
const SWORD = { felled: { [ROCK]: { hits: FELL_HITS, at: 1 } }, sword: { i: ROCK, out: false } };
const chickens = (h: Hero) => h.view.players.filter((p) => p.chicken).map((p) => p.name);
const hatted = (h: Hero) => h.view.players.filter((p) => p.greyHat).map((p) => p.name);
const winners = (view: RoomView, title: string) => awards(view).find((a) => a.title === title)?.who ?? [];

/** Joins under a name exactly as typed, whatever the realm makes of it. */
async function typed(t: TestContext, server: TestServer, realm: string, name: string) {
  const hero = await connect(t, server);
  hero.send({ t: 'join', room: realm, name, cls: 'mage', token: hero.token });
  await hero.sees(`realm ${realm}`, (v) => v.code === realm);
  return hero;
}
/** Pulls at the sword once, and says whether it came out. */
async function pull(hero: Hero) {
  hero.send({ t: 'move', x: (ROCK % MW) * T + 8, y: Math.floor(ROCK / MW) * T + 20, dir: 0, moving: false });
  const n = hero.fx.length;
  hero.send({ t: 'pull' });
  const mine = () => hero.fx.slice(n).find((f) => f.k === 'pull');
  await hero.until('the pull', () => !!mine());
  const fx = mine();
  return fx?.k === 'pull' && fx.ok;
}

describe('names, words and awards', { concurrency: 4 }, () => {
test('a chicken is seen by everyone for a while, and must rest before the next time', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t, undefined, { CHICKEN_MS: '1500' });
  const gm = await found(t, server, 'CLUCK', 'Aldric');
  const brynn = await join(t, server, 'CLUCK', 'Brynn');
  brynn.send({ t: 'chicken' });
  for (const h of [gm, brynn]) await h.sees('a chicken', () => chickens(h).join() === 'Brynn');
  assert.deepEqual(chickens(await join(t, server, 'CLUCK', 'Cora')), ['Brynn'], 'also by whoever comes later');
  await wait(900);
  brynn.send({ t: 'chicken' });
  await gm.sees('Brynn again', () => !chickens(gm).length);
  // It did not go on for longer, and does not start again at once.
  brynn.send({ t: 'chicken' });
  await brynn.settle(gm);
  assert.deepEqual(chickens(gm), []);
  await wait(1600);
  brynn.send({ t: 'chicken' });
  await gm.sees('a chicken again', () => chickens(gm).join() === 'Brynn');
});

test('there are no chickens in a duel', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'FOWL', 'Aldric');
  const brynn = await join(t, server, 'FOWL', 'Brynn');
  await moveTo('muster', gm, brynn);
  gm.send({ t: 'chicken' });
  await gm.sees('a chicken', () => chickens(gm).join() === 'Aldric');
  gm.send({ t: 'challenge', to: brynn.view.you.id });
  await brynn.sees('the challenge', (v) => !!v.challenge);
  brynn.send({ t: 'answer', yes: true });
  await gm.sees('the duel', (v) => !!v.duel);
  assert.deepEqual(chickens(gm), [], 'the ring is for heroes');
  brynn.send({ t: 'chicken' });
  await brynn.settle(gm);
  assert.deepEqual(chickens(gm), []);
  // Once it is over they may.
  brynn.send({ t: 'forfeit' });
  await gm.sees('the end', (v) => !v.duel);
  brynn.send({ t: 'chicken' });
  await gm.sees('a chicken', () => chickens(gm).join() === 'Brynn');
});

test('Gandalf wears a grey hat however the name is typed, and it goes and comes as a name is put right', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'SHIRE', 'Aldric');
  const typo = await join(t, server, 'SHIRE', 'Gandlaf');
  await typo.settle(gm);
  assert.deepEqual(hatted(gm), []);
  const right = await join(t, server, 'SHIRE', 'g a n d a l f !', typo.token);
  await gm.sees('the hat', () => hatted(gm).join() === 'g a n d a l f !');
  await join(t, server, 'SHIRE', 'Frodo', right.token);
  await gm.sees('no hat', (v) => v.players.length === 2 && !hatted(gm).length);
  let hobbits = 0;
  for (const name of ['GANDALF', 'Gan-dalf', 'Ｇandalf', 'G̶a̶n̶d̶a̶l̶f̶']) {
    const h = await typed(t, server, 'SHIRE', name);
    assert.equal(h.view.players.find((p) => p.id === h.view.you.id)!.greyHat, true, name);
    // They make way for the next.
    await join(t, server, 'SHIRE', `Hobbit ${++hobbits}`, h.token);
  }
  assert.deepEqual(hatted(await join(t, server, 'SHIRE', 'Gandalfina')), []);
});

test('Arthur needs no luck with the sword, and nobody else has his', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  for (const code of ['CAMELOT', 'AVALON']) save(dataDir, code, SWORD);
  const server = await startServer(t, dataDir, { LUCK: '0.99' });
  // Named wrongly at first: the luck comes with the right name, and only with it.
  const typo = await join(t, server, 'CAMELOT', 'Arhtur');
  assert.equal(await pull(typo), false);
  assert.equal(await pull(await join(t, server, 'CAMELOT', 'arthur.', typo.token)), true);
  const arthur = await join(t, server, 'AVALON', 'Arthur');
  assert.equal(await pull(await join(t, server, 'AVALON', 'Martha', arthur.token)), false);
});

test('the hard hat follows the words of the cards in front, and shows only in the arena', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'WORKS', 'Aldric');
  const brynn = await join(t, server, 'WORKS', 'Brynn');
  for (const text of ['It works, on MY machine!!', 'Slow builds', 'Flaky tests', 'It does not work']) await brynn.addCard('monster', text);
  await gm.sees('the cards', (v) => v.cards.length === 4);
  const id = (text: string) => gm.card(text).id;
  const [words, slow, flaky, not] = ['It works, on MY machine!!', 'Slow builds', 'Flaky tests', 'It does not work'].map(id);
  await moveTo('muster', gm, brynn);
  // One is reworded into it and one out of it; one is in a pack with it, and a pack's name counts for nothing.
  brynn.send({ t: 'editCard', id: words, text: 'It works everywhere' });
  brynn.send({ t: 'editCard', id: slow, text: '"it works on my machine"' });
  gm.send({ t: 'group', id: slow, into: flaky });
  gm.send({ t: 'group', id: not, into: words });
  gm.send({ t: 'nameGroup', id: words, name: 'It works on my machine' });
  await gm.sees('the packs', (v) => !!v.cards.find((c) => c.id === words)?.title);
  assert.equal(hardHat(gm.view), false);
  await moveTo('vote', gm, brynn);
  assert.equal(hardHat(gm.view), false);
  await moveTo('adventure', gm, brynn);
  const seen: Record<string, boolean> = {};
  for (let i = 0; i < 2; i++) {
    seen[gm.view.topicId!] = hardHat(gm.view);
    assert.equal(hardHat(brynn.view), hardHat(gm.view), 'whoever wrote it sees the same');
    const at = gm.view.topicId;
    gm.send({ t: 'topic', d: 1 });
    if (!i) for (const h of [gm, brynn]) await h.sees('the next', (v) => v.topicId !== at);
  }
  assert.deepEqual(seen, { [words]: false, [flaky]: true });
  await moveTo('chronicle', gm, brynn);
  assert.equal(hardHat(gm.view), false);
  for (const view of [...gm.states, ...brynn.states]) if (view.phase !== 'adventure') assert.equal(hardHat(view), false);
});

test('a pacifist stood before a monster and never struck one', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'PEACE', 'Aldric');
  const [brynn, cora, away] = [await join(t, server, 'PEACE', 'Brynn'), await join(t, server, 'PEACE', 'Cora'), await join(t, server, 'PEACE', 'Eira')];
  await gm.addCard('monster', 'Bugs');
  away.disconnect();
  await gm.sees('Eira gone', (v) => v.players.length === 3);
  await moveTo('adventure', gm, brynn, cora);
  gm.send({ t: 'attack' });
  cora.send({ t: 'addAction', text: 'Fix them', owner: 'Cora', cardId: gm.view.cards[0].id });
  await gm.sees('both blows', (v) => !!v.stats.Aldric?.monsterDmg && !!v.stats.Cora?.monsterDmg);
  await join(t, server, 'PEACE', 'Dain');
  gm.send({ t: 'slay', id: gm.view.cards[0].id });
  await gm.sees('it slain', (v) => !!v.cards[0].slain);
  // Whoever comes when it is over faced nothing.
  await join(t, server, 'PEACE', 'Finn');
  await moveTo('chronicle', gm, brynn, cora);
  assert.deepEqual(winners(gm.view, 'Pacifist'), ['Brynn', 'Dain']);
  // It stands, whoever joins now.
  await join(t, server, 'PEACE', 'Gwen');
  await gm.sees('Gwen', (v) => v.players.some((p) => p.name === 'Gwen'));
  assert.deepEqual(winners(gm.view, 'Pacifist'), ['Brynn', 'Dain']);
});

test('nobody is a pacifist for a realm without monsters, or one from before anyone counted', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const monster = { id: 'card0001', kind: 'monster', text: 'Old', author: 'Aldric', votes: {}, created: 1, cheers: 0, slain: true, hp: 0, maxHp: 40 };
  const old = { cards: [monster], topicOrder: ['card0001'], stats: { Aldric: { monsterDmg: 40 }, Brynn: { beers: 1 } }, xp: { Aldric: 40, Brynn: 20 } };
  save(dataDir, 'OLD', { ...old, phase: 'chronicle' });
  const server = await startServer(t, dataDir);
  const gm = await join(t, server, 'OLD', 'Aldric');
  const brynn = await join(t, server, 'OLD', 'Brynn');
  await brynn.settle(gm);
  assert.deepEqual(winners(gm.view, 'Pacifist'), []);
  // Nor for stepping back to look at what was slain.
  await moveTo('adventure', gm, brynn);
  await moveTo('chronicle', gm, brynn);
  assert.deepEqual(winners(gm.view, 'Pacifist'), []);

  const calm = await found(t, server, 'CALM', 'Aldric');
  await calm.addCard('treasure', 'All well');
  await moveTo('adventure', calm);
  await moveTo('chronicle', calm);
  assert.deepEqual(winners(calm.view, 'Pacifist'), []);
});

test('the sword and the duck are remembered, the sword\'s award goes on with a mistyped hero, and the Chronicle settles both', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  save(dataDir, 'TALES', SWORD);
  save(dataDir, 'LATE', { ...SWORD, phase: 'chronicle' });
  const server = await startServer(t, dataDir, { LUCK: '0' });
  const gm = await join(t, server, 'TALES', 'Aldric');
  const typo = await join(t, server, 'TALES', 'Coar');
  assert.equal(await pull(typo), true);
  const cora = await join(t, server, 'TALES', 'Cora', typo.token);
  cora.send({ t: 'move', x: POND.x, y: POND.y + 40, dir: 0, moving: false });
  for (let i = 0; i < 10; i++) { cora.send({ t: 'poke', what: 'stone' }); await wait(270); }
  await gm.sees('the duck', (v) => v.duck === cora.view.you.id);
  assert.deepEqual(gm.view.stats.Cora, { ...gm.view.stats.Cora, swords: 1, ducks: 1 });
  await moveTo('chronicle', gm, cora);
  assert.deepEqual([winners(gm.view, 'Once and Future Hero'), winners(gm.view, 'Fowl Play')], [['Cora'], ['Cora']]);
  await saved(server, 'TALES', (s) => s.phase === 'chronicle' && !('Coar' in s.stats) && s.stats.Cora.swords === 1);

  // The crown can still be won then, but the tales have been told.
  const late = await join(t, server, 'LATE', 'Aldric');
  assert.equal(await pull(late), true);
  await late.sees('the crown', (v) => v.players[0].crown);
  assert.deepEqual(winners(late.view, 'Once and Future Hero'), []);
});
});
