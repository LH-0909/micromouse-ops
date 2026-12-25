// The portal hosts the map directly. Standalone workbenches use the same page.
(() => {
  pages.world = ['高德地图', 'route', '路线规划、实时路况与校园算法对比'];
  nav3.splice(nav3.indexOf('dynamic'), 0, 'world');
  trackGroups[0].splice(4, 0, ['world', '高德地图']);
  trackGroups[1].unshift(['drone', '无人机 3D 巡检 ↗']);
  // The inspection lab has its own full-screen canvas and navigation.
  document.addEventListener('click', event=>{
    if (!event.target.closest('[data-act="go:drone"]')) return;
    event.stopPropagation();
    if (window.parent!==window) parent.postMessage({type:'arena:route',page:'drone'},location.origin);
    else location.assign('../drone/');
  },true);
  const render2D = render3;
  let volume,ready=false,spatial=!new URLSearchParams(location.search).has('flat'),enterMode='planner';
  function send(type,extra={}){
    if(ready)volume.contentWindow.postMessage({type,...extra},location.origin);
  }
  function showVolume(){
    if(!ready||volume.hidden)return;
    const {rows,cols,grid,start,goal,costs}=S.map;
    const map=rows*cols<=8000?{rows,cols,grid,start,goal,costs}:null;
    send('volume:show',{mode:enterMode,map,key:S.algo});
    enterMode='planner';
  }
  window.addEventListener('message',e=>{
    if(e.origin!==location.origin)return;
    if(e.source===document.getElementById('world-view')?.contentWindow&&e.data?.type==='atlas:flat')go('editor');
    if(e.source===parent&&e.data?.type==='arena:pause')send('volume:pause');
    if(!volume||e.source!==volume.contentWindow)return;
    if(e.data?.type==='volume:tone'&&!volume.hidden&&parent!==window)parent.postMessage({type:'arena:volume',light:e.data.light},location.origin);
    if(e.data?.type==='volume:ready'){ready=true;showVolume()}
    if(e.data?.type==='volume:flat'){spatial=false;render3();if(parent!==window)parent.postMessage({type:'arena:volume',light:false},location.origin)}
    if(e.data?.type==='volume:algorithm'&&Object.hasOwn(A,e.data.key)){
      S.algo=e.data.key;V.scores.cost=(S.algo==='cost'||wmap(S.map)&&['dijkstra','manhattan','euclidean'].includes(S.algo));
      if(S.tape?.mode==='one'){S.tape=null;S.one=null}
    }
  });
  render = render3 = function() {
    const active=S.map&&S.page==='planner'&&spatial;
    document.body.classList.toggle('show-volume',!!active);
    if(volume&&!active&&!volume.hidden){send('volume:pause');volume.hidden=true}
    if(active){
      cancelAnimationFrame(interval);interval=0;renderSerial++;activeCanvases.clear();shell3();
      document.getElementById('content').replaceChildren();
      if(!volume){
        volume=document.createElement('iframe');
        volume.id='volume-view';volume.title='三维路径规划';
        volume.src='volume/index.html?v=xyz2';
        document.getElementById('content').after(volume);
      }
      volume.hidden=false;showVolume();return;
    }
    if (S.page !== 'world' || !S.map){
      render2D();
      if (S.page==='home') {
        const actions = document.querySelector('.arena-hero-actions');
        if (actions && !actions.querySelector('[data-act="go:drone"]')) {
          const map = actions.querySelector('[data-act="go:world"]');
          if (map) map.replaceChildren('高德地图');
          const drone = document.createElement('button');
          drone.type='button';
          drone.className='btn';
          drone.dataset.act='go:drone';
          drone.textContent='无人机 3D 巡检 ↗';
          actions.append(drone);
        }
      }
      const title={planner:'三维空间',editor:'体素编辑',race:'三维竞速'}[S.page];
      const tools=document.querySelector('.arena-heading-actions');
      if(title&&tools){
        const btn=document.createElement('button');
        btn.id='to-volume';btn.type='button';btn.className='btn';btn.textContent=title;
        btn.onclick=()=>{enterMode=S.page;spatial=true;go('planner')};
        tools.prepend(btn);
        if(S.page==='editor'||S.page==='planner'){
          const link=document.createElement('button');
          link.type='button';link.className='btn';link.textContent='发送到设备台 ↗';
          link.onclick=()=>{
            const page=window.open('about:blank','_blank');
            if(!page)return toast('请允许在新标签页打开设备台。',true);
            try{
              const route=S.page==='planner'&&S.oneMap===S.map&&S.one?.found?S.one.path:undefined;
              page.sessionStorage.setItem('ops.robot',JSON.stringify({map:S.map,name:S.name,path:route,algo:S.algo}));
              page.opener=null;
              page.location.replace(new URL('../devices/',location.href).href);
            }catch{page.close();toast('无法传递地图，请先导出文件再导入设备台。',true)}
          };
          tools.append(link);
        }
        if(S.page==='editor'){
          const nav=document.createElement('div');
          nav.className='lab-switch';nav.setAttribute('role','group');nav.setAttribute('aria-label','建模与巡航');
          const modes=[
            ['editor','二维网格','M3 3h18v18H3zM3 12h18M12 3v18'],
            ['studio','3D 环境建模','M12 2 2 7.5V17l10 5 10-5V7.5zM2 7.5l10 5 10-5M12 12.5V22'],
            ['cruise','3D 巡航','m3 11 18-8-8 18-2-8zM11 13 21 3'],
            ['world','高德地图','m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17M15 5v17']
          ];
          for(const [key,label,path] of modes){
            const item=document.createElement('button');
            item.type='button';item.dataset.lab=key;
            item.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'+label;
            item.setAttribute('aria-pressed',String(key==='editor'));
            if(key!=='editor')item.onclick=()=>{
              const {rows,cols,grid,start,goal}=S.map;
              const payload={type:'arena:studio',mode:key,grid:rows*cols<=8000?{rows,cols,grid,start,goal}:null};
              if(window.parent!==window && new URLSearchParams(location.search).has('embed')){
                parent.postMessage(payload,location.origin);
              }else{
                go('world');
                const world=document.getElementById('world-view');
                world?.addEventListener('load',()=>world.contentWindow.postMessage({...payload,type:'portal:map',active:true},location.origin),{once:true});
              }
            };
            nav.append(item);
          }
          tools.closest('.arena-heading-content').after(nav);
        }
      }
      return;
    }
    if (window.parent !== window && new URLSearchParams(location.search).has('embed')) {
      parent.postMessage({type:'arena:route',page:'world'},location.origin);
      return;
    }
    if (document.getElementById('world-view')) return;
    cancelAnimationFrame(interval);interval=0;renderSerial++;activeCanvases.clear();shell3();
    document.body.dataset.page='world';
    const area=document.getElementById('content');
    area.classList.add('arena-work');
    area.innerHTML='<iframe id="world-view" src="../world/amap.html?v=amap-1216" title="高德地图与路线规划"></iframe>';
  };
})();
