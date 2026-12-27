// The little pictures beside the words on buttons, boards and lists. Each stands for one thing, wherever that thing is named.
import { sprite } from './sprites';

/** One letter to a pixel of the drawings below, in the colours of the world. */
export const INKS: Record<string, string> = {
  k: '#2e1a12', w: '#ffffff', s: '#aab4c8', S: '#6b7488', y: '#f2bd36', Y: '#fff2a0', o: '#e8892b', r: '#d94a3c', p: '#ff8a7a',
  t: '#9a5a2a', h: '#c9772f', n: '#c79a4a', c: '#f8e8c0', g: '#5cb84a', G: '#2f8a3a', b: '#3f7fc0', B: '#8fd3f4', v: '#8a55d8',
};
/** How many pixels a drawing is wide and high, before its outline and with it. */
export const ART = 10, SIDE = ART + 2;

/** What each one stands for, and its rows. Rows may be left out at the bottom. */
export const ICONS = {
  // the three kinds of card, as they look in the world
  treasure: ['a treasure', '.hhhhhhhh. hhyhhhhyhh hhyhhhhyhh hhyhhhhyhh yyyyYYyyyy hhyhyyhyhh hhyhhhhyhh hhyhhhhyhh hhyhhhhyhh'],
  monster: ['a monster', 'c........c cc......cc .rrrrrrrr. rrrrrrrrrr rwwrrrrwwr rwkrrrrkwr rrrrrrrrrr rkwkwwkwkr rrrrrrrrrr .rr.rr.rr.'],
  quest: ['a quest', 'tcccccccct tcccccccct .cccccccc. .cttttttc. .cccccccc. .ctttttcc. .ccccccrr. .ctttccrr. tcccccccct tcccccccct'],
  // the stages
  gather: ['the Gather', '..nn..nn.. ...nnnn... ...rrrr... ..nnnnnn.. .nnnnnnnn. .ncnnnnnn. nncnnnnnnn nncnnnnnnn nnnnnnnnnn .nnnnnnnn.'],
  muster: ['the Muster', '.tt....... .tbbbbbbb. .tbbbbbbbb .tbbyybbb. .tbbyybb.. .tbbbbbbb. .tbbbbbbbb .t........ .t........ .t........'],
  vote: ['the Tribute', '.....yyyy. .....yYYy. .....oooo. .....yyyy. yyyy.oooo. yYYy.yyyy. oooo.oooo. yyyy.yyyy. oooo.oooo. yyyy.yyyy.'],
  adventure: ['the Adventure', '....o..... ...oo..... ..ooyo.o.. ..oyyooo.. .ooyYyoo.. .oyYYYyo.. .oyYYYyo.. .nnnnnnn.. ...nnn.... ...nnn....'],
  chronicle: ['the Chronicle', '.......... .ccc..ccc. ccccttcccc cttcttcttc ccccttcccc cttcttcttc ccccttcccc ccccttcccc rrrrrrrrrr'],
  // things to do with a card
  add: ['adding a card', 'cccccccc.. cttttttc.. cccccccc.. cttcckkkk. cccckkggk. cttckkggkk cccckggggg cccckggggg ....kkggkk ......gg..'],
  edit: ['rewording or renaming', '.......pp. ......pppp .....ysspp ....yyyss. ...yyyyy.. ..yyyyy... .cyyyy.... .ccyy..... kccc...... kk........'],
  delete: ['taking something away for good', '...ssss... ssssssssss .......... .ssssssss. .sSsSSsSs. .sSsSSsSs. .sSsSSsSs. .sSsSSsSs. .sSsSSsSs. .ssssssss.'],
  split: ['splitting a card from its group', 's........s ss......ss .ss....ss. ..ss..ss.. ...ssss... ....yy.... rrr.yy.rrr r.rr..rr.r r.r....r.r rrr....rrr'],
  // the fight
  slay: ['slaying the monster at once', '....ww.... ....ws.... ....ws.... ....ws.... ....ws.... ....ws.... .yyyyyyyy. ....tt.... ....tt.... ....yy....'],
  slain: ['a monster that was slain', '...ssss... ..ssssss.. .ssskksss. .sskkkkss. .ssskksss. .ssskksss. .ssssssss. .ssssssss. gssssssssg gggggggggg'],
  duel: ['a duel', 'ww......ww wss....ssw .wss..ssw. ..wssssw.. ...wssw... ..sswwss.. y.ss..ss.y .yy....yy. .tyy..yyt. tt......tt'],
  hp: ['hit points', '.rrr..rrr. rpprrrrrrr rprrrrrrrr rrrrrrrrrr rrrrrrrrrr .rrrrrrrr. ..rrrrrr.. ...rrrr... ....rr....'],
  cheer: ['a cheer', '.......yyy .....yyyyy yyyyyyyyyy yyyyyyyyyy .rrr.yyyyy .rrr...yyy .rrr...... .r.r......'],
  accepted: ['a quest that was accepted', '..yyyyyy.. .yyyccyyy. .yyccccyy. .yyccccyy. .yyyccyyy. .yyyyyyyy. ..yyyyyy.. ..rr..rr.. .rrr..rrr. .rr....rr.'],
  // the party
  gm: ['the Game Master', '..y....y.. .yy.BB.yy. .y.BwBB.y. .y.BBBb.y. .yy.Bb.yy. ..yyyyyy.. ....tt.... ....tt.... ....tt.... ....tt....'],
  ready: ['a hero who is ready', '........GG cccccccGGG ccccccGGG. cGcccGGGc. cGGcGGGcc. cGGGGGccc. ccGGGcccc. cccGccccc. ccccccccc.'],
  unready: ['not being ready yet', '.......... ccccccccc. ccccccccc. ccccccccc. ccccccccc. ccccccccc. ccccccccc. ccccccccc. ccccccccc.'],
  away: ['heroes who are away', '....yyy... ..yyyy.... .yyyy..... .yyy...... yyyy...... yyyy.....y .yyyy...yy .yyyyyyyy. ..yyyyyy.. ....yyy...'],
  xp: ['experience', '....yy.... ....yy.... ...yyyy... yyyyYYyyyy .yyYYYYyy. ..yyyyyy.. ..yyyyyy.. .yyy..yyy. .yy....yy.'],
  // the rest of the realm
  beer: ['beer', '.www.www.. wwwwwwww.. nnwnnwnnnn nnnnnnnn.n ssssssss.n nnnnnnnn.n nnnnnnnnnn ssssssss.. nnnnnnnn..'],
  mood: ['the mood well', '..rrrrrr.. .rrrrrrrr. rrrrrrrrrr .t..nn..t. .t..nn..t. .t......t. ssssssssss sSssSssSss ssSssSssSs .ssssssss.'],
  timer: ['the hourglass', 'tttttttttt .wwwwwwww. .wyyyyyyw. ..wyyyyw.. ...wyyw... ...wyyw... ..wwywww.. .wwyyyyww. .wyyyyyyw. tttttttttt'],
  photo: ['the group photo', 'yyyyyyyyyy yBBBBBBBBy yBBBBBwwBy yBBGBBBBBy yBGGGBBGBy yGGGGGGGGy yggggggggy yyyyyyyyyy'],
  // the page itself
  invite: ['the invite link', '.......... cccccccccc ctcccccctc cctcccctcc cccttttccc ccccrrcccc ccccrrcccc cccccccccc cccccccccc'],
  copy: ['copying', 'ccccccc... ctttttc... cckkkkkkk. ctkccccccc cckctttttc ctkccccccc cckctttttc ..kccccccc ..kctttttc ..kccccccc'],
  download: ['downloading', '....gg.... ....gg.... ....gg.... .gggggggg. ..gggggg.. ...gggg... ....gg.... ss......ss ssssssssss ssssssssss'],
  settings: ['the settings', '....ss.... .ss.ss.ss. .ssssssss. ..ss..ss.. sss....sss sss....sss ..ss..ss.. .ssssssss. .ss.ss.ss. ....ss....'],
  sound: ['sound that is on', '....s..... ...ss...y. ..sss.y..y sssss..y.y sssss..y.y sssss..y.y sssss..y.y ..sss.y..y ...ss...y. ....s.....'],
  soundOff: ['sound that is off', '....s..... ...ss..... ..sss..... sssss.p..p sssss..pp. sssss..pp. sssss.p..p ..sss..... ...ss..... ....s.....'],
  music: ['music that is on', '...vvvvvvv ...vvvvvvv ...v.....v ...v.....v ...v.....v ...v.....v .vvv...vvv vvvv..vvvv vvvv..vvvv .vv....vv.'],
  musicOff: ['music that is off', '..vvvv.... ..vvvv.... ..v....... ..v...p..p ..v....pp. ..v....pp. vvv...p..p vvv....... vvv.......'],
  unfold: ['showing more', '.......... .......... .......... cccccccccc .cccccccc. ..cccccc.. ...cccc... ....cc....'],
  fold: ['showing less', '.......... .......... ....cc.... ...cccc... ..cccccc.. .cccccccc. cccccccccc'],
  close: ['closing a box', 'cc......cc ccc....ccc .ccc..ccc. ..cccccc.. ...cccc... ...cccc... ..cccccc.. .ccc..ccc. ccc....ccc cc......cc'],
  trouble: ['trouble with the connection', '....yy.... ....yy.... ...yyyy... ...ykky... ..yykkyy.. ..yykkyy.. .yyyyyyyy. .yyykkyyy. yyyykkyyyy yyyyyyyyyy'],
} satisfies Record<string, [means: string, art: string]>;
export type IconName = keyof typeof ICONS;

/** The drawing itself, painted once. */
const art = (name: IconName) => sprite(`ui|${name}`, ART, ART, (g) => ICONS[name][1].split(' ').forEach((row, y) => [...row].forEach((c, x) => {
  if (c === '.') return;
  g.fillStyle = INKS[c];
  g.fillRect(x, y, 1, 1);
})));

/**
 * An icon to put beside its word. It is hidden from screen readers, for the word says it already: a button with nothing
 * but an icon needs a `title` and an `aria-label`. `big` goes with a title.
 */
export function icon(name: IconName, big = false): HTMLCanvasElement {
  const pic = document.createElement('canvas');
  pic.width = pic.height = SIDE;
  pic.className = big ? 'icon big' : 'icon';
  pic.setAttribute('data-icon', name);
  pic.setAttribute('aria-hidden', 'true');
  pic.getContext('2d')!.drawImage(art(name), 0, 0);
  return pic;
}

/**
 * How many of the screen's own pixels one pixel of the drawings takes, beside words and beside titles, where the boxes'
 * pixels are `scale` of the screen's. Always a whole number, or the edges would blur.
 */
export const dots = (scale: number) => ({ small: Math.max(1, Math.round(scale - 0.1)), big: Math.max(2, Math.round(scale * 5 / 3)) });

/** Whether the boxes are so narrow, on a small phone or just before they stand as on one, that more of the words stand alone. */
export const few = (width: number) => width < 380 || (width >= 600 && width < 700);

/** Sets the size of all icons for boxes that are drawn `ui` times as big, in a window `width` of their own pixels wide. */
export function sizeIcons(ui: number, width: number) {
  const scale = ui * (globalThis.devicePixelRatio || 1), { small, big } = dots(scale), { style } = document.documentElement;
  style.setProperty('--dot', `${small / scale}px`);
  style.setProperty('--dot-big', `${big / scale}px`);
  document.documentElement.toggleAttribute('data-few-icons', few(width));
}
