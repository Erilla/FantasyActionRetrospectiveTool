import type { HeroClass } from '../../shared/types';

type Ctx = CanvasRenderingContext2D;
type Palette = Record<string, string>;

/** Draws a sprite described as rows of palette keys ('.' is transparent). */
export function px(g: Ctx, rows: string[], pal: Palette, x: number, y: number, s = 1) {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const colour = pal[row[c]];
      if (!colour) continue;
      g.fillStyle = colour;
      g.fillRect(x + c * s, y + r * s, s, s);
    }
  }
}

const MONSTERS: string[][] = [
  [ // slime
    '....bbbb....',
    '..bbBBBBbb..',
    '.bBBBBBBBBb.',
    '.bBwkBBwkBb.',
    'bBBwkBBwkBBb',
    'bBBBBBBBBBBb',
    'bBBBkkkkBBBb',
    'bBBBBBBBBBBb',
    '.bbBBBBBBbb.',
    '..bbbbbbbb..',
  ],
  [ // bat
    'b....b..b....b',
    'bb...bBBb...bb',
    'bBb.bBBBBb.bBb',
    'bBBbBrBBrBbBBb',
    'bBBBBBBBBBBBBb',
    '.bBBBBwwBBBBb.',
    '..bBbBBBBbBb..',
    '...b.bBBb.b...',
    '......bb......',
  ],
  [ // ghost
    '..bbbbbb..',
    '.bBBBBBBb.',
    'bBBBBBBBBb',
    'bBkkBBkkBb',
    'bBkrBBkrBb',
    'bBBBBBBBBb',
    'bBBBkkBBBb',
    'bBBBBBBBBb',
    'bBBBBBBBBb',
    'bBBBBBBBBb',
    'bBbBBbBBbB',
    'b..bb.bb.b',
  ],
  [ // watcher
    'b..b....b..b',
    '.b.b....b.b.',
    '..bbbbbbbb..',
    '.bBBBBBBBBb.',
    'bBBwwwwwwBBb',
    'bBwwwkkwwwBb',
    'bBwwwkkwwwBb',
    'bBBwwwwwwBBb',
    '.bBBBBBBBBb.',
    '..bkwkwkwb..',
    '...bbbbbb...',
  ],
  [ // imp
    'b........b',
    'bb.bbbb.bb',
    'bBbBBBBbBb',
    '.bBBBBBBb.',
    '.bBrBBrBb.',
    '.bBBBBBBb.',
    '.bBkwwkBb.',
    '..bBBBBb..',
    '.bbBBBBbb.',
    'bBbBBBBbBb',
    '..bBbbBb..',
    '..bb..bb..',
  ],
];
const TINTS: [string, string][] = [
  ['#1d5c2e', '#49c45f'], ['#4a2470', '#a45ee0'], ['#7a1f1f', '#e05050'],
  ['#1f3f7a', '#4f8fe8'], ['#7a4a12', '#f09a30'], ['#3a3a4a', '#9a9ab0'],
];
const CHEST_CLOSED = [
  '..oooooooo..',
  '.oYYYYYYYYo.',
  'oYyyyyyyyyYo',
  'oYyyyyyyyyYo',
  'oooooggooooo',
  'oYYYYggYYYYo',
  'oYyyyyyyyyYo',
  'oYyyyyyyyyYo',
  'oYyyyyyyyyYo',
  'oooooooooooo',
];
const CHEST_OPEN = [
  '.oooooooooo.',
  'oYYYYYYYYYYo',
  'oYkkkkkkkkYo',
  'okgGgGGgGgko',
  'oGgGGgGGgGGo',
  'oooooggooooo',
  'oYyyyyyyyyYo',
  'oYyyyyyyyyYo',
  'oYyyyyyyyyYo',
  'oooooooooooo',
];
const CHEST_PAL = { o: '#4a2a12', Y: '#a8642a', y: '#c98236', g: '#ffd54a', G: '#fff2a0', k: '#2a1608' };
const SCROLL = [
  '.pppppp.',
  'pPPPPPPp',
  '.pwwwwp.',
  '.pwkkwp.',
  '.pwwwwp.',
  '.pwkkwp.',
  '.pwwwwp.',
  '.pwkkwp.',
  'pPPPPPPp',
  '.pppppp.',
];
const SCROLL_PAL = { p: '#8a6a3a', P: '#d9b877', w: '#f4e6c0', k: '#7a6a50' };

export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export type MonsterLook = 'normal' | 'shadow' | 'flash';

/** Draws a monster with its feet centred on (x, y). */
export function drawMonster(g: Ctx, id: string, x: number, y: number, s = 1, look: MonsterLook = 'normal') {
  const h = hash(id);
  const rows = MONSTERS[h % MONSTERS.length];
  const [dark, body] = TINTS[(h >>> 4) % TINTS.length];
  const pal: Palette =
    look === 'shadow' ? { b: '#15121d', B: '#221d2e', w: '#c9c2e0', k: '#15121d', r: '#c9c2e0' }
    : look === 'flash' ? { b: '#fff', B: '#fff', w: '#fff', k: '#fff', r: '#fff' }
    : { b: dark, B: body, w: '#ffffff', k: '#111118', r: '#ff3b3b' };
  const w = rows[0].length * s, hgt = rows.length * s;
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.fillRect(Math.round(x - w / 2 + s), Math.round(y - s), w - 2 * s, 2 * s);
  px(g, rows, pal, Math.round(x - w / 2), Math.round(y - hgt), s);
}

export function drawChest(g: Ctx, x: number, y: number, open: boolean, s = 1) {
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.fillRect(Math.round(x - 5 * s), Math.round(y - s), 10 * s, 2 * s);
  px(g, open ? CHEST_OPEN : CHEST_CLOSED, CHEST_PAL, Math.round(x - 6 * s), Math.round(y - 10 * s), s);
}

export function drawScroll(g: Ctx, x: number, y: number, s = 1) {
  px(g, SCROLL, SCROLL_PAL, Math.round(x - 4 * s), Math.round(y - 10 * s), s);
}

export function drawGrave(g: Ctx, x: number, y: number) {
  const L = Math.round(x) - 4, top = Math.round(y) - 10;
  g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(L - 1, top + 9, 10, 2);
  g.fillStyle = '#6f6f80'; g.fillRect(L, top + 2, 8, 8); g.fillRect(L + 1, top, 6, 2);
  g.fillStyle = '#9a9aac'; g.fillRect(L + 1, top + 2, 5, 1);
  g.fillStyle = '#3d3d4a'; g.fillRect(L + 3, top + 3, 2, 5); g.fillRect(L + 2, top + 4, 4, 1);
}

const HERO: Record<HeroClass, { body: string; trim: string }> = {
  knight: { body: '#9aa4b8', trim: '#5d6880' },
  mage: { body: '#7a4fd0', trim: '#4f2f96' },
  ranger: { body: '#3f8f4a', trim: '#27602f' },
  rogue: { body: '#4a4458', trim: '#2a2636' },
  cleric: { body: '#f0ead8', trim: '#c9a94a' },
};
const SKIN = '#f2c79a';

/** Draws a hero with their feet centred on (x, y). dir: 0 down, 1 left, 2 right, 3 up. */
export function drawHero(g: Ctx, x: number, y: number, cls: HeroClass, dir: number, moving: boolean, t: number, swing = 0) {
  const step = moving ? Math.floor(t * 8) % 2 : 0;
  const L = Math.round(x) - 5, top = Math.round(y) - 14;
  const c = HERO[cls];
  const r = (colour: string, rx: number, ry: number, w: number, h: number) => { g.fillStyle = colour; g.fillRect(L + rx, top + ry, w, h); };

  r('rgba(0,0,0,.25)', 1, 13, 8, 2);
  // legs
  r('#3b2f2f', 2, 11, 2, moving && step ? 2 : 3);
  r('#3b2f2f', 6, 11, 2, moving && !step ? 2 : 3);
  // body and arms
  r(c.body, 1, 6, 8, 5);
  r(c.trim, 1, 9, 8, 1);
  r(c.trim, 0, 6, 1, 4);
  r(c.trim, 9, 6, 1, 4);
  // head
  r(SKIN, 1, 0, 8, 6);
  if (dir === 0) { r('#22181a', 3, 3, 1, 1); r('#22181a', 6, 3, 1, 1); }
  if (dir === 1) r('#22181a', 2, 3, 1, 1);
  if (dir === 2) r('#22181a', 7, 3, 1, 1);

  switch (cls) {
    case 'knight':
      r('#b8c0d0', 1, 0, 8, dir === 3 ? 6 : 2); r('#b8c0d0', 1, 0, 1, 6); r('#b8c0d0', 8, 0, 1, 6);
      r('#d04040', 4, -2, 2, 2);
      r('#e8eef8', 10, 3, 1, 6); r('#c9a94a', 9, 9, 3, 1);
      break;
    case 'mage':
      if (dir === 3) r('#e8e0f0', 1, 1, 8, 5);
      r('#4f2f96', 0, 1, 10, 1); r('#7a4fd0', 2, -1, 6, 2); r('#7a4fd0', 3, -3, 4, 2); r('#7a4fd0', 4, -4, 2, 1);
      r('#6b4423', 10, 1, 1, 12); r('#6fe0ff', 9, -1, 3, 2);
      break;
    case 'ranger':
      r('#27602f', 1, 0, 8, dir === 3 ? 6 : 2); r('#27602f', 1, 0, 1, 5); r('#27602f', 8, 0, 1, 5);
      r('#ffd54a', 7, -2, 1, 2);
      r('#6b4423', 10, 4, 1, 7); r('#e8eef8', 11, 5, 1, 5);
      break;
    case 'rogue':
      r('#2a2636', 1, 0, 8, dir === 3 ? 6 : 2);
      if (dir !== 3) r('#8a2a3a', 1, 4, 8, 2);
      r('#e8eef8', 10, 7, 1, 3); r('#6b4423', 10, 10, 1, 1);
      break;
    case 'cleric':
      r('#e8c860', 1, 0, 8, dir === 3 ? 6 : 2);
      r('#ffd54a', 2, -2, 6, 1);
      r('#6b4423', 10, 4, 1, 7); r('#ffd54a', 9, 2, 3, 2);
      break;
  }

  if (swing > 0) {
    const [sx, sy] = [[0, 6], [-10, -2], [10, -2], [0, -12]][dir] ?? [0, 6];
    g.fillStyle = `rgba(255,255,255,${Math.min(1, swing * 4)})`;
    g.fillRect(L + 2 + sx, top + 4 + sy, 6, 1);
    g.fillRect(L + 1 + sx, top + 6 + sy, 8, 1);
    g.fillRect(L + 3 + sx, top + 8 + sy, 4, 1);
  }
}
