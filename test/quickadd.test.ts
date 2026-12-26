import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { ClientMsg, Phase, RoomView } from '../shared/types.ts';
import type { Zone } from '../client/src/world.ts';
import { focused, page, saved, type El } from './page.ts';
const { boardOpen, closePanel, followZone, giveBackCard, openPanel, tellUnfinished } = await import('../client/src/ui.ts');
const { G } = await import('../client/src/state.ts');

let realms = 0, code = '', sent: ClientMsg[] = [], online = true;
function view(phase: Phase = 'gather') {
  G.room = { code, phase, cards: [], actions: [], players: [{ id: 1, name: 'Ada' }], you: { id: 1, name: 'Ada' }, topicOrder: [], topicId: null } as unknown as RoomView;
}
const quick = () => openPanel('quick');
const box = () => page.panel.querySelector('textarea')!;
const type = (text: string) => { box().value = text; box().fire('input'); };
const enter = () => box().fire('keydown', { key: 'Enter' });
const kinds = () => page.panel.querySelectorAll('input') as (El & { checked: boolean })[];
const picked = () => kinds().findIndex((k) => k.checked);
const pick = (n: number) => { kinds().forEach((k, i) => { k.checked = i === n; }); kinds()[n].fire('change'); };
const toasts = () => page.toasts.children.map((t) => t.textContent);
const zone = (id: string) => ({ id }) as Zone;

beforeEach(() => {
  code = `QUICK${++realms}`; sent = []; online = true;
  G.tabbing = false;
  view(); closePanel(); quick(); pick(0); closePanel();
  page.toasts.replaceChildren();
  G.send = (msg) => { if (online) sent.push(msg); return online; };
});

test('a card of any kind is added from anywhere, with the same message as at its place', () => {
  quick();
  for (const n of [0, 1, 2]) { pick(n); type(`card ${n}`); enter(); assert.equal(box().value, ''); }
  assert.deepEqual(sent, ['treasure', 'monster', 'quest'].map((kind, i) => ({ t: 'addCard', kind, text: `card ${i}` })));
  type('  '); enter();
  assert.equal(sent.length, 3);
});

test('a half-written card is kept with its kind, apart from the one at that place', () => {
  openPanel('monster'); type('at the lair');
  quick(); pick(1); type('from afar'); closePanel();
  openPanel('monster');
  assert.equal(box().value, 'at the lair');
  openPanel('treasure'); quick();
  assert.deepEqual([box().value, picked()], ['from afar', 1]);
  pick(2); closePanel(); quick();
  assert.deepEqual([box().value, picked()], ['from afar', 2], 'the words move to the new kind');
  online = false; enter();
  assert.equal(box().value, 'from afar');
  online = true; enter(); closePanel(); quick();
  assert.equal(box().value, '');
  assert.match(saved.get('rq.drafts') ?? '', /at the lair/);
});

test('it starts with the kind of the board it was opened over', () => {
  openPanel('quest'); quick();
  assert.equal(picked(), 2);
});

test('a hero still walking does not take the box away while it is being written in; later the board opens as ever', () => {
  quick();
  assert.equal(focused(), box());
  // the stand-in for the page can't tell what is inside what
  Object.assign(page.panel, { contains: (el: El | null) => el === box() });
  followZone(zone('treasure')); followZone(null);
  assert.equal(boardOpen(), null);
  assert.equal(page.panel.hidden, false);
  type('half'); box().blur();
  followZone(zone('treasure'));
  assert.equal(boardOpen(), 'treasure');
});

test('a card turned down goes back to the box it was written in', () => {
  quick(); pick(1); type('Slow builds'); enter(); pick(0);
  assert.match(giveBackCard({ kind: 'monster', text: 'Slow builds' }), /back in the Add card box/);
  assert.deepEqual([box().value, picked()], ['Slow builds', 1]);
  assert.match(giveBackCard({ kind: 'monster', text: 'Slow builds' }), /at the Monster Lair/, 'one that was not sent from there goes to its place');
});

test('when the gather ends the player hears about a card left in the box, and it is closed', () => {
  quick(); type('Good coffee'); closePanel();
  view('muster');
  tellUnfinished('gather', G.room!);
  assert.match(toasts().join(), /writing in the Add card box was not added/);
});
