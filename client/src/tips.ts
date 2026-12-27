import { layout } from './hud';

/**
 * Labels for the buttons that are only an icon: what `data-tip` says, in a small box beside the button. It shows
 * almost at once under a mouse and with the keyboard, and on a touch screen while the button is held down, which then
 * does nothing else. Screen readers have the button's own name instead.
 */
const HOVER = 120, HOLD = 400, LINGER = 1200;

/** Where the label goes: under the button, or above it where there is no room, and always inside the window. */
export function tipPlace(button: { left: number; right: number; top: number; bottom: number }, tip: { w: number; h: number }, view: { w: number; h: number }) {
  const GAP = 7, EDGE = 6;
  const left = Math.max(EDGE, Math.min(view.w - tip.w - EDGE, (button.left + button.right - tip.w) / 2));
  const below = button.bottom + GAP;
  return { left: Math.round(left), top: Math.round(below + tip.h + EDGE <= view.h ? below : Math.max(EDGE, button.top - GAP - tip.h)) };
}

export function startTips(tip: HTMLElement) {
  const hud = tip.parentElement!;
  let on: HTMLElement | null = null, timer = 0, watch = 0, held = false, pressed: string | undefined;
  const hide = () => { clearTimeout(timer); clearInterval(watch); on = null; tip.hidden = true; };
  const show = (el: HTMLElement) => {
    hide();
    if (!el.isConnected || !el.dataset.tip) return;
    on = el;
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    // Browsers differ in whether they count the scale of the boxes; the HUD fills the window, so it says which it is.
    const { w, h } = layout(), all = hud.getBoundingClientRect(), k = all.width / w || 1;
    const at = el.getBoundingClientRect(), own = tip.getBoundingClientRect();
    const put = tipPlace({ left: (at.left - all.left) / k, right: (at.right - all.left) / k, top: (at.top - all.top) / k, bottom: (at.bottom - all.top) / k }, { w: own.width / k, h: own.height / k }, { w, h });
    tip.style.left = `${put.left}px`;
    tip.style.top = `${put.top}px`;
    // A box may be redrawn, or shut, from under it.
    watch = window.setInterval(() => { if (!el.isConnected || !el.getClientRects().length) hide(); }, 150);
  };
  const tipped = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>('[data-tip]') ?? null;

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = tipped(e);
    if (el === on) return;
    hide();
    if (el) timer = window.setTimeout(() => show(el), HOVER);
  });
  document.addEventListener('focusin', (e) => { const el = tipped(e); if (el?.matches(':focus-visible')) show(el); });
  document.addEventListener('focusout', hide);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  document.addEventListener('scroll', hide, true);

  document.addEventListener('pointerdown', (e) => {
    held = false;
    hide();
    const el = tipped(e);
    pressed = el?.dataset.tip;
    if (el && e.pointerType === 'touch') timer = window.setTimeout(() => { held = true; show(el); }, HOLD);
  }, true);
  for (const end of ['pointerup', 'pointercancel'] as const) document.addEventListener(end, (e) => {
    if (e.pointerType !== 'touch') return;
    clearTimeout(timer);
    if (held) timer = window.setTimeout(hide, LINGER);
  }, true);
  // Held down to read the label, it is not pressed as well.
  document.addEventListener('click', (e) => { if (held && tipped(e)) { e.preventDefault(); e.stopPropagation(); } held = false; }, true);
  document.addEventListener('contextmenu', (e) => { if (held && tipped(e)) e.preventDefault(); });
  // A switch that says something else once it is pressed says so.
  document.addEventListener('click', (e) => { const el = tipped(e); if (el && !on && el.dataset.tip !== pressed && el.matches(':hover')) show(el); });
}
