import {SCF,DFT,child,only,get,parseDraft,insist,short,decimal,bounded} from './cp2k-lab-source.mjs';
import {budget,solverSeries,seriesRun,benchmark,jointDesign,experimentFiles,experimentReview,refineExperiments,
  extendDesign,forecast,measuredSamples,failedOnly,recovery,numericList} from './cp2k-lab-experiments.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';
import {diagnoses} from './cp2k-lab-design-view.mjs';
import {textBox} from './cp2k-lab-advice-view.mjs';

const states={
  settings:['参数不符或缺证据','Settings differ or unverified'],project:['项目标识不符','Project mismatch'],success:['成功','Success'],
  'scf-failed':['自洽失败','SCF failed'],timeout:['超时','Timed out'],error:['执行错误','Execution error'],
  'disk-limit':['写盘超限','Scratch limit'],initialization:['启动失败','Initialization failed'],interrupted:['中断','Interrupted'],
  unknown:['证据不足','Insufficient evidence'],complete:['已完成','Complete'],stopped:['未达目标','Target not reached'],
  'unverified-trial':['试算来源待核对','Unverified trial source'],mismatch:['试算结果不匹配','Trial result mismatch'],
  incomplete:['记录不全','Incomplete data'],neighbor:['参照邻点','Neighbor of reference'],inputs:['沿用输入','Use input'],
  step:['步号','Step'],present:['已找到','Present'],local:['当前输入','Current input'],'inputs-match':['起始输入一致','Inputs match']
};
export const describe=(k,t)=>{const v=states[k]??diagnoses[k];return v?t(...v):k;};
export const dataFile=(headers,rows)=>[headers,...rows].map(r=>r.map(x=>typeof x==='number'?Number.isFinite(x)?x:'NA':
  String(x??'NA').replace(/[\r\n\t]/g,' ')).join('\t')).join('\n')+'\n';
export function exportTable(u,name,headers,rows){
  return u.button(u.t('导出数据表','Export data')+' · '+name,()=>u.preview(new Map([[name+'.tsv',dataFile(headers,rows)]]),name,{exportOnly:true}));
}
const inputs=(u,key,def,label)=>u.field(key,label??key,def,null,true);
export function trialControls(u){
  const {t,form,add,note,bar,field}=u;
  add(bar(field('seconds',t('单项秒数','Seconds per case'),'45',null,true),field('total',t('队列预算 / s','Queue budget / s'),'240',null,true),
    field('threads',t('CPU 核数','CPU cores'),'1',['1','2','3','4'],true),
    field('memory',t('地址空间 / MiB','Address space / MiB'),'4096',null,true),
    field('disk',t('临时文件 / MiB','Scratch / MiB'),'128',null,true)),
    note(t('限 WSL 小体系，每次独立冷启动。内存按进程地址空间限制，单个文件最多 48 MiB，目录总量每 25 ms 检查，瞬时可超出。队列预算按剩余时间决定能否开始下一项。','Small WSL cases, fresh starts. Limits apply to virtual address space and each file (up to 48 MiB). Directory usage is polled every 25 ms and may briefly exceed the limit. The queue checks remaining time before starting each case.')));
  return budget(form);
}
export function trialButton(u,series,limits,key,previous=[],onDone=()=>{}){
  const {t,cache,button,say,go}=u;
  if(!u.profile?.verified||u.config.mode!=='wsl')return button(t('读取 WSL 参数表','Read the WSL schema'),()=>go(2));
  return button(previous.length?t('仅重试失败和未运行项','Retry failed & pending only'):t('按预算运行 WSL 试算','Run budgeted WSL trials'),async()=>{
    let stopped=false;
    u.allowStop(()=>{stopped=true;say(t('本项完成后停止。','Stopping after this case.'));});
    const rows=await seriesRun(u,series,limits,{previous,stop:()=>stopped,report:(i,n,id)=>say(id+' · '+i+' / '+n)});
    cache[key]=rows;onDone(rows);u.render();
    say(t('已处理 ','Processed ')+rows.length+' / '+series.length);
  },'primary');
}
export function experimentPage(u){
  const {p,t,page,add,note,bar,button,go,field,toggle,form,cache,fold,table,upload,h,preview,prepare,render,plot}=u;
  const word=k=>describe(k,t),state=t('状态','State'),ex=t('预览 ZIP','Preview ZIP');
  const fieldOf=(key,v,title)=>inputs(u,key,v,title),route=n=>button(u.label(n),()=>go(n));
  if(page===36){
    add(note(t('比较单点能量、力和耗时。显式 k 点、展宽或额外空轨道存在时不自动构造 OT。','Compare single-point energy, forces and time. Explicit k points, smearing or extra orbitals exclude automatic OT.')),
      bar(fieldOf('alpha','0.15 0.4','PULAY · ALPHA'),fieldOf('etol','1e-5','|ΔE| / Ha'),fieldOf('ftol','1e-4','max |ΔF| / au')));
    const limits=trialControls(u),key=JSON.stringify(form);
    if(cache.solvers?.key!==key){delete cache.solvers;delete cache.bench;}
    const energy=bounded(form.etol,1e-14,1),force=bounded(form.ftol,1e-14,1);
    add(bar(button(t('生成对照','Prepare comparisons'),async()=>{
      cache.solvers={key,...await solverSeries(p,form)};render();
    }),route(19),route(39)));
    if(!cache.solvers)return;
    const {candidates,canOT}=cache.solvers;
    if(!canOT)add(note(t('未构造常规 OT。','Standard OT excluded.'),'warn'));
    add(fold(t('逐项核对试算输入','Inspect trial inputs')+' · '+candidates.length,
      u.box('cl-tree',...candidates.map(v=>fold(v.id,v.q.expanded))),true),
      bar(trialButton(u,candidates,limits,'bench',cache.bench),button(ex,()=>prepare('scf-experiment',candidates.map(x=>[x.id,x.q.files]),{physics:true}))));
    if(!cache.bench?.length)return;
    const {compared,best,status}=benchmark(cache.bench,energy,force);
    const guidance={
      insufficient:['还需两项可比较的成功试算。','At least two comparable successes required.'],
      incomplete:['单点能量记录不完整。','Single-point energy records are incomplete.'],
      structure:['结构信息缺失或不一致。请核对晶胞、坐标和原子顺序。','Missing or different geometry. Check the cell, positions and atom order.'],
      forces:['原子力缺失或顺序不一致。','Missing or misordered forces.'],
      timing:['能量与力在阈值内，还需两项有效耗时才能比较速度。','Energy and forces agree. Two valid timings are required to rank speed.'],
      over:['成功项差异超限，先复核电子态。','Differences exceed limits. Review electronic states.']
    };
    const excluded=r=>['mismatch','unverified-trial'].includes(r.state);
    const headers=['ID',state,'E / Ha','ΔE / Ha','max |ΔF| / au','SCF','s','RSS / MiB',t('临时 / MiB','Temp / MiB')];
    const rows=compared.map(({result:r,id,diff})=>[id,word(r.state),
      ...(excluded(r)?Array(7).fill('—'):[r.energies.at(-1),diff.energy,diff.force,r.iterations.at(-1),r.seconds,r.peakKiB/1024,r.diskBytes/1048576].map(short))]);
    add(note(best?t('一致的成功项中本次用时最短 ','Fastest consistent success in this run ')+best.id:
      t(...guidance[status]),best?'good':'warn'),
      note(t('相对首个成功结果。单次速度不代表生产效率，RSS 取辅助进程与引擎的峰值。','Relative to the first success. Timing is for this trial only. Peak RSS includes the helper’s child processes.')),
      table(headers,rows),exportTable(u,'scf',headers,rows),
      plot(compared.map(x=>excluded(x.result)?[]:cp2kProbeTables(x.result.log).curves.at(-1)?.rows.map(y=>y.residual)??[]),t('残差 · 表格顺序','Residuals · table order'),true),
      ...compared.map(r=>fold(r.id+' · '+word(r.result.state),r.result.log||r.result.context)));
  }
  if(page===37||page===38){
    if(page===37){
      const dft=only(p,DFT),grid=child(dft,'MGRID'),eps=get(only(p,SCF),'EPS_SCF')||'1e-6';
      add(note(t('由小到大排列截断能，由松到紧排列收敛阈值。k 网格和基组按输入次序，最后一组是参照。网格用 keep 沿用输入。显式网格统一用对角化和标准 MP，替换原 KPOINTS。','Cutoffs ascend, EPS tightens. Meshes and bases follow your order. Last values form the reference. Use keep for existing sampling. Explicit meshes replace KPOINTS with standard MP plus diagonalization.')),
        bar(fieldOf('cutoff',get(grid,'CUTOFF')||'300 400','CUTOFF / Ry'),fieldOf('relative',get(grid,'REL_CUTOFF')||'40','REL_CUTOFF / Ry'),
          fieldOf('eps',eps,'EPS_SCF'),fieldOf('mesh','keep','k · keep / 2x2x2 3x3x3')),
        fieldOf('basis','keep',t('轨道基组 · 用 ; 分组，如 keep; O:DZVP-MOLOPT-GTH,H:DZVP-MOLOPT-GTH','Orbital bases · e.g. keep; O:DZVP-MOLOPT-GTH,H:DZVP-MOLOPT-GTH')),
        bar(fieldOf('energy','1e-5','|ΔE| / Ha'),fieldOf('force','1e-4','max |ΔF| / au'),fieldOf('stress','','|Δσ| / GPa')),
        upload('experiments',t('读取联合计算日志','Load experiment logs'),true));
      const key=JSON.stringify(form);
      if(cache.exp?.key!==key)delete cache.exp;
      const design=cache.exp?.design??jointDesign(p,form);
      cache.exp={key,design,files:u.data('experiments'),limits:{...form}};
    }else{
      add(bar(route(37),fieldOf('more','6',t('新增上限','Maximum new cases'))),
        note(t('逐轴比较相邻有效实测点。优先填补变化最大的区间，连续变量取中点，EPS 取几何中点。基组和 k 点只补已有候选。','Compare measured neighbors one axis at a time. Refine large changes first, using geometric midpoints for EPS. Basis and mesh refinements use listed candidates only.')));
      if(!cache.exp){add(note(t('先在联合收敛中建立扫描并读入数据。','Prepare a joint scan and load results first.')));return;}
    }
    const {design,files,limits}=cache.exp;
    const review=experimentReview(design,files,limits),{records,valid,anchor,unexpected}=review;
    const exportCases=async cases=>prepare('joint',await experimentFiles(p,cases,!!limits.stress),{physics:true});
    add(note(t('有效 / 总数 ','Valid / total ')+valid.length+' / '+records.length+' · '+t('参照 ','Reference ')+anchor.id+' · '+word(anchor.state),anchor.state==='anchor'?'good':'warn'));
    if(unexpected.length)add(note(t('未匹配 ','Unmatched ')+unexpected.join(', '),'warn'));
    if(page===38){
      const more=refineExperiments(review,form.more);
      if(!more.length){add(note(t('没有可补的有效区间，请检查参照和缺失证据。','No eligible intervals. Check the reference and missing evidence.')));return;}
      add(table(['ID',t('维度','Axis'),t('端点','Endpoints'),t('优先级','Priority'),'Ry / Ry / EPS','k','BASIS'],
        more.map(q=>[q.id,word(q.axis),q.parents.join(' – '),q.priority===Number.MAX_SAFE_INTEGER?'★':short(q.priority),[q.cutoff,q.relative,q.eps].join(' / '),q.mesh,q.basis])),
        button(t('登记补算并预览','Register & preview refinements'),async()=>{
          const expanded=extendDesign(design,more);
          await exportCases(more);cache.exp.design=expanded;
        },'primary'));
      return;
    }
    const headers=['PROJECT',state,'C / Ry','R / Ry','EPS','k','BASIS','ΔE / Ha','ΔF / au','Δσ / GPa','s',t('差异或缺项','Mismatches or omissions')];
    const rows=records.map(q=>[q.id,word(q.state),q.cutoff,q.relative,q.eps,q.mesh,q.basis,...[q.diff?.energy,q.diff?.force,q.diff?.stress,q.run?.seconds].map(short),
      [...q.evidence?.changed??[],...q.evidence?.missing??[]].join(', ')]);
    add(note(t('请保留 PROJECT，用项目名命名输出。通过只代表相对最后一点满足阈值，基组和材料模型仍需核对。补算后重新选择全部日志。','Keep PROJECT and use it for output names. Passing is relative to the last point. Review basis and model separately. Reload all logs after refinement.')),
      bar(button(ex,()=>exportCases(records),'primary'),route(38),route(40),exportTable(u,'joint',headers,rows)),table(headers,rows));
    if(anchor.state==='anchor')add(plot([records.map(q=>q.score??NaN)],t('相对阈值 · 1 为界','Relative to threshold · 1 is the limit')));
  }
  if(page===39){
    const bench=measuredSamples(cache.bench??[]);
    add(note(t('仅限相同体系、算法和硬件。按同一核数的每步耗时中位数外推，范围取实测极值。临时盘取并发峰值，另计保留的每步输出。','Use the same system, solver and hardware. Median seconds per step at a measured CPU count, range from observed extremes. Concurrent scratch plus retained per-step outputs.')),
      bar(route(36),button(t('载入一次对照','Load a comparison'),()=>{insist(bench.length,'暂无成功试算。','No successful trial yet.');form.measure=bench.slice(0,1).map(q=>[q.threads,q.seconds,q.steps,q.memory,q.disk].join(' ')).join('\n');render();})),
      textBox(u,'measure',t('每行填写核数、秒、步数、内存 MiB、临时 MiB','Rows · cores, seconds, steps, peak MiB, scratch MiB'),''),
      bar(fieldOf('threads','1',t('每任务核数','Cores per job')),fieldOf('steps','100',t('步数','Steps')),fieldOf('repeat','1',t('任务数','Jobs')),
        fieldOf('concurrent','1',t('并发','Concurrent jobs')),fieldOf('margin','25',t('余量 %','Margin %')),fieldOf('perStep','0',t('保留 MiB / 步','Retained MiB / step'))),
      button(t('重新估算','Estimate'),()=>render(),'primary'));
    if(!form.measure.trim())return;
    const samples=form.measure.trim().split(/\r?\n/).map(row=>{
      const a=row.trim().split(/[\s,]+/);insist(a.length===5,'每行需要五列。','Five columns per row required.');
      const [threads,seconds,steps,memory,disk]=a;return {threads,seconds,steps,memory,disk};
    });
    const x=forecast(samples,form);
    add(u.box('cl-road',...[[t('墙钟 / s','Wall / s'),short(x.s)+' ('+short(x.low)+' – '+short(x.high)+')'],['CPU · h',short(x.coreHours)],
      [t('内存 / MiB','RAM / MiB'),short(x.ram)],[t('磁盘 / MiB','Disk / MiB'),short(x.disk)]].map(([label,v])=>u.box('cl-card',u.el('strong',label),u.el('span',v)))),
      table(['CPU','n','s / step',t('加速比','Speedup'),t('效率 %','Efficiency %')],x.scale.map(q=>[q.threads,q.count,short(q.rate),short(q.speedup),short(q.efficiency*100)])),
      note(t('效率相对于最低实测核数。注意启动成本、SCF 难度和轨迹写出频率，先用同类短算例校准。','Efficiency is relative to the smallest measured core count. Calibrate startup, SCF cost and output frequency with comparable trials.')));
  }
  if(page===40)recoveryPage(u);
}

function recoveryPage(u){
  const {p,t,add,note,bar,button,form,cache,table,upload,preview,prepare,render,first,data,toggle,go}=u;
  add(note(t('每个独立输入使用唯一 PROJECT。仅重建有明确失败、中断或未达目标证据的任务。日志缺失或仅有文件名时不猜测。','Use a unique PROJECT for every independent input. Rebuild only confirmed failures, interruptions or unmet targets. Missing logs and filenames alone are insufficient.')),
    bar(upload('inputs',t('独立 .inp，留空使用当前项目','Standalone .inp or current project'),true),upload('logs',t('输出日志','Run logs'),true)),
    button(t('核对任务状态','Check job states'),async()=>{
      cache.retries=await failedOnly(p,data('inputs').length?data('inputs'):[{}],data('logs'));
      cache.retries.sources=[data('inputs'),data('logs')];render();
    }));
  const rows=cache.retries;
  if(!rows||rows.sources.some((v,i)=>v.length!==data(i?'logs':'inputs').length||v.length&&v!==data(i?'logs':'inputs')))return;
  const retry=rows.filter(x=>x.retry);
  add(table(['PROJECT','RUN_TYPE',t('状态','State'),t('单项','One case')],rows.map(x=>[x.project,x.r?.runType,describe(x.state,t),
    x.retry?button(t('选择','Select'),()=>{form.retry=x.project;render();}):'—'])));
  if(!retry.length)return;
  add(bar(button(t('仅导出失败的原始输入','Export failed inputs only'),()=>prepare('failed-only',retry.map(x=>[x.project,x.q.files]),{physics:true})),button(u.label(33),()=>go(33))));
  const rec=retry.find(v=>v.project===form.retry)??retry[0];
  add(u.h(rec.project),note(t('只重新准备选中任务。外部 WFN 和重启文件不入包。核实来源与可读性后再运行。','Prepare just this case. External WFN and restart files are excluded. Verify provenance and readability before running.')),
    bar(upload('restart','RESTART'),upload('wfn','WFN',false,true),upload('origin',t('WFN 原始 .inp','Input of WFN origin'))),
    toggle('fresh',t('从头计算，弃用外部重启和 WFN','Start fresh, drop external restart and WFN'),false,true),
    button(t('核对并预览恢复方案','Check & preview recovery'),async()=>{
      const o=first('origin'),origin=o?await parseDraft(o.name,new Map([[o.name,o.text]]),p.schema):null;
      const r=await recovery(rec.q,{restart:first('restart'),wfn:first('wfn'),origin,reset:form.fresh});
      const notice=r.steps?t('已完成 '+r.steps.last+' 步，累计目标 '+r.steps.goal+' 步。本次仅追加 '+r.steps.remaining+' 步。',
        r.steps.last+' steps completed. Target '+r.steps.goal+' in total. Append just '+r.steps.remaining+' steps.'):null;
      preview(r.files,rec.project,{exportOnly:true,physics:true,notice});
    },'primary'));
}
