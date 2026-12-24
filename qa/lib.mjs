import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import WebSocket from 'ws';
const { chromium } = createRequire('/usr/local/')('playwright');
export const ROOT = process.env.APP ?? path.resolve(import.meta.dirname, '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const SHOTS = process.env.SHOTS ?? os.tmpdir() + '/qa-shots'; fs.mkdirSync(SHOTS, { recursive: true });
export async function server(port, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-'))) {
  const c = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { cwd: ROOT, env: { ...process.env, PORT: String(port), DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  process.on('exit', () => c.kill('SIGKILL'));
  await new Promise((r) => c.stdout.on('data', (d) => /listening/.test(d) && r()));
  return { port, dir, url: `http://localhost:${port}/`, kill: (s = 'SIGKILL') => new Promise((r) => { c.once('exit', r); c.kill(s); }), pid: c.pid };
}
export const launch = (o = {}) => chromium.launch({ args: ['--mute-audio'], ...o });
export async function page(browser, srv, { w = 1366, h = 768, room, ctx: extra = {}, init } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...extra });
  await ctx.addInitScript(() => { try { localStorage.setItem('rq.sfx', '0'); localStorage.setItem('rq.music', '0'); } catch {} });
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage(); p.problems = [];
  p.on('pageerror', (e) => p.problems.push('pageerror ' + e.message)); p.on('console', (m) => m.type() === 'error' && p.problems.push('console ' + m.text()));
  await p.goto(srv.url + (room ? `?room=${room}` : ''));
  p.shot = (n) => p.screenshot({ path: `${SHOTS}/${n}.png` });
  p.room = () => p.evaluate(() => rq.room());
  p.enter = async (name, code) => { await p.fill('#name', name); if (code != null) await p.fill('#room', code); await p.click('#join button.primary'); };
  p.inRoom = () => p.waitForFunction(() => window.rq?.room(), null, { timeout: 8000 });
  p.go = async (x, y) => { for (let i = 0; i < 6; i++) { await p.evaluate(([x, y]) => rq.walkTo(x, y), [x, y]); await sleep(150); await p.waitForFunction(() => rq.arrived(), null, { timeout: 20000 }); const q = await p.evaluate(() => rq.pos()); if (Math.floor(q.x / 16) === x && Math.floor(q.y / 16) === y) return; } throw new Error('never got to ' + x + ',' + y); };
  p.toasts = () => p.$$eval('.toast', (t) => t.map((x) => x.textContent));
  p.gm = async (label) => { await p.click(`#gm button:has-text("${label}")`); await sleep(450); };
  return p;
}
export async function found(browser, srv, name, opts = {}) { const p = await page(browser, srv, opts); await p.enter(name, ''); await p.inRoom(); p.code = (await p.room()).code; return p; }
export async function join(browser, srv, name, code, opts = {}) { const p = await page(browser, srv, { ...opts, room: code }); await p.enter(name); await p.inRoom(); return p; }
/** A bare connection. */
export class Bot {
  constructor(srv, name, code, o = {}) { Object.assign(this, { srv, name, code, token: o.token ?? crypto.randomUUID(), cls: o.cls ?? 'mage', create: o.create, fx: [], errors: [], raw: [], refused: null }); }
  open() { return new Promise((res) => { const ws = this.ws = new WebSocket(`ws://localhost:${this.srv.port}/ws`); ws.on('error', () => {}); ws.on('open', () => this.send({ t: 'join', room: this.code, name: this.name, cls: this.cls, token: this.token, create: this.create }));
    ws.on('message', (r) => { const m = JSON.parse(r); if (m.t === 'state') { this.s = m.s; res(this); } else if (m.t === 'fx') this.fx.push(m.fx); else if (m.t === 'error') this.errors.push(m.msg); else if (m.t === 'refused') { this.refused = m; res(this); } else if (m.t === 'place') { this.at = m; } }); }); }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  move(tx, ty) { this.send({ t: 'move', x: tx * 16 + 8, y: ty * 16 + 8, dir: 0, moving: false }); }
  close() { this.ws.close(); }
}
export const T = [];
export const check = (ok, what, more = '') => { T.push([ok, what]); console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : more); };
