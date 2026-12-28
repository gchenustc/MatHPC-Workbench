import {mergeScans,scanCheckpoint,restoreCheckpoint} from './cp2k-lab-scans.mjs';
import {DFT,SUB,frameOf,get,one,only,sourceGrid,short,insist,decimal,parseDraft,args} from './cp2k-lab-source.mjs';
import {indices,spinPair,spinEvidence,periodicReview,orderDraft,kGrid,kDraft,constraintReview} from './cp2k-lab-geometry.mjs';
import {solverChecks,solverPlan,scfExperiment,convergenceShape,gridDesign,gridDraft,admmPair,compareRuns} from './cp2k-lab-convergence.mjs';
import {framesFromText} from './cp2k-lab-paths.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';

export function sitePicker(u,frame,keys,colors,options={}){
  const {bar,field,form,viewer,render,mut,t,note,button,add}=u;
  const fields=keys.map(([k,label])=>field(k,label,'',null,true));
  const target=keys.length>1?field('pick',t('点击分到','Pick into'),keys[0][0],keys):null;
  add(bar(...fields),bar(target,button(t('清空选择','Clear selection'),()=>{for(const [k] of keys)form[k]='';render();})));
  const sets=keys.map(([key])=>indices(mut(key,''),frame.atoms.length));
  const masks=sets.map(ids=>new Set(ids));
  const painted=frame.atoms.map((a,i)=>colors[masks.findIndex(s=>s.has(i+1))]??options.others);
  const onPick=id=>{
    const chosen=keys.findIndex(([key])=>key===(form.pick||keys[0][0]));
    sets.forEach((ids,i)=>{
      const keep=ids.filter(v=>v!==id);
      if(i===chosen&&!ids.includes(id))keep.push(id);
      form[keys[i][0]]=keep.join(' ');
    });
    render();
  };
  add(viewer(frame,{colors:painted,bonds:options.bonds?.(sets.flat()),selected:sets.flat(),onPick,legend:options.legend||
    t('点击原子或填写编号，例如 1 3..5','Pick atoms or enter IDs, e.g. 1 3..5')}));
  if(!sets.flat().length)add(note(t('尚未选中原子。','No atoms selected.')));
  return sets;
}

export const diagnoses={
  'ot-diag':['OT 和对角化同时开启','OT and diagonalization both enabled'],
  'ot-mix':['检查 OT 下的混合设置','Review mixing under OT'],
  'ot-k':['核对非 Γ 点与 OT 的组合','Check non-Γ sampling with OT'],
  'ot-mos':['检查 OT 与额外空轨道','Check extra orbitals with OT'],
  'ot-smear':['常规 OT 与展宽需核对','Check standard OT with smearing'],
  'ot-special':['特殊占据 OT 请逐项核对','Check specialized OT occupations individually'],
  'no-mos':['展宽缺少额外空轨道','Smearing without additional orbitals'],
  'no-solver':['未确认活动求解器','No active solver confirmed'],
  oscillating:['振荡','Oscillation'],stalled:['停滞','Plateau'],falling:['持续下降','Falling'],
  unknown:['证据不足','Unknown'],converged:['已收敛','Converged'],pass:['满足阈值','Within limits'],
  unverified:['截断值缺失','No cutoff evidence'],duplicate:['重复日志','Duplicate log'],rounded:['精度不足','Rounded tie'],
  'method-unknown':['条件缺失','Incomplete method'],'method-mismatch':['条件不符','Different method'],
  conflict:['同名冲突','Name conflict'],verified:['复核通过','Cross-check passed'],unstable:['参照未收敛','Unstable anchor'],
  unchecked:['参照尚未复核','Anchor unchecked'],pending:['复核未完成','Incomplete cross-check'],
  'grid-mismatch':['日志与网格不符','Grid mismatch'],
  missing:['未算','Missing'],failed:['无有效单点','No valid single point'],reference:['缺少参照','No reference'],
  structure:['结构未核实或不一致','Different or unverified structures'],over:['超限','Over limit'],anchor:['参照','Reference'],
  incomplete:['缺少两份已收敛单点','Two converged single points required'],forces:['缺少匹配的原子力','Missing matched forces'],
  unique:['唯一映射','Unique mapping'],count:['原子数不一致','Atom counts differ'],ambiguous:['映射不唯一','Ambiguous mapping'],
  possible:['可调整，仍受其他条件限制','May vary subject to other constraints'],fixed:['已限制','Fixed'],
  unreachable:['当前冻结条件下不可达','Unreachable with fixed sites'],review:['待复核','Review'],
  satisfied:['当前满足','Satisfied'],same:['同号','Same sign'],small:['接近零','Near zero'],flipped:['反号','Reversed']
};

export function designPage(u){
  const {p,page,bar,add,field,form,button,note,h,table,t,el,prepare,first,upload,viewer,jump,preview,go,
    profile,cache,plot,toggle,fold,data,render}=u;
  const word=x=>diagnoses[x]?t(...diagnoses[x]):x;
  const place=t('定位','Source'),state=t('状态','Status'),ids=t('位点','Sites');
  const run=key=>first(key)&&cp2kProbeTables(first(key).text);
  function metrics(rows){
    add(table([t('算例','Case'),state,'E / Ha',t('残差','Residual'),'SCF / s',t('总计 / s','Total / s'),t('峰值 / MiB','Peak / MiB')],
      rows.map(([key,r])=>[key,r?.ok?t('完成','Complete'):r?t('未确认完成','Incomplete'):'—',
        ...[r?.energy,r?.residual,r?.scfSeconds,r?.seconds,r?.peak].map(short)])));
  }
  if(page===15){
    const frame=frameOf(p);
    const sets=sitePicker(u,frame,[['up',t('子晶格 A','Sublattice A')],['down',t('子晶格 B','Sublattice B')]],['#088b85','#e58c37'],
      {legend:t('青色 A，橙色 B。FM 同向，AFM 反向。','Teal A, orange B. Parallel for FM, opposite for AFM.')});
    add(bar(field('moment','|MAGNETIZATION|','1',null,true),field('fm','FM · MULTIPLICITY','',null,true),
      field('afm','AFM · MULTIPLICITY','',null,true)),note(t('请明确两套多重度并复核电子数。此处生成初猜，局域自旋可能改变。',
        'Specify both multiplicities and verify the electron count. Final local spin can differ from the seed.')));
    if(!form.fm||!form.afm||sets.some(set=>!set.length))return;
    const pair=spinPair(p,form);
    add(table([ids,'KIND','FM','AFM',place],pair.assignments.filter(a=>a.sign).map(a=>[
      a.id,a.old+' → '+a.tag,pair.moment,pair.moment*a.sign,jump(a.row)])),
      bar(button('FM + AFM · ZIP',()=>prepare('spin-controls',[['FM',pair.fm],['AFM',pair.afm]]),'primary'),
        ...['fm','afm'].map(k=>button(k.toUpperCase(),()=>preview(pair[k],k.toUpperCase())))));
    for(const mode of ['fm','afm']){
      add(upload(mode,mode.toUpperCase()+' · CP2K .out'));
      if(!first(mode))continue;
      const output=run(mode),rows=spinEvidence(pair,output,mode);
      add(rows.length?table([ids,t('初猜','Seed'),output.mulliken?'Mulliken':'Hirshfeld',state],
        rows.map(r=>[r.id,r.initial,short(r.final),word(r.state)])):note(t('需要收敛的单点结果，核对晶胞、位点顺序、坐标与自旋表。','Check single-point convergence, cell, site order, positions and spin table.'),'warn'));
    }
    return;
  }
  if(page===17){
    add(field('axis',t('沿晶面法向检查','Inspect plane normal'),'2',[['0','a · YZ'],['1','b · ZX'],['2','c · XY']],true));
    const r=periodicReview(p,form.axis),img=r.nearest;
    const normal={from:[0,0,0],to:r.normal.map(v=>v*r.height)};
    add(viewer(r.frame,{vectors:[normal,img],selected:[img.a,img.b],legend:'CELL '+r.geometric+' · POISSON '+(r.electric||'?')+' · '+r.axis+'*'}),
      table([t('设置','Setting'),t('取值','Value'),place],[
        ['CELL / PERIODIC',r.geometric,jump(r.cell)],['POISSON / PERIODIC',r.electric||'?',jump(r.ps)],
        ['PSOLVER',r.method?.expanded,jump(r.method)]]));
    if(r.mismatches.length)add(note(t('周期不一致，复核方向 ','Different periodicities. Check ')+r.mismatches.join(', '),'warn'));
    add(note(t('法向 ','Normal ')+r.normal.map(short).join(' ')+'\n'+t('法向高度 ','Plane height ')+short(r.height)+
      ' Å  · '+t('最大空隙 ','Largest gap ')+short(r.gap)+' Å\n'+t('邻胞最近原子 ','Nearest image pair ')+img.a+' ↔ '+img.b+
      ' · '+short(img.distance)+' Å\n'+t('间隙按原子中心计算。真空层厚度需另作收敛测试。','Distances use atomic centers. Test vacuum convergence separately.')));
    return;
  }
  if(page===18){
    add(upload('new',t('新顺序 · 单帧 XYZ（Å）','New order · one XYZ frame (Å)')),
      bar(field('tol',t('匹配容差（Å）','Tolerance (Å)'),'0.00001',null,true),field('focus',t('高亮旧编号','Highlight old ID'),'1',null,true)));
    const old=frameOf(p),frames=first('new')?framesFromText(old,first('new').text):[u.frame];
    if(!frames[0]){add(note(t('请提供重排后的 XYZ。','Supply the reordered XYZ.')));return;}
    insist(frames.length===1,'仅接受单帧。','Use exactly one frame.');
    const r=orderDraft(p,frames[0],form.tol),focus=r.mapping.pairs[+form.focus-1];
    add(viewer(old,{selected:[+form.focus],legend:t('旧 → 新 ','Old → new ')+form.focus+' → '+(focus?.id||'?')}),
      note((first('new')?.name??t('当前工作台结构','Current workbench frame'))+' · '+word(r.mapping.state),r.files?'':'warn'),
      table([t('旧','Old'),t('元素','Element'),t('新','New'),t('候选','Candidates')],r.mapping.pairs.map(a=>[
        button(String(a.old),()=>{form.focus=String(a.old);render();},'cl-location'),a.element,a.id,a.choices.map(v=>v.id).join(', ')])),
      table([t('引用','Reference'),place,t('原编号','Before'),t('拟写入','Proposed')],r.refs.map(v=>[
        v.route,jump(v.row),v.row.raw,v.next?.join(' ')||v.state])),
      r.files?button(t('预览重排和引用','Preview remap'),()=>preview(r.files,'COORD + IDs'),'primary'):
        note(t('存在未核实的编号、坐标或引用，已暂停改写。','Unverified sites or references prevent remapping.'),'warn'));
    return;
  }
  if(page===19){
    const checks=solverChecks(p,profile);
    add(bar(button(t('核对程序版本','Check engine'),()=>go(2)),button(t('隔离试算','Short trial'),()=>go(6))));
    if(checks.length)add(table([state,t('组合','Combination'),place],checks.map(c=>[
      c.level==='conflict'?t('已知冲突','Known conflict'):word('review'),word(c.code),bar(jump(c.row),jump(c.other))])));
    else add(note(t('未发现已覆盖的冲突。仍需实际核验。','No covered conflicts. Validate the actual run.')));
    add(h(t('可选方案','Alternatives')),note(t('常规 OT 路线移除展宽、混合、额外空轨道和 k 网格。对角化保留采样与展宽，可能增加内存。请核对每一处改动。',
      'Standard OT removes smearing, mixing, extra orbitals and k sampling. Diagonalization retains sampling and smearing and may cost more memory. Review each edit.'),'warn'),
      field('mos',t('展宽缺少空轨道时的 ADDED_MOS','ADDED_MOS if smearing needs extra orbitals'),'4'),
      bar(button(t('预览常规 OT','Preview standard OT'),()=>preview(solverPlan(p,'ot'),'OT',{physics:true})),
        button(t('预览对角化','Preview diagonalization'),()=>preview(solverPlan(p,'diag',form.mos),'DIAGONALIZATION',{physics:true}))));
    return;
  }
  if(page===20){
    add(bar(upload('base',t('原始日志','Baseline output')),upload('variant',t('对照日志','Variant output'))));
    const trial=cache.trial,excluded=['mismatch','unverified-trial'].includes(trial?.state);
    const a=run('base')??(trial && !excluded?cp2kProbeTables(trial.log):null),b=run('variant');
    if(!first('base') && excluded)add(note(t('试算来源待核对，未自动用作对比基准。可导入原始日志或重新试算。',
      'The unverified trial was not used as the baseline. Load a baseline log or run the trial again.'),'warn'));
    if(!first('base') && a)add(note(t('使用当前草稿的短试算。','Using this draft’s short trial.')));
    const runs=[['A',a],['B',b]];
    metrics(runs);
    for(const [label,r] of runs)if(r){
      const k='curve'+label;
      if(r.curves.length>1)add(field(k,label+' · SCF',r.curves.length-1,r.curves.map((c,i)=>[i,'SCF #'+(i+1)]),true));
      const c=convergenceShape({curves:[r.curves[form[k]]??r.curves.at(-1)]});
      add(h(label+' · '+word(c.state)),note(t('尾部步数 ','Tail length ')+c.count+' · '+t('转折 ','Reversals ')+c.turns+' · '+short(c.first)+' → '+short(c.last)),
        plot([c.rows.map(v=>v.residual)],t('残差与迭代序号','Residual vs iteration'),true),
        plot([c.rows.map(v=>v.energy)],'E / Ha'),
        fold('SCF',table(['L','i',t('残差','Residual'),'E / Ha','s'],c.rows.map(v=>[v.line,v.iteration,short(v.residual),short(v.energy),short(v.seconds)]))));
    }
    add(note(t('曲线仅用于提出假设。对照时只改一个适用参数。','Curve shapes suggest hypotheses. Vary one applicable setting at a time.')),
      bar(field('key',t('变量','Variable'),'MAX_SCF',['MAX_SCF','EPS_SCF','ALPHA','STEPSIZE','MINIMIZER']),
        field('new',t('对照值','New value'),''),
        button(t('预览对照','Preview variant'),()=>preview(scfExperiment(p,form.key,form.new),'SCF · '+form.key))));
    return;
  }
  if(page===21){
    add(bar(field('xs','CUTOFF / Ry','250 350 450',null,true),field('ys','REL_CUTOFF / Ry','30 50 70',null,true)),
      h(t('绝对误差阈值，留空忽略','Absolute tolerances. Leave blank to omit.')),
      bar(field('energy','|ΔE| / Ha','0.00001',null,true),field('force','max ΔF / au','0.0001',null,true),
        field('stress','max Δσ / GPa','',null,true)),
      field('factor',t('参照复核倍率','Anchor check factor'),'1.2',null,true),
      upload('grid',t('分批追加完整日志，按 C350_R50.out 命名','Append logs named C350_R50.out'),true));
    const {records,runs,conflicts}=mergeScans([],data('grid'));
    add(bar(upload('checkpoint',t('载入已解压的 grid.json','Load extracted grid.json')),
      first('checkpoint')?button(t('恢复设置并合并','Restore settings and merge'),async()=>{
        const restored=await restoreCheckpoint(p,first('checkpoint').text);
        const merged=mergeScans(records,restored.records);
        insist(JSON.stringify(merged.records).length<=36*1024**2,'结果过多。','Too many results.');
        Object.assign(form,restored.options);
        u.setData('grid',merged.records);u.setData('checkpoint',[]);render();
      }):null,
      records.length?button(t('另存检查点','Save checkpoint')+' · '+records.length,async()=>{
        await u.save('grid-checkpoint',new Map([['grid.json',await scanCheckpoint(p,form,records)]]));
      }):null));
    if(records.length)add(note(t('检查点含结构、结果摘要和日志指纹。仅载入可信来源，保留原始日志。','Checkpoints include structures, result summaries and fingerprints. Load trusted sources and keep original logs.')),
      fold(t('管理已读结果','Manage records'),table(['ID','SHA-256',t('操作','Action')],records.map(r=>[r.name,r.hash.slice(0,16),
        button(t('移除','Remove'),()=>{u.setData('grid',records.filter(x=>x!==r));render();})])),!!conflicts.size));
    if(conflicts.size)add(note(t('同一算例存在不同日志，移除多余项后再判断。','Conflicting logs. Remove alternatives to resolve each case.')+' '+[...conflicts].join(', '),'warn'));
    const design=gridDesign(form.xs,form.ys,runs,form);
    const {points,reference,recommend,next,checks,reliability}=design;
    const unmatched=[...runs.keys()].filter(key=>![...points,...checks].some(q=>q.id===key));
    if (unmatched.length)add(note(t('以下日志不在当前网格中 ','Outside the current grid ')+unmatched.join(', '),'warn'));
    if (points.some(q=>runs.has(q.id)&&!(q.grid?.cutoff>0&&q.grid?.relative>0)))add(note(t(
      '缺少 QS 截断值的结果只供预览，不参与推荐。','Missing QS cutoffs. Preview only. Excluded from recommendations.'),'warn'));
    const cell=q=>{
      const c=el('span',word(q.state)+'\n'+short(q.score),'cl-score');c.dataset.state=q.state;c.title=q.id;return c;
    };
    add(note(t('参照 ','Reference ')+reference+' · '+t('最大误差比 ≤ 1 为达标。建议 ','Max ratio ≤ 1 passes. Candidate ')+(recommend?.id||'—')),
      table(['Ry',...design.ys],design.xs.map((x,i)=>[x,...points.filter(q=>q.i===i).map(cell)])),
      table([t('算例','Case'),'QS / Ry','ΔE / Ha','max ΔF / au','max Δσ / GPa','s',t('缺项','Missing')],points.filter(q=>q.state!=='missing')
        .map(q=>[q.id,[q.grid?.cutoff,q.grid?.relative].map(short).join(' / '),...[q.diff.energy,q.diff.force,q.diff.stress,q.seconds].map(short),q.missing.join(', ')])));
    const present=[...points,...checks].filter(q=>runs.has(q.id));
    if(present.length)add(fold(t('日志证据与排除原因','Evidence and exclusions'),
      table(['ID',state,t('重复 / 精度','Copies / precision'),t('不同 / 缺少的条件','Changed / missing conditions')],
        present.map(q=>[q.id,word(q.state),q.peers.concat(q.rounded?[word('rounded')]:[]).join(', '),
          [...q.evidence.changed,...q.evidence.missing].join(', ')])),present.some(q=>q.peers.length||q.rounded||q.state.startsWith('method'))),
      fold(t('参照的计算条件','Reference method'),JSON.stringify(runs.get(reference)?.conditions??{},null,2)));
    const bundle=items=>prepare('cutoff-grid',items.map(q=>[q.id,gridDraft(p,q.x,q.y,{stress:!!form.stress})]));
    add(bar(button(t('完整扫描 ZIP','Full grid ZIP'),()=>bundle(points)),
      next.length?button(t('建议补算 ','Fill ')+next.map(q=>q.id).join(', '),()=>bundle(next),'primary'):null),
      h(t('更高截断复核','Higher-cutoff checks')),
      note(word(reliability)+' · '+t('逐轴提高并联合提高。参照未复核时建议仅供初筛。只核对日志可见条件，请保留相同的其余输入。',
        'Raise each axis separately and together. Unchecked anchors give provisional candidates. Only printed settings are compared. Keep other inputs identical.'),reliability==='verified'?'good':'warn'),
      table(['ID',state,t('最大误差比','Max ratio')],checks.map(q=>[q.id,word(q.state),short(q.score)])),
      checks.length?button(t('生成复核算例','Prepare checks'),()=>bundle(checks)):null);
    return;
  }
  if(page===22){
    add(bar(field('spacing',t('最大间距（Å⁻¹）','Max spacing (Å⁻¹)'),'0.3',null,true),toggle('gamma','Γ centered',false,true)),
      bar(...['a','b','c'].map(axis=>field(axis,axis+' ×','1',null,true))));
    const frame=frameOf(p);
    const multi=['a','b','c'].map(k=>decimal(form[k]));
    insist(multi.every(v=>Number.isInteger(v)&&v>=1&&v<=1000),'超胞倍数须是正整数。','Use positive integer repeats.');
    const structures=[frame,{...frame,cell:frame.cell.map((v,i)=>v.map(x=>x*multi[i]))}];
    const grids=structures.map(f=>kGrid(f,form.spacing,form.gamma));
    const node=only(p,DFT+'/KPOINTS',true);
    add(note('SCHEME · '+(one(node,'SCHEME')?.raw??t('原文省略','Omitted'))));
    grids.forEach((grid,i)=>{
      add(h(i?t('超胞对照（仅预估）','Supercell estimate')+' · '+multi.join(' × '):t('原始晶胞','Source cell')),
        table(['','|b| / Å⁻¹',t('未取整','Raw'),'N','Δk / Å⁻¹',t('半格偏移','Shift')],grid.map(g=>[
          g.axis+(g.periodic?'':t(' 非周期',' Open')),short(g.length),short(g.exact),g.count,g.periodic?short(g.actual):'—',g.offset])));
    });
    add(bar(button(t('预览原胞网格','Preview source mesh'),()=>preview(kDraft(p,grids[0],form.gamma),'KPOINTS')),
      button(t('核对求解器','Check solver'),()=>go(19))));
    return;
  }
  if(page===23){
    const r=constraintReview(p);
    const marked=r.fixed.axes.flatMap((s,i)=>s?[i+1]:[]);
    const vectors=r.rows.map(v=>v.vector).filter(Boolean);
    add(h(r.run+' · '+(!r.active?t('核对任务类型','Review run type'):r.changes?t('晶胞可变','Variable cell'):t('固定晶胞','Fixed cell'))),
      viewer(r.frame,{selected:marked,vectors,legend:t('圆环标出冻结分数坐标的位点，箭头连接约束距离的最近镜像。','Rings mark fixed fractional components. Arrows connect nearest images for distance constraints.')}),
      table([t('晶胞分量','Cell component'),state],r.components.map(c=>[c.axis,word(c.state)])),
      table([ids,t('冻结方向','Fixed axes')],marked.map(i=>[i,r.fixed.axes[i-1]])));
    if(r.cell)add(table(['CELL_OPT',place],r.cell.rows.map(v=>[v.raw,jump(v)])));
    if(r.kept.length && r.run==='CELL_OPT')add(note(t('同时保持 ','Also enforced ')+r.kept.join(' · ')));
    for(const issue of r.rows.flatMap(v=>v.issues))add(bar(note((issue.code==='cv-index'?
      t('请指定有效的变量编号。','Specify a valid COLVAR index.'):t('请核对约束作用范围。','Check the constraint scope.'))+' '+issue.detail,'warn'),jump(issue.row)));
    if(r.fixed.uncertain.length)add(bar(note(word('review'),'warn'),...r.fixed.uncertain.map(jump)));
    if(r.rows.length)add(table([ids,t('当前 Å','Current Å'),t('目标 Å','Target Å'),state,place],r.rows.map(v=>[
      v.ids.join(' ↔ '),short(v.current),short(v.target),word(v.state),bar(jump(v.row),jump(v.pair))])));
    if(r.changes)add(note(t('变胞会改变固定分数坐标间的距离。请核对晶胞限制和可达性。','Cell changes affect distances between fixed fractional sites. Review reachability.')));
    return;
  }
  if(page===24){
    const kinds=sourceGrid(p,SUB+'/KIND');
    add(note(t('针对已包含 HF 的小体系。请输入各 KIND 的辅助基组，并先核对文件。','Use a small system with HF. Verify each auxiliary basis and the supplied library.')),
      field('file','BASIS_SET_FILE_NAME','BASIS_ADMM'));
    const controls=kinds.map((k,i)=>field('kind'+i,k.args[0]+' · AUX_FIT',
      args(k.rows.find(r=>r.key==='BASIS_SET'&&args(r)[0]==='AUX_FIT'))[1]??''));
    add(bar(...controls),button(t('预览配对 ZIP','Preview paired ZIP'),()=>{
      const aux=Object.fromEntries(kinds.map((k,i)=>[k.args[0],form['kind'+i]]));
      const pair=admmPair(p,aux,form.file);
      prepare('hybrid-controls',[['HF',pair.full],['ADMM',pair.aux]]);
    },'primary'),bar(upload('full','HF · .out'),upload('aux','ADMM · .out')));
    const a=run('full'),b=run('aux'),d=compareRuns(a,b,{requireForces:true});
    metrics([['HF',a],['ADMM',b]]);
    add(d.state==='compared'?note('ADMM − HF · ΔE = '+short(d.energy)+' Ha · max ΔF = '+short(d.force)+' au\nΔt = '+short(d.seconds)+' s · ΔMiB = '+short(d.peak)):
      note(word(d.state),'warn'));
  }
}
