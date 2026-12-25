import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { profileSamples } from '../drone/profile.js';
import { Flight, estimate, timestamp } from '../drone/mission.js';
import { planMission, segmentClear } from '../drone/planner.js';
import { defaults, dwellSeconds, home, missionOptions, permanent, stations } from '../drone/site.js';
import { bridgeOrigin, decode, subscribe } from '../drone/telemetry.js';

const targets = stations.map(s => s.point);
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≉ ${b}`);

function plan(flight, extra = [], config = defaults) {
  const options = missionOptions(flight, config, extra);
  assert.deepEqual(options.start, flight.position);
  assert.deepEqual(options.targets, targets.slice(flight.done));
  assert.deepEqual(options.returnTo, home);
  assert.deepEqual(options.obstacles, [...permanent, ...extra]);
  const result = planMission(options);
  assert.ok(result.found, result.reason);
  assert.deepEqual(result.legs.map(leg => leg.to), [...options.targets, home]);
  assert.ok(result.legs.at(-1).returning);
  assert.ok(result.minClearance >= config.clearance);
  for (let i = 1; i < result.path.length; ++i) {
    assert.ok(result.path[i][1] <= options.ceiling);
    assert.ok(segmentClear(result.path[i - 1], result.path[i], options.obstacles, config.clearance));
  }
  flight.accept(result, options);
  return result;
}

function checkReturn(flight) {
  assert.equal(flight.phase, 'complete');
  assert.equal(flight.running, false);
  assert.equal(flight.canPlay, false);
  assert.equal(flight.progress, 100);
  assert.equal(flight.done, targets.length);
  assert.deepEqual(flight.position, home);
  assert.deepEqual(flight.velocity, [0, 0, 0]);
  near(flight.travelled, flight.total);
}

for (const algorithm of ['astar', 'dijkstra', 'bfs']) {
  for (const clearance of [2, 4, 6]) {
    test(`campus round trip with ${algorithm}, ${clearance} m clearance`, () => {
      const stops = [];
      const flight = new Flight(() => {
        if (flight.phase === 'sampling' && flight.dwell === dwellSeconds) {
          stops.push([...flight.position]);
        }
      });
      const result = plan(flight, [], { ...defaults, algorithm, clearance });
      assert.equal(result.algorithm, algorithm);
      assert.equal(flight.phase, 'ready');
      flight.toggle();
      const expected = estimate(result);
      flight.step(expected + 5);
      checkReturn(flight);
      assert.deepEqual(stops, targets);
      near(flight.elapsed, expected, 1);
    });
  }
}

test('pausing freezes position, clock and dwell; a fresh flight resets the site', () => {
  const flight = new Flight();
  plan(flight);
  flight.toggle();
  flight.step(2);
  assert.ok(flight.progress > 0);
  flight.toggle();
  const snapshot = [...flight.position];
  flight.step(10);
  assert.equal(flight.phase, 'paused');
  near(flight.elapsed, 2);
  assert.deepEqual(flight.position, snapshot);
  assert.deepEqual(flight.velocity, [0, 0, 0]);
  flight.toggle();
  while (flight.running && flight.elapsed < 60 && !flight.dwell) flight.step(1 / 60);
  assert.equal(flight.phase, 'sampling');
  assert.equal(flight.dwell, dwellSeconds);
  flight.step(1);
  flight.toggle();
  flight.step(20);
  near(flight.dwell, dwellSeconds - 1);
  assert.equal(flight.done, 0);
  flight.toggle();
  assert.equal(flight.phase, 'sampling');
  flight.step(dwellSeconds - 1);
  assert.equal(flight.done, 1);
  assert.deepEqual(flight.position, targets[0]);
  assert.deepEqual(flight.velocity, [0, 0, 0]);
  assert.equal(timestamp(65.9), '01:05');

  const reset = new Flight();
  reset.toggle();
  reset.step(10);
  assert.equal(reset.phase, 'idle');
  assert.equal(reset.running, false);
  assert.equal(reset.total, 0);
  assert.equal(reset.progress, 0);
  assert.equal(reset.done, 0);
  assert.equal(reset.dwell, 0);
  assert.equal(timestamp(reset.elapsed), '00:00');
  assert.deepEqual(reset.position, home);
  assert.deepEqual(reset.path, []);
  assert.deepEqual(missionOptions(reset, defaults, []).obstacles, permanent);
});

test('a blocked route stops before collision and replans only unfinished stops', () => {
  const flight = new Flight();
  plan(flight);
  flight.toggle();
  while (flight.running && flight.elapsed < 60 && !flight.done) flight.step(.1);
  assert.equal(flight.done, 1);
  const obstacle = flight.closure([]);
  assert.ok(obstacle);
  for (const point of [home, flight.position, ...targets]) {
    assert.ok(segmentClear(point, point, [obstacle], defaults.clearance));
  }
  flight.options.obstacles.push(obstacle);
  flight.step(120);
  assert.equal(flight.phase, 'blocked');
  assert.equal(flight.running, false);
  assert.deepEqual(flight.velocity, [0, 0, 0]);
  assert.ok(segmentClear(flight.position, flight.position, [obstacle], defaults.clearance));
  assert.equal(flight.done, 1);
  const before = flight.travelled;
  const reroute = plan(flight, [obstacle]);
  assert.deepEqual(reroute.path[0], flight.position);
  assert.equal(flight.phase, 'paused');
  near(flight.total, before + reroute.length);
  flight.toggle();
  flight.step(120);
  checkReturn(flight);
  assert.equal(flight.closure([obstacle]), null);
});

test('replanning while sampling preserves the unfinished dwell and return leg', () => {
  const flight = new Flight();
  plan(flight);
  flight.toggle();
  while (flight.running && flight.elapsed < 120 && !(flight.dwell && flight.done === targets.length - 1)) {
    flight.step(.1);
  }
  assert.ok(flight.dwell > 0);
  flight.step(1);
  const remaining = flight.dwell;
  const obstacle = flight.closure([]);
  assert.ok(obstacle);
  plan(flight, [obstacle]);
  flight.toggle();
  assert.equal(flight.phase, 'sampling');
  assert.equal(flight.dwell, remaining);
  flight.step(remaining);
  assert.equal(flight.done, targets.length);
  assert.deepEqual(flight.position, targets.at(-1));
  const homeward = plan(flight, [obstacle]);
  assert.equal(homeward.legs.length, 1);
  flight.toggle();
  flight.step(120);
  checkReturn(flight);
});

test('an impossible plan cannot resume a previously valid path', () => {
  const flight = new Flight();
  plan(flight);
  const options = missionOptions(flight, defaults, [{ min: [-1, 0, 73], max: [1, 60, 75] }]);
  flight.accept(planMission(options), options);
  flight.toggle();
  assert.equal(flight.phase, 'failed');
  assert.equal(flight.canPlay, false);
  assert.deepEqual(flight.path, []);
});

test('bridge accepts only local HTTP origins', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const origin = 'http://' + host + ':8766';
    assert.equal(bridgeOrigin(origin + '/'), origin);
  }
  for (const invalid of [
    'localhost:8766', 'file:///tmp/', 'https://localhost', 'http://example.com',
    'http://127.0.0.1.example.org', 'http://user:pass@localhost', 'http://localhost:99999',
    'http://localhost/telemetry', 'http://localhost?query=1', 'http://localhost#fragment'
  ]) assert.throws(() => bridgeOrigin(invalid), Error, invalid);
});

const packet = {
  connected: true, source: 'mavlink', firmware: 'PX4', age_s: .12,
  position: [10, 20, -25], velocity: [1, 2, 3],
  attitude: { yaw: .9, pitch: -.2, roll: .3 }, battery: { remaining_pct: 0 }
};

test('telemetry distinguishes the two firmwares and demo; zero battery is meaningful', () => {
  for (const firmware of ['PX4', 'ArduPilot']) {
    const live = decode({ ...packet, firmware });
    assert.ok(live.live && !live.demo);
    assert.equal(live.label, firmware);
    assert.deepEqual(live.position, packet.position);
    assert.deepEqual(live.velocity, packet.velocity);
    assert.equal(live.heading, -.9);
    assert.equal(live.pitch, -.2);
    assert.equal(live.roll, .3);
    assert.equal(live.battery, 0);
  }
  assert.equal(decode({ ...packet, source: 'demo' }).label, 'BRIDGE DEMO');
  assert.equal(decode({ ...packet, firmware: 'unknown' }).label, 'MAVLink');
});

test('invalid position or stale data suppresses live state; optional fields degrade independently', () => {
  for (const invalid of [
    null, {}, { status: 'constructor' }, { status: '__proto__' },
    { ...packet, connected: false, status: 'stale_heartbeat' },
    ...[-1, null, '0.1', 4, NaN].map(age_s => ({ ...packet, age_s })),
    ...[null, [1, 2], [1, null, 3], [1, 2, Infinity], ['1', 2, 3]].map(position => ({ ...packet, position }))
  ]) {
    const stale = decode(invalid);
    assert.equal(stale.live, false);
    assert.equal(stale.label, 'LINK STALE');
    assert.equal(typeof stale.message, 'string');
  }
  for (const remaining_pct of [null, -1, 101, '75', NaN]) {
    const partial = decode({ ...packet, velocity: [1, NaN, 3], attitude: {}, battery: { remaining_pct } });
    assert.equal(partial.live, true);
    assert.equal(partial.velocity, null);
    assert.equal(partial.heading, null);
    assert.equal(partial.battery, null);
  }
});

test('a late response cannot revive a disconnected telemetry session', async t => {
  const received = [], requests = [];
  t.mock.method(globalThis, 'fetch', (url, options) =>
    new Promise(resolve => requests.push({ url, options, resolve })));
  const origin = 'http://127.0.0.1:8766';
  const close = subscribe(origin, data => received.push(data));
  close();
  assert.equal(requests[0].url, origin + '/telemetry');
  assert.equal(requests[0].options.signal.aborted, true);
  requests[0].resolve({ ok: true, json: async () => packet });
  await setImmediate();
  assert.deepEqual(received, []);
  const disconnect = subscribe(origin, data => received.push(data));
  try {
    requests[1].resolve({ ok: false });
    await setImmediate();
    assert.equal(received.length, 1);
    assert.equal(received[0].label, 'LINK LOST');
  } finally {
    disconnect();
  }
});



test('one-way height profile uses 3D arc length and the highest intersected building',()=>{
  const path=[[0,32,0],[0,62,0],[40,62,0]];
  const blocks=[{min:[18,0,-2],max:[22,31,2]},{min:[20,0,0],max:[28,46,4]},{min:[12,0,1],max:[24,68,6]}];
  const {terrain,line}=profileSamples(path,blocks,7);
  assert.deepEqual(terrain,[0,0,0,0,0,46,0,0]);
  assert.deepEqual(line,[[0,32],[3/7,62],[1,62]]);
});

test('a custom open route with a stop finishes at the independent endpoint',()=>{
  const route={start:[-540,110,-380],end:[519,89,368],stations:[stations[1]]};
  const updates=[];
  const flight=new Flight(msg=>updates.push(msg),route);
  const options=missionOptions(flight,defaults,[]);
  const result=planMission(options);
  assert(result.found);
  flight.accept(result,options);
  flight.toggle();flight.step(1000);
  assert.equal(flight.done,1);
  assert.deepEqual(flight.position,route.end);
  assert.equal(flight.phase,'complete');
  assert.equal(flight.progress,100);
  assert.match(updates.at(-1),/抵达终点/);
});
