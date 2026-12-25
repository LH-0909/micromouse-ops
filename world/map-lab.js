// Approximate GCJ-02 segment matching in the small Dalian study area.
const factors={畅通:1,缓行:.65,拥堵:.35,严重拥堵:.18};
function xy(p){
  const [x,y]=Array.isArray(p)?p:[p?.getLng?.()??p?.lng,p?.getLat?.()??p?.lat];
  return [(Number(x)-121.55)*86770,(Number(y)-38.87)*111050];
}
export function matchTraffic(graph,routes){
  const lines=[];
  for(const route of routes){
    for(const step of [route,...(route.steps||[])]){
      const raw=step.tmcs?.tmc??step.tmcs??[];
      const items=[...(Array.isArray(raw)?raw:[raw]),...(Array.isArray(step.tmcsPaths)?step.tmcsPaths:[])];
      for(const item of items){
        if(!item)continue;
        const factor=factors[item.status??item.tmc_status];
        if(typeof factor!=='number')continue;
        let path=item.path??item.polyline??item.tmc_polyline;
        if(typeof path==='string')path=path.split(';').map(s=>s.split(','));
        if(!Array.isArray(path))continue;
        for(let i=1;i<path.length;i++){
          const [x,y]=xy(path[i-1]),[u,v]=xy(path[i]),d=Math.hypot(u-x,v-y);
          if(Number.isFinite(d)&&d>.5)lines.push({x,y,dx:(u-x)/d,dy:(v-y)/d,d,factor});
        }
      }
    }
  }
  const nodes=new Map(graph.nodes.map(n=>[n.id,xy(n.gc)])),weights={};
  if(!lines.length)return weights;
  for(const edge of graph.edges){
    const [x,y]=nodes.get(edge.a),[u,v]=nodes.get(edge.b);
    const dx=u-x,dy=v-y,d=Math.hypot(dx,dy);
    if(d<1)continue;
    for(const dir of edge.oneway?[1]:[1,-1]){
      const candidates=lines.filter(l=>(l.dx*dx+l.dy*dy)*dir>.9*d);
      let hits=0,inverse=0;
      const samples=Math.max(3,Math.ceil(d/10));
      for(let i=0;i<samples;i++){
        const t=(i+.5)/samples;
        let nearest=10,factor=1;
        for(const l of candidates){
          const a=x+dx*t-l.x,b=y+dy*t-l.y;
          const s=a*l.dx+b*l.dy;
          if(s<-.5||s>l.d+.5)continue;
          const gap=Math.abs(a*l.dy-b*l.dx);
          if(gap<nearest){nearest=gap;factor=l.factor}
        }
        if(nearest<10)hits++;
        inverse+=1/factor;
      }
      if(hits>=samples*.6)weights[edge.id+'@'+(dir===1?edge.a:edge.b)]=samples/inverse;
    }
  }
  return weights;
}

const $=id=>document.getElementById(id);
const colors=['#d4521c','#ffa571','#dab499','#c1beba'];
export function searchLayer(map,AMap){
  const canvas=$('search-layer'),c=canvas.getContext('2d'),bar=$('map-replay'),range=$('map-range');
  let runs=[],graph,cache=new Map(),timer,redraw,closed,weights,goal;
  function project(id){
    if(!cache.has(id)){
      const p=map.lngLatToContainer(new AMap.LngLat(...graph.get(id).gc));
      cache.set(id,[p.x??p.getX(),p.y??p.getY()]);
    }
    return cache.get(id);
  }
  function paint(){
    if(!graph)return;
    const pixel=Math.min(2,devicePixelRatio);
    const width=canvas.clientWidth,height=canvas.clientHeight;
    if(canvas.width!==Math.round(width*pixel)||canvas.height!==Math.round(height*pixel)){
      canvas.width=width*pixel;canvas.height=height*pixel;cache.clear();
    }
    c.setTransform(pixel,0,0,pixel,0,0);c.clearRect(0,0,width,height);
    if(!map.lngLatToContainer)return;
    function stroke(ids,color,size,dash=[]){
      if(!ids.length)return;
      c.beginPath();ids.forEach((id,i)=>i?c.lineTo(...project(id)):c.moveTo(...project(id)));
      c.strokeStyle=color;c.lineWidth=size;c.setLineDash(dash);c.stroke();
    }
    if(runs.length){c.fillStyle='#1a17135c';c.fillRect(0,0,width,height-25)}
    runs.forEach((run,k)=>{
      const n=Math.min(+range.value,run.trace.length),color=colors[k];
      const badge=$('map-counts').children[k];
      badge.textContent=run.label+'  '+n+' / '+run.trace.length;
      c.globalAlpha=.78;
      for(let i=0;i<n;i++){
        const e=run.trace[i];stroke(e.branch,color,1.7);
        const [x,y]=project(e.id);c.fillStyle=color;c.fillRect(x-2,y-2,4,4);
      }
      c.globalAlpha=1;
      if(n===run.trace.length&&run.found){
        const dash=k?[8,6+9*k]:[];
        stroke(run.path,'#15120e',7,dash);
        stroke(run.path,color,4,dash);
      }
      if(n){
        c.beginPath();c.arc(...project(run.trace[n-1].id),6,0,2*Math.PI);
        c.fillStyle=color;c.fill();c.strokeStyle='white';c.lineWidth=2;c.setLineDash([]);c.stroke();
      }
    });
    for(const e of weights)stroke([e.a,e.b],e.ratio<.5?'#d4521c':'#ffb17d',4,e.ratio<.5?[2,3]:[8,4]);
    for(const e of closed){
      stroke([e.a,e.b],'#ffa571',6);
      const [x,y]=project(e.a),[u,v]=project(e.b);
      c.fillStyle='#ffa571';c.beginPath();c.arc((x+u)/2,(y+v)/2,9,0,2*Math.PI);c.fill();
      c.fillStyle='#171513';c.textAlign='center';c.font='bold 16px Arial';c.fillText('×',(x+u)/2,(y+v)/2+5);
    }
  }
  function move(){cache.clear();cancelAnimationFrame(redraw);redraw=requestAnimationFrame(paint)}
  for(const name of ['mapmove','moveend','zoomchange','rotatechange','rotationchange','pitchchange','resize'])map.on(name,move);
  new ResizeObserver(move).observe(canvas);
  function pause(){clearInterval(timer);timer=null;$('map-pause').textContent=range.value===range.max?'重播':'继续'}
  function play(){
    if(range.value===range.max)range.value=1;
    $('map-pause').textContent='暂停';
    timer=setInterval(()=>{
      range.value=+range.value+Math.max(1,Math.ceil(range.max/240));
      paint();if(range.value===range.max)pause();
    },45);
  }
  function stop(){
    pause();runs=[];bar.hidden=true;goal?.show?.();paint();
  }
  $('map-pause').onclick=()=>timer?pause():play();
  $('map-step').onclick=()=>{range.value=+range.value+1;pause();paint()};
  range.oninput=()=>{pause();paint()};
  $('map-stop').onclick=stop;
  return {
    clear(){stop();graph=null;cache.clear();c.clearRect(0,0,canvas.width,canvas.height)},
    bind(nodes,edges,closures,traffic,line){
      stop();graph=nodes;goal=line;cache.clear();
      closed=edges.filter(e=>closures.has(e.id));
      weights=edges.map(e=>({...e,ratio:Math.min(traffic[e.id+'@'+e.a]??1,traffic[e.id+'@'+e.b]??1)})).filter(e=>e.ratio<.999);
      paint();
    },
    start(list){
      stop();runs=list;goal?.hide?.();bar.hidden=false;
      if(AMap.Bounds&&map.setBounds){
        const points=runs.flatMap(r=>r.trace.map(e=>graph.get(e.id).gc));
        const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
        const x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys);
        const px=Math.max(.0003,(x2-x1)*.15),py=Math.max(.0003,(y2-y1)*.25);
        map.setBounds(new AMap.Bounds([x1-px,y1-py*2],[x2+px,y2+py]),true);move();
      }
      range.max=Math.max(...runs.map(r=>r.trace.length));range.value=1;
      $('map-counts').replaceChildren(...runs.map((r,k)=>{
        const b=document.createElement('b');b.style.color=colors[k];return b;
      }));
      paint();play();
    },stop
  };
}
