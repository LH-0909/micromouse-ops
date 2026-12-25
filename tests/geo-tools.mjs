// Isolate the tool adapter from map credentials, live quotas and device location.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from './inspection-browser.mjs';

const origin='http://127.0.0.1:4190';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  for(const [width,height] of [[1440,900],[390,844],[812,375]]){
    const p=await browser.newPage({viewport:{width,height}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(4500);
    await p.route('**/*',route=>{
      const {pathname,origin:base}=new URL(route.request().url());
      if(base===origin && ['/glass.css','/world/amap.css','/world/geo-tools.css','/world/geo-tools.js'].includes(pathname)){
        return route.fulfill({path:fileURLToPath(new URL('..'+pathname,import.meta.url))});
      }
      if(base===origin && pathname==='/')return route.fulfill({contentType:'text/html',body:`
        <link rel="stylesheet" href="glass.css">
        <link rel="stylesheet" href="world/amap.css">
        <link rel="stylesheet" href="world/geo-tools.css">
        <main><aside></aside><section id="stage"><div id="map"></div><div id="setup" hidden></div>
        <div id="map-tools"><div class="layers"><button>三维楼块</button><button>卫星影像</button><button>深色</button><button>实时路况</button></div>
        <div class="view"><button>＋</button><button>−</button><button>俯视</button><button>跟随</button><button>定位</button></div>
        <div id="geo-tools"></div></div></section></main>
      `});
      errors.push(pathname);return route.abort();
    });
    await p.goto(origin+'/');
    await p.evaluate(async()=>{
      const {mountGeoTools}=await import('/world/geo-tools.js');
      const state=window.state={added:0,location:0,angle:0,pitch:45,plugins:[]};
      const fakeMap={
        add(arr){state.added+=arr.length;},remove(arr){state.added-=arr.length;},
        setFitView(){state.fit=true;},setZoomAndCenter(){},setDefaultCursor(){},on(){},
        getPitch:()=>state.pitch,getRotation:()=>state.angle,
        setPitch:v=>state.pitch=v,setRotation:v=>state.angle=v
      };
      const services={
        Geocoder:class{
          getLocation(query,cb){
            cb('complete',{geocodes:[{location:[121.45,38.85],formattedAddress:query}]});
          }
          getAddress(p,cb){
            if(state.fails)return cb('error',{info:'private error'});
            if(state.defer)window.reply=cb;
            else cb('complete',{regeocode:{formattedAddress:'测试地址 <u>模拟</u>'}});
          }
        },
        DistrictSearch:class{
          constructor(opts){state.options=opts;}
          search(name,cb){cb('complete',{districtList:[{name,adcode:210200,boundaries:[[[0,0],[1,0],[1,1]]]}]});}
        },
        Weather:class{
          getLive(city,cb){cb(null,{city,temperature:32,weather:'晴',reportTime:'2026-01-01 12:10'});}
          getForecast(city,cb){cb(null,{city,forecasts:[{date:'2026-01-02',dayWeather:'阴',dayTemp:25,nightTemp:18}]});}
        },
        Geolocation:class{
          getCurrentPosition(cb){state.location++;cb('complete',{position:{lng:121.5,lat:38.8},accuracy:10});}
        }
      };
      const AMap={Polygon:class{},Polyline:class{},Marker:class{},
        GeometryUtil:{distanceOfLine:()=>2125,ringArea:()=>215},
        plugin(name,cb){const key=name.split('.')[1];state.plugins.push(key);AMap[key]=services[key];cb();}
      };
      window.geo=mountGeoTools({AMap,map:fakeMap,centerStage(){},notice(){},
        setEndpoint(i,p,name){state.endpoint={i,p,name};},getCenter:()=>[121.5,38.8],
        getPoints:()=>[{xy:[121,38]},{xy:[122,39]}],getCity:()=>'大连'});
    });
    const stat=key=>p.evaluate(key=>state[key],key);
    const cmd=label=>p.getByRole('button',{name:label,exact:true}).click();
    const click=(lng,lat)=>p.evaluate(([x,y])=>geo.handleClick({lnglat:{getLng:()=>x,getLat:()=>y}}),[lng,lat]);
    const output=()=>p.locator('#geo-output').textContent();
    const tool=key=>p.locator('[data-geo="'+key+'"]').click();
    const back=()=>cmd('返回地图工具');
    await cmd('地图工具');
    const dock=await p.locator('#geo-tools').boundingBox();
    const layer=await p.locator('.layers').boundingBox(), zoom=await p.locator('.view').boundingBox();
    assert(dock.y>=layer.y+layer.height && dock.x+dock.width<=zoom.x);
    assert.equal(await click(1,2),false);
    await tool('distance');
    assert.equal(await click(1,2),true);
    await click(2,3);
    assert.match(await output(),/2.13 km/);
    await cmd('完成测量');assert.equal(await click(2,4),false);
    await cmd('撤销一点');assert.equal(await stat('added'),1);
    await cmd('清除');assert.equal(await stat('added'),0);
    await back();await tool('area');
    await click(1,2);await click(2,3);await click(1,3);
    assert.match(await output(),/215.0 m²/);
    await back();await tool('point');await click(121,38.5);
    assert.equal(await p.locator('#geo-output u').count(),0);
    await cmd('设为终点');
    assert.deepEqual(await stat('endpoint'),{i:1,p:[121,38.5],name:'测试地址 <u>模拟</u>'});
    await cmd('地图工具');await tool('point');
    await p.locator('#geo-content input').fill('测试地址 18 号');await cmd('查询');
    assert.match(await output(),/121.450000, 38.850000/);
    await p.locator('#geo-content input').fill('122.9， 40.8');await cmd('查询');
    assert.match(await output(),/122.900000, 40.800000/);
    await p.locator('#geo-content input').fill('190,100');await cmd('查询');
    assert.match(await output(),/超出范围/);
    await p.evaluate(()=>state.fails=true);await cmd('查中心');
    assert.match(await output(),/地址未返回/);
    assert.doesNotMatch(await output(),/private error/);
    await p.evaluate(()=>state.fails=false);
    await p.evaluate(()=>state.defer=true);
    await cmd('查起点');await back();
    await p.evaluate(()=>window.reply('complete',{regeocode:{formattedAddress:'过期结果'}}));
    assert.equal(await output(),'');
    await tool('district');await cmd('查询');
    assert.equal(await stat('added'),1);assert.equal(await stat('fit'),true);
    assert.equal((await stat('options')).extensions,'all');
    await cmd('隐藏边界');assert.equal(await stat('added'),0);
    await back();await tool('weather');await cmd('实况');
    assert.match(await output(),/32 °C/);await cmd('预报');assert.match(await output(),/18–25/);
    await back();await tool('view');await cmd('正北俯视');assert.equal(await stat('pitch'),0);
    await back();await tool('locate');assert.equal(await stat('location'),0);
    await cmd('获取当前位置');assert.equal(await stat('location'),1);
    assert.match(await output(),/定位精度约 10 m/);
    await p.evaluate(()=>{geo.pause();geo.destroy();});
    assert.equal(await stat('added'),0);
    assert.deepEqual(errors,[]);
    await p.close();
    console.log(width,'map tools passed with simulated SDK responses');
  }
} finally {await browser.close();}
