import {strict as assert} from 'node:assert';
import {chromium} from './tests/inspection-browser.mjs';

const base = process.env.PLATFORM_URL || 'http://127.0.0.1:4192';
const bridge = 'http://127.0.0.1:8766';
const get = async url=>(await fetch(url)).json();
const status = ()=>get(base+'/api/device/status');
const drone = ()=>get(bridge+'/mission/status');
assert.equal((await status()).connected,false,'Disconnect the board before running this demo check.');
const initial=await drone();
assert.equal(initial.mode,'demo','Requires --demo --enable-control.');
assert.ok(['idle','completed','aborted'].includes(initial.state));
const b=await chromium.launch({channel:'chrome',headless:true});
const errors=[];
try{
 const page=await b.newPage({viewport:{width:1440,height:925},reducedMotion:'reduce'});
 page.setDefaultTimeout(15000);
 page.on('requestfailed',req=>{if(req.failure()?.errorText!=='net::ERR_ABORTED')console.log(req.failure()?.errorText, req.url())});
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,150))});
 await page.route('**/*',async route=>{
   const request=route.request(),url=request.url();
   if(request.method()==='POST'){
     if(url.startsWith(bridge)&&(await drone()).mode!=='demo')return route.abort();
     if(url.includes('/api/device/')&&!url.endsWith('/preview')){
       if(url.endsWith('/connect')?request.postDataJSON().mode!=='demo':(await status()).mode!=='demo')return route.abort();
     }
   }
   return route.continue();
 });
 const layout=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const shot=async (key,p=page)=>{await layout(p);await p.screenshot({path:'verification/devices-'+key+'.png',fullPage:true})};
 const phase=state=>page.locator('#phase').filter({hasText:state}).waitFor();
 const click=key=>page.locator('#'+key).click();
 try{
   await page.goto(base+'/');
   await page.locator('.device-link').click();
   await page.locator('#captions').filter({hasText:/11 步/}).waitFor();
   assert.match(await page.locator('#captions').innerText(),/11 步/);
   await click('connect');await phase('待命');
   await click('upload');await phase('已就绪');await click('start');await phase('执行中');
   await page.locator('#readings').filter({hasText:/[1-9] \/ 11/}).waitFor();
   await click('pause');await phase('暂停');
   await shot('robot');
   await click('pause');await phase('执行中');await phase('已完成');
   const result=await get(base+'/api/device/telemetry');
   assert.equal(result.trajectory.length,12);
   await click('upload');await phase('已就绪');await click('start');await click('stop');await phase('已停止');
   await click('connect');await phase('未连接');
   await page.locator('#flightTab').click();
   await page.locator('#captions').filter({hasText:/航程/}).waitFor();
   assert.equal(await page.locator('#method option').count(),9);
   await click('upload');await phase('已就绪');await click('start');await phase('执行中');
   await page.locator('#readings').filter({hasText:/1 \/ 8/}).waitFor();
   await click('pause');await phase('暂停');await shot('flight');
   await click('pause');await phase('执行中');await click('stop');await phase('已中止');
   await page.setViewportSize({width:390,height:844});await shot('mobile');
   await page.locator('#groundTab').click();await page.locator('#scene').filter({hasText:'课程迷宫'}).waitFor();await shot('small-grid');
   await page.goto(base+'/');await page.locator('#operation-cards button').first().waitFor();await layout(page);
   await page.setViewportSize({width:1280,height:870});await page.goto(base+'/#editor');
   const frame=page.frameLocator('#workbench-frame');
   const [tab]=await Promise.all([page.context().waitForEvent('page'),frame.getByText('发送到设备台 ↗',{exact:true}).click()]);
   await tab.locator('#scene').filter({hasText:'工作台'}).waitFor({timeout:10000});
   await tab.close();
   await page.goto(base+'/drone/#sitl');
   const [airtab]=await Promise.all([page.context().waitForEvent('page'),page.click('#to-devices')]);
   await airtab.locator('#scene').filter({hasText:'巡检台当前航点'}).waitFor({timeout:12000});
   await airtab.close();
   assert.deepEqual(errors,[]);
   console.log('Device demo passed: maze, flight, stop, resume, workbench handoff and mobile layouts.');
 }catch(e){console.error(await page.locator('body').innerText().catch(()=>''));throw e}
}finally{await b.close()}
