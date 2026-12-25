import {PerspectiveCamera,Vector3} from '../world/vendor/three.module.min.js';
import {toLngLat} from './model.js';

// Project the simulation in the JS API camera frame, without accessing tile
// pixels, building meshes or private SDK state. Keep the AMap controls usable.
export function mapOverlay({AMap,map},host,tip){
  const canvas=document.createElement('canvas');
  canvas.id='s-overlay';canvas.setAttribute('aria-hidden','true');host.append(canvas);
  const ctx=canvas.getContext('2d'),camera=new PerspectiveCamera(),pt=new Vector3();
  let model,path=[],position,heading,mode,selected=-1,corner=null,raf,previous,dead=false;
  let w,h,dpr,flat;
  const projectGround=p=>{
    const c=map.lngLatToContainer(new AMap.LngLat(...toLngLat(model.anchor,p)));
    return [c.x??c.getX(),c.y??c.getY()];
  };
  function projector(){
    const coords=map.customCoords;
    if(!coords)return projectGround;
    try{
      const anchor=model.anchor;
      coords.setCenter(anchor);
      const [o,e,s]=coords.lngLatsToCoords([anchor,toLngLat(anchor,[100,0,0]),toLngLat(anchor,[0,0,100])]);
      const {near,far,fov,up,lookAt,position:eye}=coords.getCameraParams();
      const ax=(e[0]-o[0])/100,ay=(e[1]-o[1])/100,bx=(s[0]-o[0])/100,by=(s[1]-o[1])/100;
      const unit=(Math.hypot(ax,ay)+Math.hypot(bx,by))/2;
      if(!Number.isFinite(unit)||!unit||!near||!far||!fov)return projectGround;
      Object.assign(camera,{near,far,fov,aspect:w/h});
      camera.up.fromArray(up);camera.position.fromArray(eye);
      camera.lookAt(...lookAt);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
      const screen=([x,y,z])=>{
        pt.set(o[0]+x*ax+z*bx,o[1]+x*ay+z*by,y*unit).project(camera);
        return [(pt.x+1)*w/2,(1-pt.y)*h/2];
      };
      // Some SDK/terrain combinations supply a different camera. Only use
      // elevated geometry when the ground alignment agrees with map pixels.
      for(const p of [[0,0,0],[model.width*.32,0,model.depth*.32]]){
        const [u,v]=screen(p),[x,y]=projectGround(p);
        if(!(Math.hypot(x-u,y-v)<4))return projectGround;
      }
      return screen;
    }catch{return projectGround;}
  }
  function trace(points,color,width,fill=null,dash=[]){
    if(!points.length)return;
    ctx.setLineDash(dash);
    ctx.beginPath();
    for(const [u,v] of points)ctx.lineTo(u,v);
    if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill();}
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    ctx.setLineDash([]);
  }
  function marker([x,y],text,bg='#201c19'){
    ctx.font='bold 12px Consolas, monospace';
    const width=ctx.measureText(text).width+15;
    ctx.beginPath();ctx.roundRect(x-width/2,y-11,width,22,8);
    ctx.fillStyle=bg;ctx.fill();ctx.strokeStyle='#fffaf0';ctx.lineWidth=1.5;ctx.stroke();
    ctx.textAlign='center';ctx.fillStyle='#fff';ctx.fillText(text,x,y+4);
  }
  function render(){
    raf=0;
    if(dead||!model||!w||!h)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    ctx.lineJoin='round';ctx.lineCap='round';
    const proj=projector();
    const groundOnly=proj===projectGround;
    if(flat!==groundOnly){
      canvas.dataset.projection=groundOnly?'ground':'elevated';
      if(groundOnly)tip('当前底图按地面投影展示，请切回沙盘查看立体航高。');
    }
    flat=groundOnly;
    const a=model.width/2,b=model.depth/2;
    const extent=[[-a,0,-b],[a,0,-b],[a,0,b],[-a,0,b],[-a,0,-b]].map(proj);
    trace(extent,'#fffaf1da',3);trace(extent,'#502510',1.3,null,[6,6]);
    if(model.guide?.length) {
      const route=model.guide.map(proj);
      trace(route,'#faf6f0',5);trace(route,'#352922',2.7,null,[8,5]);
    }
    const blocks=model.buildings.map(({x,z,w,d,h},i)=>{
      const rect=[[x-w/2,0,z-d/2],[x+w/2,0,z-d/2],[x+w/2,0,z+d/2],[x-w/2,0,z+d/2]];
      const bottom=rect.map(proj),roof=rect.map(([u,,v])=>proj([u,h,v]));
      return {bottom,roof,i,h,depth:proj([x,0,z])[1]};
    }).sort((a,b)=>a.depth-b.depth);
    for(const {bottom,roof,i,h} of blocks){
      const active=i===selected;
      if(!flat)for(let j=0;j<4;j++){
        const k=(j+1)%4;
        trace([bottom[j],bottom[k],roof[k],roof[j]],'#512d1f99',1,active?'#ce4c1470':'#221d1944');
      }
      trace(roof,active?'#ea4f05':'#543521',2,active?'#ff925dcc':'#fbebd9be');
      if(active||blocks.length<15)marker([(roof[0][0]+roof[2][0])/2,(roof[0][1]+roof[2][1])/2],h+' m');
    }
    if(path.length){
      const projected=path.map(proj);
      trace(projected,'#fff3df',6);trace(projected,'#d64b10',3.5);
    }
    model.points.forEach((p,i)=>{
      const point=proj(p),last=i===model.points.length-1;
      trace([proj([p[0],0,p[2]]),point],'#1c1613',1.4,null,[4,3]);
      marker(point,i===0?'S':last?'E':String(i),last?'#b74110':'#1c1613');
    });
    if(corner)marker(proj(corner),'1','#c7440e');
    if(position){
      const [x,y,z]=position,[u,v]=proj(position);
      const [u1,v1]=proj([x-Math.sin(heading)*6,y,z-Math.cos(heading)*6]);
      trace([proj([x,0,z]),[u,v]],'#a83502',2,null,[3,4]);
      ctx.save();ctx.translate(u,v);ctx.rotate(Math.atan2(v1-v,u1-u)+Math.PI/2);
      trace([[0,-14],[9,10],[0,6],[-9,10]],'#fff9f0',2,'#c4440b');ctx.restore();
      marker([u,v-29],y.toFixed(1)+' m');
    }
    if(flat)marker([65,h-65],'地面投影');
  }
  function schedule(){if(!raf&&!dead)raf=requestAnimationFrame(render);}
  const events=['mapmove','moveend','zoomchange','zoomend','pitchchange','rotatechange','resize','complete'];
  for(const name of events)map.on(name,schedule);
  function resize(){
    w=host.clientWidth;h=host.clientHeight;dpr=Math.min(2,devicePixelRatio||1);
    canvas.width=w*dpr;canvas.height=h*dpr;map.resize?.();schedule();
  }
  const observer=new ResizeObserver(resize);observer.observe(host);resize();
  function setView(view){
    mode=view;
    const {anchor,width,depth}=model;
    const resolution=Math.max(width/Math.max(60,w*.8),depth/Math.max(60,h*.65));
    const fit=Math.max(4,Math.min(20,Math.log2(156543.03392*Math.cos(anchor[1]*Math.PI/180)/resolution)));
    map.setPitch(view==='top'?0:55,true);
    map.setRotation?.(view==='top'?0:-12,true);
    if(view==='follow')map.setZoomAndCenter(Math.min(19,fit+1.5),toLngLat(anchor,position||model.points[0]),true);
    else map.setZoomAndCenter(view==='top'?fit:fit-.35,anchor,true);
    schedule();
  }
  return {
    setView,resize,
    setModel(data){model=data;schedule();},
    setPath(p){path=p;schedule();},
    setFlight(p,yaw){
      position=p;heading=yaw;
      if(mode==='follow'&&p&&(!previous||performance.now()-previous>70)){
        previous=performance.now();map.setCenter?.(toLngLat(model.anchor,p),true);
      }
      schedule();
    },
    highlight(i){selected=i;schedule();},
    corner(p){corner=p;schedule();},
    dispose(){dead=true;cancelAnimationFrame(raf);observer.disconnect();for(const name of events)map.off?.(name,schedule);canvas.remove();}
  };
}
