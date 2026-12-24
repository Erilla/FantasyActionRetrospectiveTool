import * as m from '../shared/map.ts';
// flood from spawn with nothing felled, stepping by pixel through the real collision test
const {T,MW,MH}=m; const seen=new Set<number>(); const W=MW*T; const q=[Math.round(m.SPAWN.x)+W*Math.round(m.SPAWN.y)]; seen.add(q[0]);
for(let i=0;i<q.length;i++){const x=q[i]%W,y=Math.floor(q[i]/W);for(const[dx,dy]of[[2,0],[-2,0],[0,2],[0,-2]]){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||m.blocked(nx,ny))continue;const k=nx+W*ny;if(!seen.has(k)){seen.add(k);q.push(k);}}}
const reach=(x:number,y:number,r:number)=>[...seen].some(k=>Math.hypot(k%W-x,Math.floor(k/W)-y)<r);
for(const s of m.SPOTS) if(!reach(s.x,s.y,s.r)) console.log('UNREACHABLE spot',s);
m.CROPS.forEach((c,i)=>{if(!reach(c.x,c.y,12))console.log('unreachable crop',i)});
const tiles=new Set([...seen].map(k=>Math.floor((k%W)/T)+MW*Math.floor(Math.floor(k/W)/T))); let iso=0; for(let i=0;i<MW*MH;i++){const x=i%MW,y=Math.floor(i/MW);if(!m.solidTile(x,y)&&!tiles.has(i)&&!m.inRing(x*T+8,y*T+8)){iso++;}}
console.log('spots',m.SPOTS.length,'open tiles reached',tiles.size,'open but enclosed (fell a tree to reach)',iso);
for(const z of m.ZONES) console.log(z.id, reach((z.x0+z.x1+1)*8,(z.y0+z.y1+1)*8,30));
for(let i=0;i<10;i++){const x=m.SPAWN.x-20+i*4;for(let y=0;y<12;y++)if(m.blocked(x,m.SPAWN.y+y))console.log('spawn blocked',x,y);}
for(const [x,y] of [...m.RING_START,...m.RING_EXIT]) console.log('ring',x,y,m.blocked(x,y),m.inRing(x,y));
// trouble: can click-to-move get to each tile it accepts?
let bad=0;for(const i of tiles){const x=(i%MW)*T+8,y=Math.floor(i/MW)*T+10;if(m.blocked(x,y))bad++;}console.log('tile centres blocked',bad);
let nos=0;for(let i=0;i<MW*MH;i++)if(m.choppable(i)){const x=(i%MW)*T+8,y=Math.floor(i/MW)*T+8;if(!reach(x,y,22))nos++;}console.log('choppables never in reach at first',nos);
