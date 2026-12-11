import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  CLASSES, COINS, COIN_LIMIT, COIN_VALUE, KINDS, MAX_TEXT, PHASES, levelOf,
  type CardKind, type ClientMsg, type Fx, type HeroClass, type Phase, type Purse,
  type RoomView, type ServerMsg,
} from '../shared/types.ts';

const PORT = Number(process.env.PORT ?? 3000);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const DATA = process.env.DATA_DIR ?? path.join(ROOT, 'data');
const MAX_CARDS = 300;

interface Card {
  id: string;
  kind: CardKind;
  text: string;
  author: string;
  votes: Record<string, Purse>;
  created: number;
  hp?: number;
  maxHp?: number;
  slain?: boolean;
  accepted?: boolean;
  cheers: number;
}
interface Action { id: string; text: string; owner: string; by: string; cardId: string | null; done: boolean; sprint: number }
interface RoomData {
  code: string;
  sprint: number;
  phase: Phase;
  gm: string;
  cards: Card[];
  actions: Action[];
  xp: Record<string, number>;
  topicOrder: string[];
  topicIndex: number;
  archive: { sprint: number; endedAt: string; cards: { kind: CardKind; text: string; score: number; slain?: boolean }[]; actions: Action[] }[];
}
interface Room extends RoomData { conns: Map<number, Conn>; saveTimer?: NodeJS.Timeout }
interface Conn {
  id: number; ws: WebSocket; name: string; cls: HeroClass; room: Room | null;
  x: number; y: number; dir: number; moving: boolean; lastAttack: number;
}

const rooms = new Map<string, Room>();
let nextConn = 1;
const uid = () => Math.random().toString(36).slice(2, 10);
const zero = (): Purse => ({ gold: 0, silver: 0, copper: 0 });

// ---------- persistence ----------

const roomFile = (code: string) => path.join(DATA, `${code}.json`);

function loadRoom(code: string): Room {
  let room = rooms.get(code);
  if (room) return room;
  let data: RoomData = {
    code, sprint: 1, phase: 'gather', gm: '', cards: [], actions: [], xp: {},
    topicOrder: [], topicIndex: 0, archive: [],
  };
  try {
    data = { ...data, ...JSON.parse(fs.readFileSync(roomFile(code), 'utf8')) };
  } catch { /* a new realm */ }
  room = { ...data, conns: new Map() };
  rooms.set(code, room);
  return room;
}

function saveRoom(room: Room) {
  clearTimeout(room.saveTimer);
  room.saveTimer = setTimeout(() => {
    const { conns: _c, saveTimer: _s, ...data } = room;
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFile(roomFile(room.code), JSON.stringify(data), () => {});
  }, 500);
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

function coinsLeft(room: Room, name: string): Purse {
  const left = { ...COIN_LIMIT };
  for (const card of room.cards) {
    const v = card.votes[name];
    if (v) for (const c of COINS) left[c] -= v[c];
  }
  return left;
}

function view(room: Room, conn: Conn): RoomView {
  const reveal = room.phase !== 'gather';
  const showVotes = room.phase === 'adventure' || room.phase === 'chronicle';
  const online = [...room.conns.values()];
  return {
    code: room.code,
    sprint: room.sprint,
    phase: room.phase,
    gm: room.gm,
    gmOnline: online.some((c) => c.name === room.gm),
    players: online.map((c) => ({ id: c.id, name: c.name, cls: c.cls, xp: room.xp[c.name] ?? 0, level: levelOf(room.xp[c.name] ?? 0) })),
    cards: room.cards.map((card) => {
      const mine = card.author === conn.name;
      return {
        id: card.id, kind: card.kind, mine,
        text: reveal || mine ? card.text : null,
        my: card.votes[conn.name] ?? zero(),
        coins: showVotes ? totals(card) : null,
        score: showVotes ? scoreOf(card) : null,
        hp: card.hp, maxHp: card.maxHp, slain: card.slain, accepted: card.accepted, cheers: card.cheers,
      };
    }),
    actions: room.actions.map(({ by: _by, ...a }) => a),
    topicOrder: room.phase === 'adventure' ? room.topicOrder : [],
    topicId: room.phase === 'adventure' ? room.topicOrder[room.topicIndex] ?? null : null,
    you: { id: conn.id, name: conn.name, left: coinsLeft(room, conn.name) },
  };
}

const send = (conn: Conn, msg: ServerMsg) => {
  if (conn.ws.readyState === conn.ws.OPEN) conn.ws.send(JSON.stringify(msg));
};
function sync(room: Room) {
  for (const c of room.conns.values()) send(c, { t: 'state', s: view(room, c) });
  saveRoom(room);
}
const fxAll = (room: Room, fx: Fx) => { for (const c of room.conns.values()) send(c, { t: 'fx', fx }); };

function addXp(room: Room, name: string, amount: number) {
  const before = levelOf(room.xp[name] ?? 0);
  room.xp[name] = Math.max(0, (room.xp[name] ?? 0) + amount);
  const after = levelOf(room.xp[name]);
  if (after > before) fxAll(room, { k: 'levelUp', name, level: after });
}
const xpToAllOnline = (room: Room, amount: number) => {
  for (const name of new Set([...room.conns.values()].map((c) => c.name))) addXp(room, name, amount);
};

// ---------- game rules ----------

const topicCard = (room: Room) => room.cards.find((c) => c.id === room.topicOrder[room.topicIndex]);

function prepareTopic(room: Room) {
  const card = topicCard(room);
  if (card?.kind === 'monster' && card.maxHp === undefined) {
    card.maxHp = 40 + scoreOf(card) * 8;
    card.hp = card.maxHp;
  }
}

function slay(room: Room, card: Card) {
  card.hp = 0;
  card.slain = true;
  xpToAllOnline(room, 20);
  fxAll(room, { k: 'slain', text: card.text });
}

function setPhase(room: Room, phase: Phase) {
  const from = room.phase;
  if (from === phase) return;
  if (phase === 'adventure' && (from === 'vote' || room.topicOrder.length === 0)) {
    if (from === 'vote') {
      for (const card of room.cards) {
        for (const [name, v] of Object.entries(card.votes)) addXp(room, name, 2 * (v.gold + v.silver + v.copper));
      }
    }
    room.topicOrder = [...room.cards]
      .sort((a, b) => scoreOf(b) - scoreOf(a) || a.created - b.created)
      .map((c) => c.id);
    room.topicIndex = 0;
  }
  room.phase = phase;
  if (phase === 'adventure') prepareTopic(room);
  fxAll(room, { k: 'phase', phase });
}

function newSprint(room: Room) {
  room.archive.push({
    sprint: room.sprint,
    endedAt: new Date().toISOString(),
    cards: room.cards.map((c) => ({ kind: c.kind, text: c.text, score: scoreOf(c), slain: c.slain })),
    actions: room.actions.filter((a) => a.done),
  });
  room.actions = room.actions.filter((a) => !a.done);
  room.cards = [];
  room.topicOrder = [];
  room.topicIndex = 0;
  room.sprint += 1;
  room.phase = 'gather';
  fxAll(room, { k: 'phase', phase: 'gather' });
}

const clean = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function handle(conn: Conn, msg: ClientMsg) {
  if (msg.t === 'join') {
    const code = clean(msg.room, 8).toUpperCase();
    const name = clean(msg.name, 16);
    if (!/^[A-Z0-9]{3,8}$/.test(code) || !name) return send(conn, { t: 'error', msg: 'A realm code (3–8 letters or digits) and a hero name are needed.' });
    leave(conn);
    const room = loadRoom(code);
    for (const other of room.conns.values()) {
      if (other.name === name) { other.room = null; room.conns.delete(other.id); other.ws.close(4000, 'Joined from elsewhere'); }
    }
    conn.name = name;
    conn.cls = CLASSES.includes(msg.cls) ? msg.cls : 'knight';
    conn.room = room;
    room.conns.set(conn.id, conn);
    if (!room.gm) room.gm = name;
    room.xp[name] ??= 0;
    return sync(room);
  }

  const room = conn.room;
  if (!room) return;
  const isGm = room.gm === conn.name;

  switch (msg.t) {
    case 'move':
      conn.x = Number(msg.x) || 0; conn.y = Number(msg.y) || 0;
      conn.dir = Number(msg.dir) | 0; conn.moving = !!msg.moving;
      return;

    case 'addCard': {
      const text = clean(msg.text, MAX_TEXT);
      if (room.phase !== 'gather' || !KINDS.includes(msg.kind) || !text || room.cards.length >= MAX_CARDS) return;
      room.cards.push({ id: uid(), kind: msg.kind, text, author: conn.name, votes: {}, created: Date.now(), cheers: 0 });
      if (room.cards.filter((c) => c.author === conn.name).length <= 8) addXp(room, conn.name, 10);
      fxAll(room, { k: 'card', kind: msg.kind });
      break;
    }
    case 'delCard': {
      const card = room.cards.find((c) => c.id === msg.id);
      if (!card || room.phase !== 'gather' || (card.author !== conn.name && !isGm)) return;
      room.cards = room.cards.filter((c) => c !== card);
      break;
    }
    case 'vote': {
      const card = room.cards.find((c) => c.id === msg.id);
      if (!card || room.phase !== 'vote' || !COINS.includes(msg.coin)) return;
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
      setPhase(room, msg.phase);
      break;
    case 'topic':
      if (!isGm || room.phase !== 'adventure') return;
      room.topicIndex = Math.max(0, Math.min(room.topicOrder.length - 1, room.topicIndex + (msg.d === 1 ? 1 : -1)));
      prepareTopic(room);
      break;
    case 'attack': {
      const card = topicCard(room);
      const now = Date.now();
      if (room.phase !== 'adventure' || !card || now - conn.lastAttack < 250) return;
      conn.lastAttack = now;
      if (card.kind === 'treasure') {
        card.cheers += 1;
        fxAll(room, { k: 'cheer', by: conn.id });
      } else if (card.kind === 'monster' && !card.slain && card.maxHp !== undefined) {
        // Blows alone can slay a monster; pledging a quest against it is optional and lands a heavy blow.
        const dmg = 3 + Math.floor(Math.random() * 4);
        const before = card.hp ?? card.maxHp;
        card.hp = Math.max(0, before - dmg);
        addXp(room, conn.name, 1);
        fxAll(room, { k: 'hit', by: conn.id, dmg: before - card.hp });
        if (card.hp <= 0) slay(room, card);
      } else return;
      break;
    }
    case 'addAction': {
      const text = clean(msg.text, MAX_TEXT);
      const owner = clean(msg.owner, 20);
      if (!text || !owner || room.actions.length >= MAX_CARDS) return;
      const card = room.cards.find((c) => c.id === msg.cardId);
      room.actions.push({ id: uid(), text, owner, by: conn.name, cardId: card?.id ?? null, done: false, sprint: room.sprint });
      addXp(room, conn.name, 5);
      fxAll(room, { k: 'quest' });
      if (card?.kind === 'quest') card.accepted = true;
      if (card?.kind === 'monster' && !card.slain && card.maxHp !== undefined) {
        const dmg = Math.ceil(card.maxHp * 0.35);
        card.hp = Math.max(0, (card.hp ?? card.maxHp) - dmg);
        fxAll(room, { k: 'hit', by: conn.id, dmg });
        if (card.hp <= 0) slay(room, card);
      }
      break;
    }
    case 'toggleAction': {
      const a = room.actions.find((x) => x.id === msg.id);
      if (!a) return;
      a.done = !a.done;
      const sign = a.done ? 1 : -1;
      if (a.owner in room.xp) addXp(room, a.owner, 50 * sign);
      else xpToAllOnline(room, 15 * sign);
      if (a.done) fxAll(room, { k: 'questDone', owner: a.owner });
      break;
    }
    case 'delAction': {
      const a = room.actions.find((x) => x.id === msg.id);
      if (!a || (a.by !== conn.name && a.owner !== conn.name && !isGm)) return;
      room.actions = room.actions.filter((x) => x !== a);
      break;
    }
    case 'newSprint':
      if (!isGm) return;
      newSprint(room);
      break;
    case 'claimGm':
      if ([...room.conns.values()].some((c) => c.name === room.gm)) return;
      room.gm = conn.name;
      break;
    case 'emote':
      return fxAll(room, { k: 'emote', by: conn.id, e: Number(msg.e) | 0 });
    default:
      return;
  }
  sync(room);
}

function leave(conn: Conn) {
  const room = conn.room;
  if (!room) return;
  conn.room = null;
  room.conns.delete(conn.id);
  sync(room);
}

// ---------- markdown export ----------

const HEADS: Record<CardKind, string> = {
  treasure: 'Treasures we found (what went well)',
  monster: 'Monsters we met (what went badly)',
  quest: 'Quests proposed (what we should start doing)',
};
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const pts = (n: number) => `${n} ${n === 1 ? 'pt' : 'pts'}`;

/** The whole realm as Markdown: the party, the current sprint, the quest log and every archived sprint. */
function exportMarkdown(room: Room): string {
  const reveal = room.phase !== 'gather';
  const showVotes = room.phase === 'adventure' || room.phase === 'chronicle';
  const out = [`# Retro Quest: realm ${room.code}`, '', `Exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Game Master: ${room.gm || 'none'}.`, ''];

  out.push('## The party', '', '| Hero | Class | Level | XP |', '| --- | --- | --- | --- |');
  const online = new Map([...room.conns.values()].map((c) => [c.name, c.cls]));
  for (const [name, xp] of Object.entries(room.xp).sort((a, b) => b[1] - a[1])) {
    out.push(`| ${name.replace(/\|/g, '\\|')} | ${online.get(name) ?? 'away'} | ${levelOf(xp)} | ${xp} |`);
  }

  const phaseName = { gather: 'Gather', vote: 'Tribute', adventure: 'Adventure', chronicle: 'Chronicle' }[room.phase];
  out.push('', `## Sprint ${room.sprint} (current, ${phaseName} phase)`);
  if (!reveal) out.push('', '_Cards are sealed until the Tribute phase, so only their number is shown._');
  else if (!showVotes) out.push('', '_Votes are secret until the Adventure phase._');
  for (const kind of KINDS) {
    const cards = room.cards.filter((c) => c.kind === kind).sort((a, b) => scoreOf(b) - scoreOf(a) || a.created - b.created);
    out.push('', `### ${HEADS[kind]}`, '');
    if (!cards.length) out.push('- (none)');
    else if (!reveal) out.push(`- ${cards.length} sealed`);
    else for (const card of cards) {
      const bits: string[] = [];
      if (showVotes) {
        const t = totals(card);
        const coins = COINS.filter((c) => t[c]).map((c) => `${t[c]} ${c}`).join(', ');
        bits.push(`${pts(scoreOf(card))}${coins ? `: ${coins}` : ''}`);
      }
      if (card.slain) bits.push('slain');
      if (card.accepted) bits.push('accepted');
      if (card.cheers) bits.push(`${card.cheers} cheers`);
      out.push(`- ${oneLine(card.text)}${bits.length ? ` (${bits.join('; ')})` : ''}`);
      for (const a of room.actions.filter((x) => x.cardId === card.id)) out.push(`  - Quest: ${oneLine(a.text)} — ${a.owner}${a.done ? ' (done)' : ''}`);
    }
  }

  out.push('', '## Quest log (actions)', '');
  if (!room.actions.length) out.push('- (none)');
  for (const a of room.actions) out.push(`- [${a.done ? 'x' : ' '}] ${oneLine(a.text)} — ${a.owner}${a.sprint < room.sprint ? ` (from sprint ${a.sprint})` : ''}`);

  for (const past of [...room.archive].reverse()) {
    out.push('', `## Sprint ${past.sprint} (ended ${past.endedAt.slice(0, 10)})`);
    for (const kind of KINDS) {
      const cards = past.cards.filter((c) => c.kind === kind).sort((a, b) => b.score - a.score);
      out.push('', `### ${HEADS[kind]}`, '');
      if (!cards.length) out.push('- (none)');
      for (const c of cards) out.push(`- ${oneLine(c.text)} (${pts(c.score)}${c.slain ? '; slain' : ''})`);
    }
    out.push('', '### Quests completed', '');
    if (!past.actions.length) out.push('- (none)');
    for (const a of past.actions) out.push(`- [x] ${oneLine(a.text)} — ${a.owner}`);
  }
  return out.join('\n') + '\n';
}

// ---------- http + websocket ----------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (urlPath === '/healthz') { res.writeHead(200).end('ok'); return; }
  const exp = /^\/export\/([A-Za-z0-9]{3,8})\.md$/.exec(urlPath);
  if (exp) {
    const code = exp[1].toUpperCase();
    if (!rooms.has(code) && !fs.existsSync(roomFile(code))) { res.writeHead(404).end('No such realm.'); return; }
    res.writeHead(200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `inline; filename="retro-quest-${code}.md"`,
      'Cache-Control': 'no-store',
    }).end(exportMarkdown(loadRoom(code)));
    return;
  }
  let file = path.normalize(path.join(DIST, urlPath));
  if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('Not built yet: run "npm run build" (or use "npm run dev").'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    }).end(buf);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });
wss.on('connection', (ws) => {
  const conn: Conn = { id: nextConn++, ws, name: '', cls: 'knight', room: null, x: 384, y: 360, dir: 0, moving: false, lastAttack: 0 };
  ws.on('message', (raw) => {
    try {
      handle(conn, JSON.parse(String(raw)) as ClientMsg);
    } catch (err) {
      console.error('bad message', err);
    }
  });
  ws.on('close', () => leave(conn));
  ws.on('error', () => leave(conn));
});

// Positions are relayed ten times a second; everything else is sent when it changes.
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.conns.size === 0) continue;
    const p = [...room.conns.values()].map((c) => [c.id, Math.round(c.x), Math.round(c.y), c.dir, c.moving ? 1 : 0] as [number, number, number, number, number]);
    for (const c of room.conns.values()) send(c, { t: 'pos', p });
  }
}, 100);

server.listen(PORT, () => console.log(`Retro Quest is listening on http://localhost:${PORT}`));
