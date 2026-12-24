import { server, launch, found, join, page, Bot, check, sleep } from './lib.mjs';
let srv = await server(+process.argv[2]); const b = await launch();
const p = await page(b, srv); const why = () => p.innerText('#refused').catch(() => ''); 
for (const n of ['', '   ', '\u200b\u200d', '\u3164']) { await p.enter(n, ''); await sleep(200); check(await p.locator('#title').isVisible(), 'blank name ' + JSON.stringify(n) + ' stays on the form'); }
await p.fill('#name', 'A'.repeat(40)); check((await p.inputValue('#name')).length === 16, 'long name cut as typed');
for (const c of ['ab', 'ABCDEFGH1', 'a-b!', '😀😀😀']) { await p.enter('Zed', c); await sleep(250); check(/3–8 letters|No realm/.test(await why()), `code ${c}: ${(await why()).split('\n')[0]}`); }
await p.goto(srv.url + '?room=way-too-long-code'); check(await p.inputValue('#room') === 'WAY-TOO-LONG-CODE', 'a bad link shows its code');
await p.goto(srv.url); await p.enter('🧙‍♀️ Zoë', ''); await p.inRoom(); const code = (await p.room()).code; check((await p.room()).you.name === '🧙‍♀️ Zoë', 'emoji name');
// reserved & alike names, and the same name at once
for (const n of ['__proto__', 'constructor', 'toString', 'null']) { const x = await new Bot(srv, n, code).open(); check(x.s?.you.name === n, 'name ' + n); x.close(); }
await new Bot(srv, 'Ann Lee', code).open(); for (const n of ['ann lee', 'ANN-LEE', 'Ann  Lee', 'Ａｎｎ Lee', 'AnnLee.']) check((await new Bot(srv, n, code).open()).refused?.why === 'name', 'alike refused: ' + n);
const two = await Promise.all([new Bot(srv, 'Twin', code).open(), new Bot(srv, 'Twin', code).open()]); check(two.filter((x) => x.refused).length === 1, 'same name at the same moment: one gets it');
const race = await Promise.all([1, 2].map((i) => new Bot(srv, 'R' + i, 'RACE1', { create: true }).open())); check(race.filter((x) => x.refused?.why === 'taken').length === 1, 'same code founded at the same moment: one founds it');
// name refused in the page, with a message
const q = await page(b, srv, { room: code.toLowerCase() }); await q.enter('ann lee'); await sleep(300); check(/taken/.test(await q.innerText('#refused')), 'the page says the name is taken'); await q.enter('Quinn'); await q.inRoom(); check(true, 'lower-case link works');
// refresh, class kept, settings kept
await q.click('.classes button >> nth=3'); await sleep(200); await q.click('#hud-tr button:has-text("Hide")'); check(await q.locator('.party').count() === 0, 'party folds'); await q.reload(); await q.click('#join button.primary'); await q.inRoom(); const r = await q.room(); check(r.you.name === 'Quinn' && r.players.find((x) => x.name === 'Quinn').cls === 'rogue', 'refresh keeps name and class'); await sleep(200); check(await q.locator('.party').count() === 0, 'and the folded list'); await q.click('#hud-tr button:has-text("Show")'); 
await q.click('text=Sound off'); await q.click('text=Music off'); check(await q.evaluate(() => localStorage['rq.sfx'] + localStorage['rq.music']) === '11', 'sound and music switch on'); await q.click('text=Sound on'); await q.click('text=Music on'); check(await q.evaluate(() => localStorage['rq.sfx'] + localStorage['rq.music']) === '00', 'and off');
// two heroes, two tabs, one browser
const tab = await q.context().newPage(); await tab.goto(srv.url + '?room=' + code); await tab.fill('#name', 'Second'); await tab.click('#join button.primary'); await tab.waitForFunction(() => window.rq?.room()); await sleep(300); check((await q.room()).players.some((x) => x.name === 'Second') && (await q.room()).players.some((x) => x.name === 'Quinn'), 'two heroes in two tabs of one browser');
// late joiners in every stage; a hidden tab; zoom; restart mid-adventure; storage blocked
for (const s of ['Muster', 'Tribute', 'Adventure', 'Chronicle']) { await p.gm(s); const l = await join(b, srv, 'Late ' + s.slice(0, 5), code); await sleep(300); check((await l.room()).phase === (await p.room()).phase, 'late in the ' + s); if (s === 'Chronicle') check(await l.locator('pre.chronicle').isVisible(), 'the Chronicle opens for them'); check(!l.problems.length, 'no errors', l.problems); await l.context().close(); }
const phaseBefore = (await p.room()).phase; await srv.kill('SIGKILL'); srv = await server(+process.argv[2], srv.dir); await p.waitForFunction(() => /The tale is told/.test(document.querySelector('#banner').innerText) , null, { timeout: 8000 }); check((await p.room()).phase === phaseBefore, 'a crash and restart: back in the same place');
const nb = await page(b, srv, { room: code, init: () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); } }); await nb.enter('Blocked'); await nb.inRoom(); check(true, 'plays with storage blocked');
for (const [w, h] of [[683, 384], [911, 512], [3440, 1440], [1280, 600]]) { const z = await page(b, srv, { w, h, room: code }); await z.enter('Size' + w); await z.inRoom(); await sleep(300); await z.shot('size-' + w); await z.context().close(); }
console.log(p.problems.filter((x) => !/WebSocket|ERR_/.test(x)), q.problems.filter((x) => !/WebSocket|ERR_/.test(x))); await b.close(); await srv.kill(); process.exit();
