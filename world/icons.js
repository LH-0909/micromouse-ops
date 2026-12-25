const paths = {
 route:'M8 6h9a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h9M8 6a3 3 0 1 0-6 0 3 3 0 1 0 6 0M22 18a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
 car:'M3 11l2.3-6h13.4l2.3 6v7H3zM3 11h18M6 14h2m8 0h2M5 18v2m14-2v2M2 9h2m16 0h2',
 drone:'M3 9a4 4 0 1 1 6-6M15 3a4 4 0 1 1 6 6M3 15a4 4 0 1 0 6 6m6 0a4 4 0 1 0 6-6M6 6l12 12m0-12L6 18M9 9h6v6H9z',
 port:'M2 20q2 2 5 0t5 0 5 0 5 0M6 17l-3-6 9-3 9 3-3 6M12 8v9M6 10V5h12v5M10 5V2h4v3',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3h.01',
 swap:'M7 20V4L3 8m4-4 4 4m6-4v16l4-4m-4 4-4-4',
 slow:'M3 6h14l-3-3m3 3-3 3M6 12h15M3 18h14l-3-3m3 3-3 3',
 stop:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M5 5l14 14',
 download:'M12 2v13m-5-5 5 5 5-5M4 15v5h16v-5',
 out:'M6 18 18 6M7 6h11v11',
 box:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10',
 map:'M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15',
 aim:'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v5m0 10v5M2 12h5m10 0h5',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',
 fit:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 layers:'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
 full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
 play:'M6 3v18l14-9z',pause:'M6 4h4v16H6zm8 0h4v16h-4z',
 reset:'M4 5v6h6m-6 0a8 8 0 1 1 2 7'
};
export const icon = name=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
document.querySelectorAll('i[data-i]').forEach(el=>el.innerHTML=icon(el.dataset.i));
