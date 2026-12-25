import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { ART, DENSITIES, GRID, paint, png } from '../client/art/cursors.ts';

const src = new URL('../client/src/', import.meta.url);
const css = fs.readFileSync(new URL('cursors.css', src), 'utf8');
/** The size and the pixels, whatever way they happen to be compressed. */
const open = (file: Buffer) => [file.readUInt32BE(16), file.readUInt32BE(20), inflateSync(file.subarray(41, 41 + file.readUInt32BE(33))).toString('hex')];

test('the cursor files are what the script draws (npm run cursors)', () => {
  for (const [name, rows] of Object.entries(ART)) {
    assert.ok(rows.length <= GRID - 2 && rows.every((r) => r.length <= GRID - 2), `${name} leaves room for its outline`);
    for (const d of DENSITIES) assert.deepEqual(open(fs.readFileSync(new URL(`cursors/${name}-${d}x.png`, src))), open(png(paint(rows), d * 2)), `${name} ${d}x`);
  }
});

test('every cursor points from a solid pixel, and falls back to one of the browser\'s', () => {
  const rules = [...css.matchAll(/cursor: (?:url\('\.\/cursors\/(\w+)-1x\.png'\)|image-set\('\.\/cursors\/(\w+)-1x.*\)) (\d+) (\d+), ([a-z-]+);/g)];
  assert.equal(rules.length, Object.keys(ART).length * 2);
  for (const [, plain, sharp, x, y, fallback] of rules) {
    const name = plain ?? sharp;
    assert.ok(paint(ART[name])[Math.floor(Number(y) / 2) * GRID + Math.floor(Number(x) / 2)], `${name} ${x} ${y}`);
    assert.match(fallback, /^(default|pointer|grab|not-allowed)$/);
  }
});
