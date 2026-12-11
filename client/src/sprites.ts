import type { HeroClass } from '../../shared/types';

type Ctx = CanvasRenderingContext2D;
export const INK = '#2e1a12';
const GOLD = '#e8b030';
const cache = new Map<string, HTMLCanvasElement>();

function mk(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return [c, c.getContext('2d')!];
}

/**
 * Paints a sprite once, gives it a one-pixel outline and caches it.
 * `tint` repaints every pixel in one colour (used for silhouettes and hit flashes).
 */
export function sprite(key: string, w: number, h: number, draw: (g: Ctx) => void, outline: string | null = INK, tint?: string) {
  const hit = cache.get(key);
  if (hit) return hit;
  const [inner, ig] = mk(w, h);
  draw(ig);
  if (tint) {
    ig.globalCompositeOperation = 'source-in';
    ig.fillStyle = tint;
    ig.fillRect(0, 0, w, h);
  }
  const [out, g] = mk(w + 2, h + 2);
  if (outline) {
    const [sil, sg] = mk(w, h);
    sg.drawImage(inner, 0, 0);
    sg.globalCompositeOperation = 'source-in';
    sg.fillStyle = outline;
    sg.fillRect(0, 0, w, h);
    for (const [ox, oy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) g.drawImage(sil, ox, oy);
  }
  g.drawImage(inner, 1, 1);
  cache.set(key, out);
  return out;
}

/** A pixel-exact filled ellipse. */
export function disc(g: Ctx, cx: number, cy: number, rx: number, ry: number, colour: string) {
  g.fillStyle = colour;
  for (let py = Math.floor(cy - ry); py <= Math.ceil(cy + ry); py++) {
    const dy = (py + 0.5 - cy) / ry;
    if (Math.abs(dy) >= 1) continue;
    const hw = rx * Math.sqrt(1 - dy * dy);
    const x0 = Math.round(cx - hw), x1 = Math.round(cx + hw);
    if (x1 > x0) g.fillRect(x0, py, x1 - x0, 1);
  }
}

/** Draws a sprite with the middle of its bottom edge at (x, y). */
export function blit(g: Ctx, img: HTMLCanvasElement, x: number, y: number) {
  g.drawImage(img, Math.round(x - img.width / 2), Math.round(y) - img.height + 1);
}

export function shadow(g: Ctx, x: number, y: number, rx: number) {
  disc(g, Math.round(x), Math.round(y), rx, Math.max(1.5, rx * 0.38), 'rgba(40,24,50,.28)');
}

export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------- heroes ----------

const SKINS = ['#f6cfa5', '#e8b88a', '#c68b5e', '#8d5a3b'];
const HAIRS = ['#5b3a1e', '#2e1a12', '#e0b050', '#b5522d', '#9a9aa6', '#f0e6d2'];
const GARB: Record<HeroClass, { top: string; shade: string; legs: string; long: boolean }> = {
  knight: { top: '#b7c2d2', shade: '#8792a8', legs: '#5d6880', long: false },
  mage: { top: '#7b52c7', shade: '#5a379e', legs: '#5a379e', long: true },
  ranger: { top: '#5aa54e', shade: '#3c7a3c', legs: '#7a5230', long: false },
  rogue: { top: '#575270', shade: '#3b3750', legs: '#2e2a3c', long: false },
  cleric: { top: '#f6f1e2', shade: '#d9cfb4', legs: '#d9cfb4', long: true },
};

/** Paints a hero facing down (0), left (1) or up (3) on a 20×28 canvas. */
function paintHero(g: Ctx, cls: HeroClass, dir: number, frame: number, atk: boolean, skin: string, hair: string) {
  g.translate(0, 2);
  const r = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  /** Mirrors weapon-hand details for the views where that hand is on the other side. */
  const mr = (c: string, x: number, y: number, w: number, h: number) => r(c, dir === 0 ? x : 20 - x - w, y, w, h);
  const garb = GARB[cls];
  const side = dir === 1;
  const bob = frame % 2;
  const hy = 3 + bob;
  const by = 12 + bob;
  const boot = '#4a2f1a';

  // legs and feet
  if (garb.long) {
    if (side) r(boot, 7, 23, 5, 1); else { r(boot, 7, 23, 2, 1); r(boot, 11, 23, 2, 1); }
  } else if (side) {
    if (frame % 2) { r(garb.legs, 6, 20, 3, 2); r(boot, 5, 22, 4, 2); r(garb.legs, 11, 20, 3, 2); r(boot, 11, 22, 3, 2); }
    else { r(garb.legs, 8, 20, 4, 2); r(boot, 7, 22, 5, 2); }
  } else {
    const l = frame === 1 ? 1 : 0, rr = frame === 3 ? 1 : 0;
    r(garb.legs, 7, 20, 2, 2 - l); r(boot, 7, 22 - l, 2, 2);
    r(garb.legs, 11, 20, 2, 2 - rr); r(boot, 11, 22 - rr, 2, 2);
  }

  // body and arms
  const bottom = garb.long ? 23 : 20;
  if (side) {
    r(garb.top, 7, by, 6, bottom - by);
    r(garb.shade, 11, by, 2, bottom - by);
    if (garb.long) r(garb.top, 6, 20, 8, 3);
    r(garb.shade, 9, by + 1, 2, 5); r(skin, 9, by + 6, 2, 1);
  } else {
    r(garb.top, 6, by, 8, bottom - by);
    r(garb.shade, 12, by, 2, bottom - by);
    if (garb.long) { r(garb.top, 5, 20, 10, 3); r(garb.shade, 13, 20, 2, 3); }
    else { r('#5b3a1e', 6, 18, 8, 1); r(GOLD, 9, 18, 2, 1); }
    r(garb.shade, 4, by, 2, 5); r(skin, 4, by + 5, 2, 1);
    r(garb.shade, 14, by, 2, 5); r(skin, 14, by + 5, 2, 1);
  }
  if (cls === 'cleric') {
    if (!side) r(GOLD, 9, by, 2, 22 - by);
    r(GOLD, side ? 6 : 5, 22, side ? 8 : 10, 1);
  }

  // head and hair
  if (side) { r(skin, 6, hy, 7, 9); r(skin, 5, hy + 1, 9, 7); }
  else { r(skin, 6, hy, 8, 9); r(skin, 5, hy + 1, 10, 7); }
  if (dir === 0) { r(hair, 6, hy - 1, 8, 1); r(hair, 5, hy, 10, 3); r(hair, 5, hy + 3, 1, 2); r(hair, 14, hy + 3, 1, 2); }
  else if (dir === 3) { r(hair, 6, hy - 1, 8, 1); r(hair, 5, hy, 10, 7); r(hair, 6, hy + 7, 8, 1); }
  else { r(hair, 6, hy - 1, 7, 1); r(hair, 5, hy, 9, 3); r(hair, 11, hy + 3, 3, 4); }

  // headgear
  if (cls === 'knight') {
    const steel = '#cfd8e3', dark = '#8f9bb0';
    if (dir === 0) { r(steel, 6, hy - 1, 8, 1); r(steel, 5, hy, 10, 3); r(steel, 5, hy + 3, 1, 4); r(steel, 14, hy + 3, 1, 4); r(dark, 5, hy + 2, 10, 1); r(steel, 9, hy + 3, 2, 2); }
    else if (dir === 3) { r(steel, 6, hy - 1, 8, 1); r(steel, 5, hy, 10, 8); r(dark, 5, hy + 4, 10, 1); }
    else { r(steel, 6, hy - 1, 7, 1); r(steel, 5, hy, 9, 3); r(steel, 9, hy + 3, 5, 5); r(dark, 5, hy + 2, 9, 1); }
    r('#d0453a', 9, hy - 3, 2, 2); r('#d0453a', 10, hy - 4, 2, 2);
  } else if (cls === 'mage') {
    const hat = '#6a42b8', dk = '#4c2d8c';
    r(hat, 6, hy - 2, 8, 3); r(hat, 7, hy - 4, 6, 2); r(hat, 9, hy - 5, 4, 1); r(dk, 11, hy - 5, 3, 1);
    r(GOLD, 6, hy, 8, 1);
    r(dk, side ? 2 : 3, hy + 1, 14, 2); r(hat, side ? 2 : 3, hy + 1, 14, 1);
  } else if (cls === 'ranger' || cls === 'rogue') {
    const hood = cls === 'ranger' ? '#3c7a3c' : '#2e2a3c';
    if (dir === 0) { r(hood, 6, hy - 1, 8, 1); r(hood, 5, hy, 10, 2); r(hood, 5, hy + 2, 1, 7); r(hood, 14, hy + 2, 1, 7); r(hair, 7, hy + 2, 6, 1); }
    else if (dir === 3) { r(hood, 6, hy - 1, 8, 1); r(hood, 5, hy, 10, 9); r(hood, 8, hy + 9, 4, 1); }
    else { r(hood, 6, hy - 1, 7, 1); r(hood, 5, hy, 9, 2); r(hood, 10, hy + 2, 4, 7); }
    if (cls === 'ranger') r(GOLD, side ? 11 : 12, hy - 3, 1, 3);
  } else if (cls === 'cleric') {
    r(GOLD, 5, hy + 1, side ? 9 : 10, 1);
  }

  // face
  if (dir === 0) { r(INK, 7, hy + 4, 1, 2); r(INK, 12, hy + 4, 1, 2); r('#eb9a86', 6, hy + 6, 1, 1); r('#eb9a86', 13, hy + 6, 1, 1); }
  if (side) r(INK, 6, hy + 4, 1, 2);
  if (cls === 'rogue') {
    if (dir === 0) r('#b23a48', 5, hy + 6, 10, 3);
    if (side) r('#b23a48', 5, hy + 6, 7, 3);
    if (dir === 3) r('#b23a48', 9, hy + 9, 2, 3);
  }

  // weapons
  const ay = atk ? -3 : 0;
  switch (cls) {
    case 'knight':
      mr('#e9f0f7', 16, 8 + ay, 2, 9); mr('#aab6c6', 17, 9 + ay, 1, 8); mr(GOLD, 15, 17 + ay, 4, 1); mr('#6b4423', 16, 18 + ay, 2, 2);
      if (dir === 0) { r('#3f6fb8', 2, by + 1, 4, 6); r(GOLD, 2, by + 1, 4, 1); r('#e9f0f7', 3, by + 3, 2, 2); }
      break;
    case 'mage':
      mr('#8a5a2e', 16, 6 + ay, 1, 18 - ay); mr('#ff8a3c', 15, 3 + ay, 3, 3); mr('#ffe14a', 16, 4 + ay, 1, 1);
      break;
    case 'ranger':
      mr('#8a5a2e', 16, 8, 1, 1); mr('#8a5a2e', 17, 9, 1, 10); mr('#8a5a2e', 16, 19, 1, 1); mr('#f0e6d2', 16, 9, 1, 10);
      if (atk) mr('#f0e6d2', 12, 13, 6, 1);
      break;
    case 'rogue':
      mr('#dfe6ee', 16, 13 + ay, 1, 4); mr(GOLD, 15, 17 + ay, 3, 1); mr('#6b4423', 16, 18 + ay, 1, 1);
      if (dir === 0) { r('#dfe6ee', 3, 13 + ay, 1, 4); r(GOLD, 2, 17 + ay, 3, 1); }
      break;
    case 'cleric':
      mr('#b98a4a', 16, 8 + ay, 1, 16 - ay); mr(GOLD, 15, 4 + ay, 3, 4); mr('#fff6c0', 16, 5 + ay, 1, 2); mr(GOLD, 14, 5 + ay, 5, 1);
      break;
  }
}

export function heroSprite(cls: HeroClass, dir: number, frame: number, atk: boolean, seed: number): HTMLCanvasElement {
  const skin = seed % SKINS.length, hair = (seed >>> 3) % HAIRS.length;
  const key = `h|${cls}|${dir}|${frame}|${atk ? 1 : 0}|${skin}|${hair}`;
  if (dir === 2) {
    let c = cache.get(key);
    if (!c) {
      const src = heroSprite(cls, 1, frame, atk, seed);
      const [flip, fg] = mk(src.width, src.height);
      fg.translate(src.width, 0);
      fg.scale(-1, 1);
      fg.drawImage(src, 0, 0);
      cache.set(key, c = flip);
    }
    return c;
  }
  return sprite(key, 20, 28, (g) => paintHero(g, cls, dir, frame, atk, SKINS[skin], HAIRS[hair]));
}

/** Draws a hero with their feet centred on (x, y). dir: 0 down, 1 left, 2 right, 3 up. */
export function drawHero(g: Ctx, x: number, y: number, cls: HeroClass, dir: number, moving: boolean, t: number, atk: boolean, seed: number) {
  const frame = moving ? Math.floor(t * 8) % 4 : 0;
  shadow(g, x, y, 6);
  g.drawImage(heroSprite(cls, dir, frame, atk, seed), Math.round(x) - 11, Math.round(y) - 27);
}

// ---------- monsters, chests, scrolls ----------

const TINTS: [string, string, string][] = [
  ['#2f7d3a', '#5fc45a', '#a6ec8a'], ['#5a2f8a', '#9a5fe0', '#cfa6f5'], ['#8a2a2a', '#e05a4a', '#f5a68a'],
  ['#2a4f8a', '#4f8fe8', '#a6d0f5'], ['#8a5412', '#f09a30', '#f8d080'], ['#4a4a5a', '#9a9ab0', '#d0d0e0'],
];
const DARK = '#1f1424';

/** Painters work in a 16-unit box, so the same monster can be drawn small in the lair and large as a boss. */
function unit(g: Ctx, u: number) {
  return {
    R: (x: number, y: number, w: number, h: number, c: string) => {
      g.fillStyle = c;
      g.fillRect(Math.round(x * u), Math.round(y * u), Math.max(1, Math.round(w * u)), Math.max(1, Math.round(h * u)));
    },
    D: (cx: number, cy: number, rx: number, ry: number, c: string) => disc(g, cx * u, cy * u, rx * u, ry * u, c),
    cut: (cx: number, cy: number, rx: number, ry: number) => {
      g.globalCompositeOperation = 'destination-out';
      disc(g, cx * u, cy * u, rx * u, ry * u, '#000');
      g.globalCompositeOperation = 'source-over';
    },
  };
}

function paintMonster(g: Ctx, kind: number, [d, b, l]: [string, string, string], u: number) {
  const { R, D, cut } = unit(g, u);
  switch (kind) {
    case 0: // slime
      D(8, 9.5, 7, 6, b); R(1, 9.5, 14, 5, b); R(2, 14.5, 12, 1, b);
      R(2, 13.5, 12, 1, d); R(2, 14.5, 12, 1, d); D(11.5, 11, 2.5, 3, d); D(10.5, 10, 2.5, 3, b);
      D(5, 6, 1.8, 1.1, l);
      D(5.5, 10, 1.6, 1.8, '#fff'); D(10.5, 10, 1.6, 1.8, '#fff'); D(5.9, 10.3, 0.8, 1, DARK); D(10.9, 10.3, 0.8, 1, DARK);
      R(7, 12.6, 2, 0.6, DARK);
      break;
    case 1: // bat
      D(3.6, 8, 3.6, 3, d); D(12.4, 8, 3.6, 3, d);
      cut(2, 11, 1.5, 1.7); cut(5, 11.3, 1.3, 1.5); cut(14, 11, 1.5, 1.7); cut(11, 11.3, 1.3, 1.5);
      D(8, 9, 3.2, 3.8, b); R(5.4, 3.6, 1.6, 2.6, b); R(9, 3.6, 1.6, 2.6, b); D(7, 7.4, 1.2, 0.8, l);
      R(6.2, 8, 1.2, 1.2, '#ff4040'); R(8.7, 8, 1.2, 1.2, '#ff4040');
      R(6.9, 10.6, 0.7, 1.2, '#fff'); R(8.5, 10.6, 0.7, 1.2, '#fff');
      break;
    case 2: // ghost
      D(8, 7, 5.5, 5.5, b); R(2.5, 7, 11, 6.5, b);
      D(4.3, 13.4, 1.9, 1.9, b); D(8, 13.4, 1.9, 1.9, b); D(11.7, 13.4, 1.9, 1.9, b);
      R(12, 6, 1.5, 7.5, d); D(5.5, 4.2, 1.6, 1, l);
      D(6, 7.6, 1, 1.6, DARK); D(10, 7.6, 1, 1.6, DARK); D(8, 10.8, 1, 1.2, DARK);
      break;
    case 3: // watcher
      R(3, 1.5, 1, 4, d); R(7.5, 0.8, 1, 3, d); R(12, 1.5, 1, 4, d);
      D(3.5, 1.6, 1.1, 1.1, l); D(8, 1, 1.1, 1.1, l); D(12.5, 1.6, 1.1, 1.1, l);
      D(8, 9, 6.2, 6.2, b); D(10.5, 11.5, 3, 3, d); D(9.6, 10.6, 3, 3, b); D(4.4, 5.4, 1.3, 0.9, l);
      D(8, 8.2, 3.6, 3.6, '#fff'); D(8, 8.4, 2.1, 2.1, '#c03030'); D(8, 8.4, 1, 1, DARK);
      R(5, 12.8, 6, 1.1, DARK); R(5.6, 12.8, 0.9, 0.6, '#fff'); R(7.6, 12.8, 0.9, 0.6, '#fff'); R(9.6, 12.8, 0.9, 0.6, '#fff');
      break;
    default: // imp
      R(11, 12, 3.4, 0.8, d); R(13.6, 10, 0.9, 2.6, d);
      R(3.4, 0.8, 1.2, 3, '#f4efe0'); R(11.4, 0.8, 1.2, 3, '#f4efe0');
      D(8, 6, 4.4, 4.2, b); R(5.4, 9.4, 5.2, 4.6, b); R(3.2, 9.8, 2.4, 1.3, b); R(10.4, 9.8, 2.4, 1.3, b);
      D(8, 11.6, 1.9, 1.9, l); R(5.4, 13.8, 2, 2, d); R(8.6, 13.8, 2, 2, d); D(6, 3.6, 1.3, 0.8, l);
      R(5.8, 5, 1.4, 1.4, '#ffe14a'); R(8.8, 5, 1.4, 1.4, '#ffe14a'); R(6.3, 5.4, 0.6, 0.8, DARK); R(9.3, 5.4, 0.6, 0.8, DARK);
      R(6.4, 7.8, 3.2, 0.7, DARK);
  }
}

export type MonsterLook = 'normal' | 'shadow' | 'flash';

/** Draws a monster with its feet centred on (x, y). */
export function drawMonster(g: Ctx, id: string, x: number, y: number, size = 1.5, look: MonsterLook = 'normal') {
  const h = hash(id);
  const kind = h % 5, tint = (h >>> 4) % TINTS.length;
  const px = Math.round(16 * size);
  const img = sprite(`m|${kind}|${tint}|${size}|${look}`, px, px, (c) => paintMonster(c, kind, TINTS[tint], size),
    look === 'shadow' ? '#120c18' : look === 'flash' ? '#ffffff' : INK,
    look === 'shadow' ? '#30253a' : look === 'flash' ? '#ffffff' : undefined);
  shadow(g, x, y, size * 6);
  blit(g, img, x, y);
}

export function drawChest(g: Ctx, x: number, y: number, open: boolean, size = 1) {
  const img = sprite(`c|${open}|${size}`, Math.round(16 * size), Math.round(14 * size), (c) => {
    const { R, D } = unit(c, size);
    R(2, 6, 12, 7.5, '#b5651d'); R(2, 12, 12, 1.5, '#8a4a16'); R(2, 6, 12, 1, '#7a3f12');
    if (open) {
      R(2, 0.5, 12, 3, '#8a4a16'); R(3, 0, 10, 0.6, '#8a4a16'); R(3, 3, 10, 3, '#3a1f10');
      D(8, 5, 4.6, 2.2, '#ffd54a'); D(6.5, 4.4, 2, 1.2, '#ffe680');
      R(6, 3.6, 0.8, 0.8, '#fffbe0'); R(9.6, 4.4, 0.8, 0.8, '#fffbe0'); R(10.4, 3.4, 1.1, 1.1, '#6fe0ff'); R(4.6, 4.6, 1.1, 1.1, '#ff6b8b');
      R(3.5, 0.5, 1.2, 3, GOLD); R(11.3, 0.5, 1.2, 3, GOLD);
    } else {
      R(2, 2, 12, 4, '#c9772f'); R(3, 1, 10, 1, '#c9772f'); R(4.6, 2.2, 6.6, 0.8, '#e09a50');
      R(3.5, 1, 1.2, 5, GOLD); R(11.3, 1, 1.2, 5, GOLD);
    }
    R(3.5, 6, 1.2, 7.5, GOLD); R(11.3, 6, 1.2, 7.5, GOLD);
    R(7, 5.4, 2, 2.6, '#ffd54a'); R(7.7, 6.2, 0.6, 1.1, INK);
  });
  shadow(g, x, y, size * 6.5);
  blit(g, img, x, y);
}

export function drawScroll(g: Ctx, x: number, y: number, size = 1) {
  const img = sprite(`s|${size}`, Math.round(12 * size), Math.round(14 * size), (c) => {
    const { R, D } = unit(c, size);
    R(2, 2, 8, 10, '#f8e8c0'); R(8.6, 2, 1.4, 10, '#e6d3a4');
    R(1, 0.6, 10, 2.2, '#e0c890'); R(1, 11.2, 10, 2.2, '#e0c890');
    R(1, 0.6, 1.2, 2.2, '#b5651d'); R(9.8, 0.6, 1.2, 2.2, '#b5651d'); R(1, 11.2, 1.2, 2.2, '#b5651d'); R(9.8, 11.2, 1.2, 2.2, '#b5651d');
    R(3.4, 4.2, 5, 0.6, '#8a6540'); R(3.4, 5.8, 4, 0.6, '#8a6540'); R(3.4, 7.4, 4.6, 0.6, '#8a6540');
    D(8, 9.6, 1.3, 1.3, '#c0392b');
  });
  shadow(g, x, y, size * 4.5);
  blit(g, img, x, y);
}

export function drawGrave(g: Ctx, x: number, y: number, size = 1) {
  const img = sprite(`g|${size}`, Math.round(12 * size), Math.round(14 * size), (c) => {
    const { R, D } = unit(c, size);
    D(6, 5, 4, 4, '#a9a9b8'); R(2, 5, 8, 8, '#a9a9b8'); R(8.4, 4, 1.6, 9, '#82828f'); D(4.6, 3.4, 1.4, 0.9, '#c8c8d4');
    R(5.5, 4, 1, 5, '#5a5a66'); R(4, 5.5, 4, 1, '#5a5a66');
    R(1, 12.4, 2.4, 1.4, '#4c9334'); R(8.8, 12.4, 2.4, 1.4, '#4c9334'); R(1.6, 11.8, 0.8, 0.8, '#ff9ec0');
  });
  shadow(g, x, y, size * 5);
  blit(g, img, x, y);
}

// ---------- scenery ----------

const rect = (g: Ctx) => (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };

export function treeSprite(variant: number) {
  if (variant === 3) {
    return sprite('tree|pine', 30, 48, (g) => {
      const r = rect(g);
      r('#7a4a26', 13, 40, 4, 8); r('#5b3a1e', 15, 40, 2, 8);
      for (let i = 2; i >= 0; i--) {
        const top = 1 + i * 10, hgt = 19, max = 8 + i * 3;
        for (let row = 0; row < hgt; row++) {
          const hw = Math.round(1 + (row * max) / hgt);
          r(row >= hgt - 2 ? '#1d4f39' : '#27664a', 15 - hw, top + row, hw * 2, 1);
          if (row < hgt - 2) r('#3c8660', 15 - hw + 1, top + row, Math.max(1, Math.round(hw * 0.7)), 1);
        }
        r('#5aa67c', 13, top + 3, 2, 1); r('#5aa67c', 10, top + 9, 3, 1);
      }
    });
  }
  return sprite(`tree|${variant}`, 34, 46, (g) => {
    const r = rect(g);
    const [d, m, l] = variant === 1 ? ['#3d7f2c', '#5da33a', '#8cc653'] : ['#2f7a3a', '#4a9a45', '#77bf5a'];
    r('#8a5a2e', 14, 28, 6, 16); r('#6b4423', 18, 28, 2, 16); r('#a8743c', 15, 31, 1, 10); r('#8a5a2e', 12, 43, 10, 2); r('#6b4423', 18, 43, 4, 2);
    disc(g, 17, 16, 16, 14, d); disc(g, 15, 14, 13, 11, m); disc(g, 22, 22, 7, 4, d);
    disc(g, 11, 9, 6, 4, l); disc(g, 20, 7, 4, 2.5, l); disc(g, 8, 17, 3, 2, l); disc(g, 17, 15, 3, 2, l);
    disc(g, 12, 23, 4, 2, d);
    if (variant === 2) {
      for (const [x, y] of [[9, 8], [15, 5], [21, 10], [25, 17], [6, 16], [16, 19], [11, 23], [22, 24], [18, 12]]) {
        r('#f7b3cf', x, y, 2, 2); r('#fff0f6', x, y, 1, 1);
      }
    }
  });
}

export function bushSprite(variant: number) {
  return sprite(`bush|${variant}`, 16, 12, (g) => {
    const r = rect(g);
    disc(g, 8, 7, 8, 5, '#3c8a3c'); disc(g, 6, 5, 5, 3, '#5fae4c'); disc(g, 11, 9, 4, 2, '#2f7a3a');
    const berry = variant ? '#ffffff' : '#e0455a';
    r(berry, 10, 5, 1, 1); r(berry, 5, 8, 1, 1); r(berry, 12, 8, 1, 1); r(berry, 8, 3, 1, 1);
  });
}

export function rockSprite(variant: number) {
  return sprite(`rock|${variant}`, 16, 12, (g) => {
    const r = rect(g);
    disc(g, 8, 7, 8, 5, '#8d8794'); disc(g, 7, 5, 5, 3, '#b3adb9'); r('#6e6875', 3, 10, 10, 1);
    if (variant) { r('#6e6875', 9, 4, 1, 4); r('#5fae4c', 2, 9, 3, 2); }
  });
}

export const barrelSprite = () => sprite('barrel', 12, 15, (g) => {
  const r = rect(g);
  r('#a8642a', 1, 2, 10, 13); r('#c9823c', 3, 2, 3, 13); r('#8a4a16', 9, 2, 2, 13);
  r('#6e6875', 1, 4, 10, 1); r('#6e6875', 1, 11, 10, 1);
  disc(g, 6, 2, 5, 2, '#8a4a16'); disc(g, 6, 2, 3.5, 1, '#6b3a12');
});

export const pillarSprite = (banner: string) => sprite(`pillar|${banner}`, 14, 34, (g) => {
  const r = rect(g);
  r('#8f8a9c', 1, 28, 12, 6); r('#a39eb2', 2, 28, 10, 1);
  r('#c9c4d4', 3, 6, 8, 22); r('#a39eb2', 8, 6, 3, 22); r('#e2def0', 4, 6, 1, 22);
  r('#8f8a9c', 1, 2, 12, 4); r('#b3aec2', 1, 2, 12, 1);
  r(banner, 4, 9, 6, 11); r(GOLD, 4, 9, 6, 1); r('#c9c4d4', 6, 19, 2, 1); r('#fff6c0', 6, 12, 2, 2);
});

export const lampSprite = () => sprite('lamp', 10, 32, (g) => {
  const r = rect(g);
  r('#3b3442', 4, 10, 2, 20); r('#3b3442', 2, 30, 6, 2);
  r('#3b3442', 2, 2, 6, 8); r('#3b3442', 3, 0, 4, 2);
  r('#ffe58a', 3, 4, 4, 5); r('#fff6c0', 4, 5, 2, 3);
});

/** The noticeboard: its cork face sits at (2..66, 14..36) inside the sprite. */
export const boardSprite = () => sprite('board', 68, 46, (g) => {
  const r = rect(g);
  r('#6b4423', 6, 12, 4, 34); r('#6b4423', 58, 12, 4, 34); r('#8a5a2e', 6, 12, 1, 34); r('#8a5a2e', 58, 12, 1, 34);
  r('#8a5a2e', 2, 14, 64, 22); r('#d9b877', 4, 16, 60, 18); r('#c9a660', 4, 32, 60, 2);
  r('#a8452f', 0, 6, 68, 7); r('#c05a3a', 4, 2, 60, 5); r('#d9744f', 8, 0, 52, 2);
  for (let x = 2; x < 68; x += 6) r('#7a2f1f', x, 8, 1, 5);
  for (let x = 7; x < 62; x += 6) r('#a8452f', x, 3, 1, 3);
  r('#7a2f1f', 0, 12, 68, 1);
});
