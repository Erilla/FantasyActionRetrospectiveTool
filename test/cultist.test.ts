import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClientMsg } from '../shared/types.ts';
import { connect, found, join, moveTo, refused, saved, startServer, tempDataDir, type Hero } from './helpers.ts';

const glitch = (s: string) => [...s].map((c) => `${c}\u030d\u0311\u0337\u0316\u0352\u0323`).join('');
const isCultist = (watcher: Hero, name: string) => watcher.view.players.find((p) => p.name === name)?.cultist;
const whispers = (hero: Hero) => hero.fx.filter((f) => f.k === 'cultist');
/** Joins under a name typed as given, whatever the realm makes of it. */
const enterAs = async (t: Parameters<typeof connect>[0], server: Parameters<typeof connect>[1], room: string, typed: string, token?: string) => {
  const hero = await connect(t, server);
  hero.send({ t: 'join', room, name: typed, cls: 'mage', token: token ?? hero.token });
  await hero.sees('the realm', (v) => v.code === room);
  return hero;
};

test('glitch text in any box makes whoever typed it a cultist, for everyone, once', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'WHISP', 'Aldric');
  const brynn = await join(t, server, 'WHISP', 'Brynn');
  /** Brynn sends something, both see her turn, and she turns back. */
  const turns = async (what: string, msg: ClientMsg) => {
    const before = whispers(gm).length;
    brynn.send(msg);
    for (const hero of [gm, brynn]) await hero.sees(`a cultist after ${what}`, () => isCultist(hero, 'Brynn') === true);
    await brynn.settle(gm);
    assert.deepEqual(whispers(gm).slice(before), [{ k: 'cultist', by: brynn.view.you.id, name: 'Brynn' }], what);
    assert.equal(isCultist(gm, 'Aldric'), false);
    // The class she already has will do.
    brynn.send({ t: 'setClass', cls: gm.view.players.find((p) => p.name === 'Brynn')!.cls });
    await gm.sees('Brynn herself again', () => isCultist(gm, 'Brynn') === false);
  };
  const stays = async (what: string, ...msgs: ClientMsg[]) => {
    for (const msg of msgs) brynn.send(msg);
    brynn.send({ t: 'mood', v: 2 });
    const n = brynn.view.stats.Brynn?.moods ?? 0;
    await gm.sees('a fresh view', (v) => v.stats.Brynn?.moods === n + 1);
    await brynn.settle(gm);
    assert.equal(isCultist(gm, 'Brynn'), false, what);
  };

  await gm.addCard('monster', 'One');
  await gm.addCard('monster', 'Two');
  const one = gm.card('One').id, two = gm.card('Two').id;
  await turns('a card', { t: 'addCard', kind: 'monster', text: glitch('The build') });
  const hers = brynn.view.cards.find((c) => c.mine)!.id;
  await turns('an edit', { t: 'editCard', id: hers, text: glitch('The builds') });
  await stays('ordinary or refused text', { t: 'addCard', kind: 'monster', text: 'Café Nguyễn สวัสดี 👨‍👩‍👧‍👦' }, { t: 'editCard', id: one, text: glitch('Not hers') }, { t: 'addCard', kind: 'monster', text: '\u0301'.repeat(30) },
    { t: 'nameGroup', id: one, name: glitch('Too early') }, { t: 'addAction', text: glitch('Too early'), owner: '', cardId: null });

  await moveTo('muster', gm, brynn);
  await stays('text that comes too late', { t: 'addCard', kind: 'monster', text: glitch('Late') });
  gm.send({ t: 'group', id: two, into: one });
  await turns('a group name', { t: 'nameGroup', id: one, name: glitch('Builds') });
  const title = gm.view.cards.find((c) => c.id === one)!.title!;
  await stays('leaving a glitched group name as it was', { t: 'nameGroup', id: one, name: title });

  await moveTo('vote', gm, brynn);
  await moveTo('adventure', gm, brynn);
  await turns('an action', { t: 'addAction', text: glitch('Fix it'), owner: '', cardId: null });
  await turns('an owner', { t: 'addAction', text: 'Fix it', owner: glitch('Nobody'), cardId: null });
  // Accepting a topic as it is written repeats someone else's words.
  await stays('repeating a topic\'s title', { t: 'addAction', text: title, owner: '', cardId: one });
  assert.deepEqual([...gm.errors, ...brynn.errors].filter((e) => /whisper/i.test(e)), []);
});

test('being a cultist changes looks only, and does not play again until it happens again', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'LOOKS', 'Aldric');
  const brynn = await join(t, first, 'LOOKS', 'Brynn');
  await brynn.addCard('monster', 'Plain');
  const before = gm.view.players.find((p) => p.name === 'Brynn')!;
  brynn.send({ t: 'editCard', id: brynn.card('Plain').id, text: glitch('Odd') });
  await gm.sees('the cultist', () => isCultist(gm, 'Brynn') === true);
  assert.deepEqual(gm.view.players.find((p) => p.name === 'Brynn'), { ...before, cultist: true });
  // More of the same changes nothing.
  brynn.send({ t: 'editCard', id: brynn.view.cards[0].id, text: glitch('Odder') });
  await brynn.settle(gm);
  assert.equal(whispers(gm).length, 1);

  // It lasts over a refresh and a restart, without a fuss.
  const again = await join(t, first, 'LOOKS', 'Brynn', brynn.token);
  await again.settle(gm);
  assert.deepEqual([isCultist(gm, 'Brynn'), whispers(gm).length, whispers(again).length], [true, 1, 0]);
  await saved(first, 'LOOKS', (save) => save.cultists?.join() === 'Brynn');
  await first.stop('SIGKILL');
  const second = await startServer(t, dataDir);
  const back = await join(t, second, 'LOOKS', 'Brynn', brynn.token);
  await back.settle();
  assert.deepEqual([isCultist(back, 'Brynn'), whispers(back).length], [true, 0]);
  // Another class turns her back, for good.
  back.send({ t: 'setClass', cls: 'mage' });
  await back.sees('a mage', (v) => v.players[0].cls === 'mage' && !v.players[0].cultist);
  await saved(second, 'LOOKS', (save) => save.cultists.length === 0);
});

test('a glitched name makes a cultist who stays one, and cannot be used to pass for another hero', { timeout: 45_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir);
  const gm = await found(t, first, 'NAMED', 'Aldric');
  assert.equal(await refused(t, first, 'NAMED', glitch('Aldric')), 'name');
  assert.equal(whispers(gm).length, 0, 'a name that was refused does nothing');

  const typed = glitch('Morwen the Quiet');
  const morwen = await enterAs(t, first, 'NAMED', typed);
  const { name } = morwen.view.you;
  assert.equal(name.normalize('NFD').replace(/\p{M}/gu, ''), 'Morwen the Quiet');
  assert.ok(name.length < typed.length);
  await gm.until('the whispers', () => whispers(gm).length === 1);
  assert.deepEqual(whispers(gm), [{ k: 'cultist', by: morwen.view.you.id, name }]);
  await morwen.until('her own', () => whispers(morwen).length === 1);
  assert.equal(await refused(t, first, 'NAMED', 'Morwen the Quiet'), 'name');

  morwen.send({ t: 'setClass', cls: 'rogue' });
  await gm.sees('a rogue who is still a cultist', (v) => v.players.some((p) => p.name === name && p.cls === 'rogue' && p.cultist));
  await saved(first, 'NAMED', (save) => save.cultists?.length === 1);
  await first.stop('SIGKILL');

  const second = await startServer(t, dataDir);
  assert.equal(await refused(t, second, 'NAMED', 'morwen THE quiet'), 'name');
  const back = await enterAs(t, second, 'NAMED', typed, morwen.token);
  assert.equal(back.view.you.name, name);
  back.send({ t: 'setClass', cls: 'knight' });
  await back.sees('still a cultist', (v) => v.players[0].cls === 'knight' && v.players[0].cultist);
  assert.equal(whispers(back).length, 0);
  // An owner who already plays here is picked, not typed.
  const brynn = await join(t, second, 'NAMED', 'Brynn');
  const gmBack = await join(t, second, 'NAMED', 'Aldric', gm.token);
  await moveTo('adventure', gmBack, brynn);
  brynn.send({ t: 'addAction', text: 'Fix it', owner: name, cardId: null });
  await brynn.sees('the action', (v) => v.actions.length === 1);
  await brynn.settle();
  assert.equal(isCultist(brynn, 'Brynn'), false);
  gmBack.send({ t: 'toggleAction', id: brynn.view.actions[0].id });
  await brynn.sees('its owner rewarded', (v) => v.players.find((p) => p.name === name)!.xp >= 50);
});
