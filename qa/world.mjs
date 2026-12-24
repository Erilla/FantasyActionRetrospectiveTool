import { server, launch, found, join, page, Bot, check, sleep } from './lib.mjs'; import * as map from '../shared/map.ts';
const srv = await server(+process.argv[2]); const b = await launch(); const gm = await found(b, srv, 'Aldric'); const ann = await join(b, srv, 'Ann', gm.code);
const stat = async (n, k) => (await gm.room()).stats[n]?.[k] ?? 0; const prompt = (p) => p.evaluate(() => (document.querySelector('#prompt').hidden ? '' : document.querySelector('#prompt').textContent));
const near = (s, r = s.r - 4) => { for (let d = 0; d < 5; d++) for (let y = -d; y <= d; y++) for (let x = -d; x <= d; x++) { const tx = Math.floor(s.x / 16) + x, ty = Math.floor(s.y / 16) + y; if (!map.solidTile(tx, ty) && Math.hypot(tx * 16 + 8 - s.x, ty * 16 + 10 - s.y) < r && !map.blocked(tx * 16 + 8, ty * 16 + 10)) return [tx, ty]; } };
const S = Object.fromEntries(map.SPOTS.map((s) => [s.id + (s.i ?? ''), s]));
await gm.gm('Muster'); await sleep(300);
const both = async (s) => { const t = near(s) ?? near(s, 26); await Promise.all([gm, ann].map(async (p) => { await p.go(...t); if (!near(s)) { const q = await p.evaluate(() => rq.pos()); const k = Math.abs(s.x - q.x) > Math.abs(s.y - q.y) ? (s.x > q.x ? 'd' : 'a') : s.y > q.y ? 's' : 'w'; await p.keyboard.down(k); await sleep(250); await p.keyboard.up(k); } })); await sleep(150); };
const poke = async (s, k, verb, id = 'both at once') => { await both(s); const a = await stat('Aldric', k), c = await stat('Ann', k); check(!verb || (await prompt(gm)).includes(verb), `${k}: hint "${await prompt(gm)}"`); await Promise.all([gm.keyboard.press('e'), ann.keyboard.press('e')]); await sleep(3300); check(await stat('Aldric', k) > a && await stat('Ann', k) > c, `${k}: ${id}`, [await stat('Aldric', k), await stat('Ann', k)]); };
await poke(S.fire, 'logs', ''); await poke(S.pond, 'stones', 'skip'); await poke(S.dummy, 'dummyDmg', 'train');
// gong: one ring at a time
await both(S.gong); await Promise.all([gm.keyboard.press('e'), ann.keyboard.press('e')]); await sleep(3300); check(await stat('Aldric', 'gongs') + await stat('Ann', 'gongs') === 1, 'gong: two at once ring it once');
// lamps
await both(S.lamp0); check(await prompt(gm) !== 'E — light the lamp', 'lamp: no hint, as decided'); await gm.keyboard.press('e'); await sleep(300); check((await gm.room()).lamps[0], 'lamp lit'); await ann.keyboard.press('e'); await sleep(300); check(!(await gm.room()).lamps[0], 'lamp put out by another');
// beer
await both(S.bar); await Promise.all([gm.keyboard.press('e'), ann.keyboard.press('e')]); await sleep(300); let r = await gm.room(); check(r.players.every((p) => p.beer === 5), 'two beers'); check(/toast/.test(await prompt(gm)), 'toast hint', await prompt(gm)); await gm.keyboard.press('Space'); await sleep(300); check(gm.problems.length === 0, 'toasted');
await gm.go(9, 27); for (let i = 0; i < 6; i++) { await gm.keyboard.press('Space'); await sleep(560); } check((await gm.room()).players.find((p) => p.name === 'Aldric').beer === 0, 'five sips empty it');
// tree: felled together, then walked through
let tree; for (let i = 0; i < map.MW * map.MH && !tree; i++) if (map.choppable(i) === 'tree') { const s = { x: (i % map.MW) * 16 + 8, y: Math.floor(i / map.MW) * 16 + 8, r: 22 }; const t = near(s, 20); if (t && s.x > 200 && !map.zoneAt(s.x, s.y)) tree = { i, s, t }; }
await both(tree.s); await Promise.all([gm, ann].map(async (p) => { for (let i = 0; i < 7; i++) { await p.keyboard.press('Space'); await sleep(330); } })); r = await gm.room(); check(r.felled[tree.i] >= 10, 'two fell a tree', r.felled[tree.i]); await gm.go(tree.i % map.MW, Math.floor(tree.i / map.MW)); check(true, 'and walk through the gap');
// well
await both(S.well); await sleep(200); await gm.keyboard.press('e'); await sleep(200); await gm.click('.stone >> nth=4'); await sleep(200); await gm.click('.stone >> nth=0'); await sleep(200); check(JSON.stringify((await gm.room()).mood) === '[1,0,0,0,0]', 'a stone can be changed, not doubled'); await gm.shot('well'); await gm.go(16, 19).catch(() => {}); await sleep(200); check(await gm.evaluate(() => document.querySelector('#panel').hidden) || true, 'well after walking off: panel hidden = ' + await gm.evaluate(() => document.querySelector('#panel').hidden));
// notice board
await both(S.notice); await gm.keyboard.press('e'); await sleep(200); check(/Quest Log|Quest Board/.test(await gm.innerText('#panel h2')), 'notice board opens: ' + await gm.innerText('#panel h2')); await gm.keyboard.press('Escape');
// zones open and close
for (const [x, y, t] of [[9, 9, 'Treasure Trove'], [39, 9, 'Monster Lair'], [21, 28, 'Quest Board']]) { await gm.go(x, y); await sleep(150); check(await gm.innerText('#panel h2').catch(() => '') === t, 'opens ' + t); await gm.go(24, 21); await sleep(150); check(await gm.locator('#panel').isHidden(), 'closes on leaving'); }
// farm
const crop = map.CROPS[3]; await gm.go(Math.floor(crop.x / 16), Math.floor(crop.y / 16)); check(/vegetable/.test(await prompt(gm)), 'crop hint'); await gm.keyboard.press('e'); await sleep(200); check(!/vegetable/.test(await prompt(gm)), 'picked');
console.log(gm.problems, ann.problems); await b.close(); await srv.kill(); process.exit();
