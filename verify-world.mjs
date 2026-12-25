import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import {plan} from './world/planner.js';
import {Journey} from './world/journey.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const algorithms=['astar','manhattan','dijkstra','jump','theta','jps','cost','bfs','dfs'];
for(const path of ['geo/dalian','helsinki/roads']){
  const g=JSON.parse(await fs.readFile('world/'+path+'.json','utf8'));
  g.index=new Map(g.nodes.map(n=>[n.id,n]));g.segments=new Map(g.edges.map(e=>[e.id,e]));
  let total=0;
  for(const a of g.sites)for(const b of g.sites)if(a!==b){
    for(const algorithm of algorithms){
      const p=plan(g,{start:a.id,goal:b.id,algorithm});
      assert(p.found,algorithm+' '+a.name+' '+b.name);
      assert(p.edges.every((id,i)=>{const e=g.segments.get(id);return e.a===p.path[i]&&e.b===p.path[i+1]||!e.oneway&&e.b===p.path[i]&&e.a===p.path[i+1]}));
      total++;
    }
  }
  const j=new Journey(g,{start:g.sites[0].id,goal:g.sites[1].id,explore:true});
  j.running=true;j.advance(99999);assert(j.finished&&j.replans===1);
  console.log(path,total,'passed, reroutes',j.replans);
}
const browser=await chromium.launch({channel:'chrome',headless:true});
const base=process.env.WORLD_BASE||'http://127.0.0.1:4190';
try{
  for(const width of [1366,390]){
    const p=await browser.newPage({viewport:{width,height:width===390?844:830}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
    p.setDefaultTimeout(9000);
    const map=p.frameLocator('#world-view');
    const tab=k=>p.locator('#workbench-tabs [data-work="'+k+'"]');
    await p.goto(base+'/index.html#world');
    await map.locator('#connect').waitFor();
    assert.equal(await p.locator('#workbench-title').innerText(),'高德地图');
    assert.equal(await p.locator('#standalone').getAttribute('href'),'world/amap.html?v=amap-1216');
    assert.equal(await p.locator('.hero-cta a[href="world/"]').count(),0);
    assert.equal(await map.locator('#maze-algo option').count(),9);
    assert(await map.locator('.masthead').isHidden());
    assert(await map.locator('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1));
    await p.screenshot({path:'verification/portal-amap-'+width+'.png'});
    await map.locator('#scene').selectOption('sh');
    await tab('editor').click();
    await p.locator('#frame-loading').waitFor({state:'hidden'});
    assert(await p.locator('#world-view').isHidden());
    assert(await p.locator('#workbench-frame').isVisible());
    assert(!p.url().endsWith('#world'));
    await tab('world').click();
    assert.equal(await map.locator('#scene').inputValue(),'sh');
    await p.click('#workbench-close');
    await p.waitForFunction(()=>location.hash!=='#world');
    await p.locator('.hero-cta [data-work=world]').click();
    assert.equal(await map.locator('#scene').inputValue(),'sh');
    await tab('home').click();
    const arena=p.frameLocator('#workbench-frame');
    await arena.locator('.arena-hero-actions [data-act="go:world"]').click();
    await map.locator('#connect').waitFor();
    assert(p.url().endsWith('#world'));
    for(const path of ['/world/','/plus/world/']){
      await p.goto(base+path);
      await p.waitForURL('**/index.html#world');
      await map.locator('#connect').waitFor();
    }
    await p.goto(base+'/plus/arena-workbench.html#world');
    await map.locator('#connect').waitFor();
    assert.deepEqual(errors,[]);
    console.log('Portal and standalone AMap integration OK',width);
    await p.close();
  }
}finally{await browser.close()}
