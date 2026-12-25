import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { RAILWAY, connect, found, join, refused, saved, startServer, tempDataDir, type Hero } from './helpers.ts';

const OFFICE = '203.0.113.7', ELSEWHERE = '198.51.100.9';
/** A realm code for each number. */
const code = (n: number) => `R${String(n).padStart(4, '0')}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tries every code over one connection, and says how each was answered: with a refusal, or `in`. */
async function tryAll(hero: Hero, codes: string[], create = false) {
  const answers: string[] = [];
  for (const room of codes) {
    const refusals = hero.refusals.length, states = hero.states.length;
    hero.send({ t: 'join', room, name: 'Guesser', cls: 'rogue', token: hero.token, ...(create && { create }) });
    await hero.until(`an answer about ${room}`, () => hero.refusals.length > refusals || hero.states.slice(states).some((s) => s.code === room));
    answers.push(hero.refusals.length > refusals ? hero.refusals.at(-1)!.why : 'in');
  }
  return answers;
}
const count = (answers: string[], what: string) => answers.filter((a) => a === what).length;

test('one connection can found a few realms, but not one after another for ever', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const hero = await connect(t, server);
  const answers = await tryAll(hero, Array.from({ length: 12 }, (_, i) => code(i)), true);
  assert.deepEqual(answers, [...Array(5).fill('in'), ...Array(7).fill('foundings')]);
  assert.match(hero.refusals[0].msg, /wait a minute/i);
  assert.equal(fs.readdirSync(server.dataDir).filter((f) => f.endsWith('.json')).length, 5);
  // Asking to found a realm is no way to learn which codes exist, and joining goes on as ever.
  assert.deepEqual(await tryAll(hero, [code(0)], true), ['foundings']);
  assert.deepEqual(await tryAll(hero, [code(0)]), ['in']);
});

test('one address can found many realms, but not without end, whatever others do', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t, undefined, RAILWAY);
  for (let i = 0; i < 30; i++) await found(t, server, code(i), 'Founder', OFFICE);
  assert.equal(await refused(t, server, 'EXTRA', 'Founder', { create: true, address: OFFICE }), 'foundings');
  await found(t, server, 'EXTRA', 'Founder', ELSEWHERE);
});

test('one connection guessing codes is slowed down, and a right guess then tells it nothing', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  await found(t, server, 'REAL', 'Aldric');
  const hero = await connect(t, server);
  const answers = await tryAll(hero, Array.from({ length: 15 }, (_, i) => code(i)));
  assert.equal(count(answers.slice(0, 10), 'missing'), 10, 'a few mistakes are only mistakes');
  assert.ok(count(answers.slice(10), 'guesses') >= 4, answers.join());
  assert.match(hero.refusals.at(-1)!.msg, /wait a minute/i);
  assert.deepEqual(await tryAll(hero, ['REAL']), ['guesses']);
  // The same office is not held up by it.
  await join(t, server, 'REAL', 'Brynn');
});

test('an address that keeps guessing is slowed down, but its heroes can always come back', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t, undefined, RAILWAY);
  const gm = await found(t, server, 'REAL', 'Aldric', OFFICE);
  // Eleven connections, none of them over its own limit.
  const answers = (await Promise.all(Array.from({ length: 11 }, async (_, i) =>
    tryAll(await connect(t, server, OFFICE), Array.from({ length: 10 }, (_, k) => code(i * 10 + k)))))).flat();
  assert.ok(count(answers, 'missing') >= 100 && count(answers, 'guesses') >= 5, `${count(answers, 'missing')} missing`);
  assert.equal(await refused(t, server, 'REAL', 'Brynn', { address: OFFICE }), 'guesses');
  // A browser that has played here already knows the code.
  gm.disconnect();
  await join(t, server, 'REAL', 'Aldric', gm.token, OFFICE);
  await join(t, server, 'REAL', 'Brynn', undefined, ELSEWHERE);
});

test('the address a connection claims counts for nothing unless Railway vouches for it', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t);
  for (let i = 0; i < 30; i++) await found(t, server, code(i), 'Founder', `203.0.113.${i}`);
  assert.equal(await refused(t, server, 'EXTRA', 'Founder', { create: true, address: '203.0.113.99' }), 'foundings');
});

test('one address can only hold so many connections, and gets them back when they close', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t, undefined, RAILWAY);
  // The last half of an IPv6 address is the device's own to change, so it does not make it another address.
  const device = (n: number) => `2001:db8:1:2::${n.toString(16)}`;
  const all = await Promise.all(Array.from({ length: 300 }, (_, i) => connect(t, server, device(i + 1))));
  await assert.rejects(connect(t, server, device(999)), /429/);
  await connect(t, server, '2001:db8:1:3::1');
  all[0].disconnect();
  await all[0].closed;
  // The server hears of it a moment later.
  for (let left = 20; ; left--) {
    try { await connect(t, server, device(999)); break; } catch (err) { if (!left) throw err; await wait(50); }
  }
});

test('thirty heroes in one office found, mistype, join at once and all come back after a restart', { timeout: 90_000 }, async (t) => {
  const dataDir = tempDataDir(t);
  const first = await startServer(t, dataDir, RAILWAY);
  const gm = await found(t, first, 'RETRO', 'Hero 0', OFFICE);
  const names = Array.from({ length: 29 }, (_, i) => `Hero ${i + 1}`);
  // Everyone follows a bad link twice before anyone notices.
  for (const wrong of ['RETR0', 'RETRQ']) {
    const whys = await Promise.all(names.map((name) => refused(t, first, wrong, name, { address: OFFICE })));
    assert.deepEqual([...new Set(whys)], ['missing']);
  }
  const party = [gm, ...await Promise.all(names.map((name) => join(t, first, 'RETRO', name, undefined, OFFICE)))];
  await gm.sees('the whole party', (v) => v.players.length === 30);
  await saved(first, 'RETRO', (save) => save.heroes.length === 30);
  await first.stop('SIGKILL');

  const second = await startServer(t, dataDir, RAILWAY);
  // Twice over, as when the first try is cut off before the server has noticed.
  for (let round = 0; round < 2; round++) {
    const back = await Promise.all(party.map((h) => join(t, second, 'RETRO', h.name, h.token, OFFICE)));
    await back[0].sees('the whole party', (v) => v.players.length === 30);
    for (const hero of back) assert.deepEqual([hero.errors, hero.refusals], [[], []]);
  }
});

test('a realm holds a hundred heroes, and one of them can always rejoin', { timeout: 90_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'CROWD', 'Hero 0');
  const last = (await Promise.all(Array.from({ length: 99 }, (_, i) => join(t, server, 'CROWD', `Hero ${i + 1}`)))).at(-1)!;
  await gm.sees('a full realm', (v) => v.players.length === 100);
  const token = randomUUID();
  assert.equal(await refused(t, server, 'CROWD', 'One too many', { token }), 'full');
  // One of them can also put a mistyped name right, which takes no more room.
  const renamed = await join(t, server, 'CROWD', 'Hero the last', last.token);
  assert.equal(await last.closed, 4000);
  await join(t, server, 'CROWD', renamed.name, renamed.token);
  assert.equal(await renamed.closed, 4000);
  assert.equal(await refused(t, server, 'CROWD', 'One too many', { token }), 'full');

  gm.disconnect();
  await last.closed;
  const late = await connect(t, server);
  await wait(500);
  late.send({ t: 'join', room: 'CROWD', name: 'One too many', cls: 'mage', token });
  const view = await late.sees('the realm', (v) => v.you.name === 'One too many');
  assert.equal(view.players.length, 100);
  await saved(server, 'CROWD', (save) => save.heroes.length === 101);
});

test('a realm left empty is dropped from memory once it is saved, and is read again when someone joins', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t, undefined, { EMPTY_REALM_MS: '500' });
  const file = (realm: string) => path.join(server.dataDir, `${realm}.json`);
  const [empty, stuck, busy] = [await found(t, server, 'EMPTY', 'Aldric'), await found(t, server, 'STUCK', 'Brynn'), await found(t, server, 'STAYS', 'Cora')];
  for (const [hero, realm] of [[empty, 'EMPTY'], [busy, 'STAYS']] as const) {
    await hero.addCard('monster', 'As played');
    await saved(server, realm, (save) => save.cards.length === 1);
  }
  // A folder in the way of the temporary file makes every save of this one fail.
  await saved(server, 'STUCK', () => true);
  await wait(1500);
  fs.mkdirSync(`${file('STUCK')}.tmp`);
  await stuck.addCard('monster', 'Never saved');
  empty.disconnect();
  stuck.disconnect();
  // Long enough for the last save, and then for the next look for empty realms.
  await wait(2000);
  // Only a server that has let go of a realm reads what is in its file.
  for (const realm of ['EMPTY', 'STAYS']) fs.writeFileSync(file(realm), fs.readFileSync(file(realm), 'utf8').replace('As played', 'As saved'));
  await wait(5000);

  assert.ok((await join(t, server, 'EMPTY', 'Aldric', empty.token)).card('As saved').mine);
  assert.ok((await join(t, server, 'STUCK', 'Brynn', stuck.token)).card('Never saved').mine);
  assert.ok((await join(t, server, 'STAYS', 'Dorn')).card('As played'));
});
