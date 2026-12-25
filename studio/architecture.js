import * as T from '../world/vendor/three.module.min.js';

// Survey plane in metres. Use the same scale for the street markings, measured
// grid, building footprints and route overlay, including when viewed from north.
function surveyPlane({width,depth,buildings},streets){
  const canvas=document.createElement('canvas');
  const scale=2048/Math.max(width,depth);
  canvas.width=Math.round(width*scale);
  canvas.height=Math.round(depth*scale);
  const c=canvas.getContext('2d');
  c.translate(canvas.width/2,canvas.height/2);
  c.scale(canvas.width/width,canvas.height/depth);
  function rect(x,z,w,d,color){
    c.fillStyle=color;
    c.fillRect(x-w/2,z-d/2,w,d);
  }
  const meter=Math.max(.3,1/scale);
  const light=c.createLinearGradient(-width*.5,-depth*.5,width*.5,depth*.5);
  light.addColorStop(0,'#e9e5dd');light.addColorStop(1,'#d9d5cc');
  rect(0,0,width,depth,light);
  const spacing=width+depth>7000?100:width+depth>3000?25:width+depth>500?10:5;
  const nx=Math.floor(width/(2*spacing)),nz=Math.floor(depth/(2*spacing));
  for(let i=-nx;i<=nx;i++)rect(i*spacing,0,meter,depth,i%5?'#766d602e':'#786f6354');
  for(let i=-nz;i<=nz;i++)rect(0,i*spacing,width,meter,i%5?'#766d602e':'#786f6354');
  for(let i=0;i<2;i++){
    const a=i?nx:nz, b=i?nz:nx, length=i?width:depth;
    c.save();
    if(!i)c.rotate(Math.PI/2);
    for(let j=-a;j<=a;j++){
      const u=j*spacing;
      for(let k=-b;k<=b;k++)if(j%5===0&&k%5===0)rect(u,k*spacing,spacing*.38,meter,'#575044bb');
      for(const sign of [-1,1]){
        const span=i?depth:width, h=j%5?meter*4:meter*12;
        rect(u,sign*(span-h)*.5,meter*1.6,h,'#4d453c90');
      }
    }
    for(const side of [-1,1])rect(0,side*((i?depth:width)-meter)*.5,length,meter*2,'#7065587e');
    c.restore();
  }
  for(const {x,z,w,d} of buildings){
    rect(x,z,w+4,d+4,'#ada59a');
    rect(x,z,w+3,d+3,'#f4f2ea');
  }
  if(streets){
    const xs=[-200,-100,0,100,200],zs=[-120,-40,40,120];
    function avenue(x,z,length,north){
      c.save();c.translate(x,z);if(north)c.rotate(Math.PI/2);
      rect(0,0,length,18,'#eeeae3');
      rect(0,0,length,14.4,'#88847d');
      rect(0,0,length,13.5,'#99958f');
      for(const s of [-1,1])rect(0,s*6,length,.26,'#f3eee4df');
      for(let i=-length/2+2;i<length/2-1;i+=7)rect(i,0,3.5,.34,'#fff9e9');
      c.restore();
    }
    for(const z of zs){
      if(Math.abs(z)===120)avenue(0,z,600);
      else {avenue(-250,z,100);avenue(100,z,400);}
    }
    for(const x of xs)avenue(x,0,400,true);
    for(const x of xs)for(const z of zs){
      rect(x,z,14.4,14.4,'#99958f');
      for(const s of [-1,1])for(let j=-4;j<=4;j++){
        if(!(Math.abs(z)===40&&(x===-200&&s>0||x===-100&&s<0)))
          rect(x+9*s,z+j*1.28,2,.63,'#f2eee5e6');
        rect(x+j*1.28,z+9*s,.63,2,'#f2eee5e6');
      }
    }
  }
  // The three nested washes stay firmly attached to their building after
  // dragging or resizing, rather than swimming with the camera's depth buffer.
  for(const {x,z,w,d} of buildings){
    for(const pad of [8,5,2.5,1])rect(x,z,w+pad,d+pad,'#352d2320');
  }
  if(!streets){
    // Meter labels around the working plane stay aligned with edited points.
    const tick=spacing*5;
    c.fillStyle='#716758';
    c.font='bold '+Math.max(1.8,10/scale)+'px monospace';
    c.textAlign='center';c.textBaseline='top';
    for(let x=0;x<width*.46;x+=tick)for(const side of x===0?[1]:[-1,1])
      c.fillText((side*x).toString(),side*x,-depth/2+meter*16);
    c.textAlign='left';c.textBaseline='middle';
    for(let z=0;z<depth*.46;z+=tick)for(const side of z===0?[1]:[-1,1])
      c.fillText((side*z).toString(),-width/2+meter*16,side*z);
  }
  for(const a of [-1,1])for(const b of [-1,1]){
    const s=meter*32;
    rect(a*(width-s)/2,b*(depth-3*meter)/2,s,3*meter,'#cb4b19');
    rect(a*(width-3*meter)/2,b*(depth-s)/2,3*meter,s,'#cb4b19');
  }
  const map=new T.CanvasTexture(canvas);
  map.anisotropy=4;map.colorSpace=T.SRGBColorSpace;
  const board=new T.Mesh(new T.PlaneGeometry(width,depth),new T.MeshLambertMaterial({map}));
  board.rotation.x=-Math.PI/2;board.receiveShadow=true;
  return board;
}

// In an instanced facade every window has a fixed size in metres. Filtering the
// contours by their projected width suppresses moiré as the camera pulls back.
function facade(){
  const mat=new T.MeshStandardMaterial({roughness:.62,metalness:.04});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=`
      varying vec2 faceUV;
      varying vec4 faceInfo;
      `+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec3 span=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
        vec2 size=vec2(abs(normal.z)>.5?span.x:span.z,span.y);
        faceUV=uv;
        faceInfo=vec4(size,normal.y,fract(dot(instanceMatrix[3].xz, vec2(.1473,.1237))+span.x*.172));
      `);
    shader.fragmentShader=`
      varying vec2 faceUV;
      varying vec4 faceInfo;
      float panel(float p,float border,float aa){
        float d=abs(fract(p)-.5);
        return smoothstep(border-aa,border+aa,d);
      }
      `+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float seed=faceInfo.w;
        vec2 metres=faceUV*faceInfo.xy;
        vec2 moduleCount=max(vec2(1.),floor(faceInfo.xy/vec2(2.65,3.9)+.5));
        vec2 p=faceUV*moduleCount;
        vec2 aa=max(fwidth(p)*.55,vec2(.001));
        if(abs(faceInfo.z)>.5){
          diffuseColor.rgb=vec3(.615,.592,.557);
        }else{
          vec3 stone=vec3(.81,.782,.738);
          vec3 ink=vec3(.052,.044,.036);
          float curtain=step(.55,seed);
          float band=step(.27,seed)*step(seed,.55);
          if(seed<.13)stone=vec3(.275,.243,.214);
          if(seed>.68&&seed<.78)stone=vec3(.585,.34,.193);
          float framesX=panel(p.x,mix(.34,.474,max(band,curtain)),aa.x);
          float framesY=panel(p.y,mix(.318,.44,curtain),aa.y);
          float frame=max(framesX,framesY);
          float windowID=fract(sin(dot(floor(p),vec2(45.13,81.0))+seed*9.)*912.282);
          float lamella=1.-smoothstep(.0,.05+aa.y,abs(fract(p.y)-.78));
          float sky=pow(faceUV.y,.6);
          float shimmer=.65+.35*sin(faceUV.x*6.+seed*13.);
          vec3 glass=ink+vec3(.126,.136,.142)*shimmer*sky;
          glass+=vec3(.105,.091,.079)*pow(windowID,3.);
          glass+=step(.94,windowID)*vec3(.38,.19,.071);
          glass+=.062*lamella;
          vec3 frameColour=mix(stone,vec3(.28,.26,.233),curtain);
          frameColour=mix(frameColour,ink,step(.88,seed));
          vec3 wall=mix(glass,frameColour,frame);
          float zoom=smoothstep(.27,.74,max(aa.x,aa.y));
          wall=mix(wall,mix(vec3(.44,.42,.39),vec3(.144,.135,.126),curtain),zoom);
          float strip=max(panel(p.x/5.,.472,aa.x/5.),panel(p.y/4.,.464,aa.y/4.));
          wall=mix(wall,stone,strip*curtain*.93);
          if(seed<.13)wall=mix(wall,ink,framesX*.77);
          if(seed>.4&&seed<.5)wall=mix(wall,vec3(.64,.39,.23),panel(p.x/5.,.464,aa.x/5.)*.85);
          float corner=min(metres.x,faceInfo.x-metres.x);
          if(corner<.55||metres.y>faceInfo.y-.58)wall=stone;
          if(metres.y<min(3.2,faceInfo.y*.16))wall*=.52;
          if(metres.y<.52)wall=ink;
          wall*=.77+.23*smoothstep(.0,14.,metres.y);
          diffuseColor.rgb=wall;
        }
      `);
  };
  return mat;
}

function blocks(group,list,material,cast){
  if(!list.length){material.dispose();return;}
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),material,list.length);
  const matrix=new T.Matrix4(),colour=new T.Color();
  list.forEach(([x,y,z,w,h,d,tint],i)=>{
    matrix.makeScale(w,h,d).setPosition(x,y,z);
    mesh.setMatrixAt(i,matrix);
    if(tint!=null)mesh.setColorAt(i,colour.setHex(tint));
  });
  mesh.castShadow=cast;mesh.receiveShadow=true;
  group.add(mesh);
}

// Low, clipped shrubs line the two-metre verges. These visual details stay
// below the 2 m minimum altitude. Never paint them through a new building.
function verges(group,sites,buildings){
  const greenery=[];
  const shrubs=new T.IcosahedronGeometry(1,0);
  function strip(x,z,vertical){
    const w=vertical?2.4:18,d=vertical?18:2.4;
    if(buildings.some(b=>Math.abs(x-b.x)*2<b.w+w&&Math.abs(z-b.z)*2<b.d+d))return;
    sites.push([x,.12,z,w,.24,d,0x958873],[x,.27,z,w-.48,.15,d-.48,0x685e51]);
    for(let k=-5;k<=5;k++) {
      const seed=Math.abs(Math.sin(x*.33+z*.57+k*33.57));
      const u=x+(vertical?0:k*1.51),v=z+(vertical?k*1.51:0);
      greenery.push([u,.53,v,.86+.25*seed,.34+.56*seed]);
    }
  }
  for(const x of [-200,-100,0,100,200])for(const side of [-1,1]){
    for(const z of [-160,-80,0,80,160])for(const offset of [-16,16])strip(x+side*9.7,z+offset,true);
  }
  for(const z of [-120,-40,40,120])for(const side of [-1,1]){
    for(const x of [-250,-150,-50,50,150,250])for(const offset of [-24,24])strip(x+offset,z+side*9.7,false);
  }
  const mesh=new T.InstancedMesh(shrubs,new T.MeshLambertMaterial({flatShading:true}),greenery.length);
  const matrix=new T.Matrix4(),color=new T.Color(),scale=new T.Vector3();
  greenery.forEach(([x,y,z,r,h],i)=>{
    matrix.makeRotationY(i*2.43).scale(scale.set(r,h,r)).setPosition(x,y,z);
    mesh.setMatrixAt(i,matrix);
    mesh.setColorAt(i,color.setHex([0x554d40,0x60584b,0x6b6356,0x47443e][i%4]));
  });
  mesh.castShadow=mesh.receiveShadow=true;
  group.add(mesh);
}

export function cityBlocks(model){
  const site=new T.Group();
  const {width,depth,source,buildings}=model;
  const city=source==='city'&&width===600&&depth===400;
  site.add(surveyPlane(model,city));
  const solids=[],walls=[];
  const ivory=0xece7dc,metal=0x928e87,graphite=0x433f3a,copper=0xd85b22;
  const slab=Math.min(width,depth)*.011;
  solids.push([0,-slab*.5-.03,0,width,slab,depth,0xd7d1c5],
    [0,-slab*1.26,0,width*.996,slab*.5,depth*.996,graphite]);
  if(city)verges(site,solids,buildings);
  for(const {x,z,w,d,h} of buildings){
    // Keep the rooftop machinery and perimeter walls inside the collision box.
    const s=Math.min(w,d,h), cap=Math.min(1.8,s*.10), y=h-cap;
    const roof=Math.min(.6,s*.038),rim=Math.min(.65,s*.035);
    const style=Math.abs(Math.floor(x*.57+w*.44+z*.35))%5;
    const stripe=s>8&&(h>60||d>100||style===4)?Math.min(.8,s*.05):0;
    const top=s<3?h:y-roof*.5;
    walls.push([x,(top-stripe)*.5,z,w,top-stripe,d]);
    if(stripe)solids.push([x,top-stripe*.5,z,w,stripe,d,copper]);
    if(s<3)continue;
    const roofing=[0xd4cdc2,0xb6afa3,ivory,0xd6cdc0,0xe4dfd5][style];
    solids.push([x,y,z,w,roof,d,roofing]);
    for(const sign of [-1,1]){
      solids.push([x,y+roof,z+sign*(d-rim)*.5,w,roof*1.2,rim,ivory],
        [x+sign*(w-rim)*.5,y+roof,z,rim,roof*1.2,d,ivory]);
    }
    if(s<8)continue;
    if(style===1&&w>18&&d>18&&d<90){
      const count=Math.min(10,Math.floor(d/4));
      for(let j=1;j<count;j++){
        for(const side of [-1,1]){
          solids.push([x+side*w*.194,y+cap*.69,z-d*.38+j*d*.76/count,w*.36,cap*.62,d*.57/count,0x5c5954]);
        }
      }
      continue;
    }
    const mechanical=Math.min(w*.33,14),room=Math.min(d*.34,12);
    const u=x+w*.17,v=z-d*.21;
    solids.push([u,y+cap*.49,v,mechanical,cap*.98,room,metal],
      [u,y+cap*.96,v,mechanical,cap*.08,room,ivory]);
    const vents=Math.min(5,Math.floor(w/9));
    for(let i=0;i<vents;i++){
      const px=x-w*.35+i*3.25;
      solids.push([px,y+cap*.45,z+d*.31,2.45,cap*.9,2.8,metal],
        [px,y+cap*.94,z+d*.31,1.94,cap*.1,2.23,graphite]);
    }
    if(w>20&&d>20){
      const size=Math.min(d*.15,9);
      for(let i=0;i<3;i++)solids.push([x-w*.24,y+roof*.53,z-.18*d+i*size*.75,w*.23,roof*.72,size*.58,0x706d68]);
    }
    if(d>100&&w>32) {
      for(let j=-3;j<=3;j++)solids.push([x,y+cap*.5,z+j*d/11,w*.32,cap*.81,4.3,graphite]);
    }
  }
  blocks(site,walls,facade(),true);
  blocks(site,solids,new T.MeshStandardMaterial({roughness:.83}),true);
  return site;
}
