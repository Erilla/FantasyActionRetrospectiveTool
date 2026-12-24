import { server, launch, found, sleep } from './lib.mjs'; import * as map from '../shared/map.ts';
const srv = await server(+process.argv[2]); const b = await launch(); const gm = await found(b, srv, 'Aldric'); const w = map.SPOTS.find((s) => s.id === 'well'); await gm.go(Math.floor(w.x / 16), Math.floor(w.y / 16) + 1); await gm.keyboard.press('e'); await sleep(200);
for (const k of ['d', 's', 'a', 'w']) { await gm.keyboard.down(k); await sleep(500); await gm.keyboard.up(k); console.log(k, await gm.evaluate(() => [rq.pos(), document.querySelector('#panel').hidden, document.activeElement.tagName])); }
await b.close(); process.exit();
