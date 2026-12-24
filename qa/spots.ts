import * as m from '../shared/map.ts';
const {T,MW,MH}=m; const seen=new Set<number>(); const W=MW*T; const q=[Math.round(m.SPAWN.x)+W*Math.round(m.SPAWN.y)]; seen.add(q[0]);
for(let i=0;i<q.length;i++){const x=q[i]%W,y=Math.floor(q[i]/W);for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,ny=y+dy;if(m.blocked(nx,ny))continue;const k=nx+W*ny;if(!seen.has(k)){seen.add(k);q.push(k);}}}
const n:Record<string,number>={};const at:Record<string,string>={}; for(const k of seen){const x=k%W,y=Math.floor(k/W);let b:any=null,bd=1e9;for(const s of m.SPOTS){const d=Math.hypot(x-s.x,y-s.y);if(d<s.r&&d<bd){b=s;bd=d;}}if(b){const id=b.id+(b.i??'');n[id]=(n[id]??0)+1;at[id]??=`${x},${y}`;}}
for(const s of m.SPOTS)console.log(s.id+(s.i??''),'pixels where E uses it:',n[s.id+(s.i??'')]??0,'at',s.x,s.y,'e.g.',at[s.id+(s.i??'')]);
