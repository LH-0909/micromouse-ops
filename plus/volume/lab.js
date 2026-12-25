import {solve,coords,index,validate,strategies} from './search.js';
import {terraces,gates,lift,blank} from './maps.js';
import {VolumeView} from './view.js?v=xyz2';
const $=id=>document.getElementById(id);
const view=new VolumeView($('space'));
let map,base,imported,choice='terraces',brush='0',rows=[],undo=[],race=false;
let progress=0,max=0,frame=0,last,toastTimer,drawing=false;
const rate=()=>Number($('speed').value);
const alg=()=>$('algo').value;
const name=k=>strategies[k][0];
const post=(type,fields={})=>{if(parent!==window)parent.postMessage({type,...fields},location.origin)};
function setTone(light){
  view.light=light;
  document.documentElement.dataset.tone=light?'light':'dark';
  $('tone').textContent=light?'☾ 深色':'☀ 浅色';
  post('volume:tone',{light});
  if(map){view.invalidate();slice();render()}
}
$('tone').onclick=()=>{
  setTone(!view.light);
  try{sessionStorage.setItem('volume-tone',document.documentElement.dataset.tone)}catch{}
};
let light=true;
try{light=sessionStorage.getItem('volume-tone')!=='dark'}catch{}
setTone(light);
const fmt=x=>Number(x.toFixed(2)).toString();
const explain={
  terraces:'三座平台由四条竖井连接。沿焦橙色路径升降，穿过不同高度的迷宫。',
  gates:'越过第一道高墙，下降穿过悬空障碍，再爬升越过末端屏障。',
  lift:'当前二维迷宫作为底层，墙高两格，上方两层可越障。保留起终点及地面代价。',
  blank:'六层自由空间。使用逐层编辑，设置墙体、代价和任意高度的起终点。',
  imported:'已载入三维地图，修改起终点或障碍可重新规划。'
};
for(const [k,[label]] of Object.entries(strategies))$('algo').add(new Option(label,k));
function notify(msg){
  clearTimeout(toastTimer);$('message').textContent=msg;$('message').hidden=false;
  toastTimer=setTimeout(()=>$('message').hidden=true,3200);
}
function pause(){cancelAnimationFrame(frame);frame=0}
function stat(id,value,unit=''){
  $(id).textContent=value;
  if(unit){const el=document.createElement('small');el.textContent=' '+unit;$(id).append(el)}
}
function show(r){
  stat('length',r.found?fmt(r.length):'—','格');
  stat('vertical',r.found?r.vertical:'—','格');
  stat('nodes',r.expanded.length);
  stat('time',r.ms.toFixed(2),'ms');
  $('status').textContent=r.found?'已找到路径':'无可行路径';
  $('status').classList.toggle('fail',!r.found);
  $('cost').textContent=!r.found?'检查封闭墙体与相邻层之间的连接。':r.key==='cost'?'累计地形代价 '+fmt(r.cost):r.key==='theta'?r.path.length-1+' 条直线段 · 欧氏距离':r.path.length-1+' 步 · 六邻域移动';
}
function render(){
  view.runs=rows;view.progress=progress;view.search=$('seen').checked;view.draw();
  const r=rows[0],i=Math.floor(progress);
  $('timeline').value=i;$('position').textContent=i+' / '+max;
  $('play').textContent=frame?'暂停':progress>=max?'重播':'继续';
  $('phase').textContent=progress>=max?(race?'竞速结束':r.found?'路径完成':'无通路'):race?'同步搜索':i<r.expanded.length?'节点扩展':'路径回放';
  let id=i<=r.expanded.length?r.expanded[i-1]:r.path[i-r.expanded.length];
  $('cursor').textContent=i===max||!id&&id!==0?'拖动旋转 · 滚轮缩放':'X Y Z　'+coords(map,id).join(' / ');
  if(race)rows.forEach((q,k)=>{
    $('runners').children[k].style.color=view.colors[k];
    $('runners').children[k].textContent=name(q.key)+'　'+Math.min(i,q.expanded.length)+' / '+q.expanded.length+(i>=q.expanded.length?(q.found?' ✓':' ×'):'');
  });
}
function tick(now){
  const r=rows[0],speed=!race&&progress>=r.expanded.length?Math.max(4,r.path.length/3):Math.max(6,(race?max:r.expanded.length)/6);
  const prev=progress;
  progress=Math.min(max,progress+Math.max(0,Math.min(.1,(now-last)/1000))*speed*rate());last=now;
  if(!race&&prev<r.expanded.length&&progress>r.expanded.length)progress=r.expanded.length;
  frame=progress>=max?0:requestAnimationFrame(tick);render();
}
function play(){
  pause();if(progress>=max)progress=0;
  last=performance.now();frame=requestAnimationFrame(tick);render();
}
function blockingPoint(r){
  if(!r.found||r.path.length<2)return null;
  if(r.path.length>2)return r.path[Math.floor(r.path.length/2)];
  const a=coords(map,map.start),b=coords(map,map.goal);
  const mid=index(map,...a.map((v,i)=>Math.round((v+b[i])/2)));
  if(mid===map.start||mid===map.goal||map.cells[mid]<=0)return null;
  return mid;
}
function compute(animate=false,multi=false){
  clearTimeout(toastTimer);$('message').hidden=true;
  pause();race=multi;
  const keys=multi?['manhattan','euclidean','dijkstra','bfs']:[alg()];
  rows=keys.map(k=>solve(map,k));
  $('race').setAttribute('aria-pressed',race);
  $('runners').replaceChildren();$('runners').hidden=!race;
  if(race)rows.forEach((r,k)=>{
    const b=document.createElement('button');
    b.onclick=()=>choose(r.key);$('runners').append(b);
  });
  const r=rows[0];
  $('algo').value=r.key;
  if(multi)post('volume:algorithm',{key:r.key});
  $('explain').textContent=multi?'按相同扩展次数推进，点击图中算法查看单独路径。':strategies[r.key][1];
  $('start').textContent=coords(map,map.start).join(', ');
  $('goal').textContent=coords(map,map.goal).join(', ');
  $('dims').textContent=[map.x,map.y,map.z].join(' × ');
  $('block').disabled=blockingPoint(r)===null;
  $('undo').disabled=!undo.length;
  show(r);
  if(race){
    $('status').textContent='四算法';
    $('cost').textContent='指标显示 A* 曼哈顿结果，各算法扩展数见图中。';
  }
  max=Math.max(...rows.map(q=>q.expanded.length+Math.max(0,q.path.length-1)));
  $('timeline').max=max;progress=animate?0:max;
  view.set(map);slice();render();
  if(animate)play();
}
function choose(key,animate=false){
  $('algo').value=key;post('volume:algorithm',{key});compute(animate);
}
function reset(key){
  try{
    const next=key==='imported'?structuredClone(imported):key==='lift'?lift(base):({terraces,gates,blank})[key]();
    map=next;choice=key;undo=[];
    $('desc').textContent=explain[key];$('layer').max=map.z-1;$('layer').value=coords(map,map.start)[2];
    view.fit();compute();
    return true;
  }catch(e){notify(e.message);return false}
  finally{$('preset').value=choice}
}
function snapshot(){
  if(undo.length>=50)undo.shift();
  undo.push(structuredClone(map));
}
function edit(open){
  $('editor').hidden=!open;$('edit').setAttribute('aria-pressed',open);
  slice();if(open&&innerWidth<=780)$('editor').scrollIntoView({block:'nearest'})
}
function slice(){
  const z=+$('layer').value;
  $('height').textContent='Z = '+z+' / '+(map.z-1);
  $('up').disabled=z>=map.z-1;$('down').disabled=!z;
  const plane=$('editor').hidden?null:z;
  if(view.plane!==plane){view.plane=plane;$('xyz').textContent='X →　Y ↓　Z '+z;view.invalidate()}
  if(plane===null)return;
  const canvas=$('slice'),c=canvas.getContext('2d');
  canvas.width=map.x*24;canvas.height=map.y*24;
  canvas.style.maxWidth=Math.min(360,Math.round(310*map.x/map.y))+'px';
  c.fillStyle=view.light?'#dddad6':'#4d4a46';c.fillRect(0,0,canvas.width,canvas.height);
  const r=rows[0],route=new Set(r.path);
  const terrain=view.light?['#f6f3ee','#736e69','#fffdfa','#f0ba90']:['#110e0a','#96938f','#3d3a36','#783910'];
  for(let y=0;y<map.y;y++)for(let x=0;x<map.x;x++){
    const i=index(map,x,y,z),v=map.cells[i];
    const terminal=i===map.start||i===map.goal;
    c.fillStyle=i===map.start?'#171513':i===map.goal?'#bf410b':terrain[v<0?0:v===0?1:v>1?3:2];
    c.fillRect(x*24+1,y*24+1,22,22);
    if(terminal){
      c.fillStyle='#fffaf3';c.textAlign='center';c.textBaseline='middle';c.font='bold 16px monospace';
      c.fillText(i===map.start?'S':'G',x*24+12,y*24+12);
    }else if(route.has(i)){
      c.fillStyle=view.light?'#ad3909':'#ff9c60';
      c.beginPath();c.arc(x*24+12,y*24+12,5,0,Math.PI*2);c.fill();
    }
  }
}
function paint(e){
  const b=$('slice').getBoundingClientRect(),x=Math.floor((e.clientX-b.left)*map.x/b.width),y=Math.floor((e.clientY-b.top)*map.y/b.height),z=+$('layer').value;
  const id=index(map,x,y,z);if(id<0)return;
  $('xyz').textContent='X '+x+'　Y '+y+'　Z '+z;
  if(!drawing)return;
  if(brush==='start'||brush==='goal'){
    if(id===map[brush==='start'?'goal':'start'])return;
    map[brush]=id;map.cells[id]=1;drawing=false;
  }else{
    if(id===map.start||id===map.goal||map.cells[id]===+brush)return;
    map.cells[id]=+brush;
  }
  compute();
}
$('slice').onpointerdown=e=>{snapshot();drawing=true;$('slice').setPointerCapture(e.pointerId);paint(e)};
$('slice').onpointermove=paint;
$('slice').onlostpointercapture=()=>drawing=false;
$('layer').oninput=slice;
$('up').onclick=()=>{$('layer').stepUp();slice()};
$('down').onclick=()=>{$('layer').stepDown();slice()};
for(const b of document.querySelectorAll('[data-brush]'))b.onclick=()=>{
  brush=b.dataset.brush;
  for(const el of document.querySelectorAll('[data-brush]'))el.setAttribute('aria-pressed',el===b);
};
$('edit').onclick=()=>edit($('editor').hidden);
$('done').onclick=()=>edit(false);
$('undo').onclick=()=>{if(undo.length){map=undo.pop();compute()}};
$('preset').onchange=()=>reset($('preset').value);
$('restore').onclick=()=>reset(choice);
$('swap').onclick=()=>{snapshot();[map.start,map.goal]=[map.goal,map.start];compute()};
$('block').onclick=()=>{
  const id=blockingPoint(rows[0]);if(id===null)return;
  snapshot();map.cells[id]=0;$('layer').value=coords(map,id)[2];compute();
  notify('已封闭 ('+coords(map,id).join(', ')+')　'+(rows[0].found?'新路径 '+fmt(rows[0].length)+' 格':'已无通路')+' · 逐层编辑可撤销');
};
$('algo').onchange=()=>choose(alg());
$('run').onclick=()=>{compute(true);$('space').scrollIntoView({block:'nearest'})};
$('race').onclick=()=>{compute(true,true);$('space').scrollIntoView({block:'nearest'})};
$('play').onclick=()=>{if(frame){pause();render()}else play()};
$('step').onclick=()=>{pause();progress=progress>=max?1:Math.floor(progress)+1;render()};
$('timeline').oninput=()=>{pause();progress=+$('timeline').value;render()};
$('seen').onchange=render;
$('fit').onclick=()=>view.fit();$('top').onclick=()=>view.fit(true);
for(const [id,prop] of [['expand','spread'],['ghost','ghost']])$(id).onclick=()=>{
  view[prop]=!view[prop];$(id).setAttribute('aria-pressed',view[prop]);view.invalidate();
};
$('two').onclick=()=>{pause();post('volume:flat')};
function download(filename,data){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type:filename.endsWith('json')?'application/json':'text/csv;charset=utf-8'}));
  a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1200);
}
$('save').onclick=()=>download('Micromouse-XYZ.json',JSON.stringify({format:'micromouse-volume-1',map,
  results:rows.map(r=>({algorithm:r.key,found:r.found,expanded:r.expanded.length,length:r.length,vertical:r.vertical,cost:r.cost,path:r.path.map(i=>coords(map,i))}))}));
$('load').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  const file=$('file').files[0];if(!file)return;
  try{
    if(file.size>3000000)throw Error('文件过大');
    const data=JSON.parse(await file.text());
    const {x,y,z,cells,start,goal}=validate(data.map);
    imported={x,y,z,cells,start,goal};$('preset').querySelector('[value=imported]').hidden=false;reset('imported');
  }catch{notify('请导入有效的三维地图 JSON，最大 3 MB。')}
  $('file').value='';
};
$('compare').onclick=()=>{
  pause();render();const results=Object.keys(strategies).map(k=>solve(map,k));
  $('table').innerHTML='<div><span>算法</span><span>长度</span><span>升降</span><span>扩展</span><span>毫秒</span></div>';
  for(const r of results){
    const b=document.createElement('button');
    for(const v of [name(r.key),r.found?fmt(r.length):'无解',r.vertical,r.expanded.length,r.ms.toFixed(2)]){
      const span=document.createElement('span');span.textContent=v;b.append(span)
    }
    b.setAttribute('aria-pressed',r.key===alg());b.onclick=()=>{$('comparison').close();choose(r.key)};
    $('table').append(b);
  }
  $('csv').onclick=()=>download('Micromouse-XYZ.csv','\ufeff算法,可达,三维长度,升降,代价,扩展,耗时_ms\r\n'+results.map(r=>[name(r.key),r.found,r.length,r.vertical,r.cost,r.expanded.length,r.ms].join(',')).join('\r\n'));
  $('comparison').showModal();
};
$('close').onclick=()=>$('comparison').close();
window.addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==parent)return;
  const msg=e.data;
  if(msg?.type==='volume:pause'){pause();render();return}
  if(msg?.type!=='volume:show')return;
  post('volume:tone',{light:view.light});
  const changed=JSON.stringify(base)!==JSON.stringify(msg.map);
  base=msg.map;
  if(changed&&choice==='lift')reset('lift');
  if(msg.key&&Object.hasOwn(strategies,msg.key)&&msg.key!==alg())choose(msg.key);
  if(msg.mode==='editor'&&(choice==='lift'||reset('lift')))edit(true)
  else if(msg.mode==='race'){edit(false);compute(true,true)}
  view.resize();
});
if(parent===window){$('two').onclick=()=>location.href='../arena-workbench.html?flat=1#planner';$('preset').querySelector('[value=lift]').disabled=true}
reset('terraces');
post('volume:ready');
