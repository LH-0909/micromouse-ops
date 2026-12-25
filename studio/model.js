import {box, methods} from '../drone/site.js';

// Local frame: east, up, south (metres). Buildings start at the ground plane.
const defaults = {cruiseAltitude:25, algorithm:'euclidean', clearance:2};
const maxBuildings = 1200, maxGuide = 2048, maxSpan = 20000;
const within = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const tuple = (a, n) => Array.isArray(a) && a.length === n && Array.from(a).every(Number.isFinite);
const check = (ok, message) => { if (!ok) throw new Error(message); };
const checkSpan = (width,depth) => check([width,depth].every(n => within(n,120,maxSpan)), '场地宽度和纵深应为 120–20,000 米。');
const coordinate = p => {
  check(tuple(p,2) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) < 90, '经纬度无效，请检查高德地图选点。');
  return [...p];
};

export function normalizeModel(input) {
  check(input && typeof input === 'object' && !Array.isArray(input), '请选择有效的三维场景文件。');
  const {name,source,width,depth,buildings,points,guide,anchor,algorithm,cruiseAltitude,clearance} = input;
  check(typeof name === 'string' && name.trim() && name.length <= 120 && !/[\x00-\x1f]/.test(name), '请填写 1–120 个字符的场景名称。');
  check(['city','grid','amap','blank'].includes(source), '未知场景类型。');
  checkSpan(width,depth);
  check(typeof algorithm === 'string' && Object.hasOwn(methods,algorithm), '请选择有效的巡航算法。');
  check(Number.isInteger(cruiseAltitude) && within(cruiseAltitude,10,120), '巡航高度应为 10–120 米的整数。');
  check([2,4,6].includes(clearance), '障碍净空可选 2、4 或 6 米。');
  check(Array.isArray(points) && within(points.length,2,14), '请设置起点、终点及最多 12 个途经点。');
  check(Array.isArray(buildings) && buildings.length <= maxBuildings, '场景最多支持 1,200 栋建筑，请简化地图。');
  const inside = (x,z) => Math.abs(x) <= width/2 && Math.abs(z) <= depth/2;
  const model = {name:name.trim(),source,width,depth,algorithm,cruiseAltitude,clearance};
  model.buildings = Array.from(buildings,(b,i) => {
    const {x,z,w,d,h} = b ?? {};
    check([x,z,w,d].every(Number.isFinite) && w > 0 && d > 0 && within(h,1,120) &&
      inside(Math.abs(x)+w/2,Math.abs(z)+d/2), '建筑 '+(i+1)+' 尺寸无效或越界，高度应为 1–120 米。');
    return {x,z,w,d,h};
  });
  model.points = Array.from(points,(p,i) => {
    check(tuple(p,3) && inside(p[0],p[2]) && within(p[1],2,120), '航点 '+(i+1)+' 越界或无效，高度应为 2–120 米。');
    return [...p];
  });
  if (source === 'amap' || anchor !== undefined) model.anchor = coordinate(anchor);
  if (guide !== undefined) {
    check(Array.isArray(guide) && guide.length <= maxGuide, '地面参考线格式无效或点数超过 2,048。');
    model.guide = Array.from(guide,p => {
      check(tuple(p,3) && inside(p[0],p[2]) && p[1] === 0, '地面参考线坐标无效或越界。');
      return [...p];
    });
  }
  return model;
}

export function blankModel() {
  return {...defaults, name:'空白场地', source:'blank', width:600, depth:400, buildings:[],
    points:[[-270,25,0],[270,25,0]]};
}

export function cityModel() {
  const model = {...blankModel(), name:'滨海街区', source:'city'};
  const add = (x,z,w,d,h) => model.buildings.push({x,z,w,d,h});
  // Six lots across, five deep. Leave 20 m avenues between adjacent plots.
  const pair = (x,z,h1,h2) => {
    add(x-21,z-3,32,48,h1);
    add(x+21,z+5,30,44,h2);
  };
  pair(-250,-160,42,64);  add(-150,-160,65,44,39);
  pair(-50,-160,70,92);   pair(50,-160,52,76);
  add(150,-160,60,50,56); pair(250,-160,68,45);
  pair(-250,-80,34,46);   pair(-50,-80,45,57);
  add(50,-80,68,48,39);   pair(150,-80,74,51);
  add(250,-80,64,46,29);
  // A connected exhibition hall and a tower. Only their footprints and
  // heights are prescribed, the planner decides which side or roof to use.
  add(-150,0,60,212,26);
  add(-50,-10,66,34,17);
  add(50,-5,48,46,93);
  add(150,-10,56,36,33);
  add(-250,80,68,44,27); pair(-50,80,29,37);
  pair(50,80,24,18);     add(150,80,62,42,27);
  pair(250,80,18,32);
  pair(-250,160,19,15);  add(-150,160,62,40,14);
  pair(-50,160,12,24);   add(50,160,68,40,17);
  pair(150,160,18,13);   add(250,160,66,32,12);
  return model;
}

export function fromGrid(map) {
  const {rows,cols,grid,start,goal} = map ?? {};
  const pitch = 20;
  check([rows,cols].every(n => Number.isInteger(n) && within(n,1,maxSpan/pitch)) &&
    Array.isArray(grid) && grid.length === rows, '请使用边长不超过 1,000 格的二维地图。');
  const buildings = [];
  // Merge horizontally contiguous walls, then join runs of equal width
  // directly underneath one another. Never fill an opening in a wall.
  let above = new Map();
  for (let r=0; r<rows; r++) {
    const row = grid[r], current = new Map();
    check(Array.isArray(row) && row.length === cols, '二维地图尺寸不完整。');
    for (let c=0; c<cols;) {
      if (row[c] === 0) { c++; continue; }
      check(row[c] === 1, '二维地图应仅包含通路 0 和墙体 1。');
      const left = c;
      while (c < cols && row[c] === 1) c++;
      const previous = above.get(left);
      if (previous && previous.w === (c-left)*pitch) {
        previous.z += pitch/2;
        previous.d += pitch;
        current.set(left,previous);
      } else {
        check(buildings.length < maxBuildings, '二维墙体合并后超过 1,200 栋，请缩小区域或减少障碍。');
        const b = {x:(left+c-cols)*pitch/2,z:(r+.5-rows/2)*pitch,w:(c-left)*pitch,d:pitch,h:28+((r*5+left*3)%7)*5};
        buildings.push(b);
        current.set(left,b);
      }
    }
    above = current;
  }
  const points = [start,goal].map(p => {
    check(tuple(p,2) && p.every(Number.isInteger) && grid[p[0]]?.[p[1]] === 0, '二维起终点必须位于可通行的格子中。');
    return [(p[1]+.5-cols/2)*pitch,25,(p[0]+.5-rows/2)*pitch];
  });
  return {...defaults,source:'grid',name:'二维地图 · 立体街区',buildings,points,
    width:Math.max(120,cols*pitch),depth:Math.max(120,rows*pitch)};
}

// Local tangent-plane scale around the GCJ-02 origin. This keeps both
// directions in the same datum and is not a GCJ-02 / GPS conversion.
function scale(anchor) {
  const radians = Math.PI/180, lat = coordinate(anchor)[1]*radians;
  const a = 6378137, e2 = 0.00669437999014, w = 1-e2*Math.sin(lat)**2;
  return [radians*a*Math.cos(lat)/Math.sqrt(w), radians*a*(1-e2)/(w**1.5)];
}
export function toLocal(anchor,xy,height=0) {
  const [dx,dz] = scale(anchor), [lng,lat] = coordinate(xy);
  check(Number.isFinite(height), '高度无效。');
  return [(lng-anchor[0])*dx,height,(anchor[1]-lat)*dz];
}
export function toLngLat(anchor,point) {
  check(tuple(point,3), '三维坐标无效。');
  const [dx,dz] = scale(anchor);
  return coordinate([anchor[0]+point[0]/dx,anchor[1]-point[2]/dz]);
}

export function fromAmap({points,path=[],name='高德选区'}={},previous) {
  check(Array.isArray(points) && within(points.length,2,14), '请在高德地图选择起终点，途经点最多 12 个。');
  check(Array.isArray(path), '高德地面路线格式无效。');
  let west=Infinity, east=-Infinity, north=-Infinity, south=Infinity;
  const include = p => {
    const [lng,lat] = coordinate(p);
    west=Math.min(west,lng); east=Math.max(east,lng);
    north=Math.max(north,lat); south=Math.min(south,lat);
  };
  for (const p of points) include(p?.xy);
  for (const p of path) include(p);
  const anchor = [(west+east)/2,(north+south)/2];
  const [dx,dz] = scale(anchor);
  function span(n) {
    check(n <= maxSpan, '选区跨度超过 20 公里，请缩小高德选点或参考路线范围。');
    return Math.min(maxSpan, Math.max(120, Math.ceil((n+Math.max(80,n*.15))/10)*10));
  }
  const width = span((east-west)*dx), depth = span((north-south)*dz);
  const count = Math.min(path.length,maxGuide);
  const guide = Array.from({length:count},(_,i) =>
    toLocal(anchor,path[Math.round(i*(path.length-1)/Math.max(1,count-1))]));
  const next={...defaults,source:'amap',name,anchor,width,depth,buildings:[],guide};
  const preserve=previous?.source==='amap'&&previous.anchor;
  if(preserve){
    // Keep the same geographic footprint when the selection changes centre.
    const project=(x,z)=>toLocal(anchor,toLngLat(previous.anchor,[x,0,z]));
    const clip=(a,b,span)=>{
      const min=Math.max(-span/2,Math.floor(a*1000)/1000),max=Math.min(span/2,Math.ceil(b*1000)/1000);
      const center=(min+max)/2;
      return [center,Math.min(max-min,span-2*Math.abs(center))];
    };
    for(const b of previous.buildings){
      const [west,,north]=project(b.x-b.w/2,b.z-b.d/2);
      const [east,,south]=project(b.x+b.w/2,b.z+b.d/2);
      const [x,w]=clip(west,east,width),[z,d]=clip(north,south,depth);
      if(w>0&&d>0)next.buildings.push({x,z,w,d,h:b.h});
    }
    for(const key of ['algorithm','cruiseAltitude','clearance'])next[key]=previous[key];
  }
  next.points=points.map(({xy})=>{
    const p=toLocal(anchor,xy,next.cruiseAltitude);
    if(preserve){
      const old=toLocal(previous.anchor,xy);
      const match=previous.points.find(([x,,z])=>Math.hypot(x-old[0],z-old[2])<.01);
      if(match)p[1]=match[1];
    }
    return p;
  });
  return normalizeModel(next);
}

export function optionsFor(model,position=model.points[0],remaining=model.points.slice(1)) {
  const {width,depth,buildings,cruiseAltitude,algorithm,clearance} = model;
  checkSpan(width,depth);
  check(Number.isInteger(cruiseAltitude) && within(cruiseAltitude,10,120), '巡航高度应为 10–120 米的整数。');
  check(Array.isArray(remaining) && remaining.length, '请设置巡航终点。');
  const ceiling = 120;
  const bounds = {min:[-width/2,2,-depth/2],max:[width/2,ceiling,depth/2]};
  // Reserve room for the directional state arrays of JPS on mobile.
  const count = cell => (Math.ceil(width/cell)+1)*(Math.ceil(depth/cell)+1)*(Math.ceil((ceiling-cruiseAltitude)/cell)+1);
  let cell=2;
  while (count(cell)>230000) cell++;
  return {start:[...position],targets:remaining.slice(0,-1).map(p=>[...p]),returnTo:[...remaining.at(-1)],
    bounds,cell,ceiling,algorithm,cruiseAltitude,preferredAltitude:cruiseAltitude,clearance,
    obstacles:buildings.map(b=>box(b.x,b.z,b.w,b.d,b.h)),maxNodes:3500000};
}
