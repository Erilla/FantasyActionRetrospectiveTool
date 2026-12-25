/**
 * Draws the mouse cursors: `npm run cursors` writes them to client/src/cursors, where cursors.css uses them.
 * They are files, unlike the other art, because the page may only load pictures from its own server (see the
 * Content-Security-Policy in server/web.ts), and so that they are there before any script has run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

/** Every cursor is a square of this many art pixels, each of them two CSS pixels wide. */
export const GRID = 16;
/** The screen densities to draw for. One art pixel is a whole number of screen pixels at each. */
export const DENSITIES = [1, 1.5, 2, 3];

const INK = '#2e1a12';
const COLOURS: Record<string, string> = {
  s: '#b7c2d2', w: '#eef3fa', d: '#7f8aa0', // steel
  g: '#e8b030', y: '#ffd54a', // gold
  r: '#b8433a', b: '#8a5a30', // red cloth and leather
  a: '#a9a39a', c: '#8b857c', // out of use
  x: '#e05050',
};

/** The pictures without their outline, which is added on every side. */
export const ART: Record<string, string[]> = {
  // a steel arrowhead on a bit of shaft
  arrow: [
    'w',
    'ww',
    'wsw',
    'wssw',
    'wsssw',
    'wssssw',
    'wsssssw',
    'wssssssd',
    'wsssdddd',
    'wsdbb',
    'wd.gg',
    'd...bb',
    '....bb',
  ],
  // a gauntlet with one finger out
  point: [
    '...ws',
    '...ws',
    '...ws',
    '...dd',
    '...ws',
    '...wsdsd',
    '...wsdsdsd',
    'ws.wsdsdsd',
    'wsswssssss',
    '.wssssssss',
    '.wssssssdd',
    '..wsssssd',
    '..gyyyygg',
    '..rrrrrrr',
  ],
  // the same gauntlet, open to take hold of a card
  grab: [
    '.....ws',
    '..ws.ws.ws',
    '..ws.ws.ws',
    '..ws.ws.ws.ws',
    '..dd.dd.dd.ws',
    '..ws.ws.ws.dd',
    '..wsdwsdwsdws',
    'ws.wsssssssss',
    'wsswsssssssss',
    '.wssssssssssd',
    '..wssssssssd',
    '...wsssssdd',
    '...gyyyyygg',
    '...rrrrrrrr',
  ],
  sword: [
    'ww',
    'wsww',
    'wwsww',
    '.wwsww',
    '..wwsww',
    '...wwsww...yg',
    '....wwsww.yg',
    '.....wwswyg',
    '......wwyg',
    '.......ygb',
    '......yg.rb',
    '.....yg...rb',
    '.....g.....yg',
    '...........gg',
  ],
  // the arrow gone grey, crossed out
  no: [
    'a',
    'aa',
    'aaa',
    'aaaa',
    'aaaaa',
    'aaaaaa',
    'aaaaaaa',
    'aaaaax...x',
    'aaacaxx.xx',
    'aac...xxx',
    'ac....xxx',
    'c....xx.xx',
    '.....x...x',
  ],
};

/** The colour of each art pixel, row by row, with the dark outline that makes it show on grass, sand and parchment alike. */
export function paint(rows: string[]): (string | null)[] {
  const at = (x: number, y: number) => COLOURS[rows[y - 1]?.[x - 1] ?? ''] ?? null;
  return Array.from({ length: GRID * GRID }, (_, i) => {
    const x = i % GRID, y = Math.floor(i / GRID);
    return at(x, y) ?? (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1) ? INK : null);
  });
}

/** A PNG with each art pixel `size` pixels wide. */
export function png(cells: (string | null)[], size: number): Buffer {
  const wide = GRID * size;
  const raw = Buffer.alloc(wide * (wide * 4 + 1));
  for (let y = 0; y < wide; y++) {
    for (let x = 0; x < wide; x++) {
      const colour = cells[Math.floor(y / size) * GRID + Math.floor(x / size)];
      if (colour) raw.writeUInt32BE(parseInt(colour.slice(1) + 'ff', 16), y * (wide * 4 + 1) + 1 + x * 4);
    }
  }
  const chunk = (name: string, data: Buffer) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length);
    out.write(name, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, -4)), data.length + 8);
    return out;
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  head.writeUInt32BE(wide, 0);
  head.writeUInt32BE(wide, 4);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = fileURLToPath(new URL('../src/cursors/', import.meta.url));
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, rows] of Object.entries(ART)) {
    for (const density of DENSITIES) fs.writeFileSync(path.join(dir, `${name}-${density}x.png`), png(paint(rows), density * 2));
  }
}
