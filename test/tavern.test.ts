import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Spot } from '../shared/map.ts';
import { SPOTS } from '../shared/map.ts';
import type { RoomView } from '../shared/types.ts';
import { page } from './page.ts';

const { G } = await import('../client/src/state.ts');
const { setPrompt } = await import('../client/src/ui.ts');
const { PAUSE, atBar } = await import('../client/src/tavern.ts');

const LONG = PAUSE * 10;

test('E at the bar orders a beer with empty hands, and sips with one in hand', () => {
  assert.equal(atBar(0, false, LONG), 'order');
  for (const sips of [5, 1]) for (const held of [false, true]) for (const since of [0, LONG]) assert.equal(atBar(sips, held, since), 'sip');
});

test('neither quick presses nor a held key run from the last sip into a new order', () => {
  assert.equal(atBar(0, false, PAUSE - 1), 'wait');
  assert.equal(atBar(0, false, PAUSE), 'order');
  // A held key may start to repeat only after a long while.
  assert.equal(atBar(0, true, LONG), 'wait');
});

test('the prompt at the bar follows the beer in hand, without a step', () => {
  const bar = SPOTS.find((s): s is Spot => s.id === 'bar')!;
  const says = (beer: number, spot: Spot | null, phase = 'muster') => {
    G.room = { phase, you: { id: 1 }, players: [{ id: 1, name: 'Ada', cls: 'mage', beer }], lamps: [], felled: {}, duel: null } as unknown as RoomView;
    setPrompt(null, spot);
    return page.prompt.textContent;
  };
  assert.equal(says(0, bar), 'E — order a beer');
  assert.equal(says(5, bar), 'E or SPACE — sip your beer (5 left)');
  assert.equal(says(1, bar), 'E or SPACE — sip your beer (1 left)');
  assert.equal(says(0, bar), 'E — order a beer');
  assert.equal(says(5, null), 'SPACE — sip your beer (5 left)');
  assert.match(says(0, bar, 'gather'), /^The bar/);
});
