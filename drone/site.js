// World coordinates are [east, altitude, south] in metres.
import {buildings,groves,roads,landmarkBoxes,landmarks as outer} from './districts.js';
export {buildings,groves,roads,landmarkBoxes};
export const bounds={min:[-600,2,-400],max:[600,120,400]};
export const home=[0,44,74];
export const stations=[
  {name:'实验楼立面',point:[-46,22,-24]},
  {name:'教学楼屋顶',point:[5,34,-64]},
  {name:'能源中心',point:[48,21,-14]}
];
const south=[0,25,365];
export const landmarks=[{name:'南区巡航点',point:south},{name:'中央起降坪',point:home},...stations,...outer];
export const dwellSeconds=3;
export function box(x,z,w,d,h) {
  return {min:[x-w/2,0,z-d/2],max:[x+w/2,h,z+d/2]};
}
export const permanent=[
  ...buildings.map(([x,z,w,d,h])=>box(x,z,w+1,d+1,h+2.6)),
  ...groves.map(([x,z,w,d])=>box(x,z,w+2,d+2,9)),...landmarkBoxes
];
export const defaults={cruiseAltitude:null,algorithm:'euclidean',preferredAltitude:25,clearance:2};
export const methods={
  manhattan:['A* 曼哈顿','以三轴距离之和估计余程，同时考虑航高偏差。'],
  euclidean:['A* 欧几里得','以空间直线距离估计余程，同时考虑航高偏差。'],
  bfs:['BFS 广度优先','逐层搜索，优化经过的栅格步数。'],
  dijkstra:['Dijkstra 一致代价','按累计距离与航高代价扩展，不使用启发式估计。'],
  cost:['代价 A*','增加爬升和近障代价，倾向于远离建筑。'],
  jump:['走廊跳点','跳过直线走廊中的无分支节点，保留拐点。'],
  jps:['JPS 六邻域','沿坐标轴跳跃扩展，减少重复搜索。'],
  theta:['Theta* 任意角','从前驱直接连向可见节点，逐段检查障碍。'],
  dfs:['DFS 深度优先','优先沿一条分支深入，路径可能较长。']
};
export const coreRoute={start:home,end:home,stations};
const landmark=name=>landmarks.find(p=>p.name===name);
// Two endpoints only. The planner chooses how to pass the stadium and lab.
export const westRoute={start:[-430,25,190],end:[-430,25,-230],stations:[]};
export const presets={
  avoidance:westRoute,
  campus:{start:south,end:south,stations:['西港灯塔','海湾大桥','创新塔'].map(landmark)},
  core:coreRoute,
  direct:{start:landmark('西区体育场').point,end:landmark('东区图书馆').point,stations:[]}
};
export const samePoint=(a,b)=>a.every((n,i)=>n===b[i]);
export function pointName(point) {
  if(samePoint(point,westRoute.start))return '西区南路';
  if(samePoint(point,westRoute.end))return '科研园北路';
  return landmarks.find(p=>samePoint(p.point,point))?.name||('('+point[0]+', '+point[2]+')');
}
export function missionOptions(flight,config,extra) {
  return {...config,start:[...flight.position],returnTo:[...flight.end],
    targets:flight.stations.slice(flight.done).map(s=>[...s.point]),obstacles:permanent.concat(extra),
    ceiling:bounds.max[1],bounds,cell:10,maxNodes:2500000};
}
export function routeError({start,end,stations},clearance,extra=[]) {
  const points=[start,...stations.map(s=>s.point),end];
  for(const [i,p] of points.entries()) {
    const name=i===0?'起点':i===points.length-1?'终点':'巡检点 '+i;
    if(!Array.isArray(p)||p.length!==3||p.some((v,j)=>!Number.isFinite(v)||v<bounds.min[j]||v>bounds.max[j]))
      return name+'坐标超界，X ±600、Z ±400、高度 2–120 m';
    if(i&&samePoint(p,points[i-1]))return name+'不能与上一点重合';
    if(p[1]<clearance)return name+'高度低于所选净空';
    if(permanent.concat(extra).some(b=>p.every((v,j)=>v>=b.min[j]-clearance&&v<=b.max[j]+clearance)))
      return name+'靠近障碍，请提高航高或移动点位';
  }
  return '';
}
export function pickHeight(x,z,height,clearance,extra){
  let y=Math.max(height,clearance);
  for(const b of permanent.concat(extra))
    if(x>=b.min[0]-clearance&&x<=b.max[0]+clearance&&z>=b.min[2]-clearance&&z<=b.max[2]+clearance)
      y=Math.max(y,Math.ceil(b.max[1]+clearance+1));
  return Math.min(120,y);
}

export function cruiseError(height){
  if(height==null)return '';
  if(!Number.isInteger(height)||height<10||height>bounds.max[1])return '请输入 10–120 m 的整数';
  return '';
}
export function flightError(reason) {
  if(reason==='cruise_transition_blocked')return '航点附近无法安全进出，请调整点位或高度';
  if(reason==='node_budget')return '搜索节点已达上限，请调整点位或算法';
  return '净空和高度上限内未找到可行路线，请调整航点或高度';
}
