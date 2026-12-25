import {buildings,roads,groves,landmarks,bounds} from './site.js';
import {bridgePoint,coastZ as coast} from './districts.js';

const [X,,Z] = bounds.max;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const routeOrange = '#ff7638', water = '#35322e', ink = '#1b1814';
const ivory = '#fffaf3', orange = '#ff8950';
const valid = p => p && Number.isFinite(p[0]) && Number.isFinite(p[2]);

function circle(ctx, x, y, r, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function line(ctx, x, y, u, v, color, width = 1) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(u, v);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
function plate(ctx, x, y, w, h, color, radius = 4) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

// Geometry is painted once per camera change, independently of the live aircraft.
function ground(ctx, {w,h,k,cx,cz}, large) {
  const px = 1/k, left = cx-w*px/2, top = cz-h*px/2;
  const right = left+w*px, bottom = top+h*px;
  const visible = (x,z,a,b) => x+a/2>left && x-a/2<right && z+b/2>top && z-b/2<bottom;
  const rect = (x,z,a,b,fill) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x-a/2,z-b/2,a,b);
  };
  ctx.save();
  ctx.translate(w/2-k*cx,h/2-k*cz);
  ctx.scale(k,k);
  rect(cx,cz,w*px,h*px,'#312e2a');
  const sea = ctx.createLinearGradient(0,-Z,0,coast);
  sea.addColorStop(0,'#24211d');
  sea.addColorStop(.87,'#3c3935');
  sea.addColorStop(1,'#56534f');
  rect(cx,coast-1000,w*px,2000,sea);
  if (large && top<coast) {
    ctx.beginPath();
    for(let i=0; i<10; i++){
      const wave=x=>coast-7-16*i+3*Math.sin(x/52+i*.2)+2*Math.cos(x/22)-5*Math.cos(x/134);
      ctx.moveTo(left,wave(left));
      for(let x=left+4;x<=right+4;x+=4)ctx.lineTo(x,wave(x));
    }
    ctx.strokeStyle='#dab49920';ctx.lineWidth=.75*px;ctx.stroke();
  }
  rect(cx,coast,w*px,Math.max(px,2),'#8e8b87');
  for (const [x,z,a,b] of groves) {
    if (!visible(x,z,a,b))continue;
    rect(x,z,a,b,'#474440');
    if(k>.3) {
      for(let i=2;i<Math.max(a,b);i+=5) {
        const u=x+(a>b?i-a/2:0),v=z+(a>b?0:i-b/2);
        circle(ctx,u,v,2.7,i%2?'#56534f':'#9e451f');
      }
    }
  }
  // Draw all curb outlines first so the intersections stay open.
  for (const [x,z,a,b] of roads) rect(x,z,a+2,b+2,'#696662');
  for (const [x,z,a,b] of roads) rect(x,z,a,b,'#221f1b');
  if(k>.42){
    ctx.beginPath();
    for(const [x,z,a,b] of roads) {
      if(!visible(x,z,a,b)) continue;
      const u=a>b?a/2:0,v=b>a?b/2:0;
      ctx.moveTo(x-u,z-v);ctx.lineTo(x+u,z+v);
    }
    ctx.setLineDash([4,5]);ctx.lineWidth=.65*px;ctx.strokeStyle='#9996928c';
    ctx.stroke();ctx.setLineDash([]);
  }
  rect(4,-10,21,17,water);
  for (const [x,z,a,b,y,style] of buildings) {
    if(!visible(x,z,a+20,b+20))continue;
    const shadow = Math.min(y*.24,10);
    rect(x+shadow,z+shadow,a,b,'#1b1814ad');
    const color = ['#4d4a46','#65625e','#605d59','#504d49','#6f6c68'][style] ?? '#595652';
    rect(x,z,a,b,color);
    if(k<.35)continue;
    const edge = Math.min(px,1.5);
    rect(x,z-b/2,a,edge,'#b5b2aea6');
    rect(x-a/2,z,edge,b,'#b5b2aea6');
    rect(x,z+b/2,a,edge,'#3f3c38');
    if(a*k>11 && b*k>8) {
      if(style===4){
        circle(ctx,x,z,Math.min(a,b)*.38,'#3d3a36');
        ctx.strokeStyle='#cbc8c4';ctx.lineWidth=1.2*px;ctx.stroke();
        ctx.fillStyle='#dedbd7';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.font='bold 11px Arial';ctx.fillText('H',x,z);
      }else{
        rect(x-a*.1,z-b*.21,a*.56,b*.27,'#302d29');
        rect(x+a*.31,z-b*.21,a*.13,b*.29,'#83807c');
        rect(x+a*.31,z+b*.12,a*.13,b*.2,'#7d7a76');
        if(a*k>24)for(let j=0;j<5;j++)rect(x+a*(j*.11-.32),z-b*.21,.45,b*.27,'#5a5753');
      }
    }
  }
  for (const {point:[x,,z],shape,w:a,d:b} of landmarks) {
    if(!shape || !visible(x,z,a+10,b+110))continue;
    ctx.save();
    ctx.translate(x,z);
    const block=(u,v,width,depth,fill)=>rect(u,v,width,depth,fill);
    if (shape==='bridge') {
      ctx.beginPath();
      for(let i=-32; i<=32;i++) {
        const [u,,v]=bridgePoint(i/32);
        ctx.lineTo(u-x,v-z);
      }
      for(const [size,tint] of [[19,'#918e8a'],[16,'#2d2a26'],[.8,'#9b9894']]){
        ctx.strokeStyle=tint;ctx.lineWidth=size;ctx.stroke();
      }
      for(const t of [-.4,.4]) {
        const [u,,v]=bridgePoint(t);
        for (const d of [-1,1])block(u-x,v-z+d*9,8,7,'#bdbab6');
      }
    } else if(shape==='stadium'){
      plate(ctx,-a/2,-b/2,a,b,'#8b8884',b/2);
      plate(ctx,-a*.45,-b*.43,a*.9,b*.86,'#43403c',b*.44);
      plate(ctx,-a*.4,-b*.38,a*.8,b*.76,'#73706c',b*.38);
      plate(ctx,-a*.36,-b*.316,a*.72,b*.632,'#5a5753',b*.31);
      ctx.strokeStyle='#e8e5e198';ctx.lineWidth=1.25;ctx.strokeRect(-52,-33,104,66);
      ctx.beginPath();ctx.arc(0,0,10,0,Math.PI*2);ctx.stroke();
      line(ctx,0,-33,0,33,'#e8e5e198');
    } else if (shape==='lake'){
      for(const [factor,tint] of [[1.05,'#53504c'],[.95,'#6f6c68'],[.91,'#4b4844']]) {
        ctx.beginPath();ctx.ellipse(0,0,a*factor/2,b*factor/2,0,0,Math.PI*2);
        ctx.fillStyle=tint;ctx.fill();
      }
    } else if (shape==='solar'){
      block(0,0,a,b,'#4b4844');
      for(let i=-5;i<=5;i++)for(let j=-3;j<=3;j++){
        block(i*16,j*15,13,11,'#524f4b');
        block(i*16,j*15+5,13,1,'#928f8b');
      }
    } else if (shape==='lighthouse'){
      block(0,54,12,104,'#6d6a66');
      circle(ctx,0,0,12,'#908d89');circle(ctx,0,0,8,'#ffa571');
    } else if (shape==='port') {
      block(0,0,a,b,'#504d49');
      for(const x of [-3,-1,1,3])for(let j=-3;j<=3;j++){
        block(x*12,j*14,17,9,(x+j)%3?'#7c7975':'#706d69');
      }
    } else if (shape==='library') {
      for(const [r,tint] of [[.5,'#9c9995'],[.45,'#65625e'],[.34,'#3f3c38'],[.27,'#54514d']])
        circle(ctx,0,0,a*r,tint);
    } else if(shape==='tower'){
      block(0,0,a,b,'#908d89');block(0,0,a*.72,b*.72,'#3f3c38');
      block(0,0,a*.6,b*.6,'#827f7b');
    } else {
      block(0,0,a,b,'#6d6a66');block(0,0,a*.7,b*.6,'#44413d');
      block(0,0,a*.6,b*.46,'#5b5854');
    }
    ctx.restore();
  }
  const grid = k>2.3 ? 25 : k>.95 ? 50 : 100;
  ctx.beginPath();
  for(let x=-X;x<=X;x+=grid){ctx.moveTo(x,-Z);ctx.lineTo(x,Z);}
  for(let z=-Z;z<=Z;z+=grid){ctx.moveTo(-X,z);ctx.lineTo(X,z);}
  ctx.strokeStyle='#b3b0ac22';ctx.lineWidth=.7*px;ctx.stroke();
  if(large) {
    // A contrasting border distinguishes clickable airspace from the margin.
    ctx.beginPath();ctx.rect(left,top,w*px,h*px);ctx.rect(-X,-Z,2*X,2*Z);
    ctx.fillStyle='#13100cb8';ctx.fill('evenodd');
    ctx.strokeStyle='#d1ceca8c';ctx.lineWidth=px;ctx.setLineDash([5*px,4*px]);
    ctx.strokeRect(-X,-Z,2*X,2*Z);
  }
  ctx.restore();
}

function decorations(ctx,{w,h,k},large,cursor) {
  ctx.save();
  ctx.textBaseline='middle';ctx.textAlign='center';
  const px = large?21:11,py=large?29:17;
  ctx.fillStyle='#f7f4f0';ctx.font='600 '+(large?11:8)+'px Arial';ctx.fillText('N',px,py-13);
  ctx.save();ctx.translate(px,py);ctx.scale(large ? .91:.61,large ? .91:.61);
  ctx.beginPath();ctx.moveTo(0,-7);ctx.lineTo(7,11);ctx.lineTo(0,7);ctx.lineTo(-7,11);ctx.closePath();
  ctx.fillStyle='#e9e6e2';ctx.fill();
  ctx.beginPath();ctx.moveTo(0,-7);ctx.lineTo(0,7);ctx.lineTo(7,11);ctx.closePath();
  ctx.fillStyle='#84817d';ctx.fill();ctx.restore();
  if(large){
    const d=[1,2,5,10,20,50,100,200,500].filter(n=>n*k<Math.min(100,w*.22)).at(-1)??1;
    const len=k*d;
    plate(ctx,8,h-39,len+18,31,'#171410dd');
    ctx.font='11px Consolas,monospace';ctx.textAlign='left';ctx.fillStyle='#f0ede9';
    ctx.fillText(d+' m',16,h-29);
    line(ctx,16,h-17,16+len,h-17,'#e6e3df',1.5);
    for (let t=0;t<3;t++) line(ctx,16+t*len/2,h-21,16+t*len/2,h-16,'#e6e3df');
    if(cursor&&w>=400) {
      plate(ctx,w/2-79,h-34,158,25,'#16130fef');
      ctx.font='12px Consolas,monospace';ctx.textAlign='center';ctx.fillStyle='#e0ddd9';
      ctx.fillText('X '+cursor.x+'   Z '+cursor.z+' m',w/2,h-21);
    }
  }
  ctx.restore();
}

// Project labels in screen space. Offset coincident waypoints rather than
// losing an endpoint behind the aircraft icon or another nearby stop.
function plot(ctx,camera,data,extra,remote,large,cursor) {
  const {w,h,cx,cz,k}=camera;
  const project=([x,,z])=>[w/2+(x-cx)*k,h/2+(z-cz)*k];
  const {position,heading,path=[],stations=[],done=0}=data;
  const start=data.start??path[0],end=data.end??path.at(-1);
  const compact=w<430;
  const r=large?(compact?9:11):w<160?5:6.6;
  const hits=[],occupied=[],placements=[];
  const inside=(x,y)=>x>=0&&x<w&&y>=0&&y<h;
  const fits=(x,y,a,b)=>{
    if(x-a<1||x+a>w-1||y-b<1||y+b>h-1)return false;
    return !occupied.some(p=>Math.abs(p.x-x)<a+p.a+2 && Math.abs(p.y-y)<b+p.b+2);
  };
  const reserve=(x,y,a,b)=>occupied.push({x,y,a,b});
  if(large){
    reserve(23,20,20,26);
    reserve(60,h-22,59,19);
    reserve(w-26,h-70,29,76);
    if(!compact)reserve(w/2,h-21,82,15);
  }
  let aircraft=null;
  if(valid(position)){
    const [x,y]=project([position[0],0,position[2]+(remote?74:0)]);
    if(inside(x,y)){
      aircraft={x,y};reserve(x,y,r+1,r+1);
    }
  }
  ctx.save();
  ctx.lineJoin='round';ctx.lineCap='round';
  if(!remote) {
    for(const {min,max} of extra) {
      const [x,y]=project(min),[u,v]=project(max);
      const a=Math.max(4,u-x), b=Math.max(4,v-y);
      ctx.fillStyle='#ffa57157';ctx.fillRect(x,y,a,b);
      ctx.strokeStyle='#ffa571';ctx.lineWidth=1.5;ctx.strokeRect(x,y,a,b);
    }
    const linePath=path.length?path:[start,...stations.map(s=>s.point),end].filter(valid);
    if(linePath.length>1) {
      ctx.beginPath();
      linePath.forEach(p=>ctx.lineTo(...project(p)));
      if(!path.length)ctx.setLineDash([6,6]);
      ctx.lineWidth=large?5:3;ctx.strokeStyle='#1e1b1799';ctx.stroke();
      ctx.shadowBlur=large?9:4;ctx.shadowColor='#da4c1385';
      ctx.lineWidth=large?2.3:1.55;ctx.strokeStyle=routeOrange;ctx.stroke();
      ctx.shadowBlur=0;ctx.setLineDash([]);
      if(large && path.length) {
        // Show travel direction on long spans, especially closed circuits.
        for(let i=1;i<path.length;i++) {
          const [x,y]=project(path[i-1]),[u,v]=project(path[i]);
          const length=Math.hypot(u-x,v-y);
          if(length<80)continue;
          const count=Math.ceil(length/190);
          for(let j=0;j<count;j++){
            const t=(j+.5)/count, px=x+(u-x)*t,py=y+(v-y)*t;
            if(!inside(px,py))continue;
            ctx.save();ctx.translate(px,py);ctx.rotate(Math.atan2(v-y,u-x));
            ctx.beginPath();ctx.moveTo(-4,-4);ctx.lineTo(2,0);ctx.lineTo(-4,4);
            ctx.strokeStyle='#423f3b';ctx.lineWidth=3.5;ctx.stroke();
            ctx.strokeStyle='#faf8f5';ctx.lineWidth=1.75;ctx.stroke();ctx.restore();
          }
        }
      }
    }
  }
  ctx.font='500 '+(compact?11:12)+'px "Microsoft Yahei UI",sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';
  function marker(p, number, fill){
    if(!valid(p))return;
    const [x,y]=project(p);
    if(!inside(x,y))return;
    const a=number==='SE'?r*1.65:r;
    let u=x,v=y;
    if(!fits(x,y,a,r)){
      outer:for (const n of [2.65,4.8,7.2]){
        for (const [dx,dy] of [[0,-1],[0,1],[-1,0],[1,0],[-.75,-.75],[.75,-.75],[-.75,.75],[.75,.75]]){
          if(fits(x+dx*n*r,y+dy*n*r,a,r)){
            u=x+dx*n*r;v=y+dy*n*r;break outer;
          }
        }
      }
      line(ctx,x,y,u,v,fill,1);
      circle(ctx,x,y,large?3:1.5,fill);
      if(large){
        const item=landmarks.find(l=>l.point[0]===p[0] && l.point[2]===p[2]);
        if(item)hits.push({x:u,y:v,a,b:r,item});
      }
    }
    reserve(u,v,a,r);
    placements.push({x:u,y:v,a,number,fill});
  }
  if(!remote) {
    const joint=valid(start)&&valid(end)&&Math.hypot(start[0]-end[0],start[2]-end[2])<.1;
    marker(start,joint?'SE':'S',ivory);
    if(!joint)marker(end,'E',orange);
    stations.forEach((s,i)=>marker(s.point,i<done?'✓':String(i+1),i<done?'#ff9d68':routeOrange));
  }
  if(large) {
    // Reserve the landmark dots first. Otherwise a neighbour's label can
    // hide the very point a user wanted to select in the dense centre.
    const dots=[];
    for(const item of landmarks){
      const [x,y]=project(item.point);
      if(!inside(x,y))continue;
      const selected=cursor?.landmark===item;
      if(fits(x,y,3,3)){
        circle(ctx,x,y,5,ink);
        circle(ctx,x,y,3.5,selected?routeOrange:'#cfccc8');
        circle(ctx,x,y,1.7,'#43403c');
        reserve(x,y,4,4);
      }
      const dot={x,y,a:compact?6:8,b:compact?6:8,item};
      dots.push(dot);
      hits.push(dot);
    }
    for(const {item,x,y} of dots){
      const selected=cursor?.landmark===item;
      const a=ctx.measureText(item.name).width/2+6,b=compact?9:10;
      const gap=fits(x+9,y,1,1)?10:15;
      for(const [u,v] of [[x+a+gap,y],[x-a-gap,y],[x,y-25],[x,y+25],[x+a+12,y-17],[x-a-12,y+17]]) {
        if(!fits(u,v,a,b))continue;
        plate(ctx,u-a,v-b,a*2,b*2,selected?'#423f3bef':'#191612bd');
        ctx.fillStyle=selected?routeOrange:'#e4e1dd';ctx.fillText(item.name,u,v+.5);
        reserve(u,v,a,b);
        hits.push({x:u,y:v,a,b,item});
        break;
      }
    }
  }
  for(const {x,y,number,fill,a} of placements){
    const joint=number==='SE';
    if(joint){
      plate(ctx,x-a-1.5,y-r-1.5,a*2+3,r*2+3,ink,r+1.5);
      plate(ctx,x-a,y-r,a*2,r*2,ivory,r);
      ctx.save();ctx.clip();ctx.fillStyle=orange;ctx.fillRect(x,y-r,a,2*r);ctx.restore();
    }else{
      circle(ctx,x,y,r+1.6,ink);circle(ctx,x,y,r,fill);
    }
    ctx.fillStyle=ink;
    ctx.font='bold '+Math.round(r*(number.length>1&&!joint ? .97:1.13))+'px Arial';
    if(joint){ctx.fillText('S',x-r*.76,y+.4);ctx.fillText('E',x+r*.76,y+.4);}
    else ctx.fillText(number,x,y+.4);
  }
  if(aircraft){
    ctx.save();ctx.translate(aircraft.x,aircraft.y);ctx.rotate(-(heading??0));
    circle(ctx,0,0,r*1.77,'#ff793537');
    circle(ctx,0,0,r*1.14,'#221f1b');ctx.lineWidth=1;ctx.strokeStyle='#ff7935';ctx.stroke();
    ctx.fillStyle='#ffffff';ctx.beginPath();ctx.moveTo(0,-r*.98);ctx.lineTo(r*.74,r*.8);
    ctx.lineTo(0,r*.5);ctx.lineTo(-r*.74,r*.8);ctx.fill();ctx.restore();
  }
  decorations(ctx,camera,large,cursor);
  ctx.restore();
  return hits;
}

export function createMap(canvas,{large=false,onPick=null}={}){
  const cache=document.createElement('canvas');
  const ctx=canvas.getContext('2d'),base=cache.getContext('2d');
  const camera={w:0,h:0,cx:0,cz:0,k:1};
  const pointers=new Map(),events=new AbortController();
  const listen=(event,handler)=>canvas.addEventListener(event,handler,{signal:events.signal,passive:false});
  let state,extra,remote,dpr,background='',hits=[],cursor=null,zoom=1,pendingId;
  let dragging=false,down=null;

  function layout(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return false;
    const ratio=Math.min(large?2:2.5,Math.max(large?1:2,devicePixelRatio));
    if(w!==camera.w || h!==camera.h || dpr!==ratio){
      dpr=ratio;camera.w=w;camera.h=h;
      cache.width=canvas.width=Math.round(w*dpr);cache.height=canvas.height=Math.round(h*dpr);
      base.setTransform(dpr,0,0,dpr,0,0);ctx.setTransform(dpr,0,0,dpr,0,0);
      background='';
    }
    const pad=large?(w<430?11:21):(w<160?10:16);
    const fit=Math.min((w-2*pad)/(2*X),(h-2*pad)/(2*Z));
    if(large) {
      camera.k=Math.max(.01,fit*zoom);
      const mx=Math.max(0,X-(w/2-pad)/camera.k),mz=Math.max(0,Z-(h/2-pad)/camera.k);
      camera.cx=clamp(camera.cx,-mx,mx);
      camera.cz=clamp(camera.cz,-mz,mz);
    } else {
      // Fit the entire mission, not just its unflown suffix.
      const points=remote ? [] :
        [state.start,...(state.stations??[]).map(s=>s.point),state.end,...(state.path??[])].filter(valid);
      camera.k=Math.max(.01,fit);
      camera.cx=camera.cz=0;
      if(points.length>1){
        let left=X,right=-X,top=Z,bottom=-Z;
        for(const [x,,z] of points){
          left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,z);bottom=Math.max(bottom,z);
        }
        camera.k=Math.min((w-pad*2)/Math.max(150,right-left),(h-pad*2)/Math.max(150,bottom-top));
        camera.cx=(left+right)/2;
        camera.cz=(top+bottom)/2;
      }
    }
    return true;
  }
  function paint(){
    if(!state || !layout())return;
    const {w,h,k,cx,cz}=camera;
    const key=[k,cx,cz].join(',');
    if(key!==background){
      ground(base,camera,large);
      background=key;
    }
    ctx.drawImage(cache,0,0,w,h);
    hits=plot(ctx,camera,state,extra,remote,large,cursor);
  }
  function schedule(){
    if(!pendingId) pendingId=requestAnimationFrame(()=>{pendingId=null;paint();});
  }
  // Use one transform for pointer picking, pan limits, pinch and wheel anchoring.
  function pick([u,v]){
    const {cx,cz,k,w,h}=camera;
    const nearest=hits.find(p=>Math.abs(u-p.x)<=p.a && Math.abs(v-p.y)<=p.b)?.item;
    if(nearest)return {x:nearest.point[0],z:nearest.point[2],landmark:nearest};
    const x=Math.round(cx+(u-w/2)/k),z=Math.round(cz+(v-h/2)/k);
    return Math.abs(x)<=X && Math.abs(z)<=Z ? {x,z,landmark:null} : null;
  }
  function zoomAt(factor,from,to=from){
    const {w,h,k}=camera;
    const next=clamp(zoom*factor,1,12);
    camera.cx+=((from[0]-w/2)-(to[0]-w/2)*zoom/next)/k;
    camera.cz+=((from[1]-h/2)-(to[1]-h/2)*zoom/next)/k;
    zoom=next;
    cursor=null;hits=[];
    layout();schedule();
  }
  function draw(data,obstacles=[],live=false){
    state=data;extra=obstacles;remote=live;
    paint();
  }
  draw.fit=()=>{
    camera.cx=camera.cz=0;zoom=1;cursor=null;
    paint();
  };
  draw.zoom=factor=>zoomAt(factor,[camera.w/2,camera.h/2]);
  const observer=new ResizeObserver(schedule);
  observer.observe(canvas);
  draw.dispose=()=>{
    observer.disconnect();events.abort();cancelAnimationFrame(pendingId);
    cache.width=cache.height=0;
  };
  if(!large)return draw;

  canvas.style.touchAction='none';
  canvas.style.cursor='crosshair';
  canvas.tabIndex=0;
  const local=e=>{
    const rect=canvas.getBoundingClientRect();
    return [(e.clientX-rect.left)*camera.w/rect.width,(e.clientY-rect.top)*camera.h/rect.height];
  };
  const separation=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const midpoint=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const select=point=>{
    if(point)onPick?.(point.x,point.z,point.landmark);
  };
  listen('wheel',e=>{
    e.preventDefault();
    const lines=e.deltaMode===1?16:e.deltaMode===2?camera.h:1;
    zoomAt(Math.exp(-clamp(e.deltaY*lines,-180,180)*.0019),local(e));
  });
  listen('pointerdown',e=>{
    if(e.button!==0 || pointers.size>1)return;
    canvas.setPointerCapture(e.pointerId);
    down=local(e);
    pointers.set(e.pointerId,down);
    if(pointers.size===2)dragging=true;
  });
  listen('pointermove',e=>{
    const pos=local(e),prev=pointers.get(e.pointerId);
    if(!prev){
      if(!pointers.size&&e.pointerType==='mouse'){
        cursor=pick(pos);
        canvas.style.cursor=cursor?.landmark?'pointer':cursor?'crosshair':zoom>1?'grab':'default';
        schedule();
      }
      return;
    }
    if(!dragging&&separation(pos,down)<4)return;
    dragging=true;
    canvas.style.cursor='grabbing';
    if(pointers.size===2){
      const other=[...pointers.values()].find(p=>p!==prev);
      const ratio=separation(pos,other)/Math.max(1,separation(prev,other));
      zoomAt(ratio,midpoint(prev,other),midpoint(pos,other));
    }else zoomAt(1,prev,pos);
    pointers.set(e.pointerId,pos);
  });
  const release=e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.delete(e.pointerId);
    if(pointers.size)return;
    const up=local(e);
    if(e.type==='pointerup'&&!dragging&&separation(up,down)<5)select(pick(up));
    dragging=false;
    canvas.style.cursor='crosshair';
    cursor=null;schedule();
  };
  for(const name of ['pointerup','pointercancel','lostpointercapture'])listen(name,release);
  listen('pointerleave',()=>{cursor=null;schedule();});
  listen('keydown',e=>{
    if(e.key==='+'||e.key==='=') draw.zoom(1.4);
    else if(e.key==='-')draw.zoom(1/1.4);
    else if(e.key==='Home')draw.fit();
    else if(e.key==='Enter')select(cursor??pick([camera.w/2,camera.h/2]));
    else {
      const step=({ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]})[e.key];
      if(!step)return;
      camera.cx+=step[0]*36/camera.k;camera.cz+=step[1]*36/camera.k;
      cursor=null;schedule();
    }
    e.preventDefault();
  });
  return draw;
}
