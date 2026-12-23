import { createHash } from 'node:crypto';
import { bare, isGlitch, unstruck } from '../shared/text.ts';

/**
 * Who may play a hero. There are no accounts: each browser keeps a random secret, and a hero's name in a
 * realm belongs to the first secret that joins with it. Only hashes are kept, and they never leave the server.
 */
export interface HeroKey {
  name: string;
  /** Usually one; a released hero who rejoins from a new browser adds another, and the old one goes on working. */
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

/**
 * Lets a browser in as the hero it typed, claiming the name if it is free. Returns the hero's name as the realm
 * spells it, or null (with nothing changed) if the name belongs to someone else. `known` is every hero in the
 * realm, including those from before secrets existed, who belong to whoever joins as them first. `glitched`: the name was typed as glitch text.
 */
export function admit(heroes: HeroKey[], known: Iterable<string>, typed: string, hash: string, glitched = false): string | null {
  const keyOf = (name: string) => heroes.find((h) => h.name === name);
  const alike = [...known].filter((n) => sameName(n, keyOf(n)?.glitch || isGlitch(n), typed, glitched));
  // An old realm may hold both "Ann" and "ann": they stay two heroes, each reached by its exact name.
  const name = alike.includes(typed) ? typed
    : alike.find((n) => keyOf(n)?.hashes.includes(hash)) ?? alike.find(keyOf) ?? alike[0] ?? typed;
  const key = keyOf(name);
  if (!key) heroes.push({ name, hashes: [hash], ...(glitched && name === typed && { glitch: true }) });
  else if (key.hashes.includes(hash)) delete key.open;
  else if (key.open) { key.hashes.push(hash); delete key.open; }
  else return null;
  return name;
}
