import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import type { RoomView } from '../shared/types.ts';
import { El, focused, page, saved } from './page.ts';

// Muted, and with levels of their own: what a player who already chose has saved.
saved.set('rq.sfx', '0'); saved.set('rq.sfx.volume', '30');
saved.set('rq.music', '0'); saved.set('rq.music.volume', '65');

const heard: ((e: object) => void)[] = [];
Object.assign(globalThis, { addEventListener: (name: string, fn: (e: object) => void) => { if (name === 'keydown') heard.push(fn); } });
page.elsewhere = new El('div');
mock.timers.enable({ apis: ['setInterval'] });

const { G } = await import('../client/src/state.ts');
const { init, openPanel, refreshSettings, renderParty } = await import('../client/src/ui.ts');
const { onPrefs, prefs, setText } = await import('../client/src/prefs.ts');
const { hintsAgain } = await import('../client/src/hints.ts');
onPrefs(refreshSettings);
init();

const room = (more: object = {}) => G.room = {
  code: 'SETS', phase: 'vote', gm: 'Ada', gmOnline: true, you: { id: 1, name: 'Ada' }, players: [], away: [], cards: [], actions: [],
  topicOrder: [], topicId: null, timer: null, duel: null, challenge: null, challenging: null, ...more,
} as unknown as RoomView;
const button = (text: string, from: El) => from.querySelectorAll('button').find((b) => (b.attrs['aria-label'] ?? b.textContent) === text)!;
const opener = () => button('Settings', page['party-top']);
const sliders = () => page.settings.querySelectorAll('input').filter((i) => i.attrs.type === 'range');
const escape = () => { for (const fn of heard) fn({ key: 'Escape' }); };

page.settings.hidden = true;
beforeEach(() => {
  if (!page.settings.hidden) escape();
  if (!page.panel.hidden) escape();
  G.tabbing = false;
  (globalThis.document.activeElement as unknown as El | null)?.blur();
  renderParty(room());
});

test('the party box has one Settings button, and the sound controls are only in the box it opens', () => {
  assert.ok(opener());
  assert.equal(page.settings.hidden, true, 'closed at first');
  assert.equal(page['party-top'].querySelectorAll('input').length + page.party.querySelectorAll('input').length, 0);
  assert.equal(opener().attrs['aria-expanded'], 'false');
  opener().fire('click');
  assert.equal(page.settings.hidden, false);
  assert.equal(opener().attrs['aria-expanded'], 'true');
  assert.ok(button('Sound off', page.settings) && button('Music off', page.settings));
  opener().fire('click');
  assert.equal(page.settings.hidden, true);
  assert.equal(opener().attrs['aria-expanded'], 'false');
});

test('it is there with the party list folded away', () => {
  saved.set('rq.party', '0');
  renderParty(room());
  assert.equal(page.party.hidden, true);
  assert.ok(opener());
  saved.delete('rq.party');
});

test('the controls show what was saved, and change it', () => {
  opener().fire('click');
  assert.deepEqual(sliders().map((s) => s.value), ['30', '65']);
  assert.deepEqual([saved.get('rq.sfx'), saved.get('rq.music')], ['0', '0'], 'opening it changes nothing');
  sliders()[1].value = '0';
  sliders()[1].fire('input');
  assert.deepEqual([saved.get('rq.music'), saved.get('rq.music.volume')], ['0', '0']);
  button('Music off', page.settings).fire('click');
  assert.equal(sliders()[1].value, '50', 'the slider goes along when the button has to turn it up');
  button('Music on', page.settings).fire('click');
  button('Sound off', page.settings).fire('click');
  assert.equal(saved.get('rq.sfx'), '1');
  button('Sound on', page.settings).fire('click');
  assert.equal(saved.get('rq.sfx'), '0');
});

test('the slider in hand and the keyboard stay where they are while the party changes', () => {
  G.tabbing = true;
  opener().fire('click');
  const slider = sliders()[0];
  slider.focus();
  renderParty(room({ away: [], gm: 'Brynn' }));
  assert.equal(sliders()[0], slider);
  assert.equal(focused(), slider);
  assert.equal(page.settings.hidden, false);
  assert.equal(opener().attrs['aria-expanded'], 'true');
});

test('opened with the keyboard it has the keyboard, and with the mouse the game keeps it', () => {
  opener().fire('click');
  assert.equal(focused(), null);
  escape();
  G.tabbing = true;
  opener().fire('click');
  assert.ok(page.settings.contains(focused()));
});

test('X and Escape close it and give the keyboard back to the button', () => {
  G.tabbing = true;
  for (const close of [() => button('Close', page.settings).fire('click'), escape]) {
    opener().fire('click');
    close();
    assert.equal(page.settings.hidden, true);
    assert.equal(focused(), opener());
  }
});

test('Escape closes the settings first, and the board under them only after that', () => {
  openPanel('log', false);
  opener().fire('click');
  escape();
  assert.deepEqual([page.settings.hidden, page.panel.hidden], [true, false]);
  escape();
  assert.equal(page.panel.hidden, true);
});

const toggle = (name: string) => page.settings.querySelectorAll('button').find((b) => b.attrs['aria-label'] === name)!;
const says = (b: El) => [b.attrs.role, b.attrs['aria-checked'], b.querySelectorAll('span')[1].textContent];
test('calm mode and saving the battery are switches that say how they stand', () => {
  opener().fire('click');
  for (const [name, key] of [['Calm mode', 'rq.calm'], ['Save battery', 'rq.battery']]) {
    assert.deepEqual(says(toggle(name)), ['switch', 'false', 'Off']);
    toggle(name).fire('click');
    assert.deepEqual([...says(toggle(name)), saved.get(key)], ['switch', 'true', 'On', '1']);
    toggle(name).fire('click');
    assert.deepEqual([...says(toggle(name)), saved.get(key)], ['switch', 'false', 'Off', '0']);
  }
});

const sizes = () => page.settings.querySelectorAll('input').filter((i) => i.attrs.type === 'radio') as (El & { checked: boolean })[];
test('the text size is one of three, and the open box keeps up with a change from elsewhere', () => {
  opener().fire('click');
  assert.deepEqual(sizes().map((s) => s.checked), [true, false, false]);
  const [, large] = sizes();
  large.focus(); large.fire('change');
  assert.deepEqual([prefs.text, saved.get('rq.text')], ['large', 'large']);
  assert.equal(focused(), null, 'chosen with the mouse, the keys go back to the game');
  G.tabbing = true; large.focus(); large.fire('change');
  assert.equal(focused(), large);
  setText('huge');
  assert.deepEqual(sizes().map((s) => s.checked), [false, false, true]);
  assert.equal(sizes()[1], large, 'nothing is drawn anew');
  setText('normal');
});

test('the button for the hints always says what came of it', () => {
  opener().fire('click');
  assert.equal(hintsAgain(), false);
  button('Show hints again', page.settings).fire('click');
  assert.match(page.settings.textContent, /There are no hints for this stage\./);
});
