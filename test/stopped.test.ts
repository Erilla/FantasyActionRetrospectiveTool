import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { RoomView } from '../shared/types.ts';
import { El, focused, page, saved } from './page.ts';

for (const id of ['game', 'title', 'hud', 'ask', 'challenge', 'elsewhere', 'elsewhere-text']) page[id] = new El('div');
page['take-back'] = new El('button');

/** Every sound that was started, and how many audio contexts are open. */
let sounds = 0, contexts = 0;
const param = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
const node = () => ({ gain: param, frequency: param, connect: (to: unknown) => to, start: () => { sounds++; }, stop() {} });
Object.assign(globalThis, {
  window: globalThis,
  AudioContext: class { state = 'running'; currentTime = 0; destination = {}; createOscillator = node; createGain = node; constructor() { contexts++; } close() { contexts--; } },
});
saved.set('rq.music', '1');
const { closePanel, cover, coverWaits, openPanel, uncover } = await import('../client/src/ui.ts');
const { applyMusic, hush, sfx } = await import('../client/src/audio.ts');
const { G } = await import('../client/src/state.ts');

const el = (id: string) => page[id] as El & { inert?: boolean; disabled?: boolean; onclick?: () => void };
const box = () => page.panel.querySelector('form')!.querySelector('textarea')!;
const beneath = () => ['game', 'title', 'hud'].map((id) => !!el(id).inert);
let realms = 0;

beforeEach(() => {
  uncover();
  closePanel();
  const code = `STOP${++realms}`;
  G.room = { code, phase: 'gather', cards: [], actions: [], players: [{ id: 1, name: 'Ada' }], you: { id: 1, name: 'Ada' }, gm: 'Ada', topicOrder: [], topicId: null, stats: {}, mood: [0, 0, 0, 0, 0], felled: [], lamps: [] } as unknown as RoomView;
  G.send = () => true;
});

test('a window that was taken over is covered, and only its button does anything', () => {
  let asked = 0;
  el('ask').hidden = el('challenge').hidden = false;
  cover(() => { asked++; });
  assert.equal(G.stopped, true);
  assert.deepEqual(beneath(), [true, true, true]);
  assert.deepEqual([el('elsewhere').hidden, el('ask').hidden, el('challenge').hidden], [false, true, true]);
  assert.equal(focused(), el('take-back'));
  assert.equal(asked, 0);

  el('take-back').onclick!();
  assert.equal(asked, 1);
  assert.equal(el('take-back').disabled, true, 'pressing it twice must not join twice');
  assert.equal(G.stopped, true, 'it stays covered until the realm answers');
  coverWaits();
  assert.match(el('elsewhere-text').textContent, /not answering/);

  // Taken over once more before the realm answered: it can be asked again.
  cover(() => { asked += 10; });
  assert.equal(el('take-back').disabled, false);
  assert.match(el('elsewhere-text').textContent, /taken over/);
  el('take-back').onclick!();
  assert.equal(asked, 11);

  uncover();
  assert.deepEqual([G.stopped, el('elsewhere').hidden, ...beneath()], [false, true, false, false, false]);
});

test('text being typed when the window stopped is still in its box, and stored, and gets the keyboard back', () => {
  openPanel('treasure');
  box().value = 'Half a thought'; box().fire('input');
  box().focus();
  const typing = box();
  cover(() => {});
  cover(() => {});
  assert.ok([...saved.values()].some((v) => v.includes('Half a thought')), 'a refresh would find it too');
  uncover();
  assert.equal(box(), typing);
  assert.equal(box().value, 'Half a thought');
  assert.equal(focused(), typing);
});

test('a stopped window makes no sound, and its music plays on once it is back', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const during = (fn: () => void) => { const was = sounds; fn(); return sounds - was; };
  applyMusic();
  assert.ok(during(() => { t.mock.timers.tick(2000); sfx.coin(); }) > 0);
  hush(true);
  assert.equal(contexts, 0, 'what was still sounding is cut off');
  assert.equal(during(() => { t.mock.timers.tick(2000); sfx.coin(); applyMusic(); t.mock.timers.tick(2000); }), 0);
  hush(false);
  assert.ok(during(() => t.mock.timers.tick(2000)) > 0);
  hush(true);
});
