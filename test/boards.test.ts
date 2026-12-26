import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Phase, RoomView } from '../shared/types.ts';
import type { Zone } from '../client/src/world.ts';
import { page } from './page.ts';
const { boardOpen, closePanel, followZone, openPanel, restartBoard, setPrompt } = await import('../client/src/ui.ts');
const { G } = await import('../client/src/state.ts');

const view = (phase: Phase) => {
  G.room = { code: 'BOARDS', phase, cards: [], actions: [], mood: [0, 0, 0], stats: {}, xp: {}, lamps: [], felled: {}, players: [{ id: 1, name: 'Ada' }], you: { id: 1, name: 'Ada' }, topicOrder: [], topicId: null } as unknown as RoomView;
};
const trove = { id: 'treasure' } as Zone, lair = { id: 'monster' } as Zone, board = { id: 'quest' } as Zone, arena = { id: 'arena' } as Zone;
/** What the game does whenever the place, the thing or the hero beside you changes. */
const step = (zone: Zone | null, spot: Parameters<typeof setPrompt>[1] = null, foe: { id: number; name: string } | null = null) => { setPrompt(zone, spot, foe); followZone(zone); };
const rock = { id: 'chop', i: 3, x: 0, y: 0, r: 20, verb: 'mine the rock' } as unknown as Parameters<typeof setPrompt>[1];
const bob = { id: 2, name: 'Bob' };
const wander = (zone: Zone) => { step(zone, rock); step(zone, null, bob); step(zone); };
const title = () => page.panel.querySelector('h2')!.textContent;

beforeEach(() => {
  Object.assign(page.panel, { contains: () => false });
  view('gather'); step(null); closePanel();
});

test('a board that was dismissed stays closed while the hero walks about its place', () => {
  step(trove);
  assert.equal(boardOpen(), 'treasure');
  closePanel();
  step(trove, rock);
  assert.match(page.prompt.textContent, /mine the rock/, 'the prompt still follows');
  step(trove, null, bob); step(trove);
  assert.equal(boardOpen(), null);
  assert.equal(page.panel.hidden, true);
  assert.match(page.prompt.textContent, /E — open the/);
});

test('all three places keep a dismissed board closed past a crowd and, at the Quest Board, the notice board', () => {
  const notice = { id: 'notice', x: 0, y: 0, r: 22, verb: 'read the quest log' } as Parameters<typeof setPrompt>[1];
  for (const place of [trove, lair, board]) {
    step(null); step(place); closePanel();
    for (let id = 2; id < 7; id++) { step(place, null, { id, name: `Hero ${id}` }); assert.equal(boardOpen(), null); }
    step(place, notice);
    assert.equal(page.prompt.textContent, 'E — read the quest log');
    step(place);
    assert.equal(boardOpen(), null);
  }
});

test('it opens by itself again once the hero has left and come back', () => {
  step(trove); closePanel(); wander(trove);
  step(null); step(trove);
  assert.equal(boardOpen(), 'treasure');
  closePanel(); step(arena); step(trove);
  assert.equal(boardOpen(), 'treasure');
});

test('leaving closes the board, and going straight into another place swaps it, dismissed or not', () => {
  step(trove); step(null);
  assert.equal(boardOpen(), null);
  step(trove); step(lair);
  assert.equal(boardOpen(), 'monster');
  closePanel(); wander(lair); step(trove);
  assert.equal(boardOpen(), 'treasure');
});

test('E opens a dismissed board at any time, and closing that one holds too', () => {
  step(trove); closePanel(); openPanel('treasure');
  assert.equal(boardOpen(), 'treasure');
  wander(trove);
  assert.equal(boardOpen(), 'treasure');
  closePanel(); wander(trove);
  assert.equal(boardOpen(), null);
});

test('closing the "Add card" box, the Chronicle or the log in a place does not bring its board up', () => {
  for (const id of ['quick', 'chronicle', 'log'] as const) {
    view(id === 'chronicle' ? 'chronicle' : 'gather');
    step(null); step(trove); openPanel(id); closePanel(); wander(trove);
    assert.equal(boardOpen(), null, id);
  }
});

test('a panel opened over the board is not swapped back for it on the next step', () => {
  for (const id of ['quick', 'log'] as const) {
    step(null); step(trove); openPanel(id);
    const shown = title();
    wander(trove);
    assert.equal(title(), shown);
    assert.equal(page.panel.hidden, false);
    closePanel();
  }
});

test('a new stage starts an open board afresh, and leaves a dismissed one closed', () => {
  step(trove); view('muster'); restartBoard(trove);
  assert.equal(boardOpen(), 'treasure');
  closePanel(); view('gather'); restartBoard(trove); wander(trove);
  assert.equal(boardOpen(), null);
  step(null); step(trove);
  assert.equal(boardOpen(), 'treasure');
});
