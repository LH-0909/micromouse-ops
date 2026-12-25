import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {planMission,segmentClear} from '../drone/planner.js';
import {methods} from '../drone/site.js';
import {
  cityModel,blankModel,normalizeModel,optionsFor,fromAmap,fromGrid,toLocal,toLngLat
} from '../studio/model.js';

function route(model) {
  const options = optionsFor(model);
  const result = planMission(options);
  assert.ok(result.found, model.algorithm+' '+result.reason);
  assert.deepEqual(result.path[0],model.points[0]);
  assert.deepEqual(result.legs.map(leg => leg.to),model.points.slice(1));
  for (let i=1;i<result.path.length;i++) {
    assert.ok(segmentClear(result.path[i-1],result.path[i],options.obstacles,options.clearance));
  }
  return result;
}

test('city preset has separate buildings, a roof crossing and a lateral detour', () => {
  const model = normalizeModel(cityModel());
  assert.ok(model.buildings.length >= 30);
  for (const [i,a] of model.buildings.entries()) {
    for (const b of model.buildings.slice(i+1)) {
      assert.ok(Math.abs(a.x-b.x) >= (a.w+b.w)/2 || Math.abs(a.z-b.z) >= (a.d+b.d)/2);
    }
  }
  const result = route(model);
  for (const maneuver of ['climb','over','descend','bypass']) assert.ok(result.maneuvers.includes(maneuver));
  assert.ok(Math.max(...result.path.map(p=>p[1])) < Math.max(...model.buildings.map(b=>b.h)));
  assert.equal(result.path.at(-1)[1],25);
});

test('all nine planners can traverse the city with clearance', () => {
  assert.equal(Object.keys(methods).length,9);
  for (const algorithm of Object.keys(methods)) route({...cityModel(),algorithm});
});

test('the workbench grid is lifted with exact cell extents and no phantom walls', () => {
  const demo=readFileSync(new URL('../assets/demo-data.js',import.meta.url),'utf8');
  const {map} = JSON.parse(demo.replace(/^window.ARENA_DATA=/,'').trim().replace(/;$/,''));
  const model = normalizeModel(fromGrid(map));
  assert.ok(model.buildings.length < map.grid.flat().reduce((sum,v) => sum+v,0));
  for (let r=0;r<map.rows;r++) for (let c=0;c<map.cols;c++) {
    const x=(c+.5-map.cols/2)*20, z=(r+.5-map.rows/2)*20;
    const covering=model.buildings.filter(b => Math.abs(b.x-x)<b.w/2 && Math.abs(b.z-z)<b.d/2);
    assert.equal(covering.length,map.grid[r][c]);
  }
  assert.deepEqual(model.points,[map.start,map.goal].map(([r,c]) => [(c+.5-map.cols/2)*20,25,(r+.5-map.rows/2)*20]));
  route(model);
});

test('a small grid is centred and rectangular walls merge along both axes', () => {
  const map={rows:2,cols:3,grid:[[0,1,1],[0,1,1]],start:[0,0],goal:[1,0]};
  const m=fromGrid(map);
  assert.equal(m.width,120);
  assert.equal(m.depth,120);
  assert.deepEqual(m.points,[[-20,25,-10],[-20,25,10]]);
  assert.equal(m.buildings.length,1);
  assert.deepEqual([m.buildings[0].w,m.buildings[0].d],[40,40]);
  assert.throws(()=>fromGrid({...map,goal:[0,1]}),/通行/);
  assert.throws(()=>fromGrid({...map,grid:[[0,1,2],[0,1,1]]}),/二维地图/);
  assert.throws(()=>fromGrid({...map,rows:1001}),/1,000/);
});

test('AMap points are reversible, route geometry is a ground guide only', () => {
  const start=[121.5538865,38.8686434], end=[121.5577620,38.8675330];
  const points=[{xy:start},{xy:end}];
  const path=Array.from({length:5000},(_,i)=>[start[0]+(end[0]-start[0])*i/4999,start[1]-.003*Math.sin(i*Math.PI/4999)]);
  const model=fromAmap({points,path});
  assert.equal(model.source,'amap');
  assert.equal(model.guide.length,2048);
  assert.equal(model.points.length,2);
  assert.deepEqual(model.buildings,[]);
  assert.deepEqual(model.guide[0],toLocal(model.anchor,path[0]));
  assert.deepEqual(model.guide.at(-1),toLocal(model.anchor,path.at(-1)));
  assert.ok(model.guide.every(p => p[1]===0));
  assert.deepEqual(model.points.map(p=>toLngLat(model.anchor,p)),[start,end]);
  const [x,y,z]=toLocal(start,end,25);
  assert.ok(x>330 && x<340 && z>120 && z<125 && y===25);
  const planned=route(model);
  assert.equal(planned.legs.length,1);
  assert.ok(Math.abs(planned.length-Math.hypot(x,z))<.1);
  assert.throws(()=>fromAmap({points,path:[[121.55,39.3]]}),/20 公里/);
  assert.throws(()=>fromAmap({points:[{xy:start},{xy:[181,20]}]}),/经纬度/);
});

test('import sanitises extra fields and rejects invalid, oversized or out-of-bounds models', () => {
  const base={...cityModel(),anchor:[121,40],guide:[[0,0,0],[1,0,1]],unknown:'ignore'};
  base.buildings[0].skip=true;
  const copy=normalizeModel(base);
  assert.ok(!Object.hasOwn(copy,'unknown'));
  assert.ok(!Object.hasOwn(copy.buildings[0],'skip'));
  copy.anchor[0] = copy.points[0][0] = copy.guide[0][0] = copy.buildings[0].h = 3;
  assert.equal(base.anchor[0],121);
  assert.equal(base.points[0][0],-270);
  assert.equal(base.guide[0][0],0);
  assert.notEqual(base.buildings[0].h,3);
  const block=base.buildings[0];
  for (const invalid of [
    {name:''},{width:119},{depth:20001},{algorithm:'__proto__'},{algorithm:'missing'},
    {source:'world'},{clearance:9},{cruiseAltitude:10.5},{cruiseAltitude:121},
    {points:Array(15).fill([0,25,0])},{points:[[0,0,0],[1,25,1]]},{points:[[305,25,0],[2,25,2]]},
    {buildings:Array(1201).fill(block)},{buildings:[{...block,x:300}]},{buildings:[{...block,h:121}]},
    {buildings:[{...block,d:0}]},{buildings:[{...block,x:'3'}]},{buildings:Array(1)},
    {guide:[[0,25,0]]},{anchor:[NaN,32]},{source:'amap',anchor:undefined}
  ]) assert.throws(()=>normalizeModel({...base,...invalid}));
});

test('planner options scale to the largest allowed region and keep only unvisited points', () => {
  const model={...blankModel(),width:20000,depth:20000,cruiseAltitude:10};
  const position=[12,24,-15], stops=[[52,24,0],[82,40,31]];
  const options=optionsFor(model,position,stops);
  const count=[model.width,model.depth,120-model.cruiseAltitude].reduce((n,k)=>n*(1+Math.ceil(k/options.cell)),1);
  assert.ok(count<=230000);
  assert.deepEqual(options.start,position);
  assert.deepEqual(options.targets,[stops[0]]);
  assert.deepEqual(options.returnTo,stops[1]);
  assert.equal(options.ceiling,120);
  assert.ok(planMission(options).found);
  assert.throws(()=>optionsFor(model,position,[]),/终点/);
});

test('reselecting an area preserves overlapping mapped buildings and waypoint heights in geographic space',()=>{
  const a={xy:[121.55,38.86]},b={xy:[121.554,38.86]};
  const m=fromAmap({points:[a,b]});
  m.points[0][1]=38;m.cruiseAltitude=32;
  m.buildings.push({x:0,z:0,w:18,d:21,h:75},{x:180,z:0,w:12,d:11,h:33});
  const n=fromAmap({points:[a,{xy:[121.552,38.86]}]},m);
  assert.equal(n.buildings.length,1);
  assert.equal(n.buildings[0].h,75);
  const [lng,lat]=toLngLat(n.anchor,[n.buildings[0].x,0,n.buildings[0].z]);
  assert.ok(Math.abs(lng-m.anchor[0])<1e-7&&Math.abs(lat-m.anchor[1])<1e-7);
  assert.deepEqual(n.points.map(p=>p[1]),[38,32]);
  assert.equal(m.buildings.length,2);
  assert.equal(fromAmap({points:[a,b]},cityModel()).buildings.length,0);
});
