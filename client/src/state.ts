import type { ClientMsg, RoomView } from '../../shared/types';

/** Shared client state: the latest view of the realm, and how to talk to the server. */
export const G = {
  room: null as RoomView | null,
  send: (_msg: ClientMsg) => {},
};
