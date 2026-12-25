'use strict';
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d'),cache=document.createElement('canvas');
let c=ctx,W,H,S,cos,sin,tilt,ox,oy,angle,el,zoom,panX,panY,following,dirty=true,drag,ratio;
const P=(x,y,z=0)=>[ox+S*(x*cos-y*sin),oy+S*((x*sin+y*cos)*tilt-z*Math.cos(el))];
const pos=n=>[n.x,n.y,n.z/100];
function poly(pts,col,stroke,w=1){
 c.beginPath();pts.forEach((p,i)=>i?c.lineTo(...P(...p)):c.moveTo(...P(...p)));c.closePath();c.fillStyle=col;c.fill();
 if(stroke){c.strokeStyle=stroke;c.lineWidth=w;c.stroke()}
}
function line(a,b,col,w,dash=[]){
 c.beginPath();c.moveTo(...P(...a));c.lineTo(...P(...b));c.strokeStyle=col;c.lineWidth=w;c.setLineDash(dash);c.stroke();c.setLineDash([])
}
function dot(p,r,col){c.beginPath();c.arc(...P(...p),r,0,7);c.fillStyle=col;c.fill()}
function tile(x,y,z,w,d,col){poly([[x-w/2,y-d/2,z],[x+w/2,y-d/2,z],[x+w/2,y+d/2,z],[x-w/2,y+d/2,z]],col)}
function box(x,y,z,w,d,h,p,windows=false){
 const a=x-w/2,b=x+w/2,f=y-d/2,g=y+d/2,t=z+h,X=sin>=0?b:a,Y=cos>=0?g:f;
 poly([[a,Y,z],[b,Y,z],[b,Y,t],[a,Y,t]],p[1]);
 poly([[X,f,z],[X,g,z],[X,g,t],[X,f,t]],p[2]);
 if(windows&&S>24)for(let l=z+.09;l<t-.04;l+=.105){
  line([a+.025,Y,l],[b-.025,Y,l],'#5f809959',S*.032);
  line([X,f+.025,l],[X,g-.025,l],'#33587460',S*.032)
 }
 tile(x,y,t,w,d,p[0])
}
const white=['#fbfdff','#d5e1ed','#a2b8cc'],glass=['#c4e5f6','#81b1d1','#538caf'],pine=['#91cd9b','#6ab594','#41937f'],blue=['#4982ff','#2355da','#1b3f9a'],orange=['#ffbc66','#ed8a42','#cf5a31'];
function tree(x,y,z=0){line([x,y,z],[x,y,z+.15],'#60786a',S*.025);box(x,y,z+.075,.115,.115,.14,pine)}
function ground(){
 if(mode===3)return drawMaze();
 c.fillStyle='#eaf0f5';c.fillRect(0,0,W,H);
 for(let i=-15;i<26;i++){line([i,-15],[i,25],'#dfe8ef',.8);line([-15,i],[25,i],'#dfe8ef',.8)}
 box(5,4,-.27,11.3,9.3,.25,['#d5e4e5','#bacdd5','#9eb6c6']);
 const items=[],put=(x,y,fn)=>items.push([x*sin+y*cos,fn]);
 if(!air){
  tile(5,4,-.015,1.56,9.3,'#73c4e5');
  for(let k=0;k<44;k++){let x=4.38+(k*47%121)/100,y=-.5+(k*17%90)/10;line([x,y],[x,y+.12],'#bceafa',1.2)}
  for(const e of roads){
   let a=nodes.get(e.a),b=nodes.get(e.b);
   if(a.z||b.z)line(pos(a),pos(b),'#b2bbc3',S*.28);
   line(pos(a),pos(b),'#fbfcfa',S*.246);line(pos(a),pos(b),'#899cae',S*.198);
   line(pos(a),pos(b),'#f8f9ef',1,[S*.08,S*.072]);
  }
  for(let x=0;x<10;x++)for(let y=0;y<8;y++){
   if(x===4||x===5)continue;
   let X=x+.5,Y=y+.5,r=(x*31+y*17+x*y*13)%23;
   tile(X,Y,0,.744,.744,r%5===0?'#aed8b7':'#e9eff0');
   if(r%5===0){for(let j of [-.18,.18])for(let k of [-.18,.18])put(X+j,Y+k,()=>tree(X+j,Y+k));continue}
   if(mode===1){
    if(r%3===1)put(X,Y,()=>{box(X,Y,0,.65,.52,.22,white);for(let a=-2;a<=2;a++)tile(X+a*.12,Y,.225,.04,.47,'#bed3de')});
    else for(let j=0;j<3;j++)put(X,Y-.23+j*.23,()=>box(X,Y-.23+j*.23,0,.59,.18,.11*(1+(r+j)%3),[orange,glass,blue,white][(r+j)%4]));
    if(x===6&&y%3===0)put(X,Y,()=>{box(X-.21,Y,0,.07,.07,.78,orange);box(X-.31,Y,.78,1,.07,.06,orange);line([X-.77,Y,.78],[X-.77,Y,.27],'#46596b',1.4)});
   }else{
    const h=.16+((r*7)%13)*.055+(x>=6&&x<=8&&y<4?.44:0);
    put(X,Y,()=>{box(X-.04,Y,0,.48,.53,h,r%4===0?glass:white,true);box(X-.085,Y+.035,h,.22,.2,.05,white);tree(X+.28,Y+.2);tree(X+.28,Y-.18)});
   }
  }
  for(let y of [1,4,7])for(let x of [4,5,6])put(x,y,()=>{let p=nodes.get(key(x,y));box(x,y,0,.085,.2,p.z/100,['#e3eff6','#c3d5da','#8ca8b6'])});
 }else{
  for(let y=0;y<=8;y++)for(let x=0;x<=10;x++){
   let id=key(x,y),known=seen.has(id),z=terrain[id]*.30;
   put(x,y,()=>{
    box(x,y,-.02,.997,.997,z+.02,known?(z>.8?white:z>.3?['#9abaaa','#749d91','#648580']:['#b9dbbd','#a6cbad','#71978e']):['#c9d6e1','#afbfcf','#8c9fb3']);
    tile(x,y,z+.001,.974,.974,known?(z>.8?'#e4eee9':'#acd2ae'):'#c0cfdd');
    if((x*23+y*17)%4===0)tree(x+.23,y-.22,z);
    dot([x,y,z+.02],1.5,known?'#4a9674':'#ecf6ff')
   })
  }
 }
 items.sort((a,b)=>a[0]-b[0]).forEach(i=>i[1]());
 if(!air)for(let e of roads)if(events.has(e.id))line(pos(nodes.get(e.a)),pos(nodes.get(e.b)),events.get(e.id)==='block'?'#ed4641':'#f6990a',S*.12);
}
function camera(){
 cos=Math.cos(angle);sin=Math.sin(angle);tilt=Math.sin(el);
 if(mode===3)return mazeCamera();
 S=zoom*Math.min(Math.max(100,W-35)/(11.4*Math.abs(cos)+9.4*Math.abs(sin)),Math.max(120,H-183)/((11.4*Math.abs(sin)+9.4*Math.abs(cos))*tilt+1.35*Math.cos(el)));
 let [x,y,z]=following?pos(vehicle):[5,4,.35];
 ox=W/2-S*(x*cos-y*sin)+panX;oy=H*.49-S*((x*sin+y*cos)*tilt-z*Math.cos(el))+panY
}
function tag(n,label,col){
 let [x,y]=P(...pos(n));c.font='bold 12px Microsoft YaHei';let w=c.measureText(label).width+20;
 x=Math.max(w/2+4,Math.min(W-w/2-4,x));const top=Math.max(6,y-42);
 c.fillStyle=col;c.beginPath();c.roundRect(x-w/2,top,w,25,6);c.fill();c.fillStyle='white';c.textAlign='center';c.fillText(label,x,top+17);dot(pos(n),6,'white');dot(pos(n),4,col)
}
function draw(t){
 if(!W||!H)return;
 if(dirty||following){
  camera();c=cache.getContext('2d');c.setTransform(ratio,0,0,ratio,0,0);c.lineJoin=c.lineCap='round';ground();dirty=false
 }
 c=ctx;c.setTransform(1,0,0,1,0,0);c.drawImage(cache,0,0);c.setTransform(ratio,0,0,ratio,0,0);c.lineJoin=c.lineCap='round';
 if(!air&&mode!==3)for(let j=0;j<33;j++){
  let e=roads[j*37%roads.length];if(events.has(e.id))continue;
  let a=nodes.get(e.a),b=nodes.get(e.b),u=(t*.00009*(1+j%3)+j*.371)%1;
  box(a.x+(b.x-a.x)*u,a.y+(b.y-a.y)*u,(a.z+(b.z-a.z)*u)/100,.065+.066*(a.x!==b.x),.065+.066*(a.y!==b.y),.055,[white,blue,orange][j%3])
 }
 function trace(a,b,color){const w=mode===3?Math.max(1,Math.min(5,S*.31)):4.6;line(pos(a),pos(b),'#ffffffdf',w*1.62);line(pos(a),pos(b),color,w)}
 for(let e of trail)trace(nodes.get(e.from),nodes.get(e.to),'#009485');
 if(active)trace(nodes.get(active.from),vehicle,'#009485');
 for(let st of route||[])trace(nodes.get(st.from),nodes.get(st.to),events.has(st.e.id)?'#f6990a':'#1755ff');
 if(active)trace(vehicle,nodes.get(active.to),'#1755ff');
 for(let e of roads)if(events.has(e.id)){
  let a=nodes.get(e.a),b=nodes.get(e.b),p=[(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/200],blocked=events.get(e.id)==='block';
  dot(p,9,blocked?'#ed4641':'#f6990a');c.fillStyle='white';c.textAlign='center';c.font='bold 14px Arial';c.fillText(blocked?'−':'!',P(...p)[0],P(...p)[1]+5)
 }
 let [x,y,z]=pos(vehicle);if(air){line([x,y,0],[x,y,z],'#2c4d79',1.4,[3,3]);for(let a of [-1,1])for(let b of [-1,1]){let p=[x+.14*a,y+.14*b,z];line([x,y,z],p,'#0e2947',3);dot(p,Math.max(4,S*.069),'#172b40')}}
 let r=mode===3?Math.max(1.6,27/S):Math.max(1,56/S),vertical=active&&nodes.get(active.to).y!==nodes.get(active.from).y;
 dot([x,y,z],13+2*Math.sin(t/240),'#1755ff44');box(x,y,z+.02,(vertical?.14:.25)*r,(vertical?.25:.14)*r,.105*r,blue);box(x,y,z+.125*r,.105*r,.095*r,.044*r,white);
 if(!following)tag(nodes.get(sourceNode),$('start').selectedOptions[0].text,'#087f77');
 if(!following||Math.hypot(vehicle.x-nodes.get(dest).x,vehicle.y-nodes.get(dest).y)<4)tag(nodes.get(dest),$('end').selectedOptions[0].text,'#163354')
}
function resetView(){angle=.57;el=.82;zoom=1;panX=panY=0;following=false;dirty=true;$('follow').classList.remove('active')}
function resize(){W=canvas.clientWidth;H=canvas.clientHeight;ratio=Math.min(devicePixelRatio,1.75);for(let a of [canvas,cache]){a.width=W*ratio;a.height=H*ratio}dirty=true}
function scale(k){zoom=Math.max(.55,Math.min(4.5,zoom*k));dirty=true}
canvas.onwheel=e=>{e.preventDefault();scale(e.deltaY<0?1.12:.89)};
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,e.shiftKey||e.button===2]};
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointermove=e=>{if(!drag)return;let dx=e.clientX-drag[0],dy=e.clientY-drag[1];if(drag[2]){panX+=dx;panY+=dy}else{angle+=dx*.008;el=Math.max(.3,Math.min(Math.PI/2,el+dy*.006))}drag=[e.clientX,e.clientY,drag[2]];dirty=true};
canvas.onlostpointercapture=()=>drag=null;window.addEventListener('resize',resize);