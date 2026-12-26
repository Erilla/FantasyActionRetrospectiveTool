import type { CardKind, RoomView } from '../../shared/types';
import { session } from './store';

/** Something begun but not sent. `owner` is a quest's; for a card begun away from its place it is the kind, and else empty. */
export interface Draft { text: string; owner: string }
const KEY = 'rq.drafts';

let realm: string | null = null;
let kept = new Map<string, Draft>();

function load(code: string) {
  realm = code;
  kept = new Map();
  try {
    const was = JSON.parse(session.get(KEY) ?? 'null') as { realm: string; drafts: [string, Draft][] } | null;
    if (was?.realm !== code) return;
    for (const [id, d] of was.drafts) if (typeof d.text === 'string' && typeof d.owner === 'string') kept.set(id, { text: d.text, owner: d.owner });
  } catch { /* damaged: start afresh */ }
}
function save() {
  if (kept.size) session.set(KEY, JSON.stringify({ realm, drafts: [...kept] })); else session.remove(KEY);
}

/** Where the drafts that are not quests are kept. A quest is kept under its topic's id alone, which has no space in it. */
export const draftKey = {
  card: (kind: CardKind) => `card ${kind}`,
  /** The card in the "Add card" box: apart from those at the places, so neither ever writes over the other. */
  quick: 'card anywhere',
  text: (id: string) => `text ${id}`,
  name: (id: string) => `name ${id}`,
};

/**
 * What is half written: a quest at each topic, a new card at each place, new words for a card and a name for a group.
 * They stay in this tab, and nobody else sees them.
 */
export const drafts = {
  get: (key: string) => kept.get(key),
  /** Keeps what stands in a box, or forgets it when that is nothing. */
  set(key: string, draft: Draft | null) {
    if (draft) kept.set(key, draft); else if (!kept.delete(key)) return;
    save();
  },
  /** Drops the drafts of another realm, and of topics, cards and groups that are gone. */
  tidy(room: RoomView) {
    if (realm !== room.code) load(room.code);
    // Before the adventure a card grouped away can still be split off again; only a burned one is gone for good.
    const topics = new Set(room.phase === 'adventure' ? room.topicOrder : room.cards.map((c) => c.id));
    const gone = [...kept.keys()].filter((key) => {
      const [what, id] = key.split(' ');
      if (what === 'card') return false;
      if (what === 'text') return !room.cards.some((c) => c.id === id);
      if (what === 'name') return !room.cards.some((c) => c.parentId === id);
      return !topics.has(key);
    });
    for (const id of gone) kept.delete(id);
    if (gone.length) save();
  },
};
