import {requestTransit,renderTransit} from './transit.js';
import {parseDrivingDetail,drawDrivingDetail} from './traffic-detail.js';
import {bindAtlas} from '../studio/atlas.js';
import {mountGeoTools} from './geo-tools.js';
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const presets = {
    dlou: [['大连海洋大学文夫图书馆', 121.5538865, 38.8686434], ['大连海洋大学行政楼', 121.5577620, 38.8675330]],
    sh: [['陆家嘴环路', 121.4991, 31.2392], ['世纪大道站附近', 121.5279, 31.2286]],
    bj: [['国贸桥附近', 116.4601, 39.9086], ['朝阳公园南门附近', 116.4781, 39.9335]],
    sz: [['市民中心附近', 114.0579, 22.5423], ['会展中心附近', 114.0591, 22.5324]],
    cq: [['上新街附近', 106.5965, 29.5532], ['南山植物园附近', 106.6348, 29.5612]]
  };
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  const mobile = matchMedia('(max-width: 720px)');
  const state = {
    mode: document.querySelector('.modes [aria-pressed=true]')?.dataset.mode || 'Driving', points: [], picking: -1, pins: [], serial: 0, refresh: 0, notice: 0,
    terrain: false, satellite: false, routes: [], current: null, car: null, line: null,
    playing: false, position: 0, animation: 0, queryTimer: 0
  };
  let AMap, map, normal, aerial, traffic, layer, reference, snapshot, pair, chosen, localGraph;
  const closures=new Set();
  let geoTools,atlas,roadView,waypoints=[],segments=[];
  const city=()=>({dlou:'大连',bj:'北京',sz:'深圳',sh:'上海',cq:'重庆'})[$('scene').value];
  const canStop=()=>state.mode==='Driving'&&$('engine').value!=='maze';
  const routeStops=()=>canStop()?waypoints:[];
  const pairOf=pt=>[Number(pt?.getLng?.()??pt?.lng??pt?.[0]),Number(pt?.getLat?.()??pt?.lat??pt?.[1])];
  const center=()=>map?.getCenter?pairOf(map.getCenter()):state.points[0].xy;
  function setEndpoint(index,xy,name){
    if(index!==0&&index!==1||!Array.isArray(xy)||!xy.every(Number.isFinite))return;
    state.points[index]={label:name||coordinate(xy),xy:[...xy]};clearPlan();drawPins();
  }
  function updateStops(){
    $('transit-options').hidden=state.mode!=='Transfer'||$('engine').value==='maze';
    const list=$('waypoint-list');
    list.replaceChildren();
    $('add-waypoint').hidden=!canStop();
    $('add-waypoint').disabled=!map||waypoints.length>=12;
    if(!canStop())return;
    waypoints.forEach(({xy,label},i)=>{
      const row=document.createElement('div'),pt=document.createElement('button');
      pt.textContent=(i+1)+' · '+label;pt.title='查看途经点 '+(i+1);
      pt.onclick=()=>map.setZoomAndCenter(17,xy);
      row.append(pt);
      for(const [name,delta,glyph] of [['上移',-1,'↑'],['下移',1,'↓'],['移除',0,'×']]){
        const b=document.createElement('button');
        b.textContent=glyph;b.setAttribute('aria-label',name+'途经点 '+(i+1));b.disabled=i+delta<0||i+delta>=waypoints.length;
        b.onclick=()=>{
          const p=waypoints.splice(i,1)[0];if(delta)waypoints.splice(i+delta,0,p);
          clearPlan();drawPins();
        };
        row.append(b);
      }
      list.append(row);
    });
  }
  function addStop(xy,label){
    if(!canStop()||waypoints.length>=12)return notice('驾车与巡航共享最多 12 个途经点。',3000);
    waypoints.push({xy,label:label||coordinate(xy)});clearPlan();drawPins();
  }
  $('add-waypoint').onclick=()=>pick(2);
  let chase=false,poiSerial=0,night=false;
  if($('night'))$('night').onclick=()=>{
    if(!map?.setMapStyle)return notice('当前地图版本不支持切换主题',2500);
    if(state.satellite&&night){setView(false);return}
    setView(false);night=!night;
    map.setMapStyle('amap://styles/'+(night?'darkblue':'normal'));
    pressed('night',night);
  };
  if($('chase'))$('chase').onclick=()=>{chase=!chase;pressed('chase',chase);if(chase&&state.current)place(state.position)};
  function flowNote(){
    if(!$('reset-flow'))return;
    $('reset-flow').disabled=!snapshot;
    $('flow-note').textContent=snapshot?.warning||(snapshot?snapshot.stamp+' · '+Object.keys(snapshot.weights).length+' 个方向段匹配，'+Object.values(snapshot.weights).filter(x=>x<.999).length+' 个减速。黄橙虚线为减速，红叉为封闭。':'静态车速 · 尚未同步路况');
  }
  let campusGraphPromise = null, activeOwnResult = null, ownController = null, ownRequest = 0;
  const ownBlocked = new Set();
  const OWN_NAMES = { astar: 'A*', dijkstra: 'Dijkstra', bfs: 'BFS', dfs: 'DFS' };

  function feedback(message, warn = false) {
    $('feedback').textContent = message;
    $('feedback').classList.toggle('warn', warn);
  }
  function notice(message = '', duration = 0) {
    clearTimeout(state.notice);
    $('notice').textContent = message;
    $('notice').hidden = !message;
    if (duration) state.notice = setTimeout(() => notice(), duration);
  }
  function centerStage() {
    if (mobile.matches) $('stage').scrollIntoView({ block: 'start' });
  }
  function pressed(id, enabled) { $(id).setAttribute('aria-pressed', String(enabled)); }
  function increment(id) { $(id).textContent = Number($(id).textContent) + 1; }
  function reportError(message) {
    $('failure').textContent = message;
    $('failure').hidden = false;
  }

  // Only inject the provider's SDK after an explicit form submission.
  function configure() {
    const proxy = $('proxy').checked;
    $('config-label').textContent = proxy ? '自建代理地址' : '安全密钥';
    $('secret').value = '';
    $('secret').type = proxy ? 'url' : 'password';
    $('secret').maxLength = proxy ? 512 : 128;
    $('secret').placeholder = proxy ? 'https://example.com/_AMapService' : 'securityJsCode';
    $('config-note').textContent = proxy
      ? '请填写受信任的代理地址。由代理添加安全密钥，本页仅需 Key。'
      : '仅限本机开发。凭据在本页使用，刷新后需重新输入。';
  }
  function version() {
    state.terrain = $('terrain').checked;
    $('version').textContent = state.terrain ? 'JS API 2.1Beta' : 'JS API 2.0';
    $('intro').textContent = state.terrain
      ? '使用实验版显示地形起伏，建议选择重庆。效果取决于账号权限、设备和当地数据覆盖。'
      : '查地点、路况与天气，在卫星影像上标注楼体，带着航点进入 3D 巡航。使用高德服务会消耗账号配额。';
  }
  $('credentials').reset();
  $('proxy').checked = !local;
  $('proxy').disabled = !local;
  $('proxy').onchange = configure;
  $('terrain').onchange = version;
  configure();
  version();

  function loadSDK(key, config) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      let done = false;
      const finish = ok => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        script.remove();
        window.mouseMapReady = () => {};
        if (ok && window.AMap?.Map) resolve(window.AMap);
        else reject(new Error('地图服务加载失败。请检查网络、Key 和域名白名单。'));
      };
      const timer = setTimeout(() => finish(false), 20000);
      window._AMapSecurityConfig = config;
      window.mouseMapReady = () => finish(true);
      script.async = true;
      script.onerror = () => finish(false);
      const v = state.terrain ? '2.1Beta' : '2.0';
      script.src = 'https://webapi.amap.com/maps?v=' + v + '&key=' +
        encodeURIComponent(key) + '&callback=mouseMapReady';
      document.head.append(script);
    });
  }

  $('credentials').onsubmit = async event => {
    event.preventDefault();
    if ($('connect').disabled) return;
    if ($('connect').dataset.retry) {
      location.reload();  // SDK version and security configuration must be set before the script.
      return;
    }
    const key = $('key').value.trim();
    const secret = $('secret').value.trim();
    if (!key || !secret) return reportError('请填写完整的接入信息。');
    const config = {};
    if ($('proxy').checked) {
      try {
        const url = new URL(secret);
        const isLocal = local && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if ((!isLocal && url.protocol !== 'https:') || url.username || url.password ||
          url.pathname !== '/_AMapService' || url.search || url.hash) throw new Error();
        config.serviceHost = url.href;
      } catch {
        return reportError('请使用 HTTPS 代理地址，路径为 /_AMapService。本机代理可使用 HTTP。');
      }
    } else {
      if (!local) return reportError('部署时请使用自建代理。');
      config.securityJsCode = secret;
    }
    $('failure').hidden = true;
    $('connect').textContent = '正在载入高德地图…';
    $('key').value = $('secret').value = '';
    for (const input of $('credentials').elements) input.disabled = true;
    $('status').textContent = '连接中';
    try {
      AMap = await loadSDK(key, config);
      normal = [AMap.createDefaultLayer()];
      if (!state.terrain) normal.push(new AMap.Buildings({ zooms: [14, 20], heightFactor: 1 }));
      increment('init-count');
      map = new AMap.Map('map', {
        viewMode: '3D', zoom: 16, center: state.points[0].xy,
        pitch: 55, rotation: -12, rotateEnable: true, pitchEnable: true,
        resizeEnable: true, showIndoorMap:true, showBuildingBlock: false, layers: normal,
        ...(state.terrain ? { terrain: true } : {})
      });
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error()), 20000);
        map.on('complete', () => { clearTimeout(timer); resolve(); });
      });
      drawPins();
      map.on('click', selectPoint);
      map.on('pitchchange', updatePitch);
      attachPlaceSearch();
      geoTools=mountGeoTools({AMap,map,notice,centerStage,setEndpoint,getCity:city,getCenter:center,
        getPoints:()=>state.points.map(p=>({name:p.label,xy:[...p.xy]})),onActivate:()=>pick(-1)});
      $('map-anchor').hidden=!document.querySelector('#s-source');
      $('build-here').querySelector('span').textContent='用选点建模';
      $('point-hint').textContent='在地图上选择起终点。驾车可加途经点，点位可用于三维建模。';
      $('search-btn').disabled=false;if($('nearby'))$('nearby').hidden=false;
      window.dispatchEvent(new Event('micromouse:map-ready'));
      if (state.terrain) $('building').lastChild.nodeValue = '三维地形';
      $('status').textContent = state.terrain ? '地形实验' : '已连接';
      $('status').classList.add('online');
      $('setup').hidden = true;
      $('map-tools').hidden = $('disconnect').hidden = false;
      $('start').disabled = $('end').disabled = $('plan').disabled = false;
      feedback('已聚焦起点。可直接规划或点击起终点重新选取。');
      map.resize?.();
      updatePitch();
      atlas.connected();
      if(atlas.onRoads)centerStage();
    } catch {
      // Never echo SDK errors: provider messages may contain a key or a request URL.
      map?.destroy?.();
      map = null;
      delete window._AMapSecurityConfig;
      $('setup').hidden = false;
      $('map-tools').hidden = $('disconnect').hidden = true;
      $('status').textContent = '连接失败';
      $('connect').textContent = '刷新页面并重新配置';
      $('connect').dataset.retry = '1';
      $('connect').disabled = false;
      reportError('无法载入高德地图。请检查网络、Web 端 Key、安全配置、域名白名单和 WebGL 支持。');
    }
  };
  $('disconnect').onclick = () => {
    stopRefresh();
    pause();
    geoTools?.destroy();map.destroy();
    delete window._AMapSecurityConfig;
    location.reload();
  };

  function setView(satellite) {
    if (satellite === state.satellite) return;
    if (satellite && !aerial) aerial = [new AMap.TileLayer.Satellite(), new AMap.TileLayer.RoadNet()];
    const layers = satellite ? aerial : normal;
    map.setLayers(traffic ? [...layers, traffic] : [...layers]);
    state.satellite = satellite;
    pressed('night',night&&!satellite);
    pressed('satellite', satellite);
    pressed('building', !satellite);
  }
  $('building').onclick = () => setView(false);
  $('satellite').onclick = () => setView(true);
  $('traffic').onclick = () => {
    if (traffic) {
      map.remove(traffic);
      traffic = null;
    } else {
      traffic = new AMap.TileLayer.Traffic({ autoRefresh: true, interval: 180, zIndex: 15 });
      map.add(traffic);
      if (state.picking === -1) notice('已叠加实时路况，每 3 分钟刷新。', 3000);
    }
    pressed('traffic', !!traffic);
  };
  function updatePitch() { $('pitch').textContent = map.getPitch() > 2 ? '俯视' : '倾斜'; }
  $('pitch').onclick = () => {
    map.setPitch(map.getPitch() > 2 ? 0 : 55);
    setTimeout(updatePitch, 600);
  };
  $('plus').onclick = () => map.zoomIn();
  $('minus').onclick = () => map.zoomOut();
  function fit() {
    const overlays = [...state.pins,state.line,reference].filter(Boolean);
    map.setFitView(overlays, false, [76, 66, 48, 30], 18);
  }
  $('fit').onclick = fit;

  function drawPins() {
    updateStops();
    for (const [i, id] of ['start', 'end'].entries()) {
      const point = state.points[i];
      $(id).querySelector('span').textContent = point.label;
      $(id).title = (i ? '选取终点' : '选取起点') + ' · ' + coordinate(point.xy);
    }
    if (!map) return;
    if (state.pins.length) map.remove(state.pins);
    state.pins = state.points.map((point, i) => new AMap.Marker({
      position: point.xy, anchor: 'center', zIndex: 150,
      content: i ? '<div class="mouse-pin end">终</div>' : '<div class="mouse-pin">起</div>'
    }));
    routeStops().forEach((p,i)=>state.pins.push(new AMap.Marker({
      position:p.xy,anchor:'center',zIndex:149,content:'<div class="mouse-pin via">'+(i+1)+'</div>'
    })));
    map.add(state.pins);
  }
  function setScene() {
    waypoints=[];geoTools?.pause();
    $('transit-city').value='';$('transit-city').placeholder=city();
    if($('scene').value!=='dlou'&&$('engine')?.value==='maze'){$('engine').value='amap';engineChange()}
    state.points = presets[$('scene').value].map(([label, lng, lat]) => ({ label, xy: [lng, lat] }));
    clearPlan();
    drawPins();
    if (map) {
      map.setZoomAndCenter(state.terrain ? 14 : 16, state.points[0].xy);
      centerStage();
    }
  }
  function pick(index) {
    if(index!==-1)geoTools?.pause();
    state.picking = state.picking === index ? -1 : index;
    pressed('add-waypoint',state.picking===2);
    pressed('start', state.picking === 0);
    pressed('end', state.picking === 1);
    if (map) map.setDefaultCursor(state.picking < 0 ? 'grab' : 'crosshair');
    if (state.picking < 0) {
      notice();
      return;
    }
    pause();
    stopRefresh();
    notice('点击地图设置' + (['起点','终点','途经点'][index]) + '，再次点击选点按钮可取消。');
    centerStage();
  }
  function coordinate([lng, lat]) { return lng.toFixed(5) + ', ' + lat.toFixed(5); }
  function selectPoint(e) {
    if(!atlas.onRoads){atlas.click(e);return;}
    if(geoTools?.handleClick(e)||state.picking<0)return;
    const xy = [e.lnglat.getLng(), e.lnglat.getLat()];
    if(state.picking===2)addStop(xy);else setEndpoint(state.picking,xy);
  }
  $('scene').onchange = setScene;
  $('start').onclick = () => pick(0);
  $('end').onclick = () => pick(1);
  $('swap').onclick = () => {
    state.points.reverse();waypoints.reverse();
    clearPlan();
    drawPins();
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') pick(-1); });
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.onclick = () => {
      if (state.mode === button.dataset.mode) return;
      state.mode = button.dataset.mode;
      for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b === button));
      $('drive-options').hidden = state.mode !== 'Driving';
      clearPlan();drawPins();
    };
  }
  $('transit-policy').onchange=$('transit-city').onchange=$('policy').onchange=clearPlan;

  // A mode or endpoint change invalidates both the old geometry and any outstanding plugin response.
  function clearPlan() {
    pick(-1);
    poiSerial++;$('search-results').hidden=true;
    const key=JSON.stringify(state.points.map(p=>p.xy));
    if(pair!==key){snapshot=null;closures.clear();pair=key;flowNote()}
    if(reference){map.remove(reference);reference=null}
    layer?.clear();chosen=null;
    if($('actions')){$('actions').hidden=true;$('sync-flow').disabled=false;}
    state.serial++;
    clearTimeout(state.queryTimer);
    stopRefresh();
    clearLine();
    $('plan').disabled = !map;
    $('auto').disabled = true;
    $('results').hidden = true;
    state.routes = [];
    activeOwnResult = null;
    ownBlocked.clear();
    if ($('maze-results')) { $('maze-results').replaceChildren(); $('maze-results').hidden = true; }
    feedback(map ? '设置已更新，请重新规划。' : '请先连接高德地图。');
  }
  function clearLine() {
    pause();
    if(segments.length)map.remove(segments);segments=[];
    $('ground-summary').replaceChildren();
    renderTransit($('transit-summary'),null);
    if (state.line) map.remove(state.line);
    if (state.car) map.remove(state.car);
    state.line = state.car = state.current = null;
    state.position = 0;
    $('progress').value = 0;
    $('play').textContent = '播放轨迹';
  }
  function stopRefresh() {
    clearInterval(state.refresh);
    $('auto').checked = false;
  }
  $('auto').onchange = () => {
    if (!$('auto').checked) return stopRefresh();
    if ($('engine')?.value === 'maze') return stopRefresh();
    state.refresh = setInterval(() => {
      if (moduleActive && atlas.onRoads && !document.hidden && !state.playing && !$('plan').disabled && state.picking < 0) plan(true);
    }, 180000);
  };

  // Distances along the polyline are used only to interpolate the compressed playback.
  function meters(p, q) {
    const rad = Math.PI / 180;
    const h = Math.sin((p[1] - q[1]) * rad / 2) ** 2 +
      Math.cos(p[1] * rad) * Math.cos(q[1] * rad) * Math.sin((p[0] - q[0]) * rad / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function parseRoute(route) {
    if(route?.transit)return route;
    const path = [], cumulative = [], steps = [];
    for (const step of route.steps || route.rides || []) {
      let start;
      for (const v of step.path || []) {
        const point = Array.isArray(v) ? v.map(Number) : [Number(v.getLng?.() ?? v.lng), Number(v.getLat?.() ?? v.lat)];
        if (point.length < 2 || !point.every(Number.isFinite)) continue;
        start ??= point;
        const length = path.length ? meters(path.at(-1), point) : 0;
        if (path.length && length < .01) continue;
        path.push(point);
        cumulative.push((cumulative.at(-1) || 0) + length);
      }
      if (start) steps.push({ start, text: step.instruction || step.road || '沿路线继续前行' });
    }
    if (path.length < 2) return null;
    return { path, cumulative, steps, detail:state.mode==='Driving'?parseDrivingDetail(route):null, distance: Number(route.distance), seconds: Number(route.time ?? route.duration) };
  }
  // Real AMap route service: used for initial planning, timed refresh and mid-trip
  // rerouting. Results are provider routes, never local synthetic graph results.
  function searchAmapRoute(origin, destination, finish, stops=routeStops()) {
    const mode=state.mode, opts=mode==='Driving'?{policy:Number($('policy').value),extensions:'all',showTraffic:true}:{};
    const args=[origin,destination],via=stops.map(p=>[...p.xy]);
    const serial=state.serial;
    if(mode==='Transfer')return requestTransit({AMap,city:$('transit-city').value.trim()||city(),origin,destination,
      policy:Number($('transit-policy').value),finish,active:()=>serial===state.serial,onRequest:()=>increment('search-count')});
    try {
      AMap.plugin('AMap.' + mode, () => {
        try {
          if(serial!==state.serial)return;
          const service = new AMap[mode](opts);
          increment('search-count');
          const [a,b]=args.map(p=>new AMap.LngLat(...p));
          if(via.length)service.search(a,b,{waypoints:via},finish);
          else service.search(a,b,finish);
        } catch { finish('error', 'PLUGIN_LOAD_FAILED'); }
      });
    } catch { finish('error', 'PLUGIN_LOAD_FAILED'); }
  }
  function describeAmapError(status, info) {
    let raw = typeof info === 'string' ? info : (info?.info || info?.message || info?.infocode || '');
    raw = String(raw).replace(/key=[^&\s]+/gi, 'key=[hidden]').replace(/https?:\/\/\S+/g, '[url hidden]').slice(0, 160);
    if (status === 'timeout') return '高德请求超时，请检查网络或稍后重试。';
    if (status === 'no_data' || status === 'complete') return '高德在起终点附近没有返回可用路线，请换选道路上的点或更改出行方式。';
    if (raw === 'PLUGIN_LOAD_FAILED') return '高德路线规划插件加载失败，请检查网络和 JS API 权限。';
    const known = [
      ['INVALID_USER_KEY', 'Web 端 Key 无效或已过期，请确认复制的是 JS API Key。'],
      ['INVALID_USER_SCODE', '安全密钥 securityJsCode 与 Key 不匹配，或自建代理没有附加正确签名。'],
      ['USERKEY_PLAT_NOMATCH', 'Key 平台类型不匹配：路线规划需要使用「Web 端（JS API）」Key，不是 Web 服务 Key。'],
      ['INVALID_USER_DOMAIN', '该 Key 的域名白名单不包含当前访问地址：请把 127.0.0.1 和 localhost 加入白名单。'],
      ['INVALID_USER_IP', 'Key 设置了 IP 白名单，当前访问 IP 不在允许范围内。'],
      ['DAILY_QUERY_OVER_LIMIT', '高德账号今日算路配额已用完。'],
      ['CUQPS_HAS_EXCEEDED_THE_LIMIT', '请求过于频繁，已超过高德每秒并发限制。'],
      ['OVER_LIMIT', '高德服务配额或频率超限。'],
      ['MISSING_REQUIRED_PARAMS', '请求参数缺失或非法。'],
      ['ENGINE_RESPONSE_DATA_ERROR', '高德路线服务返回了异常数据。'],
      ['ROUTE_FAIL', '高德路线规划失败。'],
    ];
    for (const [code, message] of known) if (raw.includes(code)) return code + '：' + message;
    return raw ? ('高德返回：' + raw) : '高德未返回具体原因，请检查 Key、安全配置、域名白名单和路线配额。';
  }
  function plan(auto = false) {
    if (!map || $('plan').disabled) return;
    if (!auto && $('engine')?.value === 'maze') return solveOwn(false);
    pick(-1);
    pause();
    const [a, b] = state.points.map(point => point.xy);
    if (meters(a, b) < 2) return feedback('起终点过近，请重新选点。', true);
    const request = ++state.serial;
    $('plan').disabled = true;
    $('auto').disabled = true;
    feedback(auto ? '正在按当前起终点重新算路…' : '正在调用高德路线规划…');
    const finish = (status, result) => {
      if (request !== state.serial) return;
      state.serial++;
      clearTimeout(state.queryTimer);
      $('plan').disabled = false;
      const routes = status === 'complete' && Array.isArray(result?.routes)
        ? result.routes.map(parseRoute).filter(Boolean) : [];
      if (!routes.length) {
        stopRefresh();
        return feedback('高德算路失败：' + describeAmapError(status, result) + (state.current ? ' 仍显示上次结果。' : ''), true);
      }
      state.routes = routes;
      showRoute(0, !auto);
      $('planned').textContent = '高德实时规划 · ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
      $('auto').disabled = state.mode !== 'Driving' || $('engine')?.value === 'maze';
      feedback((auto ? '已按高德最新数据重算。' : '已获取高德路线。') + '路线来自高德，仅供教学演示。');
      if (!auto) $('planner').scrollTop = Math.max(0, $('plan').offsetTop - 90);
    };
    state.queryTimer = setTimeout(() => finish('timeout'), 20000);
    searchAmapRoute(a, b, finish);
  }
  $('plan').onclick = () => plan();
  function showRoute(index, refit) {
    clearLine();
    const r = state.current = state.routes[index];
    state.line = new AMap.Polyline({
      path: r.path, isOutline: true, outlineColor: '#fefdfc', borderWeight: 2,
      strokeWeight: 6, strokeColor: r.local || r.source === 'python-road-live' ? '#d4521c' : '#dab499', strokeOpacity: .94, lineJoin: 'round',
      showDir: true, bubble: true, zIndex: 80
    });
    map.add(state.line);
    segments=drawDrivingDetail({AMap,map,container:$('ground-summary'),detail:r.detail});
    renderTransit($('transit-summary'),r.transit);
    if (refit) fit();
    $('results').hidden = false;
    $('choices').replaceChildren();
    if (state.routes.length > 1) {
      state.routes.forEach((_, i) => {
        const button = document.createElement('button');
        button.textContent = '方案 ' + (i + 1);
        button.setAttribute('aria-pressed', String(index === i));
        button.onclick = () => showRoute(i, true);
        $('choices').append(button);
      });
    }
    $('duration').textContent = r.seconds > 0 ? Math.ceil(r.seconds / 60) + ' 分钟' : '耗时未知';
    $('distance').textContent = r.distance >= 1000 ? (r.distance / 1000).toFixed(2) + ' 公里' :
      r.distance > 0 ? Math.round(r.distance) + ' 米' : '里程未知';
    $('steps').replaceChildren();
    for (const step of r.steps) {
      const li = document.createElement('li'), button = document.createElement('button');
      button.textContent = step.text;
      button.onclick = () => {
        pause();
        map.setZoomAndCenter(17, step.start);
        centerStage();
      };
      li.append(button);
      $('steps').append(li);
    }
  }
  function locate(fraction) {
    const { path, cumulative } = state.current;
    const clamped = Math.max(0, Math.min(1, fraction));
    const target = cumulative.at(-1) * clamped;
    let hi = cumulative.length - 1, lo = 0;
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (cumulative[mid] > target) hi = mid;
      else lo = mid;
    }
    const span = cumulative[hi] - cumulative[lo];
    const t = span > 0 ? (target - cumulative[lo]) / span : 0;
    const position = path[lo].map((n, j) => n + t * (path[hi][j] - n));
    return { position, pointIndex: lo, t };
  }
  function place(fraction) {
    state.position = Math.max(0, Math.min(1, fraction));
    $('progress').value = Math.round(state.position * 1000);
    const { position } = locate(state.position);
    if(chase)map.setCenter?.(position,true);
    if (!state.car) {
      state.car = new AMap.Marker({ position, anchor: 'center', zIndex: 240, content: '<div class="mouse-vehicle"></div>' });
      map.add(state.car);
    } else state.car.setPosition(position);
  }
  function pause() {
    cancelAnimationFrame(state.animation);
    state.playing = false;
    $('play').textContent = state.position >= 1 ? '重新播放' : state.position > 0 ? '继续播放' : '播放轨迹';
  }
  $('progress').oninput = () => { place(Number($('progress').value) / 1000); pause(); };
  $('reset').onclick = () => { pause(); if (state.current) place(0); };
  function replanFromPosition() {
    if (!map || !state.current) return;
    if (state.position <= .01 || state.position >= .995) return feedback('请先播放行程到途中，再按当前位置重新规划。', true);
    const destination = state.points[1].xy;
    const originLoc = locate(state.position);
    const origin = originLoc.position;
    // Match stops monotonically along the active route, excluding completed ones.
    let lastStop=0;
    const pendingStops=routeStops().filter(({xy})=>{
      const {path,cumulative}=state.current;
      let match=lastStop;
      for(let i=lastStop;i<path.length;i++)if(meters(xy,path[i])<meters(xy,path[match]))match=i;
      lastStop=match;
      return cumulative[match]>state.position*cumulative.at(-1)+1;
    });
    const request = ++state.serial;
    pause();
    feedback('正在按高德实时路线从当前位置重新规划…');
    const timer = setTimeout(() => {
      if (request !== state.serial) return;
      state.serial++;
      feedback('高德当前位置重新规划超时，已保留原路线。', true);
    }, 20000);
    searchAmapRoute(origin, destination, (status, result) => {
      clearTimeout(timer);
      if (request !== state.serial) return;
      state.serial++;
      const routes = status === 'complete' && Array.isArray(result?.routes)
        ? result.routes.map(parseRoute).filter(Boolean) : [];
      if (!routes.length) return feedback('高德当前位置重新规划失败：' + describeAmapError(status, result) + ' 已保留原路线。', true);
      const route = routes[0];
      const prefix = state.current.path.slice(0, originLoc.pointIndex + 1);
      if (originLoc.t > .001 && (!prefix.length || meters(prefix.at(-1), origin) > .01)) prefix.push(origin);
      const path = [...prefix];
      for (const point of route.path) if (!path.length || meters(path.at(-1), point) > .01) path.push(point);
      const cumulative = [0];
      for (let i = 1; i < path.length; i++) cumulative[i] = cumulative[i - 1] + meters(path[i - 1], path[i]);
      const travelled = cumulative[Math.max(0, prefix.length - 1)] || 0;
      const total = cumulative.at(-1) || 1;
      state.routes = [{ ...route, path, cumulative, distance: total, seconds: route.seconds,
        steps: [{ start: origin, text: '高德实时改道：从当前位置继续前往终点' }, ...route.steps] }];
      showRoute(0, false);
      state.position = Math.max(0, Math.min(1, travelled / total));
      place(state.position);
      pause();
      $('planned').textContent = '高德实时改道 · ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
      feedback('已按高德最新路线从当前位置改道。点击播放继续行程。');
    },pendingStops);
  }
  $('reroute').onclick = replanFromPosition;
  $('play').onclick = () => {
    layer?.stop();
    if (state.playing) return pause();
    if (state.position >= 1) place(0);
    pick(-1);
    fit();
    state.playing = true;
    $('play').textContent = '暂停轨迹';
    let last = performance.now();
    const frame = now => {
      if (!state.playing) return;
      place(state.position + Math.max(0, now - last) * Number($('speed').value) / 30000);
      last = now;
      if (state.position >= 1) pause();
      else state.animation = requestAnimationFrame(frame);
    };
    state.animation = requestAnimationFrame(frame);
  };
  let moduleActive=true,wasTraffic=false;
  window.addEventListener('message',event=>{
    if(window===parent||event.source!==parent||event.origin!==location.origin||event.data?.type!=='portal:map')return;
    const active=event.data.active===true;
    if(active===moduleActive)return;
    moduleActive=active;
    if(!active){
      pause();
      layer?.stop();
      wasTraffic=!!traffic;
      if(traffic)$('traffic').click();
    }else{
      map?.resize?.();
      if(wasTraffic&&map&&!traffic)$('traffic').click();
      wasTraffic=false;
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.micromouseMap = {
    importRoad: path=>atlas.importRoad(path),
    getPoints: () => state.points.map(p => ({label:p.label,xy:[...p.xy]})),
    setPoints(points) {
      if (!Array.isArray(points) || points.length !== 2) return;
      waypoints=[];
      state.points=points.map((p,i)=>({label:p.label||['算法起点','算法终点'][i],xy:[...(p.xy||p)]}));
      clearPlan();drawPins();
    },
    clearPythonRoute() { if(map && state.current?.source==='python-road-live')clearLine(); },
    showPythonRoute(result) {
      if(!map || !result.found || result.coordinates.length < 1)return;
      const path=result.coordinates.map(p=>[...p]);
      if(path.length===1)path.push([...path[0]]);
      let total=0;const cumulative=path.map((p,i)=>{if(i)total+=meters(path[i-1],p);return total;});
      state.serial++;stopRefresh();
      state.routes=[{path,cumulative,steps:[{start:path[0],text:'平台自有 '+result.algorithm+' · 道路图求解'}],distance:result.distance,seconds:result.seconds,source:'python-road-live'}];
      showRoute(0,true);
      feedback('平台 Python '+result.algorithm+'：扩展 '+result.expanded+' 节点，'+result.ms.toFixed(3)+' ms。高德仅提供底图。');
      $('planned').textContent='PYTHON LIVE · 自有算法';
    }
  };
  function attachPlaceSearch() {
    const input = $('search-keyword'), results = $('search-results');
    const run = (nearby=false) => {
      const query=++poiSerial;
      const center=state.current?locate(state.position).position:state.points[0].xy;
      const keyword = input.value.trim();
      if (!keyword) return notice('请输入要搜索的高德地点名称。', 2500);
      results.replaceChildren();
      results.hidden = false;
      notice('正在通过高德搜索地点…');
      AMap.plugin('AMap.PlaceSearch', () => {
        if(query!==poiSerial)return;
        const city=({dlou:'大连',bj:'北京',sz:'深圳',sh:'上海',cq:'重庆'})[$('scene').value];
        const service = new AMap.PlaceSearch({ city, citylimit: false, pageSize: 8, pageIndex: 1 });
        const finish=(status, result) => {
          if(query!==poiSerial)return;
          results.replaceChildren();
          const pois = status === 'complete' && Array.isArray(result?.poiList?.pois) ? result.poiList.pois : [];
          if (!pois.length) {
            const empty = document.createElement('p');
            empty.textContent = '高德没有搜索到匹配地点，请更换关键词。';
            results.append(empty);
            notice();
            return;
          }
          for (const poi of pois) {
            if (!poi.location || !poi.name) continue;
            const xy = pairOf(poi.location);
            if(!xy.every(Number.isFinite))continue;
            const row = document.createElement('div');
            row.className = 'search-result';
            row.setAttribute('role', 'listitem');
            const name = document.createElement('button');
            name.type = 'button'; name.className = 'result-name'; name.textContent = poi.name+(nearby?' · '+Math.round(meters(center,xy))+' m':'');
            name.title = '在地图上查看该地点';
            name.onclick = () => { map.setZoomAndCenter(17, xy); results.hidden = true; };
            const start = document.createElement('button');
            start.type = 'button'; start.textContent = '设为起点';
            start.onclick = () => { state.points[0] = { label: poi.name, xy }; clearPlan(); drawPins(); map.setZoomAndCenter(17, xy); results.hidden = true; };
            const end = document.createElement('button');
            end.type = 'button'; end.textContent = '设为终点';
            end.onclick = () => { state.points[1] = { label: poi.name, xy }; clearPlan(); drawPins(); map.setZoomAndCenter(17, xy); results.hidden = true; };
            row.append(name,start,end);
            if(canStop()){
              const via=document.createElement('button');via.type='button';via.textContent='途经';via.title='添加为途经点';
              via.onclick=()=>addStop(xy,poi.name);row.append(via);
            }
            results.append(row);
          }
          notice();
        };
        if(nearby)service.searchNearBy(keyword,new AMap.LngLat(...center),1000,finish);
        else service.search(keyword,finish);
      });
    };
    for(const b of document.querySelectorAll('#nearby button'))b.onclick=()=>{
      pause();input.value=b.textContent;run(true);
    };
    $('search-btn').onclick = ()=>run();
    input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); run(); } };
  }
  setScene();

  const source=()=>$('engine')?.value==='maze';
  function engineChange(){
    clearPlan();chosen=null;
    if(source()&&$('scene').value!=='dlou'){$('scene').value='dlou';setScene()}
    $('maze-options').hidden=!source();
    $('reroute').hidden=source();
    document.querySelector('.modes').hidden=source();
    $('drive-options').hidden=source()||state.mode!=='Driving';
    drawPins();
    if(source())feedback('选择校园算法后点击规划路线。');
  }
  if($('engine')){
    $('engine').onchange=engineChange;
    $('maze-algo').onchange=$('maze-metric').onchange=engineChange;
    $('sync-flow').onclick=()=>solveOwn(false,true);
    $('reset-flow').onclick=()=>{snapshot=null;flowNote();solveOwn(false)};
    $('maze-compare').onclick=()=>solveOwn(true);
    $('maze-clear').onclick=()=>{closures.clear();solveOwn(false)};
    $('maze-block').onclick=()=>{
      if(!state.current?.local||!chosen?.edges.length)return feedback('请先求解校园路线。',true);
      closures.add(chosen.edges[Math.floor(chosen.edges.length*.42)]);solveOwn(false);
    };
  }
  function drivingSample(request){
    $('sync-flow').disabled=true;
    return new Promise(resolve=>{
      let done=false;
      const end=(status,data)=>{
        if(done)return;
        done=true;clearTimeout(timer);
        if(request===state.serial)$('sync-flow').disabled=false;
        resolve(status==='complete'&&Array.isArray(data?.routes)?data.routes:[]);
      };
      const timer=setTimeout(()=>end('timeout'),18000);
      try{
        AMap.plugin('AMap.Driving',()=>{
          if(done||request!==state.serial)return end('cancel');
          try{
            const service=new AMap.Driving({policy:4,extensions:'all',showTraffic:true});
            const [a,b]=state.points.map(p=>new AMap.LngLat(...p.xy));
            increment('search-count');service.search(a,b,end);
          }catch{end('error')}
        });
      }catch{end('error')}
    });
  }
  async function solveOwn(all,sync=false){
    if(!map)return feedback('请先载入高德底图。',true);
    clearPlan();
    const request=state.serial;
    try{
      const [{plan:run},g,lab]=await Promise.all([import('./planner.js'),localGraph??=fetch('geo/dalian.json').then(r=>r.json()).catch(e=>{localGraph=null;throw e}),import('./map-lab.js')]);
      if(request!==state.serial)return;
      const index=new Map(g.nodes.map(n=>[n.id,n]));
      const [start,goal]=state.points.map(p=>{
        let d=Infinity,k;
        for(const n of g.nodes){const v=meters(n.gc,p.xy);if(v<d){d=v;k=n.id}}
        if(d>100)throw Error('超出校园道路范围，请选黑石礁校区或附近路口。');
        return k;
      });
      if(start===goal)throw Error('起终点匹配到相同路口，请重新选点。');
      if(!layer){
        layer=lab.searchLayer(map,AMap);
        $('map-stop').addEventListener('click',fit);
      }
      let warning='';
      if(sync){
        feedback('正在请求高德驾车方案及分段路况…');
        const routes=await drivingSample(request);
        if(request!==state.serial)return;
        const weights=lab.matchTraffic(g,routes);
        snapshot=null;
        if(Object.keys(weights).length){
          snapshot={weights,stamp:new Date().toLocaleTimeString('zh-CN',{hour12:false})};
        }else warning=routes.length?'无可匹配的分段路况，使用静态车速。':'高德驾车请求未返回方案，使用静态车速。';
        const provider=routes.length?parseRoute(routes[0]):null;
        if(provider)snapshot={...(snapshot||{weights:{},stamp:''}),provider,warning};
        flowNote();
        if(warning)$('flow-note').textContent=warning;
      }
      const weights=snapshot?.weights??{},provider=snapshot?.provider;
      if(provider){
        reference=new AMap.Polyline({path:provider.path,strokeColor:'#dab499',strokeWeight:10,strokeOpacity:.72,strokeStyle:'dashed',zIndex:75,bubble:true});
        map.add(reference);
      }
      const opt=$('maze-algo'),results=$('maze-results'),metric=$('maze-metric').value;
      const cache=new Map();
      const solve=key=>{
        if(cache.has(key))return cache.get(key);
        const trace=[],before=performance.now();
        const r=run(g,{start,goal,algorithm:key,metric,blocked:[...closures],traffic:weights,
          observe(id,parent,chain){trace.push({id,branch:parent==null?[]:[parent,...chain]})}});
        Object.assign(r,{key,trace,ms:(performance.now()-before).toFixed(2),label:({astar:'A*',manhattan:'A* 曼哈顿',cost:'代价 A*',jump:'Jump A*',theta:'Theta*',jps:'JPS',bfs:'BFS',dfs:'DFS',dijkstra:'Dijkstra'})[key]});
        cache.set(key,r);return r;
      };
      const list=()=>Array.from(opt.options,o=>solve(o.value));
      const segments=new Map(g.edges.map(e=>[e.id,e]));

      function render(r){
        chosen=r;opt.value=r.key;
        for(const b of results.querySelectorAll('button'))b.setAttribute('aria-pressed',b.dataset.key===r.key);
        $('actions').hidden=false;
        if(!r.found){
          clearLine();$('results').hidden=true;layer.bind(index,g.edges,closures,weights,null);
          return feedback('当前无通路，请清除封路或重新选点。',true);
        }
        const path=r.path.map(id=>index.get(id).gc),cumulative=[0],steps=[];
        let matched=0;
        for(let i=1;i<path.length;i++){
          cumulative.push(cumulative.at(-1)+meters(path[i-1],path[i]));
          const e=segments.get(r.edges[i-1]),ratio=weights[e.id+'@'+r.path[i-1]];
          if(ratio!=null)matched++;
          const text=e.name+(ratio<.999?' · 估算速度 '+Math.round(e.speed*ratio)+' km/h':'');
          if(text!==steps.at(-1)?.text)steps.push({start:path[i-1],text});
        }
        state.routes=[{...r,local:true,path,cumulative,steps}];
        showRoute(0,true);$('planned').textContent=r.label+' · 模拟通行';
        layer.bind(index,g.edges,closures,weights,state.line);
        const stats='扩展 '+r.expanded.length+' 节点 · 封闭 '+closures.size+' 段 · 路况匹配 '+matched+'/'+r.edges.length+' 段';
        const ref=provider?'。虚线为高德驾车方案，'+Math.round(provider.distance)+' m / '+Math.round(provider.seconds)+' s':'';
        feedback(warning+stats+ref,!!warning);
      }
      $('run-one').onclick=()=>{pause();centerStage();layer.start([chosen])};
      $('run-race').onclick=()=>{pause();centerStage();layer.start(['astar','bfs','dijkstra','dfs'].map(solve))};
      $('export-nine').onclick=()=>{
        const rows=list().map(r=>[r.label,r.found?Math.round(r.distance):'无通路',r.found?Math.round(r.seconds):'',r.expanded.length,r.ms,metric,start,goal,closures.size,snapshot?.stamp||'静态',r.edges.filter((id,i)=>weights[id+'@'+r.path[i]]!=null).length].join(','));
        const a=document.createElement('a');a.download='DLOU-'+Date.now()+'.csv';
        a.href=URL.createObjectURL(new Blob(['\ufeff算法,距离_m,模拟时间_s,扩展节点,规划_ms,目标,起点,终点,封路数,路况采样,匹配段数\r\n'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
      };
      if(all){
        results.hidden=false;
        const title=document.createElement('small');title.textContent='选择路线 · 距离 / 模拟时间 / 扩展节点';results.append(title);
        for(const r of list()){
          const b=document.createElement('button'),m=document.createElement('span');
          b.dataset.key=r.key;m.textContent=r.found?Math.round(r.distance)+' m / '+Math.round(r.seconds)+' s / '+r.expanded.length:'无通路';
          b.append(r.label,m);b.onclick=()=>render(r);results.append(b);
        }
      }
      render(solve(opt.value));
    }catch(e){if(request===state.serial)feedback(e.message||'校园道路数据载入失败',true)}
  }

  // Local architectural wireframe for the disconnected view. No tiles or network requests.
  function drawBlueprint() {
    const canvas = $('blueprint');
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const c = canvas.getContext('2d');
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    c.scale(ratio, ratio);
    const grid = Math.max(44, width / 19);
    const project = (x, y, z) => [width * .5 + (x - y) * grid, height * .55 + (x + y) * grid * .49 - z];
    const face = (points, color, edge) => {
      c.beginPath();
      c.moveTo(...points[0]);
      for (const point of points.slice(1)) c.lineTo(...point);
      c.closePath();
      c.fillStyle = color; c.fill();
      c.strokeStyle = edge; c.stroke();
    };
    let seed = 1878;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    c.lineWidth = .8;
    for (let y = -18; y <= 18; y++) for (let x = -18; x <= 18; x++) {
      const rect = (w, z) => [[-w, -w], [w, -w], [w, w], [-w, w]].map(([a, b]) => project(x + a, y + b, z));
      const h = (rng() ** 4 * 3.3 + .13) * grid;
      const w = .22 + rng() * .15;
      const [cx, cy] = project(x, y, 0);
      if (cy < -grid || cx < -grid || cx > width + grid || cy - h > height + grid) continue;
      face(rect(.46, 0), '#2926228a', '#53504c7a');
      if (y % 5 === 0 || x % 6 === 0) continue;
      const top = rect(w, h), base = rect(w, 0);
      face([top[1], top[2], base[2], base[1]], '#1c1915', '#504d49');
      face([top[2], top[3], base[3], base[2]], '#272420', '#504d49');
      for (let level = 7; level < h; level += 7) {
        const row = rect(w, level);
        c.beginPath(); c.moveTo(...row[1]); c.lineTo(...row[2]); c.lineTo(...row[3]);
        c.strokeStyle = '#45423e88'; c.stroke();
      }
      face(top, '#34312d', '#5e5b57');
    }
  }
  new ResizeObserver(drawBlueprint).observe($('blueprint'));
  const overlays=()=>[...state.pins,...segments,state.line,state.car,reference].filter(Boolean);
  atlas=bindAtlas({
    getCenter:center,
    setRoadPoints(points){
      if($('engine').value==='maze'){$('engine').value='amap';engineChange();}
      if(points.length>2&&!canStop())document.querySelector('[data-mode=Driving]').click();
      state.points=[points[0],points.at(-1)];
      waypoints=points.slice(1,-1);clearPlan();drawPins();
      if(map&&$('setup').hidden)fit();
      feedback('已同步三维场景中的 '+points.length+' 个点位。'+(map?'点击规划路线可查询地面路线。':'请连接高德地图。'));
    },
    provider:()=>map&&$('setup').hidden?{AMap,map,setView,satellite:()=>state.satellite}:null,
    collect(){
      const points=[state.points[0],...routeStops(),state.points[1]].map(({xy,label})=>({xy:[...xy],name:label}));
      return {points,path:state.current?.path?.map(p=>p.slice(0,2))||[],
        name:(map?'高德选区':'预设坐标')+' · '+$('scene').selectedOptions[0].textContent,live:!!map};
    },
    freeze(){
      pause();layer?.stop();geoTools?.pause();pick(-1);
      if(!map||!$('setup').hidden)return;
      stopRefresh();$('sync-flow').disabled=false;
      if($('plan').disabled)feedback('已暂停算路，请重新规划。');
      state.serial++;clearTimeout(state.queryTimer);$('plan').disabled=false;
      roadView={center:center(),zoom:map.getZoom?.(),pitch:map.getPitch(),rotation:map.getRotation?.(),satellite:state.satellite};
      map.remove(overlays());
    },
    resume(){
      if(!map||!$('setup').hidden)return;
      map.resize?.();
      $('map-anchor').hidden=!document.querySelector('#s-source');
      if(!roadView)return;
      setView(roadView.satellite);
      map.add(overlays());
      map.setZoomAndCenter(roadView.zoom||16,roadView.center,true);
      map.setPitch(roadView.pitch,true);
      map.setRotation?.(roadView.rotation||0,true);
      roadView=null;
    }
  });
  if(new URLSearchParams(location.search).get('lab')==='roads'){
    document.title='校园算法实验 · MICROMOUSE';
    const css=document.createElement('link');
    css.rel='stylesheet';css.href='./road-lab.css';document.head.append(css);
    $('road-lab-link').hidden=true;
    import('./road-lab.js').catch(()=>feedback('校园路网模块加载失败，请刷新重试。',true));
  }
})();
