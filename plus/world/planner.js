'use strict';
const scenarios=[
 ['城市通勤','滨河新城','早高峰通勤','轿车沿跨河高架通行，遇到拥堵时重新选路。',['西站','科创园','市医院','体育中心','滨河公园','东站'],[[0,6],[10,2],[2,1],[9,7],[4,4],[10,4]]],
 ['港区物流','东湾集装箱港','集卡转运','货车从堆场驶向码头，前方施工时绕行。',['西堆场','东码头','海关','冷链仓','北港门','南港门'],[[0,7],[10,6],[2,4],[8,2],[1,1],[9,8]]],
 ['低空探索','云岭峡谷','无人机地形探索','无人机逐段探测未知地形，可爬升越岭或绕行。',['山谷基地','东侧观测站','北坡','南坡','峡谷入口','山顶平台'],[[0,4],[10,4],[2,0],[7,8],[3,5],[6,3]]]
];
const key=(x,y,z=0)=>x+11*y+99*z, pair=(a,b)=>Math.min(a,b)*1000000+Math.max(a,b);
let mode,air,nodes,links,roads,terrain,seen,events,points;
function build(m){
 mode=m;air=m===2;nodes=new Map();links=new Map();roads=[];seen=new Set();events=new Map();terrain=[];
 if(m===3)return buildMaze();
 for(let y=0;y<=8;y++)for(let x=0;x<=10;x++){
  let h=air?Math.max(0,Math.round(3.7-Math.abs(x-5.5)*1.5-Math.abs(y-4)*.52+Math.sin(y*1.5+x)*.65)):0;
  terrain[key(x,y)]=h;
  if(!air&&x===5&&![1,4,7].includes(y))continue;
  for(let l=0;l<=(air?5:0);l++){
   let z=air?(l+1)*30:(y===4&&x>=3&&x<=7?Math.min(1,(x-3)/2,(7-x)/2)*22:x===5?7:0);
   let id=key(x,y,l);nodes.set(id,{x,y,z,l,id});links.set(id,[]);
  }
 }
 for(const n of nodes.values()){
  for(const [dx,dy,dz] of [[1,0,0],[0,1,0],[0,0,1]]){
   if(n.x+dx>10||n.y+dy>8)continue;
   let b=nodes.get(key(n.x+dx,n.y+dy,n.l+dz));if(!b)continue;
   if(mode===1&&((dx&&n.x===7&&[3,4,5].includes(n.y))||(dy&&n.y===5&&[1,2,3].includes(n.x))))continue;
   const len=Math.hypot(dx*100,dy*100,n.z-b.z),v=air?(dz?4:14):mode===1?(n.y===7&&dx?12:7):(dx&&n.y===4?22:dy&&[1,9].includes(n.x)?16:10);
   const e={a:n.id,b:b.id,id:pair(n.id,b.id),len,v};roads.push(e);links.get(n.id).push(e);links.get(b.id).push(e);
  }
 }
 points=scenarios[m][5].map(([x,y])=>key(x,y,terrain[key(x,y)]));
}
function scan(n){
 if(!air)return;
 for(let y=0;y<=8;y++)for(let x=0;x<=10;x++)if(Math.hypot(x-n.x,y-n.y)<=2.1)seen.add(key(x,y));
}
function unsafe(id){return air&&seen.has(id%99)&&nodes.get(id).l<terrain[id%99]}
function duration(e){return e.len/e.v*(events.get(e.id)==='jam'?20:1)}
function solve(start,end,fast,astar){
 const target=nodes.get(end),dist=new Map([[start,0]]),prev=new Map(),open=new Map([[start,0]]);let expanded=0;
 while(open.size){
  let id,min=Infinity;for(let [i,f] of open)if(f<min){min=f;id=i}
  open.delete(id);expanded++;
  if(id===end){let path=[];while(id!==start){let [from,e]=prev.get(id);path.push({from,to:id,e});id=from}return {path:path.reverse(),expanded}}
  for(let e of links.get(id)){
   let next=e.a===id?e.b:e.a;if(events.get(e.id)==='block'||unsafe(next))continue;
   let d=dist.get(id)+(fast?duration(e):e.len);if(d>=(dist.get(next)??Infinity))continue;
   let n=nodes.get(next),h=mode===3?Math.abs(n.x-target.x)+Math.abs(n.y-target.y):Math.hypot((n.x-target.x)*100,(n.y-target.y)*100,n.z-target.z);
   dist.set(next,d);prev.set(next,[id,e]);open.set(next,d+(astar?h/(fast && mode!==3?(air?14:22):1):0));
  }
 }
 return {path:null,expanded}
}