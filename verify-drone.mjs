import {strict as assert} from 'node:assert';
import {writeFile} from 'node:fs/promises';
import {withInspection} from './tests/inspection-browser.mjs';

const report=[];
for(const [width,height] of [[1440,900],[390,844]]){
  await withInspection(width,height,async page=>{
    const text=id=>page.locator('#'+id).textContent();
    await page.click('#planning');
    await page.selectOption('#algorithm','bfs');
    assert(await page.isEnabled('#altitude'));
    assert.equal(await page.inputValue('#altitude-value'),'25');
    await page.selectOption('#algorithm','dijkstra');
    await page.selectOption('#clearance','4');
    await page.click('#plan');
    await page.waitForFunction(()=>!document.querySelector('#play').disabled);
    assert.match(await text('log'),/Dijkstra/);
    await page.locator('#targets li button').first().click();
    await page.click('[data-view="follow"]');
    await page.selectOption('#speed','8');
    await page.click('#play');
    await page.waitForFunction(()=>document.querySelector('#progress').value>2);
    await page.click('#play');
    const progress=await text('percent');
    await page.click('#obstacle');
    await page.waitForFunction(()=>!document.querySelector('#obstacle').disabled);
    assert.match(await text('log'),/剩余航线受阻/);
    assert.equal(await text('flight-state'),'已暂停');
    await page.waitForTimeout(900);
    const phase=await text('phase');
    const overflow=await page.evaluate(()=>document.body.scrollWidth>innerWidth);
    assert(!overflow);
    await page.screenshot({path:'verification/drone-'+width+'.png',fullPage:true});
    report.push({width,progress,phase,metrics:await text('metrics'),log:await text('log'),overflow});
    await page.click('#reset');
    await page.waitForFunction(()=>!document.querySelector('#play').disabled);
    await page.waitForFunction(()=>document.querySelector('#percent').textContent==='0%');
    assert.equal(await text('flight-state'),'待执行');
    const snap=page.waitForEvent('download');await page.click('#camera');
    assert.match((await snap).suggestedFilename(),/\.png$/);
  });
}
console.log(JSON.stringify(report));
await writeFile('verification/drone-ui.json',JSON.stringify(report,null,2));
