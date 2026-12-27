import {
  ATTACK_NAME, CLASSES, CLOSED, COINS, DUEL_HP, COIN_LIMIT, COIN_VALUE, GROUP_NAME, KINDS, LAMP_COUNT, MAX_GROUP_NAME, MAX_TEXT, MOODS, PHASES, closedIn, offersDuel, levelOf, readyCount, readyIn, xpForLevel,
  type ActionView, type CardKind, type CardView, type ClientMsg, type Coin, type HeroClass, type Phase, type Pledge, type Returned, type RoomView, type StatKey,
} from '../../shared/types';
import { FELL_HITS } from '../../shared/map';
import { clean, fit, size } from '../../shared/text';
import { draftKey, drafts } from './drafts';
import { local, session } from './store';
import { layout } from './hud';
import { G } from './state';
import { hintsAgain } from './hints';
import { prefs, setBattery, setCalm, setText, type TextSize } from './prefs';
import type { Photo } from './photo';
import { applyMusic, setVolume, settings, sfx, toggle, volume } from './audio';
import type { Spot, Zone } from './world';
import { classIcon, hash, heroSprite } from './sprites';
import { icon, type IconName } from './icons';

type Kid = Node | string | null | false | undefined;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}
const $ = (id: string) => document.getElementById(id)!;
/**
 * For buttons that do something hard to undo and then make way for another in the same spot: a double click would
 * press that one too (skipping a stage, or burning a second card), so a click right after one of these is ignored.
 */
let steadyAt = -Infinity;
const steady = (fn: () => void) => () => {
  if (performance.now() - steadyAt < 400) return;
  steadyAt = performance.now();
  fn();
};
/** An icon, or the badge of a class. */
type Pic = IconName | HeroClass | 'cultist';
const picture = (pic: Pic) => (pic === 'cultist' || CLASSES.includes(pic as HeroClass) ? classBadge(pic as HeroClass, false) : icon(pic as IconName));
/** Says something in an element that is often told the same again, which it then leaves alone. */
function say(el: HTMLElement, words: string, pic?: Pic) {
  if (el.textContent === words && el.dataset.pic === (pic ?? '')) return;
  el.dataset.pic = pic ?? '';
  el.replaceChildren(...(pic ? [picture(pic), words] : [words]));
}
/** Makes a button show an icon alone, with its name there for screen readers and `tip` as the label beside it (see tips.ts). */
function face(button: HTMLElement, pic: IconName, name: string, tip = name) {
  button.classList.add('tool');
  button.dataset.tip = tip;
  if (tip !== name) button.setAttribute('aria-description', tip);
  button.replaceChildren(icon(pic, true), h('span', { class: 'word' }, name));
  return button;
}
/** A button that is an icon alone: for common tools whose picture is plain, never for what a wrong press does to everyone. */
const tool = (pic: IconName, name: string, onclick: () => void, { tip = name, ...attrs }: { tip?: string } & Record<string, unknown> = {}) =>
  face(h('button', { type: 'button', onclick, ...attrs }), pic, name, tip);
const coin = (c: Coin, extra = '') => h('span', { class: `coin ${c} ${extra}`, title: c });

/**
 * Keeps a text box to its limit. Unlike `maxlength`, it doesn't count the marks piled on glitch text, and it cuts
 * what was just typed or pasted, never what stood after it.
 */
export function limitBox(el: HTMLInputElement | HTMLTextAreaElement, max: number) {
  el.addEventListener('input', (e) => {
    // An accent or a word still being composed is left alone until it is done.
    if ((e as InputEvent).isComposing) return;
    trim();
  });
  el.addEventListener('compositionend', trim);
  function trim() {
    if (fit(el.value, max) === el.value) return;
    const at = el.selectionStart ?? el.value.length;
    const after = fit(el.value.slice(at), max);
    // Letters and marks that meet at the caret can count differently together, so the whole is checked too.
    const before = fit(el.value.slice(0, at), max - size(after));
    el.value = fit(before + after, max);
    el.setSelectionRange(before.length, before.length);
  }
}

export const KIND: Record<CardKind, { title: string; q: string; add: string; hint: string; one: string }> = {
  treasure: { title: 'Treasure Trove', q: 'What treasures did we find?', add: 'Stash treasure', hint: 'Something that went well…', one: 'Treasure' },
  monster: { title: 'Monster Lair', q: 'What monsters did we meet?', add: 'Unleash monster', hint: 'Something that went badly…', one: 'Monster' },
  quest: { title: 'Quest Board', q: 'What should we start doing?', add: 'Post quest', hint: 'Something we should start doing…', one: 'Proposed quest' },
};
/** The kinds as the "Add card" box asks for them, in the words of any retro. */
const PLAIN: Record<CardKind, string> = { treasure: 'Went well', monster: 'Went badly', quest: 'Start doing' };
/** What to do now, and what else there is to know about a stage. */
const PHASE: Record<Phase, { name: string; hint: string; more?: string }> = {
  gather: {
    name: 'Gather', hint: 'Walk to each place and add cards: the Treasure Trove (north-west), the Monster Lair (north-east) and the Quest Board (south).',
    more: 'What went well goes to the Trove, what went badly to the Lair, and what to start doing to the Board. Cards are anonymous; others\' are dimmed until the muster. The bar and the Proving Grounds open then, the arena for the adventure.',
  },
  muster: {
    name: 'Muster', hint: 'Everything is revealed. In each place, drag a card onto another just like it.',
    more: 'Monsters form packs, treasures hoards and quests companies. The arena is half built: it opens for the adventure.',
  },
  vote: {
    name: 'Tribute', hint: 'Visit each place and spend your coins on what most deserves the party\'s time.',
    more: '1 gold (worth 5), 3 silver (2 each), 5 copper (1 each). Click a coin you spent to take it back. Nobody sees who spent what. The arena opens for the adventure.',
  },
  adventure: { name: 'Adventure', hint: 'Face each topic in the arena, richest first. Quests are optional: pledge one only where it helps.' },
  chronicle: { name: 'Chronicle', hint: 'The tale is told. Read the chronicle and copy it to keep.' },
};

/** Someone else's card during the gather: readable, but drawn dimmed until the muster reveals it in full. */
export const unrevealed = (room: RoomView, card: CardView) => room.phase === 'gather' && !card.mine;

/** A lead card and the cards mustered under it (a lone card is a group of one). */
export interface Group { lead: CardView; members: CardView[]; title: string }

export function groupsOf(cards: CardView[]): Group[] {
  const ids = new Set(cards.map((c) => c.id));
  const leads = cards.filter((c) => !c.parentId || !ids.has(c.parentId));
  return leads.map((lead) => ({
    lead,
    members: cards.filter((c) => c.parentId === lead.id),
    title: lead.title || (lead.text ?? ''),
  }));
}
export const groupOf = (room: RoomView, lead: CardView) => groupsOf(room.cards).find((g) => g.lead.id === lead.id)!;
/** Every card's text in a group; the lead's own text is left out when it already stands as the title. */
export const memberTexts = (g: Group) => [...(g.lead.title ? [g.lead] : []), ...g.members].map((c) => c.text ?? '');
/** The quests pledged at a topic, wherever in its group they were pledged: cards can be grouped after stepping back. */
const pledgedAt = (room: RoomView, g: Group) => room.actions.filter((a) => a.cardId === g.lead.id || g.members.some((m) => m.id === a.cardId));
const groupLabel = (g: Group) => `${GROUP_NAME[g.lead.kind]} of ${g.members.length + 1}`;

type PanelId = CardKind | 'quick' | 'chronicle' | 'log' | 'well';
let open: PanelId | null = null;
/** The place the hero stands in, and whether its board has yet to open by itself: it does so once for each time they walk in. */
let standing: CardKind | null = null, due = false;
let listEl: HTMLElement | null = null;
let cardForm: HTMLFormElement | null = null;
let topicKey = '';
let topicDyn: { card: string; bar?: HTMLElement; status: HTMLElement; linked: HTMLElement; owner: HTMLDataListElement; form: HTMLFormElement; toggle: HTMLElement; accepting: boolean } | null = null;

/** How many notices show at once, and how many ordinary ones may wait behind them: later, they would be old news. */
const SHOWN = 2, WAITING = 3;
interface Notice { msg: string; seconds: number; keep: boolean; pic?: IconName }
let waiting: Notice[] = [];
/**
 * Shows a notice, or has it wait until there is room. `keep` marks one that must be seen, such as an error or
 * anything the player typed: those go first and are never dropped, and in a rush the oldest of the others are.
 */
export function toast(msg: string, seconds = 3.2, keep = false, pic?: IconName) {
  // Said again while it still shows, it starts over and doesn't pile up.
  for (const old of $('toasts').children) if (old.textContent === msg) old.remove();
  const was = waiting.find((n) => n.msg === msg);
  if (was) { was.keep ||= keep; was.seconds = Math.max(was.seconds, seconds); } else waiting.push({ msg, seconds, keep, pic });
  const others = waiting.filter((n) => !n.keep);
  waiting = [...waiting.filter((n) => n.keep), ...others.slice(-WAITING - Math.max(0, SHOWN - $('toasts').children.length))];
  showNext();
}
function showNext() {
  while (waiting.length && $('toasts').children.length < SHOWN) {
    const { msg, seconds, pic } = waiting.shift()!;
    const el = h('div', { class: 'toast', style: `animation-duration:${seconds}s` }, pic && icon(pic), msg);
    $('toasts').append(el);
    setTimeout(() => { el.remove(); showNext(); }, seconds * 1000 + 100);
  }
}

/** Copies text and says so. Over plain http a browser offers no clipboard at all, which counts as a failed copy. */
async function copy(text: string, done: string, failed: string) {
  try { await navigator.clipboard.writeText(text); } catch { return toast(failed, 6, true); }
  toast(done, undefined, false, 'copy');
}

/** Whether you still have your blow at the dragon to give, and it is time for it. */
export const toStrike = (room: RoomView) => room.finale?.step === 'blows' && !room.finale.struck.includes(room.you.id);
/** Whether this is a screen to tap on, with no keys to speak of. */
const touching = () => matchMedia('(pointer: coarse)').matches;

type Foe = { id: number; name: string } | null;
let promptAt: { zone: Zone | null; spot: Spot | null; foe: Foe } = { zone: null, spot: null, foe: null };

/** What stands at a spot, where it has an icon. */
const SPOT_PIC: Partial<Record<Spot['id'], IconName>> = { bar: 'beer', cheers: 'beer', well: 'mood', notice: 'quest' };

export function setPrompt(zone: Zone | null, spot: Spot | null = null, foe: Foe = null) {
  promptAt = { zone, spot, foe };
  const el = $('prompt');
  const room = G.room, me = room?.players.find((p) => p.id === room.you.id);
  const badge = me?.cultist ? 'cultist' : me?.cls ?? 'knight';
  if (room?.finale) {
    el.hidden = !toStrike(room);
    say(el, `${touching() ? 'Tap' : 'SPACE'} — ${ATTACK_NAME[me?.cls ?? 'knight']}!`, badge);
    return;
  }
  const beer = me?.beer ?? 0;
  const sipIt = `sip your beer (${beer} left)`;
  const duel = room?.duel, mine = duel && (duel.a === room.you.id ? 0 : duel.b === room.you.id ? 1 : -1);
  if (room && duel && mine !== -1) {
    say(el, `SPACE — ${ATTACK_NAME[me?.cls ?? 'knight']} at ${duel.names[1 - mine!]}`, badge);
    el.hidden = false;
    return;
  }
  if (spot && room) {
    let verb = spot.id === 'lamp' && room.lamps[spot.i ?? 0] ? 'put out the lamp' : spot.verb;
    if (spot.id === 'chop') verb += ` (${room.felled[spot.i ?? 0] ?? 0}/${FELL_HITS})`;
    if (spot.id === 'bar' && closedIn(room.phase)) { say(el, CLOSED.bar.replace(/\.$/, ''), 'beer'); el.hidden = false; return; }
    const sips = spot.id === 'bar' && beer;
    if (sips) verb = sipIt;
    const both = sips || spot.id === 'dummy' || spot.id === 'chop' || spot.id === 'cheers';
    say(el, `${both ? 'E or SPACE' : 'E'} — ${verb}`, SPOT_PIC[spot.id]);
    el.hidden = false;
    return;
  }
  if (!zone && beer && room) {
    say(el, `SPACE — ${sipIt}`, 'beer');
    el.hidden = false;
    return;
  }
  if (!zone && foe && room && !room.duel && !room.challenge && !room.challenging && offersDuel(room.phase)) {
    say(el, `C — challenge ${foe.name} to a duel`, 'duel');
    el.hidden = false;
    return;
  }
  if (!zone || !room) { el.hidden = true; return; }
  if (zone.id === 'arena') {
    const card = room.cards.find((c) => c.id === room.topicId);
    if (!card || card.kind === 'quest' || card.slain) { el.hidden = true; return; }
    if (card.kind === 'monster') say(el, `SPACE — ${ATTACK_NAME[me?.cls ?? 'knight']}`, badge); else say(el, 'SPACE — cheer the treasure', 'cheer');
  } else {
    // The board opens by itself on the way in; once it is open, E only moves the keyboard into it.
    if (open === zone.id && room.phase !== 'gather') { el.hidden = true; return; }
    if (open === zone.id) say(el, 'E — write a card', 'add'); else say(el, `E — open the ${KIND[zone.id].title}`, zone.id);
  }
  el.hidden = false;
}

// ---------- panels ----------

/** Whatever is half written in the panel has been kept as it was typed, and is there again when its board is. */
export function closePanel() {
  const quick = open === 'quick';
  editing.clear();
  open = null;
  due = false;
  listEl = cardForm = null;
  $('panel').hidden = true;
  setPrompt(promptAt.zone, promptAt.spot, promptAt.foe);
  (document.activeElement as HTMLElement | null)?.blur();
  // Someone going about with the keyboard is put back where they were.
  if (quick && G.tabbing) $('banner').querySelector<HTMLElement>('[data-key=add]')?.focus();
}
/** The place whose board is open, if one is. */
export const boardOpen = () => KINDS.find((kind) => kind === open) ?? null;

/** Suggests online heroes for an owner box; the typed value is never touched. */
function fillOwners(list: HTMLDataListElement, room: RoomView) {
  const names = [...new Set(room.players.map((p) => p.name))];
  if (names.join('\n') === [...list.options].map((o) => o.value).join('\n')) return;
  list.replaceChildren(...names.map((n) => h('option', { value: n })));
}

let ownerLists = 0;
function actionForm(cardId: string | null, label: string, prefill = '', after = () => {}, accepting = () => false): { form: HTMLFormElement; owner: HTMLDataListElement } {
  const text = h('input', { placeholder: 'What will be done?', required: true, 'aria-label': 'Quest' });
  text.value = prefill;
  limitBox(text, MAX_TEXT);
  const listId = `owners-${++ownerLists}`;
  const owners = h('datalist', { id: listId });
  const owner = h('input', { list: listId, placeholder: 'Owner (optional)', autocomplete: 'off', 'aria-label': 'Quest owner (optional)' });
  limitBox(owner, 20);
  const form = h('form', {
    onsubmit: (e: Event) => {
      e.preventDefault();
      if (!clean(text.value, MAX_TEXT)) return;
      if (!G.send({ t: 'addAction', text: text.value, owner: owner.value.trim(), cardId, accept: accepting() })) return;
      text.value = owner.value = '';
      after();
    },
  }, text, owner, owners, h('button', { class: 'primary', type: 'submit' }, label));
  return { form, owner: owners };
}

const ownerTag = (owner: string) => owner ? h('span', { class: 'tag' }, owner) : '';
const ownerSuffix = (owner: string) => owner ? ` — ${owner}` : '';

/** Escapes whatever in plain text would format it. */
const escaped = (text: string) => text
  .replace(/[\\`*[\]<>|~]|&(?=#|\w+;)/g, '\\$&')
  // an underscore inside a word is only an underscore
  .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
  // GitHub links whatever follows "www.", escapes and all, unless the dot has a backslash
  .replace(/(www)\.(?=\S*\\)/gi, '$1\\.');

/** A web address up to the first character that cannot be in one, with whatever punctuation follows it. */
const ADDRESS = /(?:(?<![A-Za-z])(?:[Hh][Tt][Tt][Pp][Ss]?|[Ff][Tt][Pp]):\/\/|(?<![\p{L}\p{N}.@/-])[Ww]{3}\.)(?=[\p{L}\p{N}[])[^\s<>"`\\\p{Cc}]+/gu;

/** An address without the end of the sentence, the brackets or the marks around it, as in "(see **http://x.y/a**)." */
function trimmed(address: string, before: string): string {
  const count = (c: string) => address.split(c).length;
  const end = address.at(-1)!;
  const marks = /([*_~])\1*$/.exec(address)?.[0];
  const cut = /[.,:;!?'’”»。、]/.test(end) || (end === ')' && count(')') > count('(')) || (end === ']' && count(']') > count('[')) ? 1
    // Marks at the end belong to the address, unless the same ones were opened before it.
    : marks && new RegExp(`(?<![\\p{L}\\p{N}])[${marks[0]}]{${marks.length}}`, 'u').test(before) ? marks.length : 0;
  return cut ? trimmed(address.slice(0, -cut), before) : address;
}

/**
 * A player's text as one line of Markdown that reads as they typed it: whatever would format it, or turn its line
 * into a heading or a list, is escaped. A web address that needs that goes in angle brackets instead. GitHub links a bare
 * address with any backslash in it, and other readers format a bare one, but between angle brackets all take it as it is.
 */
function md(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  let out = '', before = '', at = 0;
  for (const m of line.matchAll(ADDRESS)) {
    const plain = line.slice(at, m.index);
    const address = trimmed(m[0], before + plain);
    // Most addresses are easier to read without the brackets. GitHub links everything up to the next space, but leaves
    // out punctuation like this at the end.
    const run = /^\S+/.exec(line.slice(m.index))![0];
    if (escaped(run) === run && /^[.,:;!?'")]*$/.test(run.slice(address.length))) continue;
    before += plain;
    // Some readers turn &copy; into a sign even here, and a backslash would not stop them.
    out += `${escaped(plain)}<${/^www/i.test(address) ? 'http://' : ''}${address.replace(/&(#?\w+);/g, '&$1%3B')}>`;
    at = m.index + address.length;
  }
  return (out + escaped(line.slice(at)))
    .replace(/^(?=[#=+-])/, '\\')
    .replace(/^(\d+)(?=[.)])/, '$1\\');
}

/** The Chronicle summary is the Game Master's to peek at; everyone else first sees it when the party reaches the end. */
const canSeeChronicle = (room: RoomView) => room.gm === room.you.name || room.phase === 'chronicle';

/**
 * Walking into a place opens its board, and walking out closes it. The board opens without taking
 * the keyboard, so WASD keeps moving the hero until the player clicks into the form.
 * This is called for every rock and hero they pass, too: a board they closed stays closed until they walk in again.
 */
export function followZone(zone: Zone | null) {
  const place = zone && zone.id !== 'arena' ? zone.id : null;
  if (place !== standing) { standing = place; due = !!place; }
  // The chronicle stays open while the hero walks about, whatever place they walk into.
  if (open === 'chronicle') return;
  // A card being written anywhere is not taken away by a hero who is still on the way somewhere.
  if (open === 'quick' && (!place || $('panel').contains(document.activeElement))) return;
  if (place) { if (due) openPanel(place, false); }
  else if (open) closePanel();
}

/** Starts the board afresh for a new stage, if the hero stands at one. One they closed stays closed. */
export function restartBoard(zone: Zone | null) {
  const again = due || !!boardOpen();
  closePanel();
  due = again;
  followZone(zone);
}

export function openPanel(id: PanelId, focus = true) {
  const room = G.room;
  if (!room) return;
  drafts.tidy(room);
  const from = boardOpen();
  open = id;
  due = false;
  const panel = $('panel');
  const head = id === 'chronicle' ? { pic: 'chronicle' as const, title: 'The Chronicle', q: `Realm ${room.code}` }
    : id === 'log' ? { pic: 'quest' as const, title: 'Quest Log', q: 'What the party has pledged to do. Tick one off when it is done.' }
    : id === 'well' ? { pic: 'mood' as const, title: 'Mood Well', q: 'How did this sprint feel? Drop a stone; nobody sees whose is whose.' }
    : id === 'quick' ? { pic: 'add' as const, title: 'Add a card', q: 'No need to walk anywhere. Nobody sees who wrote it.' }
    : { pic: id, ...KIND[id] };
  listEl = h('div', { class: 'scroll' });
  panel.replaceChildren(
    h('div', { class: 'row between' },
      h('div', {}, h('h2', {}, icon(head.pic, true), head.title), h('div', { class: 'dim' }, head.q)),
      tool('close', 'Close', closePanel)),
    listEl,
  );
  cardForm = null;
  if (id === 'quick') {
    cardForm = quickForm(from);
    listEl.append(cardForm);
  } else if (id !== 'chronicle' && id !== 'log' && id !== 'well') {
    const { area, form } = cardBox(draftKey.card(id), () => id);
    area.placeholder = KIND[id].hint;
    area.setAttribute('aria-label', KIND[id].q);
    cardForm = form;
    cardForm.append(area, h('div', { class: 'row between' }, h('span', { class: 'dim' }, 'Enter to add. Others see it dimmed until the muster.'), h('button', { class: 'primary', type: 'submit' }, KIND[id].add)));
    panel.append(cardForm);
  }
  // Nothing covers the finale: it waits until that is over.
  panel.hidden = !!room.finale;
  renderPanel(room);
  setPrompt(promptAt.zone, promptAt.spot, promptAt.foe);
  if (focus && cardForm && room.phase === 'gather') {
    // Reached with the keyboard, the "Add card" box starts with its first question; otherwise it is ready to be typed in.
    const first = id === 'quick' && G.tabbing && [...cardForm.querySelectorAll('input')].find((r) => r.checked);
    (first || cardForm.querySelector('textarea'))?.focus();
  }
}

/** The box a new card is written in, and the form that sends it. `kind` is asked for when it goes. */
function cardBox(key: string, kind: () => CardKind, owner = () => '', added = (_text: string) => {}) {
  const area = h('textarea', {});
  limitBox(area, MAX_TEXT);
  area.value = drafts.get(key)?.text ?? '';
  const keep = keepTyped(area, key, () => !!area.value.trim(), owner);
  const submit = () => {
    const text = area.value;
    if (!clean(text, MAX_TEXT)) return area.focus();
    if (!G.send({ t: 'addCard', kind: kind(), text })) return;
    area.value = '';
    drafts.set(key, null);
    area.focus();
    added(text);
  };
  area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } });
  return { area, keep, form: h('form', { onsubmit: (e: Event) => { e.preventDefault(); submit(); } }) };
}

/** The kind picked last in the "Add card" box, and what was sent from there: a card turned down goes back to where it was written. */
let quickKind: CardKind = 'treasure';
let quickSent: { kind: CardKind; text: string }[] = [];
/** Adds a card from wherever the hero stands. `from` is the place whose board it was opened over, if any. */
function quickForm(from: CardKind | null) {
  quickKind = KINDS.find((k) => k === drafts.get(draftKey.quick)?.owner) ?? from ?? quickKind;
  const { area, keep, form } = cardBox(draftKey.quick, () => quickKind, () => quickKind, (text) => {
    quickSent = [...quickSent.slice(-20), { kind: quickKind, text: clean(text, MAX_TEXT) }];
    toast(`Sent to the ${KIND[quickKind].title}.`, undefined, false, quickKind);
  });
  const add = h('button', { class: 'primary', type: 'submit' });
  const show = () => {
    area.placeholder = KIND[quickKind].hint;
    area.setAttribute('aria-label', KIND[quickKind].q);
    add.textContent = KIND[quickKind].add;
  };
  const kinds = KINDS.map((k) => {
    const pick = h('input', { type: 'radio', name: 'quick-kind', value: k, onchange: () => { quickKind = k; keep(); show(); } });
    pick.checked = k === quickKind;
    // Picked with the mouse or a finger, writing comes next. The arrow keys go on through the kinds.
    return h('label', { class: k, onclick: () => { if (!G.tabbing) setTimeout(() => { if (form.isConnected) area.focus(); }); } }, pick, icon(k, true), h('span', {}, PLAIN[k]));
  });
  show();
  form.className = 'quick';
  form.append(
    h('div', { class: 'kinds', role: 'radiogroup', 'aria-label': 'What is the card about?' }, ...kinds),
    area,
    h('div', { class: 'row between' }, h('span', { class: 'dim' }, 'It goes to its place in the realm, where you can reword or burn it.'), add));
  return form;
}

/** Keeps what is typed in a box as a draft for as long as `worth` says it is worth keeping. Returns what does it. */
function keepTyped(box: HTMLInputElement | HTMLTextAreaElement, key: string, worth: () => boolean, owner = () => '') {
  const keep = () => drafts.set(key, worth() ? { text: box.value, owner: owner() } : null);
  box.addEventListener('input', keep);
  box.addEventListener('compositionend', keep);
  return keep;
}

/** A box open in the panel: your own card being reworded, or the group a card leads being named. */
interface Editing { id: string; naming: boolean; box: HTMLTextAreaElement | HTMLInputElement; save: () => void; stop: () => void }
/** The boxes open now, under the key of their draft. They are kept across re-renders so typing survives others' updates. */
const editing = new Map<string, Editing>();
const editKey = (id: string, naming: boolean) => (naming ? draftKey.name : draftKey.text)(id);
const isEdited = (id: string) => editing.has(editKey(id, false)) || editing.has(editKey(id, true));
const canEdit = (room: RoomView, card: CardView) => card.mine && (room.phase === 'gather' || room.phase === 'muster');

/** Makes the box, with what was left unsaved in it if anything was. Rendering the panel puts it in its place. */
function openEdit(card: CardView, naming: boolean): Editing {
  const key = editKey(card.id, naming);
  const was = (naming ? card.title : card.text) ?? '';
  const max = naming ? MAX_GROUP_NAME : MAX_TEXT;
  // An empty group name goes back to the first card's text.
  const box = naming
    ? h('input', { class: 'edit', placeholder: `Name this ${GROUP_NAME[card.kind]}, or leave empty to use its first card`, 'aria-label': `Name of this ${GROUP_NAME[card.kind]}` })
    : h('textarea', { class: 'edit', rows: 2, 'aria-label': 'Edit card' });
  box.value = drafts.get(key)?.text ?? was;
  limitBox(box, max);
  const changed = () => (naming ? box.value !== was : !!clean(box.value, max) && clean(box.value, max) !== was);
  keepTyped(box, key, changed);
  const stop = () => {
    drafts.set(key, null);
    editing.delete(key);
    if (G.room) renderPanel(G.room);
  };
  /** If it could not be sent, the box stays open with it. */
  const save = () => {
    const text = fit(box.value, max);
    if (!changed() || G.send(naming ? { t: 'nameGroup', id: card.id, name: text } : { t: 'editCard', id: card.id, text })) stop();
  };
  (box as HTMLElement).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); }
    // Escape cancels the edit only; it must not reach the window handler that closes the panel.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
  });
  const made = { id: card.id, naming, box, save, stop };
  editing.set(key, made);
  return made;
}
function startEdit(card: CardView, naming: boolean) {
  // Another box left as it was makes way; one with something unsaved stays open.
  for (const key of editing.keys()) if (!drafts.get(key)) editing.delete(key);
  const { box } = openEdit(card, naming);
  if (G.room) renderPanel(G.room);
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}
/** A card's text, or the edit box with Save and Cancel when it is being reworded. */
function cardText(card: CardView, content: Node | string | null) {
  const open = editing.get(draftKey.text(card.id));
  return open ? editBox(open) : h('span', { class: 't' }, content);
}
const editBox = (e: Editing) =>
  h('span', { class: 't editing' }, e.box,
    h('span', { class: 'row' },
      h('button', { class: 'mini primary', onclick: () => e.save() }, 'Save'),
      h('button', { class: 'mini', onclick: () => e.stop() }, 'Cancel')));
/** The Edit button for one of your own cards (none while it is already being edited). */
const editButton = (card: CardView): Kid => !isEdited(card.id) && tool('edit', 'Edit', () => startEdit(card, false), { tip: 'Edit your card' });

/** The card being dragged (or picked by a click) to muster it into another. */
let moving: string | null = null;

function musterTarget(el: HTMLElement, card: CardView) {
  const ok = () => !!moving && moving !== card.id && G.room?.cards.find((c) => c.id === moving)?.kind === card.kind;
  el.draggable = true;
  el.classList.add('musters');
  el.addEventListener('dragstart', (e) => { e.stopPropagation(); moving = card.id; e.dataTransfer?.setData('text/plain', card.id); el.classList.add('lifted'); });
  el.addEventListener('dragend', () => { moving = null; el.classList.remove('lifted'); });
  el.addEventListener('dragover', (e) => { if (!ok()) return; e.preventDefault(); e.stopPropagation(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => {
    if (!ok()) return;
    e.preventDefault(); e.stopPropagation();
    G.send({ t: 'group', id: moving!, into: card.id });
    moving = null;
  });
  // Without a mouse to drag with: click one card, then the card to muster it into.
  el.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button, textarea')) return;
    e.stopPropagation();
    if (ok()) { G.send({ t: 'group', id: moving!, into: card.id }); moving = null; return; }
    moving = moving === card.id ? null : card.id;
    if (G.room) renderPanel(G.room);
  });
  if (moving === card.id) el.classList.add('picked');
}

function cardRow(group: Group, room: RoomView): HTMLElement {
  const card = group.lead;
  const side = h('div', { class: 'side' });
  const grouped = group.members.length > 0;
  const naming = grouped && editing.get(draftKey.name(card.id));
  if (room.phase === 'gather') {
    if (card.mine) side.append(...[editButton(card), tool('delete', 'Burn', steady(() => G.send({ t: 'delCard', id: card.id })), { class: 'danger', tip: 'Burn this card' })].filter((k): k is HTMLElement => !!k));
  } else if (room.phase === 'muster') {
    const edit = !grouped && card.mine && editButton(card);
    if (edit) side.append(edit);
    if (grouped) {
      if (!naming) side.append(h('button', {
        class: 'mini', title: `Give this ${GROUP_NAME[card.kind]} a name`,
        onclick: () => startEdit(card, true),
      }, icon('edit'), 'Name'));
      if (!card.title && !naming) side.append(h('button', { class: 'mini', title: 'Split this card out of the group', onclick: () => G.send({ t: 'ungroup', id: card.id }) }, icon('split'), 'Split'));
    }
  } else if (room.phase === 'vote') {
    for (const c of COINS) {
      for (let i = 0; i < card.my[c]; i++) {
        side.append(h('button', { class: 'placed', title: 'Take this coin back', onclick: () => G.send({ t: 'vote', id: card.id, coin: c, d: -1 }) }, coin(c)));
      }
    }
    for (const c of COINS) {
      side.append(h('button', { class: 'coinbtn', disabled: room.you.left[c] <= 0, title: `Spend a ${c} coin`, onclick: () => G.send({ t: 'vote', id: card.id, coin: c, d: 1 }) }, '+', coin(c)));
    }
  } else {
    if (card.coins) for (const c of COINS) if (card.coins[c]) side.append(h('span', { class: 'tag' }, coin(c), ` ${card.coins[c]}`));
    side.append(h('span', { class: 'tag score' }, `${card.score ?? 0} pts`));
    if (card.slain) side.append(h('span', { class: 'tag good' }, icon('slain'), 'Slain'));
    if (card.accepted) side.append(h('span', { class: 'tag good' }, icon('accepted'), 'Accepted'));
  }
  const li = h('li', { class: `${card.kind} ${unrevealed(room, card) ? 'veiled' : ''} ${grouped ? 'group' : ''}` },
    naming ? editBox(naming) : grouped ? h('span', { class: 't' }, h('span', { class: 'tag kin' }, groupLabel(group)), h('b', {}, group.title)) : cardText(card, card.text),
    side);
  if (grouped) {
    // While the title makes way for the box that names the group, the first card's own words have to stand somewhere.
    const shown = [...(card.title || naming ? [card] : []), ...group.members];
    li.append(h('ul', { class: 'members' }, ...shown.map((m) => {
      const row = h('li', {}, cardText(m, m.text ?? ''),
        canEdit(room, m) && editButton(m),
        room.phase === 'muster' && h('button', { class: 'mini', title: 'Split this card out of the group', onclick: () => G.send({ t: 'ungroup', id: m.id }) }, icon('split'), 'Split'));
      if (room.phase === 'muster' && !isEdited(m.id)) musterTarget(row, m);
      return row;
    })));
  }
  if (room.phase === 'muster' && !isEdited(card.id)) musterTarget(li, card);
  return li;
}

function actionRow(a: ActionView, room: RoomView): HTMLElement {
  const box = h('input', { type: 'checkbox', 'aria-label': 'Completed', onchange: () => G.send({ t: 'toggleAction', id: a.id }) });
  box.checked = a.done;
  return h('li', { class: `quest ${a.done ? 'done' : ''}` },
    box,
    h('span', { class: 't' }, a.text),
    h('div', { class: 'side' },
      ownerTag(a.owner),
      a.removable && tool('delete', 'Remove this quest', steady(() => G.send({ t: 'delAction', id: a.id })), { class: 'danger' })));
}

/** Every hero's numbers, for the curious. */
function statTable(room: RoomView, open: boolean): HTMLElement | '' {
  const heroes = Object.keys(room.stats).sort();
  const keys = AWARDS.flatMap((a) => (a.key === 'duelWins' ? [a.key, 'duelLosses', 'duelDmg'] as StatKey[] : [a.key])).filter((k) => heroes.some((n) => room.stats[n][k]));
  if (!heroes.length || !keys.length) return '';
  const label: Partial<Record<StatKey, string>> = { monsterDmg: 'Monster dmg', dummyDmg: 'Dummy dmg', bigHit: 'Best hit', treasureCheers: 'Cheered', distance: 'Walked', duelWins: 'Duels won', duelLosses: 'Duels lost', duelDmg: 'Duel dmg' };
  return h('details', { class: 'stats', open }, h('summary', {}, 'Every hero\'s numbers'),
    h('table', {},
      h('tr', {}, h('th', {}, 'Hero'), ...keys.map((k) => h('th', {}, label[k] ?? k[0].toUpperCase() + k.slice(1)))),
      ...heroes.map((n) => h('tr', {}, h('td', {}, n), ...keys.map((k) => h('td', {}, k === 'distance' ? metres(room.stats[n][k] ?? 0) : String(Math.round(room.stats[n][k] ?? 0))))))));
}

const questLog = (room: RoomView) => room.actions.length
  ? h('ul', { class: 'cards' }, ...room.actions.map((a) => actionRow(a, room)))
  : h('div', { class: 'empty' }, 'No quests pledged yet. Completing one earns its owner 50 XP.');

/** Five stones from stormy to sunny, and how many of each lie in the well so far. */
function moodWell(room: RoomView): HTMLElement {
  const most = Math.max(1, ...room.mood);
  const total = room.mood.reduce((a, b) => a + b, 0);
  return h('div', { class: 'well' },
    h('div', { class: 'stones' }, ...MOODS.map((m, i) => h('button', {
      class: `stone ${room.myMood === i + 1 ? 'on' : ''}`, type: 'button', title: m.name,
      onclick: () => G.send({ t: 'mood', v: i + 1 }),
    }, h('i', { style: `background:${m.colour}` }), m.name))),
    h('div', { class: 'dim', style: 'margin:10px 0 6px' }, total ? `${total} stone${total === 1 ? '' : 's'} in the well${room.myMood ? `; yours is ${MOODS[room.myMood - 1].name.toLowerCase()} (click another to change it)` : ''}.` : 'The well is empty. Be the first to drop a stone.'),
    h('div', { class: 'moodbars' }, ...MOODS.map((m, i) => h('div', { class: 'moodbar' },
      h('span', {}, m.name),
      h('b', { style: `width:${Math.round((room.mood[i] / most) * 100)}%;background:${m.colour}` }),
      h('span', { class: 'dim' }, String(room.mood[i]))))));
}

const sorted = (groups: Group[]) => [...groups].sort((a, b) => (b.lead.score ?? 0) - (a.lead.score ?? 0));

function renderPanel(room: RoomView) {
  if (!open || !listEl) return;
  if (open === 'chronicle') {
    // A player who isn't the GM loses the summary again if the GM steps back from the Chronicle.
    if (!canSeeChronicle(room)) { closePanel(); return; }
    // Leave it be while someone is picking out a piece of it to copy.
    const picked = getSelection();
    if (picked && !picked.isCollapsed && listEl.contains(picked.anchorNode)) return;
    const numbers = !!listEl.querySelector<HTMLDetailsElement>('details.stats')?.open;
    const across = listEl.querySelector('.stats table')?.scrollLeft ?? 0;
    const md = chronicle(room);
    const won = awards(room);
    const download = () => {
      const a = h('a', { href: URL.createObjectURL(new Blob([md], { type: 'text/markdown' })), download: `retrospective-${room.code}.md` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    listEl.replaceChildren(
      h('div', { class: 'row takeaway' },
        tool('copy', 'Copy as Markdown', () => void copy(md, 'Copied as Markdown', 'Could not copy; select the text instead'), { class: 'primary' }),
        tool('download', 'Download .md', download),
        room.phase === 'chronicle' && tool('photo', photo ? 'New group photo' : 'Group photo', () => void takePhoto(), { 'data-key': 'photo', disabled: posing }),
        h('span', { class: 'dim' }, 'A plain retrospective: cards, votes, actions, mood and Tavern Tales.')),
      room.phase === 'chronicle' && photo ? photoBox(room, photo) : '',
      won.length ? h('div', { class: 'awards' }, h('h3', {}, 'Tavern Tales'),
        h('ul', {}, ...won.map((a) => h('li', {}, h('b', {}, a.title), h('span', {}, listed(a.who)), h('span', { class: 'dim' }, a.text))))) : '',
      statTable(room, numbers),
      h('pre', { class: 'chronicle' }, md));
    const table = listEl.querySelector('.stats table');
    if (table) table.scrollLeft = across;
    return;
  }
  // Left alone while it is being written in; it has nothing to show but its own text.
  if (open === 'quick') { if (room.phase !== 'gather') closePanel(); return; }
  if (open === 'log') {
    listEl.replaceChildren(questLog(room));
    return;
  }
  if (open === 'well') {
    listEl.replaceChildren(moodWell(room));
    return;
  }
  const kind = open;
  const groups = sorted(groupsOf(room.cards.filter((c) => c.kind === kind)));
  if (moving && !room.cards.some((c) => c.id === moving && c.kind === kind)) moving = null;
  // Close the boxes that no longer belong here, and open again the ones left with something unsaved.
  const fits = (id: string, naming: boolean) => {
    const card = room.cards.find((c) => c.id === id);
    return card?.kind === kind && (naming ? room.phase === 'muster' && groups.some((g) => g.lead.id === id && g.members.length) : canEdit(room, card));
  };
  for (const [key, e] of editing) if (!fits(e.id, e.naming)) editing.delete(key);
  for (const card of room.cards) for (const naming of [false, true]) {
    const key = editKey(card.id, naming);
    if (drafts.get(key) && !editing.has(key) && fits(card.id, naming)) openEdit(card, naming);
  }
  // Re-rendering moves the edit box, which drops its focus: put the caret back where it was.
  const box = [...editing.values()].find((e) => e.box === document.activeElement)?.box;
  const [from, to] = box ? [box.selectionStart, box.selectionEnd] : [0, 0];
  const list = groups.length ? h('ul', { class: 'cards' }, ...groups.map((g) => cardRow(g, room))) : h('div', { class: 'empty' }, 'Nothing here yet.');
  listEl.replaceChildren(list);
  if (box?.isConnected) { box.focus(); box.setSelectionRange(from, to); }
  if (room.phase === 'muster' && groups.length) {
    listEl.prepend(h('div', { class: 'dim muster-hint' },
      `Drag a ${KIND[kind].one.toLowerCase()} onto another (or click one, then the other) to muster them into a ${GROUP_NAME[kind]}. Split a card to set it free again.`));
    // Dropping a grouped card on the empty space below the list also sets it free.
    list.addEventListener('dragover', (e) => { if (moving && room.cards.find((c) => c.id === moving)?.parentId) e.preventDefault(); });
    list.addEventListener('drop', (e) => { e.preventDefault(); if (moving) G.send({ t: 'ungroup', id: moving }); moving = null; });
  }
  if (kind === 'quest') {
    listEl.append(h('h3', {}, 'Quest log: what the party has pledged to do'), questLog(room));
  }
  if (cardForm) cardForm.hidden = room.phase !== 'gather';
}

/**
 * The realm turned down a card, or new words for one. The text is kept as a draft where it was written, unless
 * something newer was begun there. Returns what to tell the player about it.
 */
export function giveBackCard({ kind, id, text }: Returned): string {
  const room = G.room, said = clean(text, MAX_TEXT);
  if (room) drafts.tidy(room);
  const sent = id ? -1 : quickSent.findIndex((q) => q.kind === kind && q.text === said), quick = sent !== -1;
  if (quick) quickSent.splice(sent, 1);
  const key = id ? draftKey.text(id) : quick ? draftKey.quick : draftKey.card(kind);
  const other = drafts.get(key);
  const kept = !!room && (!id || room.cards.some((c) => c.id === id)) && (!other || clean(other.text, MAX_TEXT) === said);
  if (kept && !other) drafts.set(key, { text, owner: quick ? kind : '' });
  if (id) return ` This was not saved: ${said}`;
  if (!kept) return ` This was not added: ${said}`;
  const box = open === (quick ? 'quick' : kind) ? cardForm?.querySelector('textarea') : null;
  // The "Add card" box also has to go back to the kind it was.
  if (box && !box.value.trim()) { if (quick) openPanel('quick', document.activeElement === box); else box.value = text; }
  const where = quick ? 'the Add card box' : `its box at the ${KIND[kind].title}`;
  return room.phase === 'gather' ? ` Your card was not added. It is back in ${where}.`
    : ` Your card was not added. Only you can see it, and it will be back in ${where} if the Game Master returns to the gather.`;
}

/**
 * Tells the player that the gather ended before they added a card they had begun. `was` is the stage this window last
 * saw, or null for the first view after a refresh, when it may have ended meanwhile.
 */
export function tellUnfinished(was: Phase | null, room: RoomView) {
  if (room.phase === 'gather' || (was && was !== 'gather')) return;
  drafts.tidy(room);
  const at = KINDS.filter((kind) => drafts.get(draftKey.card(kind))).map((kind) => `at the ${KIND[kind].title}`);
  if (drafts.get(draftKey.quick)) at.push('in the Add card box');
  if (at.length) toast(`The gather is over, and what you were writing ${listed(at)} was not added. Only you can see it, and it will be back in its box if the Game Master returns to the gather.`, 10, true);
}

/** The last group photo taken in this window, and whether one is being painted. */
let photo: Photo | null = null, posing = false;
async function takePhoto() {
  if (!G.room || posing) return;
  posing = true;
  try {
    photo = await uiHooks.photo(G.room);
  } catch { toast('Could not paint the group photo. Try again.', 4, true); }
  posing = false;
  if (G.room) renderPanel(G.room);
  listEl?.querySelector('.photo')?.scrollIntoView({ block: 'nearest' });
}
/** The photo as a canvas, since the page may show no picture that its own server didn't send, with a button to keep it. */
function photoBox(room: RoomView, { canvas, names }: Photo) {
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `The party of ${room.code}: ${listed(names)}`);
  const save = () => canvas.toBlob((blob) => {
    if (!blob) return toast('Could not save the group photo. Try again.', 4, true);
    const a = h('a', { href: URL.createObjectURL(blob), download: `party-${room.code}.png` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
  return h('div', { class: 'photo' }, canvas,
    h('div', { class: 'row takeaway' }, tool('download', 'Download PNG', save, { class: 'primary', 'data-key': 'photo save' }),
      h('span', { class: 'dim' }, 'Everyone who was here when you took it. No cards or votes are in it.')));
}

/** Playful awards for what heroes got up to; an award nobody earned is left out. */
const AWARDS: { key: StatKey; title: string; unit: (n: number) => string }[] = [
  { key: 'beers', title: 'Thirstiest Hero', unit: (n) => `${n} beer${n === 1 ? '' : 's'}` },
  { key: 'cheers', title: 'Life of the Party', unit: (n) => `${n} toast${n === 1 ? '' : 's'}` },
  { key: 'monsterDmg', title: 'Monster Slayer', unit: (n) => `${n} damage` },
  { key: 'kills', title: 'Finishing Blow', unit: (n) => `${n} monster${n === 1 ? '' : 's'} finished off` },
  { key: 'bigHit', title: 'Mightiest Blow', unit: (n) => `${n} in one hit` },
  { key: 'duelWins', title: 'Duel Champion', unit: (n) => `${n} duel${n === 1 ? '' : 's'} won` },
  { key: 'dummyDmg', title: "Dummy's Nemesis", unit: (n) => `${n} damage` },
  { key: 'treasureCheers', title: 'Cheerleader', unit: (n) => `${n} cheer${n === 1 ? '' : 's'}` },
  { key: 'trees', title: 'Lumberjack', unit: (n) => `${n} tree${n === 1 ? '' : 's'}` },
  { key: 'rocks', title: 'Prospector', unit: (n) => `${n} rock${n === 1 ? '' : 's'}` },
  { key: 'gems', title: 'Gem Hunter', unit: (n) => `${n} gem${n === 1 ? '' : 's'}` },
  { key: 'logs', title: 'Firestarter', unit: (n) => `${n} log${n === 1 ? '' : 's'}` },
  { key: 'stones', title: 'Stone Skipper', unit: (n) => `${n} stone${n === 1 ? '' : 's'}` },
  { key: 'gongs', title: 'Bell Ringer', unit: (n) => `${n} gong${n === 1 ? '' : 's'}` },
  { key: 'lamps', title: 'Lamplighter', unit: (n) => `${n} lamp${n === 1 ? '' : 's'} lit` },
  { key: 'crops', title: 'Green Thumb', unit: (n) => `${n} vegetable${n === 1 ? '' : 's'}` },
  { key: 'moods', title: 'Well Wisher', unit: (n) => `${n} mood stone${n === 1 ? '' : 's'}` },
  { key: 'emotes', title: 'Chatterbox', unit: (n) => `${n} emote${n === 1 ? '' : 's'}` },
  { key: 'distance', title: 'Wanderer', unit: (n) => metres(n) },
];
/** Awards for the village's secrets (docs/secrets.md). Their numbers stay out of the table, or it would give them away. */
const SECRET_AWARDS: typeof AWARDS = [
  { key: 'swords', title: 'Once and Future Hero', unit: (n) => (n ? 'pulled the sword from the stone' : '') },
  { key: 'ducks', title: 'Fowl Play', unit: (n) => `${n} duck${n === 1 ? '' : 's'} provoked` },
  { key: 'congas', title: 'Head of the Conga', unit: (n) => `${n} conga${n === 1 ? '' : 's'} led` },
];
/** Whether whoever lit the most lamps is well ahead: as many as there are, and twice what anyone else did. */
function afraidOfTheDark(room: RoomView) {
  const [most = 0, next = 0] = Object.values(room.stats).map((s) => s.lamps ?? 0).sort((a, b) => b - a);
  return most >= LAMP_COUNT && most >= next * 2;
}
/** A tile of the map is a metre. */
const metres = (px: number) => (px >= 16_000 ? `${(px / 16_000).toFixed(1)} km` : `${Math.round(px / 16)} m`);

/** "Ada", "Ada and Bo", "Ada, Bo and Cy". */
const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);

/** Who has the highest number for each award. Heroes whose numbers read the same share it. */
export function awards(room: RoomView) {
  const heroes = Object.keys(room.stats).sort();
  const won = [...AWARDS, ...SECRET_AWARDS].flatMap((a) => {
    const n = Math.max(0, ...heroes.map((h) => room.stats[h][a.key] ?? 0));
    if (n <= 0 || (a.key === 'distance' && n < 16)) return [];
    const text = a.unit(Math.round(n));
    const who = heroes.filter((h) => a.unit(Math.round(room.stats[h][a.key] ?? 0)) === text);
    // One prize for lamps is enough.
    const title = a.key === 'lamps' && afraidOfTheDark(room) ? 'Afraid of the Dark' : a.title;
    return [{ title, who, text: who.length > 1 ? `${text} each` : text }];
  });
  // Realms from before anyone noted who faced a monster have no pacifists.
  const peaceful = heroes.filter((h) => room.stats[h].faced && !room.stats[h].monsterDmg);
  if (peaceful.length) won.push({ title: 'Pacifist', who: peaceful, text: 'faced the monsters and never struck one' });
  return won;
}

/** Today as YYYY-MM-DD on this device's own clock. `toISOString` would give the day in UTC. */
function today() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/**
 * The retro as plain Markdown, without the game's wording: what went well, what went badly and what
 * to start doing (richest first, with points, grouped cards and linked actions), then the actions,
 * the party's mood and the Tavern Tales.
 */
export function chronicle(room: RoomView): string {
  const showVotes = room.phase === 'adventure' || room.phase === 'chronicle';
  const out = [`# Retrospective: realm ${room.code}`, '', `Exported ${today()}.`];
  if (!showVotes) out.push('', '_Voting is not over yet, so points are not shown._');
  const heads: Record<CardKind, string> = { treasure: 'What went well', monster: 'What went badly', quest: 'What we should start doing' };
  for (const kind of KINDS) {
    out.push('', `## ${heads[kind]}`, '');
    const groups = sorted(groupsOf(room.cards.filter((c) => c.kind === kind)));
    if (!groups.length) out.push('- (none)');
    for (const g of groups) {
      const score = g.lead.score ?? 0;
      const pts = showVotes ? ` (${score} ${score === 1 ? 'point' : 'points'})` : '';
      out.push(`- ${g.members.length ? `**${md(g.title)}**` : md(g.lead.text ?? '')}${pts}`);
      if (g.members.length) for (const t of memberTexts(g)) out.push(`  - ${md(t)}`);
      for (const a of pledgedAt(room, g)) out.push(`  - Action: ${md(a.text)}${ownerSuffix(md(a.owner))}${a.done ? ' (done)' : ''}`);
    }
  }
  out.push('', '## Actions', '');
  if (!room.actions.length) out.push('- (none)');
  for (const a of room.actions) out.push(`- [${a.done ? 'x' : ' '}] ${md(a.text)}${ownerSuffix(md(a.owner))}`);
  const stones = room.mood.reduce((a, b) => a + b, 0);
  if (stones) out.push('', '## Mood', '', MOODS.map((m, i) => `${m.name}: ${room.mood[i]}`).join(' · '));
  const won = awards(room);
  if (won.length) {
    out.push('', '## Tavern Tales', '');
    for (const a of won) out.push(`- **${a.title}:** ${listed(a.who.map(md))}, ${a.text}`);
  }
  return out.join('\n') + '\n';
}

// ---------- HUD ----------

/** What the boxes in the corners show, as told to `shows`. */
const shown = new Map<string, string>();
/**
 * Whether a box shows all this already, and can be left alone: in a fight there is news several times a second.
 * Whatever is read to draw it has to be in here, and so has what its buttons do.
 */
function shows(id: string, ...what: unknown[]) {
  const key = JSON.stringify(what);
  if (shown.get(id) === key) { unhand($(id)); return true; }
  shown.set(id, key);
  return false;
}
/** A new box would have let go of a button that was clicked with the mouse (see `keepingFocus`), so one left alone does too. */
function unhand(...boxes: HTMLElement[]) {
  const had = document.activeElement as HTMLElement | null;
  if (had && !G.tabbing && boxes.some((box) => box.contains(had))) had.blur();
}

function renderTopLeft(room: RoomView) {
  if (shows('hud-tl', room.code, room.phase, canSeeChronicle(room))) return;
  const at = PHASES.indexOf(room.phase);
  $('hud-tl').replaceChildren(
    h('div', { class: 'row between' },
      h('div', {}, h('div', { class: 'pix code' }, room.code)),
      h('div', { class: 'row' },
        tool('invite', 'Invite', () => void copy(location.href, 'Invite link copied', location.href), { tip: 'Invite: copy the link' }),
        canSeeChronicle(room) && tool('chronicle', 'Chronicle', () => openPanel('chronicle')))),
    h('div', { class: 'steps' }, ...PHASES.map((p, i) => h('span', { class: i === at ? 'on' : i < at ? 'done' : '', title: PHASE[p].name }, icon(p), PHASE[p].name))));
}

/** Set by main: challenges a hero to a duel. */
export const uiHooks = {
  challenge: (_to: number) => {},
  /** Paints the group photo. It needs the game's pictures, which this file does without. */
  photo: (_room: RoomView): Promise<Photo> => Promise.reject(new Error('No painter yet')),
};

/** The button in the party list that is waiting for a second click. */
let asking = '';
let askTimer = 0;
/** A small button in the party list that asks "Sure?" before it does anything. */
function askButton(key: string, label: string, title: string, act: () => void, pic?: IconName) {
  const sure = asking === key;
  return h('button', {
    class: `mini tiny ${sure ? 'danger' : ''}`, title, 'data-key': key,
    onclick: steady(() => {
      clearTimeout(askTimer);
      asking = sure ? '' : key;
      if (sure) act();
      else askTimer = window.setTimeout(() => { asking = ''; renderParty(G.room!); }, 5000);
      renderParty(G.room!);
    }),
  }, !sure && pic && icon(pic), sure ? 'Sure?' : label);
}

/** The Game Master's list of absent heroes. Releasing one lets that person back in from a new device or browser. */
function awayList(room: RoomView) {
  if (!room.away.length) return [];
  return [
    h('small', { class: 'dim' }, icon('away'), 'Away'),
    h('ul', { class: 'party away' }, ...room.away.map((name) => h('li', {}, h('span', { class: 'dim' }, name),
      askButton(`release ${name}`, 'Release', `If ${name} can't rejoin from a new device or browser, release the name. The next to join as ${name} plays that hero, with their cards and XP.`,
        () => G.send({ t: 'release', name }))))),
  ];
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
/** A hero's class as a badge, named when the mouse rests on it unless words beside it do that. Being a cultist is a class of its own. */
function classBadge(cls: HeroClass | 'cultist', named = true) {
  const pic = h('canvas', { width: 10, height: 10, class: 'badge', ...(named ? { role: 'img', 'aria-label': capital(cls), title: capital(cls) } : { 'aria-hidden': 'true' }) });
  pic.getContext('2d')!.drawImage(classIcon(cls), 0, 0);
  return pic;
}

const KEEPS = 'button, summary, input[type=checkbox], input[type=range]';
/**
 * Redraws, and gives the keyboard back the button it was on: redrawing makes new buttons, and someone going about
 * with the Tab key would be sent back to the start by every little thing the others do.
 */
function keepingFocus(draw: () => void) {
  const had = document.activeElement;
  const box = had?.closest('#hud > *');
  // What was clicked with the mouse is let go, so that the keys go back to the game.
  if (!had || !box || !G.tabbing || !had.matches(KEEPS)) return draw();
  const like = (el: Element) => [(el as HTMLElement).dataset.key ?? `${el.textContent} ${el.getAttribute('aria-label')} ${el.getAttribute('title')}`, el.closest('li')?.querySelector('span')?.textContent].join('|');
  const alike = (what: string) => [...box.querySelectorAll<HTMLElement>(KEEPS)].filter((el) => like(el) === what);
  const what = like(had), n = alike(what).indexOf(had as HTMLElement);
  draw();
  if (!had.isConnected) alike(what)[n]?.focus({ preventScroll: true });
}

/** Says you are ready for the next stage, or takes it back. It is there even while the party list is folded away. */
function readyButton(room: RoomView) {
  const ready = !!room.players.find((p) => p.id === room.you.id)?.ready;
  return h('button', {
    class: `ready-btn ${ready ? 'primary' : ''}`, 'data-key': 'ready', 'aria-pressed': String(ready),
    title: ready ? 'You said you are ready for the next stage. Click to take it back.' : 'Tell the party you are done with this stage. You can take it back, and nothing moves on by itself.',
    onclick: steady(() => G.send({ t: 'ready', yes: !ready, phase: room.phase })),
  }, icon(ready ? 'ready' : 'unready'), ready ? 'Ready! (undo)' : "I'm ready");
}

/** A button that turns the sound effects or the music on and off, and a slider for how loud they are. */
const SOUND_PIC = { sfx: ['sound', 'soundOff'], music: ['music', 'musicOff'] } as const;
function soundRow(which: 'sfx' | 'music', label: string) {
  const says = () => {
    const name = `${label} ${settings[which] ? 'on' : 'off'}`;
    if (button.textContent !== name) face(button, SOUND_PIC[which][settings[which] ? 0 : 1], name);
    slider.value = String(volume[which]);
    slider.className = settings[which] ? '' : 'off';
  };
  const button = h('button', { onclick: () => { toggle(which); says(); } });
  const slider = h('input', {
    type: 'range', min: 0, max: 100, step: 5, 'aria-label': `${label} volume`, title: `${label} volume`,
    oninput: () => { setVolume(which, Number(slider.value)); says(); },
    // Let go of the mouse, it lets the keys go back to the game. Something to hear says how loud it is now.
    onchange: () => { if (which === 'sfx') sfx.coin(); if (!G.tabbing) slider.blur(); },
    onpointerup: () => { if (!G.tabbing) slider.blur(); },
  });
  says();
  return h('div', { class: 'row sound' }, button, slider);
}

const settingsOpener = () => [...$('party-top').querySelectorAll('button')].find((b) => b.dataset.key === 'settings');

/** What the controls in the open settings say, brought up to date: another tab, the system or the window may have changed it. */
let settingsSay: (() => void)[] = [];
export function refreshSettings() { if (!$('settings').hidden) for (const say of settingsSay) say(); }

/** A switch with its state in words, and what it does below it. */
function switchRow(id: string, label: string, about: string, on: () => boolean, set: (on: boolean) => void) {
  const state = h('span', { class: 'state', 'aria-hidden': 'true' });
  const button = h('button', { type: 'button', role: 'switch', class: 'mini switch', 'aria-label': label, 'aria-describedby': `about-${id}`, onclick: () => set(!on()) }, h('span', {}, label), state);
  settingsSay.push(() => { button.setAttribute('aria-checked', String(on())); state.textContent = on() ? 'On' : 'Off'; });
  return h('div', { class: 'choice' }, button, h('div', { class: 'about', id: `about-${id}` }, about));
}

const SIZES: [TextSize, string][] = [['normal', 'Normal'], ['large', 'Large'], ['huge', 'Extra large']];
function textRow() {
  const boxes = SIZES.map(([size, label]) => {
    const input = h('input', { type: 'radio', name: 'text-size', value: size, onchange: () => { setText(size); if (!G.tabbing) input.blur(); } });
    settingsSay.push(() => { input.checked = prefs.text === size; });
    return h('label', {}, input, label);
  });
  const note = h('div', { class: 'about', role: 'status' });
  settingsSay.push(() => {
    const says = layout().tight ? 'This window has no room for more, so boxes and buttons are as big as fits.' : '';
    if (note.textContent !== says) note.textContent = says;
  });
  return h('div', { class: 'choice' },
    h('div', { class: 'name', id: 'text-size' }, 'Text size'),
    h('div', { class: 'sizes', role: 'radiogroup', 'aria-labelledby': 'text-size' }, ...boxes), note);
}

/** Brings the first-time hints back, and says where they are or why there are none to see. */
function hintsRow() {
  const note = h('div', { class: 'about', role: 'status' });
  const says = () => {
    const there = hintsAgain(), hud = $('hud').classList;
    return !there ? 'There are no hints for this stage.' : hud.contains('fighting') ? 'They are back, after your duel.'
      : open === 'quick' ? 'They are back, once you close "Add card".' : 'They are back, at the top of the screen.';
  };
  return h('div', { class: 'choice' }, h('button', { class: 'mini again', type: 'button', onclick: () => { note.textContent = says(); } }, 'Show hints again'), note);
}

/** A few settings that belong together, under a heading. */
const settingsGroup = (id: string, title: string, ...rows: HTMLElement[]) =>
  h('div', { role: 'group', 'aria-labelledby': `set-${id}` }, h('h3', { id: `set-${id}` }, title), ...rows);

/** The settings are drawn when they open and never again, so whatever others do, a slider stays in hand and the keyboard where it is. */
function toggleSettings() {
  const box = $('settings');
  if (closeSettings()) return;
  settingsSay = [];
  const sound = soundRow('sfx', 'Sound');
  box.replaceChildren(
    h('div', { class: 'row between' }, h('h2', { id: 'settings-title' }, icon('settings', true), 'Settings'), tool('close', 'Close', closeSettings)),
    h('div', { class: 'scroll' },
      settingsGroup('sound', 'Sound', sound, soundRow('music', 'Music')),
      settingsGroup('screen', 'Screen',
        switchRow('calm', 'Calm mode', 'No shaking, swaying or big flashes.', () => prefs.calm, setCalm),
        textRow(),
        switchRow('battery', 'Save battery', 'Drawn less often, plays the same.', () => prefs.battery, setBattery)),
      settingsGroup('help', 'Help', hintsRow())));
  box.hidden = false;
  refreshSettings();
  settingsOpener()?.setAttribute('aria-expanded', 'true');
  // Someone using the mouse goes on walking with the keys.
  if (G.tabbing) sound.querySelector('button')!.focus();
}
/** Shuts the settings; says whether they were open. */
function closeSettings(): boolean {
  const box = $('settings');
  if (box.hidden) return false;
  const back = box.contains(document.activeElement);
  box.hidden = true;
  settingsOpener()?.setAttribute('aria-expanded', 'false');
  if (back) settingsOpener()?.focus();
  return true;
}

/** What is drawn in the party list. */
let partyKey = '';
export const renderParty = (room: RoomView) => keepingFocus(() => drawParty(room));
function drawParty(room: RoomView) {
  // A duel button by every other hero; greyed out while the ring is busy or your own challenge waits.
  const busy = !!room.duel || !!room.challenging || closedIn(room.phase);
  const why = closedIn(room.phase) ? CLOSED.ring : room.duel ? `The ring is taken: ${room.duel.names[0]} vs ${room.duel.names[1]}` : room.challenging ? `Waiting for ${room.challenging.name} to answer` : '';
  // Where there is little room it is folded away until asked for, and the two choices are kept apart.
  const small = layout().size !== 'full', key = small ? 'rq.party.small' : 'rq.party';
  const folded = small ? local.get(key) !== '1' : local.get(key) === '0';
  const isGm = room.gm === room.you.name;
  // It is left alone unless something in it changed, for in a fight there is news several times a second. Whatever is
  // read below has to be in here, and so has what its buttons do.
  const drawn = JSON.stringify([room.phase, room.you.id, room.you.name, room.gm, busy, why, key, folded, asking, room.away, $('settings').hidden,
    room.players.map((p) => [p.id, p.name, p.level, p.cls, p.cultist, p.ready])]);
  if (drawn === partyKey) {
    unhand($('party'), $('party-top'));
    return;
  }
  partyKey = drawn;
  const scrolled = [...document.querySelectorAll('.party')].map((el) => [el.className, el.scrollTop] as const);
  $('party-top').replaceChildren(
    h('div', { class: 'row between party-head' },
      h('span', { class: 'pix' }, `Party: ${room.players.length}${room.away.length ? `, ${room.away.length} away` : ''}`),
      h('div', { class: 'row' },
        tool('settings', 'Settings', toggleSettings, { 'data-key': 'settings', 'aria-haspopup': 'dialog', 'aria-controls': 'settings', 'aria-expanded': String(!$('settings').hidden) }),
        tool(folded ? 'unfold' : 'fold', folded ? 'Show' : 'Hide', () => { local.set(key, folded ? '1' : '0'); renderParty(G.room!); }, { 'data-key': 'fold', 'aria-expanded': String(!folded), tip: folded ? 'Show the party list' : 'Hide the party list' }))),
    readyIn(room.phase) ? readyButton(room) : '');
  $('party').hidden = folded;
  // The buttons beside a hero show while the mouse is over them, or a key has reached them.
  $('party').replaceChildren(...(folded ? [] : [h('ul', { class: 'party' }, ...room.players.map((p) =>
      h('li', { class: `${p.id === room.you.id ? 'me' : ''} ${asking === `gm ${p.id}` ? 'asking' : ''}` },
        h('span', {}, h('b', { class: `lvl t${p.level >= 10 ? 2 : p.level >= 5 ? 1 : 0}`, title: `Level ${p.level}` }, String(p.level)), p.cultist ? h('span', { class: 'whispered' }, p.name) : p.name),
        p.name === room.gm && h('b', { class: 'gm-tag', title: 'Game Master' }, icon('gm'), 'GM'),
        p.ready && h('span', { class: 'ready', role: 'img', 'aria-label': 'Ready', title: `${p.name} is ready for the next stage` }, icon('ready')),
        classBadge(p.cultist ? 'cultist' : p.cls),
        p.id !== room.you.id && h('span', { class: 'acts' },
          isGm && askButton(`gm ${p.id}`, 'Make GM', `Hand the Game Master's staff to ${p.name}`, () => G.send({ t: 'giveGm', to: p.id }), 'gm'),
          tool('duel', 'Duel', () => uiHooks.challenge(p.id), { disabled: busy, tip: why || `Challenge ${p.name} to a duel` }))))), ...awayList(room)]));
  for (const [was, top] of scrolled) for (const el of document.querySelectorAll('.party')) if (el.className === was) el.scrollTop = top;
}

/** Whether the classes are unfolded, where they fold away. */
let picking = false;
function renderPurse(room: RoomView) {
  const me = room.players.find((p) => p.id === room.you.id);
  const xp = me?.xp ?? 0, level = levelOf(xp);
  const from = xpForLevel(level), to = xpForLevel(level + 1);
  // A duel is fought with the class it started with.
  const fighting = !!room.duel && (room.duel.a === room.you.id || room.duel.b === room.you.id);
  if (shows('hud-bl', room.you.name, room.you.left, xp, me?.cls, me?.cultist, fighting, picking)) return;
  const purse = h('div', { class: 'purse' }, ...COINS.map((c) => {
    const spans: Node[] = [];
    for (let i = 0; i < COIN_LIMIT[c]; i++) spans.push(coin(c, i < room.you.left[c] ? '' : 'spent'));
    return h('span', { title: `${c}: worth ${COIN_VALUE[c]}` }, ...spans);
  }));
  const portrait = (c: HeroClass) => {
    const pic = h('canvas', { width: 22, height: 30 });
    pic.getContext('2d')!.drawImage(heroSprite(c, 0, 0, false, hash(room.you.name), !!me?.cultist), 0, 0);
    return pic;
  };
  $('hud-bl').replaceChildren(
    h('div', { class: 'row between' }, h('span', { class: 'pix level' }, `Level ${level}`), h('span', { class: 'dim xp' }, icon('xp'), `${xp} / ${to} XP`)),
    h('div', { class: 'bar' }, h('i', { style: `width:${Math.round(((xp - from) / (to - from)) * 100)}%` })),
    purse,
    // Folded away behind a button where there is little room.
    h('button', { class: 'mini pick', 'data-key': 'pick', 'aria-expanded': String(picking), onclick: () => {
      picking = !picking;
      if (picking && managing) { managing = false; renderGm(G.room!); }
      renderPurse(G.room!);
    } }, picture(picking ? 'close' : me?.cultist ? 'cultist' : me?.cls ?? 'knight'), picking ? 'Close' : 'Hero'),
    h('div', { class: `hero-more ${picking ? 'open' : ''}` }, me?.cultist ? h('div', { class: 'row cultist' }, portrait(me.cls), h('span', {}, h('b', { class: 'pix' }, 'Cultist'), h('br'), 'The whispers don\'t let go: you can\'t change class now.'))
    : h('div', { class: 'classes' }, ...CLASSES.map((c) => {
      const pic = portrait(c);
      return h('button', {
        class: c === me?.cls ? 'on' : '', disabled: fighting, 'aria-label': `Play as ${c}`, 'aria-pressed': String(c === me?.cls),
        title: fighting ? 'Finish the duel before changing class' : `${c}: ${ATTACK_NAME[c]}`,
        onclick: () => { local.set('rq.cls', c); G.send({ t: 'setClass', cls: c }); },
      }, pic);
    })),
    h('div', { class: 'dim', style: 'margin-top:6px;font-size:11px' }, `${me?.cultist ? '' : 'Click a hero to change class. '}Move: WASD, arrows or click. Emote: 1–4.`)));
}

/** What is wrong with the connection: it stands in the banner until it is put right. */
let trouble: { title: string; text: string } | null = null;
export function setTrouble(what: typeof trouble) { trouble = what; if (G.room) renderBanner(G.room); }

function renderBanner(room: RoomView) {
  const el = $('banner');
  // A duellist has the scoreboard to read instead.
  const fighting = !!room.duel && (room.duel.a === room.you.id || room.duel.b === room.you.id);
  // Asked for in one stage, the rest is shown for that stage only.
  const all = session.get('rq.more') === room.phase;
  if (shows('banner', trouble, room.finale?.step, room.finale?.struck.length, room.players.length, touching(), fighting, room.phase, !!room.topicId, all)) return;
  el.classList.toggle('trouble', !!trouble);
  if (trouble) {
    el.hidden = false;
    el.replaceChildren(h('b', {}, icon('trouble'), trouble.title), trouble.text);
    return;
  }
  if (room.finale) {
    const { step, struck } = room.finale, touch = touching();
    const [title, text] = {
      rise: ['The dragon rises!', 'It is made of everything that went badly.'],
      quests: ['Your quests strike!', 'What you decided to do is what beats it.'],
      blows: [touch ? 'Everyone, tap to strike!' : 'Everyone, press SPACE!', `One blow each. ${struck.length} of ${room.players.length} have struck.`],
      fall: ['The dragon falls!', 'You beat it together.'],
    }[step];
    el.hidden = false;
    el.replaceChildren(h('b', {}, title), text);
    return;
  }
  el.hidden = fighting || (room.phase === 'adventure' && !!room.topicId);
  const empty = room.phase === 'adventure' && !room.topicId;
  const { name, hint, more } = PHASE[room.phase];
  el.replaceChildren(...[h('b', {}, icon(room.phase), name), empty ? 'There are no cards to face. The Game Master can move on.' : hint,
    !!more && all && h('div', { class: 'more' }, more),
    room.phase === 'gather' && h('button', { class: 'mini', 'data-key': 'add', title: 'Write a card from here, without walking to its place', onclick: () => openPanel('quick') }, icon('add'), 'Add card'),
    !!more && h('button', { class: 'mini', 'data-key': 'more', 'aria-expanded': String(all), onclick: () => { session.set('rq.more', all ? '' : room.phase); renderBanner(G.room!); } }, icon(all ? 'fold' : 'unfold'), all ? 'Less' : 'More')].filter((k): k is HTMLElement | string => !!k));
}

/** Whether the list of topics is open, and what is drawn in it. It hangs from the topic card, over whatever is below. */
let listing = false, listKey = '';
const topicList = () => $('topic').querySelector('ol');
const topicOpener = () => $('topic').querySelector('button');
/** The box round the list, with its bar beside it. */
let topicBox: HTMLElement | null = null, topicBar: HTMLElement | null = null;
/** Says where the list is with its bar, and with a shadow at each edge that has more behind it. */
export function slideTopics() {
  const list = topicList();
  if (!list || !topicBox || !topicBar) return;
  const { scrollTop: top, scrollHeight: all, clientHeight: seen } = list, more = all - seen;
  topicBar.hidden = !(more > 1);
  topicBox.classList.toggle('more-up', more > 1 && top > 1);
  topicBox.classList.toggle('more-down', more > 1 && top < more - 1);
  if (topicBar.hidden) return;
  topicBar.style.setProperty('--size', `${seen / all * 100}%`);
  topicBar.style.setProperty('--at', String(Math.max(0, Math.min(1, top / more))));
}
/**
 * The browser's own bar is too easy to miss: in Firefox, and on a phone, it is a thin line that soon fades, whatever
 * the page asks for. So the list has one of its own, to drag or to press.
 */
function makeBar(list: HTMLElement) {
  const thumb = h('i', {}), bar = h('div', { class: 'slide', 'aria-hidden': 'true' }, thumb);
  /** How far down the thumb it is held, or null while it isn't. */
  let held: number | null = null;
  const drag = (y: number) => {
    const track = bar.getBoundingClientRect(), room = track.height - thumb.getBoundingClientRect().height;
    if (held !== null && room > 0) list.scrollTop = Math.max(0, Math.min(1, (y - held - track.top) / room)) * (list.scrollHeight - list.clientHeight);
  };
  bar.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    // The keyboard stays where it was, and nothing is selected on the way.
    e.preventDefault();
    const { top, bottom, height } = thumb.getBoundingClientRect();
    held = e.clientY >= top && e.clientY <= bottom ? e.clientY - top : height / 2;
    bar.setPointerCapture(e.pointerId);
    drag(e.clientY);
  });
  bar.addEventListener('pointermove', (e) => { if (!e.buttons) held = null; drag(e.clientY); });
  bar.addEventListener('lostpointercapture', () => { held = null; });
  return bar;
}
/** The list of topics itself is kept while the card around it is drawn anew. */
function makeList() {
  const list = h('ol', { tabindex: '-1', 'aria-label': 'All the topics' });
  list.hidden = true;
  list.addEventListener('keydown', (e) => {
    const rows = [...list.querySelectorAll('button')], at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const row = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: rows.length - 1 }[e.key];
    if (row === undefined) return;
    // Left to the game, the arrows would walk the hero away.
    e.preventDefault();
    e.stopPropagation();
    if (rows.length) rows[Math.max(0, Math.min(rows.length - 1, row))].focus();
    else list.scrollTop = { ArrowUp: list.scrollTop - 48, ArrowDown: list.scrollTop + 48, Home: 0 }[e.key] ?? list.scrollHeight;
  });
  list.addEventListener('scroll', slideTopics);
  topicBar = makeBar(list);
  topicBox = h('div', { class: 'topics' }, list, topicBar);
  return list;
}
function toggleTopics() {
  if (listing) { closeTopics(); return; }
  listing = true;
  listKey = '';
  renderTopics(G.room!);
  // Someone using the mouse goes on walking with the keys.
  if (G.tabbing) (topicList()!.querySelectorAll('button')[G.room!.topicOrder.indexOf(G.room!.topicId!)] ?? topicList()!).focus();
}
/** Shuts the list of topics; says whether it was open. */
export function closeTopics(): boolean {
  if (!listing) return false;
  listing = false;
  const list = topicList(), back = !!list?.contains(document.activeElement);
  if (G.room) renderTopics(G.room);
  if (back) topicOpener()?.focus();
  return true;
}

const HOW = { Slain: 'slain', Accepted: 'accepted', Cheered: 'cheer' } as const;
/** Every topic in its order, with its votes. The Game Master can go to any of them; for the others it is only to be read. */
function renderTopics(room: RoomView) {
  const list = topicList();
  if (!list) return;
  topicBox!.hidden = list.hidden = !listing;
  topicOpener()!.setAttribute('aria-expanded', String(listing));
  if (!listing) return;
  const isGm = room.gm === room.you.name;
  const groups = new Map(groupsOf(room.cards).map((g) => [g.lead.id, g]));
  const topics = room.topicOrder.flatMap((id) => groups.get(id) ?? []);
  const how = ({ kind, slain, accepted, cheers }: CardView) => (kind === 'monster' ? slain && 'Slain' : kind === 'quest' ? accepted && 'Accepted' : cheers > 0 && 'Cheered');
  // It is left alone unless something in it changed: in a fight there is news several times a second.
  const key = JSON.stringify([isGm, room.topicId, topics.map(({ lead }) => how(lead)), room.pastTopics]);
  if (key === listKey) return;
  const follow = listKey === '' || JSON.parse(listKey)[1] !== room.topicId;
  listKey = key;
  const scrolled = list.scrollTop;
  list.replaceChildren(...topics.map((g, i) => {
    const { lead } = g, here = lead.id === room.topicId, done = how(lead), past = !here && room.pastTopics.includes(lead.id);
    const looks = `topic-row ${here ? 'here' : past ? 'past' : ''}`;
    const row = [
      h('span', { class: 'pix no' }, String(i + 1)),
      h('span', { class: 'what', title: g.title }, g.title),
      h('span', { class: 'tag score' }, `${lead.score ?? 0} pts`),
      // Under the number, where there is always room for it.
      past && h('span', { class: 'tick', role: 'img', 'aria-label': 'Faced', title: 'Faced' }),
      h('span', { class: 'dim about' }, icon(lead.kind), `${KIND[lead.kind].one}${g.members.length ? ` ${groupLabel(g)}` : ''}`,
        // The spaces are for screen readers, which would run the words together.
        here && ' ', here && h('span', { class: 'tag now' }, 'Now'), done && ' ', done && h('span', { class: 'tag good' }, icon(HOW[done]), done)),
      // A popular topic has far more coins than fit in a row, so they are counted.
      h('span', { class: 'dim coins' }, ...COINS.map((c) => !!lead.coins?.[c] && h('span', {}, String(lead.coins[c]), coin(c)))),
    ];
    return h('li', { class: lead.kind }, isGm
      ? h('button', { class: looks, type: 'button', 'data-key': `go ${lead.id}`, 'aria-current': here && 'true', onclick: () => {
        if (lead.id === G.room?.topicId || G.send({ t: 'goTopic', id: lead.id })) closeTopics();
      } }, ...row)
      : h('div', { class: looks, 'aria-current': here && 'true' }, ...row));
  }));
  list.scrollTop = scrolled;
  const at = list.children[room.topicOrder.indexOf(room.topicId ?? '')] as HTMLElement | undefined;
  if (follow && at) list.scrollTop = at.offsetTop - (list.clientHeight - at.offsetHeight) / 2;
  slideTopics();
}

export function renderTopic(room: RoomView) {
  const box = $('topic');
  const card = room.cards.find((c) => c.id === room.topicId);
  drafts.tidy(room);
  if (topicDyn && topicDyn.card !== card?.id && drafts.get(topicDyn.card)) toast('Your unfinished quest is kept with the topic you left.', 4, true);
  if (!card) { listing = false; box.hidden = true; topicKey = ''; topicDyn = null; return; }
  box.hidden = false;
  const group = groupOf(room, card);
  const key = `${card.id}|${group.members.length}|${group.title}`;
  if (topicKey !== key || !topicDyn) {
    topicKey = key;
    const n = room.topicOrder.indexOf(card.id) + 1;
    const coins = h('span', {});
    if (card.coins) for (const c of COINS) for (let i = 0; i < card.coins[c]; i++) coins.append(coin(c));
    const bar = card.kind === 'monster' ? h('i', {}) : undefined;
    const status = h('div', { class: 'dim' });
    const linked = h('ul', {});
    const isQuest = card.kind === 'quest';
    const toggle = h('button', { class: 'mini', type: 'button' }, isQuest ? '+ Accept into the quest log' : '+ Pledge a quest (optional)');
    const { form, owner } = actionForm(card.id, isQuest && !card.accepted ? 'Accept' : 'Pledge', isQuest ? group.title : '', () => { drafts.set(card.id, null); form.hidden = true; toggle.hidden = false; }, () => !!topicDyn?.accepting);
    const [text, by] = form.querySelectorAll('input');
    const prefill = text.value, draft = drafts.get(card.id);
    if (draft) { text.value = draft.text; by.value = draft.owner; }
    form.hidden = !draft;
    toggle.hidden = !!draft;
    // The title a proposal starts with is not something the player wrote.
    const keep = () => drafts.set(card.id, by.value.trim() || (text.value.trim() && text.value !== prefill) ? { text: text.value, owner: by.value } : null);
    form.addEventListener('input', keep);
    form.addEventListener('compositionend', keep);
    toggle.addEventListener('click', () => { form.hidden = false; toggle.hidden = true; form.querySelector('input')?.focus(); });
    const list = topicList() ?? makeList(), reading = document.activeElement === list;
    box.replaceChildren(
      h('div', { class: 'row between' },
        h('span', { class: 'kind' },
          h('button', { class: 'mini opener', type: 'button', 'data-key': 'topics', title: 'See all the topics', onclick: toggleTopics }, `Topic ${n}/${room.topicOrder.length}`),
          ' ', icon(card.kind), `${KIND[card.kind].one}${group.members.length ? ` ${groupLabel(group)}` : ''}`),
        h('span', {}, coins, h('span', { class: 'tag score', style: 'margin-left:6px' }, `${card.score ?? 0} pts`)),
        topicBox!),
      h('div', { class: 'words' },
        h('div', { class: `text${group.title.length > 120 ? ' long' : ''}` }, group.title),
        group.members.length ? h('ul', { class: 'members' }, ...memberTexts(group).map((t) => h('li', {}, t))) : ''),
      bar ? h('div', { class: 'row life' }, icon('hp'), h('div', { class: 'bar hp' }, bar)) : '',
      status, linked, toggle, form);
    topicDyn = { card: card.id, bar, status, linked, owner, form, toggle, accepting: isQuest && !card.accepted };
    if (reading) list.focus({ preventScroll: true });
  }
  renderTopics(room);
  const d = topicDyn;
  const pledged = pledgedAt(room, group);
  // Whether it only says what to do here: a Game Master on a phone does without that.
  d.status.className = `dim ${card.kind === 'monster' && !card.slain || card.kind === 'quest' && !card.accepted ? 'todo' : ''}`;
  if (card.kind === 'monster') {
    d.bar!.style.width = `${card.maxHp ? Math.round(((card.hp ?? 0) / card.maxHp) * 100) : 0}%`;
    say(d.status, card.slain ? 'Slain! The party earned 20 XP each.' : group.members.length ? 'A whole pack! Talk them through and strike it down (SPACE).' : 'Talk it through and strike it down (SPACE).', card.slain ? 'slain' : undefined);
  } else if (card.kind === 'treasure') {
    say(d.status, `Celebrate it (SPACE). Cheers: ${card.cheers}`, 'cheer');
  } else {
    say(d.status, card.accepted ? 'Accepted into the quest log.' : 'Talk it through, then accept it or move on.', card.accepted ? 'accepted' : undefined);
    // Once it is in the log, offering to accept it again only invites a second copy.
    d.toggle.textContent = card.accepted ? '+ Pledge another quest (optional)' : '+ Accept into the quest log';
    // A form already open stays what its button says: if someone else accepts first, the server says so.
    if (d.form.hidden) {
      d.accepting = !card.accepted;
      d.form.querySelector('input')!.value = card.accepted ? '' : group.title;
      d.form.querySelector('button')!.textContent = card.accepted ? 'Pledge' : 'Accept';
    }
  }
  d.linked.replaceChildren(...pledged.map((a) => h('li', {}, `${a.text}${ownerSuffix(a.owner)}`)));
  d.linked.hidden = !pledged.length;
  fillOwners(d.owner, room);
}

/**
 * Someone else accepted a proposal first. A quest that differs from the proposal is kept as a draft with its topic, to
 * be pledged as another quest. Returns what to tell the player about it.
 */
export function giveBack(quest: Pledge): string {
  const room = G.room, card = room?.cards.find((c) => c.id === quest.cardId);
  const said = clean(quest.text, MAX_TEXT);
  if (room && card && !quest.owner && said === groupOf(room, card)?.title) return '';
  const other = card && drafts.get(card.id);
  const taken = other && (clean(other.text, MAX_TEXT) !== said || clean(other.owner, 20) !== quest.owner);
  // Something else was begun there since, or the topic is gone: the message is the only place left for it.
  if (!room || !card || taken || (room.phase === 'adventure' && !room.topicOrder.includes(card.id))) return ` This was not added: ${said}${ownerSuffix(quest.owner)}`;
  drafts.set(card.id, { text: quest.text, owner: quest.owner });
  const d = topicDyn;
  if (d?.card !== card.id) return ' Your version is kept with its topic.';
  const [text, owner] = d.form.querySelectorAll('input');
  text.value = quest.text;
  owner.value = quest.owner;
  d.form.querySelector('button')!.textContent = 'Pledge';
  d.accepting = false;
  d.form.hidden = false;
  d.toggle.hidden = true;
  return ' Your version is back in the box: pledge it as another quest if you still want it.';
}

/** Whether the Game Master's stages and timer are unfolded, where they fold away. */
let managing = false;
export function renderGm(room: RoomView) {
  const el = $('gm');
  const isGm = room.gm === room.you.name;
  const foe = room.cards.find((c) => c.id === room.topicId && c.kind === 'monster' && !c.slain);
  if (shows('gm', isGm, room.gm, room.gmOnline, !!room.finale, room.phase, room.topicOrder, room.topicId, foe?.id, readyCount(room), room.timer && { up: room.timer.up }, managing)) return;
  if (!isGm) {
    managing = false;
    el.hidden = room.gmOnline;
    el.replaceChildren(h('span', { class: 'dim' }, `${room.gm} (GM) is away.`), h('button', { onclick: () => G.send({ t: 'claimGm' }) }, icon('gm'), 'Take the GM staff'));
    return;
  }
  el.hidden = false;
  if (room.finale) {
    managing = false;
    el.replaceChildren(h('div', { class: 'row' }, h('button', { class: 'primary', 'data-key': 'skip', title: 'Skip the dragon and open the Chronicle for everyone', onclick: steady(() => G.send({ t: 'skipFinale' })) }, icon('chronicle'), 'Skip to the Chronicle >')));
    return;
  }
  const at = PHASES.indexOf(room.phase);
  const label = (text: string, pic?: IconName) => h('span', { class: 'pix dim label' }, text, pic && icon(pic));
  const i = room.topicOrder.indexOf(room.topicId ?? ''), last = room.topicOrder.length - 1;
  const topics = room.phase === 'adventure' && last >= 0;
  const stage = [
    at > 0 && h('button', { 'data-key': 'stage back', title: `Take the whole party back to the ${PHASE[PHASES[at - 1]].name}`, onclick: steady(() => G.send({ t: 'phase', phase: PHASES[at - 1] })) }, '< ', icon(PHASES[at - 1]), PHASE[PHASES[at - 1]].name),
    // Green is the way on: through the topics first, then to the Chronicle.
    at < PHASES.length - 1 && h('button', { class: topics && i < last ? '' : 'primary', 'data-key': 'stage on', title: `Take the whole party on to the ${PHASE[PHASES[at + 1]].name}`, onclick: steady(() => G.send({ t: 'phase', phase: PHASES[at + 1] })) }, icon(PHASES[at + 1]), `${PHASE[PHASES[at + 1]].name} >`),
  ];
  const stages = h('div', { class: 'row' }, label('Stage'), ...stage, readyIn(room.phase) && readyTally(room));
  if (!topics) { managing = false; el.replaceChildren(stages, timerRow(room, label('Timer', 'timer'))); return; }
  // Moving between topics and moving the whole party to another stage are kept apart.
  el.replaceChildren(
    h('div', { class: 'row' }, label('Topic'),
      h('button', { title: 'Back to the topic before', disabled: i <= 0, onclick: steady(() => G.send({ t: 'topic', d: -1 })) }, '< Back'),
      // Always there, so that the buttons beside it never move under the mouse.
      h('button', { title: foe ? 'Slay this monster at once, to move on' : 'There is no monster to slay', disabled: !foe, onclick: steady(() => { if (foe) G.send({ t: 'slay', id: foe.id }); }) }, icon('slay'), 'Slay'),
      h('button', { class: 'primary', title: 'On to the next topic', disabled: i >= last, onclick: steady(() => G.send({ t: 'topic', d: 1 })) }, 'Next >'),
      // On a phone the rest is folded away behind this. It is green once it is the way on.
      h('button', { class: `gm-fold ${i >= last ? 'primary' : ''}`, 'data-key': 'stage', 'aria-expanded': String(managing), title: 'Move to another stage, or set the timer', onclick: () => {
        managing = !managing;
        if (managing && picking) { picking = false; renderPurse(G.room!); }
        keepingFocus(() => renderGm(G.room!));
      } }, managing ? 'Close' : 'Stage')),
    h('div', { class: `gm-more ${managing ? 'open' : ''}` }, stages, timerRow(room, label('Timer', 'timer'))));
}

/** How many of the heroes who are here have said they are ready. */
function readyTally(room: RoomView) {
  const { ready, of } = readyCount(room);
  return h('span', { class: `tag tally ${ready === of ? 'good' : ''}`, title: 'Heroes here who say they are done with this stage. You choose when to move on.' }, `${ready} of ${of} ready`);
}

/** The Game Master's timer: how long to set it for, or while there is one, more time or an end to it. */
function timerRow(room: RoomView, label: HTMLElement) {
  const act = (text: string, title: string, msg: ClientMsg) => h('button', { 'data-key': `timer ${text}`, title, onclick: steady(() => G.send(msg)) }, text);
  return h('div', { class: 'row' }, label, ...(room.timer ? [
    ...[1, 5].map((m) => act(`+${m} min`, `Give the party ${m} more minute${m === 1 ? '' : 's'}`, { t: 'timer', act: 'extend', secs: m * 60 })),
    act(room.timer.up ? 'Clear' : 'Cancel', room.timer.up ? 'Put the timer away' : 'Stop the timer and put it away', { t: 'timer', act: 'cancel' }),
  ] : [2, 5, 10].map((m) => act(`${m} min`, `Start a ${m}-minute timer that everyone can see. It never changes the stage by itself.`, { t: 'timer', act: 'start', secs: m * 60 }))));
}

// ---------- duels ----------

/** When the latest view arrived, so countdowns can run between updates. */
let viewAt = 0;
let duelKey = '', challengeKey = '';
let duelDyn: { hp: HTMLElement[]; nums: HTMLElement[]; clock: HTMLElement } | null = null;
let challengeClock: HTMLElement | null = null;
let timerClock: HTMLElement | null = null;
/** Whether the "leave the ring?" question is up. */
let leaving = false;
/** Whether you can see the ring from where your hero stands: the others get a one-line notice. */
let nearRing = false;
export function setNearRing(near: boolean) { nearRing = near; if (G.room) renderDuel(G.room); }
const secsLeft = (ms: number) => Math.max(0, Math.ceil((ms - (performance.now() - viewAt)) / 1000));
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The Game Master's timer, for everyone, until it is cancelled or the stage changes. */
function renderTimer(room: RoomView) {
  const el = $('timer'), { timer } = room;
  el.hidden = !timer;
  if (!timer) { timerClock = null; return; }
  timerClock = h('b', { class: 'pix' });
  el.classList.toggle('up', timer.up);
  el.replaceChildren(...(timer.up
    ? [h('b', { class: 'pix' }, icon('timer'), "Time's up!"), h('div', { class: 'dim' }, 'The Game Master decides when to move on.')]
    : [h('div', { class: 'row between' }, h('span', { class: 'pix', 'data-tip': 'Time left' }, icon('timer', true), h('span', { class: 'word' }, 'Time left')), timerClock)]));
  tickClocks();
}

/** The bout in the Proving Grounds: a scoreboard for the duellists and anyone who can see the ring, a one-line notice for the rest. */
function renderDuel(room: RoomView) {
  const el = $('duel'), far = $('duel-far');
  const d = room.duel;
  $('hud').classList.toggle('fighting', !!d && (d.a === room.you.id || d.b === room.you.id));
  if (!d) { el.hidden = far.hidden = true; duelKey = ''; duelDyn = null; return; }
  const fighting = d.a === room.you.id || d.b === room.you.id;
  const full = fighting || nearRing;
  el.hidden = !full;
  far.hidden = full;
  const key = `${d.a}|${d.b}|${fighting}|${full}`;
  if (!full) {
    // out of the way, under the party list: the retro stays front and centre
    if (key !== duelKey || !duelDyn) {
      duelKey = key;
      const clock = h('b', { class: 'pix' });
      far.replaceChildren(
        h('div', { class: 'row between' }, h('span', {}, icon('duel'), h('b', {}, `${d.names[0]} vs ${d.names[1]}`)), clock),
        h('div', { class: 'dim' }, 'Duelling south of the farm'));
      duelDyn = { hp: [], nums: [], clock };
    }
    tickClocks();
    return;
  }
  if (key !== duelKey || !duelDyn) {
    duelKey = key;
    const side = (i: number) => {
      const hp = h('i', {}), num = h('span', {});
      return { box: h('div', { class: `side s${i}` }, h('span', { class: 'who' }, d.names[i]), h('div', { class: 'bar hp' }, hp), h('small', { class: 'dim' }, icon('hp'), num)), hp, num };
    };
    const a = side(0), b = side(1), clock = h('b', { class: 'pix' });
    el.replaceChildren(
      h('div', { class: 'kind pix' }, icon('duel'), 'Duel in the Proving Grounds'),
      h('div', { class: 'duelbar' }, a.box, clock, b.box),
      h('div', { class: 'dim', style: 'margin-top:6px' }, fighting ? 'SPACE to strike. Get within reach.' : 'You are watching from beside the ring.'));
    duelDyn = { hp: [a.hp, b.hp], nums: [a.num, b.num], clock };
  }
  d.hp.forEach((v, i) => { if (!duelDyn!.hp[i]) return; duelDyn!.hp[i].style.width = `${Math.round((v / DUEL_HP) * 100)}%`; duelDyn!.nums[i].textContent = `${v} / ${DUEL_HP}`; });
  tickClocks();
}

/** A challenge to answer, in a dialog mid-screen (buttons, or Y / N); yours waiting for an answer, up top. */
function renderChallenge(room: RoomView) {
  const top = $('challenge'), ask = $('ask');
  const c = room.challenge, out = room.challenging;
  const fighting = !!room.duel && (room.duel.a === room.you.id || room.duel.b === room.you.id);
  if (!fighting) leaving = false;
  const key = c ? `in|${c.from}` : out ? `out|${out.to}` : leaving ? 'leave' : '';
  top.hidden = !out;
  ask.hidden = !c && !leaving;
  if (!key) { challengeKey = ''; challengeClock = null; return; }
  if (key !== challengeKey) {
    if (c && !challengeKey.startsWith('in')) sfx.challenge();
    challengeKey = key;
    challengeClock = h('span', { class: 'dim' });
    if (c) ask.replaceChildren(
      h('div', { class: 'kind pix' }, icon('duel'), 'A challenge!'),
      h('div', { class: 'text' }, `${c.name} challenges you to a duel!`),
      h('div', { class: 'dim' }, 'You will both be taken to the Proving Grounds to fight.'),
      h('div', { class: 'row between' }, challengeClock,
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => G.send({ t: 'answer', yes: true }) }, 'Accept'),
          h('button', { onclick: () => G.send({ t: 'answer', yes: false }) }, 'Decline'))));
    else if (out) top.replaceChildren(h('div', { class: 'row between' }, h('span', {}, icon('duel'), `You challenged ${out.name}. Waiting for an answer…`), challengeClock));
    else {
      const foe = room.duel!.names[room.duel!.a === room.you.id ? 1 : 0];
      ask.replaceChildren(
        h('div', { class: 'kind pix' }, 'Leave the ring?'),
        h('div', { class: 'text' }, 'Stepping out forfeits the duel.'),
        h('div', { class: 'dim' }, `${foe} will win it.`),
        h('div', { class: 'row', style: 'justify-content:flex-end' },
          h('button', { class: 'danger', onclick: () => { leaving = false; G.send({ t: 'forfeit' }); renderChallenge(G.room!); } }, 'Forfeit'),
          h('button', { class: 'primary', onclick: () => { leaving = false; renderChallenge(G.room!); } }, 'Stay and fight')));
    }
  }
  tickClocks();
}

/** A duellist leaned on the fence: ask whether they mean to give up. */
export function askLeave() {
  if (leaving || !G.room?.duel || G.room.challenge) return;
  leaving = true;
  renderChallenge(G.room);
  (document.querySelector('#ask button.primary') as HTMLElement | null)?.focus();
}

/** What had the keyboard when this window was stopped. */
let hadFocus: HTMLElement | null = null;
const HALTED = 'Another window or tab has taken over, so this one has stopped. Anything you were still writing here is kept.';

/**
 * Covers the page when another window takes over from this one: nothing under the cover can be clicked or typed into,
 * and `back` is all that can be done. Boards stay as they are, with whatever is half written in them, but questions
 * that this window can no longer answer are closed.
 */
export function cover(back: () => void) {
  if (!G.stopped) hadFocus = document.activeElement as HTMLElement | null;
  G.stopped = true;
  holding.press = holding.drag = missed = leaving = false;
  moving = null;
  clearTimeout(askTimer);
  asking = challengeKey = '';
  challengeClock = null;
  $('ask').hidden = $('challenge').hidden = true;
  for (const id of BENEATH) $(id).inert = true;
  const button = $('take-back') as HTMLButtonElement;
  button.onclick = () => { button.disabled = true; $('elsewhere-text').textContent = 'Coming back to the realm…'; back(); };
  button.disabled = false;
  $('elsewhere-text').textContent = HALTED;
  $('elsewhere').hidden = false;
  button.focus();
}
const BENEATH = ['game', 'title', 'hud'];
/** The server did not answer when the player asked to go on here. */
export function coverWaits() { $('elsewhere-text').textContent = 'The server is not answering. Trying again…'; }
/** Takes the cover away again. Text that was being typed gets the keyboard back. */
export function uncover() {
  G.stopped = false;
  $('elsewhere').hidden = true;
  for (const id of BENEATH) $(id).inert = false;
  if (hadFocus?.isConnected && /^(INPUT|TEXTAREA)$/i.test(hadFocus.tagName)) hadFocus.focus();
  hadFocus = null;
}

function tickClocks() {
  const room = G.room;
  if (!room || G.stopped) return;
  if (timerClock && room.timer) timerClock.textContent = mmss(secsLeft(room.timer.ms));
  if (duelDyn && room.duel) duelDyn.clock.textContent = mmss(secsLeft(room.duel.ms));
  const c = room.challenge ?? room.challenging;
  if (challengeClock && c) challengeClock.textContent = `${secsLeft(c.ms)}s`;
}

/**
 * While a mouse button is down on the screen's boxes, or a card is being dragged, they are left as they are, and
 * caught up afterwards. Redrawing makes new buttons, and a press that begins on one button and ends on its
 * replacement is no click at all: with a party in full swing, most presses would do nothing.
 */
const holding = { press: false, drag: false };
let missed = false;
function letGo(what: keyof typeof holding) {
  holding[what] = false;
  // The click or the drop comes just after the button is let go.
  setTimeout(() => { if (missed && !holding.press && !holding.drag && G.room) update(G.room); });
}

/** Boards make way for the finale, just as they are, and whoever was typing gives the keys back to the game. */
function makeWay(room: RoomView) {
  const on = !!room.finale;
  if ($('hud').classList.contains('finale') === on) return;
  $('hud').classList.toggle('finale', on);
  $('panel').hidden = on || !open;
  if (on) { closeTopics(); closeSettings(); (document.activeElement as HTMLElement | null)?.blur(); }
}

export function update(room: RoomView) {
  viewAt = performance.now();
  makeWay(room);
  missed = holding.press || holding.drag;
  if (missed) return;
  keepingFocus(() => draw(room));
}
function draw(room: RoomView) {
  renderTimer(room);
  renderDuel(room);
  renderChallenge(room);
  setPrompt(promptAt.zone, promptAt.spot, promptAt.foe);
  renderTopLeft(room);
  renderParty(room);
  renderPurse(room);
  renderBanner(room);
  renderTopic(room);
  renderGm(room);
  renderPanel(room);
}

export function init() {
  addEventListener('keydown', (e) => { if (e.key === 'Tab') G.tabbing = true; }, true);
  addEventListener('pointerdown', () => { G.tabbing = false; }, true);
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || G.stopped) return;
    if (leaving) { leaving = false; if (G.room) renderChallenge(G.room); }
    // The settings lie over everything else, and an open board covers the list.
    else if (closeSettings()) return;
    else if (open || !closeTopics()) closePanel();
  });
  addEventListener('pointerdown', applyMusic, { once: true });
  // A click beside the button must not take the keyboard from it.
  $('elsewhere').addEventListener('mousedown', (e) => e.preventDefault());
  // Only the main button: the right one opens a menu, and its release may never be heard of.
  $('hud').addEventListener('pointerdown', (e) => { if (e.button === 0) holding.press = true; }, true);
  $('hud').addEventListener('dragstart', () => { holding.drag = true; }, true);
  for (const e of ['pointerup', 'pointercancel', 'contextmenu', 'blur']) addEventListener(e, () => letGo('press'));
  // A drag ends the press it began with; Safari says nothing else about it.
  for (const e of ['dragend', 'blur']) addEventListener(e, () => { holding.press = false; letGo('drag'); });
  setInterval(tickClocks, 250);
}
