import test from 'node:test';
import assert from 'node:assert/strict';
import {solve,strategies,coords,index,visible,validate} from '../plus/volume/search.js';
import {terraces,gates,blank,lift} from '../plus/volume/maps.js';

const keys=Object.keys(strategies);
const unitKeys=['manhattan','euclidean','bfs','dijkstra','jps','jump'];
const grid=(x,y,z)=>({x,y,z,cells:Array(x*y*z).fill(1),start:0,goal:x*y*z-1});
function check(m,r){
  if(!r.found){assert.deepEqual(r.path,[]);assert.equal(r.cost,null);return}
  assert.equal(r.path[0],m.start);
  assert.equal(r.path.at(-1),m.goal);
  let vertical=0,length=0,total=0;
  for(let i=1;i<r.path.length;i++){
    const u=r.path[i-1],v=r.path[i],a=coords(m,u),b=coords(m,v);
    const d=Math.hypot(...a.map((p,j)=>p-b[j]));
    if(r.key!=='theta')assert.equal(d,1);
    assert(visible(m,u,v),r.key+' hit an obstacle');
    vertical+=Math.abs(a[2]-b[2]);length+=d;total+=m.cells[v];
  }
  assert.equal(vertical,r.vertical);assert.equal(length,r.length);
  assert(Math.abs((r.key==='cost'?total:length)-r.cost)<1e-7);
}
test('all nine search strategies connect floors and respect obstacles',()=>{
  assert.equal(keys.length,9);
  for(const m of [terraces(),gates(),blank()]){
    const ref=solve(m,'bfs');
    for(const key of keys){
      const r=solve(m,key);check(m,r);assert(r.found,key);
      if(unitKeys.includes(key))assert.equal(r.length,ref.length);
    }
  }
  assert.equal(solve(terraces(),'manhattan').vertical,6);
  assert.equal(solve(gates(),'manhattan').vertical,15);
});
test('a single legal overpass works in both directions and can be closed',()=>{
  const m=grid(5,1,3);m.goal=4;m.cells[2]=m.cells[7]=0;
  for(const key of keys){
    const r=solve(m,key);assert(r.found);check(m,r);
    assert.equal(r.vertical,4);assert(r.path.includes(12)||key==='theta');
  }
  m.cells[12]=-1;
  for(const key of keys){const r=solve(m,key);check(m,r);assert(!r.found)}
  m.goal=m.start;
  for(const key of keys){const r=solve(m,key);check(m,r);assert.deepEqual(r.path,[0])}
});
test('line of sight checks every cell at face, edge, and corner crossings',()=>{
  for(const m of [grid(2,2,2),grid(2,2,1),grid(2,1,2),grid(1,2,2)]){
    assert(visible(m,0,m.goal));assert.equal(solve(m,'theta').path.length,2);
    for(let i=1;i<m.goal;i++){
      m.cells[i]=0;assert(!visible(m,0,m.goal));assert(!visible(m,m.goal,0));m.cells[i]=1;
    }
  }
  assert(!visible(blank(),-1,5));
});
test('terrain cost can justify a longer path',()=>{
  const m=grid(3,1,2);m.goal=2;m.cells[1]=10;
  assert.equal(solve(m,'manhattan').length,2);
  const r=solve(m,'cost');check(m,r);assert.equal(r.length,4);assert.equal(r.cost,4);
});
test('imported 2D map uses column,row,Z, respects costs and leaves the original unchanged',()=>{
  const base={rows:2,cols:3,grid:[[0,1,0],[0,1,0]],costs:[[1,1,1],[6,1,1]],start:[1,0],goal:[0,2]};
  const prev=structuredClone(base),m=lift(base);
  assert.deepEqual(coords(m,m.start),[0,1,0]);assert.equal(m.cells[m.start],6);
  assert.deepEqual(coords(m,m.goal),[2,0,0]);assert.equal(m.cells[index(m,1,0,1)],0);
  assert.equal(solve(m,'bfs').vertical,4);m.cells[m.start]=9;
  assert.deepEqual(base,prev);
  assert.throws(()=>lift({...base,rows:100,cols:100}));
  assert.throws(()=>validate({...m,goal:1}));assert.throws(()=>validate({...m,cells:[]}));
  assert.throws(()=>validate({...m,x:1000}));assert.throws(()=>solve(m,'unknown'));
});
test('seeded 3D mazes match BFS reachability and optimal step counts',()=>{
  let seed=1729;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2**32);
  const size=()=>1+Math.floor(random()*7);
  for(let i=0;i<250;i++){
    const m=grid(size(),size(),size());
    m.start=Math.floor(random()*m.cells.length);m.goal=Math.floor(random()*m.cells.length);
    m.cells=m.cells.map(()=>random()<.34?0:1);
    m.cells[m.start]=m.cells[m.goal]=1;
    const ref=solve(m,'bfs');
    for(const key of keys){
      const r=solve(m,key);check(m,r);assert.equal(r.found,ref.found,key+' '+i);
      if(!['theta','dfs'].includes(key))assert.equal(r.length,ref.length,key+' '+i);
    }
  }
});
