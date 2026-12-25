import * as T from './vendor/three.module.min.js';
const mint='#49ffbf';
export function mirror(v){
  const {w,h,c,renderer:r,camera,el}=v;
  if(w<890||h<500||v.bare)return;
  const width=Math.min(214,w*.19),height=width*.26,x=w*.49-width/2,y=23;
  const cam=v.rear??=new T.PerspectiveCamera(26,width/height,.2,900);
  cam.position.copy(camera.position);
  cam.lookAt(cam.position.x-Math.sin(v.yaw),cam.position.y-.04,cam.position.z+Math.cos(v.yaw));
  r.setScissorTest(true);r.setScissor(0,0,width,height);r.setViewport(0,0,width,height);
  r.render(v.world,cam);
  c.save();c.fillStyle='#131e24';c.fillRect(x+width/2-9,0,18,y);
  c.beginPath();c.roundRect(x,y,width,height,10);c.lineWidth=12;c.strokeStyle='#0c1217';c.stroke();c.clip();
  c.translate(x+width,y);c.scale(-1,1);
  const k=r.getPixelRatio();
  c.drawImage(el,0,el.height-height*k,width*k,height*k,0,0,width,height);
  c.fillStyle='#90daf526';c.fillRect(0,0,width,height);c.restore();
  r.setScissorTest(false);r.setViewport(0,0,w,h);
}
export function cockpit(v){
  const {c,w,h,trip:t}=v;
  if(v.bare)return;
  c.save();
  const scale=Math.min(w/860,h/740,1.26),y=h-(w<600?94:121)-scale*45;
  c.translate(w/2,y);c.scale(scale,scale);
  const W=w/scale/2,H=y/scale;
  function grad(a,b,colors){
    const g=c.createLinearGradient(0,a,0,b);colors.forEach((x,i)=>g.addColorStop(i/(colors.length-1),x));return g;
  }
  for(const side of [-1,1]){
    c.save();c.scale(side,1);c.beginPath();c.moveTo(W,-H);c.lineTo(W,-H*.66);c.lineTo(W-68,-15);c.lineTo(W,-5);
    c.fillStyle='#18252eee';c.fill();c.restore();
  }
  c.beginPath();c.moveTo(-W,-48);c.quadraticCurveTo(0,-12,W,-48);c.lineTo(W,500);c.lineTo(-W,500);c.closePath();
  c.fillStyle=grad(-46,92,['#53616a','#24323c','#0a1117','#141f26']);c.fill();
  for(const side of [-1,1]){
    c.save();c.scale(side,1);c.fillStyle='#101a21';
    c.fillRect(200,5,W-230,29);c.fillStyle='#526069';
    for(let i=0;i<4;i++)c.fillRect(201,6+7*i,W-232,2);
    c.fillStyle='#26d7bb';c.fillRect(201,40,W-231,1);c.restore();
  }
  const rect=(x,y,w,h,r,col)=>{c.fillStyle=col;c.beginPath();c.roundRect(x,y,w,h,r);c.fill()};
  rect(-182,-76,364,159,58,grad(-76,8,['#556671','#17232c','#080e12']));
  rect(-163,-63,326,135,45,'#050d12');
  const speed=t.running&&t.active?Math.round(t.active.v*3.6):0;
  c.textAlign='center';c.textBaseline='middle';
  function label(str,x,y,size,color='white'){c.fillStyle=color;c.font='bold '+size+'px Consolas,monospace';c.fillText(str,x,y)}
  for(const side of [-1,1]){
    const x=side*92;
    for(let i=0;i<32;i++){
      c.strokeStyle=i/32<(side===-1?speed/65:t.percent/100)?mint:'#2b414b';c.lineWidth=3;
      c.beginPath();c.arc(x,-3,42,2.54+i*.135,2.63+i*.135);c.stroke();
    }
    label(side===-1?'km/h':'% ',x,9,12,'#b8d4de');label(side===-1?speed:t.percent,x,-11,23);
  }
  label(t.running?'D':'P',0,-32,16,mint);label(Math.round(t.rest)+' m',0,-7,15);
  label(t.options.algorithm.toUpperCase(),0,14,11,'#8baab7');
  c.translate(0,119);c.rotate(v.steer||0);
  for(const [width,col] of [[27,'#060a0e'],[22,grad(-216,-148,['#87939c','#35424b','#13191e'])],[14,'#172028']]){
    c.beginPath();c.arc(0,0,214,0,Math.PI*2);c.lineWidth=width;c.strokeStyle=col;c.stroke();
  }
  c.setLineDash([4,4]);c.beginPath();c.arc(0,0,206,0,Math.PI*2);c.lineWidth=1;c.strokeStyle='#88a3ae';c.stroke();
  c.setLineDash([]);c.fillStyle=mint;c.fillRect(-4,-225,8,22);
  for(const side of [-1,1]){
    c.save();c.scale(side,1);c.beginPath();c.moveTo(201,-59);c.lineTo(65,-24);c.lineTo(57,15);c.lineTo(205,-7);c.fillStyle='#394953';c.fill();c.restore();
  }
  rect(-77,-43,154,112,42,'#18242c');label('Δ',0,-21,22,'#bdcfd6');
  c.restore();
}
