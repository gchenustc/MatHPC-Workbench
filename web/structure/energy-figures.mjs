import {mountViewport} from './visual/viewport.mjs';
import {prettyNumber} from './research-ui.mjs';

export function forceView(ui,host,onSelect){
  const {el,ref,tr,row,btn,field,input}=ui;
  const canvas=ref(el('canvas'),'force-canvas'),scale=ref(el('span','rs-note'),'vector-caption');
  canvas.tabIndex=0;
  canvas.setAttribute('aria-label',tr('力矢量三维视图','3D force vectors'));
  const legend=el('div','ec-legend'),end=el('span'),bar=el('i');
  legend.append(el('span','','0'),bar,end);
  const cell=input('checkbox','show-cell',{checked:true});
  const arrows=input('checkbox','show-arrows',{checked:true});
  const magnitude=input('range','vector-length',{min:2,max:20,value:10,step:1});
  const barRow=row(field(tr('晶胞','Cell'),cell),field(tr('力箭头','Forces'),arrows),
    field(tr('箭头长度','Arrow length'),magnitude),btn(tr('适配','Fit'),'fit',()=>viewer.fit(),'plain'));
  host.append(canvas,legend,barRow,scale);
  let current,picked=-1;
  const viewer=mountViewport(canvas,{onPick:index=>{
    if(current&&index>=0&&index<current.frame.atoms.length)onSelect(index);
  }});
  function render(fit){
    if(!current)return;
    const {frame,forces,maxForce,magnitudes}=current;
    const length=magnitude.valueAsNumber/10;
    const factor=maxForce>1e-10?length/maxForce:0;
    const vectors=[];
    const colors=frame.atoms.map((atom,i)=>{
      if(arrows.checked&&factor&&magnitudes[i]>1e-10){
        const from=atom.position;
        vectors.push({from,to:from.map((x,k)=>x+forces[i][k]*factor)});
      }
      const t=factor?Math.min(1,magnitudes[i]/maxForce):0;
      const a=t<=.5?[64,161,230]:[34,201,154],b=t<=.5?[34,201,154]:[255,116,71];
      return '#'+a.map((x,k)=>Math.round(x+(b[k]-x)*(t<=.5?t*2:2*t-1)).toString(16).padStart(2,'0')).join('');
    });
    cell.disabled=!frame.cell;
    magnitude.disabled=!arrows.checked;
    viewer.showCell(!!frame.cell&&cell.checked);
    viewer.update(frame,-1,[],{renderMode:'atoms',projection:'orthographic',overlays:true,units:'Å',
      atomColor:(_,i)=>colors[i],vectors,selectionHighlight:new Set([picked])});
    if(fit)viewer.fit();
    canvas.dataset.vectors=String(vectors.length);
    end.textContent=prettyNumber(maxForce,5)+' eV/Å';
    scale.textContent=tr('颜色表示力的大小。拖动旋转，点击选中原子。','Color shows force magnitude. Drag to rotate and pick an atom.')+
      (arrows.checked&&factor?' '+tr('最大箭头显示长度 ','Longest displayed arrow ')+length.toFixed(1)+' Å':'');
  }
  cell.onchange=arrows.onchange=()=>render(true);
  magnitude.oninput=()=>render(true);
  return {
    update(result,index,preserveView=false){
      const changed=current!==result&&(!preserveView||!current);
      current=result;picked=index;
      render(changed);
    },
    dispose:()=>viewer.dispose()
  };
}

// Plot like-for-like quantities. Absolute energy offsets vary by potential,
// so each series has its own first sample as zero for both E and H.
export function plotScan(ui,host,run,key,selected,onPoint){
  const {doc,el,ref,tr}=ui,fmt=n=>prettyNumber(n,5);
  const ns='http://www.w3.org/2000/svg';
  const svg=(tag,attrs={},text)=>{
    const n=doc.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
    if(text!=null)n.textContent=text;
    return n;
  };
  const isP=key==='pressure',f=run.series[0][0],xMin=run.samples[0],xMax=run.samples.at(-1);
  const lines=run.summaries.map(({points})=>points.map(p=>isP?p[key]:(p[key]-points[0][key])/f.frame.atoms.length));
  const vals=lines.flat(),min=Math.min(...vals),max=Math.max(...vals);
  const slack=(max-min)*.09||Math.abs(max)*1e-5||1e-5,lo=min-slack,hi=max+slack;
  const X=v=>90+524*(v-xMin)/(xMax-xMin),Y=v=>200-173*(v-lo)/(hi-lo);
  const graph=ref(svg('svg',{viewBox:'0 0 642 245',role:'img'}),'scan-plot');
  const title=isP?tr('内压 (GPa)','Internal pressure (GPa)'):
    (key==='energy'?'ΔE':'ΔH')+tr(' (eV/原子)，各模型均以首点为零',' (eV/atom) vs. first point in each model');
  graph.setAttribute('aria-label',title+' · V/V₀ (%)');
  graph.append(svg('text',{x:90,y:15},title),svg('text',{x:352,y:241,'text-anchor':'middle'},'V/V₀ (%)'));
  for(let k=0;k<=4;k++){
    const value=lo+(hi-lo)*k/4,y=Y(value);
    const percent=xMin+(xMax-xMin)*k/4;
    graph.append(svg('line',{x1:90,x2:614,y1:y,y2:y,stroke:'currentColor',opacity:.17}),
      svg('text',{x:82,y:y+4,'text-anchor':'end'},fmt(value)),
      svg('text',{x:X(percent),y:220,'text-anchor':'middle'},fmt(percent)));
  }
  graph.append(svg('line',{x1:X(run.samples[selected]),x2:X(run.samples[selected]),y1:27,y2:200,stroke:'currentColor','stroke-dasharray':'4 4'}));
  const ext=run.settings.externalGPa;
  if(isP&&lo<=ext&&ext<=hi)
    graph.append(svg('line',{x1:90,x2:614,y1:Y(ext),y2:Y(ext),stroke:'currentColor','stroke-dasharray':'3 4'}));
  const legend=el('div','rs-row ec-line-key');
  lines.forEach((series,m)=>{
    const alternate=m===1;
    const color=alternate?'var(--ec-alt)':'var(--green)';
    const tag=el('strong','',(alternate?'○ ':'● ')+run.series[m][0].model+' · '+fmt(series[selected]));
    tag.style.color=color;legend.append(tag);
    graph.append(svg('polyline',{points:series.map((v,i)=>X(run.samples[i])+','+Y(v)).join(' '),
      stroke:color,'stroke-width':2.5,fill:'none','stroke-linejoin':'round',
      'stroke-dasharray':alternate&&lines.length>1?'8 4':'none'}));
    series.forEach((v,i)=>{
      const dot=svg('circle',{cx:X(run.samples[i]),cy:Y(v),r:i===selected?5.5:3,stroke:color,'stroke-width':1.6,fill:alternate?'var(--card)':color});
      dot.append(svg('title',{},tag.textContent.split(' · ').shift()+' · '+fmt(run.samples[i])+'% · '+fmt(v)));
      graph.append(dot);
    });
  });
  if(isP)legend.append(el('span','rs-note',tr('外压 ','External ')+fmt(ext)+' GPa'));
  graph.addEventListener('click',e=>{
    const p=graph.createSVGPoint();p.x=e.clientX;p.y=e.clientY;
    const x=p.matrixTransform(graph.getScreenCTM().inverse()).x;
    onPoint(run.samples.reduce((j,v,i)=>Math.abs(X(v)-x)<Math.abs(X(run.samples[j])-x)?i:j,0));
  });
  host.replaceChildren(graph,legend);
}
