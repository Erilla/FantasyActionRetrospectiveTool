import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { RoomView } from '../shared/types.ts';
import { El, page } from './page.ts';

const { G } = await import('../client/src/state.ts');
const { renderGm } = await import('../client/src/ui.ts');

const cards = ['a', 'b'].map((id) => ({ id, kind: 'monster', text: id }));
const show = (more: object = {}) => renderGm(G.room = {
  code: 'GMTEST', phase: 'adventure', gm: 'Ada', gmOnline: true, you: { name: 'Ada' }, players: [{ name: 'Ada' }],
  cards, topicOrder: ['a', 'b'], topicId: 'a', timer: null, ...more,
} as unknown as RoomView);
const sent: unknown[] = [];
G.send = (m) => { sent.push(m); return true; };
const button = (text: string, from: El = page.gm) => from.querySelectorAll('button').find((b) => b.textContent === text);
const fold = () => page.gm.children.find((k) => k.className.startsWith('gm-more'));

beforeEach(() => { show({ phase: 'vote', topicOrder: [], topicId: null }); show(); sent.length = 0; });

test('in the Adventure the stages and the timer are kept together, apart from the topics', () => {
  for (const text of ['< Tribute', 'Chronicle >', '2 min', '10 min']) assert.ok(button(text, fold()), text);
  for (const text of ['< Back', 'Slay', 'Next >', 'Stage']) assert.ok(button(text) && !button(text, fold()), text);
  button('Chronicle >')!.fire('click');
  assert.deepEqual(sent, [{ t: 'phase', phase: 'chronicle' }]);
});

test('they stay unfolded as the realm changes, and are folded again after the Adventure', () => {
  assert.doesNotMatch(fold()!.className, /open/);
  button('Stage')!.fire('click');
  assert.match(fold()!.className, /open/);
  show({ topicId: 'b' });
  assert.match(fold()!.className, /open/, 'someone did something meanwhile');
  button('Close')!.fire('click');
  assert.doesNotMatch(fold()!.className, /open/);
  button('Stage')!.fire('click');
  show({ phase: 'chronicle' });
  show();
  assert.doesNotMatch(fold()!.className, /open/);
});

test('the way to the stages is green once the last topic is up', () => {
  assert.doesNotMatch(button('Stage')!.className, /primary/);
  show({ topicId: 'b' });
  assert.match(button('Stage')!.className, /primary/);
});

test('in the other stages nothing is folded away', () => {
  show({ phase: 'vote', topicOrder: [], topicId: null });
  assert.equal(fold(), undefined);
  assert.ok(button('Adventure >') && button('5 min') && !button('Stage'));
});
