// Tools share one temporary overlay group. They never clear route or studio layers.
const tools = {
  point: ['查地址', 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z'],
  distance: ['测距', 'M2 16 16 2l6 6L8 22Zm5-5 3 3m0-6 2 2m1-5 3 3'],
  area: ['测面积', 'M6 5h12M5 6v12M19 6v12M6 19h12M3 3h4v4H3zm14 0h4v4h-4zM3 17h4v4H3zm14 0h4v4h-4zM9 15l6-6'],
  district: ['行政区', 'm2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3Zm7-3v17m6-14v17'],
  weather: ['城市天气', 'M10 9a5 5 0 1 0-6 7M7 3v1M2 5l1 1M7 21a4 4 0 1 1 0-8 6 6 0 0 1 11-1 4.5 4.5 0 1 1 0 9Z'],
  view: ['三维视角', 'M12 2 2 7v10l10 5 10-5V7ZM2 7l10 5 10-5M12 12v10'],
  locate: ['我的位置', 'M12 2v4M12 18v4M2 12h4M18 12h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z']
};
const icon = path => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>';
const xy = p => {
  const pair = [p?.getLng?.() ?? p?.lng ?? p?.[0], p?.getLat?.() ?? p?.lat ?? p?.[1]];
  return pair.every(Number.isFinite) && Math.abs(pair[0])<=180 && Math.abs(pair[1])<=90 ? pair : null;
};
const metric = (n,area=false) => {
  const scale=area?1e6:1000, suffix=area?'²':'';
  return (n<scale?n.toFixed(1)+' m':(n/scale).toFixed(2)+' km')+suffix;
};

export function mountGeoTools({AMap,map,notice,centerStage,setEndpoint,getCity,getCenter,getPoints,onActivate}) {
  const root=document.getElementById('geo-tools');
  if(!root) return;
  root.innerHTML=`
    <button type="button" id="geo-open" aria-expanded="false" aria-controls="geo-panel">
      ${icon('M3 5h12m4 0h2M3 12h3m4 0h11M3 19h10m4 0h4M15 3h4v4h-4zM6 10h4v4H6zm7 7h4v4h-4z')}地图工具
    </button>
    <section id="geo-panel" hidden aria-labelledby="geo-title">
      <div class="geo-bar">
        <button type="button" id="geo-back" aria-label="返回地图工具">${icon('m14 6-6 6 6 6')}</button>
        <strong id="geo-title"></strong>
        <button type="button" id="geo-clear">清除</button>
        <button type="button" id="geo-close" aria-label="收起地图工具">${icon('m6 6 12 12M6 18 18 6')}</button>
      </div>
      <div id="geo-content"></div>
      <div id="geo-output" role="status" aria-live="polite"></div>
    </section>`;
  const $=id=>root.querySelector('#geo-'+id);
  const pane=$('panel'), body=$('content'), output=$('output');
  let mode='', serial=0, timer, overlays=[], points=[], finished=false;
  let syncView=null;
  const color='#d4521c';
  function line(text,tag='p',parent=output){
    const el=document.createElement(tag);
    el.textContent=text;
    parent.append(el);
    return el;
  }
  function message(text){
    output.replaceChildren();
    line(text);
  }
  function actions(parent,labels,act){
    const row=line('','div',parent);
    row.className='geo-row';
    labels.forEach((label,i)=>{
      const button=line(label,'button',row);
      button.type='button';
      button.onclick=()=>act(i);
    });
    return row.children;
  }
  function clearOverlays(){
    if(overlays.length)map.remove(overlays);
    overlays=[];
  }
  function showOverlays(set){
    clearOverlays();
    if(set.length){map.add(set);overlays=set;}
  }
  function cancel(){
    ++serial;
    clearTimeout(timer);
    output.removeAttribute('aria-busy');
  }
  // Never display raw SDK errors. They may contain the request URL or credentials.
  function request(plugin,run,apply,failure){
    cancel();
    const id=serial;
    output.setAttribute('aria-busy','true');
    message('正在查询…');
    const fail=()=>{
      if(id!==serial)return;
      cancel();output.replaceChildren();
      if(typeof failure==='function')failure();
      else message(failure);
    };
    const ready=()=>{
      if(id!==serial)return;
      try{
        run((ok,result)=>{
          if(id!==serial)return;
          if(!ok || !result) return fail();
          output.replaceChildren();
          try{apply(result);cancel();}catch{fail();}
        });
      }catch{fail();}
    };
    timer=setTimeout(fail,15000);
    try{
      if(AMap[plugin]) ready();
      else AMap.plugin('AMap.'+plugin,ready);
    }catch{fail();}
  }
  function addressResult(p,name,description){
    showOverlays([new AMap.Marker({
      position:p,anchor:'center',zIndex:145,bubble:true,
      content:'<div class="geo-marker"></div>'
    })]);
    line(name,'strong');
    line(p.map(v=>v.toFixed(6)).join(', '),'code');
    if(description)line(description);
    actions(output,['设为起点','设为终点'],i=>{
      pause();
      setEndpoint(i,p,name);
      notice(i?'已设置终点':'已设置起点',2000);
    });
  }
  function address(p){
    if(!p)return message('没有可用坐标，请在地图上点选。');
    clearOverlays();
    request('Geocoder',done=>{
      new AMap.Geocoder().getAddress(p,(status,result)=>{
        done(status==='complete',result?.regeocode?.formattedAddress);
      });
    },name=>addressResult(p,name),()=>addressResult(p,'地图选点','地址未返回，可按坐标设置起终点。'));
  }
  function addressForm(){
    const form=line('','form',body), input=line('','input',form);
    input.type='search';input.maxLength=100;input.required=true;
    input.placeholder='详细地址或经度, 纬度';
    input.setAttribute('aria-label','详细地址或高德经纬度');
    line('查询','button',form).type='submit';
    form.onsubmit=e=>{
      e.preventDefault();cancel();clearOverlays();
      const query=input.value.trim();
      if(!query)return message('请输入详细地址或高德经纬度。');
      const coords=query.match(/^([+-]?\d+(?:\.\d+)?)\s*[,，\s]\s*([+-]?\d+(?:\.\d+)?)$/);
      if(coords){
        const point=xy(coords.slice(1).map(Number));
        if(!point)return message('经纬度超出范围，请按经度在前、纬度在后的顺序输入。');
        map.setZoomAndCenter(17,point);
        address(point);return;
      }
      request('Geocoder',done=>{
        new AMap.Geocoder().getLocation(query,(status,result)=>{
          const places=result?.geocodes?.filter(p=>xy(p.location));
          done(status==='complete'&&places?.length,places);
        });
      },places=>{
        function choose(place){
          const p=xy(place.location);
          output.replaceChildren();
          map.setZoomAndCenter(17,p);
          addressResult(p,place.formattedAddress||query);
        }
        if(places.length===1)return choose(places[0]);
        line('选一个匹配地址');
        for(const place of places){
          const row=line(place.formattedAddress||query,'button');
          row.className='geo-place';row.onclick=()=>choose(place);
        }
      },'地址未匹配，请补全城市、街道和门牌号，或检查地理编码权限。');
    };
    form.oninput=()=>{cancel();clearOverlays();output.replaceChildren();};
    actions(body,['查中心','查起点','查终点'],i=>{
      const p=xy(i?getPoints()[i-1]?.xy:getCenter());
      if(i&&p)map.setZoomAndCenter(17,p);
      address(p);
    });
    message('也可点击地图查看地址。输入坐标请用高德 GCJ-02。');
  }
  function locate(){
    clearOverlays();
    request('Geolocation',done=>{
      const location=new AMap.Geolocation({enableHighAccuracy:true,timeout:10000,convert:true,
        showMarker:false,showCircle:false,panToLocation:false,zoomToAccuracy:false});
      location.getCurrentPosition((status,result)=>done(status==='complete'&&!!xy(result?.position),result));
    },result=>{
      const p=xy(result.position), coarse=result.location_type==='ip';
      map.setZoomAndCenter(coarse?12:16,p);
      addressResult(p,result.formattedAddress || (coarse?'IP 估算位置':'我的位置'),
        coarse?'IP 估算位置，仅供参考。':result.accuracy>0?'定位精度约 '+Math.round(result.accuracy)+' m':'定位精度未知');
    },'定位不可用，请检查浏览器定位权限或手动选点。');
  }
  function drawMeasure(){
    const area=mode==='area', n=points.length, ring=area&&n>=3;
    const style={path:points.slice(),strokeColor:color,strokeWeight:3,strokeOpacity:1,bubble:true,zIndex:130};
    try{
      const shapes=[];
      if(ring)shapes.push(new AMap.Polygon({...style,fillColor:color,fillOpacity:.16}));
      else if(n>=2)shapes.push(new AMap.Polyline(style));
      for(const position of points)shapes.push(new AMap.Marker({position,anchor:'center',bubble:true,
        zIndex:135,content:'<div class="geo-vertex"></div>'}));
      showOverlays(shapes);
      const path=ring?[...points,points[0]]:points.slice();
      const dist=n<2?0:AMap.GeometryUtil.distanceOfLine(path);
      const size=ring?Math.abs(AMap.GeometryUtil.ringArea(points.slice())):0;
      if(!Number.isFinite(dist)||!Number.isFinite(size))throw Error();
      output.replaceChildren();
      line(metric(area?size:dist,area),'b');
      line([n+' 个点',ring?'周长 '+metric(dist):'',finished?'已完成':area?'沿边界依次点选':'点击地图添加测点'].filter(Boolean).join(' · '));
      const [undo,finish]=actions(output,['撤销一点',finished?'继续绘制':'完成测量'],i=>{
        if(i) finished=!finished;
        else {points.pop();finished=false;}
        drawMeasure();
      });
      undo.disabled=!n;
      finish.disabled=area?!ring||!size:n<2;
    }catch{
      clearOverlays();
      message('测量工具不可用，请确认地图版本支持几何计算。');
    }
    map.setDefaultCursor(finished?'grab':'crosshair');
  }
  function district(name,level){
    clearOverlays();
    request('DistrictSearch',done=>{
      const search=new AMap.DistrictSearch({level,extensions:'all',subdistrict:0});
      search.search(name,(status,r)=>done(status==='complete'&&r?.districtList?.length,r?.districtList));
    },list=>{
      const choice=line('','select');
      choice.setAttribute('aria-label','选择行政区查询结果');
      list.forEach((r,i)=>choice.add(new Option(r.name+' · '+r.adcode,i)));
      const info=line('','div');
      choice.onchange=()=>{
        clearOverlays();info.replaceChildren();
        const current=list[choice.value];
        const rings=(current.boundaries||[]).filter(path=>path.length>=3);
        if(!rings.length){
          line('未返回边界，请试试完整区名或行政区代码。','p',info);
          if(xy(current.center))map.setZoomAndCenter(11,xy(current.center));
          return;
        }
        const [toggle]=actions(info,['显示边界'],()=>{
          if(overlays.length){clearOverlays();toggle.textContent='显示边界';return;}
          try{
            showOverlays(rings.map(path=>new AMap.Polygon({path,strokeColor:color,strokeWeight:2,
              fillColor:color,fillOpacity:.08,bubble:true,zIndex:48})));
            map.setFitView(overlays,false,[70,58,42,36],16);
            toggle.textContent='隐藏边界';
          }catch{message('无法绘制当前行政区边界。');}
        });
        toggle.click();
      };
      choice.onchange();
    },'未查到行政区，请检查区划级别、名称或高德服务权限。');
  }
  function weather(name,forecast){
    request('Weather',done=>{
      const api=new AMap.Weather();
      api[forecast?'getForecast':'getLive'](name,(err,r)=>done(!err,r));
    },data=>{
      line(data.city || name,'strong');
      if(forecast){
        if(!data.forecasts?.length)throw Error();
        for(const f of data.forecasts){
          line(f.date.slice(5)+'　'+f.dayWeather+'　'+f.nightTemp+'–'+f.dayTemp+' °C');
        }
      }else{
        if(data.temperature==null || !data.weather)throw Error();
        line(data.temperature+' °C  '+data.weather,'b');
        line([data.windDirection && data.windDirection+'风',data.windPower!=null&&data.windPower+' 级',
          data.humidity!=null&&'湿度 '+data.humidity+'%'].filter(Boolean).join(' · '));
      }
      if(data.reportTime)line('发布于 '+data.reportTime);
    },'暂未取得天气，请检查地区名称、配置与服务配额。');
  }
  function queryForm(){
    const districts=mode==='district';
    const form=line('','form',body);
    if(districts){
      const level=line('','select',form);
      level.name='level';level.setAttribute('aria-label','查询级别');
      level.add(new Option('城市','city'));level.add(new Option('区县','district'));level.add(new Option('省 / 直辖市','province'));
    }
    const input=line('','input',form);
    input.type='search';input.required=true;input.maxLength=48;
    input.placeholder=districts?'区名或行政区代码':'城市或行政区代码';
    input.setAttribute('aria-label',input.placeholder);
    input.value=getCity() || '';
    const submit=line(districts?'查询':'实况','button',form);
    submit.type='submit';
    if(!districts){
      const more=line('预报','button',form);
      more.type='submit'; more.value='forecast';
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if(!name)return message('请输入地区名称。');
      if(districts)district(name,form.elements.level.value);
      else weather(name,e.submitter?.value==='forecast');
    };
    form.oninput=()=>{cancel();clearOverlays();output.replaceChildren();};
  }
  function viewTools(){
    const controls=[];
    for(const [key,title,min,max] of [['Pitch','俯仰',0,80],['Rotation','旋转',-180,180]]){
      const get='get'+key,set='set'+key;
      if(!map[get]||!map[set])continue;
      const row=line(title,'label',body), input=line('','input',row), reading=line('','code',row);
      input.type='range';input.min=min;input.max=max;
      input.setAttribute('aria-label',title+'角度');
      input.oninput=()=>{map[set](input.valueAsNumber,true);reading.textContent=input.value+'°';};
      controls.push(()=>{
        const angle=Math.round(map[get]());
        input.value=angle>180?angle-360:angle;
        reading.textContent=input.value+'°';
      });
    }
    if(!controls.length)return message('当前地图不支持角度调整。');
    syncView=()=>controls.forEach(refresh=>refresh());
    syncView();
    actions(body,['正北俯视','斜视 55°'],i=>{
      map.setRotation?.(0,true);map.setPitch?.(i?55:0,true);syncView();
    });
  }
  function show(next){
    cancel();
    clearOverlays();points=[];finished=false;syncView=null;
    mode=next;
    body.replaceChildren();output.replaceChildren();
    $('open').hidden=!!mode;pane.hidden=!mode;
    $('open').setAttribute('aria-expanded',String(!!mode));
    map.setDefaultCursor(['point','distance','area'].includes(mode)?'crosshair':'grab');
    if(!mode)return;
    $('title').textContent=tools[mode]?.[0]||'地图工具';
    $('back').hidden=mode==='menu';
    $('clear').hidden=mode==='menu'||mode==='view';
    if(mode==='menu'){
      const grid=line('','div',body);
      grid.className='geo-grid';
      for(const [id,[name,path]] of Object.entries(tools)){
        const b=line(name,'button',grid);
        b.dataset.geo=id;
        b.insertAdjacentHTML('afterbegin',icon(path));
        b.onclick=()=>show(id);
      }
    }else if(mode==='point')addressForm();
    else if(mode==='locate'){
      line('仅在点击后通过高德获取本次位置，可能需要浏览器授权。','p',body);
      actions(body,['获取当前位置'],locate);
    }else if(mode==='area'||mode==='distance')drawMeasure();
    else if(mode==='view')viewTools();
    else queryForm();
  }
  function handleClick(e){
    const p=xy(e.lnglat);
    if(!p)return false;
    if(mode==='point'){address(p);return true;}
    if(!finished&&(mode==='distance'||mode==='area')){
      if(!points.length||points.at(-1).some((n,i)=>n!==p[i])){
        points.push(p);drawMeasure();
      }
      return true;
    }
    return false;
  }
  function pause(){if(mode)show('');}
  function escape(e){if(mode&&e.key==='Escape')pause();}
  function updateView(){syncView?.();}
  $('open').onclick=()=>{onActivate?.();show('menu');centerStage();};
  $('back').onclick=()=>show('menu');
  $('clear').onclick=()=>show(mode);
  $('close').onclick=()=>{pause();$('open').focus({preventScroll:true});};
  map.on('pitchchange',updateView);map.on('rotatechange',updateView);
  document.addEventListener('keydown',escape);
  return {handleClick,pause,destroy(){
    pause();
    map.off?.('pitchchange',updateView);map.off?.('rotatechange',updateView);
    document.removeEventListener('keydown',escape);
    root.replaceChildren();
  }};
}
