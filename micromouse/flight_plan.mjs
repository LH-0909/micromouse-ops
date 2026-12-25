// One UTF-8 request on stdin, one response on stdout. All geometry and search
// come from the same modules as the campus and Studio browser workspaces.
import {readFileSync} from 'node:fs';
import {planMission, segmentClear} from '../drone/planner.js';
import {bounds, defaults, methods, missionOptions, presets} from '../drone/site.js';
import {cityModel, normalizeModel, optionsFor} from '../studio/model.js';

const check = (ok, message) => { if (!ok) throw new Error(message); };
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const xyz = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const overrides = ['algorithm', 'cruiseAltitude', 'clearance', 'points'];
const fields = new Set(['format', 'model', 'lastPlan', 'preset', 'obstacles', ...overrides]);

function campusOptions(preset, changes) {
  check(typeof preset === 'string' && Object.hasOwn(presets, preset), '未知校区方案。');
  const {start, stations, end} = presets[preset];
  const {points = [start, ...stations.map(s => s.point), end], ...config} =
    {...defaults, cruiseAltitude:25, ...changes};
  check(typeof config.algorithm === 'string' && Object.hasOwn(methods, config.algorithm), '请选择有效的巡航算法。');
  check(Number.isInteger(config.cruiseAltitude) && config.cruiseAltitude >= 10 && config.cruiseAltitude <= 120,
    '巡航高度应为 10–120 米的整数。');
  check([2,4,6].includes(config.clearance), '障碍净空可选 2、4 或 6 米。');
  check(Array.isArray(points) && points.length >= 2 && points.length <= 14,
    '请指定起点、终点及最多 12 个途经点。');
  check(points.every(p => xyz(p) && p.every((n,i) => n >= bounds.min[i] && n <= bounds.max[i])),
    '校区坐标应为 [东, 上, 南] 米，X ±600、Y 2–120、Z ±400。');
  return missionOptions({
    position:points[0], end:points.at(-1), done:0,
    stations:points.slice(1,-1).map(point => ({point})),
  }, config, []);
}

function prepare(data) {
  check(object(data) && Object.keys(data).every(k => fields.has(k)), '请核对三维规划请求字段。');
  const {model, preset = 'avoidance', obstacles = []} = data;
  if ('format' in data || 'lastPlan' in data) {
    check(data.format === 'micromouse-scene/1' && object(model), '请选择三维建模导出的场景文件。');
  }
  check(!('model' in data) || (object(model) && !('preset' in data)), '请只指定一个有效的模型或预设。');
  const changes = Object.fromEntries(overrides.filter(k => k in data).map(k => [k,data[k]]));
  let options;
  if (model || preset === 'city') {
    const normalized = normalizeModel({...(model ?? cityModel()), ...changes});
    options = optionsFor(normalized);
  } else {
    options = campusOptions(preset, changes);
  }
  // Additional temporary obstacles can only add restrictions, never replace
  // fixed buildings. Their local frame is that of the selected scene.
  check(Array.isArray(obstacles) && obstacles.length <= 128, '临时障碍最多 128 个。');
  for (const b of obstacles) {
    check(xyz(b?.min) && xyz(b.max) && b.min.every((n,i) =>
      n < b.max[i] && n >= (i === 1 ? 0 : options.bounds.min[i]) && b.max[i] <= options.bounds.max[i]),
      '临时障碍需要场景范围内的 min 和 max 三维坐标。');
    options.obstacles.push({min:b.min, max:b.max});
  }
  const points = [options.start, ...options.targets, options.returnTo];
  points.forEach((p,i) => {
    check(!i || Math.hypot(...p.map((v,k) => v - points[i-1][k])) >= .01,
      '相邻航点间距应至少为 0.01 米。');
    check(segmentClear(p,p,options.obstacles,options.clearance),
      '航点 '+(i+1)+' 净空不足，请调整点位或高度。');
  });
  return {scene:model ? 'studio' : preset, options};
}

function main() {
  let request;
  try {
    request = prepare(JSON.parse(readFileSync(0,'utf8')));
  } catch (error) {
    return {error:error.message};
  }
  const {options,scene} = request;
  const result = planMission(options);
  // Omit raw search traces and nested copies of each segment. A failed last
  // leg must not expose a prefix that could be mistaken for a valid route.
  const {found,reason,path,maneuvers,length,searchLength,minClearance,expanded,ms,algorithm} = result;
  if (path.length > 20000) return {error:'航线超过 20,000 个点，请缩小场景或分段规划。'};
  return {
    source:'drone-planner', frame:'EUS', scene,
    found,reason,path,maneuvers,length,searchLength,minClearance,expanded,ms,algorithm,
    cell:options.cell, cruiseAltitude:options.cruiseAltitude, clearance:options.clearance,
    legs:found ? result.legs.map(({index,from,to,length,expanded}) => ({index,from,to,length,expanded})) : [],
  };
}

process.stdout.write(JSON.stringify(main()));
