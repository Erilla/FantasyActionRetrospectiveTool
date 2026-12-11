import type { CardKind } from '../../shared/types';

export const T = 16;
export const MW = 48;
export const MH = 34;

const enum G { Grass, Path, Sand, Cave, Stone, Water }
const enum O { None, Tree, Rock, Board, Fire, Flower }

const ground = new Uint8Array(MW * MH);
const objects = new Uint8Array(MW * MH);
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
  fill(ground, G.Water, 2, 4, 4, 14);
  fill(ground, G.Cave, 30, 4, 43, 14);
  for (let y = 4; y <= 14; y++) {
    for (let x = 30; x <= 43; x++) {
      const edge = x === 30 || x === 43 || y === 4 || y === 14;
      if (edge && !(y === 14 && (x === 36 || x === 37))) objects[at(x, y)] = O.Rock;
    }
  }
  fill(ground, G.Stone, 18, 12, 29, 20);
  fill(ground, G.Path, 10, 14, 11, 17);
  fill(ground, G.Path, 10, 16, 17, 17);
  fill(ground, G.Path, 30, 16, 37, 17);
  fill(ground, G.Path, 36, 14, 37, 17);
  fill(ground, G.Path, 23, 21, 24, 25);
  fill(ground, G.Path, 18, 25, 29, 30);
  fill(objects, O.Board, 22, 25, 25, 26);
  objects[at(FIRE.x, FIRE.y)] = O.Fire;

  const r = rng(20240607);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const i = at(x, y);
      if (x < 2 || y < 2 || x >= MW - 2 || y >= MH - 2) { objects[i] = O.Tree; ground[i] = G.Grass; continue; }
      if (ground[i] !== G.Grass || objects[i] !== O.None) continue;
      const n = r();
      if (n < 0.07) objects[i] = O.Tree;
      else if (n < 0.085) objects[i] = O.Rock;
      else if (n < 0.16) objects[i] = O.Flower;
    }
  }
})();

export function solidTile(tx: number, ty: number) {
  if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return true;
  const o = objects[at(tx, ty)];
  return ground[at(tx, ty)] === G.Water || (o !== O.None && o !== O.Flower);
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

// ---------- drawing the static map ----------

const GROUND_COLOURS: Record<number, [string, string, string]> = {
  [G.Grass]: ['#4a8f3c', '#3f7d33', '#5fa64c'],
  [G.Path]: ['#c9a66b', '#b8935a', '#d8b983'],
  [G.Sand]: ['#e6d28a', '#d6c078', '#f2e2a4'],
  [G.Cave]: ['#4b4458', '#3d3749', '#5a5269'],
  [G.Stone]: ['#8d8d9c', '#7b7b8a', '#a2a2b0'],
  [G.Water]: ['#3a6fd0', '#2f5fb8', '#5a8ce0'],
};
const FLOWERS = ['#ff6b8b', '#ffd54a', '#ffffff', '#c58cff'];

export function isWater(tx: number, ty: number) {
  return ground[at(tx, ty)] === G.Water;
}

export function renderMap(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = MW * T;
  c.height = MH * T;
  const g = c.getContext('2d')!;
  const r = rng(7);

  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const kind = ground[at(x, y)];
      const [base, dark, light] = GROUND_COLOURS[kind];
      const px = x * T, py = y * T;
      g.fillStyle = base;
      g.fillRect(px, py, T, T);
      for (let i = 0; i < 5; i++) {
        g.fillStyle = r() < 0.5 ? dark : light;
        g.fillRect(px + Math.floor(r() * 15), py + Math.floor(r() * 15), kind === G.Water ? 3 : 1, 1);
      }
      if (kind === G.Stone) {
        g.fillStyle = dark;
        g.fillRect(px, py, T, 1);
        g.fillRect(px + ((y % 2) * 8), py, 1, T);
      }
    }
  }

  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const px = x * T, py = y * T;
      switch (objects[at(x, y)]) {
        case O.Tree:
          g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(px + 2, py + 13, 12, 3);
          g.fillStyle = '#6b4423'; g.fillRect(px + 6, py + 9, 4, 6);
          g.fillStyle = '#1f5a2a'; g.fillRect(px + 2, py - 2, 12, 11); g.fillRect(px + 1, py + 1, 14, 6);
          g.fillStyle = '#2f7a38'; g.fillRect(px + 3, py - 1, 9, 7);
          g.fillStyle = '#48a050'; g.fillRect(px + 4, py, 4, 3);
          break;
        case O.Rock:
          g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(px + 1, py + 13, 14, 2);
          g.fillStyle = '#5c5c6b'; g.fillRect(px + 1, py + 5, 14, 9); g.fillRect(px + 3, py + 3, 10, 2);
          g.fillStyle = '#7d7d8e'; g.fillRect(px + 3, py + 5, 8, 5);
          g.fillStyle = '#a3a3b3'; g.fillRect(px + 4, py + 5, 4, 2);
          break;
        case O.Flower: {
          g.fillStyle = FLOWERS[Math.floor(r() * FLOWERS.length)];
          const fx = px + 3 + Math.floor(r() * 9), fy = py + 3 + Math.floor(r() * 9);
          g.fillRect(fx, fy, 2, 2);
          g.fillStyle = '#2f7a38'; g.fillRect(fx, fy + 2, 1, 2);
          break;
        }
        case O.Fire:
          g.fillStyle = '#5c5c6b'; g.fillRect(px + 2, py + 11, 12, 3);
          g.fillStyle = '#6b4423'; g.fillRect(px + 3, py + 10, 10, 2);
          break;
      }
    }
  }

  // The quest board: one sprite across four tiles.
  const bx = BOARD.x, by = BOARD.y;
  g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(bx + 2, by + 29, 60, 3);
  g.fillStyle = '#4a2a12'; g.fillRect(bx + 4, by + 2, 4, 28); g.fillRect(bx + 56, by + 2, 4, 28);
  g.fillStyle = '#6b4423'; g.fillRect(bx, by, 64, 24);
  g.fillStyle = '#8a5a30'; g.fillRect(bx + 2, by + 2, 60, 20);
  g.fillStyle = '#4a2a12'; g.fillRect(bx, by - 3, 64, 3);
  return c;
}

/** Pin position on the quest board for the i-th proposed quest. */
export function boardPin(i: number): [number, number] {
  return [BOARD.x + 4 + (i % 9) * 6.5, BOARD.y + 3 + (Math.floor(i / 9) % 2) * 10];
}
