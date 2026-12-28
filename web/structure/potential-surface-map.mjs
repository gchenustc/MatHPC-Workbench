import {prettyNumber as fmt} from './research-ui.mjs';

// Map only measured sites to frames. An excluded configuration must not
// inherit a neighbor's energy or be selectable as if it had been evaluated.
export function energyGrid({settings:s,tables,rows}){
  const ads=s.mode==='adsorb2d';
  if(!ads&&s.mode!=='pes2d')return null;
  const table=ads?tables.adsorption:tables.pes;
  if(!table?.rows.length||table.rows.length>10201)return null;
  const fields=ads?['frame','u','v','relative_eV']:['frame','x_A','y_A','delta_eV'];
  const cols=fields.map(k=>table.columns.indexOf(k));
  if(cols.includes(-1))return null;
  const byFrame=new Map(),xVals=new Set(),yVals=new Set();
  let min=Infinity,max=-Infinity,best;
  for(const row of table.rows){
    const [index,x,y,energy]=cols.map(k=>row[k]);
    if(!Number.isInteger(index)||!rows[index]||byFrame.has(index)||![x,y,energy].every(Number.isFinite))return null;
    const site={index,x,y,energy};
    xVals.add(x);yVals.add(y);byFrame.set(index,site);
    if(energy<min){min=energy;best=site;}
    max=Math.max(max,energy);
  }
  if(ads){
    for(const row of tables.rejected?.rows??[]){
      if(!Number.isFinite(row[2])||!Number.isFinite(row[3]))return null;
      xVals.add(row[2]);yVals.add(row[3]);
    }
  }
  if(xVals.size>101||yVals.size>101||xVals.size<2||yVals.size<2)return null;
  const xs=[...xVals].sort((a,b)=>a-b),ys=[...yVals].sort((a,b)=>a-b);
  const cells=ys.map(()=>Array(xs.length).fill(null));
  for(const site of byFrame.values()){
    site.i=xs.indexOf(site.x);site.j=ys.indexOf(site.y);
    if(cells[site.j][site.i])return null;
    cells[site.j][site.i]=site;
  }
  const labels=ads?[...'abc'].filter(k=>k!==s.normal):[s.axis,s.axis2].map(k=>String(k).toUpperCase()+' (Å)');
  return {byFrame,xs,ys,cells,min,max,best,labels,ads};
}

const ramp=['#17395e','#176e93','#149b98','#83cc99','#f6dc84','#faa65b','#d6544e'];
function swatch(t){
  const pos=Math.max(0,Math.min(1,t))*(ramp.length-1),i=Math.min(ramp.length-2,Math.floor(pos));
  const channel=(id,k)=>parseInt(ramp[id].slice(k,k+2),16);
  return 'rgb('+[1,3,5].map(k=>Math.round(channel(i,k)+(pos-i)*(channel(i+1,k)-channel(i,k)))).join(',')+')';
}

export function mountSurfaceMap(ui,grid,signal,jump){
  const {el,tr,ref,btn,win,row}=ui;
  const {xs,ys,cells,byFrame,min,max,labels,best,ads}=grid,nx=xs.length,ny=ys.length;
  const root=el('div','pw-map'),canvas=ref(el('canvas','pw-map-canvas'),'siteMap');
  canvas.tabIndex=0;
  canvas.setAttribute('aria-label',tr('相对能量图，用方向键选择采样点','Relative energies. Use arrow keys to select a sample.'));
  const detail=ref(el('span','pw-map-value'),'mapValue');
  detail.setAttribute('aria-live','polite');
  const reset=btn(tr('最低能点','Minimum'),'mapMinimum',()=>jump(best.index),'plain');
  const scale=el('div','pw-map-scale'),bar=el('i');
  bar.style.background='linear-gradient(to right,'+(min===max?ramp[0]+','+ramp[0]:ramp.join(','))+')';
  scale.append(el('span','',fmt(min,5)),bar,el('span','',fmt(max,5)+' eV'));
  const hint=el('p','pw-sub',tr('单击或用方向键选点。颜色表示高于最低采样点的能量。','Click or use arrow keys. Color shows energy above the sampled minimum.')+
    (byFrame.size<nx*ny?tr(' 空格无计算结果。',' Empty cells have no prediction.'):'')+
    (ads?tr(' 坐标为面内分数坐标。',' In-plane fractional coordinates.'):''));
  root.append(canvas,scale,row(reset,detail),hint);
  let active,box;
  function describe(site){
    detail.textContent=site?'#'+(site.index+1)+' · ('+fmt(site.x,4)+', '+fmt(site.y,4)+') · '+fmt(site.energy,6)+' eV':
      tr('参考结构','Reference geometry');
  }
  function paint(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    const scale=Math.min(win.devicePixelRatio||1,2);
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    const ctx=canvas.getContext('2d');
    ctx.scale(scale,scale);
    const left=58,top=12,cw=(w-left-14)/nx,ch=(h-56)/ny;
    if(cw<=0||ch<=0)return;
    box={left,top,cw,ch};
    const x=i=>left+i*cw,y=j=>top+(ny-1-j)*ch;
    const gap=Math.min(cw,ch)>12?1:0;
    ctx.fillStyle=win.getComputedStyle(canvas).color;
    ctx.textBaseline='middle';ctx.textAlign='center';ctx.font='12px system-ui, sans-serif';
    ctx.fillText(labels[0],left+nx*cw/2,h-8);
    ctx.save();ctx.translate(8,top+ch*ny/2);ctx.rotate(-Math.PI/2);ctx.fillText(labels[1],0,0);ctx.restore();
    for(let i=0;i<nx;i+=Math.max(1,Math.ceil(48/cw)))ctx.fillText(fmt(xs[i],3),x(i)+cw/2,h-27);
    ctx.textAlign='right';
    for(let j=0;j<ny;j+=Math.max(1,Math.ceil(21/ch)))ctx.fillText(fmt(ys[j],3),left-5,y(j)+ch/2);
    for(const {energy,i,j} of byFrame.values()){
      ctx.fillStyle=swatch(max===min?0:(energy-min)/(max-min));
      ctx.fillRect(x(i),y(j),cw-gap,ch-gap);
    }
    if(active){
      const cx=x(active.i)+cw/2,cy=y(active.j)+ch/2;
      ctx.beginPath();ctx.arc(cx,cy,Math.max(4,Math.min(9,cw*.28,ch*.28)),0,Math.PI*2);
      ctx.lineWidth=5;ctx.strokeStyle='#142639';ctx.stroke();ctx.lineWidth=2;ctx.strokeStyle='white';ctx.stroke();
    }
  }
  function point(e){
    if(!box)return;
    const {left,top,cw,ch}=box,b=canvas.getBoundingClientRect();
    const i=Math.floor((e.clientX-b.left-left)/cw),j=ny-1-Math.floor((e.clientY-b.top-top)/ch);
    return cells[j]?.[i];
  }
  canvas.onpointermove=e=>{const site=point(e);canvas.style.cursor=site?'pointer':'default';describe(site??active);};
  canvas.onpointerleave=()=>describe(active);
  canvas.onclick=e=>{const site=point(e);if(site)jump(site.index);};
  canvas.onkeydown=e=>{
    const step=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,-1],ArrowUp:[0,1]})[e.key];
    if(!Array.isArray(step))return;
    e.preventDefault();
    if(!active)return jump(best.index);
    const [di,dj]=step;
    let {i,j}=active;
    while(true){
      i+=di;j+=dj;
      if(i<0||i>=nx||j<0||j>=ny)return;
      if(cells[j][i])return jump(cells[j][i].index);
    }
  };
  const size=new win.ResizeObserver(paint),theme=new win.MutationObserver(paint);
  size.observe(canvas);theme.observe(ui.doc.documentElement,{attributes:true,attributeFilter:['data-theme']});
  signal?.addEventListener('abort',()=>{size.disconnect();theme.disconnect();},{once:true});
  return {root,select(index){active=byFrame.get(index);describe(active);paint();}};
}
