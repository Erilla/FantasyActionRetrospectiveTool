// What the player is shown of a walk they started by clicking the ground. All of it is worked out from the path that
// the hero is still to walk, so it goes the moment the path does, whatever ended it. Nothing here draws.
import { T } from '../../shared/map';

type Path = readonly (readonly [number, number])[];
interface Point { x: number; y: number }

/** Where the hero will stop, or null if they are not walking by themself. */
export const landing = (path: Path): Point | null => {
  const end = path.at(-1);
  return end ? { x: end[0], y: end[1] } : null;
};

/** The answer to a click: where it sends the hero, or that it can't (at the click itself). */
export interface Answer extends Point { ok: boolean }

/** What to show for a click at `click` that set the hero at `me` walking along `path`. Null if they are there already. */
export function answer(path: Path, me: Point, click: Point): Answer | null {
  const end = landing(path);
  if (end) return { ...end, ok: true };
  const tile = (n: number) => Math.floor(n / T);
  return tile(me.x) === tile(click.x) && tile(me.y) === tile(click.y) ? null : { ...click, ok: false };
}

const GAP = 8, CLEAR_OF_MARKER = 14, CLEAR_OF_HERO = 7;
/**
 * Dots along the way still to go, from the landing spot back to the hero. They are measured from the landing spot,
 * so each stays where it is on the ground until the hero reaches it.
 */
export function trail(path: Path, me: Point): Point[] {
  const dots: Point[] = [];
  let next = CLEAR_OF_MARKER;
  for (let i = path.length - 1; i >= 0; i--) {
    const [x, y] = path[i], [px, py] = i ? path[i - 1] : [me.x, me.y];
    const len = Math.hypot(px - x, py - y), end = i ? len : len - CLEAR_OF_HERO;
    for (; next <= end; next += GAP) dots.push({ x: x + ((px - x) * next) / len, y: y + ((py - y) * next) / len });
    next -= len;
  }
  return dots;
}
