import assert from 'node:assert/strict';
import test from 'node:test';
import { distance, Flight } from '../drone/mission.js';
import { planMission, segmentClear } from '../drone/planner.js';
import { defaults, methods, missionOptions, presets } from '../drone/site.js';

// The requested plane deliberately falls between ordinary 4 m grid layers.
const route = {
  bounds: { min: [-48, 2, -24], max: [48, 120, 24] },
  ceiling: 120, clearance: 2, cell: 4, preferredAltitude: 45, cruiseAltitude: 23,
  start: [-32, 13, 0], targets: [[32, 26, 0]], returnTo: [20, 34, 20],
  obstacles: [{ min: [-6, 0, -6], max: [6, 26, 6] }]
};

function checkCruise(options) {
  const result = planMission(options);
  assert.ok(result.found, result.reason);
  const points = [options.start, ...options.targets, options.returnTo];
  assert.deepEqual(result.legs.map(leg => leg.to), points.slice(1));
  assert.ok(result.minClearance >= options.clearance);
  for (const [key, metric] of [['path', 'length'], ['searchPath', 'searchLength']]) {
    const chain = [points[0]];
    let total = 0;
    for (const [i, leg] of result.legs.entries()) {
      const path = leg[key], from = points[i], to = points[i + 1];
      assert.deepEqual(path[0], from);
      assert.deepEqual(path.at(-1), to);
      let horizontal = 0;
      for (let k = 1; k < path.length; k++) {
        const a = path[k - 1], b = path[k];
        assert.ok(segmentClear(a, b, options.obstacles, options.clearance));
        total += distance(a, b);
        if (a[0] !== b[0] || a[2] !== b[2]) {
          horizontal++;
          assert.equal(a[1], options.cruiseAltitude);
          assert.equal(b[1], options.cruiseAltitude);
        } else {
          assert.ok([from, to].some(p => p[0] === a[0] && p[2] === a[2]));
        }
        chain.push(b);
      }
      if (from[0] !== to[0] || from[2] !== to[2]) assert.ok(horizontal > 0);
    }
    assert.deepEqual(result[key], chain);
    assert.ok(Math.abs(result[metric] - total) < 1e-6);
  }
  return result;
}

for (const algorithm of Object.keys(methods)) {
  test(`${algorithm} holds 23 m around a tower and visits every point at its own height`, () => {
    const result = checkCruise({ ...route, algorithm });
    assert.equal(result.algorithm, algorithm);
    assert.ok(result.legs[0].path.some(p => Math.abs(p[2]) > 8));
  });
}

test('a wall that spans the cruise plane triggers a temporary climb and return', () => {
  const blocked = { ...route, obstacles: [{ min: [-6, 0, -30], max: [6, 26, 30] }] };
  for(const algorithm of Object.keys(methods)){
    const over=planMission({...blocked,algorithm});
    assert.ok(over.found,algorithm);
    assert.ok(over.maneuvers.includes('climb')&&over.maneuvers.includes('descend'));
    assert.ok(over.path.some(p=>p[1]>28));
    assert.equal(over.maneuvers.length,over.path.length-1);
    for(let i=1;i<over.path.length;i++)assert(segmentClear(over.path[i-1],over.path[i],blocked.obstacles,2));
    assert.equal(planMission({...blocked,algorithm,ceiling:28}).found,false);
  }
  checkCruise({ ...blocked, cruiseAltitude: 29 });
  const automatic = planMission({ ...blocked, cruiseAltitude: null });
  const { cruiseAltitude, ...legacy } = blocked;
  assert.ok(automatic.found);
  assert.ok(automatic.path.some(p => p[1] > 28));
  assert.deepEqual(automatic.path, planMission(legacy).path);
});

function checkLocalApproach(options) {
  const result=planMission(options);
  assert.ok(result.found,result.reason);
  for(const {path,searchPath,from,to} of result.legs){
    for(const points of [path,searchPath]){
      assert.deepEqual(points[0],from);
      assert.deepEqual(points.at(-1),to);
      const first=points.findIndex(p=>p[1]===options.cruiseAltitude);
      const last=points.findLastIndex(p=>p[1]===options.cruiseAltitude);
      assert.ok(first>=0 && last>first);
      for(let i=1;i<points.length;i++){
        const a=points[i-1], b=points[i];
        assert.ok(segmentClear(a,b,options.obstacles,options.clearance));
        if(i>=first&&i<=last)assert.ok(b[1]>=options.cruiseAltitude && b[1]<=options.ceiling);
        if(i<first)assert.equal(b[1],from[1]);
        if(i>last)assert.equal(b[1],to[1]);
      }
    }
  }
  return result;
}

test('shift the arrival or departure column when a roof blocks the vertical approach', () => {
  for (const [x, y, z] of [route.start, route.returnTo]) {
    const mid = (y + route.cruiseAltitude) / 2;
    const ledge = { min: [x - 2, mid - 1, z - 2], max: [x + 2, mid + 1, z + 2] };
    const point = [x, y, z], cruise = [x, route.cruiseAltitude, z];
    assert.ok(segmentClear(point, point, [ledge], 2));
    assert.ok(segmentClear(cruise, cruise, [ledge], 2));
    checkLocalApproach({ ...route, obstacles: [ledge] });
  }
  const overRoof = { ...route, obstacles: [{ min: [-34, 0, -2], max: [-30, 8, 2] }] };
  checkLocalApproach({ ...overRoof, cruiseAltitude: 10 });
  const sealed={min:[-48,15,-24],max:[48,16,24]};
  assert.equal(planMission({...route,obstacles:[sealed]}).found,false);
  checkCruise({ ...overRoof, cruiseAltitude: 11 });
});

test('only integer cruise settings in range, below the airspace ceiling, are accepted', () => {
  for (const cruiseAltitude of [0, 9, 23.5, 121, NaN, Infinity, '45', false]) {
    assert.equal(planMission({ ...route, cruiseAltitude }).found, false, String(cruiseAltitude));
  }
  assert.equal(planMission({ ...route, ceiling: 50, cruiseAltitude: 51 }).found, false);
  for (const cruiseAltitude of [10, 120]) checkCruise({ ...route, cruiseAltitude });
});

test('changing altitude during a campus flight preserves progress and remaining samples', () => {
  const stops = [];
  const flight = new Flight(() => {
    if (flight.phase === 'sampling' && flight.dwell > 0) stops.push([...flight.position]);
  }, presets.core);
  function apply(cruiseAltitude) {
    const here = [...flight.position], travelled = flight.travelled, elapsed = flight.elapsed;
    const options = missionOptions(flight, { ...defaults, cruiseAltitude }, []);
    assert.equal(options.cruiseAltitude, cruiseAltitude);
    assert.deepEqual(options.targets, flight.stations.slice(flight.done).map(s => s.point));
    const result = checkCruise(options);
    flight.accept(result, options);
    assert.deepEqual(flight.position, here);
    assert.equal(flight.travelled, travelled);
    assert.equal(flight.elapsed, elapsed);
    assert.equal(flight.total, travelled + result.length);
    flight.toggle();
  }
  function reachCruise(done, altitude) {
    while (flight.running && flight.elapsed < 500) {
      flight.step(.1);
      if (flight.done === done && Math.hypot(flight.velocity[0], flight.velocity[2]) > 1) {
        assert.equal(flight.position[1], altitude);
        return;
      }
    }
    assert.fail('no horizontal flight at ' + altitude + ' m');
  }
  apply(55);
  while (flight.running && flight.elapsed < 120 && !flight.dwell) flight.step(.1);
  assert.ok(flight.dwell > 0);
  const remainingDwell = flight.dwell;
  apply(67);
  assert.equal(flight.dwell, remainingDwell);
  assert.equal(flight.result.legs[0].length, 0, 'no excursion during a sampling stop');
  reachCruise(1, 67);
  apply(80);
  reachCruise(1, 80);
  flight.step(500);
  assert.equal(flight.phase, 'complete');
  assert.deepEqual(stops, flight.stations.map(s => s.point));
  assert.deepEqual(flight.position, flight.end);
  assert.equal(flight.progress, 100);
  assert.ok(Math.abs(flight.travelled - flight.total) < 1e-6);
});

test('all nine algorithms stay below the tower during campus cruise, including an inserted obstacle', () => {
  for (const algorithm of Object.keys(methods)) {
    const f = new Flight(undefined,presets.campus);
    const config = {...defaults,algorithm,cruiseAltitude:25};
    const options = missionOptions(f,config,[]);
    const result = checkLocalApproach(options);
    const high = result.legs[2];
    assert.equal(high.to[1],94);
    assert.equal(high.path.at(-3)[1],25);
    assert.ok(distance(high.path.at(-2),high.to)<60);
    f.accept(result,options);
    const obstacle=f.closure([]);
    assert.ok(obstacle);
    assert.ok(result.path.slice(1).some((p,i)=>!segmentClear(result.path[i],p,[obstacle],config.clearance)));
    const reroute=checkLocalApproach(missionOptions(f,config,[obstacle]));
    assert.notDeepEqual(reroute.path,result.path);
  }
});

test('the same nominal height can produce a left turn, right turn or an overflight',()=>{
  const options={bounds:{min:[-100,2,-70],max:[100,120,70]},ceiling:120,start:[-85,20,0],returnTo:[85,20,0],targets:[],cell:5,cruiseAltitude:20,clearance:2};
  for(const sign of [-1,1]){
    const result=checkLocalApproach({...options,obstacles:[{min:[-6,0,sign<0?-10:-70],max:[6,75,sign<0?70:10]}]});
    assert(result.path.every(p=>p[1]===20));
    assert(result.path.some(p=>sign*p[2]>12));
    assert(result.maneuvers.includes('bypass'));
  }
  const over=checkLocalApproach({...options,obstacles:[{min:[-6,0,-40],max:[6,22,40]}]});
  assert(over.maneuvers.includes('climb'));
  assert(over.maneuvers.includes('descend'));
  assert.equal(over.path.at(-1)[1],20);
  assert(over.path.filter(p=>p[1]===20).length>=4);
});

test('west campus changes strategy with altitude and waits to descend until clear of the stadium', () => {
  const flight=new Flight(undefined,presets.avoidance);
  const options=h=>missionOptions(flight,{...defaults,cruiseAltitude:h},[]);
  const direct=planMission(options(20));
  assert.ok(direct.found && direct.maneuvers.includes('bypass'));
  assert.ok(!direct.maneuvers.includes('climb'));
  const initial=options(25), route=planMission(initial);
  assert.ok(route.found && route.maneuvers.includes('bypass'));
  const crossing=route.maneuvers.indexOf('over');
  assert.ok(crossing>=0 && route.maneuvers.includes('descend'));
  const a=route.path[crossing], b=route.path[crossing+1];
  assert.equal(a[1],35);
  flight.accept(route,initial);
  flight.toggle();
  while(flight.running && flight.index<=crossing+1 && flight.elapsed<100){
    flight.step(.1);
    if(distance(flight.position,a)<distance(a,b)*.51 && distance(flight.position,b)<distance(a,b)*.51)break;
  }
  const here=[...flight.position], lowered=options(20);
  assert.equal(here[1],35);
  assert.ok(!segmentClear(here,[here[0],20,here[2]],lowered.obstacles,lowered.clearance));
  const result=planMission(lowered);
  assert.ok(result.found);
  assert.deepEqual(result.path[0],here);
  assert.equal(result.path[1][1],35);
  assert.ok(result.path.some(p=>p[1]===20));
  flight.accept(result,lowered);
  flight.toggle();
  flight.step(300);
  assert.equal(flight.phase,'complete');
  assert.deepEqual(flight.position,flight.end);
});
