/** A name label's box, in map pixels: `x` is its middle and `y` its bottom edge. */
export interface LabelBox { x: number; y: number; w: number; h: number }
export type Shift = [number, number];

/**
 * Who chooses first: `rank` 0 (you), then 1 (the Game Master), then whoever stands nearest the front. Those behind
 * have the free room above the crowd; a hero in front whose turn came last would find every spot taken.
 */
export const firstToChoose = (a: { rank: number; y: number; id: number }, b: { rank: number; y: number; id: number }) =>
  a.rank - b.rank || Math.floor(b.y / 16) - Math.floor(a.y / 16) || a.id - b.id;

/** Where a label may go instead, nearest first; upwards is better than sideways, and it never drops onto its hero. */
const steps = (to: number, by: number) => Array.from({ length: to / by + 1 }, (_, i) => i * by);
const SPOTS: Shift[] = steps(40, 5).flatMap((up) => steps(40, 4).flatMap((dx): Shift[] => (dx ? [[dx, 0 - up], [-dx, 0 - up]] : [[0, 0 - up]])))
  // or under the hero's feet, which is where a name goes that would cover the monster they face
  .concat(steps(40, 4).flatMap((dx): Shift[] => (dx ? [[dx, 43], [-dx, 43]] : [[0, 43]])))
  .sort((a, b) => cost(a) - cost(b));
function cost([dx, dy]: Shift) { return Math.abs(dx) * 1.3 + Math.abs(dy); }
export const overlap = (a: LabelBox, b: LabelBox) =>
  Math.max(0, (a.w + b.w) / 2 - Math.abs(a.x - b.x)) * Math.max(0, Math.min(a.y, b.y) - Math.max(a.y - a.h, b.y - b.h));

/**
 * How far to move each label so that none covers another. Earlier labels choose first. `last` holds the shifts of a
 * moment ago: a label stays where it was while that is still free and hardly worse, so that it doesn't flit about.
 * `solid` is what no label should cover: the monster in the arena, signs, your own hero.
 */
export function spread(boxes: LabelBox[], last: (Shift | undefined)[] = [], solid: LabelBox[] = []): Shift[] {
  const placed: LabelBox[] = [];
  return boxes.map((box, i) => {
    // a taller label hangs lower under the feet
    const under = ([dx, dy]: Shift): Shift => (dy > 0 ? [dx, dy + box.h - 10] : [dx, dy]);
    const at = ([dx, dy]: Shift) => ({ ...box, x: box.x + dx, y: box.y + dy });
    const covers = (s: Shift) => { const b = at(s); return placed.reduce((sum, p) => sum + overlap(b, p), solid.reduce((sum, p) => sum + overlap(b, p) * 8, 0)); };
    let best = SPOTS[0], least = Infinity;
    for (const spot of SPOTS) {
      const s = under(spot), c = covers(s);
      if (c < least) { best = s; least = c; }
      if (!c) break;
    }
    const was = last[i];
    if (was && covers(was) <= least && cost(was) <= cost(best) + 8) best = was;
    placed.push(at(best));
    return best;
  });
}

/** What the page's fonts can do, as far as `lettered` needs it. */
export type Fonts = Pick<FontFaceSet, 'load' | 'addEventListener'>;
/**
 * Keeps pictures with text in them. The font comes in pieces, one for each script, and a piece is fetched when it is
 * first needed: until then the text is drawn in another font. So each new text asks for its piece, and all is drawn
 * again once a piece has come.
 */
export function lettered<P>(fonts: Fonts | undefined, most = 200) {
  const kept = new Map<string, P>();
  fonts?.addEventListener('loadingdone', () => kept.clear());
  return (key: string, font: string, text: string, draw: () => P): P => {
    const was = kept.get(key);
    if (was !== undefined) return was;
    if (kept.size >= most) kept.clear();
    // with no network the text stays in the other font
    fonts?.load(font, text).catch(() => {});
    const picture = draw();
    kept.set(key, picture);
    return picture;
  };
}
