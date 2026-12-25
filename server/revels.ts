import { FIRE, T, atFire, findPath } from '../shared/map.ts';

// Who is standing round the campfire, and who is walking in single file (see docs/secrets.md). Nothing here keeps
// the time or knows of realms: it is told both, so that it can be tested by a clock of its own.

interface Point { x: number; y: number }
/** The fewest heroes that make a party. */
export const PARTY = 3;

const HEARTH = { x: FIRE.x * T + 8, y: FIRE.y * T + 10 };
/** Whether everyone is by the fire. */
export const byFire = (heroes: Point[], reach?: number) => heroes.every((h) => atFire(h.x, h.y, reach));
/** Whether they stand round it. Heroes arrive just west of it, and that crowd is not round it. */
export function roundFire(heroes: Point[]) {
  const angles = heroes.map((h) => Math.atan2(h.y - HEARTH.y, h.x - HEARTH.x)).sort((a, b) => a - b);
  const gaps = angles.map((a, i) => (angles[i + 1] ?? angles[0] + Math.PI * 2) - a);
  return byFire(heroes, 56) && Math.max(...gaps) <= (200 * Math.PI) / 180;
}

/** A hero on the move: where they just walked, newest last, and how far they have walked in all. */
export interface Walker extends Point { id: number; moving: boolean; trail: [number, number][]; trod: number }
/** How far back the heroes behind may be, in pixels of the way walked. */
const REACH = { strict: 56, loose: 76 };

/** Notes down where a walker is now. A long jump is not walking, and leaves no trail. */
export function tread(w: Walker, x: number, y: number) {
  const d = Math.hypot(x - w.x, y - w.y);
  w.x = x; w.y = y;
  if (d >= 40) { w.trail = [[x, y]]; return; }
  w.trod += d;
  const last = w.trail.at(-1);
  if (last && Math.hypot(x - last[0], y - last[1]) < 5) return;
  w.trail.push([x, y]);
  if (w.trail.length > 30) w.trail.shift();
}

/** How far `b` is behind `a` along the way `a` came, or null if `b` is not on it. */
function behind(a: Walker, b: Walker, loose: boolean): number | null {
  let [x, y] = [a.x, a.y], walked = 0, off = Infinity, back = 0;
  for (let i = a.trail.length - 1; i >= 0 && walked <= REACH.loose; i--) {
    const [px, py] = a.trail[i], len = Math.hypot(px - x, py - y);
    const k = len ? Math.max(0, Math.min(1, ((b.x - x) * (px - x) + (b.y - y) * (py - y)) / (len * len))) : 0;
    const d = Math.hypot(b.x - (x + (px - x) * k), b.y - (y + (py - y) * k));
    if (d < off) { off = d; back = walked + len * k; }
    walked += len; x = px; y = py;
  }
  return off <= (loose ? 16 : 12) && back >= (loose ? 5 : 10) && back <= (loose ? REACH.loose : REACH.strict) ? back : null;
}

/** Every single file of a party or more, each from its front to its back. `lead` heads one that has closed into a ring. */
function files(walkers: Walker[], loose: boolean, lead?: number): number[][] {
  const going = walkers.filter((w) => w.moving);
  const ahead = new Map<number, number>(), after = new Map<number, { id: number; back: number }>();
  for (const b of going) {
    let best: { id: number; back: number } | null = null;
    for (const a of going) {
      const back = a === b ? null : behind(a, b, loose);
      if (back !== null && (!best || back < best.back)) best = { id: a.id, back };
    }
    // Only one can be next in line; whoever else is on the same heels is beside the line, not in it.
    if (!best || (after.get(best.id)?.back ?? Infinity) <= best.back) continue;
    const pushed = after.get(best.id);
    if (pushed) ahead.delete(pushed.id);
    after.set(best.id, { id: b.id, back: best.back });
    ahead.set(b.id, best.id);
  }
  const seen = new Set<number>();
  const from = (first: number) => {
    const line: number[] = [];
    for (let id: number | undefined = first; id !== undefined && !seen.has(id); id = after.get(id)?.id) { seen.add(id); line.push(id); }
    return line;
  };
  const heads = going.filter((w) => !ahead.has(w.id)).map((w) => w.id);
  const rings = [...(lead === undefined ? [] : [lead]), ...going.map((w) => w.id)].filter((id) => ahead.has(id));
  return [...heads, ...rings].map(from).filter((line) => line.length >= PARTY).sort((a, b) => b.length - a.length);
}

/**
 * A single file the server has its eye on. `from` is where the hero it is measured by was when it formed, and `inLine`
 * when each of its heroes was last seen in their place.
 */
export interface File { ids: number[]; inLine: Map<number, number>; since: number; seen: number; gauge: number; from: Point & { trod: number }; dancing: boolean }

/** How long a file must hold before it can dance. */
const HOLD = 4000;
/** How long a line may waver, and how long it waits for someone whose connection dropped. */
const WAVER = 600, SLACK = 1200, LOST = 6000;

/** Whether they are walking for the sake of it: a good deal further than the way there. */
function wandering(file: File, w: Walker) {
  const { x, y } = file.from, trod = w.trod - file.from.trod;
  if (trod < 250) return false;
  let direct = 0, [px, py] = [x, y];
  for (const [qx, qy] of findPath(x, y, w.x, w.y)) { direct += Math.hypot(qx - px, qy - py); px = qx; py = qy; }
  direct = Math.max(direct, Math.hypot(w.x - x, w.y - y));
  return trod > direct * 1.5;
}

/**
 * The line as it is now, with those who were in it a moment ago put back where they were. Reports that come late or
 * all at once, as they do over a poor connection, make a hero seem to stand still and then leap ahead: they are not
 * out of the line until they have been out of their place for a while.
 */
function regroup(file: File, line: number[], walkers: Walker[], now: number): number[] {
  const grace = file.dancing ? SLACK : WAVER;
  const ids = [...line];
  file.ids.forEach((id, i) => {
    if (ids.includes(id) || now - file.inLine.get(id)! >= grace || !walkers.some((w) => w.id === id)) return;
    // Behind whoever they followed, or else in front of whoever followed them.
    const front = file.ids.slice(0, i).reverse().find((x) => ids.includes(x));
    ids.splice(front === undefined ? 0 : ids.indexOf(front) + 1, 0, id);
  });
  return ids;
}

/**
 * Follows a file from one look to the next, and says whether it has begun to dance. An ordinary walk to a board, even
 * in perfect file, must not count: nobody takes the long way there. `lostAt` is when a connection last dropped.
 */
export function march(file: File | null, walkers: Walker[], now: number, lostAt: number): File | null {
  const lines = files(walkers, !!file?.dancing, file?.ids[0]);
  const same = file && lines.find((l) => l.filter((id) => file.ids.includes(id)).length >= 2);
  const measure = (line: number[]) => {
    const w = walkers.find((x) => x.id === line[0])!;
    return { gauge: w.id, from: { x: w.x, y: w.y, trod: w.trod } };
  };
  if (file && same) {
    const ids = regroup(file, same, walkers, now);
    const inLine = new Map(ids.map((id) => [id, same.includes(id) ? now : file.inLine.get(id)!]));
    const next: File = { ...file, ids, inLine, seen: now, ...(ids.includes(file.gauge) ? {} : measure(ids)) };
    if (!next.dancing && now - next.since >= HOLD) next.dancing = wandering(next, walkers.find((w) => w.id === next.gauge)!);
    return next;
  }
  if (file && now - file.seen < (!file.dancing ? WAVER : now - lostAt < LOST ? LOST : SLACK)) return file;
  return lines.length ? { ids: lines[0], inLine: new Map(lines[0].map((id) => [id, now])), since: now, seen: now, ...measure(lines[0]), dancing: false } : null;
}
