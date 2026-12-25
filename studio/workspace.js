import {createView} from './view.js';
import {layout,icon} from './layout.js';
import {blankModel,cityModel,fromGrid,fromAmap,normalizeModel,optionsFor,toLocal,toLngLat} from './model.js';
import {Flight,estimate,search,timestamp,distance} from '../drone/mission.js';
import {methods,flightError} from '../drone/site.js';
import {segmentClear} from '../drone/planner.js';
import {altitudeProfile} from '../drone/profile.js';
import {mapOverlay} from './overlay.js';

const $=id=>document.getElementById(id);
const set=(id,s)=>{if($(id).textContent!==String(s))$(id).textContent=s;};
const round=v=>Math.round(v*10)/10;
const format=v=>Math.round(v).toLocaleString('zh-CN');
const memory='micromouse.spatial.model.v1';
const waypoint=(i,n)=>!i?'起点':i===n-1?'终点':'途经点 '+i;
function validateRoute(model,options){
  for(const [i,p] of model.points.entries()){
    const name=waypoint(i,model.points.length);
    if(i&&distance(p,model.points[i-1])<.01)return name+'与上一点重合，请重新选点。';
    if(!segmentClear(p,p,options.obstacles,options.clearance))return name+'净空不足，请移动点位或调整航点高度。';
  }
  return '';
}
function newFlight(m){
  const points=m.points;
  const stations=points.slice(1,-1).map((point,i)=>({point,name:'途经点 '+(i+1)}));
  return new Flight(undefined,{start:points[0],end:points.at(-1),stations});
}
export function createStudio(root,services){
  root.innerHTML=layout;
  const {open,info,message,getGrid,provider}=services;
  let model,flight,local,overlay,mode='studio',camera='overview',visible=false;
  let selected=-1,currentPoint=-1,brush='select',size={w:32,d:24,h:35},firstCorner;
  let pending,comparison,raf=0,previous=0,tipTimer,planError='',eta=0;
  let lastGrid,rememberGrid=false,lastMapSeed;
  const history=[];
  const profile=altitudeProfile($('s-chart'));
  const cruise=()=>mode==='cruise';
  const activeView=()=>overlay||local;
  function tip(text){
    clearTimeout(tipTimer);set('s-tip',text);$('s-tip').hidden=!text;
    if(text)tipTimer=setTimeout(()=>tip(''),3500);
  }
  function persist(){
    try {
      // Georeferenced models and provider results stay in memory unless exported.
      if(!model.anchor)sessionStorage.setItem(memory,JSON.stringify(model));
    }catch{/* Persistence is optional, exporting is still available. */}
  }
  function restore(){
    try{return normalizeModel(JSON.parse(sessionStorage.getItem(memory)));}catch{return null;}
  }
  function undoPoint(){
    history.push(model);
    if(history.length>35)history.shift();
  }
  function settings(){
    $('s-algorithm').value=model.algorithm;
    $('s-clearance').value=model.clearance;
    $('s-slider').value=$('s-height').value=model.cruiseAltitude;
    set('s-strategy',methods[model.algorithm][1]+' 遇障可绕行或爬升，越障后回落。');
  }
  function brushUI(){
    const b=model.buildings[selected]||size;
    local.setTool(cruise()?'inspect':brush,b);
    local.highlight(cruise()?-1:selected);
    overlay?.highlight(cruise()?-1:selected);
    $('s-properties').hidden=!['select','build'].includes(brush);
    for(const k of ['w','d','h'])$('m-'+k).value=round(b[k]);
    $('s-floor').value=b.h;
    set('s-object',selected<0?'绘制尺寸':'楼体 '+String(selected+1).padStart(2,'0'));
    $('s-delete').hidden=selected<0;
    root.querySelectorAll('[data-brush]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.brush===brush));
    const hints={select:'点选楼体调整尺寸，拖动旋转，滚轮缩放。',build:overlay?'依次点选两个对角，标注矩形楼体。':'拖出矩形底面，或轻点放置指定尺寸楼体。',erase:'点击楼体移除，可撤销。',start:'在场地内点选起点，可在点位列表微调。',stop:'依次点击添加途经点，每处悬停 3 秒。',end:'在场地内点选终点，可在点位列表微调。'};
    set('s-help',hints[brush]);
  }
  function tool(next,idx=-1){
    firstCorner=null;brush=next;selected=idx;
    overlay?.corner(null);brushUI();
  }
  function pointRows(){
    const list=$('s-points');list.replaceChildren();
    set('s-count','巡航点位 · '+model.points.length);
    model.points.forEach(([x,y,z],i)=>{
      const el=document.createElement('button');
      const first=i===0,last=i===model.points.length-1;
      const tag=first?'S':last?'E':i;
      el.innerHTML='<b>'+tag+'</b>'+waypoint(i,model.points.length)+'<code>'+round(x)+' , '+round(z)+'</code><strong>'+round(y)+' m</strong>';
      el.title='编辑'+waypoint(i,model.points.length)+(model.anchor?' · '+toLngLat(model.anchor,[x,y,z]).map(n=>n.toFixed(6)).join(', '):'');
      el.setAttribute('aria-pressed',currentPoint===i);
      el.onclick=()=>{
        currentPoint=currentPoint===i?-1:i;pointRows();
        if(currentPoint!==-1)$('s-coordinates').scrollIntoView({block:'nearest'});
      };
      list.append(el);
    });
    $('s-coordinates').hidden=currentPoint===-1;
    if(currentPoint!==-1){
      const p=model.points[currentPoint];
      ['x','y','z'].forEach((k,j)=>$('m-'+k).value=Number(p[j].toFixed(4)));
      $('s-remove').hidden=currentPoint===0||currentPoint===model.points.length-1;
    }
  }
  function meta(){
    const {width,depth,source,buildings,anchor}=model;
    const kind=({city:'示例街区',blank:'自定义',grid:'网格转换',amap:'高德选区'})[source];
    $('s-source').options[0].textContent=model.name;
    $('s-source').value='current';
    $('s-source').querySelector('[value="grid"]').disabled=!getGrid();
    set('s-kind',kind);
    set('s-summary',format(width)+' × '+format(depth)+' m　·　'+buildings.length+' 栋');
    $('s-geo-actions').hidden=$('s-geo-note').hidden=!anchor;
    if(anchor)set('s-geo-note',(model.source==='amap'?'仅已建模的 '+buildings.length+' 栋参与避障。':'这是叠加在地图上的模拟场景。')+'地图楼块与地形仅供参考。'+(model.guide?.length?' 虚线为地面路线。':''));
    $('s-undo').disabled=!history.length;
    $('s-basemap').hidden=!anchor;
    if(visible)info(overlay?'高德底图':'本地仿真',anchor?'GCJ-02':'X / Y / Z　米');
  }
  function replace(m,{remember=true,reset=false}={}){
    m=normalizeModel(m);
    if(model&&remember)undoPoint();
    if(reset){tip('');firstCorner=null;overlay?.corner(null);currentPoint=-1;selected=-1;brush='select';}
    if(overlay&&(!m.anchor||String(m.anchor)!==String(model.anchor)))detachMap();
    model=m;
    local.setModel(m);overlay?.setModel(m);
    if(reset)setCamera('overview');
    meta();brushUI();pointRows();settings();persist();
    plan();
  }
  function mutate(change,opts={}){
    const draft=structuredClone(model);
    try{change(draft);replace(draft,opts);return true;}
    catch(e){tip(e.message);brushUI();return false;}
  }
  function removeBuilding(index){
    selected=-1;
    mutate(m=>m.buildings.splice(index,1));
  }
  function pick({x,z,index,end}){
    if(cruise())return;
    if(brush==='select'){tool('select',index);return;}
    if(brush==='erase'){
      if(index>=0)removeBuilding(index);else tip('请点选要移除的楼体。');
      return;
    }
    if(brush==='build'){
      const b={x:round(x),z:round(z),...size};
      if(end){
        b.w=Math.abs(round(end.x)-round(x));b.d=Math.abs(round(end.z)-round(z));
        b.x=(round(end.x)+round(x))/2;b.z=(round(end.z)+round(z))/2;
        if(b.w<1||b.d<1)return tip('请绘制宽度和纵深至少为 1 米的楼体。');
      }
      if(mutate(m=>m.buildings.push(b)))tip('已添加楼体 '+model.buildings.length+' · 高 '+b.h+' m');
      return;
    }
    const p=[round(x),model.cruiseAltitude,round(z)];
    if(mutate(m=>{
      if(brush==='stop')m.points.splice(-1,0,p);
      else m.points[brush==='start'?0:m.points.length-1]=p;
    })){
      if(brush==='start')tool('end');
      else if(brush==='end')tool('select');
    }
  }
  function onHover(p){
    if(!p||cruise())return set('s-readout','');
    const b=model.buildings[p.index];
    set('s-readout',b?'#'+(p.index+1)+'　H '+round(b.h)+' m':'X '+round(p.x)+'　Z '+round(p.z));
  }
  function mapClick(e){
    if(!overlay||cruise()||!e.lnglat)return;
    const [x,,z]=toLocal(model.anchor,[e.lnglat.getLng(),e.lnglat.getLat()]);
    if(Math.abs(x)>model.width/2||Math.abs(z)>model.depth/2)return tip('请在虚线选区内绘制。');
    const index=model.buildings.findLastIndex(b=>Math.abs(x-b.x)<=b.w/2&&Math.abs(z-b.z)<=b.d/2);
    if(brush==='build'){
      if(!firstCorner){firstCorner={x,z};overlay.corner([x,0,z]);return tip('已选第一个角，请再点选对角。');}
      const from=firstCorner;firstCorner=null;overlay.corner(null);tip('');
      pick({...from,index,end:{x,z}});
    }else pick({x,z,index});
  }

  function hud(){
    const f=flight,r=f.result,ok=r?.found;
    const moving=cruise()&&ok;
    set('s-label-two',moving?'飞行高度':'最高航高');
    set('s-label-three',moving?'任务用时':'预计用时');
    set('s-length',ok?format(f.total):'—');
    set('s-peak',moving?f.position[1].toFixed(1):ok?round(r.path.reduce((a,p)=>Math.max(a,p[1]),0)):'—');
    set('s-time',ok?timestamp(moving?f.elapsed:eta):'—');
    const moves=r?.maneuvers||[];
    const over=moves.includes('climb'),side=moves.includes('bypass');
    set('s-method',moving?'进度 '+f.progress+'%':'避障方式');
    const action={climb:'爬升避障',over:'越障飞行',descend:'避障回落',bypass:'侧向绕行',cruise:'巡航中',waypoint:'进出航点'}[moves[f.index-1]];
    const summary=over&&side?'绕行＋越障':over?'爬升越障':side?'侧向绕行':'直达航点';
    set('s-phase',pending?'规划中':!ok?'航线受阻':!moving?summary:f.phase==='complete'?'已抵达':f.phase==='blocked'?'已停止':f.running?(f.dwell?'悬停采样':action||'巡航中'):f.elapsed?'已暂停':'待执行');
    $('s-progress').value=f.progress;
    if(moving){
      profile(f);
      set('s-gap','最小净空 '+r.minClearance.toFixed(1)+' m');
    }
  }
  function controls(){
    const ok=flight.canPlay||flight.phase==='complete';
    $('s-play').disabled=!!pending||!ok||flight.phase==='blocked';
    $('s-compare').disabled=!!pending;
    $('s-chart-section').hidden=!flight.result?.found;
    $('s-play').innerHTML=icon(flight.running?'pause':'play')+(flight.running?'暂停巡航':flight.phase==='complete'?'重新巡航':flight.elapsed?'继续巡航':'开始巡航');
    $('s-status').dataset.error=!!planError;
    set('s-status',pending?'正在进行三维避障搜索…':planError||
      (cruise()?'巡航 '+model.cruiseAltitude+' m　·　'+methods[model.algorithm][0]+'　·　'+(flight.stations.length?flight.done+'/'+flight.stations.length+' 采样点':'直达'):
      '航线已生成　·　最小净空 '+flight.result?.minClearance?.toFixed(1)+' m'));
    hud();
  }
  function drawPlane(){
    if(!visible)return;
    const showing=cruise()&&!!flight.result?.found;
    activeView().setFlight(showing?flight.position:null,flight.heading,showing&&flight.running);
  }
  function pause(){
    if(pending)pending.resume=false;
    if(flight?.running){flight.toggle();drawPlane();controls();}
    cancelAnimationFrame(raf);
  }
  function tick(now){
    const f=flight;
    if(!f.running||!visible||!cruise())return;
    f.step(Math.max(0,Math.min((now-previous)/1000,.15))*Number($('s-speed').value));previous=now;
    drawPlane();hud();
    if(f.running)raf=requestAnimationFrame(tick);
    else{
      if(f.phase==='blocked')planError='航段受阻，巡航已停止。请调整模型或重新规划。';
      controls();
    }
  }
  function start(){
    if(!flight.canPlay||flight.running||!visible||!cruise()||document.hidden)return;
    flight.toggle();controls();previous=performance.now();raf=requestAnimationFrame(tick);
  }
  async function plan(proposed=null,auto=false){
    const resume=auto||!!proposed&&!!(flight?.running||pending?.resume);
    pending?.abort();pause();
    const task=pending=new AbortController();
    task.resume=resume;
    const m=proposed||model;
    const keep=!!proposed&&flight?.phase!=='complete'&&flight?.result?.found;
    const f=keep?flight:newFlight(m);
    if(!proposed){flight=f;activeView().setPath([]);drawPlane();}
    planError='';controls();
    try{
      const options=optionsFor(m,f.position,m.points.slice(f.done+1));
      const problem=validateRoute(m,options);
      if(problem)throw Error(problem);
      const r=await search(options,task.signal);
      if(task!==pending)return;
      if(!r.found)throw Error(flightError(r.reason));
      if(proposed){model=m;persist();}
      flight=f;f.accept(r,options);
      if(f.elapsed===0){
        const next=r.path.find(p=>Math.hypot(p[0]-f.position[0],p[2]-f.position[2])>.01);
        if(next)f.heading=Math.atan2(f.position[0]-next[0],f.position[2]-next[2]);
      }
      eta=Math.round(f.elapsed+estimate(r,f.dwell));
      activeView().setPath(f.path);
    }catch(error){
      if(task!==pending)return;
      if(proposed&&flight.result?.found)tip('保留原航线。'+error.message);
      else planError=error.message;
    }finally{
      if(task===pending){
        pending=null;
        settings();controls();drawPlane();
        if(task.resume&&!planError)start();
      }
    }
  }
  function setCamera(next){
    camera=next;
    activeView().setView(next);
    root.querySelectorAll('[data-camera]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.camera===next));
  }
  function detachMap(){
    if(!overlay)return;
    overlay.dispose();overlay=null;
    $('stage').prepend($('map'));$('s-map').hidden=true;$('s-view').hidden=false;
    root.classList.remove('geo');
    local.setModel(model);local.setPath(flight?.path||[]);local.resize();
    setCamera('overview');drawPlane();brushUI();meta();
  }
  function useMap(aerial=false){
    const session=provider();
    if(!session){tip('请先在「高德地图」连接 Web 端 Key，再切回此场景。');return;}
    if(!model.anchor)return;
    session.setView(aerial);
    if(!overlay){
      local.setFlight(null);$('s-view').hidden=true;$('s-map').hidden=false;
      $('s-map').prepend($('map'));root.classList.add('geo');
      session.map.resize?.();
      try{
        overlay=mapOverlay(session,$('s-map'),tip);
        overlay.setModel(model);overlay.setPath(flight.path);
        setCamera('overview');drawPlane();brushUI();meta();
      }catch{
        if(overlay)detachMap();
        else{
          $('stage').prepend($('map'));$('s-map').hidden=true;$('s-view').hidden=false;
          root.classList.remove('geo');local.resize();
        }
        return tip('当前地图无法叠加模型，已保留本地三维沙盘。');
      }
    }
    surfaceButtons();
  }
  function surfaceButtons(){
    const active=overlay?(provider()?.satellite()?'s-aerial':'s-real'):'s-local';
    for(const el of $('s-basemap').children)el.setAttribute('aria-pressed',el.id===active);
  }
  function updateMode(){
    const live=cruise();
    $('s-size').hidden=live;
    $('s-design').hidden=live;$('s-flight').hidden=!live;
    $('s-play').hidden=$('s-reset').hidden=$('s-progress').hidden=!live;
    $('s-next').hidden=live;
    root.querySelector('[data-camera="follow"]').hidden=!live;
    if(!live&&camera==='follow')setCamera('overview');
    set('s-caption',live?'FLIGHT  /  02':'SCENE  /  01');set('s-readout','');
    root.querySelector('.s-scroll').scrollTop=0;
    firstCorner=null;overlay?.corner(null);
    brushUI();meta();controls();drawPlane();surfaceButtons();
  }
  function show(next,seed,active){
    let candidate,live=!!seed?.live;
    if(!local){
      try{local=createView($('s-view'),{onPick:pick,onHover});}
      catch{throw Error('无法打开三维场景，请确认浏览器支持 WebGL 2。');}
    }
    const grid=getGrid();
    try{
      if(seed?.locate){
        if(!model)throw Error('请先创建或导入 3D 场景。');
        candidate=normalizeModel({...model,anchor:seed.locate,guide:[],source:model.source==='amap'?'blank':model.source});
        lastMapSeed=null;
      }else if(seed){
        const key=JSON.stringify(seed);
        if(key!==lastMapSeed||model?.source!=='amap')candidate=fromAmap(seed,model);
        lastMapSeed=key;
      }else if(grid&&grid!==lastGrid){
        const changed=JSON.stringify(grid)!==JSON.stringify(lastGrid);
        if(!model||changed&&(!lastGrid||rememberGrid))candidate=fromGrid(grid);
        lastGrid=grid;
      }
      if(seed)lastGrid=grid;
    }catch(e){
      if(seed)throw e;
      message(e.message);
    }
    if(!model&&!candidate)candidate=restore()||cityModel();
    pause();visible=active;mode=next;
    if(candidate){
      const mapped=seed&&!seed.locate&&model?.source==='amap'&&model.buildings.length;
      rememberGrid=candidate.source==='grid';
      replace(candidate,{reset:true});
      if(mapped)tip('新选区保留了 '+model.buildings.length+' / '+mapped+' 栋已建模建筑，撤销可恢复原场景。');
    }
    if(!overlay)activeView().setPath(flight.path);
    if(live&&model.anchor)useMap(provider()?.satellite());
    updateMode();resize();
  }
  function hide(){
    pause();visible=false;comparison?.abort();
    if($('s-results').open)$('s-results').close();
    if($('s-upload').open)$('s-upload').close();
    if($('s-bounds').open)$('s-bounds').close();
    detachMap();local?.setFlight(null);
  }
  function resize(){
    if(!visible)return;
    activeView()?.resize();
    if(flight)hud();
  }
  function providerReady(){
    if(!visible)return;
    surfaceButtons();
  }
  function dispose(){hide();pending?.abort();local?.dispose();}

  $('s-to-road').onclick=async()=>{
    const points=model.points.map((p,i)=>({label:waypoint(i,model.points.length),xy:toLngLat(model.anchor,p)}));
    await open('world');services.setRoadPoints(points);
  };
  $('s-size').onclick=()=>{
    pause();set('s-bounds-error','');
    for(const key of ['name','width','depth'])$('s-'+key).value=model[key];
    $('s-bounds').showModal();
  };
  $('s-bounds-close').onclick=()=>$('s-bounds').close();
  for(const button of root.querySelectorAll('[data-extent]'))button.onclick=()=>{
    [$('s-width').value,$('s-depth').value]=button.dataset.extent.split(',');
  };
  $('s-bounds-form').onsubmit=e=>{
    e.preventDefault();
    try{
      const next={...model,name:$('s-name').value,width:$('s-width').valueAsNumber,depth:$('s-depth').valueAsNumber};
      replace(next,{reset:true});
      $('s-bounds').close();
    }catch(err){set('s-bounds-error',err.message+' 请扩大范围或调整场景内容。');}
  };
  $('s-footprints').onclick=()=>{
    const [x,,z]=toLocal(model.anchor,[121.55582425,38.8680882]);
    $('s-sample').hidden=model.buildings.length>0||Math.abs(x)>model.width/2||Math.abs(z)>model.depth/2;
    pause();$('s-geo-form').reset();set('s-import-error','');$('s-upload').showModal();
  };
  $('s-cancel').onclick=()=>$('s-upload').close();
  $('s-geo-form').onsubmit=e=>{e.preventDefault();loadBuildings($('s-geo-file').files[0]);};
  $('s-sample').onclick=()=>loadBuildings();
  async function loadBuildings(file){
    const original=model;
    try{
      if(file?.size>10000000)throw Error('请选择小于 10 MB 的建筑轮廓文件。');
      const source=file?file.text():fetch('../examples/campus-footprints.geojson').then(response=>{
        if(!response.ok)throw Error('大连示例文件无法载入。');
        return response.text();
      });
      const [{importFootprints},content]=await Promise.all([import('./footprints.js'),source]);
      if(!$('s-upload').open||model!==original)return;
      const data=JSON.parse(content);
      if(data&&!('coordinateSystem' in Object(data))&&!('crs' in Object(data))&&$('s-geo-confirm').checked)data.coordinateSystem='GCJ-02';
      const result=importFootprints(model,data);
      replace(result.model);
      $('s-upload').close();tool('select');
      tip('添加 '+result.added+' 栋，边界裁剪 '+result.clipped+' 栋，跳过区外 '+result.skipped+' 栋。');
    }catch(err){set('s-import-error',err instanceof SyntaxError?'无法读取文件，请检查 GeoJSON 格式。':err.message);}
  }
  $('s-source').onchange=e=>{
    const v=e.target.value;e.target.value='current';
    if(v==='amap'){open('world');return;}
    if(v==='load')return $('s-file').click();
    if(v==='current')return;
    try{
      const next=v==='grid'?fromGrid(getGrid()):v==='city'?cityModel():blankModel();
      replace(next,{reset:true});rememberGrid=v==='grid';lastMapSeed=null;surfaceButtons();
    }catch(error){tip(error.message);}
  };
  $('s-file').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
    try{
      if(file.size>2000000)throw Error('场景文件过大，请导入 2 MB 以内的 JSON。');
      const data=JSON.parse(await file.text());
      if(data.format!=='micromouse-scene/1')throw Error('请选择由三维建模导出的场景文件。');
      replace(normalizeModel(data.model),{reset:true});lastMapSeed=null;surfaceButtons();
    }catch(err){tip(err instanceof SyntaxError?'不是有效的 JSON 文件。':err.message);}
  };
  $('s-download').onclick=()=>{
    const doc={format:'micromouse-scene/1',model};
    if(flight?.result?.found&&!pending)doc.lastPlan={path:flight.path,length:flight.result.length,from:flight.path[0],maneuvers:flight.result.maneuvers};
    const url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='micromouse-scene.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  root.querySelectorAll('[data-brush]').forEach(b=>b.onclick=()=>tool(b.dataset.brush));
  root.querySelectorAll('[data-camera]').forEach(b=>b.onclick=()=>setCamera(b.dataset.camera));
  $('s-full').onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch{tip('当前窗口不支持全屏，可在独立窗口使用。');}
  };
  $('s-local').onclick=()=>{detachMap();surfaceButtons();};
  $('s-real').onclick=()=>useMap(false);
  $('s-aerial').onclick=()=>useMap(true);
  $('s-undo').onclick=()=>{
    if(history.length){replace(history.pop(),{remember:false,reset:true});lastMapSeed=null;surfaceButtons();}
  };
  $('s-delete').onclick=()=>removeBuilding(selected);
  function dimensions(e){
    const key=e.target.id==='s-floor'?'h':e.target.id.slice(2);
    const input=$('m-'+key),value=input.valueAsNumber;
    if(!Number.isFinite(value)||!input.validity.valid){
      tip('请填写有效的宽度、纵深和楼高。');brushUI();return;
    }
    if(selected>=0)mutate(m=>m.buildings[selected][key]=value);
    else {size[key]=value;brushUI();}
  }
  for(const k of ['w','d','h'])$('m-'+k).onchange=dimensions;
  $('s-floor').oninput=e=>$('m-h').value=e.target.value;
  $('s-floor').onchange=dimensions;
  $('s-update').onclick=()=>{
    const p=['x','y','z'].map(k=>$('m-'+k).valueAsNumber);
    if(mutate(m=>m.points[currentPoint]=p))tip('已更新航点。');
  };
  $('s-remove').onclick=()=>{
    const i=currentPoint;currentPoint=-1;
    if(i>0&&i<model.points.length-1)mutate(m=>m.points.splice(i,1));
  };
  $('s-swap').onclick=()=>{currentPoint=-1;mutate(m=>{m.points.reverse();m.guide?.reverse();});};
  $('s-next').onclick=()=>open('cruise');
  $('s-back').onclick=()=>open('studio');
  for(const [key,[name]] of Object.entries(methods))$('s-algorithm').add(new Option(name,key));
  function changeSettings(){
    const altitude=$('s-height').valueAsNumber;
    if(!Number.isInteger(altitude)||altitude<10||altitude>120){tip('巡航高度可设为 10–120 米的整数。');settings();return;}
    plan({...model,algorithm:$('s-algorithm').value,clearance:Number($('s-clearance').value),cruiseAltitude:altitude});
  }
  $('s-slider').oninput=e=>$('s-height').value=e.target.value;
  for(const id of ['s-height','s-slider','s-clearance','s-algorithm'])$(id).onchange=changeSettings;
  $('s-height').onkeydown=e=>{if(e.key==='Enter')e.currentTarget.blur();};
  $('s-play').onclick=()=>{
    if(flight.running)pause();
    else if(flight.phase==='complete')plan(null,true);
    else start();
  };
  $('s-reset').onclick=()=>{setCamera('overview');plan();};
  $('s-close').onclick=()=>$('s-results').close();
  $('s-results').onclose=()=>comparison?.abort();
  $('s-compare').onclick=async()=>{
    pause();
    const list=$('s-rank');list.replaceChildren();
    const task=comparison=new AbortController();
    function row(el,values){
      el.replaceChildren(...values.map(v=>{const item=document.createElement('span');item.textContent=v;return item;}));
      return el;
    }
    list.append(row(document.createElement('div'),['规划算法','航程 m','净空 m','耗时 ms']));
    const entries=Object.entries(methods).map(([key,[label]])=>{
      const el=row(document.createElement('button'),[label,'计算中','—','—']);
      el.setAttribute('aria-pressed',model.algorithm===key);
      el.disabled=true;list.append(el);return {key,label,el};
    });
    $('s-results').showModal();
    for(const {key,label,el} of entries){
      if(task.signal.aborted)return;
      const m={...model,algorithm:key};
      const opts=optionsFor(m);
      try{
        const r=validateRoute(m,opts)?null:await search(opts,task.signal);
        if(task.signal.aborted)return;
        if(!r?.found){row(el,[label,'无解','—','—']);continue;}
        row(el,[label,format(r.length),r.minClearance.toFixed(1),r.ms.toFixed(1)]);
        el.disabled=false;
        el.onclick=()=>{$('s-results').close();model=m;settings();persist();plan();};
      }catch{if(!task.signal.aborted)row(el,[label,'失败','—','—']);}
    }
  };
  window.addEventListener('resize',resize);
  return {show,hide,pause,dispose,resize,providerReady,mapClick,get initialized(){return !!local&&!!model;},get isVisible(){return visible;},get seenGrid(){return lastGrid;}};
}
