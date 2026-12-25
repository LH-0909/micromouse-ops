import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {planMission,segmentClear} from '../drone/planner.js';
import {methods} from '../drone/site.js';
import {importFootprints} from '../studio/footprints.js';
import {blankModel,fromAmap,optionsFor,toLngLat} from '../studio/model.js';

const campus=()=>fromAmap({points:[{xy:[121.5538865,38.8686434]},{xy:[121.557762,38.867533]}]});
const collection=(...features)=>({type:'FeatureCollection',coordinateSystem:'GCJ-02',features});
const polygon=(ring,height=28)=>({type:'Feature',properties:{height},geometry:{type:'Polygon',coordinates:[ring]}});
const ring=(model,points)=>[...points,points[0]].map(([x,z])=>toLngLat(model.anchor,[x,0,z]));
const box=(model,x,z,w,d)=>ring(model,[[x,z],[x+w,z],[x+w,z+d],[x,z+d]]);
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' ≠ '+expected);

test('Dalian example imports five artificial obstacles and all nine planners clear them',()=>{
  const sample=JSON.parse(readFileSync(new URL('../examples/campus-footprints.geojson',import.meta.url),'utf8'));
  const source=campus(), {model,added,clipped,skipped}=importFootprints(source,sample);
  assert.deepEqual([added,clipped,skipped],[5,0,0]);
  assert.deepEqual(source.buildings,[]);
  assert.deepEqual(model.points,source.points);
  assert.deepEqual(model.buildings.map(b=>b.h),[26,81,38,48,20]);
  const {obstacles,clearance}=optionsFor(model);
  assert.equal(segmentClear(...model.points,obstacles,clearance),false);
  assert.equal(Object.keys(methods).length,9);
  for(const algorithm of Object.keys(methods)){
    const result=planMission(optionsFor({...model,algorithm}));
    assert.ok(result.found,algorithm+' '+result.reason);
    assert.deepEqual(result.path[0],model.points[0]);
    assert.deepEqual(result.path.at(-1),model.points[1]);
    for(let i=1;i<result.path.length;i++)assert.ok(segmentClear(result.path[i-1],result.path[i],obstacles,clearance),algorithm);
    if(algorithm===model.algorithm){
      for(const move of ['climb','over','descend','bypass'])assert.ok(result.maneuvers.includes(move),move);
      assert.ok(Math.max(...result.path.map(p=>p[1]))<81);
    }
  }
});

test('clipping happens before envelope calculation, including at corners and edges',()=>{
  const source=campus(), x=source.width/2, z=source.depth/2;
  const touching=polygon(box(source,x,-5,5,5));
  const outside=polygon(ring(source,[[x-2,z+5],[x+3,z+4],[x+5,z-2]]));
  const triangle=polygon(ring(source,[[x-10,0],[x+10,0],[x+10,20]]));
  const edge=polygon(box(source,-x,-z,8,12));
  const {model,added,skipped,clipped}=importFootprints(source,collection(touching,outside,triangle,edge));
  assert.deepEqual([added,skipped,clipped],[2,2,1]);
  const [cut,whole]=model.buildings;
  near(cut.x,x-5); near(cut.w,10); near(cut.z,5); near(cut.d,10);
  near(whole.x,-x+4); near(whole.z,-z+6);
  assert.throws(()=>importFootprints(source,collection(outside,touching)),/选区内没有/);
});

test('MultiPolygon appends separate conservative solids including courtyard interiors',()=>{
  const source=campus(), old={x:65,z:60,w:8,d:6,h:22};
  source.buildings.push(old);
  const exterior=box(source,-10,-15,20,30), hole=box(source,-4,-4,8,8);
  const feature={type:'Feature',properties:{height:45.5},geometry:{type:'MultiPolygon',
    coordinates:[[exterior,hole],[box(source,25,0,10,12)]]}};
  const {model,added}=importFootprints(source,collection(feature));
  assert.equal(added,2);
  assert.deepEqual(model.buildings[0],old);
  assert.notEqual(model.buildings[0],old);
  assert.deepEqual(model.buildings.slice(1).map(b=>b.h),[45.5,45.5]);
  near(model.buildings[1].w,20); near(model.buildings[1].d,30);
  assert.equal(segmentClear([-2,25,0],[2,25,0],optionsFor(model).obstacles,2),false);
});

test('anchor and GCJ-02 declaration are required, including consistency of nested CRS',()=>{
  const model=campus(), feature=polygon(box(model,0,0,5,5)), data=collection(feature);
  assert.throws(()=>importFootprints(blankModel(),data),/高德地图/);
  assert.throws(()=>importFootprints(model,feature),/FeatureCollection/);
  for(const input of [
    {...data,coordinateSystem:undefined}, {...data,coordinateSystem:'WGS84'},
    {...data,crs:{properties:{name:'EPSG:4326'}}},
    collection({...feature,coordinateSystem:'BD-09'}),
    collection({...feature,geometry:{...feature.geometry,crs:'EPSG:4326'}})
  ]) assert.throws(()=>importFootprints(model,input),/GCJ-02/);
});

test('a bad feature fails atomically with a field or geometry error',()=>{
  const model=campus(), good=polygon(box(model,-10,0,10,10)), original=structuredClone(model);
  for(const height of [undefined,null,'12',NaN,0,121]){
    const bad={...good,properties:{height}};
    assert.throws(()=>importFootprints(model,collection(good,bad)),/第 2 个要素.*properties.height/);
  }
  const valid=box(model,0,0,12,12);
  for(const [bad,error] of [
    [{...good,geometry:{type:'Point',coordinates:valid[0]}},/Polygon/],
    [polygon(valid.slice(0,-1)),/首尾/],
    [polygon([...valid.slice(0,-1),[181,32]]),/二维坐标/],
    [polygon(Array(4).fill(valid[0])),/面积/]
  ])assert.throws(()=>importFootprints(model,collection(good,bad)),error);
  assert.deepEqual(model,original);
  model.buildings=Array(1199).fill({x:0,z:0,w:1,d:1,h:3});
  assert.throws(()=>importFootprints(model,collection(good,good)),/1,200/);
  assert.equal(model.buildings.length,1199);
});
