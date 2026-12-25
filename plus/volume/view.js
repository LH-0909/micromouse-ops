import {coords,index} from './search.js';
const night=['#ff8948','#ffa571','#dab499','#bebbb7'];
const day=['#c54a0e','#8a3011','#171513','#796f65'];
const tau=2*Math.PI;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const mix=(x,y,t)=>x+(y-x)*t;

export class VolumeView{
  get colors(){return this.light?day:night}
  constructor(canvas){
    this.canvas=canvas;this.ctx=canvas.getContext('2d');
    this.back=document.createElement('canvas');
    this.fit();
    new ResizeObserver(()=>this.resize()).observe(canvas);
    const touches=new Map();
    canvas.onpointerdown=e=>{
      canvas.setPointerCapture(e.pointerId);touches.set(e.pointerId,[e.clientX,e.clientY]);
    };
    canvas.onpointermove=e=>{
      if(!touches.has(e.pointerId))return;
      const [x,y]=touches.get(e.pointerId),u=e.clientX,v=e.clientY;
      if(touches.size===2){
        const [a,b]=[...touches].find(([k])=>k!==e.pointerId)[1];
        this.zoom=clamp(this.zoom*Math.hypot(u-a,v-b)/Math.max(1,Math.hypot(x-a,y-b)),.5,4);
      }else if(e.shiftKey||e.buttons===2){
        this.panX+=u-x;this.panY+=v-y;
      }else{
        this.yaw+=(u-x)*.008;this.tilt=clamp(this.tilt+(v-y)*.006,.12,Math.PI/2);
      }
      touches.set(e.pointerId,[u,v]);this.invalidate();
    };
    canvas.onlostpointercapture=e=>touches.delete(e.pointerId);
    canvas.oncontextmenu=e=>e.preventDefault();
    canvas.onwheel=e=>{e.preventDefault();this.zoom=clamp(this.zoom*Math.exp(-e.deltaY*.001),.5,4);this.invalidate()};
  }
  resize(){
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    if(!w||!h)return;
    this.w=w;this.h=h;this.dpr=Math.min(devicePixelRatio,2);
    this.canvas.width=this.back.width=w*this.dpr;
    this.canvas.height=this.back.height=h*this.dpr;
    this.invalidate();
  }
  fit(top=false){
    this.yaw=top?0:.48;this.tilt=top?Math.PI/2:.57;this.zoom=1;
    this.panX=this.panY=0;this.invalidate();
  }
  invalidate(){
    this.dirty=true;
    if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.draw()});
  }
  set(m){this.m=m;this.invalidate()}
  polygon(points,col,line){
    const c=this.c;c.beginPath();
    points.forEach((p,i)=>{const [x,y]=this.project(...p);if(i)c.lineTo(x,y);else c.moveTo(x,y)});
    c.closePath();c.fillStyle=col;c.fill();
    if(line){c.strokeStyle=line;c.lineWidth=.8;c.stroke()}
  }
  stroke(points,col,width){
    const c=this.c;c.beginPath();
    points.forEach((p,i)=>{const [x,y]=this.project(...p);if(i)c.lineTo(x,y);else c.moveTo(x,y)});
    c.strokeStyle=col;c.lineWidth=width;c.stroke();
  }
  disc(p,r,col){
    const [x,y]=this.project(...p),c=this.c;
    c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=col;c.fill();
  }
  box(x,y,z,size,height,top,side,face,line){
    const a=x-size,b=x+size,u=y-size,v=y+size,t=z+height;
    const i=this.sin>0?b:a,j=this.cos>0?v:u;
    this.polygon([[i,u,z],[i,v,z],[i,v,t],[i,u,t]],side,line);
    this.polygon([[a,j,z],[b,j,z],[b,j,t],[a,j,t]],face,line);
    this.polygon([[a,u,t],[b,u,t],[b,v,t],[a,v,t]],top,line);
  }
  background(){
    const {w,h,m,dpr}=this,c=this.c=this.back.getContext('2d');
    c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);c.lineJoin='round';
    const sn=this.sin=Math.sin(this.yaw),cs=this.cos=Math.cos(this.yaw);
    const st=Math.sin(this.tilt),ct=Math.cos(this.tilt);
    const space=this.spread?1.75:1;
    const tiles=[],shafts=[],shaftsAt=new Set(),light=this.light;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    const pos=(x,y,z)=>[x*cs-y*sn,(x*sn+y*cs)*st-z*space*ct];
    const layer=m.x*m.y;
    for(let i=0;i<m.cells.length;i++){
      if(m.cells[i]<0)continue;
      const [x,y,z]=coords(m,i),v=m.cells[i],[a,b]=pos(x,y,z);
      minX=Math.min(minX,a);minY=Math.min(minY,b);maxX=Math.max(maxX,a);maxY=Math.max(maxY,b);
      const below=m.cells[i-layer],above=m.cells[i+layer];
      if(v>0&&below>0&&above>0&&[[-1,0],[1,0],[0,1],[0,-1]].every(([dx,dy])=>!(m.cells[index(m,x+dx,y+dy,z)]>0))){
        shafts.push([x,y,z]);shaftsAt.add(i);continue;
      }
      // Show a floor at a platform's underside and the landing above each shaft.
      if(z>0&&v===1&&below>=0&&!shaftsAt.has(i-layer))continue;
      tiles.push({x,y,z,v,depth:(x*sn+y*cs)*ct+z*space*st});
    }
    const unit=this.unit=Math.max(.1,Math.min((w-52)/(maxX-minX+2.8),(h-75)/(maxY-minY+2.7)))*this.zoom;
    this.project=(x,y,z)=>{
      const [a,b]=pos(x,y,z);return [w/2+this.panX+(a-(maxX+minX)/2)*unit,h/2+8+this.panY+(b-(maxY+minY)/2)*unit];
    };
    for(let i=-14;i<=m.x+14;i++)this.stroke([[i-.5,-14,-.65],[i-.5,m.y+14,-.65]],light?'#726f6b21':'#65625e2a',.8);
    for(let i=-14;i<=m.y+14;i++)this.stroke([[-14,i-.5,-.65],[m.x+14,i-.5,-.65]],light?'#726f6b21':'#65625e2a',.8);
    const guide=light?'#716e6a69':'#a19e9a54';
    c.setLineDash([3,5]);
    for(const x of [-.5,m.x-.5])for(const y of [-.5,m.y-.5])this.stroke([[x,y,-.5],[x,y,m.z-.5]],guide,1);
    for(const z of [-.5,m.z-.5])this.stroke([[-.5,-.5,z],[m.x-.5,-.5,z],[m.x-.5,m.y-.5,z],[-.5,m.y-.5,z],[-.5,-.5,z]],guide,1);
    c.setLineDash([]);
    for(const [x,y,z] of shafts){
      const cap=m.cells[index(m,x,y,z+1)]>0?1:.5;
      for(const d of [-.21,.21])this.stroke([[x+d,y,z-1],[x+d,y,z+cap]],light?'#423931':'#e7cfc4af',1.3);
      for(let i=0;i<4;i++)this.stroke([[x-.21,y,z+i/4-.5],[x+.21,y,z+i/4-.5]],'#7e7b77',1);
    }
    tiles.sort((a,b)=>a.depth-b.depth);
    for(const {x,y,z,v} of tiles){
      if(v===0){
        if(light)this.box(x,y,z-.46,.477,.96,this.ghost?'#8d8a8633':'#adaaa6',this.ghost?'#65625e44':'#64615d',this.ghost?'#6f6c6855':'#84817d','#f2efeb90');
        else this.box(x,y,z-.46,.477,.96,this.ghost?'#b4b1ad33':'#8c8985',this.ghost?'#605d5944':'#423f3b',this.ghost?'#5c595555':'#56534f','#cdcac659');
      }else{
        const floor=z===0?'#312e2a':z<5?'#36332f':'#35322e';
        if(light)this.box(x,y,z-.49,.48,.2,v>1?'#e29157':z===0?'#c4bdb5':z<5?'#dbd3ca':'#e5ddd5','#877f77','#9e948a',v>1?'#ffa571':'#817e7a6e');
        else this.box(x,y,z-.49,.48,.20,v>1?'#8a3011':floor,'#211e1a','#26231f',v>1?'#ffa571b3':'#85827e80');
        if(v>1&&unit>=17){
          const [a,b]=this.project(x,y,z-.27);c.fillStyle=light?'#4d4a46':'#dfdcd8';c.font='bold 10px monospace';c.textAlign='center';c.fillText(String(v),a,b+3);
        }
      }
    }
    if(this.plane!=null){
      const z=this.plane,edge=[[-.5,-.5,z],[m.x-.5,-.5,z],[m.x-.5,m.y-.5,z],[-.5,m.y-.5,z]];
      this.polygon(edge,light?'#bb410f17':'#ff793513',light?'#933608':'#ffd1b3');
      this.stroke([...edge,edge[0]],light?'#933608':'#ffd1b3',1.6);
      const [u,v]=this.project(...edge[0]);c.fillStyle=light?'#44413d':'#ff9d68';c.font='bold 12px monospace';c.textAlign='left';c.fillText('Z '+z,u+4,v-7);
    }
    this.dirty=false;
  }
  marker(id,label,color){
    const p=coords(this.m,id),[x,y]=this.project(...p),c=this.c;
    const half=this.w<600?23:30;
    const left=clamp(x-half,3,Math.max(3,this.w-half*2-3));
    const top=y<63?y+16:y-43;
    this.disc(p,11,color+'44');this.disc(p,7,'#171410');this.disc(p,4.4,color);
    c.strokeStyle=color;c.lineWidth=1;c.beginPath();c.moveTo(x,y);c.lineTo(x,top+10);c.stroke();
    c.fillStyle='#171410';c.beginPath();c.roundRect(left,top,half*2,21,4);c.fill();c.stroke();
    c.font='bold 11px "Microsoft YaHei"';c.textAlign='center';c.fillStyle=color;c.fillText(label+' Z'+p[2],left+half,top+15);
  }
  draw(){
    if(!this.m||!this.w||!this.runs)return;
    if(this.dirty)this.background();
    const c=this.c=this.ctx,m=this.m,d=this.dpr;
    c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,this.canvas.width,this.canvas.height);c.drawImage(this.back,0,0);
    c.setTransform(d,0,0,d,0,0);c.lineCap=c.lineJoin='round';
    const colors=this.colors;
    const R=clamp(this.unit*.095,1.2,3.4);
    for(let k=0;k<this.runs.length;k++){
      const run=this.runs[k],count=Math.min(run.expanded.length,Math.floor(this.progress));
      if(this.search){
        c.globalAlpha=(this.runs.length===1?.72:.51)*(count>400?.57:1);
        const color=this.runs.length>1?colors[k]:this.light?'#64564a':'#ede6dc';
        c.fillStyle=color;c.strokeStyle=color+'73';c.lineWidth=1;
        c.beginPath();
        for(let i=0;i<count;i++){
          const id=run.expanded[i],from=run.links[i];
          const [x,y]=this.project(...coords(m,id));
          if(from>=0){c.moveTo(...this.project(...coords(m,from)));c.lineTo(x,y)}
          c.fillRect(x-R*.7,y-R*.7,R*1.4,R*1.4);
        }
        c.stroke();c.globalAlpha=1;
      }
      if(count<run.expanded.length&&count){
        const p=coords(m,run.expanded[count-1]);
        this.disc(p,12,colors[k]+'55');this.disc(p,5,colors[k]);this.disc(p,2.5,'white');
      }
    }
    for(let k=0;k<this.runs.length;k++){
      const r=this.runs[k],n=this.progress-r.expanded.length;
      if(!r.found||n<0)continue;
      const path=r.path.slice(0,Math.floor(n)+1).map(i=>coords(m,i));
      if(path.length<r.path.length){
        const a=path.at(-1),b=coords(m,r.path[path.length]);
        path.push(a.map((v,i)=>mix(v,b[i],n%1)));
      }
      const wide=clamp(this.unit*.18,2.8,6);
      if(k)c.setLineDash([7,6+k*7]);
      this.stroke(path,this.light?'#fdfcfbf5':'#15120edf',wide+4);
      c.shadowColor=colors[k]+'aa';c.shadowBlur=this.light?4:10;
      this.stroke(path,colors[k],wide);c.shadowBlur=0;c.setLineDash([]);
      for(let i=1;i<path.length;i++){
        if(path[i][2]!==path[i-1][2]){
          this.disc(path[i],wide*.85,colors[k]);this.disc(path[i],wide*.42,'#ffffff');
        }
      }
      if(n<r.path.length-1){this.disc(path.at(-1),8,colors[k]);this.disc(path.at(-1),4,'#ffffff')}
    }
    this.marker(m.start,'起','#fff5e8');
    this.marker(m.goal,'终','#ff7033');
    const o=[41,this.h-42];
    for(const [p,label,color] of [[[1,0,0],'X',this.light?'#8a3011':'#ffa571'],[[0,1,0],'Y',this.light?'#9e451f':'#ff7935'],[[0,0,1],'Z',this.light?'#735d50':'#dab499']]){
      const a=this.project(...p),b=this.project(0,0,0),dx=(a[0]-b[0])*26/this.unit,dy=(a[1]-b[1])*26/this.unit;
      c.strokeStyle=c.fillStyle=color;c.beginPath();c.moveTo(...o);c.lineTo(o[0]+dx,o[1]+dy);c.lineWidth=1.5;c.stroke();
      c.font='bold 11px monospace';c.fillText(label,o[0]+dx*1.35,o[1]+dy*1.35+3);
    }
  }
}
