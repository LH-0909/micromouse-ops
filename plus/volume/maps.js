import {index,validate} from './search.js';
function box(x,y,z,fill=-1){
  const m={x,y,z,cells:Array(x*y*z).fill(fill),start:0,goal:x*y*z-1};
  const put=(a,b,c,w=1)=>{const i=index(m,a,b,c);if(i>=0)m.cells[i]=w};
  const rect=(x0,y0,x1,y1,z,w=1)=>{
    for(let a=x0;a<=x1;a++)for(let b=y0;b<=y1;b++)put(a,b,z,w);
  };
  function ends(a,b){m.start=index(m,...a);m.goal=index(m,...b);put(...a);put(...b);return validate(m)}
  return {m,put,rect,ends};
}
export function terraces(){
  const {put,rect,ends}=box(17,13,7);
  rect(0,3,7,12,0);rect(5,1,12,9,3);rect(10,0,16,8,6);
  rect(2,7,2,11,0,0);rect(2,7,4,7,0,0);rect(4,9,4,12,0,0);
  rect(0,4,3,4,0,0);rect(6,6,7,6,0,0);rect(3,12,3,12,0,6);
  rect(5,4,7,4,3,0);rect(8,2,8,7,3,0);rect(10,4,10,6,3,0);rect(10,6,12,6,3,0);
  rect(6,7,6,7,3,0);rect(9,8,9,9,3,6);
  rect(12,0,12,4,6,0);rect(12,6,15,6,6,0);rect(14,3,16,3,6,0);
  rect(10,5,10,6,6,0);rect(14,1,14,1,6,0);
  for(const [x,y,z] of [[6,5,0],[5,8,0],[11,2,3],[10,8,3]]){
    for(let k=z;k<=z+3;k++)put(x,y,k);
  }
  return ends([0,11,0],[16,1,6]);
}
export function gates(){
  const {put,rect,ends}=box(16,12,7,1);
  for(let z=0;z<7;z++){
    if(z<4)rect(4,0,4,11,z,0);
    if(z>=2)rect(9,0,9,11,z,0);
    if(z<5)rect(13,0,13,11,z,0);
    if(z<=2)rect(6,3,7,9,z,0);
    if(z<3)rect(1,2,2,4,z,0);
  }
  for(let y=0;y<6;y++)put(11,y,0,8);
  return ends([1,9,0],[15,2,1]);
}
export function blank(){return box(14,10,6,1).ends([1,8,0],[12,1,5])}
export function lift(src){
  if(!src||src.rows>100||src.cols>100||src.cols*src.rows*4>32000)
    throw Error('三维编辑最多支持 8,000 个底格，单边不超过 100 格。请在二维编辑器中缩小地图。');
  const {m,put}=box(src.cols,src.rows,4,1);
  for(let y=0;y<m.y;y++)for(let x=0;x<m.x;x++){
    const w=src.costs?.[y]?.[x]??1;
    if(!src.grid[y][x]&&(!Number.isFinite(w)||w<1||w>1e9))throw Error('三维地形代价需要在 1 到 10⁹ 之间。');
    for(let z=0;z<2;z++)put(x,y,z,src.grid[y][x]?0:z===0?w:1);
  }
  m.start=index(m,src.start[1],src.start[0],0);
  m.goal=index(m,src.goal[1],src.goal[0],0);
  return validate(m);
}
