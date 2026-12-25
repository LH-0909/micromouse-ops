import * as T from './vendor/three.module.min.js';

// Model space is east / up / south. Graph coordinates are east / south / up
// in metres to keep elevation in z and the two planar axes together.
export const outside = (url,title)=>'<a href="'+url+'" target="_blank" rel="noopener">'+title+'</a>';
const swiss = outside('https://www.swisstopo.admin.ch/en/orthoimage-swissimage-10','© swisstopo · SWISSIMAGE')+' / '+outside('https://www.swisstopo.admin.ch/en/height-model-swissalti3d','swissALTI3D');
const osm=outside('https://www.openstreetmap.org/copyright','© OpenStreetMap contributors · ODbL');
export const scenes = [
  {title:'因特拉肯',en:'INTERLAKEN',country:'瑞士',flag:'3D 实景',credit:swiss+' · '+outside('https://www.openstreetmap.org/copyright','© OpenStreetMap contributors · ODbL')},
  {title:'阿尔卑斯山麓',en:'BERNESE ALPS',country:'瑞士',flag:'3D 实景',credit:swiss},
  {title:'赫尔辛基南港',en:'HELSINKI',country:'芬兰',flag:'实景模型',credit:outside('https://www.hel.fi/en/decision-making/information-on-helsinki/maps-and-geospatial-data/helsinki-3d','© City of Helsinki · Helsinki 3D Mesh')+' · '+outside('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')},
  {title:'大连海洋大学',en:'DALIAN OCEAN UNIVERSITY',country:'黑石礁校区',flag:'路网示意',credit:'建筑高度、植被与路况为模拟 · '+osm},
  {title:'赫尔辛基南港',en:'HELSINKI',country:'芬兰',flag:'2017 实景重建',credit:'© City of Helsinki 2017 · '+outside('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')+' · '+osm}
];
async function getFile(url,format){
  const r=await fetch(url);
  if(!r.ok) throw Error('缺少场景数据 '+url);
  return r[format]();
}
function createSampler(buffer){
  const raster=new Uint16Array(buffer);
  if(raster.length!==800000)throw Error('高程文件不完整');
  return (x,y)=>{
    const u=T.MathUtils.clamp((x+4999)/10,0,998.9999);
    const v=T.MathUtils.clamp((y+3999)/10,0,798.9999);
    const i=Math.floor(u),j=Math.floor(v),k=j*1000+i;
    const a=T.MathUtils.lerp(raster[k],raster[k+1],u-i);
    const b=T.MathUtils.lerp(raster[k+1000],raster[k+1001],u-i);
    return T.MathUtils.lerp(a,b,v-j)/10;
  };
}
async function loadValley(){
  const loader=new T.TextureLoader();
  const [raw,roads,...maps]=await Promise.all([
    getFile('geo/alps.bin','arrayBuffer'),getFile('geo/interlaken-roads.json','json'),
    ...['00','01','10','11'].map(k=>loader.loadAsync('geo/alps-'+k+'.jpg'))
  ]);
  const heightAt=createSampler(raw), model=new T.Group();
  maps.forEach((map,no)=>{
    map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=4;
    const x0=(no>>1)*5000-5000,y0=(no%2)*4000-4000;
    const geo=new T.PlaneGeometry(5000,4000,250,200);
    geo.rotateX(-Math.PI/2);geo.translate(x0+2500,0,y0+2000);
    const attr=geo.attributes.position;
    for(let i=0;i<attr.count;i++)attr.setY(i,heightAt(attr.getX(i),attr.getZ(i)));
    model.add(new T.Mesh(geo,new T.MeshBasicMaterial({map})));
  });
  for(const n of roads.nodes){
    n.x-=2632000;n.y=1171000-n.y;n.z=heightAt(n.x,n.y);
  }
  return {model,heightAt,roads};
}
function flightGraph({heightAt,sites},harbour){
  const layers=harbour?[42,68,94,120,146]:[660,820,980,1140,1300,1460,1620,1780,1940,2100,2260];
  const step=harbour?64:300, m=harbour?7:10, n=harbour?7:7;
  const clearance=harbour?12:60;
  const nodes=[],edges=[],index=new Map();
  const add=(x,y,z)=>{
    const id=[x,y,z].join('/');
    if(index.has(id))return index.get(id);
    const p={id,x,y,z};nodes.push(p);index.set(id,p);return p;
  };
  function join(a,b){
    if(!a||!b||a===b)return;
    const vertical=a.x===b.x && a.y===b.y;
    if(!vertical){
      // Check the boundary of every crossed cell, including narrow corner contacts.
      const count=harbour?Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y)):Math.ceil(Math.hypot(a.x-b.x,a.y-b.y)/5);
      for(let i=0;i<=count;i++){
        const f=i/count;
        if(heightAt(a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f)+clearance>a.z+(b.z-a.z)*f)return;
      }
    }
    edges.push({id:'f'+edges.length,a:a.id,b:b.id,speed:vertical?15:harbour?35:66,name:vertical?'垂直爬升或下降':harbour?'港湾航段':'山谷航段'});
  }
  for(let i=-m;i<=m;i++)for(let j=-n;j<=n;j++){
    const x=i*step,y=j*step, base=heightAt(x,y)+clearance;
    let last;
    for(const z of layers)if(z>=base){
      const p=add(x,y,z);
      join(last,p);last=p;
      for(const [dx,dy] of [[-1,0],[-1,1],[-1,-1],[0,-1]])
        join(index.get([x+dx*step,y+dy*step,z].join('/')),p);
    }
  }
  const stops=harbour?sites:[
    {name:'西侧河谷',x:-1800,y:600},{name:'北麓观测点',x:1500,y:-1800},
    {name:'西湖上空',x:-2700,y:1500},{name:'东侧湖畔',x:2700,y:-600},
    {name:'南坡观测点',x:900,y:1800},{name:'山脊平台',x:0,y:-1500}
  ];
  const places=stops.map(({name,x,y,z})=>{
    const first=Math.max(z||0,heightAt(x,y)+clearance);
    if(!harbour)return {name,id:index.get([x,y,layers.find(h=>h>=first)].join('/')).id};
    const here=add(x,y,first);
    let prev=here;
    for(const h of layers)if(h>=first){
      const cur=add(x,y,h);
      join(prev,cur);prev=cur;
      for(const ix of [Math.floor(x/step),Math.ceil(x/step)])for(const iy of [Math.floor(y/step),Math.ceil(y/step)])
        join(cur,index.get([ix*step,iy*step,h].join('/')));
    }
    return {name,id:here.id};
  });
  return {nodes,edges,sites:places};
}
let valley,city,dl;
export async function loadScene(id){
  const harbour=id===2||id===4;
  if(id===3)dl??=Promise.all([import('./campus.js'),getFile('geo/dalian.json','json')]).then(([m,d])=>m.campus(d));
  if(harbour)city??=import('./helsinki/load.js').then(m=>m.loadCity()).catch(e=>{city=null;throw e});
  else if(id!==3)valley??=loadValley().catch(e=>{valley=null;throw e});
  const data=await (harbour?city:id===3?dl:valley);
  const g=id===4?await getFile('helsinki/roads.json','json'):id===3||id===0?data.roads:flightGraph(data,harbour);
  const index=new Map(g.nodes.map(n=>[n.id,n]));
  const segments=new Map(g.edges.map(e=>[e.id,e]));
  const selectable=new Map();
  for(const p of g.nodes){
    const k=p.x+'/'+p.y;
    if(!selectable.has(k)||selectable.get(k).z>p.z)selectable.set(k,p);
  }
  return {...g,sites:g.sites.slice(),model:data.model,heightAt:data.heightAt,index,segments,scene:id,selectable:[...selectable.values()]};
}
