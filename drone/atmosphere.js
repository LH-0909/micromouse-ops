import * as T from '../world/vendor/three.module.min.js';

// Sky and water share the sun direction. The shaders output display colours
// directly so that atmospheric gradients stay stable across exposure presets.
const vertexShader = `
  varying vec3 world;
  void main(){
    vec4 p=modelMatrix*vec4(position,1.);
    world=p.xyz;
    gl_Position=projectionMatrix*viewMatrix*p;
  }`;
const common = `
  uniform float day;
  uniform float clock;
  varying vec3 world;
  float hash(vec2 p) {
    vec3 p3=fract(vec3(p.xyx)*.1031);
    p3+=dot(p3,p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
  }
  float noise(vec2 p){
    vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
      mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
  }
  float fbm(vec2 p){
    return .49*noise(p)+.26*noise(p*2.5)+.15*noise(p*5.4)+.1*noise(p*11.);
  }
  vec3 sunlight(){return normalize(vec3(.33,mix(.077,.48,day),-1.));}
`;
const skyShader=common+`
  void main(){
    vec3 v=normalize(world-cameraPosition);
    float h=max(v.y,0.);
    float a=length(v-sunlight());
    float d=exp(-a*2.4);
    vec3 zenith=mix(vec3(.045,.13,.29),vec3(.185,.51,.78),day);
    vec3 horizon=mix(mix(vec3(.69,.729,.776),vec3(1.,.65,.447),d),vec3(.78,.88,.97),day);
    vec3 color=mix(zenith,horizon,exp(-h*7.6));
    vec2 coord=v.xz/(.035+h);
    coord*=vec2(1.1,2.2);
    coord.x+=clock*.003;
    float n=fbm(coord+fbm(coord*.65)*.6);
    float cover=smoothstep(.43,.78,n)*smoothstep(.0,.13,h);
    color=mix(color,mix(vec3(.56,.615,.697)+vec3(.56,.19,.05)*d,vec3(.98),day),cover*.72);
    color+=vec3(.49,.24,.095)*d*(1.-day*.76);
    color+=vec3(1.,.53,.22)*(.76*exp(-a*18.)+1.4*(1.-smoothstep(.010,.0125,a)));
    // Subtle dithering keeps the blue-hour gradients smooth.
    gl_FragColor=vec4(color+(hash(gl_FragCoord.xy)-.5)/255.,1.);
  }`;
const seaShader=common+`
  void main(){
    vec3 v=normalize(world-cameraPosition);
    vec2 p=world.xz*vec2(.065,.31);
    float n=fbm(p+vec2(0.,clock*.35))-.5;
    float r=abs(v.x-sunlight().x+n*.27);
    float spec=exp(-r*23.)*(.4+1.7*smoothstep(.03,.32,n));
    vec3 base=mix(vec3(.075,.24,.306),vec3(.105,.49,.62),day);
    base=mix(base,vec3(.49,.60,.68),pow(1.-abs(v.y),8.));
    base+=vec3(.21,.32,.35)*n*mix(1.,.35,smoothstep(150.,850.,cameraPosition.y));
    base+=mix(vec3(.7,.35,.145),vec3(.34),day)*spec;
    gl_FragColor=vec4(base,1.);
  }`;

export function atmosphere(scene,renderer,random){
  const uniforms={clock:{value:0},day:{value:0}};
  const sky=new T.Mesh(new T.SphereGeometry(5600,48,30),new T.ShaderMaterial({
    vertexShader,fragmentShader:skyShader,uniforms,side:T.BackSide,depthWrite:false}));
  sky.renderOrder=-10;
  const sea=new T.Mesh(new T.PlaneGeometry(11200,11200),new T.ShaderMaterial({
    vertexShader,fragmentShader:seaShader,uniforms}));
  sea.rotation.x=-Math.PI/2; sea.position.y=-1.6;
  scene.add(sky,sea);
  scene.fog=new T.FogExp2(0x849db2,.00072);
  
  for(let k=0;k<3;k++){
    const positions=[],indices=[];
    const dist=2250+k*705;
    for(let i=0;i<=760;i++){
      const a=i*Math.PI/380;
      const h=(.036+.018*k+.018*Math.cos(a*11+3*k)+.012*Math.cos(a*28)+.005*Math.sin(a*67+3*k)+random()*.006)*dist;
      // Broad front and back slopes stay solid when viewed from high above.
      const x=Math.sin(a),z=-Math.cos(a);
      const footprint=(k===0?1420/Math.max(Math.abs(x),Math.abs(z)):dist-640)+40*Math.sin(7*a+k)+30*Math.cos(9*a);
      positions.push(x*footprint,-5,z*footprint,x*dist,h,z*dist,x*(dist+670),-5,z*(dist+670));
      const j=i*3;
      if(i) indices.push(j-3,j-2,j,j,j-2,j+1,j-2,j-1,j+1,j+1,j-1,j+2);
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setIndex(indices);
    const ridge=new T.Mesh(geo,new T.ShaderMaterial({
      vertexShader,side:T.DoubleSide,uniforms:{...uniforms,layer:{value:k}},
      fragmentShader:common+`
        uniform float layer;
        void main(){
          vec3 v=normalize(world-cameraPosition);
          float west=length(sunlight()-v);
          float glow=exp(-west*3.)*(1.-day);
          vec2 slope=vec2(atan(v.x,v.z)*25.,world.y*.005);
          float dust=fbm(slope*vec2(1.,3.)+fbm(slope*2.)*.9);
          float haze=clamp(1.-world.y*.0034,0.,1.);
          vec3 c=mix(vec3(.16,.24,.34),vec3(.36,.48,.63),day);
          c+=vec3(.115,.088,.088)*layer;
          c+=vec3(.36,.21,.12)*glow+vec3(.18)*haze;
          c+=(dust-.5)*.1;
          float above=smoothstep(180.,1150.,cameraPosition.y);
          float distanceFog=smoothstep(675.,1550.,length(world-cameraPosition));
          c=mix(c,vec3(.24,.32,.37)+.15*day+.05*dust,above*distanceFog*.87);
          gl_FragColor=vec4(c,1.);
        }`
    }));
    scene.add(ridge);
  }
  const hemi=new T.HemisphereLight(),sun=new T.DirectionalLight(),fill=new T.DirectionalLight();
  fill.position.set(-.6,.7,1);
  sun.castShadow=true; const size=renderer.capabilities.maxTextureSize>=4096&&innerWidth>900?4096:2048;
  sun.shadow.mapSize.set(size,size);
  Object.assign(sun.shadow.camera,{left:-776,right:776,top:600,bottom:-600,near:1,far:2640});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias=-.00012;sun.shadow.normalBias=.14;
  scene.add(hemi,sun,sun.target,fill);
  // A local reflection environment, independent of any external HDR download.
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=256;
  const c=canvas.getContext('2d'),g=c.createLinearGradient(0,0,0,256);
  for(const [y,color] of [[0,'#8499bc'],[.38,'#bcd5f3'],[.48,'#ffe1bc'],[.52,'#415465'],[.72,'#263340'],[1,'#1e2937']])g.addColorStop(y,color);
  c.fillStyle=g;c.fillRect(0,0,512,256);
  c.fillStyle='#fff';c.fillRect(140,64,85,44);c.fillRect(380,60,36,64);
  const env=new T.CanvasTexture(canvas);env.colorSpace=T.SRGBColorSpace;
  env.mapping=T.EquirectangularReflectionMapping;scene.environment=env;
  function lighting(day){
    uniforms.day.value=Number(day);
    scene.environmentIntensity=day?.69:.47;
    scene.fog.color.set(day?0xc2ddec:0x73849d);
    sun.position.set(498,day?1215:413,-1050);
    sun.color.set(day?0xffefd5:0xffb36c);sun.intensity=day?3.4:2.95;
    hemi.color.set(day?0xc2e6ff:0x99baf4);hemi.groundColor.set(day?0xb5bbae:0x696f82);
    hemi.intensity=day?1.68:.8;
    fill.color.set(day?0xcfe6ff:0xaeccff);fill.intensity=day?.5:.31;
    renderer.toneMappingExposure=day?1.03:.89;
    renderer.shadowMap.needsUpdate=true;
  }
  lighting(false);
  return {lighting,update(camera,t){
    // Suppress distant mist gradually while the camera is in atlas view.
    const altitude=Math.max(0,camera.position.y-100);
    scene.fog.density=.00072/(1+altitude*.0039);
    sky.position.copy(camera.position);
    uniforms.clock.value=t;
  }};
}
