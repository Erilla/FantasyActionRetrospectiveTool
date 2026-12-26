// The champion, the monster topic with the most points, wears a crown. The dragon of the finale is drawn here too.
import { DARK, GOLD, INK, blit, disc, drawGrave, headTop, shadow, sprite, unit } from './sprites';
import type { CardView } from '../../shared/types';

type Ctx = CanvasRenderingContext2D;

/**
 * The monster the party gave the most points, or null if nobody gave a monster any. Of those with as many, it is the
 * one the party meets first. The cards come in the same order to everyone, so everyone sees the same one.
 */
export function championOf(cards: Pick<CardView, 'id' | 'kind' | 'parentId' | 'score'>[]): string | null {
  let best: string | null = null, most = 0;
  for (const c of cards) if (c.kind === 'monster' && !c.parentId && (c.score ?? 0) > most) { best = c.id; most = c.score!; }
  return best;
}

/** A little bigger than the biggest pack, and its wings make it wider. */
export const DRAGON_SIZE = 4.5;
/** The box it is painted in, in units: `DRAGON_SIZE` pixels each in the arena. */
const BOX = { w: 20, h: 16 };
/** How long it takes to rise, how long it flinches from a blow, and how long it takes to fall, in seconds. */
export const RISE_TIME = 1.5, FLINCH_TIME = 0.22, FALL_TIME = 1.7;

/** `fallen` is `broken` without the crown, which has been knocked off. */
export type Pose = 'calm' | 'sway' | 'roar' | 'hurt' | 'broken' | 'fallen';
type Point = [number, number];

const HIDE = '#a32743', HIDE_DARK = '#661433', HIDE_LIGHT = '#e25a68', WING = '#4b2a78', WING_LIGHT = '#7a4db4', BONE = '#f6e8c8', EMBER = '#ffd24a';

function paint(g: Ctx, as: Pose, u: number) {
  const pose = as === 'fallen' ? 'broken' : as;
  const { R, D } = unit(g, u);
  /** A filled shape, painted row by row so that its edges stay pixels. */
  const poly = (points: Point[], colour: string) => {
    g.fillStyle = colour;
    const ys = points.map((p) => p[1] * u);
    for (let y = Math.floor(Math.min(...ys)); y < Math.max(...ys); y++) {
      const xs: number[] = [];
      points.forEach(([ax, ay], i) => {
        const [bx, by] = points[(i + 1) % points.length], at = (y + 0.5) / u;
        if (ay <= at !== by <= at) xs.push((ax + ((at - ay) / (by - ay)) * (bx - ax)) * u);
      });
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) g.fillRect(Math.round(xs[i]), y, Math.max(1, Math.round(xs[i + 1]) - Math.round(xs[i])), 1);
    }
  };
  /** Paints a shape and its mirror image. */
  const both = (points: Point[], colour: string) => { poly(points, colour); poly(points.map(([x, y]): Point => [20 - x, y]), colour); };
  const twice = (x: number, y: number, w: number, h: number, c: string) => { R(x, y, w, h, c); R(20 - x - w, y, w, h, c); };

  // wings, spread wide to roar and drooping when hurt
  const drop = pose === 'roar' ? -0.4 : pose === 'sway' ? 1.1 : pose === 'hurt' || pose === 'broken' ? 3 : 0;
  const tip: Point = [1.5, 0.9 + drop], ends: Point[] = [[0.1, 8.2 + drop * 0.8], [2.6, 9.6 + drop * 0.5], [5, 10.4 + drop * 0.3]];
  both([[7.6, 7.6], [5, 4.2 + drop * 0.6], tip, ends[0], [1.6, 7.9 + drop * 0.7], ends[1], [4, 9 + drop * 0.4], ends[2], [7.4, 10.6]], WING);
  for (const end of ends) both([[tip[0] + 0.1, tip[1] + 0.4], [tip[0] + 0.7, tip[1] + 0.4], [end[0] + 0.45, end[1] - 0.4], end], WING_LIGHT);
  both([[7.8, 7.2], [7.8, 8.2], [5, 5.1 + drop * 0.6], [tip[0], tip[1] + 0.8], [tip[0] - 0.3, tip[1] - 0.2], [5.1, 4 + drop * 0.6]], HIDE_DARK);
  both([[tip[0] - 0.3, tip[1] + 0.3], [tip[0] - 0.1, tip[1] - 0.9], [tip[0] + 0.6, tip[1] + 0.3]], BONE);

  // tail, then legs, body and belly
  D(15, 14.4, 2.6, 1.2, HIDE_DARK); poly([[16.4, 14.6], [18.4, 12.2], [17.6, 15.2]], HIDE_DARK); poly([[17.4, 12.9], [18.3, 10.9], [19.4, 12.8]], EMBER);
  D(10, 11.4, 4.4, 4.2, HIDE); D(12.4, 12, 2, 3.2, HIDE_DARK); D(11.6, 11.6, 2, 3.4, HIDE);
  D(6.8, 13.6, 2, 2, HIDE); D(13.2, 13.6, 2, 2, HIDE_DARK); D(12.9, 13.3, 1.7, 1.7, HIDE);
  D(10, 12.2, 2.3, 3.2, EMBER); for (const y of [10.4, 11.7, 13, 14.3]) R(7.8, y, 4.4, 0.35, '#c9822a');
  for (const x of [5.2, 6.6, 8]) twice(x, 15, 0.8, 0.9, BONE);
  twice(5.8, 9.6, 1.5, 2.6, HIDE_LIGHT); for (const x of [5.6, 6.4, 7.2]) twice(x, 12, 0.45, 0.9, BONE);

  // horns, head and snout
  both([[7.4, 5], [6.2, 4.6], [4.9, 3], [4.6, 1], [5.7, 2.5], [7.6, 3.6]], BONE);
  both([[6.6, 6.6], [4.6, 5.9], [6.8, 5.2]], HIDE_DARK);
  D(10, 5.8, 3.7, 2.9, HIDE); D(8.6, 4, 1.4, 0.7, HIDE_LIGHT); D(10, 7.7, 2.7, 1.7, HIDE_LIGHT); D(10, 7.4, 2.5, 1.4, HIDE);
  twice(8.6, 7, 0.6, 0.5, DARK);
  if (pose === 'roar' || pose === 'hurt' || pose === 'broken') {
    D(10, 9, 2.1, 1.5, DARK); D(10, 9.6, 1.2, 0.7, pose === 'roar' ? '#ff8a3c' : '#c03050');
    twice(8.2, 8.1, 0.6, 1.1, '#fff'); twice(9.2, 8, 0.5, 0.7, '#fff');
  } else {
    R(8, 8.7, 4, 0.45, DARK); twice(8.1, 8.8, 0.6, 1, '#fff');
  }
  if (pose === 'hurt' || pose === 'broken') {
    // screwed shut: > <
    both([[6.9, 4.6], [9, 5.5], [6.9, 6.5], [6.9, 6], [7.9, 5.5], [6.9, 5.1]], DARK);
  } else {
    both([[6.8, 4.4], [9.2, 5.5], [8.9, 6.4], [7.2, 6.1]], DARK); both([[7.2, 5], [8.9, 5.7], [8.7, 6.1], [7.5, 5.9]], pose === 'roar' ? '#ffffff' : '#ffe14a');
    twice(8.1, 5.4, 0.4, 0.7, '#d0342c');
  }
  if (as !== 'fallen') paintCrown(R);
  if (pose === 'broken') {
    // light breaks out through the cracks
    for (const [line, c] of [[1.1, '#ff9a3c'], [0.5, '#fffbe0']] as const) {
      for (const way of [[[10.4, 3.4], [9.4, 5.2], [10.6, 6.8], [9.5, 9.4], [10.8, 11.4], [9.6, 13.4], [10.4, 15.4]], [[9.6, 9.4], [7.6, 10.6], [6.2, 12.6], [6.4, 14.6]], [[10.8, 11.4], [12.6, 10.4], [13.8, 12.2]]] as Point[][]) {
        way.slice(1).forEach(([bx, by], i) => { const [ax, ay] = way[i]; poly([[ax - line / 2, ay], [ax + line / 2, ay], [bx + line / 2, by], [bx - line / 2, by]], c); });
      }
    }
  }
}

function paintCrown(R: (x: number, y: number, w: number, h: number, c: string) => void, x = 7.2, y = 0) {
  R(x, y + 1.6, 5.6, 1.5, GOLD); for (const dx of [0, 2.3, 4.6]) { R(x + dx, y + 0.5, 1, 1.4, GOLD); R(x + dx + 0.2, y, 0.6, 0.6, '#fff2a0'); }
  R(x, y + 1.6, 5.6, 0.45, '#fff2a0'); R(x + 2.4, y + 2.1, 0.8, 0.7, '#6fe0ff'); R(x + 0.8, y + 2.1, 0.6, 0.7, '#e0455a'); R(x + 4.2, y + 2.1, 0.6, 0.7, '#e0455a');
}

const picture = (pose: Pose, size: number, gloom = false) => sprite(`dragon|${pose}|${size}|${gloom}`, Math.round(BOX.w * size), Math.round(BOX.h * size), (c) => paint(c, pose, size), gloom ? '#3a0d1c' : INK, gloom ? '#1c0a18' : undefined);
const crown = (size: number) => sprite(`crown|${size}`, Math.round(5.6 * size), Math.round(3.1 * size), (c) => paintCrown(unit(c, size).R, 0));

/** Draws the dragon with its feet centred on (x, y). */
export function drawDragon(g: Ctx, x: number, y: number, pose: Pose = 'calm') {
  shadow(g, x, y, DRAGON_SIZE * 6);
  blit(g, picture(pose, DRAGON_SIZE), x, y);
}

/** The champion's crown, on a monster drawn by `drawMonster` at (x, y), `over` units above its head if it wears a hat as well. */
export function drawCrown(g: Ctx, id: string, x: number, y: number, size: number, over = 0) {
  blit(g, crown(size * 0.8), x, y - Math.round((15.6 - headTop(id) + over) * size));
}

/** The champion's grave, or the dragon's, which keeps the crown. */
export function drawChampionGrave(g: Ctx, x: number, y: number, size = 3) {
  drawGrave(g, x, y, size);
  blit(g, crown(size * 0.8), x, y - Math.round(11.4 * size));
}

/** Draws the part of a picture that is out of the ground: `out` is 0 for none of it, and 1 for all. */
function emerge(g: Ctx, img: HTMLCanvasElement, x: number, y: number, out: number) {
  const h = Math.round(img.height * Math.max(0, Math.min(1, out)));
  if (h) g.drawImage(img, 0, 0, img.width, h, Math.round(x - img.width / 2), Math.round(y) - h + 1, img.width, h);
}

/** The dragon comes up out of the rune circle, `t` seconds in: a shape with burning eyes, then itself, roaring. When `calm`, it only fades in. */
export function drawRise(g: Ctx, x: number, y: number, t: number, calm: boolean) {
  if (calm) {
    g.globalAlpha = Math.min(1, t / 0.8);
    drawDragon(g, x, y);
    g.globalAlpha = 1;
    return;
  }
  const k = Math.min(1, t / 0.9), out = 1 - (1 - k) ** 2;
  g.globalAlpha = Math.min(1, t * 4, (RISE_TIME - t) * 3);
  disc(g, x, y, 14 + k * 30, 5 + k * 11, 'rgba(120,20,40,.75)');
  disc(g, x, y, 9 + k * 24, 3 + k * 8, 'rgba(255,140,60,.55)');
  g.globalAlpha = 1;
  if (t > 0.95) { drawDragon(g, x, y, 'roar'); return; }
  const img = picture('calm', DRAGON_SIZE, true);
  emerge(g, img, x, y, out);
  const eyes = y - Math.round(img.height * out) + Math.round(5.8 * DRAGON_SIZE);
  if (eyes < y - 2) for (const side of [-1, 1]) disc(g, x + side * 1.9 * DRAGON_SIZE, eyes, 3, 2, '#ffe14a');
}

/** The dragon falls, `t` seconds in: light breaks out of it, it sinks away, and its crown lands on the grave. When `calm`, it only fades. */
export function drawFall(g: Ctx, x: number, y: number, t: number, calm: boolean) {
  const end = 0.6, k = Math.max(0, Math.min(1, (t - end) / 0.7));
  if (calm) {
    const gone = Math.min(1, t / 1.2);
    g.globalAlpha = gone; drawChampionGrave(g, x, y);
    g.globalAlpha = 1 - gone; drawDragon(g, x, y, 'broken');
    g.globalAlpha = 1;
    return;
  }
  if (k > 0.5) { g.globalAlpha = k * 2 - 1; drawGrave(g, x, y, 3); g.globalAlpha = 1; }
  if (k < 1) {
    shadow(g, x, y, DRAGON_SIZE * 6);
    emerge(g, picture(k ? 'fallen' : 'broken', DRAGON_SIZE), x + Math.round(Math.sin(t * 60) * 1.5), y, 1 - k * k);
  }
  if (!k) return;
  // the crown is thrown up, and comes down on the stone with a bounce
  const from = 62, to = Math.round(11.4 * 3), air = Math.min(1, (t - end) / 0.75), after = Math.max(0, t - end - 0.75);
  const up = air < 1 ? from + (to - from) * air + Math.sin(air * Math.PI) * 16 : to + Math.abs(Math.sin(after * 11)) * Math.max(0, 5 - after * 16);
  blit(g, crown(3 * 0.8), x, y - Math.round(up));
}
