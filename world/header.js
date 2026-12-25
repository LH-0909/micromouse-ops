const mast=document.querySelector('.masthead');
if(window.parent!==window){
  mast.remove();
  document.documentElement.classList.add('in-workbench');
}else{
  mast.innerHTML=`
    <a class="mm-brand" href="../index.html" aria-label="迷宫鼠实验平台首页">
      <svg width="38" height="32" viewBox="0 0 50 40" fill="currentColor"><path d="M1 35 19 4h10L11 35zm16 0L35 4h10L27 35zm16 0 8-14 8 14z"/></svg>
      <b>MICROMOUSE</b><span>自主导航实验平台</span>
    </a>
    <nav aria-label="当前模块"><a href="../index.html#world" aria-current="page">地图与三维实验</a></nav>
    <a class="mm-back" href="../index.html" aria-label="返回实验平台"><span>返回实验平台</span> ↗</a>`;
}
