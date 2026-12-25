import {strict as assert} from 'node:assert';
const {chromium}=await import('playwright').catch(()=>import('../../micromouse-delta-platform/node_modules/playwright/index.mjs'));
export {chromium};
export async function withInspection(width,height,check){
  const b=await chromium.launch({channel:'chrome',headless:true});
  const p=await b.newPage({viewport:{width,height}}), errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  try {
    await p.goto((process.env.PLATFORM_URL||'http://127.0.0.1:4192')+'/drone/');
    await p.locator('#loading').waitFor({state:'hidden'});
    await p.waitForFunction(()=>!document.querySelector('#play').disabled);
    await check(p);
    assert.deepEqual(errors,[]);
  } finally {await b.close();}
}
