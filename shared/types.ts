export type CardKind = 'treasure' | 'monster' | 'quest';
export type Phase = 'gather' | 'muster' | 'vote' | 'adventure' | 'chronicle';
export type Coin = 'gold' | 'silver' | 'copper';
export type HeroClass = 'knight' | 'mage' | 'ranger' | 'rogue' | 'cleric';
export type Purse = Record<Coin, number>;

export const PHASES: Phase[] = ['gather', 'muster', 'vote', 'adventure', 'chronicle'];
export const KINDS: CardKind[] = ['treasure', 'monster', 'quest'];
export const COINS: Coin[] = ['gold', 'silver', 'copper'];
export const CLASSES: HeroClass[] = ['knight', 'mage', 'ranger', 'rogue', 'cleric'];

/** How many of each coin every hero gets per retro. */
export const COIN_LIMIT: Purse = { gold: 1, silver: 3, copper: 5 };
/** How much each coin counts towards a card's score. */
export const COIN_VALUE: Purse = { gold: 5, silver: 2, copper: 1 };

/** The signature attack of each class. */
export const ATTACK_NAME: Record<HeroClass, string> = {
  knight: 'Sword Wave', mage: 'Fireball', ranger: 'Arrow Shot', rogue: 'Dagger Throw', cleric: 'Holy Smite',
};

/** What a group of cards of each kind is called. */
export const GROUP_NAME: Record<CardKind, string> = { monster: 'pack', treasure: 'hoard', quest: 'company' };

/** Things in the world a hero can poke with E; every hero sees and hears the result. */
export type Poke = 'fire' | 'stone' | 'gong' | 'harvest' | 'dummy' | 'splash' | 'beer' | 'sip' | 'cheers';
export const POKES: Poke[] = ['fire', 'stone', 'gong', 'harvest', 'dummy', 'splash', 'beer', 'sip', 'cheers'];
/** Sips in a tankard, and how long it stays full before it goes flat. */
export const BEER_SIPS = 5;
export const BEER_TIME = 60_000;

/** Per-hero tallies of play in this realm (not about the cards): see the Chronicle's awards. */
export type StatKey =
  | 'beers' | 'sips' | 'cheers' | 'monsterDmg' | 'kills' | 'bigHit' | 'dummyDmg' | 'logs' | 'stones' | 'gongs' | 'lamps'
  | 'crops' | 'moods' | 'emotes' | 'treasureCheers' | 'distance' | 'trees' | 'rocks' | 'gems'
  | 'duelWins' | 'duelLosses' | 'duelDmg'
  /** For the secret awards: whether they were there with a living monster in front, times they set off the duck, pulled the sword, or led a conga. */
  | 'faced' | 'ducks' | 'swords' | 'congas';
export type Stats = Record<string, Partial<Record<StatKey, number>>>;
/** How many lamp posts light the square and its roads. */
export const LAMP_COUNT = 6;
/** The stones a hero can drop in the mood well, from stormy (1) to sunny (5). */
export const MOODS = [
  { name: 'Stormy', colour: '#5b5f8a' },
  { name: 'Rainy', colour: '#4f8fd0' },
  { name: 'Cloudy', colour: '#b9b3a6' },
  { name: 'Bright', colour: '#ffd54a' },
  { name: 'Sunny', colour: '#ff9a4a' },
];

/** Duels in the Proving Grounds: hit points, how long a bout lasts, and how long a challenge waits for an answer. */
export const DUEL_HP = 100;
export const DUEL_TIME = 90_000;
export const CHALLENGE_TIME = 15_000;
/** How close you must stand to a hero for C to challenge them (the party list reaches anyone). */
export const CHALLENGE_REACH = 48;
/** Each class's duel blow: reach in pixels, damage range, and the pause between blows. Close fighters hit harder and faster. */
export const DUEL_MOVE: Record<HeroClass, { reach: number; min: number; max: number; every: number }> = {
  knight: { reach: 56, min: 9, max: 13, every: 700 },
  rogue: { reach: 84, min: 6, max: 9, every: 450 },
  ranger: { reach: 170, min: 6, max: 9, every: 650 },
  mage: { reach: 140, min: 10, max: 14, every: 1000 },
  cleric: { reach: 120, min: 8, max: 11, every: 800 },
};
/** `closed`: the Game Master stepped back to the gather mid-bout, which shuts the ring, or `finale`: the dragon rose. Nobody wins either. */
export type DuelEnd = 'ko' | 'forfeit' | 'left' | 'time' | 'closed' | 'finale';

/** The bar and the Proving Grounds are shut during the gather, and the arena is under construction, so the party spends it adding cards. */
export const closedIn = (phase: Phase | undefined) => phase === 'gather';
/** Whether a hero nearby is offered as an opponent. While topics are faced or the chronicle is read it would be in the way; C still works. */
export const offersDuel = (phase: Phase | undefined) => phase === 'muster' || phase === 'vote';
/** What a hero is told when they try a place that is shut. */
export const CLOSED = {
  bar: 'The bar opens after the gather.',
  ring: 'The Proving Grounds open after the gather.',
};

/**
 * The finale between the Adventure and the Chronicle: a dragon rises, the pledged quests strike it, every hero has one
 * blow, and it falls. Each step lasts this long, in milliseconds; the blows end sooner once everyone here has struck.
 */
export const FINALE = { rise: 2000, quests: 5000, blows: 5000, fall: 2500 };
export type FinaleStep = keyof typeof FINALE;
export interface FinaleView {
  step: FinaleStep;
  /** How long the step had left when this view was sent, out of how long. */
  ms: number; of: number;
  /** The quests that strike, by the id of their action, in order. */
  quests: string[];
  /** The heroes here who have had their blow, by id. */
  struck: number[];
}

/** How long the spirit of the last tree speaks before the forest grows back. */
export const SPIRIT_TIME = 6500;
/** The least time between one hero's pulls at the sword. */
export const PULL_TIME = 1200;

export interface DuelView {
  /** The two duellists' hero ids, west and east. */
  a: number; b: number;
  names: [string, string];
  hp: [number, number];
  /** Milliseconds left when this view was sent. */
  ms: number;
}

/** The longest the Game Master's timer can run, in seconds. */
export const TIMER_MAX = 60 * 60;
/** Whether heroes can say that they are ready in this stage: only where each works through it at their own pace. */
export const readyIn = (phase: Phase) => phase === 'gather' || phase === 'muster' || phase === 'vote';
/** How many of the heroes who are here are ready. */
export const readyCount = (room: Pick<RoomView, 'players'>) => ({ ready: room.players.filter((p) => p.ready).length, of: room.players.length });

export const MAX_GROUP_NAME = 60;
export const MAX_TEXT = 280;

export const levelOf = (xp: number) => 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 20));
export const xpForLevel = (level: number) => 20 * (level - 1) ** 2;

/**
 * Flat XP, each paid once per hero per realm, so that XP never hints at who wrote a card or how anyone voted:
 * for having added a card, however many (paid when the gather ends), and to the whole party when the tribute ends.
 */
export const CARD_BONUS = 40;
export const TRIBUTE_BONUS = 20;

export interface CardView {
  id: string;
  kind: CardKind;
  /** The card's text. Everyone can read it from the gather on (someone else's gather card is drawn dimmed). */
  text: string | null;
  mine: boolean;
  /** Set on a card mustered into a group: the id of the group's lead card. Votes, topics and quests go to the lead. */
  parentId: string | null;
  /** A name the party gave the group (lead cards only); otherwise the lead card's text is its title. */
  title?: string;
  /** Coins the viewing player has placed on this card. */
  my: Purse;
  /** Everyone's coins; null until voting has finished. */
  coins: Purse | null;
  score: number | null;
  hp?: number;
  maxHp?: number;
  slain?: boolean;
  accepted?: boolean;
  cheers: number;
}

export interface ActionView {
  id: string;
  text: string;
  owner: string;
  cardId: string | null;
  done: boolean;
  /** Whether the viewing player may remove it: its owner, whoever pledged it, or the Game Master. */
  removable: boolean;
}

export interface PlayerView {
  id: number;
  name: string;
  cls: HeroClass;
  xp: number;
  level: number;
  /** Sips left in the tankard this hero holds, or 0. */
  beer: number;
  /** Typed glitch text, and looks the part until they pick a class. Nothing else about them changes. */
  cultist: boolean;
  /** Pulled the sword from the stone. */
  crown: boolean;
  /** Looks like a chicken for a while. Nothing else about them changes. */
  chicken: boolean;
  /** Has had one beer too many: walks with a sway and hiccups for a while. Nothing else about them changes. */
  tipsy: boolean;
  /** Is called Gandalf. */
  greyHat: boolean;
  /** Has said they are ready for the next stage. It is only what they said: nothing they did sets or clears it. */
  ready: boolean;
}

export interface RoomView {
  code: string;
  phase: Phase;
  gm: string;
  gmOnline: boolean;
  players: PlayerView[];
  cards: CardView[];
  actions: ActionView[];
  topicOrder: string[];
  topicId: string | null;
  /** The topics the party has been to and moved on from, by id. The one in front may be among them, if they came back to it. */
  pastTopics: string[];
  /** For the Game Master only (empty for everyone else): heroes who have left, whose names can be released. */
  away: string[];
  you: { id: number; name: string; left: Purse };
  /** Which lamp posts are lit. */
  lamps: boolean[];
  /** How many heroes dropped each mood stone (index 0 = stormy); who dropped which stays secret. */
  mood: number[];
  /** The stone you dropped, 1–5, or 0 for none yet. */
  myMood: number;
  /** Trees and rocks struck: tile index → blows so far (FELL_HITS or more means it's gone). */
  felled: Record<string, number>;
  /** What every hero got up to; nothing secret (others' mood stones are left out until the chronicle). */
  stats: Stats;
  /** The bout in the Proving Grounds, if one is on. */
  duel: DuelView | null;
  /** A challenge waiting for your answer, and one you sent that is waiting for theirs. */
  challenge: { from: number; name: string; ms: number } | null;
  challenging: { to: number; name: string; ms: number } | null;
  /** The hero the duck is following about, or null while it is at home on the pond. */
  duck: number | null;
  /** The sword in the stone, once a broken rock has revealed it: its tile, and whether it has been pulled out. */
  sword: { i: number; out: boolean } | null;
  /** The Game Master's timer: how long it has left as this was sent, and whether time is up. Nothing hangs on it. */
  timer: { ms: number; up: boolean } | null;
  /** The party is singing round the campfire. */
  song: boolean;
  /** The heroes dancing a conga, from the front of the line to the back; empty if there is none. */
  conga: number[];
  /** The whole party toasted together, and the bar is decked out until the stage ends. */
  bunting: boolean;
  /** The finale, while it runs. The party is still in the adventure then, but faces no topic. */
  finale: FinaleView | null;
}

export type Fx =
  | { k: 'hit'; by: number; dmg: number }
  | { k: 'slain'; text: string }
  | { k: 'cheer'; by: number }
  | { k: 'emote'; by: number; e: number }
  | { k: 'coin' }
  | { k: 'card'; kind: CardKind }
  | { k: 'phase'; phase: Phase }
  /** The Game Master's timer has just run out. */
  | { k: 'timeUp' }
  | { k: 'quest' }
  | { k: 'questDone'; owner: string }
  | { k: 'levelUp'; name: string; level: number }
  /** Hero `by` has just become a cultist. It says nothing about what they typed, or where. */
  | { k: 'cultist'; by: number; name: string }
  /** A hero poked something in the world; `i` picks which one (a crop), `v` is the dummy's damage. A mood stone's splash is nobody's (0). */
  | { k: 'poke'; by: number; what: Poke; i?: number; v?: number }
  /** Every lamp in the square is lit. */
  | { k: 'aglow' }
  /** A blow at a tree or rock on tile `i`; `done` when it falls or breaks, `gem` if a gem turned up. */
  | { k: 'chop'; by: number; i: number; hits: number; done: boolean; gem: boolean }
  /** The last tree, on tile `i`, has been felled: its spirit rises. When it has had its say, `regrow`: the forest is back. */
  | { k: 'spirit'; i: number }
  | { k: 'regrow' }
  /** A ghost crosses the square. */
  | { k: 'ghost' }
  /** The rock just broken on tile `i` held a sword in a stone. */
  | { k: 'sword'; i: number }
  /** Hero `by` pulled at the sword; `ok` if it came out. */
  | { k: 'pull'; by: number; ok: boolean }
  /** The party strikes up a song round the fire; a line of heroes begins to dance; the whole party has toasted together. */
  | { k: 'song' }
  | { k: 'conga' }
  | { k: 'round' }
  /** A duel blow from hero `by` landing on hero `on`. */
  | { k: 'duelHit'; by: number; on: number; dmg: number }
  | { k: 'duelStart'; a: number; b: number; names: [string, string] }
  /** Hero `by` has struck the dragon of the finale. */
  | { k: 'blow'; by: number }
  /** `win` is null for a draw. */
  | { k: 'duelEnd'; win: string | null; lose: string | null; how: DuelEnd };

/**
 * Why a join was turned away: `missing` (no realm has that code), `taken` (asked to found a realm that already
 * exists), `unreadable` (its save is damaged), `invalid` (not a usable code or name), `name` (the hero belongs to
 * someone else), `hero` (this browser already plays another hero here), `full` (too many heroes are in it), or `foundings` or `guesses` (too many new realms, or wrong codes,
 * from one connection or address).
 */
export type Refusal = 'missing' | 'taken' | 'unreadable' | 'invalid' | 'name' | 'hero' | 'full' | 'foundings' | 'guesses';

/** A quest as it was typed, and the card it is for. */
export interface Pledge { text: string; owner: string; cardId: string | null }

/** A card as it was typed, or with an `id` the new words for that one, which the realm did not take. */
export interface Returned { kind: CardKind; id?: string; text: string }

/** The code a connection is closed with when the player goes on in another window. */
export const TAKEN_OVER = 4000;

export type ClientMsg =
  /**
   * Joins an existing realm, or with `create` founds a new one (and never joins an existing one).
   * `token` is this browser's secret: it proves a returning hero is the same person.
   * `tab` tells one open page from another. A page that reconnects by itself says `again`: it then never takes over
   * from another page, and is closed with TAKEN_OVER instead.
   */
  | { t: 'join'; room: string; name: string; cls: HeroClass; token: string; create?: boolean; tab?: string; again?: boolean }
  | { t: 'move'; x: number; y: number; dir: number; moving: boolean }
  | { t: 'addCard'; kind: CardKind; text: string }
  | { t: 'delCard'; id: string }
  | { t: 'editCard'; id: string; text: string }
  | { t: 'vote'; id: string; coin: Coin; d: 1 | -1 }
  /** Muster card `id` (and any group it leads) into the group of card `into`. */
  | { t: 'group'; id: string; into: string }
  /** Split card `id` back out of its group. */
  | { t: 'ungroup'; id: string }
  | { t: 'nameGroup'; id: string; name: string }
  | { t: 'phase'; phase: Phase }
  /** The Game Master starts a timer of `secs` seconds (in place of any other), gives it `secs` more, or cancels it. */
  | { t: 'timer'; act: 'start' | 'extend'; secs: number }
  | { t: 'timer'; act: 'cancel' }
  /** Says you are ready for the next stage, or takes it back. `phase` is the stage you mean: it may just have ended. */
  | { t: 'ready'; yes: boolean; phase: Phase }
  | { t: 'topic'; d: 1 | -1 }
  /** The Game Master takes the party straight to topic `id`. By its id, so that an old list can't lead to the wrong one. */
  | { t: 'goTopic'; id: string }
  | { t: 'attack' }
  /** Your one blow at the dragon of the finale. */
  | { t: 'strike' }
  /** The Game Master skips the rest of the finale. */
  | { t: 'skipFinale' }
  /** The Game Master slays monster `id`, the topic in front, at once to move on. */
  | { t: 'slay'; id: string }
  /**
   * Pledges a quest. `accept` says it accepts the proposed quest `cardId`, which only the first to do so can; without
   * it, it is one more quest. Pages from before `accept` leave it out for both.
   */
  | { t: 'addAction'; accept?: boolean } & Pledge
  | { t: 'toggleAction'; id: string }
  | { t: 'delAction'; id: string }
  | { t: 'claimGm' }
  /** The Game Master hands the role to hero `to`, who must be here. */
  | { t: 'giveGm'; to: number }
  /** The Game Master lets the next browser to join as absent hero `name` play them (a lost secret). */
  | { t: 'release'; name: string }
  | { t: 'setClass'; cls: HeroClass }
  | { t: 'emote'; e: number }
  | { t: 'poke'; what: Poke; i?: number }
  | { t: 'lamp'; i: number }
  /** Chop the tree or mine the rock on tile `i`. */
  | { t: 'chop'; i: number }
  /** Pull at the sword in the stone. */
  | { t: 'pull' }
  /** Turn into a chicken for a while. */
  | { t: 'chicken' }
  /** Drop a mood stone in the well: 1 (stormy) to 5 (sunny). */
  | { t: 'mood'; v: number }
  /** Challenge hero `to` to a duel; answer one with `answer`; strike in a duel; give up a duel. */
  | { t: 'challenge'; to: number }
  | { t: 'answer'; yes: boolean }
  | { t: 'duelHit' }
  | { t: 'forfeit' };

export type ServerMsg =
  | { t: 'state'; s: RoomView }
  /** [id, x, y, dir, moving] for every hero in the realm. */
  | { t: 'pos'; p: [number, number, number, number, number][] }
  | { t: 'fx'; fx: Fx }
  /**
   * `quest` is what was typed for a proposal that someone else had already accepted, and `card` a card that came too
   * late or found the realm full. `msg` says what is wrong by itself: older pages show nothing else.
   */
  | { t: 'error'; msg: string; quest?: Pledge; card?: Returned }
  /** The join was turned down and nothing changed. With `why: 'hero'`, `hero` is the one this browser can go on as. */
  | { t: 'refused'; why: Refusal; room: string; msg: string; hero?: string }
  /** The server moves your hero (into or out of the duel ring); the client takes the new spot as its own. */
  | { t: 'place'; x: number; y: number };
