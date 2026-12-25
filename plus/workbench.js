import { modules, workspace } from './workspaces.js';

// Keep the maze and the map alive independently so switching tabs preserves edits.
export function bindWorkspaces() {
  const byId = id => document.getElementById(id);
  const dialog = byId('workbench'), frame = byId('workbench-frame');
  const map = byId('world-view'), loading = byId('frame-loading');
  const tabs = byId('workbench-tabs'), standalone = byId('standalone');
  const routes = new Set(['world','planner','drone','editor','studio','cruise']);
  const routeKey = () => location.hash.slice(1);
  const send = (target, type, params={}) => target.contentWindow?.postMessage({type,...params},location.origin);
  let focusBefore, timer, pendingAlgorithm, page, previousHash = '';
  let requestId = 0, ready = false, mapReady = false, light = false;

  tabs.innerHTML = modules.map(m =>
    m.key === 'drone'
      ? `<a href="${m.standalone}" data-work="drone">${m.name} ↗</a>`
      : `<button data-work="${m.key}">${m.name}</button>`
  ).join('');

  function restoreHash() {
    if (routes.has(routeKey())) history.replaceState(null,'',location.pathname+location.search+previousHash);
    previousHash = '';
  }

  let mapMode='world', pendingGrid;
  function syncAtlas(mode) {
    mapMode=mode;
    const name={world:'高德地图',studio:'3D 环境建模',cruise:'3D 巡航'}[mode];
    byId('workbench-title').textContent=name;
    standalone.href=workspace.get('world').standalone+(mode==='world'?'':'#'+mode);
    if(routeKey()!==mode)history.replaceState(null,'','#'+mode);
    for(const el of tabs.children){
      const active=el.dataset.work===(mode==='world'?'world':'editor');
      el.classList.toggle('active',active);
      if(active)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');
    }
  }
  function showAtlas(){
    send(map,'portal:map',{active:true,mode:mapMode,grid:pendingGrid});
    pendingGrid=undefined;
    finish();
  }

  function sync(key) {
    const m = workspace.get(key);
    page = key;
    if (routes.has(key)) {
      if (!routes.has(routeKey())) previousHash = location.hash;
      if (routeKey()!==key) history.replaceState(null,'','#'+key);
    } else restoreHash();
    byId('workbench-title').textContent = m.name;
    standalone.href = m.standalone;
    dialog.classList.toggle('volume-light', key==='planner' && light);
    for (const b of tabs.children) {
      const active = b.dataset.work === key;
      b.classList.toggle('active',active);
      if (active) b.setAttribute('aria-current','page');
      else b.removeAttribute('aria-current');
    }
    requestAnimationFrame(()=>tabs.querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'}));
  }

  function finish() {
    clearTimeout(timer);
    loading.classList.add('hidden');
    pendingAlgorithm = undefined;
  }
  function retry(message) {
    clearTimeout(timer);
    loading.innerHTML = '<span></span><div><button id="retry-frame">重新载入</button><a target="_blank" rel="noopener">独立窗口 ↗</a></div>';
    loading.querySelector('span').textContent = message;
    loading.querySelector('a').href = standalone.href;
    loading.classList.remove('hidden');
    byId('retry-frame').onclick = () => {
      if (page==='world') {
        mapReady = false;
        map.removeAttribute('src');
      } else {
        ready = false;
        frame.src = 'about:blank';
      }
      open(page, pendingAlgorithm);
    };
  }

  function route() {
    send(frame,'arena:navigate',{page,requestId,algorithm:pendingAlgorithm});
  }
  function open(key,algorithm,grid) {
    mapMode=['studio','cruise'].includes(key)?key:'world';
    if(mapMode!=='world')key='world';
    pendingGrid=grid;
    if (!workspace.has(key)) return;
    if (key==='drone') {
      location.assign(workspace.get(key).standalone);
      return;
    }
    if (byId('demo-dialog').open) byId('demo-dialog').close();
    if (!dialog.open) {
      focusBefore = document.activeElement;
      dialog.showModal();
      document.body.style.overflow = 'hidden';
    }
    document.querySelector('.bottom-nav').classList.remove('mobile-open');
    document.querySelector('.menu-button').setAttribute('aria-expanded','false');
    document.querySelector('.menu-button').setAttribute('aria-label','展开导航');
    sync(key);
    if(key==='world')syncAtlas(mapMode);
    requestId++;
    pendingAlgorithm = algorithm;
    loading.classList.remove('hidden');
    loading.textContent = '正在连接实验工作区…';
    clearTimeout(timer);
    timer = setTimeout(()=>retry('工作区未及时响应，请重新载入。'),12000);
    frame.hidden = key==='world';
    map.hidden = !frame.hidden;
    if (key==='world') {
      if (ready) send(frame,'arena:pause');
      if (!map.hasAttribute('src')) map.src = workspace.get(key).standalone;
      if (mapReady) {
        showAtlas();
      }
    } else {
      if (mapReady) send(map,'portal:map',{active:false});
      if (ready) route();
      else if (frame.getAttribute('src')==='about:blank') frame.src='plus/arena-workbench.html?embed=1#'+key;
    }
  }

  map.addEventListener('load',()=>{
    if (map.contentWindow.location.href==='about:blank') return;
    mapReady = true;
    const active = dialog.open && page==='world';
    if(active)showAtlas();else send(map,'portal:map',{active:false});
  });
  frame.addEventListener('load',()=>{
    if (frame.getAttribute('src')!=='about:blank' && !ready) send(frame,'arena:ping');
  });
  window.addEventListener('message',event=>{
    if (event.origin!==location.origin || !event.data) return;
    if(event.source===map.contentWindow&&page==='world'&&dialog.open){
      if(event.data.type==='atlas:flat')open('editor');
      if(event.data.type==='atlas:mode'&&['studio','cruise','world'].includes(event.data.mode))syncAtlas(event.data.mode);
      return;
    }
    if(event.source!==frame.contentWindow)return;
    const m = event.data;
    if (m.type==='arena:ready') {
      if (!ready && dialog.open && !frame.hidden) route();
      ready = true;
      return;
    }
    if (!dialog.open || frame.hidden || (m.requestId && m.requestId!==requestId)) return;
    if(m.type==='arena:studio'&&['world','studio','cruise'].includes(m.mode))return open(m.mode,undefined,m.grid);
    if (m.type==='arena:route' && workspace.has(m.page)) {
      if (m.page==='world'||m.page==='drone') return open(m.page);
      sync(m.page);
      finish();
      send(frame,'arena:resize');
    } else if (m.type==='arena:volume') {
      light = !!m.light;
      dialog.classList.toggle('volume-light',light && page==='planner');
    } else if (m.type==='arena:error') retry(m.message);
  });
  document.addEventListener('click',event=>{
    const target = event.target.closest('[data-work]');
    if (!target || target.matches('a[href]')) return;
    event.preventDefault();
    open(target.dataset.work,target.dataset.algorithm);
  });
  byId('workbench-close').onclick = ()=>dialog.close();
  dialog.addEventListener('close',()=>{
    restoreHash();
    finish();
    if (ready) send(frame,'arena:pause');
    if (mapReady) send(map,'portal:map',{active:false});
    document.body.style.overflow = '';
    focusBefore?.focus({preventScroll:true});
  });
  function handleDeepLink() {
    if (routes.has(routeKey())) open(routeKey());
    else if (dialog.open) dialog.close();
  }
  window.addEventListener('hashchange',handleDeepLink);
  handleDeepLink();
}
