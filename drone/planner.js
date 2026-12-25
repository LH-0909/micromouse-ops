// Browser-native 3D mission planner. Coordinates are [x, y, z] in metres.
const DEFAULT_BOUNDS = { min: [-100, 2, -90], max: [100, 60, 90] };
const EPS = 1e-9;
const pointOK = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const distance = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
const manhattan = (a, b) => Math.abs(a[0]-b[0]) + Math.abs(a[1]-b[1]) + Math.abs(a[2]-b[2]);
const equal = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < EPS);
const now = () => globalThis.performance?.now() ?? Date.now();
const boxesOK = boxes => Array.isArray(boxes) && boxes.every(b => b && pointOK(b.min) && pointOK(b.max) && b.min.every((v, i) => v <= b.max[i]));

function intersects(a, b, box, padding) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i], min = box.min[i] - padding, max = box.max[i] + padding;
    if (Math.abs(d) < EPS) {
      if (a[i] < min || a[i] > max) return false;
    } else {
      let t0 = (min - a[i]) / d, t1 = (max - a[i]) / d;
      if (t0 > t1) [t0, t1] = [t1, t0];
      lo = Math.max(lo, t0); hi = Math.min(hi, t1);
      if (lo > hi + EPS) return false;
    }
  }
  return true;
}

/** Inclusive slab test against AABBs expanded by the aircraft clearance.
 * Touching an inflated obstacle is blocked. The flat ground is y=0.
 * This predicate is also suitable for checking movement against live obstacles.
 */
export function segmentClear(a, b, obstacles = [], clearance = 2) {
  if (!pointOK(a) || !pointOK(b) || !boxesOK(obstacles) || !Number.isFinite(clearance) || clearance < 0) return false;
  return Math.min(a[1], b[1]) >= clearance && !obstacles.some(box => intersects(a, b, box, clearance));
}

class MinHeap {
  data = [];
  before(a,b) {
    return a.f < b.f || (a.f === b.f && a.g > b.g);
  }
  push(entry) {
    const a = this.data; let i = a.length; a.push(entry);
    while (i) { const p = (i - 1) >> 1; if (!this.before(entry,a[p])) break; a[i] = a[p]; i = p; }
    a[i] = entry;
  }
  pop() {
    const a = this.data, first = a[0], last = a.pop();
    if (a.length) {
      let i = 0;
      while (i * 2 + 1 < a.length) {
        let c = i * 2 + 1;
        if (c + 1 < a.length && this.before(a[c+1],a[c])) c++;
        if (!this.before(a[c],last)) break;
        a[i] = a[c]; i = c;
      }
      a[i] = last;
    }
    return first;
  }
}

// Exact Euclidean segment/AABB distance: each interval between slab crossings
// has a quadratic squared distance; inspect its endpoints and stationary point.
function segmentBoxDistance(a, b, box) {
  const cuts = [0, 1], delta = b.map((v, i) => v - a[i]);
  for (let i = 0; i < 3; i++) if (delta[i]) for (const v of [box.min[i], box.max[i]]) {
    const t = (v - a[i]) / delta[i]; if (t > 0 && t < 1) cuts.push(t);
  }
  cuts.sort((x, y) => x - y);
  let best = Infinity;
  const evaluate = t => {
    let sum = 0;
    for (let i = 0; i < 3; i++) { const v = a[i] + delta[i] * t; sum += Math.max(box.min[i] - v, 0, v - box.max[i]) ** 2; }
    best = Math.min(best, sum);
  };
  for (let j = 1; j < cuts.length; j++) {
    const lo = cuts[j - 1], hi = cuts[j], mid = (lo + hi) / 2;
    let aa = 0, ab = 0;
    for (let i = 0; i < 3; i++) {
      const v = a[i] + delta[i] * mid;
      const edge = v < box.min[i] ? box.min[i] : v > box.max[i] ? box.max[i] : null;
      if (edge !== null) { aa += delta[i] ** 2; ab += delta[i] * (a[i] - edge); }
    }
    evaluate(lo); evaluate(hi);
    if (aa) evaluate(Math.max(lo, Math.min(hi, -ab / aa)));
  }
  return Math.sqrt(best);
}

// Inclusive coordinate range covered by a padded AABB on a (possibly
// truncated) grid axis. An empty range can still cut the edge between cells.
function overlap(axis, low, high) {
  let i=0, j=axis.length-1;
  while (i<axis.length && axis[i]<low) ++i;
  while (j>=0 && axis[j]>high) --j;
  return [i,j];
}

// One byte per grid node. Each bit names a legal outgoing axis edge. Rasterise
// whole edges, not just occupied vertices: a thin wall can fit between vertices.
function makeGrid(min,max,sizes,cell,obstacles,clearance,riskAware) {
  const [nx,ny,nz]=sizes, slab=nx*ny, count=slab*nz;
  const axes=sizes.map((n,i)=>Float64Array.from({length:n},(_,k)=>Math.min(max[i],min[i]+cell*k)));
  const [xs,ys,zs]=axes;
  const stride=[1,-1,nx,-nx,slab,-slab];
  const edges=new Uint8Array(count);
  const risk=riskAware?new Float32Array(count):null;
  const key=(x,y,z)=>x+nx*y+slab*z;
  const point=id=>[xs[id%nx],ys[Math.floor(id/nx)%ny],zs[Math.floor(id/slab)]];
  for(let id=0,z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    edges[id++]=(x+1<nx?1:0)|(x?2:0)|(y+1<ny?4:0)|(y?8:0)|(z+1<nz?16:0)|(z?32:0);
  }
  for(const {min:lo,max:hi} of obstacles){
    const span=pad=>axes.map((a,i)=>overlap(a,lo[i]-pad,hi[i]+pad));
    const spans=span(clearance);
    for(let axis=0;axis<3;axis++){
      const [[x0,x1],[y0,y1],[z0,z1]]=spans.map(([a,b],i)=>
        i===axis?[Math.max(0,a-1), Math.min(sizes[i]-2,b)]:[a,b]);
      const dir=axis*2, delta=stride[dir];
      for(let z=z0;z<=z1;z++)for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const id=key(x,y,z);
        edges[id]&=~(1<<dir);
        edges[id+delta]&=~(2<<dir);
      }
    }
    if(risk){
      // Additional graded cost out to two cells beyond the hard clearance.
      const band=2*cell;
      const [[x0,x1],[y0,y1],[z0,z1]]=span(clearance+band);
      for(let z=z0;z<=z1;z++)for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const id=key(x,y,z);
        const gap=Math.max(lo[0]-xs[x],xs[x]-hi[0],lo[1]-ys[y],ys[y]-hi[1],lo[2]-zs[z],zs[z]-hi[2],clearance)-clearance;
        risk[id]=Math.max(risk[id],1-gap/band);
      }
    }
  }
  function riskAt(p) {
    const nearest=(v,i)=>Math.min(sizes[i]-1,Math.max(0,Math.round((v-min[i])/cell)));
    return risk[key(nearest(p[0],0),nearest(p[1],1),nearest(p[2],2))];
  }
  function step(id,d) {return edges[id]&(1<<d)?id+stride[d]:-1;}
  return {key,point,step,stride,edges,risk,riskAt,count};
}

// A straight corridor is compressed only up to a branch, turn or destination.
function corridor(grid,from,d,goals){
  let id=grid.step(from,d);
  const forward=1<<d, axial=3<<(d&~1);
  while(id>=0 && !goals[id] && (grid.edges[id]&forward) && !(grid.edges[id]&~axial))id+=grid.stride[d];
  return id;
}

// Six-connected jump point search, with the canonical axis order X -> Y -> Z.
// A turn to an earlier axis is forced when the alternative two-edge route is
// blocked. Querying both edges makes this work for sub-cell obstacles as well.
function makeJumps({step,stride,count},goals) {
  const memo=new Int32Array(count*6).fill(-2);
  function forced(id,d,side){
    if(step(id,side)<0)return false;
    const alternate=step(id-stride[d],side);
    return alternate<0||step(alternate,d)<0;
  }
  function ray(from,d){
    let p=from,hit=-1;
    // Each recursive probe moves to a later axis. Depth is at most three.
    scan:while(true){
      const known=memo[p*6+d];
      if(known!==-2){hit=known;break;}
      const n=step(p,d);
      if(n<0)break;
      p=n;
      if(goals[p]){hit=p;break;}
      for(let side=0;side<6;side++){
        if((side>>1)===(d>>1))continue;
        if(side<d?forced(p,d,side):ray(p,side)>=0){hit=p;break scan;}
      }
    }
    for(let i=from;i!==p;i+=stride[d])memo[i*6+d]=hit;
    return hit;
  }
  return (id,d,last)=>{
    if(last!==6 && (d===(last^1)||((d>>1)<(last>>1)&&!forced(id,last,d))))return -1;
    return ray(id,d);
  };
}

// LOS queries dominate Theta* on a large site. Split obstacle bounds once,
// then reject whole subtrees that cannot touch a proposed segment.
function visibility(boxes,padding) {
  if(boxes.length<=12)return (a,b)=>!boxes.some(box=>intersects(a,b,box,padding));
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const box of boxes)for(let i=0;i<3;i++){
    min[i]=Math.min(min[i],box.min[i]); max[i]=Math.max(max[i],box.max[i]);
  }
  const bounds={min,max};
  const span=max.map((v,i)=>v-min[i]),axis=span.indexOf(Math.max(...span));
  const split=Math.floor(boxes.length/2);
  const centre=b=>b.min[axis]+b.max[axis];
  const ordered=boxes.slice().sort((a,b)=>centre(a)-centre(b));
  const left=visibility(ordered.slice(0,split),padding),right=visibility(ordered.slice(split),padding);
  return (a,b)=>!intersects(a,b,bounds,padding)||(left(a,b)&&right(a,b));
}

function simplify(path,clear,objective) {
  const result=[path[0]];
  const costs=[0];
  if(objective)for(let i=1;i<path.length;i++)costs.push(costs[i-1]+objective(path[i-1],path[i]));
  for(let i=0;i<path.length-1;){
    // Bound the lookahead on a long DFS trace. Keep any preference for a
    // safer or more altitude-efficient detour when shortcutting the trace.
    let j=Math.min(path.length-1,i+512);
    while(j>i+1){
      if(clear(path[i],path[j]) && (!objective || objective(path[i],path[j])<=costs[j]-costs[i]+EPS))break;
      j--;
    }
    result.push(path[j]);i=j;
  }
  return result;
}

/** Route through the ordered inspection points, then to returnTo. The terminal
 * leg is always marked returning (no dwell), even for a one-way mission.
 * Bounds and obstacles use [east, up, south] in metres. */
export function planMission(options = {}) {
  const { start, targets, obstacles = [], algorithm = 'astar', clearance = 2,
    ceiling = 60, preferredAltitude = 18, cruiseAltitude = null, cell = 4, bounds = DEFAULT_BOUNDS, maxNodes = 100000, returnTo = start } = options ?? {};
  const began = now();
  const result = { found: false, path: [], searchPath: [], legs: [], expanded: 0,
    maneuvers:[], ms: 0, length: 0, searchLength: 0, minClearance: null, reason: '', algorithm };
  const finish = reason => {
    result.reason = reason;
    result.ms = now() - began;
    if (!result.found) {
      result.maneuvers = [];
      result.path = [];
      result.searchPath = [];
      result.length = result.searchLength = 0;
    }
    return result;
  };
  const method=algorithm==='astar'?'euclidean':algorithm;
  if (!['manhattan','euclidean','bfs','dijkstra','cost','jump','jps','theta','dfs'].includes(method)) return finish('invalid_algorithm');
  if (!pointOK(start) || !pointOK(returnTo) || !Array.isArray(targets) || !targets.every(pointOK) || !boxesOK(obstacles) ||
      !bounds || !pointOK(bounds.min) || !pointOK(bounds.max) || !bounds.min.every((v, i) => v < bounds.max[i]) ||
      !Number.isFinite(clearance) || clearance < 0 || !Number.isFinite(ceiling) || ceiling <= 0 ||
      !Number.isFinite(preferredAltitude) || preferredAltitude < 0 || !Number.isFinite(cell) || cell <= 0 ||
      !Number.isSafeInteger(maxNodes) || maxNodes < 1 || targets.length > 256) return finish('invalid_input');
  const min = [...bounds.min], max = [...bounds.max];
  min[1] = Math.max(min[1], clearance); max[1] = Math.min(max[1], ceiling);
  const inside = p => p.every((v, i) => v >= min[i] && v <= max[i]);
  const visible=visibility(obstacles,clearance);
  const clear = (a, b) => Math.min(a[1], b[1]) >= clearance && visible(a,b);
  if (min[1] > max[1]) return finish('invalid_bounds');
  const destinations = [start, ...targets, returnTo];
  if (!destinations.every(inside)) return finish('point_out_of_bounds');
  if (!destinations.every(p => clear(p, p))) return finish('point_in_obstacle');
  // Use the requested cruise height as the first layer of a full 3D graph.
  // Keep all climb layers up to the ceiling. A route may turn in either
  // horizontal direction or climb temporarily before returning to cruise.
  const cruising = cruiseAltitude !== null;
  if (cruising && (!Number.isInteger(cruiseAltitude) || cruiseAltitude < Math.max(min[1],10) ||
      cruiseAltitude > Math.min(max[1],120))) return finish('invalid_cruise_altitude');
  const projected = p => [p[0], cruiseAltitude, p[2]];
  result.cruiseAltitude = cruiseAltitude;
  const gridMin = cruising ? projected(min) : min, gridMax = max;
  const sizes = gridMin.map((v, i) => Math.ceil((gridMax[i] - v) / cell) + 1);
  const count = sizes.reduce((a, b) => a * b, 1);
  if (!Number.isSafeInteger(count) || count > 1000000) return finish('grid_limit');
  const breadth=method==='bfs', depth=method==='dfs', simple=breadth||depth;
  const jps=method==='jps', theta=method==='theta', riskAware=method==='cost';
  const weighted=['cost','manhattan','euclidean','dijkstra'].includes(method);
  const grid=makeGrid(gridMin,gridMax,sizes,cell,obstacles,clearance,riskAware);
  let levelGrid;
  const connectors = (p,network=grid) => {
    const choices=p.map((v,i)=>{
      const t=(v-gridMin[i])/cell;
      return [...new Set([Math.floor(t),Math.ceil(t)])].filter(n=>n>=0&&n<sizes[i]);
    });
    const found=[];
    for(const x of choices[0])for(const y of choices[1])for(const z of choices[2]){
      const id=network.key(x,y,z);
      if(clear(p,network.point(id)))found.push(id);
    }
    return found;
  };
  const altitudeWeight=.12/Math.max(cell,preferredAltitude,1);
  function edgeCost(a,b,riskA=0,riskB=0){
    const d=distance(a,b);
    if(cruising){
      // Horizontal and vertical speed limits are 7 and 3 m/s. Charge for
      // vertical travel as well as distance spent away from the set point.
      const climb=Math.abs(a[1]-b[1]);
      const deviation=Math.abs((a[1]+b[1])*.5-cruiseAltitude);
      return d*(1+.025*deviation+riskA+riskB)+(7/3-1)*climb;
    }
    if(!weighted)return d;
    const multiplier=1+altitudeWeight*Math.abs((a[1]+b[1])/2-preferredAltitude);
    if(!riskAware)return d*multiplier;
    return d*(multiplier+riskA+riskB)+.3*Math.max(0,b[1]-a[1]);
  }
  // Integrate the additional grid risk along LOS shortcuts at half-cell spacing.
  function objective(a,b){
    if(!riskAware)return edgeCost(a,b);
    const n=Math.max(1,Math.ceil(distance(a,b)*2/cell));
    let previous=a,prior=grid.riskAt(a),sum=0;
    for(let i=1;i<=n;i++){
      const next=a.map((v,k)=>v+i/n*(b[k]-v)),risk=grid.riskAt(next);
      sum+=edgeCost(previous,next,prior,risk);
      previous=next;prior=risk;
    }
    return sum;
  }
  function search(from,to,network=grid) {
    const {point,count}=network;
    if(equal(from,to))return {path:[[...from]],searchPath:[[...from]]};
    const initial=connectors(from,network),endings=connectors(to,network);
    if(!initial.length||!endings.length)return {reason:'no_grid_connection'};
    const goals=new Uint8Array(count);
    let correction=0;
    for(const id of endings){
      goals[id]=1;
      // A direct off-grid end connector may cost less than its L1 distance.
      const p=point(id);
      correction=Math.max(correction,manhattan(p,to)-objective(p,to));
    }
    function heuristic(p){
      if(method==='dijkstra')return 0;
      if(method==='euclidean'||theta)return distance(p,to);
      return Math.max(0,manhattan(p,to)-correction);
    }
    const unit=jps?7:1, jump=jps?makeJumps(network,goals):null;
    const scores=new Float64Array(count*unit).fill(Infinity);
    const parents=new Int32Array(scores.length).fill(-1);
    const closed=new Uint8Array(scores.length);
    const heap=new MinHeap(),queue=[];
    let head=0,end=-1,endCost=Infinity;
    const cellId=state=>Math.floor(state/unit);
    function push(s,parent,g,p){
      scores[s]=g;parents[s]=parent;
      if(simple)queue.push(s);
      else heap.push({s,g,f:g+heuristic(p)});
    }
    for(const id of initial){
      const p=point(id);
      push(id*unit+unit-1,-1,simple?0:objective(from,p),p);
    }
    while(simple?head<queue.length:heap.data.length){
      let state;
      if(simple)state=depth?queue.pop():queue[head++];
      else{
        const cur=heap.pop();
        if(cur.g!==scores[cur.s]||closed[cur.s])continue;
        if(cur.f>=endCost-EPS)break;
        state=cur.s;
      }
      if(result.expanded>=maxNodes)return {reason:'node_budget'};
      result.expanded++;closed[state]=1;
      const id=cellId(state),parent=parents[state],a=point(id);
      if(goals[id]){
        const score=scores[state]+(simple?0:objective(a,to));
        if(score<endCost){end=state;endCost=score;}
        if(simple)break;
      }
      const branches=depth?[]:null;
      const prior=theta&&parent>=0?point(cellId(parent)):null;
      for(let d=0;d<6;d++){
        const n=jps?jump(id,d,state%7):method==='jump'?corridor(network,id,d,goals):network.step(id,d);
        if(n<0)continue;
        const s=n*unit+(jps?d:0);
        if(closed[s])continue;
        if(simple){
          if(scores[s]!==Infinity)continue;
          if(depth)branches.push({s,h:manhattan(point(n),to)});
          else push(s,state,scores[state]+1);
          continue;
        }
        const b=point(n);
        let prev=state,g=scores[state]+edgeCost(a,b,network.risk?.[id],network.risk?.[n]);
        if(prior){
          const alt=scores[parent]+edgeCost(prior,b);
          if(alt<=g+EPS&&alt<scores[s]-EPS&&clear(prior,b)){prev=parent;g=alt;}
        }
        if(g<scores[s]-EPS)push(s,prev,g,b);
      }
      if(depth){
        // Choose the nearest branch first, then exhaust it before backtracking.
        branches.sort((a,b)=>b.h-a.h);
        for(const branch of branches)push(branch.s,state,scores[state]+1);
      }
    }
    if(end<0)return {reason:'no_path'};
    const trace=[[...to]];
    for(let s=end;s>=0;s=parents[s])trace.push(point(cellId(s)));
    trace.push([...from]); trace.reverse();
    const unique=trace.filter((p,i)=>!i||!equal(p,trace[i-1]));
    return {path:simplify(unique,clear,weighted||cruising?objective:null),searchPath:unique};
  }
  // A roof can cover a mandatory point's projection onto the cruise plane.
  // Find a nearby open vertical column instead of raising the entire mission.
  // Only the short final approach/departure is flown at the point's own height.
  function approaches(p,toward) {
    const base=projected(p);
    if(clear(p,base) && connectors(base).length) {
      return [{base,links:equal(p,base)?[]:[[...p]],score:0}];
    }
    const choices=[];
    let nearest=Infinity;
    const [nx,,nz]=sizes;
    const x0=Math.round((p[0]-min[0])/cell), z0=Math.round((p[2]-min[2])/cell);
    // Expand square rings in the cruise plane. Limit offsets to the immediate
    // neighbourhood of the nearest feasible column, never a distant shortcut.
    for(let r=0;r<=Math.max(nx,nz) && (r-1)*cell<=nearest+2*cell;r++){
      for(let z=Math.max(0,z0-r);z<=Math.min(nz-1,z0+r);z++){
        for(let x=Math.max(0,x0-r);x<=Math.min(nx-1,x0+r);x++){
          if(Math.max(Math.abs(z-z0),Math.abs(x-x0))!==r)continue;
          const id=grid.key(x,0,z);
          if(!grid.edges[id])continue;
          const run=grid.point(id), turn=[run[0],p[1],run[2]];
          const offset=distance(p,turn);
          if(offset>nearest+2*cell || !clear(p,turn) || !clear(turn,run))continue;
          nearest=Math.min(nearest,offset);
          const score=offset*1.6+distance(run,projected(toward));
          choices.push({base:run,links:equal(turn,run)?[[...p]]:[[...p],turn],score,offset});
        }
      }
    }
    return choices.filter(c=>c.offset<=nearest+2*cell).sort((a,b)=>a.score-b.score);
  }

  // Keep the level parts of a long run. A visible diagonal from a distant
  // start all the way to a rooftop would erase most of the cruise section.
  function localizeClimb(points){
    const path=[points[0]];
    for(let i=1;i<points.length;i++){
      const a=points[i-1], b=points[i];
      const level=a[1]===cruiseAltitude?a:b[1]===cruiseAltitude?b:null;
      if(level && a[1]!==b[1]){
        const high=level===a?b:a;
        const run=Math.hypot(high[0]-level[0],high[2]-level[2]);
        const ramp=(high[1]-cruiseAltitude)*7/3;
        // Slide the ramp away from the roof until its lower end and the
        // entire crossing clear the obstacle. Keep a safe diagonal as fallback.
        const at=(d,y)=>[level[0]+(high[0]-level[0])*d/run,y,level[2]+(high[2]-level[2])*d/run];
        for(let d=run;d>=ramp+cell;d-=Math.max(cell/2,run/80)){
          const foot=at(d-ramp,cruiseAltitude), crest=at(d,high[1]);
          if(!clear(level,foot)||!clear(foot,crest)||!clear(crest,high))continue;
          const via=d===run?[foot]:[foot,crest];
          if(level===b)via.reverse();
          if(costOf([a,...via,b])<=objective(a,b)+EPS)path.push(...via);
          break;
        }
      }
      path.push(b);
    }
    return path;
  }
  const costOf=path=>path.reduce((sum,p,i)=>sum+(i?objective(path[i-1],p):0),0);
  function cruiseSearch(a,b) {
    // Keep the selected strategy for both searches. BFS/DFS optimise grid
    // traversal, so score a lateral alternative if they elected to climb.
    const space=search(a,b);
    if(!space.path || !space.path.some(p=>p[1]>cruiseAltitude+EPS))return space;
    space.path=localizeClimb(space.path);
    if(result.expanded>=maxNodes)return space;
    levelGrid??=makeGrid(gridMin,projected(max),[sizes[0],1,sizes[2]],cell,obstacles,clearance,riskAware);
    const side=search(a,b,levelGrid);
    if(side.path && costOf(side.path)<=costOf(space.path)+EPS)return side;
    return space;
  }
  function planLeg(a,b) {
    if (!cruising) return search(a,b);
    // A replan during dwell starts at its first target. Never fly a spurious
    // vertical round trip there, or skip the remaining time at the station.
    if (a[0]===b[0] && a[2]===b[2]) {
      if (!clear(a,b)) return {reason:'cruise_transition_blocked'};
      const path=equal(a,b)?[[...a]]:[[...a],[...b]];
      return {path,searchPath:path};
    }
    const starts=approaches(a,b), ends=approaches(b,a);
    if(!starts.length || !ends.length)return {reason:'cruise_transition_blocked'};
    const departure=starts[0], arrival=ends[0];
    const leg=cruiseSearch(departure.base,arrival.base);
    if (!leg.path) return leg;
    // Keep waypoint sampling and obstacle manoeuvres separate, so the HUD
    // never classifies a climb to the inspection point as an overflight.
    const obstructed=!clear(departure.base,arrival.base);
    const from=departure.base,to=arrival.base;
    const lateral=obstructed && leg.path.some(p=>
      Math.abs((p[0]-from[0])*(to[2]-from[2])-(p[2]-from[2])*(to[0]-from[0]))>EPS);
    const moves=leg.path.slice(1).map((p,i)=>{
      const prev=leg.path[i];
      if(Math.max(prev[1],p[1])>cruiseAltitude+EPS){
        if(p[1]>prev[1])return 'climb';
        if(p[1]<prev[1])return 'descend';
        return 'over';
      }
      const offset=q=>(q[0]-from[0])*(to[2]-from[2])-(q[2]-from[2])*(to[0]-from[0]);
      return lateral&&(Math.abs(offset(p))>EPS||Math.abs(offset(prev))>EPS)?'bypass':'cruise';
    });
    const maneuvers=[...departure.links.map(()=>'waypoint'),...moves,...arrival.links.map(()=>'waypoint')];
    const join=points=>[...departure.links,...points,...arrival.links.slice().reverse()];
    return {path:join(leg.path),searchPath:join(leg.searchPath),maneuvers};
  }
  const lengthOf=path=>path.reduce((sum,p,i)=>sum+(i?distance(path[i-1],p):0),0);
  const valid=path=>path.every((p,i)=>inside(p)&&(!i||clear(path[i-1],p)));
  let from = start;
  result.path = [[...start]];
  result.searchPath = [[...start]];
  for (const [index, to] of [...targets, returnTo].entries()) {
    const before = result.expanded, leg = planLeg(from, to);
    if (!leg.path) return finish(leg.reason);
    if (!valid(leg.path) || !valid(leg.searchPath)) return finish('collision_validation_failed');
    // The search chain includes start/end connectors. Jump and Theta* edges
    // deliberately stay sparse so the preview shows the actual parent links.
    const length=lengthOf(leg.path), searchLength=lengthOf(leg.searchPath);
    result.legs.push({index, from:[...from], to:[...to], ...leg, length, searchLength,
      expanded:result.expanded-before, found:true, returning:index===targets.length});
    for (let i=1;i<leg.path.length;i++){
      result.path.push(leg.path[i]);
      result.maneuvers.push(leg.maneuvers?.[i-1]??'waypoint');
    }
    for (let i=1;i<leg.searchPath.length;i++) result.searchPath.push(leg.searchPath[i]);
    result.length += length;
    result.searchLength += searchLength;
    from = to;
  }
  let minimum = result.path.reduce((m,p)=>Math.min(m,p[1]),Infinity);
  for (const box of obstacles) minimum = Math.min(minimum, segmentBoxDistance(start, start, box));
  for (let i = 1; i < result.path.length; i++) for (const box of obstacles) minimum = Math.min(minimum, segmentBoxDistance(result.path[i - 1], result.path[i], box));
  result.minClearance = minimum; result.found = true;
  return finish('ok');
}

