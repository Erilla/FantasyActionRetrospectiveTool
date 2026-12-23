/** Text that players type: tidied the same way in the browser and on the server. */

/** Splits text into what a reader sees as single characters: an emoji family or a flag is one. */
export const characters = (s: string) =>
  // Older browsers lack the segmenter; there, only halves of a character code are kept together.
  typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment) : [...s];

// ---------- glitch text ----------
//
// Glitch ("Zalgo") text piles combining marks on letters. Text is composed first, so that an ordinary accent is part
// of its letter; what is left over is counted. The marks meant for any letter (`LOOSE`) seldom come even in twos in
// real writing. The marks that belong to one script (Thai tones, Hindi vowels, Hebrew points) do pile up there, but
// not the same one over and over.

/** Combining marks that belong to no one script: accents, rings, strokes, enclosing shapes. */
const LOOSE = /[\u0300-\u034e\u0350-\u036f\u0488\u0489\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/u;
const LOOSE_ALL = new RegExp(LOOSE, 'gu');
const BELOW = /[\u0316-\u0319\u031c-\u0333\u0339-\u033c\u0345\u0347-\u0349\u034d\u034e\u0353-\u0356\u0359\u035a\u035c\u035f\u0362\u1ab5-\u1aba\u1abd\u1dc2\u1dca\u1dcf\u1dfd\u1dff\u20e8\u20ec-\u20ef\ufe27-\ufe2d]/u;
const THROUGH = /[\u0334-\u0338\u0488\u0489\u20d2\u20d3\u20d8-\u20da\u20dd-\u20e0\u20e2-\u20e6\u20ea\u20eb]/u;
/** All the marks on one letter, with any invisible characters put between them. */
const STACK = /[\p{M}\p{Default_Ignorable_Code_Point}]+/gu;
/** A mark that takes no width of its own. Tibetan stacks whole letters this way, so it is let off the count. */
const MARK = /(?!\p{Default_Ignorable_Code_Point})[\p{Mn}\p{Me}]/u;
const TIBETAN = /[\u0f00-\u0fff]/;

const tally = (marks: string[]) => {
  const n = new Map<string, number>();
  for (const m of marks) n.set(m, (n.get(m) ?? 0) + 1);
  return n;
};

/** Whether text has marks piled on its letters as no real writing does. */
export function isGlitch(s: string): boolean {
  const text = s.normalize('NFC');
  let twos = 0, threes = 0;
  for (const [stack] of text.matchAll(STACK)) {
    const marks = [...stack].filter((c) => MARK.test(c));
    const loose = marks.filter((c) => LOOSE.test(c)).length;
    if (loose >= 4) return true;
    if (loose >= 3) threes++;
    if (loose >= 2) twos++;
    const own = marks.filter((c) => !LOOSE.test(c) && !TIBETAN.test(c));
    if (own.length > 8 || Math.max(0, ...tally(own).values()) >= 8) return true;
  }
  const letters = text.match(/[^\s\p{M}\p{Default_Ignorable_Code_Point}]/gu)?.length ?? 0;
  return threes >= 2 || (twos >= 3 && twos * 2 >= letters);
}

/** Trims piles of marks to what fits in a line: on glitch text, two above, one below and one through each letter. */
function trimMarks(text: string) {
  const glitch = isGlitch(text);
  return text.replace(STACK, (stack) => {
    let above = 0, below = 0, through = 0, own = 0;
    const seen = new Map<string, number>();
    return [...stack].filter((c) => {
      if (!MARK.test(c)) return true;
      if (LOOSE.test(c)) return !glitch || (THROUGH.test(c) ? through++ < 1 : BELOW.test(c) ? below++ < 1 : above++ < 2);
      const n = (seen.get(c) ?? 0) + 1;
      seen.set(c, n);
      return n <= 2 && (TIBETAN.test(c) || own++ < 8);
    }).join('');
  }).normalize('NFC');
}

/** The letters under any accents, strokes and rings. */
export const bare = (s: string) => s.normalize('NFKD').replace(LOOSE_ALL, '').normalize('NFKC');
/** Text without the strokes and shapes drawn through or round its letters, which no alphabet relies on. */
export const unstruck = (s: string) => s.replace(new RegExp(THROUGH, 'gu'), '').replace(/(\p{Mn})\1+/gu, '$1');

// ---------- limits ----------

/** How much of a limit text uses: UTF-16 units, as an input's maxlength counts them, but with loose marks free. */
export const size = (s: string) => s.length - (s.match(LOOSE_ALL)?.length ?? 0);

/** Cuts text to size, never through the middle of a character. */
function cut(s: string, max: number) {
  if (size(s) <= max) return s;
  let out = '', used = 0;
  for (const ch of characters(s)) {
    if ((used += size(ch)) > max) break;
    out += ch;
  }
  // A single joined-up character longer than the limit: keep as many of its parts as fit.
  if (!out) for (const part of s) { if (size(out + part) > max) break; out += part; }
  return out;
}

/**
 * What a box may hold while it is typed in: the limit, and no more marks on a letter than it takes to see that they
 * are glitch text, which is for the server to notice and trim. `max` is what `clean` will be given.
 */
export const fit = (s: string, max: number) => cut(s.replace(STACK, (stack) => {
  let marks = 0;
  return [...stack].filter((c) => !MARK.test(c) || marks++ < 12).join('');
}), max);

/**
 * One line of text as it is saved and shown: spaces and line breaks run together, and characters that break text,
 * hide in it or reorder what follows it are dropped. Joiners and direction marks that real scripts and emoji need
 * are kept, and glitch text is trimmed. Anything that isn't text, or has nothing to see in it, comes back empty.
 */
export function clean(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  const text = s
    // half characters; invisible spacers and fillers; controls that turn text around
    .replace(/[\p{Cs}\u00ad\u180e\u200b\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff0-\ufffb]/gu, '')
    // invisible tags, except where they spell out a flag
    .replace(/(\u{1f3f4}[\u{e0020}-\u{e007e}]+\u{e007f})|[\u{e0000}-\u{e007f}]/gu, '$1')
    .replace(/[\s\u0085]+/g, ' ')
    .replace(/\p{Cc}/gu, '')
    .normalize('NFC')
    .trim();
  if (!/[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{M}\u2800]/u.test(text)) return '';
  return cut(trimMarks(text), max).replace(/[\s\u200d]+$/u, '');
}
