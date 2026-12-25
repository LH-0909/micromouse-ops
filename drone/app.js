import {methods,missionOptions,pointName,flightError} from './site.js';
import {cruisePanel} from './cruise-panel.js';
import {editor,savedRoute,saveRoute,routeTitle} from './editor.js';
import {Flight,estimate,search,timestamp} from './mission.js';
import {bridgeOrigin,subscribe} from './telemetry.js';
import {install,svg} from './icons.js';
import {createMap} from './minimap.js';
import {altitudeProfile} from './profile.js';

const $=id=>document.getElementById(id);
const set=(id,value)=>{
  const el=$(id);
  if(el.textContent!==String(value))el.textContent=value;
};
const views=[...document.querySelectorAll('[data-view]')];
const drawMap=createMap($('map'));
const drawProfile=altitudeProfile($('profile-chart'));
const records=[];
const saved=savedRoute();
let scene,flight=new Flight(log,saved.route),config=saved.config,extra=[],pending=null;
let unsubscribe=null, telemetry=null, linkTime=0;
let currentView='follow',focus=-1,day=false,labels=true,snapshot=false;
let toastTimer,frameId;
const markers=[];
let showProfile=false;
function refreshProfile(){
  const direct=flight.stations.length===0;
  const visible=direct||showProfile;
  $('profile-toggle').hidden=direct;
  $('profile-toggle').disabled=!flight.result?.found;
  $('profile-toggle').setAttribute('aria-pressed',String(visible));
  set('profile-toggle',showProfile?'返回列表':'航高剖面');
  $('profile').hidden=!visible||!flight.result?.found;
  $('targets').hidden=visible;
  if(flight.result?.found)set('minimum-gap','最小净空 '+flight.result.minClearance.toFixed(1)+' m');
}
$('profile-toggle').onclick=()=>{showProfile=!showProfile;refreshProfile();};

const cruise=cruisePanel(height=>plan(flight.running,{...config,cruiseAltitude:height}));
function syncCruise(){
  cruise.sync(config);
  set('height-goal','巡航 '+config.cruiseAltitude+' m');
}
function renderRoute(){
  showProfile=false;syncCruise();
  const {stations,start,end}=flight;
  set('route-name',routeTitle(flight.route));set('stop-total',stations.length?'/ '+stations.length:'m');
  set('mission-metric',stations.length?'巡检点':'终点航高');
  set('algorithm-label',methods[config.algorithm][0]);
  $('endpoints').replaceChildren();$('targets').replaceChildren();$('markers').replaceChildren();
  markers.length=0;
  for(const [key,point] of [['S',start],['E',end]]){
    if(key==='E'){
      const arrow=document.createElement('i');arrow.textContent='→';$('endpoints').append(arrow);
    }
    const b=document.createElement('button');
    b.innerHTML='<b>'+key+'</b><span></span>';
    b.querySelector('span').textContent=pointName(point);
    b.title=(key==='S'?'起点':'终点')+' · '+pointName(point)+' · '+point[1]+' m';
    b.onclick=()=>view('station',stations.length+(key==='S'||flight.circular?0:1));
    $('endpoints').append(b);
  }
  const points=[...stations,{name:flight.circular?'起终点':'起点',point:start}];
  if(!flight.circular)points.push({name:'终点',point:end});
  points.forEach(({name,point},index)=>{
  const endpoint=index>=stations.length;
  const n=String(index+1).padStart(2,'0');
  const el=document.createElement('li');
  if(!endpoint){
    el.innerHTML='<button><b>'+n+'</b><span>'+name+'<small>采样 '+point[1]+' m　·　悬停 3 s</small></span><em>待巡检</em></button>';
    el.firstChild.onclick=()=>view('station',index);
    $('targets').append(el);
  }
  const pin=document.createElement('button');
  pin.className='marker';pin.setAttribute('aria-label','查看'+name);
  const first=index===stations.length;
  if(endpoint)pin.classList.add(first?'start':'end');
  pin.innerHTML='<span><b>'+(endpoint?(first?'S':'E'):n)+'</b>'+name+'</span>';
  $('markers').append(pin);
  pin.onclick=()=>view('station',index);
  markers.push(pin);
  });
  scene?.setPoints(points);
}
install();
function log(message) {
  const time=unsubscribe?linkTime:flight.elapsed;
  records.push({at:new Date().toISOString(),time,message});
  const item=document.createElement('p'), stamp=document.createElement('time');
  stamp.textContent=timestamp(time);
  item.append(stamp,document.createTextNode(message));$('log').prepend(item);
}
function toast(message){
  set('toast',message);$('toast').hidden=false;clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('toast').hidden=true,3200);
}
function view(mode,index=-1) {
  currentView=mode;focus=index;
  scene?.setView(mode,index);
  $('gesture').innerHTML='<i>'+svg('mouse')+'</i>'+(mode==='top'?'拖动平移':mode==='overview'?'拖动旋转<span></span>右键平移':'拖动旋转')+'<span></span>滚轮缩放';
  views.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===mode)));
  markers.forEach((m,i)=>{
    m.classList.toggle('focus',focus===i);
    $('targets').children[i]?.firstChild.classList.toggle('focus',focus===i);
  });
  if(innerWidth<800&&scrollY>80) window.scrollTo({top:0,behavior:'smooth'});
}
function refreshTargets(){
  [...$('targets').children].forEach((el,i)=>{
    const done=i<flight.done,active=i===flight.done;
    el.classList.toggle('done',done);el.classList.toggle('active',active);
    markers[i].classList.toggle('done',done);
    markers[i].classList.toggle('next',active);
    for(const parent of [el,markers[i]]){
      const num=parent.querySelector('b');
      if(num.dataset.done!==String(done)){
        num.dataset.done=done;
        num.innerHTML=done?svg('check'):String(i+1).padStart(2,'0');
      }
    }
    el.querySelector('em').textContent=done?'已完成':active&&flight.dwell?'采样中':
      active&&flight.running?'前往中':active?'下一站':'待巡检';
  });
  set('count',flight.stations.length?flight.done:Number(flight.end[1].toFixed(1)));
}
function refreshControls(){
  lastHUD=-Infinity;
  const locked=!!pending||!!unsubscribe;
  cruise.lock(locked||!scene);
  refreshProfile();
  $('planning').disabled=!!pending;
  $('play').disabled=locked||!flight.canPlay;
  $('reset').disabled=!!unsubscribe;
  $('obstacle').disabled=locked||!flight.canPlay;
  $('edit').disabled=!!pending;
  $('connect').disabled=locked;
  $('disconnect').disabled=!unsubscribe;
  $('bridge').disabled=!!unsubscribe;
  $('layers').disabled=!!unsubscribe;
  $('play').querySelector('span').textContent=flight.running?'暂停巡检':flight.phase==='complete'?'已完成巡检':pending?'规划中…':flight.elapsed?'继续巡检':'开始巡检';
  $('play').querySelector('i').innerHTML=svg(flight.running?'pause':flight.phase==='complete'?'check':'play');
  if(!unsubscribe){
    const states={
      idle:['待命','等待航线'],ready:['待执行','航线就绪'],paused:['已暂停','巡检暂停'],
      moving:['飞行中',flight.done===flight.stations.length?(flight.circular?'正在返航':'飞往终点'):'前往'+flight.stations[flight.done]?.name],
      sampling:['悬停中','悬停采样'],blocked:['悬停中','航线受阻'],failed:['未就绪','无可行航线'],complete:['已完成',flight.circular?'任务完成 · 已返航':'任务完成 · 已抵达终点']
    };
    const [badge,phase]=pending?['规划中','三维搜索中']:states[flight.phase];
    set('phase',phase);set('flight-state',badge);
    refreshTargets();
  }
}

function metrics(){
  const r=flight.result;
  const moves=r?.maneuvers??[];
  const side=moves.includes('bypass'),over=moves.includes('climb');
  set('avoidance-type',side&&over?'绕行＋越障':over?'爬升越障':side?'侧向绕行':'自动避障');
  const km=flight.total>=1000;
  set('length',r?.found?(km?(flight.total/1000).toFixed(2):flight.total.toFixed(0)):'—');
  set('length-unit',km?'km':'m');
  set('eta',r?.found?timestamp(Math.round(flight.elapsed+estimate(r,flight.dwell))):'—');
}
// A mid-flight height change is transactional. Replan from the live position,
// retain the completed stops and outstanding dwell, then replace the route.
async function plan(resume=false, proposed=null) {
  if(unsubscribe||!scene)return;
  pending?.abort();
  pending=new AbortController();
  const request=pending;
  const active=flight;
  const candidate=proposed&&flight.phase==='complete'?new Flight(log,flight.route):flight;
  const params=proposed??config;
  const options=missionOptions(candidate,params,extra);
  let rejected='';
  if(flight.running)flight.toggle();
  refreshControls();
  try{
    const result=await search(options,request.signal);
    if(request!==pending)return;
    if(proposed){
      if(!result.found){rejected=flightError(result.reason);return;}
      config=params;flight=candidate;
      saveRoute(flight.route,config);
      syncCruise();
      log('巡航高度调整至 '+config.cruiseAltitude+' m');
    }
    flight.accept(result,options);
    scene.setRoute(flight.path);
    if(result.found){
      log(methods[config.algorithm][0]+' · 航线生成完成，剩余 '+Math.round(result.length)+' m');
      if(resume){flight.toggle();toast('航线已更新，继续巡检');}
      else if(proposed)toast('巡航高度 · '+config.cruiseAltitude+' m');
      else if(extra.length)toast('已绕开临时障碍，航线就绪');
    }else{
      log('规划失败 · '+result.reason);
      toast(flightError(result.reason));
    }
  }catch(error){
    if(request!==pending)return;
    if(proposed){rejected='重规划失败，请重试';return;}
    flight.accept({found:false,ms:0,expanded:0},options);
    scene.setRoute([]);
    toast('规划失败，请重新生成航线');log('规划失败 · '+error.message);
  }finally{
    if(request===pending){
      pending=null;
      if(rejected && resume && active===flight)flight.toggle();
      if(!rejected)metrics();
      refreshControls();
      if(rejected){
        cruise.reject(rejected);
        toast('未更改航线 · '+rejected);
      }
    }
  }
}
function reset(clearExtra=true){
  if(unsubscribe||!scene)return;
  flight=new Flight(log,flight.route);
  if(clearExtra){extra=[];scene.setObstacles(extra);}
  syncCruise();scene.setRoute([]);view('follow');
  log('返回起点，重置任务');plan();
}
$('reset').onclick=()=>reset();
$('play').onclick=()=>{
  if(!flight.canPlay||pending||unsubscribe)return;
  flight.toggle();
  if(flight.running&&currentView==='station')view('follow');
  log(flight.running?'开始执行巡检航线':'暂停巡检');
  refreshControls();
};
$('obstacle').onclick=()=>{
  const block=flight.closure(extra);
  if(!block)return toast('剩余航段太短，无法在巡检点以外添加障碍');
  extra.push(block);
  scene.setObstacles(extra);
  if(!labels)$('layers').click();
  if(currentView==='follow'||currentView==='station')view('overview');
  log('剩余航线受阻，已暂停并从当前位置重规划');
  if(!flight.running)toast('已添加临时障碍，正在更新航线');
  plan(flight.running);
};
function openPanel(id){
  const dialog=$(id);
  dialog.showModal();
  $('dashboard').removeAttribute('aria-current');
  const key=({settings:'planning',history:'records',connection:'link'})[id];
  $(key).setAttribute('aria-current','page');
  dialog.onclose=()=>{
    $(key).removeAttribute('aria-current');
    $('dashboard').setAttribute('aria-current','page');
  };
}
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
document.querySelectorAll('dialog').forEach(d=>d.onclick=e=>{
  if(e.target!==d)return;
  const {top,left,right,bottom}=d.getBoundingClientRect();
  if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom)d.close();
});
const openEditor=editor((route,params,result)=>{
  pending?.abort();pending=null;
  flight=new Flight(log,route);config=params;
  flight.accept(result,missionOptions(flight,params,extra));
  renderRoute();scene.setRoute(flight.path);
  if(!labels)$('layers').click();
  view('overview');scene.fitMission();
  metrics();refreshControls();
  log(methods[config.algorithm][0]+' · '+pointName(flight.start)+' → '+pointName(flight.end)+' · '+Math.round(flight.total)+' m');
  toast('新航线已应用，点击开始巡检');
});
$('planning').onclick=$('edit').onclick=()=>{
  if(unsubscribe){toast('请先返回本地仿真，再规划航线');return;}
  if(!scene||pending)return;
  const old=flight,resume=flight.running;
  if(resume){flight.toggle();refreshControls();}
  openPanel('settings');
  $('settings').addEventListener('close',()=>{
    if(resume&&flight===old){flight.toggle();refreshControls();}
  },{once:true});
  openEditor(flight,config,extra);
};
$('records').onclick=()=>openPanel('history');
$('dashboard').onclick=()=>view('follow');
$('link').onclick=()=>openPanel('connection');
views.forEach(b=>b.onclick=()=>view(b.dataset.view));
$('map-view').onclick=()=>unsubscribe?view('top'):$('planning').click();
$('north').onclick=()=>view(currentView,focus);
$('locate').onclick=()=>view('follow');
$('closer').onclick=()=>scene?.zoom(.8);
$('farther').onclick=()=>scene?.zoom(1.25);
$('layers').onclick=()=>{
  labels=!labels;scene?.showLabels(labels);$('layers').setAttribute('aria-pressed',String(labels));
};
$('light').onclick=()=>{
  day=!day;scene?.daylight(day);
  $('light').innerHTML=svg(day?'moon':'sun');
  $('light').title=day?'切换傍晚光照':'切换日间光照';
  $('light').setAttribute('aria-label',$('light').title);
  $('light').setAttribute('aria-pressed',String(day));
};
$('full').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch{toast('浏览器不支持当前全屏模式');}
};
function download(blob,name){
  if(!blob)return toast('文件生成失败');
  const link=document.createElement('a');link.download=name;link.href=URL.createObjectURL(blob);link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),4000);
}
$('camera').onclick=()=>snapshot=true;
$('to-devices').onclick=()=>{
  const view=window.open('about:blank','_blank');
  if(!view)return set('bridge-status','请允许在新标签页打开设备台。');
  try{
    view.sessionStorage.setItem('ops.campus',JSON.stringify({
      points:[flight.start,...flight.stations.map(s=>s.point),flight.end],obstacles:extra,
      algorithm:config.algorithm,cruiseAltitude:config.cruiseAltitude??25,clearance:config.clearance,
    }));
    view.opener=null;
    view.location.replace(new URL('../devices/#flight',location.href).href);
  }catch{view.close();set('bridge-status','无法传递任务，请检查浏览器会话存储。')}
};
$('export').onclick=()=>{
  const data={version:2,source:unsubscribe?telemetry.label:'local-simulation',coordinateFrame:'x=east y=up z=south (metres)',
    scene:'synthetic coastal campus',records,telemetry,parameters:config,route:flight.route,
    path:flight.path,result:flight.result,temporaryObstacles:extra,
    localMission:{elapsed:flight.elapsed,distance:flight.travelled,done:flight.done,phase:flight.phase}};
  download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'micromouse-drone-mission.json');
};

function onPacket(packet){
  if(telemetry?.label!==packet.label)log(packet.message);
  telemetry=packet;
  document.body.classList.toggle('lost',!packet.live);
  set('bridge-status',packet.message);set('signal',packet.message);
  set('source',packet.label);
  if(packet.live) $('connection-title').textContent=packet.demo?'桥接演示已连接':'已连接 '+packet.label;
  else set('connection-title','仿真数据源');
  set('flight-state',packet.live?(packet.demo?'演示':'遥测'):'等待中');
  set('phase',packet.live?(packet.demo?'桥接演示 · 模拟数据':packet.label+' · 只读遥测'):packet.message);
  set('battery',packet.battery!=null?Math.round(packet.battery)+'%':'—');
  set('east',packet.live?packet.position[0].toFixed(1)+' m':'—');
  set('northing',packet.live?(-packet.position[2]).toFixed(1)+' m':'—');
}
$('connect').onclick=()=>{
  let origin;
  try{origin=bridgeOrigin($('bridge').value);}catch(error){set('bridge-status',error.message);return;}
  if(flight.running)flight.toggle();
  document.body.classList.add('remote');$('feed').hidden=false;$('local').hidden=false;
  linkTime=0;
  unsubscribe=subscribe(origin,onPacket);
  onPacket({label:'正在连接',message:'正在连接本机遥测桥…'});
  set('height-label','相对高度');set('time-label','连接用时');
  scene.setRemote(true);view('follow');refreshControls();
};
$('disconnect').onclick=$('local').onclick=()=>{
  unsubscribe?.();unsubscribe=null;telemetry=null;
  document.body.classList.remove('remote','lost');$('feed').hidden=true;$('local').hidden=true;
  set('source','本地仿真');set('bridge-status','已断开，回到本地仿真');set('connection-title','仿真数据源');
  set('height-label','飞行高度');set('time-label','任务用时');
  scene.setRemote(false);view('follow');
  log('已返回本地仿真');refreshControls();
  $('connection').close();
};
let prev=0,lastHUD=0;
const measurement=value=>Number.isFinite(value)?value.toFixed(1):'—';
function frame(now){
  const dt=Math.min(.15,Math.max(0,(now-prev)/1000));prev=now;
  const remote=!!unsubscribe, data=remote?telemetry:flight;
  if(remote)linkTime+=dt;
  else if(flight.running){
    const before=flight.phase;
    flight.step(dt*Number($('speed').value));
    if(flight.phase==='blocked'){log('检测到航段受阻，重新规划');plan(true);}
    if(before!==flight.phase)refreshControls();
  }
  if($('settings').open){frameId=requestAnimationFrame(frame);return;}
  const angle=scene.update(dt,data,now/1000);
  $('dial').style.transform='rotate('+angle+'rad)';
  if(snapshot){
    snapshot=false;
    $('view').toBlob(blob=>download(blob,'micromouse-'+Date.now()+'.png'));
    toast('三维场景已截图');
  }
  if(now-lastHUD>80){
    lastHUD=now;
    set('height',measurement(data.position?.[1]));
    set('velocity',measurement(data.velocity?Math.hypot(...data.velocity):null));
    set('vertical',measurement(data.velocity?.[1]));
    set('course',data.heading!=null?String((Math.round(-data.heading*180/Math.PI)%360+360)%360).padStart(3,'0'):'—');
    set('elapsed',timestamp(remote?linkTime:flight.elapsed));
    if(!remote){
      if(!$('profile').hidden)drawProfile(flight);
      set('percent',flight.progress+'%');$('progress').value=flight.progress;
      if(flight.running&&flight.dwell)set('phase','悬停采样 '+Math.ceil(flight.dwell)+' s');
      else if(flight.running&&config.cruiseAltitude!=null){
        const next=flight.path[flight.index];
        const delta=next[1]-flight.position[1];
        const maneuver=flight.result.maneuvers[flight.index-1];
        const state=({climb:'爬升避障 ',over:'越障飞行 ',descend:'避障回落 ',bypass:'侧向绕行 ',cruise:'巡航中 '})[maneuver]
          ??(Math.abs(delta)>.001?(delta>0?'爬升至 ':'下降至 '):'航点进出 ');
        set('phase',state+Number(next[1].toFixed(1))+' m');
      }
    }
    drawMap(data,extra,remote);
  }
  frameId=requestAnimationFrame(frame);
}
function clock(){set('clock',new Date().toLocaleTimeString('zh-CN',{hour12:false}));}
clock();setInterval(clock,1000);
document.addEventListener('visibilitychange',()=>{prev=performance.now();});
window.addEventListener('pagehide',e=>{
  if(!e.persisted){cancelAnimationFrame(frameId);unsubscribe?.();pending?.abort();scene?.dispose();}
});
window.addEventListener('hashchange',()=>{
  if(location.hash!=='#avoid')return;
  if(!flight.running&&!unsubscribe){location.reload();return;}
  history.replaceState(history.state,'',location.pathname+location.search);
  toast('请先暂停巡检或断开遥测，再打开低空避障示例');
});
async function init(){
  try{
    const {createScene}=await import('./scene.js');
    scene=createScene($('view'),markers);
    renderRoute();
    log('滨海校区 · 本地三维仿真就绪');
    $('loading').hidden=true;
    frame(performance.now());await plan();
    if(location.hash==='#sitl')openPanel('connection');
    if(location.hash==='#plan')$('planning').click();
  }catch(error){
    console.error(error);
    $('loading').replaceChildren('三维场景启动失败，请确认浏览器已开启 WebGL 2 硬件加速。');
  }
}
init();
