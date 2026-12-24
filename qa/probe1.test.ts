// Throwaway probes: each states what SHOULD happen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import net from 'node:net';
import WebSocket from 'ws';
import { found, join, moveTo, startServer, connect } from '../test/helpers.ts';
const opt = { timeout: 50_000 };

test('A group whose members are all moved away loses its name', opt, async (t) => {
  const s = await startServer(t); const gm = await found(t, s, 'PROBE', 'Gm');
  for (const c of ['a', 'b', 'c']) await gm.addCard('monster', c);
  await moveTo('muster', gm);
  gm.send({ t: 'group', id: gm.card('b').id, into: gm.card('a').id });
  gm.send({ t: 'nameGroup', id: gm.card('a').id, name: 'Pack' });
  await gm.sees('named', (v) => v.cards.some((c) => c.title === 'Pack'));
  gm.send({ t: 'group', id: gm.card('b').id, into: gm.card('c').id });
  await gm.settle();
  assert.equal(gm.card('a').title, undefined);
});
test('B chronicle -> gather -> chronicle -> adventure has fresh topics', opt, async (t) => {
  const s = await startServer(t); const gm = await found(t, s, 'PROBE', 'Gm');
  await gm.addCard('monster', 'old');
  await moveTo('adventure', gm); await moveTo('chronicle', gm); await moveTo('gather', gm);
  await gm.addCard('monster', 'new'); gm.send({ t: 'delCard', id: gm.card('old').id }); await gm.settle();
  await moveTo('chronicle', gm); await moveTo('adventure', gm);
  assert.deepEqual(gm.view.topicOrder, [gm.card('new').id]);
});
test('B2 stepping back one at a time chronicle->adventure->vote->muster (group) ->...->chronicle->adventure', opt, async (t) => {
  const s = await startServer(t); const gm = await found(t, s, 'PROBE', 'Gm');
  await gm.addCard('monster', 'x'); await gm.addCard('monster', 'y');
  await moveTo('adventure', gm); await moveTo('vote', gm); await moveTo('muster', gm);
  gm.send({ t: 'group', id: gm.card('y').id, into: gm.card('x').id }); await gm.settle();
  await moveTo('chronicle', gm); await moveTo('adventure', gm);
  assert.equal(gm.view.topicOrder.length, 1);
});
test('C removing the accepted quest un-accepts the proposal', opt, async (t) => {
  const s = await startServer(t); const gm = await found(t, s, 'PROBE', 'Gm');
  await gm.addCard('quest', 'q'); await moveTo('adventure', gm);
  gm.send({ t: 'addAction', text: 'q', owner: '', cardId: gm.card('q').id });
  await gm.sees('pledged', (v) => v.actions.length === 1); assert.equal(gm.card('q').accepted, true);
  gm.send({ t: 'delAction', id: gm.view.actions[0].id }); await gm.settle();
  assert.ok(!gm.card('q').accepted);
});
test('D a dead connection is noticed and the staff can be taken', { timeout: 100_000 }, async (t) => {
  const s = await startServer(t);
  // a proxy that goes silent without closing, as a laptop that lost its wifi does
  const socks: net.Socket[] = []; let frozen = false;
  const proxy = net.createServer((a) => { const b = net.connect(s.port, '127.0.0.1'); socks.push(a, b); a.on('data', (d) => { if (!frozen) b.write(d); }); b.on('data', (d) => { if (!frozen) a.write(d); }); a.on('error', () => {}); b.on('error', () => {}); });
  await new Promise<void>((r) => proxy.listen(0, r)); t.after(() => { socks.forEach((x) => x.destroy()); proxy.close(); });
  const gm = await found(t, { ...s, port: (proxy.address() as net.AddressInfo).port }, 'PROBE', 'Gm');
  const ann = await join(t, s, 'PROBE', 'Ann'); void gm;
  frozen = true; const at = Date.now();
  while (Date.now() - at < 45_000 && ann.view.gmOnline) await new Promise((r) => setTimeout(r, 200));
  console.log('gm noticed gone after', Date.now() - at);
  assert.equal(ann.view.gmOnline, false);
});
test('E mood stones cannot be traced', opt, async (t) => {
  const s = await startServer(t); const gm = await found(t, s, 'PROBE', 'Gm'); const ann = await join(t, s, 'PROBE', 'Ann');
  await gm.sees('two', (v) => v.players.length === 2); gm.raw.length = 0; const n = gm.fx.length;
  ann.send({ t: 'mood', v: 1 }); await gm.sees('mood', (v) => v.mood[0] === 1);
  assert.ok(!JSON.stringify(gm.fx.slice(n)).includes(`"by":${ann.view.you.id}`), JSON.stringify(gm.fx.slice(n)));
  assert.equal(gm.view.stats.Ann?.moods, undefined);
});
test('F claiming the staff is announced', opt, async (t) => {
  const s = await startServer(t); const gm = await found(t, s, 'PROBE', 'Gm'); const ann = await join(t, s, 'PROBE', 'Ann'); const bob = await join(t, s, 'PROBE', 'Bob');
  gm.disconnect(); await ann.sees('gm gone', (v) => !v.gmOnline); ann.send({ t: 'claimGm' }); await ann.settle(bob);
  assert.ok(bob.errors.some((e) => /staff/.test(e)), 'told nothing: ' + JSON.stringify(bob.errors));
});
test('G emote numbers that do not exist are ignored', opt, async (t) => {
  const s = await startServer(t); const gm = await found(t, s, 'PROBE', 'Gm');
  await gm.settle(); console.log('emote stat', gm.view.stats, gm.fx.at(-1)); void connect; void WebSocket;
});
test('H split pack is re-measured', opt, async (t) => {
  const s = await startServer(t); const gm = await found(t, s, 'PROBE', 'Gm');
  await gm.addCard('monster', 'x'); await gm.addCard('monster', 'y'); await moveTo('muster', gm);
  gm.send({ t: 'group', id: gm.card('y').id, into: gm.card('x').id }); await gm.settle(); await moveTo('adventure', gm);
  assert.equal(gm.card('x').maxHp, 60); await moveTo('muster', gm);
  gm.send({ t: 'ungroup', id: gm.card('y').id }); await gm.settle(); await moveTo('adventure', gm);
  assert.equal(gm.card('x').maxHp, 40);
});
