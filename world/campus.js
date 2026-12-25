import * as T from './vendor/three.module.min.js';
export function campus(g){
  const model=new T.Group();
  const add=(geo,color)=>{const m=new T.Mesh(geo,new T.MeshBasicMaterial({color,side:T.DoubleSide}));model.add(m);return m};
  const floor=add(new T.PlaneGeometry(9000,9000),0x798f58);
  floor.rotation.x=-Math.PI/2;floor.position.y=-.15;
  const grass=document.createElement('canvas');grass.width=grass.height=256;
  const brush=grass.getContext('2d');let random=927;
  for(let i=0;i<65536;i++){
    random=Math.imul(random,16807)>>>0;
    const tone=208+(random%48);
    brush.fillStyle='rgb('+tone+','+tone+','+tone+')';brush.fillRect(i%256,i>>8,1,1);
  }
  const turf=new T.CanvasTexture(grass);turf.wrapS=turf.wrapT=T.RepeatWrapping;turf.repeat.set(525,525);
  floor.material.map=turf;
  const coast=g.coast.find(line=>line.length>125);
  if(coast){
    const sea=new T.Shape([...coast,[3000,-700],[3000,4000],[-3000,4000],[-3000,480]].map(([x,y])=>new T.Vector2(x,-y)));
    const m=add(new T.ShapeGeometry(sea),0x238ba6);m.rotation.x=-Math.PI/2;m.position.y=-.08;
  }
  const boxes=[],leaves=[],shadows=[];
  const sky=new T.Mesh(new T.SphereGeometry(2400,32,16),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:'varying vec3 ray;void main(){ray=position-cameraPosition;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 ray;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.54);}
    float noise(vec2 p){vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);}
    void main(){vec3 d=normalize(ray);vec2 p=d.xz*2.4/max(.04,d.y);
      vec3 col=mix(vec3(.88,.93,.95),vec3(.19,.52,.83),smoothstep(0.,.52,d.y));
      float n=noise(p)*.55+noise(p*2.3)*.25+noise(p*5.)*.14+noise(p*11.)*.06;
      gl_FragColor=vec4(mix(col,vec3(1.),smoothstep(.51,.8,n)*smoothstep(.015,.2,d.y)*.88),1.);}`
  }));sky.raycast=()=>{};model.add(sky);
  let seed=164;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  
  function box(x,y,z,l,w,h,rot,color,arr=boxes){
    const mat=new T.Matrix4().makeRotationY(-rot).scale(new T.Vector3(l,h,w)).setPosition(x,z,y);
    arr.push([mat,color]);
  }
  const nodes=new Map(g.nodes.map(n=>[n.id,n]));
  for(const e of g.edges){
    const a=nodes.get(e.a),b=nodes.get(e.b);
    const rot=Math.atan2(b.y-a.y,b.x-a.x),l=Math.hypot(b.y-a.y,b.x-a.x),w=e.oneway||e.speed===12?6:9;
    const at=(d,r,z,len,width,h,c,arr)=>box(a.x+d*Math.cos(rot)-r*Math.sin(rot),a.y+d*Math.sin(rot)+r*Math.cos(rot),z,len,width,h,rot,c,arr);
    at(l/2,0,-.06,l+w*.82,w+3.6,.14,0xb4af9e);
    at(l/2,0,.016,l+w*.73,w,.05,0x525961);
    if(!e.oneway)for(let d=3;d<l-2;d+=6)at(d,0,.052,2.8,.14,.015,0xe5dfc0);
    for(const sign of [-1,1]){
      at(l/2,w*.47*sign,.05,l,.12,.012,0xe2e4da);
      for(let d=10;d<l-7;d+=13){
        const x=a.x+d*Math.cos(rot)-(w/2+2.5)*sign*Math.sin(rot),y=a.y+d*Math.sin(rot)+(w/2+2.5)*sign*Math.cos(rot);
        if(g.edges.some(other=>{
          if(e===other)return false;
          const u=nodes.get(other.a),v=nodes.get(other.b),dx=v.x-u.x,dy=v.y-u.y;
          const k=T.MathUtils.clamp(((x-u.x)*dx+(y-u.y)*dy)/(dx*dx+dy*dy||1),0,1);
          return Math.hypot(x-u.x-k*dx,y-u.y-k*dy)<(other.speed===12?4:6);
        }))continue;
        const r=(w/2+2.5)*sign;
        if(d%39===10){
          at(d,r,3.6,.14,.14,7.2,0x55636b);
          at(d,r-sign*1.5,7.16,.14,3.1,.16,0x657684);
          at(d,r-sign*2.8,7.02,.49,1.15,.18,0xf8f4dd);
        }
        at(d+2,r,2,.31,.31,4,0x694b35);
        at(d+3,r+1,.07,3.2,2.5,.004,0x000000,shadows);
        for(let i=0;i<6;i++){
          const a=i*1.257,f=i===5?0:1.18,s=1.3+rand()*.65;
          at(d+2+f*Math.sin(a),r+f*Math.cos(a),i===5?6:4+rand(),s,s,s*1.14,[0x54833a,0x427632,0x31623b,0x749945][Math.floor(rand()*4)],leaves);
        }
      }
    }
  }
  const wall=new T.MeshLambertMaterial({color:0xc2c8c2});
  wall.onBeforeCompile=s=>{
    s.vertexShader='varying vec3 site;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nsite=position;');
    s.fragmentShader='varying vec3 site;\n'+s.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      if(abs(normalize(cross(dFdx(site),dFdy(site))).z)<0.7){
        vec2 q=fract(vec2((site.x+site.y)/3.7,site.z/3.35));
        if(mod(floor(site.x/23.)+floor(site.y/23.),4.)<1.)diffuseColor.rgb*=vec3(.94,.69,.51);
        if(q.x>.14 && q.x<.86 && q.y>.22 && q.y<.86){
          diffuseColor.rgb*=mix(vec3(.04,.12,.19),vec3(.38,.62,.77),q.y);
          if(abs(q.x-.5)<.018||abs(q.y-.67)<.018)diffuseColor.rgb=vec3(.6);
        }
        if(q.y>.86&&q.y<.9)diffuseColor.rgb*=.32;
        if(q.y<.055)diffuseColor.rgb*=.48;
      }else diffuseColor.rgb*=vec3(.51,.64,.68);`);
  };
  for(const {b,h} of g.buildings){
    if(b.length<4||b.some(([x,y])=>Math.abs(x)>1550||Math.abs(y)>1550))continue;
    const shape=new T.Shape(b.map(([x,y])=>new T.Vector2(x,-y)));
    const m=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:h,bevelEnabled:false}),wall);
    m.rotation.x=-Math.PI/2;model.add(m);
  }
  for(const arr of [boxes,leaves]){
    const mesh=new T.InstancedMesh(arr===boxes?new T.BoxGeometry():new T.IcosahedronGeometry(1,0),new T.MeshLambertMaterial(),arr.length);
    arr.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,new T.Color(c))});
    model.add(mesh);
  }
  const shade=new T.InstancedMesh(new T.SphereGeometry(1,10,4),new T.MeshBasicMaterial({color:0x12271d,transparent:true,opacity:.24,depthWrite:false}),shadows.length);
  shadows.forEach(([m],i)=>shade.setMatrixAt(i,m));model.add(shade);
  const sun=new T.DirectionalLight(0xfff3d3,1.76);sun.position.set(-4,7,4);
  model.add(sun,new T.HemisphereLight(0xecfaff,0x8eacbe,1.8));
  return {model,heightAt:()=>0,roads:g};
}
