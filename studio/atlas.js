// One page owns the provider session. Neither credentials nor the SDK object
// cross the iframe boundary when the user moves between the three workspaces.
const $=id=>document.getElementById(id);
const modes=['world','studio','cruise'];
const titles={world:'高德地图',studio:'3D 环境建模',cruise:'3D 巡航'};
export function bindAtlas(services){
  let current='world', pending, ui, serial=0, grid, active=true;
  const embedded=window!==parent;
  const parentSend=message=>{if(embedded)parent.postMessage(message,location.origin);};
  let timer;
  const message=text=>{
    clearTimeout(timer);$('atlas-error').hidden=!text;
    $('atlas-error').textContent=text;
    if(text)timer=setTimeout(()=>message(''),5500);
  };
  const info=(source,detail)=>{
    $('atlas-source').textContent=source;
    $('atlas-info').textContent=detail;
  };
  function display(mode){
    current=mode;
    document.body.dataset.atlas=mode;
    $('roads').hidden=mode!=='world';
    $('studio').hidden=mode==='world';
    document.querySelectorAll('[data-atlas]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.atlas===mode));
    document.title=titles[mode]+' · MICROMOUSE';
    const hash=mode==='world'?'':'#'+mode;
    if(location.hash!==hash)history.replaceState(null,'',location.pathname+location.search+hash);
    parentSend({type:'atlas:mode',mode});
    window.scrollTo(0,0);
  }
  async function open(mode,fromMap=false){
    message('');
    const id=++serial;
    if(mode===current&&mode!=='world'&&!fromMap&&active&&ui?.isVisible&&grid===ui.seenGrid){ui.resize();return;}
    if(mode==='editor'){
      if(embedded)parentSend({type:'atlas:flat'});
      else location.assign('../index.html#editor');
      return;
    }
    if(!modes.includes(mode))return;
    if(mode==='world'){
      ui?.hide();
      display(mode);
      services.resume();
      info('地图服务',services.provider()?'高德已连接':'高德 JS API');
      return;
    }
    try{
      if(!ui){
        message('正在加载三维场景…');
        pending??=import('./workspace.js').then(({createStudio})=>createStudio($('studio'),{
          open,info,message,getGrid:()=>grid,...services
        })).catch(error=>{pending=null;throw error;});
        ui=await pending;
      }
      if(id!==serial)return;
      message('');
      const plan=fromMap==='anchor'?{locate:services.getCenter(),live:true}:
        fromMap?.points?fromMap:fromMap?services.collect():undefined;
      if(current==='world')services.freeze();
      display(mode);
      await ui.show(mode,plan,active);
    }catch(error){
      if(id!==serial)return;
      if(ui&&(!ui.initialized||fromMap)){ui.hide();display('world');services.resume();}
      message(error?.message?.includes('模块')||!ui?'三维模块未能载入，请刷新页面重试。':error.message);
    }
  }
  for(const item of document.querySelectorAll('[data-atlas]'))item.onclick=()=>open(item.dataset.atlas);
  $('map-anchor').onclick=()=>open('studio','anchor');
  $('build-here').onclick=$('route-to-studio').onclick=()=>open('studio',true);
  if(!embedded&&modes.includes(location.hash.slice(1)))open(location.hash.slice(1));
  window.addEventListener('hashchange',()=>open(location.hash.slice(1)||'world'));
  window.addEventListener('message',e=>{
    if(!embedded||e.source!==parent||e.origin!==location.origin||e.data?.type!=='portal:map')return;
    active=!!e.data.active;
    if(!active){ui?.pause();return;}
    if(e.data.grid!==undefined)grid=e.data.grid;
    if(modes.includes(e.data.mode))open(e.data.mode);
    else ui?.resize();
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)ui?.pause();});
  window.addEventListener('pagehide',e=>{ui?.pause();if(!e.persisted)ui?.dispose();});
  return {
    get onRoads(){return current==='world';},
    importRoad(path){
      const points=[{xy:path[0]},{xy:path.at(-1)}];
      return open('studio',{points,path,name:'校园道路 · Python 路线',live:!!services.provider()});
    },
    connected(){if(current==='world')info('地图服务','高德已连接');ui?.providerReady();},
    click(e){return current!=='world'&&ui?.mapClick(e);}
  };
}
