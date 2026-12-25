import {createMap} from './minimap.js';
import {search,Flight} from './mission.js';
import {defaults,landmarks,methods,missionOptions,pickHeight,pointName,presets,routeError,samePoint,cruiseError,flightError} from './site.js';
import {svg} from './icons.js';

const $=id=>document.getElementById(id);
const ids=Object.keys(methods);
const by=attr=>[...document.querySelectorAll('[data-'+attr+']')];
const selectText=(id,t)=>$(id).textContent=t;
const selectActive=(name,value)=>by(name).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[name]===value)));
const storage='micromouse.inspection.route.v3';
const viaLimit=12;
const cleanStation=point=>({name:pointName(point),point:[...point]});
const describe=result=>result?.found?($('raw-route').checked?'原线 '+Math.round(result.searchLength).toLocaleString()+' m → ':'')+Math.round(result.length).toLocaleString()+' m':'无解';
const matches=(r,p)=>samePoint(p.start,r.start)&&samePoint(p.end,r.end)&&p.stations.length===r.stations.length&&
  p.stations.every((s,i)=>samePoint(s.point,r.stations[i].point));
export const routeTitle=route=>matches(route,presets.avoidance)?'西区低空避障':route.stations.length===0?'起终点直达':matches(route,presets.campus)?'滨海全域巡检':
  matches(route,presets.core)?'核心校区巡检':'自定义巡检';

export function saveRoute(route,config){
  if(location.hash==='#avoid')history.replaceState(history.state,'',location.pathname+location.search);
  try{localStorage.setItem(storage,JSON.stringify({route,config}));}catch{/* Session only. */}
}

export function savedRoute(){
  if(location.hash==='#avoid')return {route:presets.avoidance,config:{...defaults,cruiseAltitude:25}};
  try {
    const {route,config}=JSON.parse(localStorage.getItem(storage));
    if(ids.includes(config.algorithm)&&[2,4,6].includes(config.clearance)&&Number.isInteger(config.preferredAltitude)
      &&config.preferredAltitude>=10&&config.preferredAltitude<=120&&route.stations.length<=viaLimit
      &&!routeError(route,config.clearance)){
      const height=config.cruiseAltitude??config.preferredAltitude;
      const cruiseAltitude=cruiseError(height)?defaults.preferredAltitude:height;
      return {route:{start:route.start,end:route.end,stations:route.stations.map(s=>cleanStation(s.point))},
        config:{cruiseAltitude,algorithm:config.algorithm,preferredAltitude:config.preferredAltitude,clearance:config.clearance}};
    }
  } catch { /* Storage may be disabled or belong to a previous schema. */ }
  return {route:presets.campus,config:{...defaults,cruiseAltitude:25}};
}

export function editor(apply) {
  const sheet=$('settings'), coords=['coord-x','coord-y','coord-z'].map($);
  let draft,extra,config,pick='start',side='start',timer,controller,draw;
  const results=new Map();
  const summary=$('plan-summary');
  const map=()=> {
    const r=results.get(config.algorithm);
    const path=r?.found?($('raw-route').checked?r.searchPath:r.path):[];
    draw?.({...draft,position:null,heading:0,done:0,path},extra);
  };
  function mode(value) {
    pick=value;
    if(value!=='stop')side=value;
    selectActive('pick',pick);
    selectActive('coord',side);
    for(const [i,input] of coords.entries())input.value=draft[side][i]??'';
    selectText('pick-message',({start:'点击地图设置起点，再选终点',end:'点击地图设置终点，可与起点重合返航',stop:'点击地图按顺序添加巡检点'})[value]);
  }
  function setPreset(name) {
    draft=structuredClone(presets[name]);mode('start');refresh();
    draw.fit();
  }
  function coordinateSelect(point) {
    return String(landmarks.findIndex(l=>samePoint(l.point,point)));
  }
  function replaceEndpoint(key,p) {
    draft[key]=p;
    draft.stations=draft.stations.filter(s=>!samePoint(s.point,p));
    mode(key);refresh();
  }
  function addStation(point) {
    if(draft.stations.length>=viaLimit)return selectText('pick-message','巡检点已达 12 个，请先移除一个点');
    if([draft.start,draft.end,...draft.stations.map(s=>s.point)].some(p=>samePoint(p,point))){
      selectText('pick-message','此处已有航点，请选择其他位置');return;
    }
    draft.stations.push(cleanStation(point));refresh();
    selectText('pick-message','已添加 '+pointName(point)+' · 悬停 3 s');
  }
  function pickPoint(x,z,place) {
    const y=pickHeight(x,z,config.cruiseAltitude??config.preferredAltitude,config.clearance,extra);
    const point=place?.point||[x,y,z];
    if(pick==='stop')return addStation(point);
    const wasStart=pick==='start';
    replaceEndpoint(pick,[...point]);
    if(wasStart)mode('end');
    selectText('pick-message',(wasStart?'起点已设，继续选终点':'终点已设')+' · '+pointName(point)+' · '+point[1]+' m');
  }
  function refresh() {
    const index=Object.keys(presets).find(k=>matches(draft,presets[k]));
    selectActive('preset',index);
    for(const key of ['start','end'])$(key).value=coordinateSelect(draft[key]);
    const via=$('via-list');
    via.replaceChildren();
    selectText('via-count','· '+draft.stations.length);
    $('clear-via').disabled=!draft.stations.length;
    draft.stations.forEach((s,i)=>{
      const row=document.createElement('div');row.className='via';
      row.innerHTML='<b>'+String(i+1).padStart(2,'0')+'</b><span></span><small></small>';
      row.querySelector('span').textContent=s.name;
      row.querySelector('small').textContent=s.point[1]+' m';
      for(const [title,step] of [['上移',-1],['下移',1],['移除',0]]){
        const b=document.createElement('button');
        b.type='button';b.title=title+s.name;b.setAttribute('aria-label',b.title);
        b.innerHTML=svg(step?'down':'close');
        b.disabled=i+step<0||i+step>=draft.stations.length;
        b.onclick=()=>{
          draft.stations.splice(i,1);
          if(step)draft.stations.splice(i+step,0,s);
          refresh();
        };
        row.append(b);
      }
      via.append(row);
    });
    $('add-via').value='';
    for(const o of [...$('add-via').options].slice(1)){
      const p=landmarks[o.value].point;
      o.disabled=[draft.start,draft.end,...draft.stations.map(s=>s.point)].some(q=>samePoint(p,q));
    }
    $('add-via').disabled=draft.stations.length>=viaLimit;
    invalidate();
  }

  function stopSearch(){
    clearTimeout(timer);controller?.abort();controller=null;
  }
  function showResult() {
    const r=results.get(config.algorithm);
    const error=routeError(draft,config.clearance,extra)||cruiseError(config.cruiseAltitude);
    $('altitude').value=config.cruiseAltitude??config.preferredAltitude;
    $('altitude-value').setAttribute('aria-invalid',String(!!cruiseError(config.cruiseAltitude)));
    const failure=error||(r&&!r.found?flightError(r.reason):'');
    summary.classList.toggle('error',!!failure);
    selectText('preview-length',failure||(r?describe(r):'正在计算…'));
    selectText('expanded',r?.found?'扩展 '+r.expanded.toLocaleString()+' 个节点':'');
    selectText('plan-ms',r?.found?r.ms.toFixed(1)+' ms':'');
    $('plan').disabled=!r?.found||!!failure;
    $('compare').disabled=!!error;
    $('raw-route').disabled=!r?.found;
    map();
    return !error;
  }
  function updateMethod(){
    $('algorithm').value=config.algorithm;
    const input=$('altitude-value');
    if(document.activeElement!==input)input.value=config.cruiseAltitude??'';
    selectText('strategy','巡航高度为参考值，遇障自动侧绕或爬升，越障后回落。');
  }
  function invalidate(){
    stopSearch();results.clear();
    $('comparison').hidden=true;
    if(showResult())timer=setTimeout(()=>compute([config.algorithm]),90);
  }
  async function compute(queue){
    stopSearch();
    const request=controller=new AbortController();
    for(const algorithm of queue){
      if(request.signal.aborted)return;
      if(results.has(algorithm))continue;
      try{
        const options=missionOptions(new Flight(undefined,draft),{...config,algorithm},extra);
        const result=await search(options,request.signal);
        if(request.signal.aborted)return;
        results.set(algorithm,result);
      }catch(e){
        if(request.signal.aborted)return;
        results.set(algorithm,{found:false,reason:e.message});
      }
      if(!$('comparison').hidden)rows();
      if(algorithm===config.algorithm)showResult();
    }
  }
  function rows(){
    const list=$('compare-list');list.replaceChildren();
    const finished=[...results.values()].filter(r=>r.found);
    const maxima=['searchLength','length','minClearance','expanded','ms'].map(key=>Math.max(.001,...finished.map(r=>r[key])));
    for(const method of ids){
      const r=results.get(method);
      const row=document.createElement('button');
      row.className='comparison-row';row.dataset.method=method;
      row.setAttribute('aria-pressed',String(config.algorithm===method));
      row.disabled=!r?.found;
      const name=document.createElement('span');name.textContent=methods[method][0];row.append(name);
      const values=r?.found?[r.searchLength,r.length,r.minClearance,r.expanded,r.ms]:[];
      const labels=r?.found?[Math.round(r.searchLength).toLocaleString()+' m',Math.round(r.length).toLocaleString()+' m',
        r.minClearance.toFixed(1)+' m',r.expanded.toLocaleString(),r.ms.toFixed(1)+' ms']:[r?'无解':'计算中','—','—','—','—'];
      labels.forEach((label,i)=>{
        const col=document.createElement('span');col.textContent=label;
        if(i===1||i===2)col.className='detail';
        if(r?.found)col.style.setProperty('--bar',(values[i]/maxima[i]*100).toFixed(3)+'%');
        row.append(col);
      });
      row.onclick=()=>{
        config.algorithm=method;updateMethod();showResult();$('comparison').hidden=true;
      };
      list.append(row);
    }
  }
  for(const key of ['start','end']){
    $(key).add(new Option('地图自选','-1'));$(key).options[0].disabled=true;
    landmarks.forEach((p,i)=>$(key).add(new Option(p.name,String(i))));
    $(key).onchange=()=>replaceEndpoint(key,[...landmarks[$(key).value].point]);
    $(key).onfocus=()=>mode(key);
  }
  $('add-via').add(new Option('＋ 从地标添加巡检点',''));
  landmarks.forEach((p,i)=>$('add-via').add(new Option(p.name+'　·　'+p.point[1]+' m',String(i))));
  $('add-via').onchange=e=>{if(e.target.value!==''){addStation(landmarks[e.target.value].point);e.target.value='';}};
  $('clear-via').onclick=()=>{draft.stations=[];refresh();};
  $('swap').onclick=()=>{
    [draft.start,draft.end]=[draft.end,draft.start];draft.stations.reverse();
    mode(side);refresh();
  };
  for(const b of by('preset'))b.onclick=()=>setPreset(b.dataset.preset);
  for(const b of by('pick'))b.onclick=()=>mode(b.dataset.pick);
  for(const b of by('coord'))b.onclick=()=>mode(b.dataset.coord);
  for(const el of coords)el.oninput=()=>{
    draft[side]=coords.map(c=>c.value===''?null:Number(c.value));
    refresh();
  };
  $('map-in').onclick=()=>draw.zoom(1.35);
  $('map-out').onclick=()=>draw.zoom(1/1.35);
  $('map-fit').onclick=()=>draw.fit();
  $('raw-route').onchange=showResult;
  ids.forEach(id=>$('algorithm').add(new Option(methods[id][0],id)));
  $('algorithm').onchange=()=>{
    config.algorithm=$('algorithm').value;updateMethod();
    if(!$('comparison').hidden)rows();
    if(showResult()&&!results.has(config.algorithm))compute([config.algorithm,...(!$('comparison').hidden?ids:[])]);
  };
  function changeAltitude(value) {
    config.cruiseAltitude=value;
    updateMethod();invalidate();
  }
  $('altitude').oninput=e=>changeAltitude(e.target.valueAsNumber);
  $('altitude-value').oninput=e=>changeAltitude(e.target.valueAsNumber);
  $('clearance').onchange=()=>{
    config.clearance=Number($('clearance').value);invalidate();
  };
  $('compare').onclick=()=>{
    $('comparison').hidden=false;rows();
    compute([config.algorithm,...ids]);
    sheet.querySelector('.editor-body').scrollTop=0;
  };
  $('return-map').onclick=()=>{$('comparison').hidden=true;};
  sheet.addEventListener('close',stopSearch);
  $('plan').onclick=()=>{
    const result=results.get(config.algorithm);
    if(!result?.found||routeError(draft,config.clearance,extra))return;
    stopSearch();
    saveRoute(draft,config);
    apply(draft,config,result);
    sheet.close();
  };
  return (flight,params,obstacles)=>{
    draft=structuredClone(flight.route);config={...params};extra=obstacles;
    draw??=createMap($('route-map'),{large:true,onPick:pickPoint});
    $('raw-route').checked=false;
    $('clearance').value=config.clearance;
    sheet.querySelector('.parameter-scroll').scrollTop=0;
    sheet.querySelector('.editor-body').scrollTop=0;
    mode('start');updateMethod();refresh();draw.fit();
  };
}
