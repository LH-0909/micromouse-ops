// Coordinates are integer voxel centres. Cell -1 = void, 0 = wall, positive = traversal cost.
export const strategies={
  manhattan:['A* 曼哈顿','按三轴距离估计余程，寻找最少步数。'],
  euclidean:['A* 欧几里得','用空间直线距离估计余程，沿六个方向扩展。'],
  bfs:['BFS','逐层扩展，寻找最少步数。'],
  dijkstra:['Dijkstra','按累计步数扩展，不使用启发函数。'],
  cost:['代价 A*','按进入体素的代价求解，优先绕开高代价区。'],
  jump:['走廊跳点','合并无分支的直走廊，保留每个转弯点。'],
  jps:['JPS · 六邻域','沿三轴跳跃，剪掉可交换的对称走法。'],
  theta:['Theta*','通过视线检测后直接连线，禁止穿墙、擦棱和切角。'],
  dfs:['DFS','沿单个分支深入，保证可达时找到路径，不保证最短。']
};
export function coords(m,i){
  return [i%m.x,Math.floor(i/m.x)%m.y,Math.floor(i/(m.x*m.y))];
}
export function index(m,x,y,z){return x>=0&&x<m.x&&y>=0&&y<m.y&&z>=0&&z<m.z?(z*m.y+y)*m.x+x:-1}
export function validate(m){
  if(!m||![m.x,m.y,m.z].every(v=>Number.isInteger(v)&&v>=1&&v<=100)||m.x*m.y*m.z>32000)
    throw Error('每轴限 1–100 格，总量限 32,000 个体素。');
  if(!Array.isArray(m.cells)||m.cells.length!==m.x*m.y*m.z||m.cells.some(v=>!Number.isFinite(v)||v<1&&v!==0&&v!==-1||v>1e9))
    throw Error('体素数组与尺寸不符，或代价超出有效范围。');
  if(![m.start,m.goal].every(id=>Number.isInteger(id)&&m.cells[id]>0))throw Error('起点与终点必须在可通行体素中。');
  return m;
}
function step(m,id,d){
  const axis=d>>1,s=d%2?-1:1;
  const stride=axis===0?1:axis===1?m.x:m.x*m.y;
  const size=axis===0?m.x:axis===1?m.y:m.z;
  const k=Math.floor(id/stride)%size+s;
  if(k<0||k>=size)return -1;
  const v=id+stride*s;
  return m.cells[v]>0?v:-1;
}
const norm=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
// Amanatides-Woo traversal. Include ALL cells sharing a crossed edge/corner.
export function visible(m,a,b){
  if(![a,b].every(i=>Number.isInteger(i)&&m.cells[i]>0))return false;
  const p=coords(m,a),q=coords(m,b),delta=q.map((v,i)=>v-p[i]);
  const sign=delta.map(Math.sign),inc=delta.map(v=>v?1/Math.abs(v):Infinity),next=inc.map(v=>v/2);
  while(true){
    const t=Math.min(...next);
    if(t>1)return true;
    let mask=0;
    for(let i=0;i<3;i++)if(next[i]<t+1e-10)mask|=1<<i;
    for(let set=mask;set;set=(set-1)&mask){
      const v=index(m,p[0]+(set&1?sign[0]:0),p[1]+(set&2?sign[1]:0),p[2]+(set&4?sign[2]:0));
      if(v<0||m.cells[v]<=0)return false;
    }
    for(let i=0;i<3;i++)if(mask&(1<<i)){p[i]+=sign[i];next[i]+=inc[i]}
  }
}
class Heap{
  data=[];
  before(a,b){return a.f<b.f||a.f===b.f&&(a.g>b.g||a.g===b.g&&a.seq<b.seq)}
  push(e){
    const h=this.data;let i=h.length;h.push(e);
    while(i){const j=(i-1)>>1;if(!this.before(e,h[j]))break;h[i]=h[j];i=j}
    h[i]=e;
  }
  pop(){
    const h=this.data,first=h[0],last=h.pop();let i=0;
    if(h.length){
      while(i*2+1<h.length){
        let j=i*2+1;
        if(j+1<h.length&&this.before(h[j+1],h[j]))j++;
        if(!this.before(h[j],last))break;
        h[i]=h[j];i=j;
      }
      h[i]=last;
    }
    return first;
  }
}
// 6-connected JPS. Prefer X before Y before Z. A turn to an earlier
// axis is forced if it could not have been made one step before.
// Track the arrival direction in the state to keep distinct forced turns.
function makeJumps(m){
  const memo=new Map();
  function forced(id,dir,side){
    return step(m,id,side)>=0&&step(m,step(m,id,dir^1),side)<0;
  }
  function ray(from,d){
    const key=from*6+d;
    if(memo.has(key))return memo.get(key);
    let hit=-1;
    outer:for(let p=step(m,from,d);p>=0;p=step(m,p,d)){
      if(p===m.goal){hit=p;break}
      for(let side=0;side<6;side++){
        if((side>>1)===(d>>1))continue;
        if(side<d?forced(p,d,side):ray(p,side)>=0){hit=p;break outer}
      }
    }
    memo.set(key,hit);return hit;
  }
  return (id,d,last)=>{
    if(last!==6&&(d===(last^1)||((d>>1)<(last>>1)&&!forced(id,last,d))))return -1;
    return ray(id,d);
  };
}
function corridor(m,id,d){
  let v=step(m,id,d);
  while(v>=0&&v!==m.goal){
    const u=step(m,v,d);
    if(u<0)break;
    for(let k=0;k<6;k++)if((k>>1)!==(d>>1)&&step(m,v,k)>=0)return v;
    v=u;
  }
  return v;
}
export function solve(m,key){
  validate(m);
  if(!Object.hasOwn(strategies,key))throw Error('算法不存在');
  const t=performance.now(),{start,goal,cells}=m,finish=coords(m,goal);
  const breadth=key==='bfs',depth=key==='dfs',simple=breadth||depth;
  const theta=key==='theta',jps=key==='jps',unit=jps?7:1,root=start*unit+unit-1;
  const jump=jps?makeJumps(m):null;
  const scores=new Float64Array(cells.length*unit).fill(Infinity);
  const parents=new Int32Array(scores.length).fill(-1),heap=new Heap(),queue=[];
  const expanded=[],links=[];
  let head=0,seq=0,end=-1;
  const cell=s=>Math.floor(s/unit);
  function push(s,parent,g){
    scores[s]=g;parents[s]=parent;
    if(simple){queue.push(s);return}
    const p=coords(m,cell(s));
    const h=key==='dijkstra'?0:key==='euclidean'||theta?norm(p,finish):
      Math.abs(p[0]-finish[0])+Math.abs(p[1]-finish[1])+Math.abs(p[2]-finish[2]);
    heap.push({s,g,f:g+h,seq:seq++});
  }
  push(root,-1,0);
  while(simple?head<queue.length:heap.data.length){
    let state;
    if(simple)state=depth?queue.pop():queue[head++];
    else{const item=heap.pop();if(item.g!==scores[item.s])continue;state=item.s}
    const id=cell(state),parent=parents[state];
    expanded.push(id);links.push(parent===-1?-1:cell(parent));
    if(id===goal){end=state;break}
    for(let d=0;d<6;d++){
      const n=jps?jump(id,d,state%7):key==='jump'?corridor(m,id,d):step(m,id,d);
      if(n<0)continue;
      const s=n*unit+(jps?d:0);
      if(simple&&scores[s]!==Infinity)continue;
      let prev=state,g=scores[state]+(key==='cost'?cells[n]:jps||key==='jump'?norm(coords(m,n),coords(m,id)):1);
      if(theta&&parent>=0){
        const alt=scores[parent]+norm(coords(m,cell(parent)),coords(m,n));
        if(alt<=g&&visible(m,cell(parent),n)){prev=parent;g=alt}
      }
      if(g+1e-10<scores[s])push(s,prev,g);
    }
  }
  const sparse=[],path=[];
  for(let s=end;s!==-1;s=parents[s])sparse.push(cell(s));
  sparse.reverse();
  let length=0,vertical=0;
  for(const n of sparse){
    if(path.length){
      const a=coords(m,path.at(-1)),b=coords(m,n),dist=norm(a,b);
      length+=dist;vertical+=Math.abs(a[2]-b[2]);
      if(!theta&&dist>1){
        const startId=path.at(-1),stride=(n-startId)/dist;
        for(let i=1;i<dist;i++)path.push(startId+stride*i);
      }
    }
    path.push(n);
  }
  return {key,found:end!==-1,path,expanded,links,length,vertical,cost:end===-1?null:scores[end],ms:performance.now()-t};
}
