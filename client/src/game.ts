import type { CardKind, CardView, Fx, HeroClass } from '../../shared/types';
import { G } from './state';
import { groupsOf, unrevealed } from './ui';
import { footstep, sfx } from './audio';
import { INK, blit, disc, drawChest, drawGrave, drawHero, drawMonster, drawScroll, hash } from './sprites';
import {
  BOSS, CHIMNEY, FLAMES, MH, MW, SIGNS, SPAWN, T, WATER, blocked, boardPin, buildProps, findPath, renderMap, slotPos, zoneAt,
  type Prop, type Zone,
} from './world';

const SPEED = 118;
const EMOTES = ['👍', '❤️', '😂', '❓'];
/** How far above the ground the current topic's sprite reaches, so its card can float over it. */
const TOPIC_HEIGHT: Record<CardKind, number> = { monster: 62, treasure: 48, quest: 48 };
const BOSS_SIZE = 3.5;
/** A monster pack faces the party as one bigger boss. */
const bossSize = (members: number) => BOSS_SIZE + Math.min(2, members) * 0.5;
/** How many cards stand in the arena with the topic. */
let topicMembers = 0;
const topicHeight = (kind: CardKind) => TOPIC_HEIGHT[kind] + (kind === 'monster' ? (bossSize(topicMembers) - BOSS_SIZE) * 16 : 0);

interface Remote { x: number; y: number; tx: number; ty: number; dir: number; moving: boolean; swing: number }
interface Floater { x: number; y: number; text: string; colour: string; life: number }
interface Particle { x: number; y: number; vx: number; vy: number; colour: string; life: number; float?: boolean }
interface Attack { cls: HeroClass; x0: number; y0: number; t: number; dur: number; dmg: number }
interface Mark { cls: HeroClass; life: number; flip: number }

export const hooks = {
  onZone: (_zone: Zone | null) => {},
  onInteract: (_zone: Zone) => {},
  toast: (_msg: string) => {},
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
const keys = new Set<string>();
let canvas: HTMLCanvasElement;
let g: CanvasRenderingContext2D;
let map: HTMLCanvasElement;
let props: Prop[] = [];
let topicEl: HTMLElement | null = null;
let scale = 3;
let camX = 0, camY = 0, ox = 0, oy = 0;
let zone: Zone | null = null;
let shake = 0, flash = 0, lastAttack = 0, lastSent = '';
let clock = 0;
/** Where the mouse is over the game, in screen pixels. */
let mouse: { x: number; y: number } | null = null;

const TARGET = { x: BOSS.x, y: BOSS.y - 26 };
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
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
};

export function start(el: HTMLCanvasElement) {
  canvas = el;
  g = canvas.getContext('2d')!;
  props = buildProps();
  map = renderMap(props);
  topicEl = document.getElementById('topic');
  resize();
  addEventListener('resize', resize);

  addEventListener('keydown', (e) => {
    if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    // The key opens a board and focuses its text box; stop it from also typing into that box.
    if (k === 'e' || k === 'enter') { e.preventDefault(); interact(); }
    if (k === ' ') { e.preventDefault(); attack(); }
    if (k >= '1' && k <= '4') G.send({ t: 'emote', e: Number(k) - 1 });
    if (k.startsWith('arrow')) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointermove', (e) => { mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null; });
  canvas.addEventListener('pointerleave', () => { mouse = null; });
  canvas.addEventListener('pointerdown', (e) => {
    const wx = e.clientX / scale + camX, wy = e.clientY / scale + camY;
    if (G.room?.phase === 'adventure' && Math.hypot(wx - BOSS.x, wy - (BOSS.y - 20)) < 34 && nearBoss()) return attack();
    me.path = findPath(me.x, me.y, wx, wy);
  });

  setInterval(() => {
    const msg = { t: 'move' as const, x: Math.round(me.x), y: Math.round(me.y), dir: me.dir, moving: me.moving };
    const key = JSON.stringify(msg);
    if (key !== lastSent) { lastSent = key; G.send(msg); }
  }, 100);

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    update(dt);
    render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Sends the hero walking to a tile; also handy from the browser console and in tests. */
export function walkTo(tx: number, ty: number) {
  me.path = findPath(me.x, me.y, tx * T + 8, ty * T + 8);
  return me.path.length;
}
export const arrived = () => me.path.length === 0 && !me.moving;
/** The place the hero is standing in, if any. */
export const currentZone = () => zone;

/** Forces the next position report to be sent (after a reconnect). */
export const resendPosition = () => { lastSent = ''; };

function resize() {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  scale = Math.max(2, Math.min(4, Math.floor(Math.min(innerWidth / 400, innerHeight / 250))));
}

const nearBoss = () => Math.hypot(me.x - BOSS.x, me.y - BOSS.y) < 72;

export function interact() {
  if (zone && zone.id !== 'arena') hooks.onInteract(zone);
  else if (zone?.id === 'arena') attack();
}

export function attack() {
  const room = G.room;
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
    if (r) { r.tx = x; r.ty = y; r.dir = dir; r.moving = !!moving; }
    else remotes.set(id, { x, y, tx: x, ty: y, dir, moving: !!moving, swing: 0 });
  }
  for (const id of remotes.keys()) if (!seen.has(id)) remotes.delete(id);
}

const heroPos = (id: number) => (id === G.room?.you.id ? me : remotes.get(id));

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
      attacks.push({ cls, x0: hero?.x ?? BOSS.x, y0: (hero?.y ?? BOSS.y + 50) - 14, t: 0, dur: ATTACK_TIME[cls], dmg: fx.dmg });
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
  }
}

function land(a: Attack) {
  const hit = IMPACT[a.cls];
  burst(TARGET.x, TARGET.y, hit.colours, hit.n, hit.power);
  marks.push({ cls: a.cls, life: 0.22, flip: Math.random() < 0.5 ? 1 : -1 });
  floaters.push({ x: BOSS.x + (Math.random() * 30 - 15), y: BOSS.y - 30, text: `-${a.dmg}`, colour: '#ffec70', life: 0.9 });
  shake = Math.max(shake, a.cls === 'mage' ? 0.22 : 0.12);
  flash = 0.08;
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

function update(dt: number) {
  let dx = 0, dy = 0;
  if (!typing()) {
    if (keys.has('arrowleft') || keys.has('a')) dx -= 1;
    if (keys.has('arrowright') || keys.has('d')) dx += 1;
    if (keys.has('arrowup') || keys.has('w')) dy -= 1;
    if (keys.has('arrowdown') || keys.has('s')) dy += 1;
  }
  if (dx || dy) me.path = [];
  else if (me.path.length) {
    const [wx, wy] = me.path[0];
    const d = Math.hypot(wx - me.x, wy - me.y);
    if (d < 1.5) me.path.shift();
    else { dx = (wx - me.x) / d; dy = (wy - me.y) / d; }
  }
  me.moving = !!(dx || dy);
  if (me.moving) {
    const len = Math.hypot(dx, dy), step = SPEED * dt;
    const nx = me.x + (dx / len) * step, ny = me.y + (dy / len) * step;
    let moved = false;
    if (!blocked(nx, me.y)) { me.x = nx; moved = true; }
    if (!blocked(me.x, ny)) { me.y = ny; moved = true; }
    if (!moved) me.path = [];
    me.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 2) : dy < 0 ? 3 : 0;
  }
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
  for (const m of marks) m.life -= dt;
  for (let i = marks.length - 1; i >= 0; i--) if (marks[i].life <= 0) marks.splice(i, 1);
  for (const f of floaters) { f.y -= 18 * dt; f.life -= dt; }
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; if (!p.float) p.vy += 160 * dt; p.life -= dt; }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].life <= 0) floaters.splice(i, 1);
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
  for (const [id, e] of emotes) { e.life -= dt; if (e.life <= 0) emotes.delete(id); }
  shake = Math.max(0, shake - dt);
  flash = Math.max(0, flash - dt);

  const z = zoneAt(me.x, me.y);
  if (z !== zone) { zone = z; hooks.onZone(z); }
}

function flame(x: number, y: number, big: boolean) {
  const flick = Math.floor(clock * 9 + x) % 3;
  const s = big ? 1 : 0.6;
  disc(g, x, y - 4 * s - flick, 4.5 * s, 6 * s + flick, '#e8501c');
  disc(g, x, y - 3 * s, 3 * s, 4 * s + flick * 0.5, '#ffb02e');
  disc(g, x, y - 2 * s, 1.5 * s, 2 * s, '#fff2a0');
  if (Math.random() < 0.08) particles.push({ x: x + Math.random() * 4 - 2, y: y - 8, vx: Math.random() * 6 - 3, vy: -18, colour: '#ffb02e', life: 0.7, float: true });
}

const rect = (colour: string, x: number, y: number, w: number, h: number) => { g.fillStyle = colour; g.fillRect(Math.round(x), Math.round(y), w, h); };
/** Someone else's card in the gather: drawn greyed and ghostly, with a little padlock at (lx, ly) when given. */
const veiled = (on: boolean, draw: () => void, lx?: number, ly?: number) => () => {
  if (!on) { draw(); return; }
  g.save();
  g.filter = 'grayscale(1)';
  g.globalAlpha = 0.55;
  draw();
  g.restore();
  if (lx === undefined || ly === undefined) return;
  rect(INK, lx - 1, ly - 1, 7, 9);
  rect('#c9c2b4', lx, ly, 5, 3); rect(INK, lx + 1, ly + 1, 3, 2);
  rect('#c9c2b4', lx, ly + 3, 5, 4); rect(INK, lx + 2, ly + 4, 1, 2);
};

/** Each class attacks in its own way: a sword wave, a fireball, an arrow, thrown daggers or a pillar of light. */
function drawAttack(a: Attack) {
  const p = Math.min(1, a.t / a.dur);
  const dx = TARGET.x - a.x0, dy = TARGET.y - a.y0;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const x = a.x0 + dx * p, y = a.y0 + dy * p;
  switch (a.cls) {
    case 'mage': {
      const ay = y - Math.sin(p * Math.PI) * 10;
      disc(g, x, ay, 5, 5, '#d0342c'); disc(g, x, ay, 4, 4, '#ff7a1a'); disc(g, x + ux, ay + uy, 2, 2, '#ffe14a');
      particles.push({ x: x - ux * 4 + Math.random() * 4 - 2, y: ay - uy * 4 + Math.random() * 4 - 2, vx: -ux * 20, vy: -uy * 20 - 10, colour: Math.random() < 0.5 ? '#ff7a1a' : '#ffb02e', life: 0.3, float: true });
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
      const w = Math.round(4 + 10 * Math.sin(p * Math.PI));
      g.globalAlpha = 0.35; rect('#fff6c0', TARGET.x - w, TARGET.y - 150, w * 2, 176);
      g.globalAlpha = 0.75; rect('#ffe680', TARGET.x - w / 2, TARGET.y - 150, w, 176);
      g.globalAlpha = 1; rect('#ffffff', TARGET.x - 1, TARGET.y - 150, 2, 176);
      disc(g, a.x0, a.y0 - 16, 3 + p * 3, 3 + p * 3, 'rgba(255,246,192,.7)');
      if (Math.random() < 0.6) particles.push({ x: TARGET.x + Math.random() * 30 - 15, y: TARGET.y - Math.random() * 60, vx: 0, vy: 30, colour: '#ffd54a', life: 0.4, float: true });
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
      rect(col, TARGET.x + k, TARGET.y + k * 0.8 * m.flip, 2, 2);
      if (m.cls === 'rogue') rect(col, TARGET.x + k, TARGET.y - k * 0.8 * m.flip, 2, 2);
    }
  } else if (m.cls === 'mage') {
    const r = 6 + (0.22 - m.life) * 60;
    disc(g, TARGET.x, TARGET.y, r, r, 'rgba(255,122,26,.55)'); disc(g, TARGET.x, TARGET.y, r * 0.55, r * 0.55, 'rgba(255,225,74,.8)');
  } else if (m.cls === 'cleric') {
    const r = 4 + (0.22 - m.life) * 70;
    rect('#fff6c0', TARGET.x - r, TARGET.y - 1, r * 2, 2); rect('#fff6c0', TARGET.x - 1, TARGET.y - r, 2, r * 2);
  } else {
    rect('#8a5a2e', TARGET.x - 1, TARGET.y - 6, 1, 7); rect('#d0453a', TARGET.x - 2, TARGET.y - 8, 3, 2);
  }
  g.globalAlpha = 1;
}

/** A wooden signpost, lettered in screen pixels so the words stay sharp. */
function drawSign(sign: { x: number; y: number; title: string; sub: string }) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  const s = scale;
  const tf = 4 * s, sf = Math.max(11, 3 * s + 3);
  const titleFont = `${tf}px "Press Start 2P", monospace`, subFont = `bold ${sf}px ui-monospace, Menlo, Consolas, monospace`;
  g.font = titleFont;
  const tw = g.measureText(sign.title).width;
  g.font = subFont;
  const sw = g.measureText(sign.sub).width;
  const w = Math.ceil(Math.max(tw, sw)) + 10 * s, h = tf + sf + 8 * s, legs = 5 * s;
  const bx = Math.round(sign.x * s + ox), by = Math.round(sign.y * s + oy);
  const x = bx - Math.round(w / 2), y = by - legs - h;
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

function render() {
  const room = G.room;
  const vw = canvas.width / scale, vh = canvas.height / scale;
  const mapW = MW * T, mapH = MH * T;
  camX = vw >= mapW ? (mapW - vw) / 2 : Math.max(0, Math.min(mapW - vw, me.x - vw / 2));
  camY = vh >= mapH ? (mapH - vh) / 2 : Math.max(0, Math.min(mapH - vh, me.y - 8 - vh / 2));
  // In the arena, lift the view so the topic card has room above whatever stands there.
  const facing = room?.cards.find((c) => c.id === room.topicId);
  topicMembers = facing ? room!.cards.filter((c) => c.parentId === facing.id).length : 0;
  if (facing && topicEl && vh < mapH && Math.hypot(me.x - BOSS.x, me.y - BOSS.y) < 130) {
    const want = BOSS.y - topicHeight(facing.kind) - (topicEl.offsetHeight + 24) / scale;
    camY = Math.max(0, Math.min(camY, Math.max(want, me.y + 12 - vh)));
  }
  const sx = shake > 0 ? (Math.random() - 0.5) * 4 : 0, sy = shake > 0 ? (Math.random() - 0.5) * 4 : 0;
  ox = Math.round((-camX + sx) * scale);
  oy = Math.round((-camY + sy) * scale);

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#2f6f3a';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(scale, 0, 0, scale, ox, oy);
  g.imageSmoothingEnabled = false;
  g.drawImage(map, 0, 0);

  // water glints, the campfire and the lair's torches
  g.fillStyle = 'rgba(255,255,255,.55)';
  for (const [tx, ty] of WATER) {
    const phase = Math.floor(clock * 2 + tx * 3 + ty * 5) % 5;
    if (phase < 4) g.fillRect(tx * T + 2 + phase * 3, ty * T + 5 + ((tx + ty) % 3) * 3, 3, 1);
  }
  if (Math.random() < 0.05) particles.push({ x: CHIMNEY.x + Math.random() * 6, y: CHIMNEY.y, vx: 3 + Math.random() * 4, vy: -12, colour: Math.random() < 0.5 ? '#f0ece4' : '#d6d0c8', life: 1.6, float: true });

  const sprites: Sprite[] = [];
  const labels: { x: number; y: number; text: string; colour: string }[] = [];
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

  for (const p of props) {
    if (p.x < camX - 24 || p.x > camX + vw + 24 || p.y < camY - 4 || p.y > camY + vh + 52) continue;
    sprites.push({ y: p.y, draw: () => blit(g, p.img, p.x, p.y) });
  }
  for (const sign of SIGNS) sprites.push({ y: sign.y, draw: () => drawSign(sign) });
  for (const f of FLAMES) sprites.push({ y: f.sort, draw: () => flame(f.x, f.y, f.big) });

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
        if (card.kind === 'treasure') sprites.push({ y: my, draw: veiled(veil, () => drawChest(g, mx, my, true, 0.75)) });
        else if (card.slain) sprites.push({ y: my, draw: veiled(veil, () => drawGrave(g, mx, my, 0.75)) });
        else sprites.push({ y: my, draw: veiled(veil, () => drawMonster(g, m.id, mx, my - (Math.floor(clock * 3 + i + k + 1) % 2), 1)) });
      });
      if (card.kind === 'treasure') {
        sprites.push({ y, draw: veiled(veil, () => drawChest(g, x, y, true), x + 7, y - 14) });
      } else if (card.slain) {
        sprites.push({ y, draw: veiled(veil, () => drawGrave(g, x, y)) });
      } else {
        const bob = Math.floor(clock * 3 + i) % 2;
        sprites.push({ y, draw: veiled(veil, () => drawMonster(g, card.id, x, y - bob, 1.5), x + 9, y - 22) });
      }
      considerTip(card, x, y, 13, tip);
    }
    // notes pinned to the quest board
    sprites.push({
      y: BOARD_PIN_Y,
      draw: () => {
        for (const [px, py, accepted, extra, veil] of pins) veiled(veil, () => {
          // a company of quests is a little stack of notes
          for (let k = extra; k > 0; k--) { rect(INK, px - 1 + k, py - 1 - k, 7, 8); rect('#efe2bd', px + k, py - k, 5, 6); }
          rect(INK, px - 1, py - 1, 7, 8); rect('#fff6dc', px, py, 5, 6); rect('#b9a37a', px + 1, py + 2, 3, 1); rect('#b9a37a', px + 1, py + 4, 2, 1);
          rect(accepted ? '#2f8a3a' : '#c0392b', px + 2, py - 1, 1, 2);
        })();
      },
    });

    if (topic) {
      const card = topic;
      const bob = Math.floor(clock * 2.5) % 2;
      sprites.push({
        y: BOSS.y,
        draw: () => {
          if (card.kind === 'monster') {
            if (card.slain) drawGrave(g, BOSS.x, BOSS.y, 3);
            else drawMonster(g, card.id, BOSS.x, BOSS.y - bob * 2, bossSize(topicMembers), flash > 0 ? 'flash' : 'normal');
          } else if (card.kind === 'treasure') {
            drawChest(g, BOSS.x, BOSS.y, true, 3);
            if (Math.random() < 0.15) particles.push({ x: BOSS.x + (Math.random() * 30 - 15), y: BOSS.y - 26, vx: 0, vy: -40, colour: '#fff2a0', life: 0.6, float: true });
          } else {
            drawScroll(g, BOSS.x, BOSS.y - bob, 3);
          }
        },
      });
    }

    for (const p of room.players) {
      const pos = heroPos(p.id);
      if (!pos) continue;
      const { x, y, dir, moving, swing } = pos;
      const hop = swing > 0 && topic?.kind === 'treasure' ? Math.round(Math.sin((swing / 0.3) * Math.PI) * 5) : 0;
      const seed = hash(p.name);
      sprites.push({ y, draw: () => drawHero(g, x, y - hop, p.cls, dir, moving, clock + p.id, swing > 0, seed) });
      labels.push({ x, y: y - 31, text: `${p.name} Lv${p.level}`, colour: p.id === room.you.id ? '#ffec70' : p.name === room.gm ? '#9ad8ff' : '#ffffff' });
      const em = emotes.get(p.id);
      if (em) labels.push({ x, y: y - 41, text: EMOTES[em.e] ?? '❓', colour: '#ffffff' });
    }
  }

  sprites.sort((a, b) => a.y - b.y);
  for (const s of sprites) s.draw();
  // butterflies drift over the meadow
  BUTTERFLIES.forEach((b, i) => {
    const bx = b.x + Math.sin(clock * 0.5 + i * 2) * 26 + Math.sin(clock * 1.7 + i) * 6, by = b.y + Math.cos(clock * 0.4 + i * 3) * 16 + Math.sin(clock * 2.3 + i) * 4;
    const w = Math.floor(clock * 10 + i) % 2 ? 2 : 1;
    rect(b.colour, bx - w, by, w, 2); rect(b.colour, bx + 1, by, w, 2); rect(INK, bx, by, 1, 2);
  });
  for (const a of attacks) drawAttack(a);
  for (const m of marks) drawMark(m);
  for (const p of particles) { g.fillStyle = p.colour; g.fillRect(Math.round(p.x), Math.round(p.y), 2, 2); }

  // text is drawn in screen space so it stays crisp
  g.setTransform(1, 0, 0, 1, 0, 0);
  const fontPx = scale * 4;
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
  for (const l of labels) text(l.text, l.x, l.y, l.colour);
  for (const f of floaters) { g.globalAlpha = Math.min(1, f.life * 2); text(f.text, f.x, f.y, f.colour); }
  g.globalAlpha = 1;

  if (tip) drawTip(tip);
  placeTopicCard(topic);
}

const BOARD_PIN_Y = 25 * T + 31.5;
const BUTTERFLIES = [[250, 330, '#ffd54a'], [130, 250, '#ffffff'], [470, 400, '#ff9ec0'], [560, 300, '#9ad8ff'], [300, 120, '#ffd54a'], [640, 470, '#ffffff'], [420, 110, '#c58cff']]
  .map(([x, y, colour]) => ({ x: x as number, y: y as number, colour: colour as string }));

/** Keeps the topic card floating just above whatever stands in the arena. */
function placeTopicCard(topic: CardView | undefined) {
  if (!topicEl || !topic || topicEl.hidden) return;
  const w = topicEl.offsetWidth, h = topicEl.offsetHeight;
  const x = BOSS.x * scale + ox, y = (BOSS.y - topicHeight(topic.kind)) * scale + oy;
  const left = Math.max(w / 2 + 8, Math.min(innerWidth - w / 2 - 8, x));
  const top = Math.max(h + 8, Math.min(innerHeight - 8, y));
  topicEl.style.left = `${Math.round(left)}px`;
  topicEl.style.top = `${Math.round(top)}px`;
  topicEl.classList.toggle('adrift', Math.abs(left - x) > 4 || Math.abs(top - y) > 4);
}

function drawTip(tip: { x: number; y: number; text: string }) {
  g.font = `${12 + scale}px ui-monospace, Menlo, Consolas, monospace`;
  const maxW = 280;
  const lines: string[] = [];
  let line = '';
  for (const word of tip.text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > maxW && line) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  if (lines.length > 6) { lines.length = 6; lines[5] += '…'; }
  const lh = 16 + scale;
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
