import type { CardKind, CardView, Fx, HeroClass } from '../../shared/types';
import { G } from './state';
import { sfx } from './audio';
import { drawChest, drawGrave, drawHero, drawMonster, drawScroll } from './sprites';
import { BOSS, FIRE, MH, MW, SPAWN, T, blocked, boardPin, findPath, isWater, renderMap, slotPos, zoneAt, type Zone } from './world';

const SPEED = 78;
const EMOTES = ['👍', '❤️', '😂', '❓'];

interface Remote { x: number; y: number; tx: number; ty: number; dir: number; moving: boolean; swing: number }
interface Floater { x: number; y: number; text: string; colour: string; life: number }
interface Particle { x: number; y: number; vx: number; vy: number; colour: string; life: number }

export const hooks = {
  onZone: (_zone: Zone | null) => {},
  onInteract: (_zone: Zone) => {},
  toast: (_msg: string) => {},
};

const me = { x: SPAWN.x + (Math.random() * 40 - 20), y: SPAWN.y + Math.random() * 12, dir: 0, moving: false, swing: 0, path: [] as [number, number][] };
const remotes = new Map<number, Remote>();
const emotes = new Map<number, { e: number; life: number }>();
const floaters: Floater[] = [];
const particles: Particle[] = [];
const keys = new Set<string>();
let canvas: HTMLCanvasElement;
let g: CanvasRenderingContext2D;
let map: HTMLCanvasElement;
let scale = 3;
let camX = 0, camY = 0;
let zone: Zone | null = null;
let shake = 0, flash = 0, lastAttack = 0, lastSent = '';
let clock = 0;

const typing = () => {
  const el = document.activeElement;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
};

export function start(el: HTMLCanvasElement) {
  canvas = el;
  g = canvas.getContext('2d')!;
  map = renderMap();
  resize();
  addEventListener('resize', resize);

  addEventListener('keydown', (e) => {
    if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (k === 'e' || k === 'enter') interact();
    if (k === ' ') { e.preventDefault(); attack(); }
    if (k >= '1' && k <= '4') G.send({ t: 'emote', e: Number(k) - 1 });
    if (k.startsWith('arrow')) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointerdown', (e) => {
    const wx = e.clientX / scale + camX, wy = e.clientY / scale + camY;
    if (G.room?.phase === 'adventure' && Math.hypot(wx - BOSS.x, wy - (BOSS.y - 16)) < 30 && nearBoss()) return attack();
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

/** Forces the next position report to be sent (after a reconnect). */
export const resendPosition = () => { lastSent = ''; };

function resize() {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  scale = Math.max(2, Math.min(4, Math.floor(Math.min(innerWidth / 400, innerHeight / 250))));
}

const nearBoss = () => Math.hypot(me.x - BOSS.x, me.y - BOSS.y) < 64;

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
  me.swing = 0.25;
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
      if (hero && fx.by !== G.room?.you.id) (hero as Remote).swing = 0.25;
      if (fx.dmg > 0) {
        floaters.push({ x: BOSS.x + (Math.random() * 24 - 12), y: BOSS.y - 44, text: `-${fx.dmg}`, colour: '#ffec70', life: 0.9 });
        burst(BOSS.x, BOSS.y - 20, ['#ffffff', '#ffec70'], 5, 40);
        shake = 0.15; flash = 0.08;
        sfx.hit();
      } else {
        sfx.clang();
      }
      if (fx.blocked && Math.random() < 0.34) floaters.push({ x: BOSS.x, y: BOSS.y - 58, text: 'It heals! Pledge a quest!', colour: '#ff8a8a', life: 1.6 });
      break;
    }
    case 'slain':
      burst(BOSS.x, BOSS.y - 20, ['#ffec70', '#ff8a8a', '#ffffff', '#a45ee0'], 60, 110);
      floaters.push({ x: BOSS.x, y: BOSS.y - 50, text: 'SLAIN!', colour: '#ffec70', life: 2 });
      shake = 0.5;
      sfx.slain();
      break;
    case 'cheer': {
      burst(BOSS.x, BOSS.y - 16, ['#ffd54a', '#fff2a0', '#ffffff'], 8, 70);
      const hero = heroPos(fx.by);
      if (hero) floaters.push({ x: hero.x, y: hero.y - 20, text: 'Huzzah!', colour: '#ffd54a', life: 0.8 });
      sfx.cheer();
      break;
    }
    case 'emote':
      emotes.set(fx.by, { e: fx.e, life: 2.2 });
      sfx.emote();
      break;
  }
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
  for (const f of floaters) { f.y -= 18 * dt; f.life -= dt; }
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 160 * dt; p.life -= dt; }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].life <= 0) floaters.splice(i, 1);
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
  for (const [id, e] of emotes) { e.life -= dt; if (e.life <= 0) emotes.delete(id); }
  shake = Math.max(0, shake - dt);
  flash = Math.max(0, flash - dt);

  const z = zoneAt(me.x, me.y);
  if (z !== zone) { zone = z; hooks.onZone(z); }
}

interface Sprite { y: number; draw: () => void }

function render() {
  const room = G.room;
  const vw = canvas.width / scale, vh = canvas.height / scale;
  const mapW = MW * T, mapH = MH * T;
  camX = vw >= mapW ? (mapW - vw) / 2 : Math.max(0, Math.min(mapW - vw, me.x - vw / 2));
  camY = vh >= mapH ? (mapH - vh) / 2 : Math.max(0, Math.min(mapH - vh, me.y - 8 - vh / 2));
  const sx = shake > 0 ? (Math.random() - 0.5) * 4 : 0, sy = shake > 0 ? (Math.random() - 0.5) * 4 : 0;
  const ox = Math.round((-camX + sx) * scale), oy = Math.round((-camY + sy) * scale);

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#12301a';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(scale, 0, 0, scale, ox, oy);
  g.imageSmoothingEnabled = false;
  g.drawImage(map, 0, 0);

  // water glints and the campfire
  g.fillStyle = 'rgba(255,255,255,.5)';
  for (let ty = 4; ty <= 14; ty++) {
    for (let tx = 2; tx <= 4; tx++) {
      if (!isWater(tx, ty)) continue;
      const phase = Math.floor(clock * 2 + tx * 3 + ty * 5) % 4;
      g.fillRect(tx * T + 2 + phase * 3, ty * T + 4 + ((tx + ty) % 3) * 4, 3, 1);
    }
  }
  const fx0 = FIRE.x * T, fy0 = FIRE.y * T, flick = Math.floor(clock * 8) % 3;
  g.fillStyle = '#e8501c'; g.fillRect(fx0 + 4, fy0 + 4 - flick, 8, 7 + flick);
  g.fillStyle = '#ffb02e'; g.fillRect(fx0 + 5 + (flick % 2), fy0 + 6 - flick, 5, 5 + flick);
  g.fillStyle = '#fff2a0'; g.fillRect(fx0 + 7, fy0 + 8, 2, 3);

  const sprites: Sprite[] = [];
  const labels: { x: number; y: number; text: string; colour: string }[] = [];
  let tip: { x: number; y: number; text: string } | null = null;
  let tipDist = 20;
  const considerTip = (card: CardView, x: number, y: number) => {
    const d = Math.hypot(me.x - x, me.y - y);
    if (card.text && d < tipDist) { tipDist = d; tip = { x, y: y - 16, text: card.text }; }
  };

  if (room) {
    const count: Record<CardKind, number> = { treasure: 0, monster: 0, quest: 0 };
    const topic = room.cards.find((c) => c.id === room.topicId);
    for (const card of room.cards) {
      const i = count[card.kind]++;
      if (card.kind === 'quest') {
        const [bx, by] = boardPin(i);
        drawScroll(g, bx + 3, by + 10, card.id === room.topicId ? 0 : 0.7);
        continue;
      }
      if (card === topic) continue;
      const [x, y] = slotPos(card.kind, i);
      const sealed = card.text === null;
      if (card.kind === 'treasure') {
        sprites.push({ y, draw: () => drawChest(g, x, y, !sealed) });
      } else if (card.slain) {
        sprites.push({ y, draw: () => drawGrave(g, x, y) });
      } else {
        const bob = Math.floor(clock * 3 + i) % 2;
        sprites.push({ y, draw: () => drawMonster(g, card.id, x, y - bob, 1, sealed ? 'shadow' : 'normal') });
      }
      considerTip(card, x, y);
    }

    if (topic) {
      const bob = Math.floor(clock * 2.5) % 2;
      sprites.push({
        y: BOSS.y,
        draw: () => {
          if (topic.kind === 'monster') {
            if (topic.slain) { g.save(); g.translate(BOSS.x, BOSS.y); g.scale(3, 3); drawGrave(g, 0, 0); g.restore(); }
            else drawMonster(g, topic.id, BOSS.x, BOSS.y - bob * 2, 4, flash > 0 ? 'flash' : 'normal');
          } else if (topic.kind === 'treasure') {
            drawChest(g, BOSS.x, BOSS.y, true, 3);
            if (Math.random() < 0.15) particles.push({ x: BOSS.x + (Math.random() * 30 - 15), y: BOSS.y - 22, vx: 0, vy: -40, colour: '#fff2a0', life: 0.6 });
          } else {
            drawScroll(g, BOSS.x, BOSS.y - bob, 3);
          }
        },
      });
      if (topic.kind === 'monster' && !topic.slain && topic.maxHp) {
        const w = 60, frac = (topic.hp ?? 0) / topic.maxHp;
        sprites.push({
          y: BOSS.y + 0.1,
          draw: () => {
            g.fillStyle = '#15121d'; g.fillRect(BOSS.x - w / 2 - 1, BOSS.y - 60, w + 2, 6);
            g.fillStyle = '#5a1f1f'; g.fillRect(BOSS.x - w / 2, BOSS.y - 59, w, 4);
            g.fillStyle = '#e05050'; g.fillRect(BOSS.x - w / 2, BOSS.y - 59, Math.round(w * frac), 4);
            g.fillStyle = '#ffffff'; g.fillRect(BOSS.x - w / 2 + Math.round(w * 0.3), BOSS.y - 60, 1, 6);
          },
        });
      }
    }

    const heroes: { id: number; x: number; y: number; dir: number; moving: boolean; swing: number; cls: HeroClass; name: string; level: number }[] = [];
    for (const p of room.players) {
      const pos = heroPos(p.id);
      if (pos) heroes.push({ ...p, x: pos.x, y: pos.y, dir: pos.dir, moving: pos.moving, swing: pos.swing });
    }
    for (const h of heroes) {
      sprites.push({ y: h.y, draw: () => drawHero(g, h.x, h.y, h.cls, h.dir, h.moving, clock + h.id, h.swing) });
      labels.push({ x: h.x, y: h.y - 20, text: `${h.name} Lv${h.level}`, colour: h.id === room.you.id ? '#ffec70' : h.name === room.gm ? '#9ad8ff' : '#ffffff' });
      const em = emotes.get(h.id);
      if (em) labels.push({ x: h.x, y: h.y - 30, text: EMOTES[em.e] ?? '❓', colour: '#ffffff' });
    }
  }

  sprites.sort((a, b) => a.y - b.y);
  for (const s of sprites) s.draw();
  for (const p of particles) { g.fillStyle = p.colour; g.fillRect(Math.round(p.x), Math.round(p.y), 2, 2); }

  // text is drawn in screen space so it stays crisp
  g.setTransform(1, 0, 0, 1, 0, 0);
  const fontPx = scale * 4;
  g.font = `${fontPx}px "Press Start 2P", monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  const text = (str: string, wx: number, wy: number, colour: string) => {
    const x = Math.round(wx * scale + ox), y = Math.round(wy * scale + oy);
    g.fillStyle = '#15121d';
    for (const [ax, ay] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) g.fillText(str, x + ax, y + ay);
    g.fillStyle = colour;
    g.fillText(str, x, y);
  };
  for (const l of labels) text(l.text, l.x, l.y, l.colour);
  for (const f of floaters) { g.globalAlpha = Math.min(1, f.life * 2); text(f.text, f.x, f.y, f.colour); }
  g.globalAlpha = 1;

  if (tip) drawTip(tip, ox, oy);
}

function drawTip(tip: { x: number; y: number; text: string }, ox: number, oy: number) {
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
  g.fillStyle = '#15121d'; g.fillRect(x - 3, y - 3, w + 6, h + 6);
  g.fillStyle = '#f4e6c0'; g.fillRect(x, y, w, h);
  g.fillStyle = '#2a1e12';
  g.textAlign = 'left';
  g.textBaseline = 'top';
  lines.forEach((l, i) => g.fillText(l, x + 10, y + 8 + i * lh));
}
