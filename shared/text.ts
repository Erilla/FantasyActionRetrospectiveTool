/** Text that players type: tidied the same way in the browser and on the server. */

/** Splits text into what a reader sees as single characters: an emoji family or a flag is one. */
export const characters = (s: string) =>
  // Older browsers lack the segmenter; there, only halves of a character code are kept together.
  typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment) : [...s];

/** Cuts text to `max` UTF-16 units (what an input's maxlength counts), never through the middle of a character. */
function cut(s: string, max: number) {
  if (s.length <= max) return s;
  let out = '';
  for (const ch of characters(s)) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  // A single joined-up character longer than the limit: keep as many of its parts as fit.
  if (!out) for (const part of s) { if (out.length + part.length > max) break; out += part; }
  return out.replace(/[\s\u200d]+$/u, '');
}

/**
 * One line of text as it is saved and shown: spaces and line breaks run together, and characters that break text,
 * hide in it or reorder what follows it are dropped. Joiners and direction marks that real scripts and emoji need
 * are kept. Anything that isn't text, or has nothing to see in it, comes back empty.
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
  return /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{M}\u2800]/u.test(text) ? cut(text, max) : '';
}
