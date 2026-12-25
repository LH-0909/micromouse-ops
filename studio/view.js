import * as T from '../world/vendor/three.module.min.js';
import {makeDrone} from '../drone/airframe.js';
import {cityBlocks} from './architecture.js';

const {clamp}=T.MathUtils;
const tau=2*Math.PI;
function release(object){
  const materials=new Set(),maps=new Set(),geometry=new Set();
  object.traverse(o=>{
    if(o.material)for(const material of [o.material].flat()){
      materials.add(material);if(material.map)maps.add(material.map);
    }
    if(o.geometry&&!o.isSprite)geometry.add(o.geometry);
    if(o.isInstancedMesh)o.dispose();
    o.shadow?.dispose();
  });
  for(const item of [...geometry,...materials,...maps])item.dispose();
  object.removeFromParent();
}

// Expand segments in clip space so even a long AMap journey remains readable.
// Clip the endpoints before dividing by w when the chase camera enters a turn.
function ribbon(path,viewport,ground=false){
  const geometry=new T.InstancedBufferGeometry();
  const starts=[],ends=[],offsets=[];
  let distance=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i];
    const length=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
    if(length<1e-6)continue;
    starts.push(...a);ends.push(...b);offsets.push(distance,length);distance+=length;
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,1,0,0,-1,1,0,1,1,0],3));
  geometry.setAttribute('begin',new T.InstancedBufferAttribute(new Float32Array(starts),3));
  geometry.setAttribute('finish',new T.InstancedBufferAttribute(new Float32Array(ends),3));
  geometry.setAttribute('along',new T.InstancedBufferAttribute(new Float32Array(offsets),2));
  geometry.setIndex([0,1,2,1,3,2]);geometry.instanceCount=offsets.length/2;
  const group=new T.Group();
  for(const hidden of ground?[false]:[true,false]){
    const material=new T.ShaderMaterial({
      uniforms:{viewport:{value:viewport},ink:{value:ground?new T.Color(0x443e36):new T.Color(0xf25911)},
        drone:{value:new T.Vector3()},fade:{value:false},
        width:{value:ground?2:3.3},alpha:{value:hidden?.47:ground?.77:1},dashed:{value:hidden||ground}},
      transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      depthFunc:hidden?T.GreaterDepth:T.LessEqualDepth,
      vertexShader:`
        attribute vec3 begin,finish;
        attribute vec2 along;
        varying vec2 progress;
        varying vec3 point;
        uniform vec2 viewport;
        uniform float width;
        void main(){
          vec4 a=projectionMatrix*modelViewMatrix*vec4(begin,1.);
          vec4 b=projectionMatrix*modelViewMatrix*vec4(finish,1.);
          float na=a.z+a.w,nb=b.z+b.w;
          if(max(na,nb)<.0001){gl_Position=vec4(0.,0.,-2.,1.);return;}
          if(na<0.)a=mix(a,b,na/(na-nb));
          else if(nb<0.)b=mix(b,a,nb/(nb-na));
          vec2 delta=(b.xy/b.w-a.xy/a.w)*viewport;
          vec2 tangent=delta/max(length(delta),.00001);
          vec4 p=mix(a,b,position.y);
          vec2 dir=vec2(-tangent.y,tangent.x)*position.x+tangent*(position.y-.5)*.84;
          p.xy+=dir*width*2.*p.w/viewport;
          gl_Position=p;
          point=mix(begin,finish,position.y);
          progress=vec2(position.x*p.w,along.x+position.y*along.y);
        }
      `,
      fragmentShader:`
        varying vec2 progress;
        varying vec3 point;
        uniform vec3 drone;
        uniform bool fade;
        uniform vec3 ink;
        uniform float alpha;
        uniform bool dashed;
        void main(){
          if(dashed&&fract(progress.y*.068)>.64)discard;
          float d=abs(progress.x*gl_FragCoord.w);
          float a=fade?smoothstep(1.2,2.0,distance(point,drone)):1.;
          gl_FragColor=vec4(mix(ink,vec3(1.,.91,.79),smoothstep(.52,.76,d)),(1.-smoothstep(.70,1.,d))*alpha*a);
          #include <colorspace_fragment>
        }
      `
    });
    const mesh=new T.Mesh(geometry,material);
    mesh.frustumCulled=false;mesh.renderOrder=ground?1:hidden?2:3;group.add(mesh);
  }
  return group;
}

function flag(text){
  const c=document.createElement('canvas');c.width=132;c.height=168;
  const ctx=c.getContext('2d');
  const fill=text==='S'?'#211e1b':text==='E'?'#d34b11':'#fffaf2';
  ctx.fillStyle='#fff';ctx.shadowColor='#1d161770';ctx.shadowBlur=12;ctx.shadowOffsetY=6;
  ctx.beginPath();ctx.arc(66,62,52,0,tau);ctx.fill();
  ctx.shadowColor='transparent';
  ctx.fillStyle=fill;ctx.beginPath();ctx.arc(66,62,46,0,tau);ctx.fill();
  ctx.fillStyle=text==='S'||text==='E'?'#ffffff':'#241c17';
  ctx.font='bold 54px Arial,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,66,65);
  ctx.fillStyle=fill;ctx.beginPath();ctx.moveTo(53,105);ctx.lineTo(66,126);ctx.lineTo(79,105);ctx.fill();
  ctx.beginPath();ctx.arc(66,148,12,0,tau);ctx.fillStyle='#ffffff';ctx.fill();
  ctx.beginPath();ctx.arc(66,148,7,0,tau);ctx.fillStyle='#dc5012';ctx.fill();
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
  const sprite=new T.Sprite(new T.SpriteMaterial({map,depthTest:false,depthWrite:false,fog:false}));
  sprite.center.set(.5,20/168);sprite.renderOrder=7;
  return sprite;
}

function markerGroup(points){
  const group=new T.Group();
  points.forEach(([x,y,z],i)=>{
    const tag=flag(i===0?'S':i===points.length-1?'E':String(i));
    tag.position.set(x,y,z);
    const line=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(x,0,z),tag.position]),
      new T.LineDashedMaterial({color:0xbc460f,dashSize:1.7,gapSize:1.3}));
    line.computeLineDistances();
    const ring=new T.Mesh(new T.RingGeometry(2.82,3.5,44),new T.MeshBasicMaterial({color:0xf86626}));
    ring.position.set(x,.15,z);ring.rotation.x=-Math.PI/2;
    group.add(line,ring,tag);
  });
  return group;
}

// A camera-facing bearing ring remains trackable at city scale, including
// when a building occludes the physical mesh from the current viewpoint.
function aircraftRing(){
  const c=document.createElement('canvas');c.width=c.height=160;
  const ctx=c.getContext('2d');
  ctx.translate(80,80);
  ctx.shadowColor='#29130778';ctx.shadowBlur=8;
  ctx.beginPath();ctx.arc(0,0,47,0,tau);
  ctx.lineWidth=13;ctx.strokeStyle='#fffaf2';ctx.stroke();
  ctx.shadowBlur=0;
  ctx.lineWidth=8;ctx.strokeStyle='#db4b0b';ctx.stroke();
  ctx.beginPath();ctx.moveTo(-18,-49);ctx.lineTo(0,-74);ctx.lineTo(18,-49);
  ctx.lineJoin='round';ctx.strokeStyle='#fffaf2';ctx.lineWidth=7;ctx.stroke();
  ctx.fillStyle='#db4b0b';ctx.fill();
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
  const ring=new T.Sprite(new T.SpriteMaterial({map,depthTest:false,depthWrite:false,fog:false}));
  ring.renderOrder=6;
  return ring;
}

function outline(color,opacity){
  const box=new T.BoxGeometry();
  const mesh=new T.Mesh(box,new T.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false}));
  const edge=new T.LineSegments(new T.EdgesGeometry(box),new T.LineBasicMaterial({color,transparent:true,depthTest:false}));
  mesh.add(edge);edge.renderOrder=5;mesh.visible=false;
  return mesh;
}
function indicate(mesh,b){
  mesh.visible=!!b;
  if(b){
    mesh.scale.set(b.w+.24,b.h+.16,b.d+.24);
    mesh.position.set(b.x,b.h/2,b.z);
  }
}

function horizon(){
  const group=new T.Group();
  const sky=new T.Mesh(new T.SphereGeometry(1,32,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,fragmentShader:`
      varying vec3 direction;
      void main(){
        vec3 v=normalize(direction);
        vec3 color=mix(vec3(.963,.949,.925),vec3(.65,.61,.56),smoothstep(.0,.85,v.y));
        color+=vec3(1.,.685,.43)*.43*pow(max(.0,dot(v,normalize(vec3(-.76,.28,-.44)))),14.);
        gl_FragColor=vec4(color,1.);
      }
    `
  }));
  sky.renderOrder=-10;
  const floor=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshLambertMaterial({color:0xf6f5f2}));
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;
  floor.position.y=-.018;
  group.add(sky,floor);
  return group;
}

export function createView(canvas,{onPick=()=>{},onHover=()=>{}}={}){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
  const scene=new T.Scene(),viewport=new T.Vector2(1,1);
  scene.background=new T.Color(0xf4f1ec);scene.fog=new T.Fog(0xf2eee8,850,2300);
  const ortho=new T.OrthographicCamera(-1,1,1,-1,.2,9000);
  const chase=new T.PerspectiveCamera(54,1,.08,4000);
  const sunlight=new T.DirectionalLight(0xfff5e9,1.98);
  sunlight.castShadow=true;sunlight.shadow.mapSize.set(2048,2048);
  sunlight.shadow.bias=-.00019;
  const fill=new T.DirectionalLight(0xfff8ed,.41);
  fill.position.set(1,.22,1);
  scene.add(new T.HemisphereLight(0xffffff,0xe2dbcf,1.69),sunlight,fill);
  const drone=makeDrone(),ring=aircraftRing(),sky=horizon(),chosen=outline(0xfa6416,.26),cursor=outline(0xf37632,.16);
  drone.traverse(o=>{o.castShadow=false;});drone.visible=false;drone.rotation.order='YXZ';
  scene.add(drone,ring,sky,chosen,cursor);
  let model,site,path,guide,tags,boxes=[],signature='';
  let camera=ortho,mode='overview',tool='select',selection=-1,brush={w:32,d:24,h:35};
  let yaw=.31,pitch=.72,zoom=1,span=600,scale=1,fitScale=1,running=false;
  const target=new T.Vector3(),direction=new T.Vector3(),reference=new T.Vector3();
  const ray=new T.Raycaster(),plane=new T.Plane(new T.Vector3(0,1,0),0);
  const ndc=new T.Vector2(),ground=new T.Vector3(),hit=new T.Vector3();
  let frame=0,disposed=false,previous=0;
  function request(){
    if(!disposed&&!frame)frame=requestAnimationFrame(render);
  }
  function bearing(azimuth,tilt){
    return direction.set(Math.sin(azimuth)*Math.cos(tilt),Math.sin(tilt),Math.cos(azimuth)*Math.cos(tilt));
  }
  // Fit the projected geometry rather than its bounding sphere. In particular,
  // a cluster of tall northern towers stays clear of the top toolbar.
  function fit(){
    if(!model)return;
    const {width,depth}=model;
    target.set(0,0,0);
    const east=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const up=bearing(yaw,pitch).clone().cross(east);
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    function grow(x,y,z){
      reference.set(x,y,z);
      const u=reference.dot(east),v=reference.dot(up);
      minX=Math.min(minX,u);maxX=Math.max(maxX,u);minY=Math.min(minY,v);maxY=Math.max(maxY,v);
    }
    for(const a of [-1,1])for(const b of [-1,1]){
      grow(a*width/2,0,b*depth/2);
      for(const box of model.buildings)grow(box.x+a*box.w/2,box.h,box.z+b*box.d/2);
    }
    for(const p of model.points)grow(...p);
    const w=viewport.x,h=viewport.y;
    fitScale=Math.max((maxX-minX)/Math.max(w*.78,w-54),(maxY-minY)/Math.max(h*.55,h-127));
    target.addScaledVector(east,(maxX+minX)/2);
    target.addScaledVector(up,(maxY+minY)/2+fitScale*7);
  }
  // Keep the chase lens outside the buildings. Increase elevation when a wall
  // is directly behind the vehicle, all the way up to an unobstructed overhead.
  const lineOfSight=new T.Ray();
  function positionCamera(){
    const {x:w,y:h}=viewport;
    const follow=mode==='follow';
    camera=follow?chase:ortho;
    const range=Math.max(180,span);
    if(follow){
      const position=drone.position;
      const distance=(w<h?9.4:7.35)*zoom;
      const azimuth=drone.rotation.y+yaw;
      lineOfSight.origin.copy(position);
      let inclination=pitch;
      while(inclination<1.57){
        lineOfSight.direction.copy(bearing(azimuth,inclination));
        if(!boxes.some(b=>lineOfSight.intersectBox(b,hit)&&hit.distanceTo(position)<distance+.55))break;
        inclination+=.09;
      }
      camera.position.copy(position).addScaledVector(bearing(azimuth,Math.min(1.568,inclination)),distance);
      camera.lookAt(reference.copy(position).addScaledVector(camera.up,.055*distance));
      camera.aspect=w/h;
      camera.far=range*7;
      scene.fog.near=range*.34;scene.fog.far=range*1.8;
      sky.children[0].position.copy(camera.position);
      sky.children[0].scale.setScalar(range*5);
      sky.children[0].visible=true;
    }else{
      scale=fitScale*zoom;
      const standOff=range*2;
      camera.position.copy(target).addScaledVector(bearing(yaw,pitch),standOff);
      camera.up.set(0,mode==='top'?0:1,mode==='top'?-1:0);
      camera.lookAt(target);
      camera.left=-w*scale/2;camera.right=w*scale/2;
      camera.top=h*scale/2;camera.bottom=-h*scale/2;
      camera.far=standOff*4;
      scene.fog.near=standOff+range*.15;scene.fog.far=standOff+range*2;
      sky.children[0].visible=false;
    }
    camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }

  function positionTags(){
    const follow=camera===chase;
    const taken=[];
    const occupied=tags.children.filter(o=>o.isSprite);
    for(let i=0;i<tags.children.length;i+=3){
      const near=follow&&drone.position.distanceTo(tags.children[i+2].position)<8;
      tags.children[i].visible=tags.children[i+1].visible=!near;
    }
    // Both endpoints take precedence over intermediate points when the scale
    // puts labels on top of one another, for example in a round trip.
    if(occupied.length>2)occupied.splice(1,0,occupied.pop());
    for(const tag of occupied){
      const p=reference.copy(tag.position).project(camera);
      const x=(p.x+1)*viewport.x/2,y=(1-p.y)*viewport.y/2;
      const meters=follow?tag.position.distanceTo(camera.position)*2*Math.tan(chase.fov*Math.PI/360)/viewport.y:scale;
      tag.scale.set(35*meters,44*meters,1);
      tag.visible=Math.abs(p.z)<1&&(!follow||drone.position.distanceTo(tag.position)>8);
      if(!tag.visible)continue;
      const endpoint=tag===occupied[0]||tag===occupied[1];
      const overlap=taken.some(q=>Math.abs(q.x-x)<31&&Math.abs(q.y-y)<34);
      if(overlap&&!endpoint){tag.visible=false;continue;}
      tag.center.x=overlap?(x>viewport.x-50?1.35:-.35):.5;
      taken.push({x:x+(.5-tag.center.x)*35,y});
    }
  }
  function render(now){
    frame=0;
    if(!model||disposed||!canvas.clientWidth||!canvas.clientHeight)return;
    positionCamera();positionTags();
    const dt=Math.min(.1,(now-previous)/1000);previous=now;
    const visibleSize=mode==='follow'?1:clamp(scale*7.5,1,60);
    drone.scale.setScalar(visibleSize);
    ring.visible=mode!=='follow'&&drone.visible&&scale>.08;
    if(ring.visible){
      const theta=drone.rotation.y-yaw;
      ring.material.rotation=Math.atan2(Math.sin(theta),Math.cos(theta)*Math.sin(pitch));
      ring.scale.setScalar(scale*45);
      ring.position.copy(drone.position);
    }
    for(const strip of path?.children??[]){
      strip.material.uniforms.fade.value=mode==='follow'&&drone.visible;
      strip.material.uniforms.drone.value.copy(drone.position);
    }
    if(running)drone.userData.props.forEach((rotor,i)=>rotor.rotation.y+=dt*(i%2?57:-57));
    renderer.render(scene,camera);
  }
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    if(viewport.x===w&&viewport.y===h){request();return;}
    viewport.set(w,h);renderer.setSize(w,h,false);
    if(mode!=='follow')fit();
    request();
  }
  function setView(next){
    mode=next;zoom=1;
    yaw=mode==='overview'?.31:0;
    pitch=mode==='follow'?.35:mode==='top'?Math.PI/2:.75;
    if(mode!=='follow')fit();
    cursor.visible=false;request();
  }
  function setModel(next){
    const reset=!model||model.width!==next.width||model.depth!==next.depth||model.source!==next.source;
    model=next;
    const {width,depth,buildings,points}=model;
    const key=JSON.stringify([width,depth,model.source,buildings]);
    if(signature!==key){
      if(site)release(site);
      signature=key;
      site=cityBlocks(model);scene.add(site);
      boxes=buildings.map(({x,z,w,d,h})=>new T.Box3(
        new T.Vector3(x-w/2,0,z-d/2),new T.Vector3(x+w/2,h,z+d/2)));
      span=Math.max(width,depth);
      const r=Math.hypot(width,depth,120)*.58;
      sunlight.position.set(-1.05,1.4,-.52).multiplyScalar(r);
      Object.assign(sunlight.shadow.camera,{left:-r,right:r,top:r,bottom:-r,near:.5,far:r*4});
      sunlight.shadow.camera.updateProjectionMatrix();
      sunlight.shadow.normalBias=r*.00072;
      renderer.shadowMap.needsUpdate=true;
      sky.children[1].scale.setScalar(span);
      sky.children[1].position.y=-.017*Math.min(width,depth);
    }
    if(guide)release(guide);
    guide=null;
    if(model.guide?.length>1){
      guide=ribbon(model.guide.map(([x,,z])=>[x,.22,z]),viewport,true);scene.add(guide);
    }
    if(tags)release(tags);
    tags=markerGroup(points);scene.add(tags);
    if(!drone.visible)drone.position.set(...points[0]);
    indicate(chosen,buildings[selection]);cursor.visible=false;
    if(reset)setView('overview');
    request();
  }
  function setPath(points){
    if(path)release(path);
    path=null;
    if(points?.length>1){path=ribbon(points,viewport);scene.add(path);}
    request();
  }
  function setFlight(position,heading=0,active=false){
    const visible=!!position;
    const yaw=heading??0;
    if(!active&&!running&&visible===drone.visible&&(!visible||
      drone.position.equals(reference.set(...position))&&drone.rotation.y===yaw))return;
    drone.visible=visible;running=active;
    if(position)drone.position.set(...position);
    drone.rotation.y=yaw;
    drone.rotation.x=running?-.054:0;
    request();
  }
  function highlight(index){
    selection=index;indicate(chosen,model?.buildings[index]);request();
  }
  function setTool(next,dimensions={}){
    tool=next;
    for(const k of ['w','d','h'])if(dimensions[k]>0)brush[k]=dimensions[k];
    cursor.visible=false;
    canvas.style.cursor=tool==='select'||tool==='inspect'?'grab':'crosshair';request();
  }
  // Pointer coordinates are always ground-plane metres. A separate ray test
  // returns the nearest facade, so a tower can be selected on its roof or side.
  function pick(e,restrict=false){
    if(!model)return null;
    const bounds=canvas.getBoundingClientRect();
    ndc.set((e.clientX-bounds.left)/bounds.width*2-1,1-(e.clientY-bounds.top)/bounds.height*2);
    ray.setFromCamera(ndc,camera);
    if(!ray.ray.intersectPlane(plane,ground))return null;
    let nearest=Infinity,index=-1;
    if(!restrict)boxes.forEach((b,i)=>{
      if(!ray.ray.intersectBox(b,hit))return;
      const distance=hit.distanceToSquared(ray.ray.origin);
      if(distance<nearest){nearest=distance;index=i;}
    });
    const {width:w,depth:d}=model;
    const x=clamp(ground.x,-w/2,w/2),z=clamp(ground.z,-d/2,d/2);
    if(!restrict&&(x!==ground.x||z!==ground.z)&&(index<0||tool==='build'))return null;
    return {x,z,index};
  }
  function drawCursor(p,start=null){
    const index=p?.index??-1;
    let b;
    if(p&&tool==='build'){
      b=start?{x:(start.x+p.x)/2,z:(start.z+p.z)/2,w:Math.abs(start.x-p.x),d:Math.abs(start.z-p.z),h:brush.h}:
        {x:p.x,z:p.z,...brush};
    }else if((tool==='select'||tool==='erase')&&index!==selection)b=model?.buildings[index];
    const dirty=cursor.visible||b;
    indicate(cursor,b);
    if(dirty)request();
    onHover(p);
  }
  function wheel(factor){
    zoom=mode==='follow'?clamp(zoom*factor,.61,5):clamp(zoom*factor,.008,2.6);
    request();
  }
  const contacts=new Map();
  let gesture;
  const abort=new AbortController();
  const listen=(event,fn)=>canvas.addEventListener(event,fn,{signal:abort.signal,passive:false});
  const spread=()=>{
    const [a,b]=contacts.values();
    return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  };
  canvas.style.touchAction='none';
  listen('contextmenu',e=>e.preventDefault());
  listen('wheel',e=>{e.preventDefault();wheel(Math.exp(clamp(e.deltaY*.0012,-.28,.28)));});
  listen('pointerdown',e=>{
    if(![0,1,2].includes(e.button))return;
    canvas.setPointerCapture(e.pointerId);
    contacts.set(e.pointerId,e);
    if(contacts.size>1){gesture=null;drawCursor(null);return;}
    gesture={from:e,origin:pick(e),moved:false,pan:e.button!==0||e.shiftKey,
      draw:tool==='build'&&e.button===0&&!e.shiftKey};
    if(!gesture.draw)canvas.style.cursor='grabbing';
  });
  listen('pointermove',e=>{
    if(!contacts.has(e.pointerId)){if(tool!=='inspect')drawCursor(pick(e));return;}
    const previous=contacts.get(e.pointerId),before=contacts.size===2?spread():0;
    contacts.set(e.pointerId,e);
    if(before){wheel(before/Math.max(1,spread()));return;}
    if(!gesture)return;
    const {from,origin,draw,pan}=gesture;
    if(!gesture.moved&&Math.hypot(e.clientX-from.clientX,e.clientY-from.clientY)<4)return;
    gesture.moved=true;
    if(draw){if(origin)drawCursor(pick(e,true),origin);return;}
    cursor.visible=false;
    const dx=e.clientX-previous.clientX,dy=e.clientY-previous.clientY;
    if(mode==='top'||(pan&&mode==='overview')){
      const k=scale/Math.sin(pitch),c=Math.cos(yaw),s=Math.sin(yaw);
      target.x-=scale*dx*c+k*dy*s;
      target.z-=k*dy*c-scale*dx*s;
    }else{
      yaw-=dx*.006;pitch=clamp(pitch+dy*.005,.1,1.54);
    }
    request();
  });
  function end(e){
    if(!contacts.delete(e.pointerId))return;
    const saved=gesture;gesture=null;
    canvas.style.cursor=tool==='select'||tool==='inspect'?'grab':'crosshair';
    drawCursor(null);
    if(!saved||tool==='inspect'||e.type!=='pointerup'||!saved.origin||saved.pan)return;
    if(!saved.moved)onPick(saved.origin);
    else if(saved.draw){
      const q=pick(e,true);
      if(q)onPick({...saved.origin,end:{x:q.x,z:q.z}});
    }
  }
  listen('pointerleave',()=>{if(!contacts.size)drawCursor(null);});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])listen(name,end);
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);resize();
  function dispose(){
    disposed=true;cancelAnimationFrame(frame);
    abort.abort();observer.disconnect();release(scene);renderer.dispose();
  }
  return {setModel,setPath,setFlight,setView,setTool,highlight,resize,dispose};
}
