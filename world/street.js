const $=id=>document.getElementById(id);
let photos=[],bound,revision,marks=[];
let enabled=false,service,pano,previous,stamp=0,seq=0,loading=false;
function status(msg){
  $('streetStatus').hidden=!msg;$('streetStatus').textContent=msg;
}
export function stopStreet(){
  for(const blob of photos)URL.revokeObjectURL(blob);
  photos=[];marks=[];$('scenePhoto').hidden=true;$('scenePhoto').removeAttribute('src');
  seq++;enabled=false;loading=false;previous=null;
  $('street').hidden=true;status('');$('pano').textContent='实拍街景';
}
export function streetMode(current){
  if(enabled||photos.length)return stopStreet();
  $('panodlg').showModal();
  $('frames').value='';
  $('frames').onchange=()=>{
    const files=[...$('frames').files].filter(f=>/^image\/(jpeg|png|webp)$/.test(f.type)).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
    const metre=f=>Number(f.name.match(/^(\d+(?:\.\d+)?)\s*(?:m|米)(?:[._ -]|$)/i)?.[1]);
    if(files.length&&files.every(f=>Number.isFinite(metre(f)))){
      files.sort((a,b)=>metre(a)-metre(b));marks=files.map(metre);
    }
    photos=files.map(f=>URL.createObjectURL(f));
    if(!photos.length)return;
    bound=current();revision=bound.replans;$('pano').textContent='退出实拍';
    $('panodlg').close();updateStreet(bound);
  };
  $('cancelPano').onclick=()=>$('panodlg').close();
  $('connectPano').onclick=async()=>{
    const key=$('ak').value.trim();
    if(!key&&!window.BMap)return $('ak').focus();
    $('ak').value='';$('panodlg').close();status('正在连接全景服务…');
    const id=++seq;
    try{
      if(!window.BMap)await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        const timer=setTimeout(reject,16000);
        window.onCampusStreet=()=>{clearTimeout(timer);resolve()};
        script.onerror=reject;
        script.src='https://api.map.baidu.com/api?v=3.0&ak='+encodeURIComponent(key)+'&callback=onCampusStreet';
        document.head.appendChild(script);
      });
      if(id!==seq)return;
      service=new BMap.PanoramaService();enabled=true;
      $('pano').textContent='退出街景';updateStreet(current());
    }catch{stopStreet();status('未连接全景，请检查网络和百度浏览器端 AK')}
  };
}
export function updateStreet(t){
  if(photos.length){
    if(t!==bound||revision!==t.replans){stopStreet();return}
    const progress=t.travelled/Math.max(.001,t.travelled+t.rest);
    let i=Math.round((photos.length-1)*progress);
    if(marks.length){
      let left=0,right=marks.length;
      while(left<right){const mid=(left+right)>>1;if(marks[mid]<=t.travelled)left=mid+1;else right=mid}
      i=left-1;
      if(i<0||t.travelled-marks[i]>35){
        $('scenePhoto').hidden=true;status('当前里程没有近距离照片 · 路线地图');return;
      }
    }
    $('scenePhoto').hidden=false;
    if($('scenePhoto').src!==photos[i])$('scenePhoto').src=photos[i];
    status('本地实拍 · '+(i+1)+' / '+photos.length+(marks.length?' · '+marks[i]+' m':''));return;
  }
  if(!enabled||!t||t.g.scene!==3||loading)return;
  const {x,y}=t.pos,now=performance.now();
  if(previous&&((Math.hypot(x-previous.x,y-previous.y)<14&&!t.finished)||now-stamp<1500))return;
  previous={x,y};stamp=now;loading=true;
  const id=++seq;
  const miss=msg=>{
    if(id!==seq)return;
    loading=false;$('street').hidden=true;status(msg+' · 路线地图');
  };
  const timer=setTimeout(()=>{miss('街景查询超时');if(seq===id)seq++},9000);
  const next=t.ahead.find(n=>Math.hypot(n.x-x,n.y-y)>4);
  const heading=next?(360+Math.atan2(next.x-x,y-next.y)*180/Math.PI)%360:0;
  const wgs=new BMap.Point(121.551+x/86770,38.869-y/111050);
  new BMap.Convertor().translate([wgs],1,5,res=>{
    if(seq!==id)return;
    if(res.status!==0||!res.points?.length){clearTimeout(timer);return miss('位置转换失败')}
    const p=res.points[0];
    service.getPanoramaByLocation(p,data=>{
      if(seq!==id)return;
      clearTimeout(timer);
      const q=data?.position;
      if(!data?.id||!q||Math.hypot((q.lng-p.lng)*86770,(q.lat-p.lat)*111050)>28)return miss('附近无匹配的实拍点');
      $('street').hidden=false;
      pano??=new BMap.Panorama('street');
      pano.setId(data.id);pano.setPov({heading,pitch:0});
      loading=false;status('百度实拍全景 · 按采集点切换');
    });
  });
}
