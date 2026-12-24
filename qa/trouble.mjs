// The lost-connection notice is in front of the topic card, and of an open board.
import { server, launch, found, Bot, sleep, check, T } from './lib.mjs';
const s=await server(+process.argv[2]); const b=await launch();
for(const [w,h] of [[1366,768],[1920,1080]]){ const a=await found(b,s,'Ada'+w,{w,h}); const bot=await new Bot(s,'Bo',a.code).open(); bot.move(38,12); await sleep(150); bot.send({t:'addCard',kind:'monster',text:'M'}); await sleep(200); for(const n of ['Muster','Tribute','Adventure'])await a.gm(n); await a.go(24,18); await sleep(300);
  const seen=()=>a.evaluate(()=>{const r=document.getElementById('banner').getBoundingClientRect();return [.1,.5,.9].every(k=>document.elementFromPoint(r.x+r.width*k,r.y+r.height/2)?.closest('#banner'));});
  check(await a.evaluate(()=>document.getElementById('banner').hidden),w+': no banner over a topic while connected');
  globalThis.p=(globalThis.p??[]).concat([[a,seen,w]]); }
await s.kill(); await sleep(1500); for(const [a,seen,w] of p){ check(await seen(),w+': the notice is in plain sight'); await a.shot('trouble-'+w); } console.log(T.filter(t=>!t[0]).length,'failed'); process.exit(0);
