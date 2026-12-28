import {frameOf,parseDraft,short,insist,sourceGrid,SUB,DFT,one,get} from './cp2k-lab-source.mjs';
import {restartEvidence,freshGuess,aimdPlan,aimdDraft,needs,printPlan,checkPrinted} from './cp2k-lab-dynamics.mjs';
import {framesFromText,inspectPath,pathDraft,cvDefinitions,sampling,histograms,sampleTrajectory,topologyFromPsf,regionReview,topologyBonds,biasCurves} from './cp2k-lab-paths.mjs';
import {sitePicker} from './cp2k-lab-design-view.mjs';

const explanations={
  log:['需提供上一步完整日志','Supply the previous full log'],failed:['未核实所需阶段完成','Required stage not confirmed complete'],
  restart:['请提供上一步写出的同名重启文件','Supply the preceding restart with its expected filename'],
  incompatible:['重启状态、晶胞、位点、时间或项目不符','Restart state, cell, sites, time or project differ'],
  segment:['步号回退或超出当前区间','Steps reset or outside range'],
  ready:['可以准备该阶段','Stage available'],local:['当前输入','Current input'],unchecked:['待核对','Unchecked'],
  name:['名称待核对','Check filename'],order:['原子顺序或拓扑编号需核对','Review site order or topology IDs'],
  missing:['缺少所需文件或内容','Required file or state missing'],ensemble:['系综或热浴不符','Ensemble or thermostat mismatch'],
  present:['文件中存在','Present in file'],implicit:['隐式查找','Implicit search'],unused:['未使用','Unused'],
  changed:['结构或参数已改变','Structure or parameters changed'],'inputs-match':['输入签名相同','Input signatures match'],
  'file-syntax':['移除文件名引号，注释另起一行','Remove quotes and put comments on a separate line'],
  unverified:['待核实','Unverified'],read:['已回读','Read'],duplicate:['重复编号','Repeated ID'],unknown:['无法确认','Unknown'],
  partition:['请选择非空 QM 区并保留 MM 位点','Select QM sites and retain MM sites'],topology:['缺少匹配的 PSF 拓扑','Matching PSF required'],
  types:['请核对拓扑中的名称、类型和顺序','Check topology names, types and order'],charges:['原子电荷不全','Incomplete charges'],
  'qm-charge':['请指定 QM 区整数电荷','Specify integer QM charge'],'link-kind':['请指定已有的连接原子 KIND','Select an existing link KIND'],
  'duplicate-qm':['原有 QM_KIND 重复占用了同一位点','A site is assigned to multiple QM_KIND entries'],
  coupling:['当前 QS 方法不适用所选静电耦合。请复核原文或改选适用的耦合。','The QS method is incompatible with this coupling. Review the source or choose a compatible mode.'],
  'grid-conflict':['GAUSS 需要开启 COMMENSURATE，原文明确关闭。','GAUSS requires COMMENSURATE, explicitly off in the source.'],
  geep:['GAUSS 需提供势展开文件或指定 2–15 个高斯函数。','GAUSS requires a potential expansion file or 2–15 GEEP functions.'],
  'mm-partial':['部分周期体系请先在原文设定 MM/POISSON。','For partial periodicity, define MM/POISSON explicitly in the source.'],
  'mm-period':['请核对原文 MM/POISSON 的周期与 Ewald 设置。','Check MM/POISSON periodicity and Ewald settings.'],
  'mm-grid':['请核对 Ewald 的 GMAX 网格，示例每轴 1–4096。','Check the Ewald GMAX grid (preset range 1–4096 per axis).'],
  'duplicate-kind':['KIND 名称不唯一','Ambiguous KIND name'],
  'custom-link':['原 LINK 包含定制参数，请在原文中保留并调整。','Custom LINK parameters require editing the original entries.'],
  'qm-kind':['QM 位点缺少 KIND','Missing QM kind'],bond:['检查键的两个编号','Check bond IDs'],'duplicate-link':['重复的边界键','Duplicate link'],
  files:['请提供安全的 PSF 与参数文件名','Check PSF and parameter filenames'],review:['请先确认拓扑与分区','Confirm topology and region first']
};
const tag=i=>'W'+String(i+1).padStart(2,'0');
const restartControls=['POS','CELL','VEL','COUNTERS','THERMOSTAT'];
export function motionPage(u){
  const {p,page,bar,add,field,toggle,form,button,note,h,table,t,prepare,first,upload,viewer,jump,preview,plot,fold,
    data,cache,render,el,mut}=u;
  const word=x=>explanations[x]?t(...explanations[x]):x;
  const state=t('状态','Status'),place=t('定位','Source'),check=t('复核','Review'),original=t('原文','Source');
  if(page===25){
    add(note(t('按顺序生成独立目录。每次只开放一个阶段。保留初始草稿，另选上一步的完整输出和重启文件。示例数值需按体系复核。',
      'Prepare one folder at a time. Keep the initial draft and select the preceding log and restart. Review all example values.')),
      bar(field('start',t('初温 K','Start K'),'50',null,true),field('end',t('目标 K','Target K'),'300',null,true),
        field('dt','Δt / fs','0.5',null,true),field('tau','CSVR τ / fs','50',null,true)),
      bar(...[['geo','GEO_OPT',200],['heat',t('升温','Heat'),500],['nvt','NVT',2000],['nve','NVE',5000]].map(([k,label,n])=>field(k,label,n,null,true))));
    const series=aimdPlan(form);
    add(table([t('目录','Folder'),t('任务','Task'),t('步数','Steps'),t('继承','Inherit')],series.map(q=>[q.dir,q.ensemble||q.run,q.count,q.inherit.join(', ')])),
      field('stage',t('准备阶段','Prepare stage'),0,series.map(q=>[q.index,q.dir]),true));
    const i=Number(form.stage),prev=series[i-1];
    if(i)add(note(t('逐段重新计步。核对上段日志和重启来自同一次计算，尤其是不同重复试验。','Each stage starts a new step count. Verify that the log and restart come from the same run, especially with repeats.')),
      bar(upload('log'+i,prev.dir+'.out'),upload('restart'+i,prev.dir+'.restart')));
    const r=aimdDraft(p,series,i,{log:first('log'+i)?.text,restart:first('restart'+i)});
    add(note(word(r.gate.state),r.files?'':'warn'));
    if (r.gate.result) {
      const v=r.gate.result,info=r.gate.info;
      add(table([t('前段证据','Prior evidence'),'PROJECT','RUN_TYPE','ENSEMBLE',t('末步','Last step'),'fs'],[
        [t('日志','Log'),v.project,v.runType,v.md.ensemble,v.steps.at(-1),short(v.md.time)],
        ...(info?[[t('重启','Restart'),info.project,info.run,info.ensemble,info.step,short(info.time)]]:[])]));
    }
    if(r.files)add(fold(t('衔接清单','Dependencies'),JSON.stringify(r.manifest,null,2)),
      button(t('预览本阶段 ZIP','Preview stage ZIP'),()=>prepare(r.stage.dir,[[r.stage.dir,r.files]]),'primary'));
    return;
  }
  if(page===26){
    add(note(t('WFN 只读取文件名和大小。同名或输入签名一致均不能证明波函数兼容。','Only the WFN name and size are inspected. Names or input signatures cannot guarantee wavefunction compatibility.')),
      bar(upload('restart','EXT_RESTART'),upload('wfn','WFN',false,true),upload('input',t('生成 WFN 的原始单文件输入','Source INP for WFN'))));
    const text=first('input')?.text;
    if(text && cache.wfn?.text!==text)add(button(t('读取来源输入','Read source input'),async()=>{
      const origin=await parseDraft('origin.inp',new Map([['origin.inp',text]]),p.schema);
      insist(!origin.error,origin.error,origin.error);
      cache.wfn={text,origin};render();
    }));
    const r=restartEvidence(p,{restart:first('restart'),wfn:first('wfn'),origin:text && cache.wfn?.text===text?cache.wfn.origin:null});
    add(table([t('项目','Item'),t('来源','Source'),state,place],r.rows.map(v=>[
      v.key,(v.name||v.guess||'—')+(v.shadowed?'\n'+t('与本地值并存','Also set locally'):''),
      [word(v.state),...(v.issues??[]),v.differs?'Δ '+v.key:''].filter(Boolean).join(' · '),bar(jump(v.row),v.local!==v.row?jump(v.local):null)])),
      bar(button(t('仅重置波函数初猜','Reset WFN guess only'),()=>preview(freshGuess(p),'SCF_GUESS ATOMIC')),
        button(t('同时移除 EXT_RESTART','Also remove EXT_RESTART'),()=>preview(freshGuess(p,true),'ATOMIC · EXT_RESTART'))));
    return;
  }
  if(page===27){
    const names={msd:'MSD',vacf:'VACF',kinetic:t('动能配对','Kinetic matching'),forces:t('原子力','Forces'),
      variable:t('变胞','Cell changes'),pressure:t('压力与应力','Pressure & stress')};
    add(bar(...Object.keys(needs).map(k=>toggle(k,names[k],['msd','vacf'].includes(k),true))),
      toggle('old',t('仅核对现有打印设置','Inspect existing output plan only'),false,true));
    const goals=Object.keys(needs).filter(k=>form[k]);
    const base=printPlan(p,goals,{},true),custom={};
    if(!form.old){
      const defaults=printPlan(p,goals);
      for(const r of defaults.rows){
        const k=r.key;
        add(bar(field(k+'i',k+' · EACH MD',1,null,true),
          field(k+'f','FILENAME',r.filename.slice(1),null,true),field(k+'a','ADD_LAST','NO',['NO','NUMERIC','SYMBOLIC'],true)));
        custom[k]={interval:form[k+'i'],file:form[k+'f'],last:form[k+'a']};
      }
    }
    const plan=form.old?base:printPlan(p,goals,custom);
    add(table([t('输出','Output'),original,'EACH MD',t('预计常规帧','Regular frames'),t('可能补末帧','Possible last'),'B'],
      plan.rows.map(r=>[r.key+'\n'+(r.filename??'—'),[r.old.file,r.old.interval].filter(v=>v!=null).join(' · ')||'—',
        r.interval,r.count,r.extra?'+1':'—',r.bytes])),
      note(t('常规共同步数 ','Regular shared steps ')+(plan.together??'?')+' · '+t('同步间隔 ','Stride ')+(plan.sync??'?')+
        ' · ≈ '+(plan.estimate??'?')+' B\n'+t('估算按完整运行计算。ADD_LAST 仅尝试补末步。','Estimates assume completion. ADD_LAST only attempts an extra last record.')));
    for(const [file,keys] of plan.collisions)add(note(t('同名冲突 ','Filename conflict ')+file+' · '+keys.join(' / '),'warn'));
    if(plan.draft)add(button(t('预览打印设置','Preview print plan'),()=>preview(plan.draft,'MD · PRINT'),'primary'));
    add(upload('actual',t('多选运行产物（精确文件名）','Select actual outputs by exact filename'),true));
    if(data('actual').length){
      const files=new Map(data('actual').map(f=>[f.name,f]));
      insist(files.size===data('actual').length,'文件名重复。','Duplicate names.');
      const result=checkPrinted(plan,files);
      add(h(t('已读共同步号数 ','Observed shared step count ')+result.common),
        table([t('文件','File'),state,t('记录','Records'),'Δ','B'],result.rows.map(r=>[r.name,word(r.state),r.count,r.delta,r.bytes])));
    }
    return;
  }
  if(page===28){
    add(note(t('端点和途经构型均用当前晶胞，XYZ 坐标单位为 Å。逐帧几何检查不能证明路径收敛。',
      'XYZ coordinates use Å and the source cell. Geometry checks cannot establish path convergence.')),
      bar(upload('end',t('终点 XYZ','Final XYZ')),upload('via',t('途经帧 XYZ（按顺序）','Waypoints in one XYZ'))),
      bar(field('images',t('含端点图像数','Images incl. ends'),'7',null,true),field('radius',t('碰撞阈值 Å','Collision threshold Å'),'0.7',null,true),
        field('spring','K_SPRING','0.02'),field('proc','NPROC_REP','1'),
        field('maxSteps',t('DIIS 步数上限（可留空）','DIIS step limit (optional)'),'')),
      bar(toggle('minimumImage',t('最小镜像','Nearest image'),true,true),toggle('confirmOrder',t('已核对所有帧的原子顺序','I verified site order across frames'),false,true)));
    if(!first('end'))return;
    const frame=frameOf(p),ends=framesFromText(frame,first('end').text);
    insist(ends.length===1,'只接受一个终点。','Supply one final frame.');
    const waypoints=first('via')?framesFromText(frame,first('via').text):[];
    const path=inspectPath(p,ends[0],{...form,waypoints});
    add(field('image',t('查看图像','Inspect image'),0,path.rows.map(r=>[r.index,'#'+(r.index+1)]),true));
    const current=path.rows[form.image];
    add(viewer(path.frames[form.image],{selected:current.nearest?.ids??[],legend:t('最近原子对','Nearest pair')}),
      plot([path.rows.map(v=>v.nearest?.length)],t('最小间距 / Å','Minimum separation / Å')),
      table(['#',t('最近原子对','Nearest pair'),'Å',t('碰撞数','Clashes'),t('冻结冲突','Fixed conflicts')],
        path.rows.map(r=>[button(String(r.index+1),()=>{form.image=String(r.index);render();},'cl-location'),r.nearest?.ids.join(' ↔ '),short(r.nearest?.length),
          r.collisions,r.forbidden.map(v=>v.id+' '+v.mask).join(', ')])));
    if(current.collisions)add(table(['#i ↔ #j','Å',t('偏移','Shift')],current.pairs.map(v=>[v.ids.join(' ↔ '),short(v.length),v.shift.join(' ')])));
    if(path.crossings.length)add(table([t('区段','Segment'),'#',t('周期跨越','Image shifts')],path.crossings.map(r=>[r.segment,r.id,r.shift.join(' ')])));
    if(path.blocked)add(note(t('请先处理碰撞、冻结或未明约束。可插入绕行帧后再核对。','Check collisions and fixed or unresolved constraints. Supply waypoints and inspect again.'),'warn'));
    else add(button(t('预览 NEB 副本','Preview NEB copy'),()=>preview(pathDraft(p,path,form.spring,form.proc,form.maxSteps),'CI-NEB'),'primary'));
    return;
  }
  if(page===29){
    const cvs=cvDefinitions(p);
    add(bar(field('kind',t('偏置','Bias'),'umbrella',[['umbrella',t('伞形采样','Umbrella sampling')],['meta',t('元动力学','Metadynamics')]],true),
      field('cv','COLVAR',0,[[0,t('新增','New')],...cvs.map(c=>[c.id,c.id+' · '+c.type+' '+c.ids.join(' ')])],true)));
    const meta=form.kind==='meta',cv=cvs[Number(form.cv)-1];
    const frame=frameOf(p);
    if(!cv){
      add(field('type',t('集体变量类型','Collective variable'),'DISTANCE',['DISTANCE','ANGLE','TORSION'],true));
      sitePicker(u,frame,[['sites',t('按顺序选择原子','Pick atoms in order')]],['#139994']);
    }else add(viewer(frame,{selected:cv.ids,legend:cv.type+' '+cv.ids.join(' ')}),bar(jump(cv.row)));
    const unit=(cv?.type??form.type)==='DISTANCE'?'Å':'°';
    if(meta)add(bar(field('height','WW / Ha','0.001',null,true),field('every','NT_HILLS','30',null,true),
      field('width',t('宽度 ','Width ')+unit,'0.1',null,true)));
    else add(bar(field('start',t('起点 ','From ')+unit,'1',null,true),field('end',t('终点 ','To ')+unit,'1.2',null,true),
      field('count',t('窗口数','Windows'),'5',null,true),field('k','K / au','0.1',null,true)));
    if(!cv&&!form.sites)return;
    const design=sampling(p,meta?{...form,start:1,end:1,count:1}:{...form,width:0.1});
    add(note('COLVAR '+design.id+' · '+short(design.current)+unit+(meta?'':' · Δ = '+short(design.delta)+unit)));
    const curve=biasCurves(design);
    add(plot(curve.values,(meta?t('当前位置的单个高斯丘','One Gaussian at the current value'):t('各窗谐势','Harmonic windows'))+
      ' · U (Ha) · CV ('+unit+')',false,{...curve,centers:design.centers.map(c=>c.x)}),
      note((design.periodic?t('二面角按 360° 展开。','Torsions unwrapped over 360°. '):'')+(meta?
        t('单丘宽度 ','Single hill width ')+short(design.width)+unit+' · SCALE '+short(design.width*design.factor):
        t('灰线为中心，橙线为当前值（范围内）。势能曲线不代表采样概率。','Gray marks centers. Orange marks the current value when visible. Bias curves do not predict sampling probabilities.'))));
    if(!meta)add(table([t('窗口','Window'),t('连续坐标','Unwrapped'),t('中心','Target')],design.centers.map((r,i)=>[tag(i),short(r.x),short(r.target)])));
    add(button(t('预览采样 ZIP','Preview sampling ZIP'),()=>prepare(meta?'metadynamics':'umbrella',design.files.map((f,i)=>[tag(i),f])),'primary'),
      upload('samples',t('各窗口轨迹 W01.xyz、W02.xyz 等','Window trajectories W01.xyz, W02.xyz, …'),true),
      note(t('用输入晶胞重算每帧。请提供同一原子顺序的定胞 XYZ（Å）。直方图重叠不能证明自由能收敛。',
        'Use fixed-cell XYZ in Å with the same site order. Each frame uses the input cell. Overlap alone cannot establish free-energy convergence.')));
    const samples=Array.from({length:design.files.length},()=>[]);
    for(const f of data('samples')){
      const i=samples.findIndex((_,i)=>f.name.toUpperCase()===tag(i)+'.XYZ');
      insist(i>=0&&!samples[i].length,'轨迹未匹配或重名 '+f.name,'Unmatched or duplicate trajectory '+f.name);
      samples[i]=sampleTrajectory(design,f.text);
    }
    const stats=histograms(design,samples);
    if(data('samples').length)add(plot(stats.rows.filter(v=>v.count).map(v=>v.hist.map(n=>n/v.count)),
      t('频率，区间 ','Frequency, range ')+short(stats.min)+' … '+short(stats.max)+unit,false,{lo:stats.min,hi:stats.max}),
      table([t('窗口','Window'),t('帧数','Frames'),t('与上一窗重叠','Previous overlap')],
        stats.rows.map((r,i)=>[tag(i),r.count,short(stats.overlaps[i-1])])));
    return;
  }
  if(page===30){
    add(upload('psf',t('CHARMM 拓扑 PSF','CHARMM topology PSF')),
      bar(field('parameter',t('参数文件名','Parameter filename'),'',null,true),
        field('linkKind',t('连接原子 KIND','Link KIND'),'',null,true),field('qmCharge','QM · CHARGE','',null,true)));
    const frame=frameOf(p);
    if(!sourceGrid(p,'FORCE_EVAL/QMMM').length) {
      add(field('coupling',t('静电耦合','Electrostatic coupling'),'GAUSS',[['GAUSS','GAUSS · GPW / GAPW'],['NONE',t('NONE · 无静电耦合','NONE · no electrostatic coupling')]],true));
      if(form.coupling==='GAUSS') add(field('geep','USE_GEEP_LIB · 2–15',6,null,true));
    }
    if(frame.pbc.every(Boolean) && !sourceGrid(p,'FORCE_EVAL/MM/POISSON').length)
      add(field('gmax',t('MM · GMAX 每轴','MM · GMAX per axis'),25,null,true));
    const psf=first('psf'),topology=psf?topologyFromPsf(psf.text):null;
    sitePicker(u,frame,[['sites',t('QM 原子编号','QM site IDs')]],['#008d80'],{
      others:'#8194b0',bonds:ids=>topologyBonds(frame,topology,ids),
      legend:t('青色 QM，灰蓝 MM。按 PSF 拓扑画键，金色标出跨区键。','Teal QM, blue-gray MM. PSF bonds across the boundary are gold.')});
    add(toggle('confirmTypes',t('已逐项核对 PSF 类型与坐标顺序','Verified PSF types and coordinate order'),false,true));
    if(topology)add(fold(t('逐原子核对','Check atoms'),table(['#','KIND','PSF',t('类型','Type'),'q / e'],topology.atoms.map((a,i)=>[
      a.id,frame.atoms[i]?.label??frame.atoms[i]?.element,a.name,a.type,a.charge]))));
    const r=regionReview(p,{...form,topology,psf:psf?.name,confirm:false});
    add(note('E_COUPL '+r.mode+(r.mode==='GAUSS'?' · COMMENSURATE TRUE':'')+' · MM '+r.axes+' · '+
      (r.hasPoisson?t('沿用原 MM 静电设置','Keep MM electrostatics'):r.axes==='XYZ'?'EWALD':r.axes==='NONE'?'EWALD_TYPE NONE':'—')));
    if(topology){
      add(table(['QM ↔ MM',state],[
        ...r.links.map(pair=>[pair.join(' ↔ '),r.missing.includes(pair)?t('缺失，将添加','Missing · add'):t('已有','Existing')]),
        ...r.obsolete.map(pair=>[pair.join(' ↔ '),t('原定义多余','Obsolete')])]));
      if(!r.issues.some(key=>['charges','topology','duplicate','qm-charge','order','types','partition'].includes(key)))
        add(note(t('形式电荷估算（未计边界修正）','Formal estimate before link corrections')+' · PSF '+short(r.charge)+' − ('+short(r.removed)+') + QM '+form.qmCharge+' = '+short(r.total)+' e'));
    }
    for(const key of r.issues.filter(k=>k!=='review'))add(note(word(key),'warn'));
    add(note(t('重新生成 QM_KIND 和跨区 LINK。请复核 IMOMM 边界、力场、静电耦合和网格收敛。数值仅作起点。PSF 和力场文件需单独提供。',
      'Rebuild QM_KIND and LINK entries. Review IMOMM links, force field, coupling and grid convergence. Values are starting points. Supply the PSF and force field separately.')));
    if(r.issues.every(k=>k==='review'))add(button(t('已核对分区，预览改动','Region verified · preview edits'),()=>{
      const ready=regionReview(p,{...form,topology,psf:psf.name,confirm:true});
      preview(ready.files,'QM/MM');
    },'primary'));
  }
}
