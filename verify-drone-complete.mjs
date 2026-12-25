import {strict as assert} from 'node:assert';
import {readFile,writeFile} from 'node:fs/promises';
import {withInspection} from './tests/inspection-browser.mjs';

await withInspection(1440,900,async page=>{
  await page.selectOption('#speed','32');
  await page.click('#play');
  await page.waitForFunction(()=>document.querySelectorAll('#targets .done').length===1);
  await page.click('#obstacle');
  await page.waitForFunction(()=>document.querySelector('#phase').textContent.includes('任务完成'),null,{timeout:45000});
  await page.waitForFunction(()=>document.querySelector('#progress').value===100);
  const result={
    done:await page.locator('#targets li.done').count(),height:await page.locator('#height').textContent(),
    phase:await page.locator('#phase').textContent(),log:await page.locator('#log').textContent()};
  assert.equal(result.done,3);
  assert.equal(result.height,'25.0');
  await page.screenshot({path:'verification/drone-complete.png'});
  await page.click('#records');
  const download=page.waitForEvent('download');
  await page.click('#export');
  const data=JSON.parse(await readFile(await (await download).path(),'utf8'));
  assert.equal(data.localMission.phase,'complete');
  assert.equal(data.records.filter(r=>r.message.includes('已完成模拟采样')).length,3);
  assert.equal(data.temporaryObstacles.length,1);
  assert.equal(data.result.legs.length,3);
  console.log(result);
  await writeFile('verification/drone-complete.json',JSON.stringify(result,null,2));
});
