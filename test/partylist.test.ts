import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { PlayerView, RoomView } from '../shared/types.ts';
import { El, focused, page, saved } from './page.ts';

saved.set('rq.sfx', '0'); saved.set('rq.music', '0');
Object.assign(globalThis, { window: globalThis, addEventListener: () => {}, innerWidth: 1280, innerHeight: 720, ResizeObserver: class { observe() {} }, CSS: { supports: () => true } });
Object.assign(globalThis.document, { documentElement: { style: { setProperty() {} }, dataset: {}, toggleAttribute() {} } });
// Badges are pictures, which nothing here can paint.
const painter: object = new Proxy({}, { get: () => () => painter, set: () => true });
Object.assign(El.prototype, { getContext: () => painter, toggleAttribute() {} });

const { G } = await import('../client/src/state.ts');
const { cover, renderParty, uiHooks } = await import('../client/src/ui.ts');
const { arrange } = await import('../client/src/hud.ts');

const hero = (id: number, name: string, more: Partial<PlayerView> = {}): PlayerView => ({
  id, name, cls: 'knight', xp: 5, level: 1, beer: 0, cultist: false, crown: false, chicken: false, tipsy: false, greyHat: false, ready: false, ...more,
});
const room = (more: object = {}) => G.room = {
  code: 'LIST', phase: 'vote', gm: 'Ada', gmOnline: true, you: { id: 1, name: 'Ada', left: { gold: 1, silver: 3, copper: 5 } },
  players: [hero(1, 'Ada'), hero(2, 'Bram'), hero(3, 'Cora')], away: [], cards: [], actions: [],
  topicOrder: [], topicId: null, timer: null, duel: null, challenge: null, challenging: null, ...more,
} as unknown as RoomView;
const nodes = () => [page.party.children[0], page['party-top'].children[0]];
const buttons = (text: string) => [page['party-top'], page.party].flatMap((el) => el.querySelectorAll('button')).filter((b) => b.textContent === text);
/** Draws this room, and says whether the list was made anew. */
const redrawn = (r: RoomView) => { const [list, head] = nodes(); renderParty(r); const [a, b] = nodes(); return a !== list || b !== head; };

page.settings.hidden = true;
beforeEach(() => {
  saved.delete('rq.party'); saved.delete('rq.party.small');
  G.tabbing = false;
  (globalThis.document.activeElement as unknown as El | null)?.blur();
  // Another realm altogether, so that every test starts with a list just drawn.
  renderParty(room({ players: [hero(9, 'Nobody')] }));
  renderParty(room());
});

test('the party list is left alone while nothing it shows has changed', () => {
  assert.equal(redrawn(room()), false, 'the same again');
  const busy = [hero(1, 'Ada', { xp: 19, beer: 3, tipsy: true }), hero(2, 'Bram', { chicken: true, crown: true }), hero(3, 'Cora', { xp: 7 })];
  assert.equal(redrawn(room({ players: busy, lamps: [true], cards: [{ id: 'a', cheers: 4 }], stats: { Ada: { sips: 1 } }, timer: { ms: 5, up: false } })), false, 'blows, sips and lamps are not in it');
});

const duel = { a: 2, b: 3, names: ['Bram', 'Cora'], hp: [100, 100], ms: 9 };
for (const [what, more] of Object.entries<object>({
  'a new hero': { players: [hero(1, 'Ada'), hero(2, 'Bram'), hero(3, 'Cora'), hero(4, 'Dain')] },
  'a hero gone': { players: [hero(1, 'Ada'), hero(2, 'Bram')] },
  'a hero back under a new number': { players: [hero(1, 'Ada'), hero(7, 'Bram'), hero(3, 'Cora')] },
  'another order': { players: [hero(1, 'Ada'), hero(3, 'Cora'), hero(2, 'Bram')] },
  'a new name': { players: [hero(1, 'Ada'), hero(2, 'Bran'), hero(3, 'Cora')] },
  'a level': { players: [hero(1, 'Ada'), hero(2, 'Bram', { level: 2 }), hero(3, 'Cora')] },
  'a class': { players: [hero(1, 'Ada'), hero(2, 'Bram', { cls: 'mage' }), hero(3, 'Cora')] },
  'a cultist': { players: [hero(1, 'Ada'), hero(2, 'Bram', { cultist: true }), hero(3, 'Cora')] },
  'someone ready': { players: [hero(1, 'Ada'), hero(2, 'Bram', { ready: true }), hero(3, 'Cora')] },
  'you ready': { players: [hero(1, 'Ada', { ready: true }), hero(2, 'Bram'), hero(3, 'Cora')] },
  'the staff handed on': { gm: 'Bram' },
  'who you are': { you: { id: 2, name: 'Bram', left: {} } },
  'someone away': { away: ['Dain'] },
  // The two look the same, but the button says which stage it is about.
  'the stage': { phase: 'muster' },
  'a duel': { duel },
  'your challenge': { challenging: { to: 2, name: 'Bram', ms: 9 } },
})) test(`it is drawn again for ${what}`, () => {
  assert.equal(redrawn(room(more)), true);
  assert.equal(redrawn(room(more)), false);
  assert.equal(redrawn(room()), true, 'and when that is over');
});

test('it says who is in the ring, and whom you wait for', () => {
  const why = () => buttons('Duel').map((b) => b.attrs.title)[0];
  renderParty(room({ duel }));
  assert.match(why(), /Bram vs Cora/);
  renderParty(room({ duel: { ...duel, names: ['Bram', 'Dain'] } }));
  assert.match(why(), /Bram vs Dain/);
  assert.equal(redrawn(room({ duel: { ...duel, names: ['Bram', 'Dain'], hp: [3, 4], ms: 1 } })), false, 'blows are not in it');
  renderParty(room({ challenging: { to: 2, name: 'Bram', ms: 9 } }));
  assert.match(why(), /Waiting for Bram/);
  renderParty(room({ challenging: { to: 3, name: 'Cora', ms: 9 } }));
  assert.match(why(), /Waiting for Cora/);
  renderParty(room());
  assert.equal('disabled' in buttons('Duel')[0].attrs, false);
});

test('its buttons work after being left alone', () => {
  const asked: number[] = [];
  uiHooks.challenge = (to) => { asked.push(to); };
  for (let i = 0; i < 3; i++) renderParty(room());
  buttons('Duel')[1].fire('click');
  assert.deepEqual(asked, [3]);
});

test('folding and the size of the window are part of it', () => {
  buttons('Hide')[0].fire('click');
  assert.equal(page.party.hidden, true);
  assert.equal(page.party.children.length, 0);
  renderParty(room());
  buttons('Show')[0].fire('click');
  assert.equal(page.party.hidden, false);
  assert.equal(buttons('Duel').length, 2);

  let changes = 0;
  page.hud.hidden = true;
  Object.assign(globalThis, { innerWidth: 800 });
  arrange(() => { changes++; renderParty(G.room!); });
  assert.equal(changes, 1);
  assert.equal(page.party.hidden, true, 'folded where there is little room');
  buttons('Show')[0].fire('click');
  assert.equal(saved.get('rq.party.small'), '1');
  Object.assign(globalThis, { innerWidth: 1280 });
  arrange(() => { renderParty(G.room!); });
  assert.equal(page.party.hidden, false);
  // Open in both sizes, but the button now folds the other one.
  buttons('Hide')[0].fire('click');
  assert.deepEqual([saved.get('rq.party'), saved.get('rq.party.small')], ['0', '1']);
});

test('the "Sure?" questions are asked, and forgotten when another window takes over', () => {
  const sent: unknown[] = [];
  G.send = (msg) => { sent.push(msg); return true; };
  const now = performance.now.bind(performance);
  let ahead = 0;
  performance.now = () => now() + ahead;
  renderParty(room({ away: ['Dain'] }));
  buttons('Make GM')[0].fire('click');
  assert.equal(buttons('Sure?').length, 1);
  renderParty(room({ away: ['Dain'] }));
  assert.equal(buttons('Sure?').length, 1, 'still asking after an update');
  ahead += 500;
  buttons('Release')[0].fire('click');
  assert.equal(buttons('Make GM').length, 2, 'one question at a time');
  ahead += 500;
  buttons('Sure?')[0].fire('click');
  assert.deepEqual(sent, [{ t: 'release', name: 'Dain' }]);
  assert.equal(buttons('Sure?').length, 0);
  ahead += 500;
  buttons('Make GM')[0].fire('click');
  for (const id of ['ask', 'challenge', 'game', 'title', 'take-back', 'elsewhere-text', 'elsewhere']) page[id] ??= new El('div');
  cover(() => {});
  renderParty(room({ away: ['Dain'] }));
  assert.equal(buttons('Sure?').length, 0);
  G.stopped = false;
  performance.now = now;
});

test('a button clicked with the mouse is let go at the next update, and one reached with the keyboard is kept', () => {
  buttons('Duel')[0].focus();
  renderParty(room());
  assert.equal(focused(), null, 'the keys go back to the game');
  G.tabbing = true;
  const at = buttons('Duel')[0];
  at.focus();
  renderParty(room());
  assert.equal(focused(), at);
});
