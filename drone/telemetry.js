const triplet=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const status={waiting_heartbeat:'等待飞控心跳',waiting_position:'等待本地位置',
  stale_position:'位置数据已过期',stale_heartbeat:'飞控心跳超时',error:'桥接服务异常'};

export function bridgeOrigin(input) {
  let url;
  try {url=new URL(input);} catch {throw Error('请输入完整的本机 HTTP 地址');}
  if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.protocol!=='http:' ||
    url.username || url.password || url.pathname!=='/' || url.search || url.hash) {
    throw Error('请使用本机 HTTP 地址和端口，例如 http://127.0.0.1:8766');
  }
  return url.origin;
}

export function decode(data) {
  if(data?.connected!==true || !triplet(data.position) || !Number.isFinite(data.age_s) || data.age_s<0 || data.age_s>3) {
    const reason=data?.status;
    return {live:false, label:'LINK STALE', message:typeof reason==='string' && Object.hasOwn(status,reason)?status[reason]:'暂无有效遥测'};
  }
  const demo=data.source==='demo';
  const label=demo?'BRIDGE DEMO':(['PX4','ArduPilot'].includes(data.firmware)?data.firmware:'MAVLink');
  const battery=data.battery?.remaining_pct;
  return {live:true, demo, label, position:data.position, velocity:triplet(data.velocity)?data.velocity:null,
    heading:Number.isFinite(data.attitude?.yaw)?-data.attitude.yaw:null,
    pitch:Number.isFinite(data.attitude?.pitch)?data.attitude.pitch:0,
    roll:Number.isFinite(data.attitude?.roll)?data.attitude.roll:0,
    battery:Number.isFinite(battery)&&battery>=0&&battery<=100?battery:null,
    message:label+' · '+(demo?'桥接演示':'只读遥测')+' · 数据延迟 '+data.age_s.toFixed(2)+' s'};
}

// A single request at a time. A late response must never overwrite a new session.
export function subscribe(origin, notify) {
  const session=new AbortController();
  async function poll(){
    try {
      const r=await fetch(origin+'/telemetry',{cache:'no-store',credentials:'omit',redirect:'error',
        signal:AbortSignal.any([session.signal,AbortSignal.timeout(1600)])});
      if(!r.ok) throw Error();
      const result=decode(await r.json());
      if(!session.signal.aborted) notify(result);
    } catch {
      if(!session.signal.aborted) notify({live:false,label:'LINK LOST',message:'无法连接，请检查遥测桥地址和运行状态'});
    }
    if(!session.signal.aborted) timer=setTimeout(poll,250);
  }
  let timer;
  poll();
  return ()=>{session.abort();clearTimeout(timer);};
}
