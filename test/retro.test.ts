import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Phase } from '../shared/types.ts';
import { found, join, moveTo, startServer } from './helpers.ts';

const NONE = { gold: 0, silver: 0, copper: 0 };

test('a full retro, from the gather to the chronicle', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'RETRO', 'Aldric');
  const brynn = await join(t, server, 'RETRO', 'Brynn');
  const cora = await join(t, server, 'RETRO', 'Cora');
  const party = [gm, brynn, cora];
  const authors: Record<string, string> = {};

  // Each step builds on the one before, so after a failure the rest would only add noise.
  let broken = false;
  const step = (name: string, fn: () => Promise<void>) => t.test(name, { skip: broken && 'an earlier step failed' }, async () => {
    try { await fn(); } catch (err) { broken = true; throw err; }
  });
  /** A hero who isn't the Game Master tries to move the party. */
  const cannotMoveTo = async (phase: Phase) => {
    const before = gm.view.phase;
    brynn.send({ t: 'phase', phase });
    await brynn.settle(gm);
    assert.equal(brynn.view.phase, before);
    assert.equal(gm.view.phase, before);
  };

  await step('the founder is the Game Master, and the party starts in the gather', async () => {
    for (const hero of party) {
      const view = await hero.sees('all three heroes', (v) => v.players.length === 3);
      assert.equal(view.gm, 'Aldric');
      assert.equal(view.phase, 'gather');
    }
  });

  await step('everyone adds cards', async () => {
    const add = async (hero: typeof gm, kind: 'monster' | 'treasure' | 'quest', text: string) => {
      await hero.addCard(kind, text);
      authors[hero.card(text).id] = hero.name;
    };
    await add(gm, 'monster', 'Flaky builds');
    await add(gm, 'treasure', 'Pairing went well');
    await add(brynn, 'monster', 'Slow bilds');
    await add(cora, 'quest', 'Rotate the on-call');
    for (const hero of party) await hero.sees('all four cards', (v) => v.cards.length === 4);
  });

  await step('a hero can edit their own card, but not even the Game Master can edit another\'s', async () => {
    const { id } = brynn.card('Slow bilds');
    brynn.send({ t: 'editCard', id, text: 'Slow builds' });
    for (const hero of party) await hero.sees('the edited card', (v) => v.cards.some((c) => c.id === id && c.text === 'Slow builds'));

    gm.send({ t: 'editCard', id, text: 'Rewritten by the GM' });
    cora.send({ t: 'editCard', id, text: 'Rewritten by Cora' });
    await gm.settle(...party);
    await cora.settle(...party);
    for (const hero of party) assert.equal(hero.view.cards.find((c) => c.id === id)?.text, 'Slow builds');
  });

  await step('only the Game Master can begin the muster', async () => {
    await cannotMoveTo('muster');
    await moveTo('muster', gm, brynn, cora);
  });

  await step('anyone can group cards of the same kind, and only the same kind', async () => {
    const pack = cora.card('Flaky builds').id;
    const member = cora.card('Slow builds').id;
    cora.send({ t: 'group', id: cora.card('Pairing went well').id, into: pack });
    await cora.settle();
    assert.equal(cora.card('Pairing went well').parentId, null);

    cora.send({ t: 'group', id: member, into: pack });
    cora.send({ t: 'nameGroup', id: pack, name: 'Build trouble' });
    for (const hero of party) {
      await hero.sees('the named pack', (v) => v.cards.some((c) => c.id === pack && c.title === 'Build trouble'));
      assert.equal(hero.card('Slow builds').parentId, pack);
    }
  });

  await step('only the Game Master can begin the tribute', async () => {
    await cannotMoveTo('vote');
    await moveTo('vote', gm, brynn, cora);
  });

  await step('nobody can spend more coins than they have', async () => {
    const pack = brynn.card('Flaky builds').id;
    // One more of each coin than a hero is given: 1 gold, 3 silver and 5 copper.
    for (const [coin, n] of [['gold', 2], ['silver', 4], ['copper', 6]] as const) {
      for (let i = 0; i < n; i++) brynn.send({ t: 'vote', id: pack, coin, d: 1 });
    }
    // The purse is one for the whole realm, not one per card.
    brynn.send({ t: 'vote', id: brynn.card('Rotate the on-call').id, coin: 'gold', d: 1 });
    await brynn.settle();
    assert.deepEqual(brynn.card('Flaky builds').my, { gold: 1, silver: 3, copper: 5 });
    assert.deepEqual(brynn.card('Rotate the on-call').my, NONE);
    assert.deepEqual(brynn.view.you.left, NONE);

    // Taking back a coin that was never placed must not mint one.
    cora.send({ t: 'vote', id: pack, coin: 'gold', d: -1 });
    await cora.settle();
    assert.deepEqual(cora.view.you.left, { gold: 1, silver: 3, copper: 5 });
  });

  await step('coins go on a group, never on a card inside it', async () => {
    gm.send({ t: 'vote', id: gm.card('Slow builds').id, coin: 'gold', d: 1 });
    gm.send({ t: 'vote', id: gm.card('Rotate the on-call').id, coin: 'gold', d: 1 });
    await gm.settle();
    assert.deepEqual(gm.card('Slow builds').my, NONE);
    assert.deepEqual(gm.card('Rotate the on-call').my, { gold: 1, silver: 0, copper: 0 });
  });

  await step('other heroes\' votes stay hidden until the adventure', async () => {
    // Moods are sent to everyone, so all three have a view from after the votes.
    cora.send({ t: 'mood', v: 5 });
    for (const hero of party) await hero.sees('the mood', (v) => v.mood[4] === 1);
    assert.deepEqual(cora.view.cards.map((c) => c.my), [NONE, NONE, NONE, NONE]);
    assert.deepEqual(gm.card('Flaky builds').my, NONE);
    assert.deepEqual(brynn.card('Rotate the on-call').my, NONE);
    for (const hero of party) {
      for (const view of hero.states) {
        for (const c of view.cards) assert.deepEqual([c.coins, c.score], [null, null], `${hero.name} was sent vote totals in the ${view.phase}`);
        // The order of the topics would give the votes away too.
        assert.deepEqual([view.topicOrder, view.topicId], [[], null]);
      }
    }
  });

  await step('only the Game Master can begin the adventure, which reveals the votes', async () => {
    await cannotMoveTo('adventure');
    await moveTo('adventure', gm, brynn, cora);
    for (const hero of party) {
      assert.deepEqual(hero.card('Flaky builds').coins, { gold: 1, silver: 3, copper: 5 });
      assert.equal(hero.card('Flaky builds').score, 16);
      assert.equal(hero.card('Rotate the on-call').score, 5);
      // Richest first, with the pack as one topic.
      assert.deepEqual(hero.view.topicOrder, ['Flaky builds', 'Rotate the on-call', 'Pairing went well'].map((text) => hero.card(text).id));
      assert.equal(hero.view.topicId, hero.card('Flaky builds').id);
    }
  });

  await step('the party strikes a monster and pledges actions with and without an owner', async () => {
    const boss = gm.card('Flaky builds');
    assert.ok(boss.hp && boss.hp === boss.maxHp);
    cora.send({ t: 'attack' });
    await gm.sees('the blow land', (v) => v.cards.some((c) => c.id === boss.id && c.hp! < boss.hp!));

    brynn.send({ t: 'addAction', text: 'Fix the flaky tests', owner: 'Cora', cardId: boss.id });
    // Pledged against a card inside the pack, so it belongs to the pack.
    brynn.send({ t: 'addAction', text: 'Cache the build', owner: '', cardId: gm.card('Slow builds').id });
    const view = await gm.sees('both actions', (v) => v.actions.length === 2);
    assert.deepEqual(view.actions.map(({ text, owner, cardId, done }) => ({ text, owner, cardId, done })), [
      { text: 'Fix the flaky tests', owner: 'Cora', cardId: boss.id, done: false },
      { text: 'Cache the build', owner: '', cardId: boss.id, done: false },
    ]);
    // Each pledge is a heavy blow: a third one finishes it.
    gm.send({ t: 'addAction', text: 'Alert on slow builds', owner: 'Aldric', cardId: boss.id });
    for (const hero of party) await hero.sees('the monster slain', (v) => v.cards.some((c) => c.id === boss.id && c.slain && c.hp === 0));
  });

  await step('only the Game Master can turn to the next topic, and the party faces them all', async () => {
    const [monster, quest, treasure] = gm.view.topicOrder;
    brynn.send({ t: 'topic', d: 1 });
    await brynn.settle(gm);
    assert.equal(gm.view.topicId, monster);

    gm.send({ t: 'topic', d: 1 });
    for (const hero of party) await hero.sees('the quest', (v) => v.topicId === quest);
    cora.send({ t: 'addAction', text: 'Draft an on-call rota', owner: 'Brynn', cardId: quest });
    await gm.sees('the quest accepted', (v) => v.cards.some((c) => c.id === quest && c.accepted));

    gm.send({ t: 'topic', d: 1 });
    for (const hero of party) await hero.sees('the treasure', (v) => v.topicId === treasure);
    brynn.send({ t: 'attack' });
    await gm.sees('the cheer', (v) => v.cards.some((c) => c.id === treasure && c.cheers === 1));
  });

  await step('only the Game Master can open the chronicle, which has the whole retro', async () => {
    await cannotMoveTo('chronicle');
    await moveTo('chronicle', gm, brynn, cora);
    for (const hero of party) {
      assert.deepEqual(hero.view.cards.map((c) => c.text), ['Flaky builds', 'Pairing went well', 'Slow builds', 'Rotate the on-call']);
      assert.equal(hero.card('Flaky builds').title, 'Build trouble');
      assert.equal(hero.card('Slow builds').parentId, hero.card('Flaky builds').id);
      assert.equal(hero.card('Flaky builds').score, 16);
      assert.deepEqual(hero.view.actions.map((a) => [a.text, a.owner]), [
        ['Fix the flaky tests', 'Cora'], ['Cache the build', ''], ['Alert on slow builds', 'Aldric'], ['Draft an on-call rota', 'Brynn'],
      ]);
    }
  });

  await step('no view, at any stage, says who wrote a card', async () => {
    // A new field on a card fails this on purpose: check it doesn't point at the author, then add it here.
    const safe = new Set(['id', 'kind', 'mine', 'parentId', 'title', 'text', 'my', 'coins', 'score', 'hp', 'maxHp', 'slain', 'accepted', 'cheers']);
    const names = party.map((h) => h.name);
    for (const hero of party) {
      assert.deepEqual(new Set(hero.states.map((v) => v.phase)), new Set(['gather', 'muster', 'vote', 'adventure', 'chronicle']));
      for (const view of hero.states) {
        for (const card of view.cards) {
          assert.deepEqual(Object.keys(card).filter((k) => !safe.has(k)), [], `an unexpected field on a card in the ${view.phase}`);
          const json = JSON.stringify(card);
          for (const name of names) assert.ok(!json.includes(name), `a card names ${name} in the ${view.phase}: ${json}`);
          if (card.id in authors) assert.equal(card.mine, authors[card.id] === hero.name, `"mine" is wrong for ${hero.name}`);
        }
        // Nor does anything else in the view tie a card to a hero: cards are only referred to by groups, topics and actions.
        const { cards: _c, topicOrder: _o, topicId: _t, pastTopics, actions, ...rest } = view;
        assert.ok(pastTopics.every((id) => view.topicOrder.includes(id)), 'the past topics are topics, and say nothing more');
        for (const id of Object.keys(authors)) assert.ok(!JSON.stringify(rest).includes(id), `card ${id} is mentioned elsewhere in the ${view.phase} view`);
        for (const a of actions) assert.deepEqual(Object.keys(a).sort(), ['cardId', 'done', 'id', 'owner', 'removable', 'text']);
      }
      // The flourish when a card is added goes to everyone, so it may only say which kind it was.
      const added = hero.fx.filter((f) => f.k === 'card');
      assert.ok(added.length > 0);
      for (const f of added) assert.deepEqual(Object.keys(f).sort(), ['k', 'kind']);
    }
  });
});
