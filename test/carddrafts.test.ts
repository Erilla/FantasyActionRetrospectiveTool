import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { CardView, ClientMsg, Phase, RoomView } from '../shared/types.ts';
import { focused, page, saved, type El } from './page.ts';
const { closePanel, giveBackCard, openPanel, renderTopic, tellUnfinished } = await import('../client/src/ui.ts');
const { G } = await import('../client/src/state.ts');

const none = { gold: 0, silver: 0, copper: 0 };
const card = (id: string, more: Partial<CardView> = {}): CardView => ({ id, kind: 'treasure', text: `card ${id}`, mine: true, parentId: null, my: none, coins: null, score: null, cheers: 0, ...more });
let realms = 0;
let code = '', sent: ClientMsg[] = [], online = true, phase: Phase = 'gather';
let cards: CardView[] = [];
/** A view of the realm arrives, at the stage and with the cards set here. */
function view() {
  G.room = { code, phase, cards, actions: [], players: [{ id: 1, name: 'Ada' }], you: { id: 1, name: 'Ada', left: none }, gm: 'Ada', topicOrder: [], topicId: null, stats: {}, mood: [0, 0, 0, 0, 0], felled: [], lamps: [] } as unknown as RoomView;
  renderTopic(G.room);
}
type Kind = CardView['kind'];
const walkIn = (kind: Kind) => openPanel(kind, false);
/** The box for a new card, which stands in the form under the list. */
const box = () => page.panel.querySelector('form')!.querySelector('textarea')!;
/** The boxes open on cards already in the list. */
const edits = () => { const list = page.panel.children[1]; return [...list.querySelectorAll('textarea'), ...list.querySelectorAll('input')].filter((b) => b.className === 'edit'); };
const editing = () => edits().map((b) => b.value);
const type = (el: El, text: string) => { el.value = text; el.fire('input'); };
const press = (label: string, n = 0) => page.panel.querySelectorAll('button').filter((b) => b.textContent === label)[n].fire('click', { target: { closest: () => true } });
const toasts = () => page.toasts.children.map((t) => t.textContent);
const stored = () => [...saved].filter(([k]) => k.startsWith('rq.')).map(([, v]) => v).join();

beforeEach(() => {
  code = `REALM${++realms}`;
  sent = []; online = true; phase = 'gather';
  cards = [card('a'), card('b'), card('m', { kind: 'monster' }), card('x', { mine: false })];
  closePanel();
  view();
  page.toasts.replaceChildren();
  G.send = (msg) => { if (online) sent.push(msg); return online; };
});

test('a half-written card waits at its own place, and is not sent', () => {
  walkIn('treasure'); type(box(), 'Good coffee');
  closePanel(); walkIn('monster');
  assert.equal(box().value, '');
  type(box(), 'Slow builds');
  openPanel('log'); openPanel('well'); walkIn('treasure');
  assert.equal(box().value, 'Good coffee');
  walkIn('monster');
  assert.equal(box().value, 'Slow builds');
  assert.deepEqual(sent, []);
});

test('a card that was added, or emptied, is forgotten; one that could not be sent is not', () => {
  walkIn('treasure'); type(box(), 'Good coffee');
  online = false; box().fire('keydown', { key: 'Enter' });
  closePanel(); walkIn('treasure');
  assert.equal(box().value, 'Good coffee');
  online = true; box().fire('keydown', { key: 'Enter' });
  assert.deepEqual(sent, [{ t: 'addCard', kind: 'treasure', text: 'Good coffee' }]);
  closePanel(); walkIn('treasure');
  assert.equal(box().value, '');
  type(box(), 'x'); type(box(), ' \n');
  assert.equal(stored(), '');
});

test('a half-written card never shows in another realm', () => {
  walkIn('treasure'); type(box(), 'Good coffee'); closePanel();
  code = `REALM${++realms}`; view(); walkIn('treasure');
  assert.equal(box().value, '');
});

test('coming back to a place with something half written does not take the keyboard', () => {
  walkIn('treasure'); type(box(), 'Good coffee'); press('Edit'); type(edits()[0], 'reworded');
  closePanel(); walkIn('treasure');
  assert.equal(focused(), null);
});

test('cards and rewordings outlast a refresh, beside quests stored before they were kept', async () => {
  saved.set('rq.drafts', JSON.stringify({ realm: code, drafts: [['a', { text: 'Fix it', owner: 'Bob' }]] }));
  const reload = async (n: number) => {
    const { drafts } = await import(`../client/src/drafts.ts?cards${n}`) as typeof import('../client/src/drafts.ts');
    drafts.tidy(G.room!);
    return drafts;
  };
  const one = await reload(1);
  assert.deepEqual(one.get('a'), { text: 'Fix it', owner: 'Bob' });
  one.set('card treasure', { text: 'Good coffee', owner: '' });
  one.set('text b', { text: 'reworded', owner: '' });
  one.set('text gone', { text: 'burned', owner: '' });
  const two = await reload(2);
  assert.deepEqual(['a', 'card treasure', 'text b', 'text gone'].map((k) => two.get(k)?.text), ['Fix it', 'Good coffee', 'reworded', undefined]);
});

test('unsaved rewording is open again when the board is, each card with its own', () => {
  walkIn('treasure'); press('Edit'); type(edits()[0], 'first');
  press('Edit'); type(edits()[1], 'second');
  assert.deepEqual(editing(), ['first', 'second']);
  closePanel(); walkIn('monster');
  assert.deepEqual(editing(), []);
  walkIn('treasure');
  assert.deepEqual(editing(), ['first', 'second']);
  press('Save');
  assert.deepEqual(sent, [{ t: 'editCard', id: 'a', text: 'first' }]);
  closePanel(); walkIn('treasure');
  assert.deepEqual(editing(), ['second']);
});

test('Cancel, and Escape in the box, throw a rewording away; an untouched box is not kept', () => {
  for (const away of [() => press('Cancel'), () => edits()[0].fire('keydown', { key: 'Escape' })]) {
    walkIn('treasure'); press('Edit'); type(edits()[0], 'reworded'); away();
    assert.deepEqual(editing(), []);
    closePanel(); walkIn('treasure');
    assert.deepEqual(editing(), []);
  }
  press('Edit'); closePanel(); walkIn('treasure');
  assert.deepEqual(editing(), []);
  press('Edit'); press('Edit');
  assert.equal(edits().length, 1, 'opening another box closes one left as it was');
  assert.equal(stored(), '');
});

test('a rewording waits out a stage where cards cannot be changed, and goes with a burned card', () => {
  walkIn('treasure'); press('Edit'); type(edits()[0], 'reworded');
  phase = 'vote'; view(); walkIn('treasure');
  assert.deepEqual(editing(), []);
  phase = 'muster'; view(); walkIn('treasure');
  assert.deepEqual(editing(), ['reworded']);
  cards = cards.slice(1); view(); walkIn('treasure');
  assert.deepEqual(editing(), []);
  assert.equal(stored(), '');
});

test('a group\'s half-written name comes back, even an empty one, until the group is gone', () => {
  phase = 'muster';
  cards[0] = card('a', { title: 'Coffee' }); cards[1] = card('b', { parentId: 'a' }); view();
  walkIn('treasure'); press('Name'); type(edits()[0], '');
  closePanel(); walkIn('treasure');
  assert.deepEqual(editing(), ['']);
  type(edits()[0], 'Tea'); closePanel(); walkIn('treasure');
  assert.deepEqual(editing(), ['Tea']);
  cards[1] = card('b'); view(); walkIn('treasure');
  cards[1] = card('b', { parentId: 'a' }); view(); walkIn('treasure');
  assert.deepEqual(editing(), []);
});

test('when the gather ends a half-written card is reported, not added, and is back if the gather is', () => {
  walkIn('treasure'); type(box(), 'Good coffee');
  tellUnfinished('gather', G.room!);
  assert.deepEqual(toasts(), []);
  phase = 'muster'; view(); closePanel(); walkIn('treasure');
  tellUnfinished('gather', G.room!);
  assert.equal(toasts().length, 1);
  assert.match(toasts()[0], /Treasure Trove was not added/);
  // Later stages have nothing new to say, but someone who was away when it ended does not know yet.
  tellUnfinished('muster', G.room!);
  assert.equal(toasts().length, 1);
  page.toasts.replaceChildren();
  tellUnfinished(null, G.room!);
  assert.equal(toasts().length, 1);
  phase = 'gather'; view(); closePanel(); walkIn('treasure');
  assert.equal(box().value, 'Good coffee');
  assert.deepEqual(sent, []);
});

test('a card the realm turned down is back at its place once the gather is', () => {
  walkIn('monster');
  phase = 'muster'; view();
  assert.match(giveBackCard({ kind: 'treasure', text: 'Good\ncoffee' }), /not added.*returns to the gather/);
  walkIn('treasure');
  phase = 'gather'; view(); closePanel(); walkIn('treasure');
  assert.equal(box().value, 'Good\ncoffee');
  walkIn('monster');
  assert.equal(box().value, '');
});

test('a card turned down while its board is open goes straight back in the box', () => {
  walkIn('treasure');
  assert.match(giveBackCard({ kind: 'treasure', text: 'Good coffee' }), /not added.*back in its box/);
  assert.equal(box().value, 'Good coffee');
  assert.equal(focused(), null);
  box().fire('keydown', { key: 'Enter' });
  assert.equal(sent.length, 1);
  closePanel(); walkIn('treasure');
  assert.equal(box().value, '');
});

test('a card turned down never replaces something newer, and is quoted instead', () => {
  walkIn('treasure'); type(box(), 'Newer');
  assert.match(giveBackCard({ kind: 'treasure', text: ' Good  coffee ' }), /not added: Good coffee$/);
  assert.equal(box().value, 'Newer');
  closePanel(); walkIn('treasure');
  assert.equal(box().value, 'Newer');
});

test('new words turned down are quoted, and open again if cards can be reworded again', () => {
  phase = 'vote'; view(); walkIn('treasure');
  assert.match(giveBackCard({ kind: 'treasure', id: 'a', text: 'reworded' }), /not saved: reworded/);
  assert.deepEqual(editing(), []);
  assert.match(giveBackCard({ kind: 'treasure', id: 'a', text: 'older' }), /not saved: older$/);
  assert.match(giveBackCard({ kind: 'treasure', id: 'gone', text: 'x' }), /not saved: x$/);
  phase = 'muster'; view(); walkIn('treasure');
  assert.deepEqual(editing(), ['reworded']);
});

test('nothing half written, nothing said', () => {
  phase = 'muster'; view();
  tellUnfinished('gather', G.room!); tellUnfinished(null, G.room!);
  assert.deepEqual(toasts(), []);
});

test('copying says that it failed where the browser has no clipboard', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  openPanel('chronicle'); press('Copy as Markdown');
  await new Promise((r) => setTimeout(r));
  assert.deepEqual(toasts(), ['Could not copy; select the text instead']);
});
