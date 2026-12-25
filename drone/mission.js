import {coreRoute, dwellSeconds, box} from './site.js';
import {segmentClear} from './planner.js';

export const distance = (a,b)=>Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
export function timestamp(t) {
  return [Math.floor(t / 60), Math.floor(t % 60)].map(v=>String(v).padStart(2,'0')).join(':');
}

// Distance along straight, collision-checked segments. Scalar acceleration avoids
// corner-cutting and guarantees the aircraft stops at the sampling position.
const cruise = (a,b)=>Math.min(7, 3 * distance(a,b) / (Math.abs(a[1]-b[1]) || 1e-9));
export function estimate(result,remainingDwell=0) {
  const {path, legs} = result;
  let seconds = legs.filter(l=>!l.returning).length*dwellSeconds;
  if(remainingDwell && !legs[0]?.returning)seconds+=remainingDwell-dwellSeconds;
  for(let i=1; i<path.length; ++i) {
    const d=distance(path[i-1],path[i]), v=cruise(path[i-1],path[i]);
    if(d) seconds += d > v*v/4 ? d/v + v/4 : 2*Math.sqrt(d/4);
  }
  return seconds;
}

export class Flight {
  constructor(notify = ()=>{}, route=coreRoute) {
    this.notify = notify;
    this.route=route;
    this.stations=route.stations;
    this.start=route.start;
    this.end=route.end;
    this.circular=distance(this.start,this.end)<.01;
    this.position=[...this.start];
    this.velocity=[0,0,0];
    this.heading=2.56;
    this.offset=this.elapsed=this.travelled=this.done=this.dwell=0;
    this.index=1;
    this.path=[];
    this.phase='idle';
    this.running=false;
  }
  get total() { return this.offset + (this.result?.length || 0); }
  get progress() { return this.phase==='complete' ? 100 : this.total ? Math.min(99,Math.floor(100*this.travelled/this.total)) : 0; }
  get canPlay() { return this.path.length>1 && this.phase!=='complete'; }
  stop() {this.running=false; this.velocity=[0,0,0];}
  accept(result, options) {
    this.stop();
    this.options=options;
    this.result=result;
    this.index=1;
    this.offset=this.travelled;
    this.path=result.found ? result.path : [];
    this.phase=!result.found?'failed':this.path.length<2?'complete':this.elapsed?'paused':'ready';
  }
  toggle() {
    if(this.running) {this.stop(); this.phase='paused';}
    else if(this.canPlay) {this.running=true; this.phase=this.dwell?'sampling':'moving';}
  }
  step(seconds) {
    // Bounded substeps keep results stable across slow displays and replay rates.
    while (this.running && seconds>1e-8) {
      const dt=Math.min(seconds,1/60);
      seconds-=dt;
      this.elapsed+=dt;
      if(this.dwell>0) {
        this.dwell=Math.max(0,this.dwell-dt);
        if(this.dwell<1e-7) {
          this.dwell=0; this.done++;
          this.notify(this.stations[this.done-1].name+' · 已完成模拟采样');
          this.phase='moving';
        }
        continue;
      }
      const next=this.path[this.index], delta=next.map((v,i)=>v-this.position[i]);
      const d=Math.hypot(...delta), cap=cruise(this.position,next);
      const speed=Math.min(cap, Math.hypot(...this.velocity)+4*dt, Math.sqrt(8*d));
      const length=Math.min(d,speed*dt);
      const candidate=d===length?next:this.position.map((v,i)=>v+delta[i]*length/d);
      const {obstacles,clearance}=this.options;
      if(!segmentClear(this.position,candidate,obstacles,clearance)) {
        this.stop(); this.phase='blocked'; return;
      }
      this.travelled+=length;
      this.position=[...candidate];
      this.velocity=d?delta.map(n=>n*speed/d):[0,0,0];
      if (Math.hypot(delta[0],delta[2])>.01) {
        const turn=Math.atan2(-delta[0],-delta[2])-this.heading;
        this.heading+=Math.atan2(Math.sin(turn), Math.cos(turn))*(1-Math.exp(-dt*3));
      }
      if(length===d) {
        this.velocity=[0,0,0];
        this.index++;
        if(this.done<this.stations.length && distance(next,this.stations[this.done].point)<.01) {
          this.phase='sampling'; this.dwell=dwellSeconds;
          this.notify('到达'+this.stations[this.done].name+' · 悬停采样');
        } else if(this.index===this.path.length) {
          this.stop(); this.phase='complete';
          this.notify(this.circular?'巡检完成 · 已返回起点':'巡检完成 · 已抵达终点');
        }
      }
    }
  }
  // Place the virtual closure on the remaining route, clear of all mandatory stops.
  closure(extra) {
    const points=[this.position,...this.path.slice(this.index)];
    const fixed=[this.position,this.start,this.end,...this.stations.map(s=>s.point)];
    for(let i=1;i<points.length;i++) {
      const a=points[i-1], b=points[i];
      for(const ratio of [.5,.7,.3]) {
        const p=a.map((v,j)=>v+(b[j]-v)*ratio);
        const obstacle=box(p[0],p[2],20,20,Math.min(120,p[1]+10));
        if(fixed.every(v=>segmentClear(v,v,[obstacle],7)) && segmentClear(p,p,extra,6)) return obstacle;
      }
    }
    return null;
  }
}

export function search(options, signal) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./planner-worker.js',import.meta.url),{type:'module'});
    const finish=(err,result)=>{
      signal.removeEventListener('abort',cancel);
      worker.terminate();
      err?reject(err):resolve(result);
    };
    const cancel=()=>finish(new DOMException('规划已取消','AbortError'));
    signal.addEventListener('abort',cancel,{once:true});
    worker.onerror=e=>finish(new Error(e.message || '无法加载规划线程'));
    worker.onmessage=({data})=>finish(data.error?new Error(data.error):null,data.result);
    worker.postMessage({options});
  });
}
