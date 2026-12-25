(() => {
  'use strict';

  const doc = document.documentElement;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* global nav */
  const nav = $('#global-nav');
  const onScroll = () => nav?.classList.toggle('is-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* announcement */
  const promo = $('#promo');
  try {
    if (localStorage.getItem('micromouse-promo-dismissed') === '1') promo?.classList.add('is-hidden');
  } catch { /* storage can be unavailable in private mode */ }
  $('#promo-close')?.addEventListener('click', () => {
    promo?.classList.add('is-hidden');
    try { localStorage.setItem('micromouse-promo-dismissed', '1'); } catch { /* ignore */ }
  });

  /* scroll reveal */
  if (!reduceMotion.matches && 'IntersectionObserver' in window) {
    doc.classList.add('motion-ready');
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    $$('.reveal').forEach(element => observer.observe(element));
  } else {
    $$('.reveal').forEach(element => element.classList.add('is-visible'));
  }

  /* product colour variants */
  $$('.colors').forEach(group => {
    const card = group.closest('.model-card');
    const label = $('.color-name', group);
    $$('.color-dot', group).forEach(button => {
      button.addEventListener('click', () => {
        const { c1, c2, c3, name } = button.dataset;
        if (c1) card.style.setProperty('--c1', c1);
        if (c2) card.style.setProperty('--c2', c2);
        if (c3) card.style.setProperty('--c3', c3);
        $$('.color-dot', group).forEach(item => {
          const active = item === button;
          item.classList.toggle('active', active);
          item.setAttribute('aria-pressed', String(active));
        });
        if (label && name) label.textContent = name;
      });
    });
  });

  /* restrained device tilt, pointer devices only */
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches && !reduceMotion.matches) {
    $$('.model-card').forEach(card => {
      const watch = $('.watch', card);
      if (!watch) return;
      card.addEventListener('pointermove', event => {
        const rect = card.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;
        watch.style.setProperty('--ry', `${(x * 7).toFixed(2)}deg`);
        watch.style.setProperty('--rx', `${(-y * 5).toFixed(2)}deg`);
      });
      card.addEventListener('pointerleave', () => {
        watch.style.removeProperty('--ry');
        watch.style.removeProperty('--rx');
      });
    });
  }

  /* benefits carousel */
  const track = $('#benefit-track');
  const benefitPrev = $('#benefit-prev');
  const benefitNext = $('#benefit-next');
  const benefitProgress = $('#benefit-progress');

  function updateCarousel() {
    if (!track || !benefitProgress) return;
    const max = Math.max(0, track.scrollWidth - track.clientWidth);
    const ratio = max > 0 ? track.scrollLeft / max : 1;
    benefitProgress.style.width = `${Math.max(12, ratio * 100)}%`;
    if (benefitPrev) benefitPrev.disabled = track.scrollLeft <= 2;
    if (benefitNext) benefitNext.disabled = max <= 2 || track.scrollLeft >= max - 2;
  }
  benefitPrev?.addEventListener('click', () => track?.scrollBy({ left: -Math.round(track.clientWidth * 0.78), behavior: 'smooth' }));
  benefitNext?.addEventListener('click', () => track?.scrollBy({ left: Math.round(track.clientWidth * 0.78), behavior: 'smooth' }));
  track?.addEventListener('scroll', updateCarousel, { passive: true });
  window.addEventListener('resize', updateCarousel);
  requestAnimationFrame(updateCarousel);
  window.addEventListener('load', updateCarousel);

  /* workbench sheet */
  const workbench = $('#workbench-dialog');
  const workbenchFrame = $('#workbench-frame');
  const workbenchLoading = $('#workbench-loading');
  const workbenchTitle = $('#workbench-title');
  const workbenchStandalone = $('#workbench-standalone');
  const workInfo = {
    home: '系统概览', editor: '环境建模', planner: '路径规划', race: '实时竞速',
    world: '高德地图', dynamic: '动态导航', objective: '多目标规划', smooth: '轨迹优化',
    agents: '多车协同', bench: '实验分析', lab: '算法实验室', history: '历史回放', settings: '系统设置'
  };

  function closeSearch() {
    const overlay = $('#search-overlay');
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    if (!workbench?.open && !$('#compare-dialog')?.open) document.body.classList.remove('modal-open');
  }

  function closeMobileMenu() {
    const menu = $('#mobile-menu');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    $('#menu-open')?.setAttribute('aria-expanded', 'false');
  }

  function closeOtherPanels() {
    const compare = $('#compare-dialog');
    if (compare?.open) compare.close();
    closeSearch();
    closeMobileMenu();
  }

  function openWork(key) {
    if (!workbench || !workbenchFrame) return;
    const page = Object.prototype.hasOwnProperty.call(workInfo, key) ? key : 'home';
    closeOtherPanels();
    if (workbenchTitle) workbenchTitle.textContent = workInfo[page];
    if (workbenchStandalone) {
      workbenchStandalone.href = page === 'world' ? 'world/amap.html' : `plus/arena-workbench.html#${page}`;
    }
    workbenchLoading?.classList.remove('is-hidden');
    workbenchFrame.src = `plus/arena-workbench.html?embed=1&t=${Date.now()}#${page}`;
    if (!workbench.open) workbench.showModal();
    document.body.classList.add('modal-open');
  }

  workbenchFrame?.addEventListener('load', () => {
    if (workbenchFrame.getAttribute('src') !== 'about:blank') workbenchLoading?.classList.add('is-hidden');
  });
  $('#workbench-close')?.addEventListener('click', () => workbench?.close());
  workbench?.addEventListener('click', event => { if (event.target === workbench) workbench.close(); });
  workbench?.addEventListener('close', () => {
    if (!workbenchFrame) return;
    workbenchFrame.src = 'about:blank';
    if (!workbench.open && !$('#compare-dialog')?.open) document.body.classList.remove('modal-open');
  });

  /* comparison sheet */
  const compareDialog = $('#compare-dialog');
  $$('[data-compare-open]').forEach(button => button.addEventListener('click', () => {
    closeOtherPanels();
    if (compareDialog && !compareDialog.open) compareDialog.showModal();
    document.body.classList.add('modal-open');
  }));
  $$('[data-close-dialog]').forEach(button => button.addEventListener('click', () => {
    const dialog = document.getElementById(button.dataset.closeDialog);
    if (dialog?.open) dialog.close();
  }));
  compareDialog?.addEventListener('click', event => { if (event.target === compareDialog) compareDialog.close(); });
  compareDialog?.addEventListener('close', () => {
    const searchOverlayNow = $('#search-overlay');
    if (!workbench?.open && (!searchOverlayNow || searchOverlayNow.hidden)) document.body.classList.remove('modal-open');
  });

  document.addEventListener('click', event => {
    const trigger = event.target.closest('[data-open-work]');
    if (!trigger) return;
    event.preventDefault();
    openWork(trigger.dataset.openWork);
  });

  /* search */
  const searchOverlay = $('#search-overlay');
  const searchInput = $('#search-input');
  const searchResults = $('#search-results');
  const searchItems = [
    { label: '系统概览', meta: 'HOME', work: 'home', keywords: '总览 首页 工作台 实验' },
    { label: '探索版 · 环境建模', meta: 'EXPLORE', work: 'editor', keywords: '探索 地图 网格 障碍 起点 终点 场景' },
    { label: '竞速版 · 实时竞速', meta: 'RACE', work: 'race', keywords: '竞速 对比 bfs a* dijkstra 赛道' },
    { label: '协同版 · 多车协同', meta: 'MULTI-AGENT', work: 'agents', keywords: '协同 多车 cbs 时空 冲突 调度' },
    { label: '路径规划', meta: 'PATH SEARCH', work: 'planner', keywords: '路径 规划 算法 搜索 三维' },
    { label: '动态导航', meta: 'LIVE REPLANNING', work: 'dynamic', keywords: '动态 重规划 插障 未知环境 d* lpa' },
    { label: '多目标规划', meta: 'MULTI-OBJECTIVE', work: 'objective', keywords: '多目标 风险 转向 长度 时间 pareto' },
    { label: '轨迹优化', meta: 'TRAJECTORY', work: 'smooth', keywords: '轨迹 优化 贝塞尔 平滑 曲率' },
    { label: '实验分析', meta: 'PERFORMANCE', work: 'bench', keywords: '分析 基准 csv 报告 对比 性能' },
    { label: '算法实验室', meta: 'TRACE INSPECTOR', work: 'lab', keywords: '算法 实验室 单步 open closed g h f' },
    { label: '历史回放', meta: 'ARCHIVE', work: 'history', keywords: '历史 档案 回放 保存 本地 恢复' },
    { label: '系统设置', meta: 'SETTINGS', work: 'settings', keywords: '设置 速度 算法 偏好 恢复默认' },
    { label: '高德地图', meta: 'AMAP', work: 'world', keywords: '高德 地图 路网 校园 驾车 骑行 步行' }
  ];

  function renderSearch(query) {
    if (!searchResults) return;
    const needle = query.trim().toLowerCase();
    const matches = searchItems.filter(item =>
      !needle || `${item.label} ${item.meta} ${item.keywords}`.toLowerCase().includes(needle)
    );
    if (!matches.length) {
      searchResults.innerHTML = '<p class="search-empty">没有找到相关结果，试试“路径规划”“竞速”或“高德地图”。</p>';
      return;
    }
    searchResults.innerHTML = matches.map(item =>
      `<button class="search-result" type="button" data-open-work="${item.work}"><span>${item.label}</span><small>${item.meta}</small></button>`
    ).join('');
  }

  function openSearch() {
    if (!searchOverlay) return;
    closeOtherPanels();
    searchOverlay.hidden = false;
    document.body.classList.add('modal-open');
    renderSearch('');
    if (searchInput) searchInput.value = '';
    requestAnimationFrame(() => searchInput?.focus());
  }
  $('#search-open')?.addEventListener('click', openSearch);
  $('#search-close')?.addEventListener('click', closeSearch);
  searchOverlay?.addEventListener('click', event => { if (event.target === searchOverlay) closeSearch(); });
  searchInput?.addEventListener('input', event => renderSearch(event.target.value));

  /* mobile menu */
  $('#menu-open')?.addEventListener('click', () => {
    const menu = $('#mobile-menu');
    if (!menu) return;
    closeSearch();
    const willOpen = menu.hidden;
    menu.hidden = !willOpen;
    $('#menu-open')?.setAttribute('aria-expanded', String(willOpen));
  });
  $('#mobile-menu')?.addEventListener('click', event => {
    if (event.target.closest('a')) closeMobileMenu();
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeSearch();
      closeMobileMenu();
    }
  });

  /* engine health */
  async function checkEngine() {
    const label = $('#engine-status');
    const dot = $('#engine-dot');
    try {
      if (window.MICROMOUSE_STATIC) return;
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (!response.ok) throw new Error('offline');
      const health = await response.json();
      if (health.engine !== 'python-live') throw new Error('static');
      if (label) label.textContent = 'Python live · 已连接';
      dot?.classList.remove('is-offline');
    } catch {
      if (label) label.textContent = '静态模式 · 浏览器本地计算';
      dot?.classList.add('is-offline');
    }
  }
  checkEngine();
})();
