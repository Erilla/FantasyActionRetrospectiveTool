import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { saved } from './page.ts';

/** The system's wish for less movement, and whoever listens for another tab's changes. */
const system = { matches: false, heard: [] as (() => void)[], addEventListener(_: string, fn: () => void) { this.heard.push(fn); } };
const tabs: ((e: { key: string | null }) => void)[] = [];
Object.assign(globalThis, {
  matchMedia: () => system,
  addEventListener: (name: string, fn: (e: { key: string | null }) => void) => { if (name === 'storage') tabs.push(fn); },
});
saved.set('rq.calm', 'maybe'); saved.set('rq.text', 'constructor'); saved.set('rq.battery', '{"on":true}');
const { due, onPrefs, prefs, setBattery, setCalm, setText } = await import('../client/src/prefs.ts');

const wish = (less: boolean) => { system.matches = less; for (const fn of system.heard) fn(); };
/** Another tab saves something, or clears everything. */
const elsewhere = (key: string | null, value?: string) => { if (key === null) saved.clear(); else if (value === undefined) saved.delete(key); else saved.set(key, value); for (const fn of tabs) fn({ key }); };

test('nonsense in the storage counts as never chosen', () => {
  assert.deepEqual({ ...prefs }, { calm: false, text: 'normal', battery: false });
});

test('calm mode follows the system until the player chooses, and then their choice wins either way', () => {
  elsewhere(null);
  wish(true);
  assert.equal(prefs.calm, true);
  wish(false);
  assert.equal(prefs.calm, false);
  setCalm(true);
  assert.deepEqual([prefs.calm, saved.get('rq.calm')], [true, '1']);
  wish(true); setCalm(false);
  assert.deepEqual([prefs.calm, saved.get('rq.calm')], [false, '0'], 'against the wish of the system');
  wish(false); wish(true);
  assert.equal(prefs.calm, false);
});

test('a change in another tab holds here at once, and saves nothing back', () => {
  let told = 0;
  onPrefs(() => { told++; });
  elsewhere('rq.text', 'huge'); elsewhere('rq.calm', '1'); elsewhere('rq.battery', '1');
  assert.deepEqual({ ...prefs }, { calm: true, text: 'huge', battery: true });
  assert.equal(told, 3);
  elsewhere('rq.name', 'Ada');
  assert.equal(told, 3, 'nothing to do with the settings');
  wish(false);
  elsewhere(null);
  assert.deepEqual({ ...prefs }, { calm: false, text: 'normal', battery: false });
  assert.equal(saved.size, 0);
});

test('with storage blocked the choices still hold for as long as the page is open', () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  setText('large'); setCalm(true); setBattery(true);
  assert.deepEqual({ ...prefs }, { calm: true, text: 'large', battery: true });
  Object.defineProperty(globalThis, 'localStorage', was);
});

/** The gaps between pictures on a screen that asks for `hz` a second, with its clock off by up to `jitter` ms. */
function gaps(hz: number, jitter = 0) {
  const out: number[] = [];
  let last = 0;
  for (let i = 1; i < hz * 4; i++) {
    const now = (i * 1000) / hz + (i % 3 - 1) * jitter;
    if (due(now - last)) { out.push(Math.round(((now - last) * hz) / 1000)); last = now; }
  }
  return out;
}
beforeEach(() => setBattery(false));
test('saving the battery draws at most 30 pictures a second, evenly, on any screen', () => {
  for (const hz of [60, 144]) assert.ok(gaps(hz).every((n) => n === 1), 'without it, every turn of the screen');
  setBattery(true);
  for (const [hz, every] of [[30, 1], [50, 2], [59.94, 2], [60, 2], [75, 3], [90, 3], [120, 4], [144, 5], [165, 6], [170, 6], [240, 8]]) {
    for (const jitter of [0, 0.5]) assert.deepEqual([...new Set(gaps(hz, jitter))], [every], `${hz} Hz`);
    assert.ok(hz / every <= 30 && hz / every >= 25, `${hz} Hz`);
  }
});
