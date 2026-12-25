import {mirror,cockpit} from './cockpit.js';
import * as T from './vendor/three.module.min.js';
const {clamp,lerp}=T.MathUtils;
const point=n=>new T.Vector3(n.x,n.z,n.y);
const delta=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
const half=(p,q)=>[(p[0]+q[0])*.5,(p[1]+q[1])*.5];
const tau=Math.PI*2, mint='#43ffbd',salmon='#ff7f68',blue='#8abaff';
export class Viewport {
  constructor(el,overlay,pick,viewChanged){
    this.el=el;this.overlay=overlay;this.c=overlay.getContext('2d');
    this.world=new T.Scene();this.world.background=new T.Color('#7997ad');
    this.renderer=new T.WebGLRenderer({canvas:el,antialias:true,alpha:false,powerPreference:'high-performance'});
    this.camera=new T.PerspectiveCamera(41,1,1,32000);
    this.target=new T.Vector3();this.viewChanged=viewChanged;this.pick=pick;
    this.mode='free';this.showNodes=false;this.dirty=true;
    this.attach();
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe(el);this.resize();
  }
  resize(){
    const w=this.el.clientWidth,h=this.el.clientHeight;
    if(!w||!h)return;
    this.w=w;this.h=h;this.camera.aspect=w/h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
    this.renderer.setSize(w,h,false);
    const dpr=Math.min(devicePixelRatio,2);
    this.overlay.width=w*dpr;this.overlay.height=h*dpr;
    this.c.setTransform(dpr,0,0,dpr,0,0);
    if(this.g && this.mode!=='follow')this.reset(this.mode);
    this.dirty=true;
  }
  load(g,trip){
    if(this.g)this.world.remove(this.g.model);
    this.g=g;this.world.add(g.model);
    this.harbour=g.scene>=2;
    this.world.background=new T.Color(g.scene>=3?'#a1cbe4':'#7997ad');
    this.world.fog=this.harbour?new T.Fog(0x96b4c9,1050,2350):new T.Fog(0xaac3d2,4350,9600);
    if(g.scene===3)this.world.fog=new T.Fog(0xb7d4dc,300,1300);
    this.setTrip(trip);
  }
  setTrip(trip){this.trip=trip;this.reset('free')}
  switchMode(mode){this.mode=mode;this.viewChanged(mode);this.dirty=true}
  reset(mode='free'){
    if(!this.trip)return;
    if(mode==='driver'&&this.g.scene!==4)mode='free';
    this.switchMode(mode);
    this.camera.fov=mode==='driver'?74:41;this.camera.near=mode==='driver'?.12:1;this.camera.updateProjectionMatrix();
    if(mode==='driver'){this.yaw=null;this.steer=0;this.look=0;this.tilt=.08;return}
    this.yaw=mode==='top'?0:this.harbour?-.62:this.g.scene===1?.26:.13;
    this.tilt=mode==='top'?Math.PI/2-.0001:mode==='follow'?.74:this.harbour?.86:.71;
    const list=this.trip.behind.concat(this.trip.ahead,this.g.index.get(this.trip.options.goal));
    const box=new T.Box3().setFromPoints(list.map(point));
    box.getCenter(this.target);
    const dim=box.getSize(new T.Vector3());
    const width=Math.abs(dim.x*Math.cos(this.yaw))+Math.abs(dim.z*Math.sin(this.yaw));
    const height=dim.z*Math.abs(Math.cos(this.yaw))+dim.x*Math.abs(Math.sin(this.yaw));
    const fit=Math.max(width*1.74/this.camera.aspect,(height*Math.sin(this.tilt)+dim.y*.5)*1.88);
    this.range=mode==='follow'?(this.harbour?220:this.g.scene?1150:680):
      Math.max(this.harbour?340:1300,fit);
    if(this.g.scene===0 && mode==='free')this.range*=1.03;
    if(this.harbour&&mode!=='top'&&mode!=='follow')this.range*=this.w<600?1.26:1.2;
    if(this.g.scene===3&&mode!=='follow'){
      this.range*=1.19;this.target.z+=this.range*.065;
      this.world.fog.near=this.range*.99;this.world.fog.far=this.range*3.6;
    }
    this.target.y+=Math.min(65,this.range*.028);
    this.dirty=true;
  }
  zoom(ratio){
    if(!this.g)return;
    if(this.mode==='driver'){this.camera.fov=clamp(this.camera.fov*ratio,35,92);this.camera.updateProjectionMatrix();this.dirty=true;return}
    this.range=clamp(this.range*ratio,this.harbour?48:210,this.harbour?2350:14700);
    this.dirty=true;
  }
  setCamera(){
    const d=this.range,a=this.yaw,t=this.tilt;
    if(this.mode==='driver'){
      const t=this.trip, pos=t.pos;
      let p=pos,remain=9;
      for(const n of t.ahead){
        const d=Math.hypot(n.x-p.x,n.y-p.y);
        if(d>remain){p={x:lerp(p.x,n.x,remain/d),y:lerp(p.y,n.y,remain/d)};break}
        remain-=d;p=n;
      }
      const now=performance.now(),dt=clamp((now-(this.clock||now))/1000,.001,.16);
      this.clock=now;
      const dest=(Math.hypot(p.x-pos.x,p.y-pos.y)>.1?Math.atan2(p.x-pos.x,pos.y-p.y):this.yaw??0);
      this.yaw??=dest;
      const turn=Math.atan2(Math.sin(dest-this.yaw),Math.cos(dest-this.yaw));
      this.yaw+=turn*(1-Math.exp(-10*dt));
      this.steer=lerp(this.steer,clamp(turn*2,-1,1),1-Math.exp(-7*dt));
      const angle=(this.yaw||0)+this.look;
      this.camera.position.set(pos.x,pos.z+(this.g.scene===4?2.9:1.22),pos.y);
      this.camera.lookAt(pos.x+Math.sin(angle),this.camera.position.y-Math.tan(this.tilt),pos.y-Math.cos(angle));
      mirror(this);
      this.renderer.render(this.world,this.camera);this.dirty=Math.abs(turn)>.003||Math.abs(this.steer)>.005;
      document.querySelector('#north').style.transform='rotate('+angle+'rad)';return;
    }
    if(this.mode==='follow')this.target.copy(point(this.trip.pos));
    this.camera.position.set(Math.sin(a)*Math.cos(t)*d,Math.sin(t)*d,Math.cos(a)*Math.cos(t)*d).add(this.target);
    this.camera.lookAt(this.target);this.camera.updateMatrixWorld();
    this.renderer.render(this.world,this.camera);
    document.querySelector('#north').style.transform='rotate('+(-a)+'rad)';
    this.dirty=false;
  }
  project(n){
    const v=point(n).project(this.camera);
    return [(v.x+1)*this.w*.5,(1-v.y)*this.h*.5,v.z<1&&v.z>0];
  }
  pan(dx,dy){
    const s=this.range*.75/this.h,c=Math.cos(this.yaw),b=Math.sin(this.yaw),v=dy/Math.sin(this.tilt);
    this.target.x-=s*(c*dx+b*v);
    this.target.z-=s*(-b*dx+c*v);
    const x=this.harbour?495:4900,y=this.harbour?495:3900;
    this.target.x=clamp(this.target.x,-x,x);this.target.z=clamp(this.target.z,-y,y);
    const z=this.g.heightAt(this.target.x,this.target.z);
    this.target.y=lerp(this.target.y,z,.28);
    this.dirty=true;
  }
  choose(clientX,clientY){
    const r=this.el.getBoundingClientRect(),ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2((clientX-r.left)/this.w*2-1,1-(clientY-r.top)/this.h*2),this.camera);
    const hit=ray.intersectObject(this.g.model,true)[0];
    if(!hit)return this.pick(null);
    const p=hit.point;
    let best=Infinity,selected;
    for(const n of this.g.selectable){
      const d=Math.hypot(n.x-p.x,n.y-p.z);
      if(d<best){best=d;selected=n}
    }
    this.pick(best>(this.harbour?80:350)?null:selected,best);
  }
  attach(){
    const el=this.el,pts=new Map();let gesture;
    el.oncontextmenu=e=>e.preventDefault();
    el.onwheel=e=>{e.preventDefault();this.zoom(Math.exp(clamp(e.deltaY*.0014,-.5,.5)))};
    el.onpointerdown=e=>{
      if(!this.g)return;
      el.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);
      if(pts.size===1)gesture={origin:[e.clientX,e.clientY],moved:false,pan:e.button!==0||e.shiftKey};
      else gesture.moved=true;
    };
    el.onpointermove=e=>{
      if(!pts.has(e.pointerId))return;
      const q=[e.clientX,e.clientY],p=pts.get(e.pointerId),old=[...pts.values()];
      if(!gesture.moved && delta(q,gesture.origin)<4)return;
      gesture.moved=true;pts.set(e.pointerId,q);
      if(this.mode==='driver'){
        this.look+=(p[0]-q[0])*.005;this.tilt=clamp(this.tilt+(p[1]-q[1])*.004,-.8,.8);this.dirty=true;return;
      }
      if(pts.size===2){
        if(this.mode==='follow')this.switchMode('free');
        const now=[...pts.values()],m=half(...old),n=half(...now);
        this.zoom(delta(...old)/Math.max(1,delta(...now)));this.pan(n[0]-m[0],n[1]-m[1]);
      }else if(pts.size===1){
        const dx=q[0]-p[0],dy=q[1]-p[1];
        if(gesture.pan){
          if(this.mode==='follow')this.switchMode('free');
          this.pan(dx,dy);
        }else{
          if(this.mode==='top')this.switchMode('free');
          this.yaw-=dx*.006;
          this.tilt=clamp(this.tilt+dy*.005,.26,Math.PI/2-.0001);
        }
      }
      this.dirty=true;
    };
    el.onpointerup=e=>{
      if(pts.has(e.pointerId)&&!gesture.moved&&!gesture.pan)this.choose(e.clientX,e.clientY);
      pts.delete(e.pointerId);
    };
    el.onlostpointercapture=e=>pts.delete(e.pointerId);
  }
  path(nodes,color,width,arrows=false){
    const c=this.c,p=nodes.map(n=>this.project(n));
    c.beginPath();
    for(let i=0;i<p.length;i++){
      const [x,y,front]=p[i];
      if(front&&p[i-1]?.[2])c.lineTo(x,y);else c.moveTo(x,y);
    }
    c.lineJoin='round';c.lineCap='round';
    c.lineWidth=width+4;c.strokeStyle='#091e32dc';c.stroke();
    c.lineWidth=width;c.strokeStyle=color;c.stroke();
    if(!arrows)return;
    let d=33;
    for(let i=1;i<p.length;i++){
      const a=p[i-1],b=p[i],len=delta(a,b);
      if(!a[2]||!b[2]||len===0||len>5000)continue;
      while(d<len){
        c.save();c.translate(lerp(a[0],b[0],d/len),lerp(a[1],b[1],d/len));c.rotate(Math.atan2(b[1]-a[1],b[0]-a[0]));
        c.strokeStyle='#0b7054';c.lineWidth=2;
        c.beginPath();c.moveTo(-2,-2.6);c.lineTo(1,0);c.lineTo(-2,2.6);c.stroke();
        c.restore();d+=73;
      }
      d-=len;
    }
  }
  dot(x,y,r,color){
    const c=this.c;c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,tau);c.fill();
  }
  label(id,name,end,shift){
    const c=this.c,[x,y,front]=this.project(this.g.index.get(id));
    if(!front||x<0||x>this.w||y<0||y>this.h)return;
    const color=end?salmon:mint,phone=this.w<600;
    c.font='bold '+(phone?11:13)+'px "Microsoft YaHei",sans-serif';
    const w=Math.ceil(c.measureText(name).width)+42,h=phone?27:31;
    const left=clamp(x-w/2,5,this.w-w-62);
    const top=shift?y+20:y-h-22;
    c.beginPath();c.moveTo(x,y);c.lineTo(x,shift?top:top+h);c.lineWidth=2;c.strokeStyle=color;c.stroke();
    this.dot(x,y,9,'#122436');this.dot(x,y,7,'#fff');this.dot(x,y,5,color);
    c.fillStyle='#091723ed';c.strokeStyle='#ffffff75';c.lineWidth=1;
    c.beginPath();c.roundRect(left,top,w,h,6);c.fill();c.stroke();
    c.fillStyle=color;c.beginPath();c.roundRect(left+4,top+4,h-8,h-8,4);c.fill();
    c.fillStyle='#091723';c.textBaseline='middle';c.textAlign='center';c.fillText(end?'终':'起',left+h/2,top+h/2+1);
    c.fillStyle='#fff';c.textAlign='left';c.fillText(name,left+h+4,top+h/2+1);
  }
  draw(){
    if(!this.g)return;
    this.c.clearRect(0,0,this.w,this.h);
    if(this.dirty||this.mode==='follow'||this.mode==='driver')this.setCamera();
    const g=this.g,t=this.trip,c=this.c;
    if(this.mode==='driver'){
      const path=t.ahead,loc=t.pos;
      const u=Math.min(this.w<560?90:140,this.h*.2),left=18,top=this.h-u-(this.w<560?140:225);
      c.save();c.beginPath();c.roundRect(left,top,u,u,8);c.clip();c.fillStyle='#041b17e6';c.fillRect(left,top,u,u);
      c.translate(left+u/2,top+u*.64);c.rotate(-(this.yaw||0));
      const p=n=>[(n.x-loc.x)*u/205,(n.y-loc.y)*u/205];
      c.beginPath();
      for(const e of g.edges){c.moveTo(...p(g.index.get(e.a)));c.lineTo(...p(g.index.get(e.b)))}
      c.lineWidth=3;c.strokeStyle='#52716a';c.stroke();
      c.beginPath();path.forEach((n,i)=>i?c.lineTo(...p(n)):c.moveTo(...p(n)));
      c.lineWidth=4;c.strokeStyle=mint;c.stroke();this.dot(0,0,6,'#fff');this.dot(0,0,4,'#009775');c.restore();
      const close=[];
      for(let j=1;j<path.length;j++){
        const a=path[j-1],b=path[j],d=Math.ceil(Math.hypot(a.x-b.x,a.y-b.y));
        for(let k=1;k<=d&&close.length<35;k++)close.push({x:lerp(a.x,b.x,k/d),y:lerp(a.y,b.y,k/d),z:lerp(a.z,b.z,k/d)+.18});
        if(close.length>=35)break;
      }
      this.path(close,mint,5);
      for(let i=4;i<close.length-1;i+=5){
        const [x,y,f]=this.project(close[i]),[u,v]=this.project(close[i+1]);
        if(!f||y<0||y>this.h)continue;
        c.save();c.translate(x,y);c.rotate(Math.atan2(v-y,u-x));c.scale(8/i,8/i);
        c.beginPath();c.moveTo(-5,-9);c.lineTo(2,0);c.lineTo(-5,9);
        c.lineWidth=6;c.strokeStyle='#066350';c.stroke();c.lineWidth=3;c.strokeStyle='#f3fffc';c.stroke();c.restore();
      }
      cockpit(this);
      return;
    }
    if(this.showNodes){
      for(const id of t.result.expanded){
        const [x,y,front]=this.project(g.index.get(id));
        if(front)this.dot(x,y,2.1,'#fed961c9');
      }
    }
    const past=t.behind,ahead=t.ahead;
    const sw=this.w<600?5:7;
    if(past.length>1)this.path(past,blue,sw-1);
    this.path(ahead,mint,sw,true);
    for(const id of [...t.closed,...Object.keys(t.congestion)]){
      const e=g.segments.get(id),a=g.index.get(e.a),b=g.index.get(e.b);
      const stop=t.closed.has(id),col=stop?'#ff674e':'#ffc04b';
      this.path([a,b],col,5);
      const [x,y,f]=this.project({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});
      if(f){
        this.dot(x,y,12,'#182131');this.dot(x,y,10,col);
        c.fillStyle='#172130';c.font='bold 17px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText(stop?'×':'!',x,y+1);
      }
    }
    const {start,goal}=t.options;
    const siteName=id=>g.sites.find(n=>n.id===id)?.name||'地图选点';
    const a=this.project(g.index.get(start)),b=this.project(g.index.get(goal));
    if(g.scene===3){
      const occupied=[a,b];
      for(const site of g.sites){
        const [x,y,front]=this.project(g.index.get(site.id));
        if(!front||x<52||x>this.w-72||y<95||y>this.h-152||occupied.some(([u,v])=>Math.abs(u-x)<130&&Math.abs(v-y)<65))continue;
        occupied.push([x,y]);c.save();c.font='bold 12px Microsoft YaHei';c.textAlign='center';c.fillStyle='#041913cc';
        const w=c.measureText(site.name).width+18;c.fillRect(x-w/2,y-24,w,22);c.fillStyle='#dcfff0';c.fillText(site.name,x,y-9);this.dot(x,y+2,3,mint);c.restore();
      }
    }
    this.label(start,siteName(start),false,Math.abs(a[0]-b[0])<170 && Math.abs(a[1]-b[1])<75);
    this.label(goal,siteName(goal),true,false);
    if(t.time>0&&!t.finished){
      const [x,y,front]=this.project(t.pos);if(!front)return;
      const p=ahead.slice(1).map(n=>this.project(n)).find(q=>delta(q,[x,y])>3);
      if(g.scene!==0){
        const ground=this.project({...t.pos,z:g.heightAt(t.pos.x,t.pos.y)});
        c.strokeStyle='#fff';c.lineWidth=1.5;c.setLineDash([3,4]);
        c.beginPath();c.moveTo(x,y);c.lineTo(ground[0],ground[1]);c.stroke();c.setLineDash([]);
      }
      if(t.options.explore){
        this.dot(x,y,38,'#50ffc734');c.strokeStyle='#d4ffedbb';c.lineWidth=1;c.stroke();
      }
      this.dot(x,y,19,'#06364270');this.dot(x,y,14,'white');this.dot(x,y,12,'#1164fa');
      c.save();c.translate(x,y);if(p)c.rotate(Math.atan2(p[1]-y,p[0]-x));
      c.fillStyle='white';c.beginPath();c.moveTo(8,0);c.lineTo(-6,-7);c.lineTo(-3,0);c.lineTo(-6,7);c.fill();c.restore();
    }
  }
}
