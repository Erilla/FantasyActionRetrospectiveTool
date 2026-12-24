import fs from 'node:fs/promises';
import type { RequestListener } from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
/** Files worth compressing: the rest are compressed already. */
const TEXT = new Set(['.html', '.js', '.css', '.svg']);

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  // The address holds the realm's code, which is all anyone needs to join.
  'Referrer-Policy': 'no-referrer',
  // Everything comes from this server and nowhere else, its WebSocket included. The client sets `style` attributes,
  // and Vite puts the smallest fonts inside the stylesheet.
  'Content-Security-Policy': [
    "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:", "img-src 'self'",
    "connect-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
};

/** Whether an Accept-Encoding header allows gzip. `gzip;q=0` means anything but. */
const takesGzip = (accepts: string) => accepts.split(',').some((one) => {
  const [name, ...params] = one.split(';').map((s) => s.trim().toLowerCase());
  return name === 'gzip' && !params.some((p) => /^q=0(\.0*)?$/.test(p));
});

const isFile = async (file: string) => {
  // An address can hold what no file name can, which throws.
  try { const stat = await fs.stat(file); return stat.isFile() && stat; } catch { return null; }
};

/** Serves the built client in `dist`, and `/healthz`. */
export function webServer(dist: string): RequestListener {
  const assets = path.join(dist, 'assets');
  /** Each text file as it was last compressed, so that it is done once and not for every visitor. */
  const zipped = new Map<string, { version: string; body: Promise<Buffer> }>();

  const serve: RequestListener = async (req, res) => {
    for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    let urlPath: string;
    // An address such as /% can't be decoded; thrown from here, that would stop the server.
    try { urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]); } catch { res.writeHead(400).end(); return; }
    if (urlPath === '/healthz') { res.writeHead(200).end('ok'); return; }
    let file = path.normalize(path.join(dist, urlPath));
    if (file !== dist && !file.startsWith(dist + path.sep)) { res.writeHead(403).end(); return; }
    const asset = file === assets || file.startsWith(assets + path.sep);
    let stat = await isFile(file);
    if (!stat && asset) {
      // Left over from an older build, most likely. The page in its place would only be taken for a broken script.
      res.writeHead(404, { 'Cache-Control': 'no-cache' }).end('Not found');
      return;
    }
    if (!stat) stat = await isFile(file = path.join(dist, 'index.html'));
    if (!stat) { res.writeHead(404).end('Not built yet: run "npm run build" (or use "npm run dev").'); return; }

    const type = path.extname(file);
    res.setHeader('Content-Type', MIME[type] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', asset ? 'public, max-age=31536000, immutable' : 'no-cache');
    let body: Buffer;
    if (TEXT.has(type)) res.setHeader('Vary', 'Accept-Encoding');
    if (TEXT.has(type) && takesGzip(String(req.headers['accept-encoding'] ?? ''))) {
      const version = `${stat.mtimeMs} ${stat.size}`;
      let entry = zipped.get(file);
      if (entry?.version !== version) {
        const made = entry = { version, body: fs.readFile(file).then((raw) => promisify(gzip)(raw)) };
        zipped.set(file, made);
        // One that failed must not be kept.
        made.body.catch(() => { if (zipped.get(file) === made) zipped.delete(file); });
      }
      body = await entry.body;
      res.setHeader('Content-Encoding', 'gzip');
    } else body = await fs.readFile(file);
    res.writeHead(200, { 'Content-Length': body.length }).end(req.method === 'HEAD' ? undefined : body);
  };

  return (req, res) => {
    Promise.resolve(serve(req, res)).catch((err) => {
      console.error('could not serve a file', err);
      if (res.headersSent) res.destroy(); else res.writeHead(500, { 'Cache-Control': 'no-cache' }).end();
    });
  };
}
