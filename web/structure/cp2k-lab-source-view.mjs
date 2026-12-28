import {parseDraft,sourceGrid,lines,one,value,loc,short,insist,localize,PAIR} from './cp2k-lab-source.mjs';
import {omittedFields,pinDefault,fieldTransfers,transferFields,analyzeSyntax,keyChoices,completeKey,cursorScope,
  closeSections,insertAt,unitFields,convertField} from './cp2k-lab-language.mjs';
import {runTarget,trialDraft,trialOutcome,layeredCheck,dispersionChecks,fingerprintRows,electrons} from './cp2k-lab-target.mjs';
import {solverChecks} from './cp2k-lab-convergence.mjs';

import {diagnoses} from './cp2k-lab-design-view.mjs';

const messages={
  inline:['内嵌条目，需复核','Inline entry, review required'],unspecified:['没有指定条目','Unspecified entry'],
  malformed:['条目不完整或格式未确认','Incomplete or unverified format'],'built-in':['内置条目','Built-in entry'],
  ...Object.fromEntries(Object.entries(diagnoses).filter(([key])=>/^(?:ot-|no-)/.test(key))),
  unchecked:['尚未检查','Not checked'],unknown:['证据不足','Unknown'],missing:['文件缺失','Missing file'],
  'missing-entry':['未找到库条目','Entry not found'],ambiguous:['命中多项','Ambiguous entries'],ok:['已找到','Found'],
  unverified:['待确认','Unverified'],reference:['核对参考泛函','Check reference functional'],target:['核验目标版本','Verify target'],
  custom:['保留自定义系数，核对与方法的适用性','Custom scaling retained. Check applicability.'],
  unsupported:['该目标未列出此模型','Model not listed by target'],libdftd4:['未确认 libdftd4','Unverified libdftd4'],
  'cv-scope':['约束作用范围缺失或冲突','Missing or conflicting constraint scope'],
  'cv-index':['集体变量编号缺失或无效','Missing or invalid COLVAR index'],
  implicit:['使用隐式值','Implicit'],consistent:['整数占据关系一致','Consistent integer occupations'],
  negative:['电子数为负','Negative count'],restricted:['核对电荷与 UKS','Review charge and UKS'],
  multiplicity:['电子数与多重度冲突','Inconsistent multiplicity'],conflict:['设置冲突','Conflict'],
  checked:['语法检查通过','Syntax checked'],'check-failed':['检查未通过','Check failed'],
  spelling:['拼写或未知字段','Spelling or unknown'],misplaced:['层级错误','Misplaced'],duplicate:['重复定义','Duplicate'],
  source:['展开失败','Expansion failed'],unclosed:['缺少 &END','Missing &END'],close:['结束标记不匹配','Unmatched &END'],
  value:['取值待核对','Review value'],success:['已完成','Completed'],timeout:['超时','Timed out'],
  initialization:['初始化中止','Initialization stopped'],'scf-failed':['SCF 未收敛','SCF failed'],
  'unverified-trial':['试算来源待核对','Unverified trial source'],mismatch:['试算结果不匹配','Trial result mismatch'],
  interrupted:['中途退出','Interrupted'],incomplete:['产物不完整','Incomplete outputs'],
  coefficients:['系数不同','Coefficients differ'],annotations:['注释或格式不同','Comments or layout differ'],
  path:['路径不同','Path differs'],equal:['一致','Identical']
};
const languages=(t,key)=>messages[key]?t(...messages[key]):key;
function trialWarning(t,issue) {
  const fields={task:['计算任务','Task'],project:['项目名称','Project'],'energy-count':['单点能量条数','Single-point energy count'],
    'step-count':['总步数','Step count'],step:['步号顺序或范围','Step order or range'],time:['时间（fs）','Time (fs)'],timestep:['时间步长（fs）','Time step (fs)']};
  const label=t(...fields[issue.reason]);
  const valid=v=>Number.isFinite(v) || issue.reason==='task' && /^[A-Z_]{1,32}$/.test(v??'');
  const values=issue.reason!=='step' && valid(issue.expected) && valid(issue.actual)?
    t('，预期 ',' · expected ')+issue.expected+t('，实际 ',' · observed ')+issue.actual:'';
  const line=issue.line?t('日志第 '+issue.line+' 行','Log line '+issue.line)+' · ':'';
  return line+label+values+t('。数值仅供排查，请重新准备试算副本。','. Values are for diagnosis only. Prepare a new trial input.');
}
// Each action takes the user to the relevant tool without silently changing a model.
const guides=[
  [['unverified-trial'],6,'日志缺少任务或项目名称。请核对完整试算输出。','Task or project name missing. Review the full trial output.'],
  [['mismatch'],6,'试算副本与日志或轨迹不一致。重新准备并试算。','The input, log or trajectories disagree. Prepare the trial again and rerun.'],
  [['spelling','misplaced','value','unclosed','close'],9,'解析可能中止。按所在区块核对名称、取值和结束标记。','Parsing may stop. Check names, values and section endings in context.'],
  [['duplicate'],10,'重复定义可能被拒绝。核对两处别名的来源，保留需要的一处。','Duplicate definitions can abort parsing. Review both aliases and keep the intended occurrence.'],
  [['source'],7,'当前有效输入未知。先解决条件表达式或缺少的引用。','Active input is unknown. Resolve conditions and missing references first.'],
  [['check-failed'],9,'程序未通过语法预检。检查日志指示的区块，再次运行 --check。','Engine check failed. Inspect the reported section and rerun --check.'],
  [['unchecked','unknown','unverified','target'],2,'尚不能确认运行条件。核对目标程序和数据目录。','Runtime requirements are uncertain. Verify the executable and data directory.'],
  [['missing','missing-entry','malformed','ambiguous'],14,'可能无法初始化或使用了其他条目。核对路径、库顺序及 KIND。','Initialization may fail or select another entry. Review paths, library order and KIND.'],
  [['negative','multiplicity','restricted','conflict'],13,'整数占据可能不成立。按赝势价电子数核对 CHARGE、UKS 和 MULTIPLICITY。','Integer occupations may be impossible. Review valence, CHARGE, UKS and MULTIPLICITY.'],
  [['implicit'],3,'显式多重度缺失。对照目标程序在运行时采用的设置。','Multiplicity is implicit. Inspect the effective settings on the target.'],
  [['reference','custom','unsupported','libdftd4'],16,'阻尼或参数可能不适用。核对 XC、色散模型和可选库。','Damping or parameters may be unsuitable. Review XC, dispersion and optional libraries.'],
  [['cv-index'],23,'按 SUBSYS 中的顺序明确指定一个有效 COLVAR 编号。','Specify one valid COLVAR index in SUBSYS declaration order.'],
  [['cv-scope'],23,'语法通过后仍可能初始化失败。按模型选择全局编号 INTERMOLECULAR TRUE 或分子内 MOLECULE、MOLNAME。','Initialization can fail after a syntax check. Review INTERMOLECULAR TRUE for global indices or MOLECULE or MOLNAME for a molecular scope.'],
  [['scf-failed'],20,'当前能量不可据此判为收敛。查看残差与迭代上限。','Do not treat the energy as converged. Review residuals and the iteration limit.'],
  [['initialization','interrupted','incomplete','timeout'],6,'试算未覆盖要求的步骤。检查中止位置、输出和资源限制。','Trial coverage is incomplete. Inspect the last step, output and resource limits.']
];
function guidance(item,i,t){
  if(i===2&&item.code==='unknown')return [13,t('未确认有效电子数。核对每种 KIND 的赝势命中与占据类型。','Electron count uncertain. Check the potential and occupation type for each KIND.')];
  if(i===0&&item.code==='timeout')return [2,t('未取得语法结果。检查目标程序能否及时响应。','No syntax result. Check target availability.')];
  if(/^(?:ot-|no-)/.test(item.code))return [19,item.level==='conflict'?t('求解器组合冲突。比较两种求解路线。','Incompatible solver options. Compare the two routes.'):
    t('求解器兼容性未确认。核对占据方式和目标版本。','Solver compatibility uncertain. Review occupations and target version.')];
  const match=guides.find(([codes])=>codes.includes(item.code));
  return match?[match[1],t(match[2],match[3])]:null;
}
const drow=d=>d && ({name:d.file,index:d.index});
const unset='—';
export function sourcePage(u) {
  const {p,page,state,t,h,add,note,button,bar,table,fold,jump,field,toggle,el,go,upload,first,form,forms,
    cache,profile,config,preflight,select,render,preview,main,baseline,generated,selected,line}=u;
  const status=x=>languages(t,x),place=t('定位','Source'),why=t('状态','Status'),what=t('参数','Parameter');
  const available=preflight.localAvailable||preflight.remoteDirectory;
  const run=(action,data,extra)=>runTarget(preflight.check,config,action,data,{profile,...extra});
  const gotoTarget=()=>button(t('选择运行目标','Choose target'),()=>go(2));
  const checkProfile=()=>insist(profile,'请先获取目标参数表。','Read a target schema first.');
  const execute=(label,fn,clear)=>button(label,async()=>{
    checkProfile();clear();render();
    try{await fn();}finally{render();}
  },'primary');
  const needRuntime=()=>add(note(profile?
    (config.mode==='remote'?t('所选输入副本将发到当前 SSH 目标。','Input copies are sent to this SSH target.'):t('在本机 WSL 中核验。','Checked in local WSL.'))+' '+profile.executable:
    t('仅按本地参考表提示。目标程序和文件尚未核验。','Reference hints only. Engine and files are unverified.')),gotoTarget());
  const probe=()=>profile?execute(t('运行 --check 并查库','Run --check & inspect libraries'),
    async()=>{cache.probe=await run('preflight',p);},()=>delete cache.probe):gotoTarget();
  const echo=()=>profile?execute(t('比较两份 --echo','Compare both echoes'),async()=>{
    const original=await parseDraft(main,baseline,p.schema);
    cache.echo=await run('compare',p,{original});
  },()=>delete cache.echo):gotoTarget();
  const empty=()=>note(t('当前输入没有对应条目。','No corresponding entries in this input.'));
  if(profile && config.mode==='remote' && [1,5,7,13,14].includes(page))needRuntime();
  if(page===1){
    const rows=omittedFields(p);
    add(note(t('默认保持省略。参考值来自参数表，只有运行目标返回的明确值可以固定到草稿。',
      'Omitted values stay omitted. Table defaults are guidance. Pin a value only after the target explicitly echoes it.')),
      bar(echo(),button(t('对照生成器','Compare generator'),()=>go(4))));
    const actual=cache.echo?.after,gen=u.suggestion;
    const proposals=new Map(gen?.error?[]:gen?.sections.map(n=>[n.route,n]));
    if(!proposals.size)add(note(t('此项目没有配套的生成器草稿。可在「选择字段写回」加载一份 INP 进行对照。','No builder draft is attached. Load an INP in Selective transfer to compare.')));
    const records=rows.sort((a,b)=>Number(b.node.path===PAIR)-Number(a.node.path===PAIR)).map(f=>{
      const target=actual?.sections.find(n=>n.route===f.node.route);
      const line=one(target,f.spec?.name??f.key,...f.spec?.aliases??[]);
      const proposed=one(proposals.get(f.node.route),f.spec?.name??f.key,...f.spec?.aliases??[]);
      return [f.node.route+'/'+f.key,f.raw||t('省略','Omitted'),proposed?value(proposed):unset,f.actual??unset,line?value(line):unset,
        !f.r && line && f.spec?button(t('固定','Pin'),()=>preview(pinDefault(p,f,actual),f.key)):jump(f.r??f.node.open)];
    });
    add(records.length?table([what,t('原文','Source'),t('生成器建议','Builder draft'),t('表中默认','Schema default'),'--echo',place],records):empty());
    return;
  }
  if(page===2){
    const options=[['reference',t('参考表 · 9.1','Reference · 9.1')]];
    if(preflight.localAvailable)options.push(['wsl','WSL']);
    if(preflight.remoteDirectory)options.push(['remote','SSH']);
    const mode=field('mode',t('执行环境','Environment'),config.mode,options);
    const control=mode.lastChild;
    const clear=()=>{delete state.profile;Object.keys(state.cache).forEach(k=>delete state.cache[k]);};
    control.onchange=()=>{
      form.mode=control.value;clear();config.mode=form.mode;
      const last=state.targets.get(form.mode)?.config;
      form.directory=last?.directory??(form.mode==='remote'?preflight.remoteDirectory:'/tmp');
      form.exe=last?.executable??(form.mode==='remote'?'/usr/bin/cp2k':'auto');
      form.data=last?.dataDirectory??'';select(null);
    };
    add(mode);
    if(!available)add(note(t('此入口未连接桌面 WSL 或 SSH 环境，可使用参考表编辑。','This entry has no desktop WSL or SSH connection. Reference editing is available.')));
    if(form.mode!=='reference'){
      const target=bar(field('exe',t('CP2K 可执行文件','CP2K executable'),config.mode==='remote'&&config.executable==='auto'?'/usr/bin/cp2k':config.executable),
        field('directory',t('依赖查找目录','Dependency directory'),config.directory),
        field('data',t('数据目录（可空）','Data directory (optional)'),config.dataDirectory));
      target.addEventListener('input',()=>{
        if(state.profile){
          u.invalidateTarget();
          const pageNode=target.parentNode,read=target.nextElementSibling;
          while(pageNode.lastElementChild!==read)pageNode.lastElementChild.remove();
          add(note(t('目标已更改。请重新读取参数表。','Target changed. Reload the schema.'),'warn'));
        }
      });
      add(note(form.mode==='wsl'?t('可用 auto 自动选择，或指定 Linux 绝对路径。只运行你信任的程序。','Use auto or an absolute Linux path. Choose a trusted program.'):
        t('使用当前 SSH 连接和可信的程序绝对路径。读取参数表不发送输入。预检或比较时会把展开的输入副本传到远端临时目录，不提交计算任务。','Use a trusted absolute path on the active SSH server. Reading the schema sends no input. Preflight and comparison transfer expanded input copies to a temporary remote directory. No jobs are submitted.')),
        target,button(t('读取版本与参数表','Read version and schema'),async()=>{
          Object.assign(config,{mode:form.mode,executable:form.exe.trim(),directory:form.directory.trim(),dataDirectory:form.data.trim()});
          select(null);
          const result=await run('profile');
          state.targets.set(config.mode,{config:{...config},result});
          select(result);
        },'primary'));
    }
    if(profile)add(note([profile.version,profile.executable,profile.dataDirectory,profile.flags.join(' ')].join('\n'),'good'));
    else add(note(t('未核验。仅供参考，不能证明当前环境支持。','Unverified. A reference entry does not prove runtime support.'),'warn'));
    if(state.targets.size){
      const rows=Array.from(state.targets,([kind,{result}])=>[
        kind==='remote'?'SSH':'WSL',result.version,result.executable,result.flags.join(' ')||unset,
        result.schema.get(PAIR)?.keywords.find(k=>k.name==='TYPE')?.defaultValue??unset
      ]);
      add(h(t('本次会话的读取记录','Readings in this session')),
        note(t('每种环境保留最近一次成功读取的参数表。切换环境后要重新读取才能用于核验。',
          'Only the latest successful schema per environment is kept. Read it again after switching to use it for verification.')),
        table([t('环境','Target'),t('版本','Version'),t('程序','Executable'),t('编译功能','Build flags'),t('TYPE 默认值','Default TYPE')],rows));
    }
    const pair=p.schema.get(PAIR)?.keywords.find(k=>k.name==='TYPE');
    add(h('PAIR_POTENTIAL / TYPE'),note((pair?.choices??[]).join(' · ')||unset),
      note(t('表中默认值 ','Schema default ')+(pair?.defaultValue??unset)),
      bar(button(t('查看省略项','View omitted values'),()=>go(1)),button(t('分层预检','Preflight'),()=>go(5))));
    return;
  }
  if(page===3){
    needRuntime();
    add(note(t('比较打开时的原文和当前草稿。只比较两次成功展开后的值。注释和等价单位不会触发方法变化提示。',
      'Compare the input as opened with the current draft after two successful expansions. Comments and equivalent units are ignored.')),bar(echo()));
    const result=cache.echo;
    if(result){
      const whyChanged=r=>r.wasOmitted?t('从省略改为显式','Now explicit'):r.isOmitted?t('改为省略','Now implicit'):t('值改变','Value changed');
      add(result.changes.length?table([what,t('原值','Before'),t('当前','Now'),why,place],result.changes.map(r=>[
        r.route+'/'+r.key,r.from,r.to,(r.important?'⚠ ':'')+whyChanged(r),jump(r.right||r.left)])):
        note(t('未检出有效值差异。','No effective differences detected.')),
        fold(t('原文展开','Original echo'),result.originalText),fold(t('草稿展开','Draft echo'),result.currentText));
    }
    return;
  }
  if(page===4){
    add(note(t('只替换选择的字面量。先选择要写入的原始实例。共享行请先拆分。可从生成器带入或另选一份展开后的 INP。',
      'Replace selected literals in specific source instances. Localize shared lines first. Use the builder or an expanded INP file.')),
      upload('other',t('参数来源（单文件）','Parameter source (single file)')));
    const text=first('other')?.text??generated;
    if(!text){add(empty());return;}
    if(cache.transfer?.text!==text){
      add(button(t('列出可写回字段','List transferable fields'),async()=>{
        const gen=await parseDraft('generator.inp',new Map([['generator.inp',text]]),p.schema);
        insist(!gen.error,gen.error,gen.error);
        cache.transfer={text,options:fieldTransfers(p,gen)};forms.set(page,{});render();
      },'primary'));return;
    }
    const options=cache.transfer.options;
    const records=options.map((o,i)=>[o.section.route+'/'+o.key,o.value,o.absent?t('未找到原行','Absent'):
      field('t'+i,o.key,'',[['',t('保持','Keep')],...o.targets.flatMap(({node,row,allowed},j)=>allowed?[[j,node.route+' · '+loc(row)+' · '+value(row)]]:[])])]);
    add(records.length?table([what,t('拟写入','Proposed'),t('原始实例','Source instance')],records):empty(),
      button(t('预览选中字段','Preview selected fields'),()=>preview(transferFields(p,options.flatMap((o,i)=>{
        const idx=form['t'+i];return idx?[{option:o,target:o.targets[Number(idx)]}]:[];
      })),t('选择字段写回','Selective transfer')),'primary'));
    return;
  }
  if(page===5){
    const layers=layeredCheck(p,profile,cache.probe,cache.trial,solverChecks(p,profile));
    add(note(t('先核对原文和依赖，再检查电子、求解器和试算。每次更改原文或运行目标后重新核验。',
      'Check the source and dependencies before electronic settings, solver and trials. Recheck after editing or changing targets.')),
      bar(probe(),button(t('隔离试算','Short trial'),()=>go(6))));
    const labels=[t('语法与层级','Syntax & sections'),t('依赖文件与库','Files & libraries'),t('物理设置','Physical settings'),t('试算','Trial')];
    const tools=[[9,10],[14,8],[13,16,19,23],[6]];
    layers.forEach((l,i)=>{
      add(bar(h((i+1)+' · '+labels[i]),...tools[i].map(id=>button(u.label(id),()=>go(id),'cl-location'))));
      if(l.items.length)add(table([why,t('依据','Evidence'),place],l.items.map(item=>{
        const action=guidance(item,i,t);
        return [status(item.code),action?u.box('cl-evidence',el('div',item.detail),el('small',action[1]),
          button(u.label(action[0]),()=>go(action[0]),'cl-location')):item.detail,
          bar(jump(item.row),item.related?jump(item.related):null,item.other?jump(item.other):null)];
      })));
      if(!l.items.length || !l.verified && i<2)add(note(i===3?t('尚未执行','Not run'):i===0&&cache.probe?t('核对程序诊断。','Review diagnostics.'):
        t('待核验。','Not fully verified.')));
    });
    return;
  }
  if(page===6){
    add(note(t('仅在本机 WSL 的独立临时目录中运行小型 Quickstep 输入。使用全新猜测，不复用重启。请先查看试算实际输入。结果仅覆盖所列步骤。',
      'Uses a private temporary WSL directory and a fresh Quickstep guess. Review the exact input first. Results apply only to the tested steps.')));
    if(!profile || config.mode!=='wsl'){add(gotoTarget());return;}
    add(bar(field('task',t('试算类型','Task'),'ENERGY_FORCE',['ENERGY','ENERGY_FORCE','MD'],true),
      field('seconds',t('超时（秒）','Timeout (s)'),'45',null,true),form.task==='MD'?field('steps','MD steps','2',null,true):null));
    const key=JSON.stringify(form);
    if(cache.prepared?.key!==key){delete cache.trial;delete cache.prepared;}
    add(button(t('准备试算副本','Prepare trial input'),async()=>{
      delete cache.trial;delete cache.prepared;
      try{const draft=await trialDraft(p,form.task,form.steps??1);cache.prepared={key,draft};}finally{render();}
    }));
    if(cache.prepared?.key===key){
      const q=cache.prepared.draft;
      add(fold('trial.inp',q.expanded,true),
        execute(t('在 WSL 试算','Run in WSL'),async()=>{
          const result=await run('trial',q,{seconds:form.seconds});
          cache.trial=trialOutcome(form.task,result);
        },()=>delete cache.trial));
      const r=cache.trial;
      if(r)add(note(status(r.state)+' · '+r.task+' · '+r.seconds+' s',r.state==='success'?'good':'warn'),
        r.issue?note(trialWarning(t,r.issue),'warn'):null,
        r.state==='unverified-trial'?
          note(t('日志缺少任务或项目名称，无法完全核对试算来源。','The log omits the task or project name. Trial identity is only partially verified.'),'warn'):null,
        r.wavefunction?.fallback?note(t('程序改用了原子初猜。请核对试算日志第 ','CP2K fell back to an atomic guess. Review trial log line ')+
          r.wavefunction.fallback.line+t(' 行。','.'),'warn'):null,
        table(['SCF','E / Ha'],r.energies.map((v,i)=>[short(r.iterations[i]),short(v)])),
        note('F · '+r.forces.length+'    XYZ · '+r.position.map(f=>f.step).join(', ')+'    V · '+r.velocity.map(f=>f.step).join(', ')),
        r.forces.length?fold(t('各原子受力（原子单位）','Atomic forces (a.u.)'),r.forces.map(a=>[a.id,...a.vector].join('  ')).join('\n')):null,
        r.position.length?fold(t('位置与速度 · 步号、时间和原始值','Positions and velocities · step, time and raw values'),
          [r.position,r.velocity].map((frames,i)=>(i?'V':'XYZ')+'\n'+frames.map(f=>[f.comment,...f.atoms.map(a=>[a.element,...a.position].join(' '))].join('\n')).join('\n')).join('\n\n')):null,
        fold(t('日志上下文','Log context'),r.context,true),fold(t('试算日志','Trial log'),r.log),
        button(t('查看收敛轨迹','Review SCF history'),()=>go(20)));
    }
    return;
  }
  if(page===7 || page===8){
    const directives=p.directives||[];
    if(page===7){
      const rows=directives.filter(d=>['if','inactive','endif'].includes(d.kind));
      add(note(t('灰色删除线标出不生效的行。变量无法安全展开时，保留原文供复核。','Struck-through lines are inactive. Unresolved expressions stay in the source.')),
        rows.length?table([place,'@IF',t('展开','Expansion')],rows.map(d=>[jump(drow(d)),el('span',d.raw,d.kind==='inactive'?'cl-off':'cl-on'),
          d.kind==='if'?d.expression+' → '+(d.enabled?'1':'0'):d.kind])):empty(),bar(echo()),
        fold(t('当前有效输入','Active input'),p.expanded||unset,true),
        cache.echo?fold('CP2K --echo',cache.echo.currentText):null);
      return;
    }
    const refs=directives.filter(d=>d.kind==='use'||d.kind==='include');
    add(note(t('选择一个 @INCLUDE 引用并为它建立独立文件。变量的其他引用仍指向原定义。','Localize one include to a new file. Other references retain their original definitions.')),
      field('name',t('新文件名','New filename'),'local.inc'));
    const links=new Map();
    for (const d of refs) {
      const key=d.kind==='use'?'@SET '+d.name+' · '+loc(drow(d.source)):'@INCLUDE '+d.target;
      if(!links.has(key))links.set(key,[]);
      links.get(key).push(d);
    }
    if(links.size)add(h(t('修改影响范围','Affected references')),
      table([t('共享来源','Shared source'),t('引用次数','Uses'),t('生效位置','Active locations')],
        [...links].map(([key,ds])=>[key,ds.length,bar(...ds.map(d=>jump(drow(d))))])));
    if(refs.length)add(table([t('引用','Reference'),what,t('来源','Definition'),t('操作','Action')],refs.map(d=>[
      jump(drow(d)),d.kind==='use'?d.name+' = '+d.value:d.target,
      d.kind==='use'?jump(drow(d.source)):jump({name:d.target,index:0}),
      d.kind==='include'?button(t('局部副本','Local copy'),()=>preview(localize(p,d,form.name),form.name)):d.raw])));
    else add(empty());
    if(p.error)add(upload('include',t('补入项目副本的文本','Supply missing text file')),
      button(t('预览新文件','Preview file'),()=>{
        const file=first('include');
        insist(file && !p.files.has(file.name),'请选择没有重名的文件。','Choose a new filename.');
        preview(new Map(p.files).set(file.name,file.text),file.name);
      }));
    return;
  }
  if(page===9){
    const {issues}=analyzeSyntax(p),scope=cursorScope(p,selected,line);
    const renderIssue=r=>{
      const choices=r.suggestions?.filter(s=>s.name!==r.key)??[];
      const targets=r.paths?.length?r.paths.join('\n'):[r.expected,r.message,r.spec?.choices?.join(' · ')].filter(Boolean).join(' ');
      return [status(r.kind),jump(r.row),r.key??r.row?.raw,targets,
        bar(...choices.map(s=>button(s.name,()=>preview(completeKey(p,r.row,s.name),s.name))))];
    };
    if(issues.length)add(table([why,place,what,t('预期层级或值','Expected section/value'),t('预览更名','Preview rename')],issues.map(renderIssue)));
    if(issues.length && issues.every(i=>i.kind==='unclosed'))add(button(t('预览补齐 &END','Preview missing &END'),()=>preview(closeSections(p),'&END')));
    if(scope.ambiguous){add(note(t('该行有多个引用。先选择具体实例。','Shared source. Localize the include first.')));return;}
    add(h(selected+' · L'+(line+1)),note((scope.section?.route||scope.path||'CP2K')+'\n'+
      t('在原文中点击目标行。插入将放在该行之前。','Click the target source line. Insertion goes above it.')));
    const input=field('query',t('关键词或 &区块','Keyword or &section'),'');
    add(bar(input,field('value',t('拟填入的值','Value'),''),button(t('查找','Find'),()=>render())));
    const specs=keyChoices(p.schema,scope.path,form.query||scope.query,25);
    add(table([what,t('类型与单位','Type & unit'),t('枚举或默认值','Choices or default'),t('预览','Preview')],specs.map(s=>[
      s.name+(s.repeat?' × n':''),[s.kind,s.unit].filter(Boolean).join(' '),s.choices?.join(' · ')||s.defaultValue,
      bar(button(t('插入','Insert'),()=>preview(insertAt(p,selected,line,s,form.value),s.name)),
        scope.row && scope.row.key!=='&END'?button(t('替换','Replace'),()=>preview(completeKey(p,scope.row,s.name,form.value),s.name)):null)])));
    return;
  }
  if(page===10){
    const {groups}=analyzeSyntax(p);
    add(note(t('按当前区块实例归并同义关键字。允许多次出现的参数保留全部原行。','Group aliases within one section instance. Repeatable entries keep all occurrences.')));
    if(!groups.length)add(empty());
    for(const g of groups){
      add(h(g.node.route+' / '+g.key),note(g.repeat?t('可重复','Repeatable'):t('单值定义重复，请选择保留的行。','Single-value keyword repeated. Choose the line to retain.'),g.repeat?'':'warn'),
        table([place,what],g.rows.map(r=>[jump(r),r.raw])));
    }
    return;
  }
  if(page===11){
    const fields=unitFields(p);
    add(note(t('仅列出支持的字面量。保值模式换算数值，只改标签会改变物理量。','Supported literals only. Conversion preserves the quantity. Relabeling changes its physical value.')));
    if(!fields.length){add(empty());return;}
    add(field('which',what,0,fields.map((f,i)=>[i,f.n.route+' / '+f.r.raw.trim()+' · '+loc(f.r)]),true));
    const f=fields[form.which];
    add(bar(jump(f.r),field('unit'+f.dim,t('目标单位','Target unit'),f.from.toLowerCase(),f.options,true),
      toggle('keep',t('保持物理量','Preserve quantity'),true,true)));
    const result=convertField(p,f,form['unit'+f.dim],form.keep);
    add(note(f.r.raw.trim()+' → '+f.r.key+' '+result.newText+'\n'+t('物理量倍率 ','Scale ')+short(result.factor)+
      (Number.isFinite(result.before)?'\n'+t('总时长 ','Duration ')+short(result.before)+' → '+short(result.after)+' fs':''),
      result.factor!==1?'warn':''),button(t('预览换算','Preview conversion'),()=>preview(result.files,f.r.key)));
    return;
  }
  const library=fingerprintRows(p,cache.probe,state.referenceLibrary);
  if(page===13){
    const e=electrons(p,library);
    add(bar(probe(),button(t('查看库匹配','Library match'),()=>go(14))),
      note(t('用实际命中的赝势价电子数累加，再减电荷。特殊占据或不确定的 KIND 不给出总数。','Sum the resolved potential valences and subtract charge. Special occupations and unresolved kinds withhold the total.')),
      table(['KIND','×',t('价电子','Valence'),'Σ',place],e.rows.map(r=>[r.label,r.n,r.q,r.total,jump(r.row)])),
      bar(h('N = '+(e.count??unset)+' · Q = '+short(e.charge)+' · M = '+short(e.mult)+' · UKS = '+e.uks),jump(e.chargeRow),jump(e.multiRow),jump(e.uksRow)),
      note([status(e.state),...e.reasons].join(' · '),e.issues.length?'warn':''));
    for(const i of e.issues)add(bar(note(status(i.code),'warn'),jump(i.row),jump(i.related)));
    return;
  }
  if(page===14){
    add(note(t('先查库并记录参照，再切换目标或数据目录重查。命中多项时逐项展示，不假定程序采用了哪一项。',
      'Inspect libraries and record a reference. Change targets or data directories and repeat. Multiple matches remain unresolved.')),
      bar(probe(),state.referenceLibrary?button(t('清空参照','Clear reference'),()=>{delete state.referenceLibrary;render();}):null,
        cache.probe?button(t('记录本次参照','Keep as reference'),()=>{state.referenceLibrary=library;render();}):null));
    if(!library.length)add(empty());
    for(const r of library){
      add(bar(h(r.force+' · '+r.name+' / '+r.role+' · '+r.key),jump(r.row)),
        note(status(r.state)+(state.referenceLibrary?' · Δ '+status(r.diff):''),r.state!=='ok'||r.diff==='coefficients'?'warn':''));
      if(r.files.length)add(table([t('按顺序查找','Search order'),why,t('命中数','Hits')],r.files.map((f,i)=>[
        f.path||r.request?.files?.[i]||i+1,status(f.state),f.entries.length])));
      for(const hit of r.candidates)add(fold(hit.path+' · '+status(hit.state),
        'SHA-256\n'+t('条目 ','Entry ')+(hit.raw??unset)+'\n'+t('系数 ','Coefficients ')+(hit.coefficients??unset)));
    }
    return;
  }
  if(page===16){
    const checks=dispersionChecks(p,profile);
    if(!checks.length)add(empty());
    for(const d of checks){
      add(bar(h('XC · '+(d.name||unset)),jump(d.row)));
      if(!d.enabled){add(note(t('未启用色散。','Dispersion disabled.')));continue;}
      add(table([what,t('值','Value')],[['TYPE',d.model+(d.explicit?'':' *')],['REFERENCE_FUNCTIONAL',d.ref],
        ['PARAMETER_FILE_NAME',(d.file??unset)+(d.data?'':' *')],...d.scales.map(r=>[r.key,value(r)])]),
        note(t('* 省略项显示表中默认值，实际值请查看 --echo。','* Schema defaults for omitted entries. Check --echo for the effective value.')));
      for(const code of d.issues)add(note(status(code),'warn'));
    }
    add(bar(button(t('生效参数','Effective values'),()=>go(3)),button(t('检查依赖','Check dependencies'),()=>go(5))));
  }
}
