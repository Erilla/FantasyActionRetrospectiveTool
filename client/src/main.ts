import '@fontsource/press-start-2p';
import './style.css';
import { ATTACK_NAME, CLASSES, TAKEN_OVER, closedIn, type ClientMsg, type Phase, type ServerMsg } from '../../shared/types';
import { clean, fit, isGlitch } from '../../shared/text';
import { G } from './state';
import { outbox } from './outbox';
import { local, savedClass, secret, session, takeRefusal, type Refused } from './store';
import * as game from './game';
import * as ui from './ui';
import { arrange } from './hud';
import { startHints } from './hints';
import { startTips } from './tips';
import { hush, sfx, tuneNow } from './audio';
import { groupPhoto } from './photo';
import { heroSprite } from './sprites';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const nameInput = $<HTMLInputElement>('name');
const roomInput = $<HTMLInputElement>('room');

let cls = savedClass();
const FIRST = ['Bram', 'Wren', 'Thorn', 'Elda', 'Finn', 'Mira', 'Oswin', 'Tilly', 'Garrick', 'Isolde', 'Pip', 'Rowan', 'Sable', 'Hale', 'Juniper', 'Corin', 'Maeve', 'Dunstan', 'Lark', 'Odette'];
const EPITHET = ['the Bold', 'the Wise', 'the Swift', 'the Merry', 'the Brave', 'the Sly', 'the Kind', 'the Stout', 'the Bright', 'the Quiet', 'the Lucky', 'the Keen'];
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
/** A random hero name that fits the 16-character limit. */
const randomName = () => { for (;;) { const n = `${pick(FIRST)} ${pick(EPITHET)}`; if (n.length <= 16) return n; } };
const MAX_NAME = 16;
/** A name as it goes to the server: glitch text is sent untrimmed, for the server to notice. */
const tidyName = (name: string) => (isGlitch(name) ? fit(name, MAX_NAME) : clean(name, MAX_NAME));
nameInput.value = tidyName(local.get('rq.name') ?? '') || randomName();
ui.limitBox(nameInput, MAX_NAME);
$('reroll').addEventListener('click', () => { nameInput.value = randomName(); });
// A link's code is shown even when it can't be one, so the player can see what is wrong with it.
roomInput.value = clean(new URLSearchParams(location.search).get('room'), 24).toUpperCase();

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

const token = secret();

let ws: WebSocket | null = null;
/**
 * The realm to be in, and return to when the connection drops. `create` founds it: it is sent once and then
 * cleared, so that reconnecting never makes a realm. `rolled` marks a code picked here and not by the player.
 * `again` is set once the realm has let this page in: coming back after that is the page's doing and not the player's,
 * so it must not take over from another window.
 */
let joined: { room: string; name: string; create?: boolean; rolled?: boolean; again?: boolean } | null = null;
/** Tells this page from others of the same browser. Not kept anywhere: a duplicated tab would copy it. */
const tab = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
let retry: ReturnType<typeof setTimeout> | undefined;
let started = false;
let lastPhase: Phase | null = null;
/** What was typed and sent but not yet seen in the realm, and whether this connection has shown the realm yet. */
const typed = outbox();
let greeted = false;
/** Seconds since the server was last heard from. In a realm it says where everyone is ten times a second. */
let quiet = 0;
setInterval(() => {
  // A network can die without a word, and the browser may not notice for many minutes.
  if (joined && ws && ws.readyState !== WebSocket.CLOSED && ++quiet >= 10) lost();
}, 1000);

/** The connection is gone, or as good as. Tries again in a moment, for as long as it takes. */
function lost() {
  ws?.close();
  ws = null;
  setBusy(false);
  if (G.stopped) ui.coverWaits();
  else if (started) {
    ui.setTrouble({ title: 'Connection lost', text: 'Trying to get back to the realm. What you see may be out of date, and what you do now is not sent.' });
    ui.toast('Connection lost. Reconnecting…', 3.2, true, 'trouble');
  } else {
    foundButton.hidden = true;
    refusedBox.querySelector('p')!.textContent = 'The server is not answering. Trying again…';
    refusedBox.hidden = false;
  }
  clearTimeout(retry);
  retry = setTimeout(connect, 1500);
}

function connect() {
  clearTimeout(retry);
  if (!joined) return;
  ws?.close();
  greeted = false;
  quiet = 0;
  const sock = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { if (sock === ws) { sendJoin(); game.resendPosition(); } };
  ws.onmessage = (e) => { quiet = 0; if (sock === ws) onMessage(JSON.parse(e.data) as ServerMsg); };
  ws.onclose = (e) => {
    if (sock !== ws || !joined) return;
    if (e.code === TAKEN_OVER) stop(); else lost();
  };
}
/**
 * The player went on in another window, as this hero or another of theirs. This one leaves it alone: it stops, and
 * does not reconnect until the player asks for it here.
 */
function stop() {
  const { room, name } = joined!;
  joined = null;
  setBusy(false);
  ui.setTrouble(null);
  ui.cover(() => { joined = { room, name }; connect(); });
  hush(true);
  game.halt();
}
function goOn() {
  if (!G.stopped) return;
  ui.uncover();
  hush(false);
  game.resume();
}
function sendJoin() {
  if (!joined) return;
  G.send({ t: 'join', room: joined.room, name: joined.name, cls: savedClass(), token, create: joined.create, tab, again: joined.again });
  joined.create = false;
}
let toldAt = -Infinity;
G.send = (msg: ClientMsg) => {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
    if (G.room) typed.sent(msg, G.room, performance.now());
    return true;
  }
  // Walking about is not worth a word; anything else was meant to do something.
  if (started && !G.stopped && msg.t !== 'move' && performance.now() - toldAt > 1500) {
    toldAt = performance.now();
    ui.toast('Not connected, so that was not sent. Try again in a moment.', 4, true, 'trouble');
  }
  return false;
};

/** Bonuses can level up the whole party at once: those are announced together, with one fanfare. */
let risen: { name: string; level: number }[] = [];
function levelUp(name: string, level: number) {
  risen.push({ name, level });
  if (risen.length > 1) return;
  setTimeout(() => {
    const all = risen;
    risen = [];
    sfx.levelUp();
    if (all.length > 3) ui.toast(`${all.length} heroes levelled up!`, undefined, false, 'xp');
    else for (const r of all) ui.toast(`${r.name} reached level ${r.level}!`, undefined, false, 'xp');
  }, 60);
}

function onMessage(msg: ServerMsg) {
  switch (msg.t) {
    case 'state': {
      const first = !G.room;
      G.room = msg.s;
      if (greeted) typed.seen(msg.s, performance.now());
      else {
        greeted = true;
        if (joined) joined.again = true;
        ui.setTrouble(null);
        const { again, late } = typed.back(msg.s, performance.now());
        for (const m of again) ws?.send(JSON.stringify(m));
        for (const text of late) ui.toast(`The connection dropped before this arrived, and it is too late to add it now: ${text}`, 10, true);
      }
      if (first && !started) {
        started = true;
        history.replaceState(null, '', `?room=${msg.s.code}`);
        $('title').hidden = true;
        $('hud').hidden = false;
        game.start($<HTMLCanvasElement>('game'));
        startHints($('hint'), () => !game.arrived());
      }
      if (lastPhase && lastPhase !== msg.s.phase && (lastPhase === 'gather' || msg.s.phase === 'gather')) {
        ui.restartBoard(game.currentZone());
      }
      ui.tellUnfinished(lastPhase, msg.s);
      // Reaching the chronicle (or joining during it) opens the summary for everyone.
      const toChronicle = msg.s.phase === 'chronicle' && lastPhase !== 'chronicle';
      lastPhase = msg.s.phase;
      ui.update(msg.s);
      if (toChronicle) ui.openPanel('chronicle');
      goOn();
      break;
    }
    case 'pos':
      game.setPositions(msg.p);
      break;
    case 'error':
      if (msg.quest) typed.turnedDown(msg.quest);
      if (msg.card) typed.givenBack(msg.card);
      // What did not go through may be quoted, so that one stays long enough to read.
      if (msg.card) ui.toast(`${msg.msg}${ui.giveBackCard(msg.card)}`, 10, true);
      else ui.toast(msg.quest ? `${msg.msg}${ui.giveBack(msg.quest)}` : msg.msg, msg.quest ? 8 : 4, true);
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
      if (fx.k === 'quest') { sfx.quest(); ui.toast('A quest is pledged!', undefined, false, 'quest'); }
      if (fx.k === 'questDone') { sfx.questDone(); ui.toast(`Quest complete! Glory to ${fx.owner || 'the party'}.`, undefined, false, 'quest'); }
      if (fx.k === 'levelUp') levelUp(fx.name, fx.level);
      if (fx.k === 'cultist') { sfx.whisper(); ui.toast(`${fx.name} has heard the whispers…`); }
      if (fx.k === 'slain') ui.toast('The monster is slain!', undefined, false, 'slain');
      if (fx.k === 'duelStart') ui.toast(`${fx.names[0]} and ${fx.names[1]} step into the Proving Grounds!`, undefined, false, 'duel');
      if (fx.k === 'duelEnd') {
        const { win, lose } = fx;
        ui.toast(fx.how === 'finale' ? 'The dragon is here: the duel is called off.' : fx.how === 'closed' ? 'The Proving Grounds close for the gather: the duel is called off.' : !win ? 'Time! The duel is a draw.' : {
          ko: `${win} knocks out ${lose}! ${win} wins the duel!`,
          forfeit: `${lose} yields. ${win} wins the duel!`,
          left: `${lose} has fled the realm. ${win} wins the duel!`,
          time: `Time! ${win} wins the duel on hit points.`,
          closed: '', finale: '',
        }[fx.how], undefined, false, 'duel');
      }
      if (fx.k === 'timeUp') { sfx.timeUp(); ui.toast('The hourglass has run out: time is up!', 6, true, 'timer'); }
      if (fx.k === 'phase') {
        sfx.phase();
        // The bar and the Proving Grounds open once the gather is over, and shut if the party goes back to it (the arena opens for the adventure: see game.ts).
        const was = G.room?.phase;
        if (closedIn(was) && !closedIn(fx.phase)) setTimeout(() => ui.toast('The bar and the Proving Grounds are open!'), 400);
        if (!closedIn(was) && closedIn(fx.phase)) setTimeout(() => ui.toast('The bar and the Proving Grounds close for the gather.'), 400);
        ui.toast({ gather: 'Back to the gathering!', muster: 'All is revealed: muster the cards!', vote: 'Pay your tribute!', adventure: 'To the arena!', chronicle: 'The chronicle is written.' }[fx.phase], undefined, false, fx.phase);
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
ui.uiHooks.photo = groupPhoto;
$('prompt').addEventListener('click', () => game.interact());
startTips($('tip'));
ui.init();
arrange(() => ui.update(G.room!), ui.refreshSettings);
Object.assign(window, { rq: { walkTo: game.walkTo, arrived: game.arrived, heading: game.heading, pos: game.myPos, room: () => G.room, arena: game.arenaStage, tune: tuneNow } });

const LETTERS = [...'ABCDEFGHJKLMNPQRSTUVWXYZ'];
const rollCode = () => Array.from({ length: 5 }, () => pick(LETTERS)).join('');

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
    session.set('rq.refused', JSON.stringify(msg));
    location.replace(`?room=${encodeURIComponent(msg.room)}`);
    return;
  }
  setBusy(false);
  goOn();
  showRefused(msg);
}

function showRefused(msg: Refused) {
  roomInput.value = msg.room;
  refusedBox.querySelector('p')!.textContent = msg.msg;
  const { hero } = msg;
  foundButton.hidden = msg.why !== 'missing' && !hero;
  foundButton.textContent = hero ? `Continue as ${hero}` : `Start a new realm: ${msg.room}`;
  foundButton.onclick = () => {
    if (hero) nameInput.value = hero;
    if (form.reportValidity()) void enter(msg.room, { create: !hero });
  };
  refusedBox.hidden = false;
  if (hero) return foundButton.focus();
  (msg.why === 'name' ? nameInput : roomInput).select();
}
for (const box of [nameInput, roomInput]) box.addEventListener('input', () => { refusedBox.hidden = true; });

const refusedBefore = takeRefusal();
if (refusedBefore) showRefused(refusedBefore);

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = roomInput.value.trim().toUpperCase();
  void (code ? enter(code) : enter(rollCode(), { create: true, rolled: true }));
});

async function enter(room: string, how: { create?: boolean; rolled?: boolean } = {}) {
  const name = clean(nameInput.value, MAX_NAME) && tidyName(nameInput.value);
  // Spaces alone satisfy the form; empty the box so that it says what is missing.
  if (!name) { nameInput.value = ''; form.reportValidity(); return; }
  setBusy(true);
  refusedBox.hidden = true;
  local.set('rq.name', name);
  local.set('rq.cls', cls);
  joined = { room, name, ...how };
  await document.fonts.load('8px "Press Start 2P"').catch(() => {});
  connect();
}
