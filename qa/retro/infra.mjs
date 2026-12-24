import { spawn } from 'node:child_process'; import net from 'node:net'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core'; import WebSocket from 'ws';
export const ROOT=process.env.APP??path.resolve(import.meta.dirname,'../..');
export const map=await import(pathToFileURL(ROOT+'/shared/map.ts').href); export const text=await import(pathToFileURL(ROOT+'/shared/text.ts').href);
export const types=await import(pathToFileURL(ROOT+'/shared/types.ts').href);
const {findPath,T,MW,MH,BOSS}=map;
export const sleep=(ms)=>new Promise(r=>setTimeout(r,ms)); export const rand=(a,b)=>a+Math.random()*(b-a); export const pause=(a,b)=>sleep(rand(a,b??a*1.4));
os.setPriority(0,7); const t0=Date.now(); export const clock=()=>((Date.now()-t0)/1000).toFixed(1).padStart(6);
export const report={fails:[],lost:[],notes:[],fallbacks:0,clicks:0,marks:[]};
export const log=(...a)=>console.log(clock(),...a);
export const check=(ok,what,more='')=>{ if(!ok) report.fails.push(what+' '+String(more).slice(0,600)); log(ok?'ok  ':'FAIL',what,ok?'':String(more).slice(0,600)); return ok; };
export const mark=(what)=>{ report.marks.push({at:Date.now(),what}); log('----',what); };

/** One public port in front of the real server, so a single player can lose their connection and the server can restart. */
export async function world(port,hidden){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'retro-15-')); const load=[]; const serverErrors=[]; let down=false,ended=0; const cut=new Set(), socks=new Map();
  const run=()=>new Promise((res,rej)=>{const c=spawn(process.execPath,['--import',pathToFileURL(path.join(import.meta.dirname,'meter.mjs')).href,'--import','tsx','server/index.ts'],{cwd:ROOT,env:{...process.env,PORT:String(hidden),DATA_DIR:dir},stdio:['ignore','pipe','pipe','ipc']});
    c.stdout.on('data',d=>{if(/listening/.test(d))res(c)});c.stderr.on('data',d=>{serverErrors.push(String(d));log('SERVER ERR',String(d).slice(0,400))});c.on('message',m=>load.push({at:Date.now(),...m}));c.on('error',rej);});
  let child=await run();
  const proxy=net.createServer((a)=>{ a.on('error',()=>{}); a.once('data',(first)=>{ const who=/Player\/(\w+)/.exec(first.toString('latin1'))?.[1]??'?';
      if(cut.has(who)||down){a.destroy();return;} const b=net.connect(hidden,'127.0.0.1'); b.on('error',()=>a.destroy()); a.on('close',()=>b.destroy()); b.on('close',()=>a.destroy());
      a.setNoDelay(true); b.setNoDelay(true); b.write(first); a.pipe(b); b.pipe(a); if(!socks.has(who))socks.set(who,new Set()); socks.get(who).add(a); a.on('close',()=>socks.get(who).delete(a)); }); });
  await new Promise(r=>proxy.listen(port,r));
  return {dir,load,serverErrors,url:`http://localhost:${port}/`,ws:`ws://localhost:${port}/ws`,
    cut(who){cut.add(who);const n=socks.get(who)?.size??0;for(const s of socks.get(who)??[])s.destroy();return n;}, mend(who){cut.delete(who);ended=Date.now();},
    /* A page's last refusal can reach its log just after the outage ends. */ outage:()=>down||cut.size>0||Date.now()-ended<1500,
    async restart(ms=2500){down=true;child.kill();await sleep(ms);child=await run();down=false;ended=Date.now();},
    async end(){proxy.close();for(const s of socks.values())for(const a of s)a.destroy();child.kill();await sleep(400);fs.rmSync(dir,{recursive:true,force:true});}};
}

const id=()=>crypto.randomUUID();
/** A hero on a plain WebSocket who walks, types and acts at a person's pace. */
export class Bot{
  constructor(w,name,tag,cls){Object.assign(this,{w,name,tag,cls,token:id(),x:map.SPAWN.x+rand(-30,30),y:map.SPAWN.y+rand(0,20),fx:[],errors:[],bytes:{state:[],pos:[]},states:0,s:null,hold:0,walkId:0,alive:true,leaks:[]});}
  open(room){ this.roomCode=room; return new Promise((res,rej)=>{ const ws=this.ws=new WebSocket(this.w.ws,{headers:{'User-Agent':'Player/'+this.tag}}); const to=setTimeout(()=>rej(new Error(this.tag+' could not join')),8000);
    ws.on('open',()=>{this.send({t:'join',room,name:this.name,cls:this.cls,token:this.token});this.sendPos(false);});
    ws.on('error',()=>{}); ws.on('close',()=>{clearTimeout(to); if(this.ws===ws&&this.alive) setTimeout(()=>this.alive&&this.open(room).catch(()=>{}),1500);});
    ws.on('message',(raw)=>{const str=String(raw),m=JSON.parse(str); if(m.t==='state'){this.s=m.s;this.states++;this.name=m.s.you.name;this.bytes.state.push(str.length);clearTimeout(to);this.onState?.(m.s);res(m.s);
        if(['gather','muster','vote'].includes(m.s.phase)&&(/"coins":\{|"score":\d|author|votes/.test(str)))this.leaks.push(str.slice(0,300));}
      else if(m.t==='pos')this.bytes.pos.push(str.length); else if(m.t==='fx'){this.fx.push({at:Date.now(),...m.fx});this.onFx?.(m.fx,this);} else if(m.t==='error')this.errors.push(m.msg); else if(m.t==='place'){this.x=m.x;this.y=m.y;}
      else if(m.t==='refused'){clearTimeout(to);this.refused=m;rej(new Error(this.tag+' refused: '+m.msg));}}); }); }
  send(m){ if(this.ws?.readyState===1) this.ws.send(JSON.stringify(m)); }
  sendPos(moving){this.send({t:'move',x:Math.round(this.x),y:Math.round(this.y),dir:this.dir??0,moving});}
  quit(){this.alive=false;this.ws.close();}
  async walk(tx,ty){ const my=++this.walkId; this.hold++; try{ const pts=findPath(this.x,this.y,tx*T+8,ty*T+8);
    let last=Date.now(); while(pts.length&&my===this.walkId){ await sleep(100); let d=118*(Date.now()-last)/1000; last=Date.now(); while(d>0&&pts.length){const [px,py]=pts[0],q=Math.hypot(px-this.x,py-this.y); if(q<=d){this.x=px;this.y=py;d-=q;pts.shift();}else{this.dir=Math.abs(px-this.x)>Math.abs(py-this.y)?(px>this.x?3:2):(py>this.y?0:1);this.x+=(px-this.x)/q*d;this.y+=(py-this.y)/q*d;d=0;}} this.sendPos(pts.length>0);} }finally{this.hold--;} }
  /** Potters about near where they are while nothing else is going on. */
  async ambient(){ while(this.alive){ await pause(3500,9000); if(this.hold||!this.alive||this.still)continue; const cx=Math.floor(this.x/T),cy=Math.floor(this.y/T); const x=cx+Math.round(rand(-2,2)),y=cy+Math.round(rand(-1,1)); if(x>2&&y>2&&x<MW-3&&y<MH-3&&!map.solidTile(x,y)&&!(x>=33&&y>=30&&y<=36)) await this.walk(x,y); if(Math.random()<.12) this.send({t:'emote',e:1+Math.floor(Math.random()*4)}); } }
  async type(s){ await sleep(400+Math.min(9000,s.length*rand(45,85))); }
}

const FLAGS=['--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',...(process.env.CHROME_FLAGS?.split(' ')??[]),'--mute-audio','--no-first-run','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--force-device-scale-factor=1'];
/** A hero played through the real page: every step is a real mouse move, press or key. */
export class Page{
  constructor(w,tag,size){Object.assign(this,{w,tag,size,problems:[],promptText:'',mouse:{x:size[0]/2,y:size[1]/2},shots:0,busy:Promise.resolve()});}
  async launch(url,downloads){ this.browser=await puppeteer.launch({executablePath:(process.env.CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'),headless:true,ignoreDefaultArgs:['--hide-scrollbars'],args:[...FLAGS,`--window-size=${this.size[0]},${this.size[1]}`],defaultViewport:{width:this.size[0],height:this.size[1]}});
    const p=this.p=(await this.browser.pages())[0]; await p.setUserAgent(await this.browser.userAgent()+' Player/'+this.tag); this.cdp=await p.createCDPSession();
    await this.browser.defaultBrowserContext().overridePermissions(new URL(url).origin,['clipboard-read','clipboard-write','clipboard-sanitized-write']).catch(()=>{});
    if(downloads) await (await this.browser.target().createCDPSession()).send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
    p.on('pageerror',e=>this.problems.push('pageerror '+e.message)); p.on('console',m=>{const t=m.text(); if(m.type()==='error'&&!(this.w.outage()&&/WebSocket|ERR_/.test(t))) {this.problems.push('console '+t);log('CONSOLE',this.tag,t.slice(0,120));}});
    p.on('dialog',async d=>{ if(d.type()==='prompt'){await sleep(1200);await d.accept(this.promptText);} else {this.problems.push('dialog '+d.message()); await d.dismiss();} });
    // This PC is in use: draw at an ordinary screen's rate and not as fast as the graphics card can.
    await p.evaluateOnNewDocument((hz)=>{const raf=window.requestAnimationFrame.bind(window);let due=0,wait=[];const run=(n)=>{if(n<due-2){raf(run);return;}due=Math.max(n,due+1000/hz);const w=wait;wait=[];for(const f of w)f(n);};window.requestAnimationFrame=(f)=>{if(wait.push(f)===1)raf(run);return 0;};},this.hz??20);
    if(this.cursor) await p.evaluateOnNewDocument(()=>{ addEventListener('DOMContentLoaded',()=>{const c=document.createElement('div');c.id='demo-cursor';c.style.cssText='position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px)';c.innerHTML='<svg width="22" height="28" viewBox="0 0 11 14"><path d="M1 1v10l2.6-2.3 1.7 4 1.8-.8-1.7-3.9H9z" fill="#fff" stroke="#000" stroke-width="1"/></svg>';document.documentElement.append(c);
        const at=e=>{c.style.transform=`translate(${e.clientX-2}px,${e.clientY-2}px)`}; for(const n of ['mousemove','dragover'])addEventListener(n,at,true); addEventListener('mousedown',e=>{const r=document.createElement('div');r.style.cssText=`position:fixed;left:${e.clientX-14}px;top:${e.clientY-14}px;width:28px;height:28px;border:3px solid #ffd54a;border-radius:50%;pointer-events:none;z-index:2147483646;box-sizing:border-box`;document.documentElement.append(r);setTimeout(()=>r.remove(),260);},true);});});
    await p.goto(url); await p.evaluate(()=>{localStorage.setItem('rq.sfx','0');localStorage.setItem('rq.music','0');}); await p.reload(); await this.muted(); }
  async muted(){ const v=await this.p.evaluate(()=>[localStorage.getItem('rq.sfx'),localStorage.getItem('rq.music')].join()); if(v!=='0,0') throw new Error(this.tag+' is not muted'); }
  room(){return this.p.evaluate(()=>window.rq?.room()??null);}
  async glide(x,y){ const n=Math.max(4,Math.min(22,Math.round(Math.hypot(x-this.mouse.x,y-this.mouse.y)/45))),a={...this.mouse}; for(let i=1;i<=n;i++){const k=i/n,e=k*k*(3-2*k);await this.p.mouse.move(a.x+(x-a.x)*e,a.y+(y-a.y)*e);await sleep(12);} this.mouse={x,y}; }
  /** A press that lasts as long as a person's does. */
  async press(){ await this.p.mouse.down(); await sleep(rand(75,110)); await this.p.mouse.up(); report.clicks++; }
  find(sel,txt){ return this.p.evaluate((sel,txt)=>{ const all=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length&&(!txt||e.textContent.includes(txt)||e.title?.includes(txt)||e.getAttribute('aria-label')?.includes(txt)));
      const e=all.sort((a,b)=>a.textContent.length-b.textContent.length)[0]; if(!e)return null; let r=e.getBoundingClientRect(); const s=e.closest('.scroll,.party'); if(s){const q=s.getBoundingClientRect(); if(r.bottom>q.bottom-4||r.top<q.top+4){e.scrollIntoView({block:'center'});r=e.getBoundingClientRect();}}
      const x=r.x+Math.min(r.width/2,200),y=r.y+r.height/2,t=document.elementFromPoint(x,y); return {x,y,hit:!!t&&(e===t||e.contains(t)||t.contains(e)&&t.tagName!=='BODY'&&t.id!=='game'),over:t&&(t.id||t.className||t.tagName),disabled:!!e.disabled}; },sel,txt??''); }
  /** Finds a control as a person would, presses it, and presses again if nothing came of it (each miss is noted). */
  async click(sel,txt,{expect,arg,tries=8,wait=6000,settle=1500}={}){ const what=`${sel} ${txt??''}`; let el; for(let i=0;;i++){ const end=Date.now()+wait; while(!(el=await this.find(sel,txt))||el.disabled){ if(Date.now()>end)throw new Error(`${this.tag}: no ${el?'enabled ':''}"${what}"`); await sleep(120);} 
      await this.glide(el.x,el.y); const again=await this.find(sel,txt); if(again&&Math.hypot(again.x-el.x,again.y-el.y)>4){el=again;await this.glide(el.x,el.y);} if(!el.hit)report.notes.push(`${this.tag}: "${what}" is covered by ${el.over}`);
      await this.press(); if(!expect){await sleep(120);return;} const ok=await this.p.waitForFunction(expect,{timeout:settle,polling:50},...(arg??[])).then(()=>true,()=>false); if(ok)return; report.lost.push(`${this.tag}: "${what}"`); log('LOST CLICK',this.tag,what); if(i>=tries)throw new Error(`${this.tag}: "${what}" never worked`); await pause(250,500);} }
  async write(sel,s,{clear=false}={}){ await this.click(sel); if(clear){await this.p.keyboard.down('Control');await this.p.keyboard.press('a');await this.p.keyboard.up('Control');} for(const ch of text.characters(s)){ if(ch.length===1)await this.p.keyboard.type(ch); else await this.p.keyboard.sendCharacter(ch); await sleep(rand(22,60)); } }
  async key(k,ms=70){await this.p.keyboard.down(k);await sleep(ms);await this.p.keyboard.up(k);}
  async join(name,cls,{room}={}){ await this.write('#name',name,{clear:true}); if(cls)await this.click('#classes button',cls); if(room!=null)await this.write('#room',room,{clear:true}); await pause(300,600); await this.click('#join button.primary'); }
  inRoom(ms=8000){return this.p.waitForFunction(()=>window.rq?.room(),{timeout:ms,polling:100});}
  look(){ return this.p.evaluate(()=>({...rq.pos(),arr:rq.arrived(),w:innerWidth,h:innerHeight,phase:rq.room()?.phase,topic:rq.room()?.topicId})); }
  /** Walks by clicking the ground, as far along the way as can be seen each time. */
  async go(tx,ty){ if(await this.p.evaluate(()=>!document.getElementById('panel').hidden)){ if(Math.random()<.5)await this.key('Escape'); else await this.click('#panel button.x'); await sleep(200);} const gx=tx*T+8,gy=ty*T+8; for(let n=0;n<14;n++){ const v=await this.look(); if(Math.floor(v.x/T)===tx&&Math.floor(v.y/T)===ty)return; const sc=Math.max(2,Math.min(4,Math.floor(Math.min(v.w/400,v.h/250)))),vw=v.w/sc,vh=v.h/sc,W=MW*T,H=MH*T; 
      const cx=vw>=W?(W-vw)/2:Math.max(0,Math.min(W-vw,v.x-vw/2)),cy=vh>=H?(H-vh)/2:Math.max(0,Math.min(H-vh,v.y-8-vh/2)); const lifted=v.topic&&Math.hypot(v.x-BOSS.x,v.y-BOSS.y)<130; const pts=findPath(v.x,v.y,gx,gy); if(!pts.length)break;
      const cand=[]; for(let i=pts.length-1;i>=0&&cand.length<60;i--){const [px,py]=pts[i];const sx=(px-cx)*sc,sy=(py-cy)*sc; if(sx>8&&sy>8&&sx<v.w-8&&sy<v.h-8&&!(v.topic&&Math.hypot(px-BOSS.x,py-BOSS.y+20)<36))cand.push([sx,sy,px,py]);}
      const i=lifted?-1:await this.p.evaluate((c)=>c.findIndex(([x,y])=>document.elementFromPoint(x,y)?.id==='game'),cand.map(c=>c.slice(0,2)));
      if(i<0){ report.fallbacks++; await this.p.evaluate((x,y)=>rq.walkTo(x,y),tx,ty); await this.arrive(gx,gy,15000); continue; }
      const [sx,sy,px,py]=cand[i]; await this.glide(sx,sy); const v2=await this.look(); if(!v2.arr&&n===0){await sleep(200);} await this.press(); await this.arrive(px,py,12000); }
  }
  async arrive(px,py,ms){ const end=Date.now()+ms; await sleep(150); while(Date.now()<end){const v=await this.look(); if(v.arr)return; await sleep(80);} }
  async add(kind,s){ if(await this.p.evaluate(()=>document.getElementById('panel').hidden)){await this.key('e');await sleep(250);} await this.click('#panel form textarea'); await this.write('#panel form textarea',s); await pause(250,500); await this.key('Enter'); }
  async drag(fromText,toText){ const at=(t)=>this.p.evaluate((t)=>{const e=[...document.querySelectorAll('#panel [draggable=true]')].filter(e=>e.textContent.includes(t)).sort((a,b)=>a.textContent.length-b.textContent.length)[0]; if(!e)return null; const s=e.closest('.scroll').getBoundingClientRect(),r=e.getBoundingClientRect(); return {x:r.x+60,y:r.y+Math.min(14,r.height/2),in:r.top>=s.top&&r.top+14<=s.bottom};},t);
    let a=await at(fromText),b=await at(toText); if(!a||!b)throw new Error(`${this.tag}: nothing to drag: ${fromText} → ${toText}`);
    if(!a.in||!b.in){ await this.p.evaluate((f,t)=>{const g=(t)=>[...document.querySelectorAll('#panel [draggable=true]')].filter(e=>e.textContent.includes(t)).sort((a,b)=>a.textContent.length-b.textContent.length)[0]; const s=g(f).closest('.scroll'); const m=(g(f).offsetTop+g(t).offsetTop)/2; s.scrollTop=m-s.clientHeight/2;},fromText,toText); a=await at(fromText);b=await at(toText); if(!a.in||!b.in)return this.pick(fromText,toText); }
    await this.glide(a.x,a.y); await this.p.mouse.down(); await sleep(120); await this.glide(a.x+6,a.y+6); b=await at(toText)??b; await this.glide(b.x,b.y); await sleep(120); await this.glide(b.x+3,b.y+2); await this.p.mouse.up(); report.clicks++; }
  /** The other way to group: click one card, then the other. */
  async pick(a,b){ await this.click('#panel [draggable=true]',a); await pause(300,500); await this.click('#panel [draggable=true]',b); }
  async shot(dir,name){ await this.p.screenshot({path:path.join(dir,`${name}-${this.tag}-${this.size[1]}.png`)}); }
  fps(ms=3000){ return this.p.evaluate((ms)=>new Promise(r=>{const t=[];const s=performance.now();const f=(n)=>{t.push(n);if(n-s<ms)requestAnimationFrame(f);else{const d=t.slice(1).map((v,i)=>v-t[i]).sort((a,b)=>a-b);r({fps:Math.round(1000*d.length/(t.at(-1)-t[0])),p95:+d[Math.floor(d.length*.95)].toFixed(1),max:+d.at(-1).toFixed(1)});}};requestAnimationFrame(f);}),ms); }
  /** Boxes and buttons that stick out, overlap, or are cut off. */
  layout(){ return this.p.evaluate(()=>{ const out=[],vis=(e)=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'; const boxes=[...document.querySelectorAll('#hud .box')].filter(vis).map(e=>({n:e.id,r:e.getBoundingClientRect()})); 
      for(const {n,r} of boxes) if(r.left<0||r.top<0||r.right>innerWidth+.5||r.bottom>innerHeight+.5) out.push(`${n} leaves the window`);
      for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i].r,b=boxes[j].r;const w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top); if(w>2&&h>2)out.push(`${boxes[i].n} overlaps ${boxes[j].n} by ${Math.round(w)}x${Math.round(h)}`);}
      for(const t of document.querySelectorAll('.toast')){const r=t.getBoundingClientRect(); for(const b of boxes){const w=Math.min(r.right,b.r.right)-Math.max(r.left,b.r.left),h=Math.min(r.bottom,b.r.bottom)-Math.max(r.top,b.r.top);if(w>2&&h>2)out.push(`toast "${t.textContent.slice(0,30)}" over ${b.n}`);}}
      for(const b of document.querySelectorAll('#hud button')) if(vis(b)){const s=b.closest('.scroll,.party'),r=b.getBoundingClientRect(); if(b.scrollWidth>b.clientWidth+1)out.push(`button "${b.textContent}" cuts its text`); if(!s){const t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); if(t!==b&&!b.contains(t))out.push(`button "${b.textContent}" under ${t?.id||t?.className||t?.tagName}`);}}
      return [...new Set(out)]; }); }
}
/** Says what each page is waiting on when nothing has moved for a while. */
export function watchdog(pages){ for(const p of pages)for(const n of ['go','arrive','click','add','glide','press','write','find','drag','pick','shot','fps','layout','look','key'])((f)=>p[n]=async(...a)=>{const s={at:Date.now(),what:n+' '+JSON.stringify(a).slice(0,90)};(p.steps??=[]).push(s);try{return await f.apply(p,a);}finally{p.steps.splice(p.steps.indexOf(s),1);}})(p[n]);
  setInterval(()=>{for(const p of pages)for(const s of p.steps??[])if(Date.now()-s.at>14000)log('SLOW',p.tag,s.what,((Date.now()-s.at)/1000).toFixed(0)+'s');},5000).unref(); }
