// Isolated browser smoke test. All HTTP traffic is intercepted. No live key is needed.
import assert from 'node:assert/strict';
import {chromium} from './inspection-browser.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const origin = 'http://127.0.0.1:4190';
const mock = `
  const calls = window.calls = { maps: [], search: [], layers: [], clicks: {} };
  class MockMap {
    constructor(_, options) {
      calls.maps.push(options); this.pitch = options.pitch;
      if(innerWidth===1440){
        this.customCoords={
          setCenter(center){this.center=center;},
          lngLatsToCoords(points){return points.map(([x,y])=>[(x-this.center[0])*74000,(y-this.center[1])*95000]);},
          getCameraParams(){
            const h=document.getElementById('s-map').clientHeight;
            return {near:1,far:5000,fov:90,up:[0,1,0],lookAt:[0,0,0],position:[0,0,h/2]};
          }
        };
      }
    }
    on(name, callback) {
      const old=calls.clicks[name];
      calls.clicks[name] = old?(...args)=>{old(...args);callback(...args)}:callback;
      if (name === 'complete') setTimeout(callback, 5);
    }
    lngLatToContainer(p){
      if(this.customCoords?.center){
        const el=document.getElementById('s-map');
        const [[u,v]]=this.customCoords.lngLatsToCoords([[p.lng,p.lat]]);
        return {x:el.clientWidth/2+u,y:el.clientHeight/2-v};
      }
      return {x:420+(p.lng-121.555)*74000,y:410-(p.lat-38.869)*95000}}
    getCenter(){return calls.center||[121.5558,38.868]}
    setRotation(){} getRotation(){return 0}
    getZoom(){return 16}
    setBounds(b){calls.bounds=b}
    setMapStyle(s){calls.style=s}
    setDefaultCursor() {}
    setZoomAndCenter(zoom, center) { calls.center = center; }
    setPitch(pitch) { this.pitch = pitch; calls.clicks.pitchchange(); }
    getPitch() { return this.pitch; }
    setLayers(data) { calls.layers.push(data); }
    add() {} remove() {} setFitView() {} zoomIn() {} zoomOut() {} destroy() {}
  }
  class LngLat {
    constructor(lng, lat) { this.lng = lng; this.lat = lat; }
    getLng() { return this.lng; } getLat() { return this.lat; }
  }
  class Service {
    constructor(options) { this.options = options; }
    search(a,b,done,callback) {
      if(callback){
        calls.via=done.waypoints;
        return callback('complete',{routes:[{time:200,distance:385,steps:[{instruction:'经过航点',path:[a,...calls.via,b]}]}]});
      }
      calls.search.push({ a,b, options:this.options });
      if (window.deferResponse) { window.deferred = done; return; }
      if (window.routeError) return done('no_data');
      const steps = [{ instruction: '通行 <b>路口</b>', path: [a,a, [121.45,31.25]] },
                     { instruction: '到达目的地', path: [[121.45,31.25],b]}];
      if(this.options.extensions==='all'&&window.useFlow)steps[0].tmcs=[{status:'拥堵',path:[[121.5571957,38.8703613],[121.557288,38.8701967]]}];
      const data = this instanceof Riding ? { rides: steps } : { steps };
      done('complete', { routes: [{...data, time: 600, distance: 3220}, {...data, time: 900, distance:4250}] });
    }
  }
  class Riding extends Service {}
  class Layer { constructor(props) { this.props = props; } }
  class Marker { setPosition(p) { calls.moved = p; } }
  class Polyline { constructor({path}) { calls.path = path; } }
  window.AMap = {
    Transfer:class {
      constructor(options){calls.transfer=options;}
      search(a,b,done){ done('complete',{plans:[{time:430,cost:2,distance:405,walking_distance:50,path:[a,b],
        segments:[{transit_mode:'BUS',transit:{path:[a,b],lines:[{name:'校区专线'}]}}]}]}); }
    },
    PlaceSearch:class {
      searchNearBy(keyword,p,d,done){calls.nearby=[keyword,d];done('complete',{poiList:{pois:[{name:'沿途停车场',location:p}]}})}
    },
    Bounds:class{constructor(sw,ne){this.sw=sw;this.ne=ne}}, Map: MockMap, LngLat, Marker, Polyline, createDefaultLayer: () => ({}), Buildings: Layer,
    TileLayer: { Satellite: Layer, Traffic: Layer, RoadNet: Layer },
    Driving: Service, Riding, Walking: Service, plugin: (name,done) => { calls.plugin = name; done(); }
  };
  window.mouseMapReady();
`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}, {width: 812, height: 375}]) {
    const page = await browser.newPage({viewport});
    const errors = [], attempted = [];
    page.setDefaultTimeout(4000);
    page.on('pageerror', error => errors.push(error.message));
    let fail = false;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && (url.pathname === '/glass.css' || url.pathname==='/studio/studio.css'||/^\/(?:studio|drone|world\/vendor)\/[\w.-]+\.js$/.test(url.pathname) || /^\/world\/(?:(?:amap|header|planner|map-lab|geo-tools|traffic-detail|transit)\.(?:js|html|css)|geo\/dalian\.json)$/.test(url.pathname))) {
        return route.fulfill({ path: fileURLToPath(new URL('..' + url.pathname, import.meta.url)) });
      }
      attempted.push(url.pathname);
      if (!fail && url.hostname === 'webapi.amap.com' && url.pathname === '/maps') {
        assert.equal(url.searchParams.get('v'), viewport.width === 390 ? '2.1Beta' : '2.0');
        return route.fulfill({ contentType: 'text/javascript', body: mock });
      }
      return route.abort();
    });
    const byId = id => page.locator('#' + id);
    const click = id => byId(id).click();
    const text = id => byId(id).textContent();
    const calls = field => page.evaluate(field => window.calls[field], field);
    await page.goto(origin + '/world/amap.html');
    assert.equal(await text('status'), '未连接');
    assert(await byId('plan').isDisabled());
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (process.env.AMAP_PREVIEW) {
      await page.screenshot({ path: join(process.env.AMAP_PREVIEW, 'micromouse-amap-' + viewport.width + '.png'), fullPage: true });
    }
    await byId('scene').selectOption('cq');
    if (viewport.width === 390) await click('terrain');
    await click('swap');
    await click('proxy');
    await byId('key').fill('MOCK');
    await byId('secret').fill('https://example.com/wrong');
    await click('connect');
    assert(await byId('failure').isVisible());
    assert.deepEqual(attempted, []);
    if (viewport.width === 812) {
      await byId('secret').fill('https://example.com/_AMapService');
    } else {
      await click('proxy');
      await byId('secret').fill('MOCK');
    }
    await click('connect');
    await byId('setup').waitFor({state:'hidden'});
    assert.deepEqual(attempted, ['/maps']);
    assert.equal(await byId('key').inputValue(), '');
    assert.equal(await byId('secret').inputValue(), '');
    assert.equal(await text('init-count'), '1');
    assert.equal(await text('search-count'), '0');
    assert.equal((await calls('maps'))[0].viewMode, '3D');
    assert.equal(!!(await calls('maps'))[0].terrain, viewport.width === 390);
    if(viewport.width===1440){
      await byId('scene').selectOption('dlou');
      await byId('engine').selectOption('maze');
      await click('maze-compare');
      await page.waitForFunction(()=>document.querySelectorAll('#maze-results button').length===9);
      await click('maze-block');
      await page.waitForFunction(()=>document.querySelector('#feedback').textContent.includes('封闭 1'));
      await click('maze-clear');
      await byId('engine').selectOption('amap');
    }
    await click('satellite');
    await click('traffic');
    await click('building');
    assert.equal((await calls('layers'))[1].at(-1).props.interval, 180);
    await click('pitch');
    assert.equal(await text('pitch'), '倾斜');
    await click('start');
    await page.evaluate(() => calls.clicks.click({lnglat:new AMap.LngLat(121.5,31.2)}));
    await page.locator('[data-mode="Driving"]').click();
    await click('plan');
    assert.equal((await calls('search'))[0].options.policy, 4);
    assert.equal((await calls('search'))[0].a.lng, 121.5);
    assert.equal(await text('duration'), '10 分钟');
    assert.equal(await text('distance'), '3.22 公里');
    assert.equal(await page.locator('#steps b').count(), 0);
    assert.equal((await calls('path')).length, 3);
    await page.locator('#choices button').nth(1).click();
    assert.equal(await text('duration'), '15 分钟');
    await click('play');
    await page.waitForFunction(() => window.calls.moved?.length === 2);
    await click('play');
    await page.evaluate(() => {
      const set = window.setInterval, clear = window.clearInterval;
      window.setInterval = (cb, ms, ...args) => {
        if (ms !== 180000) return set(cb, ms, ...args);
        window.replan = cb;
        return -10;
      };
      window.clearInterval = id => {
        if (id === -10) delete window.replan;
        else clear(id);
      };
    });
    await click('auto');
    await page.evaluate(() => window.replan());
    assert.equal(await text('search-count'), '2');
    await click('play');
    await page.evaluate(() => window.replan());
    assert.equal(await text('search-count'), '2');
    await page.locator('[data-mode="Riding"]').click();
    assert(await page.evaluate(() => !window.replan));
    assert(!(await byId('auto').isChecked()));
    assert(await byId('results').isHidden());
    await click('plan');
    assert.equal(await calls('plugin'), 'AMap.Riding');
    assert.equal(await text('duration'), '10 分钟');
    await page.locator('[data-mode="Walking"]').click();
    await page.evaluate(() => { window.deferResponse = true; });
    await click('plan');
    await click('swap');
    await page.evaluate(() => { window.deferred('no_data'); window.deferResponse = false; window.routeError = true; });
    assert.equal(await text('feedback'), '设置已更新，请重新规划。');
    await click('plan');
    assert((await text('feedback')).includes('没有返回可用路线'));
    assert.equal(await text('search-count'), '5');
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await byId('scene').selectOption('dlou');
    await byId('engine').selectOption('maze');
    await page.evaluate(()=>{window.routeError=false;window.useFlow=true});
    await click('sync-flow');
    await byId('actions').waitFor({state:'visible'});
    assert.match(await text('flow-note'),/1 个减速/);
    await click('night');assert.equal(await calls('style'),'amap://styles/darkblue');
    await page.locator('#nearby button').first().click();
    assert.deepEqual(await calls('nearby'),['停车场',1000]);
    assert.match(await text('search-results'),/沿途停车场/);
    await click('run-race');
    await click('map-pause');
    assert((await calls('bounds')).sw);
    assert.equal(await page.locator('#map-counts b').count(),4);
    await click('map-step');
    await click('map-stop');
    await click('run-one');
    assert.equal(await page.locator('#map-counts b').count(),1);
    await click('map-stop');
    const download=page.waitForEvent('download');await click('export-nine');
    assert.match((await download).suggestedFilename(),/csv$/);
    await click('swap');
    assert.match(await text('flow-note'),/静态车速/);
    await page.evaluate(()=>{window.useFlow=false});
    await click('sync-flow');await byId('actions').waitFor({state:'visible'});
    assert.match(await text('flow-note'),/无可匹配/);
    await click('reset-flow');await byId('actions').waitFor({state:'visible'});
    await page.evaluate(()=>{window.deferResponse=true;window.deferred=null});
    await click('sync-flow');await page.waitForFunction(()=>!!window.deferred);
    await click('swap');
    await page.evaluate(()=>{window.deferred('no_data');window.deferResponse=false});
    assert(await byId('actions').isHidden());
    assert.match(await text('flow-note'),/静态车速/);
    assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await byId('engine').selectOption('amap');
    await byId('scene').selectOption('sh');
    await byId('scene').selectOption('dlou');
    await page.locator('[data-mode=Transfer]').click();
    await byId('transit-policy').selectOption('2');
    await click('plan');
    assert.equal((await calls('transfer')).city,'大连');
    assert.equal((await calls('transfer')).policy,2);
    assert.match(await text('transit-summary'),/校区专线/);
    assert.match(await text('transit-summary'),/步行 50 m/);
    await page.locator('[data-mode=Driving]').click();
    assert(await byId('transit-summary').isHidden());
    await click('add-waypoint');
    await page.evaluate(()=>calls.clicks.click({lnglat:new AMap.LngLat(121.555,38.8687)}));
    await click('plan');
    assert.deepEqual(await calls('via'),[[121.555,38.8687]]);
    if(viewport.width!==812){
      page.setDefaultTimeout(12000);
      const ready=()=>byId('s-status').filter({hasText:'航线已生成'}).waitFor();
      await click('route-to-studio');
      await page.locator('#s-overlay[data-projection="'+(viewport.width===1440?'elevated':'ground')+'"]').waitFor();
      await ready();
      assert.match(await text('s-count'),/3/);
      assert.match(await text('s-geo-note'),/地面路线/);
      await click('s-to-road');
      assert.equal(await page.locator('#waypoint-list > *').count(),1);
      await page.locator('#waypoint-list button').last().click();
      await click('build-here');await ready();
      await click('s-footprints');
      await byId('s-geo-file').setInputFiles(fileURLToPath(new URL('../examples/campus-footprints.geojson',import.meta.url)));
      await page.locator('#s-geo-form [type=submit]').click();
      await byId('s-upload').waitFor({state:'hidden'});
      assert.match(await text('s-summary'),/5 栋/);
      await ready();
      await click('s-next');
      await click('s-play');
      await page.waitForFunction(()=>document.querySelector('#s-progress').value>0);
      await click('s-play');
      await click('s-local');
      assert(await byId('s-view').isVisible());
      await click('s-aerial');
      assert(await byId('s-overlay').isVisible());
      await page.locator('[data-atlas=studio]').click();
      await click('s-to-road');
      await click('start');
      await page.evaluate(()=>calls.clicks.click({lnglat:new AMap.LngLat(120,35)}));
      await click('build-here');
      await byId('atlas-error').filter({hasText:'20 公里'}).waitFor();
      assert(await byId('roads').isVisible());
      await click('map-anchor');await ready();
      assert.match(await text('s-summary'),/5 栋/);
      await page.locator('[data-atlas=world]').click();
      assert.equal((await calls('maps')).length,1);
      assert(!(await page.evaluate(()=>JSON.stringify([sessionStorage,localStorage]).includes('MOCK'))));
    }
    fail = true;
    await click('disconnect');
    await byId('setup').waitFor({state:'visible'});
    await byId('key').fill('MOCK');
    await byId('secret').fill('MOCK');
    await click('connect');
    await byId('failure').waitFor({state:'visible'});
    assert.equal(await text('status'), '连接失败');
    await click('connect');
    await page.waitForFunction(() => document.getElementById('status').textContent === '未连接');
    assert.deepEqual(errors, []);
    assert.deepEqual(attempted, ['/maps', '/maps']);
    console.log('AMap UI (mock, no network)', viewport.width, 'passed');
    await page.close();
  }
} finally { await browser.close(); }
