import net from 'node:net'; import { server, launch, found, join, page, Bot, check, sleep } from './lib.mjs';
const port = +process.argv[2]; const srv = await server(port + 50); let mode = 'ok'; const socks = new Set();
const mk = () => net.createServer((a) => { if (mode === 'refuse') return a.destroy(); const b = net.connect(srv.port, '127.0.0.1'); for (const s of [a, b]) { socks.add(s); s.on('error', () => {}); s.on('close', () => { socks.delete(s); a.destroy(); b.destroy(); }); } a.on('data', (d) => mode !== 'silent' && b.write(d)); b.on('data', (d) => mode !== 'silent' && a.write(d)); });
let px = mk(); await new Promise((r) => px.listen(port, r)); const via = { ...srv, port, url: `http://localhost:${port}/` };
const b = await launch(); const gm = await found(b, via, 'Aldric'); const ann = await new Bot(srv, 'Ann', gm.code).open();
const banner = () => gm.evaluate(() => (document.querySelector('#banner').hidden ? '' : document.querySelector('#banner').innerText));
// 1. silence
mode = 'silent'; let at = Date.now(); let seen = 0; while (Date.now() - at < 14000 && !seen) { if (/Connection lost/i.test(await banner())) seen = Date.now() - at; await sleep(100); }
check(seen > 0, `a silent network is noticed (${seen} ms)`); await gm.shot('net-lost');
mode = 'ok'; at = Date.now(); let back = 0; while (Date.now() - at < 14000 && !back) { if (/^Gather/i.test(await banner())) back = Date.now() - at; await sleep(100); } check(back > 0, `and it comes back (${back} ms)`, await banner());
ann.send({ t: 'addCard', kind: 'quest', text: 'after' }); await sleep(300); check((await gm.room()).cards.length === 1, 'live again');
// 2. cut
mode = 'refuse'; for (const s of socks) s.destroy(); await sleep(400); check(/Connection lost/i.test(await banner()), 'a cut connection says so'); await sleep(4000); check(/Connection lost/i.test(await banner()), 'and goes on saying so');
// first-time joiner while the server is away: page loaded before
mode = 'ok'; await sleep(2500); const newb = await page(b, via, { room: gm.code }); mode = 'refuse'; await newb.enter('Newbie'); await sleep(700); await newb.shot('net-join');
check(await newb.locator('#refused').isVisible() && /not answering/.test(await newb.innerText('#refused')), 'a first-time joiner is told the server is not answering');
mode = 'ok'; await newb.inRoom(); check(true, 'and gets in by itself');
// 3. second window with same storage
const second = await gm.context().newPage(); await second.goto(via.url + '?room=' + gm.code); await second.click('#join button.primary'); await second.waitForFunction(() => window.rq?.room()); await sleep(500);
check(/another window/i.test(await banner()), 'the old window says why it stopped', await banner()); await gm.shot('net-elsewhere');
await gm.keyboard.press('1'); await sleep(200); console.log(await gm.toasts());
await sleep(3500); check((await second.evaluate(() => rq.room())).players.length === 3, 'no tug of war between windows');
await gm.reload(); await gm.click('#join button.primary'); await gm.inRoom(); check(/Gather/i.test(await banner()), 'refreshing takes it back');
console.log(gm.problems.filter((x) => !/WebSocket|ERR_/.test(x)), newb.problems.filter((x) => !/WebSocket|ERR_/.test(x))); await b.close(); await srv.kill(); process.exit();
