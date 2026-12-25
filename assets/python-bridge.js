/* Live Python for course algorithms; existing advanced browser solvers remain explicit. */
const browserApiBeforePython = api;
let pythonEngine = null;
const pythonHealth = (window.MICROMOUSE_STATIC || location.protocol === 'file:') ? Promise.resolve(null) : fetch('/api/health').then(r=>r.ok?r.json():null).then(h=>h?.engine==='python-live'?h:null).catch(()=>null);
const pythonOperations = new Set(['parse','validate','generate','race','trial','benchmark','solve','solve-next']);
api = async function(operation, payload={}) {
  const health=await pythonHealth;pythonEngine=health;
  const core=health?.algorithms||[];
  const browserOnly=(operation==='solve'||operation==='solve-next')&&!core.includes(payload.algo||'manhattan');
  if(health&&pythonOperations.has(operation)&&!browserOnly){
    if((operation==='trial'||operation==='benchmark')&&payload.algos?.some(a=>!core.includes(a)))throw Error('Python 实测请勾选 BFS、DFS、Dijkstra、两种 A*、走廊 A* 或代价 A*。JPS/Theta* 在浏览器路径规划模块运行。');
    const response=await fetch('/api/'+operation,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Python 算法请求失败');
    if(result.trace_sampled)toast('Python 已完成全部节点搜索；大图回放为采样事件，最终路径与扩展统计保持完整。');
    return result;
  }
  return browserApiBeforePython(operation,payload);
};
const pythonLabelObserver=new MutationObserver(()=>{
  const live=!!pythonEngine;
  document.querySelectorAll('.v3-small,.fieldnote,.arena-runtime').forEach(e=>{
    if(live&&e.textContent.includes('独立 HTML 提供固定参数'))e.textContent='Python 实时引擎已连接：支持 20–500 尺寸批量实验，时间与峰值内存分开测量；JPS/Theta* 在浏览器模块运行。';
  });
  if(live)document.querySelectorAll('input[name=vAlgo]').forEach(input=>{if(!pythonEngine.algorithms.includes(input.value)){input.checked=false;input.disabled=true;input.parentElement.title='此高级算法由浏览器模块提供，Python批量实验暂不包含。';}});
});
pythonLabelObserver.observe(document.documentElement,{childList:true,subtree:true});
pythonHealth.then(h=>{pythonEngine=h;document.body.dataset.engine=h?'python-live':'browser-demo';const badge=document.createElement('div');badge.id='python-engine-badge';badge.textContent=h?'PYTHON LIVE · 核心算法实时计算':'BROWSER DEMO · 预录与浏览器计算';badge.style.cssText='position:fixed;bottom:7px;right:12px;z-index:20;background:#171513e8;border:1px solid #d4521c88;color:#f6f3ee;font:9px monospace;padding:4px 8px;pointer-events:none';document.body.append(badge);});
