import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLASSES, PHASES, type CardView, type PlayerView, type RoomView } from '../shared/types.ts';
import { El, page, saved } from './page.ts';

saved.set('rq.sfx', '0'); saved.set('rq.music', '0');
Object.assign(globalThis, { addEventListener() {}, matchMedia: () => ({ matches: false }), innerWidth: 1280, innerHeight: 720 });
for (const id of ['banner', 'timer', 'duel', 'duel-far', 'challenge', 'ask']) page[id] = new El('div');
for (const id of ['settings', 'panel']) page[id].hidden = true;

const { tipPlace } = await import('../client/src/tips.ts');
const { ART, ICONS, INKS, SIDE, dots, few, icon } = await import('../client/src/icons.ts');
const { G } = await import('../client/src/state.ts');
const ui = await import('../client/src/ui.ts');
type Name = keyof typeof ICONS;
const names = Object.keys(ICONS) as Name[];
const rows = (name: Name) => ICONS[name][1].split(' ');

test('every icon fits its square and is drawn in the inks of the game', () => {
  for (const name of names) {
    assert.ok(rows(name).length <= ART, name);
    for (const row of rows(name)) { assert.equal(row.length, ART, `${name}: ${row}`); for (const c of row) assert.ok(c === '.' || INKS[c], `${name}: ${c}`); }
  }
});

test('no two icons stand for the same thing, or look alike even without their colours', () => {
  assert.equal(new Set(names.map((n) => ICONS[n][0])).size, names.length);
  /** What a drawing covers, and where its inks change. */
  const shape = (n: Name) => rows(n).map((r) => r.padEnd(ART, '.')).concat(Array(ART).fill('.'.repeat(ART))).slice(0, ART).join('');
  for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) {
    const [p, q] = [shape(a), shape(b)];
    const apart = [...p].filter((c, k) => (c === '.') !== (q[k] === '.') || (c === 'c') !== (q[k] === 'c')).length;
    assert.ok(apart >= 8, `${a} and ${b} differ in ${apart} pixels`);
  }
});

test('an icon is a picture of its own that says nothing to a screen reader, painted from one drawing', () => {
  const make = globalThis.document.createElement;
  let made = 0;
  globalThis.document.createElement = ((tag: string) => { made++; return make(tag); }) as typeof make;
  icon('duel');
  const first = made;
  made = 0;
  const [a, b] = [icon('duel'), icon('duel', true)] as unknown as El[];
  globalThis.document.createElement = make;
  assert.ok(first > 1 && made === 2, `${first} canvases for the first, ${made} for two more`);
  assert.notEqual(a, b);
  assert.deepEqual([a.attrs['aria-hidden'], a.attrs['data-icon'], a.textContent, (a as unknown as HTMLCanvasElement).width], ['true', 'duel', '', SIDE]);
  assert.deepEqual([a.className, b.className], ['icon', 'icon big']);
});

test('its pixels are whole pixels of the screen, whatever the density and however big the boxes are', () => {
  for (const density of [1, 1.1, 1.25, 1.5, 1.75, 2, 2.625, 3]) for (const ui of [1, 1.25, 1.5, 2, 2.5, 3, 1.25 * 1.2, 1.5 * 1.5]) {
    const { small, big } = dots(ui * density);
    for (const n of [small, big]) assert.ok(Number.isInteger(n) && n >= 1);
    const size = (n: number) => (SIDE * n) / (ui * density);
    assert.ok(size(small) >= 7.6 && size(small) <= 16, `${density} x ${ui}: ${size(small)}`);
    assert.ok(size(big) > size(small) || small > 1, `${density} x ${ui}`);
  }
});

// ---------- contrast ----------
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const light = (c: number[]) => { const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: number[], b: number[]) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const css = await import('node:fs').then((fs) => fs.readFileSync(new URL('../client/src/style.css', import.meta.url), 'utf8'));
const found = (rule: RegExp) => { const m = rule.exec(css); assert.ok(m, String(rule)); return m[1]; };
const PANEL = rgb(found(/--panel: (#\w{6})/));

test('the narrowest boxes keep the words and leave out icons that would break a line', () => {
  assert.deepEqual([330, 375, 390, 599, 640, 700, 780, 1280].filter(few), [330, 375, 640]);
});

test('the outline stands out from every button, under the mouse and greyed out as well', () => {
  const outline = rgb(INKS.k), fade = Number(found(/button:disabled \{ opacity: ([\d.]+)/));
  const mix = (c: number[]) => c.map((v, i) => v * fade + PANEL[i] * (1 - fade));
  const grounds = [/button \{[^}]*?background: (#\w{6})/, /button:hover:not\(:disabled\) \{ background: (#\w{6})/, /button\.primary \{ background: (#\w{6})/, /button\.primary:hover:not\(:disabled\) \{ background: (#\w{6})/, /button\.danger \{ background: (#\w{6})/].map((r) => rgb(found(r)));
  for (const ground of grounds) {
    assert.ok(contrast(outline, ground) >= 3);
    assert.ok(contrast(mix(outline), mix(ground)) >= 3, `greyed out: ${contrast(mix(outline), mix(ground)).toFixed(2)}`);
  }
  for (const ground of [PANEL, rgb('#fff6dc'), rgb('#dcd6cb'), rgb('#cfdc98'), rgb('#ecd19a')]) assert.ok(contrast(outline, ground) >= 3);
});

test('on the dark notices and tags the drawing itself stands out', () => {
  const dark: [string, Name[]][] = [
    // The notices, the stage the party is in, and the kind that is picked.
    [found(/--ink: (#\w{6})/), [...PHASES, 'treasure', 'monster', 'quest', 'copy', 'trouble', 'xp', 'slain', 'duel', 'timer']],
    [found(/\.tag \{[^}]*background: (#\w{6})/), ['slain', 'accepted', 'cheer']],
    [found(/--head: (#\w{6})/), ['gm']],
  ];
  for (const [ground, on] of dark) for (const name of on) {
    const inked = [...rows(name).join('')].filter((c) => c !== '.'), clear = inked.filter((c) => contrast(rgb(INKS[c]), rgb(ground)) >= 3);
    assert.ok(clear.length >= inked.length * 0.4, `${name} on ${ground}: ${clear.length} of ${inked.length}`);
  }
});

// ---------- where they are used ----------

/** The words each icon may stand beside, or the name of the button it is alone on. */
const WORDS: Record<Name, RegExp> = {
  treasure: /treasure|went well/i, monster: /monster|went badly/i, quest: /quest|start doing/i,
  gather: /gather/i, muster: /muster/i, vote: /tribute/i, adventure: /adventure|arena/i, chronicle: /chronicle/i,
  add: /add a? ?card|write a card/i, edit: /^(edit|name)$/i, delete: /^(burn|remove this quest)$/i, split: /^split$/i,
  slay: /^slay$/i, slain: /slain/i, duel: /duel|challenge| vs /i, hp: /^(\d+ \/ \d+)?$/, cheer: /cheer/i, accepted: /accepted/i,
  gm: /GM/, ready: /ready/i, unready: /I'm ready/, away: /^away$/i, xp: /XP|level/, beer: /beer|bar|toast/i, mood: /mood|stone/i, timer: /time/i,
  photo: /group photo/i, invite: /^invite$/i, copy: /cop(y|ied)/i, download: /^download/i, settings: /^settings$/i,
  sound: /^sound on$/i, soundOff: /^sound off$/i, music: /^music on$/i, musicOff: /^music off$/i,
  unfold: /^(show|more)$/i, fold: /^(hide|less)$/i, close: /^close$/i, trouble: /connect/i,
};
/** The buttons that turned out to be an icon alone. */
const ALONE = new Set<string>();
const seen = new Map<Name, Set<string>>();
/** Looks at everything on the page: each icon and what it stands beside, and what each button is called. */
function look(where: string) {
  for (const box of Object.values(page)) if (!box.hidden) for (const pic of box.querySelectorAll('canvas')) {
    const name = pic.attrs['data-icon'] as Name | undefined;
    if (!name) continue;
    const by = pic.parent!, label = by.attrs['aria-label'] ?? by.textContent;
    assert.match(label, WORDS[name], `${where}: ${name} beside "${label}"`);
    assert.equal(pic.attrs['aria-hidden'], 'true');
    (seen.get(name) ?? seen.set(name, new Set()).get(name)!).add(label);
  }
  for (const button of Object.values(page).flatMap((box) => box.querySelectorAll('button'))) {
    const { 'aria-label': label, title } = button.attrs, words = button.textContent;
    assert.ok(label || words.trim() || title, `${where}: a button without a name`);
    const pic = button.querySelector('canvas')?.attrs['data-icon'], alone = button.querySelectorAll('span').find((s) => s.className === 'word');
    if (!pic) continue;
    assert.ok(words.trim(), `${where}: ${pic} is on a button without words, even for a screen reader`);
    if (!alone) continue;
    assert.ok(button.dataset.tip, `${where}: ${words} needs a label beside it`);
    ALONE.add(words);
  }
}

const hero = (id: number, name: string, more: Partial<PlayerView> = {}) => ({ id, name, cls: CLASSES[id % 5], xp: 5, level: 1, beer: 0, cultist: false, ready: false, ...more }) as PlayerView;
const card = (id: string, kind: string, more: object = {}) => ({ id, kind, text: `Card ${id}`, mine: true, parentId: null, my: { gold: 0, silver: 1, copper: 0 }, coins: { gold: 1, silver: 0, copper: 2 }, score: 7, cheers: 0, slain: false, accepted: false, hp: 9, maxHp: 10, ...more }) as unknown as CardView;
const room = (more: object = {}) => {
  G.room = {
    code: 'ICONS', phase: 'gather', gm: 'Ada', gmOnline: true, you: { id: 1, name: 'Ada', left: { gold: 1, silver: 3, copper: 5 } },
    players: [hero(1, 'Ada'), hero(2, 'Bram', { ready: true })], away: ['Cora'], actions: [{ id: 'q', text: 'Do it', owner: 'Ada', done: false, removable: true, cardId: null }],
    cards: [card('m1', 'monster'), card('m2', 'monster', { parentId: 'm1' }), card('m3', 'monster', { slain: true }), card('t', 'treasure', { cheers: 2 }), card('w', 'quest', { accepted: true })],
    topicOrder: ['m1', 'm3', 't', 'w'], pastTopics: [], topicId: null, timer: null, duel: null, challenge: null, challenging: null, finale: null,
    mood: [0, 1, 0, 0, 0], myMood: 0, stats: {}, lamps: [], felled: {}, ...more,
  } as unknown as RoomView;
  // What `update` draws, without the parts that need a browser.
  page.toasts.replaceChildren();
  Object.assign(page.hud.classList, { contains: () => false });
  ui.update(G.room);
  return G.room;
};
const press = (words: string) => {
  const b = Object.values(page).flatMap((box) => box.querySelectorAll('button')).find((b) => (b.attrs['aria-label'] ?? b.textContent) === words);
  assert.ok(b, `no button "${words}"`);
  b.fire('click');
};

test('wherever an icon is, it stands beside the words for its one thing, and every button has a name', () => {
  G.send = () => true;
  const boards = () => { for (const id of ['treasure', 'monster', 'quest', 'log', 'well'] as const) { ui.openPanel(id, false); look(`${G.room!.phase}, ${id}`); } ui.closePanel(); };
  for (const phase of PHASES) for (const you of [{ id: 1, name: 'Ada' }, { id: 2, name: 'Bram' }]) {
    const as = { phase, you: { ...you, left: { gold: 1, silver: 3, copper: 5 } } };
    room(as); look(`${phase}, ${you.name}`); boards();
    for (const topicId of phase === 'adventure' ? ['m1', 'm3', 't', 'w'] : []) {
      room({ ...as, topicId }); look(`topic ${topicId}`);
      page.topic.querySelector('button')!.fire('click'); look(`topics at ${topicId}`); ui.closeTopics();
    }
    room({ ...as, timer: { ms: 9e4, up: false } }); look('timer');
    room({ ...as, timer: { ms: 0, up: true } }); look('time up');
    const duel = { a: 1, b: 2, names: ['Ada', 'Bram'], hp: [100, 40], ms: 9e3 };
    room({ ...as, duel }); look('duel');
    room({ ...as, duel: { ...duel, a: 8, b: 9 } }); look('a duel far away');
    room({ ...as, challenge: { from: 2, name: 'Bram', ms: 9e3 } }); look('challenged');
    room({ ...as, challenging: { to: 2, name: 'Bram', ms: 9e3 } }); look('challenging');
    room({ ...as, gmOnline: false }); look('no Game Master');
  }
  room({ phase: 'adventure', finale: { step: 'blows', struck: [], quests: [], ms: 1, of: 1 } }); look('finale');
  room({ phase: 'chronicle' }); ui.openPanel('chronicle', false); look('chronicle'); ui.closePanel();
  room(); ui.openPanel('quick', false); look('quick'); press('Close');
  assert.equal(page.panel.hidden, true);
  for (const words of ['Hide', 'Show', 'More', 'Less', 'Hero', 'Close']) { press(words); look(words); }
  ui.setTrouble({ title: 'Connection lost', text: '' }); look('trouble'); ui.setTrouble(null);
  for (const spot of ['bar', 'cheers', 'well', 'notice'] as const) { ui.setPrompt(null, { id: spot, x: 0, y: 0, r: 1, verb: { bar: 'order a beer', cheers: 'raise a toast', well: 'drop a stone', notice: 'read the quest log' }[spot] }); look(spot); }
  room({ phase: 'vote' }); ui.setPrompt(null, null, { id: 2, name: 'Bram' }); look('foe');
  press('Settings'); look('settings');
  for (const words of ['Sound off', 'Music off']) press(words);
  look('settings, on');
  assert.deepEqual(names.filter((n) => !seen.has(n)), [], 'icons nobody uses');
  // What moves everyone on, or is hard to guess, keeps its word: whoever adds to these has to mean it.
  assert.deepEqual([...ALONE].sort(), ['Burn', 'Chronicle', 'Close', 'Copy as Markdown', 'Download .md', 'Duel', 'Edit', 'Group photo', 'Hide', 'Invite', 'Music off', 'Music on', 'Remove this quest', 'Settings', 'Show', 'Sound off', 'Sound on']);
});

test('the notices have the icon of what they are about, and are told apart by their words as before', () => {
  page.toasts.replaceChildren();
  ui.toast('The monster is slain!', 3, false, 'slain');
  ui.toast('The monster is slain!', 3, false, 'slain');
  assert.equal(page.toasts.children.length, 1);
  assert.equal(page.toasts.textContent, 'The monster is slain!');
  assert.equal(page.toasts.querySelector('canvas')!.attrs['data-icon'], 'slain');
});

test('the label of an icon stands under it, above it at the bottom of the window, and never runs off the side', () => {
  const view = { w: 400, h: 300 }, tip = { w: 100, h: 20 }, at = (left: number, top: number) => tipPlace({ left, right: left + 28, top, bottom: top + 28 }, tip, view);
  assert.deepEqual(at(186, 100), { left: 150, top: 135 });
  assert.equal(at(0, 100).left, 6);
  assert.equal(at(372, 100).left, 294);
  assert.equal(at(186, 260).top, 233);
});
