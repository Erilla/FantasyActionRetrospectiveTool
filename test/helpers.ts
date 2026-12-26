import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestContext } from 'node:test';
import WebSocket from 'ws';
import type { CardView, ClientMsg, Fx, Pledge, Returned, RoomView, ServerMsg } from '../shared/types.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** How long to wait for anything the server should do. Generous: it is only ever used up by a failure. */
const PATIENCE = 10_000;

/** Fails with `what` (and, if given, how things stood) when a promise takes too long. */
function within<T>(promise: Promise<T>, what: string, detail = () => ''): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out waiting for ${what}. ${detail()}`)), PATIENCE);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// ---------- the server ----------

const running = new Set<ChildProcess>();
// A last resort, should a test file die before its own clean-up runs.
process.on('exit', () => { for (const child of running) child.kill('SIGKILL'); });

/** A temporary save folder, removed when the test ends. Make it before the server, so the server stops first. */
export function tempDataDir(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-test-'));
  cleanUp(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return dir;
}

// Node runs `after` hooks in the order they were added; clean-up has to go in reverse.
const cleanUps = new WeakMap<TestContext, (() => unknown)[]>();
function cleanUp(t: TestContext, fn: () => unknown) {
  const mine = cleanUps.get(t);
  if (mine) { mine.push(fn); return; }
  const list = [fn];
  cleanUps.set(t, list);
  t.after(async () => { for (const f of list.reverse()) await f(); });
}

export interface TestServer {
  port: number;
  dataDir: string;
  /** Stops the server and says how it ended. */
  stop(signal: NodeJS.Signals): Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

/** Starts the real server the way the Dockerfile does, on a free port, and stops it when the test ends. `env` is set for it. */
export async function startServer(t: TestContext, dataDir = tempDataDir(t), env: Record<string, string> = {}): Promise<TestServer> {
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT, env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.add(child);
  let output = '';
  const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once('exit', (code, signal) => { running.delete(child); resolve({ code, signal }); });
  });
  const stop = (signal: NodeJS.Signals) => {
    if (running.has(child)) child.kill(signal);
    return within(ended, `the server to stop on ${signal}`, () => output);
  };
  cleanUp(t, () => stop('SIGKILL'));

  const port = await within(new Promise<number>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk;
      const found = /listening on http:\/\/localhost:(\d+)/.exec(output);
      if (found) resolve(Number(found[1]));
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('error', reject);
    void ended.then(({ code }) => reject(new Error(`The server exited with ${code} before it was ready:\n${output}`)));
  }), 'the server to start', () => output);
  return { port, dataDir, stop };
}

/** Waits until a realm's save file satisfies `ok`. */
export async function saved(server: TestServer, realm: string, ok: (save: any) => boolean) {
  const file = path.join(server.dataDir, `${realm}.json`);
  const deadline = Date.now() + PATIENCE;
  for (;;) {
    // The file may not exist yet, or be half written.
    try { if (ok(JSON.parse(fs.readFileSync(file, 'utf8')))) return; } catch { /* look again */ }
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${realm} to be saved`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

// ---------- heroes ----------

let nextBeacon = 1;

/** A hero in a realm: one WebSocket, and everything the server has told it. */
export class Hero {
  readonly states: RoomView[] = [];
  readonly fx: Fx[] = [];
  readonly errors: string[] = [];
  /** Quests that came back because their proposal had already been accepted. */
  readonly turnedDown: Pledge[] = [];
  /** Cards, and new words for cards, that came back because it was too late or the realm was full. */
  readonly returned: Returned[] = [];
  readonly refusals: Extract<ServerMsg, { t: 'refused' }>[] = [];
  /** Every message exactly as it arrived. */
  readonly raw: string[] = [];
  readonly closed: Promise<number>;
  private readonly watchers = new Set<() => void>();

  constructor(readonly name: string, readonly token: string, private readonly ws: WebSocket) {
    this.closed = new Promise((resolve) => ws.once('close', (code) => resolve(code)));
    ws.on('error', () => { /* a refused or dropped connection shows up as a timeout with the state so far */ });
    ws.on('message', (raw) => {
      this.raw.push(String(raw));
      const msg = JSON.parse(String(raw)) as ServerMsg;
      if (msg.t === 'state') this.states.push(msg.s);
      else if (msg.t === 'fx') this.fx.push(msg.fx);
      else if (msg.t === 'error') { this.errors.push(msg.msg); if (msg.quest) this.turnedDown.push(msg.quest); if (msg.card) this.returned.push(msg.card); }
      else if (msg.t === 'refused') this.refusals.push(msg);
      for (const look of [...this.watchers]) look();
    });
  }

  /** The realm as this hero last saw it. */
  get view(): RoomView {
    const last = this.states.at(-1);
    assert.ok(last, `${this.name} has not been sent the realm yet`);
    return last;
  }

  send(msg: ClientMsg) { this.ws.send(JSON.stringify(msg)); }
  /** Sends anything at all, as a broken or hostile client might. */
  sendRaw(data: string | Uint8Array) { this.ws.send(data); }

  /** Waits until `ok` holds, checking now and after every message. */
  async until(what: string, ok: () => boolean) {
    if (ok()) return;
    let look!: () => void;
    const seen = new Promise<void>((resolve) => { look = () => { if (ok()) resolve(); }; });
    this.watchers.add(look);
    try {
      await within(seen, `${this.name} to see ${what}`, () => `Errors: ${JSON.stringify(this.errors)}. Last view: ${JSON.stringify(this.states.at(-1))}`);
    } finally {
      this.watchers.delete(look);
    }
  }

  /** Waits until the realm looks right to this hero. */
  async sees(what: string, ok: (view: RoomView) => boolean) {
    await this.until(what, () => this.states.length > 0 && ok(this.view));
    return this.view;
  }

  /**
   * Waits until the server has dealt with everything this hero sent, and `others` have heard about it. The server
   * says nothing when it ignores a message, so this is how to check that nothing happened: messages are handled in
   * order, and an emote is always passed on to everyone.
   */
  async settle(...others: Hero[]) {
    const e = nextBeacon++;
    this.send({ t: 'emote', e });
    const { id } = this.view.you;
    for (const hero of [this, ...others]) {
      await hero.until(`${this.name}'s emote`, () => hero.fx.some((f) => f.k === 'emote' && f.by === id && f.e === e));
    }
  }

  /** The card with this text, as this hero sees it. */
  card(text: string): CardView {
    const found = this.view.cards.find((c) => c.text === text);
    assert.ok(found, `${this.name} sees no card "${text}"`);
    return found;
  }

  async addCard(kind: CardView['kind'], text: string) {
    this.send({ t: 'addCard', kind, text });
    await this.sees(`the card "${text}"`, (v) => v.cards.some((c) => c.text === text));
  }

  disconnect() { this.ws.terminate(); }
}

/** Given to a server, makes it believe it is on Railway, whose proxy says where each connection comes from. */
export const RAILWAY = { RAILWAY_PROJECT_ID: 'test' };
/** What Railway's proxy adds to a connection from this address. */
const from = (address?: string) => ({ headers: address ? { 'X-Real-IP': address } : {} });

interface Entry { token?: string; address?: string }

/** The one place that joins. `token` is a secret kept by each hero's browser; `create` founds a new realm. */
async function knock(t: TestContext, server: TestServer, realm: string, name: string, opts: Entry & { create: boolean }) {
  const token = opts.token ?? randomUUID();
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, from(opts.address));
  cleanUp(t, () => ws.terminate());
  const hero = new Hero(name, token, ws);
  await within(new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); }), `${name} to connect`);
  hero.send({ t: 'join', room: realm, name, cls: 'knight', token, ...(opts.create && { create: true }) });
  return hero;
}

async function enter(t: TestContext, server: TestServer, realm: string, name: string, opts: Entry & { create: boolean }) {
  const hero = await knock(t, server, realm, name, opts);
  await hero.sees(`realm ${realm} after joining`, (v) => v.code === realm && v.you.name === name);
  return hero;
}

/** Founds a realm, which makes the hero its Game Master. */
export const found = (t: TestContext, server: TestServer, realm: string, name: string, address?: string) => enter(t, server, realm, name, { create: true, address });
/** Joins a realm that exists. Give the token a hero had before to come back as them. */
export const join = (t: TestContext, server: TestServer, realm: string, name: string, token?: string, address?: string) => enter(t, server, realm, name, { create: false, token, address });

/** A connection that has not joined any realm. */
export async function connect(t: TestContext, server: TestServer, address?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, from(address));
  cleanUp(t, () => ws.terminate());
  const hero = new Hero('(nobody)', randomUUID(), ws);
  await within(new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); }), 'a connection');
  return hero;
}

/** Tries to join (or found) a realm and is turned away; says why. */
export async function refused(t: TestContext, server: TestServer, realm: string, name: string, opts: Entry & { create?: boolean } = {}) {
  const hero = await knock(t, server, realm, name, { ...opts, create: !!opts.create });
  await hero.until('a refusal', () => hero.refusals.length + hero.states.length > 0);
  assert.equal(hero.states.length, 0, `${name} was let into ${realm}`);
  return hero.refusals[0].why;
}

/** The Game Master moves the party on, and everyone sees it. */
export async function moveTo(phase: RoomView['phase'], gm: Hero, ...others: Hero[]) {
  gm.send({ t: 'phase', phase });
  // The dragon on the way to the Chronicle has tests of its own.
  if (phase === 'chronicle' && (await gm.sees('the chronicle or the finale', (v) => v.phase === phase || !!v.finale)).finale) gm.send({ t: 'skipFinale' });
  for (const hero of [gm, ...others]) await hero.sees(`the ${phase}`, (v) => v.phase === phase);
}
