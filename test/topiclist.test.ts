import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import type { CardView, ClientMsg, RoomView } from '../shared/types.ts';
import { focused, page, saved as storage, type El } from './page.ts';
import { found, join, moveTo, saved, startServer, tempDataDir } from './helpers.ts';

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

// ---------- the topics the party has been to ----------

test('a topic the party moves on from is past if it was in front a while or something came of it, not if it was passed over', { timeout: 40_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'PASTS', 'Aldric');
  const brynn = await join(t, server, 'PASTS', 'Brynn');
  const kinds = { long: 'monster', passed: 'monster', slain: 'monster', cheered: 'treasure', accepted: 'quest', pledged: 'treasure', skipped: 'monster', end: 'monster' } as const;
  for (const [text, kind] of Object.entries(kinds)) await gm.addCard(kind, text);
  const id = Object.fromEntries(gm.view.cards.map((c) => [c.text, c.id]));
  const go = async (text: string) => {
    gm.send({ t: 'goTopic', id: id[text] });
    for (const hero of [gm, brynn]) await hero.sees(`topic ${text}`, (v) => v.topicId === id[text]);
  };
  const past = () => { assert.deepEqual(brynn.view.pastTopics, gm.view.pastTopics, 'everyone is told the same'); return gm.view.pastTopics.map((x) => gm.view.cards.find((c) => c.id === x)!.text); };

  assert.deepEqual(past(), []);
  await moveTo('muster', gm, brynn);
  await moveTo('vote', gm, brynn);
  await moveTo('adventure', gm, brynn);
  assert.deepEqual(past(), [], 'the one in front is not past yet');
  await new Promise((r) => setTimeout(r, 5_200));
  gm.send({ t: 'topic', d: -1 });
  await gm.settle(brynn);
  assert.deepEqual(past(), [], 'Back at the first topic goes nowhere');
  gm.send({ t: 'topic', d: 1 });
  await brynn.sees('the next', (v) => v.topicId === id.passed);
  await gm.settle(brynn);
  assert.deepEqual(past(), ['long']);

  gm.send({ t: 'topic', d: 1 });
  await brynn.sees('the one after', (v) => v.topicId === id.slain);
  await gm.settle(brynn);
  assert.deepEqual(past(), ['long'], 'passed over at once');

  gm.send({ t: 'slay', id: id.slain });
  await go('cheered');
  brynn.send({ t: 'attack' });
  await gm.sees('a cheer', (v) => v.cards.some((c) => c.id === id.cheered && c.cheers > 0));
  await go('accepted');
  brynn.send({ t: 'addAction', text: 'do it', owner: '', cardId: id.accepted });
  await gm.sees('it accepted', (v) => v.cards.some((c) => c.id === id.accepted && c.accepted));
  await go('pledged');
  brynn.send({ t: 'addAction', text: 'and this', owner: '', cardId: id.pledged });
  await gm.sees('a quest there', (v) => v.actions.some((a) => a.cardId === id.pledged));
  await go('end');
  const all = ['long', 'slain', 'cheered', 'accepted', 'pledged'];
  assert.deepEqual(past(), all, 'the skipped ones are not past');

  // Going back to one and leaving it again at once keeps it, and only once.
  await go('long');
  await go('end');
  assert.deepEqual(past(), all);
  await saved(server, 'PASTS', (s) => s.pastTopics.length === 5);

  // The Chronicle and back keeps them; the topics drawn up again are all new.
  await moveTo('chronicle', gm, brynn);
  assert.deepEqual(past(), []);
  await moveTo('adventure', gm, brynn);
  assert.deepEqual(past(), all);
  await moveTo('vote', gm, brynn);
  await moveTo('adventure', gm, brynn);
  assert.deepEqual(past(), []);
});

test('the past topics are saved with the realm, and a realm saved without them opens with none', async (t) => {
  const dataDir = tempDataDir(t);
  const topic = (id: string) => ({ id, kind: 'monster', text: id, author: 'Aldric', votes: {}, created: 1, cheers: 0 });
  const save = (code: string, more: object) => fs.writeFileSync(path.join(dataDir, `${code}.json`), JSON.stringify({ code, phase: 'adventure', gm: 'Aldric', cards: ['a', 'b', 'c'].map(topic), actions: [], xp: {}, topicOrder: ['a', 'b', 'c'], topicIndex: 1, ...more }));
  save('KEPT', { pastTopics: ['a'] });
  save('OLDER', {});
  save('ODD', { pastTopics: ['a', 5, null, 'nope', 'a'] });
  save('ODDER', { pastTopics: 'abc' });
  const server = await startServer(t, dataDir);
  for (const [code, past] of [['KEPT', ['a']], ['OLDER', []], ['ODD', ['a']], ['ODDER', []]] as const) {
    const gm = await join(t, server, code, 'Aldric');
    assert.deepEqual(gm.view.pastTopics, past, code);
    // It was in front before the server started again, so moving on from it counts.
    gm.send({ t: 'topic', d: 1 });
    await gm.sees('the next', (v) => v.topicId === 'c');
    assert.deepEqual(gm.view.pastTopics, [...past, 'b'], code);
  }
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
  G.room = { code: 'LIST', phase: 'adventure', gm: 'Ada', you: { name: 'Ada' }, cards, actions: [], players: [{ name: 'Ada' }], topicOrder: ['m', 't', 'q', 'last'], topicId: 't', pastTopics: [], ...more } as unknown as RoomView;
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

test('the topics the party has been to are grey and say so, but never the one in front', () => {
  const past = () => rows().map((r) => [...r.querySelectorAll('button'), ...r.querySelectorAll('div')][0]).map((row) => [/\bpast\b/.test(row.className), row.querySelectorAll('span').some((s) => s.attrs.role === 'img' && s.attrs['aria-label'] === 'Faced')]);
  const pastTopics = ['m', 't'];
  opener().fire('click');
  assert.deepEqual(past(), [0, 0, 0, 0].map(() => [false, false]));
  // It changes while the list is open.
  show({ pastTopics });
  assert.deepEqual(past(), [[true, true], [false, false], [false, false], [false, false]]);
  assert.match(rows()[0].textContent, / Slain/, 'how it went is still there');
  show({ pastTopics, topicId: 'q' });
  assert.deepEqual(past().map(([grey]) => grey), [true, true, false, false]);
  // The Game Master can still go back to one.
  rows()[0].querySelector('button')!.fire('click');
  assert.deepEqual(sent, [{ t: 'goTopic', id: 'm' }]);
  show({ ...player, pastTopics, topicId: 'q' });
  opener().fire('click');
  assert.deepEqual(past().map(([grey]) => grey), [true, true, false, false], 'the others see the same');
});

test('a bar beside the list shows where it is, and drags it, only when there is more than fits', () => {
  opener().fire('click');
  const scroller = list() as El & { scrollHeight: number; clientHeight: number; scrollTop: number };
  const bar = scroller.parent!.children[1], thumb = bar.children[0];
  assert.equal(bar.hidden, true, 'everything fits');
  Object.assign(scroller, { scrollHeight: 1000, clientHeight: 200, scrollTop: 400 });
  scroller.fire('scroll');
  assert.equal(bar.hidden, false);
  assert.deepEqual([(bar.style as Record<string, unknown>)['--size'], (bar.style as Record<string, unknown>)['--at']], ['20%', '0.5']);

  bar.getBoundingClientRect = () => ({ left: 0, top: 100, right: 14, bottom: 300, width: 14, height: 200 });
  thumb.getBoundingClientRect = () => ({ left: 0, top: 180, right: 14, bottom: 220, width: 14, height: 40 });
  bar.fire('pointerdown', { button: 0, clientY: 190, pointerId: 1 });
  assert.equal(scroller.scrollTop, 400, 'taking hold of it moves nothing');
  bar.fire('pointermove', { buttons: 1, clientY: 230 });
  assert.equal(scroller.scrollTop, 600);
  bar.fire('lostpointercapture');
  bar.fire('pointermove', { buttons: 1, clientY: 300 });
  assert.equal(scroller.scrollTop, 600, 'let go');
  // A press beside the thumb brings its middle there.
  bar.fire('pointerdown', { button: 0, clientY: 120, pointerId: 1 });
  assert.equal(scroller.scrollTop, 0);
  // Let go where the page never heard of it: the mouse coming back doesn't drag it along.
  bar.fire('pointermove', { buttons: 0, clientY: 300 });
  bar.fire('pointermove', { buttons: 1, clientY: 300 });
  assert.equal(scroller.scrollTop, 0);
});
