// The group photo: the whole party lined up in the arena, as a picture to keep.
import type { RoomView } from '../../shared/types';
import { INK, blit, brazierSprite, disc, drawChicken, drawHero, drawPartyHat, hash, pillarSprite, treeSprite } from './sprites';
import { drawLevelBadge, levelBadgeWidth, outlined } from './tags';
import { arenaFloor } from './world';

export interface Photo { canvas: HTMLCanvasElement; names: string[] }
/** All that the photo is told: nothing of the cards, the votes or anything else in the realm. */
export type Party = Pick<RoomView, 'code' | 'conga'> & { players: Pick<RoomView['players'][number], 'id' | 'name' | 'cls' | 'level' | 'cultist' | 'crown' | 'chicken' | 'greyHat'>[] };

const FONT = '"Press Start 2P", monospace';
const WIDTH = 1600, MARGIN = 50;
/** The sign at the top, and the room left under the last row. */
const HEAD = 170, FOOT = 26;
/** How tall a hero is with a hat on, in the world's pixels. */
const TALL = 31;
/** How big to draw the heroes, and the letters of their names: the biggest that fit. */
const SIZES = [[9, 32], [8, 32], [8, 24], [7, 24], [6, 24], [6, 16], [5, 16], [4, 16], [3, 16]];

/** A name over two lines, as even as its spaces allow, or in one where that is no shorter. */
export function split(name: string): string[] {
  const words = name.split(' ');
  let best = [name];
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    if (Math.max(...lines.map((l) => l.length)) < Math.max(...best.map((l) => l.length))) best = lines;
  }
  return best;
}

export interface Lineup { scale: number; letters: number; folded: boolean; height: number; rows: { y: number; xs: number[] }[] }
/**
 * Lines the party up: `widest(letters, folded)` is how wide the widest name is in letters that size, over two
 * lines or in one, and `badge` how many quarters of a letter the widest level takes, at a hero's side. No two names or heroes meet, the rows are as even as can be with the fuller ones in front,
 * and `y` is where a row's feet are.
 */
export function lineup(n: number, widest: (letters: number, folded: boolean) => number, badge = 11): Lineup {
  const most = n <= 8 ? 900 : n <= 15 ? 1200 : 1450;
  const ways = SIZES.flatMap(([scale, letters]) => [false, true].map((folded) => {
    const cell = Math.max(widest(letters, folded), 24 * scale + (badge * letters) / 4) + 16;
    const cols = Math.min(n, Math.max(1, Math.floor((WIDTH - 2 * MARGIN) / cell)));
    const count = Math.ceil(n / cols), pitch = TALL * scale + tagHeight(letters, folded) + 16;
    return { scale, letters, folded, cell, count, pitch, needs: HEAD + count * pitch + FOOT };
  }));
  const { scale, letters, folded, cell, count, pitch, needs } = ways.find((w) => w.needs <= most) ?? ways.at(-1)!;
  // a small party stands in the middle of the floor, not at its top edge
  const height = Math.max(900, Math.ceil(needs)), slack = (height - needs) * 0.6;
  const wide = Math.min((WIDTH - 2 * MARGIN) / Math.ceil(n / count), cell * 1.25);
  const rows = Array.from({ length: count }, (_, r) => {
    const size = Math.floor((n + r) / count);
    return { y: Math.round(HEAD + slack + r * pitch + TALL * scale), xs: Array.from({ length: size }, (_, c) => Math.round(WIDTH / 2 + (c - (size - 1) / 2) * wide)) };
  });
  return { scale, letters, folded, height, rows };
}

const LINE = 1.4;
/** How much room a name takes under a hero. */
const tagHeight = (letters: number, folded: boolean) => Math.ceil(letters * (folded ? 1 + LINE : 1)) + 14;

/** Today in words, by this device's own clock. */
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

/**
 * Loads the pieces of the font that these words need: it comes in one for each script, and until a piece is here its
 * letters are drawn in another font. A photo is painted only once, so it waits, but not for ever.
 */
const fontsFor = (words: string[]) => Promise.race([
  Promise.all(words.map((w) => document.fonts.load(`16px ${FONT}`, w).catch(() => []))),
  new Promise((done) => setTimeout(done, 5000)),
]);

export async function groupPhoto({ code, conga, players }: Party): Promise<Photo> {
  const title = `THE PARTY OF ${code}`, date = today();
  await fontsFor([title + date, ...players.map((p) => p.name)]);
  const [, ruler] = canvasOf(1, 1);
  const lines = (p: Party['players'][number], folded: boolean) => (folded ? split(p.name) : [p.name]);
  const widest = (letters: number, folded: boolean) => {
    ruler.font = `${letters}px ${FONT}`;
    return Math.max(...players.flatMap((p) => lines(p, folded).map((l) => ruler.measureText(l).width))) + 4;
  };
  const { scale, letters, folded, height, rows } = lineup(players.length, widest, Math.max(...players.map((p) => levelBadgeWidth(p.level))));

  // The scene is painted small, at the size of the world, and then enlarged, so that every pixel of it is as big.
  const w = Math.ceil(WIDTH / scale), h = Math.ceil(height / scale);
  const [scene, s] = canvasOf(w, h);
  backdrop(s, w, h, Math.round((HEAD + 40) / scale));
  const places = rows.flatMap((r) => r.xs.map((x) => ({ x, y: r.y })));
  players.forEach((p, i) => {
    const x = Math.round(places[i].x / scale), y = Math.round(places[i].y / scale), line = conga.indexOf(p.id);
    // one in three raises a weapon
    const cheer = i % 3 === 1;
    if (p.chicken) drawChicken(s, x, y, 0, false, 0, cheer, p.crown);
    else drawHero(s, x, y, p.cls, 0, false, 0, cheer, hash(p.name), p.cultist, p.crown, p.greyHat);
    if (line >= 0 && !p.crown && !p.greyHat && !p.chicken) drawPartyHat(s, x, y, 0, line);
  });
  const [canvas, g] = canvasOf(WIDTH, height);
  g.drawImage(scene, 0, 0, w * scale, h * scale);
  g.font = `${letters}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  players.forEach((p, i) => {
    const { x, y } = places[i], s = letters / 4;
    drawLevelBadge(g, p.level, Math.round(x - 12 * scale - levelBadgeWidth(p.level) * s), Math.round(y - 5 * s), s);
    lines(p, folded).forEach((l, k) => outlined(g, l, x, Math.round(y + scale + 12 + letters * (0.5 + k * LINE)), '#ffffff'));
  });
  drawTitle(g, title, date);
  return { canvas, names: players.map((p) => p.name) };
}

/** The arena on a fine day: its floor, with pillars, braziers and trees along the far side. */
function backdrop(g: CanvasRenderingContext2D, w: number, h: number, edge: number) {
  g.fillStyle = '#3f8f3a';
  g.fillRect(0, 0, w, edge);
  const inset = 16, tw = Math.max(16, arenaFloor.width - inset * 2), th = Math.max(16, arenaFloor.height - inset * 2);
  for (let y = edge; y < h; y += th) for (let x = 0; x < w; x += tw) g.drawImage(arenaFloor, inset, inset, tw, th, x, y, tw, th);
  // two rows of trees, the nearer one between the others
  for (const [row, up] of [[0, 14], [1, 3]]) for (let x = row * 14, k = row; x < w + 20; x += 28, k++) blit(g, treeSprite([0, 6, 1, 3, 2, 7, 4][(k * 3 + row) % 7]), x, edge - up);
  g.fillStyle = INK; g.fillRect(0, edge - 1, w, 1);
  g.fillStyle = '#e2def0'; g.fillRect(0, edge, w, 1);
  g.fillStyle = 'rgba(40,24,50,.18)'; g.fillRect(0, edge + 1, w, 3);
  for (const side of [-1, 1]) {
    const at = (d: number) => Math.round(w / 2 + side * (w / 2 - d));
    blit(g, pillarSprite(side < 0 ? '#c0392b' : '#3f6fb8'), at(10), edge + 8);
    const x = at(28), y = edge + 9;
    blit(g, brazierSprite(), x, y);
    disc(g, x, y - 17, 4.5, 6, '#e8501c'); disc(g, x, y - 16, 3, 4, '#ffb02e'); disc(g, x, y - 15, 1.5, 2, '#fff2a0');
  }
}

/** A wooden sign with the realm's code and the date. */
function drawTitle(g: CanvasRenderingContext2D, title: string, date: string) {
  const s = 5, rect = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  let size = 32;
  g.font = `${size}px ${FONT}`;
  for (const smaller of [24, 16]) if (g.measureText(title).width > WIDTH - 260) { size = smaller; g.font = `${size}px ${FONT}`; }
  const w = Math.ceil(Math.max(g.measureText(title).width, 420)) + 80, h = 124, x = Math.round((WIDTH - w) / 2), y = 22;
  rect(INK, x, y, w, h);
  rect('#c9772f', x + s, y + s, w - 2 * s, h - 2 * s);
  rect('#e09a50', x + s, y + s, w - 2 * s, s);
  rect('#a35a1e', x + s, y + h - 2 * s, w - 2 * s, s);
  rect('#f8e2ab', x + 3 * s, y + 68, w - 6 * s, 38);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = INK; g.fillText(title, WIDTH / 2 + 4, y + 43);
  g.fillStyle = '#fff2cc'; g.fillText(title, WIDTH / 2, y + 39);
  g.font = `16px ${FONT}`;
  g.fillStyle = '#3a1f10'; g.fillText(date, WIDTH / 2, y + 88);
}
