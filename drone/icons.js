const icons={
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  drone:'M3 9a4 4 0 1 1 6-6M15 3a4 4 0 1 1 6 6M3 15a4 4 0 1 0 6 6M15 21a4 4 0 1 0 6-6M6 6l12 12m0-12L6 18M9 9h6v6H9z',
  box:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
  map:'M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15',
  route:'M8 6h9a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h9M8 6a3 3 0 1 0-6 0 3 3 0 1 0 6 0M22 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  log:'M5 3h14v18H5zM9 7h6M9 11h6M9 15h4',
  configure:'M3 6h5m4 0h9M3 12h10m4 0h4M3 18h4m4 0h10M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  down:'m6 9 6 6 6-6',close:'m5 5 14 14M5 19 19 5',pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  expand:'M8 4H4v4m12 12h4v-4M4 16v4h4m8-16h4v4',
  aim:'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v5m0 10v5M2 12h5m10 0h5',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',layers:'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
  sun:'M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon:'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10z',
  camera:'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  play:'M6 4v16l14-8z',pause:'M6 4h4v16H6zm8 0h4v16h-4z',reset:'M4 5v6h6m-6 0a8 8 0 1 1 2 7',
  alt:'M3 19h18M7 5h10M12 16V8m-4 4 4-4 4 4',
  speed:'M4 18a10 10 0 1 1 16 0M12 14l5-6M6 12H4m8-8v2m7 6h1',
  heading:'M3 11 21 3 13 21 11 13Z',
  time:'M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8v5l3 2M9 1h6',
  vertical:'M7 20V4L3 8m4-4 4 4m6-4v16l-4-4m4 4 4-4',
  download:'M12 2v13m-5-5 5 5 5-5M4 15v5h16v-5',
  mouse:'M5 9a7 7 0 1 1 14 0v6a7 7 0 1 1-14 0zM12 6v4',
  block:'M12 3 2 20h20ZM12 9v4m0 3v.1',
  check:'m5 12 5 5L20 6'
};
export const svg=name=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
export function install(){document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=svg(el.dataset.icon));}
