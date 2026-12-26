/** How long E must rest after a sip, in milliseconds, before it orders another beer: nobody drains one and orders the next by accident. */
export const PAUSE = 800;

/**
 * What E does at the bar, for a hero with `sips` left in hand. `held` says the key is repeating by itself, and `since`
 * is how long ago E was last pressed with a beer in hand, or too soon after one.
 */
export function atBar(sips: number, held: boolean, since: number): 'sip' | 'order' | 'wait' {
  if (sips) return 'sip';
  return held || since < PAUSE ? 'wait' : 'order';
}
