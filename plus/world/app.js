'use strict';
const $=id=>document.getElementById(id);
let sourceNode,dest,current,vehicle,route,active,trail,elapsed,travelled,fraction,running,finished,replans,records,fired,stalled;
function log(msg){
 const time=Math.floor(elapsed/60)+':'+String(Math.floor(elapsed%60)).padStart(2,'0');
 records.push({time:elapsed.toFixed(2),node:current,message:msg});
 const div=document.createElement('div');div.innerHTML='<time>'+time+'</time>';div.append(msg);$('log').prepend(div);$('log').scrollTop=0
}
function renderStats(){
 let rem=active?(1-fraction)*active.e.len:0,eta=active?(1-fraction)*duration(active.e):0;
 for(const s of route||[]){rem+=s.e.len;eta+=duration(s.e)}
 const percent=finished?100:Math.min(99,Math.floor(100*travelled/(rem+travelled||1)));
 $('dist').textContent=route?Math.ceil(rem)+' m':'—';$('eta').textContent=route?Math.ceil(eta)+' s':'—';$('altTitle').textContent=mode===3?'已走步数':'当前高度';
 $('alt').textContent=mode===3?trail.length+' 步':Math.round(vehicle.z)+' m';$('count').textContent=replans+' 次';
 $('percent').textContent=route?percent+'%':'—';$('progress').value=route?percent:0;
 $('go').textContent=finished?'再次演示':running?'Ⅱ  暂停':stalled?'暂无通路':elapsed?'▶  继续':'▶  开始演示';
 $('go').disabled=stalled;$('status').textContent=finished?'已抵达':stalled?'无可行路线':running?'仿真中':elapsed?'已暂停':'已规划';
 for(let id of ['jam','block'])$(id).disabled=finished||!route?.length;
}
function plan(reason,initial=false){
 if(!initial)replans++;
 const prev=route?.map(s=>s.to).join(),result=solve(active?active.to:current,dest,$('goal').selectedIndex===0,$('algo').selectedIndex===0);
 route=result.path;stalled=!route;
 if(stalled)running=false;
 log(reason+'，'+(stalled?(mode===3&&!events.size?'起终点不连通，请返回二维编辑':'无通路，请清除事件'):(initial?'':prev===route.map(s=>s.to).join()?'保留原路，':'更新路线，')+'扩展 '+result.expanded+' 个节点'));
 dirty=true;renderStats()
}
function reset(){
 sourceNode=points[$('start').selectedIndex];dest=points[$('end').selectedIndex];current=sourceNode;vehicle={...nodes.get(current)};
 route=active=null;trail=[];records=[];elapsed=travelled=fraction=replans=0;running=finished=fired=stalled=false;
 $('log').replaceChildren();events.clear();seen.clear();scan(vehicle);plan($('algo').value+' 初始规划',true)
}
function selectScene(i){
 if(mode===3)autoMaze=$('auto').checked;else autoTraffic=$('auto').checked;
 $('auto').checked=i===3?autoMaze:autoTraffic;
 if(i===3){$('algo').selectedIndex=mazeAlgo==='dijkstra'?1:0;$('goal').selectedIndex=0}
 build(i);const [tab,place,task,desc,names]=scenarios[i];
 $('place').textContent=place;$('task').textContent=task;$('desc').textContent=desc;$('code').textContent='SCENE  0'+(i+1)+'   /   '+['URBAN MOBILITY','PORT LOGISTICS','AERIAL SURVEY','SHARED MAZE'][i];
 [...$('tabs').children].forEach((el,k)=>el.classList.toggle('active',k===i));
 for(let id of ['start','end'])$(id).replaceChildren(...names.map((name,j)=>new Option(name,j)));
 $('end').selectedIndex=1;$('jam').textContent=air?'前方逆风':'前方拥堵';$('block').textContent=air?'临时禁飞':'封闭前路';
 $('hint').textContent=air?'灰色为未探测区域 · 拖动旋转，滚轮缩放':'拖动旋转 · 滚轮缩放 · 右键平移';
 document.querySelector('.legend span:nth-child(3)').textContent=air?'逆风':'拥堵';
 document.querySelector('.legend span:last-child').textContent=air?'禁飞':'封闭';
 resetView();reset()
}
function intervene(kind){
 if(!route?.length)return;
 const available=route.filter(s=>!events.has(s.e.id)||kind==='block');
 if(!available.length)return log('前方路段已受影响');
 const step=available[Math.min(2,Math.floor(available.length/3))];
 events.set(step.e.id,kind);plan(kind==='block'?(air?'航段禁飞':'道路封闭'):(air?'逆风减速':'前方拥堵'))
}
function advance(dt){
 while(dt>0&&running){
  if(!active){active=route.shift();fraction=0}
  if(!active){running=false;finished=true;break}
  const a=nodes.get(active.from),b=nodes.get(active.to),period=duration(active.e),used=Math.min(dt,(1-fraction)*period);
  elapsed+=used;dt-=used;fraction+=used/period;travelled+=used/period*active.e.len;
  for(const k of ['x','y','z'])vehicle[k]=a[k]+(b[k]-a[k])*fraction;
  if(fraction>=.999999){
   trail.push(active);current=b.id;active=null;vehicle={...b};fraction=0;
   if(current===dest){running=false;finished=true;log('抵达目标，累计 '+Math.round(travelled)+' m，耗时 '+elapsed.toFixed(1)+' s');break}
   if(air){scan(b);dirty=true;if(route?.some(s=>unsafe(s.to)))plan('探测到山脊')}
   if(!fired&&$('auto').checked&&trail.length>=2&&route?.length>1){fired=true;intervene(mode===0?'jam':'block')}
  }
 }
}
scenarios.forEach(([name],i)=>{let btn=document.createElement('button');btn.textContent=name;btn.onclick=()=>selectScene(i);$('tabs').append(btn)});
for(const id of ['start','end'])$(id).onchange=()=>{
 if($('start').value===$('end').value)$(id==='start'?'end':'start').selectedIndex=(+$(id).value+1)%points.length;
 reset()
};
for(const id of ['algo','goal'])$(id).onchange=()=>finished?reset():plan('切换为'+$(id).value);
$('go').onclick=()=>{if(finished)reset();running=!running;renderStats()};
$('restart').onclick=reset;$('jam').onclick=()=>intervene('jam');$('block').onclick=()=>intervene('block');
$('clear').onclick=()=>{events.clear();if(!finished)plan('已解除干预');dirty=true};
$('home').onclick=resetView;$('up').onclick=()=>{resetView();angle=0;el=Math.PI/2};
$('follow').onclick=()=>{if(following)return resetView();following=true;zoom=2.1;panX=panY=0;dirty=true;$('follow').classList.add('active')};
$('plus').onclick=()=>scale(1.23);$('minus').onclick=()=>scale(.81);
$('save').onclick=()=>{
 const report={map:mode===3?sharedMaze:undefined,scene:scenarios[mode][1],simulation:true,algorithm:$('algo').value,objective:$('goal').value,origin:nodes.get(sourceNode),destination:nodes.get(dest),vehicle,elapsedSeconds:elapsed,travelledMeters:travelled,replans,events:[...events],records,completed:trail.map(s=>nodes.get(s.to)),remaining:[active,...route||[]].filter(Boolean).map(s=>nodes.get(s.to))};
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));link.download='Micromouse-3D-'+Date.now()+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
};
resize();selectScene(0);attachStudio();let last=0,ui=0;
function frame(t){
 if(W&&H&&t-last>=30){if(running)advance(Math.min(.1,(t-last)/1000)*parseInt($('speed').value));last=t;
 if(t-ui>140){renderStats();ui=t}draw(t)}
 requestAnimationFrame(frame)
}
requestAnimationFrame(frame);