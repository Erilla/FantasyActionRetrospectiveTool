import { server, launch, found, join, Bot, check, sleep } from './lib.mjs';
const srv = await server(+process.argv[2]); const b = await launch();
const gm = await found(b, srv, 'Aldric'); const ann = await new Bot(srv, 'Ann', gm.code).open(); await sleep(300);
// tab to Make GM, press Enter twice
await gm.evaluate(() => [...document.querySelectorAll('.acts button')].find((x) => x.textContent === 'Make GM').focus());
// focus came by script; press tab & shift-tab so that it is a keyboard focus
await gm.keyboard.press('Shift+Tab'); await gm.keyboard.press('Tab');
console.log('focused', await gm.evaluate(() => document.activeElement.textContent));
await gm.keyboard.press('Enter'); await sleep(500);
check(await gm.evaluate(() => /Sure/.test(document.querySelector('.party').textContent)), 'Enter on "Make GM" asks Sure?');
check(await gm.evaluate(() => document.activeElement.textContent === 'Sure?'), 'focus stays on it', await gm.evaluate(() => document.activeElement.tagName));
await gm.keyboard.press('Enter'); await sleep(400);
check((await gm.room()).gm === 'Ann', 'second Enter hands over');
ann.send({ t: 'giveGm', to: (await gm.room()).you.id }); await sleep(300);
// GM stage button by space
await gm.focus('#gm button'); await gm.keyboard.press('Shift+Tab'); await gm.keyboard.press('Tab');
ann.send({ t: 'lamp', i: 0 }); await sleep(300);
check(await gm.evaluate(() => document.activeElement.textContent === 'Muster >'), 'focus survives an update from someone else', await gm.evaluate(() => document.activeElement.tagName));
if (!(await gm.evaluate(() => document.activeElement.textContent === 'Muster >'))) await gm.focus('#gm button');
await gm.keyboard.press('Space'); await sleep(400);
check((await gm.room()).phase === 'muster', 'Space presses a stage button');
// mouse click on a lasting button, then Space must fight, not press it again
await gm.go(24, 19).catch(() => {}); await gm.click('#hud-tl button:has-text("Chronicle")'); await gm.click('#panel button:has-text("Copy as")'); await sleep(200);
await gm.evaluate(() => { window.pressed = 0; document.querySelector('#panel').addEventListener('click', () => window.pressed++); });
await gm.keyboard.press('Space'); await sleep(150);
check(await gm.evaluate(() => window.pressed) === 0, 'after a mouse click, Space is still the game\'s');
await gm.keyboard.press('Escape');
// right click must not freeze the boxes
const box = await gm.locator('#hud-bl').boundingBox();
await gm.evaluate(() => document.querySelector('#hud-bl').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2, pointerType: 'mouse' })));
ann.send({ t: 'emote', e: 1 }); ann.close(); await sleep(400);
check(await gm.evaluate(() => /Party: 1/.test(document.querySelector('#hud-tr').textContent)), 'a right click (menu open, no release) leaves the boxes live'); void box;
// ask dialog
console.log(gm.problems); await b.close(); await srv.kill(); process.exit();
