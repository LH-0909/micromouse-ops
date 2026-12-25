import {strict as assert} from 'node:assert';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {withInspection} from './tests/inspection-browser.mjs';

const python=process.env.PYTHON || (process.platform==='win32'?'py':'python3');
await withInspection(1440,900,async page=>{
  for(const firmware of ['PX4','ArduPilot']){
    const child=spawn(python,[...(python==='py'?['-3']:[]),'-B','tests/sitl-feed.py',firmware],{windowsHide:true});
    child.stderr.on('data',data=>console.error(String(data)));
    try {
      const [ready]=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Install sim/requirements.txt before testing.');})]);
      const {port}=JSON.parse(String(ready));
      await page.click('#link');
      await page.fill('#bridge','http://127.0.0.1:'+port);
      await page.click('#connect');
      const source=name=>page.waitForFunction(label=>document.querySelector('#source').textContent===label,name,{timeout:9000});
      await source(firmware);
      await page.click('#connection [data-close]');
      await page.waitForFunction(()=>document.querySelector('#course').textContent==='090');
      assert.equal(await page.locator('#height').textContent(),'8.5');
      assert.equal(await page.locator('#velocity').textContent(),'5.0');
      assert.equal(await page.locator('#battery').textContent(),'—');
      child.stdin.end('stop\n');
      await source('LINK STALE');
      await page.waitForFunction(()=>document.querySelector('#height').textContent==='—');
      await page.click('#local');
      await source('本地仿真');
      console.log(firmware,'synthetic UDP -> bridge -> browser, stale data and local recovery passed');
    }finally{child.kill();}
  }
});
