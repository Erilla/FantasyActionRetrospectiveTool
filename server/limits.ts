import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';

/** So many at once, and then so many a second. */
export interface Limit { burst: number; rate: number }
/** What is left of a limit. */
export interface Allowance { left: number; at: number }

export const allowance = ({ burst }: Limit): Allowance => ({ left: burst, at: Date.now() });

/** Tops an allowance up for the time gone by, and says whether there is any left. Spending it is up to the caller. */
export function anyLeft(a: Allowance, { burst, rate }: Limit) {
  const now = Date.now();
  // The clock may have been put back.
  a.left = Math.min(burst, a.left + (Math.max(0, now - a.at) / 1000) * rate);
  a.at = now;
  return a.left >= 1;
}

/**
 * New realms, and codes that turned out to be nobody's. Offices share one address, so what an address may do is far
 * above what 30 people arriving at once do, even if each of them follows a bad link a few times. Behind a proxy that
 * failed to tell people apart, everyone would share one address, and an ordinary day would still fit.
 */
export const CONN_LIMITS = { foundings: { burst: 5, rate: 1 / 60 }, guesses: { burst: 10, rate: 1 / 10 } };
export const ADDRESS_LIMITS = { foundings: { burst: 30, rate: 1 / 60 }, guesses: { burst: 100, rate: 1 / 10 } };
/** Ten full retros from one office. A page that is turned away keeps trying by itself. */
export const MAX_CONNS_PER_ADDRESS = 300;

export type Allowances = Record<keyof typeof CONN_LIMITS, Allowance>;
export const allowances = (limits: typeof CONN_LIMITS): Allowances => ({ foundings: allowance(limits.foundings), guesses: allowance(limits.guesses) });

/** What an address has open, and has left. Kept only in memory, and never logged or saved. */
export interface Address { conns: number; allowances: Allowances }
const addresses = new Map<string, Address>();

/**
 * Where a connection comes from. On Railway the socket only leads to its proxy, which says in `X-Real-IP` whom it is
 * speaking for, and puts that in place of anything the client sent under the name. Anywhere else a client could
 * write what it liked there, so the header counts only on Railway (which sets this variable for whatever it runs).
 */
function sourceOf(req: IncomingMessage) {
  const told = process.env.RAILWAY_PROJECT_ID ? String(req.headers['x-real-ip'] ?? '').trim() : '';
  const ip = (isIP(told) ? told : req.socket.remoteAddress ?? '').replace(/^::ffff:(?=\d+\.)/i, '');
  if (isIP(ip) !== 6) return ip;
  // A home or an office has at least all addresses that start with the same four groups, and any device can move among them.
  const [head, tail = ''] = ip.replace(/%.*/, '').split('::');
  const start = head ? head.split(':') : [], end = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end] : start;
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':');
}

export function addressOf(req: IncomingMessage): Address {
  const source = sourceOf(req);
  let address = addresses.get(source);
  if (!address) addresses.set(source, address = { conns: 0, allowances: allowances(ADDRESS_LIMITS) });
  return address;
}

/** Forgets every address with nothing open whose allowances are whole again: a new one would be no different. */
export function forgetAddresses() {
  for (const [source, { conns, allowances: a }] of addresses) {
    if (conns) continue;
    for (const what of ['foundings', 'guesses'] as const) anyLeft(a[what], ADDRESS_LIMITS[what]);
    if (a.foundings.left === ADDRESS_LIMITS.foundings.burst && a.guesses.left === ADDRESS_LIMITS.guesses.burst) addresses.delete(source);
  }
}
