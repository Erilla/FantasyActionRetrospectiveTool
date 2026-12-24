// Every lamp lit from beside it; a hidden tab; a high-density screen.
import { server, launch, found, join, Bot, sleep, check, T } from './lib.mjs';
const s=await server(+process.argv[2]); const map=await import('../shared/map.ts'); const b=await launch();
const PORT=1;const a=await found(b,s,'Ada'); const z=await join(b,s,'Bea',a.code,{ctx:{deviceScaleFactor:2}});
const L=map.LAMPS; const n=(await a.room()).lamps.length; console.log('lamps',n);
const bot=await new Bot(s,'Cy',a.code).open();
for(let i=0;i<n;i++){ const q=L[i]; const x=q.x??q[0],y=q.y??q[1]; bot.send({t:'move',x:x*(x<100?16:1)+8,y:y*(y<100?16:1)+22,dir:0,moving:false}); await sleep(120); bot.send({t:'lamp',i}); await sleep(250); }
await sleep(300); check((await a.room()).lamps.every(Boolean),'every lamp is lit',JSON.stringify((await a.room()).lamps)); check(bot.fx.some(f=>f.k==='aglow'),'the surprise is sent to all'); await z.shot('lamps-aglow-2x');
for(const [k,x,y] of [['treasure',8,10],['monster',38,12]]){bot.move(x,y);await sleep(100);bot.send({t:'addCard',kind:k,text:'Card '+k});}
// hidden tab: another page in front, animation stopped
await a.evaluate(()=>{window.__raf=window.requestAnimationFrame;window.requestAnimationFrame=()=>0;Object.defineProperty(document,'hidden',{value:true,configurable:true});Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
await z.go(20,24); bot.send({t:'emote',e:1}); await sleep(25000);
check((await z.room()).players.length===3,'a hero in a hidden tab is still in the realm after 25 seconds'); await z.evaluate(()=>0);
await a.evaluate(()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});document.dispatchEvent(new Event('visibilitychange'));}); check((await a.room()).cards.length===2,'and kept up with the cards');
await a.gm('Muster'); check((await z.room()).phase==='muster','and its buttons work at once'); await z.shot('hidpi-muster'); check(!a.problems.length&&!z.problems.length,'no errors',a.problems+z.problems); console.log(T.filter(t=>!t[0]).length,'failed'); process.exit(0);
