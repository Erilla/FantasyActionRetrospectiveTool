import type { CardKind } from '../../shared/types';
import { barrelSprite, boardSprite, bushSprite, disc, lampSprite, pillarSprite, rockSprite, treeSprite } from './sprites';

export const T = 16;
export const MW = 48;
export const MH = 34;

const enum G { Grass, Path, Sand, Cave, Stone, Water, Cobble, Dock }
const enum O { None, Tree, Rock, Cliff, Board, Fire, Bush, Pillar, Fence, Barrel, Lamp }

const ground = new Uint8Array(MW * MH);
const objects = new Uint8Array(MW * MH);
const keepClear = new Uint8Array(MW * MH);
const at = (x: number, y: number) => y * MW + x;

export interface Zone { id: CardKind | 'arena'; x0: number; y0: number; x1: number; y1: number }
export const ZONES: Zone[] = [
  { id: 'treasure', x0: 5, y0: 5, x1: 16, y1: 13 },
  { id: 'monster', x0: 31, y0: 5, x1: 42, y1: 13 },
  { id: 'quest', x0: 18, y0: 27, x1: 29, y1: 30 },
  { id: 'arena', x0: 18, y0: 12, x1: 29, y1: 20 },
];
/** Where the current topic stands during the adventure. */
export const BOSS = { x: 24 * T, y: 15 * T + 8 };
export const FIRE = { x: 26, y: 22 };
export const BOARD = { x: 22 * T, y: 25 * T };
export const SPAWN = { x: 24 * T, y: 22 * T + 10 };
export const TORCHES: [number, number][] = [[35 * T + 8, 14 * T + 5], [38 * T + 8, 14 * T + 5]];

/** Signposts that say what each place is for; (x, y) is where the posts meet the ground. */
export const SIGNS = [
  { x: 176, y: 78, title: 'TREASURE TROVE', sub: 'What went well?' },
  { x: 528, y: 254, title: 'MONSTER LAIR', sub: 'What went badly?' },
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

(function generate() {
  fill(ground, G.Sand, 5, 5, 16, 13);
  fill(ground, G.Water, 2, 3, 4, 15);
  fill(ground, G.Dock, 3, 11, 4, 11);
  fill(ground, G.Cave, 30, 4, 43, 14);
  for (let y = 4; y <= 14; y++) {
    for (let x = 30; x <= 43; x++) {
      const edge = x === 30 || x === 43 || y === 4 || y === 14;
      if (edge && !(y === 14 && (x === 36 || x === 37))) objects[at(x, y)] = O.Cliff;
    }
  }
  fill(ground, G.Stone, 18, 12, 29, 20);
  for (const [x, y] of [[18, 12], [29, 12], [18, 20], [29, 20]]) objects[at(x, y)] = O.Pillar;
  fill(ground, G.Path, 10, 14, 11, 17);
  fill(ground, G.Path, 10, 16, 17, 17);
  fill(ground, G.Path, 30, 16, 37, 17);
  fill(ground, G.Path, 36, 15, 37, 17);
  fill(ground, G.Path, 23, 21, 24, 24);
  fill(ground, G.Cobble, 18, 25, 29, 30);
  fill(objects, O.Board, 22, 25, 25, 26);
  fill(objects, O.Fence, 17, 26, 17, 30);
  fill(objects, O.Fence, 30, 26, 30, 30);
  objects[at(FIRE.x, FIRE.y)] = O.Fire;
  for (const [x, y] of [[5, 5], [16, 5], [5, 13]]) objects[at(x, y)] = O.Barrel;
  for (const [x, y] of [[22, 21], [25, 21], [29, 25]]) objects[at(x, y)] = O.Lamp;

  fill(keepClear, 1, 7, 2, 14, 4);
  fill(keepClear, 1, 30, 15, 35, 15);
  fill(keepClear, 1, 21, 9, 26, 11);
  fill(keepClear, 1, 21, 21, 28, 24);

  const r = rng(20240607);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const i = at(x, y);
      if (x < 2 || y < 2 || x >= MW - 2 || y >= MH - 2) { objects[i] = O.Tree; ground[i] = G.Grass; continue; }
      const n = r();
      if (ground[i] !== G.Grass || objects[i] !== O.None || keepClear[i]) continue;
      if (n < 0.07) objects[i] = O.Tree;
      else if (n < 0.09) objects[i] = O.Bush;
      else if (n < 0.1) objects[i] = O.Rock;
    }
  }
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
  const base = kind === 'treasure' ? 6 : 32;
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

// ---------- tall scenery, depth-sorted with the heroes ----------

export interface Prop { x: number; y: number; img: HTMLCanvasElement }

export function buildProps(): Prop[] {
  const props: Prop[] = [];
  const r = rng(99);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const cx = x * T + 8, base = y * T + 14;
      const n = r();
      switch (objects[at(x, y)]) {
        case O.Tree: props.push({ x: cx + Math.round(n * 4 - 2), y: base, img: treeSprite(n < 0.45 ? 0 : n < 0.7 ? 1 : n < 0.78 ? 2 : 3) }); break;
        case O.Bush: props.push({ x: cx, y: base, img: bushSprite(n < 0.5 ? 0 : 1) }); break;
        case O.Rock: props.push({ x: cx, y: base, img: rockSprite(n < 0.5 ? 0 : 1) }); break;
        case O.Barrel: props.push({ x: cx, y: base, img: barrelSprite() }); break;
        case O.Lamp: props.push({ x: cx, y: base, img: lampSprite() }); break;
        case O.Pillar: props.push({ x: cx, y: base, img: pillarSprite(x < 24 ? '#c0392b' : '#3f6fb8') }); break;
      }
    }
  }
  props.push({ x: BOARD.x + 32, y: BOARD.y + 31, img: boardSprite() });
  return props;
}

// ---------- the ground, painted once ----------

const GRASS = '#6cb545';
const GRASS_EDGE = '#4a8f32';
const EDGE = [2, 3, 3, 2, 2, 3, 4, 3, 2, 2, 3, 3, 2, 3, 2, 2];
const GROUND: Partial<Record<G, [string, string, string]>> = {
  [G.Path]: ['#dba463', '#c48a4c', '#ebbf85'],
  [G.Sand]: ['#f2dca0', '#e2c784', '#fff0c0'],
  [G.Cave]: ['#5d4b66', '#4d3e56', '#6f5c78'],
  [G.Stone]: ['#bdb6a8', '#a8a092', '#cbc5b8'],
  [G.Water]: ['#4fa8d1', '#3f93bd', '#6cbde0'],
};
const FLOWERS = ['#ff7b9c', '#ffd54a', '#ffffff', '#c58cff', '#ff9a4a'];

export function renderMap(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = MW * T;
  c.height = MH * T;
  const g = c.getContext('2d')!;
  const r = rng(7);
  const rect = (col: string, x: number, y: number, w: number, h: number) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const kind = (x: number, y: number): G => (x < 0 || y < 0 || x >= MW || y >= MH ? G.Grass : ground[at(x, y)]);

  // meadow
  rect(GRASS, 0, 0, c.width, c.height);
  for (let i = 0; i < 260; i++) disc(g, r() * c.width, r() * c.height, 8 + r() * 18, 5 + r() * 9, r() < 0.5 ? '#74bd4b' : '#65ae41');
  for (let i = 0; i < 2600; i++) rect(r() < 0.5 ? '#84c95a' : '#559c38', Math.floor(r() * c.width), Math.floor(r() * c.height), r() < 0.3 ? 2 : 1, 1);
  for (let i = 0; i < 700; i++) {
    const x = Math.floor(r() * c.width), y = Math.floor(r() * c.height);
    rect('#4c9334', x, y + 1, 1, 2); rect('#4c9334', x + 2, y, 1, 3); rect('#4c9334', x + 4, y + 1, 1, 2);
  }

  // other ground
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const k = kind(x, y), px = x * T, py = y * T;
      if (k === G.Grass) continue;
      if (k === G.Cobble) {
        rect('#a39577', px, py, T, T);
        for (const [ox, oy] of [[1, 1], [9, 1], [1, 9], [9, 9]]) {
          const sx = px + ((ox + (y % 2) * 4) % 16);
          rect('#cbbd9f', sx, py + oy, 6, 6); rect('#e0d4b8', sx, py + oy, 5, 1); rect('#b5a888', sx + 1, py + oy + 5, 5, 1);
        }
        continue;
      }
      if (k === G.Dock) {
        rect('#b5824a', px, py, T, T);
        for (let i = 3; i < T; i += 4) rect('#8a5a2e', px + i, py, 1, T);
        rect('#d9a066', px, py + 1, T, 1); rect('#6b4423', px, py, T, 1); rect('#6b4423', px, py + 15, T, 1);
        continue;
      }
      const [base, dark, light] = GROUND[k]!;
      rect(base, px, py, T, T);
      for (let i = 0; i < 6; i++) rect(r() < 0.5 ? dark : light, px + Math.floor(r() * 14), py + Math.floor(r() * 15), k === G.Water ? 3 : r() < 0.3 ? 2 : 1, 1);
      if (k === G.Stone) {
        rect('#d6d0c4', px, py, T, 1); rect('#d6d0c4', px, py, 1, T);
        rect('#958e80', px, py + 15, T, 1); rect('#958e80', px + 15, py, 1, T);
      }
      if (k === G.Sand && r() < 0.08) { rect('#ffffff', px + 5, py + 8, 2, 1); rect('#f5b8a0', px + 5, py + 9, 2, 1); }
      if (k === G.Cave && r() < 0.1) { rect('#e8e0d0', px + 4, py + 9, 4, 1); rect('#e8e0d0', px + 3, py + 8, 1, 3); rect('#e8e0d0', px + 8, py + 8, 1, 3); }
      if (k === G.Path && r() < 0.2) rect('#b89a78', px + 3 + Math.floor(r() * 9), py + 3 + Math.floor(r() * 9), 2, 2);
    }
  }

  // soft edges: grass spilling over paths and sand, and a bank around water
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const k = kind(x, y), px = x * T, py = y * T;
      if (k === G.Grass) continue;
      const sides: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      sides.forEach(([dx, dy], s) => {
        const n = kind(x + dx, y + dy);
        if (k === G.Water) {
          if (n === G.Water) return;
          if (s === 0) rect('#2f7fa8', px, py, T, 2); if (s === 1) rect('#2f7fa8', px, py + 14, T, 2);
          if (s === 2) rect('#2f7fa8', px, py, 2, T); if (s === 3) rect('#2f7fa8', px + 14, py, 2, T);
          for (let i = 0; i < T; i++) {
            if ((i + x * 3 + y) % 5 > 2) continue;
            if (s === 0) rect('#d8f4fa', px + i, py + 3, 1, 1); if (s === 1) rect('#d8f4fa', px + i, py + 12, 1, 1);
            if (s === 2) rect('#d8f4fa', px + 3, py + i, 1, 1); if (s === 3) rect('#d8f4fa', px + 12, py + i, 1, 1);
          }
          return;
        }
        if (n !== G.Grass) return;
        for (let i = 0; i < T; i++) {
          const d = EDGE[(i + x * 5 + y * 3) & 15];
          if (s === 0) { rect(GRASS, px + i, py, 1, d); rect(GRASS_EDGE, px + i, py + d, 1, 1); }
          if (s === 1) { rect(GRASS, px + i, py + T - d, 1, d); rect(GRASS_EDGE, px + i, py + T - d - 1, 1, 1); }
          if (s === 2) { rect(GRASS, px, py + i, d, 1); rect(GRASS_EDGE, px + d, py + i, 1, 1); }
          if (s === 3) { rect(GRASS, px + T - d, py + i, d, 1); rect(GRASS_EDGE, px + T - d - 1, py + i, 1, 1); }
        }
      });
    }
  }

  // flowers
  for (let y = 2; y < MH - 2; y++) {
    for (let x = 2; x < MW - 2; x++) {
      if (kind(x, y) !== G.Grass || objects[at(x, y)] !== O.None || r() > 0.13) continue;
      const fx = x * T + 3 + Math.floor(r() * 9), fy = y * T + 3 + Math.floor(r() * 8);
      const col = FLOWERS[Math.floor(r() * FLOWERS.length)];
      rect('#3c8a3c', fx + 1, fy + 2, 1, 3);
      rect(col, fx, fy + 1, 3, 1); rect(col, fx + 1, fy, 1, 3); rect('#fff6a0', fx + 1, fy + 1, 1, 1);
    }
  }

  // the arena's rune circle
  const ax = BOSS.x, ay = BOSS.y - 4;
  for (let a = 0; a < 360; a += 1) {
    const cs = Math.cos((a * Math.PI) / 180), sn = Math.sin((a * Math.PI) / 180);
    rect('#8f88a8', Math.round(ax + cs * 50), Math.round(ay + sn * 50), 1, 1);
    if (a % 3) rect('#a59fc0', Math.round(ax + cs * 45), Math.round(ay + sn * 45), 1, 1);
    if (a % 45 === 0) { rect('#7a6fb0', Math.round(ax + cs * 47.5) - 1, Math.round(ay + sn * 47.5) - 1, 3, 3); rect('#d0c8f0', Math.round(ax + cs * 47.5), Math.round(ay + sn * 47.5), 1, 1); }
  }

  // low objects that heroes never walk behind
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const px = x * T, py = y * T;
      switch (objects[at(x, y)]) {
        case O.Cliff:
          rect('#7a6a82', px, py, T, T);
          rect('#9a8aa2', px, py, T, 6); rect('#b5a6bc', px, py, T, 1); rect('#4a3d52', px, py + 6, T, 1);
          rect('#665670', px + 3 + ((x * 7 + y * 3) % 8), py + 8, 1, 6); rect('#8a7a92', px + 1 + ((x * 5 + y) % 10), py + 9, 2, 1);
          rect('#4a3d52', px, py + 15, T, 1);
          if (x === 30 || kind(x - 1, y) !== G.Cave) rect('#4a3d52', px, py, 1, T);
          break;
        case O.Fence:
          rect('#b5824a', px + 7, py, 2, T); rect('#d9a066', px + 7, py, 1, T);
          for (const oy of [1, 9]) { rect('#8a5a2e', px + 5, py + oy, 6, 5); rect('#d9a066', px + 5, py + oy, 6, 1); rect('#5b3a1e', px + 5, py + oy + 5, 6, 1); }
          break;
        case O.Fire:
          disc(g, px + 8, py + 10, 8, 5, '#8d8794'); disc(g, px + 8, py + 10, 6, 3.5, '#3b2a22');
          rect('#b3adb9', px + 2, py + 7, 3, 1); rect('#b3adb9', px + 10, py + 6, 3, 1);
          rect('#6b4423', px + 4, py + 9, 8, 2); rect('#8a5a2e', px + 5, py + 8, 6, 1);
          break;
      }
    }
  }
  for (const [tx, ty] of TORCHES) { rect('#6b4423', tx - 1, ty, 2, 8); rect('#3b3442', tx - 2, ty - 1, 4, 2); }

  // camp logs and a rowing boat
  for (const [lx, ly] of [[27 * T + 2, 23 * T + 6], [21 * T + 1, 23 * T + 2]]) {
    rect('#2e1a12', lx - 1, ly - 1, 16, 7); rect('#8a5a2e', lx, ly, 14, 5); rect('#a8743c', lx, ly, 14, 1); rect('#d9b877', lx + 11, ly + 1, 3, 3); rect('#b98a4a', lx + 12, ly + 2, 1, 1);
  }
  const bx = 3 * T, by = 7 * T + 8;
  disc(g, bx, by, 9, 15, '#2e1a12'); disc(g, bx, by, 8, 14, '#8a5a2e'); disc(g, bx, by, 6, 11.5, '#c9823c');
  rect('#8a5a2e', bx - 6, by - 2, 12, 2); rect('#8a5a2e', bx - 5, by + 6, 10, 2);
  return c;
}
