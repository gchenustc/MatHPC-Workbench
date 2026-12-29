import {hartreeEv} from './cp2k-neb.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {mountCp2kBands} from './cp2k-band-view.mjs';
import {readCp2kInput} from './cp2k-input.mjs';
import {cp2kLdosGroup,cp2kLdosOverlap,cp2kPdosOrbitalIndices} from './cp2k-ldos-evidence.mjs';
import {figureStudioButton} from './analysis-figure.mjs';
import {tabularCurve} from './plot-data.mjs';
import {plottedReference} from './plot-energy-reference.mjs';

const num=word=>word==null || word==='' ? NaN : Number(word.replace(/[dD]/,'e'));
// Native unbroadened columns for 9.1 and 2026.2; no pre-broadened curves.
const header=/^#\s*Projected DOS for (.+?)\s+at iteration step\s+i\s*=\s*(\d+)(?:\s*,\s*E\(Fermi\)\s*=\s*(\S+)\s+a\.u\.)?\s*$/i;
const referenceLine=/^#\s*E\((Fermi|HOCO)\)\s*=\s*(\S+)\s+a\.u\.(?:\s*=\s*\S+\s+eV)?\s*$/i;
export function parseCp2kPdos(text,name='') {
  const basename=String(name).split(/[\\/]/).at(-1);
  const blocks=[],spin=/(?:^|[-_])(ALPHA|BETA)(?:[-_.]|$)/i.exec(basename)?.[1].toUpperCase();
  let block;
  for (const [index,raw] of text.split(/\r\n|\n|\r/).entries()) {
    const line=raw.trim();
    if (!line) continue;
    const match=header.exec(line);
    if (match) {
      block={label:match[1].replace(/^atomic kind\s+/i,''),group:cp2kLdosGroup(match[1]),iteration:Number(match[2]),
        fermi:num(match[3]),spin,rows:[],orbitals:[],headerLine:index+1,energyUnit:'Ha',headerText:line,modern:!match[3]};
      blocks.push(block);continue;
    }
    if (!block) continue;
    if (line.startsWith('#')) {
      const columns=/\b(?:Eigenvalue|Energy)\s*\[a\.u\.\]\s+Occupation\s+(.+)$/i.exec(line);
      const ref=referenceLine.exec(line);
      if (!block.rows.length && ref) {
        const key=ref[1].toLowerCase(), value=num(ref[2]);
        if (!Number.isFinite(value) || Number.isFinite(block[key]) && block[key]!==value) block.invalid=true;
        else block[key]=value;
      }
      if (columns) {
        const names=columns[1].trim().split(/\s+/);
        if (block.rows.length || block.orbitals.length || new Set(names.map(x=>x.toLowerCase())).size!==names.length) block.invalid=true;
        else block.orbitals=names;
      }
      continue;
    }
    const [mo,energy,occupation,...weights]=line.split(/\s+/).map(num);
    if (Number.isSafeInteger(mo) && mo>(block.rows.at(-1)?.mo ?? 0) && [energy,occupation,...weights].every(Number.isFinite) &&
        weights.length===block.orbitals.length && weights.length)
      block.rows.push({mo,energy,occupation,weights,line:index+1});
    else block.invalid=true;
  }
  const valid=blocks.filter(block=>!block.invalid && block.rows.length && Number.isSafeInteger(block.iteration) &&
    Number.isFinite(block.fermi*hartreeEv));
  if (!valid.length) throw Error('没有读到带轨道列和费米能量的 CP2K PDOS 数据。');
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

// Pass through the sampled grid. The file's EF is evidence, not an extra
// shift to apply when the graph is saved or opened again.
export function cp2kPdosFigure(traces,points,{sigma,reference}) {
  const shifted=reference==='fermi';
  return {kind:'cp2k',title:'CP2K PDOS',xLabel:shifted?'E − EF (eV)':'E (eV)',yLabel:'PDOS (states/eV)',
    curves:traces.map(({block,source,key,spin},i)=>{
      const ef=block.fermi*hartreeEv;
      const energyReference=plottedReference(source,'x',shifted ? {mode:'absolute',shift:ef} :
        {mode:'unshifted',shift:0},shifted?undefined:ef);
      const projection=key==='all'||key.startsWith('shell:')?key:'column:'+(Number(key)+1);
      const tag=spin||'',fileSpin=block.spin||'';
      const pdos={sigma,iteration:block.iteration,headerLine:block.headerLine,spin:tag,fileSpin,projection};
      const orbital=key==='all'?'all':key.startsWith('shell:') ? key.slice(6)+' shell' : block.orbitals[Number(key)];
      const brief=(value,size)=>Array.from(String(value).split(/[\\/]/).at(-1)).slice(0,size).join('')
        .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ');
      const label=[(i+1)+' · '+brief(block.label,38),brief(orbital,20),
        tag+(tag!==fileSpin?'*':''),'i='+block.iteration].filter(Boolean).join(' · ');
      return {...tabularCurve(points,r=>r.ev,r=>r['dos'+i],{label,xUnit:'eV',unit:'states/eV',color:plotColors[i%plotColors.length]}),
        ...(energyReference?{energyReference:{...energyReference,pdos}}:{})};
    })};
}

export function openCp2kPdos(parent,{entries=[],readText,saveDat,saveChart,initial,initialBand,reviewLdos=false,preferredTarget,displayGroups}) {
  const doc=parent.ownerDocument, win=doc.defaultView;
  const tr=(zh,en)=>(win.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en') ? en : zh;
  const bilingual=[];
  function copy(node,zh,en){node.translate=false;bilingual.push(()=>{node.textContent=tr(zh,en);});return node;}
  const el=(tag,text='',className='')=>Object.assign(doc.createElement(tag),{textContent:text,className});
  const button=(text,fn,className='')=>{
    const node=Object.assign(el('button',text,className),{type:'button'});node.addEventListener('click',fn);return node;
  };
  const label=(name,node)=>{const field=el('label','','vout-field');field.append(el('span',name),node);return field;};
  function options(node,items) {node.replaceChildren(...items.map(([value,text])=>Object.assign(el('option',text),{value})));}
  const dialog=el('dialog','','cp2k-builder cp2k-project-dialog');
  const header=el('header','','cp2k-builder-header');
  header.append(copy(el('h2'),reviewLdos?'CP2K 分组 LDOS 核对':'CP2K 投影态密度',
    reviewLdos?'CP2K atom-group LDOS review':'CP2K projected density of states'),
    copy(button('',()=>dialog.close()),'关闭','Close'));
  const files=el('select');
  options(files,[['','选择同目录 PDOS'],...entries.filter(item=>/\.pdos$/i.test(item.name)).map(item=>[item.path,item.name])]);
  if (initial) files.value=initial;
  if (preferredTarget && entries.some(item=>item.path===preferredTarget)) files.value=preferredTarget;
  files.dataset.cp2kLdosTarget='';
  const picked=Object.assign(el('input'),{type:'file',accept:'.pdos'});
  picked.dataset.cp2kLdosLocal='';
  const groupInput=Object.assign(el('input'),{type:'file',accept:'.inp'});
  groupInput.dataset.cp2kLdosGroupInput='';
  const source=Object.assign(el('input'),{placeholder:'文件名或服务器绝对路径'});
  const section=el('select'), orbital=el('select'), spin=el('select'), reference=el('select');
  options(spin,[['','按文件名 / 未声明'],['ALPHA','α'],['BETA','β'],['NONE','自旋未分辨']]);
  options(reference,[['fermi','各自的 E−EF'],['absolute','文件的本征值参考']]);
  reference.dataset.cp2kLdosReference='';
  if (reviewLdos) reference.value='absolute';
  const sigma=Object.assign(el('input'),{type:'number',step:'any',value:'.15'});
  const lower=Object.assign(el('input'),{type:'number',step:'any',value:'-10'});
  const upper=Object.assign(el('input'),{type:'number',step:'any',value:'10'});
  const status=el('p','','vout-status'), legend=el('div','','vout-legend');
  const canvas=el('canvas','','vout-plot');
  canvas.setAttribute('aria-label','CP2K 轨道投影态密度曲线');
  const pane=el('div','','cp2k-project-pane is-active');
  const overview=el('section','','cp2k-ldos-overview');
  overview.dataset.cp2kLdosOverview='';
  const limit=copy(el('p','','output-check-note'),
    '只比较各投影，不合计为总 DOS。同目录、同编号或同能量轴不能证明同源。',
    'Compare projections separately, not as total DOS. A directory, group number, or matching energy axis does not prove common origin.');
  const description=el('p','','output-check-note'), cards=el('div','','cp2k-ldos-cards');
  overview.append(limit,description,cards);
  let groups=displayGroups, groupError='', localSequence=0,groupRevision=0,loadedIdentity='',knownLocal;
  const originals=el('details','','rs-raw-record');
  originals.append(copy(el('summary'),'核对投影文件头','Inspect original projection header'),el('pre','','vout-raw'));
  originals.lastElementChild.dataset.rdtVerbatim='';
  const controls=el('div','','vout-actions'), settings=el('div','','vout-actions');
  let blocks=[],loadedPath='',traces=[],points=[],pending=false,disposed=false,loadVersion=0,applied;
  const loadBtn=copy(button('',()=>void load(),'primary'),'读取 PDOS','Load PDOS');
  const addBtn=copy(button('',add),'加入比较','Add projection');
  const exportBtn=copy(button('',()=>void download()),'导出 DAT','Export DAT');
  const studio=copy(figureStudioButton(doc,()=>cp2kPdosFigure(traces,points,applied),saveChart),'科研绘图','Figure studio');
  studio.dataset.cp2kPdosStudio='';
  const band=mountCp2kBands({doc,entries,readText:readText ?? (async()=>{throw Error('No directory reader');}),saveDat,saveChart,initial:initialBand,
    getPdos:()=>({traces,sigma:sigma.valueAsNumber}),broaden:cp2kPdosCurves});
  function labelled(zh,en,node){const item=label(zh,node);copy(item.firstElementChild,zh,en);return item;}
  controls.append(...(readText ? [labelled('PDOS 文件','PDOS in directory',files),labelled('指定路径（可选）','Selected path (optional)',source)] : []),
    labelled('本地投影文件','Local projection file',picked),loadBtn,labelled('投影和迭代块','Projection and iteration',section),
    labelled('轨道','Orbitals',orbital),labelled('自旋标记','Spin label',spin),addBtn,
    ...(reviewLdos ? [labelled('选配：核对组定义的 INP','Optional: INP with group definitions',groupInput)] : []));
  settings.append(labelled('能量参考','Energy reference',reference),labelled('高斯 σ（eV）','Gaussian σ (eV)',sigma),
    labelled('最小能量（eV）','Minimum energy (eV)',lower),labelled('最大能量（eV）','Maximum energy (eV)',upper),
    copy(button('',compute),'更新绘图','Update plot'),...(saveDat ? [exportBtn] : []),...(saveChart ? [studio] : []));
  pane.append(controls,settings,status,originals,legend,canvas,overview,...(readText && !reviewLdos ? [band.panel] : []));
  dialog.append(header,pane);parent.append(dialog);
  const observer=new win.ResizeObserver(draw);observer.observe(canvas);
  function selectBlock() {
    const block=blocks[+section.value];
    orbital.disabled=spin.disabled=addBtn.disabled=!block;
    originals.hidden=!block;originals.lastElementChild.textContent=block?.headerText ?? '';
    if (!block) {options(orbital,[]);spin.value='';return;}
    const items=[['all',tr('全部轨道','All orbitals')]];
    const total=new Set(block.orbitals.filter(name=>name.length>1).map(name=>name[0]));
    for (const axis of total) if (/^[a-zA-Z]$/.test(axis)&&block.orbitals.filter(name=>name.startsWith(axis)).length>1)
      items.push(['shell:'+axis,axis+tr(' 壳层合计',' shell total')]);
    options(orbital,[...items,...block.orbitals.map((name,i)=>[String(i),name])]);
    spin.value=block.spin ?? '';
  }
  function clearSource() {
    loadVersion++;
    blocks=[];loadedPath=loadedIdentity='';
    options(section,[]);section.disabled=true;selectBlock();
  }
  async function load() {
    if (pending) return;
    const file=picked.files?.[0], target=file?.name || source.value.trim() || files.value;
    clearSource();
    if (!target) {status.textContent='请选择 PDOS 文件。';return;}
    const version=loadVersion;
    pending=true;loadBtn.disabled=addBtn.disabled=true;status.textContent='正在读取投影态密度…';
    try {
      if (file && file.size>16*1024*1024) throw Error(tr('选中的 .pdos 超过本地 16 MiB 核对上限。','The .pdos exceeds the 16 MiB local review limit.'));
      const content=file ? await file.text() : await readText(target);
      if (disposed || version!==loadVersion) return;
      blocks=parseCp2kPdos(content,target);
      if (reviewLdos) blocks=blocks.filter(block=>block.group);
      if (!blocks.length) throw Error(tr('未读到原子组 LDOS 区块。','No atom-group LDOS block found.'));
      if (file && file!==knownLocal) {knownLocal=file;localSequence++;}
      loadedIdentity=file ? ['local',localSequence,target] : ['path',target];
      loadedPath=target;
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
    const indices=cp2kPdosOrbitalIndices(block,key);
    if (!indices.length) return;
    const tag=spin.value||block.spin||'';
    const identity=JSON.stringify([loadedIdentity,section.value,key,tag]);
    if (traces.some(trace=>trace.identity===identity)) return;
    const filename=loadedPath.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
    const label=[filename,'块 '+(+section.value+1),block.label,'i='+block.iteration,orbital.selectedOptions[0]?.textContent,
      tag&&tag!==block.spin?tag+tr('（手动标记）',' (manual label)'):tag].filter(Boolean).join(' · ');
    traces.push({block,indices,label,identity,source:loadedPath,key,spin:tag});changedTraces();
  }
  function settingsValues() {
    return {sigma:sigma.valueAsNumber,min:lower.valueAsNumber,max:upper.valueAsNumber,reference:reference.value};
  }
  function hasCurrentPlot() {
    const requested=settingsValues();
    return points.length>0 && applied && Object.keys(requested).every(key=>requested[key]===applied[key]);
  }
  function changedTraces() {
    band.refreshPdos({selectionChanged:true});
    compute();
  }
  function compute() {
    legend.replaceChildren(...traces.map((trace,i)=>{
      const node=el('span',trace.label,'vout-curve');
      node.style.color=plotColors[i%plotColors.length];node.title=trace.source;
      node.append(button('移除',()=>{traces.splice(i,1);changedTraces();}));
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
    drawAudit();
  }
  function drawAudit(){
    overview.hidden=!reviewLdos && !traces.some(trace=>trace.block.group);
    cards.replaceChildren();
    if (overview.hidden) return;
    const definitions=groups?.groups, overlaps=cp2kLdosOverlap(definitions);
    description.dataset.rdtVerbatim='';
    description.textContent=groupError || (definitions ? [
      tr('选定组定义：','Selected definitions: ')+groups.sourceName,
      overlaps?.length ? tr('组间重叠：','Shared atom indices: ')+overlaps.join(', ') :
        tr('所选定义内各组无重叠','No overlap in selected definitions')
    ].join(' · ') : tr('未提供分组 INP；不推断组成员或重叠。','No group INP; membership and overlap are unknown.'));
    const audits=traces.flatMap((trace,i)=>{
      const {block}=trace, candidate=block.group && definitions?.[block.group.index-1];
      if (!block.group) return [];
      const members=candidate?.length===block.group.count ? candidate : undefined;
      const node=el('article','','cp2k-ldos-card');node.style.borderInlineStartColor=plotColors[i%plotColors.length];
      function item(zh,en,value) {
        const row=el('div'), datum=el('span',value);
        datum.dataset.rdtVerbatim='';row.append(el('strong',tr(zh,en)+' '),datum);node.append(row);
      }
      item('文件及组','File and group',trace.source.replace(/^.*[\\/]/,'')+' · #'+block.group.index);
      item('投影头／迭代','Header / iteration','#'+block.headerLine+' / '+block.iteration);
      item('组内原子（所选 INP，未核实同源）','Atoms (selected INP; common origin unverified)',
        members?.join(', ') ?? tr('未知或数量不符','Unknown or count mismatch'));
      item('原始能轴范围','Raw energy range',block.rows[0].energy+' … '+block.rows.at(-1).energy+' Ha');
      item('零点','Zero reference',applied?.reference==='fermi' ? 'E(Fermi) = '+block.fermi+' Ha' : tr('原文件本征值；未平移','File eigenvalues; no shift'));
      if (Number.isFinite(block.hoco)) item('文件另报 E(HOCO)','File separately reports E(HOCO)',block.hoco+' Ha');
      if (hasCurrentPlot()) {
        const mini=el('canvas','','vout-plot cp2k-ldos-mini');
        mini.setAttribute('aria-label',tr('分组投影曲线','Atom-group projection')+' '+block.group.index);
        node.append(mini);
        return [{mini,node,i}];
      }
      return [{node}];
    });
    cards.append(...audits.map(item=>item.node));
    win.requestAnimationFrame(()=>audits.forEach(({mini,i})=>{
      if (!mini?.isConnected || !hasCurrentPlot()) return;
      paintOutcarPlot(mini,{rows:points,axis:{label:applied.reference==='fermi' ? 'E − EF (eV)' : 'E (eV)',value:row=>row.ev},
        curves:[{unit:'states/eV',color:plotColors[i%plotColors.length],value:row=>row['dos'+i]}]});
    }));
  }
  function draw() {
    studio.disabled=exportBtn.disabled=!hasCurrentPlot();
    canvas.hidden=!points.length;
    if (!points.length) return;
    paintOutcarPlot(canvas,{rows:points,axis:{label:applied.reference==='fermi' ? 'E − EF（eV）' : 'E（eV）',value:row=>row.ev},
      curves:traces.map((_,i)=>({unit:'投影态密度（states/eV）',color:plotColors[i%plotColors.length],value:row=>row['dos'+i]}))});
  }
  async function download() {
    if (!hasCurrentPlot()) return;
    const safe=text=>text.replace(/[\x00-\x1f]/g,' ');
    const lines=['# CP2K PDOS · energy reference '+applied.reference+' · Gaussian sigma_eV '+applied.sigma,
      ...traces.map((item,i)=>'# dos'+i+' '+safe(item.label)+' EF_Ha='+item.block.fermi+
        ' spin_label='+(item.spin||'unspecified')+' filename_spin='+(item.block.spin||'unspecified')+' source='+safe(item.source)),
      'energy_eV\t'+traces.map((_,i)=>'dos'+i+'_states_per_eV').join('\t'),
      ...points.map(row=>[row.ev,...traces.map((_,i)=>row['dos'+i])].map(value=>value.toPrecision(11)).join('\t')),''];
    try {await saveDat('pdos',lines.join('\n'));}
    catch(error) {status.textContent=error.message;}
  }
  section.addEventListener('change',selectBlock);
  reference.addEventListener('change',compute);
  for (const node of [sigma,lower,upper]) node.addEventListener('input',()=>{
    if (node===sigma) band.refreshPdos();
    studio.disabled=exportBtn.disabled=!hasCurrentPlot();
    if (points.length) status.textContent=exportBtn.disabled ? '绘图参数已修改，请更新绘图后再导出。' : '当前参数与图中的曲线一致。';
  });
  function changeSource() {
    clearSource();status.textContent='文件已更改，请读取当前选择。';
  }
  files.addEventListener('change',()=>{source.value=picked.value='';changeSource();});
  source.addEventListener('input',()=>{picked.value='';changeSource();});
  picked.addEventListener('change',()=>{source.value=files.value='';changeSource();});
  groupInput.addEventListener('change',async()=>{
    const file=groupInput.files?.[0], revision=++groupRevision;
    groups=undefined;groupError='';drawAudit();
    if (!file) return;
    try {
      if (file.size>4*1024*1024) throw Error('limit');
      const parsed=readCp2kInput(await file.text()).settings.ldos;
      if (disposed || groupRevision!==revision) return;
      if (parsed?.groups?.length) groups={groups:parsed.groups,sourceName:file.name};
      else throw Error('no groups');
    } catch {
      if (!disposed && groupRevision===revision) groupError=tr('未能读取受支持的分组定义。','No supported group definitions were read.');
    }
    if (!disposed && groupRevision===revision) drawAudit();
  });
  function locale(){
    bilingual.forEach(fn=>fn());
    spin.title=tr('标记只用于图例，不会切换自旋数据。切换自旋请读取对应文件。',
      'Labels do not change the projected weights. Load the corresponding file to change spin data.');
    drawAudit();
  }
  win.addEventListener('rdt-language-change',locale);
  dialog.addEventListener('close',()=>{disposed=true;observer.disconnect();win.removeEventListener('rdt-language-change',locale);band.dispose();dialog.remove();},{once:true});
  clearSource();draw();dialog.showModal();locale();
  if (readText && !reviewLdos) band.start();
  if (initial) void load();
  return ()=>{if (dialog.open) dialog.close();};
}
