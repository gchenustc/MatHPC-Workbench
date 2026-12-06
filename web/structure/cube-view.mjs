import {cubePoint,cubeRange,cubeSlice,cubeSurface,differenceCube} from './cube-field.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {canvasPng,scientificDialog} from './scientific-tools-ui.mjs';

export function openCubeView(parent,{entries,initial,readVolume,saveDat,saveChart}) {
  const {doc,el,input,fields,button,field,body,status,options,select,fileControl,open}=scientificDialog(parent,'电子密度与轨道 CUBE');
  const isCube=item=>/\.(?:cube|cub)$/i.test(item.name);
  const file=fileControl(entries,'CUBE 文件',isCube);
  const fragmentB=fileControl(entries,'片段 B',isCube),fragmentC=fileControl(entries,'片段 C',isCube);
  const difference=el('details','','vout-panel');
  const agree=input('checkbox');
  difference.append(el('summary','差分电荷密度 A − B − C'),
    el('p','A 为完整体系。B 和 C 应分别使用相同网格、原点、坐标系及密度单位。','vout-caption'),
    fields(...fragmentB.fields,...fragmentC.fields,field('已确认三个文件采用相同密度单位',agree),button('计算差分',()=>void calcDifference())));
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
  const sliceTools=fields(field('切片轴',axis),field('网格层',index),button('导出切片 DAT',()=>void action(exportSlice)),
    button('导出切片 PNG',()=>void action(()=>savePng(section,'cube-slice'))));
  const images=fields(button('导出三维图 PNG',()=>void action(async()=>{
    const blob=await view.capture({format:'png',transparent:transparent.checked,scale:2});
    return saveChart({kind:'cube-surface',format:'png',blob});
  })));
  const transparent=input('checkbox');images.append(field('三维图透明背景',transparent));
  const content=el('div','','cube-field-content');
  content.hidden=true;
  content.append(surfaceTools,meshInfo,canvas,images,sliceTools,sliceInfo,section);
  const loadButton=button('读取 CUBE',()=>void load());
  const cancelButton=button('取消读取',()=>controller?.abort(Error('已取消读取。')));cancelButton.disabled=true;
  body.append(fields(...file.fields,loadButton,cancelButton),difference,status,progress,content);
  let cube,original,sourcePath='',fieldRange,mesh,controller,disposed=false,meshVersion=0,sliceRequest=0;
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
    cube=data;mesh=undefined;content.hidden=false;
    options(dataset,Array.from({length:cube.nFields},(_,i)=>[String(i),cube.datasetIds.length ? '轨道 '+cube.datasetIds[i] : '数据列 '+(i+1)]));
    status.textContent=cube.title+' · '+cube.dimensions.join(' × ')+' 网格 · '+cube.atoms.length+' 个原子 · 网格标量保留文件数值。';
    viewport();view.fit();settings();
  }
  async function reading(task) {
    if (controller) return;
    controller=new AbortController();const {signal}=controller;
    loadButton.disabled=true;cancelButton.disabled=false;progress.hidden=false;progress.value=0;
    try {await task(signal);}
    catch(error) {if (!disposed) status.textContent=error.message;}
    finally {controller=undefined;loadButton.disabled=false;cancelButton.disabled=true;progress.hidden=true;}
  }
  const receive=(path,signal)=>readVolume(path,signal,(n,total)=>{progress.value=total ? n/total : 0;});
  async function load(fallback) {
    const path=file.value() || fallback;
    if (!path) {status.textContent='请选择 CUBE 文件。';return;}
    await reading(async signal=>{
      status.textContent='正在读取 CUBE 的网格…';
      const data=await receive(path,signal);signal.throwIfAborted();
      if (!disposed) {original=data;sourcePath=path;show(data);}
    });
  }
  async function calcDifference() {
    if (!original || !agree.checked || !fragmentB.value() || !fragmentC.value()) {
      status.textContent='请先读取 A，选择 B、C 并确认密度单位。';return;
    }
    if (original.values.length>6_000_000) {status.textContent='差分预览最多支持 600 万网格点。';return;}
    await reading(async signal=>{
      const pathB=fragmentB.value(),pathC=fragmentC.value();
      status.textContent='正在核对片段 B、C 的网格…';
      const b=await receive(pathB,signal),c=await receive(pathC,signal);
      signal.throwIfAborted();
      if (!disposed) show({...differenceCube(original,b,c),title:'差分 '+[sourcePath,pathB,pathC].map(path=>path.split('/').at(-1)).join(' − ')});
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
      meshInfo.textContent=mesh.faces.length+' 个面片 · 网格显示间隔 '+mesh.stride+' · 原值范围 '+fieldRange.map(n=>Number(n.toPrecision(6))).join(' 至 ')+
        (mesh.faces.length ? '' : ' · 当前阈值没有穿过网格。');
    } catch(error) {meshInfo.textContent=error.message;}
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
    sliceInfo.textContent='第 '+(n+1)+' / '+(Number(index.max)+1)+' 层 · '+['a','b','c'][u]+' / '+['a','b','c'][v]+
      ' 网格平面 · '+width+' × '+height+' 采样点。DAT 包含实际笛卡尔坐标。';
  }
  async function action(job) {
    try {if (cube && !disposed) await job();}
    catch(error) {if (!disposed) status.textContent=error.message;}
  }
  async function savePng(canvas,kind) {
    return saveChart({kind,format:'png',blob:await canvasPng(canvas),width:canvas.width,height:canvas.height});
  }
  async function exportSlice() {
    const a=+axis.value,n=+index.value,{width,height,values,u,v}=cubeSlice(cube,+dataset.value,a,n);
    if (width*height>400000) throw Error('切片点数超过 40 万，可导出 PNG 或使用降采样 CUBE。');
    const rows=['# '+cube.title.replace(/[\t\r\n]/g,' ')+' · grid_layer '+(n+1)+' · original scalar values','i\tj\tx_A\ty_A\tz_A\tvalue'];
    for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
      const ids=[];ids[a]=n;ids[u]=x;ids[v]=y;
      rows.push([x+1,y+1,...cubePoint(cube,ids).map(n=>n.toPrecision(11)),values[y*width+x]].join('\t'));
    }
    await saveDat('cube-slice',rows.join('\n')+'\n');
  }
  dataset.onchange=settings;axis.onchange=sliceAxis;index.oninput=()=>{
    if (!sliceRequest) sliceRequest=doc.defaultView.requestAnimationFrame(()=>{sliceRequest=0;drawSlice();});
  };
  opacity.oninput=viewport;
  for (const color of [plus,minus]) color.oninput=()=>{viewport();drawSlice();};
  const close=open(()=>{disposed=true;controller?.abort();view.dispose();if (sliceRequest) doc.defaultView.cancelAnimationFrame(sliceRequest);});
  if (initial) {file.dropdown.value=initial;void load(initial);}
  return close;
}
