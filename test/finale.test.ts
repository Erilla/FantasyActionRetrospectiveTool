import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ClientMsg, Fx, RoomView } from '../shared/types.ts';
import { found, join, saved, startServer, tempDataDir, type Hero } from './helpers.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Step = NonNullable<RoomView['finale']>['step'];
/** Everything takes a fifth of the time, so that nobody waits for long. */
const FAST = { FINALE_PACE: '0.2' };
/** Every step lasts long enough for a test to do a lot in it. */
const SLOW = { FINALE_PACE: '4' };

const chronicle = (gm: Hero) => gm.send({ t: 'phase', phase: 'chronicle' });
const at = (step: Step) => (v: RoomView) => v.finale?.step === step;
const blows = (hero: Hero) => hero.fx.filter((f): f is Extract<Fx, { k: 'blow' }> => f.k === 'blow').map((f) => f.by);
/** The steps a hero was shown, in order. */
const steps = (hero: Hero) => hero.states.map((v) => v.finale?.step ?? v.phase).filter((s, i, all) => s !== all[i - 1]);

/** A party in the adventure, with a monster in front and `quests` pledged. */
async function party(t: TestContext, env: Record<string, string>, { names = ['Aldric'], quests = 0, monster = true } = {}) {
  const server = await startServer(t, tempDataDir(t), env);
  const gm = await found(t, server, 'DRAKE', names[0]);
  const heroes = [gm];
  for (const name of names.slice(1)) heroes.push(await join(t, server, 'DRAKE', name));
  await gm.addCard(monster ? 'monster' : 'treasure', 'Slow builds');
  await gm.addCard('treasure', 'Good cake');
  gm.send({ t: 'phase', phase: 'adventure' });
  for (let i = 0; i < quests; i++) gm.send({ t: 'addAction', text: `Quest ${i}`, owner: '', cardId: null });
  for (const h of heroes) await h.sees('the adventure', (v) => v.phase === 'adventure' && v.actions.length === quests);
  return { server, heroes, gm };
}

test('the finale runs by itself in 10 to 15 seconds, with nobody lifting a finger, and pays nothing', { timeout: 40_000 }, async (t) => {
  const { heroes: [gm, brynn] } = await party(t, {}, { names: ['Aldric', 'Brynn'], quests: 3 });
  const before = brynn.view, began = Date.now();
  chronicle(gm);
  const { finale, topicId, phase } = await brynn.sees('the dragon', at('rise'));
  assert.deepEqual([phase, topicId], ['adventure', null]);
  assert.deepEqual(finale!.quests, before.actions.map((a) => a.id));
  assert.ok(finale!.ms <= finale!.of && finale!.of === 2000);
  await brynn.sees('the quests', at('quests'));
  await brynn.sees('the last blow', at('blows'));
  await brynn.sees('the chronicle', (v) => v.phase === 'chronicle');
  const took = Date.now() - began;
  assert.ok(took > 10_000 && took < 15_500, `it took ${took} ms`);
  assert.deepEqual(steps(brynn).slice(-6), ['adventure', 'rise', 'quests', 'blows', 'fall', 'chronicle']);
  assert.equal(brynn.view.finale, null);
  assert.deepEqual(brynn.view.players.map((p) => p.xp), before.players.map((p) => p.xp));
  assert.deepEqual(brynn.view.stats, before.stats);
});

test('each hero strikes once, only when it is time, and the dragon falls after the last of them', { timeout: 30_000 }, async (t) => {
  const { server, heroes: [gm, brynn, cora] } = await party(t, SLOW, { names: ['Aldric', 'Brynn', 'Cora'] });
  chronicle(gm);
  await brynn.sees('the dragon', at('rise'));
  brynn.send({ t: 'strike' });
  await brynn.settle(gm);
  assert.deepEqual(blows(gm), [], 'too soon');
  await brynn.sees('the last blow', at('blows'));
  for (let i = 0; i < 5; i++) brynn.send({ t: 'strike' });
  await brynn.settle(gm);
  const id = brynn.view.you.id;
  // Blows are heard at once, and shown with the next update, a moment later.
  await gm.sees('the blow', (v) => !!v.finale?.struck.length);
  assert.deepEqual([blows(gm), gm.view.finale!.struck], [[id], [id]]);

  // Leaving and coming back does not earn another.
  brynn.disconnect();
  await gm.sees('Brynn gone', (v) => v.players.length === 2);
  const again = await join(t, server, 'DRAKE', 'Brynn', brynn.token);
  assert.deepEqual([again.view.finale!.step, again.view.finale!.struck], ['blows', [again.view.you.id]]);
  again.send({ t: 'strike' });
  await again.settle(gm);
  assert.deepEqual(blows(gm), [id]);

  gm.send({ t: 'strike' });
  await gm.settle(cora);
  assert.equal(cora.view.finale!.step, 'blows', 'Cora has yet to strike');
  cora.send({ t: 'strike' });
  await gm.sees('the fall', at('fall'));
  assert.deepEqual(blows(gm), [id, gm.view.you.id, cora.view.you.id]);
});

test('someone who leaves is not waited for, and with no quests that step is left out', { timeout: 30_000 }, async (t) => {
  const { heroes: [gm, brynn] } = await party(t, SLOW, { names: ['Aldric', 'Brynn'] });
  chronicle(gm);
  await gm.sees('the last blow', at('blows'));
  gm.send({ t: 'strike' });
  await gm.settle();
  brynn.disconnect();
  await gm.sees('the fall', at('fall'));
  assert.deepEqual(steps(gm).slice(-4), ['adventure', 'rise', 'blows', 'fall']);
});

test('it ends even when everyone has gone', { timeout: 30_000 }, async (t) => {
  const { server, gm } = await party(t, FAST, { quests: 1 });
  chronicle(gm);
  await gm.sees('the dragon', at('rise'));
  gm.disconnect();
  await saved(server, 'DRAKE', (s) => s.phase === 'chronicle' && !s.finale);
});

test('only the Game Master skips it, at any step', { timeout: 60_000 }, async (t) => {
  for (const step of ['rise', 'quests', 'blows', 'fall'] as const) {
    const { heroes: [gm, brynn] } = await party(t, SLOW, { names: ['Aldric', 'Brynn'], quests: step === 'quests' ? 1 : 0 });
    chronicle(gm);
    if (step === 'fall') {
      await gm.sees('the last blow', at('blows'));
      gm.send({ t: 'strike' }); brynn.send({ t: 'strike' });
    }
    await brynn.sees(step, at(step));
    brynn.send({ t: 'skipFinale' });
    await brynn.settle(gm);
    assert.equal(gm.view.finale?.step, step);
    gm.send({ t: 'skipFinale' });
    await brynn.sees('the chronicle', (v) => v.phase === 'chronicle' && !v.finale);
  }
});

test('it comes once in a retro', { timeout: 30_000 }, async (t) => {
  const { gm } = await party(t, SLOW);
  chronicle(gm);
  await gm.sees('the dragon', at('rise'));
  gm.send({ t: 'skipFinale' });
  await gm.sees('the chronicle', (v) => v.phase === 'chronicle');
  for (const back of ['adventure', 'gather'] as const) {
    gm.send({ t: 'phase', phase: back });
    gm.send({ t: 'phase', phase: 'adventure' });
    await gm.sees('the adventure', (v) => v.phase === 'adventure');
    const seen = gm.states.length;
    chronicle(gm);
    await gm.sees('the chronicle', (v) => v.phase === 'chronicle');
    assert.ok(gm.states.slice(seen).every((v) => !v.finale));
  }
});

test('without a monster there is no finale', { timeout: 30_000 }, async (t) => {
  const { gm } = await party(t, SLOW, { monster: false, quests: 2 });
  chronicle(gm);
  await gm.sees('the chronicle', (v) => v.phase === 'chronicle');
  assert.ok(gm.states.every((v) => !v.finale));
});

test('nothing else moves the party while it runs, and a quest sent late is kept', { timeout: 30_000 }, async (t) => {
  const { heroes: [gm, brynn] } = await party(t, SLOW, { names: ['Aldric', 'Brynn'] });
  const card = gm.card('Slow builds'), other = gm.card('Good cake');
  gm.send({ t: 'timer', act: 'start', secs: 60 });
  chronicle(gm);
  await gm.sees('the dragon', at('rise'));
  assert.equal(gm.view.timer, null, 'the timer goes, as it does with a new stage');
  const tries: ClientMsg[] = [
    { t: 'phase', phase: 'chronicle' }, { t: 'phase', phase: 'vote' }, { t: 'topic', d: 1 }, { t: 'goTopic', id: other.id },
    { t: 'slay', id: card.id }, { t: 'attack' }, { t: 'timer', act: 'start', secs: 60 }, { t: 'challenge', to: brynn.view.you.id },
  ];
  for (const msg of tries) gm.send(msg);
  brynn.send({ t: 'addAction', text: 'Buy a faster machine', owner: 'Brynn', cardId: card.id });
  await gm.sees('the quest', (v) => v.actions.length === 1);
  await gm.settle(brynn);
  const { finale, phase, timer, topicId } = gm.view;
  assert.deepEqual([finale!.step, phase, timer, topicId, brynn.view.challenge], ['rise', 'adventure', null, null, null]);
  const now = gm.card('Slow builds');
  assert.deepEqual([now.hp, !!now.slain], [card.hp, false]);
  assert.ok(!gm.fx.some((f) => f.k === 'hit' || f.k === 'slain'));
  gm.send({ t: 'skipFinale' });
  await gm.sees('the chronicle', (v) => v.phase === 'chronicle' && v.actions[0].text === 'Buy a faster machine');
});

test('a duel is called off, without a winner, and so are challenges', { timeout: 30_000 }, async (t) => {
  const { heroes: [gm, brynn, cora, dov] } = await party(t, SLOW, { names: ['Aldric', 'Brynn', 'Cora', 'Dov'] });
  brynn.send({ t: 'challenge', to: cora.view.you.id });
  await cora.sees('the challenge', (v) => !!v.challenge);
  cora.send({ t: 'answer', yes: true });
  await gm.sees('the duel', (v) => !!v.duel);
  chronicle(gm);
  await dov.sees('the dragon', (v) => at('rise')(v) && !v.duel);
  assert.deepEqual(dov.fx.filter((f) => f.k === 'duelEnd'), [{ k: 'duelEnd', win: null, lose: null, how: 'finale' }]);
});

test('if the server restarts in the middle, the party finds the chronicle, and no second dragon', { timeout: 30_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir, SLOW);
  const gm = await found(t, first, 'DRAKE', 'Aldric');
  await gm.addCard('monster', 'Slow builds');
  gm.send({ t: 'phase', phase: 'adventure' });
  chronicle(gm);
  await gm.sees('the dragon', at('rise'));
  // killed outright, before any save that waits
  await first.stop('SIGKILL');
  const second = await startServer(t, dataDir, SLOW);
  const back = await join(t, second, 'DRAKE', 'Aldric', gm.token);
  assert.deepEqual([back.view.phase, back.view.finale], ['chronicle', null]);
  back.send({ t: 'phase', phase: 'adventure' });
  chronicle(back);
  await wait(100);
  await back.settle();
  assert.ok(back.states.every((v) => !v.finale));
  assert.equal(back.view.phase, 'chronicle');
});

for (const [how, env] of [['a skip', SLOW], ['its natural end', { FINALE_PACE: '0.7' }], ['a restart in the middle', SLOW]] as const) {
  test(`after ${how}, the topics are past as they were when the finale began, and the dragon does not come back`, { timeout: 40_000 }, async (t) => {
    // The first topic was settled. The second was only flicked onto, or had something come of it, before the finale began.
    const dataDir = tempDataDir(t);
    let server = await startServer(t, dataDir, env);
    const realms = [];
    for (const [code, settled] of [['FLICK', false], ['DONE', true]] as const) {
      const gm = await found(t, server, code, 'Aldric');
      await gm.addCard('monster', 'Slow builds');
      await gm.addCard('monster', 'Flaky tests');
      gm.send({ t: 'phase', phase: 'adventure' });
      const { topicOrder: [first, second] } = await gm.sees('the adventure', (v) => v.phase === 'adventure');
      realms.push({ code, gm, first, second, past: settled ? [first, second] : [first] });
      gm.send({ t: 'slay', id: first });
      gm.send({ t: 'topic', d: 1 });
      if (settled) gm.send({ t: 'slay', id: second });
      chronicle(gm);
    }
    for (const { gm, past } of realms) assert.deepEqual((await gm.sees('the dragon', at('rise'))).pastTopics, past);
    // longer than a topic has to be in front to be past; the natural end takes that long by itself
    if (env === SLOW) await wait(5_200);
    if (how === 'a restart in the middle') {
      await server.stop('SIGKILL');
      server = await startServer(t, dataDir, env);
      for (const r of realms) r.gm = await join(t, server, r.code, 'Aldric', r.gm.token);
    } else if (how === 'a skip') {
      for (const { gm } of realms) gm.send({ t: 'skipFinale' });
    }
    for (const { gm, first, second, past } of realms) {
      await gm.sees('the chronicle', (v) => v.phase === 'chronicle');
      gm.send({ t: 'phase', phase: 'adventure' });
      const back = await gm.sees('the adventure again', (v) => v.phase === 'adventure');
      assert.deepEqual([back.pastTopics, back.topicId, back.topicOrder, back.finale], [past, second, [first, second], null]);
      chronicle(gm);
      const { finale } = await gm.sees('no dragon', (v) => !!v.finale || v.phase === 'chronicle');
      assert.equal(finale, null);
    }
  });
}

test('someone who joins sees the step it is at, and has a blow of their own', { timeout: 30_000 }, async (t) => {
  const { server, gm } = await party(t, SLOW, { quests: 1 });
  chronicle(gm);
  await gm.sees('the quests', at('quests'));
  await wait(300);
  const late = await join(t, server, 'DRAKE', 'Late');
  const { finale } = late.view;
  assert.equal(finale!.step, 'quests');
  assert.ok(finale!.ms < finale!.of - 200, 'it says how far along it is');
  gm.send({ t: 'skipFinale' });
});
