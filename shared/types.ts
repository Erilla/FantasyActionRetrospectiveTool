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

/** Per-hero tallies of play for the sprint (not about the cards): see the Chronicle's awards. */
export type StatKey =
  | 'beers' | 'sips' | 'cheers' | 'monsterDmg' | 'kills' | 'bigHit' | 'dummyDmg' | 'logs' | 'stones' | 'gongs' | 'lamps'
  | 'crops' | 'moods' | 'emotes' | 'treasureCheers' | 'distance' | 'trees' | 'rocks' | 'gems';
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

export const PARTY = 'The whole party';
export const MAX_GROUP_NAME = 60;
export const MAX_TEXT = 280;

export const levelOf = (xp: number) => 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 20));
export const xpForLevel = (level: number) => 20 * (level - 1) ** 2;

export interface CardView {
  id: string;
  kind: CardKind;
  /** null while the card is still sealed (gather phase, someone else's card). */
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
}

export interface PlayerView {
  id: number;
  name: string;
  cls: HeroClass;
  xp: number;
  level: number;
  /** Sips left in the tankard this hero holds, or 0. */
  beer: number;
}

export interface RoomView {
  code: string;
  sprint: number;
  phase: Phase;
  gm: string;
  gmOnline: boolean;
  players: PlayerView[];
  cards: CardView[];
  actions: ActionView[];
  topicOrder: string[];
  topicId: string | null;
  you: { id: number; name: string; left: Purse };
  /** Which lamp posts are lit. */
  lamps: boolean[];
  /** How many heroes dropped each mood stone this sprint (index 0 = stormy); who dropped which stays secret. */
  mood: number[];
  /** The stone you dropped this sprint, 1–5, or 0 for none yet. */
  myMood: number;
  /** Trees and rocks struck this sprint: tile index → blows so far (FELL_HITS or more means it's gone). */
  felled: Record<string, number>;
  /** What every hero got up to this sprint; nothing secret. */
  stats: Stats;
}

export type Fx =
  | { k: 'hit'; by: number; dmg: number }
  | { k: 'slain'; text: string }
  | { k: 'cheer'; by: number }
  | { k: 'emote'; by: number; e: number }
  | { k: 'coin' }
  | { k: 'card'; kind: CardKind }
  | { k: 'phase'; phase: Phase }
  | { k: 'quest' }
  | { k: 'questDone'; owner: string }
  | { k: 'levelUp'; name: string; level: number }
  /** A hero poked something in the world; `i` picks which one (a crop), `v` is the dummy's damage. */
  | { k: 'poke'; by: number; what: Poke; i?: number; v?: number }
  /** Every lamp in the square is lit. */
  | { k: 'aglow' }
  /** A blow at a tree or rock on tile `i`; `done` when it falls or breaks, `gem` if a gem turned up. */
  | { k: 'chop'; by: number; i: number; hits: number; done: boolean; gem: boolean };

export type ClientMsg =
  | { t: 'join'; room: string; name: string; cls: HeroClass }
  | { t: 'move'; x: number; y: number; dir: number; moving: boolean }
  | { t: 'addCard'; kind: CardKind; text: string }
  | { t: 'delCard'; id: string }
  | { t: 'vote'; id: string; coin: Coin; d: 1 | -1 }
  /** Muster card `id` (and any group it leads) into the group of card `into`. */
  | { t: 'group'; id: string; into: string }
  /** Split card `id` back out of its group. */
  | { t: 'ungroup'; id: string }
  | { t: 'nameGroup'; id: string; name: string }
  | { t: 'phase'; phase: Phase }
  | { t: 'topic'; d: 1 | -1 }
  | { t: 'attack' }
  | { t: 'addAction'; text: string; owner: string; cardId: string | null }
  | { t: 'toggleAction'; id: string }
  | { t: 'delAction'; id: string }
  | { t: 'newSprint' }
  | { t: 'claimGm' }
  | { t: 'emote'; e: number }
  | { t: 'poke'; what: Poke; i?: number }
  | { t: 'lamp'; i: number }
  /** Chop the tree or mine the rock on tile `i`. */
  | { t: 'chop'; i: number }
  /** Drop a mood stone in the well: 1 (stormy) to 5 (sunny). */
  | { t: 'mood'; v: number };

export type ServerMsg =
  | { t: 'state'; s: RoomView }
  /** [id, x, y, dir, moving] for every hero in the realm. */
  | { t: 'pos'; p: [number, number, number, number, number][] }
  | { t: 'fx'; fx: Fx }
  | { t: 'error'; msg: string };
