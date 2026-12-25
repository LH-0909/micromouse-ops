import {strict as assert} from 'node:assert';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {withInspection} from './tests/inspection-browser.mjs';
const python=process.env.PYTHON || (process.platform==='win32'?'py':'python3');
const port=18766;
const bridge=spawn(python,[...(python==='py'?['-3']:[]),'-B','sim/drone_bridge.py','--demo','--port',String(port)],{windowsHide:true});
try{
  await Promise.race([once(bridge.stdout,'data'),once(bridge,'exit').then(()=>{throw Error('demo service exited');})]);
  await withInspection(1380,860,async page=>{
    await page.selectOption('#speed','8');
    await page.click('#play');
    await page.waitForFunction(()=>document.querySelector('#progress').value>2);
    await page.click('#link');
    await page.fill('#bridge','http://127.0.0.1:'+port);
    await page.click('#connect');
    const source=page.locator('#source');
    await page.waitForFunction(()=>document.querySelector('#source').textContent==='BRIDGE DEMO');
    console.log(await page.locator('#bridge-status').textContent());
    await page.click('#connection [data-close]');
    await page.waitForTimeout(700);
    await page.screenshot({path:'verification/uav-demo.png'});
    assert(await page.locator('#play').isHidden());
    assert.match(await page.locator('#battery').textContent(),/%/);
    bridge.kill();
    await page.waitForFunction(()=>document.querySelector('#source').textContent==='LINK LOST');
    assert.equal(await page.locator('#battery').textContent(),'—');
    await page.click('#local');
    assert.equal(await source.textContent(),'本地仿真');
    assert.equal(await page.locator('#flight-state').textContent(),'已暂停');
    assert((await page.locator('#progress').evaluate(el=>el.value))>0);
    console.log('Demo, disconnect, local state recovery passed');
  });
}finally{if(!bridge.killed)bridge.kill();}
