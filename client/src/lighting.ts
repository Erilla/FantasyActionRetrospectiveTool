// Time of day: the light changes as a retro moves through its stages, from morning at the gather to night at the chronicle.
// One pass a frame: a small light map (the sky's tint, with glows added around lamps and fires) is multiplied over the world,
// then a little warm bloom, the fireflies and the stars in the water are added on top. Text drawn afterwards stays untinted.

import type { Phase } from '../../shared/types';

type RGB = [number, number, number];
interface Sky {
  /** The tint multiplied over the world at the top and bottom of the screen. White leaves it as it is. */
  top: RGB; bottom: RGB;
  /** A colour screened over the world, to warm or lift it, and how strongly. */
  wash: RGB; washA: number;
  /** How much the lights glow, 0 by day and 1 at night. */
  glow: number;
}

const SKIES: Record<Phase, Sky> = {
  // fresh morning: soft golden pink
  gather: { top: [250, 208, 220], bottom: [255, 228, 192], wash: [255, 190, 160], washA: 0.14, glow: 0 },
  // bright midday, as the game always looked
  muster: { top: [255, 255, 255], bottom: [255, 255, 255], wash: [0, 0, 0], washA: 0, glow: 0 },
  // warm afternoon
  vote: { top: [255, 238, 205], bottom: [255, 228, 188], wash: [255, 200, 120], washA: 0.06, glow: 0.05 },
  // sunset: purple overhead, orange low down, and the lamps coming on
  adventure: { top: [168, 128, 196], bottom: [250, 168, 128], wash: [255, 120, 60], washA: 0.06, glow: 0.55 },
  // night: deep blue, with everything that can glow glowing
  chronicle: { top: [62, 76, 148], bottom: [78, 92, 160], wash: [40, 60, 140], washA: 0.06, glow: 1 },
};

export interface Light { x: number; y: number; r: number; a: number; kind: 'warm' | 'green' | 'cool' }

/** How long a change of the time of day takes, in seconds. */
const BLEND = 4;

let from: Sky = SKIES.muster, to: Sky = SKIES.muster, target: Phase | null = null, t = 1;
let sky: Sky = SKIES.muster;
let map: HTMLCanvasElement | null = null, mc: CanvasRenderingContext2D | null = null;
const glows = new Map<string, HTMLCanvasElement>();

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixRGB = (a: RGB, b: RGB, k: number): RGB => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const css = (c: RGB, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

/** Moves the time of day toward the given stage. The first stage seen is taken at once; later ones blend over a few seconds. */
export function advance(phase: Phase | undefined, dt: number) {
  const want = phase ?? 'muster';
  if (want !== target) {
    from = target === null ? SKIES[want] : sky;
    to = SKIES[want];
    target = want;
    t = 0;
  }
  if (t < 1) {
    t = Math.min(1, t + dt / BLEND);
    const k = t * t * (3 - 2 * t);
    sky = {
      top: mixRGB(from.top, to.top, k), bottom: mixRGB(from.bottom, to.bottom, k),
      wash: mixRGB(from.wash, to.wash, k), washA: mix(from.washA, to.washA, k), glow: mix(from.glow, to.glow, k),
    };
  }
}

/** How dark it is, 0 by day and 1 at night. */
export const night = () => sky.glow;

/** A soft round glow, white in the middle, as a sprite to stamp: one per colour, painted once. */
function glowSprite(kind: Light['kind']) {
  let c = glows.get(kind);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const rgb = kind === 'warm' ? '255,196,120' : kind === 'green' ? '150,255,190' : '200,220,255';
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  gr.addColorStop(0.35, `rgba(${rgb},.55)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  glows.set(kind, c);
  return c;
}

export interface View { scale: number; ox: number; oy: number; w: number; h: number }

/** How much of the shade is kept off the signs, so that they can be read at any hour. */
const SIGN_LIT = 0.8;

/** Shades the world drawn so far for the time of day. `lights` glow at dusk and night; `sparks` (fireflies, stars) shine on top. */
export function drawLighting(g: CanvasRenderingContext2D, view: View, lights: Light[], sparks: { x: number; y: number; a: number; star?: boolean }[], signs: { x: number; y: number; w: number; h: number }[] = []) {
  const s = sky;
  const plain = s.washA < 0.005 && s.glow < 0.01 && s.top.every((v) => v > 254.5) && s.bottom.every((v) => v > 254.5);
  if (plain) return;
  const { scale, ox, oy, w, h } = view;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);

  // The light map, a quarter of the screen's size (light is soft, so it needs no detail).
  const D = 4, mw = Math.ceil(w / D), mh = Math.ceil(h / D);
  if (!map) { map = document.createElement('canvas'); mc = map.getContext('2d')!; }
  if (map.width !== mw || map.height !== mh) { map.width = mw; map.height = mh; }
  const m = mc!;
  m.globalCompositeOperation = 'source-over';
  m.globalAlpha = 1;
  m.setTransform(1, 0, 0, 1, 0, 0);
  const sky_ = m.createLinearGradient(0, 0, 0, mh);
  sky_.addColorStop(0, css(s.top));
  sky_.addColorStop(1, css(s.bottom));
  m.fillStyle = sky_;
  m.fillRect(0, 0, mw, mh);
  if (s.glow > 0.01) {
    m.globalCompositeOperation = 'lighter';
    const k = scale / D;
    for (const l of lights) {
      const x = l.x * k + ox / D, y = l.y * k + oy / D, r = l.r * k;
      if (x < -r || y < -r || x > mw + r || y > mh + r) continue;
      m.globalAlpha = Math.min(1, l.a * s.glow);
      m.drawImage(glowSprite(l.kind), x - r, y - r, r * 2, r * 2);
    }
  }
  m.globalCompositeOperation = 'source-over';
  m.globalAlpha = SIGN_LIT;
  m.fillStyle = '#ffffff';
  for (const b of signs) m.fillRect((b.x * scale + ox) / D, (b.y * scale + oy) / D, (b.w * scale) / D, (b.h * scale) / D);
  g.imageSmoothingEnabled = true;
  g.globalCompositeOperation = 'multiply';
  g.drawImage(map, 0, 0, mw * D, mh * D);

  if (s.washA > 0.005) {
    g.globalCompositeOperation = 'screen';
    g.fillStyle = css(s.wash, s.washA);
    g.fillRect(0, 0, w, h);
  }

  if (s.glow > 0.01) {
    // a little bloom around the warm lights, and sparks that shine through the dark
    g.globalCompositeOperation = 'lighter';
    for (const l of lights) {
      if (l.kind !== 'warm' || l.a < 0.6) continue;
      const x = l.x * scale + ox, y = l.y * scale + oy, r = l.r * scale * 0.45;
      if (x < -r || y < -r || x > w + r || y > h + r) continue;
      g.globalAlpha = 0.14 * s.glow * l.a;
      g.drawImage(glowSprite('warm'), x - r, y - r, r * 2, r * 2);
    }
    g.imageSmoothingEnabled = false;
    for (const p of sparks) {
      g.globalAlpha = Math.min(1, p.a * s.glow);
      const x = Math.round(p.x * scale + ox), y = Math.round(p.y * scale + oy);
      if (x < 0 || y < 0 || x > w || y > h) continue;
      g.fillStyle = p.star ? 'rgba(190,210,255,.3)' : 'rgba(220,255,140,.35)';
      g.fillRect(x - scale, y - scale, scale * 3, scale * 3);
      g.fillStyle = p.star ? '#ffffff' : '#f4ffb0';
      g.fillRect(x, y, scale, scale);
    }
  }
  g.restore();
}
