import { modules, workspace, featured } from './workspaces.js';
import { bindWorkspaces } from './workbench.js';
import { initAirframe } from './showcase.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const data = window.ARENA_DATA;
const algorithms=[
  ['bfs','BFS','广度优先搜索','BREADTH-FIRST SEARCH','由近及远逐层展开。队列驱动的搜索在四邻域、单位代价地图中找到最短步数路径。'],
  ['manhattan','A*','曼哈顿启发式','MANHATTAN HEURISTIC','用横纵距离估计终点，在累计代价与启发之间平衡，减少不必要的节点扩展。'],
  ['euclidean','A*','欧几里得启发式','EUCLIDEAN HEURISTIC','以直线距离估计终点，在相同四邻域条件下观察另一种启发函数的搜索行为。'],
  ['dijkstra','Dijkstra','一致代价搜索','UNIFORM-COST SEARCH','始终扩展累计代价最低的节点，适用于非负边权，寻找最小代价路径。'],
  ['dfs','DFS','深度优先搜索','DEPTH-FIRST SEARCH','沿一个方向深入，再在岔路回溯。展示不同的探索习惯，不保证最短路径。'],
  ['jps','JPS','跳点搜索','JUMP POINT SEARCH','在规则栅格中跳过冗余节点。采用八邻域和对角步代价，移动规则与四邻域算法不同。'],
  ['theta','Theta*','任意角路径','ANY-ANGLE SEARCH','借助可见祖先连接，在栅格方向之外寻找更自然的任意角路径。'],
  ['jump','Jump A*','走廊跳点 A*','CORRIDOR JUMP','沿无分支直走廊跳过中间格，减少四邻域搜索冗余；与标准 JPS 的规则不同。'],
  ['cost','Cost A*','地形代价 A*','TERRAIN-COST SEARCH','将地形费用纳入决策。比较道路远近之外的代价，找到更合适的路线。']
].map(([key,name,sub,en,desc])=>({key,name,sub,en,desc}));
const modes=[
  {name:'算法竞速',en:'ALGORITHM RACE',image:'maze-isometric.svg',key:'race',desc:'四种策略，同图出发。让每一次搜索在共同条件下展开。',points:[['同场对照','BFS、两种 A* 与 Dijkstra 共享起终点与障碍环境。'],
  ['独立计时','求解耗时与播放速度分别统计，排名依据求解时间。'],
  ['同步回放','共用时间轴，支持暂停、单步、重置与速度调节。']]},
  {name:'迷宫探索',en:'ENVIRONMENT EXPLORATION',image:'maze-blueprint.svg',key:'editor',desc:'从一格障碍开始，搭建属于你的导航实验场。',points:[['自由建模','配置地图尺寸、墙体、起终点与地形代价。'],
  ['场景切换','标准分区、经典迷宫、课程样例、无解样例与协同场景。'],
  ['可复现实验','以 TXT 或 JSON 导入导出环境，让实验拥有相同起点。']]},
  {name:'协同导航',en:'AUTONOMOUS COORDINATION',image:'algorithm-dijkstra.svg',key:'agents',desc:'当空间不再只属于一台机器人，路径需要协同决策。',points:[['时空规划','通过 CBS 或优先级时空 A* 为多台机器人安排路线。'],
  ['冲突检测','检查顶点与边交换冲突，比较任务的完成情况。'],
  ['动态响应','进入动态导航，在插障和未知环境中重新规划。']]}];

const drone = workspace.get('drone');
modes.push({
  ...drone, image:'screen-drone.png',
  points:[
    ['三维航线','自定起终点与途经点，对比九种算法的规划结果。'],
    ['动态绕行','途中加入障碍，观察飞行器重新规划剩余航段。'],
    ['仿真接入','连接本机遥测桥，查看 PX4 或 ArduPilot 的仿真数据。']
  ]
});

const number = i => String(i+1).padStart(2,'0');
function renderCards(filter='all') {
  const list = filter==='all' ? featured : modules.filter(m=>m.group===filter);
  $('#operation-cards').innerHTML = list.map((m,i)=>{
    return `<button class="operation-card" data-work="${m.key}">
      <div class="card-image">
        <img loading="lazy" src="${m.preview}" alt="">
        <span class="card-index">${number(i)} / ${m.en}</span>
      </div>
      <div class="card-copy"><h3>${m.name}</h3><p>${m.desc}</p><span>进入实验 <b>↗</b></span></div>
    </button>`;
  }).join('');
}

function bindTabs(selector, initial, onSelect) {
  const list = $(selector);
  const tabs = [...list.querySelectorAll('[role=tab]')];
  const panel = $({
    '.filter-tabs':'#operation-cards', '#mode-list':'#mode-detail',
    '#algorithm-list':'#algorithm-detail', '#system-tabs':'#system-detail'
  }[selector]);
  panel.setAttribute('role','tabpanel');
  const select = (index,focus=false)=>{
    tabs.forEach((tab,i)=>{
      tab.classList.toggle('active',i===index);
      tab.setAttribute('aria-selected',String(i===index));
      tab.tabIndex=i===index ? 0 : -1;
    });
    panel.setAttribute('aria-labelledby',tabs[index].id);
    if (focus) tabs[index].focus();
    onSelect(tabs[index],index);
  };
  tabs.forEach((button,index)=>{
    button.id = panel.id+'-tab-'+index;
    button.setAttribute('aria-controls',panel.id);
    button.addEventListener('click',()=>select(index));
    button.addEventListener('keydown',event=>{
      const next = {
        Home:0, End:tabs.length-1,
        ArrowLeft:index-1, ArrowRight:index+1, ArrowUp:index-1, ArrowDown:index+1
      }[event.key];
      if (next===undefined) return;
      event.preventDefault();
      select((next+tabs.length)%tabs.length,true);
    });
  });
  select(initial);
}

bindTabs('.filter-tabs',0,tab=>renderCards(tab.dataset.filter));
$('#workspace-count').textContent = modules.length;
$('#workspace-grid').innerHTML = modules.map((m,i)=>
  `<button data-work="${m.key}"><small>${number(i)} / ${m.en}</small>${m.name} ↗</button>`
).join('');
$('#all-workspaces').addEventListener('click',event=>{
  const grid = $('#workspace-grid');
  grid.hidden = !grid.hidden;
  event.currentTarget.setAttribute('aria-expanded',String(!grid.hidden));
  event.currentTarget.innerHTML = grid.hidden ? '查看全部工作区 <span>＋</span>' : '收起工作区 <span>−</span>';
});
$('#mode-list').innerHTML = modes.map((m,i)=>
  `<button role="tab" class="feature-item" data-mode="${i}">
    <img loading="lazy" src="assets/${m.image}" alt=""><span>${m.name}</span>
  </button>`
).join('');
bindTabs('#mode-list',0,(_,i)=>{
  const m = modes[i];
  $('#mode-art').src = 'assets/'+m.image;
  $('#mode-art').alt = m.name+'预览';
  $('#mode-detail').innerHTML = `<p class="eyebrow">${m.en}</p><h3>${m.name}</h3><p>${m.desc}</p>
    ${m.points.map(([a,b])=>`<div class="detail-point"><h4>${a}</h4><p>${b}</p></div>`).join('')}
    <button class="primary" data-work="${m.key}">进入${m.name} <span>↗</span></button>`;
});

$('#algorithm-list').innerHTML = algorithms.map((a,i)=>
  `<button class="feature-item" role="tab" data-algo="${i}">
    <img loading="lazy" src="assets/algorithm-${a.key}.svg" alt=""><span>${a.name} ${a.name==='A*'?a.sub:''}</span>
  </button>`
).join('');
bindTabs('#algorithm-list',1,(_,i)=>{
  const a = algorithms[i], r = data.one[a.key];
  $('#algorithm-art').src = `assets/algorithm-${a.key}.svg`;
  $('#algorithm-art').alt = a.sub+'真实预录搜索轨迹';
  $('#algorithm-detail').innerHTML = `<p class="eyebrow">${a.en}</p><h3>${a.name}</h3>
    <p class="algo-sub">${a.sub}</p><p>${a.desc}</p>
    <div class="algo-metrics">
      <span>路径步数<b>${r.length??'—'}</b></span>
      <span>扩展节点<b>${r.expanded}</b></span>
      <span>预录耗时<b>${r.ms.toFixed(3)}</b><small>ms / Python</small></span>
    </div>
    <p class="algo-note">默认地图的预录数据，不同移动规则与代价定义的结果需分别比较。进入工作台后可修改地图并重新运行。</p>
    <button class="primary" data-work="planner" data-algorithm="${a.key}">部署此算法 <span>↗</span></button>`;
});
$('#system-tabs').innerHTML = modules.map((m,i)=>
  `<button role="tab" aria-selected="false" data-system="${m.key}"><small>${number(i)} / ${m.en}</small>${m.name}</button>`
).join('');
bindTabs('#system-tabs',modules.indexOf(drone),tab=>{
  const key = tab.dataset.system, m = workspace.get(key);
  $('#system-image').src = m.preview;
  $('#system-image').alt = m.name+'实际运行界面';
  $('.system-preview').dataset.work = key;
  $('.system-preview').setAttribute('aria-label','打开'+m.name);
  $('#preview-label').textContent = m.en;
  $('#system-detail').innerHTML = `<p class="eyebrow">WORKSPACE / ${m.en}</p><h3>${m.name}</h3><p>${m.desc}</p>
    <ul>${m.features.map(x=>`<li>${x}</li>`).join('')}</ul>
    <button class="primary" data-work="${key}">打开实验工作区 <span>↗</span></button>`;
});
const menu = $('.menu-button');
function setMenu(open) {
  $('.bottom-nav').classList.toggle('mobile-open',open);
  menu.setAttribute('aria-expanded',String(open));
  menu.setAttribute('aria-label',open?'收起导航':'展开导航');
}
menu.onclick = ()=>setMenu(menu.getAttribute('aria-expanded')!=='true');
const links = $$('.bottom-links>a');
links.forEach(a=>a.onclick=()=>setMenu(false));
window.addEventListener('keydown',e=>{
  if (e.key==='Escape' && menu.getAttribute('aria-expanded')==='true') {
    setMenu(false);
    menu.focus();
  }
});

const observer = new IntersectionObserver(entries=>{
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    for (const a of links) {
      const active = a.hash==='#'+entry.target.id;
      a.classList.toggle('active',active);
      if (active) a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
    }
  }
},{rootMargin:'-25% 0px -45% 0px',threshold:0});
$$('.chapter').forEach(s=>observer.observe(s));
const toggleBar = ()=>$('.topbar').classList.toggle('solid',scrollY>70);
window.addEventListener('scroll',toggleBar,{passive:true});
toggleBar();

function renderBenchmark(rows, measured=false) {
  const maximum = Math.max(...rows.map(r=>r.ms),.001);
  $('#benchmark-rows').innerHTML = rows.map(r=>{
    const item = algorithms.find(a=>a.key===r.algo);
    const stats = measured
      ? `平均扩展 ${Math.round(r.expanded)} 节点 · ${(r.kb/1024).toFixed(2)} MiB`
      : `扩展 ${r.expanded} 节点`;
    return `<div class="benchmark-row">
      <div class="benchmark-label"><b>${item.name} <small>${item.sub}</small></b><span>${r.ms.toFixed(measured?3:4)} <small>ms</small></span></div>
      <div class="benchmark-track"><i style="width:${r.ms/maximum*100}%"></i></div>
      <div class="benchmark-facts"><span>路径 ${r.length} 步</span><span>${stats}</span></div>
    </div>`;
  }).join('');
}
renderBenchmark(['manhattan','dijkstra','bfs','euclidean'].map(algo=>({...data.one[algo],algo})));

const demo = $('#demo-dialog');
const canvas = $('#demo-canvas'), ctx = canvas.getContext('2d'), result = data.one.manhattan;
let progress = 0, playing = false, raf, last = 0;
function draw() {
  const w=canvas.clientWidth, h=canvas.clientHeight, dpr=Math.min(devicePixelRatio||1,2);
  canvas.width=w*dpr;
  canvas.height=h*dpr;
  ctx.scale(dpr,dpr);
  ctx.fillStyle='#14110d';
  ctx.fillRect(0,0,w,h);
  const m=data.map, c=Math.min((w-30)/m.cols,(h-30)/m.rows);
  const ox=(w-m.cols*c)/2, oy=(h-m.rows*c)/2;
  const tile = (id,color,inset=1)=>{
    ctx.fillStyle=color;
    ctx.fillRect(ox+id%m.cols*c+inset,oy+Math.floor(id/m.cols)*c+inset,c-2*inset,c-2*inset);
  };
  for (let y=0;y<m.rows;y++) for (let x=0;x<m.cols;x++) {
    tile(y*m.cols+x,m.grid[y][x]?'#54514d':'#25221e');
  }
  for (let i=0;i<Math.min(progress,result.events.length);i++) tile(result.events[i][0],'#e2652c45',2);
  if (progress>result.events.length) {
    ctx.beginPath();
    result.path.slice(0,Math.floor((progress-result.events.length)/2)).forEach((id,i)=>{
      const x=ox+(id%m.cols+.5)*c, y=oy+(Math.floor(id/m.cols)+.5)*c;
      i?ctx.lineTo(x,y):ctx.moveTo(x,y);
    });
    ctx.strokeStyle='#ff9d68';
    ctx.lineWidth=2.5;
    ctx.shadowColor='#ff9d68';
    ctx.shadowBlur=8;
    ctx.stroke();
    ctx.shadowBlur=0;
  }
  for(const [id,letter,color] of [[0,'S','#f6f3ee'],[m.rows*m.cols-1,'G','#ff7c41']]){
    tile(id,color,1);
    ctx.fillStyle='#171513';
    ctx.font='bold '+Math.max(7,Math.floor(c*.66))+'px monospace';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(letter,ox+(id%m.cols+.5)*c,oy+(Math.floor(id/m.cols)+.5)*c);
  }
  $('#demo-progress').textContent=`${Math.min(progress,result.events.length)} / ${result.events.length} 搜索事件`;
}
const end = result.events.length+result.path.length*2;
function loop(t) {
  if (!demo.open||!playing) return;
  if (t-last>24) {
    progress+=3;
    last=t;
    draw();
    if (progress>=end) {
      playing=false;
      $('#demo-toggle').textContent='重新回放 ↻';
      return;
    }
  }
  raf=requestAnimationFrame(loop);
}
function toggleDemo() {
  cancelAnimationFrame(raf);
  if (progress>=end) progress=0;
  playing=!playing;
  $('#demo-toggle').textContent=playing?'暂停回放 Ⅱ':'继续回放 ▶';
  if (playing) raf=requestAnimationFrame(loop);
}
$('#hero-play').onclick=()=>{
  demo.showModal();
  document.body.style.overflow='hidden';
  progress=0;
  draw();
  toggleDemo();
};
$('#demo-close').onclick=()=>demo.close();
demo.addEventListener('close',()=>{
  playing=false;
  cancelAnimationFrame(raf);
  if (!$('#workbench').open) document.body.style.overflow='';
});
$('#demo-toggle').onclick=toggleDemo;
window.addEventListener('resize',()=>{if(demo.open)draw()});

async function showEngine() {
  if (window.MICROMOUSE_STATIC) return;
  try {
    const health = await fetch('/api/health').then(r=>r.ok?r.json():null);
    if (health?.engine!=='python-live') return;
    $('#engine-label').textContent = 'PYTHON LIVE';
    const results = await fetch('results/all.json').then(r=>r.ok?r.json():[]);
    const sample = results.find(r=>r.case==='large');
    if (!sample?.summary.length) return;
    renderBenchmark(sample.summary,true);
    $('.board-heading').innerHTML = '<span>500 × 500 / PYTHON BENCHMARK</span><span>RECORDED</span>';
    $('.board-note').innerHTML = `500 × 500 地图 · ${sample.summary[0].samples} 个种子的平均值 · 时间和内存分别测量<br>
      <a href="results/summary.csv" download>下载完整实验汇总 CSV ↓</a>`;
    $('#telemetry .section-heading>span').textContent = '同一组地图上四种算法的 Python 实测结果。';
  } catch {
    // Browser-only deployments retain the labelled 20 × 30 benchmark.
  }
}

bindWorkspaces();
showEngine();
initAirframe($('#airframe'));
