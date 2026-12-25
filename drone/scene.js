import * as T from '../world/vendor/three.module.min.js';
import {atmosphere} from './atmosphere.js';
import {campus} from './campus.js';
import {makeDrone} from './airframe.js';
import {home} from './site.js';

const clamp=T.MathUtils.clamp;
const vec=p=>new T.Vector3(...p);
const solid=(color,opacity=1)=>new T.MeshBasicMaterial({color,toneMapped:false,transparent:opacity<1,opacity,depthWrite:opacity===1});

function clear(group) {
  group.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
  group.clear();
}

// Project a pair of vertices to either side of each validated segment. The
// flight path stays legible at both 6 m follow distance and 1.5 km altitude.
function routeLine(group,path,uniforms) {
  clear(group);
  if(path.length<2)return;
  const positions=[],other=[],distance=[],side=[],indices=[];
  let along=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],length=vec(a).distanceTo(vec(b));
    if(!length)continue;
    const n=positions.length/3;
    positions.push(...a,...a,...b,...b);
    other.push(...b,...b,...a,...a);
    side.push(-1,1,1,-1);
    distance.push(along,along,along+length,along+length);
    indices.push(n,n+1,n+2,n+1,n+3,n+2);along+=length;
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('other',new T.Float32BufferAttribute(other,3));
  geo.setAttribute('side',new T.Float32BufferAttribute(side,1));
  geo.setAttribute('meters',new T.Float32BufferAttribute(distance,1));
  geo.setIndex(indices);
  const mat=new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,transparent:true,depthWrite:false,
    vertexShader:`
      uniform vec2 viewport;
      attribute vec3 other;
      attribute float side;
      attribute float meters;
      varying vec2 coord;
      void main(){
        mat4 p=projectionMatrix*modelViewMatrix;
        vec4 a=p*vec4(position,1.), b=p*vec4(other,1.);
        vec2 d=(b.xy*a.w-a.xy*b.w)*viewport;
        vec2 normal=vec2(-d.y,d.x)/max(.00001,length(d));
        a.xy+=side*normal*9.*a.w/viewport;
        gl_Position=a;
        coord=vec2(side*a.w,meters);
      }`,
    fragmentShader:`
      uniform float phase;
      varying vec2 coord;
      void main(){
        float d=min(1.,abs(coord.x*gl_FragCoord.w));
        float peak=1.-smoothstep(.13,.34,d);
        float rim=1.-smoothstep(.33,.58,d);
        float opacity=max(rim*.62,peak);
        float dash=smoothstep(.85,.98,fract((coord.y-phase)*.022));
        vec3 core=mix(vec3(1.,.39,.095),vec3(1.),dash*.85);
        gl_FragColor=vec4(mix(vec3(.085,.065,.045),core,peak),opacity);
      }`
  });
  group.add(new T.Mesh(geo,mat));
}

function controls(canvas, change) {
  const points=new Map();
  const span=()=>{const [a,b]=points.values();return Math.hypot(a.x-b.x,a.y-b.y);};
  const abort=new AbortController(),options={signal:abort.signal};
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0&&e.button!==2)return;
    canvas.setPointerCapture(e.pointerId);
    points.set(e.pointerId,e);
  },options);
  canvas.addEventListener('pointermove',e=>{
    const last=points.get(e.pointerId);
    if(!last)return;
    const before=points.size===2?span():0;
    points.set(e.pointerId,e);
    if(before)change(0,0,before/Math.max(1,span()));
    else change(e.x-last.x,e.y-last.y,1,e.shiftKey||e.buttons===2);
  },options);
  for(const name of ['lostpointercapture','pointercancel','pointerup'])
    canvas.addEventListener(name,e=>points.delete(e.pointerId),options);
  canvas.addEventListener('contextmenu',e=>e.preventDefault(),options);
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();change(0,0,Math.exp(clamp(e.deltaY,-240,240)*.0013));
  },{...options,passive:false});
  return ()=>abort.abort();
}

// Grade the rendered environment in display space. This keeps the sun,
// aircraft lights and copper reflections distinct from the neutral campus.
// Route overlays are drawn separately. Canvas downloads use this same pass.
function gradeEnvironment(scene){
  const materials=new Set();
  scene.traverse(({material})=>{
    if(material)for(const m of [material].flat())materials.add(m);
  });
  for(const material of materials){
    material.onBeforeCompile=shader=>{
      const fragment=shader.fragmentShader;
      shader.fragmentShader=fragment.slice(0,fragment.lastIndexOf('}'))+`
        vec3 inkSource=gl_FragColor.rgb;
        float lum=dot(inkSource,vec3(.24,.66,.10));
        float warmth=smoothstep(.04,.38,inkSource.r-inkSource.b);
        vec3 paper=lum*vec3(1.035,1.0,.952);
        vec3 copper=vec3(inkSource.r*1.04,lum*.9,lum*.60);
        gl_FragColor.rgb=mix(paper,copper,warmth);
      }`;
    };
  }
}

export function createScene(canvas,markers) {
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(50,1,.09,6800);
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  // Static environment shadows only need a refresh when illumination changes.
  renderer.shadowMap.autoUpdate=false;
  let seed=5818;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const sky=atmosphere(scene,renderer,random), lightCampus=campus(scene,random);
  const drone=makeDrone(),pathLayer=new T.Group(),closures=new T.Group(),targets=new T.Group();
  const keyLight=new T.DirectionalLight(0xfff5e2,1.65);
  keyLight.target=drone;
  drone.traverse(o=>{o.castShadow=false;});
  drone.position.copy(vec(home));drone.rotation.order='YXZ';
  scene.add(drone,pathLayer,closures,targets,keyLight);
  gradeEnvironment(scene);
  let stations=[];
  const uniforms={viewport:{value:new T.Vector2(1,1)},phase:{value:0}};
  function setPoints(points){
    clear(targets);
    stations=points;
    for(const {point} of points) {
    const marker=new T.Group();marker.position.copy(vec(point));
    for(const [radius,thickness] of [[2.05,.12],[1.3,.07]]){
      const ring=new T.Mesh(new T.TorusGeometry(radius,thickness,6,36),solid(0xff9b62));
      ring.rotation.x=-Math.PI*.5;marker.add(ring);
    }
    const column=new T.Mesh(new T.CylinderGeometry(1.95,.36,6,24,1,true),solid(0xff7836,.14));
    column.position.y=-3;marker.add(column);targets.add(marker);
    }
  }

  let mode='follow', yaw=0,pitch=.31,zoomFactor=1,focus=0,initialized=false;
  let width,height,bleed=0,inset=0,mobile=false,labels=true,remote=false;
  let panX=0,panZ=0;
  const center=vec(home),target=new T.Vector3(),offset=new T.Vector3(),pin=new T.Vector3();
  const origin=new T.Vector3(home[0],35.24,home[2]);
  const tracker=document.getElementById('tracker');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  function resize(){
    width=Math.max(canvas.clientWidth,1);height=Math.max(canvas.clientHeight,1);
    inset=parseFloat(getComputedStyle(canvas).getPropertyValue('--inset'))||0;
    mobile=width<800;
    bleed=mobile?0:document.querySelector('.top').getBoundingClientRect().bottom;
    renderer.setSize(width,height,false);
    const aspect=(width-inset)/(height-bleed);
    camera.fov=clamp(2*Math.atan(.855/aspect)*180/Math.PI,mobile?62:50,106);
    uniforms.viewport.value.set(width,height);
    // Extend the sky above the framing area under the floating navigation.
    camera.setViewOffset(width,height-bleed,mobile?13:-inset/2,-bleed,width,height);
    camera.updateProjectionMatrix();
  }
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  function setView(next,id=0) {
    mode=next;focus=id;zoomFactor=1;panX=panZ=0;
    yaw=next==='overview'?.14:next==='station'?-.28:0;
    pitch=({follow:.31,overview:.7,top:1.569,station:.53})[next];
  }
  function fitMission(){
    const area=new T.Box3().setFromPoints(stations.map(s=>vec(s.point)));
    const size=area.getSize(new T.Vector3());
    const span=Math.max(size.x,size.z);
    if(span>550)return;
    const focusPoint=area.getCenter(new T.Vector3());
    zoomFactor=clamp(span/660,.19,.9);
    panX=focusPoint.x;panZ=focusPoint.z-105+zoomFactor*100;
  }
  function zoom(n){zoomFactor=clamp(zoomFactor*n,mode==='top'||mode==='overview'?.11:.51,mode==='follow'?3.2:1.56);}
  const stopControls=controls(canvas,(dx,dy,factor,pan)=>{
    if(mode==='top'||(pan&&mode==='overview')){
      const k=2*Math.tan(camera.fov*Math.PI/360)*camera.position.distanceTo(center)/height;
      panX=clamp(panX-k*(dx*Math.cos(yaw)+dy*Math.sin(yaw)),-600,600);
      panZ=clamp(panZ-k*(dy*Math.cos(yaw)-dx*Math.sin(yaw)),-400,400);
    } else{yaw-=dx*.006;pitch=clamp(pitch+dy*.005,.065,1.53);}
    zoom(factor);
  });

  function setObstacles(list){
    clear(closures);
    for(const {min,max} of list){
      const geo=new T.BoxGeometry(...max.map((n,i)=>n-min[i]));
      const volume=new T.Mesh(geo,solid(0xff682e,.28));
      volume.position.lerpVectors(vec(min),vec(max),.5);
      volume.add(new T.LineSegments(new T.EdgesGeometry(geo),new T.LineBasicMaterial({color:0xffb26c,toneMapped:false})));
      closures.add(volume);
    }
  }
  function visibility() {
    pathLayer.visible=targets.visible=!remote&&labels;
    closures.visible=!remote;
    if(!targets.visible)markers.forEach(el=>el.hidden=true);
  }
  function update(dt, flight, t) {
    const {position,heading,velocity}=flight;
    const a=(!initialized||reduce.matches)?1:1-Math.exp(-dt*6.5);
    if(position) {
      pin.set(...position);
      if(remote)pin.add(origin);
      drone.position.lerp(pin,remote?a:1);
    }
    drone.visible=!!position;
    const dir=heading??0;
    drone.rotation.y+=Math.atan2(Math.sin(dir-drone.rotation.y),Math.cos(dir-drone.rotation.y))*(remote?a:1);
    drone.rotation.z=-(flight.roll||0);
    drone.rotation.x=flight.pitch??-Math.hypot(velocity?.[0]||0,velocity?.[2]||0)*.012;
    drone.userData.props.forEach((rotor,i)=>{rotor.rotation.y+=dt*(i%2?64:-64);});
    keyLight.position.copy(drone.position).add(offset.set(-1,2,2.7));
    const aspect=(width-inset)/(height-bleed);
    const relative=Math.max(1,1.32/aspect);
    const fovScale=Math.tan(T.MathUtils.degToRad(camera.fov*.5))/.4663;
    const follow=mode==='follow';
    uniforms.phase.value=reduce.matches?0:t*11;
    if(follow) target.copy(drone.position);
    else if(mode==='station') target.set(...stations[focus].point);
    else target.set(panX,25,panZ+(mode==='top'?54:105));
    const distance=zoomFactor*(follow?(mobile?5.6:6.45)*Math.pow(relative,.67):
      mode==='station'?86*relative:mode==='top'?1480*relative:1335*relative)/fovScale;
    const elevation=follow?pitch+.02:pitch;
    const aim=follow?((mobile?.14:.095)*distance):0;
    offset.set(Math.sin(yaw)*Math.cos(elevation),Math.sin(elevation),Math.cos(yaw)*Math.cos(elevation))
      .multiplyScalar(distance).add(target);
    target.y+=aim;
    if(follow&&initialized) {
      // Move the camera with the aircraft even at accelerated playback speed.
      const delta=pin.copy(target).sub(center);
      if(delta.length()<15){camera.position.add(delta);center.copy(target);}
    }
    center.lerp(target,a);camera.position.lerp(offset,a);
    camera.lookAt(center);
    const near=camera.position.distanceTo(center)>210?1.5:.08;
    if(camera.near!==near){camera.near=near;camera.updateProjectionMatrix();}
    camera.updateMatrixWorld();
    initialized=true;
    pin.copy(drone.position).project(camera);
    tracker.hidden=follow||!labels||!position||Math.abs(pin.x)>1||Math.abs(pin.y)>1||Math.abs(pin.z)>1;
    if(!tracker.hidden){
      const angle=Math.atan2(camera.position.x-center.x,camera.position.z-center.z)-dir;
      tracker.style.transform='translate3d('+((pin.x+1)*width/2-14)+'px,'+((1-pin.y)*height/2-14)+'px,0) rotate('+angle+'rad)';
    }
    if(targets.visible) {
      const taken=[];
      markers.forEach((el,i)=>{
        const marker=targets.children[i];
        marker.visible=!(follow&&drone.position.distanceTo(marker.position)<10);
        marker.scale.setScalar(clamp(marker.position.distanceTo(camera.position)*.006,.12,7));
        pin.copy(marker.position).project(camera);
        const x=(pin.x+1)*width/2,y=(1-pin.y)*height/2;
        el.hidden=pin.z>1||pin.z< -1||x<inset+15||x>width-24||y<75+bleed||y>height-80||!marker.visible;
        if(!el.hidden){
          const close=taken.some(p=>Math.abs(p.x-x)<112&&Math.abs(p.y-y)<42);
          el.classList.toggle('compact',close||x<inset+65);
          if(taken.some(p=>Math.abs(p.x-x)<38&&Math.abs(p.y-y)<32))el.hidden=true;
          if(!el.hidden)taken.push({x,y});
        }
        el.classList.toggle('edge',x>width-(mobile?90:205) && y<435);
        if(!el.hidden)el.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0)';
      });
    }
    sky.update(camera,t);
    renderer.render(scene,camera);
    return -Math.atan2(camera.position.x-center.x,camera.position.z-center.z);
  }
  return {
    update,setView,fitMission,resize,zoom,setObstacles,setPoints,
    setRoute(path){routeLine(pathLayer,path,uniforms);},
    setRemote(v){remote=v;visibility();initialized=false;setView('follow');},
    showLabels(v){labels=v;visibility();},
    daylight(day){sky.lighting(day);lightCampus(day);},
    dispose(){
      stopControls();observer.disconnect();
      const maps=new Set([scene.environment]);
      scene.traverse(o=>{
        if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material]){
          for(const v of Object.values(m))if(v?.isTexture)maps.add(v);
          m.dispose();
        }
        o.geometry?.dispose();
        o.shadow?.dispose();
        if(o.isInstancedMesh)o.dispose();
      });
      maps.forEach(m=>m.dispose());renderer.dispose();
    }
  };
}
