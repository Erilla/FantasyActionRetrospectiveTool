import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { webServer } from '../server/web.ts';
import { tempDataDir } from './helpers.ts';

const PAGE = '<!doctype html><title>The page</title>';
const SCRIPT = 'console.log("a script that repeats itself");\n'.repeat(200);
const FONT = Buffer.from('wOF2 not really a font');

/** Serves a small built client. Asks with node's own client, which neither tidies addresses nor unpacks answers. */
async function site(t: TestContext) {
  const dist = tempDataDir(t);
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), PAGE);
  fs.writeFileSync(path.join(dist, 'assets', 'game.js'), SCRIPT);
  fs.writeFileSync(path.join(dist, 'assets', 'font.woff2'), FONT);
  const server = http.createServer(webServer(dist));
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { port } = server.address() as AddressInfo;
  const ask = (url: string, { method = 'GET', encoding = '' } = {}) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path: url, method, headers: encoding ? { 'Accept-Encoding': encoding } : {} }, async (res) => {
      const parts: Buffer[] = [];
      for await (const part of res) parts.push(part as Buffer);
      resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) });
    }).on('error', reject).end();
  });
  return { dist, ask };
}

test('the page answers at any address, but a missing asset is missing', { timeout: 30_000 }, async (t) => {
  const { ask } = await site(t);
  for (const url of ['/', '/?room=ABC', '/index.html', '/some/where']) {
    const { status, headers, body } = await ask(url);
    assert.deepEqual([status, String(body), headers['content-type'], headers['cache-control']], [200, PAGE, 'text/html; charset=utf-8', 'no-cache'], url);
  }
  const script = await ask('/assets/game.js');
  assert.deepEqual([script.status, String(script.body), script.headers['content-type']], [200, SCRIPT, 'text/javascript']);
  assert.match(script.headers['cache-control']!, /immutable/);
  for (const url of ['/assets/old-1234.js', '/assets/', '/assets', '/x/../assets/old.js', '/assets/%00']) {
    const { status, headers } = await ask(url);
    assert.equal(status, 404, url);
    assert.doesNotMatch(headers['cache-control'] ?? '', /immutable/, 'a browser must ask again');
  }
});

test('only GET and HEAD are answered', { timeout: 30_000 }, async (t) => {
  const { ask } = await site(t);
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
    const { status, headers } = await ask('/', { method });
    assert.deepEqual([status, headers.allow], [405, 'GET, HEAD'], method);
  }
  const { status, headers, body } = await ask('/', { method: 'HEAD' });
  assert.deepEqual([status, headers['content-length'], body.length], [200, String(PAGE.length), 0]);
  assert.equal((await ask('/healthz', { method: 'HEAD' })).status, 200);
});

test('text is compressed for a browser that accepts it, and only then', { timeout: 30_000 }, async (t) => {
  const { dist, ask } = await site(t);
  for (const encoding of ['gzip', 'gzip, deflate, br', 'br;q=1.0, GZIP;q=0.5']) {
    const { headers, body } = await ask('/assets/game.js', { encoding });
    assert.deepEqual([headers['content-encoding'], headers.vary, headers['content-length']], ['gzip', 'Accept-Encoding', String(body.length)], encoding);
    assert.equal(String(gunzipSync(body)), SCRIPT);
    assert.ok(body.length < SCRIPT.length / 4);
  }
  for (const encoding of ['', 'br', 'gzip;q=0', 'gzip; q=0.0']) {
    const { headers, body } = await ask('/assets/game.js', { encoding });
    assert.deepEqual([headers['content-encoding'], headers.vary, String(body)], [undefined, 'Accept-Encoding', SCRIPT], encoding);
  }
  const font = await ask('/assets/font.woff2', { encoding: 'gzip' });
  assert.deepEqual([font.headers['content-encoding'], font.body], [undefined, FONT], 'fonts are compressed already');
  // What was compressed before is not sent for a file that has since been built again.
  fs.writeFileSync(path.join(dist, 'assets', 'game.js'), 'new');
  assert.equal(String(gunzipSync((await ask('/assets/game.js', { encoding: 'gzip' })).body)), 'new');
});

test('every answer carries the headers that protect the page', { timeout: 30_000 }, async (t) => {
  const { ask } = await site(t);
  for (const [url, method, status] of [['/', 'GET', 200], ['/assets/game.js', 'GET', 200], ['/assets/none.js', 'GET', 404], ['/', 'POST', 405], ['/%', 'GET', 400], ['/healthz', 'GET', 200]] as const) {
    const res = await ask(url, { method });
    assert.equal(res.status, status, url);
    assert.equal(res.headers['x-content-type-options'], 'nosniff', url);
    assert.equal(res.headers['referrer-policy'], 'no-referrer', url);
    assert.match(String(res.headers['content-security-policy']), /default-src 'none'.*frame-ancestors 'none'/, url);
  }
});

test('nothing outside the built client can be read', { timeout: 30_000 }, async (t) => {
  const { dist, ask } = await site(t);
  const secret = path.join(path.dirname(dist), `${path.basename(dist)}-secret.txt`);
  fs.writeFileSync(secret, 'secret');
  t.after(() => fs.rmSync(secret));
  for (const url of [`/../${path.basename(secret)}`, `/..%2f${path.basename(secret)}`, `/assets/..%5c..%5c${path.basename(secret)}`, `/%2e%2e/${path.basename(secret)}`]) {
    assert.doesNotMatch(String((await ask(url)).body), /^secret$/, url);
  }
});
