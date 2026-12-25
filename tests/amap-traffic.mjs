import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchTraffic} from '../world/map-lab.js';
import {plan} from '../world/planner.js';
import {Journey} from '../world/journey.js';
const nodes=[[0,0],[100,0],[50,50]].map(([x,y],i)=>({id:String(i),x,y,z:0,gc:[121.55+x/86770,38.87+y/111050]}));
const edges=[['0','1'],['0','2'],['2','1']].map(([a,b],i)=>({a,b,speed:36,id:'e'+i}));
const g={nodes,edges,index:new Map(nodes.map(n=>[n.id,n])),segments:new Map(edges.map(e=>[e.id,e]))};
const path=nodes.slice(0,2).map(n=>n.gc);
const traffic=matchTraffic(g,[{steps:[{tmcs:[{status:'拥堵',path}]}]}]);
const options={start:'0',goal:'1',traffic};
test('同向拥堵改变最快路线，反向未受影响',()=>{
  assert.deepEqual(Object.keys(traffic),['e0@0']);
  assert.deepEqual(plan(g,options).edges,['e1','e2']);
  assert.equal(plan(g,{...options,start:'1',goal:'0'}).seconds,10);
  assert.deepEqual(plan(g,{...options,metric:'distance'}).edges,['e0']);
});
test('分段信息缺失、距离远、覆盖不足或单行道逆向时不计权',()=>{
  const partial=[path[0],[121.5502,38.87]];
  for(const item of [{status:'未知',path},{status:'缓行'},{status:'拥堵',path:partial},{status:'拥堵',path:path.map(([x,y])=>[x,y+.003])}]){
    assert.deepEqual(matchTraffic(g,[{tmcs:[item]}]),{});
  }
  assert.deepEqual(matchTraffic({...g,edges:[{...edges[0],oneway:true}]},[{tmcs:[{status:'缓行',path:[...path].reverse()}]}]),{});
});
test('九种算法的回放耗时与规划结果一致',()=>{
  for(const algorithm of ['astar','dijkstra','bfs','dfs','theta','manhattan','cost','jump','jps']){
    const j=new Journey(g,{...options,algorithm,metric:'distance'});
    const seconds=j.eta;j.running=true;j.advance(1000);
    assert(j.finished&&Math.abs(j.time-seconds)<1e-7);
  }
});
