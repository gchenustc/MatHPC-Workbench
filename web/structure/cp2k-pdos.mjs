import {hartreeEv} from './cp2k-neb.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {mountCp2kBands} from './cp2k-band-view.mjs';

const num=word=>word==null || word==='' ? NaN : Number(word.replace(/[dD]/,'e'));
const header=/^#\s*Projected DOS for (.+?)\s+at iteration step\s+i\s*=\s*(\d+)\s*,\s*E\(Fermi\)\s*=\s*(\S+)\s+a\.u\./i;
export function parseCp2kPdos(text,name='') {
  const blocks=[],spin=/[-_](ALPHA|BETA)(?:[-_.]|$)/i.exec(name)?.[1].toUpperCase();
  let block;
  for (const raw of text.split(/\r\n|\n|\r/)) {
    const line=raw.trim();
    if (!line) continue;
    const match=header.exec(line);
    if (match) {
      block={label:match[1].replace(/^atomic kind\s+/i,''),iteration:Number(match[2]),fermi:num(match[3]),spin,rows:[],orbitals:[]};
      blocks.push(block);continue;
    }
    if (!block) continue;
    if (line.startsWith('#')) {
      const columns=/Eigenvalue\s+\[a\.u\.\]\s+Occupation\s+(.+)/i.exec(line);
      if (columns) block.orbitals=columns[1].trim().split(/\s+/);
      continue;
    }
    const [mo,energy,occupation,...weights]=line.split(/\s+/).map(num);
    if (Number.isSafeInteger(mo) && mo>(block.rows.at(-1)?.mo ?? 0) && [energy,occupation,...weights].every(Number.isFinite) &&
        weights.length===block.orbitals.length && weights.length)
      block.rows.push({mo,energy,occupation,weights});
    else block.invalid=true;
  }
  const valid=blocks.filter(block=>!block.invalid && block.rows.length && Number.isFinite(block.fermi));
  if (!valid.length) throw Error('没有读到带轨道列和费米能量的 CP2K 9.1 PDOS 数据。');
  valid.dropped=blocks.length-valid.length;
  return valid;
}

export function cp2kPdosCurves(traces,{sigma=.15,reference='fermi',min,max,step,preferredStep=.025}={}) {
  const normalization=1/(sigma*Math.sqrt(2*Math.PI));
  // Both plots use automatic spacing. With h <= sigma/4, the nearest sample
  // to an in-range Gaussian peak retains at least exp(-1/128) of its height.
  const automatic=step===undefined;
  if (automatic) step=Math.min(preferredStep,sigma/4);
  if (![sigma,step,min,max,normalization].every(Number.isFinite) || sigma<=0 || step<=0 ||
      max<=min || min+step===min || max-step===max)
    throw Error('请检查展宽、能量区间与步长。每条曲线最多 4001 个采样点。');
  const ratio=(max-min)/step;
  // Fit both endpoints, allowing for tiny cancellation after shifting by EF.
  const intervals=automatic ? Math.max(1,Math.ceil(ratio-1e-9)) : Math.floor(ratio);
  if (intervals>4000 || !automatic && ratio>4000) {
    if (automatic && step===sigma/4) throw Error('按不超过 σ/4 的步长采样将超过 4001 个点。请缩小能量区间或增大高斯 σ。');
    throw Error('请检查展宽、能量区间与步长。每条曲线最多 4001 个采样点。');
  }
  if (automatic) step=(max-min)/intervals;
  if (traces.reduce((n,trace)=>n+trace.block.rows.length,0)>2_000_000) throw Error('选定本征态过多，请缩小投影选择。');
  const grid=Array.from({length:intervals+1},(_,i)=>({ev:automatic && i===intervals ? max : min+i*step}));
  let operations=0;
  for (const [series,trace] of traces.entries()) {
    const {block,indices}=trace, key='dos'+series;
    for (const row of grid) row[key]=0;
    for (const {energy,weights} of block.rows) {
      const center=(energy-(reference==='fermi' ? block.fermi : 0))*hartreeEv;
      const weight=indices.reduce((total,i)=>total+weights[i],0)*normalization;
      const start=Math.max(0,Math.ceil((center-6*sigma-min)/step));
      const end=Math.min(grid.length-1,Math.floor((center+6*sigma-min)/step));
      // An explicitly requested coarse grid must not erase a whole in-window state.
      if (start>end && center>=min && center<=max && weight!==0)
        throw Error('请检查展宽、能量区间与步长。每条曲线最多 4001 个采样点。');
      operations+=Math.max(0,end-start+1);
      if (operations>18_000_000) throw Error('本次投影计算量过大，请增大绘图步长或缩小能量区间。');
      for (let i=start;i<=end;i++) grid[i][key]+=weight*Math.exp(-.5*((grid[i].ev-center)/sigma)**2);
    }
  }
  return grid;
}

export function openCp2kPdos(parent,{entries,readText,saveDat,saveChart,initial,initialBand}) {
  const doc=parent.ownerDocument, win=doc.defaultView;
  const el=(tag,text='',className='')=>Object.assign(doc.createElement(tag),{textContent:text,className});
  const button=(text,fn,className='')=>{
    const node=Object.assign(el('button',text,className),{type:'button'});node.addEventListener('click',fn);return node;
  };
  const label=(name,node)=>{const field=el('label','','vout-field');field.append(el('span',name),node);return field;};
  function options(node,items) {node.replaceChildren(...items.map(([value,text])=>Object.assign(el('option',text),{value})));}
  const dialog=el('dialog','','cp2k-builder cp2k-project-dialog');
  const header=el('header','','cp2k-builder-header');
  header.append(el('h2','CP2K 投影态密度'),button('关闭',()=>dialog.close()));
  const files=el('select');
  options(files,[['','选择同目录 PDOS'],...entries.filter(item=>/\.pdos$/i.test(item.name)).map(item=>[item.path,item.name])]);
  if (initial) files.value=initial;
  const source=Object.assign(el('input'),{placeholder:'文件名或服务器绝对路径'});
  const section=el('select'), orbital=el('select'), spin=el('select'), reference=el('select');
  options(spin,[['','按文件名 / 未声明'],['ALPHA','α'],['BETA','β'],['NONE','自旋未分辨']]);
  options(reference,[['fermi','各自的 E−EF'],['absolute','文件的本征值参考']]);
  const sigma=Object.assign(el('input'),{type:'number',step:'any',value:'.15'});
  const lower=Object.assign(el('input'),{type:'number',step:'any',value:'-10'});
  const upper=Object.assign(el('input'),{type:'number',step:'any',value:'10'});
  const status=el('p','','vout-status'), legend=el('div','','vout-legend');
  const canvas=el('canvas','','vout-plot');
  canvas.setAttribute('aria-label','CP2K 轨道投影态密度曲线');
  const pane=el('div','','cp2k-project-pane is-active');
  const controls=el('div','','vout-actions'), settings=el('div','','vout-actions');
  let blocks=[],loadedPath='',traces=[],points=[],pending=false,disposed=false,loadVersion=0,applied;
  const loadBtn=button('读取 PDOS',()=>void load(),'primary');
  const addBtn=button('加入比较',add);
  const exportBtn=button('导出 DAT',()=>void download());
  const band=mountCp2kBands({doc,entries,readText,saveDat,saveChart,initial:initialBand,
    getPdos:()=>({traces,sigma:sigma.valueAsNumber}),broaden:cp2kPdosCurves});
  controls.append(label('PDOS 文件',files),label('指定路径（可选）',source),loadBtn,label('投影和迭代块',section),
    label('轨道',orbital),label('自旋标记',spin),addBtn);
  settings.append(label('能量参考',reference),label('高斯 σ（eV）',sigma),label('最小能量（eV）',lower),label('最大能量（eV）',upper),
    button('更新绘图',compute),exportBtn);
  pane.append(controls,settings,status,legend,canvas,band.panel);
  dialog.append(header,pane);parent.append(dialog);
  const observer=new win.ResizeObserver(draw);observer.observe(canvas);
  function selectBlock() {
    const block=blocks[+section.value];
    orbital.disabled=spin.disabled=addBtn.disabled=!block;
    if (!block) {options(orbital,[]);spin.value='';return;}
    const items=[['all','全部轨道']];
    const total=new Set(block.orbitals.filter(name=>name.length>1).map(name=>name[0]));
    for (const axis of total) if (block.orbitals.filter(name=>name.startsWith(axis)).length>1) items.push(['shell:'+axis,axis+' 壳层合计']);
    options(orbital,[...items,...block.orbitals.map((name,i)=>[String(i),name])]);
    spin.value=block.spin ?? '';
  }
  function clearSource() {
    loadVersion++;
    blocks=[];loadedPath='';
    options(section,[]);section.disabled=true;selectBlock();
  }
  async function load() {
    if (pending) return;
    const target=source.value.trim() || files.value;
    clearSource();
    if (!target) {status.textContent='请选择 PDOS 文件。';return;}
    const version=loadVersion;
    pending=true;loadBtn.disabled=addBtn.disabled=true;status.textContent='正在读取投影态密度…';
    try {
      const content=await readText(target);
      if (disposed || version!==loadVersion) return;
      blocks=parseCp2kPdos(content,target);loadedPath=target;
      section.disabled=false;
      options(section,blocks.map((block,i)=>[String(i),'块 '+(i+1)+' · '+block.label+' · 迭代 '+block.iteration+(block.spin ? ' · '+block.spin : '')]));
      selectBlock();status.textContent='已读取 '+blocks.length+' 个可绘制的投影区块。'+
        (blocks.dropped ? ' 已跳过 '+blocks.dropped+' 个损坏或不完整的投影区块。' : '');
    } catch(error) {if (!disposed && version===loadVersion) status.textContent=error.message;}
    finally {if (!disposed) {pending=false;loadBtn.disabled=false;addBtn.disabled=!blocks.length;}}
  }
  function add() {
    const block=blocks[+section.value];
    if (!block) return;
    if (traces.length>=12) {status.textContent='每张图最多比较 12 组投影。';return;}
    const key=orbital.value;
    const indices=block.orbitals.map((_,i)=>i).filter(i=>key==='all' || key.startsWith('shell:') && block.orbitals[i].startsWith(key.slice(6)) || +key===i);
    if (!indices.length) return;
    const identity=JSON.stringify([loadedPath,section.value,key,spin.value]);
    if (traces.some(trace=>trace.identity===identity)) return;
    const filename=loadedPath.split('/').filter(Boolean).slice(-2).join('/');
    const label=[filename,'块 '+(+section.value+1),block.label,'i='+block.iteration,orbital.selectedOptions[0]?.textContent,spin.value].filter(Boolean).join(' · ');
    traces.push({block,indices,label,identity,source:loadedPath});compute();
  }
  function settingsValues() {
    return {sigma:sigma.valueAsNumber,min:lower.valueAsNumber,max:upper.valueAsNumber,reference:reference.value};
  }
  function hasCurrentPlot() {
    const requested=settingsValues();
    return points.length>0 && applied && Object.keys(requested).every(key=>requested[key]===applied[key]);
  }
  function compute() {
    band.refreshPdos();
    legend.replaceChildren(...traces.map((trace,i)=>{
      const node=el('span',trace.label,'vout-curve');
      node.style.color=plotColors[i%plotColors.length];node.title=trace.source;
      node.append(button('移除',()=>{traces.splice(i,1);compute();}));
      return node;
    }));
    try {
      const settings=settingsValues();
      points=traces.length ? cp2kPdosCurves(traces,settings) : [];
      applied=settings;
      status.textContent=traces.length+' 条投影曲线 · '+(reference.value==='fermi' ? '各文件费米能级设为零' : '使用各文件的本征值参考')+
        ' · 高斯展宽以 σ 指定。';
      draw();
    } catch(error) {points=[];draw();status.textContent=error.message;}
  }
  function draw() {
    exportBtn.disabled=!hasCurrentPlot();
    canvas.hidden=!points.length;
    if (!points.length) return;
    paintOutcarPlot(canvas,{rows:points,axis:{label:applied.reference==='fermi' ? 'E − EF（eV）' : 'E（eV）',value:row=>row.ev},
      curves:traces.map((_,i)=>({unit:'投影态密度（states/eV）',color:plotColors[i%plotColors.length],value:row=>row['dos'+i]}))});
  }
  async function download() {
    if (!hasCurrentPlot()) return;
    const safe=text=>text.replace(/[\x00-\x1f]/g,' ');
    const lines=['# CP2K PDOS · energy reference '+applied.reference+' · Gaussian sigma_eV '+applied.sigma,
      ...traces.map((item,i)=>'# dos'+i+' '+safe(item.label)+' EF_Ha='+item.block.fermi+' source='+safe(item.source)),
      'energy_eV\t'+traces.map((_,i)=>'dos'+i+'_states_per_eV').join('\t'),
      ...points.map(row=>[row.ev,...traces.map((_,i)=>row['dos'+i])].map(value=>value.toPrecision(11)).join('\t')),''];
    try {await saveDat('pdos',lines.join('\n'));}
    catch(error) {status.textContent=error.message;}
  }
  section.addEventListener('change',selectBlock);
  reference.addEventListener('change',compute);
  for (const node of [sigma,lower,upper]) node.addEventListener('input',()=>{
    if (node===sigma) band.refreshPdos();
    exportBtn.disabled=!hasCurrentPlot();
    if (points.length) status.textContent=exportBtn.disabled ? '绘图参数已修改，请更新绘图后再导出。' : '当前参数与图中的曲线一致。';
  });
  function changeSource() {
    clearSource();status.textContent='文件已更改，请读取当前选择。';
  }
  files.addEventListener('change',()=>{source.value='';changeSource();});
  source.addEventListener('input',changeSource);
  dialog.addEventListener('close',()=>{disposed=true;observer.disconnect();band.dispose();dialog.remove();},{once:true});
  clearSource();draw();dialog.showModal();
  band.start();
  if (initial) void load();
  return ()=>{if (dialog.open) dialog.close();};
}
