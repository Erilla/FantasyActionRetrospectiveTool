import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { page } from './page.ts';

const { cardBeside, cardSpot, layoutFor, under, wordsRoom } = await import('../client/src/hud.ts');
const { toast } = await import('../client/src/ui.ts');

test('the boxes grow in steps with the window, and always keep enough room', () => {
  const at = (w: number, h: number) => { const l = layoutFor(w, h); return [l.ui, l.size]; };
  assert.deepEqual(at(2000, 850), [1.25, 'full']);
  assert.deepEqual(at(1920, 1080), [1.5, 'full']);
  assert.deepEqual(at(2560, 1440), [2, 'full']);
  assert.deepEqual(at(1280, 720), [1, 'full']);
  assert.deepEqual(at(1024, 768), [1, 'full']);
  assert.deepEqual(at(800, 640), [1, 'compact']);
  assert.deepEqual(at(390, 780), [1, 'phone']);
  assert.deepEqual(at(3000, 500), [1, 'full'], 'a low window has no room for bigger boxes');
  for (let w = 1000; w < 5000; w += 37) for (let h = 600; h < 2500; h += 41) {
    const l = layoutFor(w, h);
    if (l.ui > 1) assert.ok(l.w >= 1150 && l.h >= 640, `${w}x${h}`);
  }
  assert.equal(layoutFor(2560, 1440, false).ui, 1, 'a browser that cannot scale them leaves them as they are');
});

test('bigger words make the boxes bigger, as far as the window has room for it', () => {
  const at = (w: number, h: number, text: number) => { const l = layoutFor(w, h, true, text); return [Math.round(l.ui * 1000) / 1000, l.size, l.tight]; };
  assert.deepEqual([1.25, 1.5].map((t) => at(1850, 830, t)), [[1.563, 'full', false], [1.875, 'compact', false]]);
  assert.deepEqual([1.25, 1.5].map((t) => at(1280, 720, t)), [[1.25, 'full', false], [1.5, 'compact', false]]);
  assert.deepEqual([1.25, 1.5].map((t) => at(780, 390, t)), [[1, 'compact', true], [1, 'compact', true]], 'no room at all');
  for (let w = 320; w < 4000; w += 43) for (let h = 320; h < 2200; h += 37) {
    const [one, two, three] = [1, 1.25, 1.5].map((t) => layoutFor(w, h, true, t));
    assert.deepEqual(one, { ...layoutFor(w, h), tight: false });
    assert.ok(one.ui <= two.ui && two.ui <= three.ui, `${w}x${h}`);
    for (const l of [two, three]) if (l.ui > one.ui) assert.ok(l.w >= 330 && l.h >= 390, `${w}x${h}`);
    assert.equal(three.tight, three.ui < one.ui * 1.5 - 1e-9);
  }
  assert.deepEqual([layoutFor(1850, 830, false, 1.5).ui, layoutFor(1850, 830, false, 1.5).tight], [1, true]);
});

test('the style sheet is told which sizes the window is under', () => {
  assert.deepEqual(under({ w: 1000, h: 700 }), { under: '', low: '' });
  assert.deepEqual(under({ w: 759.5, h: 479 }), { under: '760 800 1000', low: '480 560 700' });
});

const view = { w: 1024, h: 768 }, card = { w: 430, h: 300 };
const left = { left: 10, top: 10, right: 282, bottom: 120 }, right = { left: 752, top: 10, right: 1014, bottom: 480 };

test('the topic card stands over the arena when nothing is in its way', () => {
  assert.deepEqual(cardSpot(card, { x: 500, y: 400 }, view, [left, right]), { x: 505, y: 400, above: 0 });
  assert.deepEqual(cardSpot(card, { x: 500, y: 700 }, view, [left, right]), { x: 500, y: 700, above: 0 });
});

test('the topic card stays between the boxes at the sides, wherever the arena is', () => {
  for (const x of [-900, 0, 400, 1024, 3000]) for (const y of [-500, 100, 320]) {
    const spot = cardSpot(card, { x, y }, view, [left, right]);
    assert.ok(spot.x - 215 >= left.right && spot.x + 215 <= right.left, `${x}, ${y}`);
    assert.ok(spot.y - 300 >= 0);
  }
});

test('the topic card goes below the boxes where there is no room between them, or one is in the middle', () => {
  const phone = { w: 390, h: 780 }, small = { w: 374, h: 300 };
  const boxes = [{ left: 10, top: 10, right: 210, bottom: 120 }, { left: 216, top: 10, right: 380, bottom: 60 }];
  const spot = cardSpot(small, { x: 200, y: 200 }, phone, boxes);
  assert.equal(spot.above, 120);
  assert.ok(spot.y - 300 >= 120);
  assert.equal(cardSpot(small, { x: 200, y: 600 }, phone, boxes).above, 120, 'the same lower down, or the camera would never come to rest');
  const middle = { left: 300, top: 10, right: 740, bottom: 90 };
  assert.ok(cardSpot(card, { x: 500, y: 320 }, view, [left, middle, right]).y - 300 >= 90);
});

test('on a phone on its side the topic card stands beside the arena', () => {
  assert.deepEqual([[780, 390], [844, 390], [600, 479], [999, 479]].map(([w, h]) => layoutFor(w, h).beside), [true, true, true, true]);
  assert.deepEqual([[599, 390], [1000, 390], [780, 480], [390, 780], [1280, 720]].map(([w, h]) => layoutFor(w, h).beside), [false, false, false, false, false]);
  const corners = (w: number) => [{ left: 10, top: 10, right: 218, bottom: 120 }, { left: w - 180, top: 10, right: w - 10, bottom: 62 }];
  assert.deepEqual(cardBeside(366, 120, { w: 780 }, corners(780)), { x: 409, from: 592, top: 8 }, 'between the corners');
  assert.deepEqual(cardBeside(340, 120, { w: 640 }, corners(640)), { x: 178, from: 348, top: 128 }, 'or below the left one');
  const banner = { left: 228, top: 10, right: 590, bottom: 50 };
  assert.equal(cardBeside(366, 120, { w: 780 }, [...corners(780), banner]).top, 58, 'below whatever is in the middle');
  for (let w = 600; w < 1000; w++) {
    const width = Math.min(430, Math.max(340, w - 414));
    for (const need of [120, 148]) assert.ok(cardBeside(width, need, { w }, corners(w)).from + need <= w, `${w}`);
  }
});

const shown = () => page.toasts.children.map((t) => t.textContent);
beforeEach(() => { mock.timers.reset(); mock.timers.enable({ apis: ['setTimeout'] }); page.toasts.replaceChildren(); });

test('two notices show at a time, and the rest wait their turn', () => {
  for (const n of ['one', 'two', 'three', 'four']) toast(n);
  assert.deepEqual(shown(), ['one', 'two']);
  mock.timers.tick(3300);
  assert.deepEqual(shown(), ['three', 'four']);
  mock.timers.tick(3300);
  assert.deepEqual(shown(), []);
});

test('in a rush old news is dropped, but never what has to be seen, and that goes first', () => {
  const kept = ['Too late: my long card', 'Not sent', 'Your quest is back', 'And another'];
  for (let i = 0; i < 6; i++) toast(`news ${i}`);
  for (const k of kept) toast(k, 10, true);
  for (let i = 6; i < 20; i++) toast(`news ${i}`);
  const seen = shown();
  assert.deepEqual(seen, ['news 0', 'news 1']);
  for (let i = 0; i < 400; i++) { mock.timers.tick(100); for (const t of shown()) if (!seen.includes(t)) seen.push(t); }
  assert.deepEqual(seen, ['news 0', 'news 1', ...kept, 'news 17', 'news 18', 'news 19']);
});

test('a notice said again starts over and does not pile up, showing or waiting', () => {
  for (const n of ['a', 'b', 'c', 'a', 'c']) toast(n);
  mock.timers.tick(3300);
  mock.timers.tick(3300);
  assert.deepEqual(shown(), []);
});

test("a topic's words leave room for the monster and your hero, but always show three lines", () => {
  const card = { h: 260, words: 140 };
  assert.equal(wordsRoom(card, { top: 134, bottom: 664 }, 230), 180, 'the rest of the card keeps its height');
  assert.equal(wordsRoom(card, { top: 100, bottom: 524 }, 230), 74);
  assert.equal(wordsRoom(card, { top: 160, bottom: 450 }, 230), 60, 'too little room for everything');
  assert.equal(wordsRoom({ h: 180, words: 60 }, { top: 134, bottom: 664 }, 230), 180, 'however tall they are now');
});
