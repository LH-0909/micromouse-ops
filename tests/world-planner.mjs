// Run from the project root with node --test tests/world-planner.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {plan, explore} from '../world/planner.js';

const node = (id, x, y, z) => ({id, x, y, z});
const road = (id, a, b, speed) => ({id, a, b, speed});
// Two levels share an XY position. Each 30 m ramp rises or falls 40 m.
const bridge = {
  nodes: [node('s', 0, 0, 0), node('u', 30, 0, 40), node('j', 30, 0, 0), node('g', 60, 0, 0)],
  edges: [
    road('su', 's', 'u', 72), road('ug', 'u', 'g', 72),
    road('sj', 's', 'j', 18), road('jg', 'j', 'g', 18)
  ]
};
const trip = {start: 's', goal: 'g'};

test('三维距离、速度换算与最快、最短两种目标', () => {
  for (const algorithm of ['astar', 'dijkstra']) {
    const fastest = plan(bridge, {...trip, algorithm});
    assert.equal(fastest.found, true);
    assert.deepEqual(fastest.path, ['s', 'u', 'g']);
    assert.deepEqual(fastest.edges, ['su', 'ug']);
    assert.equal(fastest.distance, 100);
    assert.equal(fastest.seconds, 5);
    assert.deepEqual(fastest.expanded, ['s', 'u', 'g']);
    const shortest = plan(bridge, {...trip, algorithm, metric: 'distance'});
    assert.deepEqual(shortest.path, ['s', 'j', 'g']);
    assert.equal(shortest.distance, 60);
    assert.equal(shortest.seconds, 12);
  }
});

test('拥堵改变时间代价，封路双向生效，平行道路保留路段 ID', () => {
  assert.deepEqual(plan(bridge, {...trip, congestion: {su: .2}}).edges, ['sj', 'jg']);
  assert.equal(plan(bridge, {...trip, metric: 'distance', congestion: {sj: .5}}).seconds, 18);
  assert.deepEqual(plan(bridge, {start: 'g', goal: 's', blocked: ['su']}).edges, ['jg', 'sj']);
  const parallel = {...bridge, edges: bridge.edges.concat(road('fast', 's', 'j', 90))};
  assert.deepEqual(plan(parallel, {...trip, goal: 'j'}).edges, ['fast']);
  assert.deepEqual(plan(parallel, {...trip, goal: 'j', blocked: ['fast']}).edges, ['sj']);
});

test('单行路仅允许顺向通行，探索遇到单向死路保留实际行程', () => {
  const graph = {...bridge, edges: bridge.edges.map(edge => ({...edge, oneway: edge.id === 'su'}))};
  assert.deepEqual(plan(graph, trip).path, ['s', 'u', 'g']);
  assert.deepEqual(plan(graph, {start: 'g', goal: 's'}).path, ['g', 'j', 's']);
  const run = explore(graph, {...trip, blocked: ['ug']});
  assert.equal(run.found, false);
  assert.deepEqual(run.path, ['s', 'u']);
  assert.deepEqual(run.discoveries, [{index: 1, edge: 'ug', plan: []}]);
});

test('因特拉肯路网覆盖 12 个互通地标，跨河路径无逆行，途中封路可重算', () => {
  const file = new URL('../world/geo/interlaken-roads.json', import.meta.url);
  const {nodes, edges, sites} = JSON.parse(readFileSync(file, 'utf8'));
  // Isolate the road network from changes in the terrain by using a flat datum.
  const graph = {nodes: nodes.map(n => ({...n, z: 0})), edges};
  const roads = new Map(edges.map(edge => [edge.id, edge]));
  assert.equal(roads.size, edges.length);
  assert.ok(nodes.every(n => n.x >= 2628600 && n.x <= 2635600 && n.y >= 1168600 && n.y <= 1173200));
  assert.equal(sites.length, 12);
  assert.ok(edges.some(edge => edge.oneway));
  const start = sites[0].id, goal = sites[1].id;
  for (const {id} of sites.slice(1)) {
    // Together these paths establish all ordered pairs by transitivity.
    assert.ok(plan(graph, {start, goal: id}).found);
    assert.ok(plan(graph, {start: id, goal: start}).found);
  }
  for (const metric of ['time', 'distance']) {
    const route = plan(graph, {start, goal, metric});
    const reference = plan(graph, {start, goal, metric, algorithm: 'dijkstra'});
    const field = metric === 'time' ? 'seconds' : 'distance';
    assert.ok(Math.abs(route[field] - reference[field]) < 1e-8);
    assert.ok(route.distance > 3000 && route.distance < 3500);
    for (const [i, id] of route.edges.entries()) {
      const {a, b, oneway} = roads.get(id);
      assert.ok(route.path[i] === a && route.path[i+1] === b ||
                !oneway && route.path[i] === b && route.path[i+1] === a);
    }
  }
  const closed = '308645219-1';
  const run = explore(graph, {start, goal, blocked: [closed]});
  assert.ok(run.found);
  assert.equal(run.replans, 1);
  assert.ok(run.discoveries[0].index > 0);
  assert.ok(!run.edges.includes(closed));
});

test('发现高架封路后原路折返，不能跳到正下方的地面路段', () => {
  const opts = {...trip, blocked: ['ug']};
  assert.deepEqual(plan(bridge, opts).path, ['s', 'j', 'g']);
  const run = explore(bridge, opts);
  assert.equal(run.found, true);
  assert.deepEqual(run.path, ['s', 'u', 's', 'j', 'g']);
  assert.deepEqual(run.edges, ['su', 'su', 'sj', 'jg']);
  assert.equal(run.seconds, 17);
  assert.equal(run.distance, 160);
  assert.equal(run.replans, 1);
  assert.deepEqual(run.discoveries, [{index: 1, edge: 'ug', plan: ['u', 's', 'j', 'g']}]);
  assert.deepEqual(run.known, ['su', 'sj', 'ug', 'jg']);
});

test('无解时全图规划返回空路径，探索保留累计轨迹和多次探测', () => {
  const opts = {...trip, blocked: ['ug', 'jg']};
  const full = plan(bridge, opts);
  assert.equal(full.found, false);
  assert.deepEqual(full.path, []);
  assert.deepEqual(full.edges, []);
  const run = explore(bridge, opts);
  assert.equal(run.found, false);
  assert.deepEqual(run.path, ['s', 'u', 's', 'j']);
  assert.deepEqual(run.edges, ['su', 'su', 'sj']);
  assert.equal(run.distance, 130);
  assert.equal(run.seconds, 11);
  assert.equal(run.replans, 2);
  assert.deepEqual(run.discoveries[1], {index: 3, edge: 'jg', plan: []});
});

test('同一路口发现多处封闭只重算一次，未知区域保持未探测', () => {
  const run = explore(bridge, {...trip, blocked: ['su', 'sj', 'ug']});
  assert.equal(run.found, false);
  assert.equal(run.replans, 1);
  assert.deepEqual(run.path, ['s']);
  assert.deepEqual(run.known, ['su', 'sj']);
  assert.deepEqual(run.discoveries, [
    {index: 0, edge: 'su', plan: []},
    {index: 0, edge: 'sj', plan: []}
  ]);
});

test('起终点相同与孤立点均可处理', () => {
  const graph = {...bridge, nodes: bridge.nodes.concat(node('x', 0, 0, 0))};
  for (const solver of [plan, explore]) {
    const stay = solver(graph, {start: 'x', goal: 'x'});
    assert.equal(stay.found, true);
    assert.deepEqual(stay.path, ['x']);
    assert.equal(stay.distance, 0);
    assert.equal(stay.seconds, 0);
    assert.equal(solver(graph, {start: 's', goal: 'x'}).found, false);
  }
});

test('输入异常可诊断', () => {
  assert.throws(() => plan(bridge, {...trip, goal: 'missing'}), /终点/);
  assert.throws(() => plan(bridge, {...trip, congestion: {su: 0}}), /系数/);
  assert.throws(() => plan(bridge, {...trip, congestion: {su: 2}}), /系数/);
  assert.throws(() => plan({...bridge, edges: [road('x', 's', 'j', 0)]}, trip), /车速/);
  assert.throws(() => plan({...bridge, nodes: bridge.nodes.concat(node('q', 0, 0, NaN))}, trip), /坐标/);
});

// Use an independent Floyd–Warshall reference for every pair of nodes.
function oracle({nodes, edges}, {metric, congestion, blocked}) {
  const n = nodes.length;
  const cost = Array.from({length: n}, (_, i) => Array.from({length: n}, (_, j) => i === j ? 0 : Infinity));
  for (const {id, a, b, speed} of edges) {
    if (blocked.includes(id)) continue;
    const u = nodes[a], v = nodes[b];
    const d = Math.sqrt((u.x-v.x)**2 + (u.y-v.y)**2 + (u.z-v.z)**2);
    const value = metric === 'distance' ? d : d / ((congestion[id] ?? 1) * speed / 3.6);
    cost[a][b] = cost[b][a] = Math.min(cost[a][b], value);
  }
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) cost[i][j] = Math.min(cost[i][j], cost[i][k] + cost[k][j]);
    }
  }
  return cost;
}

test('随机三维路网全点对对照 Floyd–Warshall，检查最优性和探索通行性', () => {
  let seed = 47;
  const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 2**32);
  for (let trial = 0; trial < 12; trial++) {
    const nodes = Array.from({length: 9}, (_, i) => node(String(i), random()*600, random()*600, random()*120));
    const edges = [], congestion = {}, blocked = [];
    for (const a of nodes) for (const b of nodes) {
      if (a.id >= b.id || random() > .38) continue;
      const id = 'e' + edges.length;
      edges.push(road(id, a.id, b.id, 10 + random()*90));
      if (random() < .23) blocked.push(id);
      else if (random() < .25) congestion[id] = .1 + random()*.8;
    }
    const graph = {nodes, edges};
    for (const metric of ['time', 'distance']) {
      const best = oracle(graph, {metric, congestion, blocked});
      for (const {id: start} of nodes) for (const {id: goal} of nodes) {
        const options = {start, goal, metric, blocked, congestion};
        const expected = best[start][goal];
        for (const algorithm of ['astar', 'dijkstra']) {
          const route = plan(graph, {...options, algorithm});
          assert.equal(route.found, Number.isFinite(expected));
          if (route.found) {
            const cost = metric === 'time' ? route.seconds : route.distance;
            assert.ok(Math.abs(expected - cost) < 1e-8);
          }
        }
        const run = explore(graph, options);
        assert.equal(run.found, Number.isFinite(expected));
        assert.equal(run.path.length, run.edges.length + 1);
        assert.equal(run.path[0], start);
        if (run.found) assert.equal(run.path.at(-1), goal);
        for (const [i, id] of run.edges.entries()) {
          const {a, b} = edges.find(edge => edge.id === id);
          assert.ok(!blocked.includes(id));
          assert.deepEqual([a, b].sort(), [run.path[i], run.path[i+1]].sort());
        }
        for (const event of run.discoveries) {
          const {a, b} = edges.find(edge => edge.id === event.edge);
          assert.ok(blocked.includes(event.edge));
          assert.equal(event.index, run.path.findIndex(id => id === a || id === b));
        }
      }
    }
  }
});
