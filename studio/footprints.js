import {normalizeModel,toLocal} from './model.js';

function requireGcj(data,required=false) {
  const declared = [data.coordinateSystem,data.crs?.properties?.name ?? data.crs].filter(s=>s!==undefined);
  if ((required && !declared.length) || declared.some(s=>typeof s!=='string' || !/^GCJ-?02$/i.test(s.trim()))) {
    throw Error('请使用高德 GCJ-02 经纬度，并在文件顶层标注 coordinateSystem 为 GCJ-02。');
  }
}

function area(ring) {
  if (ring.length<3) return 0;
  const [x,z]=ring[0];
  let twice=0;
  for(let i=2;i<ring.length;i++) {
    const [ax,az]=ring[i-1], [bx,bz]=ring[i];
    twice+=(ax-x)*(bz-z)-(bx-x)*(az-z);
  }
  return Math.abs(twice)/2;
}

function projectRing(ring,model,label) {
  if (!Array.isArray(ring) || ring.length<4) throw Error(label+'轮廓至少需要四个坐标，首尾需闭合。');
  const points=Array.from(ring,p=>{
    if (!Array.isArray(p) || p.length!==2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) ||
        Math.abs(p[0])>180 || Math.abs(p[1])>=90) throw Error(label+'请使用二维坐标 [经度, 纬度]。');
    const [x,,z]=toLocal(model.anchor,p);
    // Snap sub-micrometre round-off from a projection round trip at the edge.
    const snap=(v,limit)=>Math.abs(Math.abs(v)-limit)<1e-6 ? Math.sign(v)*limit : v;
    return [snap(x,model.width/2),snap(z,model.depth/2)];
  });
  const last=ring.at(-1);
  if (ring[0][0]!==last[0] || ring[0][1]!==last[1]) throw Error(label+'轮廓首尾坐标必须相同。');
  points.pop();
  if (area(points)<1e-8) throw Error(label+'轮廓面积无效。');
  return points;
}

// Clip the actual exterior before taking its rectangular envelope. An oblique
// footprint near a corner can lie outside even if its bounding box overlaps.
function clip(ring,axis,sign,limit) {
  if (ring.every(p=>sign*p[axis]<=limit)) return ring;
  const out=[];
  let prev=ring.at(-1);
  for (const point of ring) {
    const inside=sign*point[axis]<=limit;
    if (inside!==(sign*prev[axis]<=limit)) {
      const t=(sign*limit-prev[axis])/(point[axis]-prev[axis]);
      const cross=[0,0];
      cross[axis]=sign*limit;
      cross[1-axis]=prev[1-axis]+(point[1-axis]-prev[1-axis])*t;
      out.push(cross);
    }
    if (inside) out.push(point);
    prev=point;
  }
  return out;
}

function extent(ring,axis,span) {
  let lo=Infinity,hi=-Infinity;
  for (const p of ring) {
    lo=Math.min(lo,p[axis]);
    hi=Math.max(hi,p[axis]);
  }
  const size=hi-lo, edge=(span-size)/2;
  return [Math.min(edge,Math.max(-edge,(lo+hi)/2)),size];
}

/** Append one conservative solid per Polygon component. The axis-aligned
 * envelope includes courtyards and holes; it is not a surveyed mesh. */
export function importFootprints(model,geojson) {
  if (!model?.anchor) throw Error('请先从高德地图选点建模，再导入建筑轮廓。');
  const next=normalizeModel(model);
  if (geojson?.type!=='FeatureCollection' || !Array.isArray(geojson.features)) {
    throw Error('请选择 GeoJSON FeatureCollection 建筑轮廓文件。');
  }
  requireGcj(geojson,true);
  let added=0,skipped=0,clipped=0;
  for (const [i,feature] of geojson.features.entries()) {
    const label='第 '+(i+1)+' 个要素的';
    const shape=feature?.geometry;
    if (feature?.type!=='Feature' || !['Polygon','MultiPolygon'].includes(shape?.type)) {
      throw Error(label+'几何类型应为 Polygon 或 MultiPolygon。');
    }
    requireGcj(feature);
    requireGcj(shape);
    const polygons=shape.type==='Polygon' ? [shape.coordinates] : shape.coordinates;
    if (!Array.isArray(polygons) || !polygons.length) throw Error(label+'几何数据为空。');
    for (const polygon of polygons) {
      if (!Array.isArray(polygon) || !polygon.length) throw Error(label+'多边形缺少外环。');
      const exterior=projectRing(polygon[0],next,label);
      // Validate inner rings, but do not carve them out of the obstacle.
      for (let k=1;k<polygon.length;k++) projectRing(polygon[k],next,label);
      let ring=exterior;
      for (const sign of [-1,1]) {
        ring=clip(ring,0,sign,next.width/2);
        ring=clip(ring,1,sign,next.depth/2);
      }
      if (area(ring)<1e-8) { skipped++; continue; }
      const h=feature.properties?.height;
      if (!Number.isFinite(h) || h<1 || h>120) {
        throw Error(label+' properties.height 缺失或无效，请填写 1–120 米的数值。');
      }
      if (next.buildings.length>=1200) throw Error('导入后将超过 1,200 栋建筑，请缩小选区或精简文件。');
      const [x,w]=extent(ring,0,next.width),[z,d]=extent(ring,1,next.depth);
      next.buildings.push({x,z,w,d,h});
      added++;
      if (ring!==exterior) clipped++;
    }
  }
  if (!added) throw Error('当前选区内没有匹配的建筑轮廓，请检查选区和经纬度。');
  return {model:normalizeModel(next),added,skipped,clipped};
}
