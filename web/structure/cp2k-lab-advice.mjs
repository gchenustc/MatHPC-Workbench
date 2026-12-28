import {indexCp2kSchema} from './cp2k-project.mjs';
import {DFT,SUB,SCF,sourceGrid,one,only,child,get,args,enabled,lookup,value,loc,plan,wrap,decimal,bounded,
  parseDraft,literalParts,insist} from './cp2k-lab-source.mjs';
import {analyzeSyntax,closeSections,completeKey} from './cp2k-lab-language.mjs';
import {solverChecks,solverPlan} from './cp2k-lab-convergence.mjs';

export const systemAdvice={
  molecule:['孤立分子','Molecule','NONE','在足够大的非周期盒中核对电荷和多重度，检查镜像和边界。','Check charge and multiplicity in a sufficiently large isolated box. Check images and boundaries.',13],
  crystal:['晶体','Crystal','XYZ','核对原胞、倒空间分辨率及应力。变胞前同时收敛基组与网格。','Check cell, reciprocal resolution and stress. Converge grid and basis before cell relaxation.',22],
  surface:['表面','Surface','XY','先确定法向、真空和周期模型。三维重复薄片需要单独收敛真空。','Check the normal, vacuum and periodic model. Converge vacuum for repeated slabs.',43],
  liquid:['液体','Liquid','XYZ','从密度和电中性出发，预平衡后再统计。先做短程能量漂移检查。','Check density and neutrality. Equilibrate before sampling and test drift in a short run.',44],
  interface:['界面','Interface','XYZ','检查晶格失配、双界面或真空、层厚与固定层。按模型核对法向边界。','Check mismatch, repeated interfaces or vacuum, thickness and fixed layers. Review the normal boundary.',43]
};
export const taskAdvice={
  ENERGY_FORCE:['能量与力','Single point','对照能量与最大力差，指定打印原子力。','Compare energies and maximum force differences and request atomic forces.',21],
  GEO_OPT:['几何优化','Relaxation','先收敛力，再检查优化终止条件与约束。','Converge forces before checking stopping criteria and constraints.',23],
  CELL_OPT:['变胞优化','Cell relaxation','仅对周期晶体提供起点，先验证应力收敛。','A starting point for periodic crystals. Verify stress convergence.',37],
  MD:['短程动力学','Short MD','先用短 NVE 检查时间步和漂移，生产轨迹另行设置系综。','Check the time step and drift in a short NVE test before choosing a production ensemble.',46],
  VIBRATIONAL_ANALYSIS:['振动分析','Vibrations','先核对驻点与残余力，收紧电子收敛并复核低频。','Check stationarity and residual forces. Tighten SCF convergence and recheck low modes.',49]
};
export function purpose(p,system,task) {
  const model=systemAdvice[system],goal=taskAdvice[task],cell=only(p,SUB+'/CELL'),d=only(p,DFT);
  insist(Array.isArray(model)&&Array.isArray(goal),'请选择合适的体系和任务。','Choose a system and a task.');
  const boundary=get(cell,'PERIODIC')?.toUpperCase(),poisson=get(child(d,'POISSON'),'PERIODIC')?.toUpperCase();
  const mismatch=Boolean(!boundary||!poisson||boundary!==poisson||boundary!==model[2]);
  const spin=one(d,'UKS','LSD'),q=one(d,'CHARGE'),m=one(d,'MULTIPLICITY'),k=child(d,'KPOINTS');
  return {model,goal,boundary,poisson,mismatch,items:[q,m,spin,k?.open,one(only(p,'GLOBAL'),'RUN_TYPE')].filter(Boolean),
    routes:[...new Set([model[5],goal[4],mismatch?17:5,36])]};
}
export function purposeDraft(p,system,task) {
  purpose(p,system,task);
  const op=plan(p),global=only(p,'GLOBAL'),f=only(p,'FORCE_EVAL'),scf=only(p,SCF),motion=only(p,'MOTION',true);
  insist(task!=='CELL_OPT'||system==='crystal'&&purpose(p,system,task).boundary==='XYZ',
    '该变胞起点要求明确的 XYZ 周期晶体。','This cell relaxation preset requires an explicitly XYZ-periodic crystal.');
  insist(!child(motion,'BAND')&&!child(motion,'FREE_ENERGY')&&!only(p,'EXT_RESTART',true),
    '先分离路径、偏置或重启设置。','Separate path, bias and restart controls before changing tasks.');
  op.set(global,'RUN_TYPE',task);
  const eps=decimal(get(scf,'EPS_SCF')),limit=task==='VIBRATIONAL_ANALYSIS'?1e-8:1e-6;
  if(!Number.isFinite(eps)||eps>limit||eps<=0)op.set(scf,'EPS_SCF',limit);
  if(task==='ENERGY_FORCE'){
    const print=child(f,'PRINT'),out=wrap('FORCES ON',['FILENAME __STD_OUT__']);
    if(print)op.group(print,'FORCES',out);else op.append(f,wrap('PRINT',out));
  }
  if(task==='CELL_OPT')op.set(f,'STRESS_TENSOR','ANALYTICAL');
  if(task==='VIBRATIONAL_ANALYSIS'&&!only(p,'VIBRATIONAL_ANALYSIS',true))op.append(p.root,wrap('VIBRATIONAL_ANALYSIS',['DX [bohr] 0.01']));
  if(['GEO_OPT','MD','CELL_OPT'].includes(task)){
    const items=task==='MD'?['ENSEMBLE NVE','STEPS 20','TIMESTEP [fs] 0.5','TEMPERATURE [K] 300']:['MAX_ITER 100'];
    const node=child(motion,task);
    if(!motion)op.append(p.root,wrap('MOTION',wrap(task,items)));
    else if(!node)op.append(motion,wrap(task,items));
    else if(task==='MD'){
      insist(!node.children.some(n=>['THERMOSTAT','BAROSTAT'].includes(n.key))&&(!get(node,'ENSEMBLE')||get(node,'ENSEMBLE')==='NVE'),
        '已有控温或控压设置，先核对系综。','Review the existing thermostat, barostat or ensemble.');
      op.set(node,'STEPS',20).set(node,'ENSEMBLE','NVE');
      if(!one(node,'TIMESTEP'))op.set(node,'TIMESTEP','[fs] 0.5');
    }else if(!one(node,'MAX_ITER'))op.set(node,'MAX_ITER',100);
  }
  return op.finish();
}
// The four graph columns are causal prompts, not estimates of convergence.
export const impacts=[
  ['CUTOFF REL_CUTOFF NGRIDS','MGRID → QS → SCF','能量、力与应力离散误差','Grid error in energy, forces and stress','网格内存和 FFT 用时','Grid memory and FFT time','ENERGY · FORCES · STRESS',21],
  ['EPS_SCF MAX_SCF SCF_GUESS','SCF → FORCE_EVAL','电子残差和力噪声','Residuals and force noise','迭代步与重启读取','Iterations and restart reads','SCF · WFN · FORCES',36],
  ['MINIMIZER PRECONDITIONER ALPHA BETA STEPSIZE','OT / MIXING → SCF','检查振荡或停滞','Check for oscillation or stalls','历史向量与预条件开销','History and preconditioning','SCF · ENERGY',36],
  ['CHARGE MULTIPLICITY UKS LSD MAGNETIZATION','DFT ↔ KIND → SCF','电子数与可达磁态变化','Electron count and accessible spin states','自旋通道与轨道数','Spin channels and orbitals','MULLIKEN · PDOS · WFN',42],
  ['BASIS_SET POTENTIAL','KIND → QS → SCF','基组完备性与价电子数','Basis completeness and valence count','矩阵规模与积分','Matrix size and integrals','OVERLAP · ENERGY · PDOS',14],
  ['SCHEME ADDED_MOS ELECTRONIC_TEMPERATURE','KPOINTS / SMEAR → SCF','布里渊区积分和占据','Brillouin-zone sampling and occupations','不可约点和空轨道','Irreducible points and virtual states','DOS · EIGENVALUES · ENERGY',22],
  ['PERIODIC ABC A B C','CELL ↔ POISSON','长程相互作用与镜像','Long-range interactions and images','FFT 盒与网格尺寸','FFT cell and grid size','CELL · STRESS · ENERGY',17],
  ['TIMESTEP STEPS ENSEMBLE TEMPERATURE','MD → MOTION/PRINT','积分稳定性与统计采样','Integrator stability and sampling','总步数和轨迹体积','Steps and trajectory volume','ENER · XYZ · RESTART',46],
  ['MD GEO_OPT ADD_LAST FILENAME','PRINT → EACH','分析时间分辨率与末帧','Time resolution and last frame','写盘量与 I/O','Disk footprint and I/O','TRAJECTORY · VELOCITIES · FORCES',27],
  ['RUN_TYPE PRINT_LEVEL','GLOBAL → MOTION / FORCE_EVAL','任务类型与诊断完整性','Task and diagnostic coverage','力评估次数与输出量','Force evaluations and output volume','LOG · RESTART',31],
  ['U_MINUS_J L','KIND → DFT_PLUS_U','局域轨道与占据','Local orbitals and populations','自洽与投影开销','SCF and projections','PLUS_U · MULLIKEN',41]
];
export function impactRows(p){
  return p.records.flatMap(row=>{
    const node=p.scope.get(row),rule=impacts.find(([keys])=>keys.split(' ').includes(row.key));
    if(!node||!rule||node.key==='COORD'||(['A','B','C'].includes(row.key)&&node.key!=='CELL'))return [];
    return [{row,rule,route:node.route,spec:lookup(p.schema,node.path,row.key)}];
  });
}
const scalarText=/^[\w.+\-()[\] /:,=*]{1,160}$/;
export function changeLiteral(p,entry,text){
  insist(scalarText.test(text)&&text.trim(),'请填写单行参数值，复杂语句请编辑原文。','Enter one literal value or edit the source for complex syntax.');
  const spec=entry.spec;
  const v=text.replace(/^\s*\[[^\]]+\]\s*/,'').trim();
  if(spec?.count===1&&['integer','real'].includes(spec.kind))
    insist(Number.isFinite(decimal(v))&&(spec.kind!=='integer'||Number.isSafeInteger(decimal(v))),'类型不符。','Unexpected numeric type.');
  if(spec?.choices?.length)insist(spec.choices.includes(v.toUpperCase()),'不在可选值中。','Unknown enumeration value.');
  return plan(p).value(entry.row,text.trim()).finish();
}
export function schemaMatrix(p,profiles,query='',entire=false) {
  const selected=new Map(),add=(path,key,row)=>{
    const token=path+'/'+key;
    if(!selected.has(token))selected.set(token,{path,key,row});
  };
  for(const n of p.sections){
    if(!n.path)continue;
    add(n.path,'&',n.open);
    for(const r of n.rows)if(n.key!=='COORD')add(n.path,r.key,r);
  }
  const search=query.trim().toUpperCase();
  if(entire&&search)for(const {schema} of profiles)for(const [path,node] of schema)
    for(const {name} of node.keywords)if((path+'/'+name).includes(search))add(path,name);
  return [...selected.values()].filter(({path,key})=>(path+'/'+key).includes(search)).map(entry=>{
    const {path,key}=entry;
    const specs=profiles.map(({schema})=>{
      const n=schema.get(path);
      if(!n)return null;
      if(key==='&')return {parameter:n.parameter,repeat:n.repeat,kind:'section'};
      const kw=lookup(schema,path,key);
      if(!kw)return n.free?{kind:'free'}:null;
      const {name,kind,count,unit,repeat,choices,defaultValue}=kw;
      return {name,kind,count,unit,repeat,choices,defaultValue};
    });
    const state=specs.some(v=>!v)?'absent':new Set(specs.map(x=>JSON.stringify(x))).size>1?'diff':profiles.length>1?'same':'reference';
    return {...entry,specs,state};
  });
}

export function repairAdvice(p,log='',profile) {
  const text=String(log).slice(-256000),cases=[],checks=solverChecks(p,profile);
  const push=(title,why,rows,make,tool,physics=false)=>cases.push({title,why,rows:rows.filter(Boolean),make,tool,physics});
  const syntax=analyzeSyntax(p).issues;
  for(const issue of syntax.slice(0,24)){
    const r=issue.row;
    if(issue.kind==='spelling'||issue.kind==='misplaced')for(const spec of issue.suggestions.slice(0,2)){
      if(r.key.startsWith('&')!==spec.name.startsWith('&'))continue;
      const title=issue.key+' → '+spec.name;
      push([title,title],['同层级近似名称，请确认原意。','Similar name in this section. Check the intended setting.'],[r],()=>completeKey(p,r,spec.name),9,true);
    }
    if(issue.kind==='duplicate'&&!r?.key.startsWith('&'))for(const keep of [issue.rows[0],issue.rows.at(-1)]){
      push(['仅保留 '+loc(keep),'Keep '+loc(keep)],['比较重复值，移除其他同义项。','Review duplicate values and remove other occurrences.'],issue.rows,()=>{
        const op=plan(p);for(const q of issue.rows)if(q!==keep)op.drop(q);
        return op.finish();
      },10,true);
    }
  }
  if(syntax.some(x=>x.kind==='unclosed'))push(['补齐区块结尾','Close sections'],['按嵌套逆序补全。','Close in reverse nesting order.'],syntax.map(x=>x.row),()=>closeSections(p),9);
  const scf=sourceGrid(p,SCF)[0];
  const sites=[...new Set(checks.flatMap(v=>[v.row,v.other]))];
  if(scf&&(checks.length||/\b(?:OT|SMEAR(?:ING)?|ADDED_MOS|K[-_ ]?POINTS?)\b.*(?:ERROR|NOT|INCOMPATIBLE|CANNOT|REQUIRE)|(?:ERROR|INCOMPATIBLE|CANNOT|REQUIRE).*(?:\bOT\b|SMEAR|KPOINTS)/i.test(text))){
    push(['改用对角化','Use diagonalization'],['保留 k 点和展宽，核对空轨道数和额外内存。','Keep k points and smearing. Check virtual orbitals and memory.'],sites,()=>solverPlan(p,'diag'),19,true);
    push(['重新评估常规 OT','Review standard OT'],['移除展宽、额外空轨道、混合和显式 k 点。仅适用于确认可采用 Γ 点与整数占据的体系。',
      'Removes smearing, virtual orbitals, mixing and explicit k points. Confirm Γ-only sampling and integer occupations are appropriate.'],sites,()=>solverPlan(p,'ot'),19,true);
  }
  if(scf&&/(?:SCF.{0,65}(?:NOT\s+CONVERG|FAIL|DIVERG|NOT REACH|DID NOT)|MAX_SCF|FAILED TO CONVERGE)/i.test(text)){
    const before=decimal(get(scf,'MAX_SCF')??'50');
    if(before>=1&&before<100000)push(['提高迭代上限','Increase iteration limit'],['适合残差仍在下降的情况。振荡时先试对照。','Useful for falling residuals. Compare solvers if oscillating.'],
      [one(scf,'MAX_SCF')??scf.open],()=>plan(p).set(scf,'MAX_SCF',Math.min(100000,Math.ceil(2*before))).finish(),20);
    const ot=child(scf,'OT'),mix=child(scf,'MIXING');
    if(enabled(ot))push(['对照 OT 最小化器','Compare OT minimizers'],['更换迭代策略，再比较收敛曲线。','Change the optimization strategy and compare convergence.'],
      [ot.open],()=>plan(p).set(ot,'MINIMIZER',get(ot,'MINIMIZER')==='CG'?'DIIS':'CG').finish(),36);
    else push(['减小密度混合','Dampen density mixing'],['仅在诊断振荡后对照较小混合量。','Test smaller mixing after identifying oscillation.'],[mix?.open??scf.open],
      ()=>{const op=plan(p);if(enabled(mix))op.set(mix,'ALPHA',bounded(get(mix,'ALPHA')??0.4,1e-6,1)/2);
        else op.group(scf,'MIXING',wrap('MIXING ON',['METHOD PULAY_MIXING','ALPHA 0.2']));return op.finish();},36);
  }
  if(/(?:RESTART|WFN|WAVEFUNCTION).*(?:MISSING|NO SUCH|CANNOT|FAILED|NOT FOUND)|(?:NOT FOUND|CANNOT OPEN|NO SUCH).*(?:WFN|RESTART)/i.test(text)&&scf){
    push(['从原子初猜重新开始','Restart from atomic guess'],['清除波函数引用，核对磁态和几何来源。','Remove WFN references and check the spin and geometry sources.'],
      [one(scf,'SCF_GUESS'),one(scf.parent,'WFN_RESTART_FILE_NAME','RESTART_FILE_NAME')],
      ()=>plan(p).set(scf,'SCF_GUESS','ATOMIC').set(scf.parent,'WFN_RESTART_FILE_NAME',null,['RESTART_FILE_NAME']).finish(),40,true);
  }
  for(const [rx,route,zh,en] of [
    [/BASIS|POTENTIAL|GTH|D3\.DAT/i,14,'查找库文件和元素条目','Verify library entries'],
    [/MULTIPLICITY|ODD NUMBER|ELECTRON.*CHARGE|UKS/i,13,'核实价电子数和自旋','Check valence and spin'],
    [/MEMORY|OUT OF MEMORY|OOM|KILLED/i,39,'核实资源限制','Review resource limits'],
    [/UNKNOWN KEYWORD|UNKNOWN SUBSECTION|INVALID KEYWORD/i,34,'核实目标版本的定义','Verify target definitions']
  ])if(rx.test(text))push([zh,en],['按日志线索核查，保留当前输入。','Follow this log clue before changing the input.'],[],null,route);
  return {cases,checks,syntax};
}
const id=d=>(d.file??d.name)+'\t'+d.index;
export function sourceLinks(p){
  const nodes=[],edges=[],editable=[],counts=new Map();
  for(const d of p.directives)if(d.kind==='set')counts.set(id(d),(counts.get(id(d))??0)+1);
  for(const d of p.directives){
    const row={name:d.file,index:d.index,raw:d.raw,id:id(d)};
    const from=d.kind==='use'&&d.source?loc(d.source):loc(row);
    const to=d.kind==='include'?d.target:d.kind==='use'?loc(row):d.kind==='if'?(d.enabled?'1':'0'):d.value;
    const node={row,kind:d.kind,label:d.name??d.expression??d.raw,to,from,d};
    nodes.push(node);
    if(['use','include','if','set'].includes(d.kind))edges.push(node);
    if(d.kind==='set'&&counts.get(row.id)===1){
      const match=/^(\uFEFF?\s*@SET\s+\S+\s+)([^\s$"'#!\\]+)(\s*(?:[#!].*)?)$/i.exec(row.raw);
      if(match)editable.push({row,label:'@SET '+d.name,initial:match[2],prefix:match[1],tail:match[3]});
    }
  }
  for(const {row} of impactRows(p))if(literalParts(row)&&(p.positions.get(row.id)??1)===1)
    editable.push({row,label:row.key,initial:value(row)});
  return {nodes,edges,editable};
}
export async function jointEdit(p,items){
  const op=plan(p),active=new Set(),changes=new Set();
  insist(items.length>0,'请先选择修改项。','Select fields first.');
  for(const item of items){
    const v=item.text.trim(),key=id(item.row);
    insist(!changes.has(key)&&scalarText.test(v)&&v.length>0&&(!item.prefix||/^[\w.+\-]+$/.test(v)),
      '重复或复杂表达式，请编辑原文。','Duplicate or complex expression. Edit the source instead.');
    changes.add(key);
    if(item.prefix)op.line(item.row,item.prefix+v+item.tail);
    else{active.add(key);changeLiteral(p,{row:item.row,spec:lookup(p.schema,p.scope.get(item.row)?.path,item.row.key)},v);op.value(item.row,v);}
  }
  const next=await parseDraft(p.main,op.finish(),p.schema);
  insist(!next.error&&!diagnosticDelta(p,next),'联动引入了无法解析的来源或输入错误。','Linked edits caused a source or input error.');
  insist([...active].every(k=>next.records.some(r=>r.id===k)), '有编辑行会变成非活动分支，请分开修改。','An edited row would become inactive. Apply separately.');
  const expansion=records=>{
    const occurrences=new Map();
    return new Map(records.map(r=>{
      const count=(occurrences.get(r.id)??0)+1;occurrences.set(r.id,count);
      return [count===1?r.id:r.name+' #'+count+'\t'+r.index,r.expanded];
    }));
  };
  const before=expansion(p.records),after=expansion(next.records);
  const diff=[...new Set([...before.keys(),...after.keys()])].filter(k=>before.get(k)!==after.get(k)).map(k=>[k,before.get(k),after.get(k)]);
  return {files:next.files,diff};
}
function diagnosticDelta(a,b){
  const signature=x=>[x.kind,x.key,x.row?.id].join('/');
  const old=new Set(analyzeSyntax(a).issues.map(signature));
  return analyzeSyntax(b).issues.some(q=>!old.has(signature(q)));
}

export function localDefinitions(text,Parser=globalThis.DOMParser){
  insist(text.length<=72*1024**2&&!/<!ENTITY/i.test(text),'参数表过大或包含外部实体。','Schema too large or contains entities.');
  if(!text.trimStart().startsWith('<')){
    let j;
    try{j=JSON.parse(text);}catch{}
    insist(typeof j?.version==='string'&&Array.isArray(j.sections)&&Array.isArray(j.keywords)&&
      j.keywords.every(r=>Array.isArray(r)&&r.length>=8&&typeof r[0]==='string'&&[r[6],r[7]].every(a=>Array.isArray(a)&&a.every(x=>typeof x==='string')))&&
      j.sections.every(r=>Array.isArray(r)&&typeof r[0]==='string'&&Array.isArray(r[3])&&r[3].every(i=>Number.isSafeInteger(i)&&!!j.keywords[i])),
      '需要 CP2K --xml 或 Workbench 参数表 JSON。','Expected CP2K --xml or a Workbench schema JSON.');
    return {name:j.version,schema:indexCp2kSchema(j)};
  }
  const root=new Parser().parseFromString(text,'application/xml').documentElement,schema=new Map();
  const many=(n,key)=>[...n.children].filter(c=>c.localName===key);
  const first=(n,key)=>many(n,key)[0],read=(n,key)=>first(n,key)?.textContent.trim()||'';
  function walk(parent,start){
    for(const n of many(parent,'SECTION')){
      const path=start+read(n,'NAME').toUpperCase(),keywords=[];
      insist(path.length<1024&&schema.size<50000&&!schema.has(path),'区块名重复或层级过深。','Duplicate or deeply nested section.');
      schema.set(path,{keywords,parameter:!!first(n,'SECTION_PARAMETERS'),free:!!first(n,'DEFAULT_KEYWORD'),repeat:n.getAttribute('repeats')==='yes'});
      for(const k of many(n,'KEYWORD')){
        const type=first(k,'DATA_TYPE'),names=many(k,'NAME'),title=names.find(i=>i.getAttribute('type')==='default');
        if(!title||!type||k.getAttribute('removed')==='yes')continue;
        const list=many(type,'ENUMERATION').filter(x=>x.getAttribute('strict')==='yes');
        keywords.push({name:title.textContent.trim().toUpperCase(),kind:type.getAttribute('kind'),count:+read(type,'N_VAR'),
          defaultValue:read(k,'DEFAULT_VALUE'),unit:read(k,'DEFAULT_UNIT'),repeat:k.getAttribute('repeats')==='yes',
          aliases:names.filter(v=>v!==title).map(v=>v.textContent.trim().toUpperCase()),choices:list.flatMap(v=>many(v,'ITEM').map(i=>read(i,'NAME')))});
      }
      walk(n,path+'/');
    }
  }
  walk(root,'');
  const name=read(root,'CP2K_VERSION');
  insist(name&&schema.size,'未读到 CP2K 版本和区块。','Could not read the CP2K version and sections.');
  return {name,schema};
}
