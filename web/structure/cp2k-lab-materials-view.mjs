import {DFT,SUB,get,only,sourceGrid,frameOf,short,insist} from './cp2k-lab-source.mjs';
import {uSeries,magneticSeries,materialReview,surfaceSeries,solutionPlan,formula,solutionDraft,packSolution,proposeRegions} from './cp2k-lab-materials.mjs';
import {sitePicker} from './cp2k-lab-design-view.mjs';
import {frameText,topologyFromPsf,topologyBonds} from './cp2k-lab-paths.mjs';
import {describe,exportTable} from './cp2k-lab-experiment-view.mjs';
import {textBox} from './cp2k-lab-advice-view.mjs';

function studies(u,cases,headers,details){
  const {add,table,bar,t,button,prepare,preview,upload,viewer,data,field,form,note,plot}=u;
  const surface=cases[0].surface,mag=!!cases[0].pair;
  add(bar(field('case',t('查看算例','Inspect case'),cases[0].id,cases.map(q=>q.id),true),
    button(t('预览单项差异','Preview one change'),()=>preview(selected.files,selected.id,{physics:true})),
    button(t('分卷生成','Prepare volumes')+' × '+cases.length,()=>prepare('series',cases.map(q=>[q.id,q.files]),{physics:true}),'primary')),
    upload('study',t('批量导入 .out · 按 PROJECT 识别','Load .out files · keyed by PROJECT'),true));
  const rows=materialReview(cases,data('study')),selected=rows.find(q=>q.id===form.case)??rows[0];
  const value=q=>q.energy==null?'—':q.energy.toFixed(10);
  const ref=q=>rows.find(x=>x.energy!=null&&x.count===q.count&&x.k===q.k&&x.on===q.on);
  const delta=q=>q.energy==null?null:(q.energy-ref(q).energy)*1000;
  const cols=surface?['ΔE / mHa']:['Σm / μB','HOMO–LUMO / eV',t('占据迹','Occupation traces')];
  const spin=q=>q.spins?.length?q.spins.reduce((x,s)=>x+s.final,0):null;
  const extra=q=>surface?[short(delta(q))]:[short(spin(q)),q.gaps?.join(' / ')||'—',q.shells?.map(s=>s.trace).join(' / ')||'—'];
  add(table(['ID',...headers,t('日志','Log'),'E / Ha',...cols,'SCF'],rows.map(q=>[q.id,...details(q),describe(q.state,t),value(q),...extra(q),q.scf??'—'])));
  const unknown=data('study').length-rows.filter(q=>q.state!=='missing').length;
  if(unknown>0)add(note(t('未唯一匹配','Not uniquely matched')+' × '+unknown,'warn'));
  if(rows.some(q=>q.energy!=null)){
    add(exportTable(u,'materials',['ID',...headers,'status','E_Ha',...cols,'SCF'],rows.map(q=>[q.id,...details(q),q.state,q.energy,...extra(q),q.scf])));
    if(!surface)add(plot([rows.map(q=>q.energy??NaN)],t('能量 / Ha · 按算例顺序','Energy / Ha by case')));
    add(note(t('只核对日志可见信息。复用项目编号前请核实输入和分析条件。缺项保留为空。','Only printed evidence is checked. Verify the input and conditions before reusing project names. Missing values stay blank.')));
  }
  if(surface){
    add(viewer(selected.frame,{selected:selected.fixedIds,legend:t('初始结构 · 固定编号','Initial structure · fixed IDs')+' '+(selected.fixedIds.join(' ')||'—')}),
      u.fold(t('新编号 → 原编号','New IDs → original IDs'),u.pre(selected.sourceIds.join(' '))));
  }else{
    const map=new Map(selected.spins?.map(s=>[s.id,s.final]));
    add(viewer(selected.frame,{selected:selected.sites,colors:selected.frame.atoms.map((_,i)=>{
      const n=map.get(i+1);return n==null?'#94a3b8':Math.abs(n)<1e-4?'#cca047':n<0?'#516be2':'#009782';
    }),legend:t('最终自旋 · 青正，蓝负，金色近零，灰色无数据','Final spin · teal +, blue −, gold near zero, gray missing')}));
    if(selected.spins?.length)add(table(['ID',t('初始 / μB','Seed / μB'),t('最终 / μB','Final / μB'),'Δm / μB'],selected.spins.map(s=>
      [s.id,short(s.initial),short(s.final),short(s.final-s.initial)])));
    if(selected.shells?.length)add(table(['KIND','ID','Spin',t('各轨道','Orbitals'),t('迹','Trace'),t('行','Line')],
      selected.shells.map(s=>[s.kind,s.site,s.spin,s.values.join('  '),s.trace,s.line])));
    if(mag)add(note(t('Σm 只含所选位点。比较前核对基组、电荷、多重度及对称性。不同初态可能收敛到同一态。','Σm covers selected sites. Check basis, charge, multiplicity and symmetry. Different seeds may converge to the same state.')));
  }
}
export function materialsPage(u){
  const {p,t,add,note,field,toggle,form,bar,button,render,cache,page}=u;
  const frame=frameOf(p),f=(k,label,def,options)=>field(k,label,def,options,true);
  if(page===41){
    const names=sourceGrid(p,SUB+'/KIND').map(n=>n.args[0]);
    add(bar(f('kind','KIND',names[0],names),f('l','L',2,[['0','s'],['1','p'],['2','d'],['3','f']]),f('us','U − J / eV','0 1 2 3')),
      toggle('gap',t('输出分子轨道间隙，不写 cube','Request MO gaps without writing cubes'),false,true),
      note(t('基于同一几何的单点。不同 U 改变哈密顿量，请结合目标观测量判断。自旋来自自旋极化输出。','Single points on one geometry. Different U values change the Hamiltonian. Compare target observables. Spin requires spin-polarized output.')));
    studies(u,uSeries(p,form),['KIND','L','U − J / eV'],q=>[q.kind,q.l,q.u]);
    return;
  }
  if(page===42){
    sitePicker(u,frame,[['sites',t('磁性位点','Magnetic sites')]],['#0d9488']);
    add(bar(f('moments',t('磁矩序列 / μB','Moments / μB'),'1'),f('parallel',t('平行多重度','Parallel multiplicity'),get(only(p,DFT),'MULTIPLICITY')??1),
      f('other',t('其他多重度','Other multiplicity'),1),f('max',t('任务上限','Case limit'),16)),
      toggle('gap',t('请求分子轨道间隙','Request MO gaps'),false,true),
      note(t('首个磁矩为正，生成平行、交替及翻转种子。请核对电子奇偶、总自旋和拆分后的 KIND 引用。','Fix the first sign positive and sample parallel, alternating and flipped seeds. Check electron parity, total spin and split KIND references.')));
    const key=JSON.stringify([form.sites,form.moments,form.parallel,form.other,form.max,form.gap]);
    add(button(t('生成磁态','Build magnetic seeds'),async()=>{
      cache.mag={key,cases:await magneticSeries(p,form)};render();
    },'primary'));
    if(cache.mag?.key===key)studies(u,cache.mag.cases,[t('排列','Signs'),'μB','MULT'],q=>[q.signs,q.moment,q.mult]);
    return;
  }
  if(page===43){
    add(bar(f('axis',t('表面法线','Surface normal'),2,[['0','X'],['1','Y'],['2','Z']]),f('tolerance',t('分层容差 / Å','Layer tolerance / Å'),.35),
      f('vacua',t('真空 / Å','Vacuum / Å'),'12 16'),f('layers',t('保留顶层数 · 空为全部','Top layers · blank for all'),''),f('fixed',t('固定底层数','Fixed lower layers'),'0'),
      f('dipole',t('偶极修正','Dipole correction'),'off',[['off',t('关','Off')],['on',t('开','On')],['both',t('对照','Both')]]),
      f('steps','GEO_OPT · MAX_ITER',50)),
      note(t('按最大空隙展开并居中，从底部裁层。固定层扫描统一做结构优化。检查切面、断键、组分、电荷与界面完整性。ΔE 仅相对同层数、固定设置和偶极选项的首个成功真空点。','Center across the largest gap and trim from below. Fixed-layer scans use geometry optimization. Check terminations, broken bonds, composition, charge and interfaces. ΔE refers to the first successful vacuum case with matching layer, constraint and dipole choices.')));
    const a=surfaceSeries(p,form);
    add(note(t('识别层数','Detected layers')+' '+a.groups.length+' · '+t('原间隙','Original gap')+' '+short(a.originalGap)+' Å'));
    if(a.skipped.length)add(note(t('跳过全固定或固定层越界','Skipped fully fixed or invalid layer counts')+' × '+a.skipped.length,'warn'));
    studies(u,a.cases,[t('层数','Layers'),t('固定','Fixed'),'Å',t('偶极','Dipole'),'N'],q=>[q.count,q.k,q.gap,q.on?'✓':'—',q.frame.atoms.length]);
    return;
  }
  if(page===44)return solvation(u,frame);
  return partition(u,frame);
}

function solvation(u,frame){
  const {add,field,t,button,cache,first,upload,form,render,table,note,bar,p,preview}=u;
  const f=(k,label,def)=>field(k,label,def,null,true);
  const input=textBox(u,'recipe',t('组分　电荷 / e　浓度 / mol/L（* 按目标密度补足）','Species   charge / e   mol/L (* balances density)'),'H2O 0 *',4);
  const key=()=>JSON.stringify([form.recipe,form.density,form.distance,form.seed,form.tries,form.baseCharge,first('template')?.text]);
  input.querySelector('textarea').onchange=()=>render();
  add(bar(f('density',t('总密度 / g·cm⁻³','Total density / g·cm⁻³'),1),f('baseCharge',t('原体系电荷 / e','Initial charge / e'),get(only(p,DFT),'CHARGE')??0),
      f('distance',t('分子间最短距离 / Å','Intermolecular clearance / Å'),1.65),f('seed',t('随机种子','Seed'),7),f('tries',t('每分子尝试次数','Trials per molecule'),350)),
    input,bar(button(t('示例 · 水和盐','Example · water and salt'),()=>{form.recipe='H2O 0 *\nNa 1 1\nCl -1 1';render();})),
    upload('template',t('可选分子 XYZ · 注释行填组分名','Optional molecule XYZ · name on comment line')),
    note(t('内置 H₂O 和单原子。保留原子编号，按周期最短距离检查新增分子。电荷按整数化学计量计算，实际电子态由输入决定。需另行弛豫和平衡。','Built-in water and monatomic species. Keep site IDs and check periodic clearance for inserted molecules. Integer charges describe stoichiometry. Check electronic states, relax and equilibrate before use.')));
  const a=solutionPlan(frame,formula(form.recipe,first('template')?.text),form);
  add(table([t('组分','Species'),'q / e',t('目标 M','Target M'),t('数量','Count'),t('实际 M','Actual M')],
    a.composition.map(q=>[q.name,q.charge,q.c??'*',q.count,short(q.actual)])),
    note(a.n+' '+t('个原子','atoms')+' · '+short(a.density)+' g/cm³ · '+a.charge+' e',a.charge?'warn':'good'));
  const k=key(),guard=()=>insist(k===key(),'配方已变，请重新装填。','Recipe changed. Pack the box again.');
  if(a.charge!==0){add(note(t('净电荷不为零，请调整配比。','Change stoichiometry to obtain a neutral box.'),'warn'));return;}
  add(button(t('装填分子','Pack molecules'),()=>{guard();cache.solution={key:k,result:packSolution(frame,a,form)};render();},'primary'));
  if(cache.solution?.key!==k)return;
  const r=cache.solution.result;
  add(u.viewer(r.frame,{legend:t('装填后结构','Packed box')+' · '+r.groups.length+' '+t('个新分子或离子','new molecules or ions')}),
    bar(button(t('预览输入','Preview input'),()=>{guard();preview(solutionDraft(p,r,a),'solution',{physics:true});}),
      button('XYZ',()=>{guard();preview(new Map([['solution.xyz',frameText(r.frame)]]),'solution-xyz',{physics:true,exportOnly:true});})),
    u.fold(t('分子和原子范围','Species and site ranges'),table([t('组分','Species'),t('起点','First'),t('终点','Last')],r.groups.map(q=>[q.name,q.start,q.end]))));
}
function partition(u,frame){
  const {add,field,bar,note,t,upload,first,table,button,form,viewer,toggle,go}=u;
  add(upload('psf',t('完整拓扑 PSF','Full PSF topology')),bar(field('radii',t('截取半径 / Å','Radii / Å'),'2 3 4',null,true),
    toggle('whole',t('按连通分子补全','Include whole connected molecules'),true,true)),
    note(t('比较各半径的新增位点、跨界键和部分电荷。连通分子可能很大，部分电荷之和不能直接作为 QM 整数电荷。','Compare added sites, cut bonds and partial charges. Connected components can be large. Partial charge sums do not determine integer QM charge.')));
  const psf=first('psf'),topology=psf&&topologyFromPsf(psf.text);
  sitePicker(u,frame,[['centers',t('中心位点','Centers')]],['#088b85']);
  if(!topology||!form.centers)return;
  const rows=proposeRegions(frame,topology,form);
  add(table(['Å',t('半径内','Inside'),'QM','ΔN',t('切键','Cuts'),'q / e',t('最近 MM / Å','First MM / Å')],rows.map(r=>
    [r.r,r.raw.length,r.sites.length,r.added.length,r.cuts.length,short(r.charge),short(r.closest)])),
    field('radius',t('检查半径 / Å','Inspect radius / Å'),rows[0].r,rows.map(q=>String(q.r)),true));
  const selected=rows.find(q=>q.r===+form.radius)??rows[0],mask=new Set(selected.sites);
  add(viewer(frame,{selected:selected.sites,bonds:topologyBonds(frame,topology,selected.sites),
    colors:frame.atoms.map((a,i)=>mask.has(i+1)?'#008d80':'#8a9eb6'),legend:t('青色 QM，金色为切键','Teal QM, gold boundary bonds')}),
    u.fold(t('跨界键 QM → MM','Boundary bonds QM → MM'),u.pre(selected.cuts.map(a=>a.join(' → ')).join('\n')||'—')),
    exportTable(u,'regions',['radius_A','QM_sites','QM_charge_e','cuts'],rows.map(q=>[q.r,q.sites.join(' '),q.charge,q.cuts.map(b=>b.join('-')).join(' ')])));
  if(!selected.all)add(button(t('送入 QM/MM 边界复核','Review QM/MM boundary'),()=>{
    u.forms.set(30,{sites:selected.sites.join(' '),confirmTypes:false});u.setData('psf',[psf],30);go(30);
  },'primary'));
  else add(note(t('已覆盖全体系，没有 MM 区。','All sites selected. No MM region remains.'),'warn'));
}
