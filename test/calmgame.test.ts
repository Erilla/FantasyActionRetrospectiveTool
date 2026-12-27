import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fx, RoomView } from '../shared/types.ts';
import { TREES } from '../shared/map.ts';
import { El, page } from './page.ts';

// The game itself, drawn on a picture that takes any stroke and notes where the world is put, with a clock that ticks when told to.
let moves: string[] = [];
const ctx = (): object => new Proxy({
  measureText: () => ({ width: 8 }), createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }),
  getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  setTransform: (...m: number[]) => { if (m[0] > 1) moves.push(m.slice(4).join()); },
} as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => {}), set: () => true });
Object.assign(El.prototype, { getContext: ctx, offsetHeight: 0 });
const heard: Record<string, (e: object) => void> = {};
let frame: (now: number) => void = () => {}, now = performance.now();
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }), innerWidth: 800, innerHeight: 500, setInterval: () => 0,
  addEventListener: (name: string, fn: (e: object) => void) => { heard[name] = fn; },
  cancelAnimationFrame() {}, requestAnimationFrame: (fn: (now: number) => void) => { frame = fn; return 0; },
});
page.game = new El('canvas');
const game = await import('../client/src/game.ts');
const { G } = await import('../client/src/state.ts');
const { setBattery, setCalm } = await import('../client/src/prefs.ts');
G.send = () => true;
game.start(page.game as unknown as HTMLCanvasElement);
/** Lets the screen ask for pictures at `hz` for so many seconds. */
const run = (secs: number, hz = 60) => { for (let i = 0; i < Math.round(secs * hz); i++) frame(now += 1000 / hz); };
const key = (key: string, up = false) => heard[up ? 'keyup' : 'keydown']({ key, preventDefault() {} });

const HERE = { x: 24 * 16 + 8, y: 26 * 16 + 8 };
/** How far a hero walks to the left with a key held for most of a second. */
function walked(hz: number) {
  game.place(HERE.x, HERE.y); run(0.2, hz);
  const from = game.myPos().x;
  key('a'); run(0.7, hz); key('a', true); run(0.2, hz);
  return from - game.myPos().x;
}
test('a hero walks as fast with fewer pictures, on any screen', () => {
  setBattery(false);
  const usual = walked(60);
  assert.ok(Math.abs(usual - 118 * 0.7) < 4, `${usual}`);
  setBattery(true);
  for (const hz of [60, 75, 144, 170]) assert.ok(Math.abs(walked(hz) - usual) <= 5, `${hz} Hz: ${walked(hz)} and not ${usual}`);
  setBattery(false);
});

test('a key tapped between two pictures still counts', () => {
  for (const battery of [false, true]) {
    setBattery(battery);
    game.place(HERE.x, HERE.y); run(0.2);
    const from = game.myPos().x;
    key('a'); key('a', true); run(0.2);
    const step = from - game.myPos().x;
    assert.ok(step >= 1 && step <= 4, `${battery}: ${step}`);
  }
  setBattery(false);
});

test('in calm mode nothing shakes the screen', () => {
  G.room = { phase: 'vote', you: { id: 1, name: 'Ada' }, players: [{ id: 1, name: 'Ada', cls: 'knight', level: 1 }], cards: [], actions: [], topicOrder: [], topicId: null, lamps: [], felled: {}, conga: [], duel: null } as unknown as RoomView;
  const shocks: Record<string, Fx> = {
    gong: { k: 'poke', by: 1, what: 'gong' } as Fx, tree: { k: 'chop', by: 1, i: TREES[0], done: true } as Fx, slain: { k: 'slain' } as Fx,
    spirit: { k: 'spirit', i: TREES[0] } as Fx, 'a duel blow': { k: 'duelHit', by: 1, on: 1, dmg: 5 } as Fx, 'a blow at the dragon': { k: 'blow', by: 1 } as Fx,
  };
  for (const [what, fx] of Object.entries(shocks)) for (const calm of [false, true]) {
    setCalm(calm);
    game.place(HERE.x, HERE.y); run(3);
    moves = [];
    game.onFx(fx); run(0.8);
    assert.equal(new Set(moves).size === 1, calm, `${what}, calm ${calm}`);
  }
  // turned on in the middle of a shake
  setCalm(false); game.onFx(shocks.slain); run(0.1);
  setCalm(true); moves = []; run(0.3);
  assert.equal(new Set(moves).size, 1);
  G.room = null;
});
