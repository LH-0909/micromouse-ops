import assert from 'node:assert/strict';
import { planMission, segmentClear } from '../drone/planner.js';
import { strategies } from '../plus/volume/search.js';
import { defaults, methods, missionOptions, presets } from '../drone/site.js';

const start = [-24, 6, 0], target = [24, 6, 0];
const bounds = { min: [-32, 2, -20], max: [32, 34, 20] };
const building = { min: [-8, 0, -24], max: [8, 17, 24] };
function verify(mission, obstacles = [], clearance = 2) {
  assert.equal(mission.found, true, mission.reason);
  assert.deepEqual(mission.path[0], start);
  assert.deepEqual(mission.path.at(-1), start);
  for (let i = 1; i < mission.path.length; i++) assert.ok(segmentClear(mission.path[i - 1], mission.path[i], obstacles, clearance));
  assert.ok(mission.minClearance >= clearance);
  assert.ok(Number.isFinite(mission.ms));
  assert.deepEqual(mission.searchPath[0], start);
  assert.deepEqual(mission.searchPath.at(-1), start);
  assert(mission.searchLength + 1e-6 >= mission.length);
  assert.equal(mission.searchLength,mission.legs.reduce((sum,leg)=>sum+leg.searchLength,0));
  for(let i=1;i<mission.searchPath.length;i++)assert(segmentClear(mission.searchPath[i-1],mission.searchPath[i],obstacles,clearance));
}
const algorithms = Object.keys(strategies);
assert.equal(algorithms.length,9);
for (const algorithm of ['astar', ...algorithms]) {
  const open = planMission({ start, targets: [target], bounds, algorithm });
  verify(open);
  assert.equal(open.length, 96);
  const detour = planMission({ start, targets: [target], bounds, obstacles: [building], algorithm });
  verify(detour, [building]);
  assert.ok(detour.path.some(p => p[1] > 19), 'must genuinely climb above the building');
  assert.ok(detour.expanded > 0);
  assert.equal(detour.legs.length, 2);
}
const wall = { min: [-8, 0, -24], max: [8, 40, 24] };
assert.equal(planMission({ start, targets: [target], bounds, obstacles: [wall] }).found, false);
const tower = { min: [-8, 0, -6], max: [8, 60, 6] };
const lateral = planMission({ start, targets: [target], bounds, obstacles: [tower] });
verify(lateral, [tower]);
assert.ok(lateral.path.some(p => Math.abs(p[2]) > 8), 'must route around a tall building');
assert.equal(planMission({ start, targets: [[0, 6, 0]], bounds, obstacles: [building] }).reason, 'point_in_obstacle');
assert.equal(segmentClear([-12, 5, 0], [-9, 5, 0], [building], 2), false, 'inflated endpoint collision');
assert.equal(segmentClear([-12, 5, 0], [12, 5, 0], [building], 2), false, 'segment interior collision');
assert.equal(segmentClear([0, 1, 0], [1, 1, 0], [], 2), false, 'ground clearance');
assert.equal(segmentClear([0, NaN, 0], target), false);
const goals = [target, [24, 10, 12], [-24, 10, 12]];
const ordered = planMission({ start, targets: goals, bounds });
verify(ordered);
assert.deepEqual(ordered.legs.map(l => l.to), [...goals, start]);
assert.ok(ordered.legs.at(-1).returning);
assert.equal(planMission({ start, targets: [target], bounds, obstacles: [building], maxNodes: 1 }).reason, 'node_budget');
assert.equal(planMission({ start, targets: [target], cell: 0.001 }).reason, 'grid_limit');
assert.equal(planMission({ start, targets: [[0, 70, 0]] }).reason, 'point_out_of_bounds');
assert.equal(planMission({ start, targets: [target], ceiling: 4 }).reason, 'point_out_of_bounds');
assert.equal(planMission({ start, targets: [target], cell: 0 }).reason, 'invalid_input');
assert.equal(planMission({ start, targets: [target], obstacles: [{ min: [3, 2, 1], max: [1, 2, 3] }] }).reason, 'invalid_input');
assert.equal(planMission({ start, targets: [target], algorithm: 'unknown' }).reason, 'invalid_algorithm');
assert.equal(planMission({ start, targets: [] }).found, true);
assert.equal(planMission().reason, 'invalid_input');
assert.equal(planMission(null).reason, 'invalid_input');
const stationary = planMission({ start, targets: [], obstacles: [{ min: [-21, 4, -1], max: [-20, 8, 1] }] });
assert.equal(stationary.minClearance, 3);
// A connector to the nearest grid vertex must never tunnel through a thin box.
const thin = { min: [-23.5, 0, -1], max: [-23.25, 10, 1] };
const connected = planMission({ start: [-24, 6, 0], targets: [target], bounds, clearance: 0.1, obstacles: [thin] });
if (connected.found) verify(connected, [thin], 0.1);
else assert.ok(['no_path', 'no_grid_connection'].includes(connected.reason));

// Off-grid terminal points and obstacles thinner than a grid cell. Both
// connectors and jumps must respect all edges, including the final short cell.
const oneWay = {
  start:[-48.5,12,1.5], targets:[], returnTo:[51.25,12.5,0],
  bounds:{min:[-50,2,-50], max:[51.25,42,50]}, cell:5, clearance:1, preferredAltitude:12
};
const slit = {min:[-2.8,0,-50],max:[-2.2,42,50]};
for(const algorithm of algorithms){
  const blocked = planMission({...oneWay,algorithm,obstacles:[slit]});
  assert.equal(blocked.reason,'no_path',algorithm);
  const open = planMission({...oneWay,algorithm});
  assert(open.found,algorithm);
  assert.equal(open.legs.length,1);
  assert(open.legs[0].returning);
  assert.deepEqual(open.path,[oneWay.start,oneWay.returnTo]);
  assert.equal(open.algorithm,algorithm);
}

// A proximity penalty must survive simplification of a perfectly visible but
// exposed line, otherwise the cost-aware variant is indistinguishable from A*.
const direct = {...oneWay,start:[-50,12,0],returnTo:[50,12,0],clearance:2};
const flank = {min:[-40,0,3],max:[40,38,42]};
const shortest = planMission({...direct,algorithm:'manhattan',obstacles:[flank]});
const sheltered = planMission({...direct,algorithm:'cost',obstacles:[flank]});
assert.equal(shortest.length,100);
assert(sheltered.length>shortest.length);
assert(sheltered.minClearance>shortest.minClearance);

// A one-cell tunnel is traversed in one jump, whereas ordinary A* settles
// every grid vertex. In a wide open volume JPS still prunes equivalent turns.
const tunnel = {
  ...direct, bounds:{min:[-50,12,-50], max:[50,42,50]}, ceiling:12,
  obstacles:[{min:[-49,0,2.9],max:[49,42,50]},{min:[-49,0,-50],max:[49,42,-2.9]}]
};
assert.equal(planMission({...tunnel,algorithm:'jump'}).expanded,2);
assert.equal(planMission({...tunnel,algorithm:'manhattan'}).expanded,21);
assert.equal(planMission({...direct,algorithm:'jps'}).expanded,2);
assert(planMission({...direct,algorithm:'jump'}).expanded>2);

// Seeded 3D graphs including floating obstructions and blocked cell edges.
let seed=1841;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
for(let k=0;k<48;k++){
  const sample=()=>[Math.floor(random()*10),Math.floor(random()*5),Math.floor(random()*10)];
  const start=sample(),returnTo=sample();
  const obstacles=Array.from({length:80},()=>{
    const [x,y,z]=sample(),o=k%2?.4:0;
    return {min:[x-o,y-o,z-o],max:[x+o+random(),y+o+random(),z+o+random()]};
  }).filter(b=>[start,returnTo].every(p=>segmentClear(p,p,[b],0)));
  const options={start,targets:[],returnTo,bounds:{min:[0,0,0],max:[9,4,9]},ceiling:4,cell:1,obstacles,clearance:0};
  const reference=planMission({...options,algorithm:'bfs'});
  for(const algorithm of algorithms){
    const result=planMission({...options,algorithm});
    assert.equal(result.found,reference.found,algorithm+' trial '+k);
    if(algorithm==='jps'||algorithm==='jump')assert.equal(result.searchLength,reference.searchLength);
    assert(result.path.every((p,i)=>!i||segmentClear(result.path[i-1],p,obstacles,0)));
  }
}

// Keep the planner and the route editor in lockstep on the real campus.
assert.deepEqual(Object.keys(methods).sort(), [...algorithms].sort());
for(const [name,route] of Object.entries(presets)){
  const flight={...route,position:route.start,done:0};
  for(const clearance of [2,4,6])for(const algorithm of algorithms){
    const options=missionOptions(flight,{...defaults,algorithm,clearance},[]);
    const result=planMission(options);
    assert(result.found,[name,algorithm,result.reason].join(' '));
    assert.equal(result.legs.length,route.stations.length+1);
    assert.deepEqual(result.path[0],route.start);
    assert.deepEqual(result.path.at(-1),route.end);
    assert.deepEqual(result.searchPath[0],route.start);
    assert.deepEqual(result.searchPath.at(-1),route.end);
    assert(result.searchLength+1e-6>=result.length);
    assert(result.minClearance>=clearance);
  }
}
console.log('drone-planner: all campus presets, nine strategies, climb, thin walls, one-way and round trips, risk, jumps and randomized reachability passed');
