import {methods} from '../drone/site.js';
import {plot} from './plot.js';

const $=id=>document.getElementById(id);
const air=location.hash==='#flight';
const bridge='http://127.0.0.1:8766/';
const base=air?bridge+'mission/':'/api/device/';
const names={offline:'未连接',connecting:'连接中',idle:'待命',ready:'已就绪',uploading:'下发中',
  starting:'启动中',running:'执行中',pausing:'暂停中',paused:'暂停',resuming:'恢复中',
  aborted:'已中止',aborting:'中止中',stopped:'已停止',completed:'已完成',error:'异常'};
const actions={hello:'握手',upload:'路线下发',start:'启动',pause:'暂停',resume:'继续',stop:'急停'};
let status={},plan=null,attached=null,samples=[],airFrame=null,sourceLabel='',busy=false;
let pending=0, epoch=0, problem='', transportError='', draft=0;
const grids={}, presets={};
const stored=key=>{try{return JSON.parse(sessionStorage.getItem(key))}catch{return null}};
const set=(id,value)=>{$(id).textContent=value};
function notice(msg){set('note',msg)}
function error(msg=''){
  problem=msg;
  const text=problem||transportError||status.error||'';
  $('problem').hidden=!text; set('problem',text);
}
async function request(url,body,token){
  const headers={};
  if(body!==undefined)headers['Content-Type']='application/json';
  if(token)headers.Authorization='Bearer '+token;
  const r=await fetch(url,{method:body===undefined?'GET':'POST',headers,
    body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',
    signal:AbortSignal.timeout(url==='/api/drone/plan'?15000:body?8000:2500)});
  const result=await r.json();
  if(!r.ok)throw Error(result.error||'请求失败 '+r.status);
  return result;
}
const linked=()=>status.connected&&!transportError;
const liveAir=()=>air&&status.mode==='mavlink';
const same=()=>!!attached&&attached===status.mission_id;
const active=()=>['uploading','starting','running','paused','pausing','resuming','aborting'].includes(status.state)||status.execution_uncertain;
function redraw(){plot($('plot'),plan,air,same()?samples:[])}
function metric(label,v){
  const node=document.createElement('span'),b=document.createElement('b');
  node.textContent=label;b.textContent=v??'—';node.append(b);return node;
}
function showPlan(){
  const values=$('captions');
  values.replaceChildren();
  set('scene',plan?sourceLabel:'任务预览');
  const item=(num,label)=>{
    const s=document.createElement('span'),b=document.createElement('strong');
    b.textContent=num;s.append(b,' '+label);values.append(s);
  };
  if(!plan)item('—','待规划');
  else if(!air){
    item(plan.moves.length,'步');item((plan.moves.length*plan.cell_mm/1000).toFixed(2),'m');
    item(plan.start.join(',')+' → '+plan.goal.join(','),'行列');
  }else if(plan.waypoints){
    item(plan.waypoints.length,'航点');item('WGS84','相对 HOME 高度');
  }else{
    item(plan.length.toFixed(1),'m 航程');item(plan.path.length,'航点');
    item(plan.minClearance==null?'—':plan.minClearance.toFixed(1),'m 最小净空');
  }
  redraw();render();
}
function render(){
  const s=status,t=air?airFrame:s.telemetry,ok=linked(),can=ok&&(!air||s.enabled);
  const sim=air?s.mode==='demo':s.simulated;
  const title=air?({demo:'飞控桥 · 模拟',readonly:'飞控桥 · 只读',mavlink:'MAVLink · '+(s.firmware||'等待心跳')})[s.mode]:
    s.device+(sim?' · 模拟读数':'');
  set('source',transportError?'链路不可用':title&&s.mode?title:air?'本机飞控桥':'迷宫鼠网关');
  set('phase',transportError?'状态未知':s.state==='error'?'异常':ok?(names[s.state]||'查询中'):'未连接');
  $('phase').classList.toggle('on',!!ok);
  if(air){
    $('tokenField').hidden=!liveAir(); $('geo').hidden=!liveAir();$('airConfig').hidden=!!liveAir();
    $('preview').hidden=!!liveAir();
    set('airHint',!s.mode?'在「启动仿真桥.cmd」选择 4 开启任务演示。':
      s.mode==='readonly'?'当前为只读模式。任务演示请用启动器选项 4。':
      sim?'演示仅沿本地三维航线回放，不连接飞控。':'上传需飞控未解锁。启动需操作员先完成起飞。中止会请求飞控保持位置。');
  }else{
    $('connect').disabled=busy||!!s.pending;
    set('connect',s.connected?'断开连接':'连接设备');$('connect').classList.toggle('linked',!!s.connected);
    for(const id of ['mode','port','host','rescan'])$(id).disabled=!!s.connected||busy;
  }
  const lock=busy||active()||!!s.pending;
  for(const el of $('configure').querySelectorAll('input,select,button'))el.disabled=!!lock;
  $('upload').disabled=!!(lock||!can||!plan||(!air&&s.state==='error')||
    (air&&(liveAir()!==!!plan.waypoints||liveAir()&&s.armed!==false)));
  $('start').disabled=!!(busy||!can||!same()||s.state!=='ready'||(!air&&!t)||(liveAir()&&(!s.armed||!s.in_air)));
  $('pause').disabled=!!(busy||!can||!['running','paused'].includes(s.state));
  set('pause',s.state==='paused'?'继续':'暂停');
  // Keep stop independent of pending commands and of rendering the current plan.
  $('stop').disabled=air?!(s.enabled&&s.mission_id&&(active()||s.state==='ready')):!s.connected;
  $('save').disabled=!s.mission_id;
  const total=air?s.waypoint_count:s.steps,done=air?(s.reached_seq??-1)+1:t?.step??0;
  $('progress').style.width=(total?Math.min(100,done/total*100):0)+'%';
  const age=air?t?.age_s:s.age_s;
  set('fresh',(ok?'':'离线 · ')+(age==null||!t?'等待首帧':age.toFixed(2)+' s 前')+(sim?' · 模拟':''));
  const rows=air?[
    ['已到达 / 总航点',done+' / '+(total||0)],['本地位置 · 东 / 上 / 南 (m)',t?.position?.map(v=>v.toFixed(1)).join(' / ')],
    ['速度 · m/s',t?.velocity?Math.hypot(...t.velocity).toFixed(2):null],['电池 · V',t?.battery?.voltage_v?.toFixed(2)]
  ]:[
    ['进度 · 步',done+' / '+(total||0)],['编码器 · 左 / 右',t?.encoders?.join(' / ')],
    ['测距 · 左 / 前 / 右 (mm)',t?.ranges_mm?.join(' / ')],['姿态 · 横滚 / 俯仰 / 航向 (°)',t?.imu?.map(v=>+v.toFixed(1)).join(' / ')]
  ];
  if(!air&&t?.battery_v!=null)set('fresh',$('fresh').textContent+' · '+t.battery_v.toFixed(2)+' V');
  $('readings').replaceChildren(...rows.map(([k,v])=>{const d=document.createElement('div');d.append(metric(k,v));return d}));
  set('receipt',s.ack?(air?s.ack:'#'+s.ack.id+'　'+actions[s.ack.cmd]+(s.ack.ok?'已确认':'被拒绝')):'暂无指令回执');
  error(problem);
}

async function sync(){
  const ticket=++epoch;
  try{
    const [s,frame]=await Promise.all([request(base+'status'),air?request(bridge+'telemetry'):null]);
    if(ticket!==epoch)return;
    const wasLive=liveAir(),was=same(),changed=status.mission_id!==s.mission_id;
    status=s;airFrame=frame;transportError='';
    if(air){
      if(wasLive!==liveAir()){
        plan=null;attached=null;draft++;showPlan();
        if(!liveAir())await preview();
      }
      if(changed&&s.mission_id&&!same()&&(active()||s.state==='ready')){
        const saved=stored('ops.flight.sent');
        if(saved?.id===s.mission_id&&s.mode==='demo'){
          plan=saved.plan;attached=s.mission_id;sourceLabel=saved.title;samples=[];showPlan();
        }else{
          attached=null;samples=[];
          plan=null;showPlan();
          notice('现有任务来自其他会话。请核对飞控任务，当前页仍可暂停或中止。');
        }
      }
      if(same()&&s.mode==='demo'&&s.current_seq!=null&&frame.connected&&frame.position&&
         (!samples.length||samples.at(-1).position.some((v,i)=>v!==frame.position[i]))){
        samples.push({seq:s.current_seq,position:frame.position});if(samples.length>2048)samples.shift();
      }
    }else{
      if(s.connected&&s.mode!==$('mode').value){
        $('mode').value=s.mode;modeChanged();
      }
      if(changed&&s.mission_id&&s.connected&&!same()&&(active()||s.state==='ready')){
        const info=await request(base+'mission');
        if(ticket!==epoch||info.mission_id!==s.mission_id)return;
        plan=info.plan;attached=s.mission_id;samples=info.trajectory;
        sourceLabel='设备当前路线';showPlan();
        notice('已同步设备任务。重新规划后需再次下发。');
      }else if(same()&&s.telemetry?.position&&samples.at(-1)?.step!==s.telemetry.step){
        if((samples.at(-1)?.step??-1)+1===s.telemetry.step)samples.push(s.telemetry);
        else{
          const log=await request(base+'telemetry');
          if(ticket!==epoch||log.mission_id!==attached)return;
          samples=log.trajectory;
        }
      }
    }
    if(was||same())redraw();
  }catch(e){
    if(ticket!==epoch)return;
    transportError=air?'未收到飞控桥回复。请检查本机 8766 端口和仿真桥模式。':'无法读取设备状态，请检查 Python 主服务。';
  }
  render();
}
async function poll(){
  if(!busy)await sync();
  setTimeout(poll,linked()?400:2000);
}
function selectExtra(el,key,label,obj){
  const found=Array.from(el.options).find(o=>o.value===key);
  if(found)found.text=label;else el.add(new Option(label,key));
  el.value=key;
  if(obj)presets[key]=obj;
}
function invalidate(){
  draft++;attached=null;plan=null;samples=[];error();showPlan();
  notice('参数已更新，请重新规划并核对路线。');
}
function selectAir(){
  const p=presets[$('preset').value],v=p?.model||p;
  if(v){$('alt').value=v.cruiseAltitude;$('method').value=v.algorithm;$('clear').value=v.clearance}
}
function selectGrid(){
  const src=grids[$('gridSource').value];
  $('algo').querySelector('[value="provided"]')?.remove();
  if(src?.path)selectExtra($('algo'),'provided','工作台原路径 · '+src.algo);
  else if(src?.algo&&Array.from($('algo').options).some(o=>o.value===src.algo))$('algo').value=src.algo;
}
async function preview(){
  invalidate();
  const id=draft;
  try{
    let p;
    if(air){
      const preset=$('preset').value;
      p=await request('/api/drone/plan',{...(presets[preset]||{preset}),algorithm:$('method').value,
        cruiseAltitude:+$('alt').value,clearance:+$('clear').value});
      if(!p.found)throw Error(p.reason||'当前条件下没有可行航线。');
    }else{
      const src=grids[$('gridSource').value],a=$('algo').value;
      p=await request(base+'preview',{map:src.map,...(a==='provided'?{path:src.path}:{algo:a}),
        cell_mm:+$('cell').value,heading:$('heading').value});
    }
    if(id!==draft)return;
    plan=p;sourceLabel=$(air?'preset':'gridSource').selectedOptions[0].text;
    notice(air?'航线已计算。仅在任务演示模式下可直接下发本地路线。':'检查起点、朝向和格距。路线下发后需单独启动。');
  }catch(e){
    if(id===draft){notice('规划未通过。');error(e.message)}
  }finally{if(id===draft)showPlan()}
}
function modeChanged(){
  const mode=$('mode').value;
  $('serial').hidden=mode!=='serial';$('tcp').hidden=mode!=='tcp';
  set('mouseHint',{demo:'使用模拟设备回传进度与传感器读数。',serial:'使用支持本项目协议的开发板。请确认串口未被其他程序占用。',
    tcp:'仅用于隔离实验网。主机主动连接开发板，协议为明文。'}[mode]);
  if(mode==='serial')scan();
}
async function scan(){
  try{
    const r=await request(base+'ports');
    $('port').replaceChildren(...r.ports.map(p=>new Option(p.description||p.port,p.port)));
    if(!r.ports.length)$('port').add(new Option(r.serial_available?'未发现串口':'缺少 pyserial',''));
  }catch(e){error(e.message)}
}
function control(action){
  return async()=>{
    if(busy&&action!=='stop')return;
    const id=++pending;
    epoch++;busy=true;error();render();
    try{
      if(action==='stop')action=air?'abort':'stop';
      if(action==='connect'&&status.connected)action='disconnect';
      if(action==='pause'&&status.state==='paused')action='resume';
      let payload={mission_id:status.mission_id};
      if(action==='connect')payload={mode:$('mode').value,host:$('host').value.trim(),port:$('port').value};
      if(action==='upload'){
        if(!plan)throw Error('请先规划路线。');
        payload=air?(liveAir()?plan:{frame:'world',path:plan.path}):
          {map:plan.map,path:plan.path,cell_mm:plan.cell_mm,heading:plan.heading};
      }
      if(liveAir()&&!$('token').value)throw Error('请填写本机飞控桥的控制令牌。');
      if(liveAir()&&action==='upload'&&!confirm('此操作将覆盖飞控上的原任务。已核对 WGS84 航点与相对 HOME 高度，继续下发？'))return;
      if((liveAir()||!air&&!status.simulated)&&['start','resume'].includes(action)&&
        !confirm('将向已连接设备发送运动指令。已核对当前任务和现场状态，继续？'))return;
      const result=await request(base+action,payload,liveAir()?$('token').value:null);
      if(id!==pending)return;
      status=result;transportError='';
      if(action==='upload'){
        attached=result.mission_id;samples=[];
        if(air&&result.mode==='demo'){
          try{sessionStorage.setItem('ops.flight.sent',JSON.stringify({id:attached,plan,title:sourceLabel}))}catch{}
        }
      }
      const messages={connect:'已收到握手回执。请核对路线后下发。',disconnect:'设备已断开，保留最后一次回传记录。',
        upload:'请确认任务状态为「已就绪」后启动。',start:'已提交启动指令，请查看设备进度。',
        pause:'已请求暂停，请核对回执。',resume:'已请求继续，请核对回执。',
        stop:'设备已确认停止。重新执行前请复位并再次下发。',abort:'已请求中止，请核对飞控状态。'};
      notice(messages[action]);
    }catch(e){if(id===pending)error(e.message)}
    finally{if(id===pending){busy=false;render();await sync()}}
  };
}
function chooseFile(kind){
  const input=$('file');input.value='';
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    try{
      if(file.size>2000000)throw Error('文件上限为 2 MB。');
      const text=await file.text();
      if(kind==='map'){
        const map=await request('/api/parse',{text});
        grids.file={map};selectExtra($('gridSource'),'file',file.name);selectGrid();
      }else{
        const doc=JSON.parse(text.replace(/^\uFEFF/,''));
        if(kind==='geo'){
          if(doc.frame!=='WGS84_RELATIVE_ALT'||!Array.isArray(doc.waypoints)||doc.waypoints.length<2||doc.waypoints.length>512||
            doc.waypoints.some(p=>!p||![p.lat_deg,p.lon_deg,p.alt_rel_m].every(Number.isFinite)||
              Math.abs(p.lat_deg)>90||Math.abs(p.lon_deg)>180||p.alt_rel_m<2||p.alt_rel_m>120))
            throw Error('请检查 WGS84_RELATIVE_ALT 文件中的经纬度与高度。');
          invalidate();plan={frame:doc.frame,waypoints:doc.waypoints};sourceLabel=file.name;
          notice('请在地面站核对经纬度、高度与飞控标识。下发将覆盖机载任务。');showPlan();return;
        }
        if(!doc.model)throw Error('请使用三维环境建模导出的 JSON。');
        selectExtra($('preset'),'model',file.name,{model:doc.model});selectAir();
      }
      await preview();
    }catch(e){invalidate();error(e.message)}
  };
  input.click();
}
async function save(){
  try{
    const doc=air?{status,telemetry:airFrame,route:same()?plan:null,profile:same()?samples:[]}:
      await request(base+'telemetry');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
    a.download=(air?'flight-':'robot-')+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }catch(e){error(e.message)}
}
async function init(){
  if(window.MICROMOUSE_STATIC){
    set('source','在线静态版');set('phase','设备接入需本地服务');
    set('scene','下载源码后在本机连接设备');
    document.querySelectorAll('button,input,select').forEach(e=>e.disabled=true);
    const box=document.createElement('p');box.style.cssText='padding:20px;background:#fff5e8;line-height:1.8';
    box.innerHTML='此页保留完整设备界面。USB、Wi-Fi 设备和本机模拟器需要 Python 服务。<a href="../online.html">查看本地启动步骤与功能说明 ↗</a>；浏览器仿真请进入 <a href="../drone/">无人机巡检台</a> 或 <a href="../index.html#planner">迷宫工作台</a>。';
    document.querySelector('main').prepend(box);return;
  }

  for(const id of ['airLink','airConfig'])$(id).hidden=!air;
  for(const id of ['mouseLink','gridConfig'])$(id).hidden=air;
  $(air?'flightTab':'groundTab').className='active';
  if(air)$('docs').href='../docs/FLIGHT_LINK.md';
  set('plotLabel',air?'ALTITUDE　/　高度剖面':'MAZE　/　二维网格');
  set('stop',air?'中止':'急停');
  for(const action of ['connect','upload','start','pause','stop'])$(action).onclick=()=>control(action)();
  $('gridSource').onchange=()=>{selectGrid();preview()};
  $('preset').onchange=()=>{selectAir();preview()};
  for(const key of ['algo','heading','method','clear'])$(key).onchange=preview;
  for(const key of ['alt','cell']){$(key).oninput=invalidate;$(key).onchange=preview}
  $('mode').onchange=modeChanged;$('rescan').onclick=scan;$('preview').onclick=preview;
  for(const key of ['map','model','geo'])$(key+'File').onclick=()=>chooseFile(key);
  $('probe').onclick=()=>{error();sync()};$('save').onclick=save;
  window.addEventListener('hashchange',()=>location.reload());
  new ResizeObserver(redraw).observe($('plot'));
  if(air){
    for(const [key,[name]] of Object.entries(methods))$('method').add(new Option(name,key));
    $('method').value='euclidean';
    const studio=stored('micromouse.spatial.model.v1'),campus=stored('ops.campus');
    if(studio){$('preset').add(new Option('本次建模 · '+studio.name,'studio'));presets.studio={model:studio}}
    if(campus){selectExtra($('preset'),'campusFromLab','巡检台当前航点',campus);selectAir()}
  }else{
    modeChanged();grids.standard={map:window.ARENA_DATA.map};
    const incoming=stored('ops.robot');
    if(incoming?.map){
      grids.work=incoming;selectExtra($('gridSource'),'work','工作台 · '+incoming.name);selectGrid();
    }
    try{
      const text=await (await fetch('../examples/example_6x7.txt')).text();
      grids.example={map:await request('/api/parse',{text})};
    }catch{ $('gridSource').options[0].disabled=true;if(!incoming)$('gridSource').value='standard' }
  }
  await sync();
  if(!same()&&!active()&&!liveAir()&&!(air&&status.state==='ready'))await preview();
  if(liveAir())notice('请先核对飞控标识与任务文件。');
  poll();
}
init().catch(e=>error(e.message));
