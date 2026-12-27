import { local } from './store';

// What a player chose for themself in the Settings box. It is kept in their browser and changes nothing for anyone else.

/** How big the words are, next to how big they are without asking. */
export const TEXT = { normal: 1, large: 1.25, huge: 1.5 } as const;
export type TextSize = keyof typeof TEXT;
export interface Prefs {
  /** Less movement: no shaking, swaying or big flashes. Until the player chooses, it is as their system asks. */
  readonly calm: boolean;
  readonly text: TextSize;
  /** Draws fewer pictures a second (see `due`). */
  readonly battery: boolean;
}

const KEYS = { calm: 'rq.calm', text: 'rq.text', battery: 'rq.battery' } as const;
const system = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)');
/** What the player chose about movement, if they did. */
let chosen: boolean | null = null;
const now = { calm: false, text: 'normal' as TextSize, battery: false };
export const prefs: Prefs = now;

/** Reads what is saved. Whatever makes no sense counts as never chosen. */
function load() {
  const calm = local.get(KEYS.calm), text = local.get(KEYS.text) ?? '';
  chosen = calm === '1' ? true : calm === '0' ? false : null;
  now.text = Object.hasOwn(TEXT, text) ? text as TextSize : 'normal';
  now.battery = local.get(KEYS.battery) === '1';
}

const told: (() => void)[] = [];
/** Calls `fn` whenever a choice changes: here, in another tab of this browser, or in the system's settings. */
export const onPrefs = (fn: () => void) => { told.push(fn); };
function changed() {
  now.calm = chosen ?? !!system?.matches;
  for (const fn of told) fn();
}

export function setCalm(on: boolean) { chosen = on; local.set(KEYS.calm, on ? '1' : '0'); changed(); }
export function setText(size: TextSize) { now.text = size; local.set(KEYS.text, size); changed(); }
export function setBattery(on: boolean) { now.battery = on; local.set(KEYS.battery, on ? '1' : '0'); changed(); }

load();
changed();
system?.addEventListener?.('change', changed);
// Another tab changed them: every tab goes by the last choice, at once. (With no key, all storage was cleared.)
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== null && !(Object.values(KEYS) as string[]).includes(e.key)) return;
  load();
  changed();
});

/** The least time between two pictures while saving the battery: at most 30 a second. */
const REST = 1000 / 30;
/**
 * Whether it is time for the next picture, `since` milliseconds after the last one. A screen can only be drawn on when it
 * asks for a picture, so with a little slack this always comes out on the same number of its turns, on any screen: every
 * second one at 60 a second, every third at 75, every fifth at 144, every sixth at 170.
 */
export const due = (since: number) => !now.battery || since >= REST - 2;
