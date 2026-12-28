import {cvHistogram,matchColvarFrame,parseColvar,parseCp2kHills,reconstructCp2kFes} from './cp2k-metadynamics.mjs';
import {canvasPng,scientificDialog} from './scientific-tools-ui.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {bindCp2kBrush} from './cp2k-analysis-state.mjs';

const fmt=n=>Number.isFinite(n) ? Number(n.toPrecision(8)) : '—';
const safe=value=>String(value).replace(/[\r\n\t]/g,' ');
// A project name can itself contain HILLS or COLVAR. Use the last file marker.
function channel(name) {
  const lower=name.toLowerCase(),cv=lower.lastIndexOf('colvar'),hills=lower.lastIndexOf('hills');
  return cv>hills ? 'cv' : hills>cv ? 'hills' : lower.endsWith('.metadynlog') ? 'unknown' : '';
}

function paintTable(canvas,map,xlabel,ylabel) {
  const ctx=canvas.getContext('2d'),w=canvas.width=760,h=canvas.height=475;
  const left=88,top=22,width=w-left-95,height=h-top-72;
  let high=0;
  for (const value of map.values) high=Math.max(high,value);
  const color=value=>{
    const t=Math.max(0,Math.min(1,value/(high || 1)));
    return 'rgb('+[Math.round(248-224*t),Math.round(250-157*t),Math.round(254-45*t)].join(',')+')';
  };
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);
  const n=map.bins;
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    ctx.fillStyle=color(map.values[y*n+x]);
    ctx.fillRect(left+x*width/n,top+(n-1-y)*height/n,width/n+.5,height/n+.5);
  }
  for (let i=0;i<60;i++) {
    ctx.fillStyle=color(high*i/59);
    ctx.fillRect(left+width+17,top+(59-i)*height/60,13,height/60+.5);
  }
  ctx.strokeStyle='#627a91';ctx.strokeRect(left,top,width,height);
  ctx.fillStyle='#23384f';ctx.font='13px system-ui';
  for (let i=0;i<=4;i++) {
    const tick=range=>fmt(range[0]+(range[1]-range[0])*i/4);
    ctx.textAlign='center';ctx.fillText(tick(map.xr),left+width*i/4,top+height+20);
    ctx.textAlign='right';ctx.fillText(tick(map.yr),left-7,top+height-height*i/4+4);
  }
  ctx.textAlign='left';ctx.fillText(fmt(high),left+width+35,top+5);ctx.fillText('0',left+width+35,top+height);
  ctx.textAlign='center';ctx.fillText(xlabel,left+width/2,h-12);
  ctx.save();ctx.translate(16,top+height/2);ctx.rotate(-Math.PI/2);ctx.fillText(ylabel,0,0);ctx.restore();
}

export function openCp2kMetadynamics(parent,{entries,initial,readText,readTrajectory,openFrame,saveDat,saveChart}) {
  const {win,el,input,fields,button,field,body,status,options,select,fileControl,open}=scientificDialog(parent,'CP2K 增强采样与自由能');
  const tr=(zh,en)=>win.rdtLocale?.language==='en' ? en : zh;
  const cvFile=fileControl(entries,'COLVAR 数据文件',item=>['cv','unknown'].includes(channel(item.name)));
  const trajFile=fileControl(entries,'坐标轨迹',item=>/\.xyz$/i.test(item.name));
  const hillsFile=fileControl(entries,'原生 CP2K HILLS',item=>['hills','unknown'].includes(channel(item.name)));
  function additional(kind) {
    const node=select(entries.filter(item=>channel(item.name)===kind && /\.metadynlog$/i.test(item.name)).map(item=>[item.path,item.name]));
    node.multiple=true;node.size=3;
    return node;
  }
  const moreCv=additional('cv'),moreHills=additional('hills');
  async function readParts(file,extra) {
    const names=[...new Set([file.value(),...[...extra.selectedOptions].map(option=>option.value)].filter(Boolean))];
    if (!names.length || names.length>300) throw Error('请选择 1–300 份同一算例的输出文件。');
    names.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const parts=[];
    let size=0;
    for (const name of names) {
      if (disposed) throw Error('分析面板已关闭。');
      const content=(await readText(name)).trimEnd();
      size+=content.length;
      if (size>32_000_000) throw Error('合计输入超过 3200 万字符，请缩小范围。');
      parts.push(content);
    }
    return {source:names.join(' | '),text:parts.join('\n')+'\n'};
  }
  const mode=select([['cp2k','CP2K 原生'],['cp2k-extended','CP2K 扩展拉格朗日'],['plumed','PLUMED（有 FIELDS）']]);
  const count=input('number',{min:1,max:12,step:1,value:1});
  const clock=select([['ps','ps'],['fs','fs']]);
  const x=select(),y=select(),unitX=input('text',{placeholder:'原始单位，例 bohr / rad'}),unitY=input('text',{placeholder:'原始单位'});
  const sample=input('range',{min:0,max:0,value:0}),cvRead=button('读取 COLVAR',()=>void loadCv());
  const link=button('在工作台定位匹配帧',()=>void locate());
  const cvDat=button('导出 COLVAR DAT',()=>void writeCv(false));
  const histDat=button('导出二维分布 DAT',()=>void writeCv(true));
  const histPng=button('导出二维分布 PNG',()=>void image(heat,'colvar-density'));
  const curve=el('canvas','','vout-plot'),heat=el('canvas','','cube-section');
  curve.setAttribute('aria-label','集体变量时间曲线');heat.setAttribute('aria-label','集体变量二维采样分布');
  const cvArea=el('details','','vout-panel'),formats=el('p','','vout-caption');
  const cvInfo=el('p','','vout-caption');
  cvArea.open=true;cvArea.append(el('summary','COLVAR 时间与采样分布'),fields(...cvFile.fields,field('追加分文件（可多选）',moreCv),
    field('列布局',mode),field('CV 个数',count),
    field('PLUMED 时间单位',clock),cvRead),formats,fields(field('横向 CV',x),field('CV X 单位',unitX),field('纵向 CV',y),
    field('CV Y 单位',unitY),field('选中样本',sample)),cvInfo,curve,heat,
    fields(...trajFile.fields,link,cvDat,histDat,histPng));
  const method=select([['well-tempered','Well-tempered · DELTA_T'],['wt-gamma','Well-tempered · WTGAMMA'],['standard','普通 MetaD']]);
  const dims=select([['1','一维'],['2','二维']]);
  const t=input('number',{step:'any',min:0,value:300}),dt=input('number',{step:'any',min:0,placeholder:'输入文件 DELTA_T'});
  const gamma=input('number',{min:1,step:'any',placeholder:'γ > 1'});
  const period1=input('number',{value:0,min:0,step:'any'}),period2=input('number',{value:0,min:0,step:'any'});
  const grid=input('number',{value:80,min:5,max:200,step:1});
  const confirm=input('checkbox'),freeArea=el('details','','vout-panel');
  const fesLine=el('canvas','','vout-plot'),fesHeat=el('canvas','','cube-section'),fesInfo=el('p','','vout-caption');
  fesLine.setAttribute('aria-label','一维自由能估算');fesHeat.setAttribute('aria-label','二维自由能估算');
  const doFes=button('读取 HILLS 并重建',()=>void calculate());
  const exportFes=button('导出自由能 DAT',()=>void writeFes()),exportFesImage=button('导出自由能 PNG',()=>void image(fes?.yr ? fesHeat : fesLine,'cp2k-fes'));
  const scaling=el('details','','vout-caption');
  scaling.append(el('summary','如何从 HILLS 还原偏置？'),
    el('p','原生 HILLS 已按自由能标度写入。普通 MetaD 直接累加为偏置。良温 MetaD 按固定温度参数将总和除以 1 + T/ΔT 或 γ/(γ − 1)，请勿混合不同参数的运行段。'),
    el('p','T 取模拟设定温度。HILLS 中的舍入会累积，重建偏置与 COLVAR 末位可能不同。'));
  fesInfo.setAttribute('role','status');
  freeArea.append(el('summary','原生 MetaD 自由能估算'),
    el('p','单 walker、完整连续的原生 CP2K HILLS。CV、宽度和周期使用文件原始单位，输出能量为 eV。','vout-caption'),
    fields(...hillsFile.fields,field('追加 HILLS 分文件（可多选）',moreHills),field('采样方法',method),field('CV 维度',dims),field('体系温度（K）',t),
      field('偏置温升 DELTA_T（K）',dt),field('偏置因子 WTGAMMA',gamma),field('CV 1 周期（0 为非周期）',period1),field('CV 2 周期（0 为非周期）',period2),
      field('每轴网格点数',grid)),scaling,fields(field('已确认历史完整、无截断高斯 / 慢增长 / 外加墙势',confirm),
      doFes,exportFes,exportFesImage),fesInfo,fesLine,fesHeat);
  body.append(status,cvArea,freeArea);
  let dataset,cvSource='',drawing,hist,fes,fesSource='',fesSettings,disposed=false,cvVersion=0,fesVersion=0,locating=false;
  const names=()=>[dataset?.names[+x.value],dataset?.names[+y.value]];
  const cvLabel=i=>names()[i]+((i ? unitY : unitX).value.trim() ? '（'+(i ? unitY : unitX).value.trim()+'）' : '');
  const observers=new win.ResizeObserver(()=>{drawCv();drawFes();});
  observers.observe(curve);observers.observe(fesLine);
  function formatsHelp() {
    formats.textContent=mode.value==='plumed' ? '按 FIELDS 读取，请确认轨迹和 PLUMED 的时间单位。' :
      'CP2K 原生第一列为 fs。请确认 CV 个数和是否启用扩展拉格朗日。';
    count.disabled=mode.value==='plumed';clock.disabled=mode.value!=='plumed';
  }
  formatsHelp();
  function drawCv() {
    if (!dataset) return;
    const selected=dataset.rows[+sample.value],first=+x.value,second=y.value==='' ? undefined : +y.value;
    const columns=Number.isInteger(second) && second!==first ? [first,second] : [first];
    drawing=paintOutcarPlot(curve,{rows:dataset.rows,axis:{label:'时间（fs）',value:row=>row.time},
      curves:columns.map((key,i)=>({unit:columns.length===1 ? cvLabel(0) : '原始 CV 值',color:plotColors[i],value:row=>row.values[key]})),
      active:selected?.time,breakBefore:row=>row.breakBefore});
    cvInfo.textContent='时间 '+fmt(selected?.time)+' fs · '+columns.map((key,i)=>cvLabel(i)+' '+fmt(selected?.values[key])).join(' · ');
    link.disabled=locating || !selected || !openFrame;
  }
  function plotCv() {
    hist=undefined;
    sample.disabled=cvDat.disabled=curve.hidden=!dataset;
    histDat.disabled=histPng.disabled=heat.hidden=!dataset || y.value==='' || +y.value===+x.value;
    if (!dataset) {drawing=undefined;cvInfo.textContent='';link.disabled=true;return;}
    drawCv();
    if (!heat.hidden) {
      hist=cvHistogram(dataset.rows,+x.value,+y.value);paintTable(heat,hist,cvLabel(0),cvLabel(1));
    }
  }
  async function loadCv() {
    if (!cvFile.value() && !moreCv.selectedOptions.length) {status.textContent='请选择 COLVAR 文件。';return;}
    cvRead.disabled=true;dataset=undefined;plotCv();
    const version=++cvVersion;
    status.textContent='正在读取 COLVAR…';
    try {
      const settings={mode:mode.value,count:count.valueAsNumber,clock:clock.value};
      const {text,source}=await readParts(cvFile,moreCv);
      const data=parseColvar(text,settings);
      if (disposed || version!==cvVersion) return;
      cvSource=source;dataset=data;
      const items=dataset.names.map((name,i)=>[String(i),name]);
      options(x,items);options(y,[['','无'],...items]);
      y.value=items.length>1 ? '1' : '';sample.max=String(dataset.rows.length-1);sample.value='0';
      plotCv();status.textContent=dataset.rows.length+' 条样本 · '+dataset.names.length+' 个可选列。二维图表示观测计数。';
    } catch(error) {if (!disposed && version===cvVersion) status.textContent=error.message;}
    finally {cvRead.disabled=false;}
  }
  async function locate() {
    const target=trajFile.value(),item=dataset?.rows[+sample.value],version=cvVersion;
    if (!target || !Number.isFinite(item?.time)) {status.textContent='请选择坐标轨迹与样本。';return;}
    const current=()=>!disposed && cvVersion===version && dataset?.rows[+sample.value]===item && trajFile.value()===target;
    locating=link.disabled=true;
    let source;
    try {
      source=await readTrajectory(target);
      if (current()) await openFrame(source.path,matchColvarFrame(source.data.runs,item.time));
    } catch(error) {if (current()) status.textContent=error.message;}
    finally {source?.close();locating=false;if (!disposed) drawCv();}
  }
  async function writeCv(asHistogram) {
    if (!dataset || asHistogram && !hist) return;
    const rows=['# '+safe(cvSource),'# '+cvLabel(0)+(hist ? ' | '+cvLabel(1) : '')];
    if (asHistogram) {
      rows.push('cv_x_bin_center\tcv_y_bin_center\tcount');
      const n=hist.bins;
      for (let j=0;j<n;j++) for (let i=0;i<n;i++) rows.push([
        hist.xr[0]+(hist.xr[1]-hist.xr[0])*(i+.5)/n,hist.yr[0]+(hist.yr[1]-hist.yr[0])*(j+.5)/n,hist.values[j*n+i]].join('\t'));
    } else {
      rows.push(['time_fs',...dataset.names,'new_segment'].join('\t'));
      for (const row of dataset.rows) rows.push([row.time,...row.values,Number(Boolean(row.breakBefore))].join('\t'));
    }
    try {await saveDat(asHistogram ? 'colvar-distribution' : 'colvar',rows.join('\n')+'\n');}
    catch(error) {if (!disposed) status.textContent=error.message;}
  }
  function drawFes() {
    fesLine.hidden=!fes || Boolean(fes.yr);fesHeat.hidden=!fes?.yr;
    exportFes.disabled=exportFesImage.disabled=!fes;
    if (!fes) return;
    if (fes.yr) paintTable(fesHeat,fes,'CV 1（原始单位）','CV 2（原始单位）');
    else paintOutcarPlot(fesLine,{rows:fes.rows,axis:{label:'CV 1（原始单位）',value:row=>row.coords[0]},
      curves:[{unit:'相对自由能（eV）',color:plotColors[0],value:row=>row.fes},
        {unit:'相对自由能（eV）',color:plotColors[1],value:row=>row.early}]});
  }
  function showFesFields() {
    for (const [control,show] of [[t,method.value==='well-tempered'],[dt,method.value==='well-tempered'],
      [gamma,method.value==='wt-gamma'],[period2,dims.value==='2']]) {
      control.parentElement.hidden=!show;
      control.disabled=!show;
    }
  }
  function describeFes() {
    if (!fes) return;
    const rms=fes.compared ? tr('重叠点 '+fes.compared+' 个，RMS 差 ','Overlap at '+fes.compared+' points, RMS difference ')+fmt(fes.rms)+' eV' :
      tr('重叠覆盖不足','Insufficient overlap');
    fesInfo.textContent=tr(fes.nHills+' 个高斯 · '+fes.rows.length+' 个网格点 · 偏置 = 高斯和 ÷ ',
      fes.nHills+' hills · '+fes.rows.length+' grid points · Bias = hill sum ÷ ')+fmt(fes.biasToFes)+' · '+rms+
      (fes.yr ? '' : tr('。蓝色为全历史，橙色为前半段。','. Blue shows the full history, orange the first half.'))+
      tr(' 仅供观察收敛趋势。',' Use only to assess convergence trends.');
  }
  async function calculate() {
    if ((!hillsFile.value() && !moreHills.selectedOptions.length) || !confirm.checked) {
      fesInfo.textContent='请选择原生 HILLS，并核对适用条件。';return;
    }
    doFes.disabled=true;fes=undefined;drawFes();fesInfo.textContent='正在读取 HILLS 与重建网格…';
    const version=++fesVersion;
    const dimensions=+dims.value;
    const settings={mode:method.value==='standard' ? 'standard' : 'well-tempered',
      ...(method.value==='well-tempered' ? {temperature:t.valueAsNumber,deltaTemperature:dt.valueAsNumber} :
        method.value==='wt-gamma' ? {wtGamma:gamma.valueAsNumber} : {}),
      periods:[period1.valueAsNumber,...(dimensions===2 ? [period2.valueAsNumber] : [])],counts:grid.valueAsNumber};
    try {
      const {text,source}=await readParts(hillsFile,moreHills);
      const hills=parseCp2kHills(text,dimensions);
      if (disposed || version!==fesVersion) return;
      fes=reconstructCp2kFes(hills,settings);fesSource=source;fesSettings=settings;
      drawFes();describeFes();
    } catch(error) {if (!disposed && version===fesVersion) fesInfo.textContent=error.message;}
    finally {doFes.disabled=false;}
  }
  async function writeFes() {
    if (!fes) return;
    const dimensions=fes.yr ? 2 : 1;
    const params=fesSettings.mode==='standard' ? 'standard' : fesSettings.wtGamma!==undefined ?
      'WTGAMMA='+fesSettings.wtGamma : 'T_K='+fesSettings.temperature+' DELTA_T_K='+fesSettings.deltaTemperature;
    const lines=['# '+safe(fesSource)+' · '+fesSettings.mode+' · '+fes.nHills+' hills',
      '# CV native units, periods '+fesSettings.periods.join(' ')+' · '+params,
      '# CP2K native HILLS · relative FES = max(hill sum) - hill sum · bias = hill sum / '+fes.biasToFes,
      '# Constant bias parameters assumed. Printed hill precision limits agreement with COLVAR.',
      ['cv1',...(dimensions===2 ? ['cv2'] : []),'relative_fes_eV','first_half_relative_fes_eV','bias_eV','hills_within_2sigma','native_hill_sum_eV'].join('\t'),
      ...fes.rows.map(row=>[...row.coords,row.fes,row.early,row.bias,row.support,row.hillSum].join('\t')),''];
    try {await saveDat('cp2k-fes',lines.join('\n'));}
    catch(error) {if (!disposed) fesInfo.textContent=error.message;}
  }
  async function image(canvas,kind) {
    if (canvas.hidden) return;
    try {await saveChart({kind,format:'png',blob:await canvasPng(canvas),width:canvas.width,height:canvas.height});}
    catch(error) {if (!disposed) status.textContent=error.message;}
  }
  for (const node of [x,y,unitX,unitY]) node.addEventListener('change',plotCv);
  function invalidateCv() {
    cvVersion++;dataset=undefined;formatsHelp();plotCv();
    status.textContent='COLVAR 输入已更改，请重新读取。';
  }
  for (const node of [mode,count,clock,cvFile.path,cvFile.dropdown,moreCv]) {
    node.addEventListener('change',invalidateCv);
    node.addEventListener('input',invalidateCv);
  }
  sample.oninput=drawCv;
  bindCp2kBrush(curve,()=>drawing,time=>{
    if (!dataset) return;
    const best=dataset.rows.reduce((left,row)=>Math.abs(row.time-time)<Math.abs(left.time-time) ? row : left);
    sample.value=String(dataset.rows.indexOf(best));drawCv();
  },()=>{},()=>{});
  function invalidateFes() {
    fesVersion++;fes=undefined;showFesFields();drawFes();fesInfo.textContent='设置已更改，可重新计算。';
  }
  for (const node of [method,dims,t,dt,gamma,period1,period2,grid,confirm,hillsFile.path,hillsFile.dropdown,moreHills]) {
    node.addEventListener('change',invalidateFes);
    node.addEventListener('input',invalidateFes);
  }
  showFesFields();
  win.addEventListener('rdt-language-change',describeFes);
  const close=open(()=>{disposed=true;observers.disconnect();win.removeEventListener('rdt-language-change',describeFes);});
  plotCv();drawFes();
  if (initial) {
    if (channel(initial.split(/[\\/]/).at(-1))==='hills') {
      hillsFile.path.value=initial;freeArea.open=true;cvArea.open=false;
    } else cvFile.path.value=initial;
  }
  return close;
}
