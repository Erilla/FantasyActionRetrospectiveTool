// How the village's secrets move and look about (see docs/secrets.md). Nothing here draws, so it can be tested alone.
import { DUMMY, POND, RING_EXIT, T, findPath, follow, inRing } from '../../shared/map';
import { bare } from '../../shared/text';
import type { RoomView } from '../../shared/types';

interface Point { x: number; y: number }

/** The duck: on its pond, ashore after a hero, or on its way home. `trail` is where it is still to walk. */
export interface Duck extends Point { vx: number; vy: number; dir: number; quacked: number; mode: 'pond' | 'chase' | 'home'; trail: [number, number][]; walking: boolean }
export const pondDuck = (): Duck => ({ x: POND.x + 10, y: POND.y + 4, vx: 6, vy: 0, dir: 1, quacked: 0, mode: 'pond', trail: [], walking: false });

/** How close the duck comes to the hero it follows. */
const HEEL = 20;
/** The shore below the pond, where the duck wades back in. */
const SHORE = { x: POND.x, y: POND.y + 30 };

/**
 * Moves a duck that is ashore, or should be: after `hero` along the way they went, or home if there is none. Says so
 * when it sets out, when it has to catch up in one hop (the hero was moved, or it was already out when this page
 * opened), and when it is back on the pond.
 */
export function stepDuck(d: Duck, hero: Point | null, dt: number): 'ashore' | 'hop' | 'home' | null {
  let news: 'ashore' | 'hop' | 'home' | null = null;
  let speed = 90;
  if (hero) {
    if (d.mode !== 'chase') { d.mode = 'chase'; d.trail = []; news = 'ashore'; }
    // A duel is none of its business: it waits by the signpost, where the duellists come out.
    const [x, y] = inRing(hero.x, hero.y) ? [RING_EXIT[0][0] - HEEL, RING_EXIT[0][1]] : [hero.x, hero.y];
    const [lx, ly] = d.trail.at(-1) ?? [d.x, d.y];
    const gap = Math.hypot(x - lx, y - ly);
    if (gap > 130) { d.x = x; d.y = y; d.trail = []; return 'hop'; }
    if (gap > 6) d.trail.push([x, y]);
    const far = Math.hypot(x - d.x, y - d.y);
    speed = far > HEEL ? 60 + far * 1.6 : 0;
  } else if (d.mode === 'chase') {
    d.mode = 'home';
    d.trail = [...findPath(d.x, d.y, SHORE.x, SHORE.y), [POND.x, POND.y + 10]];
  }
  if (d.mode === 'pond') return news;
  const [dx, dy] = speed ? follow(d.trail, d.x, d.y, speed * dt) : [0, 0];
  d.x += dx; d.y += dy;
  d.walking = !!(dx || dy);
  if (Math.abs(dx) > 0.2) d.dir = dx < 0 ? -1 : 1;
  if (d.mode === 'home' && !d.walking) { d.mode = 'pond'; d.vx = d.vy = 0; return 'home'; }
  return news;
}

/** How far to the side a tipsy hero leans `t` seconds into their walk, in map pixels: uneven, and never more than 3. */
export const stagger = (t: number) => Math.sin(t * 4.3) * 2 + Math.sin(t * 2.6 + 1);
/** Seconds until a tipsy hero's next hiccup, for a `roll` from 0 up to 1. With reduced motion they are rarer. */
export const nextHic = (roll: number, calm: boolean) => (calm ? 7 + roll * 6 : 2.5 + roll * 4.5);
/** The least time between two hiccups that can be heard, however many heroes are tipsy. */
export const HIC_REST = 3;

const POST = { x: DUMMY.x * T + 8, y: DUMMY.y * T + 14 };
/** Which way the scarecrow looks at you: -1 left, 0 ahead, 1 right, or null if you are not alone with it. */
export function gaze(me: Point, others: Iterable<Point>): -1 | 0 | 1 | null {
  const from = (p: Point) => Math.hypot(p.x - POST.x, p.y - POST.y);
  if (from(me) > 110) return null;
  for (const o of others) if (from(o) < 140) return null;
  const dx = me.x - POST.x;
  return Math.abs(dx) < 10 ? 0 : dx < 0 ? -1 : 1;
}

const CODE = 'arrowup arrowup arrowdown arrowdown arrowleft arrowright arrowleft arrowright b a';
/** Listens for the old code: tell it each key, or null for anything that breaks it off. True on the last key of it. */
export function konami() {
  let last: string[] = [];
  return (key: string | null) => {
    last = key === null ? [] : [...last, key.toLowerCase()].slice(-10);
    if (last.join(' ') !== CODE) return false;
    last = [];
    return true;
  };
}

/** Whether a card claims that it works on my machine, however it is written. */
export const says = (text: string) =>
  ` ${bare(text).replace(/\p{Default_Ignorable_Code_Point}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(' it works on my machine ');

/** Whether the monster in the arena wears a hard hat: its card, or one in its pack, says the words. A pack's name doesn't count. */
export function hardHat(room: RoomView) {
  const topic = room.phase === 'adventure' ? room.cards.find((c) => c.id === room.topicId) : undefined;
  return topic?.kind === 'monster' && room.cards.some((c) => (c === topic || c.parentId === topic.id) && says(c.text ?? ''));
}
