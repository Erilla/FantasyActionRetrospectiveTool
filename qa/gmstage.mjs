// The GM leaves, is replaced, returns and gets the staff back in every stage; then damaged saves are loaded.
import { server, Bot, sleep, check, T } from './lib.mjs'; import fs from 'node:fs'; import path from 'node:path';
const port=+process.argv[2]; let s=await server(port);
const g=await new Bot(s,'Gia','GMSTG',{create:true}).open(); const code=g.s.code; const m=await new Bot(s,'Max',code).open(), z=await new Bot(s,'Zed',code).open();
const W=300; await sleep(W);
for(const [kind,x,y] of [['treasure',8,10],['monster',38,12],['quest',23,29]]){m.move(x,y);await sleep(80);m.send({t:'addCard',kind,text:'A '+kind});} await sleep(W);
check(m.s.cards.length===3,'three cards',m.s.cards.length+' '+m.errors);
let gm=g, other=m;
for(const ph of ['gather','muster','vote','adventure','chronicle']){
  if(ph!=='gather'){gm.send({t:'phase',phase:ph});await sleep(W);} check(z.s.phase===ph,ph+' reached',z.s.phase);
  other.send({t:'claimGm'});await sleep(W); check(z.s.gm===gm.name,ph+': the staff can\'t be taken while the GM is here');
  z.errors=[]; gm.close();await sleep(W); check(z.s.gm===gm.name&&!z.s.gmOnline,ph+': GM shown away'); 
  other.send({t:'phase',phase:'gather'});await sleep(W); check(z.s.phase===ph,ph+': an ordinary hero can\'t move the party');
  other.send({t:'claimGm'});z.send({t:'claimGm'});await sleep(W); check(z.s.gm===other.name&&z.errors.length===1,ph+': two take the staff at once, one gets it, all told',z.s.gm+z.errors);
  check(!z.s.away.length&&other.s.away.includes(gm.name),ph+': only the new GM sees who is away');
  const back=new Bot(s,gm.name,code,{token:gm.token}); await back.open();await sleep(W); check(back.s.gm===other.name&&back.s.players.length===3,ph+': the old GM is back as an ordinary hero');
  other.send({t:'giveGm',to:back.s.you.id});await sleep(W); check(back.s.gm===back.name,ph+': and is handed the staff back'); if(ph==='adventure')check(!!back.s.topicId&&back.s.topicOrder.length===3,'adventure topics intact');
  gm=back; }
await sleep(700); gm.close();m.close();z.close(); await sleep(500); await s.kill('SIGTERM');
const f=path.join(s.dir,fs.readdirSync(s.dir).find(x=>x.includes(code))); const good=JSON.parse(fs.readFileSync(f)); console.log('save keys',Object.keys(good).join());
// Each field missing, null, or of the wrong kind: either the hero gets in and nothing dies, or the join is refused and the file stays as it is.
const cases=[]; for(const k of Object.keys(good))for(const v of [undefined,null,'x',7,{}])cases.push([k,v]);
for(const v of ['','null','[]','{','7'])cases.push(['(whole file)',v]);
const codeOf=(i)=>'Q'+['A','B','C','D','E','F','G','H','J','K'][Math.floor(i/100)]+['A','B','C','D','E','F','G','H','J','K'][Math.floor(i/10)%10]+['A','B','C','D','E','F','G','H','J','K'][i%10]+'X';
const ext=path.basename(f).replace(code,'§'); const texts=cases.map(([k,v],i)=>{const c=codeOf(i);const t=k==='(whole file)'?v:JSON.stringify({...good,code:k==='code'?v:c,[k]:v,...(k==='heroes'?{}:{heroes:good.heroes.map(h=>({...h,open:true}))})}); fs.writeFileSync(path.join(s.dir,ext.replace('§',c)),t);return t;});
s=await server(port,s.dir); const res={}; let dead=null; s.exit=null;
for(let i=0;i<cases.length;i++){ const [k,v]=cases[i],c=codeOf(i); const b=new Bot(s,'Gia',c,{token:gm.token}); const r=await Promise.race([b.open(),sleep(1500)]); let out=!r?'NO ANSWER':b.refused?'refused ('+b.refused.why+')':'joined';
  if(out==='joined'){ const n0=b.raw.length; for(const phase of ['gather','muster','vote','adventure','chronicle']){b.send({t:'phase',phase});} b.send({t:'addAction',text:'q',owner:''}); await sleep(60); if(b.s.phase!=='chronicle')out+=' but as '+b.s.gm+' stays in '+b.s.phase; b.close(); }
  const kept=fs.readFileSync(path.join(s.dir,ext.replace('§',c)),'utf8')===texts[i]; if(/refused/.test(out)&&!kept)out+=' AND FILE CHANGED'; (res[k]??=[]).push(`${JSON.stringify(v)}: ${out}`);
  try{process.kill(s.pid,0);}catch{dead=k+JSON.stringify(v);break;} }
for(const k in res)console.log(k.padEnd(14),res[k].join(' | ')); check(!dead,'the server lives through every damaged save',dead); check(!Object.values(res).flat().some(r=>/NO ANSWER|CHANGED/.test(r)),'each is answered and no refused file is touched');
await s.kill(); console.log(T.filter(t=>!t[0]).length,'failed of',T.length); process.exit(0);
