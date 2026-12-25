import type { ClientMsg, RoomView } from '../../shared/types';

/** Shared client state: the latest view of the realm, and how to talk to the server. */
export const G = {
  room: null as RoomView | null,
  /** Whether another window has taken over from this one, which then does nothing until the player asks for it back. */
  stopped: false,
  /** Whether the player is going about the buttons with the Tab key; the mouse, or walking, ends it. */
  tabbing: false,
  /** Whether it went: nothing does while the connection is down, so keep what the player typed until it has. */
  send: (_msg: ClientMsg): boolean => false,
};
