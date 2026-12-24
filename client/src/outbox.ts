import { MAX_TEXT, type ClientMsg, type Pledge, type Returned, type RoomView } from '../../shared/types';
import { clean } from '../../shared/text';

/** The messages that carry text a player wrote out. */
type Written = Extract<ClientMsg, { t: 'addCard' | 'editCard' | 'addAction' }>;
const written = (msg: ClientMsg): msg is Written => msg.t === 'addCard' || msg.t === 'editCard' || msg.t === 'addAction';
/** Text the realm has gone on this long without was turned down, not lost (it says why itself). */
const GIVE_UP = 5000;

/** How many times the realm holds what a message says. */
function held(msg: Written, room: RoomView): number {
  const text = clean(msg.text, MAX_TEXT);
  if (msg.t === 'addCard') return room.cards.filter((c) => c.mine && c.kind === msg.kind && c.text === text).length;
  if (msg.t === 'addAction') return room.actions.filter((a) => a.text === text && a.owner === clean(msg.owner, 20) && a.cardId === msg.cardId).length;
  // A card that has been burned since has nothing left to reword.
  const card = room.cards.find((c) => c.id === msg.id);
  return !card || card.text === text ? 1 : 0;
}
const allowed = (msg: Written, room: RoomView) => msg.t === 'addAction' ? room.phase === 'adventure'
  : room.phase === 'gather' || (msg.t === 'editCard' && room.phase === 'muster');

/**
 * Remembers text that was sent until the realm shows it. A connection can be dead for a while before the browser
 * notices, and whatever is sent in that time vanishes without an error.
 */
export function outbox() {
  let waiting: { msg: Written; had: number; at: number }[] = [];
  const unseen = (room: RoomView) => waiting.filter((w) => held(w.msg, room) <= w.had);
  return {
    sent(msg: ClientMsg, room: RoomView, now: number) {
      if (!written(msg)) return;
      const same = waiting.filter((w) => msg.t !== 'editCard' && JSON.stringify(w.msg) === JSON.stringify(msg)).length;
      waiting.push({ msg, had: msg.t === 'editCard' ? 0 : held(msg, room) + same, at: now });
    },
    /** A view of the realm came over the connection the text went out on. */
    seen(room: RoomView, now: number) { waiting = unseen(room).filter((w) => now - w.at < GIVE_UP); },
    /** The realm turned down an Accept because the proposal already was: that text is not lost, so it is let go. */
    turnedDown(quest: Pledge) {
      waiting = waiting.filter(({ msg }) => !(msg.t === 'addAction' && msg.accept && msg.cardId === quest.cardId
        && clean(msg.text, MAX_TEXT) === clean(quest.text, MAX_TEXT) && clean(msg.owner, 20) === quest.owner));
    },
    /** The realm turned down a card, or new words for one, and gave the text back. */
    givenBack(card: Returned) {
      const same = ({ msg }: { msg: Written }) => clean(msg.text, MAX_TEXT) === clean(card.text, MAX_TEXT)
        && (card.id ? msg.t === 'editCard' && msg.id === card.id : msg.t === 'addCard' && msg.kind === card.kind);
      // The same words sent twice are two cards: only the first is answered, and the next no longer comes after it.
      const at = waiting.findIndex(same);
      waiting = waiting.filter((_, i) => i !== at).map((w) => (!card.id && same(w) ? { ...w, had: w.had - 1 } : w));
    },
    /** The first view after reconnecting: what has to be sent again, and what it is too late for. */
    back(room: RoomView, now: number): { again: Written[]; late: string[] } {
      const lost = unseen(room);
      waiting = lost.filter((w) => allowed(w.msg, room)).map((w) => ({ ...w, at: now }));
      return { again: waiting.map((w) => w.msg), late: lost.filter((w) => !allowed(w.msg, room)).map((w) => clean(w.msg.text, MAX_TEXT)) };
    },
  };
}
