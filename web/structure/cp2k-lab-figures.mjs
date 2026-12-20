import {mountViewport} from './visual/viewport.mjs';
import {short} from './cp2k-lab-source.mjs';

export function attachFigures(ui){
  const {doc,t,el,box,bar,button,retain,note}=ui;
  ui.viewer=(frame,{selected=[],colors=[],vectors=[],bonds=[],onPick,legend=''}={})=>{
    const canvas=el('canvas');canvas.tabIndex=0;
    canvas.setAttribute('aria-label',t('三维结构','3D structure')+' · '+legend);
    const picked=el('span',legend),wrap=box('cl-model',canvas,bar(picked));
    const preferences=ui.form;
    const cellByDefault=ui.page===17 || ui.page===28;
    preferences.showCell??=cellByDefault;
    const viewport=mountViewport(canvas,{onPick:i=>{
      if(i<0)return;
      const a=frame.atoms[i];
      picked.textContent='#'+(i+1)+' '+a.element+' · '+a.position.map(short).join(' ')+' Å';
      onPick?.(i+1);
    }});
    const options={renderMode:bonds.length?'ball-stick':'atoms',overlays:true,projection:'orthographic',vectors,
      bonds,isBondSelected:bond=>!!bond.boundary,units:'Å',
      selectionHighlight:new Set(selected.map(i=>i-1)),atomColor:(_,i)=>colors[i]};
    if(bonds.length){
      wrap.dataset.bonds=String(bonds.length);
      wrap.dataset.boundaries=String(bonds.filter(b=>b.boundary).length);
    }
    const fit=()=>{viewport.fit();preferences.camera=viewport.camera();};
    const cell=button('',()=>{
      preferences.showCell=!preferences.showCell;
      cell.setAttribute('aria-pressed',String(preferences.showCell));
      viewport.showCell(preferences.showCell);fit();
    });
    cell.textContent=t('晶胞','Cell');
    cell.setAttribute('aria-pressed',String(preferences.showCell));
    wrap.lastChild.append(cell,button(t('适配','Fit'),fit));
    const w=doc.defaultView;
    const id=w.requestAnimationFrame(()=>{
      if(!canvas.isConnected)return;
      viewport.showCell(preferences.showCell);
      viewport.update(frame,-1,[],options);
      if(preferences.camera)viewport.setCamera(preferences.camera);
      else viewport.fit();
      wrap.dataset.ready='true';
    });
    retain(()=>{
      w.cancelAnimationFrame(id);
      if(wrap.dataset.ready)preferences.camera=viewport.camera();
      viewport.dispose();
    });
    return wrap;
  };
  ui.plot=(sets,label,log=false,axis=null)=>{
    const arr=sets.flat().filter(Number.isFinite);
    if(!arr.length)return note(t('缺少可绘制的数据。','No data to plot.'));
    const y=v=>log?Math.log10(Math.max(Number.MIN_VALUE,Math.abs(v))):v;
    const min=arr.reduce((a,b)=>Math.min(a,y(b)),Infinity),max=arr.reduce((a,b)=>Math.max(a,y(b)),-Infinity);
    const ns='http://www.w3.org/2000/svg';
    const svg=(tag,attrs)=>{const n=doc.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
    const s=svg('svg',{viewBox:'0 0 480 155',role:'img','aria-label':label});
    const h=(txt,x,a)=>{const text=svg('text',{x,y:a,fill:'currentColor','font-size':11});text.textContent=txt;s.append(text);};
    const count=Math.max(1,...sets.map(row=>row.length-1));
    if(axis)for (const [value,stroke] of [...(axis.centers??[]).map(v=>[v,'#777f8b']),[axis.current,'#dc6220']]){
      if(!Number.isFinite(value)||value<axis.lo||value>axis.hi)continue;
      const x=66+404*(value-axis.lo)/(axis.hi-axis.lo);
      s.append(svg('path',{d:'M'+x+' 12V129',stroke,'stroke-dasharray':'3 4'}));
    }
    for(let i=0;i<=3;i++) {
      const b=12+i*39;
      s.append(svg('path',{d:'M66 '+b+'H470',stroke:'currentColor',opacity:0.14}));
      const v=max-(max-min)*i/3;
      h((log?Math.pow(10,v):v).toPrecision(3),3,b+3);
    }
    const colors=['#108583','#cc6b2d','#7097de','#c35680','#7fa736'];
    for(const [j,values] of sets.entries()){
      let d='',previous=false;
      const stride=Math.ceil(values.length/3000);
      for(let i=0;i<values.length;i++){
        const v=values[i];if(!Number.isFinite(v)){previous=false;continue;}
        if(i%stride && i<values.length-1)continue;
        const x=66+i/count*404,z=12+(max-y(v))/(max-min||1)*117;
        d+=(previous?'L':'M')+x.toFixed(2)+' '+z.toFixed(2);previous=true;
        if(values.length<60){
          const point=svg('circle',{cx:x,cy:z,r:2.7,fill:colors[j%colors.length]});
          const title=svg('title',{});title.textContent=(i+1)+' · '+short(v);point.append(title);s.append(point);
        }
      }
      s.append(svg('path',{d,stroke:colors[j%colors.length],'stroke-width':2,fill:'none'}));
    }
    const ticks=axis? [axis.lo,(axis.lo+axis.hi)/2,axis.hi].map(v=>String(+v.toPrecision(5))):['1',String(count+1)];
    ticks.forEach((v,i)=>h(v,66+404*i/(ticks.length-1)-v.length*3,149));
    return box('cl-plot',el('strong',label+(log?'  · log₁₀':'')),s);
  };
}
