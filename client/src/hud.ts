import { few, sizeIcons } from './icons';
import { TEXT, onPrefs, prefs } from './prefs';
import { G } from './state';

/**
 * How the boxes on the screen are sized and arranged. The world is drawn bigger in a bigger window, and the boxes grow
 * with it, in steps. Whatever is left after that decides the arrangement: `full`, `compact` where the party list and
 * the classes fold away, or `phone` where the boxes stand above each other.
 * `beside` is a phone on its side: too low for the topic card to stand over the arena, so it stands next to it.
 */
export interface Layout {
  ui: number; size: 'full' | 'compact' | 'phone'; w: number; h: number; beside: boolean;
  /** Whether the player asked for bigger words than there is room for. */
  tight: boolean;
}
/** At each step the boxes must still have this much room, in their own pixels. */
const STEPS = [3, 2.5, 2, 1.5, 1.25], ROOM = { w: 1150, h: 640 };
/**
 * Whether the boxes have room to do their work, whichever arrangement it comes to. Bigger words leave less room, and may
 * ask for the next arrangement, but never for less than this: then they are as big as fits.
 */
const fits = (w: number, h: number) => w >= 1000 ? h >= 520 : w >= 760 ? h >= 390 : w >= 640 ? h >= 480 : w >= 330 && w < 600 && h >= 560;
/** `text` is how much bigger than usual the player wants everything. */
export function layoutFor(width: number, height: number, canScale = true, text = 1): Layout {
  const usual = canScale ? STEPS.find((s) => width / s >= ROOM.w && height / s >= ROOM.h) ?? 1 : 1;
  let hundredths = canScale ? Math.round(text * 100) : 100;
  while (hundredths > 100 && !fits(width / (usual * hundredths) * 100, height / (usual * hundredths) * 100)) hundredths--;
  const more = hundredths / 100;
  const ui = usual * more;
  const w = width / ui, h = height / ui;
  const size = w < 600 ? 'phone' : w < 1000 ? 'compact' : 'full';
  // the style sheet folds the Game Master's box at the same height
  return { ui, size, w, h, beside: size === 'compact' && h < 480, tight: more < text };
}

export interface Rect { left: number; top: number; right: number; bottom: number }
const hits = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/**
 * Where the topic card goes: the middle of its bottom edge at (x, y) if it can be, moved sideways to stay between the
 * boxes at the sides of the screen, or below them where there is no such gap. `above` is how much of the top of the
 * screen it has to leave free there, however low it stands now: the camera makes room by it, and must come to rest.
 */
export function cardSpot(card: { w: number; h: number }, want: { x: number; y: number }, view: { w: number; h: number }, boxes: Rect[]) {
  const middle = view.w / 2, half = card.w / 2;
  const on = (x: number, y: number): Rect => ({ left: x - half, right: x + half, top: y - card.h, bottom: y });
  const clamp = (x: number, from: number, to: number) => Math.max(from + half, Math.min(to - half, x));
  const y = Math.max(card.h + 8, Math.min(view.h - 8, want.y));
  // What it could meet at this height, wherever it stood.
  const beside = boxes.filter((b) => b.top < y && b.bottom > y - card.h);
  const gap = (among: Rect[]) => ({
    from: Math.max(8, ...among.filter((b) => b.right <= middle).map((b) => b.right + 8)),
    to: Math.min(view.w - 8, ...among.filter((b) => b.left >= middle).map((b) => b.left - 8)),
  });
  const under = (x: number) => Math.max(0, ...boxes.filter((b) => b.left < x + half && b.right > x - half).map((b) => b.bottom));
  const { from, to } = gap(beside), between = clamp(want.x, from, to);
  if (to - from >= card.w && !beside.some((b) => hits(b, on(between, y)))) {
    const all = gap(boxes);
    return { x: between, y, above: all.to - all.from >= card.w ? under(clamp(want.x, all.from, all.to)) : under(between) };
  }
  const x = clamp(want.x, 8, view.w - 8), above = under(x);
  return { x, y: Math.max(above + card.h + 8, Math.min(view.h - 8, want.y)), above };
}

/**
 * Where the topic card goes on a phone on its side: at the left, as high as it can, with `need` left free at its right
 * for what stands in the arena. It goes between the boxes in the corners if there is room for that, or else below the
 * left one. `top` is where it starts, `from` where the free part of the screen does.
 */
export function cardBeside(width: number, need: number, view: { w: number }, boxes: Rect[]) {
  const corner = Math.max(8, ...boxes.filter((b) => b.right <= view.w / 2).map((b) => b.right + 8));
  const left = corner + width + need <= view.w ? corner : 8, from = left + width;
  return { x: left + width / 2, from, top: Math.max(0, ...boxes.filter((b) => b.left < from && b.right > left).map((b) => b.bottom)) + 8 };
}

/**
 * How tall the words of a topic can be on a phone, where they scroll: what is left between the boxes at the top and the
 * bottom after `need`, which the arena keeps, and the rest of the card. Never less than three lines.
 */
export const wordsRoom = (card: { h: number; words: number }, between: { top: number; bottom: number }, need: number) =>
  Math.max(60, between.bottom - between.top - need - (card.h - card.words));

let now: Layout = { ui: 1, size: 'full', w: 1280, h: 720, beside: false, tight: false };
export const layout = () => now;

const el = (id: string) => document.getElementById(id)!;
/**
 * Where something in the HUD is on the screen. Browsers disagree on whether the scale of the HUD is already in what
 * they measure, but the HUD itself fills the window, so it shows which.
 */
export function rectOf(...els: Element[]): Rect[] {
  const k = innerWidth / (el('hud').getBoundingClientRect().width || innerWidth);
  return els.map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => ({ left: r.left * k, top: r.top * k, right: r.right * k, bottom: r.bottom * k }));
}
/** The boxes along the top and the right that the topic card stays clear of. */
export const upperBoxes = () => rectOf(el('hud-tl'), ...el('hud-top').children, ...el('hud-right').children);

/** The boxes along the bottom. */
export const lowerBoxes = () => rectOf(...el('hud-dock').children);
/** Every box over the world, in screen pixels: a name must not run in under one. */
export function allBoxes(): Rect[] {
  // an open board takes the place of the topic card
  return rectOf(...el('hud').querySelectorAll(`#hud-upper .box, #hud-dock .box, .roll, .hero-more, ${el('panel').hidden ? '#topic, .topics' : '#panel'}`));
}

/** Tells the style sheet the sizes it can't work out: how much room the boxes in the corners leave for the rest. */
function settle() {
  if (el('hud').hidden) return;
  const { ui, size, w, h } = now;
  const top = (...els: Element[]) => Math.max(0, ...rectOf(...els).map((r) => r.bottom / ui));
  const height = (id: string) => Math.max(0, ...rectOf(el(id)).map((r) => (r.bottom - r.top) / ui));
  const width = (id: string) => Math.max(0, ...rectOf(el(id)).map((r) => (r.right - r.left) / ui));
  const gm = height('gm'), prompt = height('prompt'), dock = height('hud-dock'), middle = top(...el('hud-top').children);
  const [below] = rectOf(el('hud-bl')), [over] = rectOf(el('prompt'));
  // Where the row is too narrow for three, the prompt stands on top of the hero's box.
  const stacked = !!below && !!over && over.bottom <= below.top;
  const full = size === 'full';
  const [box] = rectOf(el('settings')), [master] = rectOf(el('gm'));
  const vars: Record<string, number> = {
    w, h,
    'gm-h': gm,
    // The settings end above the Game Master's buttons, and scroll.
    'settings-h': box ? (master ? master.top / ui - 8 : h - 10) - box.top / ui : h,
    // Boards lie under the boxes along the top, and above whatever of the bottom row they are wide enough to meet.
    'panel-t': (full ? (w < 1240 ? Math.max(middle, top(el('hud-tl'))) : middle) : top(...el('hud-upper').querySelectorAll('.box:not(#settings)'))) + 10,
    'panel-b': full ? Math.max(68, prompt + 24, w < 1420 && gm ? gm + 22 : 0) : dock + 20,
    'toast-l': full ? 256 : 10,
    'toast-r': size === 'phone' || !gm ? (full ? 256 : 10) : width('gm') + 20,
    'toast-b': size === 'phone' ? dock + 20 : (stacked ? prompt + 6 + height('hud-bl') : Math.max(prompt, full ? 42 : height('hud-bl'))) + 24,
  };
  for (const [name, v] of Object.entries(vars)) el('hud').style.setProperty(`--${name}`, `${Math.round(v * 10) / 10}px`);
}

/** The widths and heights the style sheet asks about, in the HUD's own pixels: @media knows only the window's. */
const UNDER = [360, 600, 660, 760, 800, 1000], LOW = [480, 560, 700];
/** Which of them the window is under, as the style sheet reads it. */
export const under = ({ w, h }: Pick<Layout, 'w' | 'h'>) => ({ under: UNDER.filter((x) => w < x).join(' '), low: LOW.filter((x) => h < x).join(' ') });

/** Keeps the arrangement right from here on; `changed` is told when it becomes another one, and `fitted` whenever it was worked out. */
export function arrange(changed: () => void, fitted = () => {}) {
  const root = document.documentElement;
  const fit = () => {
    const was = now.size;
    now = layoutFor(innerWidth, innerHeight, CSS.supports('zoom', '1.25'), TEXT[prefs.text]);
    root.style.setProperty('--ui', String(now.ui));
    sizeIcons(now.ui);
    root.style.setProperty('--w', `${now.w}px`);
    Object.assign(root.dataset, under(now));
    root.toggleAttribute('data-calm', prefs.calm);
    el('hud').dataset.size = now.size;
    el('hud').toggleAttribute('data-beside', now.beside);
    el('hud').toggleAttribute('data-few-icons', few(now.w));
    if (was !== now.size && G.room) changed();
    settle();
    fitted();
  };
  fit();
  addEventListener('resize', fit);
  onPrefs(fit);
  const watch = new ResizeObserver(settle);
  for (const box of document.querySelectorAll('#hud-upper, #hud-upper > *, #settings, #hud-dock, #hud-dock > *, #hud-top > *')) watch.observe(box);
}
