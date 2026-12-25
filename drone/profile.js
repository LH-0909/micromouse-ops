// Distance measured along the current 3D plan. Use the same unexpanded
// obstacle boxes as the planner, sampled only for this small display.
import {distance} from './mission.js';

export function profileSamples(path,obstacles,steps=160) {
  const arc=[0];
  for(let i=1;i<path.length;i++)arc.push(arc[i-1]+distance(path[i-1],path[i]));
  const terrain=[],line=[];
  let i=1;
  for(let n=0;n<=steps;n++){
    const d=arc.at(-1)*n/steps;
    while(i+1<path.length&&d>arc[i])i++;
    const a=path[i-1],b=path[i],t=(d-arc[i-1])/(arc[i]-arc[i-1]||1);
    const x=a[0]+(b[0]-a[0])*t,z=a[2]+(b[2]-a[2])*t;
    let top=0;
    for(const {min,max} of obstacles)if(x>=min[0]&&x<=max[0]&&z>=min[2]&&z<=max[2])top=Math.max(top,max[1]);
    terrain.push(top);
  }
  path.forEach((p,i)=>line.push([arc[i]/(arc.at(-1)||1),p[1]]));
  return {terrain,line};
}

export function altitudeProfile(canvas){
  const ctx=canvas.getContext('2d');
  let previous=null,points,lastTravel;
  return flight=>{
    if(!flight.result?.found||flight.path.length<2){
      canvas.parentNode.hidden=true;
      return;
    }
    canvas.parentNode.hidden=false;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    const scale=Math.min(2,window.devicePixelRatio);
    const width=Math.round(w*scale),height=Math.round(h*scale);
    if(previous!==flight.result){
      previous=flight.result;
      points=profileSamples(flight.path,flight.options.obstacles);
      lastTravel=-1;
    }else if(lastTravel===flight.travelled&&canvas.width===width&&canvas.height===height)return;
    lastTravel=flight.travelled;
    const {terrain,line}=points;
    canvas.width=width;canvas.height=height;
    ctx.scale(scale,scale);
    const left=24,right=w-6,base=h-10,top=10;
    const maxY=Math.max(20,Math.ceil(Math.max(...line.map(p=>p[1]),...terrain,flight.options.cruiseAltitude||0)/20)*20);
    const x=q=>left+(right-left)*q,y=v=>base-(base-top)*v/maxY;
    ctx.font='11px Kanit, monospace';ctx.textAlign='right';
    ctx.lineWidth=1;ctx.setLineDash([3,3]);
    for(const alt of [0,maxY/2,maxY]){
      ctx.fillStyle='#5d544e';ctx.fillText(alt,left-6,y(alt)+3);
      ctx.beginPath();ctx.moveTo(left,y(alt));ctx.lineTo(right,y(alt));
      ctx.strokeStyle='#35292033';ctx.stroke();
    }
    if(flight.options.cruiseAltitude!=null){
      const level=y(flight.options.cruiseAltitude);
      ctx.beginPath();ctx.moveTo(left,level);ctx.lineTo(right,level);
      ctx.strokeStyle='#ad390990';ctx.stroke();
    }
    ctx.setLineDash([]);
    const fill=ctx.createLinearGradient(0,top,0,base);
    fill.addColorStop(0,'#ff79352b');fill.addColorStop(1,'#ff793500');
    ctx.beginPath();ctx.moveTo(left,base);
    for(const [q,v] of line)ctx.lineTo(x(q),y(v));
    ctx.lineTo(right,base);ctx.fillStyle=fill;ctx.fill();
    const dx=(right-left)/(terrain.length-1);
    ctx.fillStyle='#79726b';
    terrain.forEach((v,i)=>{if(v)ctx.fillRect(left+dx*i,y(v),dx+.4,base-y(v));});
    ctx.beginPath();
    for(const [q,v] of line)ctx.lineTo(x(q),y(v));
    ctx.strokeStyle='#bb410e';ctx.lineWidth=1.7;ctx.stroke();
    const progress=Math.min(1,Math.max(0,(lastTravel-flight.offset)/previous.length));
    const px=x(progress),py=y(flight.position[1]);
    ctx.strokeStyle='#e2652c99';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px,base);ctx.stroke();
    for(const [r,color] of [[7,'#ff79352e'],[3.4,'#ff7638'],[1.7,'#ffffff']]){
      ctx.beginPath();ctx.arc(px,py,r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();
    }
  };
}
