import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { Phase, RoomView } from '../shared/types.ts';
import { El, page, saved } from './page.ts';

const { hintsAgain, hintsIn, learnt, startHints } = await import('../client/src/hints.ts');
const { G } = await import('../client/src/state.ts');

test('each stage has only the hints that still apply', () => {
  const at = (p: Phase) => hintsIn(p).join(' ');
  assert.deepEqual((['gather', 'muster', 'vote', 'adventure', 'chronicle'] as const).map(at), ['move board card', 'move board', 'move board', 'move', 'move']);
});

test('doing a later thing first leaves nothing to say about the ones before it', () => {
  const none = { walked: false, board: null, added: false };
  assert.deepEqual([...learnt(new Set(), none)], []);
  assert.deepEqual([...learnt(new Set(), { ...none, walked: true })], ['move']);
  assert.deepEqual([...learnt(new Set(), { ...none, board: 'quest' })], ['move', 'board']);
  assert.deepEqual([...learnt(new Set(), { ...none, added: true })], ['move', 'board', 'card']);
});

let walking = false;
/** Joins a realm in this browser, and says what is shown a moment later. */
function play(phase: Phase, touch = false) {
  mock.timers.reset(); mock.timers.enable({ apis: ['setInterval'] });
  Object.assign(globalThis, { matchMedia: () => ({ matches: touch }) });
  walking = false;
  const box = page.hint = new El('div');
  box.hidden = true;
  G.room = { phase, cards: [] } as unknown as RoomView;
  startHints(box as unknown as HTMLElement, () => walking);
  const now = () => { mock.timers.tick(1000); return box.hidden ? '' : box.querySelector('b')!.textContent; };
  return { box, now, skip: () => box.querySelector('button')!.fire('click') };
}

test('the hints come one at a time, and are not shown again once they are done', () => {
  saved.clear();
  const p = play('gather');
  assert.equal(p.now(), 'Hint 1 of 3: Move');
  walking = true;
  assert.equal(p.now(), 'Hint 2 of 3: Open a board');
  G.room!.cards = [{ mine: false }] as RoomView['cards'];
  assert.equal(p.now(), 'Hint 2 of 3: Open a board', "someone else's card is not theirs");
  G.room!.cards = [{ mine: true }] as RoomView['cards'];
  assert.equal(p.now(), '');
  assert.equal(play('gather').now(), '');
});

test('one skip is enough for good', () => {
  saved.clear();
  const p = play('gather');
  p.now(); p.skip();
  assert.equal(p.now(), '');
  assert.equal(play('gather').now(), '');
});

test('someone who came late is told the rest at their next gather', () => {
  saved.clear();
  const late = play('adventure');
  assert.equal(late.now(), 'Hint: Move');
  walking = true;
  assert.equal(late.now(), '');
  assert.equal(play('gather').now(), 'Hint 2 of 3: Open a board');
});

test('a touch screen is told to tap, and nothing about keys', () => {
  saved.clear();
  const p = play('gather', true);
  p.now();
  assert.match(p.box.textContent, /Tap where/);
  assert.doesNotMatch(p.box.textContent, /WASD|click/i);
});

test('asked for again, they start from the first one, after they were skipped or all done', () => {
  saved.clear();
  const p = play('gather');
  p.now(); p.skip(); p.now();
  assert.equal(hintsAgain(), true);
  assert.equal(p.box.hidden, false, 'at once');
  assert.equal(p.now(), 'Hint 1 of 3: Move');
  assert.equal(saved.has('rq.hints'), false);
  walking = true;
  assert.equal(p.now(), 'Hint 2 of 3: Open a board');
  G.room!.cards = [{ mine: true }] as RoomView['cards'];
  assert.equal(p.now(), '');
  walking = false;
  assert.equal(hintsAgain(), true);
  assert.equal(p.now(), 'Hint 1 of 3: Move', 'the card that is there already does not count');
  G.room!.cards = [{ mine: true }, { mine: true }] as RoomView['cards'];
  assert.equal(p.now(), '', 'a new one does');
});

test('asked for again in a later stage, only what applies there comes back', () => {
  saved.clear(); saved.set('rq.hints', 'move board card');
  const p = play('adventure');
  assert.equal(p.now(), '');
  assert.equal(hintsAgain(), true);
  assert.equal(p.now(), 'Hint: Move');
  G.room = null;
  assert.equal(hintsAgain(), false);
});
