import {strict as assert} from 'node:assert';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {chromium} from './tests/inspection-browser.mjs';

const python=process.env.PYTHON || (process.platform==='win32'?'py':'python3');
const script=`
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from http.server import ThreadingHTTPServer
import sys, threading, mimetypes
from package_submission import OUTPUT, ROOT, REQUIRED, included
with TemporaryDirectory(prefix='micromouse-inspection-') as tmp:
    dest=Path(tmp).resolve()
    with ZipFile(OUTPUT) as archive:
        assert REQUIRED.issubset(archive.namelist())
        for name in archive.namelist():
            assert (dest / name).resolve().is_relative_to(dest) and included(ROOT / name)
            assert archive.read(name) == (ROOT / name).read_bytes(), 'Rebuild ZIP after changes to ' + name
        archive.extractall(dest)
    sys.path.insert(0,str(dest))
    from micromouse import service
    assert service.ROOT == dest
    mimetypes.add_type('text/javascript', '.js')
    class Quiet(service.Handler):
        def log_message(self,*args):
            pass
    with ThreadingHTTPServer(('127.0.0.1',0),Quiet) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        print(server.server_port,flush=True)
        sys.stdin.readline()
        server.shutdown()
`;
const child=spawn(python,[...(python==='py'?['-3']:[]),'-B','-c',script],{windowsHide:true,stdio:['pipe','pipe','inherit']});
const closed=once(child,'close');
let browser;
try{
  const [ready]=await Promise.race([once(child.stdout,'data'),closed.then(()=>{throw Error('Could not start extracted platform');})]);
  const url='http://127.0.0.1:'+Number(String(ready));
  browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage({viewport:{width:1366,height:768}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.url().startsWith(url)&&r.status()>=400)errors.push(r.status()+' '+r.url());});
  await page.route('**/*',route=>route.request().url().startsWith(url+'/')?route.continue():route.abort());
  const health=await (await page.request.get(url+'/api/health')).json();
  assert.equal(health.engine,'python-live');
  await page.goto(url+'/',{waitUntil:'networkidle'});
  await page.locator('a.airframe-link').waitFor({state:'visible'});
  assert(await page.locator('a.airframe-link').getAttribute('href')==='drone/');
  await page.evaluate(async()=>{
    const {modules}=await import('/plus/workspaces.js');
    await Promise.all(modules.map(item=>{
      const preview=new Image();preview.src=item.preview;return preview.decode();
    }));
  });
  await page.goto(url+'/drone/#plan');
  await page.locator('#settings[open]').waitFor();
  await page.click('[data-preset=core]');
  await page.click('#compare');
  await page.waitForFunction(()=>document.querySelectorAll('#compare-list button:enabled').length===9);
  await page.click('[data-method=manhattan]');
  await page.click('#plan');
  await page.waitForFunction(()=>!document.querySelector('#play').disabled);
  assert.equal(await page.locator('#algorithm-label').textContent(),'A* 曼哈顿');
  assert.equal(await page.locator('#route-name').textContent(),'核心校区巡检');
  await page.click('#play');
  await page.waitForFunction(()=>document.querySelector('#progress').value>0);
  await page.goto(url+'/world/amap.html#studio');
  await page.locator('#s-status').filter({hasText:'航线已生成'}).waitFor();
  await page.click('#s-next');
  await page.click('#s-play');
  await page.waitForFunction(()=>document.querySelector('#s-progress').value>0);
  await page.goto(url+'/plus/volume/',{waitUntil:'networkidle'});
  assert.deepEqual(errors,[]);

}finally{
  await browser?.close();
  if(child.exitCode===null)child.stdin.end('stop\n');
  assert.equal((await closed)[0],0);
}
console.log('Verified extracted ZIP, Python API, home page, deep link, nine algorithms, core mission playback, 3D studio flight and 3D planner.');
