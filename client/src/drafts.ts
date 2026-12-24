import type { RoomView } from '../../shared/types';
import { session } from './store';

/** A quest someone has begun to write but not pledged. */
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

/** Half-written quests, each under the topic it was begun at. They stay in this tab, and nobody else sees them. */
export const drafts = {
  get: (topic: string) => kept.get(topic),
  /** Keeps what stands in a topic's form, or forgets it when that is nothing. */
  set(topic: string, draft: Draft | null) {
    if (draft) kept.set(topic, draft); else if (!kept.delete(topic)) return;
    save();
  },
  /** Drops the drafts of another realm, and of topics that are gone. */
  tidy(room: RoomView) {
    if (realm !== room.code) load(room.code);
    // Before the adventure a card grouped away can still be split off again; only a burned one is gone for good.
    const topics = new Set(room.phase === 'adventure' ? room.topicOrder : room.cards.map((c) => c.id));
    const gone = [...kept.keys()].filter((id) => !topics.has(id));
    for (const id of gone) kept.delete(id);
    if (gone.length) save();
  },
};
