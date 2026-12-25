/**
 * 三维路网。节点 {id, x, y, z} 的坐标以米为单位，z 为高度。
 * 边 {id, a, b, speed} 的 speed 以 km/h 为单位。默认双向，
 * oneway: true 表示单行路，仅允许从 a 到 b，探索也只探测可驶入的路段。
 * 仅通过明确声明的边通行，因此立交上下层即使投影重叠也不会互通。
 */
const length3D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function prepare({nodes, edges}, {
  start, goal, algorithm = 'astar', metric = 'time', blocked = [], congestion = {}, traffic = {}
}) {
  if (!['astar','dijkstra','bfs','dfs','manhattan','jump','jps','theta','cost'].includes(algorithm)) throw new Error('未知的路径规划算法');
  if (!['time', 'distance'].includes(metric)) throw new Error('未知的规划目标');
  const points = new Map(), links = new Map(), roads = new Map();
  for (const node of nodes) {
    if (node.id == null || points.has(node.id) || ![node.x, node.y, node.z].every(Number.isFinite)) {
      throw new Error('节点 ID 重复、缺失或三维坐标无效');
    }
    points.set(node.id, node);
    links.set(node.id, []);
  }
  if (!points.has(start) || !points.has(goal)) throw new Error('路网中不存在指定的起点或终点');
  let maxSpeed = 0;
  for (const {id, a, b, speed, oneway} of edges) {
    if (id == null || roads.has(id) || !points.has(a) || !points.has(b)) {
      throw new Error('路段 ID 重复、缺失或端点无效');
    }
    const factor = Object.hasOwn(congestion, id) ? congestion[id] : 1;
    if (!Number.isFinite(speed) || speed <= 0 ||
        !Number.isFinite(factor) || factor <= 0 || factor > 1) {
      throw new Error('车速必须为正数，拥堵速度系数应大于 0 且不超过 1');
    }
    const distance = length3D(points.get(a), points.get(b));
    const slope=Math.abs(points.get(a).z-points.get(b).z)/(distance||1);
    function directed(from,to){
      const ratio=traffic[id+'@'+from]??1;
      if(!Number.isFinite(ratio)||ratio<=0||ratio>1)throw Error('无效的方向路况系数');
      const scale=factor*ratio,seconds=distance*3.6/(speed*scale);
      const cost=(metric==='time'?seconds:distance)*(algorithm==='cost'?1+3*slope+(1-scale)*3:1);
      const road={id,distance,seconds,cost};
      links.get(from).push({to,road});
      return road;
    }
    roads.set(id,{a,forward:directed(a,b),reverse:oneway?null:directed(b,a)});
    maxSpeed = Math.max(maxSpeed, speed);
  }
  // 三维直线距离满足三角不等式。以全网最高限速换算时间，
  // 每条边的实际耗时都不小于这个下界，封路和减速也保持一致性。
  const target = points.get(goal);
  const scale = metric === 'time' ? 3.6 / (maxSpeed || 1) : 1;
  const h = id=>{
    if(algorithm==='dijkstra')return 0;
    const p=points.get(id);
    if(algorithm==='manhattan')return scale*(Math.abs(p.x-target.x)+Math.abs(p.y-target.y)+Math.abs(p.z-target.z))/Math.sqrt(3);
    return length3D(p,target)*scale;
  };
  return {start,goal,roads,links,blocked:new Set(blocked),h,algorithm,points};
}

// 等优先级按入队顺序处理，使相同路网可重复演示。
class MinQueue {
  items = [];
  sequence = 0;
  before(a, b) {
    return a.f < b.f || (a.f === b.f && a.order < b.order);
  }
  push(id, g, f) {
    const item = {id, g, f, order: this.sequence++};
    const heap = this.items;
    let i = heap.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.before(item, heap[parent])) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = item;
  }
  pop() {
    const heap = this.items, root = heap[0], last = heap.pop();
    if (!heap.length) return root;
    let i = 0;
    while (2 * i + 1 < heap.length) {
      let child = 2 * i + 1;
      if (child + 1 < heap.length && this.before(heap[child + 1], heap[child])) child++;
      if (!this.before(heap[child], last)) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
    return root;
  }
}

function search({links,goal,h,algorithm,points},from,blocked,expanded,observe){
  const scores=new Map([[from,0]]),prev=new Map(),heap=new MinQueue();
  const simple=['bfs','dfs'].includes(algorithm),todo=[from];
  let head=0;
  heap.push(from,0,h(from));
  while(simple?head<todo.length:heap.items.length){
    const {id,g}=simple?{id:algorithm==='dfs'?todo.pop():todo[head++],g:0}:heap.pop();
    if(!simple && scores.get(id)!==g)continue;
    expanded.push(id);
    if(observe){
      const link=prev.get(id);
      observe(id,link?.parent,link?.steps.map(step=>step.to)??[]);
    }
    if(id===goal){
      const path=[goal],edges=[];
      let cur=goal;
      while(cur!==from){
        const p=prev.get(cur);
        for(let k=p.steps.length-1;k>=0;k--){edges.push(p.steps[k].road.id);path.push(k?p.steps[k-1].to:p.parent)}
        cur=p.parent;
      }
      return {path:path.reverse(),edges:edges.reverse()};
    }
    for(const step of links.get(id)){
      if(blocked.has(step.road.id))continue;
      let parent=id,steps=[step],to=step.to,cost=g+step.road.cost;
      if(simple){
        if(scores.has(to))continue;
        todo.push(to);
      }else if(algorithm==='jump'||algorithm==='jps'){
        // Road graph adaptation: collapse forced corridors, never jump over a branch.
        const seen=new Set([id]); let last=id;
        while(to!==goal&&!seen.has(to)){
          const choices=links.get(to).filter(x=>x.to!==last&&!blocked.has(x.road.id));
          if(choices.length!==1)break;
          const next=choices[0],a=points.get(last),b=points.get(to),c=points.get(next.to);
          if(algorithm==='jps'&&length3D(a,b)+length3D(b,c)-length3D(a,c)>.0001)break;
          seen.add(to);last=to;to=next.to;steps.push(next);cost+=next.road.cost;
        }
        if(seen.has(to))continue;
      }else if(algorithm==='theta'&&prev.has(id)){
        // A direct connection must be a legal graph edge, even with line of sight.
        const root=prev.get(id).parent;
        const direct=links.get(root).find(x=>x.to===to&&!blocked.has(x.road.id));
        if(direct&&scores.get(root)+direct.road.cost<=cost){
          parent=root;steps=[direct];cost=scores.get(root)+direct.road.cost;
        }
      }
      if(cost>=(scores.get(to)??Infinity))continue;
      prev.set(to,{parent,steps});scores.set(to,cost);
      if(!simple)heap.push(to,cost,cost+h(to));
    }
  }
  return {path:[],edges:[]};
}

function result(network, path, edges, expanded) {
  let distance = 0, seconds = 0;
  for (const [i,id] of edges.entries()) {
    const pair=network.roads.get(id);
    const road=path[i]===pair.a?pair.forward:pair.reverse;
    distance += road.distance;
    seconds += road.seconds;
  }
  return {found: path.at(-1) === network.goal, path, edges, distance, seconds, expanded};
}

/**
 * 已知路况规划。选项包括 start、goal、algorithm（astar 或 dijkstra）、
 * metric（time 或 distance）、blocked（封闭路段 ID 数组）及
 * congestion（路段 ID 到通行速度比例的映射，取值范围 (0, 1]）。
 * 输出路径、边和扩展节点的 ID 序列，以及距离（米）和耗时（秒）。
 * 无路可走时 found 为 false，路径和边为空数组。
 */
export function plan(graph, options) {
  const network = prepare(graph, options), expanded = [];
  const {path, edges} = search(network, network.start, network.blocked, expanded,options.observe);
  return result(network, path, edges, expanded);
}

/**
 * 探索时已知路网拓扑与限速、拥堵，仅封路信息未知。起步先假定所有道路
 * 可用，在访问节点时探测其相邻路段并合并新发现的封路，重算余程。
 * path 和 edges 记录实际行程，允许折返，无解时保留走过的部分。
 * known 为累计探测的路段 ID；discoveries 中 index 是发现位置在实际
 * path 中的下标，plan 是从该位置重算的余程。expanded 汇总各次搜索。
 */
export function explore(graph, options) {
  const network = prepare(graph, options);
  const known = new Set(), closed = new Set(), discoveries = [], expanded = [];
  const path = [network.start], edges = [];
  let route = search(network, network.start, closed, expanded);
  let cursor = 0, replans = 0;
  while (true) {
    const here = path.at(-1), detected = [];
    for (const {road} of network.links.get(here)) {
      if (known.has(road.id)) continue;
      known.add(road.id);
      if (network.blocked.has(road.id)) {
        closed.add(road.id);
        detected.push(road.id);
      }
    }
    if (detected.length) {
      if (here !== network.goal) {
        route = search(network, here, closed, expanded);
        cursor = 0;
        replans++;
      }
      const remaining = route.path.slice(cursor);
      for (const edge of detected) discoveries.push({index: path.length - 1, edge, plan: remaining});
    }
    if (here === network.goal || !route.path.length) break;
    edges.push(route.edges[cursor]);
    path.push(route.path[++cursor]);
  }
  return {...result(network, path, edges, expanded), discoveries, known: [...known], replans};
}
