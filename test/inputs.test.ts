import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import type { ClientMsg } from '../shared/types.ts';
import { COIN_LIMIT, MAX_GROUP_NAME, MAX_TEXT } from '../shared/types.ts';
import { MH, MW, T } from '../shared/map.ts';
import { connect, found, join, moveTo, refused, saved, startServer, type Hero, type TestServer } from './helpers.ts';

const raw = (hero: Hero, msg: unknown) => hero.sendRaw(JSON.stringify(msg));
const HTML = '<img src=x onerror=alert(1)><script>alert(2)</script>';
const BLANK = ['', '   ', '\n\t', '\u200b\u200b', '\u3164', '\u202e', '\u0000', '\ud800'];

/** Asks for a path exactly as written, which fetch would tidy up first. */
const get = (server: TestServer, target: string) => new Promise<number>((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: server.port, path: target, agent: false }, (res) => { res.resume(); resolve(res.statusCode!); }).on('error', reject);
});

test('no web address can stop the server or reach outside the built pages', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'PATHS', 'Aldric');
  for (const target of ['/%', '/%E0%A4%A', '/%00', '/..%2f..%2fpackage.json', '/../dist-other/x', '//', '/?room=%', `/${'a'.repeat(4000)}`]) {
    assert.ok([200, 400, 403, 404].includes(await get(server, target)), target);
  }
  assert.equal(await get(server, '/%'), 400);
  assert.equal(await get(server, '/healthz'), 200);
  await gm.settle();
});

test('hero names: what is refused, tidied and cut', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'HERO', 'Aldric');
  for (const name of BLANK) assert.equal(await refused(t, server, 'HERO', name), 'invalid', JSON.stringify(name));
  const as = async (typed: string, name: string) => {
    const conn = await connect(t, server);
    conn.send({ t: 'join', room: 'HERO', name: typed, cls: 'mage', token: conn.token });
    await conn.sees(`the name ${JSON.stringify(name)}`, (v) => v.you.name === name);
    return conn;
  };
  await as('  Tab\tand\nline  ', 'Tab and line');
  await as('x'.repeat(16), 'x'.repeat(16));
  await as('y'.repeat(17), 'y'.repeat(16));
  await as(`${'z'.repeat(15)}😀`, 'z'.repeat(15));
  await as('محمد', 'محمد');
  await as('🎉', '🎉');
  await as('<b>Bob</b>', '<b>Bob</b>');
  await as('evil\u202enimda', 'evilnimda');
  assert.equal(await refused(t, server, 'HERO', 'Ald\u202eric'), 'name');
  await gm.settle();
});

test('realm codes: only 3 to 8 plain letters and digits', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  await found(t, server, 'ABCDEFGH', 'Aldric');
  for (const code of ['', 'AB', 'ABCDEFGHI', 'A B C', '../ABC', 'A.B', 'ÀBC', 'ABC😀', '%2e', HTML, 'x'.repeat(5000)]) {
    assert.equal(await refused(t, server, code, 'Brynn', { create: true }), 'invalid', code.slice(0, 40));
  }
  const conn = await connect(t, server);
  conn.send({ t: 'join', room: ' abcdefgh ', name: 'Brynn', cls: 'mage', token: conn.token });
  await conn.sees('the realm', (v) => v.code === 'ABCDEFGH');
  assert.deepEqual(fs.readdirSync(server.dataDir), ['ABCDEFGH.json']);
});

test('text in cards, group names and actions: blank is ignored, the rest is tidied, cut and saved as typed', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TEXT', 'Aldric');
  for (const text of BLANK) gm.send({ t: 'addCard', kind: 'monster', text });
  await gm.settle();
  assert.equal(gm.view.cards.length, 0);

  const cases: [string, string][] = [
    [HTML, HTML], ['a'.repeat(MAX_TEXT), 'a'.repeat(MAX_TEXT)], ['b'.repeat(MAX_TEXT + 1), 'b'.repeat(MAX_TEXT)],
    [`${'c'.repeat(MAX_TEXT - 1)}🎉`, 'c'.repeat(MAX_TEXT - 1)], ['two\nlines\tand a tab', 'two lines and a tab'],
    ['half \ud83d an emoji', 'half an emoji'], ['שלום עולם', 'שלום עולם'], ['| a | b |', '| a | b |'],
  ];
  for (const [typed, text] of cases) {
    gm.send({ t: 'addCard', kind: 'monster', text: typed });
    await gm.sees(JSON.stringify(text), (v) => v.cards.some((c) => c.text === text));
  }
  assert.equal(gm.view.cards.length, cases.length);
  const [first, second] = gm.view.cards;
  // An edit to nothing leaves the card alone.
  for (const text of BLANK) gm.send({ t: 'editCard', id: first.id, text });
  await gm.settle();
  assert.equal(gm.view.cards[0].text, HTML);
  gm.send({ t: 'editCard', id: second.id, text: `edited\u202e ${'d'.repeat(MAX_TEXT)}` });
  await gm.sees('the edit', (v) => v.cards[1].text === `edited ${'d'.repeat(MAX_TEXT - 7)}`);

  await moveTo('muster', gm);
  gm.send({ t: 'group', id: second.id, into: first.id });
  gm.send({ t: 'nameGroup', id: first.id, name: `${'e'.repeat(MAX_GROUP_NAME - 1)}🎉` });
  await gm.sees('the name', (v) => v.cards[0].title === 'e'.repeat(MAX_GROUP_NAME - 1));
  gm.send({ t: 'nameGroup', id: first.id, name: '\u200b ' });
  await gm.sees('no name', (v) => v.cards[0].title === undefined);

  await moveTo('vote', gm);
  await moveTo('adventure', gm);
  gm.send({ t: 'addAction', text: '\u200b', owner: 'Aldric', cardId: null });
  gm.send({ t: 'addAction', text: HTML, owner: `${'f'.repeat(19)}🎉`, cardId: null });
  await gm.sees('the action', (v) => v.actions.length === 1 && v.actions[0].text === HTML && v.actions[0].owner === 'f'.repeat(19));
  await saved(server, 'TEXT', (save) => save.actions.length === 1 && save.cards[0].text === HTML);
});

test('controls used at the wrong time, by the wrong hero or on the wrong thing do nothing', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'CTRL', 'Aldric');
  const brynn = await join(t, server, 'CTRL', 'Brynn');
  await gm.addCard('monster', 'One');
  await gm.addCard('monster', 'Two');
  await gm.addCard('treasure', 'Gold');
  await brynn.addCard('monster', 'Gone');
  await brynn.addCard('monster', 'Hers');
  await gm.sees('all five cards', (v) => v.cards.length === 5);
  const id = (text: string) => gm.card(text).id;
  const gone = id('Gone');
  /** Sends messages that must change nothing about the retro. */
  const ignored = async (hero: Hero, ...msgs: ClientMsg[]) => {
    const look = () => JSON.stringify([gm.view.phase, gm.view.gm, gm.view.cards, gm.view.actions, gm.view.topicId]);
    await hero.settle(gm);
    const before = look();
    for (const msg of msgs) hero.send(msg);
    // A mood stone sends everyone a fresh view.
    const stones = hero.view.stats[hero.name]?.moods ?? 0;
    hero.send({ t: 'mood', v: 3 });
    await hero.sees('a fresh view', (v) => v.stats[hero.name]?.moods === stones + 1);
    await hero.settle(gm);
    assert.equal(look(), before, JSON.stringify(msgs));
  };
  // Double clicks: the second finds nothing left to do.
  brynn.send({ t: 'delCard', id: gone });
  brynn.send({ t: 'delCard', id: gone });
  await gm.sees('one card fewer', (v) => v.cards.length === 4);

  await ignored(brynn, { t: 'delCard', id: id('One') }, { t: 'delCard', id: 'nope' }, { t: 'editCard', id: gone, text: 'Back' }, { t: 'phase', phase: 'muster' }, { t: 'claimGm' });
  await ignored(gm, { t: 'group', id: id('Two'), into: id('One') }, { t: 'nameGroup', id: id('One'), name: 'Early' }, { t: 'vote', id: id('One'), coin: 'gold', d: 1 }, { t: 'topic', d: 1 }, { t: 'attack' },
    { t: 'addAction', text: 'Too early', owner: '', cardId: null });
  await moveTo('muster', gm, brynn);
  await ignored(gm, { t: 'addCard', kind: 'monster', text: 'Late' }, { t: 'delCard', id: id('One') }, { t: 'group', id: id('One'), into: id('One') }, { t: 'group', id: id('One'), into: id('Gold') },
    { t: 'group', id: gone, into: id('One') }, { t: 'group', id: id('One'), into: gone }, { t: 'ungroup', id: id('One') }, { t: 'nameGroup', id: id('One'), name: 'No group' });
  await gm.until('why the late card was turned away', () => gm.errors.some((e) => /gather/i.test(e)));

  // Two heroes muster the same two cards into each other at once: one group, not a loop.
  gm.send({ t: 'group', id: id('Two'), into: id('One') });
  brynn.send({ t: 'group', id: id('One'), into: id('Two') });
  await gm.settle(brynn);
  await brynn.settle(gm);
  await gm.sees('the pack', (v) => v.cards.filter((c) => c.parentId).length === 1);
  const lead = gm.view.cards.find((c) => gm.view.cards.some((m) => m.parentId === c.id))!, member = gm.view.cards.find((c) => c.parentId)!;
  await ignored(gm, { t: 'group', id: lead.id, into: member.id }, { t: 'group', id: member.id, into: lead.id }, { t: 'group', id: member.id, into: member.id }, { t: 'nameGroup', id: member.id, name: 'A member' });
  // One splits the pack while the other adds to it.
  brynn.send({ t: 'ungroup', id: member.id });
  gm.send({ t: 'group', id: id('Hers'), into: member.id });
  await gm.settle(brynn);
  await brynn.settle(gm);
  const ids = new Set(gm.view.cards.map((c) => c.id));
  for (const c of gm.view.cards) if (c.parentId) assert.ok(ids.has(c.parentId) && !gm.view.cards.find((x) => x.id === c.parentId)!.parentId);

  await moveTo('vote', gm, brynn);
  await ignored(gm, { t: 'editCard', id: id('One'), text: 'Too late' }, { t: 'group', id: id('One'), into: id('Hers') }, { t: 'vote', id: gone, coin: 'gold', d: 1 });
  for (let i = 0; i < 12; i++) brynn.send({ t: 'vote', id: id('Gold'), coin: 'silver', d: 1 });
  await brynn.settle();
  assert.equal(brynn.card('Gold').my.silver, COIN_LIMIT.silver);
  await moveTo('adventure', gm, brynn);
  await ignored(brynn, { t: 'topic', d: 1 }, { t: 'vote', id: id('Gold'), coin: 'gold', d: 1 }, { t: 'delAction', id: 'nope' }, { t: 'toggleAction', id: 'nope' }, { t: 'release', name: 'Aldric' });
  gm.send({ t: 'addAction', text: 'His', owner: '', cardId: gone });
  await gm.sees('an action tied to no card', (v) => v.actions[0]?.cardId === null);
  await ignored(brynn, { t: 'delAction', id: gm.view.actions[0].id });
});

test('a topic deleted after stepping back to the gather does not come back', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'STEP', 'Aldric');
  await gm.addCard('monster', 'Goes');
  await gm.addCard('monster', 'Stays');
  await moveTo('adventure', gm);
  await moveTo('gather', gm);
  gm.send({ t: 'delCard', id: gm.card('Goes').id });
  await gm.addCard('quest', 'New');
  await moveTo('adventure', gm);
  assert.deepEqual(gm.view.topicOrder, [gm.card('Stays').id, gm.card('New').id]);
  assert.equal(gm.view.topicId, gm.card('Stays').id);
});

/** Values of every wrong sort for a field. */
const ODD: unknown[] = [null, true, 0, -1, 1.5, 1e300, -1e300, '', 'x', '__proto__', 'constructor', [], [[1]], {}, { toString: 1, valueOf: 1 }, { __proto__: null }];
const FIELDS: Record<string, string[]> = {
  join: ['room', 'name', 'cls', 'token', 'create'], move: ['x', 'y', 'dir', 'moving'], addCard: ['kind', 'text'], delCard: ['id'], editCard: ['id', 'text'],
  vote: ['id', 'coin', 'd'], group: ['id', 'into'], ungroup: ['id'], nameGroup: ['id', 'name'], phase: ['phase'], topic: ['d'], attack: [],
  addAction: ['text', 'owner', 'cardId', 'accept'], toggleAction: ['id'], delAction: ['id'], claimGm: [], giveGm: ['to'], release: ['name'], setClass: ['cls'], emote: ['e'],
  poke: ['what', 'i'], lamp: ['i'], chop: ['i'], mood: ['v'], challenge: ['to'], answer: ['yes'], duelHit: [], pull: [], chicken: [], forfeit: [], nonsense: ['x'], constructor: [], __proto__: [],
};

test('no message, however broken, stops the server, harms the save or reaches another realm', { timeout: 90_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'MESSY', 'Aldric');
  const calm = await found(t, server, 'CALM', 'Cora');
  await calm.addCard('monster', 'Undisturbed');
  await calm.settle();
  // That emote is tallied, and the tally is told up to three seconds later: let it come before counting.
  await calm.sees('the emote counted', (v) => v.stats.Cora?.emotes === 1);
  const heard = calm.states.length;
  await gm.addCard('monster', 'Real');

  const junk: (string | Uint8Array)[] = ['', '{', 'null', '[]', '5', '"join"', 'true', '{}', '{"t":null}', '{"t":["join"]}', '{"t":{"t":"join"}}', 'NaN', '{"t":"move","x":NaN}',
    '{"t":"move","x":1e999,"y":-1e999,"dir":1e999}', '['.repeat(4000), `${'['.repeat(3500)}${']'.repeat(3500)}`, `{"t":"addCard","kind":"monster","text":${'['.repeat(3000)}${']'.repeat(3000)}}`,
    '{"t":"addCard","kind":"monster","text":"a","__proto__":{"polluted":1}}', '{"__proto__":{"t":"claimGm"}}', new Uint8Array([0, 255, 128, 3]), new TextEncoder().encode('{"t":"attack"}')];
  const every: string[] = [];
  for (const [msg, fields] of Object.entries(FIELDS)) {
    every.push(JSON.stringify({ t: msg }));
    for (const field of fields) for (const v of ODD) every.push(JSON.stringify({ t: msg, id: gm.view.cards[0].id, kind: 'monster', text: 'Card', [field]: v }));
  }
  // Before joining, then from inside the realm in each stage. Spread over many connections, as a flood is turned away.
  const stranger = await connect(t, server);
  for (const m of [...junk, ...every.slice(0, 60)]) stranger.sendRaw(m);
  for (const phase of ['gather', 'muster', 'vote', 'adventure', 'chronicle'] as const) {
    if (phase !== 'gather') await moveTo(phase, gm);
    const batch = [...junk, ...every];
    for (let i = 0; i < batch.length; i += 50) {
      const hero = await join(t, server, 'MESSY', `H ${i}`, `secret-of-number-${i}-in-the-party`);
      for (const m of batch.slice(i, i + 50)) hero.sendRaw(m);
      await hero.settle();
      hero.disconnect();
    }
  }
  await gm.settle();
  assert.equal(gm.view.phase, 'chronicle');
  assert.equal(gm.view.gm, 'Aldric');
  for (const c of gm.view.cards) assert.ok(['Real', 'Card', 'a', 'x', '__proto__', 'constructor'].includes(c.text!), `a card says ${c.text}`);
  for (const a of gm.view.actions) assert.ok(['Card', 'x', '__proto__', 'constructor'].includes(a.text), `an action says ${a.text}`);
  assert.equal(calm.states.length, heard, 'the other realm heard nothing');
  assert.deepEqual([calm.view.cards.length, calm.view.players.length], [1, 1]);
  // The save is sound: another server can read it.
  await gm.send({ t: 'mood', v: 2 });
  await saved(server, 'MESSY', (save) => save.mood.Aldric === 2);
  const save = JSON.parse(fs.readFileSync(path.join(server.dataDir, 'MESSY.json'), 'utf8'));
  for (const xp of Object.values(save.xp)) assert.ok(Number.isFinite(xp), JSON.stringify(save.xp));
  for (const stats of Object.values<Record<string, number>>(save.stats)) for (const n of Object.values(stats)) assert.ok(Number.isFinite(n), JSON.stringify(save.stats));
});

test('an oversized message costs only its sender the connection', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'HUGE', 'Aldric');
  const brynn = await join(t, server, 'HUGE', 'Brynn');
  await gm.sees('Brynn', (v) => v.players.length === 2);
  raw(brynn, { t: 'addCard', kind: 'monster', text: 'x'.repeat(200_000) });
  assert.equal(await brynn.closed, 1009);
  await gm.sees('Brynn gone', (v) => v.players.length === 1);
  await gm.addCard('monster', 'Still here');
});

test('a hero cannot be moved off the map or face a way that does not exist', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'MAP', 'Aldric');
  const brynn = await join(t, server, 'MAP', 'Brynn');
  const seen = () => {
    for (let i = gm.raw.length - 1; i >= 0; i--) {
      const m = JSON.parse(gm.raw[i]);
      if (m.t === 'pos') return (m.p as (number | null)[][]).find((p) => p[0] === brynn.view.you.id);
    }
  };
  for (const m of ['{"t":"move","x":1e999,"y":5,"dir":0}', '{"t":"move","x":1e300,"y":-1e300,"dir":9}', '{"t":"move","x":-50,"y":1e9,"dir":-7}', '{"t":"move","x":100,"y":100,"dir":1.5}']) {
    brynn.sendRaw(m);
    await brynn.settle(gm);
    const at = gm.raw.length;
    await gm.until('two more rounds of positions', () => gm.raw.slice(at).filter((r) => r.startsWith('{"t":"pos"')).length >= 2);
    const [, x, y, dir] = seen()!;
    assert.ok(typeof x === 'number' && x >= 0 && x <= MW * T && typeof y === 'number' && y >= 0 && y <= MH * T, `${m} put the hero at ${x}, ${y}`);
    assert.ok([0, 1, 2, 3].includes(dir!), `${m} faces ${dir}`);
  }
});

test('one hero flooding the realm is held back, told so, and heard again afterwards', { timeout: 45_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'FLOOD', 'Aldric');
  const brynn = await join(t, server, 'FLOOD', 'Brynn');
  const before = gm.states.length, emotes = gm.fx.length;
  for (let i = 0; i < 3000; i++) brynn.send({ t: 'mood', v: 1 + (i % 5) });
  for (let i = 0; i < 3000; i++) brynn.send({ t: 'emote', e: 1 });
  await brynn.until('a warning', () => brynn.errors.some((e) => /slow down/i.test(e)));
  assert.ok(brynn.errors.length < 10, `${brynn.errors.length} warnings`);
  await gm.settle();
  await new Promise((r) => setTimeout(r, 2500));
  assert.ok(gm.states.length - before < 300, `the others were sent ${gm.states.length - before} views`);
  assert.ok(gm.fx.length - emotes < 1500, `the others were sent ${gm.fx.length - emotes} effects`);
  await brynn.addCard('monster', 'Heard again');
});

test('fifteen busy players are never held back', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'BUSY', 'Hero 0');
  const party = [gm];
  for (let i = 1; i < 15; i++) party.push(await join(t, server, 'BUSY', `Hero ${i}`));
  // Two seconds of walking, emoting and pasting in cards faster than anyone could.
  for (let tick = 0; tick < 20; tick++) {
    for (const [i, hero] of party.entries()) {
      hero.send({ t: 'move', x: 300 + tick * 5, y: 300 + i, dir: 2, moving: true });
      hero.send({ t: 'emote', e: tick % 4 });
      if (tick % 2 === 0) hero.send({ t: 'addCard', kind: 'monster', text: `Card ${tick} of ${i}` });
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  for (const hero of party) {
    await hero.sees('all 150 cards', (v) => v.cards.length === 150);
    assert.deepEqual(hero.errors, []);
  }
});
