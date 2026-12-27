import http from 'node:http';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  BEER_SIPS, BEER_TIME, CARD_BONUS, TRIBUTE_BONUS, CHALLENGE_TIME, CLASSES, CLOSED, FINALE, closedIn, DUEL_HP, DUEL_MOVE, DUEL_TIME, COINS, COIN_LIMIT, COIN_VALUE, KINDS, LAMP_COUNT, MAX_GROUP_NAME, MAX_TEXT, MOODS, PHASES, POKES, PULL_TIME, SPIRIT_TIME, TAKEN_OVER, TIMER_MAX, levelOf, readyIn,
  type FinaleStep, type StatKey, type Stats,
  type CardKind, type ClientMsg, type Fx, type HeroClass, type Phase, type Purse,
  type DuelEnd, type Refusal, type RoomView, type ServerMsg,
} from '../shared/types.ts';
import { admit, fameOf, hashToken, type Famous, type HeroKey } from './heroes.ts';
import { ADDRESS_LIMITS, CONN_LIMITS, MAX_CONNS_PER_ADDRESS, addressOf, allowance, allowances, anyLeft, forgetAddresses, type Address, type Allowance, type Allowances } from './limits.ts';
import { PARTY, byFire, march, roundFire, tread, type File, type Walker } from './revels.ts';
import { webServer } from './web.ts';
import { clean, fit, isGlitch } from '../shared/text.ts';
import { FELL_HITS, MH, MW, POND, RING_EXIT, RING_START, T, TREES, choppable, inRing } from '../shared/map.ts';

const PORT = Number(process.env.PORT ?? 3000);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const DATA = process.env.DATA_DIR ?? path.join(ROOT, 'data');
const MAX_CARDS = 300;
/** How many heroes can be in a realm at once: far more than any retro. */
const MAX_HEROES = 100;
/** How long a realm stays in memory once nobody is in it. */
const EMPTY_REALM_MS = Number(process.env.EMPTY_REALM_MS ?? 5 * 60_000);
/** How many stones one hero skips before the duck has had enough, how long it follows them, and how long it then rests. */
const DUCK_STONES = 10;
const DUCK_MS = Number(process.env.DUCK_MS ?? 60_000);
/** How long a hero is a chicken, and must then wait before being one again. */
const CHICKEN_MS = Number(process.env.CHICKEN_MS ?? 30_000);
/** The tests make the finale quicker or slower with this. */
const FINALE_PACE = Number(process.env.FINALE_PACE ?? 1);
/** How long a beer stays fresh. The tests set their own. */
const BEER_MS = Number(process.env.BEER_MS ?? BEER_TIME);
/** How many beers a hero drains before they are tipsy (and again at each so many after that), and for how long. */
const TIPSY_BEERS = 5;
const TIPSY_MS = Number(process.env.TIPSY_MS ?? 30_000);
/** The least time between two updates for a party in full swing (see `syncSoon`). The tests set their own. */
const SYNC_MS = Number(process.env.SYNC_MS ?? 100);
/** Messages shorter than this are sent as they are: positions, above all, which would hardly shrink. */
const WORTH_PACKING = 1024;
/** The least time between two ghosts. */
const GHOST_REST = 90_000;
/** How long the party stands still round the fire before it sings, and how long before it can sing or dance again. */
const HUSH = 2000, REVEL_REST = 15_000;
/** How close together the toasts of a full round are. */
const ROUND_TIME = 5000;
/** How long someone new may stand where they arrived before the party has to count them in. */
const WELCOME = 20_000;
/** How long a song goes on without someone whose connection dropped. */
const DROPPED = 6000;
/** The chance that a broken rock holds the sword, and that a pull brings it out. */
const SWORD_LUCK = 0.12, PULL_LUCK = 0.05;
/** A roll from 0 up to 1, where low is lucky. The tests start the server with their own `LUCK`; nothing a player sends can sway it. */
const luck = () => (process.env.LUCK ? Number(process.env.LUCK) : Math.random());
/** Paid to whoever pledges a quest, and taken back if it is removed. */
const PLEDGE_XP = 5;

interface Card {
  id: string;
  kind: CardKind;
  text: string;
  author: string;
  votes: Record<string, Purse>;
  created: number;
  /** Set on a card mustered into a group: the id of the group's lead card. Groups are one level deep. */
  parentId?: string;
  /** A name the party gave the group (lead cards only). */
  title?: string;
  hp?: number;
  maxHp?: number;
  slain?: boolean;
  accepted?: boolean;
  cheers: number;
}
interface Action {
  id: string; text: string; owner: string; by: string; cardId: string | null; done: boolean;
  /** Who was paid when it was ticked, and how much each: what unticking takes back. */
  paid?: { names: string[]; xp: number };
}
interface RoomData {
  code: string;
  phase: Phase;
  gm: string;
  cards: Card[];
  actions: Action[];
  xp: Record<string, number>;
  /**
   * Heroes who ever added a card, and those already paid the card and tribute bonuses. Never sent to clients:
   * it says who wrote something.
   */
  bonuses: { wrote: string[]; card: string[]; tribute: string[] };
  /** Which browsers may play which hero. Never sent to clients. */
  heroes: HeroKey[];
  topicOrder: string[];
  topicIndex: number;
  /** The topics the party has been to and moved on from. Drawn up anew with `topicOrder`. */
  pastTopics: string[];
  /** Which lamp posts in the square are lit. */
  lamps: boolean[];
  /** Each hero's mood stone, 1 (stormy) to 5 (sunny). */
  mood: Record<string, number>;
  /** Trees and rocks struck in this realm, by tile index. Felled ones stay felled. */
  felled: Record<string, { hits: number; at: number }>;
  /** What each hero got up to in this realm. */
  stats: Stats;
  /** Heroes who typed glitch text. */
  cultists: string[];
  /** The sword in the stone, once found, and the hero who pulled it out ('' until someone has). */
  sword: { i: number; out: boolean } | null;
  crown: string;
  /** Beers each hero has drained to the last sip, and until when they are tipsy (0 if they aren't). Clients are only told who is. */
  tipsy: Record<string, { drained: number; until: number }>;
  /** The bar is decked out until the stage ends. */
  bunting: boolean;
  /** The Game Master's timer: when it runs out by this server's clock, and whether everyone has been told that it has. */
  timer: { until: number; rung: boolean } | null;
  /** Heroes who said they are ready for the next stage, here or not. */
  ready: string[];
  /** The finale, while it runs, with the names of those who have struck; and whether it has been, since it comes only once. */
  finale: { step: FinaleStep; until: number; quests: string[]; struck: string[] } | null;
  finaleSeen: boolean;
}
/** A bout in the Proving Grounds. Only one at a time per realm, and it lives only in memory. */
interface Duel { a: Conn; b: Conn; hp: [number, number]; until: number }
interface Room extends RoomData {
  conns: Map<number, Conn>; saveTimer?: NodeJS.Timeout; lastGong: number;
  /** When someone was last in it, or it was read from disk. Means nothing while anyone is. */
  leftAt: number;
  /** Whether there are changes not yet on disk, and tallies not yet sent to everyone. Saving doesn't send them. */
  dirty: boolean; untold: boolean;
  /** When everyone was last sent the realm, by a clock that is never set back, and the update that waits for its turn. */
  toldAt: number; waiting?: NodeJS.Timeout;
  /** When the topic in front came up (0 if that was before the realm was read from disk). */
  topicSince: number;
  duel: Duel | null;
  /** Challenges waiting for an answer, by the challenger's id. */
  challenges: Map<number, { to: number; until: number }>;
  /** Whom the duck is following, until when, and when it will next take offence. */
  duck: { after: Conn; until: number } | null; duckRested: number;
  /** When the forest grows back, while the spirit of the last tree speaks (0 otherwise). */
  regrowAt: number;
  lastGhost: number;
  song: boolean; songRested: number;
  /** The single file being watched, the heroes last said to be dancing in it, and when that was said. */
  file: File | null; conga: number[]; congaAt: number; congaRested: number;
  /** When a hero last left, or their connection dropped. */
  lostAt: number;
}
interface Conn {
  /** `browser` is the hash of the secret it joined its realm with, and `tab` the page of that browser. */
  id: number; ws: WebSocket; name: string; browser: string; tab: string; cls: HeroClass; room: Room | null;
  x: number; y: number; dir: number; moving: boolean; lastAttack: number; lastPoke: number; lastChop: number; lastToast: number;
  /** Whether a real position has arrived yet (the first one isn't counted as walking). */
  placed: boolean;
  beer: { sips: number; until: number } | null;
  lastChallenge: number; lastDuelHit: number; lastPull: number;
  /** Its trail and how far it has walked; when it joined, and last took a step (0 for never). */
  steps: Walker; joinedAt: number; movedAt: number;
  /** Until when it is a chicken (0 if it isn't), and when it may next be one. */
  chickenUntil: number; chickenRested: number;
  /** The old tale its name is from. Worked out as it joins, so it comes and goes with the name. */
  famous: Famous | null;
  /** Stones skipped at the pond since the duck was last ashore. */
  skipped: number;
  /** Times in a row it has been asked whether it is still there without a word back. */
  silent: number;
  /** What is left of its message limits (see LIMITS), and when it was last told it had passed one. */
  allowance: Record<keyof typeof LIMITS, Allowance>; lastWarned: number;
  /** What is left of its new realms and wrong codes, and of those of everyone at its address. */
  entries: Allowances; address: Address;
  /** Heroes who turned this one down, and until when they can't be challenged again. */
  snubs: Map<string, number>;
}

const rooms = new Map<string, Room>();
let nextConn = 1;
const uid = () => Math.random().toString(36).slice(2, 10);
const zero = (): Purse => ({ gold: 0, silver: 0, copper: 0 });
/**
 * A table keyed by hero name. It inherits nothing, so a hero called `__proto__` or `constructor` is a key like any
 * other. Everything keyed by a name a player typed has to be one of these, including what is read from a save.
 */
const byName = <T>(from?: Record<string, T>): Record<string, T> => Object.assign(Object.create(null), from);

// ---------- persistence ----------

const roomFile = (code: string) => path.join(DATA, `${code}.json`);

/** A realm that has never been saved. It isn't in `rooms` yet. */
function newRoom(code: string): Room {
  return {
    code, phase: 'gather', gm: '', cards: [], actions: [], xp: byName(), bonuses: { wrote: [], card: [], tribute: [] }, heroes: [],
    topicOrder: [], topicIndex: 0, pastTopics: [],
    lamps: Array.from({ length: LAMP_COUNT }, () => false), mood: byName(), felled: {}, stats: byName(), cultists: [], sword: null, crown: '', tipsy: byName(), bunting: false, timer: null, ready: [], finale: null, finaleSeen: false,
    conns: new Map(), leftAt: Date.now(), lastGong: 0, dirty: false, untold: false, toldAt: -Infinity, topicSince: 0, duel: null, challenges: new Map(),
    duck: null, duckRested: 0, regrowAt: 0, lastGhost: 0,
    song: false, songRested: 0, file: null, conga: [], congaAt: 0, congaRested: 0, lostAt: 0,
  };
}

/**
 * Finds a realm in memory or on disk; never makes one. Only a save that isn't there counts as `missing`:
 * one that can't be read or understood is `unreadable`, and must be left alone rather than started afresh.
 */
function loadRoom(code: string): Room | 'missing' | 'unreadable' {
  const open = rooms.get(code);
  if (open) return open;
  try {
    const room = parseRoom(code, fs.readFileSync(roomFile(code), 'utf8'));
    rooms.set(code, room);
    return room;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    console.error(`could not read the save of realm ${code} (left untouched)`, err);
    return 'unreadable';
  }
}

/** Reads a saved realm, bringing older saves up to date. Throws if it isn't one. */
function parseRoom(code: string, json: string): Room {
  const data = JSON.parse(json) as RoomData | null;
  if (!Array.isArray(data?.cards) || !Array.isArray(data.actions) || !data.xp || typeof data.xp !== 'object' || (data.heroes && !Array.isArray(data.heroes)) || !['string', 'undefined'].includes(typeof data.gm)) throw new Error('not a saved realm');
  // Realms saved when new sprints existed may carry `sprint` and `archive`; they are ignored.
  const room: Room = { ...newRoom(code), ...data, code };
  // Realms saved before the lamps and the mood well existed have neither.
  room.lamps = Array.from({ length: LAMP_COUNT }, (_, i) => !!room.lamps?.[i]);
  room.felled ??= {};
  room.xp = byName(room.xp);
  room.mood = byName(room.mood);
  room.stats = byName(room.stats);
  for (const card of room.cards) card.votes = byName(card.votes);
  // Realms saved before the whispers have no cultists.
  if (!Array.isArray(room.cultists)) room.cultists = [];
  // Realms saved before the sword have neither.
  const { sword } = room;
  room.sword = sword && choppable(sword.i) === 'rock' ? { i: sword.i, out: !!sword.out } : null;
  if (typeof room.crown !== 'string') room.crown = '';
  // Realms saved before anyone could be tipsy have no count.
  room.tipsy = byName(Object.fromEntries(Object.entries(room.tipsy ?? {}).filter(([, d]) => Number.isInteger(d?.drained) && Number.isFinite(d.until))));
  room.bunting = room.bunting === true;
  // Realms saved before the timer have neither. One that ran out while the realm was closed is over, but rings for nobody.
  const until = room.timer?.until;
  room.timer = Number.isFinite(until) ? { until: until!, rung: until! <= Date.now() } : null;
  room.ready = Array.isArray(room.ready) ? room.ready.filter((n) => typeof n === 'string') : [];
  // Realms saved before the past topics were remembered have none.
  room.pastTopics = Array.isArray(room.pastTopics) ? room.topicOrder.filter((id) => room.pastTopics.includes(id)) : [];
  // The server stopped in the middle of the finale: the party goes on to where it was heading.
  room.finaleSeen = room.finaleSeen === true || !!room.finale;
  if (room.finale) endFinale(room);
  // Its forest was all felled, and the server stopped before it grew back (or it is from before it did).
  if (forestGone(room)) regrow(room);
  // Realms saved before heroes had secrets have none: whoever first joins as a hero claims them.
  room.heroes ??= [];
  // Realms saved before the flat bonuses paid 10 XP a card as it was added, and for each coin once the adventure began.
  if (!data.bonuses) {
    const wrote = [...new Set(room.cards.map((c) => c.author))];
    room.bonuses = { wrote, card: [...wrote], tribute: room.topicOrder.length ? Object.keys(room.xp) : [] };
  }
  // Realms saved before mustering existed have no groups; repair any group whose lead has gone.
  for (const card of room.cards) {
    const lead = card.parentId ? room.cards.find((c) => c.id === card.parentId) : undefined;
    if (!lead || lead.parentId || lead.kind !== card.kind) delete card.parentId;
  }
  for (const card of room.cards) if (card.title && (card.parentId || !room.cards.some((c) => c.parentId === card.id))) delete card.title;
  return room;
}

/**
 * Puts one file in the place of another. On Windows that fails for a moment while something else (a virus scanner,
 * a backup) has the old one open, so it is tried a few times.
 */
function replaceFile(from: string, to: string) {
  for (let left = 10; ; left--) {
    try { return fs.renameSync(from, to); } catch (err) {
      if (!left || !['EPERM', 'EACCES', 'EBUSY'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

/**
 * Writes a realm to disk now. Synchronous, so a shutdown flush can never race an earlier write. The save is written
 * beside the old one and then takes its place, so a crash midway leaves the old one whole. No realm code has a dot
 * in it, so a temporary file left behind is never read as a realm; the next save writes over it.
 */
function writeRoom(room: Room) {
  clearTimeout(room.saveTimer);
  room.saveTimer = undefined;
  const { conns: _c, saveTimer: _s, lastGong: _g, leftAt: _l, dirty: _d, untold: _t, toldAt: _8, waiting: _9, duel: _u, challenges: _h, duck: _k, duckRested: _r, regrowAt: _a, lastGhost: _o,
    song: _1, songRested: _2, file: _3, conga: _4, congaAt: _5, congaRested: _6, lostAt: _7, ...data } = room;
  room.dirty = false;
  try {
    fs.mkdirSync(DATA, { recursive: true });
    const file = roomFile(room.code), temp = `${file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data), { flush: true });
    replaceFile(temp, file);
  } catch (err) {
    // The next sweep of realms with changes tries again.
    room.dirty = true;
    console.error(`could not save realm ${room.code}`, err);
  }
}

let stopping = false;

/**
 * Saves a realm within a second. A save already on its way takes this change with it and is never put off, or a
 * realm that is never still would not be saved at all.
 */
function saveRoom(room: Room) {
  if (stopping || room.saveTimer) return;
  room.saveTimer = setTimeout(() => writeRoom(room), 1000);
}

// ---------- views ----------

function totals(card: Card): Purse {
  const t = zero();
  for (const v of Object.values(card.votes)) for (const c of COINS) t[c] += v[c];
  return t;
}
const scoreOf = (card: Card) => {
  const t = totals(card);
  return COINS.reduce((s, c) => s + t[c] * COIN_VALUE[c], 0);
};

/** The cards mustered under a lead card, in the order they were added. */
const membersOf = (room: Room, lead: Card) => room.cards.filter((c) => c.parentId === lead.id);
const leadOf = (room: Room, card: Card) => (card.parentId && room.cards.find((c) => c.id === card.parentId)) || card;

function coinsLeft(room: Room, name: string): Purse {
  const left = { ...COIN_LIMIT };
  for (const card of room.cards) {
    const v = card.votes[name];
    if (v) for (const c of COINS) left[c] -= v[c];
  }
  return left;
}

/** Tallies changed without anyone being told: the next sweep tells everyone, and saves. */
const tallied = (room: Room) => { room.dirty = room.untold = true; };
/** Once the Chronicle is told its awards stand: nothing done there counts, unless the party steps back. */
const counting = (room: Room) => room.phase !== 'chronicle';
/** Adds to a hero's tally. */
function bump(room: Room, name: string, key: StatKey, n = 1) {
  if (!name || !n || !counting(room)) return;
  const s = (room.stats[name] ??= {});
  s[key] = (s[key] ?? 0) + n;
}
function best(room: Room, name: string, key: StatKey, n: number) {
  if (!counting(room)) return;
  const s = (room.stats[name] ??= {});
  if (n > (s[key] ?? 0)) s[key] = n;
}
const sipsLeft = (c: Conn) => (c.beer && c.beer.until > Date.now() ? c.beer.sips : 0);
/** Blows on a tree or rock that was left alone for a minute are forgotten. */
const blowsOn = (room: Room, i: number) => {
  const f = room.felled[i];
  return !f ? 0 : f.hits < FELL_HITS && Date.now() - f.at > 60_000 ? 0 : f.hits;
};

const forestGone = (room: Room) => TREES.every((i) => (room.felled[i]?.hits ?? 0) >= FELL_HITS);
/** Every tree stands again; broken rocks stay broken. */
function regrow(room: Room) {
  room.regrowAt = 0;
  for (const i of TREES) delete room.felled[i];
}

const moodCounts = (room: Room) => {
  const counts = MOODS.map(() => 0);
  for (const v of Object.values(room.mood)) if (counts[v - 1] !== undefined) counts[v - 1] += 1;
  return counts;
};

/**
 * Everyone's tallies. Nobody may see whose mood stone is whose, and a tally that goes up in the same update as the
 * stones in the well would say so: until the chronicle, how many stones a hero has dropped is told to that hero only.
 */
function statsFor(room: Room, conn: Conn): Stats {
  if (room.phase === 'chronicle') return room.stats;
  const out: Stats = byName();
  for (const [name, all] of Object.entries(room.stats)) {
    const { moods, ...rest } = all;
    if (name === conn.name) out[name] = all;
    else if (Object.keys(rest).length) out[name] = rest;
  }
  return out;
}

function view(room: Room, conn: Conn): RoomView {
  const reveal = room.phase !== 'gather';
  const showVotes = room.phase === 'adventure' || room.phase === 'chronicle';
  const online = [...room.conns.values()];
  return {
    code: room.code,
    phase: room.phase,
    gm: room.gm,
    gmOnline: online.some((c) => c.name === room.gm),
    players: online.map((c) => ({ id: c.id, name: c.name, cls: c.cls, xp: room.xp[c.name] ?? 0, level: levelOf(room.xp[c.name] ?? 0), beer: sipsLeft(c), cultist: room.cultists.includes(c.name), crown: room.crown === c.name, chicken: !!c.chickenUntil, tipsy: isTipsy(room, c.name), greyHat: c.famous === 'gandalf', ready: room.ready.includes(c.name) })),
    cards: room.cards.map((card) => {
      const mine = card.author === conn.name;
      return {
        id: card.id, kind: card.kind, mine,
        // Groups are formed after the gather, so during it every card stands alone.
        parentId: reveal ? card.parentId ?? null : null,
        title: reveal ? card.title : undefined,
        // Everyone can read every card, even in the gather; authors stay anonymous.
        text: card.text,
        my: card.votes[conn.name] ?? zero(),
        coins: showVotes ? totals(card) : null,
        score: showVotes ? scoreOf(card) : null,
        hp: card.hp, maxHp: card.maxHp, slain: card.slain, accepted: card.accepted, cheers: card.cheers,
      };
    }),
    actions: room.actions.map((a) => ({ id: a.id, text: a.text, owner: a.owner, cardId: a.cardId, done: a.done, removable: canRemove(room, conn, a) })),
    topicOrder: room.phase === 'adventure' ? room.topicOrder : [],
    topicId: room.phase === 'adventure' && !room.finale ? room.topicOrder[room.topicIndex] ?? null : null,
    pastTopics: room.phase === 'adventure' ? room.pastTopics : [],
    away: conn.name === room.gm ? awayHeroes(room) : [],
    you: { id: conn.id, name: conn.name, left: coinsLeft(room, conn.name) },
    lamps: room.lamps,
    mood: moodCounts(room),
    myMood: room.mood[conn.name] ?? 0,
    felled: Object.fromEntries(Object.keys(room.felled).map((i) => [i, blowsOn(room, Number(i))]).filter(([, n]) => n)),
    stats: statsFor(room, conn),
    duel: duelView(room),
    challenge: incoming(room, conn),
    challenging: outgoing(room, conn),
    duck: room.duck?.after.id ?? null,
    sword: room.sword,
    timer: room.timer && { ms: Math.max(0, room.timer.until - Date.now()), up: room.timer.until <= Date.now() },
    song: room.song,
    conga: room.conga,
    bunting: room.bunting,
    finale: room.finale && {
      step: room.finale.step, ms: Math.max(0, room.finale.until - Date.now()), of: lasts(room.finale.step), quests: room.finale.quests,
      struck: online.filter((c) => room.finale!.struck.includes(c.name)).map((c) => c.id),
    },
  };
}

const canRemove = (room: Room, conn: Conn, a: Action) => a.by === conn.name || a.owner === conn.name || room.gm === conn.name;

/** Heroes who have left and whose names are still held for them: the ones the Game Master can release. */
const awayHeroes = (room: Room) => {
  const online = new Set([...room.conns.values()].map((c) => c.name));
  return room.heroes.filter((h) => !h.open && !online.has(h.name)).map((h) => h.name);
};

/**
 * Whether a hero has done anything in the retro that counts: a card, a coin, a quest, a mood stone, XP, or a turn to
 * the whispers, which there is no going back on. Walking about, waving and the like do not, nor does holding the staff
 * or wearing the crown: those go on with the hero under their new name (see `forget`).
 */
const leftTrace = (room: Room, name: string) =>
  room.xp[name] > 0 || !!room.mood[name] || room.cultists.includes(name)
  || room.cards.some((c) => c.author === name || (name in c.votes && COINS.some((k) => c.votes[name][k] > 0)))
  || room.actions.some((a) => a.by === name || a.owner === name || a.paid?.names.includes(name));

/** Removes every mention of a hero who has left no trace (see `leftTrace`). `heir` gets the staff and the crown, if they had them. */
function forget(room: Room, name: string, heir: string) {
  if (room.gm === name) room.gm = heir;
  if (room.crown === name) {
    room.crown = heir;
    // The award for it goes along, if it was won in time to count.
    if (room.stats[name]?.swords) (room.stats[heir] ??= {}).swords = 1;
  }
  room.ready = room.ready.filter((n) => n !== name);
  delete room.xp[name];
  delete room.stats[name];
  delete room.tipsy[name];
  for (const card of room.cards) delete card.votes[name];
  for (const bonus of ['wrote', 'card', 'tribute'] as const) room.bonuses[bonus] = room.bonuses[bonus].filter((n) => n !== name);
  for (const c of room.conns.values()) c.snubs.delete(name);
}

function duelView(room: Room): RoomView['duel'] {
  const d = room.duel;
  return d && { a: d.a.id, b: d.b.id, names: [d.a.name, d.b.name], hp: [...d.hp], ms: Math.max(0, d.until - Date.now()) };
}
function incoming(room: Room, conn: Conn): RoomView['challenge'] {
  for (const [from, c] of room.challenges) {
    const by = room.conns.get(from);
    if (c.to === conn.id && by) return { from, name: by.name, ms: Math.max(0, c.until - Date.now()) };
  }
  return null;
}
function outgoing(room: Room, conn: Conn): RoomView['challenging'] {
  const c = room.challenges.get(conn.id);
  const to = c && room.conns.get(c.to);
  return c && to ? { to: c.to, name: to.name, ms: Math.max(0, c.until - Date.now()) } : null;
}

const send = (conn: Conn, msg: ServerMsg) => {
  if (conn.ws.readyState !== conn.ws.OPEN) return;
  const text = JSON.stringify(msg);
  conn.ws.send(text, { compress: text.length >= WORTH_PACKING });
};
/** Sends everyone the realm as it is now, each their own view of it. Whatever waited goes along. */
function tellAll(room: Room) {
  clearTimeout(room.waiting);
  room.waiting = undefined;
  room.toldAt = performance.now();
  room.untold = false;
  for (const c of room.conns.values()) send(c, { t: 'state', s: view(room, c) });
}
/** Something has changed: everyone is told at once, and it is saved. */
function sync(room: Room) {
  tellAll(room);
  saveRoom(room);
}
/**
 * The same for what a whole party does over and over at the same time: blows, cheers, sips and lamps. Each update is the
 * whole realm for everyone, so those that come close together share one. The first after a quiet spell goes out at once,
 * and the last is always sent.
 * Only for a change that nothing sent before the next update relies on: its own `fx` is all that players see and hear of
 * it until then. Everything else goes through `sync`, so that whatever a player does on purpose is never put off, and no
 * great event (a monster slain, the end of a duel, the next step of the finale) is ahead of the realm it changed.
 */
function syncSoon(room: Room) {
  saveRoom(room);
  if (room.waiting) return;
  const left = room.toldAt + SYNC_MS - performance.now();
  if (left <= 0) tellAll(room); else room.waiting = setTimeout(() => tellAll(room), left);
}
const fxAll = (room: Room, fx: Fx) => { for (const c of room.conns.values()) send(c, { t: 'fx', fx }); };

function addXp(room: Room, name: string, amount: number) {
  const before = levelOf(room.xp[name] ?? 0);
  room.xp[name] = Math.max(0, (room.xp[name] ?? 0) + amount);
  const after = levelOf(room.xp[name]);
  if (after > before) fxAll(room, { k: 'levelUp', name, level: after });
}
/** Takes back what ticking a quest paid. */
function unpay(room: Room, a: Action) {
  // One ticked before payments were noted down: its owner's is known, but not who else was here.
  const { names, xp } = a.paid ?? { names: a.owner in room.xp ? [a.owner] : [], xp: 50 };
  for (const name of names) addXp(room, name, -xp);
  delete a.paid;
}
const xpToAllOnline = (room: Room, amount: number) => {
  for (const name of new Set([...room.conns.values()].map((c) => c.name))) addXp(room, name, amount);
};
/**
 * Pays a flat bonus to those of `names` who haven't had it in this realm. In order of name, because the level-ups
 * are announced in the order they are paid, and must not follow the order of the cards or votes.
 */
function payOnce(room: Room, bonus: 'card' | 'tribute', names: string[], amount: number) {
  const paid = room.bonuses[bonus];
  for (const name of [...new Set(names)].sort()) {
    if (paid.includes(name)) continue;
    paid.push(name);
    addXp(room, name, amount);
  }
}

// ---------- game rules ----------

const topicCard = (room: Room) => room.cards.find((c) => c.id === room.topicOrder[room.topicIndex]);

/** Notes that these heroes were there with a living monster in front, whatever they then do about it. */
function faceMonster(room: Room, heroes: Iterable<Conn>) {
  const card = topicCard(room);
  if (room.phase === 'adventure' && !room.finale && card?.kind === 'monster' && !card.slain) for (const c of heroes) best(room, c.name, 'faced', 1);
}

/** How long a topic has to be in front to count as one the party has been to, if nothing comes of it. */
const TOPIC_SEEN_MS = 5_000;

/** Notes the topic in front as past, as the party moves on from it: unless it was only passed over, by a second press say. */
function leaveTopic(room: Room) {
  const card = topicCard(room);
  if (!card || room.pastTopics.includes(card.id)) return;
  const group = [card, ...membersOf(room, card)].map((c) => c.id);
  const settled = card.slain || card.accepted || card.cheers > 0 || room.actions.some((a) => a.cardId && group.includes(a.cardId));
  if (settled || Date.now() - room.topicSince >= TOPIC_SEEN_MS) room.pastTopics.push(card.id);
}

/** Takes the party to the topic at this place in the order. */
function goToTopic(room: Room, index: number) {
  if (index === room.topicIndex) return;
  leaveTopic(room);
  room.topicIndex = index;
  prepareTopic(room);
}

function prepareTopic(room: Room) {
  room.topicSince = Date.now();
  const card = topicCard(room);
  if (card?.kind === 'monster' && card.maxHp === undefined) {
    // A pack is one bigger boss: every monster in it adds half again to its strength.
    const size = 1 + membersOf(room, card).length;
    card.maxHp = Math.round((40 + scoreOf(card) * 8) * (1 + (size - 1) / 2));
    card.hp = card.slain ? 0 : card.maxHp;
  }
  faceMonster(room, room.conns.values());
}

function slay(room: Room, card: Card) {
  card.hp = 0;
  // Every monster of a pack falls with it, and stays down if it is split out later.
  for (const c of [card, ...membersOf(room, card)]) c.slain = true;
  xpToAllOnline(room, 20);
  fxAll(room, { k: 'slain', text: card.text });
}

function setPhase(room: Room, phase: Phase) {
  const from = room.phase;
  if (from === phase) return;
  // The finale left the topic when it began: the time it takes is not spent on that topic.
  if (from === 'adventure' && !room.finale) leaveTopic(room);
  if (from === 'gather') payOnce(room, 'card', room.bonuses.wrote, CARD_BONUS);
  // Before the adventure the cards can still change, so the topics are drawn up again when it next begins.
  if (PHASES.indexOf(phase) < PHASES.indexOf('adventure')) { room.topicOrder = []; room.topicIndex = 0; }
  // Only stepping back from the chronicle returns to the topics as they were.
  if (phase === 'adventure' && (from !== 'chronicle' || room.topicOrder.length === 0)) {
    // The whole party is paid, voters or not: who voted, and with how much, stays secret.
    if (from === 'vote') payOnce(room, 'tribute', [...room.conns.values()].map((c) => c.name), TRIBUTE_BONUS);
    room.topicOrder = room.cards.filter((c) => !c.parentId)
      .sort((a, b) => scoreOf(b) - scoreOf(a) || a.created - b.created)
      .map((c) => c.id);
    room.topicIndex = 0;
    room.pastTopics = [];
    // The coins may have changed too: let the strength of every living monster be measured again.
    for (const c of room.cards) if (!c.slain) { delete c.maxHp; delete c.hp; }
  }
  room.phase = phase;
  room.bunting = false;
  room.timer = null;
  room.ready = [];
  // The party is there to talk.
  if (phase === 'adventure') { room.song = false; room.file = null; room.conga = []; }
  if (phase === 'adventure') prepareTopic(room);
  fxAll(room, { k: 'phase', phase });
  if (closedIn(phase) && !closedIn(from)) closeUp(room);
}

// ---------- the finale ----------

const lasts = (step: FinaleStep) => FINALE[step] * FINALE_PACE;

/** The way to the Chronicle: past the dragon the first time, if anything went badly. */
function toChronicle(room: Room) {
  if (room.phase !== 'adventure' || room.finaleSeen || !room.cards.some((c) => c.kind === 'monster')) return setPhase(room, 'chronicle');
  if (room.duel) endDuel(room, null, null, 'finale');
  callOff(room, NOT_NOW);
  room.timer = null;
  leaveTopic(room);
  room.finaleSeen = true;
  room.finale = { step: 'rise', until: Date.now() + lasts('rise'), quests: room.actions.map((a) => a.id), struck: [] };
  // Without the usual delay, so that even a crash in the middle leads on to the Chronicle.
  writeRoom(room);
}
const NOT_NOW = 'No duels now: the dragon is here.';

/** Goes on to the next step, which counts from `from`. After the last, the Chronicle opens. */
function nextStep(room: Room, from = Date.now()) {
  const f = room.finale!;
  const next = ({ rise: f.quests.length ? 'quests' : 'blows', quests: 'blows', blows: 'fall', fall: null } as const)[f.step];
  if (!next) return endFinale(room);
  f.step = next;
  f.until = from + lasts(next);
}
function endFinale(room: Room) {
  setPhase(room, 'chronicle');
  room.finale = null;
}
/** Whether everyone who is here has had their blow. A party that is all gone may only have lost its connection. */
const allStruck = (room: Room) => room.finale?.step === 'blows' && !!room.conns.size && [...room.conns.values()].every((c) => room.finale!.struck.includes(c.name));

/** The finale goes on by the clock, whoever is here. True if there is something to tell. */
function runFinale(room: Room, now: number) {
  if (!room.finale) return false;
  if (allStruck(room)) nextStep(room);
  // Counted from when the last one ended, so that the whole takes no longer than its steps.
  else if (room.finale.until <= now) nextStep(room, room.finale.until);
  else return false;
  return true;
}

/** Back to the gather: the bar and the Proving Grounds shut (the arena becomes a building site, which needs nothing here). */
function closeUp(room: Room) {
  if (room.duel) endDuel(room, null, null, 'closed');
  callOff(room, CLOSED.ring);
  // Tankards are cleared away with the bar.
  for (const c of room.conns.values()) c.beer = null;
}

/** Calls off every challenge that waits for an answer, and says why. */
function callOff(room: Room, why: string) {
  for (const [from, c] of room.challenges) { tell(room.conns.get(from), why); tell(room.conns.get(c.to), why); }
  room.challenges.clear();
}

/** Takes a card out of its group. A lead that leaves hands the group (and its name) to the next member. */
function detach(room: Room, card: Card) {
  const lead = leadOf(room, card);
  // Whoever leads it, a pack that has shrunk is a different foe: let its strength be measured again.
  const resized = [lead, ...membersOf(room, lead)];
  if (resized.length > 1) for (const c of resized) if (!c.slain) { delete c.maxHp; delete c.hp; }
  if (card.parentId) {
    delete card.parentId;
  } else {
    const [next, ...rest] = membersOf(room, card);
    if (!next) return;
    delete next.parentId;
    if (card.title) next.title = card.title;
    for (const m of rest) m.parentId = next.id;
  }
  delete card.title;
  // A name belongs to a group: a card left on its own drops it.
  for (const c of [lead, ...room.cards.filter((x) => !x.parentId && x.title)]) if (!membersOf(room, c).length) delete c.title;
}

/** Musters a card, and any group it leads, into the group of another card of the same kind. */
function group(room: Room, card: Card, into: Card) {
  const lead = leadOf(room, into);
  if (card.kind !== lead.kind || leadOf(room, card) === lead) return;
  // A card already in another group leaves it properly first: a card left behind on its own must lose the group's name.
  if (card.parentId) detach(room, card);
  const moving = [card, ...membersOf(room, card)];
  for (const c of moving) {
    // Coins already placed (if the GM stepped back from the tribute) follow the cards into the group.
    for (const [name, v] of Object.entries(c.votes)) {
      const to = (lead.votes[name] ??= zero());
      for (const k of COINS) to[k] += v[k];
    }
    c.votes = byName();
    c.parentId = lead.id;
    delete c.title;
  }
  // A grown pack is a different foe: let its strength be measured again. One living monster in it brings back the rest.
  const pack = [lead, ...membersOf(room, lead)];
  if (!pack.every((c) => c.slain)) for (const c of pack) { delete c.slain; delete c.maxHp; delete c.hp; }
}

// ---------- whispers ----------

/** Glitch text turns whoever typed it into a cultist. Call it once what they typed has been accepted. */
function whisper(room: Room, conn: Conn, ...typed: unknown[]) {
  if (room.cultists.includes(conn.name) || !typed.some((s) => typeof s === 'string' && isGlitch(s))) return;
  room.cultists.push(conn.name);
  fxAll(room, { k: 'cultist', by: conn.id, name: conn.name });
}

// ---------- duels ----------

const tell = (conn: Conn | undefined, msg: string) => { if (conn) send(conn, { t: 'error', msg }); };
const place = (conn: Conn, [x, y]: [number, number]) => { conn.x = x; conn.y = y; conn.moving = false; send(conn, { t: 'place', x, y }); };
const ringTaken = (d: Duel) => `The ring is taken: ${d.a.name} vs ${d.b.name}.`;
const inDuel = (room: Room, conn: Conn) => !!room.duel && (room.duel.a === conn || room.duel.b === conn);

function startDuel(room: Room, a: Conn, b: Conn) {
  // One bout at a time: every other challenge still waiting is called off.
  for (const [from, c] of room.challenges) {
    if (from !== a.id && from !== b.id) tell(room.conns.get(from), `Your challenge is called off: ${a.name} and ${b.name} have taken the ring.`);
    if (c.to !== a.id && c.to !== b.id) tell(room.conns.get(c.to), `The challenge is called off: ${a.name} and ${b.name} have taken the ring.`);
  }
  room.challenges.clear();
  room.duel = { a, b, hp: [DUEL_HP, DUEL_HP], until: Date.now() + DUEL_TIME };
  place(a, RING_START[0]);
  place(b, RING_START[1]);
  a.lastDuelHit = b.lastDuelHit = 0;
  // The ring is for heroes.
  for (const c of [a, b]) { if (c.chickenUntil) unchicken(c); sober(room, c.name); }
  fxAll(room, { k: 'duelStart', a: a.id, b: b.id, names: [a.name, b.name] });
}

/** Ends the bout; `win` and `lose` are null in a draw. Both duellists who are still here are let out of the ring. */
function endDuel(room: Room, win: Conn | null, lose: Conn | null, how: DuelEnd) {
  const d = room.duel;
  if (!d) return;
  room.duel = null;
  if (win && lose) {
    bump(room, win.name, 'duelWins');
    bump(room, lose.name, 'duelLosses');
    addXp(room, win.name, 10);
  }
  for (const [k, c] of [d.a, d.b].entries()) if (room.conns.get(c.id) === c) place(c, RING_EXIT[k]);
  fxAll(room, { k: 'duelEnd', win: win?.name ?? null, lose: lose?.name ?? null, how });
  tallied(room);
}

/** A hero leaving the realm drops out of any duel or challenge, and the duck goes home. */
function dropOut(room: Room, conn: Conn) {
  if (room.duck?.after === conn) duckHome(room);
  room.lostAt = Date.now();
  const d = room.duel;
  if (d && (d.a === conn || d.b === conn)) endDuel(room, d.a === conn ? d.b : d.a, conn, 'left');
  if (room.challenges.delete(conn.id)) { /* their challenge goes with them */ }
  for (const [from, c] of room.challenges) {
    if (c.to === conn.id) { room.challenges.delete(from); tell(room.conns.get(from), `${conn.name} left before answering your challenge.`); }
  }
}

function challenge(room: Room, conn: Conn, to: number) {
  const now = Date.now();
  const foe = room.conns.get(to);
  if (!foe || foe === conn) return;
  if (closedIn(room.phase)) return tell(conn, CLOSED.ring);
  if (room.finale) return tell(conn, NOT_NOW);
  if (room.duel) return tell(conn, ringTaken(room.duel));
  if (room.challenges.has(conn.id)) return tell(conn, 'You already have a challenge waiting for an answer.');
  if (now - conn.lastChallenge < 5000) return tell(conn, 'Catch your breath before you challenge again.');
  if ((conn.snubs.get(foe.name) ?? 0) > now) return tell(conn, `${foe.name} turned you down just now. Give them a moment.`);
  if ([...room.challenges.values()].some((c) => c.to === foe.id)) return tell(conn, `${foe.name} is weighing another challenge.`);
  if (room.challenges.get(foe.id)?.to === conn.id) return tell(conn, `${foe.name} has already challenged you: answer theirs.`);
  conn.lastChallenge = now;
  room.challenges.set(conn.id, { to: foe.id, until: now + CHALLENGE_TIME });
}

function answer(room: Room, conn: Conn, yes: boolean) {
  const entry = [...room.challenges].find(([, c]) => c.to === conn.id);
  if (!entry) return;
  if (closedIn(room.phase)) { room.challenges.clear(); return tell(conn, CLOSED.ring); }
  const [from] = entry;
  room.challenges.delete(from);
  const by = room.conns.get(from);
  if (!by) return;
  if (!yes) {
    by.snubs.set(conn.name, Date.now() + 30_000);
    return tell(by, `${conn.name} declines your challenge.`);
  }
  if (room.duel) { tell(conn, ringTaken(room.duel)); return tell(by, ringTaken(room.duel)); }
  startDuel(room, by, conn);
}

function duelHit(room: Room, conn: Conn) {
  const d = room.duel;
  if (!d || (d.a !== conn && d.b !== conn)) return false;
  const now = Date.now();
  const move = DUEL_MOVE[conn.cls];
  // a little slack for the network
  if (now - conn.lastDuelHit < move.every - 60) return false;
  const k = d.a === conn ? 1 : 0;
  const foe = k ? d.b : d.a;
  if (Math.hypot(foe.x - conn.x, foe.y - conn.y) > move.reach + 12) return false;
  conn.lastDuelHit = now;
  const dmg = Math.min(d.hp[k], move.min + Math.floor(Math.random() * (move.max - move.min + 1)));
  d.hp[k] -= dmg;
  bump(room, conn.name, 'duelDmg', dmg);
  fxAll(room, { k: 'duelHit', by: conn.id, on: foe.id, dmg });
  if (d.hp[k] <= 0) endDuel(room, conn, foe, 'ko');
  return true;
}

// ---------- secrets (see docs/secrets.md) ----------

/** A hero is themself again, and stays so for a while. */
function unchicken(conn: Conn) {
  conn.chickenUntil = 0;
  conn.chickenRested = Date.now() + CHICKEN_MS;
}

/** Nobody is during the finale, which is the dragon's. */
const isTipsy = (room: Room, name: string) => !room.finale && (room.tipsy[name]?.until ?? 0) > Date.now();
function sober(room: Room, name: string) {
  if (room.tipsy[name]) room.tipsy[name].until = 0;
}
/** A hero has taken the last sip of a beer. One too many makes them tipsy, but never in a duel. */
function drained(room: Room, conn: Conn) {
  const d = (room.tipsy[conn.name] ??= { drained: 0, until: 0 });
  if (++d.drained % TIPSY_BEERS === 0 && !inDuel(room, conn)) d.until = Date.now() + TIPSY_MS;
}

function duckHome(room: Room) {
  room.duck = null;
  room.duckRested = Date.now() + DUCK_MS;
}

/** A stone skipped across the pond. One too many from the same hero brings the duck ashore; true if it did. */
function skipped(room: Room, conn: Conn) {
  if (room.duck || Date.now() < room.duckRested || Math.hypot(conn.x - POND.x, conn.y - POND.y) > 80 || ++conn.skipped < DUCK_STONES) return false;
  for (const c of room.conns.values()) c.skipped = 0;
  room.duck = { after: conn, until: Date.now() + DUCK_MS };
  bump(room, conn.name, 'ducks');
  return true;
}

/**
 * Everyone who counts as here for what takes the whole party. Someone who has just arrived (or come back), and has not
 * yet taken a step or ordered a beer, doesn't for a while: they may still be looking about, and don't spoil it for the rest.
 */
const settled = (room: Room, now: number) => [...room.conns.values()].filter((c) => c.movedAt || c.beer || now - c.joinedAt > WELCOME);

/** The campfire song and the conga begin and end. True if there is something to tell. */
function revel(room: Room, now: number) {
  if (room.phase === 'adventure') return false;
  let news = false;
  const here = settled(room, now);
  const song = room.song
    // Whoever is back at the fire after a dropped connection is singing again at once.
    ? byFire(here) && ([...room.conns.values()].filter((c) => byFire([c])).length >= PARTY || now - room.lostAt < DROPPED)
    : now >= room.songRested && here.length >= PARTY && here.every((c) => now - Math.max(c.movedAt, c.joinedAt) >= HUSH) && roundFire(here);
  if (song !== room.song) {
    room.song = song;
    news = true;
    if (song) fxAll(room, { k: 'song' }); else room.songRested = now + REVEL_REST;
  }

  const danced = !!room.file?.dancing;
  room.file = now < room.congaRested ? null : march(room.file, [...room.conns.values()].filter((c) => !inDuel(room, c)).map((c) => c.steps), now, room.lostAt);
  const dancing = !!room.file?.dancing;
  if (danced && !dancing) { room.file = null; room.congaRested = now + REVEL_REST; }
  if (dancing && !danced) {
    fxAll(room, { k: 'conga' });
    bump(room, room.conns.get(room.file!.ids[0])?.name ?? '', 'congas');
  }
  const line = dancing ? room.file!.ids : [];
  // Who is in it can change with every step, and telling everyone costs something: once a second is enough.
  if (line.join() !== room.conga.join() && (danced !== dancing || now - room.congaAt > 1000)) { room.conga = line; room.congaAt = now; news = true; }
  return news;
}

/** Someone has toasted. True if that makes it the whole party, for the first time this stage. */
function fullRound(room: Room, now: number) {
  const here = settled(room, now);
  if (room.bunting || here.length < PARTY || !here.every((c) => sipsLeft(c) && now - c.lastToast < ROUND_TIME)) return false;
  room.bunting = true;
  fxAll(room, { k: 'round' });
  return true;
}

function pull(room: Room, conn: Conn) {
  const { sword } = room, now = Date.now();
  if (!sword || sword.out || now - conn.lastPull < PULL_TIME) return false;
  if (Math.hypot(conn.x - ((sword.i % MW) * T + 8), conn.y - (Math.floor(sword.i / MW) * T + 8)) > 32) return false;
  conn.lastPull = now;
  // The sword knows its own.
  const ok = conn.famous === 'arthur' || luck() < PULL_LUCK;
  if (ok) { sword.out = true; room.crown = conn.name; bump(room, conn.name, 'swords'); }
  fxAll(room, { k: 'pull', by: conn.id, ok });
  return ok;
}

const REFUSALS: Record<Refusal, (code: string, hero?: string) => string> = {
  missing: (code) => `No realm with that code: ${code}`,
  taken: (code) => `There is already a realm with that code: ${code}`,
  unreadable: (code) => `Realm ${code} exists, but its saved retro could not be read. Nothing has been changed. Ask whoever runs this server to look at it.`,
  name: () => 'That hero name is taken in this realm. Pick another.',
  hero: (code, hero) => `You already play ${hero} in realm ${code}, and one browser can play only one hero in a realm. Join as ${hero} to go on.`,
  invalid: () => 'A realm code (3–8 letters or digits) and a hero name are needed.',
  full: (code) => `Realm ${code} is full: it holds ${MAX_HEROES} heroes at once.`,
  foundings: () => 'Too many new realms have been founded from here. Wait a minute, then try again.',
  guesses: () => 'Too many wrong realm codes have been tried from here. Wait a minute, then try again.',
};
/**
 * Pages from before heroes had secrets, which can't join until they are refreshed. They show an error for only a
 * few seconds and then look like a live realm, so they are told over and over.
 */
const outdated = new Set<Conn>();
const tellOutdated = (conn: Conn) => tell(conn, 'This page is out of date. Refresh it to join the realm.');
const refuse = (conn: Conn, why: Refusal, code: string, hero?: string) => send(conn, { t: 'refused', why, room: code, msg: REFUSALS[why](code, hero), hero });

/** A coordinate from a client, kept on the map. */
const within = (v: unknown, max: number) => Math.max(0, Math.min(max, Number(v) || 0));

/**
 * How many messages a hero may send: a burst, then so many a second. Those that make the server send the whole realm
 * to everyone have a tighter limit. Both are per connection (an office shares one address) and far above what a busy
 * player does: walking sends ten messages a second, and nobody clicks fifteen times a second for long.
 */
const LIMITS = { all: { burst: 200, rate: 60 }, heavy: { burst: 60, rate: 15 } };
const LIGHT = new Set(['move', 'emote', 'attack', 'poke', 'lamp', 'chop', 'duelHit', 'pull', 'strike']);
function spend(conn: Conn, kind: keyof typeof LIMITS) {
  const now = Date.now();
  if (anyLeft(conn.allowance[kind], LIMITS[kind])) { conn.allowance[kind].left -= 1; return true; }
  if (now - conn.lastWarned > 2000) { conn.lastWarned = now; tell(conn, 'Slow down! The realm missed some of that.'); }
  return false;
}

/** Whether a connection, and everyone at its address, may found another realm or get another code wrong. */
const allowed = (conn: Conn, what: keyof Allowances) => anyLeft(conn.entries[what], CONN_LIMITS[what]) && anyLeft(conn.address.allowances[what], ADDRESS_LIMITS[what]);
const count = (conn: Conn, what: keyof Allowances) => { conn.entries[what].left -= 1; conn.address.allowances[what].left -= 1; };

/** What does nothing during the finale. */
const STILL = new Set<ClientMsg['t']>(['phase', 'timer', 'topic', 'goTopic', 'slay', 'attack']);

function handle(conn: Conn, msg: ClientMsg) {
  if (msg.t === 'join') {
    // Everything that can turn a hero away comes first: until `leave`, nothing has changed.
    // The code is not cut to 8, so that a longer one is turned away and not taken for another realm's.
    const code = clean(msg.room, 24).toUpperCase();
    const typed = clean(msg.name, 16);
    if (!/^[A-Z0-9]{3,8}$/.test(code) || !typed) return refuse(conn, 'invalid', code);
    const hash = hashToken(code, msg.token);
    // Only an outdated page sends none; it knows how to show an error, but not a refusal.
    if (!hash) { outdated.add(conn); return tellOutdated(conn); }
    // Before the code is looked up, or being told `taken` would be another way to guess.
    if (msg.create && !allowed(conn, 'foundings')) return refuse(conn, 'foundings', code);
    const found = loadRoom(code);
    // After too many wrong codes a right one is not let in either, or it would show. A browser that has played here
    // already knows the code: it always gets back in, whoever else is guessing at its address.
    if (!msg.create && !allowed(conn, 'guesses') && !(typeof found === 'object' && found.heroes.some((h) => h.hashes.includes(hash)))) return refuse(conn, 'guesses', code);
    if (found === 'unreadable') return refuse(conn, found, code);
    if (msg.create ? found !== 'missing' : found === 'missing') {
      if (!msg.create) count(conn, 'guesses');
      return refuse(conn, msg.create ? 'taken' : 'missing', code);
    }
    const room = found === 'missing' ? newRoom(code) : found;
    const known = new Set([...room.heroes.map((h) => h.name), ...Object.keys(room.xp), room.gm, ...room.cards.map((c) => c.author)]);
    // Tried on a copy: whether there is room for a hero depends on which one it turns out to be.
    const heroes = structuredClone(room.heroes);
    const entry = admit(heroes, known, typed, hash, isGlitch(msg.name), (n) => leftTrace(room, n));
    if ('why' in entry) return refuse(conn, entry.why, code, entry.why === 'hero' ? entry.hero : undefined);
    const { name } = entry;
    // Whoever is here as this hero makes way, and so does whatever else this browser is playing here.
    const makesWay = (c: Conn) => c === conn || c.name === name || c.browser === hash;
    if ([...room.conns.values()].filter((c) => !makesWay(c)).length >= MAX_HEROES) return refuse(conn, 'full', code);
    const tab = typeof msg.tab === 'string' ? msg.tab.slice(0, 64) : '';
    // A page that lost its connection and comes back by itself gives way to one the player has opened since.
    if (msg.again === true && [...room.conns.values()].some((c) => c !== conn && makesWay(c) && c.tab !== tab)) return conn.ws.close(TAKEN_OVER, 'Playing elsewhere');
    room.heroes = heroes;
    leave(conn);
    for (const other of room.conns.values()) {
      if (makesWay(other)) { dropOut(room, other); other.room = null; room.conns.delete(other.id); other.ws.close(TAKEN_OVER, 'Joined from elsewhere'); }
    }
    // Only now: leaving a duel is still noted down under the old name.
    for (const old of entry.forget) forget(room, old, name);
    conn.name = name;
    conn.browser = hash;
    conn.tab = tab;
    conn.cls = CLASSES.includes(msg.cls) ? msg.cls : 'knight';
    conn.room = room;
    conn.joinedAt = Date.now();
    conn.movedAt = 0;
    conn.placed = false;
    conn.famous = fameOf(name, heroes.find((h) => h.name === name)?.glitch || isGlitch(name));
    conn.chickenUntil = 0;
    room.conns.set(conn.id, conn);
    if (!room.gm) room.gm = name;
    room.xp[name] ??= 0;
    faceMonster(room, [conn]);
    if (found === 'missing') {
      // Others can join from this moment, and saving without the usual delay means a crash can't lose the realm.
      rooms.set(code, room);
      count(conn, 'foundings');
      writeRoom(room);
    }
    sync(room);
    // Only a new hero's name is news; the party has to know them before it can see them change.
    if (!known.has(name) && isGlitch(msg.name)) { whisper(room, conn, msg.name); sync(room); }
    return;
  }

  const room = conn.room;
  if (!room) return;
  const isGm = room.gm === conn.name;
  // The finale runs by itself: nothing else moves the party, and there is no topic to face.
  if (room.finale && STILL.has(msg.t)) return;

  switch (msg.t) {
    case 'move': {
      const x = within(msg.x, MW * T), y = within(msg.y, MH * T);
      // Duellists stay in the ring (a report from before the server placed them there is stale); nobody else steps in.
      if (inDuel(room, conn) !== inRing(x, y)) return;
      // Distance walked; a big jump (the first position, a reconnect) isn't walking.
      const d = Math.hypot(x - conn.x, y - conn.y);
      if (conn.placed && counting(room) && d > 0 && d < 40) { bump(room, conn.name, 'distance', d); tallied(room); }
      if (conn.placed && d > 0) conn.movedAt = Date.now();
      conn.placed = true;
      conn.x = x; conn.y = y;
      conn.dir = [1, 2, 3].includes(msg.dir) ? msg.dir : 0; conn.moving = !!msg.moving;
      conn.steps.moving = conn.moving;
      tread(conn.steps, x, y);
      return;
    }

    case 'addCard': {
      const text = clean(msg.text, MAX_TEXT);
      if (!KINDS.includes(msg.kind) || !text) return;
      const wrong = room.phase !== 'gather' ? 'Too late: cards can only be added during the gather.'
        : room.cards.length >= MAX_CARDS ? 'The realm is full: it can hold no more cards.' : '';
      if (wrong) return send(conn, { t: 'error', msg: wrong, card: { kind: msg.kind, text: fit(msg.text, MAX_TEXT) } });
      room.cards.push({ id: uid(), kind: msg.kind, text, author: conn.name, votes: byName(), created: Date.now(), cheers: 0 });
      // Nothing else may change here: this update shows everyone the card, so it would name the author.
      if (!room.bonuses.wrote.includes(conn.name)) room.bonuses.wrote.push(conn.name);
      fxAll(room, { k: 'card', kind: msg.kind });
      whisper(room, conn, msg.text);
      break;
    }
    case 'delCard': {
      const card = room.cards.find((c) => c.id === msg.id);
      // Only the author, Game Master or not. Refused in silence: a reason could hint at who wrote it.
      if (!card || room.phase !== 'gather' || card.author !== conn.name) return;
      detach(room, card);
      room.cards = room.cards.filter((c) => c !== card);
      break;
    }
    case 'editCard': {
      // Only the author may reword a card, and only until the tribute: after that coins rest on its words.
      const card = room.cards.find((c) => c.id === msg.id);
      const text = clean(msg.text, MAX_TEXT);
      if (!card || card.author !== conn.name || !text) return;
      if (room.phase !== 'gather' && room.phase !== 'muster') {
        return send(conn, { t: 'error', msg: 'Cards can only be edited before the tribute begins.', card: { kind: card.kind, id: card.id, text: fit(msg.text, MAX_TEXT) } });
      }
      card.text = text;
      whisper(room, conn, msg.text);
      break;
    }
    case 'group': {
      const card = room.cards.find((c) => c.id === msg.id);
      const into = room.cards.find((c) => c.id === msg.into);
      if (!card || !into || card === into || room.phase !== 'muster' || card.kind !== into.kind) return;
      group(room, card, into);
      break;
    }
    case 'ungroup': {
      const card = room.cards.find((c) => c.id === msg.id);
      if (!card || room.phase !== 'muster') return;
      detach(room, card);
      break;
    }
    case 'nameGroup': {
      const card = room.cards.find((c) => c.id === msg.id);
      if (!card || room.phase !== 'muster' || card.parentId || !membersOf(room, card).length) return;
      const name = clean(msg.name, MAX_GROUP_NAME);
      // Leaving the name as someone else wrote it isn't typing it.
      if (name && name !== card.title) whisper(room, conn, msg.name);
      if (name) card.title = name; else delete card.title;
      break;
    }
    case 'vote': {
      const card = room.cards.find((c) => c.id === msg.id);
      if (!card || card.parentId || room.phase !== 'vote' || !COINS.includes(msg.coin)) return;
      const mine = (card.votes[conn.name] ??= zero());
      if (msg.d === 1) {
        if (coinsLeft(room, conn.name)[msg.coin] <= 0) return;
        mine[msg.coin] += 1;
        send(conn, { t: 'fx', fx: { k: 'coin' } });
      } else {
        if (mine[msg.coin] <= 0) return;
        mine[msg.coin] -= 1;
      }
      // Votes stay secret until the adventure begins, so only the voter needs an update.
      send(conn, { t: 'state', s: view(room, conn) });
      return saveRoom(room);
    }
    case 'phase':
      if (!isGm || !PHASES.includes(msg.phase)) return;
      if (msg.phase === 'chronicle') toChronicle(room); else setPhase(room, msg.phase);
      break;
    case 'skipFinale':
      if (!isGm || !room.finale) return;
      endFinale(room);
      break;
    case 'strike': {
      const f = room.finale;
      if (f?.step !== 'blows' || f.struck.includes(conn.name)) return;
      f.struck.push(conn.name);
      fxAll(room, { k: 'blow', by: conn.id });
      if (!allStruck(room)) return syncSoon(room);
      nextStep(room);
      break;
    }
    case 'timer': {
      if (!isGm) return;
      if (msg.act === 'cancel') {
        if (!room.timer) return;
        room.timer = null;
        break;
      }
      if (!Number.isInteger(msg.secs) || msg.secs < 1 || msg.secs > TIMER_MAX) return;
      const now = Date.now();
      let from = now;
      if (msg.act === 'extend') {
        if (!room.timer) return;
        // Once time is up, more of it counts from now.
        from = Math.max(now, room.timer.until);
      } else if (msg.act !== 'start') return;
      room.timer = { until: Math.min(now + TIMER_MAX * 1000, from + msg.secs * 1000), rung: false };
      break;
    }
    case 'ready':
      // One sent just as the stage changed was about the stage before.
      if (typeof msg.yes !== 'boolean' || msg.phase !== room.phase || !readyIn(room.phase) || room.ready.includes(conn.name) === msg.yes) return;
      room.ready = room.ready.filter((n) => n !== conn.name);
      if (msg.yes) room.ready.push(conn.name);
      break;
    case 'topic':
      if (!isGm || room.phase !== 'adventure') return;
      goToTopic(room, Math.max(0, Math.min(room.topicOrder.length - 1, room.topicIndex + (msg.d === 1 ? 1 : -1))));
      break;
    case 'goTopic': {
      if (!isGm || room.phase !== 'adventure') return;
      const to = room.topicOrder.indexOf(msg.id);
      if (to < 0 || to === room.topicIndex) return;
      goToTopic(room, to);
      break;
    }
    case 'slay': {
      const card = topicCard(room);
      if (!isGm || room.phase !== 'adventure' || card?.id !== msg.id || card.kind !== 'monster' || card.slain) return;
      // Nobody struck it, so it counts towards no award.
      slay(room, card);
      break;
    }
    case 'attack': {
      const card = topicCard(room);
      const now = Date.now();
      if (room.phase !== 'adventure' || !card || now - conn.lastAttack < 250) return;
      conn.lastAttack = now;
      if (card.kind === 'treasure') {
        card.cheers += 1;
        bump(room, conn.name, 'treasureCheers');
        fxAll(room, { k: 'cheer', by: conn.id });
      } else if (card.kind === 'monster' && !card.slain && card.maxHp !== undefined) {
        // Blows alone can slay a monster; pledging a quest against it is optional and lands a heavy blow.
        const dmg = 3 + Math.floor(Math.random() * 4);
        const before = card.hp ?? card.maxHp;
        card.hp = Math.max(0, before - dmg);
        addXp(room, conn.name, 1);
        bump(room, conn.name, 'monsterDmg', before - card.hp);
        best(room, conn.name, 'bigHit', before - card.hp);
        fxAll(room, { k: 'hit', by: conn.id, dmg: before - card.hp });
        if (card.hp <= 0) { bump(room, conn.name, 'kills'); slay(room, card); break; }
      } else return;
      return syncSoon(room);
    }
    case 'addAction': {
      const text = clean(msg.text, MAX_TEXT);
      const owner = clean(msg.owner, 20);
      if (!text) return;
      if (room.phase !== 'adventure') return tell(conn, 'Quests can only be pledged during the adventure.');
      const found = room.cards.find((c) => c.id === msg.cardId);
      // A quest pledged against any card of a group belongs to the group's lead.
      const card = found && leadOf(room, found);
      // Two heroes can accept a proposal at once: only the first does, and the other gets back what they typed.
      if (msg.accept === true && found && card?.kind === 'quest' && card.accepted) {
        return send(conn, { t: 'error', msg: 'That proposal has already been accepted.', quest: { text: fit(msg.text, MAX_TEXT), owner, cardId: found.id } });
      }
      if (room.actions.length >= MAX_CARDS) return tell(conn, 'The quest log is full.');
      room.actions.push({ id: uid(), text, owner, by: conn.name, cardId: card?.id ?? null, done: false });
      addXp(room, conn.name, PLEDGE_XP);
      fxAll(room, { k: 'quest' });
      // Nor is accepting a topic in its own words, or picking an owner who plays here.
      whisper(room, conn, card && [card.text, card.title].includes(text) ? '' : msg.text, owner in room.xp ? '' : msg.owner);
      if (card?.kind === 'quest') card.accepted = true;
      // Sent as the finale began, it is kept, but the monster it was for has left the arena.
      if (card?.kind === 'monster' && !card.slain && card.maxHp !== undefined && !room.finale) {
        const before = card.hp ?? card.maxHp;
        card.hp = Math.max(0, before - Math.ceil(card.maxHp * 0.35));
        const dmg = before - card.hp;
        bump(room, conn.name, 'monsterDmg', dmg);
        best(room, conn.name, 'bigHit', dmg);
        fxAll(room, { k: 'hit', by: conn.id, dmg });
        if (card.hp <= 0) { bump(room, conn.name, 'kills'); slay(room, card); }
      }
      break;
    }
    case 'toggleAction': {
      const a = room.actions.find((x) => x.id === msg.id);
      if (!a) return;
      a.done = !a.done;
      if (a.done) {
        a.paid = a.owner in room.xp ? { names: [a.owner], xp: 50 } : { names: [...new Set([...room.conns.values()].map((c) => c.name))], xp: 15 };
        for (const name of a.paid.names) addXp(room, name, a.paid.xp);
      } else unpay(room, a);
      if (a.done) fxAll(room, { k: 'questDone', owner: a.owner });
      break;
    }
    case 'delAction': {
      const a = room.actions.find((x) => x.id === msg.id);
      if (!a || !canRemove(room, conn, a)) return;
      room.actions = room.actions.filter((x) => x !== a);
      // It takes with it all the XP it brought, or pledging and removing quests would be a way to earn it.
      if (a.by in room.xp) addXp(room, a.by, -PLEDGE_XP);
      if (a.done) unpay(room, a);
      // A proposal whose quest is gone again is no longer accepted.
      const card = room.cards.find((c) => c.id === a.cardId);
      if (card?.accepted && !room.actions.some((x) => x.cardId === card.id)) delete card.accepted;
      break;
    }
    case 'setClass':
      // Being a cultist is a class of its own, and there is no leaving it.
      if (!CLASSES.includes(msg.cls) || msg.cls === conn.cls || room.cultists.includes(conn.name)) return;
      // A duel is fought with the class it started with.
      if (inDuel(room, conn)) return tell(conn, 'Finish the duel before changing class.');
      conn.cls = msg.cls;
      break;
    case 'claimGm': {
      if ([...room.conns.values()].some((c) => c.name === room.gm)) return;
      const was = room.gm;
      room.gm = conn.name;
      for (const c of room.conns.values()) tell(c, `${conn.name} takes the GM staff while ${was} is away.`);
      break;
    }
    case 'giveGm': {
      const heir = room.conns.get(Number(msg.to));
      if (!isGm || !heir || heir === conn) return;
      room.gm = heir.name;
      for (const c of room.conns.values()) tell(c, `${conn.name} hands the GM staff to ${heir.name}.`);
      break;
    }
    case 'release': {
      const hero = room.heroes.find((h) => h.name === msg.name);
      if (!isGm || !hero || hero.open) return;
      if (!awayHeroes(room).includes(hero.name)) return tell(conn, `${hero.name} is in the realm. Only an absent hero can be released.`);
      hero.open = true;
      // Everyone is told, so a released name can't be taken on the quiet.
      for (const c of room.conns.values()) tell(c, `${room.gm} released the name ${hero.name}: the next to join as ${hero.name} plays that hero.`);
      break;
    }
    case 'emote':
      bump(room, conn.name, 'emotes');
      tallied(room);
      return fxAll(room, { k: 'emote', by: conn.id, e: Number(msg.e) | 0 });
    case 'poke': {
      const now = Date.now();
      if (!POKES.includes(msg.what) || now - conn.lastPoke < 250) return;
      conn.lastPoke = now;
      if (msg.what === 'gong') {
        // The gong calls the whole party, so it can't be rung over and over.
        if (now - room.lastGong < 3000) return;
        room.lastGong = now;
      }
      const i = Number(msg.i) | 0;
      switch (msg.what) {
        case 'harvest': bump(room, conn.name, 'crops'); fxAll(room, { k: 'poke', by: conn.id, what: 'harvest', i }); break;
        case 'dummy': {
          const v = 3 + Math.floor(Math.random() * 4);
          bump(room, conn.name, 'dummyDmg', v);
          fxAll(room, { k: 'poke', by: conn.id, what: 'dummy', v });
          break;
        }
        case 'beer':
          if (closedIn(room.phase)) return tell(conn, CLOSED.bar);
          // One at a time. The page sips instead of asking, so there is nothing to say.
          if (sipsLeft(conn)) return;
          // A fresh tankard from the bar: a few sips, and it goes flat after a minute.
          conn.beer = { sips: BEER_SIPS, until: now + BEER_MS };
          bump(room, conn.name, 'beers');
          fxAll(room, { k: 'poke', by: conn.id, what: 'beer' });
          return sync(room);
        case 'sip': {
          if (!sipsLeft(conn)) {
            // It has just gone flat, and the page doesn't know yet.
            if (!conn.beer) return;
            conn.beer = null;
            return sync(room);
          }
          conn.beer!.sips -= 1;
          bump(room, conn.name, 'sips');
          const left = conn.beer!.sips;
          if (!left) { conn.beer = null; drained(room, conn); }
          // Hiccups set in towards the bottom of the tankard.
          fxAll(room, { k: 'poke', by: conn.id, what: 'sip', i: left, v: left <= 2 && Math.random() < 0.5 ? 1 : 0 });
          return syncSoon(room);
        }
        case 'cheers': {
          if (!sipsLeft(conn) || now - conn.lastToast < 1200) return;
          let mate: Conn | null = null, near = 40;
          for (const c of room.conns.values()) {
            const d = Math.hypot(c.x - conn.x, c.y - conn.y);
            if (c !== conn && sipsLeft(c) && d < near) { mate = c; near = d; }
          }
          if (!mate) return;
          conn.lastToast = now;
          bump(room, conn.name, 'cheers');
          fxAll(room, { k: 'poke', by: conn.id, what: 'cheers', i: mate.id });
          if (fullRound(room, now)) return sync(room);
          break;
        }
        case 'fire': bump(room, conn.name, 'logs'); fxAll(room, { k: 'poke', by: conn.id, what: 'fire' }); break;
        case 'stone': bump(room, conn.name, 'stones'); fxAll(room, { k: 'poke', by: conn.id, what: 'stone' }); if (skipped(room, conn)) return sync(room); break;
        case 'gong':
          bump(room, conn.name, 'gongs');
          fxAll(room, { k: 'poke', by: conn.id, what: 'gong' });
          if (!room.lamps.some(Boolean) && now - room.lastGhost > GHOST_REST) { room.lastGhost = now; fxAll(room, { k: 'ghost' }); }
          break;
        default: return fxAll(room, { k: 'poke', by: conn.id, what: msg.what });
      }
      tallied(room);
      return;
    }
    case 'chop': {
      const i = Number(msg.i);
      const kind = choppable(i);
      const now = Date.now();
      if (!kind || now - conn.lastChop < 280 || blowsOn(room, i) >= FELL_HITS) return;
      // The hero has to be standing beside it.
      const tx = (i % MW) * T + 8, ty = Math.floor(i / MW) * T + 8;
      if (Math.hypot(conn.x - tx, conn.y - ty) > 32) return;
      conn.lastChop = now;
      const hits = blowsOn(room, i) + 1;
      room.felled[i] = { hits, at: now };
      const done = hits >= FELL_HITS;
      const gem = kind === 'rock' && Math.random() < (done ? 0.5 : 0.08);
      if (gem) bump(room, conn.name, 'gems');
      if (done) bump(room, conn.name, kind === 'tree' ? 'trees' : 'rocks');
      fxAll(room, { k: 'chop', by: conn.id, i, hits, done, gem });
      if (done && kind === 'rock' && !room.sword && luck() < SWORD_LUCK) {
        room.sword = { i, out: false };
        fxAll(room, { k: 'sword', i });
      }
      if (done && kind === 'tree' && forestGone(room)) {
        room.regrowAt = now + SPIRIT_TIME;
        fxAll(room, { k: 'spirit', i });
      }
      if (!done) return syncSoon(room);
      break;
    }
    case 'pull': if (!pull(room, conn)) return; break;
    case 'chicken':
      if (conn.chickenUntil || Date.now() < conn.chickenRested || inDuel(room, conn)) return;
      conn.chickenUntil = Date.now() + CHICKEN_MS;
      break;
    case 'challenge': challenge(room, conn, Number(msg.to)); break;
    case 'answer': answer(room, conn, !!msg.yes); break;
    case 'duelHit':
      if (!duelHit(room, conn)) return;
      // Unless that was the end of it.
      if (room.duel) return syncSoon(room);
      break;
    case 'forfeit': {
      const d = room.duel;
      if (!d || (d.a !== conn && d.b !== conn)) return;
      endDuel(room, d.a === conn ? d.b : d.a, conn, 'forfeit');
      break;
    }
    case 'lamp': {
      const i = Number(msg.i);
      const now = Date.now();
      if (!Number.isInteger(i) || i < 0 || i >= LAMP_COUNT || now - conn.lastPoke < 250) return;
      conn.lastPoke = now;
      room.lamps[i] = !room.lamps[i];
      if (room.lamps[i]) bump(room, conn.name, 'lamps');
      if (!room.lamps.every(Boolean)) return syncSoon(room);
      fxAll(room, { k: 'aglow' });
      break;
    }
    case 'mood': {
      const v = Number(msg.v);
      if (!Number.isInteger(v) || v < 1 || v > MOODS.length) return;
      room.mood[conn.name] = v;
      bump(room, conn.name, 'moods');
      // Everyone hears the splash; nobody is told whose it was.
      fxAll(room, { k: 'poke', by: 0, what: 'splash' });
      break;
    }
    default:
      return;
  }
  sync(room);
}

function leave(conn: Conn) {
  const room = conn.room;
  if (!room) return;
  dropOut(room, conn);
  conn.room = null;
  room.conns.delete(conn.id);
  room.leftAt = Date.now();
  sync(room);
}

// ---------- http + websocket ----------

const server = http.createServer(webServer(DIST));

/**
 * How messages are compressed (`send` says which). Each connection remembers what it was sent last: two updates of the
 * realm are nearly the same, so the next one goes as a few hundred bytes. ws keeps a connection's streams for as long as
 * it is open either way, so remembering costs no more memory: zlib takes some 240 KB for each hero.
 * The length of a compressed update hints at how much in it repeats, and it holds a hero's own coins and which cards are
 * theirs beside text that others chose. To learn from that takes someone in the retro who also watches that hero's
 * encrypted traffic, and they need no such trick: they see something leave just before the card is there. What would
 * be worth more, a browser's token, is never sent by the server.
 */
const PACKING = { concurrencyLimit: 10, zlibDeflateOptions: { memLevel: 7 } };

/** Every connection there is, in a realm or not. */
const open = new Set<Conn>();
const wss = new WebSocketServer({
  // The limit is for a message as it is once unpacked, too.
  server, path: '/ws', maxPayload: 16 * 1024, perMessageDeflate: PACKING,
  verifyClient: ({ req }, answer) => { if (addressOf(req).conns < MAX_CONNS_PER_ADDRESS) answer(true); else answer(false, 429); },
});
wss.on('connection', (ws, req) => {
  const address = addressOf(req);
  address.conns += 1;
  const id = nextConn++;
  const conn: Conn = { id, ws, name: '', browser: '', tab: '', cls: 'knight', room: null, x: 384, y: 360, dir: 0, moving: false, lastAttack: 0, lastPoke: 0, lastChop: 0, lastToast: 0, placed: false, beer: null, lastChallenge: 0, lastDuelHit: 0, lastPull: 0, skipped: 0, joinedAt: 0, movedAt: 0, chickenUntil: 0, chickenRested: 0, famous: null, steps: { id, x: 384, y: 360, moving: false, trail: [], trod: 0 }, lastWarned: 0, snubs: new Map(), silent: 0,
    allowance: { all: allowance(LIMITS.all), heavy: allowance(LIMITS.heavy) }, entries: allowances(CONN_LIMITS), address };
  open.add(conn);
  ws.on('pong', () => { conn.silent = 0; });
  ws.on('message', (raw) => {
    conn.silent = 0;
    if (!spend(conn, 'all')) return;
    let msg: ClientMsg | null;
    // What isn't a message at all is not worth a line in the log.
    try { msg = JSON.parse(String(raw)) as ClientMsg | null; } catch { return; }
    if (typeof msg?.t !== 'string' || (!LIGHT.has(msg.t) && !spend(conn, 'heavy'))) return;
    try {
      handle(conn, msg);
    } catch (err) {
      console.error('bad message', err);
    }
  });
  ws.on('close', () => { address.conns -= 1; open.delete(conn); outdated.delete(conn); leave(conn); });
  ws.on('error', () => leave(conn));
});

// A laptop that sleeps or loses its network says nothing: its hero would stand about for many minutes, and if it was
// the Game Master nobody could take the staff. Browsers answer a ping by themselves, even in a tab in the background.
setInterval(() => {
  for (const conn of open) {
    if (++conn.silent > 3) conn.ws.terminate(); else conn.ws.ping();
  }
}, 5000);

// Positions are relayed ten times a second; everything else is sent when it changes.
// Every few seconds tankards go flat, and tallies from walking, emotes and other pokes are sent and saved.
setInterval(() => {
  const now = Date.now();
  for (const conn of outdated) tellOutdated(conn);
  forgetAddresses();
  for (const room of rooms.values()) {
    // Nobody is in it and all of it is on disk: it is read again when someone next joins.
    if (!room.conns.size && !room.dirty && !room.saveTimer && now - room.leftAt > EMPTY_REALM_MS) { rooms.delete(room.code); continue; }
    let flat = false;
    for (const c of room.conns.values()) if (c.beer && c.beer.until <= now) { c.beer = null; flat = true; }
    // fresh tallies reach everyone and get saved
    if (flat || room.untold || room.dirty) sync(room);
  }
}, 3000);

// The finale goes on, the timer runs out, songs and dances begin and end, chickens are heroes again, the tipsy sober up, the duck goes home, the forest grows back, challenges run out unanswered, and a bout that runs out of time goes to whoever has more hit points left.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    // With nobody here to hear it, the timer runs out in silence.
    if (!room.conns.size && room.timer && room.timer.until <= now) room.timer.rung = true;
    const onward = runFinale(room, now);
    if (!room.conns.size && !room.regrowAt && !onward) { room.song = false; room.file = null; room.conga = []; continue; }
    let changed = revel(room, now) || onward;
    // It only says so: moving on is up to the Game Master.
    if (room.timer && !room.timer.rung && room.timer.until <= now) { room.timer.rung = true; fxAll(room, { k: 'timeUp' }); changed = true; }
    for (const c of room.conns.values()) if (c.chickenUntil && c.chickenUntil <= now) { unchicken(c); changed = true; }
    for (const d of Object.values(room.tipsy)) if (d.until && d.until <= now) { d.until = 0; changed = true; }
    if (room.duck && room.duck.until <= now) { duckHome(room); changed = true; }
    if (room.regrowAt && room.regrowAt <= now) { regrow(room); fxAll(room, { k: 'regrow' }); changed = true; }
    for (const [from, c] of room.challenges) {
      if (c.until > now) continue;
      room.challenges.delete(from);
      changed = true;
      const foe = room.conns.get(c.to);
      tell(room.conns.get(from), `${foe?.name ?? 'They'} did not answer your challenge.`);
      tell(foe, 'The challenge has lapsed.');
    }
    const d = room.duel;
    if (d && d.until <= now) {
      changed = true;
      const [ha, hb] = d.hp;
      if (ha === hb) endDuel(room, null, null, 'time');
      else endDuel(room, ha > hb ? d.a : d.b, ha > hb ? d.b : d.a, 'time');
    }
    if (changed) sync(room);
  }
}, 250);

setInterval(() => {
  for (const room of rooms.values()) {
    if (room.conns.size === 0) continue;
    const p = [...room.conns.values()].map((c) => [c.id, Math.round(c.x), Math.round(c.y), c.dir, c.moving ? 1 : 0] as [number, number, number, number, number]);
    for (const c of room.conns.values()) send(c, { t: 'pos', p });
  }
}, 100);

server.listen(PORT, () => {
  // PORT=0 asks for any free port (the tests do), so say which one it was.
  const { port } = server.address() as AddressInfo;
  console.log(`FantasyActionRetrospectiveTool is listening on http://localhost:${port}`);
});

// When the host stops the server (a redeploy sends SIGTERM; Ctrl+C sends SIGINT), save every realm with
// changes still waiting on the save timer, tell everyone the realm is restarting, and exit cleanly.
// The client reconnects on its own once the new server is up.
function shutdown(signal: NodeJS.Signals) {
  if (stopping) return;
  console.log(`${signal} received: saving realms and shutting down`);
  // Whatever happens below, do not outlast the host's grace period.
  setTimeout(() => process.exit(0), 5000).unref();
  for (const room of rooms.values()) {
    if (room.saveTimer || room.dirty) writeRoom(room);
    if (room.waiting) tellAll(room);
    for (const c of room.conns.values()) tell(c, 'The realm is restarting. Back in a moment…');
  }
  stopping = true;
  for (const ws of wss.clients) ws.close(1012, 'Server restarting');
  wss.close();
  server.close(() => process.exit(0));
  server.closeAllConnections();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
