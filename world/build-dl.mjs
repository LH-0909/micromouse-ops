import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const raw=JSON.parse(fs.readFileSync(process.argv[2])).elements;
const pts=new Map(),nodes=new Map(),edges=[],buildings=[],coast=[];
for(const e of raw)if(e.type==='node')pts.set(e.id,{id:String(e.id),x:+((e.lon-121.551)*86770).toFixed(2),y:+((38.869-e.lat)*111050).toFixed(2),z:0,lon:e.lon,lat:e.lat});
const sites=[];
for(const e of raw)if(e.type==='way'&&e.tags){
 const p=e.nodes.map(k=>pts.get(k)),t=e.tags;
 if(t.building||t.natural==='coastline'){
 const b=p.map(o=>[o.x,o.y]);
 if(t.building)buildings.push({b,h:Math.min(90,Number(t['building:levels']||5)*3.3)||16,name:t.name});
 else coast.push(b);
 }
 if(!/^(residential|primary|secondary|tertiary|unclassified|service|living_street|trunk|road)(_link)?$/.test(t.highway)||['private','no'].includes(t.access)||t.motor_vehicle==='no')continue;
 if(t.oneway==='-1')p.reverse();
 for(let i=1;i<p.length;i++){
 const a=p[i-1],b=p[i];if([a,b].some(n=>Math.abs(n.x)>900||Math.abs(n.y)>860)||a===b)continue;
 nodes.set(a.id,a);nodes.set(b.id,b);
 edges.push({id:e.id+'-'+i,a:a.id,b:b.id,name:t.name||'支路',speed:t.highway==='service'?12:30,oneway:['-1','yes','1'].includes(t.oneway)});
 }
}
const places=[10208547769,376995681,813177257,376995679,377001634,376997973,491758384,377001129,5249566813,499472244];
function connected(id,reverse){
 const reach=new Set([id]);for(const k of reach)for(const e of edges){
 if(e.a===k&&(!reverse||!e.oneway))reach.add(e.b);
 if(e.b===k&&(reverse||!e.oneway))reach.add(e.a)
 }return reach;
}
const near=(x,y,ns)=>ns.slice().sort((a,b)=>Math.hypot(x-a.x,y-a.y)-Math.hypot(x-b.x,y-b.y))[0];
const root=near(140,-45,[...nodes.values()]).id,f=connected(root,false),r=connected(root,true),valid=[...nodes.values()].filter(n=>f.has(n.id)&&r.has(n.id));
for(const id of places){
 const e=raw.find(e=>e.id===id),p=e.nodes?e.nodes.map(i=>pts.get(i)):[pts.get(id)];
 const m=k=>p.reduce((s,n)=>s+n[k],0)/p.length,x=m('x'),y=m('y');
 const v=near(x,y,valid);
 const name=e.tags.name.replace('大连海洋大学','')||'海洋大学公交站';
 console.log(name,Math.round(x),Math.round(y),v.x,v.y,Math.round(Math.hypot(v.x-x,v.y-y)));
 if(!sites.some(s=>s.id===v.id))sites.push({name,id:v.id})
}
console.log(nodes.size,valid.length,edges.length,buildings.length,coast.map(q=>[q[0],q.at(-1)]).slice(0,8));
const list=[...nodes.values()];
const coords=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','-c',"import json,runpy,sys; f=runpy.run_path('world/data/build-dlou-campus.py')['wgs2gcj'];print(json.dumps([f(*p) for p in json.load(sys.stdin)]))"],{input:JSON.stringify(list.map(p=>[p.lon,p.lat]))}));
list.forEach((p,i)=>p.gc=coords[i]);
fs.writeFileSync('world/geo/dalian.json',JSON.stringify({nodes:list,edges,sites,buildings,coast}));
