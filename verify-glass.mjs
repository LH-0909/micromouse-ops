import {strict as assert} from 'node:assert';
import {mkdir} from 'node:fs/promises';
import {chromium} from './tests/inspection-browser.mjs';
import {modules} from './plus/workspaces.js';
const browser=await chromium.launch({channel:'chrome',headless:true});
const base=process.env.PLATFORM_URL||'http://127.0.0.1:4192';
const previews=process.argv.includes('--previews');
const errors=[];
await mkdir('verification',{recursive:true});
if(previews)await mkdir('assets/workspaces',{recursive:true});
try {
 for(const width of [1440,390]){
  const p=await browser.newPage({viewport:{width,height:width===390?844:900},reducedMotion:'reduce'});
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.message);});
  p.on('response',r=>{if(r.status()>=400&&r.url().startsWith(base))errors.push(r.url());});
  const shot=async key=>p.screenshot({path:'verification/glass-'+width+'-'+key+'.jpg',quality:89,animations:'disabled'});
  async function layout(frame,key){
    await frame.evaluate(()=>document.fonts.ready);
    const result=await frame.evaluate(()=>{
      const style=getComputedStyle(document.documentElement);
      const colors=['ivory','ink','accent'].map(key=>style.getPropertyValue('--mg-'+key).trim());
      return [innerWidth,document.documentElement.scrollWidth,colors.join(' ')];
    });
    if(result[1]>result[0]+2||result[2]!=='#f6f3ee #171513 #d4521c')errors.push({key,width,result});
  }
  await p.goto(base+'/');await p.locator('.hero.has-airframe,.hero.no-airframe').waitFor();
  await layout(p,'portal');
  await p.waitForTimeout(260);
  await shot('portal');
  await p.click('#hero-play');
  await p.locator('#demo-dialog[open]').waitFor();
  await p.click('#demo-toggle');
  await shot('demo');
  await p.click('#demo-close');
  if(width>400)for(const id of ['operations','modes','algorithms','systems','telemetry']){
    await p.locator('#'+id).evaluate(el=>el.scrollIntoView({behavior:'instant',block:'start'}));
    await p.waitForTimeout(220);
    await p.locator('#'+id+' img').evaluateAll(list=>Promise.all(list.map(el=>{
      el.loading='eager';return el.decode();
    })));
    await shot('section-'+id);
  }
  for(const tab of await p.locator('.filter-tabs [role=tab]').all()){
    await tab.evaluate(el=>el.click());
    await p.locator('#operation-cards img').evaluateAll(imgs=>Promise.all(imgs.map(img=>{img.loading='eager';return img.decode();})));
  }
  await p.locator('#all-workspaces').evaluate(el=>el.click());
  assert.equal(await p.locator('#workspace-grid button:visible').count(),modules.length);
  await layout(p,'workspace-grid');
  await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await p.click('.hero-cta [data-work=race]');
  const frame=p.frameLocator('#workbench-frame');
  const waitReady=async()=>p.locator('#frame-loading').waitFor({state:'hidden',timeout:19000});
  await waitReady();
  for(const {key,name} of modules.filter(m=>m.key!=='drone')){
    await p.locator('#workbench-tabs [data-work="'+key+'"]').click();
    await waitReady();
    assert.equal(await p.locator('#workbench-title').textContent(),name);
    let target=p.locator('#workbench-frame'),current=frame;
    if(key==='planner'){
      target=frame.locator('#volume-view');current=frame.frameLocator('#volume-view');
      await current.locator('#space').waitFor();
    } else if(key==='world'){
      target=p.locator('#world-view');current=p.frameLocator('#world-view');
      await current.locator('#planner').waitFor();
    }else {
      await frame.locator('#content').waitFor();
    }
    await p.waitForTimeout(200);
    const inner=await (await target.elementHandle()).contentFrame();
    await layout(inner,key);
    await shot(key);
    if(previews&&width===1440)await target.screenshot({path:'assets/workspaces/'+key+'.jpg',quality:90,animations:'disabled'});
    console.log(width,key);
  }
  await p.locator('#workbench-tabs [data-work=drone]').click();
  await p.locator('#play:enabled').waitFor();await layout(p,'drone');await shot('drone');
  await p.goto(base+'/world/road-lab.html');await p.locator('#road-lab').waitFor();await layout(p,'roads');
  await p.locator('#road-solve:enabled').waitFor();
  await shot('roads');
  await p.click('#road-solve');
  await p.locator('#road-results:visible').waitFor();
  await shot('roads-result');
  await p.click('#road-studio');
  await p.locator('#s-status').filter({hasText:'航线已生成'}).waitFor();
  assert.match(await p.locator('#s-geo-note').innerText(),/地面路线/);
  await p.close();
 }
 assert.deepEqual(errors,[]);
 console.log('Portal, all '+modules.length+' modules and local road lab passed at both widths.');
} finally {await browser.close();}
