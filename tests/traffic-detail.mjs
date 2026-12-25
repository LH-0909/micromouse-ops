import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDrivingDetail,drawDrivingDetail} from '../world/traffic-detail.js';

const a=[121.1,38.1],b=[121.11,38.1],c=[121.11,38.11];
const lnglat=([x,y])=>({getLng:()=>x,getLat:()=>y});
const parse=step=>parseDrivingDetail({steps:[step]});

test('JS API distances split the step geometry with bends, without fabricating traffic lights',()=>{
  const data=parse({road:'海滨路',distance:2000,path:[a,b,c].map(lnglat),tmcs:[
    {distance:450,status:'畅通'},{distance:1300,status:'拥堵'},{distance:250,status:'严重拥堵'}
  ]});
  assert.equal(data.congestion,1550);
  assert.equal(data.lights,null);
  assert.equal(data.tolls,null);
  assert.deepEqual(JSON.parse(JSON.stringify(data)),data);
  assert.ok(data.segments.every(s=>s.projected && !s.measured));
  const [first,middle,last]=data.segments;
  assert.deepEqual(first.path[0],a);
  assert.deepEqual(first.path.at(-1),middle.path[0]);
  assert.deepEqual(middle.path[1],b);
  assert.deepEqual(middle.path.at(-1),last.path[0]);
  assert.deepEqual(last.path.at(-1),c);
});

test('incomplete distance lists stay unlocated, explicit paths take priority',()=>{
  const data=parse({distance:2000,path:[a,b,c],tmcs:[
    {distance:230,status:'缓行'},{distance:70,status:'拥堵',path:[a,b]}
  ]});
  assert.equal(data.congestion,70);
  assert.deepEqual(data.segments[0].path,[]);
  assert.deepEqual(data.segments[1].path,[a,b]);
  assert.ok(data.segments.every(s=>!s.projected));
});

test('paired tmcs and tmcsPaths are counted once and SDK coordinates are copied',()=>{
  const data=parse({
    tmcs:{tmc:[{status:'拥堵',distance:86},{status:'未知',distance:100}]},
    tmcsPaths:[{path:[a,b].map(lnglat),status:'拥堵'},{path:[b,c],status:'未知'}]
  });
  assert.equal(data.segments.length,2);
  assert.equal(data.congestion,86);
  assert.deepEqual(data.segments[0].path,[a,b]);
  assert.deepEqual(data.segments[1].path,[b,c]);
  assert.notEqual(data.segments[1].path[0],b);
  assert.ok(data.segments.every(s=>!s.measured && !s.projected));
});

test('polyline, numeric states, cost fields and zero values survive parsing',()=>{
  const detail=parseDrivingDetail({cost:{traffic_lights:'0',tolls:'8.5',toll_distance:'510'},steps:[
    {tmcs:[{tmc_status:'3',tmc_distance:'501',tmc_polyline:'121.1,38.1;121.11,38.1'}]},
    {tmcsPaths:[{path:[b,c],status:'缓行'}]}
  ]});
  assert.deepEqual([detail.lights,detail.tolls,detail.charged],[0,8.5,510]);
  assert.equal(detail.congestion,501);
  assert.deepEqual(detail.segments[0].path,[a,b]);
  assert.ok(detail.segments[1].measured);
  assert.ok(Math.abs(detail.segments[1].distance-1112)<1);
  const zero=parseDrivingDetail({tolls:0,traffic_lights:9});
  assert.equal(zero.lights,9);
  assert.equal(zero.tolls,0);
});

test('malformed fields never become zeros or join coordinates across a gap',()=>{
  const malformed=parseDrivingDetail({traffic_lights:1.5,tolls:[],toll_distance:'',steps:[
    {tmcs:[{status:'拥堵',path:[a,null,c]},null,{status:'bad',distance:430}]},
    {tmcs:[{status:'缓行',distance:-1},{status:'严重拥堵',path:[a,a]}]}
  ]});
  assert.deepEqual(malformed,parseDrivingDetail({}));
});

// Minimal DOM / SDK doubles. No browser, credentials, network or storage.
function render(detail) {
  const lines=[],focused=[];
  class Element {
    children=[];
    style={setProperty(){}};
    ownerDocument={createElement:()=>new Element()};
    setAttribute(){}
    append(child){this.children.push(child);}
    replaceChildren(){this.children=[];}
    all(){return [this,...this.children.flatMap(c=>c.all())];}
  }
  const container=new Element();
  const map={add:items=>lines.push(...items),setFitView:items=>focused.push(...items)};
  const AMap={Polyline:class {constructor(options){this.options=options;}}};
  const overlays=drawDrivingDetail({AMap,map,container,detail});
  return {container,lines,focused,overlays};
}

test('only located segments create removable overlays, all returned conditions are labelled',()=>{
  const detail=parseDrivingDetail({traffic_lights:6,tolls:0,steps:[{
    road:'<i>测试路</i>',tmcs:[
      {distance:65,status:'畅通',path:[a,b]},
      {distance:95,status:'拥堵',path:[b,c]},
      {distance:32,status:'严重拥堵'}
    ]
  }]});
  const {container,lines,overlays,focused}=render(detail);
  assert.deepEqual(overlays,lines);
  assert.equal(lines.length,2);
  assert.notEqual(lines[0].options.strokeColor,lines[1].options.strokeColor);
  const nodes=container.all();
  const text=nodes.map(n=>n.textContent).join(' ');
  for(const fact of ['畅通','拥堵','严重拥堵','拥堵合计 127 米','过路费 ¥0','红绿灯 6 个']) assert.ok(text.includes(fact));
  nodes.find(n=>n.onclick).onclick();
  assert.deepEqual(focused,[lines[0]]);
  assert.equal(render(parseDrivingDetail({})).container.children.length,0);
});
