import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEER_SIPS, CLOSED } from '../shared/types.ts';
import { found, join, moveTo, startServer } from './helpers.ts';

test('/healthz says ok', { timeout: 30_000 }, async (t) => {
  const { port } = await startServer(t);
  const res = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(10_000) });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'ok');
});

test('the bar is shut in the gather and open from the muster', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'TAVERN', 'Aldric');
  const brynn = await join(t, server, 'TAVERN', 'Brynn');
  const beerOf = (name: string) => gm.view.players.find((p) => p.name === name)?.beer;

  brynn.send({ t: 'poke', what: 'beer' });
  await brynn.until('the bar is shut', () => brynn.errors.includes(CLOSED.bar));
  await brynn.settle(gm);
  assert.equal(beerOf('Brynn'), 0);

  await moveTo('muster', gm, brynn);
  // The GM orders this time: a hero has to pause between pokes, even a refused one.
  gm.send({ t: 'poke', what: 'beer' });
  await gm.sees('a full tankard', () => beerOf('Aldric') === BEER_SIPS);
});

test('duels are shut in the gather, open from the muster, and one at a time', { timeout: 30_000 }, async (t) => {
  const server = await startServer(t);
  const gm = await found(t, server, 'RING', 'Aldric');
  const brynn = await join(t, server, 'RING', 'Brynn');
  const cora = await join(t, server, 'RING', 'Cora');
  const dain = await join(t, server, 'RING', 'Dain');
  const eira = await join(t, server, 'RING', 'Eira');
  const party = [gm, brynn, cora, dain, eira];

  gm.send({ t: 'challenge', to: brynn.view.you.id });
  await gm.until('the ring is shut', () => gm.errors.includes(CLOSED.ring));
  await gm.settle(brynn);
  assert.equal(gm.view.challenging, null);
  assert.equal(brynn.view.challenge, null);

  await moveTo('muster', gm, brynn, cora, dain, eira);
  // Two challenges wait at once; the first to be accepted takes the ring and calls the other off.
  gm.send({ t: 'challenge', to: brynn.view.you.id });
  await brynn.sees('Aldric\'s challenge', (v) => v.challenge?.name === 'Aldric');
  cora.send({ t: 'challenge', to: dain.view.you.id });
  await dain.sees('Cora\'s challenge', (v) => v.challenge?.name === 'Cora');
  brynn.send({ t: 'answer', yes: true });
  for (const hero of party) await hero.sees('the duel', (v) => v.duel?.names.join() === 'Aldric,Brynn');
  assert.equal(dain.view.challenge, null);

  // Neither a late answer nor a new challenge starts a second one.
  dain.send({ t: 'answer', yes: true });
  await dain.settle(...party);
  eira.send({ t: 'challenge', to: dain.view.you.id });
  await eira.until('the ring is taken', () => eira.errors.some((e) => e.includes('ring is taken')));
  await eira.settle(...party);
  assert.equal(dain.view.challenge, null);
  for (const hero of party) {
    assert.deepEqual(hero.view.duel?.names, ['Aldric', 'Brynn']);
    assert.equal(hero.fx.filter((f) => f.k === 'duelStart').length, 1);
  }

  // Once it is over, the ring is free again.
  gm.send({ t: 'forfeit' });
  await eira.sees('the ring empty', (v) => v.duel === null);
  eira.send({ t: 'challenge', to: dain.view.you.id });
  await dain.sees('Eira\'s challenge', (v) => v.challenge?.name === 'Eira');
  dain.send({ t: 'answer', yes: true });
  await gm.sees('the second duel', (v) => v.duel?.names.join() === 'Eira,Dain');
});
