import {createRequire} from 'node:module';
const {chromium}=createRequire('D:/LH/deltaforce-replica/package.json')('playwright');
const browser=await chromium.launch({headless:true,executablePath:'C:/Users/ALIENWARE/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe'});
for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
 const page=await browser.newPage({viewport}); const errors=[]; const failed=[];
 page.on('pageerror',e=>errors.push(e.message)); page.on('response',r=>{if(r.status()>=400)failed.push([r.status(),r.url()]);});
 const response=await page.goto('http://127.0.0.1:4190/index.html',{waitUntil:'networkidle'});
 const info=await page.evaluate(()=>({title:document.title,width:innerWidth,scrollWidth:document.documentElement.scrollWidth,height:document.body.scrollHeight,theme:!!document.querySelector('link[href*="apple-micromouse"]'),cards:document.querySelectorAll('.operation-card').length,workbench:!!document.querySelector('#workbench')}));
 console.log(JSON.stringify({viewport,status:response.status(),...info,errors,failed:failed.slice(0,5)})); await page.close();
}
await browser.close();
