import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { ClientMsg } from '../shared/types.ts';
import { connect, found, join, moveTo, refused, saved, startServer, tempDataDir, type Hero, type TestServer } from './helpers.ts';

/** Asks to join under any name with a given browser's secret, without waiting for the answer. */
async function ask(t: TestContext, server: TestServer, realm: string, name: string, token: string) {
  const conn = await connect(t, server);
  conn.send({ t: 'join', room: realm, name, cls: 'mage', token });
  return conn;
}
/** Is turned away because this browser already plays `hero`, and is told so in words that make sense alone. */
async function heldTo(t: TestContext, server: TestServer, realm: string, name: string, token: string, hero: string) {
  const conn = await ask(t, server, realm, name, token);
  await conn.until('a refusal', () => conn.refusals.length + conn.states.length > 0);
  assert.equal(conn.states.length, 0, `${name} was let into ${realm}`);
  const [no] = conn.refusals;
  assert.deepEqual([no.why, no.hero, no.room], ['hero', hero, realm]);
  assert.ok(no.msg.includes(hero) && /one browser/i.test(no.msg), no.msg);
}
const readSave = (server: TestServer, realm: string) => fs.readFileSync(path.join(server.dataDir, `${realm}.json`), 'utf8');
const names = (hero: Hero) => hero.view.players.map((p) => p.name).sort();
const card = (text: string): ClientMsg => ({ t: 'addCard', kind: 'monster', text });
const glitch = (s: string) => [...s].map((c) => `${c}\u030d\u0311\u0337\u0316\u0352\u0323`).join('');

test('a browser whose hero has left a trace cannot join as another, and nothing changes', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TRACE', 'Aldric');
  await gm.addCard('monster', 'The first');
  const [writer, mooded] = await Promise.all(['Writer', 'Mooded'].map((n) => join(t, server, 'TRACE', n)));
  await writer.addCard('quest', 'Hers');
  mooded.send({ t: 'mood', v: 3 });
  const cultist = await join(t, server, 'TRACE', 'Cultist');
  cultist.send({ t: 'addCard', kind: 'monster', text: glitch('whispers') });
  await cultist.sees('the whispers', (v) => v.cards.some((c) => c.mine));
  cultist.send({ t: 'delCard', id: cultist.view.cards.find((c) => c.mine)!.id });
  const check = async (hero: Hero, name: string) => {
    const others = names(gm), heard = gm.errors.length;
    await heldTo(t, server, 'TRACE', 'Someone New', hero.token, name);
    // A name that is somebody else's gets the same answer.
    await heldTo(t, server, 'TRACE', 'Aldric', hero.token, name);
    await hero.settle(gm);
    assert.deepEqual([names(gm), gm.errors.length], [others, heard]);
  };
  await check(writer, 'Writer');
  await check(mooded, 'Mooded');
  await check(cultist, 'Cultist');

  await moveTo('vote', gm);
  const voter = await join(t, server, 'TRACE', 'Voter');
  voter.send({ t: 'vote', id: voter.card('The first').id, coin: 'gold', d: 1 });
  await voter.sees('the coin', (v) => v.you.left.gold === 0);
  await check(voter, 'Voter');

  await moveTo('adventure', gm);
  // They arrive once the tribute has paid everyone.
  const [pledger, owner] = await Promise.all(['Pledger', 'Owner'].map((n) => join(t, server, 'TRACE', n)));
  pledger.send({ t: 'addAction', text: 'Mend it', owner: 'Owner', cardId: null });
  await owner.sees('the quest', (v) => v.actions.length === 1);
  await gm.sees('the quest', (v) => v.actions.length === 1);
  await check(pledger, 'Pledger');
  await check(owner, 'Owner');
  // A blow struck is a point earned.
  const striker = await join(t, server, 'TRACE', 'Striker');
  striker.send({ t: 'attack' });
  await striker.sees('the blow', (v) => v.players.some((p) => p.name === 'Striker' && p.xp > 0));
  await check(striker, 'Striker');
  assert.ok(!readSave(server, 'TRACE').includes('Someone New'));
});

test('a mistyped name is put right: the old hero is forgotten and the staff goes with the new name', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const typo = await found(t, server, 'RETYPE', 'Aldirc');
  const brynn = await join(t, server, 'RETYPE', 'Brynn');
  // None of this counts: walking about, waving, lighting a lamp, and a card burned again.
  typo.send({ t: 'move', x: 400, y: 360, dir: 0, moving: true });
  typo.send({ t: 'move', x: 420, y: 360, dir: 0, moving: true });
  typo.send({ t: 'lamp', i: 0 });
  await typo.addCard('monster', 'Oops');
  typo.send({ t: 'delCard', id: typo.card('Oops').id });
  await typo.settle(brynn);
  await saved(server, 'RETYPE', (save) => !!save.xp && 'Aldirc' in save.stats);

  const back = await join(t, server, 'RETYPE', 'Aldric', typo.token);
  assert.equal(await typo.closed, 4000);
  assert.deepEqual([back.view.gm, back.view.away], ['Aldric', []]);
  await brynn.sees('the right name', () => names(brynn).join() === 'Aldric,Brynn');
  back.send({ t: 'phase', phase: 'muster' });
  await brynn.sees('the muster', (v) => v.phase === 'muster');
  await saved(server, 'RETYPE', (save) => save.gm === 'Aldric' && save.phase === 'muster');
  assert.doesNotMatch(readSave(server, 'RETYPE'), /Aldirc/);
  // The wrong name is anybody's now, and brings nothing with it.
  const other = await join(t, server, 'RETYPE', 'Aldirc');
  assert.deepEqual([other.view.gm, other.view.stats.Aldirc], ['Aldric', undefined]);
});

test('a coin taken back, and a duel broken off by the new name, leave nothing of the old one', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'COIN', 'Aldric');
  await gm.addCard('monster', 'The first');
  await moveTo('vote', gm);
  const typo = await join(t, server, 'COIN', 'Bryn');
  const { id } = typo.card('The first');
  typo.send({ t: 'vote', id, coin: 'gold', d: 1 });
  typo.send({ t: 'vote', id, coin: 'gold', d: -1 });
  typo.send({ t: 'challenge', to: gm.view.you.id });
  await gm.sees('the challenge', (v) => v.challenge?.name === 'Bryn');
  gm.send({ t: 'answer', yes: true });
  await typo.sees('the duel', (v) => !!v.duel);

  const back = await join(t, server, 'COIN', 'Brynn', typo.token);
  await gm.until('the end of it', () => gm.fx.some((f) => f.k === 'duelEnd'));
  back.send({ t: 'vote', id, coin: 'gold', d: 1 });
  await back.sees('her own coin', (v) => v.you.left.gold === 0);
  await saved(server, 'COIN', (save) => save.cards[0].votes.Brynn?.gold === 1);
  assert.doesNotMatch(readSave(server, 'COIN'), /"Bryn"/);
});

test('changing names on one connection follows the same rule', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  await found(t, server, 'SAME', 'Aldric');
  const hero = await join(t, server, 'SAME', 'Bryn');
  const again = { t: 'join', room: 'SAME', cls: 'knight', token: hero.token } as const;
  hero.send({ ...again, name: 'Brynn' });
  await hero.sees('her name', (v) => v.you.name === 'Brynn');
  hero.send(card('Hers'));
  hero.send({ ...again, name: 'Cora' });
  await hero.until('a refusal', () => hero.refusals.length === 1);
  assert.equal(hero.refusals[0].hero, 'Brynn');
  await hero.settle();
  assert.deepEqual([names(hero), hero.card('Hers').mine], [['Aldric', 'Brynn'], true]);
});

test('a browser let in as a released hero plays that one only, and the one it leaves stays put', { timeout: 60_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const server = await startServer(t, dataDir);
  const gm = await found(t, server, 'SWAP', 'Aldric');
  const brynn = await join(t, server, 'SWAP', 'Brynn');
  const cora = await join(t, server, 'SWAP', 'Cora');
  await brynn.addCard('quest', 'By Brynn');
  await cora.addCard('quest', 'By Cora');
  await gm.sees('Brynn', () => names(gm).includes('Brynn'));
  brynn.disconnect();
  await gm.sees('Brynn away', (v) => v.away.join() === 'Brynn');
  gm.send({ t: 'release', name: 'Brynn' });
  await cora.until('the release', () => cora.errors.some((e) => e.includes('released the name Brynn')));

  const swapped = await join(t, server, 'SWAP', 'Brynn', cora.token);
  assert.equal(await cora.closed, 4000);
  assert.deepEqual([swapped.card('By Brynn').mine, swapped.card('By Cora').mine], [true, false]);
  await gm.sees('Cora away', (v) => v.away.join() === 'Cora' && names(gm).join() === 'Aldric,Brynn');
  await heldTo(t, server, 'SWAP', 'Cora', cora.token, 'Brynn');
  assert.equal(await refused(t, server, 'SWAP', 'Cora'), 'name');

  // All of it outlives the server.
  await saved(server, 'SWAP', (save) => save.heroes.some((h: { name: string; hashes: string[] }) => h.name === 'Cora' && !h.hashes.length));
  await server.stop('SIGKILL');
  const second = await startServer(t, dataDir);
  const gm2 = await join(t, second, 'SWAP', 'Aldric', gm.token);
  await heldTo(t, second, 'SWAP', 'Cora', cora.token, 'Brynn');
  await gm2.sees('both away', (v) => v.away.join() === 'Brynn,Cora');
  gm2.send({ t: 'release', name: 'Cora' });
  await gm2.sees('Cora released', (v) => v.away.join() === 'Brynn');
  assert.equal((await join(t, second, 'SWAP', 'Cora')).card('By Cora').mine, true);
});

test('a hero two browsers may play is not forgotten, or ended, when one of them moves on', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'SHARE', 'Aldric');
  const old = await join(t, server, 'SHARE', 'Brynn');
  await gm.sees('Brynn', () => names(gm).includes('Brynn'));
  old.disconnect();
  await gm.sees('Brynn away', (v) => v.away.join() === 'Brynn');
  gm.send({ t: 'release', name: 'Brynn' });
  await gm.sees('Brynn released', (v) => !v.away.length);
  const laptop = await join(t, server, 'SHARE', 'Brynn');
  const cora = await join(t, server, 'SHARE', 'Cora', old.token);
  await laptop.settle(gm, cora);
  assert.deepEqual(names(gm), ['Aldric', 'Brynn', 'Cora']);
  // The old browser has given Brynn up.
  assert.equal(await refused(t, server, 'SHARE', 'Brynn', { token: old.token }), 'name');
});

test('an old save where one browser has several heroes: each is still reached by name, one at a time', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const token = randomUUID(), other = randomUUID();
  const hash = (secret: string) => createHash('sha256').update(`MANY:${secret}`).digest('hex');
  const written = (author: string, i: number) => ({ id: `card000${i}`, kind: 'monster', text: `By ${author}`, author, votes: {}, created: i, cheers: 0 });
  fs.writeFileSync(path.join(server.dataDir, 'MANY.json'), JSON.stringify({
    code: 'MANY', phase: 'gather', gm: 'Ann', actions: [], xp: { Ann: 0, Bea: 0, Typo: 0 }, topicOrder: [], topicIndex: 0,
    bonuses: { wrote: ['Ann', 'Bea'], card: [], tribute: [] }, cards: [written('Ann', 1), written('Bea', 2)],
    heroes: [{ name: 'Typo', hashes: [hash(token)] }, { name: 'Ann', hashes: [hash(token), hash(other)] }, { name: 'Bea', hashes: [hash(token)] }],
  }));
  const ann = await join(t, server, 'MANY', 'Ann', token);
  const bea = await join(t, server, 'MANY', 'Bea', token);
  assert.equal(await ann.closed, 4000);
  assert.equal(bea.card('By Bea').mine, true);
  await heldTo(t, server, 'MANY', 'Dot', token, 'Ann');
  // Someone else who may play Ann is not ended by it.
  const mate = await join(t, server, 'MANY', 'Ann', other);
  const again = await join(t, server, 'MANY', 'Bea', token);
  assert.equal(await bea.closed, 4000);
  await mate.settle(again);
  assert.deepEqual(names(again), ['Ann', 'Bea']);
  const typo = await join(t, server, 'MANY', 'Typo', token);
  assert.deepEqual(names(typo), ['Ann', 'Typo']);
});

test('two joins from one browser at the same instant leave it one hero', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'RACE', 'Aldric');
  const token = randomUUID();
  const tabs = await Promise.all([1, 2, 3, 4].map(() => connect(t, server)));
  for (const [i, tab] of tabs.entries()) {
    tab.send({ t: 'join', room: 'RACE', name: `Tab ${i}`, cls: 'mage', token });
    // Each acts at once, so whichever is let in first has a trace before the next is heard, or is gone.
    tab.send(card(`From ${i}`));
  }
  for (const tab of tabs) await tab.until('an answer', () => tab.states.length + tab.refusals.length > 0);
  await gm.sees('one of them', () => names(gm).length === 2);
  await gm.settle();
  await saved(server, 'RACE', (save) => save.cards.length > 0);
  const save = JSON.parse(readSave(server, 'RACE'));
  assert.deepEqual([names(gm).length, save.heroes.length, new Set(save.cards.map((c: { author: string }) => c.author)).size], [2, 2, 1]);

  // With nothing done in between, the last to arrive is the one that stays.
  const second = randomUUID();
  const pair = await Promise.all([1, 2].map(() => connect(t, server)));
  for (const [i, tab] of pair.entries()) tab.send({ t: 'join', room: 'RACE', name: `Pair ${i}`, cls: 'mage', token: second });
  assert.equal(await Promise.race(pair.map((tab) => tab.closed)), 4000);
  await gm.sees('one of the pair', () => names(gm).filter((n) => n.startsWith('Pair')).length === 1);
  await gm.settle();
  assert.equal(names(gm).length, 3);
});

test('the rule is for one realm: the same browser may be someone else in another', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const ada = await found(t, server, 'HERE', 'Ada');
  await ada.addCard('monster', 'Hers');
  await found(t, server, 'THERE', 'Aldric');
  const bea = await join(t, server, 'THERE', 'Bea', ada.token);
  await bea.addCard('monster', 'Also hers');
  await ada.settle();
  await heldTo(t, server, 'HERE', 'Bea', ada.token, 'Ada');
  await heldTo(t, server, 'THERE', 'Ada', ada.token, 'Bea');
});

test('only the player takes over from another tab: one that reconnects by itself gives way', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TABS', 'Aldric');
  const token = randomUUID();
  /** One tab's connection. `again`: it reconnects by itself, and nobody pressed anything. */
  const open = async (tab: string | undefined, again: boolean, name = 'Bea') => {
    const conn = await connect(t, server);
    conn.send({ t: 'join', room: 'TABS', name, cls: 'mage', token, ...(tab && { tab }), ...(again && { again }) });
    return conn;
  };
  const letIn = async (conn: Hero) => { await conn.sees('the realm', (v) => v.you.name === 'Bea'); return conn; };
  const first = await letIn(await open('one', false));
  // The server may not know yet that a tab's old connection is dead: the same tab still gets back in.
  const back = await letIn(await open('one', true));
  assert.equal(await first.closed, 4000);

  const second = await letIn(await open('two', false));
  assert.equal(await back.closed, 4000);
  // By itself the first tab does not get back, not even as another hero who could still replace this one.
  for (const name of ['Bea', 'Cai']) {
    const kept = await open('one', true, name);
    assert.equal(await kept.closed, 4000);
    assert.equal(kept.states.length + kept.refusals.length, 0);
  }
  const unnamed = await open(undefined, true);
  assert.equal(await unnamed.closed, 4000);
  await second.settle(gm);
  assert.deepEqual(names(gm), ['Aldric', 'Bea']);

  // The button does, as often as it is pressed.
  let playing = second;
  for (const tab of ['one', 'two', 'one']) {
    const next = await letIn(await open(tab, false));
    assert.equal(await playing.closed, 4000);
    playing = next;
  }
  // With nobody else playing, reconnecting is what it always was.
  playing.disconnect();
  await gm.sees('Bea go', () => names(gm).length === 1);
  await letIn(await open('two', true));
});
