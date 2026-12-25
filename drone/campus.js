import * as T from '../world/vendor/three.module.min.js';
import {buildings,roads,groves,coastZ,bridgePoint} from './districts.js';

export function texture(size,paint){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  paint(canvas.getContext('2d'),size);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}

// Campus ground uses the exact same street and building footprints as the
// flight planner and the route editor. One baked texture avoids depth fighting
// between the road, surface markings, fields, shadows and small paved areas.
const eastWest=1216,southEdge=410;
function plaza(random) {
  return texture(3072,(c,size)=>{
    const depth=southEdge-coastZ;
    c.fillStyle='#496454';c.fillRect(0,0,size,size);
    c.scale(size/eastWest,size/depth);c.translate(eastWest/2,-coastZ);
    function rect(x,z,w,d,fill) {c.fillStyle=fill;c.fillRect(x-w/2,z-d/2,w,d);}
    function oval(x,z,w,d,fill){
      c.beginPath();c.ellipse(x,z,w,d,0,0,2*Math.PI);c.fillStyle=fill;c.fill();
    }
    for(let i=0;i<6200;i++){
      const x=random()*eastWest-eastWest/2,z=random()*depth+coastZ;
      oval(x,z,2+random()*13,2+random()*10,random()<.5?'#162c4011':'#b8cf9611');
    }
    rect(0,0,216,208,'#687679');
    rect(-413,45,234,170,'#879192');
    rect(-451,-181,96,81,'#899599');
    rect(315,-125,89,104,'#606c78');
    rect(-90,317,84,44,'#bdad95');
    rect(0,-240,1216,20,'#a9a597');
    rect(0,-247,1216,3,'#665349');
    rect(-435,281,190,116,'#64735d');
    oval(339,55,74,68,'#b5b09f');oval(339,55,68,60,'#7b868d');
    oval(188,237,69,65,'#ab9676');oval(188,237,65,61,'#688454');oval(188,237,61,57,'#a9ad96');
    oval(188,237,59,54,'#1c6a79');
    for(const [x,z,w,d] of buildings){
      rect(x,z,w+10,d+10,'#94958b');
      rect(x,z,w+6,d+6,'#60696e');
    }
    for(let i=-600;i<607;i+=4)rect(i,80,.12,depth,'#273c4638');
    for(let i=-250;i<410;i+=4)rect(0,i,eastWest,.1,'#273c4638');
    for(const [x,z,w,d] of [...groves,[4,-10,33,40],[2,37,29,25],[56,38,32,28],[-53,37,52,29],[-47,-43,52,36]]){
      rect(x,z,w+1,d+1,'#829397');rect(x,z,w,d,'#365941');
    }
    for(const [x,z,w,d] of roads) rect(x,z,w+4,d+4,'#a8aea9');
    for(const [x,z,w,d] of roads) rect(x,z,w,d,'#273642');
    for(const [x,z,w,d] of roads){
      c.save();c.translate(x,z);if(w<d)c.rotate(Math.PI/2);
      const len=Math.max(w,d),half=Math.min(w,d)/2;
      for(let i=-len/2+2;i<len/2;i+=6) rect(i,0,3,.23,'#e0c284');
      for(const side of [-1,1]){
        rect(0,side*(half-.42),len,.19,'#d2dbd2');
        if(half>6)for(let i=-len/2+2;i<len/2;i+=6) rect(i,side*half*.5,3,.19,'#dae0d8');
      }
      c.restore();
    }
    for(const [x,z,w,d] of roads)if(w<d){
      for(const [u,v,a,b] of roads)if(a>b&&Math.abs(x-u)<a/2+2&&Math.abs(z-v)<d/2+2){
        rect(x,v,w+1,b+1,'#273642');
        for(const side of [-1,1]){
          for(let i=-w/2+1;i<w/2;i+=1.2)rect(x+i,v+side*(b/2+1.75),.58,1.8,'#afbabe');
          for(let i=-b/2+1;i<b/2;i+=1.2)rect(x+side*(w/2+1.75),v+i,1.8,.58,'#afbabe');
        }
      }
    }
    // Contact shadows remain legible on the aerial map even at low sun angles.
    c.shadowBlur=12;c.shadowColor='#081323';
    for(const [x,z,w,d] of buildings)rect(x,z,w,d,'#142c39');
    c.shadowBlur=0;
    for(let i=0;i<40000;i++)rect(random()*eastWest-eastWest/2,random()*depth+coastZ,.5,.5,random()>.5?'#0002':'#fff1');
  });
}

function facade(random,far){
  return texture(512,(c,s)=>{
    const nx=far?13:10,ny=far?27:6,w=s/nx,h=s/ny;
    c.fillStyle=far?'#192636':'#101d2d';c.fillRect(0,0,s,s);
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
      const lit=random()<(far?.1:.26);
      const x=i*w,y=j*h;
      const grad=c.createLinearGradient(x,y,x,y+h);
      let color;
      if(lit) color=random()<.76?['#f2d8b4','#b97b4e']:['#d8f5ff','#85c8e4'];
      else color=random()<.5?['#355c75','#102538']:['#253f56','#09172c'];
      grad.addColorStop(0,color[0]);grad.addColorStop(1,color[1]);
      c.fillStyle=grad;c.fillRect(x+2,y+3,w-4,h*(far?.62:.78));
      if(!far){
        c.fillStyle='#ffffff40';c.fillRect(x+3,y+4,w-6,2);
        c.fillStyle='#07172777';c.fillRect(x+w/2,y,2,h);
        c.fillRect(x+1,y+4,w-2,random()*h*.43);
        c.fillStyle='#b7c7d333';c.fillRect(x,y+h-3,w,2);
      }
    }
  });
}

// Static objects share geometry and are instanced by finish, including the
// facade ribbons, rooftop plant, lane lights, vehicles and shoreline skyline.
export function campus(scene,random){
  const batches=new Map(),cube=new T.BoxGeometry(),sphere=new T.IcosahedronGeometry(1,0);
  const cylinder=new T.CylinderGeometry(1,1,1,24),vent=new T.CylinderGeometry(1,1,1,12);
  const wall=new T.MeshStandardMaterial({roughness:.72});
  const alloy=new T.MeshStandardMaterial({metalness:.63,roughness:.31});
  const lamps=new T.MeshBasicMaterial({toneMapped:false});
  const glazing=Array.from({length:4},()=>{
    const map=facade(random,false);
    return new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,
      metalness:.47,roughness:.29,emissiveIntensity:.52});
  });
  const slate=texture(512,(c,size)=>{
    c.fillStyle='#e6ebfa';c.fillRect(0,0,size,size);
    for(let i=0;i<512;i+=32){
      c.fillStyle='#37445336';
      c.fillRect(i,0,1,512);c.fillRect(0,i,512,1);
    }
    for(let i=0;i<9000;i++){
      c.fillStyle=random()<.5?'#fff4':'#16283f13';c.fillRect(random()*512,random()*512,2,2);
    }
    const g=c.createLinearGradient(0,0,0,512);
    g.addColorStop(0,'#02091388');g.addColorStop(.08,'#02091300');
    g.addColorStop(.92,'#02091300');g.addColorStop(1,'#02091377');
    c.fillStyle=g;c.fillRect(0,0,512,512);
  });
  const roofMat=new T.MeshStandardMaterial({map:slate,roughness:.77});
  const panorama=new T.MeshBasicMaterial({map:facade(random,true),toneMapped:false});
  const leaves=new T.MeshStandardMaterial({roughness:1,flatShading:true});
  function part(mat,color,x,y,z,w,h,d,geometry=cube,tilt=0) {
    if(!batches.has(mat))batches.set(mat,new Map());
    const groups=batches.get(mat);
    if(!groups.has(geometry))groups.set(geometry,[]);
    groups.get(geometry).push([color,x,y,z,w,h,d,tilt]);
  }
  const floor=new T.Mesh(new T.BoxGeometry(eastWest,1.7,southEdge-coastZ),new T.MeshStandardMaterial({map:plaza(random),roughness:.64}));
  floor.position.set(0,-.85,(southEdge+coastZ)/2);floor.receiveShadow=true;scene.add(floor);
  precincts(scene,part,cube,cylinder,wall,glazing,roofMat,alloy,lamps);
  for(let i=-593;i<600;i+=14){
    part(alloy,0x354f59,i,.62,coastZ+1,.2,1.3,.2);
    part(lamps,0xffcd78,i,1.38,coastZ+1,.5,.42,.5);
  }
  part(wall,0xb3c1c9,4,.09,-10,23,.22,19);
  part(alloy,0x187487,4,.23,-10,21,.15,17);
  for(let i=0;i<8;i++)part(lamps,0xffd298,-6+2.8*i,.34,-1,.6,.1,.15);
  const roof=0x6d7983,concrete=0xb5c2cc;
  for(const [x,z,w,d,h,style] of buildings){
    const trim=[0x768595,0xc29267,0xc8cfd0,0x536477,0x9ba4af][style];
    part(glazing[style%4],0xffffff,x,h/2,z,w,h,d);
    const levels=Math.max(3,Math.round(h/3.9));
    for(let i=0;i<=levels;i++){
      const y=h*i/levels;
      part(wall,trim,x,y,z,w+.48,i===levels?.83:.42,d+.48);
      if(i===levels || (i===1&&style===2)){
        part(lamps,style===3?0x84effa:0xffd696,x,y-.51,z,w+.62,.135,d+.62);
      }
    }
    for(const side of [-1,1]){
      for(let i=0;i<w;i+=style===1?2.4:4.5)part(alloy,trim,x-w/2+i,h/2,z+side*d/2,.22,h,.52);
      for(let i=0;i<d;i+=3.2)part(alloy,trim,x+side*w/2,h/2,z-d/2+i,.47,h,.19);
      part(wall,trim,x,h+.55,z+side*d/2,w+.35,.68,.27);
      part(wall,trim,x+side*w/2,h+.55,z,.27,.68,d);
      if(style===1||style===2) {
        part(wall,trim,x+side*w*.41,h/2,z,w*.079,h,d+.78);
        part(lamps,0xffda9a,x+side*w*.43,h*.5,z+d/2+.4,.14,h,.13);
      }
    }
    part(roofMat,roof,x,h+.41,z,w-.35,.15,d-.35);
    if(style===2){
      // A projecting frame and narrow mullions distinguish the main teaching block.
      part(wall,0xe4e1d3,x,h*.49,z+d/2+.28,w*.88,.67,.38);
      for(const side of [-1,1]){
        for(let j=0;j<5;j++)part(alloy,0xcad4dc,x+side*(w*.32+j*.36),h*.49,z+d/2+.28,.14,h,.41);
      }
    }
    if(style===1){
      for(let i=0;i<4;i++)part(wall,trim,x-w*.279+i*.39,h/2,z+d/2+.13,.19,h,.57);
    }
    if(style===4)continue;
    const garden=style===2&&w>25&&d>17;
    if(garden){
      // Sunken green terraces and skylights have a different silhouette from the PV roofs.
      part(wall,0x446957,x-w*.1,h+.55,z,w*.62,.22,d*.71);
      for(let j=0;j<4;j++){
        const px=x+w*(j*.14-.32);
        part(alloy,0x839aa8,px,h+.87,z,w*.1,.56,d*.54);
        part(alloy,0x2e5c73,px,h+1.19,z,w*.085,.1,d*.52);
      }
    }
    const count=garden?0:style===3?4:2;
    for(let i=0;i<count;i++){
      for(let j=0;j<6;j++){
        const px=x-w*.34+j*w*.108,pz=z-d*.32+i*d*.19;
        part(alloy,0x163148,px,h+1.03,pz,w*.103,.18,Math.min(d*.175,8),cube,-.19);
        part(alloy,concrete,px,h+.7,pz,w*.101,.6,.16);
      }
    }
    for(let i=0;i<3;i++){
      const pz=z-d*.31+i*d*.22;
      part(alloy,0xb8c2c5,x+w*.35,h+1.37,pz,3.1,1.8,2.75);
      part(alloy,0x2f393e,x+w*.35,h+2.3,pz,1.06,.13,1.06,vent);
      for(let j=0;j<5;j++)part(alloy,0x7a8a95,x+w*.35,h+2.38,pz-.7+j*.35,1.45,.03,.075);
    }
    if(style===1||style===3)part(lamps,0xff7044,x-w*.48,h+1,z-d*.47,.17,.35,.17);
  }
  const pad=new T.Mesh(new T.PlaneGeometry(21,21),new T.MeshStandardMaterial({
    map:texture(512,c=>{
      c.fillStyle='#273a40';c.fillRect(0,0,512,512);
      c.strokeStyle='#f0ca65';c.lineWidth=10;c.beginPath();c.arc(256,256,217,0,Math.PI*2);c.stroke();
      c.fillStyle='#bfe3dd';c.font='bold 270px Arial';c.textAlign='center';c.fillText('H',256,351);
    })}));
  pad.rotation.x=-Math.PI/2;pad.position.set(0,34.54,74);pad.receiveShadow=true;scene.add(pad);
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12;part(lamps,0x51ffb2,9.8*Math.sin(a),34.62,74+9.8*Math.cos(a),.22,.12,.22);
  }

  for(const [x,z,w,d] of groves) {
    for(let i=1.6;i<Math.max(w,d)-1;i+=3.6+random()*2.1) {
      const px=x+(w>d?i-w/2:random()-.5),pz=z+(d>w?i-d/2:random()-.5);
      const size=1.25+random()*.94;
      part(wall,0x624c39,px,1.75,pz,.36,3.5,.36);
      const color=[0x396149,0x68854b,0x285545,0x375b44,0x657954][Math.floor(random()*5)];
      for(let j=0;j<5;j++){
        const a=j*Math.PI/2,s=j===4?size*.8:size*.66;
        part(leaves,color,px+Math.sin(a)*(j===4?0:.87),j===4?5.45:3.75+random()*.5,pz+Math.cos(a)*(j===4?0:.87),s,s*1.27,s,sphere,a);
      }
    }
  }
  for(const [x,z,w,d] of roads){
    const along=w>d,len=Math.max(w,d);
    for(let i=5;i<len-5;i+=11){
      const px=x+(along?i-len/2:w/2+.2),pz=z+(along?d/2+.2:i-len/2);
      part(wall,0x364357,px,1.3,pz,.1,2.6,.1);
      part(lamps,0xffd393,px,2.65,pz,.28,.37,.28);
      if(random()<.55)continue;
      const a=px-(along?0:2.5),b=pz-(along?2.5:0);
      part(alloy,random()<.5?0xe4e4db:0x425164,a,.58,b,along?3.8:1.65,.9,along?1.65:3.8);
      part(alloy,0x263648,a,1.22,b,along?2.4:1.53,.55,along?1.53:2.4);
      part(lamps,0xff9866,a+(along?1.9:0),.62,b+(along?0:1.9),along?.12:1.41,.18,along?1.41:.12);
    }
  }
  // The off-campus silhouette is entirely outside the selectable flight area.
  // Towers are lower than the distant ridges, leaving a band of atmosphere.
  const terrain=texture(512,(c,size)=>{
    c.fillStyle='#324553';c.fillRect(0,0,size,size);
    for(let i=0;i<size;i+=64){
      c.fillStyle='#1d2f40';c.fillRect(i,0,7,size);c.fillRect(0,i,size,7);
      c.fillStyle='#466055';c.fillRect(i+8,0,6,size);
      c.fillStyle='#5c6c72';c.fillRect(i,0,.7,size);c.fillRect(0,i,size,.7);
    }
    for (let i=0;i<2800;i++){
      c.fillStyle=random()>.5?'#17303d40':'#95b29133';c.fillRect(random()*512,random()*512,5+random()*7,4);
    }
  });
  terrain.wrapS=terrain.wrapT=T.RepeatWrapping;terrain.repeat.set(3,3);
  const cityGround=new T.MeshStandardMaterial({map:terrain,roughness:.9});
  for(let i=0;i<560;i++){
    const x=(random()-.5)*2810,z=-950-random()*275;
    const h=14+random()**2*(30+Math.abs(Math.sin((x+80)*.005))*83);
    const tint=random()<.4?0xadc1d7:0x768daa;
    const size=17+random()*26;
    part(panorama,tint,x,h/2-2,z,size,h,size);
    if(h>85){
      part(panorama,tint,x,h-2,z,size*.73,18,21);
      part(lamps,0xffb673,x,h+7,z,size*.73,.8,21);
    }
    if(i%7===0)part(lamps,0xff915a,x,h-2,z,1.5,1.5,1.5);
  }
  for(const side of [-1,1])part(cityGround,0xffffff,side*1060,-.7,80,904,1,660);
  part(cityGround,0xffffff,0,-.7,944,3024,1,1068);
  for(let i=0;i<760;i++){
    const x=-1460+i%44*68+Math.sin(i*75)*9,z=-205+Math.floor(i/44)*71+Math.sin(i*553)*11;
    if(Math.abs(x)<650&&z<451)continue;
    const h=10+random()**2*65;
    const tw=22+random()*25,td=22+random()*21;
    part(panorama,i%3===1?0x8998ae:0xa6a9bc,x,h/2-1,z,tw,h,td);
    part(wall,i%3===1?0x365068:0x495f6b,x,h,z,tw+.4,2,td+.4);
    if(i%3===1)part(wall,0x52626d,x,h+2,z,tw*.55,3,td*.58);
  }
  part(lamps,0x132435,0,-1,-1102,2980,1.8,398);
  for(let i=0;i<420;i++)part(lamps,0xffcb80,random()*2910-1455,.7,-903,1.4,1.1,1.4);

  const dummy=new T.Object3D(),tint=new T.Color();
  for(const [mat,groups] of batches)for(const [geometry,items] of groups){
    const mesh=new T.InstancedMesh(geometry,mat,items.length);
    items.forEach(([color,x,y,z,w,h,d,r],i)=>{
      dummy.position.set(x,y,z);dummy.scale.set(w,h,d);if(r?.isQuaternion) dummy.quaternion.copy(r);
      else dummy.rotation.set(r,0,0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);mesh.setColorAt(i,tint.set(color));
    });
    mesh.castShadow=mesh.receiveShadow=mat!==lamps&&mat!==panorama;scene.add(mesh);
  }
  return day=>{
    glazing.forEach(glass=>glass.emissiveIntensity=day?.055:.52);
    lamps.color.set(day?0x9ea8ae:0xffffff);
  };
}

// Landmark-specific building envelopes. The same extents are used by the
// AABB collision catalogue in districts.js.
function footballPitch(){
  return texture(1024,(c,s)=>{
    c.fillStyle='#354747';c.fillRect(0,0,s,s);c.translate(512,512);c.scale(1024/162,1024/108);
    c.fillStyle='#b0553b';c.beginPath();c.roundRect(-81,-54,162,108,54);c.fill();
    c.strokeStyle='#ffe3ca';c.lineWidth=.16;
    for(let k=1;k<11;k++) {
      c.beginPath();c.roundRect(-81+k,-54+k,162-2*k,108-2*k,54-k);c.stroke();
    }
    c.fillStyle='#43865f';c.beginPath();c.roundRect(-70,-43,140,86,43);c.fill();
    for(let i=-6;i<6;i++){c.fillStyle=i%2?'#3d8151':'#58a05c';c.fillRect(i*8.75,-34,8.75,68);}
    c.lineWidth=.52;c.strokeStyle='white';c.strokeRect(-52.5,-34,105,68);
    c.beginPath();c.arc(0,0,9.15,0,Math.PI*2);c.stroke();
    c.fillStyle='white';c.fillRect(-.25,-34,.5,68);
    for(const sign of [-1,1]){
      c.strokeRect(sign*52.5,-20,-sign*16.5,40);
      c.strokeRect(sign*52.5,-9,-sign*6,18);
    }
  });
}

function precincts(scene,part,cube,cylinder,wall,glazing,roofMat,alloy,lamps) {
  const steel=0xc5d3df,white=0xe7ecd9,gold=0xffcf81,mint=0x84f8db,navy=0x233646;
  const up=new T.Vector3(0,1,0), TAU=2*Math.PI;
  function beam(a,b,width,color=steel,mat=alloy,depth=width){
    const p=new T.Vector3(...a),q=new T.Vector3(...b),center=p.clone().lerp(q,.5),length=p.distanceTo(q);
    const rotation=new T.Quaternion().setFromUnitVectors(up,q.sub(p).normalize());
    part(mat,color,center.x,center.y,center.z,width,length,depth,cube,rotation);
  }
  function flat(x,y,z,w,d,map){
    const mesh=new T.Mesh(new T.PlaneGeometry(w,d),new T.MeshStandardMaterial({map,roughness:.82}));
    mesh.position.set(x,y,z);mesh.rotation.x=-Math.PI/2;mesh.receiveShadow=true;scene.add(mesh);
  }
  function drum(x,y,z,rx,rz,height,color,mat=wall,geo=cylinder){
    part(mat,color,x,y,z,rx,height,rz,geo);
  }
  // Connected elliptical rings form continuous soffits and sloped ribbons,
  // including the entry cut in the library's reading gallery.
  function ring(x,z,start,end,profiles,color,mat=wall){
    const pos=[],tri=[],uv=[];
    const n=96;
    for(let i=0;i<=n;i++){
      const a=start+(end-start)*i/n;
      for(let j=0;j<profiles.length;j++){
        const [rx,rz,y]=profiles[j];
        pos.push(rx*Math.sin(a),y,rz*Math.cos(a));uv.push(i/n,j/(profiles.length-1));
        const k=i*profiles.length+j,l=k-profiles.length;
        if(i&&j)tri.push(l-1,k-1,l,k-1,k,l);
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(tri);geo.computeVertexNormals();
    const finish=mat.clone();finish.color.set(color);finish.side=T.DoubleSide;
    const mesh=new T.Mesh(geo,finish);mesh.position.set(x,0,z);mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh);
  }

  // Running track, spectator bowl and a cantilevered, ribbed stadium canopy.
  const sx=-413,sz=45;
  flat(sx,.1,sz,162,108,footballPitch());
  ring(sx,sz,0,TAU,[[78,51,.1],[96,64,13.4],[96,64,0]],0x184f73);
  for(let i=0;i<10;i++) {
    const a=79+i*1.8,b=52+i*1.3,h=1+i*1.46;
    ring(sx,sz,0,TAU,[[a,b,h-1.46],[a,b,h],[a+1.8,b+1.3,h]],i%3===1?0x428fa7:0x28697b);
  }
  ring(sx,sz,0,TAU,[[102,69,17],[102,69,20],[76,49,22],[76,49,21],[102,69,17]],steel);
  ring(sx,sz,0,TAU,[[102.2,69.2,17],[102.2,69.2,18]],mint,lamps);
  for(let i=0;i<72;i++){
    const a=i*TAU/72,px=Math.sin(a),pz=Math.cos(a);
    const from=[sx+px*99,0,sz+pz*66],end=[sx+px*102,20,sz+pz*69];
    beam(from,end,.74,white);
    beam(end,[sx+px*76,22.2,sz+pz*49],.45,0x657888);
    if(i%3===0) beam([sx+px*79,.55,sz+pz*52],[sx+px*97,16,sz+pz*65],1.3,0xb2af9c);
    if(i%18===9){
      part(alloy,navy,end[0],25,end[2],.82,11,.82);
      part(lamps,0xffffee,end[0],30,end[2],8,2.2,1.4);
    }
  }
  for(const s of [-1,1])part(wall,white,sx+s*53,1.6,sz,.75,3,7.3);

  // Research campus with a main planetarium and two smaller radomes.
  const dome=new T.SphereGeometry(1,40,16,0,TAU,0,Math.PI/2);
  for(const [x,z,r,h] of [[-451,-186,23,22],[-481,-161,10,10],[-422,-160,10,10]]){
    drum(x,h/2,z,r,r,h,0x6f97bc,glazing[0]);
    for(let y=2;y<=h;y+=4)drum(x,y,z,r+.5,r+.5,.5,steel);
    drum(x,h,z,r+.5,r+.5,r,white,alloy,dome);
    drum(x,h+.2,z,r+.85,r+.85,.85,mint,lamps);
    for(let i=0;i<32;i++){
      const a=i*TAU/32;
      part(alloy,steel,x+r*Math.sin(a),h/2,z+r*Math.cos(a),.45,h,.45);
    }
  }
  // Two tapered glass piers and gold crown of the innovation tower.
  const highRise=glazing[1].clone();
  glazing.push(highRise);
  highRise.map=glazing[1].map.clone();highRise.map.wrapT=T.RepeatWrapping;
  highRise.map.repeat.y=3;highRise.map.needsUpdate=true;highRise.emissiveMap=highRise.map;
  for(const s of [-1,1]){
    const x=315+11*s,z=-125+5*s,h=s===1?80:64;
    part(highRise,0xb2d9fa,x,h/2,z,21,h,30);
    for(let y=4;y<=h;y+=4){
      part(y%16===0?lamps:wall,y%16===0?gold:0x6688a0,x,y,z,21.5,.33,30.5);
    }
    for(const a of [-1,1])for(const b of [-1,1]){
      part(alloy,white,x+10*a,h/2,z+15*b,1.4,h,1.2);
      part(lamps,0xffdb90,x+10*a,h/2,z+15.7*b,.32,h,.35);
    }
    part(alloy,navy,x,h+1,z,18,2,25);
    part(lamps,gold,x,h+2,z,17,.37,25);
    part(alloy,0x26343f,x,h+2.4,z,16,.55,24);
    for(let i=0;i<4;i++)part(alloy,steel,x-5+i*3.2,h+3,z,2.8,.78,8);
  }
  part(wall,steel,315,3,-125,53,6,55);
  part(alloy,0x3b556b,315,52,-125,36,4,42);
  part(lamps,0x96e9fe,315,53,-125,36.5,.5,42.5);

  // Curved reading halls around an open atrium.
  const lx=339,lz=55;
  drum(lx,1,lz,56,56,2,0x9faeb2);
  drum(lx,5,lz,26,26,8,0x41597a,glazing[3]);
  drum(lx,10,lz,26,26,12,0x88b8c6,alloy,dome);
  for(let i=0;i<5;i++){
    const h=2+i*5.4, radius=50-i*1.2;
    const begin=.41+.1*i,end=TAU-.41+.1*i;
    ring(lx,lz,begin,end,[[radius,radius,h],[radius,radius,h+5.4]],0x416080,alloy);
    ring(lx,lz,begin,end,[[30,30,h],[30,30,h+5.4]],0x4c6e85);
    ring(lx,lz,begin,end,[[30,30,h+4.8],[radius+3,radius+3,h+4.8],[radius+3,radius+3,h+5.5],[30,30,h+5.5]],white);
    ring(lx,lz,begin,end,[[radius+1,radius+1,h+3.9],[radius+1,radius+1,h+4.4]],gold,lamps);
    for(let j=0;j<65;j++){
      const angle=begin+(end-begin)*j/64;
      const a=Math.sin(angle),b=Math.cos(angle);
      part(alloy,0xddc59e,lx+a*radius,h+2.8,lz+b*radius,.78,5.6,.78);
      if(j===0||j===64) beam([lx+a*30,h+2.5,lz+b*30],[lx+a*radius,h+2.5,lz+b*radius],5.3,steel);
    }
  }

  // Lakeside promenade, circular observation decks and a central fountain.
  drum(188,.13,237,59,54,.25,0x266d77,alloy,new T.CylinderGeometry(1,1,1,80));
  ring(188,237,0,TAU,[[58,53,.22],[59,54,.54],[61,56,.54]],steel);
  ring(188,237,0,TAU,[[9,9,.32],[9.5,9.5,.7],[10,10,.7],[10,10,.29]],steel);
  for(let j=0;j<32;j++){
    const a=j*TAU/32;
    beam([188+8*Math.cos(a),.3,237+8*Math.sin(a)],[188+6*Math.cos(a),1.5,237+6*Math.sin(a)],.25,mint,lamps);
  }
  for(const s of [-1,1]){
    const x=188+33*s;
    part(wall,steel,188+49*s,.48,237,25,.42,4);
    drum(x,.56,237,8.6,8.6,.5,steel);
    drum(x,.83,237,7,7,.1,navy);
    for(let i=0;i<5;i++)for(const k of [-1,1])part(lamps,0xffbd70,188+(42+i*4.6)*s,.97,237+1.8*k,.35,.6,.35);
    for(let i=0;i<20;i++)part(lamps,gold,x+7.7*Math.cos(i*TAU/20),.93,237+7.7*Math.sin(i*TAU/20),.28,.35,.28);
  }
  // Open south entrance and shaded solar canopies.
  for(const x of [-125,-111,-69,-55]){
    part(wall,steel,x,9,317,3.4,18,14);
    part(lamps,gold,x,9,324.1,.75,18,.35);
  }
  part(wall,0x35485e,-90,18,317,84,3,22);
  part(wall,steel,-90,20,317,84,1.15,26);
  part(alloy,0x28577c,-90,20.7,317,77,.5,20);
  for(let x=-128;x<=-52;x+=4)part(wall,white,x,21,317,.48,.72,23);
  for(const z of [307,317,327]){
    part(wall,white,-90,21,z,78,.65,.48);
    part(lamps,gold,-90,21.4,z,78,.22,.32);
  }
  part(lamps,0xfec879,-90,19,330,84,.5,.26);
  for(let i=0;i<8;i++)for(let j=0;j<9;j++){
    const x=-435+(i-3.5)*22,z=281+(j-4)*12;
    part(alloy,steel,x,1.5,z,1.8,3,1.8);
    part(alloy,0x11335e,x,4,z,20,1,10,cube,-.27);
    for(let k=-2;k<=2;k++)part(alloy,0x7089ad,x+k*4,4.52,z,.11,.17,10,cube,-.27);
  }
  // Cast-in-place bridge decks follow the same centreline as the map inset.
  function edge(t,side=0){
    const p=bridgePoint(t);
    const length=Math.hypot(210,202*t);
    return [p[0]-side*202*t/length,p[1],p[2]+side*210/length];
  }
  for(let i=-32;i<32;i++){
    const t=i/32;
    const p=edge(t),q=edge(t+1/32);
    const dx=q[0]-p[0],dz=q[2]-p[2],yaw=-Math.atan2(dz,dx);
    const rotation=new T.Quaternion().setFromEuler(new T.Euler(0,yaw,Math.atan2(q[1]-p[1],Math.hypot(dx,dz)),'YXZ'));
    part(wall,0x3e535e,(p[0]+q[0])/2,(p[1]+q[1])/2-.68,(p[2]+q[2])/2,Math.hypot(dx,dz)+.65,1.4,17,cube,rotation);
    if(i%4===0)drum(p[0],p[1]/2-1,p[2],1.8,1.8,p[1]+1.8,steel);
    for(const s of [-1,1]){
      const a=edge(t,s*8),b=edge(t+1/32,s*8);
      a[1]+=1;b[1]+=1;
      beam(a,b,.42,gold,lamps);
      part(alloy,white,a[0],a[1]-.5,a[2],.33,1.1,.33);
    }
    const middle=edge(t+.016);
    part(lamps,0xfff9d6,middle[0],middle[1]+.11,middle[2],2,.05,.16,cube,rotation);
  }
  for(const t of [-.4,.4]){
    const [x,,z]=bridgePoint(t);
    for(const s of [-1,1]){
      const p=edge(t,9*s);
      p[1]=-1;
      const q=[x,60,z];
      beam(p,q,2.3,white,wall);
      const top=[x,57,z+1.4*s];
      for(const dir of [-1,1])for(let i=1;i<=7;i++){
        const a=edge(t+dir*i*.052,7.6*s);
        a[1]+=.75;
        beam(a,top,.28,steel);
      }
    }
    part(lamps,0xff613b,x,60.9,z,.85,1,.85);
  }

  // Marine beacon and its breakwater.
  part(wall,0x6b8084,-305,-.3,-296,12,2.8,98);
  drum(-305,-.25,-354,11,11,3.5,steel);
  for(let i=0;i<5;i++)drum(-305,5.5+6*i,-354,7-i*.7,7-i*.7,6.5,i%2?0xe4482f:white);
  drum(-305,33,-354,6,6,2.1,navy);
  for(let i=0;i<18;i++){
    const a=i*TAU/18;
    const x=-305+5.8*Math.cos(a),z=-354+5.8*Math.sin(a);
    const xx=-305+5.8*Math.cos(a+TAU/18),zz=-354+5.8*Math.sin(a+TAU/18);
    part(alloy,white,x,34.9,z,.11,2.2,.11);
    beam([x,36,z],[xx,36,zz],.13,white);
    if(i%3===0)part(alloy,navy,-305+4*Math.cos(a),35.5,-354+4*Math.sin(a),.32,3.5,.32);
  }
  for(let i=0;i<4;i++){
    const z=-347.1-.7*i;
    part(alloy,navy,-305,6.3+6*i,z,1.7,2.5,.7);
    part(lamps,gold,-305,6.3+6*i,z+.4,1.1,1.9,.18);
  }
  for(const s of [-1,1]){
    part(alloy,steel,-305+s*5.5,1.83,-297,.15,.18,98);
    for(let i=0;i<33;i++)part(alloy,steel,-305+s*5.5,1.46,-345+i*3,.13,1.18,.13);
  }
  drum(-305,35.5,-354,4,4,3.1,0xffef9d,lamps);
  drum(-305,39,-354,5.3,5.3,4,0xd44336,wall,new T.CylinderGeometry(0,1,1,32));
  for(let i=0;i<9;i++)for (const s of [-1,1])part(lamps,gold,-305+s*5,1.28,-257-i*10,.38,.64,.38);
  const halo=texture(128,c=>{
    const gradient=c.createRadialGradient(64,64,0,64,64,64);
    gradient.addColorStop(0,'#fff7ad');gradient.addColorStop(.22,'#ffcf6680');gradient.addColorStop(1,'#ffb24400');
    c.fillStyle=gradient;c.fillRect(0,0,128,128);
  });
  const beacon=new T.Sprite(new T.SpriteMaterial({map:halo,depthWrite:false,transparent:true,blending:T.AdditiveBlending}));
  beacon.position.set(-305,36,-354);beacon.scale.set(44,44,1);scene.add(beacon);
  // Cargo yards with striped loading aprons and gantries.
  part(wall,0x6e838e,427,-.65,-306,102,3,120);
  for(let i=0;i<5;i++)for(let j=0;j<8;j++){
    const x=400+13*i,z=-348+j*12;
    for(let rib=-5;rib<=5;rib++)part(alloy,0x7a7a74,x+rib,4.25,z,.14,.17,5.45);
    part(wall,[0xa6523c,0x66899c,0x87a48a,0xa18758][(i+j*3)%4],x,2.5,z,11,3.4,5.5);
    if((i+j)%3===0)part(wall,0xd16a36,x,5.8,z,11,3.3,5.5);
  }
  for(const s of [-1,1]){
    const x=427+s*33;
    for(const side of [-1,1]){
      const edge=x+side*6;
      for(const h of [18,21])part(alloy,0xff9039,edge,h,-306,1.25,1.1,111);
      for(let i=0;i<18;i++){
        const z=-360+i*6;
        beam([edge,18+3*(i%2),z],[edge,21-3*(i%2),z+6],.73,0xff8d36);
        if(i%3===0)part(alloy,0xff9039,x,20,z,12,.8,.74);
      }
    }
    part(alloy,navy,x,19,-302+s*6,14,2,7);
    part(alloy,white,x,20,-302+s*6,9,3,6);
    part(alloy,0xfcca7d,x,14,-302+s*6,10,2,4);
    for(const a of [-1,1])part(alloy,navy,x+a*4,17,-302+s*6,.32,4,.32);
    for(const a of [-1,1]) for(const b of [-1,1]){
      const z=-306+44*a;
      beam([x+b*8,0,z],[x+b*6,19,z],1.35,0xff872c);
      part(lamps,gold,x+b*6,20.5,z,.63,.7,.63);
    }
  }
}
