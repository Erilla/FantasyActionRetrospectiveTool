import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { found, join, startServer } from './helpers.ts';

test('a Game Master whose connection goes silent is seen to be away, and one who is only quiet is not', { timeout: 60_000 }, async (t) => {
  const server = await startServer(t);
  // A network that stops carrying anything without closing, as when a laptop goes to sleep.
  let dead = false;
  const ends: net.Socket[] = [];
  const network = net.createServer((near) => {
    const far = net.connect(server.port, '127.0.0.1');
    ends.push(near, far);
    for (const [from, to] of [[near, far], [far, near]]) { from.on('data', (d) => { if (!dead) to.write(d); }); from.on('error', () => {}); }
  });
  await new Promise<void>((resolve) => network.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const s of ends) s.destroy(); network.close(); });

  const gm = await found(t, { ...server, port: (network.address() as net.AddressInfo).port }, 'SLEEP', 'Aldric');
  const brynn = await join(t, server, 'SLEEP', 'Brynn');
  await gm.sees('Brynn', (v) => v.players.length === 2);
  dead = true;
  const at = Date.now();
  while (brynn.view.gmOnline && Date.now() - at < 40_000) await new Promise((r) => setTimeout(r, 100));
  assert.equal(brynn.view.gmOnline, false, 'the hero of a dead connection is still in the realm');
  assert.deepEqual(brynn.view.players.map((p) => p.name), ['Brynn'], 'Brynn said nothing all that time, and is still here');
});
