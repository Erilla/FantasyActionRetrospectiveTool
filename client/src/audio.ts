// All sound is synthesised with the Web Audio API, so the game ships no audio files.

import { local } from './store';

type Channel = 'sfx' | 'music';
let ctx: AudioContext | null = null;
/** Whether each is on. How loud it is, is kept apart from that. */
export const settings = {
  sfx: local.get('rq.sfx') !== '0',
  music: local.get('rq.music') === '1',
};
/** How loud each is, from 0 to 100: at 100 the sounds are as they were made. */
function savedVolume(which: Channel) {
  const v = parseInt(local.get(`rq.${which}.volume`) ?? '', 10);
  return v >= 0 && v <= 100 ? v : 100;
}
export const volume = { sfx: savedVolume('sfx'), music: savedVolume('music') };

/** Every sound goes out through one of these two, so what is already sounding follows the sliders as well. */
let out: Record<Channel, GainNode> | null = null;
function applyVolume() {
  // Squared, as ears hear it: half way along sounds about half as loud.
  if (out) for (const which of ['sfx', 'music'] as const) out[which].gain.value = settings[which] ? (volume[which] / 100) ** 2 : 0;
}

/** Whether another window has taken over, so that this one makes no sound at all. */
let hushed = false;

function audio() {
  if (hushed) return null;
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return null; }
    out = { sfx: ctx.createGain(), music: ctx.createGain() };
    out.sfx.connect(ctx.destination);
    out.music.connect(ctx.destination);
    applyVolume();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'square', vol = 0.05, slideTo?: number, by: Channel = 'sfx') {
  const a = audio();
  if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  const t0 = a.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(out![by]);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

const play = (fn: () => void) => () => { if (settings.sfx) fn(); };
const arp = (notes: number[], gap: number, dur = 0.12, type: OscillatorType = 'square') =>
  notes.forEach((n, i) => tone(n, i * gap, dur, type));

// Footsteps are soft filtered-noise scuffs with a faint low thump under them. They only sound once
// the page has had a user gesture, so walking never tries to start a blocked AudioContext.
let noise: AudioBuffer | null = null;

function unlocked() {
  if (ctx?.state === 'running') return ctx;
  return navigator.userActivation?.hasBeenActive ? audio() : null;
}

/** One footstep for your own hero. */
export function footstep() {
  if (!settings.sfx) return;
  const a = unlocked();
  if (!a) return;
  if (!noise) {
    noise = a.createBuffer(1, Math.ceil(a.sampleRate * 0.06), a.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  }
  const t0 = a.currentTime;
  const vol = 0.09 + Math.random() * 0.04;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noise;
  src.playbackRate.value = 0.85 + Math.random() * 0.3;
  f.type = 'lowpass';
  f.frequency.value = 700 + Math.random() * 500;
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
  src.connect(f).connect(g).connect(out!.sfx);
  src.start(t0);
  src.stop(t0 + 0.08);
  tone(95 + Math.random() * 25, 0, 0.05, 'triangle', 0.025, 70);
}

let hissBuf: AudioBuffer | null = null;
/** A burst of filtered noise: crackles, splashes, puffs and pours. */
function hiss(at: number, dur: number, vol: number, freq: number, type: BiquadFilterType = 'lowpass') {
  const a = audio();
  if (!a) return;
  if (!hissBuf) {
    hissBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const d = hissBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = a.currentTime + at;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = hissBuf;
  f.type = type;
  f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(out!.sfx);
  src.start(t0, Math.random() * 0.4);
  src.stop(t0 + dur + 0.02);
}
/** Sounds that heroes set off just by walking about; silent until the page has had a click or key press. */
const ambient = (fn: () => void) => () => { if (settings.sfx && unlocked()) fn(); };

export const sfx = {
  crackle: play(() => { hiss(0, 0.5, 0.12, 900); for (let i = 0; i < 9; i++) hiss(0.05 + Math.random() * 1.2, 0.03, 0.1, 2500, 'highpass'); tone(80, 0, 0.4, 'triangle', 0.05, 50); }),
  skip: play(() => { for (const [at, f] of [[0.5, 900], [0.75, 1100], [0.95, 1300]]) { tone(f, at, 0.08, 'sine', 0.06, f * 0.5); hiss(at, 0.08, 0.05, 1500); } tone(300, 1.2, 0.18, 'sine', 0.05, 120); }),
  pour: play(() => { hiss(0, 0.7, 0.06, 900, 'bandpass'); tone(300, 0.05, 0.6, 'sine', 0.02, 700); tone(1400, 0.75, 0.06, 'triangle', 0.03); }),
  gulp: play(() => { tone(220, 0, 0.09, 'sine', 0.09, 120); tone(200, 0.14, 0.09, 'sine', 0.08, 110); }),
  hic: play(() => tone(520, 0, 0.07, 'square', 0.04, 900)),
  clink: play(() => { tone(2093, 0, 0.25, 'triangle', 0.05); tone(2637, 0.01, 0.3, 'sine', 0.04); hiss(0, 0.05, 0.04, 4000, 'highpass'); }),
  chop: play(() => { tone(180, 0, 0.07, 'triangle', 0.12, 90); hiss(0, 0.05, 0.08, 900); }),
  mine: play(() => { tone(1500, 0, 0.08, 'square', 0.04, 1100); hiss(0, 0.06, 0.07, 3000, 'highpass'); }),
  fell: play(() => { hiss(0, 0.9, 0.1, 500); tone(90, 0.55, 0.4, 'triangle', 0.14, 40); for (let i = 0; i < 6; i++) hiss(0.05 + i * 0.08, 0.04, 0.05, 2500, 'highpass'); }),
  crumble: play(() => { hiss(0, 0.5, 0.1, 1200); tone(120, 0, 0.3, 'triangle', 0.08, 60); }),
  gong: play(() => { for (const [f, v] of [[110, 0.09], [165, 0.05], [233, 0.035], [311, 0.02]]) tone(f, 0, 2.6, 'sine', v, f * 0.97); hiss(0, 0.15, 0.06, 1200); }),
  pluck: play(() => { hiss(0, 0.08, 0.08, 1800); tone(520, 0.04, 0.08, 'triangle', 0.06, 900); }),
  splash: play(() => { hiss(0.12, 0.35, 0.1, 1400); tone(600, 0.1, 0.12, 'sine', 0.05, 180); }),
  aglow: play(() => { for (let i = 0; i < 9; i++) { hiss(i * 0.28, 0.5, 0.08, 700); tone(1200 + Math.random() * 800, i * 0.28 + 0.05, 0.3, 'triangle', 0.025, 300); } }),
  quack: ambient(() => { tone(420, 0, 0.09, 'sawtooth', 0.04, 300); tone(400, 0.13, 0.11, 'sawtooth', 0.04, 260); }),
  cluck: ambient(() => { for (const [at, f] of [[0, 700], [0.13, 660], [0.26, 940]]) tone(f, at, 0.09, 'triangle', 0.05, f * 0.7); }),
  /** Someone tipsy near by: softer than the `hic` of a sip. */
  hiccup: ambient(() => tone(430, 0, 0.07, 'triangle', 0.035, 760)),
  puff: ambient(() => hiss(0, 0.18, 0.04, 2200, 'bandpass')),
  /** Two bars of a conga drum; the whole party's tankards coming together. */
  conga: play(() => { for (const [i, hit] of [1, 0, 1, 0, 1, 0, 2, 0].entries()) if (hit) { tone(hit === 2 ? 300 : 190, i * 0.19, 0.14, 'triangle', hit === 2 ? 0.09 : 0.07, hit === 2 ? 210 : 120); hiss(i * 0.19 + 0.095, 0.04, 0.025, 5000, 'highpass'); } }),
  round: play(() => { for (let i = 0; i < 5; i++) { tone(1900 + i * 170, i * 0.07, 0.3, 'triangle', 0.035); hiss(i * 0.07, 0.05, 0.03, 4000, 'highpass'); } arp([523, 659, 784, 1047], 0.14, 0.24, 'triangle'); }),
  /** The village's secrets: a ghost, the spirit of the last tree, the forest growing back, a pull at the sword, and the crown. */
  ghost: play(() => { for (const [at, f, to] of [[0, 520, 690], [1.1, 690, 430], [2.3, 560, 380]]) tone(f, at, 1.4, 'sine', 0.035, to); hiss(0, 2.5, 0.025, 900, 'bandpass'); }),
  spirit: play(() => { hiss(0, 1.6, 0.08, 400); tone(62, 0, 1.8, 'sawtooth', 0.06, 40); tone(93, 0.2, 1.2, 'sawtooth', 0.035, 55); for (let i = 0; i < 5; i++) hiss(0.2 + i * 0.16, 0.05, 0.05, 2200, 'highpass'); }),
  regrow: play(() => { arp([262, 330, 392, 523, 659, 784, 1047], 0.09, 0.3, 'triangle'); hiss(0, 0.9, 0.06, 1600, 'bandpass'); }),
  heave: play(() => { tone(130, 0, 0.22, 'triangle', 0.09, 170); tone(1700, 0.08, 0.12, 'triangle', 0.02, 1500); }),
  unsheathe: play(() => { tone(900, 0, 0.7, 'triangle', 0.05, 2600); arp([523, 659, 784, 1047, 1319, 1568], 0.12, 0.34); }),
  coin: play(() => { tone(988, 0, 0.07); tone(1319, 0.07, 0.18); }),
  card: play(() => { tone(440, 0, 0.06, 'triangle', 0.08); tone(660, 0.06, 0.1, 'triangle', 0.08); }),
  hit: play(() => tone(220, 0, 0.12, 'sawtooth', 0.07, 60)),
  knight: play(() => tone(900, 0, 0.1, 'sawtooth', 0.04, 220)),
  mage: play(() => tone(160, 0, 0.34, 'sawtooth', 0.05, 560)),
  ranger: play(() => tone(1300, 0, 0.14, 'triangle', 0.05, 420)),
  rogue: play(() => { tone(1500, 0, 0.05, 'square', 0.03, 900); tone(1700, 0.06, 0.05, 'square', 0.03, 1000); }),
  cleric: play(() => arp([1047, 1319, 1568], 0.04, 0.16, 'triangle')),
  roar: play(() => { hiss(0, 0.9, 0.09, 500); tone(140, 0, 0.9, 'sawtooth', 0.07, 45); tone(95, 0.05, 1, 'sawtooth', 0.06, 38); }),
  slain: play(() => arp([523, 392, 330, 262, 196, 131], 0.08, 0.16, 'sawtooth')),
  cheer: play(() => arp([784, 988, 1175], 0.05, 0.1, 'triangle')),
  phase: play(() => arp([392, 523, 659, 784], 0.11, 0.2)),
  /** The Game Master's timer has run out: three soft chimes. */
  timeUp: play(() => { for (const [i, f] of [784, 659, 523].entries()) { tone(f, i * 0.4, 1.1, 'sine', 0.06); tone(f * 2, i * 0.4, 0.6, 'sine', 0.015); } }),
  quest: play(() => arp([523, 659, 784], 0.07, 0.14, 'triangle')),
  questDone: play(() => arp([523, 659, 784, 1047, 1319], 0.08, 0.2)),
  levelUp: play(() => arp([440, 554, 659, 880, 1109, 1319], 0.06, 0.18)),
  whisper: play(() => { for (let i = 0; i < 6; i++) hiss(i * 0.17, 0.22, 0.05, 1800 + (i % 3) * 900, 'bandpass'); tone(70, 0, 1.3, 'sine', 0.08, 48); tone(74, 0.1, 1.2, 'sine', 0.06, 50); }),
  emote: play(() => tone(700, 0, 0.05, 'triangle', 0.05)),
  /** A challenge arrives; the bell for a bout; a bout won. */
  challenge: play(() => { tone(660, 0, 0.12, 'square', 0.04); tone(880, 0.14, 0.18, 'square', 0.04); }),
  duel: play(() => { for (const at of [0, 0.35]) { tone(587, at, 0.9, 'sine', 0.06, 580); tone(1175, at, 0.5, 'sine', 0.02); } }),
  victory: play(() => arp([523, 659, 784, 1047, 784, 1047, 1319], 0.09, 0.22)),
};

/** A cricket's chirp, now and then at night: quiet, and only once the page has had a gesture. */
export function cricket() {
  if (!settings.sfx || !unlocked()) return;
  const f = 4200 + Math.random() * 500, n = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) tone(f, i * 0.07, 0.04, 'sine', 0.012, f * 0.97);
}

// Small looping tunes: melody over a bass line, a note a step. The village's is in A minor pentatonic; the campfire
// song is a round in C major, sung while the whole party is there.
const TUNES = {
  village: {
    melody: [440, 0, 523, 587, 659, 0, 587, 523, 440, 0, 392, 440, 523, 0, 392, 0],
    bass: [110, 0, 0, 0, 131, 0, 0, 0, 98, 0, 0, 0, 131, 0, 147, 0],
  },
  fire: {
    melody: [392, 392, 523, 0, 659, 587, 523, 0, 440, 440, 523, 0, 392, 0, 0, 0, 392, 392, 523, 0, 659, 784, 659, 0, 587, 523, 587, 659, 523, 0, 0, 0],
    bass: [131, 0, 196, 0, 131, 0, 196, 0, 175, 0, 131, 0, 131, 0, 196, 0, 131, 0, 196, 0, 131, 0, 196, 0, 147, 0, 196, 0, 131, 0, 131, 0],
  },
};
let tune: keyof typeof TUNES = 'village';
let step = 0;
let timer: number | undefined;

function tick() {
  const { melody, bass } = TUNES[tune];
  const m = melody[step % melody.length], b = bass[step % bass.length];
  if (m) tone(m, 0, 0.22, 'triangle', 0.03, undefined, 'music');
  if (b) tone(b, 0, 0.5, 'triangle', 0.045, undefined, 'music');
  step++;
}

/** Which tune plays, whenever music is on. Asking for the one that is playing changes nothing. */
export function setTune(to: keyof typeof TUNES) {
  if (to !== tune) { tune = to; step = 0; }
}
export const tuneNow = () => tune;

export function applyMusic() {
  clearInterval(timer);
  timer = undefined;
  if (settings.music && audio()) timer = window.setInterval(tick, 260);
}

/** Silences this window at once, whatever is still sounding, or lets it be heard again as the settings say. */
export function hush(on: boolean) {
  hushed = on;
  if (on) { void ctx?.close(); ctx = out = null; }
  applyMusic();
}

function turn(which: Channel, on: boolean) {
  if (settings[which] === on) return;
  settings[which] = on;
  local.set(`rq.${which}`, on ? '1' : '0');
  if (which === 'music') applyMusic();
}
function setLevel(which: Channel, v: number) {
  volume[which] = Math.max(0, Math.min(100, Math.round(v)));
  local.set(`rq.${which}.volume`, String(volume[which]));
}

export function toggle(which: Channel) {
  // Turned on with the slider all the way down, it would still make no sound.
  if (!settings[which] && !volume[which]) setLevel(which, 50);
  turn(which, !settings[which]);
  applyVolume();
}

/** Moves a slider. All the way down is off, and moving it up from there, or while it is off, turns it on. */
export function setVolume(which: Channel, v: number) {
  setLevel(which, v);
  turn(which, volume[which] > 0);
  applyVolume();
}
