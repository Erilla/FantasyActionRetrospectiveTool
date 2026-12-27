import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import WebSocket from 'ws';
import { found, startServer, type TestServer } from './helpers.ts';

/** A bare connection, to see how messages travel. */
async function wire(t: TestContext, server: TestServer, options: WebSocket.ClientOptions = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, options);
  t.after(() => ws.terminate());
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  return ws;
}
const bytes = (ws: WebSocket) => (ws as unknown as { _socket: { bytesRead: number } })._socket.bytesRead;

test('the realm travels compressed, and positions as they are', async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'SMALL', 'Aldric');
  for (let i = 0; i < 12; i++) await gm.addCard('monster', `${i}: the deployment pipeline kept failing on Friday afternoons`);
  const ws = await wire(t, server);
  assert.match(ws.extensions, /permessage-deflate/);
  const start = bytes(ws);
  const first = new Promise<{ length: number; on: number }>((resolve) => ws.once('message', (raw) => resolve({ length: String(raw).length, on: bytes(ws) - start })));
  ws.send(JSON.stringify({ t: 'join', room: 'SMALL', name: 'Brynn', cls: 'mage', token: 'a-token-of-their-own' }));
  const { length, on } = await first;
  assert.ok(length > 2500 && on < length / 2, `${length} bytes went as ${on}`);

  await new Promise((r) => setTimeout(r, 300));
  const from = bytes(ws);
  let small = 0;
  await new Promise<void>((resolve) => { let n = 0; ws.on('message', (raw) => { const text = String(raw); if (text.startsWith('{"t":"pos"')) { small += text.length + 2; if (++n === 5) resolve(); } }); });
  assert.ok(Math.abs(bytes(ws) - from - small) <= small / 5, `${small} bytes of positions went as ${bytes(ws) - from}`);
});

test('a page that cannot decompress is served all the same', async (t) => {
  const server = await startServer(t);
  await found(t, server, 'PLAIN', 'Aldric');
  const ws = await wire(t, server, { perMessageDeflate: false });
  assert.equal(ws.extensions, '');
  const seen = new Promise((resolve) => ws.once('message', (raw) => resolve(JSON.parse(String(raw)).t)));
  ws.send(JSON.stringify({ t: 'join', room: 'PLAIN', name: 'Brynn', cls: 'mage', token: 'a-token-of-their-own' }));
  assert.equal(await seen, 'state');
});

test('a small message that unpacks to a huge one is refused, and harms nobody else', async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'BOMBS', 'Aldric');
  const ws = await wire(t, server, { perMessageDeflate: { threshold: 0 } });
  assert.match(ws.extensions, /permessage-deflate/);
  const closed = new Promise<number>((resolve) => ws.once('close', resolve));
  ws.on('error', () => {});
  const from = (ws as unknown as { _socket: { bytesWritten: number } })._socket.bytesWritten;
  // 17 KB, a little over the limit, and it goes as a few dozen bytes.
  ws.send(JSON.stringify({ t: 'emote', e: 1, junk: 'a'.repeat(17 * 1024) }), () => {
    const sent = (ws as unknown as { _socket: { bytesWritten: number } | null })._socket?.bytesWritten ?? 0;
    assert.ok(sent - from < 200, `${sent - from} bytes`);
  });
  assert.equal(await closed, 1009);
  await gm.settle();
});
