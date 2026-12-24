import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { CardView, ClientMsg, RoomView } from '../shared/types.ts';

/** Just enough of a page to draw the topic card on and type into. */
class El {
  kids: (El | string)[] = [];
  parent: El | null = null;
  value = '';
  hidden = false;
  className = '';
  style = {};
  selectionStart = null;
  heard: Record<string, ((e: object) => void)[]> = {};
  constructor(readonly tag: string) {}
  get children() { return this.kids.filter((k): k is El => typeof k !== 'string'); }
  get options() { return this.querySelectorAll('option'); }
  get textContent(): string { return this.kids.map((k) => typeof k === 'string' ? k : k.textContent).join(''); }
  set textContent(s: string) { this.kids = [s]; }
  append(...kids: (El | string)[]) { for (const k of kids) { if (typeof k !== 'string') k.parent = this; this.kids.push(k); } }
  replaceChildren(...kids: (El | string)[]) { this.kids = []; this.append(...kids); }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); }
  setAttribute(name: string, value: string) { if (name === 'value') this.value = value; }
  addEventListener(name: string, fn: (e: object) => void) { (this.heard[name] ??= []).push(fn); }
  querySelectorAll(tag: string): El[] { return this.children.flatMap((k) => [...(k.tag === tag ? [k] : []), ...k.querySelectorAll(tag)]); }
  querySelector(tag: string) { return this.querySelectorAll(tag)[0] ?? null; }
  focus() {}
  setSelectionRange() {}
  /** Events bubble, as they do in a browser. */
  fire(name: string) { for (let el: El | null = this; el; el = el.parent) for (const fn of el.heard[name] ?? []) fn({ preventDefault() {} }); }
}
const page: Record<string, El> = { topic: new El('div'), toasts: new El('div') };
const saved = new Map<string, string>();
Object.assign(globalThis, { document: { createElement: (tag: string) => new El(tag), getElementById: (id: string) => page[id] } });
for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, name, { configurable: true, value: {
  getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); }, removeItem: (k: string) => { saved.delete(k); },
} });
const { giveBack, renderTopic } = await import('../client/src/ui.ts');
const { G } = await import('../client/src/state.ts');

const coins = { gold: 0, silver: 0, copper: 0 };
const card = (id: string, more: Partial<CardView> = {}): CardView => ({ id, kind: 'monster', text: `card ${id}`, mine: false, parentId: null, my: coins, coins, score: 0, cheers: 0, ...more });
let realms = 0;
let code = '', sent: ClientMsg[] = [], online = true;
let cards: CardView[] = [];
/** Draws the adventure at a topic, or another stage when there is none. */
function show(topicId: string | null, more: Partial<RoomView> = {}) {
  const topicOrder = topicId ? cards.filter((c) => !c.parentId).map((c) => c.id) : [];
  G.room = { code, phase: topicId ? 'adventure' : 'vote', cards, actions: [], players: [{ name: 'Ada' }], topicOrder, topicId, ...more } as unknown as RoomView;
  renderTopic(G.room);
}
const form = () => page.topic.querySelector('form')!;
const boxes = () => { const [text, owner] = form().querySelectorAll('input'); return { text, owner }; };
const openForm = () => page.topic.children.find((k) => k.tag === 'button')!.fire('click');
function type(text: string | null, owner?: string) {
  const b = boxes();
  if (text !== null) { b.text.value = text; b.text.fire('input'); }
  if (owner !== undefined) { b.owner.value = owner; b.owner.fire('input'); }
}
/** What stands in the open form, or null while it is shut. */
const written = () => form().hidden ? null : [boxes().text.value, boxes().owner.value];
const toasts = () => page.toasts.children.map((t) => t.textContent);
const KEPT = 'Your unfinished quest is kept with the topic you left.';

beforeEach(() => {
  code = `REALM${++realms}`;
  sent = []; online = true;
  cards = [card('a'), card('b'), card('q', { kind: 'quest', text: 'Try pairing' })];
  show(null);
  page.toasts.replaceChildren();
  G.send = (msg) => { if (online) sent.push(msg); return online; };
});

test('a half-written quest waits with its own topic, and never moves to another', () => {
  show('a'); openForm(); type('Fix the build', 'Bob');
  show('b');
  assert.equal(written(), null);
  assert.equal(boxes().text.value, '');
  assert.deepEqual(toasts(), [KEPT]);
  openForm(); type('Buy a server');
  for (const at of ['a', 'b', 'a', 'b', 'a']) show(at);
  assert.deepEqual(written(), ['Fix the build', 'Bob']);
  assert.deepEqual(toasts(), [KEPT], 'said again, it does not pile up');
  form().fire('submit');
  assert.deepEqual(sent, [{ t: 'addAction', text: 'Fix the build', owner: 'Bob', cardId: 'a', accept: false }]);
  show('b');
  assert.deepEqual(written(), ['Buy a server', '']);
});

test('a form nobody typed in is not kept, nor is the title a proposal starts with', () => {
  show('a'); openForm(); show('b');
  openForm(); type('x'); type(''); type(null, ' '); show('q');
  openForm();
  assert.deepEqual(written(), ['Try pairing', '']);
  type('Try pairing!'); type('Try pairing'); show('a');
  assert.equal(written(), null);
  assert.deepEqual(toasts(), []);
  show('q');
  assert.equal(written(), null);
  // An owner alone is worth keeping. Someone else accepts the proposal meanwhile.
  openForm(); type(null, 'Bob'); show('a');
  assert.deepEqual(toasts(), [KEPT]);
  cards[2] = { ...cards[2], accepted: true };
  show('q');
  assert.deepEqual(written(), ['Try pairing', 'Bob']);
  assert.equal(form().querySelector('button')!.textContent, 'Pledge');
});

test('once sent a quest is forgotten; one that could not be sent stays in its box', () => {
  show('a'); openForm(); type('Fix the build', 'Bob');
  online = false;
  form().fire('submit');
  assert.deepEqual(written(), ['Fix the build', 'Bob']);
  show('b'); show('a');
  assert.deepEqual(written(), ['Fix the build', 'Bob'], 'still there after reconnecting at another topic');
  online = true;
  form().fire('submit');
  assert.equal(sent.length, 1);
  page.toasts.replaceChildren();
  show('b'); show('a');
  assert.equal(written(), null);
  assert.equal(boxes().text.value, '');
  assert.deepEqual(toasts(), []);
});

test('a draft outlasts its group changing and a step back to an earlier stage', () => {
  show('a'); openForm(); type('Fix the build');
  cards = [card('a', { title: 'Slow builds' }), card('b', { parentId: 'a' }), cards[2]];
  show('a');
  assert.deepEqual(written(), ['Fix the build', '']);
  assert.deepEqual(toasts(), [], 'the topic is the same one');
  show(null);
  assert.deepEqual(toasts(), [KEPT]);
  show('q'); show('a');
  assert.deepEqual(written(), ['Fix the build', '']);
});

test('the draft of a topic that was burned or grouped under another is dropped', () => {
  show('a'); openForm(); type('For a');
  show('b'); openForm(); type('For b');
  show(null);
  const [a, b, q] = cards;
  cards = [q];
  show(null);
  cards = [a, q, { ...b, parentId: 'a' }];
  show('a');
  assert.equal(written(), null, 'burned');
  cards = [a, b, q];
  show('b');
  assert.equal(written(), null, 'no longer a topic of its own when the adventure began again');
});

test('a draft grouped away and split off again before the adventure is still there', () => {
  show('b'); openForm(); type('For b');
  const before = cards;
  cards = [cards[0], card('b', { parentId: 'a' }), cards[2]];
  show(null);
  cards = before;
  show('b');
  assert.deepEqual(written(), ['For b', '']);
});

test('drafts are kept for one realm only', () => {
  show('a'); openForm(); type('Fix the build');
  code += 'X';
  show('b'); show('a');
  assert.equal(written(), null);
});

test('drafts survive a refresh, and damaged ones are ignored', async () => {
  show('a'); openForm(); type('Fix the build', 'Bob');
  const room = { code, phase: 'adventure', cards, topicOrder: ['a', 'b', 'q'] } as unknown as RoomView;
  /** The drafts as a freshly loaded page finds them. */
  const reload = async (n: number) => {
    const { drafts } = await import(`../client/src/drafts.ts?${n}`) as typeof import('../client/src/drafts.ts');
    drafts.tidy(room);
    return drafts.get('a');
  };
  assert.deepEqual(await reload(1), { text: 'Fix the build', owner: 'Bob' });
  for (const [i, bad] of ['', '{', '5', '[]', `{"realm":"${code}"}`, `{"realm":"${code}","drafts":[["a",null]]}`, `{"realm":"${code}","drafts":[["a",{"text":5}]]}`].entries()) {
    saved.set('rq.drafts', bad);
    assert.equal(await reload(i + 2), undefined, bad);
  }
});

const label = () => form().querySelector('button')!.textContent;
const accept = () => { cards[2] = { ...cards[2], accepted: true }; };

test('a quest is sent as what its button says, also from a draft opened after the proposal was accepted', () => {
  show('q'); openForm(); type(null, 'Bob');
  // Someone else accepts it while this form stands open: it still says Accept, and the server turns it down.
  accept(); show('q');
  assert.equal(label(), 'Accept');
  // Coming back to it, the same draft is one more quest.
  show('a'); show('q');
  assert.equal(label(), 'Pledge');
  form().fire('submit');
  assert.deepEqual(sent, [{ t: 'addAction', text: 'Try pairing', owner: 'Bob', cardId: 'q', accept: false }]);

  cards[2] = card('q', { kind: 'quest', text: 'Try pairing' });
  show('a'); show('q'); openForm(); form().fire('submit');
  assert.deepEqual(sent[1], { t: 'addAction', text: 'Try pairing', owner: '', cardId: 'q', accept: true });
});

test('what a hero typed for a proposal someone else accepted first comes back, and is kept like any draft', () => {
  const mine = { text: 'Pair on Mondays', owner: 'Bob', cardId: 'q' };
  // The refusal can arrive before the view that shows the proposal accepted.
  show('q'); openForm(); type(mine.text, mine.owner); form().fire('submit');
  assert.equal(written(), null);
  assert.match(giveBack(mine), /back in the box/);
  accept(); show('q');
  assert.deepEqual([written(), label()], [['Pair on Mondays', 'Bob'], 'Pledge']);
  show('a'); show('q');
  assert.deepEqual([written(), label()], [['Pair on Mondays', 'Bob'], 'Pledge']);
  form().fire('submit');
  assert.deepEqual(sent.map((m) => m.t === 'addAction' && m.accept), [true, false]);
  // The proposal's own words are nothing to give back.
  assert.equal(giveBack({ text: 'Try pairing', owner: '', cardId: 'q' }), '');
  show('q');
  assert.equal(written(), null);
});

test('a refused quest waits with its topic if the party has moved on, and never replaces another draft', () => {
  const mine = { text: 'Pair on Mondays', owner: 'Bob', cardId: 'q' };
  accept(); show('a'); openForm(); type('Fix the build');
  assert.match(giveBack(mine), /kept with its topic/);
  assert.deepEqual(written(), ['Fix the build', ''], 'the topic in front is left alone');
  show('q');
  assert.deepEqual(written(), ['Pair on Mondays', 'Bob']);
  type('Something else');
  for (const at of ['q', 'a']) {
    show(at);
    assert.match(giveBack(mine), /not added: Pair on Mondays — Bob/, 'only quoted');
  }
  show('q');
  assert.deepEqual(written(), ['Something else', 'Bob']);
  // A card that has been burned since has no topic to keep it with.
  cards = [cards[0], cards[1]]; show('a');
  assert.match(giveBack(mine), /not added: Pair on Mondays/);
});
