import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CardView } from '../shared/types.ts';
import { championOf } from '../client/src/champion.ts';
import { MONSTER_KINDS, monsterKind } from '../client/src/sprites.ts';

const card = (id: string, score: number | null, more: Partial<CardView> = {}) => ({ id, kind: 'monster' as const, parentId: null, score, ...more });

test('the champion is the monster topic with the most points', () => {
  assert.equal(championOf([card('a', 3), card('b', 9), card('c', 5)]), 'b');
  // treasures and quests may have more, and a card in a pack stands behind its lead
  assert.equal(championOf([card('t', 40, { kind: 'treasure' }), card('q', 30, { kind: 'quest' }), card('a', 3), card('m', 20, { parentId: 'a' })]), 'a');
  assert.equal(championOf([card('a', 3), card('b', 9, { slain: true } as Partial<CardView>)]), 'b', 'slaying it changes nothing');
});

test('there is one champion at most: the first of a tie, and none without a vote for a monster', () => {
  assert.equal(championOf([card('a', 2), card('b', 7), card('c', 7)]), 'b');
  assert.equal(championOf([card('a', 0), card('b', 0), card('t', 5, { kind: 'treasure' })]), null);
  assert.equal(championOf([card('a', null), card('b', null)]), null, 'the points are not out yet');
  assert.equal(championOf([]), null);
});

test('every kind of monster turns up, about as often as the others, and a card is always the same one', () => {
  const seen = Array.from({ length: MONSTER_KINDS }, () => 0);
  // ids as the server makes them
  let seed = 7;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) seen[monsterKind(next().toString(36).slice(2, 10))]++;
  for (const n of seen) assert.ok(n > 400 && n < 600, String(seen));
  assert.equal(monsterKind('k3j9x2ab'), monsterKind('k3j9x2ab'));
});
