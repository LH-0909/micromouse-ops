import {plan} from './planner.js';
import * as T from './vendor/three.module.min.js';
const $=id=>document.getElementById(id);
const palette=['#42ffbf','#ffcc63','#83caff','#f6a8ff'];
function run(g,t,algorithm,start){
  const log=[],parents=new Map();
  let last,count=0;
  const result=plan(g,{...t.options,start,algorithm,blocked:[...t.closed],congestion:t.congestion,
    observe(id,parent,chain){
      if(algorithm==='dfs'){
        while(last!=null&&last!==parent){
          last=parents.get(last);
          if(last!=null)log.push({id:last,count,back:true});
        }
      }
      parents.set(id,parent);last=id;
      log.push({id,count:++count,branch:parent==null?[]:[parent,...chain]});
    }});
  return {algorithm,log,result};
}
export function simulate(v,t,multi){
  const g=v.g,start=multi?t.options.start:t.anchor;
  const runs=(multi?['astar','bfs','dijkstra','dfs']:[t.options.algorithm]).map(key=>run(g,t,key,start));
  const root=$('boards'),slider=$('timeline'),dlg=$('simulation');
  $('simTitle').textContent=multi?'四算法同步推演 · 全程':t.replans?'事件后搜索 · 剩余路程':'搜索推演 · 剩余路程';
  $('simNote').textContent='白点为当前节点，橙色环表示 DFS 回退，绿色粗线为最终路线。'+(t.closed.size?'红色为已知封路。':'')+(t.active&&!multi?'从当前路段终点起算。':'');
  root.replaceChildren();root.classList.toggle('multi',multi);
  const max=Math.max(...runs.map(r=>r.log.length));
  slider.max=max;slider.value=1;
  for(const r of runs){
    const board=document.createElement('section');
    board.innerHTML='<canvas></canvas><b></b><small></small>';
    root.append(board);r.board=board;
    r.name=Array.from($('algo').options).find(o=>o.value===r.algorithm).text;
  }
  dlg.showModal();
  const points=[...new Set([start,t.options.goal,...runs.flatMap(r=>[...r.result.expanded,...r.result.path])])];
  const vec=id=>{const n=g.index.get(id);return new T.Vector3(n.x,n.z,n.y)};
  const box=new T.Box3().setFromPoints(points.map(vec)),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
  let bg,coords;
  function capture(){
    const el=runs[0].board,ratio=el.clientWidth/el.clientHeight;
    const h=Math.max(85,size.x/ratio,size.z*.87+size.y*.5)*1.45,w=h*ratio;
    const cam=new T.OrthographicCamera(-w/2,w/2,h/2,-h/2,1,36000);
    cam.position.copy(center).add(new T.Vector3(0,12000,6800));cam.lookAt(center);
    const fog=v.world.fog;
    v.world.fog=null;
    try{
      v.renderer.render(v.world,cam);
      bg=document.createElement('canvas');bg.width=el.clientWidth*1.5;bg.height=el.clientHeight*1.5;
      bg.getContext('2d').drawImage(v.el,0,0,bg.width,bg.height);
    }finally{v.world.fog=fog;v.dirty=true;v.draw()}
    coords=new Map(g.nodes.map(n=>{const q=vec(n.id).project(cam);return [n.id,[(q.x+1)*bg.width/2,(1-q.y)*bg.height/2]]}));
    for(const r of runs){const a=r.board.firstChild;a.width=bg.width;a.height=bg.height}
  }
  function draw(){
    const step=+slider.value;
    $('steps').value=step+' / '+max;
    runs.forEach(({log,result,name,board},k)=>{
      const c=board.firstChild.getContext('2d'),color=palette[k],cur=log[Math.min(log.length,step)-1],done=step>=log.length;
      c.drawImage(bg,0,0);c.fillStyle='#001819aa';c.fillRect(0,0,bg.width,bg.height);
      const line=(ids,col,width)=>{
        if(!ids?.length)return;
        c.beginPath();ids.forEach((id,i)=>i?c.lineTo(...coords.get(id)):c.moveTo(...coords.get(id)));
        c.strokeStyle=col;c.lineWidth=width;c.stroke();
      };
      const dot=(id,col,r)=>{c.fillStyle=col;c.beginPath();c.arc(...coords.get(id),r,0,Math.PI*2);c.fill()};
      for(let i=0;i<Math.min(log.length,step);i++){
        const e=log[i];if(e.back)continue;
        line(e.branch,color,2);dot(e.id,color,3);
      }
      for(const id of t.closed){const e=g.segments.get(id);line([e.a,e.b],'#ff624a',6)}
      if(done&&result.found){line(result.path,'#04261e',10);line(result.path,'#29ffa1',6)}
      dot(start,'#37ffa6',8);dot(t.options.goal,'#ff7962',8);
      dot(cur.id,cur.back?'#ff8723':color+'77',14);dot(cur.id,'white',6);
      board.children[1].style.color=color;
      board.children[1].textContent=name+'  ·  '+cur.count+' 次扩展';
      board.lastChild.textContent=done?result.found?Math.round(result.distance)+' m   /   '+Math.round(result.seconds)+' s':'无通路':cur.back?'回退':'搜索中';
    });
  }
  let playing=true,last=performance.now(),frame;
  const pause=()=>{playing=false;$('pauseSim').textContent=+slider.value===max?'重播':'继续'};
  function tick(now){
    const dt=1000/(Math.max(4,max/12)*Number($('rate').value));
    if(playing&&now-last>=dt){
      slider.value=+slider.value+Math.floor((now-last)/dt);last=now;draw();
      if(+slider.value===max)pause();
    }
    frame=requestAnimationFrame(tick);
  }
  $('pauseSim').textContent='暂停';
  $('pauseSim').onclick=()=>{
    if(playing)return pause();
    if(+slider.value===max)slider.value=1;
    playing=true;last=performance.now();$('pauseSim').textContent='暂停';draw();
  };
  slider.oninput=()=>{pause();draw()};
  $('stepSim').onclick=()=>{slider.value=+slider.value+1;pause();draw()};
  $('exitSim').onclick=()=>dlg.close();
  const observer=new ResizeObserver(()=>{if(dlg.open){capture();draw()}});
  observer.observe(root);
  dlg.onclose=()=>{observer.disconnect();cancelAnimationFrame(frame)};
  capture();draw();last=performance.now();frame=requestAnimationFrame(tick);
}
