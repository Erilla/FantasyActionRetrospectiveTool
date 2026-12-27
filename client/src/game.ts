import { ATTACK_NAME, BEER_SIPS, CHALLENGE_REACH, CLOSED, PULL_TIME, SPIRIT_TIME, DUEL_HP, closedIn, offersDuel, DUEL_MOVE, type CardKind, type CardView, type Fx, type HeroClass, type FinaleView, type Phase, type RoomView } from '../../shared/types';
import { characters } from '../../shared/text';
import { firstToChoose, lettered, overlap, spread, type LabelBox, type Shift } from './labels';
import { G } from './state';
import { TEXT, due, prefs } from './prefs';
import { groupsOf, slideTopics, toStrike, unrevealed } from './ui';
import { cricket, footstep, setTune, sfx } from './audio';
import { advance as advanceLight, drawLighting, night, type Light } from './lighting';
import { INK, blit, disc, drawChest, drawChicken, drawGrave, drawHardHat, drawHero, drawMonster, drawPartyHat, drawScroll, ghostSprite, hash, lampSprite, scarecrowSprite, spiritSprite, swordSprite } from './sprites';
import { drawNameTag, levelBadgeWidth } from './tags';
import { DRAGON_SIZE, FLINCH_TIME, RISE_TIME, championOf, drawChampionGrave, drawCrown, drawDragon, drawFall, drawRise } from './champion';
import { clear, drawQuest, flights, health, lanes } from './finale';
import { HIC_REST, gaze, hardHat, konami, nextHic, pondDuck, stagger, stepDuck } from './secrets';
import { allBoxes, cardBeside, cardSpot, layout, lowerBoxes, rectOf, upperBoxes, wordsRoom, type Rect } from './hud';
import { atBar } from './tavern';
import { answer, landing, trail, type Answer } from './walk';
import { ARENA, FELL_HITS, MW as MAP_W, RING, RING_EXIT, TREES, atFire, choppable, felled, freeSpot, inRing } from '../../shared/map';
import {
  BOSS, CHIMNEY, CROPS, FLAMES, GLOWS, MH, MW, POND, SIGNS, SPAWN, SPOTS, T, TAVERN, WATER, blocked, boardPin, buildProps, findPath, follow, renderMap, slotPos, zoneAt,
  arenaFloor, rng, type Prop, type Spot, type Zone,
} from './world';

const SPEED = 118;
const EMOTES = ['👍', '❤️', '😂', '❓'];
/** How far above the ground the current topic's sprite reaches, so its card can float over it. */
const TOPIC_HEIGHT: Record<CardKind, number> = { monster: 62, treasure: 48, quest: 48 };
const BOSS_SIZE = 3.5;
/** A monster pack faces the party as one bigger boss. */
/** Whether the monster in front wears a hard hat, worked out once for each view of the realm. */
let hatFor: RoomView | null = null, hat = false;
const hatOn = (room: RoomView) => { if (room !== hatFor) { hatFor = room; hat = hardHat(room); } return hat; };
const code = konami();
const bossSize = (members: number) => BOSS_SIZE + Math.min(2, members) * 0.5;
/** How many cards stand in the arena with the topic. */
let topicMembers = 0;
const topicHeight = (kind: CardKind) => TOPIC_HEIGHT[kind] + (kind === 'monster' ? (bossSize(topicMembers) - BOSS_SIZE) * 16 : 0);
/** Which monster is the champion, worked out once for each view of the realm. */
let championFor: RoomView | null = null, champion: string | null = null;
const championIn = (room: RoomView) => { if (room !== championFor) { championFor = room; champion = championOf(room.cards); } return champion; };
/** How far what stands in the arena reaches to each side, with a little room. */
const bossHalf = () => 28 + (bossSize(topicMembers) - BOSS_SIZE) * 7;

interface Remote { x: number; y: number; tx: number; ty: number; dir: number; moving: boolean; swing: number }
interface Floater { x: number; y: number; text: string; colour: string; life: number; /** Goes behind the names. */ behind?: boolean }
interface Particle { x: number; y: number; vx: number; vy: number; colour: string; life: number; float?: boolean }
/** A class attack in flight from (x0, y0) to (tx, ty): at the topic in the arena, or at the training dummy. A `big` one is for the dragon. */
interface Attack { cls: HeroClass; x0: number; y0: number; tx: number; ty: number; t: number; dur: number; dmg: number; dummy: boolean; on?: number; big?: boolean }
/** A puff of the smoke that hides a hero while the whispers change them. */
interface Puff { x: number; y: number; vx: number; vy: number; r: number; life: number; colour: string }
interface Mark { cls: HeroClass; x: number; y: number; life: number; flip: number }
interface Stone { x0: number; y0: number; x1: number; y1: number; t: number; skips: number }
interface Ring { x: number; y: number; t: number; colour: string; max: number; flat: number }

export const hooks = {
  /** The place and the nearby thing (if any) that the E key would act on. */
  onZone: (_zone: Zone | null, _spot: Spot | null, _foe: { id: number; name: string } | null) => {},
  onInteract: (_zone: Zone) => {},
  /** Opens a panel for something in the world: the quest log's notice board or the mood well. */
  onOpen: (_what: 'log' | 'well') => {},
  toast: (_msg: string) => {},
  /** You are about to fight: make way for the keys. */
  onDuel: () => {},
  /** A duellist tried to leave the ring: ask whether they mean to forfeit. */
  onLeaveRing: () => {},
  /** The hero came within sight of the duel ring, or wandered off. */
  onNearRing: (_near: boolean) => {},
};

const me = { x: SPAWN.x + (Math.random() * 40 - 20), y: SPAWN.y + Math.random() * 12, dir: 0, moving: false, swing: 0, path: [] as [number, number][] };
const remotes = new Map<number, Remote>();
const emotes = new Map<number, { e: number; life: number }>();
// Last walk frame your hero showed, so a footstep sounds as a foot lands (frames 1 and 3 of drawHero's cycle).
let stride = 0;
const floaters: Floater[] = [];
const particles: Particle[] = [];
const attacks: Attack[] = [];
const marks: Mark[] = [];
const smoke: Puff[] = [];
/** Heroes about to go up in smoke, and when. One who has only just joined needs a moment to appear. */
const turning = new Map<number, number>();
/** The keys that are down, and those pressed since the last step: a quick tap between two pictures counts too. */
const keys = new Set<string>(), tapped = new Set<string>();
let canvas: HTMLCanvasElement;
let g: CanvasRenderingContext2D;
let map: HTMLCanvasElement;
let props: Prop[] = [];
let topicEl: HTMLElement | null = null;
let scale = 3;
let camX = 0, camY = 0, ox = 0, oy = 0;
let zone: Zone | null = null;
let spot: Spot | null = null;
let foeNear: { id: number; name: string } | null = null;
// World toys: when each started, so they can animate for a while afterwards.
let fireUntil = 0, gongAt = -9, dummyAt = -9, lastTrain = 0;
const swayAt = new Map<Prop, number>();
let barkeepAt = -9;
/** Trees and rocks: when each was last struck, and when a felled one started to topple. */
const struck = new Map<number, number>();
const falling = new Map<number, number>();
let felledFrom: Record<string, number> | null = null;
/** Crops picked recently, by index, and when they grow back. */
const picked = new Map<number, number>();
const stones: Stone[] = [];
const rings: Ring[] = [];
const fireworks: { at: number; x: number; y: number }[] = [];
const VEG = ['🥕', '🥬', '🍅', '🌽', '🥔', '🧅'];
const DUMMY = SPOTS.find((s) => s.id === 'dummy')!;
/** Spots that work with E or SPACE but show no hint: heroes find these by poking about. */
const QUIET = new Set<string>(['chop', 'lamp', 'fire', 'sword']);
const WELL = SPOTS.find((s) => s.id === 'well')!;
const GONG = SPOTS.find((s) => s.id === 'gong')!;
const DUMMY_TARGET = { x: DUMMY.x, y: DUMMY.y - 18 };
/** The pond's duck paddles about and keeps its distance from heroes. */
const duck = pondDuck();
// The village's secrets (docs/secrets.md): when each began, by the clock.
let roundAt = -99, drumAt = -9, noteAt = -9, ghostAt = -99, pullAt = -9, lastPull = 0;
let spirit: { x: number; y: number; at: number } | null = null;
/** Trees growing back, by tile, and when each starts. */
const growing = new Map<number, number>();
const GROW_TIME = 0.9, GHOST_TIME = 9;
/** Fireflies hover near the glowing mushrooms and the forest's edge, and scatter when a hero comes close. */
const flies = GLOWS.flatMap((g, k) => Array.from({ length: 5 }, (_, i) => ({ hx: g.x, hy: g.y, seed: k * 7 + i, ox: 0, oy: 0 })));
/** When the dragon was last struck, by the clock. */
let struckAt = -9;
/** The step the finale is at and when it began, by the time of day: a clock that lags must not make it late. `done` is what has happened in it. */
let act: { step: FinaleView['step']; began: number; done: Set<string> } | null = null;
const sinceAct = () => (act ? (performance.now() - act.began) / 1000 : 0);
/** How far the camera has gone from your hero to the arena (0 to 1), how high in the screen it holds the dragon, and what health the dragon shows. */
let looking = 0, eyeAt = 0, dragonHp = 1;
/** The first moments of the finale are for the camera to get there, and the first of the fall for the last blow to land. */
const RISE_FROM = 0.4, FALL_FROM = 0.4;
let shake = 0, jolt = 0, flash = 0, lastAttack = 0, lastSent = '';
let clock = 0;
/** The last click on the ground, what came of it and when, for the little effect that answers it. */
let clicked: (Answer & { at: number }) | null = null;
/** Where the mouse is over the game, in screen pixels. */
let mouse: { x: number; y: number } | null = null;

const TARGET = { x: BOSS.x, y: BOSS.y - 26 };
/** The middle of the dragon, which is half as big again. */
const DRAGON = { x: BOSS.x, y: BOSS.y - 34 };
const ATTACK_TIME: Record<HeroClass, number> = { knight: 0.16, rogue: 0.2, ranger: 0.22, mage: 0.38, cleric: 0.34 };
const IMPACT: Record<HeroClass, { colours: string[]; n: number; power: number }> = {
  knight: { colours: ['#ffffff', '#cfe6ff'], n: 6, power: 45 },
  mage: { colours: ['#ff7a1a', '#ffe14a', '#d0342c', '#ffb02e'], n: 18, power: 80 },
  ranger: { colours: ['#f0e6d2', '#b98a4a'], n: 5, power: 40 },
  rogue: { colours: ['#cfa6f5', '#ffffff'], n: 7, power: 50 },
  cleric: { colours: ['#fff6c0', '#ffd54a', '#ffffff'], n: 14, power: 60 },
};

const typing = () => {
  const el = document.activeElement;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || !!el.closest('.quick')
    // going through the settings with the keyboard, the arrows are for them
    || (G.tabbing && !!el.closest('#settings')));
};

/** A button reached with the Tab key is pressed with Enter or Space. One clicked with the mouse leaves both to the game. */
const onButton = () => G.tabbing && !!document.activeElement?.matches('button, summary');

/**
 * What a click at a spot in the world does to whatever stands in the arena: strikes a monster, cheers a treasure, or
 * nothing. The mouse cursor shows it. Only the arena may: a cursor that changed over anything else would give away
 * what can be chopped, lit or pulled, which heroes are meant to find out.
 */
function clickOnTopic(wx: number, wy: number): 'strike' | 'cheer' | null {
  const room = G.room;
  if (room?.finale) return toStrike(room) ? 'strike' : null;
  if (room?.phase !== 'adventure' || Math.hypot(wx - BOSS.x, wy - (BOSS.y - 20)) >= 34 || !nearBoss()) return null;
  const card = room.cards.find((c) => c.id === room.topicId);
  return card?.kind === 'monster' && !card.slain ? 'strike' : card?.kind === 'treasure' ? 'cheer' : null;
}
/** Every frame, since the world moves under a mouse that rests. */
function showCursor() {
  const over = mouse && clickOnTopic(mouse.x / scale + camX, mouse.y / scale + camY) || '';
  if (canvas.dataset.over !== over) canvas.dataset.over = over;
}

const held = (k: string) => keys.has(k) || tapped.has(k);
function dropKeys() { keys.clear(); tapped.clear(); }

export function start(el: HTMLCanvasElement) {
  canvas = el;
  g = canvas.getContext('2d')!;
  props = buildProps();
  map = renderMap(props);
  topicEl = document.getElementById('topic');
  resize();
  // Resizing wipes the picture, which nothing else would draw again while this window is stopped.
  addEventListener('resize', () => { resize(); wiped = true; if (G.stopped) render(); });

  addEventListener('keydown', (e) => {
    if (G.stopped) return;
    if (!e.repeat && code(typing() || myDuel() ? null : e.key)) G.send({ t: 'chicken' });
    if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if ((k === ' ' || k === 'enter') && onButton()) return;
    keys.add(k);
    if (!e.repeat) tapped.add(k);
    if (/^(arrow.*|[wasd])$/.test(k)) G.tabbing = false;
    // The key opens a board and focuses its text box; stop it from also typing into that box.
    if (k === 'e' || k === 'enter') { e.preventDefault(); interact(e.repeat); }
    if (k === ' ') { e.preventDefault(); attack(); }
    if (k >= '1' && k <= '4') G.send({ t: 'emote', e: Number(k) - 1 });
    if (k === 'c') challenge();
    if ((k === 'y' || k === 'n') && G.room?.challenge) G.send({ t: 'answer', yes: k === 'y' });
    if (k.startsWith('arrow')) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', dropKeys);

  canvas.addEventListener('pointermove', (e) => { mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null; });
  canvas.addEventListener('pointerleave', () => { mouse = null; });
  canvas.addEventListener('pointerdown', (e) => {
    const wx = e.clientX / scale + camX, wy = e.clientY / scale + camY;
    if (G.room?.finale) return strike();
    if (myDuel() && !inRing(wx, wy)) return hooks.onLeaveRing();
    if (G.room?.phase === 'adventure' && Math.hypot(wx - BOSS.x, wy - (BOSS.y - 20)) < 34 && nearBoss()) return attack();
    me.path = findPath(me.x, me.y, wx, wy);
    const said = answer(me.path, me, { x: wx, y: wy });
    clicked = said && { ...said, at: clock };
  });

  setInterval(() => {
    if (G.stopped) return;
    const msg = { t: 'move' as const, x: Math.round(me.x), y: Math.round(me.y), dir: me.dir, moving: me.moving };
    const key = JSON.stringify(msg);
    if (key !== lastSent) { lastSent = key; G.send(msg); }
  }, 100);

  resume();
}

let last = 0, nextFrame = 0, wiped = false;
/**
 * How long this step or picture takes, in sixtieths of a second. What moves a part of the way each time, or happens by
 * chance, goes by it, so that the realm looks the same however often it is drawn.
 */
let beat = 1;
/** Whether something happens now that has this chance in each sixtieth of a second. */
const luck = (chance: number) => Math.random() < 1 - (1 - chance) ** beat;
/** How much of the way to go now, for something that goes this much of it in each sixtieth of a second. */
const part = (k: number) => 1 - (1 - k) ** beat;
function frame(now: number) {
  nextFrame = requestAnimationFrame(frame);
  if (!wiped && !due(now - last)) return;
  wiped = false;
  // A slow page loses time rather than leap ahead. Pictures that are far apart on purpose lose none.
  const dt = Math.min(prefs.battery ? 0.1 : 0.05, Math.max(0, now - last) / 1000);
  last = now;
  // Steps of the usual length, so that a hero walks and everything flies just as it does when it is drawn more often.
  const steps = Math.max(1, Math.round(dt * 60));
  beat = (dt * 60) / steps;
  for (let i = 0; i < steps; i++) { clock += dt / steps; update(dt / steps); }
  beat = dt * 60;
  advanceLight(G.room?.phase, dt);
  if (night() > 0.8 && Math.random() < dt * 0.2) cricket();
  render();
  showCursor();
}

/** Another window has taken over: the realm stands still, and the hero lets go of every key and forgets where it was going. */
export function halt() {
  cancelAnimationFrame(nextFrame);
  dropKeys();
  mouse = null;
  me.path = [];
  me.moving = false;
  if (canvas) { render(); showCursor(); }
}
/** Sets the realm going, or going again after `halt`. */
export function resume() {
  if (!canvas) return;
  cancelAnimationFrame(nextFrame);
  last = performance.now();
  nextFrame = requestAnimationFrame(frame);
}

/** Sends the hero walking to a tile; also handy from the browser console and in tests. */
export function walkTo(tx: number, ty: number) {
  me.path = findPath(me.x, me.y, tx * T + 8, ty * T + 8);
  return me.path.length;
}
export const arrived = () => me.path.length === 0 && !me.moving;
/** Where your hero is walking to by themself, if they are. */
export const heading = () => landing(me.path);
/** Where your hero's feet are, in pixels. */
export const myPos = () => ({ x: Math.round(me.x), y: Math.round(me.y) });
/** The place the hero is standing in, if any. */
export const currentZone = () => zone;

/** Forces the next position report to be sent (after a reconnect). */
export const resendPosition = () => { lastSent = ''; };

/** The server moved your hero: into the duel ring, or out of it. */
let placedAt = -9;
export function place(x: number, y: number) {
  me.x = x; me.y = y; me.path = []; me.moving = false;
  placedAt = clock;
  lastSent = '';
}

/** Whether the bar and the Proving Grounds are shut and the arena is being built (they are during the gather). */
export const shut = () => !!G.room && closedIn(G.room.phase);

/** Whether you are fighting in the ring, and who against. */
export function myDuel() {
  const d = G.room?.duel, id = G.room?.you.id;
  if (!d || (d.a !== id && d.b !== id)) return null;
  const mine = d.a === id ? 0 : 1;
  return { foe: mine ? d.a : d.b, foeName: d.names[1 - mine], hp: d.hp[mine], foeHp: d.hp[1 - mine] };
}

/** The nearest other hero within reach of a challenge, if no bout involves either of you. */
function nearFoe(): { id: number; name: string } | null {
  const room = G.room;
  if (!room || room.duel) return null;
  let best: { id: number; name: string } | null = null, bestD = CHALLENGE_REACH;
  for (const p of room.players) {
    const h = p.id === room.you.id ? null : remotes.get(p.id);
    if (!h) continue;
    const d = Math.hypot(h.x - me.x, h.y - me.y);
    if (d < bestD) { best = { id: p.id, name: p.name }; bestD = d; }
  }
  return best;
}

/** Challenges a hero: the one given (from the party list), or the nearest one (the C key). */
export function challenge(to?: number) {
  const room = G.room;
  if (!room) return;
  if (room.duel) return hooks.toast(`The ring is taken: ${room.duel.names[0]} vs ${room.duel.names[1]}.`);
  if (room.challenging) return hooks.toast(`Waiting for ${room.challenging.name} to answer.`);
  const foe = to ?? nearFoe()?.id;
  // In the gather the server turns a challenge down; with nobody to challenge, say so here.
  if (foe === undefined && closedIn(room.phase)) return hooks.toast(CLOSED.ring);
  if (foe === undefined) return hooks.toast('Walk up to another hero and press C, or pick one in the party list, to challenge them to a duel.');
  G.send({ t: 'challenge', to: foe });
}

let lastDuelHit = 0, lastFar = 0;
function duelAttack() {
  const d = myDuel();
  const room = G.room;
  if (!d || !room) return;
  const cls = room.players.find((p) => p.id === room.you.id)?.cls ?? 'knight';
  const move = DUEL_MOVE[cls];
  const now = performance.now();
  if (now - lastDuelHit < move.every) return;
  const foe = remotes.get(d.foe);
  if (!foe) return;
  me.dir = Math.abs(foe.x - me.x) > Math.abs(foe.y - me.y) ? (foe.x < me.x ? 1 : 2) : foe.y < me.y ? 3 : 0;
  if (Math.hypot(foe.x - me.x, foe.y - me.y) > move.reach) return void (now - lastFar > 1500 && (lastFar = now, hooks.toast(`Too far: your ${ATTACK_NAME[cls]} reaches ${Math.round(move.reach / T)} paces.`)));
  lastDuelHit = now;
  me.swing = 0.3;
  G.send({ t: 'duelHit' });
}

function resize() {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  scale = Math.max(2, Math.min(4, Math.floor(Math.min(innerWidth / 400, innerHeight / 250))));
}

const nearBoss = () => Math.hypot(me.x - BOSS.x, me.y - BOSS.y) < 72;

/** `held` is for a key that repeats because it is held down. */
export function interact(held = false) {
  if (G.room?.finale) strike();
  else if (myDuel()) duelAttack();
  // In a place with a board, E is for the board, as the prompt says; SPACE still chops, mines and pulls the sword.
  else if (spot && !(QUIET.has(spot.id) && zone && zone.id !== 'arena')) useSpot(spot, held);
  else if (zone && zone.id !== 'arena') hooks.onInteract(zone);
  else if (zone?.id === 'arena') attack();
  else if (myBeer()) sip();
  else if (foeNear && offersDuel(G.room?.phase)) challenge();
}

/** Sips left in the tankard a hero holds. */
const beerOf = (id: number) => G.room?.players.find((p) => p.id === id)?.beer ?? 0;
const myBeer = () => (G.room ? beerOf(G.room.you.id) : 0);
let lastSip = 0, lastChop = 0;
function sip() {
  const now = performance.now();
  if (now - lastSip < 500) return;
  lastSip = now;
  G.send({ t: 'poke', what: 'sip' });
}
/** When E was last pressed at the tavern with a beer in hand, or too soon after one. */
let lastDrink = -Infinity;
function bar(held: boolean) {
  const now = performance.now(), does = atBar(myBeer(), held, now - lastDrink);
  if (does === 'order') return G.send({ t: 'poke', what: 'beer' });
  lastDrink = now;
  if (does === 'sip') sip();
}
function chop(i: number) {
  const now = performance.now();
  if (now - lastChop < 300) return;
  lastChop = now;
  G.send({ t: 'chop', i });
}

function pull() {
  const now = performance.now();
  if (now - lastPull < PULL_TIME + 50) return;
  lastPull = now;
  G.send({ t: 'pull' });
}

function useSpot(s: Spot, held: boolean) {
  switch (s.id) {
    case 'notice': return hooks.onOpen('log');
    case 'well': return hooks.onOpen('well');
    case 'dummy': return train();
    case 'lamp': return G.send({ t: 'lamp', i: s.i ?? 0 });
    case 'crop': return G.send({ t: 'poke', what: 'harvest', i: s.i ?? 0 });
    case 'fire': return G.send({ t: 'poke', what: 'fire' });
    case 'pond': return G.send({ t: 'poke', what: 'stone' });
    case 'bar': return bar(held);
    case 'cheers': lastDrink = performance.now(); return G.send({ t: 'poke', what: 'cheers' });
    case 'chop': return chop(s.i ?? 0);
    case 'sword': return pull();
    case 'gong': return G.send({ t: 'poke', what: 'gong' });
  }
}

/** Practise your class attack on the training dummy. */
function train() {
  const now = performance.now();
  if (now - lastTrain < 350) return;
  lastTrain = now;
  G.send({ t: 'poke', what: 'dummy' });
}

/** Your one blow at the dragon, from wherever your hero stands. Until it is time, nothing happens. */
function strike() {
  const now = performance.now();
  if (!G.room || !toStrike(G.room) || now - lastAttack < 350) return;
  lastAttack = now;
  G.send({ t: 'strike' });
}

export function attack() {
  if (G.room?.finale) return strike();
  // In the ring, SPACE is for your opponent.
  if (myDuel()) return duelAttack();
  const room = G.room;
  const fighting = room?.phase === 'adventure' && !!room.topicId && nearBoss();
  if (!fighting) {
    // Away from the arena, SPACE trains on the dummy, chops and mines, toasts, or sips your beer.
    if (spot?.id === 'dummy') return train();
    if (spot?.id === 'chop') return chop(spot.i ?? 0);
    if (spot?.id === 'sword') return pull();
    if (spot?.id === 'cheers') return G.send({ t: 'poke', what: 'cheers' });
    if (myBeer() && zone?.id !== 'arena') return sip();
  }
  if (!room || room.phase !== 'adventure' || !room.topicId) return;
  const now = performance.now();
  if (now - lastAttack < 350) return;
  if (!nearBoss()) return hooks.toast('Step into the arena to join in.');
  lastAttack = now;
  me.swing = 0.3;
  if (Math.abs(BOSS.x - me.x) > Math.abs(BOSS.y - me.y)) me.dir = BOSS.x < me.x ? 1 : 2;
  else me.dir = BOSS.y < me.y ? 3 : 0;
  G.send({ t: 'attack' });
}

export function setPositions(list: [number, number, number, number, number][]) {
  const myId = G.room?.you.id;
  const seen = new Set<number>();
  for (const [id, x, y, dir, moving] of list) {
    if (id === myId) continue;
    seen.add(id);
    const r = remotes.get(id);
    // a long jump is the server placing a hero (into or out of the ring): no sliding across the map
    if (r && Math.hypot(r.tx - x, r.ty - y) > 64) { r.x = r.tx = x; r.y = r.ty = y; r.dir = dir; r.moving = !!moving; }
    else if (r) { r.tx = x; r.ty = y; r.dir = dir; r.moving = !!moving; }
    else remotes.set(id, { x, y, tx: x, ty: y, dir, moving: !!moving, swing: 0 });
  }
  for (const id of remotes.keys()) if (!seen.has(id)) remotes.delete(id);
}

const heroPos = (id: number) => (id === G.room?.you.id ? me : remotes.get(id));

/** Who is a chicken, as of the last frame: feathers fly when that changes. */
const chickens = new Set<number>();
function feathers(room: RoomView | null) {
  for (const p of room?.players ?? []) {
    if (!!p.chicken === chickens.has(p.id)) continue;
    if (p.chicken) chickens.add(p.id); else chickens.delete(p.id);
    const h = heroPos(p.id);
    if (!h) continue;
    if (!prefs.calm) burst(h.x, h.y - 10, ['#ffffff', '#fbf6ea', '#d8cdb8'], 14, 45);
    if (p.chicken && Math.hypot(h.x - me.x, h.y - me.y) < 280) sfx.cluck();
  }
}

/** Who is tipsy: how far into their sway they are (it comes and goes as they walk and stop), and when they next hiccup. */
const tipsy = new Map<number, { lean: number; hic: number }>();
let hicHeard = -9;
function hiccups(room: RoomView | null, dt: number) {
  for (const id of tipsy.keys()) if (!room?.players.some((p) => p.id === id && p.tipsy)) tipsy.delete(id);
  for (const p of room?.players ?? []) {
    if (!p.tipsy) continue;
    let t = tipsy.get(p.id);
    if (!t) tipsy.set(p.id, t = { lean: 0, hic: clock + 1.2 + Math.random() * 2 });
    const h = heroPos(p.id);
    t.lean = Math.max(0, Math.min(1, t.lean + (h?.moving ? dt : -dt) * 4));
    if (clock < t.hic) continue;
    t.hic = clock + nextHic(Math.random(), prefs.calm);
    // The party is talking in the Adventure: they only sway there.
    if (!h || room!.phase === 'adventure') continue;
    // Beside the head, away from the tankard, and gone before it is as high as a name.
    const side = h.dir === 1 ? 1 : -1;
    floaters.push({ x: h.x + side * 17, y: h.y - 14, text: 'hic!', colour: '#ffd0e0', life: 0.8, behind: true });
    if (!prefs.calm) for (let k = Math.random() < 0.5 ? 1 : 2; k > 0; k--) particles.push({ x: h.x + side * (5 + k * 2), y: h.y - 17, vx: side * (3 + k * 3), vy: -9 - k * 3, colour: '#dff4ff', life: 0.7, float: true });
    if (clock - hicHeard > HIC_REST && Math.hypot(h.x - me.x, h.y - me.y) < 130) { hicHeard = clock; sfx.hiccup(); }
  }
}
/** How far a hero is drawn to the side of where they are. Their name, the camera and all else keep to where they are. */
const sway = (id: number) => (prefs.calm ? 0 : Math.round(stagger(clock + id) * (tipsy.get(id)?.lean ?? 0)));

function burst(x: number, y: number, colours: string[], n: number, power = 60) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = power * (0.3 + Math.random());
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, colour: colours[i % colours.length], life: 0.5 + Math.random() * 0.6 });
  }
}

export function onFx(fx: Fx) {
  switch (fx.k) {
    case 'hit': {
      const hero = heroPos(fx.by);
      const cls = G.room?.players.find((p) => p.id === fx.by)?.cls ?? 'knight';
      if (hero) hero.swing = 0.3;
      attacks.push({ cls, x0: hero?.x ?? BOSS.x, y0: (hero?.y ?? BOSS.y + 50) - 14, tx: TARGET.x, ty: TARGET.y, t: 0, dur: ATTACK_TIME[cls], dmg: fx.dmg, dummy: false });
      sfx[cls]();
      break;
    }
    case 'blow': {
      const hero = heroPos(fx.by), cls = G.room?.players.find((p) => p.id === fx.by)?.cls ?? 'knight';
      const x = hero?.x ?? BOSS.x, y = (hero?.y ?? BOSS.y + 50) - 14;
      if (hero) { hero.swing = 0.3; hero.dir = Math.abs(BOSS.x - x) > Math.abs(BOSS.y - y) ? (BOSS.x < x ? 1 : 2) : BOSS.y < y ? 3 : 0; }
      // From far off it comes in from that side of the arena, slow enough to be seen.
      const far = Math.max(1, Math.hypot(x - DRAGON.x, y - DRAGON.y) / 150);
      attacks.push({ cls, x0: DRAGON.x + (x - DRAGON.x) / far, y0: DRAGON.y + (y - DRAGON.y) / far, tx: DRAGON.x, ty: DRAGON.y, t: 0, dur: Math.min(0.38, ATTACK_TIME[cls] * 1.4), dmg: 0, dummy: false, big: true });
      sfx[cls]();
      break;
    }
    case 'slain':
      burst(TARGET.x, TARGET.y, ['#ffec70', '#ff8a8a', '#ffffff', '#a45ee0'], 70, 120);
      floaters.push({ x: BOSS.x, y: BOSS.y - 40, text: 'SLAIN!', colour: '#ffec70', life: 2 });
      shake = 0.5;
      sfx.slain();
      break;
    case 'cheer': {
      burst(BOSS.x, BOSS.y - 20, ['#ffd54a', '#fff2a0', '#ffffff'], 8, 70);
      const hero = heroPos(fx.by);
      if (hero) {
        hero.swing = 0.3;
        floaters.push({ x: hero.x, y: hero.y - 30, text: 'Huzzah!', colour: '#ffd54a', life: 0.8 });
      }
      sfx.cheer();
      break;
    }
    case 'emote':
      emotes.set(fx.by, { e: fx.e, life: 2.2 });
      sfx.emote();
      break;
    case 'poke':
      poked(fx.by, fx.what, fx.i ?? 0, fx.v ?? 0);
      break;
    case 'chop': {
      const hero = heroPos(fx.by);
      const tx = (fx.i % MAP_W) * T + 8, ty = Math.floor(fx.i / MAP_W) * T + 14;
      const kind = choppable(fx.i);
      if (hero) {
        hero.swing = 0.3;
        hero.dir = Math.abs(tx - hero.x) > Math.abs(ty - 6 - hero.y) ? (tx < hero.x ? 1 : 2) : ty - 6 < hero.y ? 3 : 0;
      }
      struck.set(fx.i, clock);
      if (kind === 'tree') {
        burst(tx, ty - 10, ['#3fae3a', '#2f8a35', '#c9965a', '#8a5a2e'], 8, 50);
        sfx.chop();
      } else {
        burst(tx, ty - 6, ['#b3adb9', '#8d8794', '#ffe14a', '#ffffff'], 8, 60);
        sfx.mine();
      }
      if (fx.gem && hero) floaters.push({ x: hero.x, y: hero.y - 34, text: '💎', colour: '#ffffff', life: 1.6 });
      if (fx.done) {
        falling.set(fx.i, clock);
        felled.add(fx.i);
        if (kind === 'tree') { sfx.fell(); shake = Math.max(shake, 0.2); }
        else { burst(tx, ty - 6, ['#b3adb9', '#8d8794', '#6e6875'], 24, 90); sfx.crumble(); }
        hooks.toast(kind === 'tree' ? 'Timber!' : 'The rock breaks apart!');
      }
      break;
    }
    case 'song':
      hooks.toast('The whole party sings round the fire!');
      break;
    case 'conga':
      hooks.toast('It\'s a conga!');
      break;
    case 'round':
      roundAt = clock;
      if (!prefs.calm) {
        burst(KEEP.x, KEEP.y - 24, ['#ffffff', '#fff6dc', '#ffd54a'], 24, 80);
        for (const p of G.room?.players ?? []) { const h = heroPos(p.id); if (h && p.beer) burst(h.x, h.y - 16, ['#ffffff', '#ffd54a'], 5, 50); }
      }
      floaters.push({ x: KEEP.x, y: KEEP.y - 34, text: 'To the party!', colour: '#ffec70', life: 2.4 });
      sfx.round();
      hooks.toast('A full round! The barkeep joins in.');
      break;
    case 'ghost':
      ghostAt = clock;
      sfx.ghost();
      break;
    case 'spirit': {
      const [x, y] = tileFoot(fx.i);
      spirit = { x, y, at: clock };
      if (!prefs.calm) { burst(x, y - 10, ['#a6ec8a', '#62b872', '#5b7a4a'], 40, 80); shake = Math.max(shake, 0.3); }
      sfx.spirit();
      hooks.toast('An angry spirit rises from the last stump!');
      break;
    }
    case 'regrow':
      for (const i of TREES) {
        struck.delete(i); falling.delete(i);
        if (prefs.calm) continue;
        growing.set(i, clock + Math.random() * 0.6);
        const [x, y] = tileFoot(i);
        if (Math.hypot(x - me.x, y - me.y) < 400) burst(x, y - 8, ['#7acb4c', '#4aa63f', '#d8f8c0'], 6, 50);
      }
      sfx.regrow();
      hooks.toast('The forest has grown back.');
      break;
    case 'sword': {
      const [x, y] = tileFoot(fx.i);
      if (!prefs.calm) burst(x, y - 14, ['#ffffff', '#ffe14a', '#cfe6ff'], 24, 70);
      sfx.unsheathe();
      hooks.toast('There is a sword in the stone!');
      break;
    }
    case 'pull': {
      const hero = heroPos(fx.by), sword = G.room?.sword;
      const name = G.room?.players.find((p) => p.id === fx.by)?.name ?? 'Someone';
      pullAt = clock;
      if (hero && sword) {
        const [x, y] = tileFoot(sword.i);
        hero.swing = 0.3;
        hero.dir = Math.abs(x - hero.x) > Math.abs(y - 6 - hero.y) ? (x < hero.x ? 1 : 2) : y - 6 < hero.y ? 3 : 0;
        if (fx.ok) {
          burst(x, y - 16, ['#ffd54a', '#fff2a0', '#ffffff'], 40, 110);
          for (let i = 0; i < 5; i++) fireworks.push({ at: clock + 0.3 + i * 0.3, x: x + Math.random() * 90 - 45, y: y - 40 - Math.random() * 30 });
        } else floaters.push({ x: hero.x, y: hero.y - 30, text: ['Hnngh!', 'Oof!', 'Nnnf!', 'Stuck!'][Math.floor(Math.random() * 4)], colour: '#ffffff', life: 0.9 });
      }
      if (fx.ok) { sfx.unsheathe(); hooks.toast(`${name} pulls the sword from the stone! All hail ${name}!`); } else sfx.heave();
      break;
    }
    case 'duelHit': {
      const hero = heroPos(fx.by), foe = heroPos(fx.on);
      const cls = G.room?.players.find((p) => p.id === fx.by)?.cls ?? 'knight';
      if (hero) {
        hero.swing = 0.3;
        if (foe) hero.dir = Math.abs(foe.x - hero.x) > Math.abs(foe.y - hero.y) ? (foe.x < hero.x ? 1 : 2) : foe.y < hero.y ? 3 : 0;
      }
      const tx = foe?.x ?? hero?.x ?? 0, ty = (foe?.y ?? hero?.y ?? 0) - 12;
      attacks.push({ cls, x0: hero?.x ?? tx, y0: (hero?.y ?? ty) - 14, tx, ty, t: 0, dur: ATTACK_TIME[cls] * 0.8, dmg: fx.dmg, dummy: true, on: fx.on });
      sfx[cls]();
      break;
    }
    case 'duelStart':
      burst(((RING.x0 + RING.x1 + 1) / 2) * T, ((RING.y0 + RING.y1 + 1) / 2) * T, ['#ffffff', '#ffd54a'], 24, 90);
      sfx.duel();
      if (fx.a === G.room?.you.id || fx.b === G.room?.you.id) hooks.onDuel();
      break;
    case 'duelEnd':
      if (fx.win) for (let i = 0; i < 7; i++) fireworks.push({ at: clock + i * 0.25, x: (RING.x0 + 2) * T + Math.random() * (RING.x1 - RING.x0 - 3) * T, y: (RING.y0 + 1) * T + Math.random() * 3 * T });
      if (fx.win) sfx.victory(); else sfx.duel();
      break;
    case 'phase':
      // Moving on to the adventure finishes the arena: its scaffolding comes down and it opens with a flourish.
      if (STAGE[fx.phase] === 3 && arenaStage() < 3) openArena();
      break;
    case 'cultist':
      turning.set(fx.by, clock + (heroPos(fx.by) ? 0 : 0.5));
      break;
    case 'aglow':
      for (let i = 0; i < 9; i++) fireworks.push({ at: clock + i * 0.28, x: 21 * T + Math.random() * 6 * T, y: 17 * T + Math.random() * 3 * T });
      sfx.aglow();
      hooks.toast('The square is aglow!');
      break;
  }
}

/** Where whatever grows or stands on a tile meets the ground. */
const tileFoot = (i: number): [number, number] => [(i % MAP_W) * T + 8, Math.floor(i / MAP_W) * T + 14];

/** Plays out what a hero did to something in the world. Everyone in the realm sees it. */
function poked(by: number, what: string, i: number, v: number) {
  const hero = heroPos(by);
  const name = G.room?.players.find((p) => p.id === by)?.name ?? 'Someone';
  const fire = FLAMES[0];
  switch (what) {
    case 'fire':
      fireUntil = clock + 2.2;
      burst(fire.x, fire.y - 6, ['#ffb02e', '#ffe14a', '#ff7a1a', '#ffffff'], 26, 90);
      sfx.crackle();
      break;
    case 'stone': {
      const hx = hero?.x ?? POND.x, hy = hero?.y ?? POND.y + 30;
      const d = Math.hypot(POND.x - hx, POND.y - hy) || 1;
      // The stone flies over the pond and out the far side, skipping three times on the way.
      stones.push({ x0: hx, y0: hy - 10, x1: POND.x + ((POND.x - hx) / d) * 24, y1: POND.y + ((POND.y - hy) / d) * 16, t: 0, skips: 0 });
      if (hero) hero.swing = 0.3;
      sfx.skip();
      break;
    }
    case 'beer':
      if (hero) floaters.push({ x: hero.x, y: hero.y - 32, text: '🍺', colour: '#ffffff', life: 1.2 });
      barkeepAt = clock;
      sfx.pour();
      break;
    case 'sip':
      if (hero) {
        const [mx, my] = mugAt(hero);
        for (let k = 0; k < 5; k++) particles.push({ x: mx + Math.random() * 4 - 2, y: my - 3, vx: Math.random() * 16 - 8, vy: -14 - Math.random() * 10, colour: '#ffffff', life: 0.5, float: true });
        if (v) floaters.push({ x: hero.x + 6, y: hero.y - 30, text: 'hic!', colour: '#ffd0e0', life: 1 });
        else if (i === 0) floaters.push({ x: hero.x, y: hero.y - 30, text: 'Ahh!', colour: '#ffec70', life: 1 });
      }
      sfx.gulp();
      if (v) setTimeout(sfx.hic, 350);
      break;
    case 'cheers': {
      const mate = heroPos(i);
      for (const h of [hero, mate]) if (h) { h.swing = 0.3; floaters.push({ x: h.x, y: h.y - 32, text: 'Cheers!', colour: '#ffec70', life: 1.4 }); }
      const cx = hero && mate ? (hero.x + mate.x) / 2 : hero?.x ?? 0, cy = (hero && mate ? (hero.y + mate.y) / 2 : hero?.y ?? 0) - 16;
      burst(cx, cy, ['#ffffff', '#fff6dc', '#ffd54a'], 16, 60);
      sfx.clink();
      break;
    }
    case 'gong':
      gongAt = clock;
      shake = Math.max(shake, 0.25);
      for (let k = 0; k < 3; k++) rings.push({ x: GONG.x, y: GONG.y - 13, t: -k * 0.18, colour: '#ffd54a', max: 70, flat: 1 });
      sfx.gong();
      hooks.toast(`${name} rings the gong: gather at the square!`);
      break;
    case 'harvest': {
      const c = CROPS[i];
      if (!c) return;
      picked.set(i, clock + 20);
      burst(c.x, c.y - 4, ['#3fae3a', '#7acb4c', '#8a5a2e'], 10, 50);
      if (hero) floaters.push({ x: hero.x, y: hero.y - 32, text: VEG[i % VEG.length], colour: '#ffffff', life: 1.4 });
      sfx.pluck();
      break;
    }
    case 'dummy': {
      const cls = G.room?.players.find((p) => p.id === by)?.cls ?? 'knight';
      if (hero) {
        hero.swing = 0.3;
        hero.dir = Math.abs(DUMMY.x - hero.x) > Math.abs(DUMMY.y - hero.y) ? (DUMMY.x < hero.x ? 1 : 2) : DUMMY.y < hero.y ? 3 : 0;
      }
      attacks.push({ cls, x0: hero?.x ?? DUMMY.x, y0: (hero?.y ?? DUMMY.y + 20) - 14, tx: DUMMY_TARGET.x, ty: DUMMY_TARGET.y, t: 0, dur: ATTACK_TIME[cls] * 0.6, dmg: v, dummy: true });
      sfx[cls]();
      break;
    }
    case 'splash':
      for (let k = 0; k < 14; k++) particles.push({ x: WELL.x + Math.random() * 10 - 5, y: WELL.y - 12, vx: Math.random() * 40 - 20, vy: -40 - Math.random() * 40, colour: Math.random() < 0.5 ? '#8fd0ee' : '#ffffff', life: 0.6 });
      rings.push({ x: WELL.x, y: WELL.y - 12, t: 0, colour: '#bfe8f8', max: 10, flat: 0.35 });
      sfx.splash();
      break;
  }
}

/** Purple smoke wells up round a hero and drifts off. */
function smokeUp(x: number, y: number) {
  for (let i = 0; i < 34; i++) {
    const a = Math.random() * Math.PI * 2, v = 8 + Math.random() * 26;
    smoke.push({ x: x + Math.cos(a) * 5, y: y - Math.random() * 22, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.5 - 14 - Math.random() * 12, r: 3 + Math.random() * 5, life: 0.9 + Math.random() * 0.8, colour: ['#6b3fa0', '#4a2c68', '#8f5fd0', '#2a1540'][i % 4] });
  }
  burst(x, y - 14, ['#a6ff4d', '#c58cff'], 14, 50);
  rings.push({ x, y, t: 0, colour: '#a45ee0', max: 34, flat: 0.45 });
}

function land(a: Attack) {
  const hit = IMPACT[a.cls];
  const small = a.dummy ? 0.5 : a.big ? 1.6 : 1;
  burst(a.tx, a.ty, hit.colours, Math.ceil(hit.n * small), hit.power * small);
  marks.push({ cls: a.cls, x: a.tx, y: a.ty, life: 0.22, flip: Math.random() < 0.5 ? 1 : -1 });
  if (a.dmg) floaters.push({ x: a.tx + (Math.random() * 16 - 8), y: a.ty - (a.dummy ? 8 : 4), text: `-${a.dmg}`, colour: '#ffec70', life: 0.9 });
  if (a.on !== undefined) {
    // a duel blow: the struck hero flinches, and your screen shakes if it was you
    const h = heroPos(a.on);
    if (h) h.swing = Math.max(h.swing, 0.15);
    if (a.on === G.room?.you.id) { shake = Math.max(shake, 0.18); flash = 0.06; }
  } else if (a.dummy) {
    dummyAt = clock;
  } else {
    // The monster jolts and the screen holds still: with a whole party striking, it would never stop shaking.
    jolt = Math.max(jolt, a.cls === 'mage' ? 0.22 : 0.12);
    flash = 0.08;
    if (a.big) { struckAt = clock; shake = Math.max(shake, 0.12); }
  }
  sfx.hit();
}

/** Plays your own hero's footsteps in time with the walk animation; other heroes walk silently. */
function footsteps() {
  const id = G.room?.you.id;
  if (id === undefined) return;
  const frame = me.moving ? Math.floor((clock + id) * 8) % 4 : 0;
  if (frame !== stride && (frame === 1 || frame === 3)) footstep();
  stride = frame;
}

let pushOut = 0, asked = false, nearRing = false;
/** Near enough to the Proving Grounds to watch the bout, if the middle of the ring is on the screen too. */
const NEAR_RING = 12 * T;
function ringInView() {
  const x = ((RING.x0 + RING.x1 + 1) / 2) * T - camX, y = ((RING.y0 + RING.y1 + 1) / 2) * T - camY;
  return x > 0 && y > 0 && x < canvas.width / scale && y < canvas.height / scale;
}
export const isNearRing = () => nearRing;
function update(dt: number) {
  let dx = 0, dy = 0;
  if (!typing() && !G.room?.finale) {
    if (held('arrowleft') || held('a')) dx -= 1;
    if (held('arrowright') || held('d')) dx += 1;
    if (held('arrowup') || held('w')) dy -= 1;
    if (held('arrowdown') || held('s')) dy += 1;
  }
  tapped.clear();
  if (dx || dy) me.path = [];
  const step = SPEED * dt;
  if (dx || dy) { const len = Math.hypot(dx, dy); dx *= step / len; dy *= step / len; }
  else [dx, dy] = follow(me.path, me.x, me.y, step);
  me.moving = !!(dx || dy);
  if (me.moving) {
    const nx = me.x + dx, ny = me.y + dy;
    const { x, y } = me;
    if (!blocked(nx, me.y)) me.x = nx;
    if (!blocked(me.x, ny)) me.y = ny;
    // Stuck: hardly any of the step was taken. (A step straight into a wall is free to go nowhere along it.)
    if (Math.hypot(me.x - x, me.y - y) < Math.hypot(dx, dy) * 0.05) me.path = [];
    me.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 2) : dy < 0 ? 3 : 0;
  }
  // A duellist leaning on the fence is trying to leave: after a moment, ask once per push whether to forfeit.
  const outward = me.moving && !!myDuel() && !inRing(me.x + (dx / Math.hypot(dx, dy)) * 8, me.y + (dy / Math.hypot(dx, dy)) * 8);
  if (!outward) { pushOut = 0; asked = false; }
  else if ((pushOut += dt) > 0.3 && !asked) { asked = true; hooks.onLeaveRing(); }
  me.swing = Math.max(0, me.swing - dt);

  for (const r of remotes.values()) {
    const k = Math.min(1, dt * 12);
    r.x += (r.tx - r.x) * k;
    r.y += (r.ty - r.y) * k;
    r.swing = Math.max(0, r.swing - dt);
  }
  footsteps();
  for (let i = attacks.length - 1; i >= 0; i--) {
    const a = attacks[i];
    a.t += dt;
    if (a.t >= a.dur) { land(a); attacks.splice(i, 1); }
  }
  for (const [id, at] of turning) {
    const hero = heroPos(id);
    if (clock >= at && hero) smokeUp(hero.x, hero.y);
    if (clock >= at && (hero || clock > at + 5)) turning.delete(id);
  }
  for (const s of smoke) { s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 1 - dt; s.r += 4 * dt; s.life -= dt; }
  for (let i = smoke.length - 1; i >= 0; i--) if (smoke[i].life <= 0) smoke.splice(i, 1);
  for (const m of marks) m.life -= dt;
  for (let i = marks.length - 1; i >= 0; i--) if (marks[i].life <= 0) marks.splice(i, 1);
  for (const f of floaters) { f.y -= 18 * dt; f.life -= dt; }
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; if (!p.float) p.vy += 160 * dt; p.life -= dt; }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].life <= 0) floaters.splice(i, 1);
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
  for (const [id, e] of emotes) { e.life -= dt; if (e.life <= 0) emotes.delete(id); }
  shake = Math.max(0, shake - dt);
  jolt = Math.max(0, jolt - dt);
  flash = Math.max(0, flash - dt);

  for (const st of stones) {
    st.t += dt;
    // skips land at these points of the flight
    const at = [0.45, 0.68, 0.86][st.skips];
    if (at !== undefined && st.t / STONE_TIME >= at) {
      st.skips++;
      rings.push({ x: st.x0 + (st.x1 - st.x0) * at, y: st.y0 + 10 + (st.y1 - st.y0 - 10) * at, t: 0, colour: '#e4f8fc', max: 9 - st.skips * 2, flat: 0.45 });
    }
  }
  for (let i = stones.length - 1; i >= 0; i--) if (stones[i].t >= STONE_TIME) stones.splice(i, 1);
  for (const r of rings) r.t += dt;
  for (let i = rings.length - 1; i >= 0; i--) if (rings[i].t > 0.9) rings.splice(i, 1);
  for (let i = fireworks.length - 1; i >= 0; i--) {
    const f = fireworks[i];
    if (clock < f.at) continue;
    if (!prefs.calm) burst(f.x, f.y, [['#ff6b8b', '#ffd54a'], ['#6fe0ff', '#ffffff'], ['#7dff9a', '#ffe14a'], ['#c58cff', '#ff9ec0']][i % 4], 30, 110);
    fireworks.splice(i, 1);
  }
  for (const [i, until] of picked) if (clock > until) picked.delete(i);
  revels(dt);
  moveDuck(dt);
  moveFlies(dt);
  rustle();

  // keep the felled trees and rocks in step with the realm
  const room = G.room;
  runFinale(room, dt);
  if (room && room.felled !== felledFrom) {
    felledFrom = room.felled;
    const gone = new Set(Object.entries(room.felled).filter(([, n]) => n >= FELL_HITS).map(([i]) => Number(i)));
    const back = [...felled].filter((i) => !gone.has(i));
    for (const i of back) felled.delete(i);
    for (const i of gone) felled.add(i);
    // The forest is back, and a hero may be standing where a tree now does.
    const spot = back.length && !inRing(me.x, me.y) ? freeSpot(me.x, me.y) : null;
    if (spot) [me.x, me.y] = spot;
    if (back.length) me.path = [];
  }

  // Out of a bout but still in the ring (say the server restarted mid-duel): step out by the gate.
  if (room && !myDuel() && inRing(me.x, me.y) && clock - placedAt > 2) place(...RING_EXIT[0]);

  const ringDist = Math.hypot(Math.max(RING.x0 * T - me.x, 0, me.x - (RING.x1 + 1) * T), Math.max(RING.y0 * T - me.y, 0, me.y - (RING.y1 + 1) * T));
  if ((ringDist < NEAR_RING && ringInView()) !== nearRing) { nearRing = !nearRing; hooks.onNearRing(nearRing); }

  const z = zoneAt(me.x, me.y);
  const s = spotAt();
  const f = nearFoe();
  if (z !== zone || s?.id !== spot?.id || s?.i !== spot?.i || s?.verb !== spot?.verb || f?.id !== foeNear?.id) {
    zone = z; spot = s; foeNear = f;
    hooks.onZone(z, s && QUIET.has(s.id) ? null : s, f);
  }
}

/** Keeps up with the finale: moves the camera, and sets off whatever is due. */
function runFinale(room: RoomView | null, dt: number) {
  const f = room?.finale;
  looking = prefs.calm ? (f ? 1 : 0) : Math.max(0, Math.min(1, looking + (f ? dt : -dt) / 0.6));
  if (!f) { act = null; return; }
  if (act?.step !== f.step) act = { step: f.step, began: performance.now() - (f.of - f.ms), done: new Set() };
  const { done } = act, t = sinceAct(), calm = prefs.calm;
  /** Does something once, when it is due. Whoever arrives later has missed it. */
  const cue = (what: string, at: number, fn: () => void) => {
    if (t < at || done.has(what)) return;
    done.add(what);
    if (t < at + 0.5) fn();
  };
  let landed = 0;
  if (f.step === 'rise') {
    const up = t - RISE_FROM;
    if (!calm && up > 0 && up < 0.9 && luck(0.5)) particles.push({ x: BOSS.x + Math.random() * 80 - 40, y: BOSS.y + Math.random() * 10 - 5, vx: 0, vy: -30 - Math.random() * 40, colour: Math.random() < 0.5 ? '#ff9a3c' : '#ffd24a', life: 0.7, float: true });
    cue('roar', RISE_FROM + 0.95, () => {
      sfx.roar();
      if (calm) return;
      shake = Math.max(shake, 0.25);
      rings.push({ x: BOSS.x, y: BOSS.y - 30, t: 0, colour: '#ff9a3c', max: 80, flat: 0.8 });
    });
  } else if (f.step === 'quests') {
    flights(f.quests.length, f.of / 1000).forEach(({ to }, i) => {
      if (t >= to) landed++;
      cue(`quest ${i}`, to, () => {
        if (clock - struckAt > 0.1) sfx.hit();
        struckAt = clock;
        burst(DRAGON.x, DRAGON.y, ['#ffd54a', '#fff6dc', '#ffffff'], calm ? 4 : 14, 90);
      });
    });
  } else if (f.step === 'blows') cue('horn', 0, sfx.duel);
  else {
    cue('fall', FALL_FROM, () => {
      sfx.slain();
      burst(DRAGON.x, DRAGON.y, ['#ffec70', '#ff8a8a', '#ffffff', '#a45ee0'], calm ? 20 : 70, 120);
      if (calm) return;
      shake = 0.5;
      for (let i = 0; i < 8; i++) fireworks.push({ at: clock + 0.6 + i * 0.16, x: BOSS.x + Math.random() * 160 - 80, y: BOSS.y - 30 - Math.random() * 60 });
    });
    cue('cheer', FALL_FROM + 0.7, sfx.victory);
  }
  const hp = health(f, landed, room.players.length);
  dragonHp = f.step === 'rise' ? 1 : dragonHp + (hp - dragonHp) * Math.min(1, dt * 10);
}

/** Where the camera looks to hold the dragon in the middle of what the boxes leave free. */
function dragonView(vh: number) {
  const { top, bottom } = freeScreen(), want = (top + bottom) / 2 / scale;
  eyeAt = eyeAt && looking > 0.05 && !prefs.calm ? ease(eyeAt, want) : want;
  return DRAGON.y - eyeAt + vh / 2;
}
/** What the boxes leave free in the middle of the screen, from top to bottom. */
function freeScreen() {
  const middle = (b: Rect) => b.left < innerWidth / 2 && b.right > innerWidth / 2;
  return {
    top: Math.max(0, ...upperBoxes().filter(middle).map((b) => b.bottom)) + 8,
    bottom: Math.min(innerHeight, ...lowerBoxes().filter(middle).map((b) => b.top)) - 8,
  };
}

/** The dragon at whatever it is doing, and at first the monsters it is made of. */
function finaleSprites(sprites: Sprite[], room: RoomView, f: FinaleView) {
  const { x, y } = BOSS, t = sinceAct(), calm = prefs.calm;
  // Everything that went badly is drawn into the circle it comes up from.
  if (f.step === 'rise' && !calm) room.cards.filter((c) => c.kind === 'monster').slice(0, 16).forEach((c, i, all) => {
    const k = Math.min(1, Math.max(0, (t - 0.1 - (i / all.length) * 0.3) / 0.8)), a = (i / all.length) * Math.PI * 2 + k * 1.5, r = 95 * (1 - k * k);
    if (k > 0 && k < 1) sprites.push({ y: y + Math.sin(a) * r * 0.5, draw: () => { g.globalAlpha = Math.min(1, k * 5, (1 - k) * 5); drawMonster(g, c.id, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.5, 1.5, 'shadow'); g.globalAlpha = 1; } });
  });
  sprites.push({ y, draw: () => {
    if (f.step === 'rise' && t < RISE_FROM + RISE_TIME) { if (t > RISE_FROM) drawRise(g, x, y, t - RISE_FROM, calm); return; }
    if (f.step === 'fall' && t > FALL_FROM) { drawFall(g, x, y, t - FALL_FROM, calm); return; }
    // It rears back from a blow, and does not flash: with the whole party striking, something this big would flicker.
    const hurt = clock - struckAt < FLINCH_TIME, sway = Math.floor(clock * 2.5) % 2;
    drawDragon(g, x + (hurt && !calm ? Math.round(Math.sin(clock * 70) * 1.5) : 0), y + (calm ? 0 : hurt ? 1 : -sway * 2), hurt ? 'hurt' : sway && !calm ? 'sway' : 'calm');
    const w = 72, top = y - DRAGON_SIZE * 16 - 9;
    rect(INK, x - w / 2 - 1, top - 1, w + 2, 7); rect('#5a1f1f', x - w / 2, top, w, 5);
    const left = Math.round(w * dragonHp);
    if (left) { rect('#e05050', x - w / 2, top, left, 5); rect('#ff8a7a', x - w / 2, top, left, 1); }
  } });
}

/** The pledged quests on their way to the dragon, each with its words. */
function drawQuests(room: RoomView, f: FinaleView) {
  const n = f.quests.length, t = sinceAct(), few = n <= 6;
  const size = Math.round(((few ? 11 : 10) + scale * 1.4) * layout().ui), line = size + 4, tall = line * (few ? 2 : 1) + 20;
  const half = 10 * DRAGON_SIZE * scale, x = DRAGON.x * scale + ox, y = DRAGON.y * scale + oy;
  const dragon = { left: x - half, right: x + half, top: (BOSS.y - DRAGON_SIZE * 16 - 12) * scale + oy, bottom: BOSS.y * scale + oy + 6 };
  const places = lanes(clear(upperBoxes(), lowerBoxes(), innerWidth, innerHeight, dragon, tall), dragon, tall, (few ? 340 : 280) * layout().ui);
  g.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
  // With a great many, only the last in each lane can be seen.
  const shown = new Map<number, number>();
  const all = flights(n, f.of / 1000);
  all.forEach(({ from, to }, i) => { if (t >= from && t < to) shown.set(i % places.length, i); });
  for (const [at, i] of shown) {
    const quest = room.actions.find((a) => a.id === f.quests[i]);
    if (quest) drawQuest(g, wrapped(quest.text, places[at].w - 24, few ? 2 : 1), places[at], line, t - all[i].from, all[i].to - t, [x, y], prefs.calm);
  }
}

/** Where the barkeep stands. */
const KEEP = { x: ((TAVERN.x0 + TAVERN.x1 + 1) / 2) * T, y: TAVERN.y0 * T + 12 };

const notes: { x: number; y: number; colour: string; life: number; pair: boolean }[] = [];
function drawNote(n: typeof notes[number]) {
  g.globalAlpha = Math.min(1, n.life * 2);
  const parts: [number, number, number, number][] = [[0, 5, 3, 2], [2, 0, 1, 6], ...(n.pair ? [[5, 5, 3, 2], [7, 0, 1, 6], [2, 0, 6, 2]] : [[3, 0, 2, 1], [4, 1, 1, 2]]) as [number, number, number, number][]];
  const x = Math.round(n.x) - 3, y = Math.round(n.y) - 7;
  for (const [px, py, w, h] of parts) rect(INK, x + px - 1, y + py - 1, w + 2, h + 2);
  for (const [px, py, w, h] of parts) rect(n.colour, x + px, y + py, w, h);
  g.globalAlpha = 1;
}

/** The song round the fire and the conga: which tune plays, the notes in the air and the drum. */
function revels(dt: number) {
  const room = G.room;
  setTune(room?.song ? 'fire' : 'village');
  feathers(room);
  hiccups(room, dt);
  if (room?.song && !prefs.calm && clock - noteAt > 0.45) {
    noteAt = clock;
    const singers = [me, ...remotes.values()].filter((h) => atFire(h.x, h.y));
    const h = singers[Math.floor(Math.random() * singers.length)];
    if (h) notes.push({ x: h.x + Math.random() * 16 - 8, y: h.y - 34, colour: ['#ffec70', '#9ad8ff', '#ffb0d0'][Math.floor(Math.random() * 3)], life: 1.5, pair: Math.random() < 0.4 });
  }
  for (const n of notes) { n.y -= 14 * dt; n.x += Math.sin(clock * 5 + n.y * 0.2) * 8 * dt; n.life -= dt; }
  for (let i = notes.length - 1; i >= 0; i--) if (notes[i].life <= 0) notes.splice(i, 1);
  const lead = room?.conga.length ? heroPos(room.conga[0]) : null;
  if (lead && clock - drumAt > 1.52 && Math.hypot(lead.x - me.x, lead.y - me.y) < 280) { drumAt = clock; sfx.conga(); }
}

/** How a hero moves to the music, and which place they have in the conga (-1 for none). */
function groove(id: number, x: number, y: number, moving: boolean) {
  const line = G.room?.conga.indexOf(id) ?? -1;
  if (prefs.calm) return { line, dx: 0, dy: 0, arms: false };
  if (line >= 0) { const beat = clock * 8.3 - line * 0.7; return { line, dx: 0, dy: Math.round(Math.abs(Math.sin(beat)) * 4), arms: Math.sin(beat) > 0.2 }; }
  const swaying = G.room?.song && !moving && atFire(x, y);
  return { line, dx: swaying ? Math.round(Math.sin(clock * 3) * 2) : 0, dy: 0, arms: false };
}

const FLAGS = ['#e0455a', '#ffd54a', '#3f8fd0', '#ffffff', '#4aa63f'];
/** Bunting from (ax, ay) to (bx, by), a flag every eight pixels or so. */
function bunting(ax: number, ay: number, bx: number, by: number, sag: number) {
  const n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / 8));
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t + Math.sin(t * Math.PI) * sag;
    rect(INK, x - 3, y, 7, 2);
    for (let row = 0; row < 5; row++) { const w = 5 - row; rect(INK, x - w / 2 - 1, y + row + 1, w + 2, 1); rect(FLAGS[k % FLAGS.length], x - w / 2, y + row + 1, w, 1); }
  }
}

const STONE_TIME = 1.1;

/** The nearest thing within reach that E would act on. */
function spotAt(): Spot | null {
  let best: Spot | null = null, bestD = Infinity;
  // Two heroes with beers close together can raise a toast.
  if (myBeer() && G.room?.players.some((p) => p.id !== G.room!.you.id && p.beer && (() => { const h = remotes.get(p.id); return !!h && Math.hypot(h.x - me.x, h.y - me.y) < 36; })())) {
    return { id: 'cheers', x: me.x, y: me.y, r: 36, verb: 'raise a toast: Cheers!' };
  }
  const sword = G.room?.sword;
  if (sword && !sword.out) {
    const [x, y] = tileFoot(sword.i);
    if (Math.hypot(me.x - x, me.y - y + 6) < 22) return { id: 'sword', x, y, r: 22, verb: 'pull the sword' };
  }
  for (const s of SPOTS) {
    const d = Math.hypot(me.x - s.x, me.y - s.y);
    if (d < s.r && d < bestD) { best = s; bestD = d; }
  }
  if (best) return best;
  CROPS.forEach((c, i) => {
    const d = Math.hypot(me.x - c.x, me.y - c.y);
    if (d < 12 && d < bestD && !picked.has(i)) { best = { id: 'crop', x: c.x, y: c.y, r: 12, verb: 'pick a vegetable', i }; bestD = d; }
  });
  if (best) return best;
  // the tree or rock right beside the hero
  const hx = Math.floor(me.x / T), hy = Math.floor(me.y / T);
  for (let ty = hy - 1; ty <= hy + 1; ty++) {
    for (let tx = hx - 1; tx <= hx + 1; tx++) {
      const i = ty * MAP_W + tx;
      const kind = choppable(i);
      if (!kind || felled.has(i)) continue;
      const d = Math.hypot(me.x - (tx * T + 8), me.y - (ty * T + 8));
      if (d < 22 && d < bestD) { best = { id: 'chop', x: tx * T + 8, y: ty * T + 8, r: 22, verb: kind === 'tree' ? 'chop the tree' : 'mine the rock', i }; bestD = d; }
    }
  }
  return best;
}

/** Where a hero holds their tankard. */
function mugAt(h: { x: number; y: number; dir: number }): [number, number] {
  return [h.x + (h.dir === 1 ? -7 : 7), h.y - 11];
}

function drawMug(x: number, y: number, sips: number) {
  rect(INK, x - 3, y - 6, 7, 8); rect('#d9b877', x - 2, y - 5, 5, 6);
  const full = Math.round((sips / BEER_SIPS) * 4);
  if (full) rect('#e8a820', x - 2, y + 1 - full, 5, full);
  if (full >= 3) { rect('#ffffff', x - 3, y - 7, 7, 2); rect('#ffffff', x - 2, y - 8, 3, 1); }
  rect(INK, x + 4, y - 4, 2, 1); rect(INK, x + 5, y - 4, 1, 4); rect(INK, x + 4, y - 1, 2, 1);
}

/** The duck ashore, after whoever has thrown one stone too many. True while it is off its pond. */
function duckAshore(dt: number) {
  const id = G.room?.duck ?? null;
  const hero = id === null ? null : heroPos(id) ?? null;
  // It is after someone this page has not been told the place of yet.
  if (id !== null && !hero) return duck.mode !== 'pond';
  const news = stepDuck(duck, hero, dt);
  if (duck.mode === 'pond') return false;
  if ((news === 'ashore' || clock - duck.quacked > 2.2 + Math.sin(clock) * 0.8) && hero) {
    duck.quacked = clock;
    if (Math.hypot(me.x - duck.x, me.y - duck.y) < 150) sfx.quack();
    if (!prefs.calm) floaters.push({ x: duck.x, y: duck.y - 12, text: news === 'ashore' ? 'QUACK!!' : 'Quack!', colour: '#ffffff', life: 0.9 });
  }
  return true;
}

function moveDuck(dt: number) {
  if (duckAshore(dt)) return;
  let near = Infinity, fx = 0, fy = 0;
  for (const h of [me, ...remotes.values()]) {
    const d = Math.hypot(duck.x - h.x, duck.y - h.y);
    if (d < near) { near = d; fx = duck.x - h.x; fy = duck.y - h.y; }
  }
  if (near < 44) {
    // paddle away, and quack about it now and then
    const k = 34 / (Math.hypot(fx, fy) || 1);
    duck.vx += (fx * k - duck.vx) * Math.min(1, dt * 4);
    duck.vy += (fy * k - duck.vy) * Math.min(1, dt * 4);
    if (clock - duck.quacked > 2.5 && Math.hypot(me.x - duck.x, me.y - duck.y) < 44) { duck.quacked = clock; sfx.quack(); }
  } else {
    duck.vx += (Math.sin(clock * 0.37) * 6 - duck.vx) * Math.min(1, dt);
    duck.vy += (Math.cos(clock * 0.29) * 4 - duck.vy) * Math.min(1, dt);
  }
  duck.x = Math.max(POND.x - 26, Math.min(POND.x + 26, duck.x + duck.vx * dt));
  duck.y = Math.max(POND.y - 18, Math.min(POND.y + 18, duck.y + duck.vy * dt));
  if (Math.abs(duck.vx) > 1) duck.dir = duck.vx < 0 ? -1 : 1;
}

function moveFlies(dt: number) {
  for (const f of flies) {
    const x = f.hx + f.ox, y = f.hy + f.oy;
    for (const h of [me, ...remotes.values()]) {
      const d = Math.hypot(x - h.x, y - (h.y - 10));
      if (d < 30) { const k = ((30 - d) / (d || 1)) * dt * 6; f.ox += (x - h.x) * k; f.oy += (y - h.y + 10) * k; }
    }
    // drift slowly home
    f.ox -= f.ox * Math.min(1, dt * 0.5);
    f.oy -= f.oy * Math.min(1, dt * 0.5);
  }
}

/** Mushrooms, reeds and crops sway as heroes brush past; mushrooms puff their spores. */
function rustle() {
  const heroes = [me, ...remotes.values()];
  for (const p of props) {
    if (p.sway !== 'shroom' && p.sway !== 'crop' && p.sway !== 'reed') continue;
    if (clock - (swayAt.get(p) ?? -9) < 0.7) continue;
    for (const h of heroes) {
      if (!h.moving || Math.abs(h.x - p.x) > 7 || Math.abs(h.y - p.y) > 6) continue;
      swayAt.set(p, clock);
      if (p.sway === 'shroom') {
        for (let k = 0; k < 6; k++) particles.push({ x: p.x + Math.random() * 6 - 3, y: p.y - 6, vx: Math.random() * 16 - 8, vy: -8 - Math.random() * 10, colour: Math.random() < 0.5 ? '#f0e0ff' : '#d8f8c0', life: 0.9, float: true });
        if (h === me) sfx.puff();
      }
      break;
    }
  }
}

function flame(x: number, y: number, big: boolean, boost = 0) {
  const flick = Math.floor(clock * 9 + x) % 3;
  const s = (big ? 1 : 0.6) * (1 + boost * 0.8);
  if (boost > 0 && luck(0.4)) particles.push({ x: x + Math.random() * 8 - 4, y: y - 10, vx: Math.random() * 20 - 10, vy: -30 - Math.random() * 20, colour: Math.random() < 0.5 ? '#ffe14a' : '#ff7a1a', life: 0.6, float: true });
  disc(g, x, y - 4 * s - flick, 4.5 * s, 6 * s + flick, '#e8501c');
  disc(g, x, y - 3 * s, 3 * s, 4 * s + flick * 0.5, '#ffb02e');
  disc(g, x, y - 2 * s, 1.5 * s, 2 * s, '#fff2a0');
  if (luck(0.08)) particles.push({ x: x + Math.random() * 4 - 2, y: y - 8, vx: Math.random() * 6 - 3, vy: -18, colour: '#ffb02e', life: 0.7, float: true });
}

const rect = (colour: string, x: number, y: number, w: number, h: number) => { g.fillStyle = colour; g.fillRect(Math.round(x), Math.round(y), w, h); };
/** Greyed pictures, by what they show. */
const ghosts = new Map<string, HTMLCanvasElement>();
/** A greyed picture is painted with its (x, y) here, which leaves room for the biggest card and its shadow. */
const GHOST = { w: 48, h: 48, x: 24, y: 40 };
/**
 * Someone else's card in the gather: drawn greyed and ghostly, with a little padlock at (lx, ly) when given.
 * `key` says what the picture shows. A canvas filter is slow, and slower for every stroke made through it, so each
 * picture is painted through it once and kept: with a dozen cards about, doing that every frame left a page without
 * a graphics card drawing 7 frames a second.
 */
const veiled = (on: boolean, key: string, x: number, y: number, draw: (x: number, y: number) => void, lx?: number, ly?: number) => () => {
  if (!on) { draw(x, y); return; }
  let ghost = ghosts.get(key);
  if (!ghost) {
    ghost = document.createElement('canvas');
    ghost.width = GHOST.w; ghost.height = GHOST.h;
    const world = g;
    g = ghost.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.filter = 'grayscale(1)';
    g.globalAlpha = 0.55;
    draw(GHOST.x, GHOST.y);
    g = world;
    ghosts.set(key, ghost);
  }
  g.drawImage(ghost, Math.round(x) - GHOST.x, Math.round(y) - GHOST.y);
  if (lx === undefined || ly === undefined) return;
  rect(INK, lx - 1, ly - 1, 7, 9);
  rect('#c9c2b4', lx, ly, 5, 3); rect(INK, lx + 1, ly + 1, 3, 2);
  rect('#c9c2b4', lx, ly + 3, 5, 4); rect(INK, lx + 2, ly + 4, 1, 2);
};

/** Each class attacks in its own way: a sword wave, a fireball, an arrow, thrown daggers or a pillar of light. */
function drawAttack(a: Attack) {
  const p = Math.min(1, a.t / a.dur);
  const dx = a.tx - a.x0, dy = a.ty - a.y0;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const x = a.x0 + dx * p, y = a.y0 + dy * p;
  switch (a.cls) {
    case 'mage': {
      const ay = y - Math.sin(p * Math.PI) * 10;
      disc(g, x, ay, 5, 5, '#d0342c'); disc(g, x, ay, 4, 4, '#ff7a1a'); disc(g, x + ux, ay + uy, 2, 2, '#ffe14a');
      for (let n = Math.floor(beat + Math.random()); n > 0; n--) particles.push({ x: x - ux * 4 + Math.random() * 4 - 2, y: ay - uy * 4 + Math.random() * 4 - 2, vx: -ux * 20, vy: -uy * 20 - 10, colour: Math.random() < 0.5 ? '#ff7a1a' : '#ffb02e', life: 0.3, float: true });
      break;
    }
    case 'ranger': {
      const ay = y - Math.sin(p * Math.PI) * 6;
      for (let i = 0; i < 9; i++) rect(i === 0 ? '#e9f0f7' : i > 6 ? '#d0453a' : '#8a5a2e', x - ux * i, ay - uy * i, i === 0 ? 2 : 1, i === 0 ? 2 : 1);
      break;
    }
    case 'knight':
      for (let k = -7; k <= 7; k++) {
        const back = (k * k) / 6;
        rect(Math.abs(k) > 4 ? '#9ec5ff' : '#ffffff', x - uy * k - ux * back, y + ux * k - uy * back, 2, 2);
        if (Math.abs(k) < 6) rect('rgba(190,220,255,.5)', x - uy * k - ux * (back + 3), y + ux * k - uy * (back + 3), 2, 2);
      }
      break;
    case 'rogue':
      for (const off of [-5, 5]) {
        const cx = x - uy * off, cy = y + ux * off;
        const spin = (a.t * 40 + off) % 4;
        const sx = spin < 1 ? 1 : spin < 2 ? 0.7 : spin < 3 ? 0 : -0.7, sy = spin < 1 ? 0 : spin < 2 ? 0.7 : spin < 3 ? 1 : 0.7;
        for (let i = -3; i <= 3; i++) rect(i > 0 ? '#dfe6ee' : '#6b4423', cx + sx * i, cy + sy * i, 1, 1);
        rect('rgba(207,166,245,.6)', cx - ux * 4, cy - uy * 4, 2, 2);
      }
      break;
    case 'cleric': {
      const orb = () => disc(g, a.x0, a.y0 - 16, 3 + p * 3, 3 + p * 3, 'rgba(255,246,192,.7)');
      // in calm mode the light only gathers where it strikes, and no pillar flashes up
      if (prefs.calm) { orb(); disc(g, a.tx, a.ty, 2 + p * 4, 2 + p * 4, 'rgba(255,230,128,.7)'); break; }
      const w = Math.round(4 + 10 * Math.sin(p * Math.PI));
      g.globalAlpha = 0.35; rect('#fff6c0', a.tx - w, a.ty - 150, w * 2, 176);
      g.globalAlpha = 0.75; rect('#ffe680', a.tx - w / 2, a.ty - 150, w, 176);
      g.globalAlpha = 1; rect('#ffffff', a.tx - 1, a.ty - 150, 2, 176);
      orb();
      if (luck(0.6)) particles.push({ x: a.tx + Math.random() * 30 - 15, y: a.ty - Math.random() * 60, vx: 0, vy: 30, colour: '#ffd54a', life: 0.4, float: true });
      break;
    }
  }
}

function drawMark(m: Mark) {
  const a = Math.min(1, m.life * 6);
  g.globalAlpha = a;
  if (m.cls === 'knight' || m.cls === 'rogue') {
    const col = m.cls === 'knight' ? '#ffffff' : '#e2c8ff';
    for (let k = -12; k <= 12; k++) {
      rect(col, m.x + k, m.y + k * 0.8 * m.flip, 2, 2);
      if (m.cls === 'rogue') rect(col, m.x + k, m.y - k * 0.8 * m.flip, 2, 2);
    }
  } else if (m.cls === 'mage') {
    const r = prefs.calm ? 6 : 6 + (0.22 - m.life) * 60;
    disc(g, m.x, m.y, r, r, 'rgba(255,122,26,.55)'); disc(g, m.x, m.y, r * 0.55, r * 0.55, 'rgba(255,225,74,.8)');
  } else if (m.cls === 'cleric') {
    const r = prefs.calm ? 6 : 4 + (0.22 - m.life) * 70;
    rect('#fff6c0', m.x - r, m.y - 1, r * 2, 2); rect('#fff6c0', m.x - 1, m.y - r, 2, r * 2);
  } else {
    rect('#8a5a2e', m.x - 1, m.y - 6, 1, 7); rect('#d0453a', m.x - 2, m.y - 8, 3, 2);
  }
  g.globalAlpha = 1;
}

const WALK = '#fffbe0';
/** On the ground, for you alone: where a click is taking your hero, the way still to go, and a ripple as it is chosen. */
function drawWalk() {
  const to = heading();
  if (!to) return;
  for (const d of trail(me.path, me)) { rect(INK, d.x - 2, d.y - 2, 4, 4); rect(WALK, d.x - 1, d.y - 1, 2, 2); }
  const since = clicked?.ok && clicked.x === to.x && clicked.y === to.y ? clock - clicked.at : 9;
  // the corners close in on the spot, then breathe
  const out = prefs.calm ? 0 : since < 0.2 ? Math.ceil((1 - since / 0.2) * 5) : Math.floor(clock * 2.5) % 2;
  const x = Math.round(to.x), y = Math.round(to.y), w = 7 + out, h = 4 + out;
  const shape = (colour: string, grow: number) => {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const cx = x + sx * w, cy = y + sy * h;
      rect(colour, Math.min(cx, cx - sx * 3) - grow, cy - grow, 4 + grow * 2, 1 + grow * 2);
      rect(colour, cx - grow, Math.min(cy, cy - sy * 2) - grow, 1 + grow * 2, 3 + grow * 2);
    }
    rect(colour, x - 1 - grow, y - grow, 3 + grow * 2, 1 + grow * 2);
    rect(colour, x - grow, y - 1 - grow, 1 + grow * 2, 3 + grow * 2);
  };
  shape(INK, 1);
  shape(WALK, 0);
  if (since < 0.4 && !prefs.calm) {
    const r = 5 + since * 35;
    g.globalAlpha = 1 - since / 0.4;
    for (let k = 0; k < 16; k++) rect('#ffffff', x + Math.cos((k * Math.PI) / 8) * r, y + Math.sin((k * Math.PI) / 8) * r * 0.55, 1, 1);
    g.globalAlpha = 1;
  }
}

/** A small cross over whatever was clicked, when there is no way there. */
function drawRefusal() {
  if (!clicked || clicked.ok) return;
  const since = clock - clicked.at;
  if (since > 0.6) return;
  const x = Math.round(clicked.x) + (prefs.calm || since > 0.24 ? 0 : [1, -1][Math.floor(since * 16) % 2]), y = Math.round(clicked.y);
  g.globalAlpha = Math.min(1, (0.6 - since) * 5);
  for (const [colour, grow] of [[INK, 1], ['#ff6a5a', 0]] as const) {
    for (let k = -3; k <= 3; k++) for (const s of [-1, 1]) rect(colour, x + k - grow, y + k * s - grow, 2 + grow * 2, 1 + grow * 2);
  }
  g.globalAlpha = 1;
}

/** Where the signs on the screen are, in map pixels: names keep off them and the dark spares them. */
let signBoxes: LabelBox[] = [];

/** A wooden signpost, lettered in screen pixels so the words stay sharp. */
function drawSign(sign: { x: number; y: number; title: string; sub: string }) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  const s = scale;
  const big = TEXT[prefs.text], tf = Math.round(4 * s * big), sf = Math.round(Math.max(11, 3 * s + 3) * big);
  const titleFont = `${tf}px "Press Start 2P", monospace`, subFont = `bold ${sf}px ui-monospace, Menlo, Consolas, monospace`;
  g.font = titleFont;
  const tw = g.measureText(sign.title).width;
  g.font = subFont;
  const sw = g.measureText(sign.sub).width;
  const w = Math.ceil(Math.max(tw, sw)) + 10 * s, h = tf + sf + 8 * s, legs = 5 * s;
  const bx = Math.round(sign.x * s + ox), by = Math.round(sign.y * s + oy);
  const x = bx - Math.round(w / 2), y = by - legs - h;
  signBoxes.push({ x: sign.x, y: sign.y - legs / s, w: w / s, h: h / s });
  for (const lx of [x + 4 * s, x + w - 6 * s]) { rect(INK, lx - s, y + h, 4 * s, legs); rect('#8a5a2e', lx, y + h, 2 * s, legs - s); }
  rect(INK, x, y, w, h);
  rect('#c9772f', x + s, y + s, w - 2 * s, h - 2 * s);
  rect('#e09a50', x + s, y + s, w - 2 * s, s);
  rect('#a35a1e', x + s, y + h - 2 * s, w - 2 * s, s);
  rect('#f8e2ab', x + 3 * s, y + tf + 4 * s, w - 6 * s, sf + 2 * s);
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.font = titleFont;
  g.fillStyle = INK; g.fillText(sign.title, bx + s, y + 3 * s);
  g.fillStyle = '#fff2cc'; g.fillText(sign.title, bx, y + 2 * s);
  g.font = subFont;
  g.fillStyle = '#3a1f10'; g.fillText(sign.sub, bx, y + tf + 5 * s);
  g.setTransform(scale, 0, 0, scale, ox, oy);
}

interface Sprite { y: number; draw: () => void }

/** The arena's signpost: it says the arena is under construction until it opens. */
const ARENA_SIGN = 'THE ARENA';
/** How far the arena's building has got: bare ground in the gather, half paved in the muster, nearly done in the tribute,
 * and finished and open (3) from the adventure on, when topics are faced there. */
const STAGE: Record<Phase, number> = { gather: 0, muster: 1, vote: 2, adventure: 3, chronicle: 3 };
export const arenaStage = () => (G.room ? STAGE[G.room.phase] : 3);
const AX0 = ARENA.x0 * T, AX1 = (ARENA.x1 + 1) * T, AY0 = ARENA.y0 * T, AY1 = (ARENA.y1 + 1) * T;
/** The ribbon across the arena's south entrance, cut when it opens. */
const RIBBON = { x0: 24 * T - 20, x1: 24 * T + 20, y: AY1 + 2 };
let openedAt = -9;
/** How much of the rune circle is painted in the tribute. */
const RUNE_DONE = 0.62;

function openArena() {
  openedAt = clock;
  for (let i = 0; i < 12; i++) fireworks.push({ at: clock + 0.2 + i * 0.22, x: AX0 + 24 + Math.random() * (AX1 - AX0 - 48), y: AY0 + 16 + Math.random() * 70 });
  burst(BOSS.x, BOSS.y - 16, ['#ff6b8b', '#ffd54a', '#6fe0ff', '#7dff9a', '#c58cff', '#ffffff'], 70, 130);
  // the scaffolding comes down in a cloud of dust
  for (const [x, y] of [[AX0 + 40, AY0 + 18], [AX1 - 40, AY0 + 18], [AX1 - 20, AY0 + 10]]) burst(x, y, ['#d8c8a0', '#b8a078', '#f0e6d2'], 14, 50);
  sfx.victory();
  hooks.toast('The arena is open!');
}

/** The ground under the arena at each stage of building, drawn over the finished floor (made once per stage). */
const stageFloors: HTMLCanvasElement[] = [];
function stageFloor(stage: number) {
  if (stageFloors[stage]) return stageFloors[stage];
  const c = document.createElement('canvas');
  c.width = arenaFloor.width; c.height = arenaFloor.height;
  const f = c.getContext('2d')!;
  const r = rng(321 + stage);
  const px = (col: string, x: number, y: number, w: number, h: number) => { f.fillStyle = col; f.fillRect(x, y, w, h); };
  const DIRT = ['#a47446', '#b08050', '#bc8c5a', '#96683c'];
  /** Trodden earth over columns [x0, x1) from the top down to y1. */
  const dirt = (x0: number, x1: number, y1: number) => {
    for (let y = 0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) px(DIRT[Math.floor(r() * r() * 4)], x, y, 2, 2);
    for (let i = 0; i < ((x1 - x0) * y1) / 220; i++) { const sx = x0 + Math.floor(r() * (x1 - x0 - 3)), sy = Math.floor(r() * (y1 - 2)); px('#7a5230', sx, sy + 1, 3, 1); px('#d8c8a0', sx, sy, 2, 1); }
  };
  if (stage >= 1) f.drawImage(arenaFloor, 0, 0);
  if (stage === 0) {
    dirt(0, c.width, c.height);
    // the floor's outline, pegged out with string
    const [x0, y0, x1, y1] = [20, 20, c.width - 20, c.height - 18];
    for (const [ax, ay, w, h] of [[x0, y0, x1 - x0, 1], [x0, y1, x1 - x0, 1], [x0, y0, 1, y1 - y0], [x1, y0, 1, y1 - y0 + 1]]) { px('#6b4423', ax + 1, ay + 1, w, h); px('#f0e6d2', ax, ay, w, h); }
  }
  if (stage === 1) {
    // the south half is paved; along the edge the masons are a few blocks either way
    for (let x = 0; x < c.width; x += 8) dirt(x, x + 8, 64 + (r() < 0.5 ? 0 : 8));
  }
  if (stage === 2) {
    // the rune circle, partly painted
    const ax = BOSS.x - AX0, ay = BOSS.y - 4 - AY0, end = 720 * RUNE_DONE;
    for (let a = 0; a < end; a += 1) {
      const cs = Math.cos((a * Math.PI) / 360), sn = Math.sin((a * Math.PI) / 360);
      px('#6f68a0', Math.round(ax + cs * 51), Math.round(ay + sn * 51), 1, 1);
      px('#b8b0e0', Math.round(ax + cs * 50), Math.round(ay + sn * 50), 1, 1);
      if (a % 6 < 4) px('#8f88c0', Math.round(ax + cs * 44), Math.round(ay + sn * 44), 1, 1);
      if (a % 90 === 0) {
        const rx = Math.round(ax + cs * 47), ry = Math.round(ay + sn * 47);
        px('#5a4f9a', rx - 2, ry - 2, 5, 5); px('#d0c8f8', rx - 1, ry - 1, 3, 3); px('#ffffff', rx, ry, 1, 1);
      }
    }
    // chalk marks for the rest
    for (let a = end; a < 720; a += 8) px('rgba(255,255,255,.45)', Math.round(ax + Math.cos((a * Math.PI) / 360) * 50), Math.round(ay + Math.sin((a * Math.PI) / 360) * 50), 2, 1);
  }
  stageFloors[stage] = c;
  return c;
}

/** A pillar or brazier of the arena, as far as it is built: a footing, a half-raised column, or the finished thing (braziers unlit). */
function drawArenaProp(p: Prop, stage: number) {
  const x = Math.round(p.x), y = Math.round(p.y);
  if (p.arena === 'brazier' && stage === 2) { blit(g, p.img, x, y); return; }
  if (p.arena === 'pillar' && stage === 2) { blit(g, p.img, x, y); return; }
  if (p.arena === 'pillar' && stage === 1) {
    const h = Math.round(p.img.height * 0.45), w = p.img.width;
    g.drawImage(p.img, 0, p.img.height - h, w, h, x - Math.round(w / 2), y - h + 1, w, h);
    // a new course of stone going on top
    rect(INK, x - 6, y - h - 3, 12, 4); rect('#d6d0dc', x - 5, y - h - 2, 5, 2); rect('#b3adb9', x + 1, y - h - 2, 4, 2);
    return;
  }
  // a footing of dressed stone
  const fw = p.arena === 'pillar' ? 14 : 9;
  rect(INK, x - fw / 2 - 1, y - 6, fw + 2, 7); rect('#b3adb9', x - fw / 2, y - 5, fw, 5); rect('#d6d0dc', x - fw / 2, y - 5, fw, 1); rect('#8d8794', x - fw / 2, y - 1, fw, 1);
}

const peg = (x: number, y: number) => { rect(INK, x - 1, y - 7, 3, 8); rect('#c9965a', x, y - 6, 1, 6); };

/** A builder: hammering, carrying planks, painting runes, or up a ladder. `flip` 1 faces right, -1 left. */
function worker(x: number, y: number, pose: 'hammer' | 'carry' | 'paint', t: number, tunic: string, flip = 1) {
  x = Math.round(x); y = Math.round(y);
  const X = (dx: number, w = 1) => (flip > 0 ? x + dx : x - dx - w + 1);
  const kneel = pose === 'paint' ? 3 : 0, step = pose === 'carry' ? Math.floor(t * 8) % 2 : 0;
  rect(INK, x - 4, y - 16 + kneel, 9, 17 - kneel);
  if (kneel) rect('#4a3424', x - 3, y - 3, 7, 3);
  else { rect('#4a3424', x - 3, y - 4, 2, 4 - step); rect('#4a3424', x + 1, y - 4, 2, 3 + step); }
  rect(tunic, x - 3, y - 10 + kneel, 7, 6); rect('#5b3a1e', x - 3, y - 6 + kneel, 7, 1);
  rect('#f0c8a0', x - 2, y - 14 + kneel, 5, 4); rect(INK, X(1), y - 12 + kneel, 1, 1);
  rect('#d9b877', x - 3, y - 15 + kneel, 7, 2);
  if (pose === 'hammer') {
    const up = Math.floor(t * 4) % 2 === 0;
    if (up) { rect(INK, X(4, 2), y - 17, 2, 8); rect('#8a5a2e', X(4), y - 16, 1, 6); rect('#8d8794', X(3, 3), y - 18, 3, 2); }
    else {
      rect(INK, X(4, 6), y - 10, 6, 3); rect('#8a5a2e', X(4, 5), y - 9, 5, 1); rect('#8d8794', X(8, 2), y - 10, 2, 3);
      if (luck(0.06)) particles.push({ x: X(9), y: y - 2, vx: Math.random() * 16 - 8, vy: -10, colour: '#d8c8a0', life: 0.5, float: true });
    }
  } else if (pose === 'carry') {
    rect(INK, x - 9, y - 20, 19, 4); rect('#c9965a', x - 8, y - 19, 17, 2);
    rect('#f0c8a0', x - 3, y - 16, 1, 2); rect('#f0c8a0', x + 3, y - 16, 1, 2);
  } else {
    const dab = Math.floor(t * 3) % 2;
    rect(INK, X(4, 4), y - 6 + dab, 4, 3); rect('#8a5a2e', X(4, 2), y - 5 + dab, 2, 1); rect('#b8b0e0', X(6), y - 5 + dab, 1, 1);
  }
}
/** A builder walking to and fro between x0 and x1 with a load of planks. */
const carrier = (x0: number, x1: number, y: number, speed: number, tunic: string) => () => {
  const k = clock * speed;
  worker(x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(k)), y, 'carry', clock, tunic, Math.sin(k) >= 0 ? 1 : -1);
};

/** A wooden scaffold `levels` storeys high, its poles standing at (x, y). */
function scaffold(x: number, y: number, levels = 2) {
  const top = 18 * levels + 4;
  for (const px of [x - 15, x + 13]) { rect(INK, px - 1, y - top - 1, 4, top + 2); rect('#a8743c', px, y - top, 2, top); }
  for (let k = 0; k <= 25; k++) {
    rect('#8a5a2e', x - 13 + k, y - 3 - Math.round((k * 13) / 25), 1, 2);
    if (levels > 1) rect('#8a5a2e', x + 12 - k, y - 21 - Math.round((k * 13) / 25), 1, 2);
  }
  for (let l = 1; l <= levels; l++) {
    const py = y - 18 * l;
    rect(INK, x - 19, py - 1, 38, 5); rect('#c9965a', x - 18, py, 36, 3); rect('#8a5a2e', x - 18, py + 2, 36, 1);
  }
}
function ladder(x: number, y: number, h: number) {
  for (const lx of [x - 4, x + 3]) { rect(INK, lx - 1, y - h, 3, h + 1); rect('#a8743c', lx, y - h, 1, h); }
  for (let ry = y - 3; ry > y - h; ry -= 5) rect('#c9965a', x - 3, ry, 6, 1);
}
/** A stack of sawn planks. */
function planks(x: number, y: number) {
  for (let i = 0; i < 4; i++) {
    const dx = (i % 2) * 3;
    rect(INK, x - 16 + dx, y - 5 - i * 3, 30, 5);
    rect(i % 2 ? '#c9965a' : '#b5824a', x - 15 + dx, y - 4 - i * 3, 28, 2);
    rect('#e8cc90', x + 12 + dx, y - 4 - i * 3, 1, 2);
  }
}
/** Dressed stone blocks waiting to be laid, with a pick leaning on them. */
function stoneBlocks(x: number, y: number) {
  for (const [bx, by] of [[-10, 0], [0, 0], [-5, -6]]) {
    rect(INK, x + bx - 1, y + by - 7, 11, 8);
    rect('#b3adb9', x + bx, y + by - 6, 9, 6); rect('#d6d0dc', x + bx, y + by - 6, 9, 1); rect('#8d8794', x + bx, y + by - 1, 9, 1);
  }
  for (let k = 0; k < 12; k++) rect('#8a5a2e', x + 11 + Math.round(k / 3), y - 1 - k, 1, 1);
  rect(INK, x + 11, y - 14, 9, 3); rect('#c0c0c8', x + 12, y - 13, 7, 1);
}
/** A sawhorse with a board on it saying the arena is still being built. */
function sawhorse(x: number, y: number) {
  for (const lx of [x - 11, x + 10]) for (let k = 0; k < 9; k++) { rect(INK, lx - 2 + Math.round(k / 3), y - k, 1, 1); rect(INK, lx + 2 - Math.round(k / 3), y - k, 1, 1); }
  rect(INK, x - 15, y - 11, 30, 4); rect('#c9965a', x - 14, y - 10, 28, 2);
  drawPlaque(x, y - 10, 'UNDER CONSTRUCTION');
}
/** The ribbon across the south entrance, waiting to be cut. */
function ribbon() {
  for (const px of [RIBBON.x0, RIBBON.x1]) { rect(INK, px - 2, RIBBON.y - 12, 4, 13); rect('#c9965a', px - 1, RIBBON.y - 11, 2, 11); }
  for (let x = RIBBON.x0 + 2; x <= RIBBON.x1 - 2; x++) {
    const t = (x - RIBBON.x0) / (RIBBON.x1 - RIBBON.x0), y = RIBBON.y - 9 + Math.sin(t * Math.PI) * 2;
    rect('#d0342c', x, y, 1, 2);
  }
  const mx = (RIBBON.x0 + RIBBON.x1) / 2, my = RIBBON.y - 7;
  rect('#d0342c', mx - 4, my - 2, 3, 3); rect('#d0342c', mx + 2, my - 2, 3, 3); rect('#ffd54a', mx - 1, my - 1, 2, 2); rect('#d0342c', mx - 2, my + 1, 1, 3); rect('#d0342c', mx + 1, my + 1, 1, 3);
}
/** The cut ribbon: its two ends drop and fade. */
function snappedRibbon() {
  const t = clock - openedAt, a = Math.min(1, t / 0.5) * 1.35;
  g.globalAlpha = Math.max(0, Math.min(1, (1.6 - t) * 2));
  for (const [px, dir] of [[RIBBON.x0, 1], [RIBBON.x1, -1]] as const) {
    rect(INK, px - 2, RIBBON.y - 12, 4, 13); rect('#c9965a', px - 1, RIBBON.y - 11, 2, 11);
    for (let k = 2; k < 20; k++) rect('#d0342c', px + dir * Math.cos(a) * k, RIBBON.y - 9 + Math.sin(a) * k * 0.4 + (a > 1 ? (k / 20) * 2 : 0), 1, 2);
  }
  g.globalAlpha = 1;
}

/** The building site on the arena at each stage. None of it blocks the way. */
function arenaSprites(sprites: Sprite[], stage: number) {
  const add = (y: number, draw: () => void) => sprites.push({ y, draw });
  if (stage === 0) {
    // pegs and string, a first scaffold frame, stone delivered, and the board
    const pegs: [number, number][] = [[AX0 + 20, AY0 + 21], [BOSS.x, AY0 + 21], [AX1 - 20, AY0 + 21], [AX0 + 20, BOSS.y + 8], [AX1 - 20, BOSS.y + 8], [AX0 + 20, AY1 - 17], [BOSS.x, AY1 - 17], [AX1 - 20, AY1 - 17]];
    for (const [x, y] of pegs) add(y, () => peg(x, y));
    add(AY0 + 32, () => scaffold(AX1 - 40, AY0 + 32, 1));
    add(AY1 - 30, () => stoneBlocks(AX0 + 48, AY1 - 30));
    add(AY0 + 64, () => stoneBlocks(AX1 - 34, AY0 + 64));
    add(BOSS.y + 14, () => sawhorse(BOSS.x, BOSS.y + 14));
    add(BOSS.y + 9, () => worker(AX0 + 13, BOSS.y + 9, 'hammer', clock, '#3f6fb8'));
    add(AY1 - 46, carrier(AX0 + 70, AX1 - 50, AY1 - 46, 0.7, '#2f8a3a'));
  } else if (stage === 1) {
    // scaffolds up by the north pillars, the floor half laid, masons at its edge
    add(AY0 + 32, () => scaffold(AX0 + 40, AY0 + 32));
    add(AY0 + 32, () => scaffold(AX1 - 40, AY0 + 32));
    add(AY0 + 72, () => stoneBlocks(AX0 + 70, AY0 + 72));
    add(AY0 + 72, () => stoneBlocks(AX1 - 60, AY0 + 72));
    add(AY1 - 20, () => planks(AX0 + 36, AY1 - 20));
    add(BOSS.y + 40, () => sawhorse(BOSS.x, BOSS.y + 40));
    add(AY0 + 80, () => worker(BOSS.x - 12, AY0 + 80, 'hammer', clock, '#3f6fb8', -1));
    add(AY0 + 80, () => worker(BOSS.x + 30, AY0 + 80, 'hammer', clock + 0.3, '#a0522d'));
    add(AY0 + 33, () => worker(AX1 - 40, AY0 - 3, 'hammer', clock + 0.6, '#7a2a1c', -1));
    add(AY1 - 36, carrier(AX0 + 60, AX1 - 40, AY1 - 36, 0.6, '#2f8a3a'));
  } else {
    // nearly done: a painter finishing the rune circle, a last banner going up, the ribbon across the entrance
    const end = (720 * RUNE_DONE * Math.PI) / 360;
    const ex = BOSS.x + Math.cos(end) * 50, ey = BOSS.y - 4 + Math.sin(end) * 50;
    add(ey + 6, () => { worker(ex + 3, ey + 6, 'paint', clock, '#c58cff', -1); rect(INK, ex - 9, ey + 1, 6, 6); rect('#8d8794', ex - 8, ey + 2, 4, 4); rect('#b8b0e0', ex - 8, ey + 2, 4, 1); });
    add(AY0 + 29, () => { ladder(AX1 - 24, AY0 + 29, 30); worker(AX1 - 24, AY0 + 12, 'hammer', clock, '#3f6fb8', -1); });
    add(AY1 - 20, () => planks(AX0 + 40, AY1 - 20));
    add(RIBBON.y, ribbon);
  }
}

/** A little plank lettered in red, standing with the middle of its bottom edge at (x, y): lettered in screen pixels so it stays sharp. */
function drawPlaque(x: number, y: number, text: string) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  const s = scale, fs = Math.round(3 * s * TEXT[prefs.text]);
  g.font = `${fs}px "Press Start 2P", monospace`;
  const w = Math.ceil(g.measureText(text).width) + 6 * s, h = fs + 5 * s;
  const bx = Math.round(x * s + ox), by = Math.round(y * s + oy);
  const left = bx - Math.round(w / 2), top = by - h;
  signBoxes.push({ x, y, w: w / s, h: h / s });
  rect(INK, left, top, w, h);
  rect('#f8e2ab', left + s, top + s, w - 2 * s, h - 2 * s);
  rect('#c0392b', left + s, top + s, w - 2 * s, s);
  rect('#c0392b', left + s, top + h - 2 * s, w - 2 * s, s);
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.fillStyle = '#a3241a';
  g.fillText(text, bx, top + 3 * s);
  g.setTransform(scale, 0, 0, scale, ox, oy);
}

/** The bar's wooden shutters and the CLOSED boards: drawn while the gather lasts. */
function closedSprites(sprites: Sprite[]) {
  // the Proving Grounds: boards on the fence
  const rx = ((RING.x0 + RING.x1 + 1) / 2) * T;
  sprites.push({ y: RING.y0 * T + 15, draw: () => drawPlaque(rx, RING.y0 * T + 14, 'CLOSED') });
  sprites.push({ y: RING.y1 * T + 15, draw: () => drawPlaque(rx, RING.y1 * T + 14, 'CLOSED') });
  // the bar: wooden shutters barred across the shelves, and a board on the counter
  const mid = ((TAVERN.x0 + TAVERN.x1 + 1) / 2) * T, top = TAVERN.y0 * T - 38, bottom = TAVERN.y0 * T - 1, midY = Math.round((top + bottom) / 2);
  sprites.push({ y: TAVERN.y0 * T - 0.5, draw: () => {
    rect(INK, mid - 65, top - 1, 130, bottom - top + 1);
    for (let x = mid - 64, k = 0; x < mid + 64; x += 8, k++) { rect(k % 2 ? '#7a4f28' : '#8a5a2e', x, top, 8, bottom - top); rect('#5b3a1e', x, top, 1, bottom - top); rect('#a8743c', x + 1, top, 1, bottom - top); }
    rect(INK, mid, top, 1, bottom - top);
    for (const by of [top + 5, bottom - 7]) {
      rect('#3b3442', mid - 64, by, 128, 2);
      for (let x = mid - 60; x < mid + 64; x += 8) rect('#b3adb9', x, by, 1, 1);
    }
    rect(INK, mid - 61, midY - 3, 122, 7); rect('#a8743c', mid - 60, midY - 2, 120, 5); rect('#c9965a', mid - 60, midY - 2, 120, 1); rect('#6b4423', mid - 60, midY + 2, 120, 1);
    for (const hx of [mid - 52, mid + 48]) { rect('#3b3442', hx, midY - 4, 4, 9); rect('#8d8794', hx + 1, midY - 3, 1, 1); }
  } });
  sprites.push({ y: (TAVERN.y0 + 1) * T + 15, draw: () => drawPlaque(mid, (TAVERN.y0 + 1) * T + 6, 'CLOSED') });
}

/** The forest goes on past the top edge of the world, for as far as the camera does. */
function drawBeyond(top: number) {
  const rows = 2 * T;
  for (let y = -rows; y > top - rows; y -= rows) {
    g.drawImage(map, 0, 0, map.width, rows, 0, y, map.width, rows);
  }
  for (let up = Math.ceil(-top / rows) * rows; up > 0; up -= rows) for (const p of props) if (p.y < rows) blit(g, p.img, p.x, p.y - up);
}

/** How far each hero's name is shifted to stay clear of the others, where it is heading, and how plainly it shows. */
const nudges = new Map<number, { x: number; y: number; to: Shift; a: number }>();
/** How far the camera is past the top edge of the world, and how far it is lifted for the topic card, or moved sideways. */
let past = 0, lift = 0, pan = 0;
const ease = (from: number, to: number) => (Math.abs(to - from) < 0.2 ? to : from + (to - from) * part(0.15));

/** A name with its level, ready to be drawn faded: letters and outline fade as one. */
const tags = lettered<HTMLCanvasElement>(document.fonts);
/** How big words in the world are, in screen pixels to one of the world's: they grow with the text, and the world does not. */
const wordScale = () => scale * TEXT[prefs.text];
function nameTag(name: string, level: number, colour: string) {
  const scale = wordScale(), font = `${scale * 4}px "Press Start 2P", monospace`;
  return tags(`${scale}|${level}|${colour}|${name}`, font, name, () => drawNameTag(font, name, level, colour, scale));
}
/** The little bob, `rate` times a second, of whatever only stands there. */
const nod = (rate: number, seed = 0) => (prefs.calm ? 0 : Math.floor(clock * rate + seed) % 2);
function render() {
  const room = G.room;
  const vw = canvas.width / scale, vh = canvas.height / scale;
  const mapW = MW * T, mapH = MH * T;
  // The finale takes the camera to the dragon and back, and leaves your hero where they are.
  const k = looking * looking * (3 - 2 * looking), arena = k ? dragonView(vh) : 0;
  const eyeX = me.x + (BOSS.x - me.x) * k, eyeY = me.y - 8 + (arena - me.y + 8) * k;
  camX = vw >= mapW ? (mapW - vw) / 2 : Math.max(0, Math.min(mapW - vw, eyeX - vw / 2));
  camY = vh >= mapH ? (mapH - vh) / 2 : Math.max(0, Math.min(mapH - vh, eyeY - vh / 2));
  const facing = room?.cards.find((c) => c.id === room.topicId);
  topicMembers = facing ? room!.cards.filter((c) => c.parentId === facing.id).length : 0;
  const near = !!facing && !!topicEl && Math.hypot(me.x - BOSS.x, me.y - BOSS.y) < 130;
  // On a phone on its side the topic card takes the left: keep your hero, and most of all what stands in the arena, clear of it.
  const beside = facing && topicEl && layout().beside && cardFrom ? { from: cardFrom / scale, half: bossHalf() } : null;
  let aside = 0;
  if (beside && vw < mapW) {
    aside = me.x - (beside.from + vw) / 2;
    if (near) aside = Math.max(BOSS.x + beside.half - vw, Math.min(BOSS.x - beside.half - beside.from, aside));
    aside = Math.max(0, Math.min(mapW - vw, aside)) - camX;
  }
  pan = ease(pan, aside);
  camX += pan;
  // Near the top of the world, go past its edge rather than leave your hero behind the boxes along the top.
  const boxes = allBoxes(), heroX = (me.x - camX) * scale;
  const overHero = (b: { left: number; right: number }) => b.left < heroX + 30 * scale && b.right > heroX - 30 * scale;
  if (vh < mapH) {
    const roof = Math.max(0, ...upperBoxes().filter(overHero).map((b) => b.bottom)) / scale;
    past = ease(past, k ? 0 : Math.min(0, Math.max(me.y - 8 - vh / 2, me.y - 54 - roof)));
    if (camY === 0) camY = past;
  }
  // In the arena, lift the view so the topic card has room above whatever stands there.
  let raise = 0;
  if (facing && near && vh < mapH) {
    // beside the card it only has to be clear of the boxes at the right
    const over = beside ? Math.max(0, ...upperBoxes().filter((b) => b.right > cardFrom).map((b) => b.bottom)) + 8 : cardHeight + cardAbove + 24;
    const want = BOSS.y - topicHeight(facing.kind) - over / scale;
    // not so far that your hero, or the name under their feet, ends up behind the boxes along the bottom
    const floor = Math.min(innerHeight, ...lowerBoxes().filter(overHero).map((b) => b.top)) / scale;
    // (while you fight on a phone on its side, seeing what you face matters more than your boots)
    raise = Math.min(0, Math.max(want, me.y + (beside && nearBoss() ? -8 : 16) - floor) - camY);
  }
  lift = ease(lift, raise);
  camY += lift;
  // Whatever sets it off, the screen does not shake in calm mode.
  const shaking = shake > 0 && !prefs.calm, sx = shaking ? (Math.random() - 0.5) * 4 : 0, sy = shaking ? (Math.random() - 0.5) * 4 : 0;
  ox = Math.round((-camX + sx) * scale);
  oy = Math.round((-camY + sy) * scale);

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#2f6f3a';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(scale, 0, 0, scale, ox, oy);
  g.imageSmoothingEnabled = false;
  if (camY < 0) drawBeyond(camY);
  g.drawImage(map, 0, 0);
  // the arena's floor, as far as its building has got
  const stage = arenaStage();
  if (stage < 3) g.drawImage(stageFloor(stage), ARENA.x0 * T, ARENA.y0 * T);

  // water glints, the campfire and the lair's torches
  g.fillStyle = 'rgba(255,255,255,.55)';
  for (const [tx, ty] of WATER) {
    const phase = Math.floor(clock * 2 + tx * 3 + ty * 5) % 5;
    if (phase < 4) g.fillRect(tx * T + 2 + phase * 3, ty * T + 5 + ((tx + ty) % 3) * 3, 3, 1);
  }
  if (luck(0.05)) particles.push({ x: CHIMNEY.x + Math.random() * 6, y: CHIMNEY.y, vx: 3 + Math.random() * 4, vy: -12, colour: Math.random() < 0.5 ? '#f0ece4' : '#d6d0c8', life: 1.6, float: true });

  drawWalk();

  const closed = shut();
  const sprites: Sprite[] = [];
  signBoxes = [];
  const labels: { x: number; y: number; text: string; colour: string; level?: number; cultist?: boolean; id?: number }[] = [];
  const bars: { x: number; y: number; hp: number; mine: boolean }[] = [];
  let tip: { x: number; y: number; text: string } | null = null;
  let tipDist = 20;
  // A card's text shows when the mouse hovers over it, or failing that when the hero stands beside it.
  const mwx = mouse ? (mouse.x - ox) / scale : -999, mwy = mouse ? (mouse.y - oy) / scale : -999;
  const considerTip = (card: CardView, x: number, y: number, reach = 13, title?: string) => {
    const text = title ?? card.text ?? '';
    if (Math.hypot(mwx - x, mwy - (y - reach * 0.6)) < reach) { tipDist = -1; tip = { x, y: y - 22, text }; return; }
    const d = Math.hypot(me.x - x, me.y - y);
    if (card.text && reach > 8 && d < tipDist) { tipDist = d; tip = { x, y: y - 22, text }; }
  };

  const sword = room?.sword;
  if (sword) {
    const [x, y] = tileFoot(sword.i);
    const since = clock - pullAt, off = !sword.out && since < 0.5 && !prefs.calm ? Math.round(Math.sin(since * 40)) : 0;
    sprites.push({ y, draw: () => blit(g, swordSprite(sword.out), x + off, y) });
    if (!sword.out && !prefs.calm && luck(0.012)) particles.push({ x: x + Math.random() * 8 - 4, y: y - 20, vx: 0, vy: -10, colour: '#ffffff', life: 0.5, float: true });
  }
  for (const p of props) {
    if (p.x < camX - 24 || p.x > camX + vw + 24 || p.y < camY - 4 || p.y > camY + vh + 52) continue;
    if (sword && p.tile === sword.i) continue;
    const grown = p.tile === undefined ? undefined : growing.get(p.tile);
    if (grown !== undefined && !felled.has(p.tile!)) {
      const k = Math.min(1, Math.max(0, clock - grown) / GROW_TIME);
      if (k === 1) growing.delete(p.tile!);
      const w = Math.round(p.img.width * k), h = Math.round(p.img.height * k);
      if (w) sprites.push({ y: p.y, draw: () => g.drawImage(p.img, Math.round(p.x - w / 2), Math.round(p.y) - h + 1, w, h) });
      continue;
    }
    if (p.tile !== undefined && (struck.has(p.tile) || felled.has(p.tile))) { sprites.push({ y: p.y, draw: () => drawStruck(p) }); continue; }
    if (p.arena && stage < 3) { sprites.push({ y: p.y, draw: () => drawArenaProp(p, stage) }); continue; }
    if (!p.sway) { sprites.push({ y: p.y, draw: () => blit(g, p.img, p.x, p.y) }); continue; }
    if (p.sway === 'crop' && p.i !== undefined && picked.has(p.i)) continue;
    // the barkeep is away while the bar is shut
    if (p.sway === 'barkeep' && closed) continue;
    if (p.sway === 'lamp') {
      const lit = !!room?.lamps[p.i ?? 0];
      sprites.push({ y: p.y, draw: () => {
        if (lit) { disc(g, p.x, p.y - 27, 11 + Math.sin(clock * 3 + p.x) * 0.6, 11, 'rgba(255,230,140,.22)'); disc(g, p.x, p.y - 27, 6, 6, 'rgba(255,240,180,.3)'); }
        // after dark every lamp burns, whether or not someone has lit it
        blit(g, lampSprite(lit || night() > 0.5), p.x, p.y);
      } });
      continue;
    }
    // things that were brushed, struck or rung wobble for a moment
    const since = clock - (p.sway === 'gong' ? gongAt : p.sway === 'dummy' ? dummyAt : p.sway === 'barkeep' ? barkeepAt : swayAt.get(p) ?? -9);
    const amp = p.sway === 'gong' ? 1.6 : p.sway === 'dummy' ? 2 : p.sway === 'barkeep' ? 1 : 1.4;
    const off = since < 1 && !prefs.calm ? Math.round(Math.sin(since * 28) * amp * (1 - since)) : 0;
    // the scarecrow keeps an eye on you, but only when nobody else could see it
    const look = p.sway === 'dummy' ? gaze(me, remotes.values()) : null;
    const img = look === null ? p.img : scarecrowSprite(look, clock % 3.4 < 0.16);
    sprites.push({ y: p.y, draw: () => blit(g, img, p.x + off, p.y) });
  }
  if (room?.bunting) sprites.push({ y: TAVERN.y0 * T - 0.5, draw: () => { bunting(KEEP.x - 62, TAVERN.y0 * T - 36, KEEP.x, TAVERN.y0 * T - 36, 5); bunting(KEEP.x, TAVERN.y0 * T - 36, KEEP.x + 62, TAVERN.y0 * T - 36, 5); } });
  // the barkeep lifts one of their own
  if (clock - roundAt < 6) sprites.push({ y: KEEP.y + 0.1, draw: () => drawMug(KEEP.x + 9, KEEP.y - 14 - (prefs.calm ? 0 : Math.round(Math.abs(Math.sin((clock - roundAt) * 4)) * 4)), BEER_SIPS) });
  // the arena's own sign makes way for the dragon and its health
  for (const sign of SIGNS) if (!room?.finale || sign.title !== ARENA_SIGN) sprites.push({ y: sign.y, draw: () => drawSign(stage < 3 && sign.title === ARENA_SIGN ? { ...sign, sub: 'Under construction' } : sign) });
  if (closed) closedSprites(sprites);
  if (stage < 3) arenaSprites(sprites, stage);
  if (clock - openedAt < 1.6) sprites.push({ y: RIBBON.y, draw: snappedRibbon });
  // the arena's braziers (the last two flames) are lit when it opens
  for (const [k, f] of FLAMES.entries()) if (k < 3 || stage === 3) sprites.push({ y: f.sort, draw: () => flame(f.x, f.y, f.big, k === 0 ? Math.max(0, Math.min(1, fireUntil - clock)) : 0) });
  // the duck, on the pond or off it
  sprites.push({ y: duck.y, draw: () => drawDuck(duck.x, duck.y, duck.dir, duck.mode !== 'pond' && !blockedByWater(duck.x, duck.y)) });
  for (const st of stones) {
    const p = Math.min(1, st.t / STONE_TIME);
    const hop = [0, 0.45, 0.68, 0.86, 1];
    const k = hop.findIndex((h) => h > p) || 4;
    const local = (p - hop[k - 1]) / (hop[k] - hop[k - 1]);
    const height = (k === 1 ? 10 * (1 - local) + 6 : 0) + Math.sin(local * Math.PI) * (k === 1 ? 4 : 5 - k);
    const x = st.x0 + (st.x1 - st.x0) * p, y = st.y0 + 10 + (st.y1 - st.y0 - 10) * p;
    sprites.push({ y: y + 2, draw: () => { rect('#2e1a12', x - 1, y - height - 1, 3, 3); rect('#8d8794', x - 1, y - height - 1, 2, 2); } });
  }

  let topic: CardView | undefined;
  if (room) {
    const count: Record<CardKind, number> = { treasure: 0, monster: 0, quest: 0 };
    topic = room.cards.find((c) => c.id === room.topicId);
    const pins: [number, number, boolean, number, boolean][] = [];
    // A group stands in one slot, its lead in front with the rest of its cards stacked behind.
    for (const grp of groupsOf(room.cards)) {
      const card = grp.lead;
      const i = count[card.kind]++;
      const extra = Math.min(2, grp.members.length);
      const tip = grp.members.length ? `${grp.title} (+${grp.members.length} more)` : undefined;
      if (card.kind === 'quest') {
        if (card !== topic) { const [bx, by] = boardPin(i); pins.push([bx, by, !!card.accepted, extra, unrevealed(room, card)]); considerTip(card, bx + 3, by + 8, 5, tip); }
        continue;
      }
      if (card === topic) continue;
      const [x, y] = slotPos(card.kind, i);
      const veil = unrevealed(room, card);
      grp.members.slice(0, 2).forEach((m, k) => {
        const mx = x + (k ? 5 : -5), my = y - 3;
        if (card.kind === 'treasure') sprites.push({ y: my, draw: veiled(veil, 'chest|0.75', mx, my, (x, y) => drawChest(g, x, y, true, 0.75)) });
        else if (card.slain) sprites.push({ y: my, draw: veiled(veil, 'grave|0.75', mx, my, (x, y) => drawGrave(g, x, y, 0.75)) });
        else sprites.push({ y: my, draw: veiled(veil, `monster|1|${m.id}`, mx, my - nod(3, i + k + 1), (x, y) => drawMonster(g, m.id, x, y, 1)) });
      });
      if (card.kind === 'treasure') {
        sprites.push({ y, draw: veiled(veil, 'chest', x, y, (x, y) => drawChest(g, x, y, true), x + 7, y - 14) });
      } else if (card.slain) {
        sprites.push({ y, draw: veiled(veil, 'grave', x, y, (x, y) => (card.id === championIn(room) ? drawChampionGrave(g, x, y, 1) : drawGrave(g, x, y))) });
      } else {
        const bob = nod(3, i);
        sprites.push({ y, draw: veiled(veil, `monster|${card.id}`, x, y - bob, (x, y) => {
          drawMonster(g, card.id, x, y, 1.5);
          if (card.id === championIn(room)) drawCrown(g, card.id, x, y, 1.5);
        }, x + 9, y - 22) });
      }
      considerTip(card, x, y, 13, tip);
    }
    // notes pinned to the quest board
    sprites.push({
      y: BOARD_PIN_Y,
      draw: () => {
        for (const [px, py, accepted, extra, veil] of pins) veiled(veil, `note|${accepted}|${extra}`, px, py, (px, py) => {
          // a company of quests is a little stack of notes
          for (let k = extra; k > 0; k--) { rect(INK, px - 1 + k, py - 1 - k, 7, 8); rect('#efe2bd', px + k, py - k, 5, 6); }
          rect(INK, px - 1, py - 1, 7, 8); rect('#fff6dc', px, py, 5, 6); rect('#b9a37a', px + 1, py + 2, 3, 1); rect('#b9a37a', px + 1, py + 4, 2, 1);
          rect(accepted ? '#2f8a3a' : '#c0392b', px + 2, py - 1, 1, 2);
        })();
      },
    });

    if (topic) {
      const card = topic;
      const bob = nod(2.5);
      sprites.push({
        y: BOSS.y,
        draw: () => {
          if (card.kind === 'monster') {
            const crowned = card.id === championIn(room);
            if (card.slain) (crowned ? drawChampionGrave : drawGrave)(g, BOSS.x, BOSS.y, 3);
            else {
              const x = BOSS.x + (jolt > 0 && !prefs.calm ? Math.round((Math.random() - 0.5) * 4) : 0), y = BOSS.y - bob * 2, size = bossSize(topicMembers);
              drawMonster(g, card.id, x, y, size, flash > 0 && !prefs.calm ? 'flash' : 'normal');
              if (hatOn(room)) drawHardHat(g, card.id, x, y, size);
              // on top of the hard hat, if it wears both
              if (crowned) drawCrown(g, card.id, x, y, size, hatOn(room) ? 2.6 : 0);
            }
          } else if (card.kind === 'treasure') {
            drawChest(g, BOSS.x, BOSS.y, true, 3);
            if (luck(0.15)) particles.push({ x: BOSS.x + (Math.random() * 30 - 15), y: BOSS.y - 26, vx: 0, vy: -40, colour: '#fff2a0', life: 0.6, float: true });
          } else {
            drawScroll(g, BOSS.x, BOSS.y - bob, 3);
          }
        },
      });
    }

    if (room.finale) finaleSprites(sprites, room, room.finale);

    for (const p of room.players) {
      const pos = heroPos(p.id);
      if (!pos) continue;
      const { y, dir, moving, swing } = pos;
      const { line, dx, dy, arms } = groove(p.id, pos.x, y, moving);
      const x = pos.x + dx;
      const hop = dy + (swing > 0 && topic?.kind === 'treasure' ? Math.round(Math.sin((swing / 0.3) * Math.PI) * 5) : 0);
      const seed = hash(p.name);
      const beer = p.beer, middle = x;
      sprites.push({ y, draw: () => {
        const x = middle + sway(p.id);
        const [mx, my] = mugAt({ x, y: y - hop, dir });
        if (beer && dir === 3) drawMug(mx, my, beer);
        if (p.chicken) drawChicken(g, x, y - hop, dir, moving, clock + p.id, swing > 0 || arms, p.crown);
        else drawHero(g, x, y - hop, p.cls, dir, moving, clock + p.id, swing > 0 || arms, seed, p.cultist, p.crown, p.greyHat);
        if (line >= 0 && !p.crown && !p.greyHat && !p.chicken) drawPartyHat(g, x, y - hop, dir, line);
        if (beer && dir !== 3) drawMug(mx, my - (swing > 0 ? 4 : 0), beer);
      } });
      if (room.duel && (room.duel.a === p.id || room.duel.b === p.id)) {
        const hp = room.duel.hp[room.duel.a === p.id ? 0 : 1];
        bars.push({ x, y: y - 30 - 10 * TEXT[prefs.text], hp, mine: p.id === room.you.id });
      }
      labels.push({ x, y: y - 31, text: p.name, level: p.level, colour: p.id === room.you.id ? '#ffec70' : p.name === room.gm ? '#9ad8ff' : '#ffffff', cultist: p.cultist, id: p.id });
      const em = emotes.get(p.id);
      if (em) labels.push({ x, y: y - 31 - 10 * TEXT[prefs.text], text: EMOTES[em.e] ?? '❓', colour: '#ffffff' });
    }
  }

  sprites.sort((a, b) => a.y - b.y);
  for (const s of sprites) s.draw();
  // butterflies drift over the meadow, by day
  if (night() < 0.5) BUTTERFLIES.forEach((b, i) => {
    const bx = b.x + Math.sin(clock * 0.5 + i * 2) * 26 + Math.sin(clock * 1.7 + i) * 6, by = b.y + Math.cos(clock * 0.4 + i * 3) * 16 + Math.sin(clock * 2.3 + i) * 4;
    const w = Math.floor(clock * 10 + i) % 2 ? 2 : 1;
    rect(b.colour, bx - w, by, w, 2); rect(b.colour, bx + 1, by, w, 2); rect(INK, bx, by, 1, 2);
  });
  for (const r of rings) {
    // in calm mode only the small ones, on water
    if (r.t < 0 || (prefs.calm && r.max > 20)) continue;
    const rad = 2 + (r.t / 0.9) * r.max;
    g.globalAlpha = Math.max(0, 1 - r.t / 0.9);
    g.strokeStyle = r.colour;
    g.lineWidth = 1;
    g.beginPath(); g.ellipse(r.x, r.y, rad, rad * r.flat, 0, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1;
  }
  // fireflies shine through the dark, and stars are mirrored in the water
  const sparks: { x: number; y: number; a: number; star?: boolean }[] = [];
  for (const [x, y, seed] of STARS) sparks.push({ x, y, a: Math.max(0, Math.sin(clock * (0.8 + (seed % 5) * 0.3) + seed)) * 0.8, star: true });
  for (const f of flies) {
    const x = f.hx + f.ox + Math.sin(clock * 0.9 + f.seed) * 10 + Math.sin(clock * 2.1 + f.seed * 3) * 3;
    const y = f.hy + f.oy + Math.cos(clock * 0.7 + f.seed * 2) * 6 + Math.sin(clock * 1.7 + f.seed) * 2;
    const on = Math.sin(clock * 3 + f.seed * 1.7) > -0.3;
    if (!on) continue;
    sparks.push({ x, y, a: 1 });
    g.fillStyle = 'rgba(220,255,140,.28)'; g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
    g.fillStyle = '#eaff8a'; g.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  // string lights over the tavern yard
  const lx0 = TAVERN.x0 * T + 8, lx1 = TAVERN.x1 * T + 8, front = TAVERN.y1 * T - 8, back = TAVERN.y0 * T - 34;
  for (const [ax, ay, bx, by, sag] of [[lx0, front, lx1, front, 8], [lx0 - 10, back, lx0, front, 4], [lx1 + 10, back, lx1, front, 4]] as const) {
    let px = ax, py = ay;
    for (let k = 1; k <= 24; k++) {
      const t = k / 24, x = ax + (bx - ax) * t, y = ay + (by - ay) * t + Math.sin(t * Math.PI) * sag;
      g.strokeStyle = '#3b3442'; g.lineWidth = 1; g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
      if (k % 3 === 0) {
        const c = ['#ffe58a', '#ff9ec0', '#9ad8ff', '#b8f08a'][(k / 3) % 4];
        // the lights are off while the bar is shut
        g.globalAlpha = closed ? 0.3 : 0.7 + 0.3 * Math.sin(clock * 2 + k);
        rect(c, x - 1, y, 2, 2);
        g.globalAlpha = 1;
      }
      px = x; py = y;
    }
  }
  if (room?.bunting) bunting(lx0, front + 3, lx1, front + 3, 8);
  // the time of day shades the world; attacks, sparks, hit points and text stay bright
  drawLighting(g, { scale, ox, oy, w: canvas.width, h: canvas.height }, lightsFor(room, closed), sparks, signBoxes.map((b) => ({ x: b.x - b.w / 2, y: b.y - b.h, w: b.w, h: b.h })));
  drawRefusal();
  for (const a of attacks) {
    if (!a.big) { drawAttack(a); continue; }
    // twice the size, about wherever it is just then
    const p = Math.min(1, a.t / a.dur), x = a.cls === 'cleric' ? a.tx : a.x0 + (a.tx - a.x0) * p, y = a.cls === 'cleric' ? a.ty : a.y0 + (a.ty - a.y0) * p;
    g.save(); g.translate(x, y); g.scale(2, 2); g.translate(-x, -y); drawAttack(a); g.restore();
  }
  for (const m of marks) drawMark(m);
  notes.forEach(drawNote);
  drawGhost();
  drawSpirit();
  for (const s of smoke) { g.globalAlpha = Math.min(0.75, s.life); disc(g, s.x, s.y, s.r, s.r * 0.85, s.colour); }
  g.globalAlpha = 1;
  for (const p of particles) { g.fillStyle = p.colour; g.fillRect(Math.round(p.x), Math.round(p.y), 2, 2); }
  // duellists' hit points
  for (const b of bars) {
    const w = 24, fill = Math.round((b.hp / DUEL_HP) * (w - 2));
    rect(INK, b.x - w / 2, b.y, w, 4);
    rect('#5a1f1f', b.x - w / 2 + 1, b.y + 1, w - 2, 2);
    rect(b.hp > DUEL_HP * 0.5 ? '#5fd35f' : b.hp > DUEL_HP * 0.25 ? '#ffd54a' : '#ff5a4a', b.x - w / 2 + 1, b.y + 1, fill, 2);
    if (b.mine) rect('#ffec70', b.x - w / 2, b.y - 1, w, 1);
  }

  // text is drawn in screen space so it stays crisp
  g.setTransform(1, 0, 0, 1, 0, 0);
  const big = TEXT[prefs.text], fontPx = wordScale() * 4;
  g.font = `${fontPx}px "Press Start 2P", monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  const text = (str: string, wx: number, wy: number, colour: string) => {
    const x = Math.round(wx * scale + ox), y = Math.round(wy * scale + oy);
    g.fillStyle = INK;
    for (const [ax, ay] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, -2], [-2, 2], [2, 2]]) g.fillText(str, x + ax, y + ay);
    g.fillStyle = colour;
    g.fillText(str, x, y);
  };
  // In a crowd, names make room for each other.
  const names = labels.filter((l) => l.id !== undefined);
  const rank = (l: typeof names[number]) => (l.id === room?.you.id ? 0 : l.text === room?.gm ? 1 : 2);
  names.sort((a, b) => firstToChoose({ rank: rank(a), y: a.y, id: a.id! }, { rank: rank(b), y: b.y, id: b.id! }));
  const spaces: LabelBox[] = names.map((l) => ({ x: l.x, y: l.y, w: (levelBadgeWidth(l.level!) + 4) * big + g.measureText(l.text).width / scale, h: 10 * big }));
  const bodies: LabelBox[] = names.map((l) => ({ x: l.x, y: l.y + 31, w: 14, h: 27 }));
  const last = names.map((l) => nudges.get(l.id!)?.to);
  const moved = (i: number, [dx, dy]: Shift) => ({ ...spaces[i], x: spaces[i].x + dx, y: spaces[i].y + dy });
  const onScreen = boxes.map((b): LabelBox => ({ x: ((b.left + b.right) / 2 - ox) / scale, y: (b.bottom - oy) / scale, w: (b.right - b.left) / scale, h: (b.bottom - b.top) / scale }));
  const topicTop = room?.finale ? DRAGON_SIZE * 16 : topic && !topic.slain ? topicHeight(topic.kind) : 0;
  const foe: LabelBox[] = topicTop ? [{ x: BOSS.x, y: BOSS.y + 4, w: topicTop + 8, h: topicTop + 8 }] : [];
  // Yours finds a clear place first. The others keep off it, and off your hero.
  const mine = names[0]?.id === room?.you.id ? 1 : 0;
  const shifts = spread(spaces.slice(0, mine), last, [...foe, ...signBoxes, ...onScreen]);
  shifts.push(...spread(spaces.slice(mine), last.slice(mine), [...foe, ...signBoxes, ...bodies.slice(0, mine), ...shifts.map((s, i) => moved(i, s))]));
  const covers = (box: LabelBox, others: LabelBox[]) => others.reduce((sum, o) => sum + overlap(box, o), 0);
  const plain = names.map((l, i) => {
    const at = moved(i, shifts[i]);
    if (i < mine) return 1;
    if (covers(at, foe) || covers(at, onScreen)) return 0;
    if (Math.abs(mwx - l.x) < 9 && mwy > l.y && mwy < l.y + 33) return 1;
    // no room left for it beside those that chose before
    if (covers(at, shifts.slice(0, i).map((s, k) => moved(k, s))) > 4) return 0;
    return covers(at, bodies.filter((_, k) => k !== i)) > 12 || covers(at, signBoxes) ? 0.4 : 1;
  });
  names.forEach((l, i) => {
    const n = nudges.get(l.id!) ?? { x: 0, y: 0, to: shifts[i], a: plain[i] };
    n.to = shifts[i];
    n.x += (n.to[0] - n.x) * part(0.2); n.y += (n.to[1] - n.y) * part(0.2);
    n.a = Math.abs(plain[i] - n.a) < 0.02 ? plain[i] : n.a + (plain[i] - n.a) * part(0.15);
    nudges.set(l.id!, n);
    l.x += n.x; l.y += n.y;
  });
  if (nudges.size > names.length) for (const id of nudges.keys()) if (!names.some((l) => l.id === id)) nudges.delete(id);
  const float = (f: Floater) => { g.globalAlpha = Math.min(1, f.life * 2); text(f.text, f.x, f.y, f.colour); g.globalAlpha = 1; };
  for (const f of floaters) if (f.behind) float(f);
  // the plainest last, and yours on top of them all
  const plainness = (l: typeof labels[number]) => (l.id === undefined ? 1 : l.id === room?.you.id ? 2 : nudges.get(l.id)!.a);
  for (const l of labels.sort((a, b) => plainness(a) - plainness(b))) {
    if (l.level === undefined) { text(l.text, l.x, l.y, l.colour); continue; }
    const a = Math.min(1, plainness(l));
    if (a < 0.03) continue;
    // the level badge sits in front of the name; the pair is centred over the hero
    const draw = (colour: string, dx: number, alpha: number) => {
      const tag = nameTag(l.text, l.level!, colour);
      g.globalAlpha = alpha * a;
      g.drawImage(tag, Math.round((l.x + dx) * scale + ox - tag.width / 2), Math.round(l.y * scale + oy) + Math.round(3 * wordScale()) - tag.height);
    };
    // a cultist's name wavers: now and then it dims and slips aside, leaving a purple echo
    const slip = l.cultist && !prefs.calm && Math.sin(clock * 2.3 + l.x * 0.01) + Math.sin(clock * 17) > 1.35;
    if (slip) draw('#a45ee0', 0.7, 0.6);
    draw(l.colour, slip ? -0.4 : 0, slip ? 0.8 : 1);
    g.globalAlpha = 1;
  }
  if (spirit) {
    const t = clock - spirit.at;
    const line = t < 0.9 ? '' : t < 3.4 ? 'WHO FELLED MY LAST TREE?!' : t < SPIRIT_TIME / 1000 ? 'GROW BACK, ALL OF YOU!' : '';
    const half = g.measureText(line).width / 2 / scale + 4;
    if (line) text(line, Math.max(camX + half, Math.min(camX + vw - half, spirit.x)), spirit.y - 66, '#a6ec8a');
  }
  for (const f of floaters) if (!f.behind) float(f);
  if (room?.finale?.step === 'quests') drawQuests(room, room.finale);

  if (tip) drawTip(tip);
  placeTopicCard(topic);
}

/** Stars reflected in the water: a few water tiles, picked once. */
const STARS = WATER.filter(([tx, ty]) => hash(`${tx},${ty}`) % 4 === 0).map(([tx, ty]) => [tx * T + 3 + (hash(`s${tx}`) % 10), ty * T + 3 + (hash(`s${ty}`) % 10), hash(`${ty}:${tx}`) % 97] as const);

/** What glows after dark: fires, lamps, the tavern's string lights, glowing mushrooms, the heroes and what stands in the arena and the camps. */
function lightsFor(room: typeof G.room, closed: boolean): Light[] {
  if (night() < 0.01) return [];
  const out: Light[] = [];
  const flicker = (k: number) => prefs.calm ? 1 : 1 + Math.sin(clock * 9 + k * 2.3) * 0.03 + Math.sin(clock * 23 + k) * 0.02;
  FLAMES.forEach((f, k) => out.push({ x: f.x, y: f.y - 2, r: (f.big ? 78 : 40) * flicker(k), a: 1, kind: 'warm' }));
  for (const p of props) if (p.sway === 'lamp') {
    const lit = !!room?.lamps[p.i ?? 0];
    out.push({ x: p.x, y: p.y - 27, r: lit ? 56 : 42, a: lit ? 1 : 0.75, kind: 'warm' });
  }
  // a faint gleam, so that the marker can be found at night
  const to = heading();
  if (to) out.push({ ...to, r: 22, a: 0.9, kind: 'cool' });
  if (!closed) {
    const lx0 = TAVERN.x0 * T + 8, lx1 = TAVERN.x1 * T + 8, front = TAVERN.y1 * T - 2;
    for (const k of [0.15, 0.5, 0.85]) out.push({ x: lx0 + (lx1 - lx0) * k, y: front, r: 46, a: 0.8, kind: 'warm' });
    out.push({ x: (lx0 + lx1) / 2, y: TAVERN.y0 * T - 10, r: 54, a: 0.7, kind: 'warm' });
  }
  for (const gl of GLOWS) out.push({ x: gl.x, y: gl.y, r: 26, a: 0.7, kind: 'green' });
  if (room) {
    for (const p of room.players) { const pos = heroPos(p.id); if (pos) out.push({ x: pos.x, y: pos.y - 10, r: 30, a: 0.5, kind: 'cool' }); }
    const count: Record<CardKind, number> = { treasure: 0, monster: 0, quest: 0 };
    for (const grp of groupsOf(room.cards)) {
      const i = count[grp.lead.kind]++;
      if (grp.lead.kind === 'quest' || grp.lead.id === room.topicId) continue;
      const [x, y] = slotPos(grp.lead.kind, i);
      out.push({ x, y: y - 8, r: 24, a: 0.55, kind: 'cool' });
    }
    if (room.finale) out.push({ ...DRAGON, r: 84, a: 0.6, kind: 'warm' });
    else if (room.topicId != null) out.push({ x: BOSS.x, y: BOSS.y - 20, r: 60, a: 0.6, kind: 'warm' });
  }
  return out;
}

/** A tree or rock that has been struck: it shakes, a felled tree topples, and what is left is a stump with logs or rubble. */
function drawStruck(p: Prop) {
  const i = p.tile!;
  const tree = choppable(i) === 'tree';
  const since = clock - (struck.get(i) ?? -9);
  const off = since < 0.4 && !prefs.calm ? Math.round(Math.sin(since * 40) * 1.5 * (1 - since / 0.4)) : 0;
  if (!felled.has(i)) { blit(g, p.img, p.x + off, p.y); return; }
  const fall = clock - (falling.get(i) ?? -9);
  if (tree) {
    // stump and logs
    const x = Math.round(p.x), y = Math.round(p.y);
    rect(INK, x - 5, y - 6, 10, 7); rect('#8a5a2e', x - 4, y - 5, 8, 5); rect('#d9b877', x - 4, y - 6, 8, 2); rect('#b98a4a', x - 2, y - 6, 3, 1);
    for (const [lx, ly] of [[-11, -1], [7, 0], [-3, 4]]) { rect(INK, x + lx - 1, y + ly - 3, 9, 4); rect('#8a5a2e', x + lx, y + ly - 2, 7, 2); rect('#d9b877', x + lx + 6, y + ly - 2, 1, 2); }
    if (fall < 0.8) {
      // the tree topples away from the stump, or in calm mode only fades
      const a = prefs.calm ? 0 : Math.min(1, fall / 0.6) ** 2 * (Math.PI / 2) * (i % 2 ? 1 : -1);
      g.save();
      g.globalAlpha = Math.max(0, prefs.calm ? 1 - fall / 0.6 : 1 - Math.max(0, fall - 0.6) * 5);
      g.translate(p.x, p.y - 4);
      g.rotate(a);
      g.drawImage(p.img, -Math.round(p.img.width / 2), -p.img.height + 5);
      g.restore();
    }
  } else {
    const x = Math.round(p.x), y = Math.round(p.y);
    for (const [rx, ry, w] of [[-6, -2, 4], [-1, -1, 5], [4, -3, 3], [-3, 1, 3], [3, 1, 4]]) { rect(INK, x + rx - 1, y + ry - 1, w + 2, 4); rect('#a39eab', x + rx, y + ry, w, 2); rect('#d6d0dc', x + rx, y + ry, w - 1, 1); }
    if (fall < 0.3) { g.globalAlpha = 1 - fall / 0.3; blit(g, p.img, p.x + off, p.y); g.globalAlpha = 1; }
  }
}

const blockedByWater = (x: number, y: number) => WATER.some(([tx, ty]) => tx === Math.floor(x / T) && ty === Math.floor(y / T));

/** A ghost drifts over the square, or with less movement asked for, only appears there and fades. */
function drawGhost() {
  const t = clock - ghostAt;
  if (t < 0 || t > GHOST_TIME) return;
  const k = t / GHOST_TIME, calm = prefs.calm;
  g.globalAlpha = 0.72 * Math.min(1, t, GHOST_TIME - t);
  blit(g, ghostSprite(calm ? 0 : Math.floor(clock * 4) % 2), 18 * T + (calm ? 0.45 : k) * 12 * T, 23 * T + (calm ? 0 : Math.sin(t * 1.7) * 7));
  g.globalAlpha = 1;
}

/** The spirit of the last tree looms over its stump until it has had its say. */
function drawSpirit() {
  if (!spirit) return;
  const t = clock - spirit.at, end = SPIRIT_TIME / 1000;
  if (t > end + 0.6) { spirit = null; return; }
  const up = prefs.calm ? 1 : Math.min(1, t / 0.8), shout = t > 0.9 && t < end && (prefs.calm || Math.floor(t * 6) % 2 === 0);
  g.globalAlpha = 0.9 * Math.max(0, Math.min(1, t / 0.8, (end + 0.6 - t) / 0.6));
  blit(g, spiritSprite(shout), spirit.x + (shout && !prefs.calm ? Math.round(Math.random()) : 0), spirit.y - 4 + (1 - up) * 22 + (prefs.calm ? 0 : Math.sin(clock * 2.4) * 2));
  g.globalAlpha = 1;
}

/** A little white duck, `dir` -1 facing left and 1 facing right. Ashore, it has feet. */
function drawDuck(x: number, y: number, dir: number, ashore = false) {
  const bob = ashore ? (duck.walking ? Math.floor(clock * 9) % 2 : 0) - 2 : Math.round(Math.sin(clock * 3) * 0.6);
  const X = (dx: number) => Math.round(x + dx * dir);
  disc(g, x, y + 1, 5, 1.5, ashore ? 'rgba(40,24,50,.28)' : 'rgba(30,80,140,.35)');
  if (ashore) {
    const step = duck.walking ? Math.floor(clock * 9) % 2 : 0;
    rect('#ff9a2e', X(-1), y - 1, 1, 2 - step); rect('#ff9a2e', X(1), y - 1, 1, 1 + step);
  }
  rect(INK, Math.min(X(-4), X(3)), y - 4 + bob, 8, 5);
  rect('#ffffff', Math.min(X(-3), X(2)), y - 3 + bob, 6, 3);
  rect(INK, Math.min(X(2), X(5)), y - 8 + bob, 4, 5);
  rect('#ffffff', Math.min(X(2), X(4)), y - 7 + bob, 3, 3);
  rect('#ff9a2e', dir > 0 ? X(5) : X(5) - 1, y - 6 + bob, 2, 1);
  rect(INK, X(3), y - 6 + bob, 1, 1);
  rect('#d6d0c8', Math.min(X(-2), X(0)), y - 2 + bob, 3, 1);
}

const BOARD_PIN_Y = 25 * T + 31.5;
const BUTTERFLIES = [[250, 330, '#ffd54a'], [130, 250, '#ffffff'], [470, 400, '#ff9ec0'], [560, 300, '#9ad8ff'], [300, 120, '#ffd54a'], [640, 470, '#ffffff'], [420, 110, '#c58cff']]
  .map(([x, y, colour]) => ({ x: x as number, y: y as number, colour: colour as string }));

/** How tall the topic card is on the screen, how much of the top it had to leave to other boxes, and where it ends if it stands beside the arena. */
let cardHeight = 0, cardAbove = 0, cardFrom = 0;
/** The list of topics hangs below the card's first line, or stands on it where there is more room above. */
function placeTopicList(card: Rect) {
  const box = topicEl!.querySelector<HTMLElement>('.topics'), list = box?.querySelector('ol');
  if (!box || !list || box.hidden) return;
  const { ui } = layout();
  const [line] = rectOf(topicEl!.firstElementChild!), inWay = (b: Rect) => b.left < card.right && b.right > card.left;
  const below = Math.min(innerHeight - 8, ...lowerBoxes().filter(inWay).map((b) => b.top - 8)) - line.bottom;
  const over = line.top - Math.max(8, ...upperBoxes().filter(inWay).map((b) => b.bottom + 8));
  box.classList.toggle('up', over > below);
  const room = `${Math.floor(Math.max(over, below) / ui) - 6}px`;
  if (box.style.getPropertyValue('--room') !== room) {
    // The topic in front stays in sight as the list grows or shrinks, unless the player had scrolled away from it.
    const here = list.querySelector<HTMLElement>('.here')?.parentElement;
    const inSight = () => !here || (here.offsetTop >= list.scrollTop && here.offsetTop + here.offsetHeight <= list.scrollTop + list.clientHeight);
    const was = inSight();
    box.style.setProperty('--room', room);
    if (was && !inSight()) here!.scrollIntoView({ block: 'nearest' });
    slideTopics();
  }
}

/** Keeps the topic card floating just above whatever stands in the arena. */
function placeTopicCard(topic: CardView | undefined) {
  if (!topicEl || !topic || topicEl.hidden) return;
  const [card] = rectOf(topicEl), { ui } = layout();
  if (!card) return;
  cardHeight = card.bottom - card.top;
  cardFrom = 0;
  if (layout().beside) {
    const width = card.right - card.left, spot = cardBeside(width, 2 * bossHalf() * scale + 8, { w: innerWidth }, upperBoxes());
    const [words] = rectOf(topicEl.querySelector('.words')!);
    const bottom = Math.min(innerHeight, ...lowerBoxes().map((b) => b.top));
    topicEl.style.setProperty('--words', `${Math.floor(wordsRoom({ h: cardHeight, words: words.bottom - words.top }, { top: spot.top, bottom }, 8) / ui)}px`);
    cardFrom = spot.from;
    topicEl.style.left = `${Math.round(spot.x) / ui}px`;
    topicEl.style.top = `${Math.round(Math.min(innerHeight - 8, spot.top + cardHeight)) / ui}px`;
    topicEl.classList.add('adrift');
    placeTopicList(card);
    return;
  }
  if (layout().size === 'phone') {
    // The card is as wide as the screen, so its words make way for what stands in the arena and a hero in front of it.
    const [words] = rectOf(topicEl.querySelector('.words')!);
    const top = Math.max(0, ...upperBoxes().map((b) => b.bottom)), bottom = Math.min(innerHeight, ...lowerBoxes().map((b) => b.top));
    const room = wordsRoom({ h: cardHeight, words: words.bottom - words.top }, { top, bottom }, (topicHeight(topic.kind) + 56) * scale + 32);
    topicEl.style.setProperty('--words', `${Math.floor(room / ui)}px`);
  }
  // Placed by the camera alone, so that it can be read while the screen shakes, and a little off whatever it points at.
  const x = (BOSS.x - camX) * scale, y = (BOSS.y - topicHeight(topic.kind) - camY) * scale - 12 * ui;
  const spot = cardSpot({ w: card.right - card.left, h: cardHeight }, { x, y }, { w: innerWidth, h: innerHeight }, upperBoxes());
  const { x: left, y: top } = spot;
  cardAbove = spot.above;
  topicEl.style.left = `${Math.round(left) / ui}px`;
  topicEl.style.top = `${Math.round(top) / ui}px`;
  placeTopicList(card);
  topicEl.classList.toggle('adrift', Math.abs(left - x) > 4 || Math.abs(top - y) > 4);
}

/** Text in lines no wider than `maxW` in the font that is set, cut short after `max` of them. */
function wrapped(text: string, maxW: number, max: number) {
  const lines: string[] = [];
  let line = '';
  // a word too long for the box is broken wherever it has to be
  const words = text.split(' ').flatMap((word) => {
    const parts = [''];
    for (const ch of g.measureText(word).width > maxW ? characters(word) : [word]) {
      if (parts[parts.length - 1] && g.measureText(parts[parts.length - 1] + ch).width > maxW) parts.push(ch); else parts[parts.length - 1] += ch;
    }
    return parts;
  });
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > maxW && line) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  if (lines.length > max) {
    lines.length = max;
    const cut = characters(lines[max - 1]);
    while (cut.length > 1 && g.measureText(`${cut.join('')}…`).width > maxW) cut.pop();
    lines[max - 1] = `${cut.join('').trimEnd()}…`;
  }
  return lines;
}

function drawTip(tip: { x: number; y: number; text: string }) {
  const big = TEXT[prefs.text];
  g.font = `${Math.round((12 + scale) * big)}px ui-monospace, Menlo, Consolas, monospace`;
  const maxW = Math.min(280 * big, canvas.width - 40), lines = wrapped(tip.text, maxW, 6);
  const lh = Math.round((16 + scale) * big);
  const w = Math.min(maxW, Math.max(...lines.map((l) => g.measureText(l).width))) + 20;
  const h = lines.length * lh + 14;
  const x = Math.max(8, Math.min(canvas.width - w - 8, Math.round(tip.x * scale + ox - w / 2)));
  const y = Math.max(8, Math.round(tip.y * scale + oy - h));
  g.fillStyle = INK; g.fillRect(x - 3, y - 3, w + 6, h + 6);
  g.fillStyle = '#b5651d'; g.fillRect(x - 1, y - 1, w + 2, h + 2);
  g.fillStyle = '#f8e2ab'; g.fillRect(x, y, w, h);
  g.fillStyle = '#3a1f10';
  g.textAlign = 'left';
  g.textBaseline = 'top';
  lines.forEach((l, i) => g.fillText(l, x + 10, y + 8 + i * lh));
}
