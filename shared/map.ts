// The realm's map: generated the same way in the browser and on the server, so the server can check what stands where.
import type { CardKind } from './types';

export const T = 16;
export const MW = 48;
/** The map runs a few rows further south than the rest of the realm needs, for the duel ring's meadow. */
export const MH = 40;

export enum G { Grass, Path, Sand, Cave, Stone, Water, Cobble, Dock, Soil }
export enum O {
  None, Tree, Rock, Cliff, Board, Fire, Bush, Pillar, Fence, Barrel, Lamp,
  Building, Crate, Hay, Palm, Gold, Stalagmite, Skulls, Scarecrow, Well, Brazier, Gong, Notice, Dummy,
  Bar, Table, Post,
}

export const ground = new Uint8Array(MW * MH);
export const objects = new Uint8Array(MW * MH);
export const keepClear = new Uint8Array(MW * MH);
export const at = (x: number, y: number) => y * MW + x;

export interface Zone { id: CardKind | 'arena'; x0: number; y0: number; x1: number; y1: number }
export const ZONES: Zone[] = [
  { id: 'treasure', x0: 5, y0: 5, x1: 16, y1: 13 },
  { id: 'monster', x0: 33, y0: 5, x1: 44, y1: 13 },
  { id: 'quest', x0: 18, y0: 27, x1: 29, y1: 30 },
  { id: 'arena', x0: 18, y0: 12, x1: 29, y1: 20 },
];
/** The arena's floor, in tiles. During the gather it is a building site (heroes can still walk across it). */
export const ARENA = ZONES.find((z) => z.id === 'arena')!;
/** Where the current topic stands during the adventure. */
export const BOSS = { x: 24 * T, y: 15 * T + 8 };
export const BOARD = { x: 26 * T, y: 25 * T };
export const SPAWN = { x: 24 * T, y: 22 * T + 10 };
export const FIRE = { x: 26, y: 22 };
/** Whether someone is close enough to the campfire to sing along. */
export const atFire = (x: number, y: number, reach = 68) => Math.hypot(x - (FIRE.x * T + 8), y - (FIRE.y * T + 10)) <= reach;
/** Lamp posts around the square and its roads, in the order the server numbers them. */
export const LAMPS: [number, number][] = [[22, 21], [25, 21], [22, 24], [25, 24], [16, 15], [31, 15]];
export const GONG = { x: 20, y: 22 };
export const NOTICE = { x: 19, y: 29 };
/** The farm's scarecrow doubles as the training dummy. */
export const DUMMY = { x: 38, y: 24 };
/** The mood well, just west of the arena. */
export const WELL = { x: 16, y: 19 };
export const POND = { x: 22 * 16, y: 6 * 16 + 8 };
/** The Proving Grounds: a fenced duel ring in the meadow south of the farm. Fence on the edge tiles, sand inside. No gate:
 * duellists are placed inside by the server and let out when the duel ends, so nobody wanders in or out mid-fight. */
export const RING = { x0: 33, y0: 30, x1: 44, y1: 36 };
/** The ring's floor in pixels: a duellist's feet are always on it (the fence keeps them a little way in). */
export const RING_FLOOR = { x0: (RING.x0 + 1) * T, y0: (RING.y0 + 1) * T, x1: RING.x1 * T, y1: RING.y1 * T };
/** Where the two duellists start (west and east ends), and where they are let out afterwards (by the signpost). */
export const RING_START: [[number, number], [number, number]] = [[(RING.x0 + 2) * T, (RING.y0 + 4) * T], [(RING.x1 - 1) * T, (RING.y0 + 4) * T]];
export const RING_EXIT: [[number, number], [number, number]] = [[31 * T + 8, 31 * T + 4], [32 * T + 8, 32 * T + 4]];
export const inRing = (x: number, y: number) => x >= RING_FLOOR.x0 && x <= RING_FLOOR.x1 && y >= RING_FLOOR.y0 && y <= RING_FLOOR.y1;
/** The tavern yard: an open wooden deck with the back bar's wall along row `y0 - 1` and the counter on row `y0 + 1`. */
export const TAVERN = { x0: 6, y0: 20, x1: 13, y1: 24 };
/** Where the back bar's stove pipe smokes. */
export const CHIMNEY = { x: 192, y: 258 };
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

export function rng(seed: number) {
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
export const decor: { x: number; y: number; kind: 'crop0' | 'crop1' | 'crop2' | 'reed' | 'shroom' | 'glow' }[] = [];

/** Something a hero can walk up to and press E at. `id` says what it is; `i` picks one of several (a lamp). */
export interface Spot { id: 'fire' | 'pond' | 'bar' | 'cheers' | 'chop' | 'gong' | 'notice' | 'well' | 'dummy' | 'lamp' | 'crop' | 'sword'; x: number; y: number; r: number; verb: string; i?: number }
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
  objects[at(FIRE.x, FIRE.y)] = O.Fire;
  put(O.Well, [WELL.x, WELL.y]);
  // nothing grows in front of the well, where a tall tree would hide it
  fill(keepClear, 1, WELL.x - 2, WELL.y - 1, WELL.x + 1, WELL.y + 3);

  // the tavern yard: an open deck where the party can hang out, entered from the south, east and west
  fill(ground, G.Dock, TAVERN.x0, TAVERN.y0, TAVERN.x1, TAVERN.y1);
  fill(objects, O.Building, TAVERN.x0, TAVERN.y0 - 1, TAVERN.x1, TAVERN.y0 - 1);
  put(O.Barrel, [TAVERN.x0, TAVERN.y0], [TAVERN.x1, TAVERN.y0], [5, 24]);
  fill(objects, O.Bar, TAVERN.x0 + 1, TAVERN.y0 + 1, TAVERN.x1 - 1, TAVERN.y0 + 1);
  put(O.Table, [8, 23], [11, 23]);
  put(O.Post, [TAVERN.x0, TAVERN.y1], [TAVERN.x1, TAVERN.y1]);
  put(O.Hay, [5, 22], [15, 21]);
  fill(keepClear, 1, TAVERN.x0 - 2, TAVERN.y0 - 2, TAVERN.x1 + 2, TAVERN.y1 + 2);
  fill(keepClear, 1, 3, TAVERN.y1 + 1, 8, TAVERN.y1 + 4);

  // the farm plot
  fill(ground, G.Soil, 34, 21, 42, 27);
  for (let x = 33; x <= 43; x++) put(O.Fence, [x, 20], [x, 28]);
  for (let y = 21; y <= 27; y++) { if (y !== 24 && y !== 25) put(O.Fence, [33, y]); put(O.Fence, [43, y]); }
  ground[at(33, 24)] = ground[at(33, 25)] = G.Path;
  put(O.Scarecrow, [DUMMY.x, DUMMY.y]);
  for (let y = 21; y <= 27; y++) {
    if (y === 24) continue;
    for (let x = 34; x <= 42; x++) decor.push({ x: x * T + 8, y: y * T + 13, kind: y < 23 ? 'crop0' : y < 26 ? 'crop1' : 'crop2' });
  }

  // a pond north of the arena
  fill(ground, G.Water, 20, 5, 23, 7);
  ground[at(20, 5)] = ground[at(23, 7)] = G.Grass;
  for (const [x, y] of [[19, 6], [24, 6], [21, 8], [20, 4], [24, 5]]) decor.push({ x: x * T + 8, y: y * T + 14, kind: 'reed' });
  for (const [x, y] of [[2, 16], [5, 15], [5, 3]]) decor.push({ x: x * T + 10, y: y * T + 10, kind: 'reed' });

  // the Proving Grounds: a sandy duel ring, fenced all round, reached by a lane off the east road
  fill(ground, G.Sand, RING.x0 + 1, RING.y0 + 1, RING.x1 - 1, RING.y1 - 1);
  for (let x = RING.x0; x <= RING.x1; x++) put(O.Fence, [x, RING.y0], [x, RING.y1]);
  for (let y = RING.y0 + 1; y < RING.y1; y++) put(O.Fence, [RING.x0, y], [RING.x1, y]);
  fill(ground, G.Path, 31, 26, 32, 32);
  fill(keepClear, 1, 29, 29, RING.x1 + 1, RING.y1 + 1);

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
    { id: 'bar', x: ((TAVERN.x0 + TAVERN.x1 + 1) / 2) * T, y: (TAVERN.y0 + 2) * T + 8, r: 44, verb: 'order a beer' },
    { id: 'gong', ...foot(GONG.x, GONG.y), r: 22, verb: 'ring the gong' },
    { id: 'notice', ...foot(NOTICE.x, NOTICE.y), r: 22, verb: 'read the quest log' },
    { id: 'well', ...foot(WELL.x, WELL.y), r: 26, verb: 'drop a mood stone in the well' },
    { id: 'dummy', ...foot(DUMMY.x, DUMMY.y), r: 26, verb: 'train on the scarecrow' },
    ...LAMPS.map(([x, y], i) => ({ id: 'lamp' as const, ...foot(x, y), r: 16, verb: 'light the lamp', i })),
  );
})();

/** How many blows fell a tree or break a rock. */
export const FELL_HITS = 10;
/** Tiles whose tree or rock is gone (kept in step with the realm's state). Felled tiles can be walked over. */
export const felled = new Set<number>();
const onBorder = (x: number, y: number) => x < 2 || y < 2 || x >= MW - 2 || y >= MH - 2;

/** What can be chopped or mined on a tile: trees and palms, rocks and stalagmites. The border forest stays. */
export function choppable(i: number): 'tree' | 'rock' | null {
  const x = i % MW, y = Math.floor(i / MW);
  if (!Number.isInteger(i) || i < 0 || i >= MW * MH || onBorder(x, y)) return null;
  const o = objects[i];
  return o === O.Tree || o === O.Palm ? 'tree' : o === O.Rock || o === O.Stalagmite ? 'rock' : null;
}

/** Every tree that can be felled. */
export const TREES = [...objects.keys()].filter((i) => choppable(i) === 'tree');

export function solidTile(tx: number, ty: number) {
  if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return true;
  const i = at(tx, ty);
  return ground[i] === G.Water || (objects[i] !== O.None && !felled.has(i));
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

/** The nearest spot to (x, y) that a hero can walk away from, or null if this is one: trees can grow back round them. */
export function freeSpot(x: number, y: number): [number, number] | null {
  const from = at(Math.floor(SPAWN.x / T), Math.floor(SPAWN.y / T)), open = new Set([from]);
  for (const i of open) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tx = (i % MW) + dx, ty = Math.floor(i / MW) + dy;
      if (!solidTile(tx, ty)) open.add(at(tx, ty));
    }
  }
  if (!blocked(x, y) && open.has(at(Math.floor(x / T), Math.floor(y / T)))) return null;
  let best: [number, number] = [SPAWN.x, SPAWN.y];
  for (const i of open) {
    const spot: [number, number] = [(i % MW) * T + 8, Math.floor(i / MW) * T + 10];
    if (Math.hypot(spot[0] - x, spot[1] - y) < Math.hypot(best[0] - x, best[1] - y)) best = spot;
  }
  return best;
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

/**
 * One frame's walk of `step` pixels along a path, dropping the points reached. It never goes past a point: a page
 * that draws slowly takes long steps, and a hero who overshot would hop back and forth over the point for good.
 */
export function follow(path: [number, number][], x: number, y: number, step: number): [number, number] {
  for (; path.length; path.shift()) {
    const [wx, wy] = path[0], d = Math.hypot(wx - x, wy - y);
    if (d < 1.5) continue;
    const k = Math.min(step, d) / d;
    return [(wx - x) * k, (wy - y) * k];
  }
  return [0, 0];
}

export const WATER: [number, number][] = [];
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (ground[at(x, y)] === G.Water) WATER.push([x, y]);

/** Pin position on the quest board for the i-th proposed quest. */
export function boardPin(i: number): [number, number] {
  return [BOARD.x + 5 + (i % 9) * 6.5, BOARD.y + 3 + (Math.floor(i / 9) % 2) * 9];
}

