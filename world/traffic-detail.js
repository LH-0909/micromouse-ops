// AMap.Driving (extensions: 'all') supplies DriveStep.tmcs. Some responses
// include segment coordinates, others give only status and length in metres.
const labels = ['未知','畅通','缓行','拥堵','严重拥堵'];
const colors = ['#938981','#28231f','#f7b57c','#df581b','#862d08'];
const metres = n => n>=1000 ? (n/1000).toFixed(2)+' 公里' : Math.round(n)+' 米';
const sum = list => list.reduce((total,n)=>total+n,0);
const numeric = n => {
  if (typeof n==='string' && /^-?\d+(\.\d+)?$/.test(n.trim())) n=Number(n);
  return Number.isFinite(n) ? n : null;
};
function metric(n) {
  const value=numeric(n);
  return value!==null && value>=0 ? value : null;
}
function statusOf(item) {
  const value=item?.status ?? item?.tmc_status;
  if (labels.includes(value)) return value;
  const code=numeric(value);
  if (Number.isInteger(code)) return labels[code];
  const names=['unknown','smooth','slow','congested','severely congested'];
  return typeof value==='string' ? labels[names.indexOf(value.toLowerCase())] : undefined;
}
function length(a,b) {
  const rad=Math.PI/180;
  const h=Math.sin((b[1]-a[1])*rad/2)**2 +
    Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin((b[0]-a[0])*rad/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));
}
function readPath(item) {
  let raw=Array.isArray(item) ? item : item?.path ?? item?.polyline ?? item?.tmc_polyline;
  if (typeof raw==='string') raw=raw.trim().replace(/;$/,'').split(';').map(p=>p.split(','));
  if (!Array.isArray(raw)) return [];
  const path=[];
  for (const p of raw) {
    const x=numeric(Array.isArray(p) ? p[0] : typeof p?.getLng==='function' ? p.getLng() : p?.lng);
    const y=numeric(Array.isArray(p) ? p[1] : typeof p?.getLat==='function' ? p.getLat() : p?.lat);
    // Never draw a straight line across a missing or invalid piece.
    if (x===null || y===null || Math.abs(x)>180 || Math.abs(y)>90) return [];
    const q=[x,y];
    if (!path.length || length(path.at(-1),q)>.01) path.push(q);
  }
  return path.length>=2 ? path : [];
}
const listOf = raw => Array.isArray(raw) ? raw : raw ? [raw] : [];

// Keep the step's turns. Split only when its reported distance is covered by
// the TMC list, allowing round-off to the nearest metre per segment.
function projectParts(step,parts) {
  const distance=metric(step.distance);
  if (!distance || !parts.every(p=>p.distance>0 && !p.measured) || !parts.some(p=>!p.path.length)) return;
  const total=sum(parts.map(p=>p.distance));
  if (Math.abs(distance-total)>Math.max(1,parts.length*.5)) return;
  const path=readPath(step);
  if (!path.length) return;
  const cumulative=[0];
  for(let i=1;i<path.length;i++) cumulative.push(cumulative.at(-1)+length(path[i-1],path[i]));
  let from=path[0], passed=0, i=1;
  for (const part of parts) {
    passed+=part.distance;
    const end=passed/total*cumulative.at(-1);
    const piece=[from];
    while(i<path.length-1 && cumulative[i]<end) piece.push(path[i++]);
    const t=(end-cumulative[i-1])/(cumulative[i]-cumulative[i-1]);
    const to=path[i-1].map((v,j)=>v+(path[i][j]-v)*t);
    piece.push(to);
    if (!part.path.length) {
      part.path=piece;
      part.projected=true;
    }
    if (i<path.length-1 && end===cumulative[i]) i++;
    from=to;
  }
}

function stepParts(step) {
  const raw=step?.tmcs ?? step?.traffic?.tmcs;
  const tmcs=listOf(raw?.tmc ?? raw);
  const paths=listOf(step?.tmcsPaths);
  // tmcsPaths may duplicate tmcs. Pair the representations instead of
  // counting both sets of road lengths.
  const items=tmcs.some(statusOf) ? tmcs : paths;
  const parts=items.map((item,i)=>{
    const status=statusOf(item);
    const other=items!==paths && paths.length===items.length ? paths[i] : null;
    const matching=other && (!statusOf(other) || statusOf(other)===status);
    let path=readPath(item);
    if (!path.length && matching) path=readPath(other);
    let distance=metric(item?.distance ?? item?.tmc_distance);
    if (distance===null && matching) distance=metric(other.distance ?? other.tmc_distance);
    const measured=distance===null && path.length>1;
    if (measured) distance=path.slice(1).reduce((s,p,i)=>s+length(path[i],p),0);
    const road=typeof step.road==='string' ? step.road.trim() : '';
    return {status,distance,path,road,measured,projected:false};
  });
  if (parts.length) projectParts(step,parts);
  return parts.filter(p=>p.status && p.distance>0);
}

export function parseDrivingDetail(route) {
  const steps=Array.isArray(route?.steps) ? route.steps : [];
  let segments=steps.flatMap(stepParts);
  if (!segments.length) segments=stepParts(route);
  const lights=metric(route?.traffic_lights ?? route?.trafficLights ?? route?.cost?.traffic_lights);
  const tolls=metric(route?.tolls ?? route?.cost?.tolls);
  const charged=metric(route?.tolls_distance ?? route?.toll_distance ?? route?.cost?.toll_distance);
  const congestion=sum(segments.filter(s=>s.status==='拥堵'||s.status==='严重拥堵').map(s=>s.distance));
  return {segments,congestion,tolls,charged,lights:Number.isSafeInteger(lights) ? lights : null};
}

export function drawDrivingDetail({AMap,map,container,detail}) {
  const overlays=[];
  container.replaceChildren();
  if (!detail) return overlays;
  const {lights,tolls,charged,segments,congestion}=detail;
  const add=(el,tag,cls,text='')=>{
    const node=container.ownerDocument.createElement(tag);
    node.className=cls;
    node.textContent=text;
    el.append(node);
    return node;
  };
  const facts=[];
  if (lights!=null) facts.push('红绿灯 '+lights+' 个');
  if (tolls!=null) facts.push('过路费 ¥'+Number(tolls.toFixed(2)));
  if (charged>0) facts.push('收费路段 '+metres(charged));
  if (facts.length) {
    const row=add(container,'div','td-facts');
    for (const fact of facts) add(row,'span','',fact);
  }
  if (!segments.length) return overlays;
  const block=add(container,'details','td-flow');
  const summary=add(block,'summary','','分段路况 · '+segments.length+' 段');
  const approximate=segments.some(s=>s.measured && ['拥堵','严重拥堵'].includes(s.status));
  if (congestion>0) add(summary,'strong','','拥堵合计 '+(approximate?'约 ':'')+metres(congestion));
  const list=add(block,'ol','td-segments');
  const bar=add(container,'div','td-strip');
  bar.setAttribute('aria-hidden','true');
  const legend=add(container,'div','td-legend');
  const seen=new Set();
  for (const [i,part] of segments.entries()) {
    const {status,distance,road,path}=part;
    const color=colors[labels.indexOf(status)];
    const item=add(bar,'i','');
    item.style.backgroundColor=color;
    item.style.flexGrow=String(distance);
    item.title=status+' · '+metres(distance);
    if (!seen.has(status)) {
      seen.add(status);
      add(legend,'span','',status).style.setProperty('--flow',color);
    }
    const li=add(list,'li','');
    const link=add(li,path.length?'button':'div','td-segment');
    add(link,'span','td-road',road||'第 '+(i+1)+' 段');
    add(link,'span','td-level',status).style.setProperty('--flow',color);
    add(link,'span','',(part.measured?'约 ':'')+metres(distance));
    if (!path.length) continue;
    link.type='button';
    link.title='在地图查看第 '+(i+1)+' 段';
    const line=new AMap.Polyline({path,strokeColor:color,strokeWeight:5,strokeOpacity:.98,
      lineCap:'round',lineJoin:'round',bubble:true,zIndex:81});
    link.onclick=()=>{
      map.setFitView([line],false,[60,48,60,48],18);
      if (map.getContainer?.()?.clientWidth<720) map.getContainer().scrollIntoView({block:'center'});
    };
    overlays.push(line);
  }
  const notes=[];
  if (segments.some(s=>s.measured)) notes.push('部分里程按折线估算');
  if (segments.some(s=>s.projected)) notes.push('部分位置按里程估算');
  if (segments.some(s=>!s.path.length)) notes.push('缺少定位的分段仅列出里程');
  if (notes.length) add(container,'small','td-note',notes.join(' · '));
  if (overlays.length) map.add(overlays);
  return overlays;
}
