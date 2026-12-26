import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { saved } from './page.ts';

/** Just enough of Web Audio to follow every sound to the way out. */
class Param { value = 1; setValueAtTime(v: number) { this.value = v; } exponentialRampToValueAtTime() {} }
class Part {
  gain = new Param(); frequency = new Param(); playbackRate = new Param();
  type = ''; buffer = null; to: Part | null = null;
  connect(to: Part) { this.to = to; return to; }
  start() { heard.push(this); }
  stop() {}
}
let heard: Part[] = [];
let ways: Ctx[] = [];
class Ctx {
  destination = new Part(); currentTime = 0; sampleRate = 100; state = 'running'; closed = false;
  constructor() { ways.push(this); }
  createGain() { return new Part(); }
  createOscillator() { return new Part(); }
  createBufferSource() { return new Part(); }
  createBiquadFilter() { return new Part(); }
  createBuffer(_: number, n: number) { return { getChannelData: () => new Float32Array(n) }; }
  async resume() {}
  async close() { this.closed = true; }
}
Object.assign(globalThis, { AudioContext: Ctx, window: globalThis });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userActivation: { hasBeenActive: true } } });

/** The slider's part in how loud a sound comes out: the last gain on its way. */
function level(p: Part) {
  const path = [p];
  while (path.at(-1)!.to) path.push(path.at(-1)!.to!);
  assert.equal(path.at(-1), ways.at(-1)!.destination, 'it reaches the way out');
  return path.at(-2)!.gain.value;
}
const levels = () => [...new Set(heard.map(level))];

let n = 0;
/** The sounds of a page opened with what is saved now. */
const open = () => import(`../client/src/audio.ts?${++n}`) as Promise<typeof import('../client/src/audio.ts')>;
beforeEach(() => { saved.clear(); heard = []; ways = []; mock.timers.reset(); mock.timers.enable({ apis: ['setInterval'] }); });

test('without anything saved, effects are on, music is off, and both are at full', async () => {
  const a = await open();
  assert.deepEqual([a.settings, a.volume], [{ sfx: true, music: false }, { sfx: 100, music: 100 }]);
  a.sfx.coin();
  assert.deepEqual(levels(), [1]);
});

test('every sound effect obeys its slider, and none the slider for the music', async () => {
  const a = await open();
  a.setVolume('sfx', 50);
  a.setVolume('music', 80);
  for (const [name, play] of Object.entries(a.sfx)) {
    heard = [];
    play();
    assert.ok(heard.length, name);
    assert.deepEqual(levels(), [0.25], name);
  }
  heard = []; a.footstep(); a.cricket();
  assert.ok(heard.length > 2);
  assert.deepEqual(levels(), [0.25]);
});

test('music and effects already sounding follow their sliders and buttons at once', async () => {
  saved.set('rq.music', '1');
  const a = await open();
  a.applyMusic();
  mock.timers.tick(270);
  assert.ok(heard.length);
  a.setVolume('music', 50);
  assert.deepEqual(levels(), [0.25]);
  a.toggle('music');
  assert.deepEqual(levels(), [0]);
  heard = []; mock.timers.tick(2000);
  assert.deepEqual(heard, []);
  a.sfx.timeUp();
  assert.deepEqual(levels(), [1]);
  a.toggle('sfx');
  assert.deepEqual(levels(), [0]);
  heard = []; a.sfx.timeUp(); a.footstep();
  assert.deepEqual(heard, []);
});

test('levels are kept apart from on and off, and a slider all the way down is off', async () => {
  const a = await open();
  a.setVolume('sfx', 30); a.toggle('sfx');
  assert.deepEqual([saved.get('rq.sfx'), saved.get('rq.sfx.volume')], ['0', '30']);
  let b = await open();
  assert.deepEqual([b.settings.sfx, b.volume.sfx], [false, 30]);
  b.toggle('sfx');
  assert.deepEqual([b.settings.sfx, b.volume.sfx], [true, 30]);
  b.setVolume('sfx', 0);
  assert.equal(saved.get('rq.sfx'), '0');
  b = await open();
  b.toggle('sfx');
  assert.deepEqual([b.settings.sfx, b.volume.sfx], [true, 50], 'turning it on is always heard');
  b.setVolume('music', 40);
  assert.equal(saved.get('rq.music'), '1', 'moving a slider turns its sound on');
  for (const bad of ['', 'loud', '-3', '900']) { saved.set('rq.sfx.volume', bad); assert.equal((await open()).volume.sfx, 100, bad); }
});

test('a window that was taken over makes no sound, whatever its sliders say, and keeps them when it is back', async () => {
  saved.set('rq.music', '1');
  const a = await open();
  a.setVolume('sfx', 50); a.applyMusic(); a.sfx.coin();
  a.hush(true);
  assert.ok(ways[0].closed);
  heard = [];
  a.setVolume('sfx', 70); a.setVolume('music', 70); a.sfx.timeUp(); a.footstep(); mock.timers.tick(2000);
  assert.deepEqual([heard, ways.length], [[], 1]);
  a.hush(false); a.sfx.coin();
  assert.equal(ways.length, 2);
  assert.deepEqual(levels().map((v) => v.toFixed(2)), ['0.49']);
});
