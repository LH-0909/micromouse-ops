(() => {
  'use strict';
  function boot() {
    const planner = document.getElementById('planner');
    const setup = document.getElementById('setup');
    if (!planner || !setup || document.getElementById('road-lab')) return;
    const panel = document.createElement('section');
    panel.id = 'road-lab';
    panel.className = 'panel road-lab';
    panel.setAttribute('aria-labelledby', 'road-lab-title');
    // This template is constant. Imported graph labels and API values are always textContent.
    panel.innerHTML = `
      <div class="road-kicker">PYTHON / ROAD LAB</div>
      <div class="heading"><h2 id="road-lab-title">自有道路算法</h2><span class="road-chip">独立求解</span></div>
      <p class="road-disclaimer">大连海洋大学（黑石礁校区）· OSM 真实校园道路 · GCJ-02 对齐高德 · 静态权重，非实时交通</p>
      <div class="road-view-switch" role="group" aria-label="预览方式"><button type="button" id="road-local" aria-pressed="true">本地路网</button><button type="button" id="road-map" aria-pressed="false">地图接入</button></div>
      <div class="road-source"><button type="button" id="road-built-in">海大校园路网</button><label class="road-import" for="road-file">导入 JSON<input id="road-file" type="file" accept=".json,application/json"></label></div>
      <p id="road-graph-info" class="road-note">正在载入教学路网…</p>
      <div class="road-selects"><label for="road-start">起点<select id="road-start" disabled></select></label><label for="road-goal">终点<select id="road-goal" disabled></select></label></div>
      <button type="button" id="road-read-map" class="road-secondary" disabled>读取地图选点</button>
      <p class="road-note" id="road-point-source">使用本地节点选点；点击路网交替设置起点、终点。</p>
      <div class="road-selects"><label for="road-algorithm">搜索算法<select id="road-algorithm"><option value="astar">A*</option><option value="dijkstra">Dijkstra</option><option value="bfs">BFS</option><option value="dfs">DFS</option></select></label><label for="road-metric">优化目标<select id="road-metric"><option value="distance">距离</option><option value="time">时间</option></select></label></div>
      <div class="road-actions"><button type="button" id="road-solve" class="action" disabled>Python 求解</button><button type="button" id="road-compare" disabled>四算法对比</button><button type="button" id="road-block" disabled>模拟封路</button><button type="button" id="road-restore" disabled>恢复道路</button><button type="button" id="road-replan" disabled>当前位置改道</button></div>
      <p id="road-status" class="road-note" role="status" aria-live="polite">无需高德 Key；求解需要本地 Python API。</p>
      <div id="road-results" hidden><div id="road-summary" class="road-summary"></div><p id="road-details" class="road-note"></p><div class="road-table-wrap"><table><caption>Python 实测算法结果</caption><thead><tr><th scope="col">算法</th><th scope="col">距离 m</th><th scope="col">时间 s</th><th scope="col">展开</th><th scope="col">耗时 ms</th><th scope="col">内存 KB</th></tr></thead><tbody id="road-table"></tbody></table></div></div>
      <div class="road-playback"><button type="button" id="road-play" disabled>播放</button><button type="button" id="road-reset" disabled>重置</button><input id="road-progress" type="range" min="0" max="1000" value="0" aria-label="Python 路线回放进度" disabled></div>
      <p class="road-note">A* / Dijkstra 优化所选成本；BFS 优化边数，DFS 仅求可达路径。轨迹为压缩时间演示，不代表实时导航。</p>
      <button type="button" id="road-studio" class="road-secondary" disabled>用这条路线建模与巡航 ↗</button>
      <button type="button" id="road-export" class="road-secondary" disabled>导出 JSON 结果</button>`;
    const referencePanels = [...planner.children].filter(child => child.classList.contains('panel'));
    const reference = document.createElement('details');
    reference.className = 'road-provider-reference';
    const referenceTitle = document.createElement('summary');
    referenceTitle.textContent = '高德推荐路线（参考）';
    reference.append(referenceTitle);
    if (referencePanels.length) {
      referencePanels[0].before(reference);
      reference.append(...referencePanels);
    }
    planner.prepend(panel);
    const preview = document.createElement('section');
    preview.id = 'road-preview';
    preview.setAttribute('aria-label', '教学道路网络本地预览');
    preview.innerHTML = `<div class="road-canvas-heading"><span>DALIAN OCEAN UNIVERSITY / HEISHIJIAO</span><strong>海大校园真实路网 / GCJ-02</strong></div><canvas id="road-canvas" tabindex="0" role="img" aria-label="大连海洋大学校园路网。鼠标或触屏点击最近节点选点，键盘用户可使用左侧起终点下拉框。"></canvas><div class="road-legend"><span>S 起点</span><span>G 终点</span><span>━ Python 路径</span><span>┄ 搜索轨迹</span><span>╳ 封闭道路</span></div><p class="road-canvas-note">OpenStreetMap 真实校园道路 · WGS84 已转 GCJ-02 · 权重为静态估计，非实时交通</p>`;
    setup.before(preview);
    const $ = id => document.getElementById('road-' + id);
    const state = { graph: null, nodes: [], edges: [], blocked: [], result: null, exported: null, serial: 0, controller: null, busy: false, local: true, next: 0, playing: false, position: 0, frame: 0, projection: null };
    if(window.MICROMOUSE_STATIC){
      for(const el of panel.querySelectorAll('*'))for(const node of [...el.childNodes])if(node.nodeType===3)node.textContent=node.textContent.replaceAll('Python','浏览器').replace('求解需要本地 浏览器 API','求解在浏览器本地运行');
      panel.querySelector('caption').textContent='浏览器实时求解 · 内存不测量';
      preview.querySelector('.road-legend').innerHTML=preview.querySelector('.road-legend').innerHTML.replace('Python','浏览器');
    }
    const canvas = $('canvas');
    const ctx = canvas.getContext('2d');
    const coord = value => {
      const raw = Array.isArray(value) ? value : value?.coordinates ?? value?.xy ?? value?.coord ?? [value?.lng ?? value?.lon ?? value?.longitude, value?.lat ?? value?.latitude];
      if (!Array.isArray(raw) || raw.length < 2 || !raw.slice(0, 2).every(v => Number.isFinite(Number(v)))) return null;
      return raw.slice(0, 2).map(Number);
    };
    const coords = values => Array.isArray(values) ? values.map(coord).filter(Boolean) : [];
    const format = value => value != null && Number.isFinite(Number(value)) ? Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—';
    const say = (text, error = false) => { $('status').textContent = window.MICROMOUSE_STATIC ? text.replaceAll('Python','浏览器').replace('请确认项目 浏览器 启动器已运行；本页不会使用伪造结果。','请检查地图和起终点配置。') : text; $('status').classList.toggle('road-error', error); };
    function pause() { cancelAnimationFrame(state.frame); state.playing = false; $('play').textContent = '播放'; }
    function availability() {
      const ready = !!state.graph && state.nodes.length > 0 && !state.busy;
      $('solve').disabled = $('compare').disabled = !ready;
      $('start').disabled = $('goal').disabled = !state.nodes.length;
      $('block').disabled = !ready || !state.result?.found || !state.result?.edge_ids?.some(id => !state.blocked.includes(id));
      $('restore').disabled = !ready || !state.blocked.length;
      const playable = coords(state.result?.coordinates).length > 0;
      $('play').disabled = $('reset').disabled = $('progress').disabled = !playable;
      $('read-map').disabled = !window.micromouseMap?.getPoints || !state.nodes.length;
      $('export').disabled = !state.exported;
      $('studio').disabled = !ready || !state.result?.found || coords(state.result.coordinates).length<2;
      $('replan').disabled = !ready || !state.result?.found;
    }
    $('studio').onclick = () => {
      if($('studio').disabled)return;
      pause();
      window.micromouseMap.importRoad(coords(state.result.coordinates));
    };
    function clearResult() {
      pause(); state.result = state.exported = null; state.position = 0; $('progress').value = 0;
      $('results').hidden = true; $('table').replaceChildren();
      try { window.micromouseMap?.clearPythonRoute?.(); } catch { /* Local rendering remains available. */ }
    }
    function invalidate() {
      state.serial++; state.controller?.abort(); state.busy = false; clearResult(); availability(); draw();
    }
    function nodeById(id) { return state.nodes.find(n => String(n.id) === String(id)); }
    function endpoints() { return [$('start').value, $('goal').value].map(id => nodeById(id)); }
    function syncPoints() {
      const points = endpoints();
      if (points.every(Boolean)) {
        try { window.micromouseMap?.setPoints?.(points.map(n => ({ label: n.label, xy: n.xy }))); } catch { /* No SDK required. */ }
      }
    }
    function changed() {
      invalidate(); syncPoints();
      $('point-source').textContent = '使用本地节点选点；点击路网交替设置起点、终点。';
      say('选点或算法已更新，请重新求解。');
    }
    for (const id of ['start', 'goal', 'algorithm', 'metric']) $(id).addEventListener('change', changed);
    function displayGraph(graph, label) {
      invalidate(); state.graph = graph; state.blocked = [];
      const rawNodes = Array.isArray(graph?.nodes) ? graph.nodes : graph?.nodes && typeof graph.nodes === 'object' ? Object.entries(graph.nodes).map(([id, n]) => ({ ...n, id: n?.id ?? id })) : [];
      state.nodes = rawNodes.map((n, index) => ({ id: n?.id ?? index, label: String(n?.label ?? n?.name ?? n?.id ?? index), xy: coord(n) })).filter(n => n.xy);
      state.edges = Array.isArray(graph?.edges) ? graph.edges : [];
      for (const id of ['start', 'goal']) {
        $(id).replaceChildren();
        state.nodes.forEach(n => { const option = document.createElement('option'); option.value = String(n.id); option.textContent = n.label; $(id).append(option); });
      }
      const places = Array.isArray(graph?.places) ? graph.places.filter(p => nodeById(p.id)) : [];
      if (places.length > 1) {
        for (const id of ['start', 'goal']) {
          $(id).replaceChildren();
          places.forEach(p => { const option = document.createElement('option'); option.value = String(p.id); option.textContent = String(p.name || p.label || p.id); $(id).append(option); });
        }
        $('goal').selectedIndex = Math.min(3, places.length - 1);
      } else if (state.nodes.length > 1) $('goal').selectedIndex = state.nodes.length - 1;
      $('graph-info').textContent = (graph?.name || label) + ' · ' + state.nodes.length + ' 个道路节点 / ' + state.edges.length + ' 条边 · ' + (graph?.provenance || '未知来源');
      $('point-source').textContent = '使用本地节点选点；点击路网交替设置起点、终点。';
      say(state.nodes.length ? '路网已载入，可直接调用 Python；无需高德 Key。' : '文件已读取，但未识别可预览节点。请检查 nodes 和坐标字段。', !state.nodes.length);
      syncPoints(); availability(); draw();
    }
    let loadSerial = 0;
    async function builtin() {
      const ticket = ++loadSerial;
      invalidate(); say('正在载入内置教学路网…');
      try {
        const response = await fetch('./data/dlou-campus.json');
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const graph = await response.json();
        if (ticket === loadSerial) displayGraph(graph, '大连海洋大学 · 黑石礁校区');
      } catch (error) { if (ticket === loadSerial) say('教学路网载入失败：' + error.message + '。请通过项目启动器访问本页。', true); }
    }
    $('built-in').onclick = builtin;
    $('file').onchange = async () => {
      const file = $('file').files[0]; if (!file) return;
      const ticket = ++loadSerial; invalidate();
      try {
        if (file.size > 10 * 1024 * 1024) throw new Error('文件超过 10 MB');
        const graph = JSON.parse(await file.text());
        if (ticket === loadSerial) displayGraph(graph, '用户文件：' + file.name);
      } catch (error) { if (ticket === loadSerial) say('导入失败：' + error.message, true); }
      $('file').value = '';
    };
    function localView(local) {
      state.local = local;
      document.getElementById('stage').classList.toggle('road-local-active', local);
      preview.hidden = !local;
      $('local').setAttribute('aria-pressed', String(local)); $('map').setAttribute('aria-pressed', String(!local));
      reference.open = !local;
      if (local) requestAnimationFrame(draw);
    }
    $('local').onclick = () => localView(true);
    $('map').onclick = () => localView(false);
    function nearest(xy) {
      return state.nodes.reduce((best, n) => {
        const distance = ((n.xy[0] - xy[0]) * Math.cos(xy[1] * Math.PI / 180)) ** 2 + (n.xy[1] - xy[1]) ** 2;
        return !best || distance < best.distance ? { node: n, distance } : best;
      }, null)?.node;
    }
    $('read-map').onclick = () => {
      try {
        const raw = window.micromouseMap?.getPoints?.();
        const points = Array.isArray(raw) ? raw : [raw?.start, raw?.goal ?? raw?.end];
        const selected = points.slice(0, 2).map(coord);
        if (selected.length !== 2 || selected.some(p => !p)) throw new Error('地图尚无完整起终点');
        const nodes = selected.map(nearest);
        if (nodes.some(n => !n)) throw new Error('没有可吸附的路网节点');
        selected.forEach((p,i)=>{const q=nodes[i].xy,rad=Math.PI/180,h=Math.sin((q[1]-p[1])*rad/2)**2+Math.cos(p[1]*rad)*Math.cos(q[1]*rad)*Math.sin((q[0]-p[0])*rad/2)**2;if(12742000*Math.asin(Math.min(1,Math.sqrt(h)))>1500)throw new Error('地图选点超出当前路网1500米匹配范围，请导入对应地区的道路图');});
        invalidate(); $('start').value = String(nodes[0].id); $('goal').value = String(nodes[1].id);
        $('point-source').textContent = '已显式读取地图选点，并吸附校园路网最近节点：' + nodes.map(n => n.label).join(' → ') + '。';
        syncPoints(); draw(); say('地图选点已吸附到当前路网，请求解。');
      } catch (error) { say('读取选点失败：' + error.message, true); }
    };
    window.addEventListener('micromouse:map-ready', () => {
      availability(); syncPoints();
      if (state.result?.found) { try { window.micromouseMap?.showPythonRoute?.(state.result); } catch { /* Keep canvas. */ } }
    });
    function renderResults(results) {
      $('table').replaceChildren();
      results.forEach((result, index) => {
        const tr = document.createElement('tr');
        [result.algorithm ?? (results.length === 1 ? $('algorithm').value : ['astar', 'dijkstra', 'bfs', 'dfs'][index]), result.found ? format(result.distance) : '不可达', format(result.seconds), format(result.expanded), format(result.ms), format(result.kb)].forEach(value => {
          const td = document.createElement('td'); td.textContent = String(value); tr.append(td);
        });
        if (result.found) {
          tr.tabIndex = 0; tr.title = '选择此算法路线'; tr.setAttribute('aria-label', String(result.algorithm ?? '算法') + '，选择路线');
          const choose = () => { showResult(result); say('已显示 ' + (result.algorithm ?? 'Python') + ' 路线。'); };
          tr.onclick = choose; tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } };
        }
        $('table').append(tr);
      });
      $('results').hidden = false;
    }
    function showResult(result) {
      pause(); state.result = result; state.position = 0; $('progress').value = 0;
      $('summary').textContent = result.found ? format(result.distance) + ' m · ' + format(result.seconds) + ' s' : '当前路网无可达路线';
      $('details').textContent = '成本 ' + format(result.cost) + ' · 展开 ' + format(result.expanded) + ' · ' + format(result.ms) + ' ms · ' + format(result.kb) + ' KB · 来源 ' + String(result.source ?? '未提供');
      if (result.snap) $('details').textContent += ' · 已返回节点吸附信息（导出可查看）';
      try { if (result.found) window.micromouseMap?.showPythonRoute?.(result); else window.micromouseMap?.clearPythonRoute?.(); } catch { /* Python result still visible locally. */ }
      availability(); draw();
    }
    function haversine(a, b) {
      const rad = Math.PI / 180;
      const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
      return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
    }
    function currentPoint() {
      const pts = coords(state.result?.coordinates);
      if (pts.length < 2) return null;
      const cumulative = [0];
      for (let i = 1; i < pts.length; i++) cumulative.push(cumulative.at(-1) + haversine(pts[i - 1], pts[i]));
      const target = Math.max(0, Math.min(1, state.position)) * cumulative.at(-1);
      let i = 1;
      while (i < cumulative.length - 1 && cumulative[i] < target) i++;
      const span = cumulative[i] - cumulative[i - 1];
      const t = span > 0 ? (target - cumulative[i - 1]) / span : 0;
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    }
    async function solve(compare = false, startOverride = null) {
      if (!state.graph || !state.nodes.length) return;
      const [start, goal] = endpoints();
      if (!start || !goal) return say('请选择有效起终点。', true);
      invalidate(); const request = ++state.serial;
      const controller = new AbortController(); state.controller = controller; state.busy = true; availability();
      say(compare ? 'Python 正在实测四种算法…' : 'Python 正在求解道路图…');
      const timeout = setTimeout(() => controller.abort(), 30000);
      try {
        const response = await (window.MICROMOUSE_STATIC ? (await import('./road-static.js')).roadResponse : fetch)(window.MICROMOUSE_STATIC ? compare : (compare ? '/api/road/compare' : '/api/road/solve'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
          body: JSON.stringify({ graph: state.graph, start: startOverride || start.id, goal: goal.id, algorithm: $('algorithm').value, metric: $('metric').value, blocked: [...state.blocked] })
        });
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) throw new Error('API 未返回 JSON，请使用项目 Python 启动器启动服务');
        const data = await response.json();
        if (request !== state.serial) return;
        if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : data.error?.message ?? data.message ?? 'HTTP ' + response.status);
        const results = compare ? data.results : [data];
        if (!Array.isArray(results) || !results.length || results.some(r => typeof r?.found !== 'boolean')) throw new Error('Python 返回的数据结构无效');
        state.exported = { graph: state.graph, start: start.id, goal: goal.id, metric: $('metric').value, blocked: [...state.blocked], ...(compare ? { results } : { result: data }) };
        renderResults(results);
        showResult(results.find(r => r.algorithm === $('algorithm').value && r.found) ?? results.find(r => r.found) ?? results[0]);
        say((compare ? '四算法对比完成。点击表格行切换路线。' : startOverride ? '已从当前位置重新求解。' : state.result.found ? 'Python 求解完成。' : 'Python 已确认当前起终点不可达。') + (state.blocked.length ? ' 当前封闭 ' + state.blocked.length + ' 条边。' : ''));
      } catch (error) {
        if (request === state.serial) say('Python 求解失败：' + (error.name === 'AbortError' ? '请求超时' : error.message) + '。请确认项目 Python 启动器已运行；本页不会使用伪造结果。', true);
      } finally {
        clearTimeout(timeout);
        if (request === state.serial) { state.busy = false; availability(); }
      }
    }
    $('solve').onclick = () => solve(); $('compare').onclick = () => solve(true);
    $('block').onclick = () => {
      const edges = state.result?.edge_ids?.filter(id => !state.blocked.includes(id));
      if (!edges?.length) return;
      state.blocked.push(edges[Math.floor(edges.length / 2)]); solve();
    };
    $('restore').onclick = () => { state.blocked = []; solve(); };
    $('replan').onclick = () => {
      const here = currentPoint();
      if (here) solve(false, here);
    };
    $('export').onclick = () => {
      if (!state.exported) return;
      const blob = new Blob([JSON.stringify(state.exported, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = 'python-road-result.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    function project(xy) {
      const p = state.projection;
      return [p.left + (xy[0] - p.minX) * p.scaleX, p.top + (p.maxY - xy[1]) * p.scaleY];
    }
    function draw() {
      if (!ctx || !state.local) return;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.strokeStyle = '#312e2a'; ctx.lineWidth = .6;
      for (let x = 0; x < width; x += 36) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
      for (let y = 0; y < height; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
      if (!state.nodes.length) { ctx.fillStyle = '#bab7b3'; ctx.textAlign = 'center'; ctx.fillText('载入教学路网后显示节点与道路', width / 2, height / 2); return; }
      const xs = state.nodes.map(n => n.xy[0]), ys = state.nodes.map(n => n.xy[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const latitude = (minY + maxY) / 2 * Math.PI / 180;
      const correction = Math.max(.1, Math.cos(latitude));
      const pad = Math.min(65, width * .13, height * .18);
      const scale = Math.min((width - 2 * pad) / (Math.max(maxX - minX, .00001) * correction), (height - 2 * pad) / Math.max(maxY - minY, .00001));
      state.projection = { minX, maxY, scaleX: scale * correction, scaleY: scale, left: (width - (maxX - minX) * scale * correction) / 2, top: (height - (maxY - minY) * scale) / 2 };
      function line(points, color, weight, dashed = false) {
        if (points.length < 2) return;
        ctx.beginPath(); points.forEach((p, i) => { const xy = project(p); if (i) ctx.lineTo(...xy); else ctx.moveTo(...xy); });
        ctx.strokeStyle = color; ctx.lineWidth = weight; ctx.setLineDash(dashed ? [4, 5] : []); ctx.stroke(); ctx.setLineDash([]);
      }
      state.edges.forEach(edge => {
        const a = nodeById(edge.from ?? edge.source ?? edge.u), b = nodeById(edge.to ?? edge.target ?? edge.v);
        const geometry = coords(edge.coordinates ?? edge.geometry?.coordinates);
        const points = geometry.length > 1 ? geometry : a && b ? [a.xy, b.xy] : [];
        const blocked = state.blocked.some(id => String(id) === String(edge.id));
        line(points, blocked ? '#ffa571' : '#63605c', blocked ? 3 : 2, blocked);
      });
      const visited = coords(state.result?.visited_coordinates);
      line(visited, '#c4c1bd66', 1, true);
      visited.forEach(point => { const [x, y] = project(point); ctx.fillStyle = '#c4c1bd77'; ctx.fillRect(x - 2, y - 2, 4, 4); });
      const path = coords(state.result?.coordinates);
      // Draw small junctions under the route, then label the terminals last.
      for (const n of state.nodes) {
        const [x,y] = project(n.xy);
        ctx.beginPath(); ctx.arc(x,y,state.nodes.length>100 ? 2.1 : 3.6,0,Math.PI*2);
        ctx.fillStyle='#b6aba0'; ctx.fill();
      }
      line(path,'#171513',7);
      line(path,'#ff7838',4);
      state.nodes.forEach(n => {
        const [x, y] = project(n.xy), start = String(n.id) === $('start').value, goal = String(n.id) === $('goal').value;
        if (start || goal) {
          ctx.beginPath();ctx.arc(x,y,10,0,Math.PI*2);
          ctx.fillStyle = goal ? '#ff8648' : '#f6f3ee';ctx.fill();
          ctx.strokeStyle='#171513';ctx.lineWidth=2;ctx.stroke();
          ctx.fillStyle='#171513';ctx.textAlign='center';ctx.font='bold 13px monospace';
          ctx.fillText(start && goal ? 'SG' : start ? 'S' : 'G',x,y+4);
        }
        if (state.nodes.length <= 100 || start || goal) {
          ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
          ctx.lineWidth = 4; ctx.strokeStyle = '#171410'; ctx.strokeText(n.label.slice(0, 24), x, y - 16); ctx.fillStyle = '#ebe8e4'; ctx.fillText(n.label.slice(0, 24), x, y - 16);
        }
      });
      if (path.length) {
        const progress = Number.isFinite(state.position) ? Math.max(0, Math.min(1, state.position)) : 0;
        const step = progress * (path.length - 1), a = path[Math.floor(step)], b = path[Math.min(Math.floor(step) + 1, path.length - 1)] || a, t = step % 1;
        if (a && b && progress > 0 && progress < 1) {
          const [x, y] = project(a.map((v, i) => v + (b[i] - v) * t));
          ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#bb410f'; ctx.lineWidth = 3; ctx.stroke();
        }
      }
    }
    canvas.addEventListener('click', event => {
      if (!state.projection || !state.nodes.length) return;
      const rect = canvas.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top;
      let best = null, distance = Infinity;
      state.nodes.forEach(n => { const p = project(n.xy), d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < distance) { best = n; distance = d; } });
      $(state.next ? 'goal' : 'start').value = String(best.id); state.next = 1 - state.next; changed();
      say('已设置' + (state.next ? '起点：' : '终点：') + best.label + '。下次点击设置' + (state.next ? '终点。' : '起点。'));
    });
    $('progress').oninput = () => { pause(); state.position = Number($('progress').value) / 1000; draw(); };
    $('reset').onclick = () => { pause(); state.position = 0; $('progress').value = 0; draw(); };
    $('play').onclick = () => {
      if (state.playing) return pause();
      if (state.position >= 1) state.position = 0;
      state.playing = true; $('play').textContent = '暂停'; let last = performance.now();
      const tick = now => {
        if (!state.playing) return;
        state.position = Math.min(1, state.position + (now - last) / 15000); last = now;
        $('progress').value = Math.round(state.position * 1000); draw();
        if (state.position === 1) pause(); else state.frame = requestAnimationFrame(tick);
      };
      state.frame = requestAnimationFrame(tick);
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
    new ResizeObserver(draw).observe(preview);
    localView(true); availability(); builtin();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();
