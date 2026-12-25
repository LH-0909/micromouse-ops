// Helsinki 3D Mesh 2017 © City of Helsinki, CC BY 4.0.
// L18 geometry recentered and quantised. See docs/HELSINKI.md for provenance.
import * as T from '../vendor/three.module.min.js';

const waypoints = [
  ['赫尔辛基大教堂', -155, -306, 108],
  ['南港水域', 300, 355, 58],
  ['乌斯别斯基教堂', 274, -99, 94],
  ['老市场大厅', -122, 169, 60],
  ['滨海大道公园', -399, 14, 65],
  ['港湾摩天轮', 251, 101, 82]
];

// Keep the original JPEG bytes in the package. Compose the texture atlas
// on load so a phone can use a lower resolution without a separate download.
async function atlas(images, size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 4 * size;
  const ctx = canvas.getContext('2d', {alpha: false});
  ctx.imageSmoothingQuality = 'high';
  await Promise.all(images.map(async (blob, i) => {
    const bitmap = await createImageBitmap(blob);
    ctx.drawImage(bitmap, (i % 4) * size, Math.floor(i / 4) * size, size, size);
    bitmap.close();
  }));
  const map = new T.CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export async function loadCity() {
  const response = await fetch(new URL('./harbour.bin', import.meta.url));
  if (!response.ok) throw new Error('港区模型未能加载，请检查 harbour.bin 文件');
  const buffer = await response.arrayBuffer();
  const data = new DataView(buffer);
  if (data.getUint32(0) !== 0x484c5331) throw new Error('港区模型格式不正确');
  const heights = new Uint8Array(buffer, 4, 10000);
  const heightAt = (x, y) => {
    if (!(Math.abs(x) <= 500 && Math.abs(y) <= 500)) return Infinity;
    const cell = n => Math.min(99, Math.floor((n + 500) / 10));
    return heights[100 * cell(y) + cell(x)];
  };
  const sites = waypoints.map(([name, x, y, z]) => ({name, x, y, z}));
  const model = new T.Group();
  model.name = 'Helsinki 3D Mesh 2017 · City of Helsinki · CC BY 4.0';
  const tileSize = innerWidth < 900 || navigator.deviceMemory <= 4 ? 256 : 384;
  let offset = 10004;
  const read32 = () => {
    const value = data.getUint32(offset, true);
    offset += 4;
    return value;
  };
  // One indexed draw per 250 m square. Geometry is already in Three.js
  // east / up / south order. UVs span a 4×4 atlas, using a top-left origin.
  for (let i = 0; i < 16; i++) {
    const vertices = read32(), indices = read32();
    const lengths = Array.from({length: 16}, read32);
    const positions = new Int16Array(buffer, offset, vertices * 3);
    offset += positions.byteLength;
    const uv = new Uint16Array(buffer, offset, vertices * 2);
    offset += uv.byteLength;
    const index = new Uint16Array(buffer, offset, indices);
    offset += index.byteLength;
    const images = lengths.map(n => {
      const bytes = new Uint8Array(buffer, offset, n);
      offset += n;
      return new Blob([bytes], {type: 'image/jpeg'});
    });
    offset = (offset + 3) & ~3;
    const geometry = new T.BufferGeometry();
    const xyz = new Float32Array(positions.length);
    for (let j = 0; j < xyz.length; j++) xyz[j] = positions[j] / 64;
    geometry.setAttribute('position', new T.BufferAttribute(xyz, 3));
    geometry.setAttribute('uv', new T.BufferAttribute(uv, 2, true));
    geometry.setIndex(new T.BufferAttribute(index, 1));
    const map = await atlas(images, tileSize);
    const material = new T.MeshBasicMaterial({map, side: T.DoubleSide, toneMapped: false, fog: false});
    model.add(new T.Mesh(geometry, material));
  }
  return {model, sites, heightAt};
}
