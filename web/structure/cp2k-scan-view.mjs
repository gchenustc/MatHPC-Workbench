import {reportedGridIssues} from './reported-cutoff.mjs';
import {actionIcon} from './analysis-ui.mjs';
import {validateScanManifest} from './cp2k-workflows.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';

const hartreeToEv=27.211386245988;
const forceToEvAngstrom=hartreeToEv/.529177210903;
const metrics=[
  ['deltaEnergy','能量差（eV）'],['deltaForce','力差 RMS（eV/Å）'],['wallSeconds','用时（s）']
];
const axes=[
  ['ordinal','算例序号'],['cutoff','CUTOFF（Ry）'],['relativeCutoff','REL_CUTOFF（Ry）'],['epsScf','EPS_SCF']
];
const printed=value=>Number.isFinite(value) ? String(Number(value.toPrecision(9))) : '—';

export function compareCp2kScan(rows,reference) {
  return rows.map(row=>{
    const deltaEnergy=row.ok && reference?.ok ? (row.energy-reference.energy)*hartreeToEv : undefined;
    const a=row.force,b=reference?.force;
    let deltaForce;
    if (row.ok && reference?.ok && a && b && a.elements===b.elements && a.values.length===b.values.length) {
      let squared=0;
      for (let i=0;i<a.values.length;i++) squared+=(a.values[i]-b.values[i])**2;
      deltaForce=Math.sqrt(3*squared/a.values.length)*forceToEvAngstrom;
    }
    return {...row,deltaEnergy,deltaForce};
  });
}

// A sweep can contain a Cartesian product of several input fields. Connect
// only rows sharing all non-axis parameters and leave gaps at failed cases.
export function cp2kScanSeries(rows,axis) {
  const groups=new Map();
  for (const row of rows) {
    const key=axis==='ordinal'?'':[
      axis==='cutoff'?'':'CUTOFF '+row.cutoff+' Ry',
      axis==='relativeCutoff'?'':'REL_CUTOFF '+row.relativeCutoff+' Ry',
      'k '+row.kpoints.join('×'),axis==='epsScf'?'':'EPS_SCF '+row.epsScf
    ].filter(Boolean).join(' · ');
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  return [...groups].map(([label,records])=>{
    records.sort((a,b)=>a[axis]-b[axis]);
    const repeats=new Set();
    for(let i=1;i<records.length;i++) if(records[i-1][axis]===records[i][axis])repeats.add(records[i][axis]);
    return {label,rows:records,breakBefore:(row,prev)=>repeats.has(row[axis]) || repeats.has(prev[axis])};
  });
}

export function cp2kScanDat(rows,reference) {
  const lines=['# CP2K convergence scan', '# reference '+(reference?.project ?? 'none'),
    '# case\tcutoff_Ry\trel_cutoff_Ry\tk_a\tk_b\tk_c\teps_scf\tenergy_Ha\tdelta_energy_eV\tforce_delta_rms_eV_per_A\twall_s\tstatus'];
  for (const row of rows) {
    const {id,cutoff,relativeCutoff,kpoints,epsScf,energy,deltaEnergy,deltaForce,wallSeconds,status}=row;
    lines.push([id,cutoff,relativeCutoff,...kpoints,epsScf,...[energy,deltaEnergy,deltaForce,wallSeconds].map(value=>
      Number.isFinite(value) ? value.toPrecision(13) : 'NaN'),status.replace(/\s+/g,' ')].join('\t'));
  }
  return lines.join('\n')+'\n';
}

export function mountCp2kScan(container,{path,readManifest,readRun,saveDat,close}) {
  const doc=container.ownerDocument, win=doc.defaultView;
  const el=(tag,text='',cls='')=>Object.assign(doc.createElement(tag),{className:cls,textContent:text});
  const button=(text,action,cls='')=>{
    const node=Object.assign(el('button',text,cls),{type:'button'});
    actionIcon(node,text);
    node.addEventListener('click',action);
    return node;
  };
  const field=(name,select)=>{
    const label=el('label','','vout-field');label.append(el('span',name),select);return label;
  };
  const options=(select,pairs)=>select.replaceChildren(...pairs.map(([value,caption])=>Object.assign(el('option',caption),{value})));
  const root=el('section','','vout');
  const head=el('header','','vout-header'), heading=el('div','','vout-file'), actions=el('div','','vout-actions');
  heading.append(el('h1','CP2K 收敛扫描'),el('p',path,'vout-path'));
  const reload=button('读取各算例',()=>void load()), back=button('关闭分析',close);
  actions.append(reload,back);head.append(heading,actions);
  const status=el('p','','vout-status');status.setAttribute('role','status');
  const progress=el('progress');progress.hidden=true;
  const controls=el('div','','vout-actions'), ref=el('select'), metric=el('select'), axis=el('select');
  options(metric,metrics);options(axis,axes);
  const download=button('导出 DAT',()=>void exportDat(),'primary');
  const fixed=el('select'), seriesField=field('固定参数',fixed);seriesField.hidden=true;
  controls.append(field('参考算例',ref),field('纵轴',metric),field('横轴',axis),seriesField,download);
  const canvas=el('canvas','','vout-plot');canvas.setAttribute('aria-label','CP2K 参数收敛曲线');
  const chart=el('div','','vout-chart');
  const note=el('p','按参数绘图时只连接其余设置相同的点。差值均以所选参考算例为基准。','vout-caption');
  const legend=el('div','','cp2k-scan-legend');legend.hidden=true;
  chart.append(controls,canvas,legend,note);
  const report=el('div','','cp2k-scan-table');
  root.append(head,status,progress,chart,report);container.replaceChildren(root);
  let rows=[], disposed=false, loading=false;
  const observer=new win.ResizeObserver(renderPlot);observer.observe(canvas);
  const reference=()=>rows.find(row=>row.id===ref.value);
  function renderPlot() {
    const groups=cp2kScanSeries(compareCp2kScan(rows,reference()),axis.value);
    const label=axes.find(item=>item[0]===axis.value)[1];
    const y=metrics.find(item=>item[0]===metric.value)[1];
    const choices=groups.map(g=>[g.label,g.label]);
    if(groups.length<=plotColors.length)choices.unshift(['','全部曲线']);
    const key=JSON.stringify(choices);
    if(fixed.dataset.choices!==key) {
      const previous=fixed.value;
      options(fixed,choices);fixed.dataset.choices=key;
      if(choices.some(([v])=>v===previous))fixed.value=previous;
    }
    seriesField.hidden=groups.length<2;
    const shown=groups.filter(g=>!fixed.value || fixed.value===g.label);
    const curves=shown.map((series,i)=>({...series,unit:y,color:plotColors[i],value:row=>row[metric.value]}));
    legend.hidden=curves.length<2;
    legend.replaceChildren(...curves.map(curve=>{
      const tag=el('span',curve.label);tag.style.setProperty('--scan-series',curve.color);return tag;
    }));
    paintOutcarPlot(canvas,{rows:shown.flatMap(s=>s.rows),axis:{label,value:row=>row[axis.value]},curves});
  }
  function renderTable() {
    const table=el('table'), header=el('tr');
    for (const label of ['算例','CUTOFF','REL_CUTOFF','k 点','EPS_SCF','能量（Ha）','能量差（eV）','力差 RMS（eV/Å）','用时（s）','状态'])
      header.append(el('th',label));
    const headings=el('thead');headings.append(header);table.append(headings);
    const body=el('tbody');
    for (const row of compareCp2kScan(rows,reference())) {
      const line=el('tr');
      for (const value of [row.id,row.cutoff,row.relativeCutoff,row.kpoints.join('×'),row.epsScf,
        printed(row.energy),printed(row.deltaEnergy),printed(row.deltaForce),printed(row.wallSeconds),row.status]) line.append(el('td',value));
      body.append(line);
    }
    table.append(body);report.replaceChildren(table);
    download.disabled=loading || !rows.length;
  }
  function render() {renderTable();renderPlot();}
  async function load() {
    if (loading) return;
    loading=true;reload.disabled=true;download.disabled=true;progress.hidden=false;progress.removeAttribute('value');
    const previous=ref.value;
    let failures=0;
    rows=[];options(ref,[]);render();
    for(const control of [ref,metric,axis,fixed])control.disabled=true;
    try {
      const cases=validateScanManifest(await readManifest());
      if (disposed) return;
      progress.max=cases.length;progress.value=0;
      for (const [index,item] of cases.entries()) {
        if (disposed) return;
        status.textContent='读取 '+item.id+'（'+(index+1)+'/'+cases.length+'）';
        let result;
        try {result=await readRun(item);}
        catch(error) {result={status:error.message};}
        if (disposed) return;
        if (!result.ok) failures++;
        rows.push({...item,...result,ordinal:index+1});progress.value=index+1;
      }
      const references=rows.filter(row=>row.ok);
      options(ref,references.length ? references.map(row=>[row.id,row.id+' · '+row.kpoints.join('×')]) : [['','没有完整结果']]);
      if (references.length) ref.value=references.some(r=>r.id===previous)?previous:references.at(-1).id;
      status.textContent='已读取 '+(rows.length-failures)+' / '+rows.length+' 个收敛且正常结束的算例。';
      render();
    } catch(error) {if (!disposed) status.textContent=error.message;}
    finally {
      reload.disabled=false;loading=false;progress.hidden=true;
      for(const control of [ref,metric,axis,fixed])control.disabled=!rows.length;
      download.disabled=!rows.length;
    }
  }
  async function exportDat() {
    if(loading || !rows.length)return;
    try {
      const result=await saveDat(cp2kScanDat(compareCp2kScan(rows,reference()),reference()));
      if (!disposed && !result?.cancelled) status.textContent='已导出扫描 DAT。';
    } catch(error) {if (!disposed) status.textContent=error.message;}
  }
  ref.addEventListener('change',render);
  axis.addEventListener('change',renderPlot);
  fixed.addEventListener('change',renderPlot);
  metric.addEventListener('change',renderPlot);
  download.disabled=true;void load();
  return {dispose(){disposed=true;observer.disconnect();}};
}

export async function cp2kScanRun(item,source) {
  const {kind,runs}=source.data;
  const matches=runs.filter(run=>run.meta?.project===item.project);
  if (kind!=='log' || runs.length!==1 || matches.length!==1) return {status:'项目名不匹配，或日志含有多个运行段'};
  const run=matches[0], evaluation=run.evaluations[0], wallSeconds=run.meta.wallSeconds;
  if (run.evaluations.length!==1 || !/^ENERGY(_FORCE)?$/.test(run.meta.type) || !Number.isFinite(evaluation?.potential))
    return {wallSeconds,status:'没有唯一可用的单点结果'};
  if (run.failed || run.scfFailures || run.scfReports>1 || run.meta.incompleteSummaries)
    return {wallSeconds,status:'存在异常、额外 SCF 记录或不完整的结果'};
  if (reportedGridIssues(item,run.meta,{required:false}).length)
    return {wallSeconds,status:'输出报告的网格参数冲突或与扫描清单不符'};
  if (!run.meta.completed || evaluation.scfOK!==true)
    return {wallSeconds,status:evaluation.scfOK===false ? 'SCF 未收敛' : '运行尚未完成或未记录 SCF 收敛'};
  let force;
  if (evaluation.refs?.force) {
    const ref=evaluation.refs.force;
    const atoms=await source.request('atoms',{ref,all:true});
    if (atoms.length===ref.count && (!run.meta.atoms || atoms.length===run.meta.atoms) &&
        atoms.every((atom,i)=>atom.id===i+1 && !!atom.element && atom.element!=='?' && atom.vector?.length===3 && atom.vector.every(Number.isFinite))) {
      const values=new Float64Array(atoms.length*3);
      for (const [i,atom] of atoms.entries()) values.set(atom.vector,3*i);
      force={elements:atoms.map(atom=>atom.element).join(' '),values};
    }
  }
  const status=run.meta.cutoff==null || run.meta.relativeCutoff==null?'按项目名匹配，未完整报告网格参数':force?'完成':'完成，未记录可匹配的原子力';
  return {energy:evaluation.potential,wallSeconds,force,ok:true,status};
}
