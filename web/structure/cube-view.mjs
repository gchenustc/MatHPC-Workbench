import {cubePoint,cubeRange,cubeSlice,cubeSurface} from './cube-field.mjs';
import {isVolumeFile} from './density-field.mjs';
import {mountDensity} from './density-panel.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';
import {researchUI} from './research-ui.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {canvasPng,scientificDialog} from './scientific-tools-ui.mjs';

export function openCubeView(parent,{entries,initial,readVolume,saveDat,saveChart,saveCube,resolvePath=v=>v,local=false,expand=false}) {
  const ui=scientificDialog(parent,'电子密度与三维场');
  const {doc,el,input,fields,button,field,body,status,options,select,fileControl,open}=ui;
  const {tr,text}=researchUI(doc);
  ui.dialog.classList.add('density-view');
  const file=fileControl(entries,'主文件 A',item=>isVolumeFile(item.name));
  file.dropdown.dataset.density='a';
  file.path.dataset.density='a-path';
  const feedback=(v,warning=false)=>{status.textContent=v;status.classList.toggle('is-error',warning);};
  let cube,original,sourcePath='',fieldRange,mesh,controller,disposed=false,meshVersion=0,sliceRequest=0;
  file.path.placeholder=tr(local?'同目录文件名或项目内相对路径':'可输入文件名或服务器绝对路径',local?'File name or path in the local project':'File name or absolute server path');
  const density=mountDensity({ui,entries,file,resolvePath,original:()=>({data:original,path:sourcePath}),
    receive:(...args)=>receive(...args),reading,show,saveDat,saveChart,saveCube,feedback});
  density.diff.open=expand;
  const progress=el('progress');progress.max=1;progress.hidden=true;
  const canvas=el('canvas','','swb-canvas cube-viewport');canvas.tabIndex=0;canvas.setAttribute('aria-label','原子与三维等值面');
  const section=el('canvas','','cube-section');section.setAttribute('aria-label','CUBE 网格切片');
  const opacity=input('range',{min:.1,max:1,step:.05,value:.48}),level=input('number',{min:0,step:'any'});
  const dataset=select(),sign=select([['both','正负双色'],['positive','正值'],['negative','负值']]);
  const plus=input('color',{value:'#30a6ff'}),minus=input('color',{value:'#ff8753'});
  const axis=select([['0','固定 a 网格坐标'],['1','固定 b 网格坐标'],['2','固定 c 网格坐标']]);
  const index=input('range',{min:0,max:0,step:1,value:0});
  const sliceInfo=el('p','','vout-caption'),meshInfo=el('p','','vout-caption');
  const surfaceTools=fields(field('数据列',dataset),field('绝对等值面阈值',level),field('显示符号',sign),
    field('正值颜色',plus),field('负值颜色',minus),field('等值面不透明度',opacity),
    button('更新等值面',()=>void makeSurface()),button('重置视角',()=>view.reset()));
  const sliceDat=button('导出切片 DAT',()=>void action(exportSlice));
  sliceDat.dataset.density='slice-dat';
  const slicePng=button('导出切片 PNG',()=>void action(()=>savePng(section,'cube-slice')));
  slicePng.dataset.density='slice-png';
  const sliceTools=fields(field('切片轴',axis),field('网格层',index),sliceDat,slicePng);
  const images=fields(button('导出三维图 PNG',()=>void action(async()=>{
    const blob=await view.capture({format:'png',transparent:transparent.checked,scale:2});
    return saveChart({kind:'cube-surface',format:'png',blob});
  })));
  const transparent=input('checkbox');images.append(field('三维图透明背景',transparent));
  const content=el('div','','cube-field-content');
  content.hidden=true;
  const exportNote=el('p','','vout-caption'),fieldSave=tableSaveFeedback({tr,text},exportNote);
  content.append(surfaceTools,meshInfo,canvas,images,sliceTools,exportNote,sliceInfo,section);
  const loadButton=button('读取三维场',()=>void load());
  loadButton.dataset.density='load';loadButton.classList.add('primary');
  const cancelButton=button('取消读取',()=>controller?.abort(Error('已取消读取。')));cancelButton.disabled=true;
  const help=el('p','CHGCAR / CHG 读取首个总电子密度网格，换算为 Å⁻³。CUBE 预览保留文件数值。','density-caption');
  const sourceFields=fields(...file.fields,loadButton,cancelButton);
  body.append(sourceFields,help,density.diff,status,progress,density.report,content);
  const view=mountViewport(canvas,{});
  function sourceFrame() {
    return {atoms:cube.atoms,cell:cube.cell,origin:cube.origin,pbcKnown:[false,false,false],units:'angstrom'};
  }
  function viewport() {
    if (!cube) return;
    const alpha=opacity.valueAsNumber;
    const atoms=cube.atoms.length>7000 ? new Set(cube.atoms.map((_,i)=>i).filter(i=>i%Math.ceil(cube.atoms.length/7000)===0)) : undefined;
    view.update(sourceFrame(),-1,[],{renderMode:'atoms',projection:'orthographic',visible:atoms,
      fieldFaces:mesh?.faces.map(face=>({...face,color:face.value>0 ? plus.value : minus.value,opacity:alpha}))});
  }
  function settings() {
    fieldRange=cubeRange(cube,+dataset.value);
    const peak=Math.max(...fieldRange.map(Math.abs));
    level.value=String(Number((peak*.18 || 1).toPrecision(5)));
    sliceAxis();
    void makeSurface();
  }
  function show(data) {
    fieldSave.reset();
    cube=data;mesh=undefined;content.hidden=false;
    dataset.value='0';status.classList.remove('is-error');
    refreshLabels();
    viewport();view.fit();settings();
  }
  function refreshLabels(){
    if(!cube)return;
    const column=+dataset.value;
    options(dataset,Array.from({length:cube.nFields},(_,i)=>[String(i),cube.datasetIds.length ? tr('轨道 ','Orbital ')+cube.datasetIds[i] : tr('数据列 ','Column ')+(i+1)]));
    if(column<cube.nFields)dataset.value=String(column);
    status.textContent=cube.title+' · '+cube.dimensions.join(' × ')+' · '+cube.atoms.length+tr(' 个原子',' atoms')+
      (cube.unit==='angstrom' ? ' · Å⁻³' : tr(' · 文件原值',' · File values'));
  }
  function relabel(){
    if(!cube)return;
    fieldSave.refresh();
    refreshLabels();drawSlice();density.relabel();
    if(mesh)meshCaption();
  }
  async function reading(task) {
    if (controller) return;
    controller=new AbortController();const {signal}=controller;
    status.classList.remove('is-error');
    loadButton.disabled=true;cancelButton.disabled=false;progress.hidden=false;progress.value=0;
    const locked=[...file.fields,density.diff,density.report,content];
    for(const item of locked)item.inert=true;
    try {await task(signal,(n,total)=>{progress.value=total?n/total:0;});}
    catch(error) {if (!disposed) feedback(text(error.message),true);}
    finally {
      for(const item of locked)item.inert=false;
      controller=undefined;loadButton.disabled=false;cancelButton.disabled=true;progress.hidden=true;
    }
  }
  const receive=(path,signal)=>readVolume(path,signal,(n,total)=>{progress.value=total ? n/total : 0;});
  function invalidate(){
    fieldSave.reset();
    meshVersion++;cube=original=mesh=fieldRange=undefined;sourcePath='';
    content.hidden=true;density.reset();status.textContent='';
  }
  file.path.addEventListener('input',invalidate);
  file.dropdown.addEventListener('change',invalidate);
  async function load(fallback) {
    if(controller)return;
    invalidate();
    const input=file.value() || fallback;
    if (!input || !isVolumeFile(input)) {status.textContent='请选择 CHGCAR、CHG 或 CUBE 文件。';return;}
    await reading(async signal=>{
      const path=resolvePath(input);
      status.textContent='正在读取三维网格…';
      const data=await receive(path,signal);signal.throwIfAborted();
      if (!disposed) {original=data;sourcePath=path;density.reset();show(data);}
    });
  }
  async function makeSurface() {
    if (!cube) return;
    const ticket=++meshVersion;
    const value=level.valueAsNumber;
    if (!(value>0)) {meshInfo.textContent='请输入正的绝对等值面阈值。';return;}
    try {
      const model=cube,fieldIndex=+dataset.value,mode=sign.value;
      meshInfo.textContent='正在构建等值面…';
      await new Promise(resolve=>setTimeout(resolve,0));
      if (disposed || cube!==model || ticket!==meshVersion) return;
      const levels=(mode==='positive' ? [value] : mode==='negative' ? [-value] : [value,-value]);
      mesh=cubeSurface(cube,fieldIndex,levels.map(value=>({value})));
      // Keep the sign beside every triangle so color changes do not remesh the field.
      viewport();
      meshCaption();
    } catch(error) {meshInfo.textContent=text(error.message);}
  }
  function meshCaption(){
      meshInfo.textContent=mesh.faces.length+tr(' 个面片 · 网格显示间隔 ',' faces · Grid stride ')+mesh.stride+tr(' · 原值范围 ',' · Value range ')+
        fieldRange.map(n=>Number(n.toPrecision(6))).join(tr(' 至 ',' to '))+(mesh.faces.length?'':tr(' · 当前阈值没有穿过网格。',' · No crossing at this level.'));
  }
  function sliceAxis() {
    if (!cube) return;
    index.max=String(cube.dimensions[+axis.value]-1);index.value=String(Math.floor(+index.max/2));drawSlice();
  }
  function drawSlice() {
    if (!cube) return;
    const a=+axis.value,n=+index.value,{width,height,values,u,v}=cubeSlice(cube,+dataset.value,a,n);
    const scale=Math.max(1,Math.ceil(Math.max(width,height)/900));
    const w=Math.ceil(width/scale),h=Math.ceil(height/scale);
    section.width=w;section.height=h;
    const ctx=section.getContext('2d'),image=ctx.createImageData(w,h);
    const max=Math.max(...fieldRange.map(Math.abs)) || 1;
    const color=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
    const pos=color(plus.value),neg=color(minus.value);
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const value=values[y*scale*width+x*scale],target=value>=0 ? pos : neg,weight=Math.min(1,Math.abs(value)/max);
      const i=((h-1-y)*w+x)*4;
      for (let k=0;k<3;k++) image.data[i+k]=Math.round(242+(target[k]-242)*weight);
      image.data[i+3]=255;
    }
    ctx.putImageData(image,0,0);
    sliceInfo.textContent=tr('第 ','Layer ')+(n+1)+' / '+(Number(index.max)+1)+' · '+['a','b','c'][u]+' / '+['a','b','c'][v]+
      ' · '+width+' × '+height+tr(' 采样点。DAT 包含实际笛卡尔坐标。',' samples. The DAT includes Cartesian coordinates.');
  }
  async function action(job) {
    if (cube && !disposed) return fieldSave.write(job);
  }
  async function savePng(canvas,kind) {
    return saveChart({kind,format:'png',blob:await canvasPng(canvas),width:canvas.width,height:canvas.height});
  }
  async function exportSlice() {
    const a=+axis.value,n=+index.value,{width,height,values,u,v}=cubeSlice(cube,+dataset.value,a,n);
    if (width*height>400000) throw Error('切片点数超过 40 万，可导出 PNG 或使用降采样 CUBE。');
    const rows=['# '+cube.title.replace(/[\t\r\n]/g,' ')+' · grid_layer '+(n+1)+(cube.unit==='angstrom'?' · electron_density_A^-3':' · original scalar values'),'i\tj\tx_A\ty_A\tz_A\tvalue'];
    for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
      const ids=[];ids[a]=n;ids[u]=x;ids[v]=y;
      rows.push([x+1,y+1,...cubePoint(cube,ids).map(n=>n.toPrecision(11)),values[y*width+x]].join('\t'));
    }
    return saveDat('cube-slice',rows.join('\n')+'\n');
  }
  dataset.onchange=settings;axis.onchange=sliceAxis;index.oninput=()=>{
    if (!sliceRequest) sliceRequest=doc.defaultView.requestAnimationFrame(()=>{sliceRequest=0;drawSlice();});
  };
  for(const input of [dataset,axis,index,level,opacity,sign,plus,minus,transparent]){
    input.addEventListener('input',fieldSave.edited);
    input.addEventListener('change',fieldSave.edited);
  }
  opacity.oninput=viewport;
  for (const color of [plus,minus]) color.oninput=()=>{viewport();drawSlice();};
  doc.defaultView.addEventListener('rdt-language-change',relabel);
  const close=open(()=>{disposed=true;fieldSave.reset();density.reset();doc.defaultView.removeEventListener('rdt-language-change',relabel);controller?.abort();view.dispose();if (sliceRequest) doc.defaultView.cancelAnimationFrame(sliceRequest);});
  if (initial) {file.dropdown.value=initial;void load(initial);}
  return close;
}
