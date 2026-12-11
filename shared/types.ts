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

export const PARTY = 'The whole party';
export const MAX_GROUP_NAME = 60;
export const MAX_TEXT = 280;

export const levelOf = (xp: number) => 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 20));
export const xpForLevel = (level: number) => 20 * (level - 1) ** 2;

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
}

export interface PlayerView {
  id: number;
  name: string;
  cls: HeroClass;
  xp: number;
  level: number;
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
  | { k: 'levelUp'; name: string; level: number };

export type ClientMsg =
  | { t: 'join'; room: string; name: string; cls: HeroClass }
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
  | { t: 'topic'; d: 1 | -1 }
  | { t: 'attack' }
  | { t: 'addAction'; text: string; owner: string; cardId: string | null }
  | { t: 'toggleAction'; id: string }
  | { t: 'delAction'; id: string }
  | { t: 'newSprint' }
  | { t: 'claimGm' }
  | { t: 'emote'; e: number };

export type ServerMsg =
  | { t: 'state'; s: RoomView }
  /** [id, x, y, dir, moving] for every hero in the realm. */
  | { t: 'pos'; p: [number, number, number, number, number][] }
  | { t: 'fx'; fx: Fx }
  | { t: 'error'; msg: string };
