import { CLASSES, type HeroClass, type ServerMsg } from '../../shared/types';

/**
 * Browser storage that never throws. Reading it can fail outright (blocked cookies, a locked-down browser), and
 * writing it can too (full, or private browsing); then what is written lasts only until the page is closed.
 */
function store(area: () => Storage) {
  const kept = new Map<string, string>();
  return {
    get(key: string): string | null {
      try { return area().getItem(key) ?? kept.get(key) ?? null; } catch { return kept.get(key) ?? null; }
    },
    set(key: string, value: string) {
      try { area().setItem(key, value); kept.delete(key); } catch { kept.set(key, value); }
    },
    remove(key: string) {
      kept.delete(key);
      try { area().removeItem(key); } catch { /* nothing to remove */ }
    },
  };
}
export const local = store(() => localStorage);
export const session = store(() => sessionStorage);

/** The class picked last, or a knight. */
export const savedClass = (): HeroClass => CLASSES.find((c) => c === local.get('rq.cls')) ?? 'knight';

/**
 * This browser's secret, which keeps its heroes its own (see server/heroes.ts). It goes only in the join message.
 * One that has been damaged could never join a realm, so it is replaced.
 */
export function secret(): string {
  const old = local.get('rq.token');
  if (old && /^[\w-]{16,128}$/.test(old)) return old;
  // not crypto.randomUUID, which needs https
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  local.set('rq.token', token);
  return token;
}

export type Refused = Extract<ServerMsg, { t: 'refused' }>;
/** Why the hero was sent back to the join form, if they were; it is handed over only once. */
export function takeRefusal(): Refused | null {
  const text = session.get('rq.refused');
  session.remove('rq.refused');
  try {
    const msg = JSON.parse(text ?? 'null') as Refused | null;
    return typeof msg?.room === 'string' && typeof msg.msg === 'string' ? msg : null;
  } catch { return null; }
}
