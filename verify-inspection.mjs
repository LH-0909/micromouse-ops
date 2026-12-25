import {chromium} from './tests/inspection-browser.mjs';
import {strict as assert} from 'node:assert';
const browser=await chromium.launch({channel:'chrome',headless:true});
const errors=[];
try {
  for (const [width,height] of [[390,844],[1440,900],[1280,720],[1920,1080]]) {
    console.log('viewport', width,height);
    const page=await browser.newPage({viewport:{width,height}});
    page.on('pageerror',e=>{errors.push(e.stack);console.log(e.stack);});
    page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log(m.text());}});
    await page.goto((process.env.PLATFORM_URL||'http://127.0.0.1:4192')+'/drone/',{waitUntil:'networkidle'});
    await page.locator('#loading').waitFor({state:'hidden',timeout:20000}).catch(async err=>{
      console.log(await page.locator('body').innerText());
      await page.screenshot({path:'verification/uav-error.png'});throw err;
    });
    await page.waitForFunction(()=>!document.querySelector('#play').disabled);
    await page.waitForTimeout(650);
    assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    console.log('Visible stations:',await page.locator('.marker:not([hidden]) span:visible').allTextContents());
    console.log(width,await page.evaluate(()=>[innerWidth,document.body.scrollWidth,document.body.scrollHeight,document.querySelector('#phase').textContent]));
    await page.screenshot({path:'verification/uav-'+width+'.png',fullPage:true});
    if(width===390){
      await page.click('#planning');
      await page.waitForFunction(()=>!document.querySelector('#plan').disabled);
      await page.screenshot({path:'verification/uav-plan-mobile.png'});
    }
    if(width===1280){
      await page.click('#planning');
      await page.waitForFunction(()=>!document.querySelector('#plan').disabled);
      await page.screenshot({path:'verification/uav-plan-compact.png'});
      const clipped=await page.locator('#clearance').evaluate(el=>el.getBoundingClientRect().bottom>el.closest('.parameter-scroll').getBoundingClientRect().bottom);
      assert.equal(clipped,false,'Default flight controls should fit at 720p');
    }
    if(width===1440) {
      await page.screenshot({path:'assets/screen-drone.png'});
      for(const mode of ['overview','top','follow']){
        await page.locator('[data-view="'+mode+'"]').click();await page.waitForTimeout(1200);
        if(mode!=='follow')await page.screenshot({path:'verification/uav-'+mode+'.png'});
      }
      await page.click('#light'); await page.waitForTimeout(500);
      await page.screenshot({path:'verification/uav-day.png'});
      await page.click('#planning');
      await page.waitForFunction(()=>!document.querySelector('#plan').disabled);
      await page.screenshot({path:'verification/uav-plan.png'});
      await page.click('#compare');
      await page.waitForFunction(()=>document.querySelectorAll('#compare-list button:enabled').length===9);
      await page.screenshot({path:'verification/uav-compare.png'});
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
