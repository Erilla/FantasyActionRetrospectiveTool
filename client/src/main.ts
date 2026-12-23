import '@fontsource/press-start-2p';
import './style.css';
import { ATTACK_NAME, CLASSES, closedIn, type ClientMsg, type HeroClass, type Phase, type ServerMsg } from '../../shared/types';
import { G } from './state';
import * as game from './game';
import * as ui from './ui';
import { sfx } from './audio';
import { heroSprite } from './sprites';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const nameInput = $<HTMLInputElement>('name');
const roomInput = $<HTMLInputElement>('room');

let cls = (localStorage.getItem('rq.cls') as HeroClass) || 'knight';
if (!CLASSES.includes(cls)) cls = 'knight';
const FIRST = ['Bram', 'Wren', 'Thorn', 'Elda', 'Finn', 'Mira', 'Oswin', 'Tilly', 'Garrick', 'Isolde', 'Pip', 'Rowan', 'Sable', 'Hale', 'Juniper', 'Corin', 'Maeve', 'Dunstan', 'Lark', 'Odette'];
const EPITHET = ['the Bold', 'the Wise', 'the Swift', 'the Merry', 'the Brave', 'the Sly', 'the Kind', 'the Stout', 'the Bright', 'the Quiet', 'the Lucky', 'the Keen'];
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
/** A random hero name that fits the 16-character limit. */
const randomName = () => { for (;;) { const n = `${pick(FIRST)} ${pick(EPITHET)}`; if (n.length <= 16) return n; } };
nameInput.value = localStorage.getItem('rq.name') ?? randomName();
$('reroll').addEventListener('click', () => { nameInput.value = randomName(); });
roomInput.value = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';

function renderClasses() {
  $('classes').replaceChildren(...CLASSES.map((c) => {
    const canvas = document.createElement('canvas');
    canvas.width = 22; canvas.height = 30;
    canvas.getContext('2d')!.drawImage(heroSprite(c, 0, 0, false, 9), 0, 0);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = c === cls ? 'on' : '';
    b.append(canvas, c);
    b.title = `${c}: ${ATTACK_NAME[c]}`;
    b.onclick = () => { cls = c; renderClasses(); };
    return b;
  }));
}
renderClasses();

/** This browser's secret, which keeps its heroes its own (see server/heroes.ts). It goes only in the join message. */
let token = localStorage.getItem('rq.token') ?? '';
if (!token) {
  // not crypto.randomUUID, which needs https
  token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem('rq.token', token);
}

let ws: WebSocket | null = null;
/**
 * The realm to be in, and return to when the connection drops. `create` founds it: it is sent once and then
 * cleared, so that reconnecting never makes a realm. `rolled` marks a code picked here and not by the player.
 */
let joined: { room: string; name: string; create?: boolean; rolled?: boolean } | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let started = false;
let lastPhase: Phase | null = null;

function connect() {
  clearTimeout(retry);
  if (!joined) return;
  ws?.close();
  const sock = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { if (sock === ws) { sendJoin(); game.resendPosition(); } };
  ws.onmessage = (e) => { if (sock === ws) onMessage(JSON.parse(e.data) as ServerMsg); };
  ws.onclose = (e) => {
    if (sock !== ws || !joined) return;
    setBusy(false);
    if (e.code === 4000) { ui.toast('This hero joined from another window.'); return; }
    if (started) ui.toast('Connection lost. Reconnecting…');
    retry = setTimeout(connect, 1500);
  };
}
function sendJoin() {
  if (!joined) return;
  G.send({ t: 'join', room: joined.room, name: joined.name, cls: (localStorage.getItem('rq.cls') as HeroClass) || cls, token, create: joined.create });
  joined.create = false;
}
G.send = (msg: ClientMsg) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); };

/** Bonuses can level up the whole party at once: those are announced together, with one fanfare. */
let risen: { name: string; level: number }[] = [];
function levelUp(name: string, level: number) {
  risen.push({ name, level });
  if (risen.length > 1) return;
  setTimeout(() => {
    const all = risen;
    risen = [];
    sfx.levelUp();
    if (all.length > 3) ui.toast(`${all.length} heroes levelled up!`);
    else for (const r of all) ui.toast(`${r.name} reached level ${r.level}!`);
  }, 60);
}

function onMessage(msg: ServerMsg) {
  switch (msg.t) {
    case 'state': {
      const first = !G.room;
      G.room = msg.s;
      if (first && !started) {
        started = true;
        history.replaceState(null, '', `?room=${msg.s.code}`);
        $('title').hidden = true;
        $('hud').hidden = false;
        game.start($<HTMLCanvasElement>('game'));
      }
      if (lastPhase && lastPhase !== msg.s.phase && (lastPhase === 'gather' || msg.s.phase === 'gather')) {
        // Start the board afresh for the new phase, and reopen it if the hero is standing in a place.
        ui.closePanel();
        ui.followZone(game.currentZone());
      }
      // Reaching the chronicle (or joining during it) opens the summary for everyone.
      const toChronicle = msg.s.phase === 'chronicle' && lastPhase !== 'chronicle';
      lastPhase = msg.s.phase;
      ui.update(msg.s);
      if (toChronicle) ui.openPanel('chronicle');
      break;
    }
    case 'pos':
      game.setPositions(msg.p);
      break;
    case 'error':
      ui.toast(msg.msg);
      break;
    case 'refused':
      onRefused(msg);
      break;
    case 'place':
      game.place(msg.x, msg.y);
      break;
    case 'fx': {
      const fx = msg.fx;
      game.onFx(fx);
      if (fx.k === 'coin') sfx.coin();
      if (fx.k === 'card') sfx.card();
      if (fx.k === 'quest') { sfx.quest(); ui.toast('A quest is pledged!'); }
      if (fx.k === 'questDone') { sfx.questDone(); ui.toast(`Quest complete! Glory to ${fx.owner || 'the party'}.`); }
      if (fx.k === 'levelUp') levelUp(fx.name, fx.level);
      if (fx.k === 'slain') ui.toast('The monster is slain!');
      if (fx.k === 'duelStart') ui.toast(`${fx.names[0]} and ${fx.names[1]} step into the Proving Grounds!`);
      if (fx.k === 'duelEnd') {
        const { win, lose } = fx;
        ui.toast(fx.how === 'closed' ? 'The Proving Grounds close for the gather: the duel is called off.' : !win ? 'Time! The duel is a draw.' : {
          ko: `${win} knocks out ${lose}! ${win} wins the duel!`,
          forfeit: `${lose} yields. ${win} wins the duel!`,
          left: `${lose} has fled the realm. ${win} wins the duel!`,
          time: `Time! ${win} wins the duel on hit points.`,
          closed: '',
        }[fx.how]);
      }
      if (fx.k === 'phase') {
        sfx.phase();
        // The bar and the Proving Grounds open once the gather is over, and shut if the party goes back to it (the arena opens for the adventure: see game.ts).
        const was = G.room?.phase;
        if (closedIn(was) && !closedIn(fx.phase)) setTimeout(() => ui.toast('The bar and the Proving Grounds are open!'), 400);
        if (!closedIn(was) && closedIn(fx.phase)) setTimeout(() => ui.toast('The bar and the Proving Grounds close for the gather.'), 400);
        ui.toast({ gather: 'Back to the gathering!', muster: 'All is revealed: muster the cards!', vote: 'Pay your tribute!', adventure: 'To the arena!', chronicle: 'The chronicle is written.' }[fx.phase]);
      }
      break;
    }
  }
}

game.hooks.onZone = (zone, spot, foe) => { ui.setPrompt(zone, spot, foe); ui.followZone(zone); };
// A duellist's keys go to the fight: close any board and let go of its text box.
game.hooks.onDuel = () => { ui.closePanel(); (document.activeElement as HTMLElement | null)?.blur?.(); };
game.hooks.onInteract = (zone) => { if (zone.id !== 'arena') ui.openPanel(zone.id); };
game.hooks.onOpen = (what) => ui.openPanel(what);
game.hooks.toast = ui.toast;
game.hooks.onLeaveRing = ui.askLeave;
game.hooks.onNearRing = ui.setNearRing;
ui.uiHooks.challenge = (to) => game.challenge(to);
$('prompt').addEventListener('click', () => game.interact());
ui.init();
Object.assign(window, { rq: { walkTo: game.walkTo, arrived: game.arrived, pos: game.myPos, room: () => G.room, arena: game.arenaStage } });

const LETTERS = [...'ABCDEFGHJKLMNPQRSTUVWXYZ'];
const rollCode = () => Array.from({ length: 5 }, () => pick(LETTERS)).join('');

type Refused = Extract<ServerMsg, { t: 'refused' }>;
const form = $<HTMLFormElement>('join');
const refusedBox = $('refused');
const foundButton = $<HTMLButtonElement>('found');

/** While an attempt to join is under way, a second one must not start (it could found two realms). */
function setBusy(busy: boolean) {
  form.querySelector<HTMLButtonElement>('button.primary')!.disabled = foundButton.disabled = busy;
}

function onRefused(msg: Refused) {
  // A code rolled here that turns out to be someone's realm: roll another.
  if (msg.why === 'taken' && joined?.rolled) {
    joined.room = rollCode();
    joined.create = true;
    return sendJoin();
  }
  joined = null;
  ws?.close();
  if (started) {
    // The realm or the hero's name went while the hero was in it. Reload for a clean join form, which then shows the message.
    sessionStorage.setItem('rq.refused', JSON.stringify(msg));
    location.replace(`?room=${msg.room}`);
    return;
  }
  setBusy(false);
  showRefused(msg);
}

function showRefused(msg: Refused) {
  roomInput.value = msg.room;
  refusedBox.querySelector('p')!.textContent = msg.msg;
  foundButton.hidden = msg.why !== 'missing';
  foundButton.textContent = `Start a new realm: ${msg.room}`;
  foundButton.onclick = () => { if (form.reportValidity()) void enter(msg.room, { create: true }); };
  refusedBox.hidden = false;
  (msg.why === 'name' ? nameInput : roomInput).select();
}
for (const box of [nameInput, roomInput]) box.addEventListener('input', () => { refusedBox.hidden = true; });

const refusedBefore = sessionStorage.getItem('rq.refused');
sessionStorage.removeItem('rq.refused');
if (refusedBefore) showRefused(JSON.parse(refusedBefore) as Refused);

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = roomInput.value.trim().toUpperCase();
  void (code ? enter(code) : enter(rollCode(), { create: true, rolled: true }));
});

async function enter(room: string, how: { create?: boolean; rolled?: boolean } = {}) {
  const name = nameInput.value.trim();
  if (!name) return;
  setBusy(true);
  refusedBox.hidden = true;
  localStorage.setItem('rq.name', name);
  localStorage.setItem('rq.cls', cls);
  joined = { room, name, ...how };
  await document.fonts.load('8px "Press Start 2P"').catch(() => {});
  connect();
}
