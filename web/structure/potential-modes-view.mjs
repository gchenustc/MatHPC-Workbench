import {mountViewport} from './visual/viewport.mjs';
import {prettyNumber as fmt} from './research-ui.mjs';
import {waveModeFrame} from './potential-phonons.mjs';

export function modeGeometry(p,index,id,nonGamma=false){
  if(nonGamma)return waveModeFrame(p,index,id);
  const frame=p.rows[index]?.frame;
  if(!frame||!Number.isSafeInteger(id)||id<1)return null;
  const rows=p.tables.vectors?.rows.filter(r=>r[0]===index&&r[1]===id);
  if(!rows||rows.length!==frame.atoms.length||rows.some((r,i)=>r.length!==6||r[2]!==i+1||!r.every(Number.isFinite)))return null;
  const vectors=rows.map(r=>r.slice(3));
  return Math.abs(Math.max(...vectors.map(v=>Math.hypot(...v)))-1)<1e-7?{frame,vectors}:null;
}
export function displaceMode({frame,vectors},distance){
  if(!Number.isFinite(distance)||Math.abs(distance)>.5)throw new RangeError('Mode displacement ±0.5 Å');
  return {...frame,atoms:frame.atoms.map((a,i)=>({element:a.element,id:a.id,
    position:a.position.map((x,k)=>x+vectors[i][k]*distance)}))};
}
export function createModeView(ui,p,{signal,useFrame,pauseFrames}){
  const {win,el,ref,tr,btn,input,row,select,field}=ui;
  const root=ref(el('details','pw-fold'),'modePanel');
  if(!p.tables.modes||!p.tables.vectors){root.hidden=true;return {root,update(){},pause(){}};}
  let index=-1,viewer,geometry,raf=null,start=0;
  const picker=select('modeChoice',[]),amplitude=input('number','modeAmplitude',{value:.1,min:.001,max:.5,step:'any'});
  const play=btn(tr('播放振型','Play mode'),'modePlay',()=>{
    if(raf!=null)return pause();
    if(!geometry||!valid())return;
    pauseFrames();start=win.performance.now();play.textContent=tr('暂停振型','Pause mode');
    raf=win.requestAnimationFrame(animate);
  });
  const tip=el('p','pw-sub'),caption=el('p','pw-sub');
  const use=sign=>btn((sign===1?'+':'−')+tr(' 扰动后继续计算',' Use displaced geometry'),sign===1?'modePlus':'modeMinus',()=>{
    if(geometry&&valid()){pause();useFrame(displaceMode(geometry,sign*amplitude.valueAsNumber));}
  },'plain');
  const plus=use(1),minus=use(-1),canvas=ref(el('canvas','pw-mode-canvas'),'modeCanvas');
  canvas.tabIndex=0;canvas.setAttribute('aria-label',tr('振动方向预览','Mode displacement preview'));
  const controls=el('div','pw-mode-controls');
  controls.append(field(tr('振动模式','Mode'),picker),field(tr('最大振幅 (Å)','Amplitude (Å)'),amplitude),row(play));
  if(useFrame)controls.append(row(plus,minus));
  caption.textContent=tr('振幅表示移动最多的原子的位移。动画以固定速度演示方向，虚频沿正负方向扰动后可重新优化。',
    'Amplitude is the largest atomic displacement. Playback illustrates direction at a fixed rate. Relax both signs of imaginary modes.');
  controls.append(tip,caption);
  const panel=el('div','pw-mode-body');panel.append(canvas,controls);
  root.append(el('summary','',tr('振型动画与扰动','Animate and displace modes')),panel);
  function valid(){
    const ok=amplitude.value!==''&&amplitude.validity.valid&&!!geometry;
    plus.disabled=minus.disabled=play.disabled=!ok;
    tip.textContent=ok?geometry.frame.atoms.length+tr(' 个原子',' atoms'):geometry?tr('振幅范围为 0.001–0.5 Å。','Use 0.001–0.5 Å.'):tr('该帧无可用振型。','No mode for this frame.');
    return ok;
  }
  function render(x){
    if(!viewer||!geometry)return;
    viewer.update(displaceMode(geometry,x),-1,[],{renderMode:'atoms',projection:'orthographic',overlays:true,units:'Å'});
  }
  function animate(now){
    if(!root.open||!root.isConnected||!valid()||signal?.aborted)return pause();
    render(amplitude.valueAsNumber*Math.sin((now-start)*Math.PI/1000));
    raf=win.requestAnimationFrame(animate);
  }
  function pause(){
    if(raf!=null)win.cancelAnimationFrame(raf);
    raf=null;play.textContent=tr('播放振型','Play mode');
    if(root.open&&viewer&&geometry&&valid())render(amplitude.valueAsNumber);
  }
  function read(){
    pause();geometry=null;
    if(!root.open)return;
    if(!viewer)viewer=mountViewport(canvas,{});
    try{geometry=modeGeometry(p,index,+picker.value.slice(1),picker.value.charAt(0)==='w');}catch{geometry=null;}
    canvas.hidden=!geometry;
    if(valid()){render(amplitude.valueAsNumber);viewer.showCell(!!geometry.frame.cell);viewer.fit();}
  }
  function update(k){
    if(index===k)return;
    index=k;const previous=picker.value,items=[];
    for(const m of p.tables.wave_modes?.rows??[]){
      if(m[0]!==index||m.length!==10||m[2]>=0||m[1]>24)continue;
      items.push(['w'+m[1],fmt(m[2],6)+' THz · q ('+m.slice(3,6).map(x=>fmt(x,3)).join(', ')+') · '+m.slice(6,9).join('×')]);
    }
    for(const [frame,id,freq,cm,imaginary,rigid] of p.tables.modes.rows){
      if(frame!==index||rigid||!Number.isFinite(freq)||!Number.isFinite(cm)||items.length>=500)continue;
      items.push(['g'+id,(p.settings.mode==='molecular'?'':'Γ ')+'#'+id+' · '+fmt(freq,6)+' THz · '+fmt(cm,5)+' cm⁻¹'+(imaginary?tr(' · 虚频',' · imaginary'):'')]);
    }
    root.hidden=!items.length;
    picker.replaceChildren(...items.map(([id,text])=>new win.Option(text,id)));
    if(items.some(([id])=>id===previous))picker.value=previous;
    read();
  }
  amplitude.oninput=()=>{if(!valid())pause();else if(raf==null)render(amplitude.valueAsNumber);};
  picker.onchange=read;
  root.ontoggle=()=>{if(root.open){pauseFrames();read();}else pause();};
  signal?.addEventListener('abort',()=>{pause();viewer?.dispose();viewer=null;},{once:true});
  return {root,update,pause};
}
