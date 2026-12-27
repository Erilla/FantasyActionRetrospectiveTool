// A hero's name with their level in front of it: over their head in the world, and at their feet in the group photo.
import { INK } from './sprites';

/** Draws a name with its level in front, at `scale` screen pixels to one of the world's. The letters stand 3 of the world's pixels above the bottom edge. */
export function drawNameTag(font: string, name: string, level: number, colour: string, scale: number) {
  const badge = levelBadgeWidth(level) * scale;
  const c = document.createElement('canvas');
  let t = c.getContext('2d')!;
  t.font = font;
  c.width = Math.ceil(badge + 2 * scale + t.measureText(name).width) + 4;
  c.height = 12 * scale;
  t = c.getContext('2d')!;
  drawLevelBadge(t, level, 2, c.height - scale * 5, scale);
  t.font = font;
  t.textBaseline = 'bottom';
  const x = badge + 2 * scale + 2, y = c.height - 3 * scale;
  outlined(t, name, x, y, colour);
  return c;
}
/** Writes words with a dark outline, in the font that is set. */
export function outlined(g: CanvasRenderingContext2D, words: string, x: number, y: number, colour: string) {
  g.fillStyle = INK;
  for (const [ax, ay] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, -2], [-2, 2], [2, 2]]) g.fillText(words, x + ax, y + ay);
  g.fillStyle = colour;
  g.fillText(words, x, y);
}

/** 3×5 pixel digits for the level badge, one string per row. */
const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001010010010', '111101111101111', '111101111001111'];
/** Copper, silver, gold: [fill, highlight, shadow]. */
const BADGE_TIERS = [['#c8743a', '#eda36a', '#8a4520'], ['#c3cad6', '#f4f7ff', '#7d879a'], ['#f2bd36', '#fff0a0', '#b0761a']];
const levelTier = (level: number) => (level >= 10 ? 2 : level >= 5 ? 1 : 0);
/** Badge width in world pixels: 4 per digit, plus padding and outline. */
export const levelBadgeWidth = (level: number) => String(level).length * 4 + 3;

/** A small pixel coin with the level in it, in screen pixels; left edge at sx, vertically centred on cy. */
export function drawLevelBadge(g: CanvasRenderingContext2D, level: number, sx: number, cy: number, s: number) {
  const w = levelBadgeWidth(level), hgt = 9, y0 = cy - Math.round((hgt * s) / 2);
  const [fill, hi, sh] = BADGE_TIERS[levelTier(level)];
  const px = (c: string, x: number, y: number, pw: number, ph: number) => {
    // whole pixels, also at a size between two
    const left = Math.round(x * s), top = Math.round(y * s);
    g.fillStyle = c; g.fillRect(sx + left, y0 + top, Math.round((x + pw) * s) - left, Math.round((y + ph) * s) - top);
  };
  // outline with clipped corners, then the face
  px(INK, 1, 0, w - 2, hgt); px(INK, 0, 1, w, hgt - 2);
  px(fill, 1, 1, w - 2, hgt - 2);
  px(hi, 2, 1, w - 4, 1); px(hi, 1, 2, 1, hgt - 4);
  px(sh, 2, hgt - 2, w - 4, 1); px(sh, w - 2, 2, 1, hgt - 4);
  String(level).split('').forEach((d, i) => {
    const bits = DIGITS[+d];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (bits[r * 3 + c] === '1') px(INK, 2 + i * 4 + c, 2 + r, 1, 1);
  });
}
