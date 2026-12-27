/** Just enough of a page to draw the topic card and the boards on, and to type into them. */
export class El {
  kids: (El | string)[] = [];
  parent: El | null = null;
  value = '';
  hidden = false;
  className = '';
  style = { setProperty(name: string, value: string) { (this as Record<string, unknown>)[name] = value; } };
  dataset: Record<string, string> = {};
  selectionStart = null;
  selectionEnd = null;
  draggable = false;
  classList = { add() {}, remove() {}, toggle() {} };
  attrs: Record<string, string> = {};
  heard: Record<string, ((e: object) => void)[]> = {};
  constructor(readonly tag: string) {}
  get tagName() { return this.tag.toUpperCase(); }
  get children() { return this.kids.filter((k): k is El => typeof k !== 'string'); }
  get options() { return this.querySelectorAll('option'); }
  get textContent(): string { return this.kids.map((k) => typeof k === 'string' ? k : k.textContent).join(''); }
  set textContent(s: string) { this.kids = [s]; }
  get isConnected(): boolean { return this.parent ? this.parent.kids.includes(this) && this.parent.isConnected : Object.values(page).includes(this); }
  append(...kids: (El | string)[]) { for (const k of kids) { if (typeof k !== 'string') k.parent = this; this.kids.push(k); } }
  replaceChildren(...kids: (El | string)[]) { this.kids = []; this.append(...kids); }
  prepend(...kids: El[]) { for (const k of kids) k.parent = this; this.kids.unshift(...kids); }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); }
  setAttribute(name: string, value: string) { this.attrs[name] = value; if (name === 'value') this.value = value; if (name.startsWith('data-')) this.dataset[name.slice(5)] = value; }
  addEventListener(name: string, fn: (e: object) => void) { (this.heard[name] ??= []).push(fn); }
  querySelectorAll(tag: string): El[] { return this.children.flatMap((k) => [...(k.tag === tag ? [k] : []), ...k.querySelectorAll(tag)]); }
  contains(el: El | null): boolean { return !!el && (el === this || this.contains(el.parent)); }
  querySelector(tag: string) { return this.querySelectorAll(tag)[0] ?? null; }
  closest() { return null; }
  focus() { doc.activeElement = this; }
  blur() { doc.activeElement = null; }
  setSelectionRange() {}
  setPointerCapture() {}
  /** Nor is anything painted: a picture's brush does as it is told and leaves no mark. */
  getContext() { return brush; }
  /** Nothing is laid out here, so nothing takes up any room. */
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  /** Events bubble, as they do in a browser, until something stops them. */
  fire(name: string, more: object = {}) {
    let stopped = false;
    const e = { preventDefault() {}, stopPropagation() { stopped = true; }, ...more };
    for (let el: El | null = this; el && !stopped; el = el.parent) for (const fn of el.heard[name] ?? []) fn(e);
  }
}
const brush: object = new Proxy({}, { get: () => () => brush, set: () => true });
export const page: Record<string, El> = Object.fromEntries(['topic', 'toasts', 'panel', 'prompt', 'hud', 'hud-tl', 'hud-top', 'hud-right', 'party-top', 'settings', 'party', 'hud-dock', 'hud-bl', 'gm'].map((id) => [id, new El('div')]));
const doc = { activeElement: null as El | null, createElement: (tag: string) => new El(tag), getElementById: (id: string) => page[id], querySelectorAll: () => [] };
/** What the tab's storage holds. */
export const saved = new Map<string, string>();
Object.assign(globalThis, { document: doc, getSelection: () => null });
for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, name, { configurable: true, value: {
  getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); }, removeItem: (k: string) => { saved.delete(k); },
} });
export const focused = () => doc.activeElement;
