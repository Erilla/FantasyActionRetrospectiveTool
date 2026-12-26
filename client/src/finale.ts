// The finale: when things happen in it, and the pledged quests that fly at the dragon. The server decides the steps.
import { INK } from './sprites';
import type { FinaleView } from '../../shared/types';

type Ctx = CanvasRenderingContext2D;

/** When each of `n` quests appears and when it strikes, in seconds, in a step that lasts `of`: the more there are, the closer together. */
export function flights(n: number, of: number): { from: number; to: number }[] {
  const first = 0.15, end = of - 0.2;
  const life = n === 1 ? end - first : Math.min(end - first, Math.max(1.3, 2.5 - n * 0.06));
  return Array.from({ length: n }, (_, i) => {
    const from = first + (n > 1 ? (i / (n - 1)) * (end - first - life) : 0);
    return { from, to: from + life };
  });
}

/** What the quests leave of the dragon between them, when there are any. */
const LEFT = 0.4;
/** How much of its health the dragon has, from 1 to 0: every quest that has landed took its share, and every hero takes one of the rest. */
export function health(f: Pick<FinaleView, 'step' | 'quests' | 'struck'>, landed: number, here: number) {
  const n = f.quests.length;
  if (f.step === 'rise') return 1;
  if (f.step === 'quests') return 1 - (1 - LEFT) * Math.min(1, landed / n);
  if (f.step === 'blows') return (n ? LEFT : 1) * (1 - f.struck.length / Math.max(1, here, f.struck.length));
  return 0;
}

export interface Box { left: number; top: number; right: number; bottom: number }
/**
 * What is left of a screen of `w` by `h` for the quests, between the boxes at the top and at the bottom of it: all of its
 * width where there is height enough for two of them, or else the space between the boxes at both sides.
 */
export function clear(upper: Box[], lower: Box[], w: number, h: number, dragon: Box, tall: number): Box {
  const between = (up: Box[], low: Box[]) => ({ top: Math.max(0, ...up.map((b) => b.bottom)) + 8, bottom: Math.min(h, ...low.map((b) => b.top)) - 8 });
  const strip = between(upper, lower);
  if (strip.bottom - strip.top >= tall * 2) return { ...strip, left: 10, right: w - 10 };
  const middle = (b: Box) => b.left < w / 2 && b.right > w / 2, { top, bottom } = between(upper.filter(middle), lower.filter(middle));
  const across = upper.filter((b) => b.bottom > Math.max(top, dragon.top - tall));
  return {
    top, bottom,
    left: Math.max(0, ...across.filter((b) => b.right <= w / 2).map((b) => b.right)) + 10,
    right: Math.min(w, ...across.filter((b) => b.left >= w / 2).map((b) => b.left)) - 10,
  };
}
/** A place where a quest shows its words: the middle of it, and which way it comes in from. */
export interface Lane { x: number; y: number; w: number; from: number }
/**
 * Where the quests line up, in the `free` part of the screen: at both sides of the dragon, or above and below it where
 * the screen is too narrow for that. Each is `tall` pixels. They are taken in turn.
 */
export function lanes(free: Box, dragon: Box, tall: number, widest: number): Lane[] {
  const out: Lane[] = [], middle = (dragon.left + dragon.right) / 2;
  const side = Math.min(dragon.left - free.left, free.right - dragon.right) - 8;
  if (side >= 150) {
    const w = Math.min(widest, side), centre = (Math.max(free.top, dragon.top) + Math.min(free.bottom, dragon.bottom)) / 2;
    const rows = Math.max(1, Math.min(4, Math.floor((free.bottom - free.top) / tall)));
    // From the middle outwards, so that a few of them stand by its head and not in a corner.
    for (const row of [0, 1, -1, 2].slice(0, rows)) for (const s of [-1, 1]) {
      const y = Math.max(free.top + tall / 2, Math.min(free.bottom - tall / 2, centre + (row - 0.5) * tall));
      out.push({ x: s < 0 ? dragon.left - 8 - w / 2 : dragon.right + 8 + w / 2, y, w, from: s });
    }
    return out;
  }
  const w = Math.min(widest, free.right - free.left), over = Math.floor((dragon.top - free.top) / tall), under = Math.floor((free.bottom - dragon.bottom) / tall);
  for (let k = 0; k < Math.max(1, over, under); k++) {
    if (k < Math.max(1, over)) out.push({ x: middle, y: dragon.top - (k + 0.5) * tall, w, from: -1 });
    if (k < under) out.push({ x: middle, y: dragon.bottom + (k + 0.5) * tall, w, from: 1 });
  }
  return out;
}

/** Draws a quest in its lane, `t` seconds after it appeared and `left` before it strikes at (tx, ty). When `calm`, it only shows and fades. */
export function drawQuest(g: Ctx, lines: string[], lane: Lane, line: number, t: number, left: number, [tx, ty]: [number, number], calm: boolean) {
  const DASH = 0.28;
  const dash = calm ? 0 : Math.max(0, 1 - left / DASH) ** 2, slide = calm ? 0 : Math.max(0, 1 - t / 0.2);
  const x = lane.x + (tx - lane.x) * dash + lane.from * slide * 40, y = lane.y + (ty - lane.y) * dash, size = 1 - dash * 0.6;
  const w = Math.max(...lines.map((l) => g.measureText(l).width)) + 24, h = lines.length * line + 12;
  g.save();
  g.globalAlpha = Math.max(0, Math.min(1, t / 0.2, calm ? left / 0.3 : 1));
  g.translate(Math.round(x), Math.round(y));
  g.scale(size, size);
  g.translate(-Math.round(w / 2), -Math.round(h / 2));
  for (const [grow, colour] of [[3, INK], [1, '#ffd54a'], [-1, '#fff6dc']] as const) { g.fillStyle = colour; g.fillRect(-grow, -grow, w + grow * 2, h + grow * 2); }
  g.fillStyle = '#3a1f10';
  g.textAlign = 'center';
  g.textBaseline = 'top';
  lines.forEach((l, i) => g.fillText(l, w / 2, 7 + i * line));
  g.restore();
}
