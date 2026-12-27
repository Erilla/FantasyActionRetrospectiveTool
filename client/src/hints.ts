import type { CardKind, Phase } from '../../shared/types';
import { G } from './state';
import { local } from './store';
import { boardOpen, h } from './ui';

/** What someone new is told, one at a time and in this order. */
export const HINTS = ['move', 'board', 'card'] as const;
export type Hint = (typeof HINTS)[number];

/** The hints that are of use in a stage: cards are added only in the gather, and later there are no boards to visit. */
export const hintsIn = (phase: Phase): readonly Hint[] => phase === 'gather' ? HINTS
  : phase === 'muster' || phase === 'vote' ? ['move', 'board'] : ['move'];

const WORDS: Record<Hint, { title: string; mouse: string; touch: string }> = {
  move: { title: 'Move', mouse: 'Walk with WASD or the arrow keys, or click where you want to go.', touch: 'Tap where you want to go, and your hero walks there.' },
  board: {
    title: 'Open a board', mouse: 'Walk to the Treasure Trove, the Monster Lair or the Quest Board. Its board opens by itself.',
    touch: 'Tap your way to the Treasure Trove, the Monster Lair or the Quest Board. Its board opens by itself.',
  },
  card: { title: 'Add a card', mouse: 'Click the box on an open board, write your card and press Enter.', touch: 'Tap the box on an open board, write your card and press the green button.' },
};

/** What the player has been seen to do since the last look. */
export interface Seen { walked: boolean; board: CardKind | null; added: boolean }
/** What is learnt from that. Whoever can do a later thing needs no telling about the ones before it. */
export function learnt(known: ReadonlySet<Hint>, { walked, board, added }: Seen): Set<Hint> {
  return new Set([...known, ...(added ? HINTS : board ? ['move', 'board'] as const : walked ? ['move'] as const : [])]);
}

/** This browser's memory of them. Skipping counts as knowing them all. */
const KEY = 'rq.hints';
const load = () => { const was = (local.get(KEY) ?? '').split(' '); return new Set(HINTS.filter((x) => was.includes(x))); };

const LOOK = 200;
let restart: (() => boolean) | null = null;
/** Brings the hints back from the first one on, whatever was done or skipped before. Says whether there is one to show now. */
export const hintsAgain = () => !!restart?.();
/** Shows the hints in `box`, for as long as there are any left. `walking` says whether the hero is on the move. */
export function startHints(box: HTMLElement, walking: () => boolean) {
  let known: Set<Hint> = load(), steps = 0, shown = '';
  // What was already so when the hints came back is not done yet: a board that is open, and the cards there are.
  let opened: CardKind | null = null, had = 0;
  const cards = () => G.room!.cards.filter((c) => c.mine).length;
  // The primary pointer decides: a laptop that also has a touch screen still gets the words for its mouse.
  const touch = matchMedia('(pointer: coarse)');
  const learn = (now: Set<Hint>) => {
    if (now.size > known.size) local.set(KEY, HINTS.filter((x) => now.has(x)).join(' '));
    known = now;
  };
  const show = () => {
    const room = G.room!, all = hintsIn(room.phase), hint = all.find((x) => !known.has(x));
    const key = hint ? `${hint} ${all.length} ${touch.matches}` : '';
    if (key === shown) return;
    shown = key;
    box.hidden = !hint;
    if (!hint) return;
    const { title, mouse, touch: tap } = WORDS[hint];
    box.replaceChildren(
      h('div', { class: 'row between' },
        h('b', { class: 'pix' }, all.length > 1 ? `Hint ${all.indexOf(hint) + 1} of ${all.length}: ${title}` : `Hint: ${title}`),
        h('button', { class: 'mini tiny', type: 'button', onclick: () => { learn(new Set(HINTS)); show(); } }, all.length > 1 ? 'Skip hints' : 'Got it')),
      h('div', {}, touch.matches ? tap : mouse));
  };
  const look = () => {
    if (!G.room || G.stopped) return;
    // A nudge is not a walk yet.
    if (walking()) steps++;
    const board = boardOpen();
    if (board !== opened) opened = null;
    had = Math.min(had, cards());
    learn(learnt(known, { walked: steps >= 3, board: opened ? null : board, added: cards() > had }));
    show();
    if (known.size === HINTS.length) clearInterval(timer);
  };
  let timer = setInterval(look, LOOK);
  restart = () => {
    if (!G.room) return false;
    clearInterval(timer);
    known = new Set();
    local.remove(KEY);
    steps = 0; shown = '';
    opened = boardOpen();
    had = cards();
    timer = setInterval(look, LOOK);
    show();
    return !box.hidden;
  };
}
