import { createHash } from 'node:crypto';
import { bare, isGlitch, unstruck } from '../shared/text.ts';

/**
 * Who may play a hero. There are no accounts: each browser keeps a random secret, and a hero's name in a
 * realm belongs to the first secret that joins with it. Only hashes are kept, and they never leave the server.
 */
export interface HeroKey {
  name: string;
  /**
   * Usually one; a released hero who rejoins from a new browser adds another, and the old one goes on working.
   * None if its only browser went on to play a hero that was released: then nobody can, until this one is released too.
   */
  hashes: string[];
  /** The Game Master released this name: the next browser to join with it is let in. */
  open?: boolean;
  /** The name was typed as glitch text (its marks have since been trimmed, so it may no longer show). */
  glitch?: boolean;
}

/** Hashes a browser's secret for one realm, or null if it isn't one (a page from before secrets existed sends none). */
export const hashToken = (code: string, token: unknown) =>
  typeof token === 'string' && /^[\w-]{16,128}$/.test(token) ? createHash('sha256').update(`${code}:${token}`).digest('hex') : null;

/**
 * Names that look alike fold to the same thing: capitals, spaces, punctuation, invisible characters and strokes
 * through the letters don't count, and for a glitched name nor do any of the marks on it.
 */
export function foldName(name: string, glitched = isGlitch(name)) {
  const plain = unstruck(glitched ? bare(name) : name.normalize('NFKC')).toUpperCase().toLowerCase();
  return plain.replace(/[\s\p{P}\p{Default_Ignorable_Code_Point}]/gu, '') || plain;
}

/**
 * Whether two names would be taken for each other. Marks tell real names apart (José and Jose), but nobody can tell
 * which of those a glitched name is meant to be, so it is the same as both.
 */
export const sameName = (a: string, aGlitched: boolean, b: string, bGlitched: boolean) =>
  foldName(a, aGlitched) === foldName(b, bGlitched) || ((aGlitched || bGlitched) && foldName(a, true) === foldName(b, true));

/** The names the village knows from old tales. */
export type Famous = 'gandalf' | 'arthur';
/** Which of them a hero is called, if any, however they spell it. */
export const fameOf = (name: string, glitched: boolean): Famous | null =>
  (['gandalf', 'arthur'] as const).find((f) => sameName(name, glitched, f, false)) ?? null;

/** The hero a browser is let in as and the ones to `forget` for it, or why it is turned away. */
export type Admission = { name: string; forget: string[] } | { why: 'name' } | { why: 'hero'; hero: string };

/**
 * Lets a browser in as the hero it typed, claiming the name if it is free. `name` is the hero's as the realm spells
 * it; if the browser is turned away, `heroes` is unchanged. `known` is every hero in the realm, including those from
 * before secrets existed, who belong to whoever joins as them first. `glitched`: the name was typed as glitch text.
 *
 * A browser plays one hero in a realm, so one that has a hero is let in under another name only if the Game Master
 * released that name, or its own hero has done nothing that counts (`counts`), as when a name was mistyped. It then
 * gives up the hero it had: one that counts stays, for the Game Master to release, and one that doesn't is forgotten.
 * Realms from before this rule may hold several heroes of one browser, which it can still join by their names.
 */
export function admit(heroes: HeroKey[], known: Iterable<string>, typed: string, hash: string, glitched: boolean, counts: (name: string) => boolean): Admission {
  const keyOf = (name: string) => heroes.find((h) => h.name === name);
  const alike = [...known].filter((n) => sameName(n, keyOf(n)?.glitch || isGlitch(n), typed, glitched));
  // An old realm may hold both "Ann" and "ann": they stay two heroes, each reached by its exact name.
  const name = alike.includes(typed) ? typed
    : alike.find((n) => keyOf(n)?.hashes.includes(hash)) ?? alike.find(keyOf) ?? alike[0] ?? typed;
  const key = keyOf(name);
  if (key?.hashes.includes(hash)) { delete key.open; return { name, forget: [] }; }

  const mine = heroes.filter((h) => h.hashes.includes(hash));
  const held = key?.open ? undefined : mine.find((h) => counts(h.name));
  if (held) return { why: 'hero', hero: held.name };
  if (key && !key.open) return { why: 'name' };

  const forget: string[] = [];
  for (const h of mine) {
    h.hashes = h.hashes.filter((x) => x !== hash);
    // Another browser may play it too, if it was ever released.
    if (h.hashes.length || counts(h.name)) continue;
    heroes.splice(heroes.indexOf(h), 1);
    forget.push(h.name);
  }
  if (key) { key.hashes.push(hash); delete key.open; }
  else heroes.push({ name, hashes: [hash], ...(glitched && name === typed && { glitch: true }) });
  return { name, forget };
}
