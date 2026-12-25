const paths={
  select:'M4 3l5 18 3-8 8-3z',
  build:'M3 21h18M5 21V5l9-3v19M14 9h5v12M9 7v1m0 3v1m0 3v1',
  erase:'M3 12 13 2l8 8-10 11H7l-5-5zM7 9l9 8M10 21h11',
  start:'M5 21V4m0 0h13l-3 5 3 5H5',
  stop:'M12 7v10M7 12h10M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z',
  end:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  undo:'m8 5-5 5 5 5M4 10h10a6 6 0 0 1 0 12',
  cube:'m12 2 10 5.5V17l-10 5-10-5V7.5zM2 7.5l10 5 10-5M12 12.5V22',
  top:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M9 9h6v6H9z',
  follow:'M2 6h14v12H2zM16 10l6-3v10l-6-3',
  plane:'m3 11 18-8-8 18-2-8zM11 13 21 3',
  export:'M12 3v12m-5-5 5 5 5-5M3 15v6h18v-6',
  import:'M12 15V3M7 8l5-5 5 5M3 15v6h18v-6',
  reset:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  next:'M3 12h17M14 6l6 6-6 6',
  pause:'M8 5v14M16 5v14',
  play:'M6 3v18l14-9z',
  map:'m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17M15 5v17',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  swap:'M2 8h19l-5-5M22 16H3l5 5'
};
export const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>';
const tools={select:'选择',build:'绘制楼体',erase:'移除',start:'起点',stop:'途经点',end:'终点'};
const triplet=arr=>arr.map(([key,label,lo,hi])=>'<label>'+label+'<input id="m-'+key+'" type="number" step="any" min="'+lo+'" max="'+hi+'"></label>').join('');
export const layout=`
<div class="s-pane">
  <div class="s-scroll">
    <div class="s-head">
      <div class="s-between"><small id="s-caption">SCENE / 01</small><span id="s-kind"></span></div>
      <div class="s-source"><select id="s-source" aria-label="切换建模场景">
        <option value="current"></option><option value="city">滨海街区 · 示例</option><option value="grid">从当前二维网格建模</option>
        <option value="amap">从高德地图选点建模</option><option value="blank">新建空白场地</option>
        <option value="load">导入场景 JSON…</option></select></div>
      <div class="s-between"><span id="s-summary"></span><button id="s-size" title="设置场景名称与尺寸">${icon('full')}范围</button><button id="s-download">${icon('export')}导出</button></div>
      <input type="file" accept=".json" hidden id="s-file">
      <div id="s-geo-note" hidden></div>
      <div class="s-between" id="s-geo-actions" hidden>
        <button id="s-footprints">${icon('import')}导入楼体</button>
        <button id="s-to-road">${icon('map')}航点转地图</button>
      </div>
    </div>
    <div id="s-design">
      <section>
        <div class="s-between"><h3>建模工具</h3><button id="s-undo">${icon('undo')}撤销</button></div>
        <div class="s-brush">${Object.entries(tools).map(([k,v])=>'<button data-brush="'+k+'">'+icon(k)+v+'</button>').join('')}</div>
        <p class="s-hint" id="s-help"></p>
        <div id="s-properties">
          <div class="s-between"><b id="s-object">新楼体</b><button id="s-delete" hidden>移除所选</button></div>
          <div class="s-triple">${triplet([['w','宽度 m',.1,20000],['d','纵深 m',.1,20000],['h','楼高 m',1,120]])}</div>
          <input type="range" id="s-floor" min="1" max="120" step="1" aria-label="楼体高度">
        </div>
      </section>
      <section>
        <div class="s-between"><h3 id="s-count">巡航点位</h3><button id="s-swap">${icon('swap')}交换起终点</button></div>
        <div id="s-points"></div>
        <div id="s-coordinates" hidden>
          <div class="s-triple">${triplet([['x','东向 X',-10000,10000],['z','南向 Z',-10000,10000],['y','航高 m',2,120]])}</div>
          <div class="s-between"><button id="s-remove">移除途经点</button><button id="s-update">应用坐标</button></div>
        </div>
      </section>
    </div>
    <div id="s-flight" hidden>
      <section>
        <div class="s-between"><h3>三维航线</h3><button id="s-compare">九算法对比 ↗</button></div>
        <select id="s-algorithm" aria-label="巡航算法"></select>
        <div class="s-settings">
          <label>巡航高度 m<input type="number" min="10" max="120" step="1" id="s-height"></label>
          <label>障碍净空<select id="s-clearance"><option value="2">2 m</option><option value="4">4 m</option><option value="6">6 m</option></select></label>
        </div>
        <input id="s-slider" aria-label="调整巡航高度" type="range" min="10" max="120">
        <p class="s-hint" id="s-strategy"></p>
      </section>
      <section id="s-chart-section">
        <div class="s-between"><h3>航高剖面</h3><span id="s-gap"></span></div>
        <div id="s-profile"><canvas id="s-chart" aria-label="巡航高度、障碍与当前位置"></canvas></div>
        <div class="s-legend"><span>飞行航线</span><span>沿线障碍</span></div>
      </section>
      <section class="s-between"><button id="s-back">${icon('cube')}编辑模型</button>
        <label>仿真倍速 <select id="s-speed">${[1,2,4,8,16,32].map(s=>'<option value="'+s+'" '+(s===4?'selected':'')+'>'+s+'×</option>').join('')}</select></label>
      </section>
    </div>
  </div>
  <div class="s-dock">
    <div id="s-status" role="status"></div>
    <div class="s-actions"><button id="s-next" class="s-primary">${icon('plane')}进入 3D 巡航 ${icon('next')}</button>
      <button id="s-play" class="s-primary" hidden>开始巡航</button>
      <button id="s-reset" aria-label="重置巡航" title="重置巡航" hidden>${icon('reset')}</button>
    </div>
  </div>
</div>
<div id="s-stage">
  <canvas id="s-view" aria-label="三维建模沙盘，拖动旋转，滚轮缩放"></canvas>
  <div id="s-map" hidden></div>
  <div class="s-toolbar">
    <div class="s-glass" id="s-basemap" hidden><button id="s-local">沙盘</button><button id="s-real">高德</button><button id="s-aerial">卫星</button></div>
    <div class="s-glass s-views">
      <button data-camera="overview" title="重置全景">${icon('cube')}全景</button>
      <button data-camera="top">${icon('top')}俯视</button>
      <button data-camera="follow">${icon('follow')}跟随</button>
      <button id="s-full" aria-label="全屏工作区" title="全屏工作区">${icon('full')}</button>
    </div>
  </div>
  <div id="s-facts" class="s-glass">
    <div><span id="s-label-one">航程</span><b id="s-length">—</b> m</div>
    <div><span id="s-label-two">最高航高</span><b id="s-peak">—</b> m</div>
    <div><span id="s-label-three">预计用时</span><b id="s-time">—</b></div>
    <div class="s-phase"><span id="s-method">自动避障</span><b id="s-phase">三维搜索中</b></div>
    <progress id="s-progress" value="0" max="100" hidden></progress>
  </div>
  <div id="s-readout"></div>
  <div id="s-tip" role="status" hidden></div>
</div>
<dialog id="s-bounds" aria-labelledby="s-bounds-title">
  <form id="s-bounds-form">
    <div class="s-between"><h2 id="s-bounds-title">场景范围</h2><button type="button" id="s-bounds-close" aria-label="关闭场景范围">×</button></div>
    <label>场景名称<input id="s-name" required maxlength="120"></label>
    <div class="s-settings"><label>东西宽度 m<input id="s-width" type="number" required min="120" max="20000" step="any"></label>
      <label>南北纵深 m<input id="s-depth" type="number" required min="120" max="20000" step="any"></label></div>
    <div class="s-between" id="s-extents"><button type="button" data-extent="600,400">街区 600 × 400</button><button type="button" data-extent="2000,1500">校区 2,000 × 1,500</button></div>
    <p>沿场景中心扩展或收缩，每边 120 米至 20 公里。航点、楼体及地面参考线的位置保持不变。</p>
    <p id="s-bounds-error" role="alert"></p>
    <button class="s-primary" type="submit">应用范围并重新规划</button>
  </form>
</dialog>
<dialog id="s-upload">
  <form id="s-geo-form">
    <div class="s-between"><h2>导入建筑轮廓</h2><button type="button" id="s-cancel" aria-label="关闭导入">×</button></div>
    <p>请使用高德 GCJ-02 经纬度的 GeoJSON 文件。每个多边形的 <code>properties.height</code> 需填写 1–120 米的楼高。</p>
    <p>楼体按外轮廓的外接矩形建模，内院也视为障碍。只添加选区内的部分，原有楼体会保留。</p>
    <input type="file" id="s-geo-file" required accept=".geojson,.json">
    <label><input type="checkbox" id="s-geo-confirm"> 我已确认无坐标标注的文件采用 GCJ-02</label>
    <button id="s-sample" type="button" hidden>在当前选区载入大连模拟楼体</button>
    <p id="s-import-error" role="alert"></p>
    <div class="s-between"><a href="../examples/campus-footprints.geojson" download>大连预设模拟楼体 ↓</a><button type="submit" class="s-primary">导入场景</button></div>
  </form>
</dialog>
<dialog id="s-results">
  <div class="s-between"><h2>九算法对比</h2><button id="s-close" aria-label="关闭对比">×</button></div>
  <p>基于当前模型和完整航线计算，选择算法将从起点重新开始。</p>
  <div id="s-rank"></div>
</dialog>`;
