import {simulate} from './trace.js';
import {plan} from './planner.js';
import {streetMode,updateStreet,stopStreet} from './street.js';
import {icon} from './icons.js';
import {loadScene,scenes} from './scenes.js';
import {Journey} from './journey.js';
import {Viewport} from './viewport.js';

const $=id=>document.getElementById(id);
const buttons=attr=>[...document.querySelectorAll('[data-'+attr+']')];
let view,trip,g,selection,token=0,changing=false,last=0,refresh=0,count=0,timer,sceneId;
const logTime=sec=>Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0');
function notify(msg){
  clearTimeout(timer);$('toast').textContent=msg;$('toast').hidden=false;
  timer=setTimeout(()=>$('toast').hidden=true,3100);
}
function direction(){
  const box=$('turn');
  box.hidden=!trip||view.mode!=='driver';
  if(box.hidden)return;
  let dir='↑',msg='沿当前道路前进',distance=0,course;
  const ahead=trip.ahead;
  for(let i=1;i<ahead.length;i++){
    const a=ahead[i-1],b=ahead[i],d=Math.hypot(b.x-a.x,b.y-a.y);
    if(d<.01)continue;
    const heading=Math.atan2(b.x-a.x,a.y-b.y);
    if(course!==undefined){
      const da=Math.atan2(Math.sin(heading-course),Math.cos(heading-course));
      if(Math.abs(da)>.52){
        dir=Math.abs(da)>2.65?'↶':da>0?'↱':'↰';
        msg=Math.abs(da)>2.65?'掉头':da>0?'右转':'左转';break;
      }
    }
    course=heading;distance+=d;
  }
  if(dir==='↑'){dir='◎';msg='抵达终点'}
  box.querySelector('b').textContent=dir;
  box.querySelector('strong').textContent=!trip.result.found?'暂无通路':trip.finished?'已抵达终点':Math.ceil(distance)+' 米后'+msg;
  box.querySelector('small').textContent=g.segments.get(trip.next)?.name||'行程结束';
}
function setView(mode){
  $('map').dataset.mode=mode;
  direction();
  $('usage').textContent=mode==='driver'?'拖动转头 · 滚轮调整视野':'拖动旋转 · 右键平移 · 单击选点';
  buttons('view').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===mode));
}
function paint(){
  if(!trip)return;
  const t=trip,ok=t.result.found,air=g.scene!==0;
  updateStreet(t);
  const km=t.rest>=1000;
  $('distance').textContent=ok?(km?(t.rest/1000).toFixed(2):Math.round(t.rest)):'—';
  $('distanceUnit').textContent=km?'km':'m';
  $('altName').textContent=g.scene>=3?'当前速度':'当前高度';
  $('altUnit').textContent=g.scene>=3?'km/h':'m';
  $('alt').textContent=g.scene>=3?Math.round(t.running&&t.active?t.active.v*3.6:0):Math.round(t.pos.z);
  direction();
  $('eta').textContent=ok?(t.eta/60).toFixed(1):'—';
  $('progress').value=t.percent;
  $('percent').textContent=ok?t.percent+'%':'—';
  const message=t.finished?'已抵达终点':!ok?'无通路，请清除事件':t.running?g.segments.get(t.next)?.name||'导航中':t.time?'已暂停':'已规划';
  $('road').textContent=message+' · '+logTime(t.time);
  const state=t.running?'暂停导航':t.finished?'重新播放':t.time?'继续导航':'开始导航';
  if($('play').lastElementChild.textContent!==state){
    $('play').querySelector('i').innerHTML=icon(t.running?'pause':'play');
    $('play').lastElementChild.textContent=state;
  }
  $('play').disabled=!ok;
  $('slow').disabled=$('block').disabled=!t.possible||!t.result.edges.length;
  $('clear').disabled=t.finished||!(t.closed.size||Object.keys(t.congestion).length||t.hidden);
  if(t.options.stamp)$('road').textContent+=' · 路况 '+t.options.stamp;
  $('senseTitle').textContent=t.options.explore?'已探测 '+t.scan.size+' 段 · 改道 '+t.replans+' 次':air?'到达航点后探测阻断':'到达路口后探测封路';
  while(count<t.records.length){
    const record=t.records[count++],el=document.createElement('div'),tm=document.createElement('time');
    tm.textContent=logTime(record.seconds);el.append(tm,record.message);
    if(record.warn)el.className='warn';
    $('log').prepend(el);$('log').scrollTop=0;
    if(record.warn&&t.running)notify(record.message);
  }
}
function reset({fit=false}={}){
  const keepDriver=view.mode==='driver';
  $('pick').hidden=true;$('toast').hidden=true;
  const options={start:$('from').value,goal:$('to').value,algorithm:$('algo').value,metric:$('metric').value,explore:$('explore').checked};
  if(trip?.g===g&&trip.options.stamp&&trip.options.start===options.start&&trip.options.goal===options.goal){
    options.traffic=trip.options.traffic;options.stamp=trip.options.stamp;
  }
  trip=new Journey(g,options);
  $('log').replaceChildren();count=0;
  if(fit||view.g!==g)view.load(g,trip);
  else view.trip=trip;
  if(keepDriver&&g.scene===4)view.reset('driver');
  view.draw();paint();
}
function updateSelect(from,to){
  for(const id of ['from','to']){
    $(id).replaceChildren(...g.sites.map(s=>new Option(s.name,s.id)));
    $(id).value=id==='from'?from:to;
  }
}
function failure(error){
  console.error(error);
  $('loading').hidden=false;
  $('loading').innerHTML='<p>实景载入失败，请确认已完整解压并启用浏览器硬件加速。</p><button>重新载入</button><a href="../index.html#world">打开兼容模式的三维仿真</a>';
  $('loading').querySelector('button').onclick=()=>location.reload();
}
async function changeScene(id){
  const serial=++token;
  stopStreet();$('location').value=String(id);
  $('driver').hidden=id!==4;
  $('pano').hidden=id!==3;
  if(trip)trip.running=false;
  changing=true;$('loading').hidden=false;
  $('loading').innerHTML='<div class="spinner"></div><p>载入本地实景…</p>';
  $('controls').disabled=$('playback').disabled=$('save').disabled=true;
  $('pick').hidden=$('toast').hidden=true;
  const info=scenes[id];
  for(const key of ['title','flag','country'])$(key).textContent=info[key];
  $('english').textContent=info.en;$('credit').innerHTML=info.credit;
  buttons('scene').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.scene===id));
  try{
    const data=await loadScene(id);
    if(serial!==token)return;
    g=data;sceneId=id;
    const air=id===2||id===1;
    $('slow').lastElementChild.textContent=air?'模拟逆风':'模拟拥堵';
    $('block').lastElementChild.textContent=air?'封闭航段':'封闭路段';
    $('legendAlert').textContent=air?'航段事件':'路况事件';
    document.querySelector('.legend span:nth-child(2)').textContent=air?'已飞行':'已行驶';
    $('explore').checked=false;
    $('speed').value=id===1?'36':id>=3?'1':id===2?'4':'12';
    updateSelect(g.sites[0].id,g.sites[1].id);
    view.showNodes=false;$('layers').setAttribute('aria-pressed',false);
    reset({fit:true});
    if(id===4){view.reset('driver');view.draw()}
    changing=false;
    $('loading').hidden=true;
    $('controls').disabled=$('playback').disabled=$('save').disabled=false;
    history.replaceState(null,'','#'+['drive','valley','harbour','dlou','helsinki'][id]);
  }catch(e){if(serial===token)failure(e)}
}
function pick(n,d){
  if(changing)return;
  if(!n){$('pick').hidden=true;notify('附近没有可用节点，请靠近道路或场景中心选点');return}
  selection=n;
  $('position').textContent='已匹配'+([1,2].includes(g.scene)?'航点':'路网')+' · 偏移 '+Math.round(d)+' m · 海拔 '+Math.round(n.z)+' m';
  if(trip.running){trip.running=false;paint()}
  $('pick').hidden=false;
}
function applyPick(key){
  const from=key==='from'?selection.id:$('from').value,to=key==='to'?selection.id:$('to').value;
  if(from===to){notify('起终点重合，请选择其他位置');return}
  const label=key==='from'?'自选起点':'自选终点';
  g.sites=g.sites.filter(s=>!s.custom||[from,to].includes(s.id));
  if(!g.sites.some(s=>s.id===selection.id))g.sites.push({id:selection.id,name:label,custom:true});
  updateSelect(from,to);reset({fit:true});
}
$('pickFrom').onclick=()=>applyPick('from');
$('pickTo').onclick=()=>applyPick('to');
$('cancel').onclick=()=>$('pick').hidden=true;
$('help').onclick=()=>$('guide').showModal();
$('close').onclick=()=>$('guide').close();
$('play').onclick=()=>{
  if(trip.finished)reset();
  trip.running=!trip.running;view.dirty=true;last=performance.now();paint();
};
$('reset').onclick=()=>reset({fit:true});
$('swap').onclick=()=>{
  updateSelect($('to').value,$('from').value);reset({fit:true});
};
for(const key of ['from','to'])$(key).onchange=()=>{
  if($('from').value===$('to').value)$(key==='to'?'from':'to').value=key==='to'?trip.options.goal:trip.options.start;
  reset({fit:true});
};
for(const key of ['algo','metric','explore'])$(key).onchange=()=>{
  reset();
  if(key==='explore'&&$('explore').checked)notify(trip.records.at(-1).message);
};
for(const id of ['block','slow','clear'])$(id).onclick=()=>{
  trip.event(id);paint();view.draw();
  notify(!trip.result.found?'当前无通路，可清除事件恢复规划':trip.records.at(-1).message);
};
$('save').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(trip.report(),null,2)],{type:'application/json'}));
  a.download='Micromouse-'+scenes[sceneId].en.replace(' ','-')+'-'+Date.now()+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
};
$('home').onclick=()=>view?.reset('free');
$('north').onclick=()=>{if(view){if(view.mode==='driver')view.reset();view.yaw=0;view.dirty=true}};
$('zoomin').onclick=()=>view?.zoom(.74);
$('zoomout').onclick=()=>view?.zoom(1/.74);
$('layers').onclick=()=>{
  if(!trip)return;
  if(view.mode==='driver')view.reset();
  view.showNodes=!view.showNodes;$('layers').setAttribute('aria-pressed',view.showNodes);
  view.draw();
  if(view.showNodes)notify('黄色圆点为本轮扩展的 '+trip.result.expanded.length+' 个节点');
};
$('full').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await $('map').requestFullscreen()}
  catch{notify('当前浏览器不支持全屏')}
};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&trip){trip.running=false;paint()}});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape')$('pick').hidden=true;
  if(e.code==='Space'&&e.target===document.body&&!$('guide').open&&!changing){
    e.preventDefault();$('play').click();
  }
});
buttons('view').forEach(b=>b.onclick=()=>view?.reset(b.dataset.view));
function frame(t){
  if(trip&&!changing){
    const moved=trip.running;
    if(moved)trip.advance(Math.min(.32,Math.max(0,(t-last)/1000))*Number($('speed').value));
    if(moved||view.dirty)view.draw();
    if(moved && (t-refresh>100||!trip.running)){refresh=t;paint()}
  }
  last=t;requestAnimationFrame(frame);
}
try{
  window.campusConfig=()=>g?.scene===3?{points:['from','to'].map(key=>({label:$(key).selectedOptions[0].textContent,xy:g.index.get($(key).value).gc})),algorithm:$('algo').value,metric:$('metric').value,closures:[...trip.closed],traffic:trip.options.traffic,stamp:trip.options.stamp}:null;
  window.receiveCampus=(start,goal,key,metric,closures,traffic={},stamp)=>{
    if(g.scene!==3||!g.index.has(start)||!g.index.has(goal))return;
    for(const id of [start,goal])if(!g.sites.some(s=>s.id===id))g.sites.push({id,name:id===start?'高德选点 · 起':'高德选点 · 终',custom:true});
    updateSelect(start,goal);$('algo').value=key;$('metric').value=metric;$('explore').checked=false;
    if(trip){delete trip.options.traffic;delete trip.options.stamp}
    reset({fit:true});
    if(closures.length||stamp){
      trip.closed=new Set(closures);trip.options.traffic={...traffic};trip.options.stamp=stamp;
      trip.replan(stamp?'应用高德路况快照 '+stamp:'应用高德底图封路',false);view.reset();paint();view.draw()
    }
  };
  window.openCampusPhotos=()=>{$('online').close();streetMode(()=>trip)};
  $('location').onchange=()=>changeScene(+$('location').value);
  $('pano').onclick=()=>streetMode(()=>trip);
  $('online').onclose=()=>{$('provider').src='about:blank'};
  $('closeOnline').onclick=()=>$('online').close();
  $('exitCompare').onclick=()=>$('compare').close();
  $('cab').onclick=()=>{view.bare=!view.bare;$('cab').setAttribute('aria-pressed',!view.bare);view.dirty=true};
  for(const id of ['race','replay'])$(id).onclick=()=>{
    if(!trip||changing)return;
    $('compare').close();trip.running=false;paint();simulate(view,trip,id==='race');
  };
  $('lab').onclick=()=>{
    if(!trip||changing)return;
    trip.running=false;paint();$('choicesLocal').replaceChildren();
    const rows=[['算法','距离_m','行程_s','扩展次数','规划_ms','起点ID','终点ID','目标','封闭段','拥堵系数']];
    for(const opt of $('algo').options){
      const before=performance.now();
      const r=plan(g,{...trip.options,algorithm:opt.value,blocked:[...trip.closed],congestion:trip.congestion});
      const ms=(performance.now()-before).toFixed(2);
      rows.push([opt.textContent,r.found?r.distance:'无通路',r.found?r.seconds:'',r.expanded.length,ms,trip.options.start,trip.options.goal,trip.options.metric,[...trip.closed].join('|'),JSON.stringify(trip.congestion)]);
      const b=document.createElement('button'),m=document.createElement('span');
      m.textContent=r.found?Math.round(r.distance)+' m · '+Math.round(r.seconds)+' s · '+r.expanded.length+' 节点 · '+ms+' ms':'不通';
      b.append(opt.textContent,m);b.disabled=!r.found;
      b.onclick=()=>{
        const old=trip;$('algo').value=opt.value;$('explore').checked=false;
        reset();trip.closed=new Set(old.closed);trip.congestion={...old.congestion};
        trip.replan('已应用对比方案',false);view.draw();paint();$('compare').close();
      };
      $('choicesLocal').append(b);
    }
    $('csv').onclick=()=>{
      const data=rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
      const a=document.createElement('a');a.download='Delta-'+sceneId+'-'+Date.now()+'.csv';
      a.href=URL.createObjectURL(new Blob(['\ufeff'+data],{type:'text/csv;charset=utf-8'}));
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
    };
    $('compare').showModal();
  };
  for(const key of ['gaode','pythonLab'])$(key).onclick=()=>{
    $('compare').close();if(trip){trip.running=false;paint()}
    stopStreet();
    $('onlineName').textContent=key==='pythonLab'?'Python 路网算法对比':'高德导航 · 路线实验';
    $('provider').src=key==='pythonLab'?'road-lab.html':'amap.html';
    $('online').showModal();
  };
  view=new Viewport($('view'),$('overlay'),pick,setView);
  buttons('scene').forEach(b=>b.onclick=()=>changeScene(+b.dataset.scene));
  changeScene(({drive:0,valley:1,harbour:2,helsinki:4})[location.hash.slice(1)]??3);
  requestAnimationFrame(frame);
}catch(e){failure(e)}
