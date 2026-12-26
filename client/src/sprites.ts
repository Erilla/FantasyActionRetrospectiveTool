import type { HeroClass } from '../../shared/types';

type Ctx = CanvasRenderingContext2D;
export const INK = '#2e1a12';
export const GOLD = '#e8b030';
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
  ig.setTransform(1, 0, 0, 1, 0, 0);
  ig.globalCompositeOperation = 'source-over';
  rimShade(ig, w, h);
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

/** Gives a sprite volume: its lower-right rim is darkened and its upper-left rim is lit. */
function rimShade(g: Ctx, w: number, h: number) {
  const im = g.getImageData(0, 0, w, h), d = im.data, src = new Uint8ClampedArray(d);
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!src[i + 3]) continue;
      const dark = !solid(x + 1, y) || !solid(x, y + 1), light = !dark && (!solid(x - 1, y) || !solid(x, y - 1));
      for (let k = 0; k < 3; k++) {
        if (dark) d[i + k] = src[i + k] * 0.76;
        else if (light) d[i + k] = src[i + k] + (255 - src[i + k]) * 0.18;
      }
    }
  }
  g.putImageData(im, 0, 0);
}

export function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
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

  // class trimmings
  if (!side) {
    if (cls === 'knight' && dir === 0) { r('#e2e8f0', 7, by + 1, 5, 1); r('#d0453a', 9, by + 2, 2, 3); r('#8792a8', 6, by + 4, 8, 1); }
    if (cls === 'mage') { r('#ffe14a', 7, by + 5, 1, 1); r('#ffe14a', 11, by + 3, 1, 1); r('#ffe14a', 8, 21, 1, 1); r('#4c2d8c', 6, by + 7, 8, 1); }
    if (cls === 'ranger') { for (let i = 0; i < 6; i++) r('#7a5230', 6 + i, by + (dir === 0 ? i : 5 - i), 2, 1); if (dir === 3) { r('#7a5230', 10, by - 2, 3, 7); r('#f0e6d2', 10, by - 3, 1, 2); r('#f0e6d2', 12, by - 3, 1, 2); } }
    if (cls === 'rogue') { r('#8a8498', 7, by + 3, 1, 2); r('#8a8498', 12, by + 3, 1, 2); r('#b23a48', 6, 18, 8, 1); }
    if (cls === 'cleric') { r('#e0b030', 6, by, 8, 1); r('#c0392b', 9, by + 2, 2, 2); }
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
  if (dir === 0) { r('#b5654a', 9, hy + 7, 2, 1); r('#ffffff', 7, hy + 4, 1, 1); r('#ffffff', 12, hy + 4, 1, 1);
    r(INK, 7, hy + 4, 1, 2); r(INK, 12, hy + 4, 1, 2); r('#eb9a86', 6, hy + 6, 1, 1); r('#eb9a86', 13, hy + 6, 1, 1); }
  if (side) r(INK, 6, hy + 4, 1, 2);
  if (cls === 'rogue') {
    if (dir === 0) r('#b23a48', 5, hy + 6, 10, 3);
    if (side) r('#b23a48', 5, hy + 6, 7, 3);
    if (dir === 3) r('#b23a48', 9, hy + 9, 2, 3);
  }

  paintWeapon(g, cls, dir, by, atk);
}

/** What a hero carries, on the canvas `paintHero` and `paintCultist` share. */
function paintWeapon(g: Ctx, cls: HeroClass, dir: number, by: number, atk: boolean) {
  const r = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  /** Mirrors weapon-hand details for the views where that hand is on the other side. */
  const mr = (c: string, x: number, y: number, w: number, h: number) => r(c, dir === 0 ? x : 20 - x - w, y, w, h);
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

/** Paints a hero who has heard the whispers: a hooded robe with nothing in it but two eyes. They keep their weapon. */
function paintCultist(g: Ctx, cls: HeroClass, dir: number, frame: number, atk: boolean) {
  g.translate(0, 2);
  const r = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const robe = '#4a2c68', shade = '#331c4c', fold = '#6b4392', gloom = '#0f0716', eye = '#a6ff4d', bright = '#f2ffd6', cord = '#c79a4a';
  const bob = frame % 2, hy = 3 + bob, by = 12 + bob;
  /** The hem swings from side to side with each step. */
  const sway = frame === 1 ? -1 : frame === 3 ? 1 : 0;

  if (dir === 1) {
    r(robe, 7, by, 6, 23 - by); r(robe, 6, 17, 8, 6); r(robe, 5 + sway, 21, 10, 2);
    r(shade, 11, by, 2, 23 - by); r(shade, 12, 18, 2, 5); r(fold, 7, 18, 1, 5);
    r(cord, 7, by + 5, 6, 1);
    // one wide sleeve
    r(fold, 8, by + 1, 3, 1); r(shade, 8, by + 2, 3, 4); r(shade, 7, by + 5, 4, 2); r(gloom, 7, by + 7, 3, 1);
    // the hood droops behind and gapes in front
    r(robe, 6, hy - 1, 7, 1); r(robe, 5, hy, 9, 9); r(robe, 11, hy - 2, 3, 2); r(robe, 13, hy - 1, 2, 3); r(shade, 12, hy + 2, 2, 7); r(fold, 6, hy, 5, 1);
    r(gloom, 5, hy + 2, 5, 6); r(gloom, 6, hy + 1, 3, 1); r(fold, 10, hy + 2, 1, 6);
    r(eye, 5, hy + 4, 3, 1); r(bright, 6, hy + 4, 1, 1);
    r(shade, 6, hy + 8, 8, 1);
  } else {
    r(robe, 6, by, 8, 23 - by); r(robe, 5, 17, 10, 6); r(robe, 4 + sway, 21, 12, 2);
    r(shade, 12, by, 2, 23 - by); r(shade, 13, 18, 2, 5); r(fold, 6, 18, 1, 5); r(shade, 9, 18, 1, 5);
    r(cord, 6, by + 5, 8, 1);
    for (const x of [3, 14]) { r(fold, x, by + 1, 3, 1); r(shade, x, by + 2, 3, 5); r(gloom, x, by + 7, 3, 1); }
    r(robe, 7, hy - 2, 6, 1); r(robe, 9, hy - 3, 3, 1); r(robe, 6, hy - 1, 8, 1); r(robe, 5, hy, 10, 9); r(robe, 4, hy + 3, 12, 5);
    r(shade, 14, hy + 2, 2, 6); r(fold, 7, hy - 1, 5, 1);
    if (dir === 0) {
      r(cord, 11, by + 6, 1, 3); r(eye, 9, by + 2, 2, 1);
      r(gloom, 6, hy + 2, 8, 6); r(gloom, 7, hy + 1, 6, 1); r(fold, 5, hy + 2, 1, 6); r(fold, 6, hy + 1, 1, 1);
      r(eye, 7, hy + 4, 2, 1); r(eye, 11, hy + 4, 2, 1); r(eye, 7, hy + 5, 1, 1); r(eye, 12, hy + 5, 1, 1); r(bright, 8, hy + 4, 1, 1); r(bright, 11, hy + 4, 1, 1);
    } else {
      r(shade, 9, hy, 1, 9); r(fold, 6, hy + 1, 1, 6);
    }
    r(shade, 6, hy + 8, 8, 1);
  }
  paintWeapon(g, cls, dir, by, atk);
}

const CLASS_ICONS: Record<HeroClass | 'cultist', string[]> = {
  knight: ['ssssssss', 'sbbwwbbs', 'sbbwwbbs', 'swwwwwws', 'sbbwwbbs', '.sbwwbs.', '..sbbs..', '...ss...'],
  mage: ['.....pp.', '....ppv.', '...ppv..', '...ppv..', '..ypppv.', '..ppppv.', '.yyyyyy.', 'pppppppv'],
  ranger: ['.wtt....', '.w..t...', '.w...t..', 'gnnnnnns', '.w...t..', '.w..t...', '.wtt....', '........'],
  rogue: ['......ws', '.....wss', '....wss.', '.y.wss..', '.yyss...', '..yy....', '.t.yy...', 't.......'],
  cleric: ['...yy...', '...yy...', 'yyyyyyyy', 'yyyyyyyy', '...yy...', '...yy...', '...yy...', '...yy...'],
  cultist: ['..vvvv..', '.vvvvvv.', 'vvkkkkvv', 'vkkkkkkv', 'vkekkekv', 'vkkkkkkv', 'vvkkkkvv', '.vvvvvv.'],
};
const ICON_INKS: Record<string, string> = { s: '#aab4c8', w: '#ffffff', b: '#3f7fc0', p: '#8a55d8', v: '#5b3590', y: '#f2bd36', t: '#9a5a2a', n: '#c79a4a', g: '#5cb84a', k: '#0f0716', e: '#a6ff4d' };
/** A little badge for a class: shield, hat, bow, dagger, cross, or a cultist's hood. */
export const classIcon = (cls: HeroClass | 'cultist') => sprite(`icon|${cls}`, 8, 8, (g) => CLASS_ICONS[cls].forEach((row, y) => [...row].forEach((c, x) => {
  if (c === '.') return;
  g.fillStyle = ICON_INKS[c];
  g.fillRect(x, y, 1, 1);
})));

export function heroSprite(cls: HeroClass, dir: number, frame: number, atk: boolean, seed: number, cultist = false): HTMLCanvasElement {
  const skin = seed % SKINS.length, hair = (seed >>> 3) % HAIRS.length;
  const key = `h|${cls}|${dir}|${frame}|${atk ? 1 : 0}|${cultist ? 'cultist' : `${skin}|${hair}`}`;
  if (dir === 2) {
    let c = cache.get(key);
    if (!c) {
      const src = heroSprite(cls, 1, frame, atk, seed, cultist);
      const [flip, fg] = mk(src.width, src.height);
      fg.translate(src.width, 0);
      fg.scale(-1, 1);
      fg.drawImage(src, 0, 0);
      cache.set(key, c = flip);
    }
    return c;
  }
  return sprite(key, 20, 28, (g) => (cultist ? paintCultist(g, cls, dir, frame, atk) : paintHero(g, cls, dir, frame, atk, SKINS[skin], HAIRS[hair])));
}

const crownSprite = () => sprite('crown', 9, 5, (g) => {
  const r = rect(g);
  r(GOLD, 0, 2, 9, 3); for (const x of [0, 4, 8]) r(GOLD, x, 0, 1, 2);
  r('#fff2a0', 0, 2, 9, 1); r('#e0455a', 4, 3, 1, 1); r('#6fe0ff', 2, 3, 1, 1); r('#6fe0ff', 6, 3, 1, 1);
});

const partyHatSprite = (tint: number) => sprite(`partyhat|${tint}`, 7, 8, (g) => {
  const r = rect(g), [a, b] = [['#e0455a', '#ffd54a'], ['#3f6fb8', '#ffffff'], ['#2f8a3a', '#ffe14a'], ['#8a55d8', '#ff9ec0']][tint];
  for (let y = 1; y < 8; y++) r(y % 3 ? a : b, 3 - Math.floor(y / 2.4), y, 1 + 2 * Math.floor(y / 2.4), 1);
  r('#ffffff', 3, 0, 1, 1);
});
/** A paper hat, for the `i`-th hero of a conga, on a head drawn by `drawHero` at (x, y). */
export const drawPartyHat = (g: Ctx, x: number, y: number, dir: number, i: number) => blit(g, partyHatSprite(i % 4), Math.round(x) + (dir === 1 ? -0.5 : 0.5), Math.round(y) - 20);

/** The grey hat of a wizard everyone has heard of. */
const greyHatSprite = () => sprite('greyhat', 14, 11, (g) => {
  const r = rect(g), [hat, dark, light] = ['#8d919c', '#666a76', '#b4b8c2'];
  r(hat, 0, 9, 14, 2); r(dark, 1, 10, 12, 1);
  r(hat, 3, 6, 8, 3); r(hat, 4, 4, 7, 2); r(hat, 6, 2, 5, 2); r(hat, 8, 1, 4, 1); r(hat, 10, 0, 3, 1);
  r(light, 4, 5, 1, 3); r(light, 6, 3, 1, 2); r(dark, 3, 8, 8, 1); r(dark, 9, 4, 1, 3);
});
/** That hat, on a head drawn by `drawHero` at (x, y). */
const drawGreyHat = (g: Ctx, x: number, y: number, dir: number) => blit(g, greyHatSprite(), Math.round(x) + (dir === 1 ? -0.5 : 0.5), Math.round(y) - 18);

function paintChicken(g: Ctx, dir: number, frame: number, flap: boolean) {
  const r = rect(g), [white, shade, red, beak] = ['#fbf6ea', '#d8cdb8', '#e0453a', '#f09a30'];
  const step = frame === 1 ? 1 : frame === 3 ? -1 : 0;
  if (dir === 1) {
    r(beak, 6 + step, 12, 1, 3); r(beak, 5 + step, 14, 2, 1); r(beak, 9 - step, 12, 1, 3); r(beak, 8 - step, 14, 2, 1);
    r(white, 4, 7, 9, 5); r(white, 5, 12, 7, 1); r(white, 11, 4, 3, 5); r(shade, 13, 3, 1, 4); r(shade, 5, 11, 8, 1);
    r(white, 2, 2, 4, 7); r(red, 2, 0, 1, 2); r(red, 4, 0, 1, 2); r(red, 2, 1, 4, 1);
    r(beak, 0, 4, 2, 2); r(red, 2, 6, 1, 2); r(INK, 3, 4, 1, 1);
    if (flap) { r(shade, 7, 3, 5, 2); r(shade, 8, 5, 4, 3); } else { r(shade, 7, 8, 4, 2); r(shade, 8, 10, 2, 1); }
    return;
  }
  r(beak, 5, 12, 1, step > 0 ? 2 : 3); r(beak, 9, 12, 1, step < 0 ? 2 : 3);
  r(white, 3, 6, 9, 6); r(white, 4, 12, 7, 1); r(white, 5, 2, 5, 5); r(shade, 4, 12, 7, 1);
  if (flap) { r(shade, 0, 5, 3, 3); r(shade, 12, 5, 3, 3); } else { r(shade, 2, 7, 2, 4); r(shade, 11, 7, 2, 4); }
  r(red, 5, 1, 5, 1); r(red, 5, 0, 1, 1); r(red, 7, 0, 1, 1); r(red, 9, 0, 1, 1);
  if (dir === 0) { r(INK, 5, 4, 1, 1); r(INK, 9, 4, 1, 1); r(beak, 6, 4, 3, 2); r(red, 7, 6, 1, 2); } else { r(shade, 6, 8, 3, 3); r(shade, 7, 7, 1, 5); }
}
const chickenSprite = (dir: number, frame: number, flap: boolean): HTMLCanvasElement => {
  const key = `chicken|${dir}|${frame}|${flap}`;
  if (dir !== 2) return sprite(key, 15, 15, (g) => paintChicken(g, dir, frame, flap));
  let c = cache.get(key);
  if (!c) {
    const src = chickenSprite(1, frame, flap), [flip, fg] = mk(src.width, src.height);
    fg.translate(src.width, 0); fg.scale(-1, 1); fg.drawImage(src, 0, 0);
    cache.set(key, c = flip);
  }
  return c;
};
/** Draws a hero who is a chicken for now, like `drawHero`. A crown stays on through it all. */
export function drawChicken(g: Ctx, x: number, y: number, dir: number, moving: boolean, t: number, atk: boolean, crown: boolean) {
  const frame = moving ? Math.floor(t * 10) % 4 : 0;
  shadow(g, x, y, 5);
  blit(g, chickenSprite(dir, frame, atk), x, y);
  if (crown) blit(g, crownSprite(), Math.round(x) + (dir === 1 ? -3.5 : dir === 2 ? 3.5 : 0.5), Math.round(y) - 13);
}

/** Draws a hero with their feet centred on (x, y). dir: 0 down, 1 left, 2 right, 3 up. */
export function drawHero(g: Ctx, x: number, y: number, cls: HeroClass, dir: number, moving: boolean, t: number, atk: boolean, seed: number, cultist = false, crown = false, greyHat = false) {
  const frame = moving ? Math.floor(t * 8) % 4 : 0;
  shadow(g, x, y, 6);
  g.drawImage(heroSprite(cls, dir, frame, atk, seed, cultist), Math.round(x) - 11, Math.round(y) - 27);
  // it bobs with the head as they walk
  if (crown) blit(g, crownSprite(), Math.round(x) + (dir === 1 ? -0.5 : 0.5), Math.round(y) - 20 + (frame % 2));
  else if (greyHat) drawGreyHat(g, x, y + (frame % 2), dir);
}

// ---------- monsters, chests, scrolls ----------

const TINTS: [string, string, string][] = [
  ['#2f7d3a', '#5fc45a', '#a6ec8a'], ['#5a2f8a', '#9a5fe0', '#cfa6f5'], ['#8a2a2a', '#e05a4a', '#f5a68a'],
  ['#2a4f8a', '#4f8fe8', '#a6d0f5'], ['#8a5412', '#f09a30', '#f8d080'], ['#4a4a5a', '#9a9ab0', '#d0d0e0'],
];
export const DARK = '#1f1424';

/** Painters work in a 16-unit box, so the same monster can be drawn small in the lair and large as a boss. */
export function unit(g: Ctx, u: number) {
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
    case 5: // golem
      R(0.6, 6, 3, 6.6, b); R(12.4, 6, 3, 6.6, b); R(0.2, 11, 3.6, 3, d); R(12.2, 11, 3.6, 3, d); R(0.6, 6, 3, 0.9, l); R(12.4, 6, 3, 0.9, l);
      R(4, 12.6, 3, 3.2, d); R(9, 12.6, 3, 3.2, d); R(3, 5.2, 10, 8, b); R(10.6, 6.4, 2.4, 6.8, d); R(3, 5.2, 10, 0.9, l);
      R(5, 0.8, 6, 5, b); R(5, 0.8, 6, 0.8, l); R(9.6, 1.8, 1.4, 4, d); R(4.6, 2.3, 6.8, 0.8, d);
      R(5.8, 3.2, 1.6, 1.1, '#ffe14a'); R(8.6, 3.2, 1.6, 1.1, '#ffe14a'); R(6.4, 4.9, 3.2, 0.5, DARK);
      R(6.6, 7.6, 2.8, 2.8, DARK); R(7.1, 8.1, 1.8, 1.8, '#ff9a3c'); R(7.6, 8.6, 0.8, 0.8, '#fff2a0');
      R(4.2, 7.4, 0.5, 2, d); R(4.7, 9.2, 1, 0.5, d); R(11, 10.6, 0.5, 1.8, DARK); R(1.6, 8, 0.5, 1.6, d);
      break;
    case 6: // serpent
      D(8, 13.4, 7, 2.5, d); D(8, 12.9, 6.6, 2.2, b); D(5, 12, 1.8, 0.6, l); D(8, 11, 4.9, 1.9, d); D(8, 10.5, 4.6, 1.7, b); D(6, 9.8, 1.3, 0.5, l);
      R(13.6, 10.4, 1, 2.6, b); R(14.2, 9, 0.9, 1.8, l);
      D(8, 6.2, 5.2, 4.6, d); D(8, 6, 4.6, 4.2, b); R(6.4, 6, 3.2, 5, l); for (const y of [7.4, 8.6, 9.8]) R(6.4, y, 3.2, 0.4, d);
      D(8, 3.8, 2.8, 2.7, b); D(7, 2.1, 1, 0.6, l); D(4.6, 6.2, 0.7, 1.3, l); D(11.4, 6.2, 0.7, 1.3, l);
      R(5.9, 3, 1.5, 1.4, '#ffe14a'); R(8.6, 3, 1.5, 1.4, '#ffe14a'); R(6.5, 3, 0.5, 1.4, DARK); R(9, 3, 0.5, 1.4, DARK);
      R(6.4, 5.2, 3.2, 0.5, DARK); R(6.7, 5.4, 0.6, 1.1, '#fff'); R(8.7, 5.4, 0.6, 1.1, '#fff'); R(7.7, 5.6, 0.6, 1.8, '#ff4060'); R(7.2, 7.2, 0.6, 0.6, '#ff4060'); R(8.2, 7.2, 0.6, 0.6, '#ff4060');
      break;
    case 7: // toadstool
      D(8, 11, 3.8, 4.6, '#efe2c4'); R(10, 9, 1.8, 5.4, '#cdb98f'); D(6, 14.8, 1.7, 1.1, d); D(10, 14.8, 1.7, 1.1, d);
      D(3.4, 11.4, 1.3, 1, '#efe2c4'); D(12.6, 11.4, 1.3, 1, '#cdb98f');
      D(8, 6.4, 7.6, 5.6, b); D(8, 8.4, 7, 1.7, d); D(8, 8.2, 5, 0.9, DARK);
      D(4.2, 5, 1.5, 1.3, l); D(9.4, 2.9, 1.7, 1.2, l); D(13, 5.6, 1.1, 1.3, l); D(7.4, 6, 0.9, 0.7, l);
      R(5.6, 9.8, 1.5, 1.6, DARK); R(8.9, 9.8, 1.5, 1.6, DARK); R(6, 10.1, 0.6, 0.6, '#ff5a4a'); R(9.3, 10.1, 0.6, 0.6, '#ff5a4a');
      R(6, 12.4, 4, 1, DARK); R(6.5, 12.4, 0.6, 0.6, '#fff'); R(8.9, 12.4, 0.6, 0.6, '#fff');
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

/** How many kinds of ordinary monster there are, and which of them a card is: by its id, so the same for everyone and for good. */
export const MONSTER_KINDS = 8;
export const monsterKind = (id: string) => hash(id) % MONSTER_KINDS;
export type MonsterLook = 'normal' | 'shadow' | 'flash';

/** Draws a monster with its feet centred on (x, y). */
export function drawMonster(g: Ctx, id: string, x: number, y: number, size = 1.5, look: MonsterLook = 'normal') {
  const h = hash(id);
  const kind = monsterKind(id), tint = (h >>> 4) % TINTS.length;
  const px = Math.round(16 * size);
  const img = sprite(`m|${kind}|${tint}|${size}|${look}`, px, px, (c) => paintMonster(c, kind, TINTS[tint], size),
    look === 'shadow' ? '#120c18' : look === 'flash' ? '#ffffff' : INK,
    look === 'shadow' ? '#30253a' : look === 'flash' ? '#ffffff' : undefined);
  shadow(g, x, y, size * 6);
  blit(g, img, x, y);
}

/** Where the top of each kind of monster's head is, in its 16-unit box. */
const CROWNS = [4.6, 6, 2.6, 3.9, 2.9, 2.4, 2.6, 2.6];
export const headTop = (id: string) => CROWNS[monsterKind(id)];
/** A tiny hard hat, on a monster drawn by `drawMonster` at (x, y). */
export function drawHardHat(g: Ctx, id: string, x: number, y: number, size: number) {
  const img = sprite(`hardhat|${size}`, Math.round(8 * size), Math.round(3.6 * size), (c) => {
    const { R, D } = unit(c, size);
    D(4, 2.8, 3, 2.7, '#ffc62a'); R(0.3, 2.6, 7.4, 1, '#ffc62a'); R(0.3, 3.2, 7.4, 0.4, '#d08a10');
    R(3.5, 0.1, 1, 2.6, '#ffe58a'); R(1.9, 1.2, 0.5, 1.3, '#d08a10'); R(5.6, 1.2, 0.5, 1.3, '#d08a10');
  });
  blit(g, img, x, y - Math.round((16 - headTop(id)) * size));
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

const rect = (g: Ctx) => (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
type Pal = [string, string, string, string];
const LEAF: Pal[] = [
  ['#1f6a2a', '#2f8a35', '#4aa63f', '#7acb4c'],
  ['#3d7a1f', '#5a9a2c', '#7ab83a', '#a6d65a'],
  ['#1a5a34', '#2a7a48', '#3c9658', '#62b872'],
];

/** Dabs texture onto whatever is already painted, without spilling outside it. */
function dab(g: Ctx, n: number, rnd: () => number, w: number, h: number, pick: (x: number, y: number) => string, big = true) {
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h;
    if (big) disc(g, x, y, 1.5 + rnd() * 2.5, 1 + rnd() * 1.6, pick(x, y));
    else { g.fillStyle = pick(x, y); g.fillRect(Math.round(x), Math.round(y), rnd() < 0.4 ? 2 : 1, 1); }
  }
  g.globalCompositeOperation = 'source-over';
}

function paintLeafy(g: Ctx, w: number, h: number, seed: number, pal: Pal, fruit?: string) {
  const r = rect(g), rnd = seeded(seed);
  const cx = w / 2, cw = w / 2 - 1, ch = (h - 15) / 2, cy = ch + 1, top = ch * 2 - 7;
  r('#7a4a26', cx - 3, top, 7, h - top - 2); r('#5b3a1e', cx + 2, top, 2, h - top - 2); r('#a8743c', cx - 2, top + 3, 1, h - top - 8);
  r('#5b3a1e', cx - 1, top + 8, 1, 4); r('#5b3a1e', cx, top + 15, 1, 3);
  r('#7a4a26', cx - 6, h - 3, 13, 3); r('#5b3a1e', cx + 3, h - 3, 4, 3); r('#7a4a26', cx - 8, h - 1, 4, 1);
  disc(g, cx, cy, cw * 0.82, ch * 0.82, pal[1]);
  for (let i = 0; i < 10; i++) disc(g, cx + (rnd() - 0.5) * cw * 1.05, cy + (rnd() - 0.5) * ch * 0.95, cw * 0.48, ch * 0.5, pal[1]);
  const tone = (x: number, y: number) => {
    const t = (x / w) * 0.55 + (y / (ch * 2)) * 0.75 + (rnd() - 0.5) * 0.55;
    return t > 0.95 ? pal[0] : t > 0.6 ? pal[1] : t > 0.32 ? pal[2] : pal[3];
  };
  g.save();
  g.beginPath(); g.rect(0, 0, w, top + 5); g.clip();
  dab(g, 90, rnd, w, top + 4, tone);
  dab(g, 70, rnd, w, top + 4, (x, y) => (rnd() < 0.5 ? pal[0] : tone(x, y - 6)), false);
  if (fruit) {
    g.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 12; i++) { const x = 4 + rnd() * (w - 9), y = 4 + rnd() * (top - 6); r(fruit, x, y, 2, 2); r('#ffffff', x, y, 1, 1); }
    g.globalCompositeOperation = 'source-over';
  }
  g.restore();
}

function paintPine(g: Ctx, seed: number) {
  const r = rect(g), rnd = seeded(seed);
  r('#7a4a26', 13, 42, 5, 10); r('#5b3a1e', 16, 42, 2, 10); r('#7a4a26', 11, 51, 9, 1);
  for (let i = 3; i >= 0; i--) {
    const top = 1 + i * 9, hgt = 18, max = 6 + i * 3;
    for (let row = 0; row < hgt; row++) {
      const hw = Math.round(1 + (row * max) / hgt) + (row % 4 === 3 ? 1 : 0);
      r(row >= hgt - 2 ? '#123f2c' : '#1f5a40', 15 - hw, top + row, hw * 2 + 1, 1);
    }
  }
  dab(g, 120, rnd, 31, 44, (x, y) => (x < 13 ? (rnd() < 0.5 ? '#3c8660' : '#5aa67c') : rnd() < 0.6 ? '#27664a' : '#123f2c'), false);
  dab(g, 26, rnd, 31, 44, (x) => (x < 14 ? '#3c8660' : '#1a4f39'));
}

function paintPalm(g: Ctx) {
  const r = rect(g);
  for (let i = 0; i < 26; i++) { const x = 15 + Math.round(Math.sin(i / 9) * 3); r(i % 4 === 0 ? '#8a6a3a' : '#b98a4a', x, 20 + i, 4, 1); r('#d9b877', x, 20 + i, 1, 1); }
  for (const [ax, ay] of [[-1, -0.25], [1, -0.25], [-0.85, 0.3], [0.85, 0.3], [-0.35, -0.6], [0.35, -0.6], [0, 0.5]]) {
    for (let t = 0; t <= 1; t += 0.05) {
      const x = 17 + ax * t * 15, y = 17 + ay * t * 10 + t * t * 9;
      disc(g, x, y, 2.6 - t * 1.6, 1.8 - t * 0.6, t > 0.6 ? '#2f8a35' : '#4aa63f');
      if (t > 0.1) r('#7acb4c', x, y - 1, 1, 1);
    }
  }
  disc(g, 15, 20, 2, 2, '#6b4423'); disc(g, 19, 21, 2, 2, '#5b3a1e'); r('#a8743c', 14, 19, 1, 1);
}

/** 0–2 oaks, 3 blossom, 4 apple, 5 a great oak, 6–7 pines, 8 a palm. */
export function treeSprite(variant: number) {
  if (variant === 8) return sprite('tree|palm', 34, 47, paintPalm);
  if (variant >= 6) return sprite(`tree|pine${variant}`, 31, 53, (g) => paintPine(g, variant * 31));
  if (variant === 5) return sprite('tree|great', 48, 62, (g) => paintLeafy(g, 48, 62, 77, LEAF[0]));
  return sprite(`tree|${variant}`, 36, 49, (g) => paintLeafy(g, 36, 49, 11 + variant * 7, LEAF[variant === 4 ? 0 : variant % 3], variant === 3 ? '#f7a6c8' : variant === 4 ? '#e03a3a' : undefined));
}

export function bushSprite(variant: number) {
  return sprite(`bush|${variant}`, 18, 13, (g) => {
    const rnd = seeded(variant + 5);
    disc(g, 9, 8, 9, 5, '#2f8a35'); disc(g, 5, 6, 4, 4, '#2f8a35'); disc(g, 12, 5, 5, 4, '#2f8a35');
    dab(g, 30, rnd, 18, 13, (x, y) => (x + y * 1.4 > 20 ? '#1f6a2a' : x + y < 11 ? '#7acb4c' : '#4aa63f'));
    dab(g, 20, rnd, 18, 13, () => '#1f6a2a', false);
    const berry = variant === 1 ? '#ffffff' : variant === 2 ? '#6f8cff' : '#e0455a';
    for (const [x, y] of [[11, 5], [5, 8], [13, 9], [8, 3], [3, 5], [15, 6]]) { g.fillStyle = berry; g.fillRect(x, y, 2, 2); g.fillStyle = '#fff'; g.fillRect(x, y, 1, 1); }
  });
}

export function rockSprite(variant: number) {
  return sprite(`rock|${variant}`, 18, 13, (g) => {
    const r = rect(g), rnd = seeded(variant + 40);
    disc(g, 9, 8, 9, 5, '#8d8794'); disc(g, 7, 6, 6, 5, '#8d8794'); disc(g, 13, 8, 4, 4, '#8d8794');
    dab(g, 22, rnd, 18, 13, (x, y) => (x + y * 1.3 > 19 ? '#6e6875' : x + y < 12 ? '#c4bfca' : '#a39eab'));
    dab(g, 18, rnd, 18, 13, () => (rnd() < 0.5 ? '#6e6875' : '#d6d2dc'), false);
    r('#5a5560', 10, 4, 1, 4); r('#5a5560', 9, 7, 1, 2);
    if (variant) { g.globalCompositeOperation = 'source-atop'; disc(g, 4, 10, 4, 2, '#4aa63f'); disc(g, 14, 11, 3, 1.5, '#2f8a35'); g.globalCompositeOperation = 'source-over'; }
  });
}

export const barrelSprite = () => sprite('barrel', 12, 16, (g) => {
  const r = rect(g);
  r('#a8642a', 1, 3, 10, 13); r('#c9823c', 3, 3, 3, 13); r('#8a4a16', 9, 3, 2, 13);
  for (const x of [3, 6, 9]) r('#7a3f12', x, 3, 1, 13);
  r('#6e6875', 1, 5, 10, 1); r('#b3adb9', 2, 5, 3, 1); r('#6e6875', 1, 12, 10, 1); r('#b3adb9', 2, 12, 3, 1);
  disc(g, 6, 3, 5, 2.5, '#8a4a16'); disc(g, 6, 3, 3.5, 1.4, '#6b3a12'); r('#a8642a', 5, 3, 2, 1);
});

export const crateSprite = () => sprite('crate', 14, 14, (g) => {
  const r = rect(g);
  r('#c9823c', 0, 0, 14, 14); r('#a8642a', 0, 0, 14, 2); r('#a8642a', 0, 12, 14, 2); r('#a8642a', 0, 0, 2, 14); r('#a8642a', 12, 0, 2, 14);
  for (let i = 0; i < 10; i++) { r('#8a4a16', 2 + i, 2 + i, 2, 1); r('#e09a50', 3 + i, 2 + i, 1, 1); }
  r('#6e6875', 0, 0, 1, 1); r('#6e6875', 13, 0, 1, 1); r('#6e6875', 0, 13, 1, 1); r('#6e6875', 13, 13, 1, 1);
});

export const haySprite = () => sprite('hay', 16, 13, (g) => {
  const r = rect(g), rnd = seeded(3);
  r('#e8c04a', 0, 1, 16, 12);
  dab(g, 60, rnd, 16, 13, () => (rnd() < 0.5 ? '#c99a2e' : '#fbe07a'), false);
  r('#8a5a2e', 4, 1, 1, 12); r('#8a5a2e', 11, 1, 1, 12); r('#fbe07a', 2, 0, 2, 1); r('#fbe07a', 8, 0, 3, 1);
});

export const pillarSprite = (banner: string) => sprite(`pillar|${banner}`, 14, 36, (g) => {
  const r = rect(g);
  r('#8f8a9c', 0, 30, 14, 6); r('#b3aec2', 1, 30, 12, 1); r('#6e6a7c', 0, 35, 14, 1);
  r('#c9c4d4', 3, 7, 8, 23); r('#a39eb2', 8, 7, 3, 23); r('#e2def0', 4, 7, 1, 23);
  for (const y of [12, 18, 24]) r('#a39eb2', 3, y, 8, 1);
  r('#8f8a9c', 1, 3, 12, 4); r('#b3aec2', 1, 3, 12, 1); r('#8f8a9c', 2, 1, 10, 2);
  r(banner, 4, 10, 6, 12); r(GOLD, 4, 10, 6, 1); r('#c9c4d4', 6, 21, 2, 1); r('#fff6c0', 6, 13, 2, 2); r(GOLD, 5, 17, 4, 1);
  r('#4aa63f', 1, 29, 3, 2); r('#2f8a35', 10, 31, 3, 1);
});

export const brazierSprite = () => sprite('brazier', 14, 16, (g) => {
  const r = rect(g);
  r('#3b3442', 6, 7, 2, 7); r('#3b3442', 3, 14, 8, 2); r('#5a5266', 4, 14, 3, 1);
  r('#3b3442', 1, 2, 12, 5); r('#5a5266', 2, 2, 10, 1); r('#e8501c', 3, 3, 8, 1); r('#3b3442', 3, 6, 8, 2);
});

/** A lamp post; its glass (2..8, 4..10) glows when lit. */
export const lampSprite = (lit: boolean) => sprite(`lamp|${lit}`, 10, 34, (g) => {
  const r = rect(g);
  r('#3b3442', 4, 11, 2, 21); r('#5a5266', 4, 11, 1, 21); r('#3b3442', 2, 32, 6, 2); r('#3b3442', 3, 20, 4, 1);
  r('#3b3442', 1, 2, 8, 9); r('#3b3442', 3, 0, 4, 2); r('#5a5266', 2, 2, 6, 1);
  if (lit) { r('#ffe58a', 2, 4, 6, 6); r('#fff6c0', 3, 5, 3, 3); r('#ffb02e', 4, 8, 2, 2); }
  else { r('#6a7a8a', 2, 4, 6, 6); r('#9aaab8', 3, 5, 2, 2); r('#4a5260', 4, 8, 2, 2); }
  r('#3b3442', 4, 4, 1, 6);
});

/** A bronze gong in a wooden frame; the disc hangs at (5..15, 8..18). */
export const gongSprite = () => sprite('gong', 20, 28, (g) => {
  const r = rect(g);
  r('#6b4423', 1, 2, 3, 26); r('#6b4423', 16, 2, 3, 26); r('#8a5a2e', 1, 2, 1, 26); r('#8a5a2e', 16, 2, 1, 26);
  r('#5b3a1e', 0, 1, 20, 3); r('#a8743c', 0, 1, 20, 1); r('#c4472e', 0, 0, 3, 2); r('#c4472e', 17, 0, 3, 2);
  r('#d9b877', 7, 4, 1, 4); r('#d9b877', 12, 4, 1, 4);
  disc(g, 10, 13, 6, 6, '#8a5a12'); disc(g, 10, 13, 5, 5, '#e8b030'); disc(g, 10, 13, 2.5, 2.5, '#c98a1e');
  r('#fff2a0', 7, 10, 2, 1); r('#fff2a0', 6, 11, 1, 2);
  r('#3b3442', 2, 25, 16, 2);
});

/** A small notice board where the quest log is pinned. */
export const noticeSprite = () => sprite('notice', 22, 28, (g) => {
  const r = rect(g);
  r('#6b4423', 3, 14, 3, 14); r('#6b4423', 16, 14, 3, 14);
  r('#8a5a2e', 0, 2, 22, 16); r('#a8743c', 0, 2, 22, 1); r('#d9b877', 2, 4, 18, 12);
  r('#5b2412', 0, 0, 22, 2); r('#c4472e', 1, 0, 20, 1);
  for (const [x, y, done] of [[3, 5, 1], [11, 5, 0], [4, 10, 0], [12, 10, 1]] as [number, number, number][]) {
    r('#fff6dc', x, y, 6, 5); r('#b9a37a', x + 1, y + 2, 4, 1); r(done ? '#2f8a3a' : '#c0392b', x + 2, y - 1, 2, 2);
  }
});

/** A straw training dummy on a post. */
export const dummySprite = () => sprite('dummy', 16, 28, (g) => {
  const r = rect(g);
  r('#6b4423', 7, 12, 2, 16); r('#6b4423', 2, 12, 12, 2);
  disc(g, 8, 17, 5, 6, '#d9b45a'); r('#b98a3a', 4, 16, 8, 1); r('#b98a3a', 4, 19, 8, 1); r('#a35a1e', 3, 17, 10, 1);
  disc(g, 8, 6, 4, 4, '#e8c870'); r('#b98a3a', 5, 4, 6, 1);
  r('#c0392b', 6, 5, 4, 1); r('#c0392b', 7, 7, 2, 1); r('#fff6dc', 7, 6, 2, 1);
  r('#e8c870', 1, 11, 2, 3); r('#e8c870', 13, 11, 2, 3);
});

export const wellSprite = () => sprite('well', 24, 32, (g) => {
  const r = rect(g);
  r('#6b4423', 2, 8, 2, 16); r('#6b4423', 20, 8, 2, 16);
  for (let y = 0; y < 8; y++) { const inset = Math.max(0, 6 - y); r(y % 3 === 2 ? '#7a2a1c' : '#c4472e', inset, y, 24 - inset * 2, 1); }
  r('#e0694a', 6, 0, 12, 1); r('#5b2412', 0, 8, 24, 1);
  r('#8a5a2e', 4, 11, 16, 2); r('#d9b877', 11, 13, 1, 6); r('#8d8794', 9, 18, 5, 4); r('#b3adb9', 9, 18, 5, 1);
  r('#8d8794', 1, 22, 22, 10); disc(g, 12, 22, 11, 3, '#a39eab'); disc(g, 12, 22, 8, 2, '#1f3a5a'); r('#4fa6d6', 9, 22, 3, 1);
  for (let y = 25; y < 32; y += 3) for (let x = (y % 2) * 3 + 1; x < 23; x += 6) { r('#6e6875', x, y, 1, 3); r('#6e6875', 1, y + 2, 22, 1); }
  r('#4aa63f', 1, 30, 4, 2); r('#4aa63f', 18, 31, 4, 1);
});

/** `look` turns its head left (-1) or right (1). */
export const scarecrowSprite = (look = 0, blink = false) => sprite(`scarecrow|${look}|${blink}`, 20, 32, (g) => {
  const r = rect(g);
  r('#6b4423', 9, 14, 2, 18); r('#6b4423', 1, 14, 18, 2);
  r('#3f6fb8', 5, 13, 10, 10); r('#2f5590', 12, 13, 3, 10); r('#e8c04a', 0, 13, 3, 4); r('#e8c04a', 17, 13, 3, 4);
  r('#e0455a', 8, 15, 2, 2); r('#e8c04a', 5, 23, 10, 2);
  r('#f0d9a0', 6, 5, 8, 8);
  const face = look * 2;
  for (const x of [8, 11]) if (blink) r('#8a5a2e', x + face, 9, 1, 1); else r(INK, x + face, 8, 1, 2);
  r('#b5654a', 8 + face, 11, 4, 1);
  r('#c9823c', 3 + look, 4, 14, 2); r('#c9823c', 6, 0, 8, 4); r('#8a4a16', 6, 3, 8, 1); r('#e09a50', 7, 0, 3, 1);
});

/** The stone from inside a broken rock, with the sword standing in it or the slit it left. */
export const swordSprite = (out: boolean) => sprite(`sword|${out}`, 18, 27, (g) => {
  const r = rect(g);
  if (!out) {
    r('#dfe6ee', 8, 7, 3, 13); r('#ffffff', 8, 7, 1, 13); r('#9aa8bc', 10, 7, 1, 13);
    r(GOLD, 5, 6, 9, 2); r('#fff2a0', 5, 6, 9, 1); r('#7a2a4a', 8, 2, 3, 4); r(GOLD, 8, 0, 3, 2); r('#e0455a', 9, 1, 1, 1);
  }
  disc(g, 9, 22, 8, 4, '#8d8794'); disc(g, 7, 20, 5, 3, '#a39eab'); r('#8d8794', 2, 23, 15, 4);
  r('#c4bfca', 4, 18, 6, 1); r('#6e6875', 12, 21, 3, 1); r('#6e6875', 4, 24, 4, 1);
  r(INK, 7, 19, 5, 1);
  r('#4aa63f', 1, 25, 4, 2); r('#4aa63f', 14, 26, 3, 1);
});

/** A pale lady of a ghost, facing the way she drifts, with a lantern that went out long ago. */
export const ghostSprite = (frame: number) => sprite(`ghost|${frame}`, 22, 30, (g) => {
  const r = rect(g), veil = '#dff2ff', shade = '#a9cbe8', deep = '#5f86ad';
  disc(g, 10, 7, 6, 7, veil); r(veil, 5, 8, 11, 14); r(shade, 5, 8, 2, 14);
  for (let y = 18; y < 28; y++) { const w = Math.max(2, 13 - (y - 18)), x = 5 - Math.round((y - 18) / 3) + ((y >> 1) + frame) % 2; r(y > 24 ? shade : veil, x, y, w, 1); }
  r('#ffffff', 9, 1, 4, 1); r(shade, 7, 3, 1, 5);
  r(deep, 10, 6, 2, 3); r(deep, 14, 6, 2, 3); r(deep, 12, 11, 2, 2);
  r(veil, 13, 14, 6, 2); r(shade, 13, 16, 5, 1);
  r(deep, 18, 14, 1, 3); r(shade, 16, 17, 5, 1); r('#bfe8f8', 16, 18, 5, 4); r(deep, 18, 19, 1, 2); r(shade, 16, 22, 5, 1);
}, '#7fa3c8');

/** The spirit of the last tree: all bark, twigs and temper. */
export const spiritSprite = (shout: boolean) => sprite(`spirit|${shout}`, 50, 54, (g) => {
  const r = rect(g), rnd = seeded(91);
  // roots trailing into mist, trunk, and two branches for arms
  for (let y = 40; y < 54; y++) for (const [x, k] of [[17, -0.5], [24, 0.1], [30, 0.5]]) r('#4c7a4a', x + (y - 40) * k, y, Math.max(1, 5 - (y - 40) / 3), 1);
  r('#5b7a4a', 15, 16, 20, 27); r('#4c6a40', 30, 16, 5, 27); r('#7a9a5a', 16, 18, 2, 22);
  for (let k = 0; k < 13; k++) { r('#5b7a4a', 14 - k, 27 - k, 3, 3); r('#5b7a4a', 33 + k, 27 - k, 3, 3); }
  for (const [x, y] of [[0, 11], [3, 9], [6, 12], [47, 11], [44, 9], [41, 12]]) r('#7a9a5a', x, y, 2, 6);
  disc(g, 25, 10, 17, 9, '#3f9a4a'); disc(g, 13, 13, 7, 5, '#3f9a4a'); disc(g, 37, 13, 7, 5, '#3f9a4a');
  dab(g, 46, rnd, 50, 17, (x, y) => (x + y > 40 ? '#2a7a48' : rnd() < 0.4 ? '#a6ec8a' : '#62b872'));
  // eyes under a scowl, and a jagged mouth
  r(INK, 17, 23, 7, 5); r(INK, 27, 23, 7, 5); r('#ffe14a', 18, 24, 5, 3); r('#ffe14a', 28, 24, 5, 3); r('#d0342c', 21, 25, 2, 2); r('#d0342c', 28, 25, 2, 2);
  for (let k = 0; k < 7; k++) { r('#2f4a2a', 17 + k, 20 + k / 2, 1, 3); r('#2f4a2a', 33 - k, 20 + k / 2, 1, 3); }
  const h = shout ? 7 : 3;
  r(INK, 18, 32, 14, h);
  for (let x = 18; x < 32; x += 4) { r('#d9e8b0', x, 32, 2, 2); if (shout) r('#d9e8b0', x + 2, 37, 2, 2); }
}, '#1f4a30');

export const goldSprite = () => sprite('gold', 34, 22, (g) => {
  const r = rect(g), rnd = seeded(8);
  disc(g, 17, 16, 17, 7, '#e8a820'); disc(g, 17, 12, 11, 7, '#e8a820'); disc(g, 14, 8, 6, 4, '#e8a820');
  dab(g, 60, rnd, 34, 22, (x, y) => (x + y > 34 ? '#b9770e' : x + y < 20 ? '#fff2a0' : '#ffd54a'));
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 26; i++) { const x = rnd() * 32, y = 4 + rnd() * 16; r('#b9770e', x, y + 1, 3, 1); r('#fff6c0', x, y, 3, 1); }
  for (const [x, y, c] of [[8, 14, '#6fe0ff'], [22, 10, '#ff6b8b'], [26, 16, '#7dff9a'], [13, 6, '#c58cff']] as [number, number, string][]) { r(c, x, y, 3, 3); r('#ffffff', x, y, 1, 1); }
  g.globalCompositeOperation = 'source-over';
  r('#ffd54a', 15, 1, 7, 4); r('#fff6c0', 15, 1, 1, 2); r('#fff6c0', 18, 0, 1, 2); r('#fff6c0', 21, 1, 1, 2); r('#e0455a', 18, 3, 1, 1);
});

export const stalagmiteSprite = (variant: number) => sprite(`stal|${variant}`, 12, 18, (g) => {
  const r = rect(g);
  for (let y = 0; y < 18; y++) { const hw = 1 + Math.floor((y * (variant ? 4 : 5)) / 18); r('#7a6a82', 6 - hw, y, hw * 2, 1); r('#b5a6bc', 6 - hw, y, 1, 1); if (y % 5 === 4) r('#4a3d52', 6 - hw + 1, y, hw, 1); }
  if (variant) for (let y = 8; y < 18; y++) { const hw = Math.floor((y - 8) / 3); r('#665670', 9 - hw, y, hw + 2, 1); }
});

export const skullsSprite = () => sprite('skulls', 18, 12, (g) => {
  const r = rect(g);
  for (const [x, y] of [[1, 5], [10, 5], [5, 0]]) {
    r('#f0e8d8', x + 1, y, 5, 1); r('#f0e8d8', x, y + 1, 7, 4); r('#f0e8d8', x + 1, y + 5, 5, 2);
    r(INK, x + 1, y + 2, 2, 2); r(INK, x + 4, y + 2, 2, 2); r('#b8ae98', x + 2, y + 5, 1, 2); r('#b8ae98', x + 4, y + 5, 1, 2);
  }
  r('#f0e8d8', 7, 10, 9, 1); r('#f0e8d8', 7, 9, 1, 3); r('#f0e8d8', 16, 9, 1, 3);
});

export const mushroomSprite = (glow: boolean) => sprite(`shroom|${glow}`, 10, 9, (g) => {
  const r = rect(g), cap = glow ? '#6fe0ff' : '#e0455a';
  r('#f0e8d8', 2, 5, 2, 4); r('#f0e8d8', 7, 6, 1, 3);
  r(cap, 0, 3, 6, 2); r(cap, 1, 2, 4, 1); r('#ffffff', 1, 3, 1, 1); r('#ffffff', 4, 2, 1, 1);
  r(cap, 6, 5, 3, 1); r(cap, 7, 4, 1, 1);
}, glow ? '#1f4a6a' : INK);

export const reedSprite = () => sprite('reed', 9, 15, (g) => {
  const r = rect(g);
  r('#2f8a35', 1, 4, 1, 11); r('#4aa63f', 4, 2, 1, 13); r('#2f8a35', 7, 6, 1, 9); r('#4aa63f', 2, 9, 1, 6);
  r('#7a4a26', 1, 1, 1, 4); r('#7a4a26', 4, 0, 1, 3); r('#7a4a26', 7, 3, 1, 4);
}, null);

/** Three crops: leafy stalks, bushy greens and flowering plants. */
export const cropSprite = (kind: number) => sprite(`crop|${kind}`, 14, 14, (g) => {
  const r = rect(g);
  if (kind === 0) {
    r('#2f8a35', 6, 3, 2, 11); r('#e8e0c0', 6, 12, 2, 2);
    for (const [x, y, w] of [[2, 5, 4], [8, 4, 4], [1, 8, 5], [8, 8, 5], [4, 1, 2], [8, 1, 2]]) { r('#3fae3a', x, y, w, 2); r('#7acb4c', x, y, w - 1, 1); }
  } else if (kind === 1) {
    disc(g, 7, 9, 6, 5, '#2f8a35'); disc(g, 4, 7, 3, 3, '#3fae3a'); disc(g, 10, 7, 3, 3, '#3fae3a'); disc(g, 7, 5, 3, 3, '#4aa63f');
    r('#7acb4c', 3, 6, 2, 1); r('#7acb4c', 9, 5, 2, 1); r('#7acb4c', 6, 3, 2, 1); r('#1f6a2a', 6, 9, 1, 3);
  } else {
    disc(g, 7, 10, 6, 4, '#2f8a35'); disc(g, 4, 8, 3, 2, '#3fae3a'); disc(g, 10, 8, 3, 2, '#3fae3a');
    for (const [x, y] of [[6, 7], [2, 9], [10, 10]]) { r('#ffffff', x, y, 3, 1); r('#ffffff', x + 1, y - 1, 1, 3); r('#ffd54a', x + 1, y, 1, 1); }
  }
}, '#14501f');

export const fenceSprite = (horizontal: boolean) => horizontal
  ? sprite('fence|h', 16, 13, (g) => {
    const r = rect(g);
    r('#c9823c', 0, 4, 16, 2); r('#e8a85a', 0, 4, 16, 1); r('#c9823c', 0, 8, 16, 2); r('#e8a85a', 0, 8, 16, 1);
    for (const x of [1, 11]) { r('#a8642a', x, 1, 4, 12); r('#e09a50', x, 1, 1, 12); r('#8a4a16', x + 3, 1, 1, 12); r('#e8a85a', x + 1, 0, 2, 1); }
  })
  : sprite('fence|v', 6, 22, (g) => {
    const r = rect(g);
    r('#c9823c', 2, 0, 2, 22); r('#e8a85a', 2, 0, 1, 22);
    r('#a8642a', 1, 8, 4, 13); r('#e09a50', 1, 8, 1, 13); r('#8a4a16', 4, 8, 1, 13); r('#e8a85a', 2, 7, 2, 1);
  });

/** The noticeboard: its cork face sits at (2..66, 14..36) inside the sprite. */
export const boardSprite = () => sprite('board', 68, 46, (g) => {
  const r = rect(g);
  r('#6b4423', 6, 12, 4, 34); r('#6b4423', 58, 12, 4, 34); r('#8a5a2e', 6, 12, 1, 34); r('#8a5a2e', 58, 12, 1, 34);
  r('#8a5a2e', 2, 14, 64, 22); r('#6b4423', 2, 34, 64, 2); r('#a8743c', 2, 14, 64, 1);
  r('#d9b877', 4, 16, 60, 18); r('#c9a660', 4, 32, 60, 2);
  for (let i = 0; i < 40; i++) r(i % 2 ? '#c9a660' : '#e8cc90', 4 + ((i * 37) % 59), 16 + ((i * 11) % 17), 1, 1);
  for (let y = 0; y < 13; y++) {
    const inset = Math.max(0, 8 - y), row = Math.floor(y / 4);
    r(y % 4 === 3 ? '#7a2a1c' : y % 4 === 0 ? '#e0694a' : '#c4472e', inset, y, 68 - inset * 2, 1);
    if (y % 4) for (let x = inset + ((row % 2) * 4); x < 68 - inset; x += 8) r('#7a2a1c', x, y, 1, 1);
  }
  r('#5b2412', 0, 12, 68, 1);
});

/** The tavern's back bar: a plank wall of shelves and kegs under a striped awning, with a stove pipe and a tankard sign. */
export const backBarSprite = () => sprite('backbar', 136, 64, (g) => {
  const r = rect(g), rnd = seeded(31);
  // stove pipe (the smoke rises from its top, at x 100..106)
  r('#3b3442', 100, 0, 7, 30); r('#5a5266', 100, 0, 2, 30); r('#2a2430', 98, 0, 11, 3);
  // back wall of dark planks
  r('#6b4423', 4, 26, 128, 38);
  for (let x = 4; x < 132; x += 8) { r('#5b3a1e', x, 26, 1, 38); r('#8a5a2e', x + 1, 26, 1, 38); }
  // shelves of bottles and tankards
  for (const sy of [36, 48]) {
    r('#a8743c', 8, sy, 120, 2); r('#5b3a1e', 8, sy + 2, 120, 1);
    for (let x = 10; x < 124; x += 5 + Math.floor(rnd() * 3)) {
      const kind = rnd();
      if (kind < 0.45) { const c = ['#2f8a3a', '#7a2a1c', '#3f6fb8', '#b9770e'][Math.floor(rnd() * 4)]; r(c, x, sy - 7, 3, 7); r(c, x + 1, sy - 9, 1, 2); r('#ffffff', x, sy - 6, 1, 2); }
      else if (kind < 0.8) { r('#d9b877', x, sy - 5, 4, 5); r('#fff6dc', x, sy - 6, 4, 1); r('#8a5a2e', x + 4, sy - 4, 1, 3); }
    }
  }
  // two kegs on their sides
  for (const kx of [18, 104]) { disc(g, kx, 58, 7, 6, '#8a5a2e'); disc(g, kx, 58, 5, 4, '#b5824a'); r('#3b3442', kx - 7, 55, 14, 1); r('#3b3442', kx - 7, 61, 14, 1); r('#c0c0c8', kx - 1, 57, 2, 2); }
  // striped awning
  for (let y = 12; y < 28; y++) {
    const inset = Math.round((28 - y) * 0.5);
    for (let x = inset; x < 136 - inset; x++) r(Math.floor((x - inset) / 8) % 2 ? '#fff2cc' : '#c4472e', x, y, 1, 1);
  }
  for (let x = 0; x < 136; x += 8) { r('#c4472e', x, 28, 4, 3); r('#fff2cc', x + 4, 28, 4, 3); r('#7a2a1c', x, 30, 8, 1); }
  r('#7a2a1c', 6, 11, 124, 1);
  // a hanging sign with a frothy tankard
  r('#3b3442', 58, 31, 1, 4); r('#3b3442', 77, 31, 1, 4);
  r('#5b3a1e', 54, 34, 28, 16); r('#d9a066', 55, 35, 26, 14); r('#b5824a', 55, 48, 26, 1);
  r('#e8a820', 62, 39, 9, 9); r('#ffd54a', 63, 40, 3, 7); r('#b9770e', 69, 40, 2, 8);
  disc(g, 66, 39, 5.5, 2.5, '#ffffff'); r('#fff6dc', 62, 37, 3, 2); r('#ffffff', 68, 36, 2, 2);
  r('#8a5a2e', 71, 41, 3, 1); r('#8a5a2e', 73, 41, 1, 5); r('#8a5a2e', 71, 45, 3, 1);
  // hanging lanterns
  for (const lx of [20, 116]) { r('#3b3442', lx, 31, 1, 3); r('#3b3442', lx - 3, 34, 7, 8); r('#ffe58a', lx - 2, 36, 5, 5); r('#fff6c0', lx - 1, 37, 2, 2); }
});

/** The bar counter, with brass beer taps along the top. */
export const counterSprite = () => sprite('counter', 100, 26, (g) => {
  const r = rect(g);
  r('#8a5a2e', 0, 6, 100, 20); r('#a8743c', 0, 6, 100, 3); r('#c9965a', 0, 6, 100, 1); r('#5b3a1e', 0, 24, 100, 2);
  for (let x = 6; x < 96; x += 12) { r('#6b4423', x, 12, 1, 12); r('#b5824a', x + 1, 12, 1, 12); }
  for (const tx of [30, 46, 62]) { r('#c99a2e', tx, 0, 3, 7); r('#ffe58a', tx, 0, 1, 7); r('#3b3442', tx - 1, 0, 5, 1); r('#e0455a', tx, -1 + 1, 3, 1); }
  for (const [mx, full] of [[12, 1], [80, 0], [88, 1]] as [number, number][]) { r('#d9b877', mx, 1, 5, 6); if (full) r('#ffffff', mx, 0, 5, 2); r('#8a5a2e', mx + 5, 2, 1, 3); }
});

/** The barkeep: a stout fellow with a moustache and an apron. */
export const barkeepSprite = () => sprite('barkeep', 16, 24, (g) => {
  const r = rect(g);
  r('#3f6fb8', 3, 11, 10, 9); r('#ffffff', 5, 12, 6, 10); r('#d9d3c8', 5, 20, 6, 2);
  r('#f0c8a0', 1, 12, 2, 6); r('#f0c8a0', 13, 12, 2, 6);
  r('#f0c8a0', 4, 2, 8, 9); r('#d9a880', 4, 9, 8, 2); r(INK, 6, 5, 1, 2); r(INK, 9, 5, 1, 2);
  r('#6b4423', 5, 8, 6, 2); r('#6b4423', 4, 9, 1, 1); r('#6b4423', 11, 9, 1, 1);
  r('#e0a080', 7, 6, 2, 2); r('#8a5a2e', 4, 1, 8, 2); r('#8a5a2e', 3, 2, 1, 3); r('#8a5a2e', 12, 2, 1, 3);
});

/** A round tavern table with a couple of tankards on it. */
export const tableSprite = () => sprite('table', 20, 18, (g) => {
  const r = rect(g);
  r('#5b3a1e', 9, 8, 2, 10); r('#5b3a1e', 5, 16, 10, 2);
  disc(g, 10, 6, 10, 5, '#8a5a2e'); disc(g, 10, 5.5, 9, 4, '#b5824a'); r('#d9a066', 4, 3, 8, 1);
  for (const mx of [5, 12]) { r('#d9b877', mx, 1, 4, 5); r('#ffffff', mx, 0, 4, 2); r('#8a5a2e', mx + 4, 2, 1, 2); }
});

export const stoolSprite = () => sprite('stool', 8, 9, (g) => {
  const r = rect(g);
  r('#6b4423', 1, 4, 1, 5); r('#6b4423', 6, 4, 1, 5); disc(g, 4, 3, 4, 2, '#8a5a2e'); r('#b5824a', 2, 2, 4, 1);
});

/** A wooden post with a lantern; string lights hang between the two. */
export const postSprite = () => sprite('post', 10, 30, (g) => {
  const r = rect(g);
  r('#6b4423', 4, 4, 3, 26); r('#8a5a2e', 4, 4, 1, 26); r('#5b3a1e', 2, 28, 7, 2);
  r('#3b3442', 1, 8, 8, 8); r('#ffe58a', 2, 10, 6, 5); r('#fff6c0', 3, 11, 3, 2); r('#3b3442', 3, 6, 4, 2);
});
