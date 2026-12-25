import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
import {withInspection} from './tests/inspection-browser.mjs';
import {segmentClear} from './drone/planner.js';
import {permanent} from './drone/site.js';

for(const [width,height] of [[1440,900],[390,844]]){
  await withInspection(width,height,async p=>{
    p.on('console',msg=>{if(msg.type()==='error')console.error(width,msg.text());});
    const ready=async()=>{
      try {await p.locator('#play:enabled').waitFor();}
      catch(error){
        console.error(width,await p.evaluate(()=>['loading','phase','log'].map(id=>document.getElementById(id)?.textContent)));
        throw error;
      }
    };
    const value=id=>p.locator('#'+id).textContent();
    const fill=meters=>p.fill('#cruise-input',String(meters));
    const apply=async meters=>{
      await fill(meters);
      await p.click('#cruise-apply');
      await p.waitForFunction(m=>document.querySelector('#height-goal').textContent==='巡航 '+m+' m'&&!document.querySelector('#play').disabled, meters);
    };
    const at=meters=>p.waitForFunction(m=>document.querySelector('#height').textContent===m+'.0'&&/巡航中|侧向绕行/.test(document.querySelector('#phase').textContent),meters);
    const shot=name=>p.screenshot({path:'verification/cruise-'+width+'-'+name+'.jpg',quality:90,fullPage:true});
    const reset=async()=>{
      await p.click('#reset');
      await p.locator('#play:enabled').waitFor();
    };
    assert.equal(await p.inputValue('#cruise-input'),'25');
    assert.equal(await p.getAttribute('#cruise-slider','min'),'10');
    assert.equal(await p.getAttribute('#cruise-slider','max'),'120');
    for(const invalid of ['','9','121','21.5']){
      await fill(invalid);
      assert(await p.isDisabled('#cruise-apply'));
      assert(await p.isVisible('#cruise-error'));
    }
    await apply(20);
    await p.click('#profile-toggle');
    assert(await p.isVisible('#profile-chart'));
    await p.selectOption('#speed','8');
    await p.click('#play');await at(20);
    await p.waitForFunction(()=>document.querySelector('#progress').value>0);
    const before=await p.locator('#progress').evaluate(el=>el.value);
    await apply(31);await at(31);
    await apply(23);await at(23);
    assert(await p.locator('#progress').evaluate(el=>el.value)>=before);
    await p.selectOption('#speed','1');
    await p.waitForTimeout(3350);
    await shot('profile');
    await p.click('#play');
    assert.match(await value('phase'),/暂停/);
    await p.click('#records');
    const download=p.waitForEvent('download');
    await p.click('#export');
    const data=JSON.parse(await readFile(await (await download).path(),'utf8'));
    assert.equal(data.parameters.cruiseAltitude,23);
    assert.equal(data.result.cruiseAltitude,23);
    assert.ok(data.localMission.distance>0);
    for(let i=1;i<data.path.length;i++){
      assert(segmentClear(data.path[i-1],data.path[i],permanent,data.parameters.clearance));
    }
    await p.click('#history [data-close]');
    await apply(17);
    assert.match(await value('phase'),/暂停/);
    await p.reload();
    await ready();
    assert.equal(await p.inputValue('#cruise-input'),'17');
    await p.click('#planning');
    await p.selectOption('#algorithm','bfs');
    await p.fill('#altitude-value','20');
    await p.locator('#plan:enabled').waitFor();
    await p.click('#compare');
    await p.waitForFunction(()=>document.querySelectorAll('#compare-list button:enabled').length===9);
    await p.click('[data-method=theta]');
    await p.click('#plan');
    assert.equal(await p.inputValue('#cruise-input'),'20');
    await reset();
    await p.selectOption('#speed','32');
    await p.click('#play');
    await p.waitForFunction(()=>document.querySelectorAll('#targets .done').length===1);
    await apply(28);
    await at(28);
    assert.equal(await p.locator('#targets .done').count(),1);
    await p.click('#play');
    await p.click('#records');
    const log=await value('log');
    assert.equal(log.match(/西港灯塔 · 已完成模拟采样/g)?.length,1);
    assert.equal(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
    if(width===1440){
      await p.goto((process.env.PLATFORM_URL||'http://127.0.0.1:4192')+'/drone/#avoid');
      await p.locator('#route-name').filter({hasText:'西区低空避障'}).waitFor();
      await ready();
      assert.equal(await value('route-name'),'西区低空避障');
      assert.equal(await value('avoidance-type'),'绕行＋越障');
      await p.selectOption('#speed','4');
      await p.click('#play');
      await p.waitForFunction(()=>document.querySelector('#phase').textContent.includes('爬升避障'));
      await p.waitForFunction(()=>document.querySelector('#phase').textContent.includes('越障飞行'));
      assert.equal(await value('height'),'35.0');
      await shot('overflight');
      await p.waitForFunction(()=>document.querySelector('#phase').textContent.includes('避障回落'));
      await p.waitForFunction(()=>document.querySelector('#phase').textContent.includes('侧向绕行'));
      assert.equal(await value('height'),'25.0');
      await shot('bypass');
      await p.waitForFunction(()=>document.querySelector('#progress').value===100);
      assert.equal(await value('height'),'25.0');
      console.log('West campus: automatic climb to 35 m, return to 25 m, lateral bypass and arrival passed');
    }
    console.log(width,'climb, descent, profile, pause, persistence, automatic avoidance, all nine planners and completed samples passed');
  });
}
