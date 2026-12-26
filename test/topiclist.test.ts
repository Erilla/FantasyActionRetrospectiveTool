import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { CardView, ClientMsg, RoomView } from '../shared/types.ts';
import { focused, page, saved as storage, type El } from './page.ts';
import { found, join, moveTo, saved, startServer } from './helpers.ts';

const { closeTopics, renderTopic } = await import('../client/src/ui.ts');
const { G } = await import('../client/src/state.ts');

// ---------- the message ----------

test('the Game Master sends the party straight to any topic, and nobody else can', async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'JUMPS', 'Aldric');
  const brynn = await join(t, server, 'JUMPS', 'Brynn');
  for (const text of ['a', 'b', 'c', 'd', 'in d']) await gm.addCard('monster', text);
  const id = Object.fromEntries(gm.view.cards.map((c) => [c.text, c.id]));
  const at = async (text: string) => { for (const hero of [gm, brynn]) await hero.sees(`topic ${text}`, (v) => v.topicId === id[text]); };

  gm.send({ t: 'goTopic', id: id.c });
  await gm.settle(brynn);
  assert.equal(gm.view.topicId, null, 'there are no topics before the Adventure');

  await moveTo('muster', gm, brynn);
  gm.send({ t: 'group', id: id['in d'], into: id.d });
  await moveTo('vote', gm, brynn);
  await moveTo('adventure', gm, brynn);
  await at('a');
  const order = gm.view.topicOrder;
  assert.deepEqual(order, ['a', 'b', 'c', 'd'].map((x) => id[x]));

  brynn.send({ t: 'goTopic', id: id.c });
  await brynn.settle(gm);
  assert.equal(gm.view.topicId, id.a, 'a player cannot');

  gm.send({ t: 'goTopic', id: id.c });
  await at('c');
  assert.ok(gm.card('c').hp, 'the monster there is ready to be fought');

  // A half-fought monster keeps its wounds, as it does with Back and Next.
  brynn.send({ t: 'attack' });
  await gm.sees('a blow', (v) => v.cards.some((c) => c.id === id.c && c.hp! < c.maxHp!));
  const { hp, maxHp } = gm.card('c');
  gm.send({ t: 'goTopic', id: id.a });
  await at('a');
  gm.send({ t: 'goTopic', id: id.c });
  await at('c');
  assert.deepEqual([gm.card('c').hp, gm.card('c').maxHp], [hp, maxHp]);

  // Back, Next and Slay go on from there.
  gm.send({ t: 'topic', d: 1 });
  await at('d');
  gm.send({ t: 'topic', d: -1 });
  await at('c');
  gm.send({ t: 'slay', id: id.c });
  await gm.sees('it slain', (v) => v.cards.some((c) => c.id === id.c && c.slain));

  // Nothing that is not the id of a topic goes anywhere: not a card inside a group, a place in the list, nor junk.
  for (const junk of [id['in d'], 'nope', '', '0', 0, 1, -1, null, undefined, true, [id.a], { id: id.a }, '__proto__', 'length']) {
    gm.sendRaw(JSON.stringify({ t: 'goTopic', id: junk }));
  }
  await gm.settle(brynn);
  assert.equal(gm.view.topicId, id.c);
  assert.deepEqual(gm.view.topicOrder, order, 'the order never changes');
  assert.deepEqual(gm.errors, []);
  await saved(server, 'JUMPS', (s) => s.topicIndex === 2);

  await moveTo('chronicle', gm, brynn);
  gm.send({ t: 'goTopic', id: id.a });
  await gm.settle(brynn);
  await moveTo('adventure', gm, brynn);
  await at('c');
});

// ---------- the list ----------

const none = { gold: 0, silver: 0, copper: 0 };
const card = (id: string, more: Partial<CardView> = {}): CardView => ({ id, kind: 'monster', text: `card ${id}`, mine: false, parentId: null, my: none, coins: none, score: 0, cheers: 0, ...more });
const cards = [
  card('m', { title: 'Build <b>trouble</b>', slain: true, coins: { gold: 1, silver: 3, copper: 0 }, score: 11 }),
  card('m2', { parentId: 'm' }),
  card('t', { kind: 'treasure', cheers: 2 }),
  card('q', { kind: 'quest', accepted: true }),
  card('last'),
];
let sent: ClientMsg[] = [];
function show(more: Partial<RoomView> = {}) {
  G.room = { code: 'LIST', phase: 'adventure', gm: 'Ada', you: { name: 'Ada' }, cards, actions: [], players: [{ name: 'Ada' }], topicOrder: ['m', 't', 'q', 'last'], topicId: 't', ...more } as unknown as RoomView;
  renderTopic(G.room);
}
const player = { you: { name: 'Bob' } } as unknown as Partial<RoomView>;
const opener = () => page.topic.querySelector('button')!;
const list = () => page.topic.querySelector('ol')!;
const rows = () => list().querySelectorAll('li');
const current = () => rows().flatMap((r, i) => [...r.querySelectorAll('button'), ...r.querySelectorAll('div')].some((k: El) => k.attrs['aria-current']) ? [i] : []);

beforeEach(() => {
  storage.clear();
  sent = [];
  G.send = (m) => { sent.push(m); return true; };
  G.tabbing = false;
  closeTopics();
  show({ topicId: null, topicOrder: [], phase: 'vote' });
  show();
});

test('the list opens from the topic card, and shuts with a second press', () => {
  assert.equal(opener().textContent, 'Topic 2/4');
  assert.equal(list().hidden, true);
  opener().fire('click');
  assert.equal(list().hidden, false);
  assert.equal(opener().attrs['aria-expanded'], 'true');
  opener().fire('click');
  assert.equal(list().hidden, true);
  assert.equal(opener().attrs['aria-expanded'], 'false');
});

test('it has every topic in its order, with its kind, its votes and how it went', () => {
  opener().fire('click');
  const text = rows().map((r) => r.textContent);
  assert.equal(text.length, 4, 'a card inside a group is no topic of its own');
  for (const part of ['1', 'Build <b>trouble</b>', 'Monster pack of 2', 'Slain', '11 pts']) assert.ok(text[0].includes(part), `${part} in ${text[0]}`);
  for (const part of ['2', 'card t', 'Treasure', 'Cheered', '0 pts']) assert.ok(text[1].includes(part), `${part} in ${text[1]}`);
  for (const part of ['Proposed quest', 'Accepted']) assert.ok(text[2].includes(part), `${part} in ${text[2]}`);
  assert.doesNotMatch(text[3], /Slain|Now/);
  assert.equal(rows()[0].querySelectorAll('b').length, 0, 'what players typed is only text');
  assert.deepEqual(current(), [1]);
});

test('the Game Master goes to the topic they pick, by its id, and the list makes way', () => {
  opener().fire('click');
  rows()[3].querySelector('button')!.fire('click');
  assert.deepEqual(sent, [{ t: 'goTopic', id: 'last' }]);
  assert.equal(list().hidden, true);
});

test('picking the topic the party is at only shuts the list', () => {
  opener().fire('click');
  rows()[1].querySelector('button')!.fire('click');
  assert.deepEqual(sent, []);
  assert.equal(list().hidden, true);
});

test('for the others it is only to be read, and it follows the party', () => {
  show(player);
  opener().fire('click');
  assert.equal(rows().length, 4);
  assert.equal(list().querySelectorAll('button').length, 0);
  show({ ...player, topicId: 'last' });
  assert.equal(list().hidden, false);
  assert.deepEqual(current(), [3]);
  // Handed the staff meanwhile, they can pick from it.
  show({ topicId: 'last' });
  assert.equal(list().querySelectorAll('button').length, 4);
});

test('with the keyboard it opens at the topic in front, the arrows go through it, and the opener gets the keyboard back', () => {
  G.tabbing = true;
  opener().fire('click');
  const at = () => rows().findIndex((r) => r.querySelector('button') === focused());
  assert.equal(at(), 1);
  const press = (key: string) => focused()!.fire('keydown', { key });
  for (const [key, to] of [['ArrowDown', 2], ['ArrowDown', 3], ['ArrowDown', 3], ['Home', 0], ['ArrowUp', 0], ['End', 3]] as const) { press(key); assert.equal(at(), to, key); }
  assert.equal(closeTopics(), true);
  assert.equal(focused(), opener());
  assert.equal(closeTopics(), false, 'it was shut already');
});

test('it is shut again when the Adventure ends', () => {
  opener().fire('click');
  show({ phase: 'chronicle', topicId: null, topicOrder: [] });
  show();
  assert.equal(list().hidden, true);
});
