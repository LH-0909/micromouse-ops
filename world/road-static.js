// Browser road solver. Timing is browser-only; Python allocation metrics are not available.
const distance=(a,b)=>{const r=Math.PI/180,h=Math.sin((b[1]-a[1])*r/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin((b[0]-a[0])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))))};
const positive=(v,label)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<=0)throw Error(label+' 必须为正数');return v};
const xy=v=>{if(!Array.isArray(v)||v.length!==2||!v.every(n=>typeof n==='number'&&Number.isFinite(n))||Math.abs(v[0])>180||Math.abs(v[1])>90)throw Error('无效经纬度');return v};
const id=v=>{if(!['string','number'].includes(typeof v)||v===''||(typeof v==='number'&&!Number.isSafeInteger(v)))throw Error('无效节点或道路 ID');return String(v)};
class Heap{
  a=[];
  less(a,b){return a.priority<b.priority||(a.priority===b.priority&&a.serial<b.serial)}
  push(x){const a=this.a;a.push(x);let i=a.length-1;while(i){const p=(i-1)>>1;if(!this.less(a[i],a[p]))break;[a[i],a[p]]=[a[p],a[i]];i=p}}
  pop(){const a=this.a,result=a[0],tail=a.pop();if(a.length){a[0]=tail;let i=0;while(true){let c=2*i+1;if(c>=a.length)break;if(c+1<a.length&&this.less(a[c+1],a[c]))c++;if(!this.less(a[c],a[i]))break;[a[i],a[c]]=[a[c],a[i]];i=c}}return result}
}
export function solveRoad(data){
  const graph=data.graph,algorithm=data.algorithm||'astar',metric=data.metric||'distance';
  if(!graph||graph.coordinateSystem!=='GCJ-02'||!Array.isArray(graph.nodes)||!graph.nodes.length||graph.nodes.length>20000||!Array.isArray(graph.edges)||graph.edges.length>80000)throw Error('路网格式或规模无效');
  if(!['astar','dijkstra','bfs','dfs'].includes(algorithm)||!['distance','time'].includes(metric))throw Error('算法或优化目标无效');
  const nodes=new Map(),edges=new Map(),adj=new Map(),blocked=new Set((data.blocked||[]).map(id));
  for(const n of graph.nodes){const k=id(n.id);if(nodes.has(k))throw Error('重复节点');nodes.set(k,{id:n.id,xy:xy([n.lng,n.lat])});adj.set(k,[])}
  let ratio=Infinity;
  for(const e of graph.edges){const k=id(e.id),u=id(e.from),v=id(e.to);if(edges.has(k)||!nodes.has(u)||!nodes.has(v))throw Error('重复道路或端点不存在');
    if(e.directed!==undefined&&typeof e.directed!=='boolean')throw Error('道路方向无效');
    const d=positive(e.distance,'距离'),geo=distance(nodes.get(u).xy,nodes.get(v).xy),speed=positive(e.speedKph??50,'速度');
    if(d+1e-8<geo)throw Error('道路长度不能小于地理直线距离');
    const factor=positive(data.congestion?.[k]??e.congestion??1,'拥堵系数');if(factor<1)throw Error('拥堵系数不能小于 1');
    const seconds=positive((e.seconds===undefined?d/speed*3.6:positive(e.seconds,'时间'))*factor,'时间');
    edges.set(k,{id:e.id,distance:d,seconds});
    if(!blocked.has(k)){adj.get(u).push([v,k]);if(e.directed===false)adj.get(v).push([u,k]);if(geo>0)ratio=Math.min(ratio,seconds/geo)}
  }
  for(const k of blocked)if(!edges.has(k))throw Error('封路 ID 不存在');
  for(const k of Object.keys(data.congestion||{}))if(!edges.has(k))throw Error('拥堵道路 ID 不存在');
  if(!Number.isFinite(ratio))ratio=0;
  const snap={};
  function endpoint(name){let value=data[name];if(Array.isArray(value)){xy(value);let best=null,min=Infinity;for(const [k,n] of nodes){const d=distance(value,n.xy);if(d<min){min=d;best=k}}if(min>1500)throw Error('选点距路网超过 1500 米');snap[name]=min;return best}value=id(value);if(!nodes.has(value))throw Error('起终点不存在');snap[name]=0;return value}
  const start=endpoint('start'),goal=endpoint('goal'),parent=new Map([[start,null]]),visited=[],costs=new Map([[start,0]]);
  const h=n=>algorithm==='astar'?distance(nodes.get(n).xy,nodes.get(goal).xy)*(metric==='time'?ratio:1):0;
  let expanded=0,found=false,serial=0;const began=performance.now();
  if(['bfs','dfs'].includes(algorithm)){
    const queue=[start];let head=0;
    while(algorithm==='bfs'?head<queue.length:queue.length){const n=algorithm==='bfs'?queue[head++]:queue.pop();expanded++;if(visited.length<3000)visited.push(nodes.get(n).xy);if(n===goal){found=true;break}
      for(const [v,e] of algorithm==='dfs'?[...adj.get(n)].reverse():adj.get(n)){if(!parent.has(v)){parent.set(v,[n,e]);queue.push(v)}}
    }
  }else{
    const heap=new Heap();heap.push({node:start,cost:0,priority:h(start),serial:serial++});
    while(heap.a.length){const {node:n,cost}=heap.pop();if(cost!==costs.get(n))continue;expanded++;if(visited.length<3000)visited.push(nodes.get(n).xy);if(n===goal){found=true;break}
      for(const [v,e] of adj.get(n)){const candidate=cost+edges.get(e)[metric==='time'?'seconds':'distance'];if(!Number.isFinite(candidate))throw Error('路径成本溢出');if(candidate<(costs.get(v)??Infinity)){costs.set(v,candidate);parent.set(v,[n,e]);heap.push({node:v,cost:candidate,priority:candidate+h(v),serial:serial++})}}
    }
  }
  const path=[],edgeIds=[];if(found){let n=goal;while(n!==start){path.push(nodes.get(n).id);const [p,e]=parent.get(n);edgeIds.push(e);n=p}path.push(nodes.get(start).id);path.reverse();edgeIds.reverse()}
  const d=edgeIds.reduce((sum,e)=>sum+edges.get(e).distance,0),s=edgeIds.reduce((sum,e)=>sum+edges.get(e).seconds,0);
  return {found,path,edge_ids:edgeIds.map(e=>edges.get(e).id),coordinates:path.map(n=>nodes.get(String(n)).xy),distance:d,seconds:s,cost:found?(metric==='time'?s:d):null,expanded,algorithm,metric,objective:algorithm==='bfs'?'edge-count':algorithm==='dfs'?'feasible':metric,weighted_optimal:['astar','dijkstra'].includes(algorithm),source:'browser-road-live',snap,visited_coordinates:visited,ms:performance.now()-began,kb:null};
}
export async function roadResponse(compare,options){
  try{const data=JSON.parse(options.body);const result=compare?{results:['bfs','dfs','dijkstra','astar'].map(algorithm=>solveRoad({...data,algorithm})),source:'browser-road-live'}:solveRoad(data);return Response.json(result)}catch(e){return Response.json({error:e.message},{status:400})}
}
