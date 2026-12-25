import test from 'node:test';
import assert from 'node:assert/strict';
import {solveRoad} from '../world/road-static.js';
const graph={coordinateSystem:'GCJ-02',nodes:[{id:'a',lng:121,lat:38},{id:'b',lng:121.001,lat:38},{id:'c',lng:121.002,lat:38}],edges:[{id:'ab',from:'a',to:'b',distance:100,seconds:40,directed:false},{id:'bc',from:'b',to:'c',distance:100,seconds:40,directed:false},{id:'ac',from:'a',to:'c',distance:250,seconds:10}]};
test('browser road solver honors weighted objectives, direction and closures',()=>{
 for(const algorithm of ['astar','dijkstra']){
  assert.deepEqual(solveRoad({graph,start:'a',goal:'c',algorithm}).edge_ids,['ab','bc']);
  assert.deepEqual(solveRoad({graph,start:'a',goal:'c',algorithm,metric:'time'}).edge_ids,['ac']);
  assert.deepEqual(solveRoad({graph,start:'c',goal:'a',algorithm,metric:'time'}).edge_ids,['bc','ab']);
  assert.deepEqual(solveRoad({graph,start:'a',goal:'c',algorithm,blocked:['bc']}).edge_ids,['ac']);
  assert.equal(solveRoad({graph,start:'a',goal:'c',algorithm,blocked:['ab','ac']}).found,false);
 }
 assert.deepEqual(solveRoad({graph,start:'a',goal:'c',algorithm:'bfs'}).edge_ids,['ac']);
 assert.equal(solveRoad({graph,start:'a',goal:'a'}).cost,0);
 assert.equal(solveRoad({graph,start:[121,38],goal:'c'}).snap.start,0);
 assert.equal(solveRoad({graph,start:'a',goal:'c'}).kb,null);
 assert.throws(()=>solveRoad({graph,start:[1,1],goal:'c'}));
 assert.throws(()=>solveRoad({graph,start:'a',goal:'c',blocked:['missing']}));
});
