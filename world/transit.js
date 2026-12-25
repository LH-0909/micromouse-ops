// JS API 2.0 TransferResult.plans, with either a plan path or per-segment paths.
const policies=['LEAST_TIME','LEAST_FEE','LEAST_TRANSFER','LEAST_WALK','MOST_COMFORT','NO_SUBWAY'];
const names={WALK:'步行',BUS:'公交',SUBWAY:'地铁',METRO_RAIL:'轨道交通',RAILWAY:'火车',TAXI:'出租车'};
const list=v=>Array.isArray(v)?v:[];
const number=v=>(typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(+v)&&+v>=0?+v:null;
const distanceLabel=m=>m>=1000?(m/1000).toFixed(2)+' km':Math.round(m)+' m';
function point(v){
  if(!v||typeof v!=='object')return null;
  const raw=[v?.getLng?.()??v?.lng??v?.[0],v?.getLat?.()??v?.lat??v?.[1]];
  if(!raw.every(n=>typeof n==='number'||typeof n==='string'&&n.trim()))return null;
  const [lng,lat]=raw.map(Number);
  return Math.abs(lng)<=180&&Math.abs(lat)<=90?[lng,lat]:null;
}
function length(a,b){
  const r=Math.PI/180;
  const h=Math.sin((a[1]-b[1])*r/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin((a[0]-b[0])*r/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));
}
function sum(segments,field){
  const values=segments.map(s=>number(s[field]));
  return values.length&&values.every(v=>v!=null)?values.reduce((a,b)=>a+b,0):null;
}
function parsePlan(plan){
  const segments=list(plan?.segments).filter(Boolean);
  const whole=list(plan?.path).map(point).filter(Boolean), parts=[], steps=[], lines=[];
  const walks=segments.filter(s=>s.transit_mode==='WALK');
  for(const segment of segments){
    const s=segment.transit||{}, mode=segment.transit_mode;
    let path=list(s.path).map(point).filter(Boolean);
    if(path.length<2&&mode==='WALK')path=list(s.steps).flatMap(step=>list(step?.path)).map(point).filter(Boolean);
    // A missing turn-by-turn leg cannot be recreated by connecting its stations.
    if(whole.length<2&&path.length<2&&number(segment.distance)!==0)return null;
    parts.push(path);
    const line=s.lines?.[0]?.name||names[mode]||'换乘';
    if(['BUS','SUBWAY','METRO_RAIL','RAILWAY'].includes(mode))lines.push(line);
    const start=path[0]||point(s.origin)||point(s.on_station?.location);
    const text=segment.instruction || [line,s.off_station?.name&&'至 '+s.off_station.name,
      number(segment.distance)!=null&&distanceLabel(+segment.distance)].filter(Boolean).join(' · ');
    if(start)steps.push({start,text});
  }
  const path=[],cumulative=[];
  for(const p of whole.length>=2?whole:parts.flat()){
    const d=path.length?length(path.at(-1),p):0;
    if(path.length&&d<.01)continue;
    path.push(p);cumulative.push((cumulative.at(-1)||0)+d);
  }
  if(path.length<2)return null;
  if(!steps.length)steps.push({start:path[0],text:'查看公交方案起点'});
  const transit={fare:number(plan.cost),transfers:lines.length?lines.length-1:null,lines,
    walk:number(plan.walking_distance)??sum(walks,'distance'),night:plan.nightLine===true};
  return {path,cumulative,steps,transit,distance:number(plan.distance)??sum(segments,'distance')??cumulative.at(-1),
    seconds:number(plan.time??plan.duration)??sum(segments,'time')};
}

// The caller owns the query timeout and invalidates stale requests on mode changes.
export function requestTransit({AMap,city,origin,destination,policy=0,finish,active=()=>true,onRequest}){
  let done=false;
  function send(status,result){
    if(done||!active())return;
    done=true;
    finish(status,result);
  }
  function receive(status,result){
    if(done||!active())return;
    if(status!=='complete'){
      const code=typeof result==='string'?result:result?.info;
      return send(status==='no_data'?'no_data':'error',/^[A-Z_]{3,48}$/.test(code)?code:'ROUTE_FAIL');
    }
    const routes=[];
    for(const plan of list(result?.plans)){
      try{const route=parsePlan(plan);if(route)routes.push(route);}catch{/* Skip a malformed alternative. */}
    }
    send(routes.length?'complete':'no_data',{routes});
  }
  try{
    AMap.plugin('AMap.Transfer',()=>{
      if(done||!active())return;
      try{
        const strategy=AMap.TransferPolicy?.[policies[policy]]??Number(policy);
        const service=new AMap.Transfer({city,policy:strategy,extensions:'all'});
        const a=new AMap.LngLat(...origin), b=new AMap.LngLat(...destination);
        onRequest?.();
        service.search(a,b,receive);
      }catch{send('error','PLUGIN_LOAD_FAILED');}
    });
  }catch{send('error','PLUGIN_LOAD_FAILED');}
}

export function renderTransit(container,transit){
  container.replaceChildren();
  container.hidden=!transit;
  if(!transit)return;
  const {fare,transfers,walk,lines,night}=transit;
  const items=[fare==null?'票价待确认':'预计 ¥'+Number(fare.toFixed(2)),
    transfers==null?'':transfers?'换乘 '+transfers+' 次':'直达',walk==null?'':'步行 '+distanceLabel(walk),night?'夜班车':''];
  const facts=container.ownerDocument.createElement('div');
  facts.className='td-facts';
  facts.textContent=items.filter(Boolean).join(' · ');
  container.append(facts);
  if(lines?.length){
    const names=container.ownerDocument.createElement('strong');
    names.textContent=lines.map(s=>s.split(/[（(]/)[0]).join(' → ');
    container.append(names);
  }
}
