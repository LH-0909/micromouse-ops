import {plan} from './planner.js';
export const metres=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
const blend=(a,b,f)=>({x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,z:a.z+(b.z-a.z)*f});

// The current segment is committed. Traffic changes only alter the route
// from its end, keeping the vehicle continuous during live replanning.
export class Journey {
  constructor(graph,options){
    this.g=graph; this.options={...options};
    this.records=[];this.time=0;this.travelled=0;this.replans=0;
    this.visited=[options.start];this.pos=graph.index.get(options.start);
    this.active=null;this.running=false;this.finished=false;
    this.closed=new Set();this.congestion={};this.hidden=null;
    this.scan=new Set();
    this.replan('初始规划',false);
    if(options.explore&&this.result.found){
      this.hidden=this.choose(true);
      this.note(this.hidden?'探索已开启，前方有一处未知阻断':'当前路线过短或没有可绕行的未知路段');
    }
  }
  note(message,warn=false){this.records.push({seconds:this.time,message,warn,node:this.visited.at(-1)})}
  get anchor(){return this.active?.to??this.visited.at(-1)}
  get rest(){return this.result.distance+(this.active?.left||0)}
  get eta(){return this.result.seconds+(this.active?this.active.left/this.active.v:0)}
  get possible(){return this.result.found&&!this.finished}
  get percent(){return this.finished?100:Math.min(99,Math.floor(100*this.travelled/Math.max(1,this.travelled+this.rest)))}
  get next(){return this.active?.id||this.result.edges[0]}
  get ahead(){return [this.pos,...this.result.path.slice(this.active?0:1).map(id=>this.g.index.get(id))]}
  get behind(){return [...this.visited.map(id=>this.g.index.get(id)),this.pos]}
  search(start,blocked){
    return plan(this.g,{...this.options,start,blocked,congestion:this.congestion});
  }
  replan(message,count=true){
    if(count)this.replans++;
    this.result=this.search(this.anchor,[...this.closed]);
    if(!this.result.found)this.running=false;
    this.note(message+(this.result.found?' · 扩展 '+this.result.expanded.length+' 个节点':' · 无通路，请清除事件或更换端点'),!this.result.found);
  }
  // Select a closure on the actual future itinerary. For unknown events
  // ensure an alternate route still exists from the point of detection.
  choose(unknown=false,slow=false){
    const {edges,path}=this.result;
    const candidates=edges.map((_,i)=>i).filter(i=>
      edges[i]!==this.hidden && (!unknown||i>0) && !(edges[i] in this.congestion));
    const mid=Math.floor(edges.length*(unknown?.5:.32));
    candidates.sort((a,b)=>Math.abs(a-mid)-Math.abs(b-mid));
    if(slow)return edges[candidates[0]];
    for(const i of candidates.slice(0,100)){
      const check=this.search(unknown?path[i]:this.anchor,[...this.closed,edges[i]]);
      if(check.found)return edges[i];
    }
    return unknown?null:edges[candidates[0]];
  }
  event(type){
    if(type==='clear'){
      this.closed.clear();this.hidden=null;this.congestion={};
      this.replan('已解除全部事件');return;
    }
    const jam=type==='slow',id=this.choose(false,jam);
    if(!id){this.note('没有可新增事件的前方路段',true);return}
    const name=this.g.segments.get(id).name;
    if(jam)this.congestion[id]=.06;
    else this.closed.add(id);
    this.note(name+(jam?' 模拟减速':' 临时封闭'),true);
    this.replan('已重算余程');
  }
  arrive(){
    this.visited.push(this.active.to);this.active=null;
    if(this.anchor===this.options.goal){
      this.running=false;this.finished=true;
      this.note('抵达终点 · '+Math.round(this.travelled)+' 米，重算 '+this.replans+' 次');
      return;
    }
    if(!this.options.explore)return;
    const here=this.anchor;
    for(const e of this.g.edges)if(e.a===here||e.b===here)this.scan.add(e.id);
    if(this.hidden&&this.scan.has(this.hidden)){
      this.closed.add(this.hidden);
      this.note('发现阻断 · '+this.g.segments.get(this.hidden).name,true);
      this.hidden=null;
      this.replan('探索改道');
    }
  }
  advance(dt){
    while(this.running&&dt>0){
      if(!this.active){
        const r=this.result, id=r.edges.shift();
        if(!id){this.running=false;break}
        const from=r.path.shift(),to=r.path[0];
        const a=this.g.index.get(from),b=this.g.index.get(to);
        const v=this.g.segments.get(id).speed*(this.congestion[id]??1)*(this.options.traffic?.[id+"@"+from]??1)/3.6;
        const d=metres(a,b);
        this.active={id,from,to,a,b,v,d,left:d};
        r.distance=Math.max(0,r.distance-d);r.seconds=Math.max(0,r.seconds-d/v);
      }
      const e=this.active, use=Math.min(e.left/e.v,dt);
      e.left-=use*e.v;dt-=use;this.time+=use;this.travelled+=use*e.v;
      this.pos=blend(e.a,e.b,1-e.left/(e.d||1));
      if(e.left<1e-5){this.pos=e.b;this.arrive()}
    }
  }
  report(){
    const point=id=>this.g.index.get(id);
    return {simulation:true,scene:this.g.scene,
      attribution:[0,3,4].includes(this.g.scene)?'© OpenStreetMap contributors (ODbL, https://www.openstreetmap.org/copyright)':this.g.scene===1?'© swisstopo':'City of Helsinki 3D Mesh CC BY 4.0',
      frame:this.g.scene===3?'metres east / south from 121.551,38.869 WGS84, z simulated':this.g.scene>=2?'metres east / south from model centre, z height':'metres east / south from LV95 (2632000,1171000), z elevation',
      options:this.options,seconds:this.time,travelledMeters:this.travelled,
      arrived:this.finished,found:this.result.found,remainingMetres:this.result.found?this.rest:null,
      remainingSeconds:this.result.found?this.eta:null,position:this.pos,completed:this.visited.map(point),
      remaining:this.ahead,closed:[...this.closed],slow:this.congestion,replans:this.replans,
      scannedEdges:this.scan.size,expanded:this.result.expanded.length,records:this.records};
  }
}
