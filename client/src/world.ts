import type { CardKind } from '../../shared/types';
import {
  barrelSprite, boardSprite, brazierSprite, bushSprite, crateSprite, cropSprite, disc, dummySprite, fenceSprite, goldSprite, gongSprite, haySprite,
  lampSprite, mushroomSprite, noticeSprite, pillarSprite, reedSprite, rockSprite, scarecrowSprite, skullsSprite, stalagmiteSprite, tavernSprite,
  treeSprite, wellSprite,
} from './sprites';

export const T = 16;
export const MW = 48;
export const MH = 34;

const enum G { Grass, Path, Sand, Cave, Stone, Water, Cobble, Dock, Soil }
const enum O {
  None, Tree, Rock, Cliff, Board, Fire, Bush, Pillar, Fence, Barrel, Lamp,
  Building, Crate, Hay, Palm, Gold, Stalagmite, Skulls, Scarecrow, Well, Brazier, Gong, Notice, Dummy,
}

const ground = new Uint8Array(MW * MH);
const objects = new Uint8Array(MW * MH);
const keepClear = new Uint8Array(MW * MH);
const at = (x: number, y: number) => y * MW + x;

export interface Zone { id: CardKind | 'arena'; x0: number; y0: number; x1: number; y1: number }
export const ZONES: Zone[] = [
  { id: 'treasure', x0: 5, y0: 5, x1: 16, y1: 13 },
  { id: 'monster', x0: 33, y0: 5, x1: 44, y1: 13 },
  { id: 'quest', x0: 18, y0: 27, x1: 29, y1: 30 },
  { id: 'arena', x0: 18, y0: 12, x1: 29, y1: 20 },
];
/** Where the current topic stands during the adventure. */
export const BOSS = { x: 24 * T, y: 15 * T + 8 };
export const BOARD = { x: 26 * T, y: 25 * T };
export const SPAWN = { x: 24 * T, y: 22 * T + 10 };
const FIRE = { x: 26, y: 22 };
/** Lamp posts around the square and its roads, in the order the server numbers them. */
const LAMPS: [number, number][] = [[22, 21], [25, 21], [22, 24], [25, 24], [16, 15], [31, 15]];
const GONG = { x: 20, y: 22 };
const NOTICE = { x: 19, y: 29 };
const DUMMY = { x: 15, y: 19 };
const WELL = { x: 32, y: 28 };
export const POND = { x: 22 * 16, y: 6 * 16 + 8 };
const TAVERN = { x0: 6, y0: 20, x1: 13, y1: 24 };
export const CHIMNEY = { x: 194, y: 292 };
/** Everything that burns: the campfire, the lair's torches and the arena's braziers. */
export const FLAMES: { x: number; y: number; sort: number; big: boolean }[] = [
  { x: FIRE.x * T + 8, y: FIRE.y * T + 9, sort: FIRE.y * T + 12, big: true },
  { x: 37 * T + 8, y: 14 * T + 5, sort: 15 * T, big: false },
  { x: 40 * T + 8, y: 14 * T + 5, sort: 15 * T, big: false },
  { x: 18 * T + 8, y: 16 * T + 2, sort: 16 * T + 14.1, big: false },
  { x: 29 * T + 8, y: 16 * T + 2, sort: 16 * T + 14.1, big: false },
];

/** Signposts that say what each place is for; (x, y) is where the posts meet the ground. */
export const SIGNS = [
  { x: 176, y: 78, title: 'TREASURE TROVE', sub: 'What went well?' },
  { x: 552, y: 254, title: 'MONSTER LAIR', sub: 'What went badly?' },
  { x: 308, y: 412, title: 'QUEST BOARD', sub: 'What should we start doing?' },
  { x: 384, y: 190, title: 'THE ARENA', sub: 'Topics are faced here' },
];

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function fill(layer: Uint8Array, v: number, x0: number, y0: number, x1: number, y1: number) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) layer[at(x, y)] = v;
}
const put = (v: O, ...tiles: [number, number][]) => { for (const [x, y] of tiles) objects[at(x, y)] = v; };

/** Small things underfoot that never block the way: crops, reeds and mushrooms. */
const decor: { x: number; y: number; kind: 'crop0' | 'crop1' | 'crop2' | 'reed' | 'shroom' | 'glow' }[] = [];

/** Something a hero can walk up to and press E at. `id` says what it is; `i` picks one of several (a lamp). */
export interface Spot { id: 'fire' | 'pond' | 'knock' | 'gong' | 'notice' | 'well' | 'dummy' | 'lamp' | 'crop'; x: number; y: number; r: number; verb: string; i?: number }
export const SPOTS: Spot[] = [];
/** Ripe crops that can be picked, by index; and where fireflies gather. */
export const CROPS: { x: number; y: number }[] = [];
export const GLOWS: { x: number; y: number }[] = [];

(function generate() {
  // the trove: a beach by the water
  fill(ground, G.Sand, 5, 5, 16, 13);
  fill(ground, G.Water, 2, 3, 4, 15);
  fill(ground, G.Dock, 3, 11, 4, 11);
  put(O.Barrel, [5, 5], [16, 5], [5, 13]);
  put(O.Crate, [16, 13]);
  put(O.Gold, [7, 5]);
  put(O.Palm, [6, 4], [15, 4], [4, 16]);

  // the lair: a cave floor walled in by cliffs
  fill(ground, G.Cave, 32, 3, 45, 14);
  for (let y = 3; y <= 14; y++) {
    for (let x = 32; x <= 45; x++) {
      const edge = x === 32 || x === 45 || y <= 4 || y === 14;
      if (edge && !(y === 14 && (x === 38 || x === 39))) objects[at(x, y)] = O.Cliff;
    }
  }
  put(O.Stalagmite, [33, 5], [44, 5], [33, 13], [44, 13]);
  put(O.Skulls, [35, 13]);
  decor.push({ x: 43 * T + 8, y: 13 * T + 12, kind: 'glow' }, { x: 37 * T + 4, y: 5 * T + 12, kind: 'glow' }, { x: 41 * T + 8, y: 5 * T + 10, kind: 'glow' });

  // the arena
  fill(ground, G.Stone, 18, 12, 29, 20);
  put(O.Pillar, [18, 12], [29, 12], [18, 20], [29, 20]);
  put(O.Brazier, [18, 16], [29, 16]);

  // roads
  fill(ground, G.Path, 10, 14, 11, 17);
  fill(ground, G.Path, 10, 16, 17, 17);
  fill(ground, G.Path, 30, 16, 39, 17);
  fill(ground, G.Path, 38, 15, 39, 17);
  fill(ground, G.Path, 23, 21, 24, 24);
  fill(ground, G.Path, 31, 18, 32, 25);
  fill(ground, G.Path, 9, 25, 10, 28);
  fill(ground, G.Path, 9, 27, 17, 28);

  // the quest board's plaza
  fill(ground, G.Cobble, 18, 25, 29, 30);
  fill(objects, O.Board, 26, 25, 29, 26);
  put(O.Fence, [17, 26], [17, 29], [17, 30], [30, 26], [30, 27], [30, 28], [30, 29], [30, 30]);
  put(O.Lamp, ...LAMPS);
  put(O.Gong, [GONG.x, GONG.y]);
  put(O.Notice, [NOTICE.x, NOTICE.y]);
  put(O.Dummy, [DUMMY.x, DUMMY.y]);
  objects[at(FIRE.x, FIRE.y)] = O.Fire;

  // the tavern
  fill(objects, O.Building, TAVERN.x0, TAVERN.y0, TAVERN.x1, TAVERN.y1);
  put(O.Barrel, [14, 24], [5, 24]);
  put(O.Crate, [14, 23]);
  put(O.Hay, [5, 22], [15, 21]);

  // the farm plot
  fill(ground, G.Soil, 34, 21, 42, 27);
  for (let x = 33; x <= 43; x++) put(O.Fence, [x, 20], [x, 28]);
  for (let y = 21; y <= 27; y++) { if (y !== 24 && y !== 25) put(O.Fence, [33, y]); put(O.Fence, [43, y]); }
  ground[at(33, 24)] = ground[at(33, 25)] = G.Path;
  put(O.Scarecrow, [38, 24]);
  put(O.Well, [WELL.x, WELL.y]);
  for (let y = 21; y <= 27; y++) {
    if (y === 24) continue;
    for (let x = 34; x <= 42; x++) decor.push({ x: x * T + 8, y: y * T + 13, kind: y < 23 ? 'crop0' : y < 26 ? 'crop1' : 'crop2' });
  }

  // a pond north of the arena
  fill(ground, G.Water, 20, 5, 23, 7);
  ground[at(20, 5)] = ground[at(23, 7)] = G.Grass;
  for (const [x, y] of [[19, 6], [24, 6], [21, 8], [20, 4], [24, 5]]) decor.push({ x: x * T + 8, y: y * T + 14, kind: 'reed' });
  for (const [x, y] of [[2, 16], [5, 15], [5, 3]]) decor.push({ x: x * T + 10, y: y * T + 10, kind: 'reed' });

  fill(keepClear, 1, 8, 2, 13, 4);
  fill(keepClear, 1, 30, 15, 45, 15);
  fill(keepClear, 1, 40, 16, 43, 17);
  fill(keepClear, 1, 21, 9, 26, 11);
  fill(keepClear, 1, 21, 21, 28, 24);
  fill(keepClear, 1, 5, 25, 15, 26);
  fill(keepClear, 1, 18, 4, 25, 8);

  const r = rng(20240607);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const i = at(x, y);
      if (x < 2 || y < 2 || x >= MW - 2 || y >= MH - 2) { objects[i] = O.Tree; ground[i] = G.Grass; continue; }
      const n = r();
      if (ground[i] !== G.Grass || objects[i] !== O.None) continue;
      if (keepClear[i]) { if (n > 0.9) decor.push({ x: x * T + 8, y: y * T + 12, kind: 'shroom' }); continue; }
      if (n < 0.075) objects[i] = O.Tree;
      else if (n < 0.1) objects[i] = O.Bush;
      else if (n < 0.115) objects[i] = O.Rock;
      else if (n > 0.975) decor.push({ x: x * T + 8, y: y * T + 12, kind: 'shroom' });
    }
  }
  for (const d of decor) if (d.kind === 'crop2') CROPS.push({ x: d.x, y: d.y });
  for (const d of decor) if (d.kind === 'glow') GLOWS.push({ x: d.x, y: d.y - 4 });
  GLOWS.push({ x: 3 * T, y: 30 * T }, { x: 45 * T, y: 22 * T }, { x: 14 * T, y: 31 * T });

  const foot = (x: number, y: number) => ({ x: x * T + 8, y: y * T + 14 });
  SPOTS.push(
    { id: 'fire', x: FIRE.x * T + 8, y: FIRE.y * T + 10, r: 26, verb: 'toss a log on the fire' },
    { id: 'pond', x: POND.x, y: POND.y, r: 54, verb: 'skip a stone' },
    { id: 'knock', x: ((TAVERN.x0 + TAVERN.x1 + 1) / 2) * T, y: (TAVERN.y1 + 1) * T + 6, r: 18, verb: 'knock on the door' },
    { id: 'gong', ...foot(GONG.x, GONG.y), r: 22, verb: 'ring the gong' },
    { id: 'notice', ...foot(NOTICE.x, NOTICE.y), r: 22, verb: 'read the quest log' },
    { id: 'well', ...foot(WELL.x, WELL.y), r: 26, verb: 'drop a mood stone in the well' },
    { id: 'dummy', ...foot(DUMMY.x, DUMMY.y), r: 26, verb: 'train on the dummy' },
    ...LAMPS.map(([x, y], i) => ({ id: 'lamp' as const, ...foot(x, y), r: 16, verb: 'light the lamp', i })),
  );
})();

export function solidTile(tx: number, ty: number) {
  if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return true;
  return ground[at(tx, ty)] === G.Water || objects[at(tx, ty)] !== O.None;
}

/** Collision test for a hero whose feet are centred on (x, y). */
export function blocked(x: number, y: number) {
  const x0 = Math.floor((x - 4) / T), x1 = Math.floor((x + 3) / T);
  const y0 = Math.floor((y - 3) / T), y1 = Math.floor(y / T);
  return solidTile(x0, y0) || solidTile(x1, y0) || solidTile(x0, y1) || solidTile(x1, y1);
}

export function zoneAt(x: number, y: number): Zone | null {
  const tx = Math.floor(x / T), ty = Math.floor(y / T);
  return ZONES.find((z) => tx >= z.x0 && tx <= z.x1 && ty >= z.y0 && ty <= z.y1) ?? null;
}

/** Where the i-th treasure chest or monster stands in its zone. */
export function slotPos(kind: CardKind, i: number): [number, number] {
  const base = kind === 'treasure' ? 6 : 34;
  const col = i % 6, row = Math.floor(i / 6) % 4, wrap = Math.floor(i / 24);
  return [(base + col * 2) * T + 8 + wrap * 5, (6 + row * 2) * T + 12 + wrap * 3];
}

/** Breadth-first route between two pixel positions, as tile-centre waypoints. */
export function findPath(fx: number, fy: number, tx: number, ty: number): [number, number][] {
  const sx = Math.floor(fx / T), sy = Math.floor(fy / T);
  const gx = Math.floor(tx / T), gy = Math.floor(ty / T);
  if (solidTile(gx, gy) || (sx === gx && sy === gy)) return [];
  const prev = new Int32Array(MW * MH).fill(-1);
  const queue = [at(sx, sy)];
  prev[at(sx, sy)] = at(sx, sy);
  for (let q = 0; q < queue.length; q++) {
    const cur = queue[q];
    if (cur === at(gx, gy)) break;
    const cx = cur % MW, cy = Math.floor(cur / MW);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (solidTile(nx, ny) || prev[at(nx, ny)] !== -1) continue;
      prev[at(nx, ny)] = cur;
      queue.push(at(nx, ny));
    }
  }
  if (prev[at(gx, gy)] === -1) return [];
  const out: [number, number][] = [];
  for (let cur = at(gx, gy); cur !== at(sx, sy); cur = prev[cur]) {
    out.push([(cur % MW) * T + 8, Math.floor(cur / MW) * T + 10]);
  }
  return out.reverse();
}

export const WATER: [number, number][] = [];
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (ground[at(x, y)] === G.Water) WATER.push([x, y]);

/** Pin position on the quest board for the i-th proposed quest. */
export function boardPin(i: number): [number, number] {
  return [BOARD.x + 5 + (i % 9) * 6.5, BOARD.y + 3 + (Math.floor(i / 9) % 2) * 9];
}

// ---------- scenery that is depth-sorted with the heroes ----------

/** `sway` marks scenery that moves: plants rustle as heroes pass, a lamp can be lit, a crop picked. `i` numbers lamps and crops. */
export interface Prop { x: number; y: number; img: HTMLCanvasElement; shadow?: number; sway?: 'shroom' | 'crop' | 'reed' | 'lamp' | 'gong' | 'dummy'; i?: number }

export function buildProps(): Prop[] {
  const props: Prop[] = [];
  const r = rng(99);
  const isFence = (x: number, y: number) => x >= 0 && y >= 0 && x < MW && y < MH && objects[at(x, y)] === O.Fence;
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const cx = x * T + 8, base = y * T + 14;
      const n = r();
      const border = x < 2 || y < 2 || x >= MW - 2 || y >= MH - 2;
      switch (objects[at(x, y)]) {
        case O.Tree: {
          const v = n < 0.2 ? 0 : n < 0.38 ? 1 : n < 0.52 ? 2 : n < 0.58 ? 3 : n < 0.64 ? 4 : n < 0.72 ? (border ? 0 : 5) : n < 0.87 ? 6 : 7;
          props.push({ x: cx + Math.round(n * 40) % 5 - 2, y: base, img: treeSprite(v), shadow: v === 5 ? 15 : 11 });
          break;
        }
        case O.Palm: props.push({ x: cx, y: base, img: treeSprite(8), shadow: 8 }); break;
        case O.Bush: props.push({ x: cx, y: base, img: bushSprite(Math.floor(n * 3)), shadow: 8 }); break;
        case O.Rock: props.push({ x: cx, y: base, img: rockSprite(n < 0.5 ? 0 : 1), shadow: 8 }); break;
        case O.Barrel: props.push({ x: cx, y: base, img: barrelSprite(), shadow: 6 }); break;
        case O.Crate: props.push({ x: cx, y: base, img: crateSprite(), shadow: 7 }); break;
        case O.Hay: props.push({ x: cx, y: base, img: haySprite(), shadow: 8 }); break;
        case O.Lamp: props.push({ x: cx, y: base, img: lampSprite(false), shadow: 4, sway: 'lamp', i: LAMPS.findIndex(([lx, ly]) => lx === x && ly === y) }); break;
        case O.Gong: props.push({ x: cx, y: base, img: gongSprite(), shadow: 9, sway: 'gong' }); break;
        case O.Notice: props.push({ x: cx, y: base, img: noticeSprite(), shadow: 9 }); break;
        case O.Dummy: props.push({ x: cx, y: base, img: dummySprite(), shadow: 6, sway: 'dummy' }); break;
        case O.Pillar: props.push({ x: cx, y: base, img: pillarSprite(x < 24 ? '#c0392b' : '#3f6fb8'), shadow: 8 }); break;
        case O.Brazier: props.push({ x: cx, y: base, img: brazierSprite(), shadow: 6 }); break;
        case O.Gold: props.push({ x: cx + 4, y: base, img: goldSprite(), shadow: 16 }); break;
        case O.Stalagmite: props.push({ x: cx, y: base, img: stalagmiteSprite(n < 0.5 ? 0 : 1), shadow: 5 }); break;
        case O.Skulls: props.push({ x: cx, y: base, img: skullsSprite(), shadow: 8 }); break;
        case O.Scarecrow: props.push({ x: cx, y: base, img: scarecrowSprite(), shadow: 5 }); break;
        case O.Well: props.push({ x: cx, y: base + 2, img: wellSprite(), shadow: 12 }); break;
        case O.Fence: {
          const horizontal = isFence(x - 1, y) || isFence(x + 1, y);
          if (horizontal) props.push({ x: cx, y: y * T + 12, img: fenceSprite(true) });
          if (!horizontal || isFence(x, y + 1)) props.push({ x: cx, y: y * T + (horizontal ? 28 : 16), img: fenceSprite(false) });
          break;
        }
      }
    }
  }
  let crop = 0;
  for (const d of decor) {
    const img = d.kind === 'reed' ? reedSprite() : d.kind === 'shroom' ? mushroomSprite(false) : d.kind === 'glow' ? mushroomSprite(true) : cropSprite(Number(d.kind[4]));
    const sway = d.kind === 'reed' ? 'reed' : d.kind === 'shroom' || d.kind === 'glow' ? 'shroom' : 'crop';
    props.push({ x: d.x, y: d.y, img, sway, ...(d.kind === 'crop2' ? { i: crop++ } : {}) });
  }
  props.push({ x: BOARD.x + 32, y: BOARD.y + 31, img: boardSprite() });
  props.push({ x: ((TAVERN.x0 + TAVERN.x1 + 1) / 2) * T, y: (TAVERN.y1 + 1) * T - 1, img: tavernSprite() });
  return props;
}

// ---------- the ground, painted once ----------

const PALETTE: Record<number, [string, string, string, string]> = {
  [G.Grass]: ['#2f9632', '#3fa838', '#52b83f', '#6cc64a'],
  [G.Path]: ['#c98a2e', '#dba03a', '#e8b048', '#f2c260'],
  [G.Sand]: ['#e2c784', '#ecd696', '#f4e2a8', '#fbeebe'],
  [G.Cave]: ['#3f3348', '#4d3f58', '#5a4a66', '#685674'],
  [G.Stone]: ['#9a9488', '#aaa498', '#b9b3a6', '#c8c2b6'],
  [G.Water]: ['#2f7fb8', '#3f93c8', '#4fa6d6', '#66b8e2'],
  [G.Cobble]: ['#b9772a', '#c98a2e', '#d39636', '#dba03a'],
  [G.Dock]: ['#a8743c', '#b5824a', '#b5824a', '#c9965a'],
  [G.Soil]: ['#5f3718', '#6b3f1c', '#7a4a22', '#8a552a'],
};
const SPIKES = [2, 3, 5, 3, 2, 4, 6, 4, 2, 3, 4, 2, 5, 3, 2, 4];
const FLOWERS = ['#ff7b9c', '#ffd54a', '#ffffff', '#c58cff', '#ff9a4a', '#6fb8ff'];

const hash2 = (x: number, y: number, s = 0) => {
  let n = Math.imul(x * 374761393 + y * 668265263 + s * 1442695041, 1274126177);
  n ^= n >>> 15;
  return ((Math.imul(n, 2246822519) >>> 0) % 4096) / 4096;
};
/** Smooth noise, for clumps of tone instead of television static. */
function smooth(x: number, y: number, cell: number, s: number) {
  const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
  const fx = x / cell - gx, fy = y / cell - gy;
  const a = hash2(gx, gy, s), b = hash2(gx + 1, gy, s), c = hash2(gx, gy + 1, s), d = hash2(gx + 1, gy + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

export function renderMap(props: Prop[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = MW * T;
  c.height = MH * T;
  const g = c.getContext('2d')!;
  const r = rng(7);
  const rect = (col: string, x: number, y: number, w: number, h: number) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), w, h); };
  const kind = (x: number, y: number): G => (x < 0 || y < 0 || x >= MW || y >= MH ? G.Grass : ground[at(x, y)]);
  const ri = (n: number) => Math.floor(r() * n);

  // every pixel gets one of four tones of its ground, in soft clumps
  const im = g.createImageData(c.width, c.height);
  const pal = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, v.map(rgb)]));
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const k = ground[at(x >> 4, y >> 4)];
      const t = smooth(x, y, k === G.Grass ? 9 : 6, k) * 0.55 + smooth(x, y, 3, k + 20) * 0.2 + hash2(x, y, 3) * 0.3;
      const tone = pal[k][Math.max(0, Math.min(3, Math.floor(t * 4.2 - 0.1)))];
      const i = (y * c.width + x) * 4;
      im.data[i] = tone[0]; im.data[i + 1] = tone[1]; im.data[i + 2] = tone[2]; im.data[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);

  // meadow: blades, clover and darker tufts
  for (let i = 0; i < 2400; i++) {
    const x = ri(c.width), y = ri(c.height);
    if (kind(x >> 4, y >> 4) !== G.Grass) continue;
    const n = r();
    if (n < 0.55) { rect('#1f7a2a', x, y + 1, 1, 2); rect('#1f7a2a', x + 2, y, 1, 3); rect('#1f7a2a', x + 4, y + 1, 1, 2); rect('#8ad65a', x + 2, y, 1, 1); }
    else if (n < 0.8) { rect('#8ad65a', x, y, 1, 2); rect('#8ad65a', x + 1, y - 1, 1, 2); }
    else { rect('#278a30', x, y, 3, 1); rect('#278a30', x + 1, y - 1, 1, 3); }
  }

  // surface detail for every other kind of ground
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const k = kind(x, y), px = x * T, py = y * T;
      switch (k) {
        case G.Path:
          for (let i = 0; i < 2; i++) if (r() < 0.6) { const sx = px + 1 + ri(12), sy = py + 1 + ri(12); rect('#a8742a', sx, sy + 1, 3, 2); rect('#b8a078', sx, sy, 3, 2); rect('#d8c8a0', sx, sy, 2, 1); }
          if (r() < 0.12) { const sx = px + 3 + ri(9), sy = py + 4 + ri(8); rect('#3fa838', sx, sy, 1, 3); rect('#3fa838', sx + 2, sy + 1, 1, 2); rect('#6cc64a', sx + 1, sy - 1, 1, 3); }
          break;
        case G.Sand:
          for (let i = 0; i < 2; i++) if (r() < 0.5) { const sx = px + ri(10), sy = py + 2 + ri(12); rect('#d6ba74', sx, sy, 4, 1); rect('#d6ba74', sx + 4, sy - 1, 2, 1); rect('#fff6d0', sx + 1, sy - 1, 3, 1); }
          if (r() < 0.07) { const sx = px + 4 + ri(8), sy = py + 4 + ri(8); rect('#ffffff', sx, sy, 3, 2); rect('#f5b8a0', sx, sy + 2, 3, 1); rect('#d6ba74', sx + 1, sy, 1, 2); }
          else if (r() < 0.04) { const sx = px + 5 + ri(6), sy = py + 5 + ri(6); rect('#ff9a4a', sx - 2, sy, 5, 1); rect('#ff9a4a', sx, sy - 2, 1, 5); rect('#ffd0a0', sx, sy, 1, 1); }
          else if (r() < 0.05) { const sx = px + 3 + ri(10), sy = py + 3 + ri(10); rect('#b9770e', sx, sy + 1, 2, 1); rect('#ffd54a', sx, sy, 2, 1); }
          break;
        case G.Cave: {
          if (objects[at(x, y)] === O.Cliff) break;
          if (r() < 0.45) { let cx = px + ri(12), cy = py + ri(6); for (let i = 0; i < 7; i++) { rect('#2e2436', cx, cy, 1, 1); rect('#75637f', cx + 1, cy, 1, 1); cx += r() < 0.5 ? 1 : 0; cy += 1; } }
          if (r() < 0.3) { const sx = px + 2 + ri(11), sy = py + 2 + ri(11); rect('#2e2436', sx, sy + 1, 3, 1); rect('#8a7a94', sx, sy, 2, 1); }
          if (r() < 0.07) { const sx = px + 3, sy = py + 8; rect('#f0e8d8', sx + 1, sy, 6, 1); rect('#f0e8d8', sx, sy - 1, 1, 3); rect('#f0e8d8', sx + 7, sy - 1, 1, 3); rect('#b8ae98', sx + 1, sy + 1, 6, 1); }
          else if (r() < 0.05) { disc(g, px + 8, py + 9, 6, 3, '#2a3a5a'); disc(g, px + 7, py + 8, 3, 1, '#4a6a9a'); }
          break;
        }
        case G.Stone: {
          const shade = hash2(x, y, 9);
          if (shade < 0.3) rect('rgba(60,50,40,.10)', px, py, T, T); else if (shade > 0.72) rect('rgba(255,255,255,.12)', px, py, T, T);
          rect('#e2ddd0', px, py, T, 1); rect('#e2ddd0', px, py, 1, T);
          rect('#7a7468', px, py + 15, T, 1); rect('#7a7468', px + 15, py, 1, T);
          if (r() < 0.3) { let cx = px + 3 + ri(9), cy = py + 2; for (let i = 0; i < 9; i++) { rect('#7a7468', cx, cy, 1, 1); cx += ri(3) - 1; cy += 1; } }
          if (r() < 0.25) { rect('#52b83f', px + ri(13), py + 14, 3, 2); rect('#2f9632', px + ri(13), py + 15, 2, 1); }
          if (r() < 0.12) { rect('#7a7468', px + 12, py + 12, 3, 3); rect('#9a9488', px + 12, py + 12, 2, 2); }
          break;
        }
        case G.Cobble:
          for (let row = 0; row < 2; row++) {
            for (let col = -1; col < 2; col++) {
              const sx = px + col * 8 + (row ? 4 : 0) + 1, sy = py + row * 8 + 1;
              const tone = ['#e3c37a', '#d9b468', '#ecd08c', '#d0a85c'][Math.floor(hash2(sx, sy, 4) * 4)];
              const x0 = Math.max(px, sx), x1 = Math.min(px + T, sx + 7);
              if (x1 <= x0) continue;
              rect(tone, x0, sy, x1 - x0, 6); rect('#f6e2a8', x0, sy, x1 - x0, 1); rect('#b98a3e', x0, sy + 5, x1 - x0, 1);
              if (sx >= px) rect('#c98a2e', sx, sy, 1, 1);
              if (sx + 6 < px + T) rect('#c98a2e', sx + 6, sy + 5, 1, 1);
            }
          }
          break;
        case G.Dock:
          for (let i = 3; i < T; i += 4) { rect('#7a4a26', px + i, py, 1, T); rect('#d9a868', px + i + 1, py + 1, 1, T - 2); }
          rect('#5b3a1e', px, py, T, 1); rect('#5b3a1e', px, py + 15, T, 1); rect('#8d8794', px + 1, py + 2, 1, 1); rect('#8d8794', px + 9, py + 13, 1, 1);
          break;
        case G.Soil:
          for (const fy of [3, 11]) { rect('#4a2a12', px, py + fy, T, 2); rect('#9a6232', px, py + fy + 2, T, 1); }
          if (r() < 0.4) rect('#b8a078', px + ri(13), py + 6 + ri(4), 2, 1);
          break;
        case G.Water:
          if (r() < 0.6) { const sx = px + ri(9), sy = py + 2 + ri(12); rect('#8fd0ee', sx, sy, 5, 1); rect('#8fd0ee', sx + 5, sy + 1, 2, 1); rect('#2a70a8', sx + 1, sy + 1, 4, 1); }
          break;
      }
    }
  }

  // edges: spiky grass over everything it borders, and a shaded bank around water
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const k = kind(x, y), px = x * T, py = y * T;
      if (k === G.Grass) continue;
      const sides: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      sides.forEach(([dx, dy], s) => {
        const n = kind(x + dx, y + dy);
        if (k === G.Water) {
          if (n === G.Water) return;
          const bank = n === G.Sand ? '#c9a85e' : n === G.Dock ? '#5b3a1e' : '#1f6a2a';
          for (let i = 0; i < T; i++) {
            const d = 1 + ((i + x * 3 + y * 7) % 4 === 0 ? 1 : 0);
            const foam = (i + x * 5 + y) % 6 < 4;
            if (s === 0) { rect(bank, px + i, py, 1, d); rect('#1f5f96', px + i, py + d, 1, 2); if (foam) rect('#e4f8fc', px + i, py + d + 2, 1, 1); }
            if (s === 1) { rect(bank, px + i, py + T - d, 1, d); if (foam) rect('#e4f8fc', px + i, py + T - d - 1, 1, 1); }
            if (s === 2) { rect(bank, px, py + i, d, 1); rect('#1f5f96', px + d, py + i, 1, 1); if (foam) rect('#e4f8fc', px + d + 1, py + i, 1, 1); }
            if (s === 3) { rect(bank, px + T - d, py + i, d, 1); if (foam) rect('#e4f8fc', px + T - d - 1, py + i, 1, 1); }
          }
          return;
        }
        if (n !== G.Grass) return;
        for (let i = 0; i < T; i++) {
          const d = SPIKES[(i + x * 5 + y * 3) & 15];
          const tone = PALETTE[G.Grass][1 + ((i + x + y) % 3)];
          if (s === 0) { rect(tone, px + i, py, 1, d); rect('#1a6a24', px + i, py + d, 1, 1); rect('rgba(60,30,0,.2)', px + i, py + d + 1, 1, 1); }
          if (s === 1) { rect(tone, px + i, py + T - d, 1, d); rect('#1a6a24', px + i, py + T - d - 1, 1, 1); }
          if (s === 2) { rect(tone, px, py + i, d, 1); rect('#1a6a24', px + d, py + i, 1, 1); }
          if (s === 3) { rect(tone, px + T - d, py + i, d, 1); rect('#1a6a24', px + T - d - 1, py + i, 1, 1); }
        }
      });
    }
  }

  // wild flowers, and lily pads on the pond
  for (let y = 2; y < MH - 2; y++) {
    for (let x = 2; x < MW - 2; x++) {
      if (kind(x, y) !== G.Grass || objects[at(x, y)] !== O.None) continue;
      for (let i = 0; i < 2; i++) {
        if (r() > 0.16) continue;
        const fx = x * T + 2 + ri(11), fy = y * T + 2 + ri(9);
        const col = FLOWERS[ri(FLOWERS.length)];
        rect('#1f7a2a', fx + 1, fy + 2, 1, 4); rect('#52b83f', fx, fy + 4, 1, 1); rect('#52b83f', fx + 2, fy + 3, 1, 1);
        rect(col, fx, fy + 1, 3, 1); rect(col, fx + 1, fy, 1, 3); rect('#fff6a0', fx + 1, fy + 1, 1, 1);
      }
    }
  }
  for (const [lx, ly, bloom] of [[21 * T + 6, 6 * T + 4, 1], [22 * T + 8, 5 * T + 9, 0], [22 * T + 2, 7 * T + 6, 0], [3 * T, 13 * T + 8, 1], [2 * T + 10, 5 * T, 0]]) {
    disc(g, lx, ly, 4, 3, '#1f7a2a'); disc(g, lx, ly - 0.5, 3, 2, '#3fa838'); rect('#3f93c8', lx, ly, 3, 1);
    if (bloom) { rect('#ffb8d8', lx - 2, ly - 2, 3, 2); rect('#ffffff', lx - 1, ly - 2, 1, 1); }
  }

  // the arena's rune circle
  const ax = BOSS.x, ay = BOSS.y - 4;
  disc(g, ax, ay, 40, 40, 'rgba(120,110,170,.10)');
  for (let a = 0; a < 720; a += 1) {
    const cs = Math.cos((a * Math.PI) / 360), sn = Math.sin((a * Math.PI) / 360);
    rect('#6f68a0', Math.round(ax + cs * 51), Math.round(ay + sn * 51), 1, 1);
    rect('#b8b0e0', Math.round(ax + cs * 50), Math.round(ay + sn * 50), 1, 1);
    if (a % 6 < 4) rect('#8f88c0', Math.round(ax + cs * 44), Math.round(ay + sn * 44), 1, 1);
    if (a % 90 === 0) {
      const rx = Math.round(ax + cs * 47), ry = Math.round(ay + sn * 47);
      rect('#5a4f9a', rx - 2, ry - 2, 5, 5); rect('#d0c8f8', rx - 1, ry - 1, 3, 3); rect('#ffffff', rx, ry, 1, 1);
    }
    if (a % 180 === 45) for (let t = 0; t < 44; t += 2) rect('rgba(110,100,170,.35)', Math.round(ax + cs * t), Math.round(ay + sn * t), 1, 1);
  }

  // soft shadows under everything that stands up
  for (const p of props) if (p.shadow) disc(g, p.x + 2, p.y, p.shadow, Math.max(2, p.shadow * 0.42), 'rgba(20,50,40,.3)');
  disc(g, ((TAVERN.x0 + TAVERN.x1 + 1) / 2) * T + 3, (TAVERN.y1 + 1) * T - 2, 70, 7, 'rgba(20,50,40,.3)');

  // cliffs, the campfire ring and other things that sit flat on the ground
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const px = x * T, py = y * T;
      const o = objects[at(x, y)];
      if (o === O.Cliff) {
        const face = y === 4;
        rect(face ? '#6a5a74' : '#8a7a94', px, py, T, T);
        for (let i = 0; i < 26; i++) rect(['#5a4a64', '#7a6a84', '#9a8aa4', '#a89ab0'][ri(4)], px + ri(15), py + ri(16), 1 + ri(2), 1);
        if (face) {
          for (const sy of [3, 8, 13]) { rect('#4a3d54', px, py + sy, T, 1); rect('#8a7a94', px, py + sy + 1, T, 1); }
          rect('#4a3d54', px + ((x * 7) % 13), py, 1, 16); rect('#2e2436', px, py + 14, T, 2);
        } else {
          rect('#b8aac0', px, py, T, 1); rect('#a89ab0', px, py + 1, T, 1);
          rect('#5a4a64', px + 2 + ((x * 5 + y * 3) % 9), py + 4, 3, 1); rect('#5a4a64', px + 4 + ((x * 3 + y * 7) % 8), py + 10, 4, 1);
          if (y === 3) { for (let i = 0; i < T; i += 2) rect(PALETTE[G.Grass][1 + (i % 3)], px + i, py, 2, 1 + ((i + x) % 3)); }
          else { rect('#4a3d54', px, py + 12, T, 1); rect('#6a5a74', px, py + 13, T, 3); rect('#2e2436', px, py + 15, T, 1); }
          if (x === 32) rect('#4a3d54', px, py, 1, T);
          if (x === 45) rect('#4a3d54', px + 15, py, 1, T);
        }
      } else if (o === O.Fire) {
        disc(g, px + 8, py + 10, 9, 6, '#6e6875');
        for (let a = 0; a < 8; a++) { const sx = px + 8 + Math.cos(a * 0.785) * 7, sy = py + 10 + Math.sin(a * 0.785) * 4; disc(g, sx, sy, 2.4, 2, '#8d8794'); rect('#c4bfca', sx - 1, sy - 1, 2, 1); }
        disc(g, px + 8, py + 10, 5, 3, '#2e1a12');
        rect('#6b4423', px + 3, py + 9, 10, 2); rect('#8a5a2e', px + 4, py + 8, 8, 1); rect('#5b3a1e', px + 6, py + 7, 2, 5);
      }
    }
  }

  // the lair's cave mouth, with something watching from inside
  const mx = 39 * T, my = 5 * T;
  disc(g, mx, my, 15, 25, '#b8aac0'); disc(g, mx, my, 13, 23, '#4a3d54'); disc(g, mx, my, 11, 21, '#160e1c');
  rect('#5d4b66', mx - 16, my, 32, 1);
  for (const [tx, h] of [[-9, 4], [-5, 7], [0, 5], [4, 8], [8, 4]]) for (let i = 0; i < h; i++) rect('#8a7a94', mx + tx + Math.floor(i / 3), my - 20 + Math.abs(tx) * 0.9 + i, 3 - Math.floor(i / 3) * 2 > 0 ? 3 - Math.floor(i / 3) : 1, 1);
  rect('#ff4040', mx - 5, my - 9, 2, 2); rect('#ff4040', mx + 3, my - 9, 2, 2); rect('#ffb0a0', mx - 5, my - 9, 1, 1); rect('#ffb0a0', mx + 3, my - 9, 1, 1);
  for (const [tx, ty] of [[37 * T + 8, 14 * T + 5], [40 * T + 8, 14 * T + 5]]) { rect('#6b4423', tx - 1, ty, 2, 9); rect('#3b3442', tx - 3, ty - 1, 6, 2); rect('#5a5266', tx - 3, ty - 1, 6, 1); }

  // camp logs and a rowing boat
  for (const [lx, ly] of [[27 * T + 2, 23 * T + 6], [21 * T + 1, 23 * T + 2]]) {
    disc(g, lx + 8, ly + 6, 9, 2, 'rgba(20,50,40,.3)');
    rect('#2e1a12', lx - 1, ly - 1, 16, 7); rect('#8a5a2e', lx, ly, 14, 5); rect('#a8743c', lx, ly, 14, 1); rect('#6b4423', lx, ly + 4, 14, 1);
    rect('#6b4423', lx + 3, ly + 2, 3, 1); rect('#6b4423', lx + 7, ly + 3, 2, 1);
    rect('#d9b877', lx + 11, ly + 1, 3, 3); rect('#b98a4a', lx + 12, ly + 2, 1, 1);
  }
  const bx = 3 * T, by = 7 * T + 8;
  disc(g, bx + 2, by + 3, 9, 15, 'rgba(20,40,80,.35)');
  disc(g, bx, by, 9, 15, '#2e1a12'); disc(g, bx, by, 8, 14, '#8a5a2e'); disc(g, bx, by, 6, 11.5, '#c9823c'); disc(g, bx - 1, by - 1, 4, 9, '#d9964a');
  rect('#8a5a2e', bx - 6, by - 3, 12, 2); rect('#a8743c', bx - 6, by - 3, 12, 1); rect('#8a5a2e', bx - 5, by + 6, 10, 2); rect('#a8743c', bx - 5, by + 6, 10, 1);
  rect('#d9b877', bx - 11, by + 1, 22, 1); rect('#d9b877', bx - 13, by, 3, 3); rect('#d9b877', bx + 10, by, 3, 3);
  return c;
}
