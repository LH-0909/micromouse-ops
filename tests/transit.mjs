import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {renderTransit,requestTransit} from '../world/transit.js';

const a=[121.553,38.868],b=[121.554,38.868],c=[121.556,38.867],d=[121.557,38.867];
class LngLat {
  constructor(lng,lat){this.p=[lng,lat];}
  getLng(){return this.p[0];}
  getLat(){return this.p[1];}
}
function query({defer=false,overrides={},...options}={}){
  const calls={requests:0,results:[]};
  const AMap={
    LngLat,TransferPolicy:{LEAST_TRANSFER:22,NO_SUBWAY:55},
    plugin(name,ready){calls.plugin=name;calls.ready=ready;if(!defer)ready();},
    Transfer:class {
      constructor(config){calls.config=config;}
      search(from,to,done){calls.from=from;calls.to=to;calls.receive=done;}
    },
    ...overrides
  };
  requestTransit({AMap,origin:a,destination:d,city:'大连',policy:2,
    onRequest(){calls.requests++;},finish(...args){calls.results.push(args);},...options});
  return calls;
}

test('Transfer receives the selected city, SDK policy and endpoint objects; only first response wins',()=>{
  const q=query({city:'上海',policy:5});
  assert.equal(q.plugin,'AMap.Transfer');
  assert.deepEqual(q.config,{city:'上海',policy:55,extensions:'all'});
  assert.deepEqual([q.from,q.to],[new LngLat(...a),new LngLat(...d)]);
  assert.equal(q.requests,1);
  q.receive('complete',{plans:[{path:[a,d],time:112,cost:'0'}]});
  q.receive('error','ROUTE_FAIL');
  assert.equal(q.results.length,1);
  const [[status,{routes:[route]}]]=q.results;
  assert.equal(status,'complete');
  assert.equal(route.seconds,112);
  assert.deepEqual(route.path,[a,d]);
  assert.deepEqual(route.steps[0].start,a);
  assert.equal(route.transit.fare,0);
  assert.equal(query({overrides:{TransferPolicy:undefined},policy:3}).config.policy,3);
});

test('walk instructions, bus and subway join without duplicate stations, with cost and duration',()=>{
  const q=query();
  q.receive('complete',{plans:[{cost:'4.50',nightLine:true,segments:[
    {transit_mode:'WALK',distance:'90',time:60,instruction:'步行到车站',transit:{steps:[{path:[a,b]}]}},
    {transit_mode:'BUS',distance:220,time:'90',transit:{lines:[{name:'28 路（上行）'}],
      path:[new LngLat(...b),{lng:c[0],lat:c[1]}],off_station:{name:'换乘站'}}},
    {transit_mode:'SUBWAY',distance:'120',time:34,transit:{lines:[{name:'1 号线(北向)'}],path:[c,d]}}
  ]}]});
  const [[status,{routes:[r]}]]=q.results;
  assert.equal(status,'complete');
  assert.deepEqual(r.path,[a,b,c,d]);
  assert.equal(r.cumulative[0],0);
  assert.equal(r.cumulative.length,r.path.length);
  assert.ok(r.cumulative.slice(1).every((v,i)=>v>r.cumulative[i]));
  assert.equal(r.seconds,184);
  assert.equal(r.distance,430);
  assert.deepEqual(r.transit,{fare:4.5,walk:90,transfers:1,night:true,lines:['28 路（上行）','1 号线(北向)']});
  assert.deepEqual(r.steps.map(s=>s.start),[a,b,c]);
  assert.equal(r.steps[0].text,'步行到车站');
  assert.match(r.steps[1].text,/换乘站/);
});

test('a whole plan path takes precedence over absent segment paths; unknown amounts stay unknown',()=>{
  const q=query();
  q.receive('complete',{plans:[
    {path:[a,b,b,c,d],distance:'508',duration:'330',cost:'',segments:[
      {transit_mode:'SUBWAY',transit:{on_station:{location:new LngLat(...b)},lines:[{name:'2 号线'}]}}
    ]},
    {path:[a,d],walking_distance:'65',cost:-1}
  ]});
  const [[status,{routes:[first,second]}]]=q.results;
  assert.equal(status,'complete');
  assert.deepEqual(first.path,[a,b,c,d]);
  assert.deepEqual(first.steps[0].start,b);
  assert.equal(first.seconds,330);
  assert.equal(first.distance,508);
  assert.deepEqual(first.transit,{fare:null,walk:null,transfers:0,lines:['2 号线'],night:false});
  assert.equal(second.seconds,null);
  assert.equal(second.transit.walk,65);
  assert.equal(second.transit.fare,null);
  assert.equal(second.transit.transfers,null);
  assert.equal(second.distance,second.cumulative.at(-1));
});

test('malformed or incomplete alternatives never create a replacement straight line',()=>{
  const broken=[null,{}, {path:[a,a]}, {path:[[181,0],a]}, {path:['121.553,38.868',d]},
    {segments:[
      {transit_mode:'WALK',distance:100,transit:{path:[a,b]}},
      {transit_mode:'BUS',distance:500,transit:{on_station:{location:b},off_station:{location:d}}}
    ]}];
  const q=query();
  q.receive('complete',{plans:broken});
  assert.deepEqual(q.results,[['no_data',{routes:[]}]]);
  const fallback=query();
  fallback.receive('complete',{plans:[...broken,{path:[a,b,d]}]});
  const [[status,{routes}]]=fallback.results;
  assert.equal(status,'complete');
  assert.equal(routes.length,1);
  assert.deepEqual(routes[0].path,[a,b,d]);
});

test('discard stale results before plugin load and after dispatch',()=>{
  let active=true;
  const early=query({defer:true,active:()=>active}), late=query({active:()=>active});
  active=false;
  early.ready();
  late.receive('complete',{plans:[{path:[a,d]}]});
  assert.equal(early.requests,0);
  assert.equal(late.requests,1);
  assert.deepEqual(early.results,[]);
  assert.deepEqual(late.results,[]);
});

test('plugin failures and unsuccessful queries only return safe error codes',()=>{
  for(const overrides of [{plugin(){throw Error('example');}},{Transfer:undefined}]){
    const q=query({overrides});
    assert.equal(q.requests,0);
    assert.deepEqual(q.results,[['error','PLUGIN_LOAD_FAILED']]);
  }
  for(const [status,result,expected] of [
    ['error',{info:'INVALID_USER_KEY'},'INVALID_USER_KEY'],
    ['error','Error with URL and user data','ROUTE_FAIL'],
    ['no_data',undefined,'ROUTE_FAIL']
  ]){
    const q=query();
    q.receive(status,result);
    assert.deepEqual(q.results,[[status,expected]]);
  }
});

test('transit summary renders fare, line changes and walking distance then clears on mode change',()=>{
  const panel={ownerDocument:{createElement:tag=>({tag})},replaceChildren(){this.children=[];},
    append(node){this.children.push(node);}};
  renderTransit(panel,{fare:3.5,walk:1200,transfers:1,night:true,lines:['28 路（上行）','2 号线(北向)']});
  assert.equal(panel.hidden,false);
  assert.equal(panel.children[0].textContent,'预计 ¥3.5 · 换乘 1 次 · 步行 1.20 km · 夜班车');
  assert.equal(panel.children[1].textContent,'28 路 → 2 号线');
  renderTransit(panel,{fare:null,transfers:0});
  assert.equal(panel.children[0].textContent,'票价待确认 · 直达');
  renderTransit(panel,null);
  assert.equal(panel.hidden,true);
  assert.deepEqual(panel.children,[]);
});
