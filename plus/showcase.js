// One transparent product render, using exactly the aircraft seen in the lab.
// Keep the portal idle between resizes. Motion is a short CSS entrance.
export function initAirframe(canvas) {
  const hero = canvas.closest('.hero');
  const workbench = document.getElementById('workbench');
  if (workbench.open) {
    workbench.addEventListener('close',()=>initAirframe(canvas),{once:true});
    return;
  }
  const observer = new IntersectionObserver(entries=>{
    if (!entries.some(entry=>entry.isIntersecting)) return;
    observer.disconnect();
    mount(canvas,hero).catch(()=>hero.classList.add('no-airframe'));
  });
  observer.observe(hero);
}

async function mount(canvas, hero) {
  const context = canvas.getContext('webgl2',{alpha:true, antialias:true, powerPreference:'low-power'});
  if (!context) {
    hero.classList.add('no-airframe');
    return;
  }
  const [T, {makeDrone}] = await Promise.all([
    import('../world/vendor/three.module.min.js'),
    import('../drone/airframe.js')
  ]);
  const renderer = new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.setClearColor(0,0);
  const camera = new T.PerspectiveCamera(25.5,1,.05,30);
  const scene = new T.Scene();
  const drone = makeDrone();
  drone.userData.props.forEach((rotor,i)=>rotor.rotation.y=.6+i*1.13);
  drone.rotation.z = -.054;
  scene.add(drone);
  scene.add(new T.HemisphereLight(0xfff9f2,0x7a7773,1.42));
  // Reflect light strips in the titanium edges and coated camera lenses.
  const studio = document.createElement('canvas');
  studio.width = 256;
  studio.height = 128;
  const c = studio.getContext('2d');
  const gradient = c.createLinearGradient(0,0,0,128);
  gradient.addColorStop(0,'#7d7a76');
  gradient.addColorStop(.48,'#4a4743');
  gradient.addColorStop(.53,'#292622');
  gradient.addColorStop(1,'#3d3a36');
  c.fillStyle = gradient;
  c.fillRect(0,0,256,128);
  c.fillStyle = '#fcfbf9';
  c.fillRect(68,18,64,23);
  c.fillRect(200,25,10,49);
  c.fillStyle = '#d4d1cd';
  c.fillRect(52,59,120,4);
  scene.environment = new T.CanvasTexture(studio);
  scene.environment.colorSpace = T.SRGBColorSpace;
  scene.environment.mapping = T.EquirectangularReflectionMapping;
  scene.environmentIntensity = .64;
  const light = (color,power,x,y,z)=>{
    const source = new T.DirectionalLight(color,power);
    source.position.set(x,y,z);
    scene.add(source);
  };
  light(0xf7f4f0,2.35,3,5,-6);
  light(0xffead6,2.8,-3,2,4);
  light(0xfff3ed,1.65,3,0,4);
  light(0xff8039,1.15,-3,-4,-1);
  camera.position.set(-2.58,1.75,-4.28);
  camera.lookAt(0,-.02,0);
  function render() {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    const ratio = Math.min(Math.max(devicePixelRatio,1.5),2,1680/canvas.clientWidth);
    renderer.setSize(Math.round(canvas.clientWidth*ratio),Math.round(canvas.clientHeight*ratio),false);
    camera.aspect = canvas.clientWidth/canvas.clientHeight;
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
    hero.classList.add('has-airframe');
  }
  new ResizeObserver(render).observe(canvas);
  canvas.addEventListener('webglcontextlost',()=>hero.classList.remove('has-airframe'));
  canvas.addEventListener('webglcontextrestored',render);
}
