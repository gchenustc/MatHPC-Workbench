import {insist,frameOf,short,bounded} from './cp2k-lab-source.mjs';
import {indices} from './cp2k-lab-geometry.mjs';
import {poolFrames,diverseFrames} from './cp2k-lab-sampling.mjs';
import {labelBatch,readJobs,jobFile} from './cp2k-lab-labels.mjs';
import {matchLabels,inspectDataset,rawDataset} from './cp2k-lab-dataset.mjs';
import {localError} from './cp2k-lab-validation.mjs';
import {exportTable} from './cp2k-lab-experiment-view.mjs';

const names={center:['接近均值','Near center'],diverse:['差异大','Diverse'],contact:['近接触','Close contact'],ok:['通过','OK'],
  missing:['缺参考','Missing reference'],invalid:['已拦截','Blocked'],prediction:['缺预测','Missing prediction'],duplicate:['重复','Duplicate'],force:['力超限','Force outlier']};
const show=(u,k)=>names[k]?u.t(...names[k]):k;
function clearMatching(u){
  for(const to of [53,55]){
    delete u.cache['labels'+to];
    for(const key of ['jobs','reference','dumps','pressure'])u.setData(key,[],to);
  }
  delete u.cache.focused;
  u.forms.delete(54);
}
function pick(u){
  const {add,bar,t,form,field,note,first,cache,button,table,upload,viewer,p,render,go}=u;
  add(note(t('普通 XYZ 沿用输入中的元素顺序和晶胞，变胞请同时选 .cell。dump 按 ID 排序并扣除盒子原点。未上传时使用当前输入。','Plain XYZ uses the input order and cell. Add .cell if the cell changes. Dumps are sorted by ID and translated to the box origin. Without an upload, use the input frame.')),
    bar(upload('positions',t('构型 · XYZ 或 dump','Frames · XYZ or dump')),upload('boxes',t('逐步晶胞 · .cell','Cell per step · .cell'))),
    bar(field('units',t('dump 长度单位','Dump unit style'),'',[['',t('读表头','Use header')],'metal','real']),
      field('types',t('按类型号列元素 · 可选','Elements by type · optional'),''),field('cellStride',t('XYZ 步号间隔','XYZ step interval'),1)),
    bar(field('mode',t('策略','Strategy'),'mixed',[['mixed',t('代表与异常','Representative + alerts')],['diverse',t('多样性','Diversity')],['alerts',t('仅近接触','Close contacts only')]]),
      field('count',t('最多保留','Keep up to'),8),field('stride',t('每隔几帧取样','Sample every N frames'),1),
      field('range',t('近邻半径 / Å','Neighbor range / Å'),4),field('minimum',t('近接触阈值 / Å','Contact limit / Å'),.6)),
    note(t('按近邻距离分布、元素对和晶胞特征标准化，先选中心，再逐次选取与已选集合距离最远的帧。相同特征可合并，请复核近接触。','Features use scaled radial distributions, element pairs and cells. Select a center then sample the farthest remaining frames. Equal descriptors may collapse. Review close contacts.')),
    button(t('筛选构型','Select configurations'),()=>{
      delete cache.pool;delete form.keep;delete form.at;
      try{
        const text=first('positions')?.text;
        insist(!first('boxes')||text,'请选择配套的 XYZ。','Select the matching XYZ.');
        const frames=poolFrames(/^\s*ITEM:/.test(text)?null:frameOf(p),text,{types:form.types,units:form.units,cells:first('boxes')?.text,stride:form.cellStride});
        const result=diverseFrames(frames,form);
        cache.pool={frames,result,settings:selectionKey(form)};
        form.keep=result.selected.map(x=>x.frame.index+1).join(' ');
      }finally{render();}
    },'primary'));
  if(!cache.pool)return;
  const {frames,result,settings}=cache.pool,ids=result.selected.map(x=>x.frame.index+1);
  if(selectionKey(form)!==settings)return add(note(t('筛选条件已变化，请重新筛选。','Settings changed. Select frames again.'),'warn'));
  add(note(t('轨迹帧 / 已检查 / 近接触 / 建议保留','Frames / checked / contacts / suggested')+' · '+[frames.length,result.checked,result.alerts.length,ids.length].join(' / '),result.alerts.length?'warn':'good'),
    table([t('帧','Frame'),t('步','Step'),t('原因','Reason'),t('最近 / Å','Closest / Å'),'IDs',t('特征距离','Feature distance')],result.selected.map(x=>
      [x.frame.index+1,x.frame.step,show(u,x.reason),short(x.distance),x.sites.join(' '),short(x.separation)])),
    bar(field('keep',t('保留帧序号 · 支持 1..5','Keep frame numbers · ranges like 1..5'),'',null,true),
      button(t('送入批量标注','Use for labeling'),()=>{
        insist(settings===selectionKey(form),'筛选条件已变化，请重新筛选。','Settings changed. Select frames again.');
        const list=indices(form.keep,frames.length);
        insist(list.length&&list.length<=240&&new Set(list).size===list.length,'请选 1–240 个不同编号。','Select 1–240 distinct frames.');
        cache.frames=list.map(k=>frames[k-1]);delete cache.jobs;clearMatching(u);go(52);
      },'primary')),
    exportTable(u,'selected-frames',['frame','step','reason','distance_A','ids','separation'],result.selected.map(x=>[x.frame.index+1,x.frame.step,x.reason,short(x.distance),x.sites.join(' '),x.separation])));
  if(!form.keep.trim())return;
  const list=indices(form.keep,frames.length);
  if(!list.length)return;
  add(field('at',t('查看构型','Inspect configuration'),list[0],list.slice(0,240).map(String),true));
  const frame=frames[+form.at-1];
  add(viewer(frame,{legend:'#'+form.at+' · '+frame.atoms.length+' '+t('个原子','atoms')}));
}
const selectionKey=f=>JSON.stringify([f.mode,f.count,f.range,f.stride,f.minimum,f.types,f.units,f.cellStride]);
function batch(u){
  const {add,bar,t,form,field,note,button,cache,table,go,prepare,preview,p,toggle}=u;
  const frames=cache.frames||[frameOf(p)];
  add(bar(button(t('重新筛选','Select frames'),()=>go(51)),cache.frames?button(t('改用当前输入','Use input frame'),()=>{
    delete cache.frames;delete cache.jobs;clearMatching(u);u.render();
  }):null),note((cache.frames?t('已选构型','Selection'):t('当前输入','Current input'))+' × '+frames.length+' · '+frames[0].atoms.length+' '+t('位点','sites')),
    bar(field('engine',t('参考计算','Reference solver'),'cp2k',[['cp2k','CP2K'],['vasp','VASP']],true),
      field('group',t('来源组 · 同一条轨迹使用同一组','Source group · keep a trajectory together'),'run1'),
      field('start',t('首个任务号','Starting ID'),1)),
    form.engine==='cp2k'?bar(toggle('stress',t('计算分析应力','Calculate analytical stress'),true),
      note(t('沿用当前 CP2K 的 KIND、基组、泛函和电子设置。请核对位点顺序、边界与外部库。','Reuses current KIND, basis, functional and electronic settings. Review site order, boundaries and external libraries.'))):
    bar(field('mesh',t('Γ 中心 k 网格','Γ-centered mesh'),'1 1 1'),field('encut','ENCUT / eV',520),
      note(t('使用静态非自旋极化模板，带 ISIF=2。按 POSCAR 顺序自备 POTCAR，清单中保存原始映射。','Static spin-unpolarized calculation with ISIF=2. Supply POTCAR in POSCAR order. The manifest preserves the original mapping.'))),
    bar(field('model',t('另生成预测对照','Optional prediction'),'none',[['none',t('仅标注','Labels only')],['deepmd','DeepMD'],'sw','tersoff','eam/alloy',['lj',t('LJ 合成对照','Synthetic LJ control')]],true)));
  if(form.model!=='none'){
    add(form.model==='lj'?bar(field('epsilon','ε / eV',.01),field('sigma','σ / Å',2),field('radius',t('截断 / Å','Cutoff / Å'),5)):
      field('modelFile',t('自备模型文件名','Model file to supply'),'frozen_model.pb'),
      note(t('在 predict 目录放入匹配的势或模型并运行 in.validate。核对类型顺序和编译包，必要时先加载 DeepMD 插件。使用 metal 与纯维里压力。','Place the matching model or potential under predict, then run in.validate. Verify type order and packages. Load the DeepMD plugin if needed. Uses metal units and virial-only pressure.'),'warn'));
  }
  add(button(t('预览标注任务','Preview label jobs'),async()=>{
    const batch=await labelBatch(p,frames,form);
    prepare('labels',batch.sets,{physics:true});cache.jobs=batch.jobs;clearMatching(u);
  },'primary'),note(t('请另存每个任务的 WBL 编号清单，回读时匹配 CP2K 标准输出或 VASP OUTCAR。这里不提交作业。','Keep the WBL manifest for each case. Match it with CP2K standard output or VASP OUTCAR later. Jobs are not submitted here.')));
  if(!cache.jobs)return;
  add(u.h(t('上次生成的清单','Last generated manifest')),table(['ID',t('来源组','Source'),t('帧','Frame'),t('参考','Reference'),t('预测','Prediction')],
    cache.jobs.map(j=>[j.id,j.group,j.frame.index+1,j.engine,j.model])),
    bar(button(t('另存完整清单','Save full manifest'),()=>preview(new Map([['labels.json',jobFile(cache.jobs)]]),'label-manifest',{exportOnly:true})),
      button(t('验证预测','Validate predictions'),()=>go(53)),button(t('整理训练集','Prepare dataset'),()=>go(55))));
}

function load(u){
  const {cache,add,bar,t,page,table,go,upload,data,button,note,render}=u,validate=page===53,key='labels'+page;
  add(note(t('按任务编号与原子映射核对。请为不同批次设置互不重复的起始号，先选清单，再多选输出文件。','Matching uses task IDs and site order. Number batches uniquely. Load manifests first, then select multiple output files.')),
    bar(upload('jobs',t('标注清单 · JSON','Label manifests · JSON'),true),
      upload('reference',t('参考 · CP2K 输出或 OUTCAR','Reference · CP2K output or OUTCAR'),true)),
    !data('jobs').length&&cache.jobs?note(t('将沿用上次生成的清单','Will use the last generated manifest')+' × '+cache.jobs.length):null);
  if(validate)add(bar(upload('dumps',t('预测 · WBL 编号.dump','Predictions · WBL number.dump'),true),upload('pressure',t('可选 · 含 WB_PRESSURE 的日志','Optional · logs with WB_PRESSURE'),true)),
    note(t('只比较同一结构上的力和势能应力。压力为正表示压缩，不含动能。不同势的总能量不能直接相减。','Compare forces and potential stresses on the same structure. Positive pressure means compression. Kinetic energy is excluded. Total energies have different zeros.')));
  add(bar(button(t('生成标注','Create labels'),()=>go(52)),button(t('核对并回读','Match and load'),async()=>{
    delete cache[key];
    if(validate){delete cache.focused;u.forms.delete(54);}
    try{
      const jobs=data('jobs').length?await readJobs(data('jobs')):cache.jobs;
      insist(jobs?.length&&data('reference').length,'请选择清单和对应的计算结果。','Choose the manifests and corresponding outputs.');
      cache[key]=matchLabels(jobs,data('reference'),{dumps:data('dumps'),pressure:data('pressure'),evaluate:validate});
    }finally{render();}
  },'primary')));
  const match=cache[key];
  if(!match)return;
  if(match.unused.length)add(note(t('无法归属','Unmatched')+' · '+match.unused.join(', '),'warn'));
  const good=match.rows.filter(x=>x.state==='ok');
  add(note(t('核对通过','Matched')+' '+good.length+' / '+match.rows.length,match.complete?'good':'warn'),
    table(['ID',t('来源','Source'),t('核对','Check'),...(validate?['RMSE / eV Å⁻¹','RMSE / GPa',t('最差 ID','Largest ID')]:['E / eV'])],
      match.rows.map(r=>[r.job.id,r.job.engine+' · '+r.job.group,r.error?u.err(r.error):show(u,r.state),
        ...(validate?[short(r.result?.force.rmse),short(r.result?.stress?.rmse),r.result?.worst.id]:[short(r.reference?.energy)])])));
  if(!good.length)return;
  if(validate)comparison(u,good.map(x=>x.result));
  else if(match.complete)dataset(u,good.map(x=>x.reference));
  else add(note(t('请补齐文件或使用对应的清单。存在未核实记录时暂停训练集导出。','Complete the upload or select matching manifests. Resolve all rows before dataset export.'),'warn'));
}
function comparison(u,results){
  const {add,t,table,bar,field,form,go,button,note,cache}=u;
  add(bar(field('case',t('逐构型检查','Inspect case'),results[0].job.id,results.map(x=>x.job.id),true),
    button(t('在三维结构中定位','Locate in 3D'),()=>{
      cache.focused=result;u.forms.delete(54);go(54);
    },'primary')));
  const result=results.find(x=>x.job.id===form.case)??results[0],{job,force,atom,species,tensor,ref,pred}=result;
  add(u.h(job.id+' · '+job.engine+' → '+pred.source),note(t('分量统计按 3N 项计算，矢量长度按 N 个原子计算。','Component statistics use 3N terms. Vector lengths use N sites.')),
    table(['eV/Å','MAE','RMSE','Max'],[{element:t('力分量','Components'),...force},{element:t('力差长度','Vector length'),...atom},...species].map(x=>
      [x.element,short(x.mae),short(x.rmse),short(x.max)])),
    tensor?table(['GPa',t('参考','Reference'),t('预测','Prediction'),'Δ'],[[0,0],[1,1],[2,2],[0,1],[0,2],[1,2]].map(([i,j])=>
      ['xyz'[i]+'xyz'[j],short(ref.stress[i][j]),short(pred.stress[i][j]),short(tensor[i][j])])):
      note(t('缺少可配对的应力，保留力的核对结果。','Force results only. No matched stress tensor.'),'warn'),
    exportTable(u,'validation',['id','solver','model','components_mae_eVA','components_rmse_eVA','max_norm_eVA','worst_id','stress_rmse_GPa'],
      results.map(x=>[x.job.id,x.job.engine,x.pred.source,x.force.mae,x.force.rmse,x.atom.max,x.worst.id,x.stress?.rmse])));
}
function errors(u){
  const {cache,add,t,table,button,bar,go,note,viewer,field,form,render}=u,result=cache.focused??cache.labels53?.rows.find(x=>x.result)?.result;
  add(button(t('返回配对','Match results'),()=>go(53)));
  if(!result)return add(note(t('请先导入同构型的参考力和预测力。','Load matching reference and predicted forces first.')));
  const {rows,job}=result;
  add(bar(field('site',t('位点序号','Site number'),result.worst.index+1,null,true),field('radius',t('邻居半径 / Å','Neighborhood / Å'),3,null,true),
    field('threshold',t('超限 / eV Å⁻¹','Threshold / eV Å⁻¹'),.2,null,true),field('factor',t('矢量缩放 · Å²/eV','Vector scale · Å²/eV'),.5,null,true)));
  const index=bounded(form.site,1,rows.length,true)-1,{colors,vectors,exceed,neighbors}=localError(result,{...form,index});
  const site=rows[index],jump=n=>{form.site=String(n);render();};
  add(viewer(job.frame,{colors,vectors,selected:[index+1],onPick:jump,legend:job.id+' · '+t('点击原子查邻居','Pick an atom for its neighbors')}),
    note(t('青色低于阈值一半，橙色接近阈值，红色超限。箭头为预测减参考，最多绘制 500 个。','Teal below half the threshold, amber below it, red at or above it. Arrows show prediction minus reference for up to 500 sites.')),
    bar(button(t('最大误差','Largest error'),()=>jump(result.worst.index+1)),note(t('超限位点','Above threshold')+' '+exceed+' / '+rows.length,exceed?'warn':'good')),
    u.h('#'+(index+1)+' · '+site.element+' · ID '+site.id+' · |ΔF| '+short(site.error)+' eV/Å'),
    table(['eV/Å','x','y','z'],[[t('参考','Reference'),...site.ref.map(short)],[t('预测','Prediction'),...site.pred.map(short)],['ΔF',...site.delta.map(short)]]),
    u.h(t('局部环境','Local environment')+' · '+neighbors.length),
    table(['ID',t('元素','Element'),'Å','|ΔF| / eV Å⁻¹'],neighbors.slice(0,500).map(x=>[button(String(x.id),()=>jump(x.index+1),'cl-link'),x.element,short(x.distance),short(x.error)])),
    exportTable(u,'force-errors-'+job.id,['id','element','fx','fy','fz','pred_x','pred_y','pred_z','dx','dy','dz','norm_eVA'],rows.map(x=>[x.id,x.element,...x.ref,...x.pred,...x.delta,x.error])));
}
function dataset(u,labels){
  const {add,bar,t,field,form,toggle,table,note,button,preview}=u;
  add(u.h(t('按整条轨迹分组','Group whole trajectories')),
    note(t('组名排序后按组数近似划分，同组不会拆分。来源不足会留空验证集或测试集。请让相关轨迹使用同一组名。','Split by sorted source groups, keeping each group intact. Too few groups can leave empty validation or test sets. Assign related runs to the same group.')),
    bar(field('val',t('验证组 %','Validation groups %'),10,null,true),field('test',t('测试组 %','Test groups %'),10,null,true),
      field('maxForce',t('最大 |F| / eV Å⁻¹','Maximum |F| / eV Å⁻¹'),30,null,true),field('minDistance',t('最小间距 / Å','Minimum distance / Å'),.45,null,true),
      toggle('virial',t('含维里 · 需三维周期应力','Include virials · needs periodic stress'),false,true)));
  const r=inspectDataset(labels,form);
  add(note(t('训练 / 验证 / 测试 / 排除','Train / validation / test / excluded')+' · '+[r.counts.train,r.counts.validation,r.counts.test,r.excluded].join(' / '),
    r.excluded||!r.counts.validation||!r.counts.test?'warn':'good'),
    table(['ID',t('组','Group'),t('划分','Split'),t('检查','Check'),'max |F|'],r.rows.map(q=>[q.id,q.group,q.split,show(u,q.state)+(q.duplicate?' → '+q.duplicate:''),short(q.peak)])),
    note(t('输出 DeepMD raw 文本和来源清单。用 dpdata 转为 deepmd/npy 后训练。请复核排除项、能量基准和实际留出组。','Writes DeepMD raw text and provenance. Convert to deepmd/npy with dpdata for training. Review exclusions, energy reference and actual held-out groups.')),
    r.counts.train?button(t('预览 DeepMD 数据集','Preview DeepMD dataset'),()=>preview(rawDataset(r),'deepmd-data',{exportOnly:true,physics:true}),'primary'):null);
}
export function labelPage(u){
  if(u.page===51)return pick(u);
  if(u.page===52)return batch(u);
  if(u.page===54)return errors(u);
  return load(u);
}
