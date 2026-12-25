'use strict';
// S.map uses [row, column]. Each cell is 1 m. Moving into a cell costs its terrain value in seconds.
let sharedMaze, mazeAlgo, mazeMessage, autoTraffic=true, autoMaze=false;
const inStudio=new URLSearchParams(location.search).has('embed') && parent!==window;
const tellStudio=type=>parent.postMessage({type},location.protocol==='file:'?'*':location.origin);
function buildMaze(){
 const {rows,cols,grid,start,goal,costs}=sharedMaze;
 const cell=(r,c)=>r*cols+c;
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)if(!grid[y][x]){
   const id=cell(y,x);
   nodes.set(id,{id,x,y,z:0,l:0,cost:Math.max(1,Number(costs?.[y]?.[x])||1)});
   links.set(id,[]);
 }
 for(const a of nodes.values())for(const [dx,dy] of [[1,0],[0,1]]){
   if(a.x+dx>=cols||a.y+dy>=rows) continue;
   const b=nodes.get(cell(a.y+dy,a.x+dx));if(!b)continue;
   const id=pair(a.id,b.id);
   const e={a:a.id,b:b.id,id,len:1,v:1/b.cost};
   roads.push(e);links.get(a.id).push(e);
   links.get(b.id).push({...e,a:b.id,b:a.id,v:1/a.cost});
 }
 points=[cell(...start),cell(...goal)];
}
function drawMaze(){
 const {rows,cols,grid}=sharedMaze, X=(cols-1)*.5,Y=(rows-1)*.5;
 c.fillStyle='#e7f0ee';c.fillRect(0,0,W,H);
 box(X,Y,-.38,cols+.24,rows+.24,.34,['#96b2b0','#648987','#466c69']);
 let walls=[];
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   if(grid[y][x]){walls.push([x,y,x*sin+y*cos]);continue}
   const w=nodes.get(y*cols+x).cost;
   tile(x,y,0,.975,.975,w>1?'hsl(37,80%,'+Math.max(52,95-4*w)+'%)':'#f8fbf9');
   if(w>1 && S>19){c.font='bold 11px monospace';c.textAlign='center';c.fillStyle='#8f5f1b';const [i,j]=P(x,y);c.fillText(String(w),i,j+4)}
 }
 walls.sort((a,b)=>a[2]-b[2]);
 for(const [x,y] of walls)box(x,y,-.02,.998,.998,.52,['#557772','#294a49','#3a605c']);
}
function mazeCamera(){
 const {rows,cols}=sharedMaze;
 const a=Math.abs(cos),b=Math.abs(sin);
 S=zoom*Math.max(.5,Math.min((W-48)/((cols+1)*a+(rows+1)*b),Math.max(100,H-203)/(((cols+1)*b+(rows+1)*a)*tilt+.65*Math.cos(el))));
 const [x,y]=following?pos(vehicle):[(cols-1)/2,(rows-1)/2];
 ox=W/2-S*(x*cos-y*sin)+panX;oy=H/2-S*((x*sin+y*cos)*tilt-.24*Math.cos(el))+panY;
}
function attachStudio(){
 if(!inStudio)return;
 document.documentElement.classList.add('integrated');
 const editor=document.createElement('button');
 editor.textContent='返回二维编辑';editor.id='back2d';editor.onclick=()=>tellStudio('world:edit');
 document.querySelector('header').append(editor);
 window.addEventListener('message',e=>{
   if(e.source!==parent||(location.protocol!=='file:'&&e.origin!==location.origin))return;
   if(e.data?.type==='world:pause'){running=false;renderStats();return}
   if(e.data?.type!=='world:context')return;
   sharedMaze=e.data.map;mazeMessage=e.data.message;mazeAlgo=e.data.algorithm;
   const label='当前迷宫';
   if(sharedMaze){
     const {start,goal,rows,cols}=sharedMaze;
     scenarios[3]=[label,'迷宫实验场',rows+' × '+cols+'  迷宫导航','每格 1 米，黄色格的地形代价计入通行时间。',['起点 ('+start.join(',')+')','终点 ('+goal.join(',')+')'],[start,goal]];
   }
   const btn=document.createElement('button');btn.textContent=label;btn.id='maze';
   btn.onclick=()=>{
    if(sharedMaze)selectScene(3);
    else{log(mazeMessage);$('status').textContent='地图过大';$('log').scrollIntoView({block:'nearest'})}
   };
   if(!$('maze'))$('tabs').append(btn);
   if(e.data.scene==='maze')btn.click();
   resize();
 });
 new ResizeObserver(resize).observe(document.querySelector('#viewport'));
 tellStudio('world:ready');
}