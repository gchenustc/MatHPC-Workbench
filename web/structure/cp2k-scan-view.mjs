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
    if (a && b && a.elements===b.elements && a.values.length===b.values.length) {
      let squared=0;
      for (let i=0;i<a.values.length;i++) squared+=(a.values[i]-b.values[i])**2;
      deltaForce=Math.sqrt(3*squared/a.values.length)*forceToEvAngstrom;
    }
    return {...row,deltaEnergy,deltaForce};
  });
}

export function cp2kScanDat(rows,reference) {
  const lines=['# CP2K 9.1 convergence scan', '# reference '+(reference?.project ?? 'none'),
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
  controls.append(field('参考算例',ref),field('纵轴',metric),field('横轴',axis),download);
  const canvas=el('canvas','','vout-plot');canvas.setAttribute('aria-label','CP2K 参数收敛曲线');
  const chart=el('div','','vout-chart');
  const note=el('p','多个扫描参数组合时，可用算例序号查看。能量和力差以所选参考算例为基准。','vout-caption');
  chart.append(controls,canvas,note);
  const report=el('div','','cp2k-scan-table');
  root.append(head,status,progress,chart,report);container.replaceChildren(root);
  let rows=[], disposed=false, loading=false;
  const observer=new win.ResizeObserver(renderPlot);observer.observe(canvas);
  const reference=()=>rows.find(row=>row.id===ref.value);
  function renderPlot() {
    const list=compareCp2kScan(rows,reference()).sort((a,b)=>a[axis.value]-b[axis.value]);
    const label=axes.find(item=>item[0]===axis.value)[1];
    const y=metrics.find(item=>item[0]===metric.value)[1];
    paintOutcarPlot(canvas,{rows:list,axis:{label,value:row=>row[axis.value]},
      curves:[{unit:y,color:plotColors[metrics.findIndex(item=>item[0]===metric.value)],value:row=>row[metric.value]}],
      breakBefore:(row,previous)=>axis.value!=='ordinal' && rows.some(test=>test!==previous && test[axis.value]===previous[axis.value])});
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
    download.disabled=!rows.length;
  }
  function render() {renderTable();renderPlot();}
  async function load() {
    if (loading) return;
    loading=true;reload.disabled=true;download.disabled=true;progress.hidden=false;progress.removeAttribute('value');
    let failures=0;
    try {
      const cases=validateScanManifest(await readManifest());
      rows=[];progress.max=cases.length;progress.value=0;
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
      if (references.length) ref.value=references.at(-1).id;
      status.textContent='已读取 '+(rows.length-failures)+' / '+rows.length+' 个收敛且正常结束的算例。';
      render();
    } catch(error) {if (!disposed) status.textContent=error.message;}
    finally {reload.disabled=false;loading=false;progress.hidden=true;}
  }
  async function exportDat() {
    try {
      const result=await saveDat(cp2kScanDat(compareCp2kScan(rows,reference()),reference()));
      if (!disposed && !result?.cancelled) status.textContent='已导出扫描 DAT。';
    } catch(error) {if (!disposed) status.textContent=error.message;}
  }
  ref.addEventListener('change',render);
  axis.addEventListener('change',renderPlot);
  metric.addEventListener('change',renderPlot);
  download.disabled=true;void load();
  return {dispose(){disposed=true;observer.disconnect();}};
}

export async function cp2kScanRun(item,source) {
  const {kind,runs}=source.data;
  const matches=runs.filter(run=>run.meta?.project===item.project);
  if (kind!=='log' || matches.length!==1) return {status:'项目名与扫描清单不匹配，或日志有多个同名运行段'};
  const run=matches[0], evaluation=run.evaluations[0], wallSeconds=run.meta.wallSeconds;
  if (run.evaluations.length!==1 || !/^ENERGY(_FORCE)?$/.test(run.meta.type) || !Number.isFinite(evaluation?.potential))
    return {wallSeconds,status:'没有唯一可用的单点结果'};
  if (!run.meta.completed || evaluation.scfOK!==true)
    return {wallSeconds,status:evaluation.scfOK===false ? 'SCF 未收敛' : '运行尚未完成或未记录 SCF 收敛'};
  let force;
  if (evaluation.refs?.force) {
    const ref=evaluation.refs.force;
    const atoms=await source.request('atoms',{ref,all:true});
    if (atoms.length===ref.count && atoms.every((atom,i)=>atom.id===i+1 && atom.vector?.length===3 && atom.vector.every(Number.isFinite))) {
      const values=new Float64Array(atoms.length*3);
      for (const [i,atom] of atoms.entries()) values.set(atom.vector,3*i);
      force={elements:atoms.map(atom=>atom.element).join(' '),values};
    }
  }
  return {energy:evaluation.potential,wallSeconds,force,ok:true,status:force ? '完成' : '完成，未记录原子力'};
}
