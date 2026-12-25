// The path is always a plan. Only points in the received samples are solid orange.
export function plot(canvas, plan, air, samples = []) {
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
  if(!w||!h)return;
  canvas.width=w*dpr; canvas.height=h*dpr;
  const c=canvas.getContext('2d');
  c.scale(dpr,dpr);
  const paper='#fff2df',fire='#ff864b';
  function label(value,x,y,colour=paper,align='center',bold=false){
    c.fillStyle=colour; c.textAlign=align;c.textBaseline='middle';
    c.font=(bold?'bold ':'')+'12px Consolas, monospace';c.fillText(value,x,y);
  }
  function line(points,colour,width,dash=[]){
    c.beginPath(); c.lineWidth=width;c.setLineDash(dash);
    c.lineJoin='round';c.lineCap='round';c.strokeStyle=colour;
    points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
    c.stroke(); c.setLineDash([]);
  }
  function dot([x,y],r,colour){
    c.fillStyle=colour;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
  }
  if(!plan){label('等待有效路线',w/2,h/2);return;}
  if(!air){
    const {rows,cols,grid}=plan.map;
    const size=Math.min((w-16)/cols,(h-16)/rows);
    const x=(w-cols*size)/2,y=(h-rows*size)/2,gap=Math.min(2,size*.05);
    const project=([r,col])=>[x+(col+.5)*size,y+(r+.5)*size];
    for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
      c.fillStyle=grid[i][j]?'#897e72':'#fff6ec0d';
      c.fillRect(x+j*size+gap/2,y+i*size+gap/2,size-gap,size-gap);
      if(grid[i][j] && size>8){
        c.fillStyle='#b9ac9e';
        c.fillRect(x+j*size+gap/2,y+i*size+gap/2,size-gap,Math.min(2,gap));
      }
    }
    line(plan.path.map(project),paper,Math.min(size*.18,2.5),[5,5]);
    const track=samples.filter(s=>s.position).map(s=>project(s.position));
    line(track,fire,Math.min(size*.28,4));
    const radius=Math.min(14,Math.max(size*.34,3));
    for(const [p,t] of [[plan.start,'S'],[plan.goal,'G']]){
      const xy=project(p);dot(xy,radius,paper);if(radius>=7)label(t,...xy,'#191715','center',true);
    }
    if(track.length) {
      const xy=track.at(-1);dot(xy,radius+3,fire);dot(xy,radius,'#241810');dot(xy,radius*.52,fire);
    }
    return;
  }
  // Plot altitude against cumulative 3D length, retaining vertical climbs.
  const local=plan.frame!=='WGS84_RELATIVE_ALT';
  const path=local?plan.path:plan.waypoints.map(({lat_deg,lon_deg,alt_rel_m})=>[
    (lon_deg-plan.waypoints[0].lon_deg)*111320*Math.cos(lat_deg*Math.PI/180),alt_rel_m,
    (plan.waypoints[0].lat_deg-lat_deg)*111320]);
  const dist=[0];
  for(let i=1;i<path.length;i++)dist.push(dist.at(-1)+Math.hypot(...path[i].map((v,j)=>v-path[i-1][j])));
  const top=Math.max(...path.map(p=>p[1])),cap=Math.max(20,Math.ceil((top+3)/10)*10);
  const max=dist.at(-1)||1,x=d=>40+(w-60)*d/max,y=v=>h-31-(h-62)*v/cap;
  for(let i=0;i<=4;i++){
    const alt=i*cap/4;
    line([[x(0),y(alt)],[x(max),y(alt)]],'#fff0dc28',1);
    label(Math.round(alt)+'m',32,y(alt),'#c9bcb1','right');
  }
  for(let i=0;i<=3;i++)label(Math.round(max*i/3)+'m',x(max*i/3),h-12,'#c9bcb1',i===3?'right':'center');
  const points=path.map((p,i)=>[x(dist[i]),y(p[1])]);
  const gradient=c.createLinearGradient(0,0,0,h);
  gradient.addColorStop(0,'#f78d5040');gradient.addColorStop(1,'#f78d5000');
  c.beginPath();c.moveTo(x(0),y(0));points.forEach(p=>c.lineTo(...p));c.lineTo(x(max),y(0));c.fillStyle=gradient;c.fill();
  line(points,paper,2,[5,4]);
  if(points.length<80)points.forEach(p=>dot(p,3,paper));
  const peak=points[path.findIndex(p=>p[1]===top)];
  label('最高 '+top.toFixed(1)+' m',Math.min(w-54,Math.max(76,peak[0])),peak[1]-17,fire,'center',true);
  if(local&&samples.length){
    // Projection onto the active leg is for the profile's horizontal coordinate only.
    const measured=samples.filter(s=>s.position&&s.seq!=null).map(({position,seq})=>{
      const i=Math.max(1,Math.min(seq,path.length-1)),a=path[i-1],b=path[i];
      const v=b.map((n,j)=>n-a[j]),length=dist[i]-dist[i-1];
      const along=v.reduce((n,k,j)=>n+k*(position[j]-a[j]),0)/(length||1);
      return [x(dist[i-1]+Math.max(0,Math.min(length,along))),y(position[1])];
    });
    line(measured,fire,3);
    if(measured.length)dot(measured.at(-1),5,fire);
  }
}
