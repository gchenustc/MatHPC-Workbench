// Neutral, fixed-geometry comparisons. References are explicit model evaluations
// or user-supplied reservoir energies. No relaxation or charge correction.
import {calculate,calculatorFrame,potentials,pressureFactor} from './energy-calculator.mjs';
import {add,cross,dot,nearestImageSolver,norm,sub} from './periodic-distance.mjs';
import {atomNumber,baseSettings,checkBudget,choice,fail,formula,linspace,number,requireBulk,species,study} from './potential-study.mjs';

export const defectTasks={
  vacancy:['defect','空位形成能','Vacancy formation',
    '移除指定行的原子，可遍历同元素位点。固定其余原子，形成能为 ΔE + μ移除。','Remove a site or scan sites of the same element. Fixed geometry. Formation energy is ΔE + μ removed.'],
  interstitial:['defect','间隙形成能','Interstitial formation',
    '按晶胞分数坐标加入一个原子。固定原结构，形成能为 ΔE − μ加入。','Insert one atom at fractional coordinates. Fixed host. Formation energy is ΔE − μ added.'],
  substitution:['defect','替位形成能','Substitution formation',
    '替换指定行或逐个遍历同元素位点。固定坐标，形成能为 ΔE + μ移除 − μ加入。','Replace one site or scan sites of the same element. Fixed geometry. Formation energy is ΔE + μ removed − μ added.'],
  adsorb:['defect','吸附高度扫描','Adsorption height scan',
    '固定基底，从最上层沿正法线扫描。面内分数坐标按剩余晶格矢量的顺序给出。','Keep the slab fixed. Scan along the positive normal from the top layer. Use fractional coordinates along the remaining lattice vectors in order.'],
  adsorb2d:['defect','二维吸附位点','Adsorption site map',
    '在最上层以上的指定高度扫描面内周期网格。各点独立放置一个吸附原子。','Scan the periodic plane at a fixed height above the top layer. Place a single adsorbate independently at each point.'],
  surface:['defect','表面能','Surface energy',
    '依次选择薄层、同配比三维体相。固定构型，按两面平均，周期法向须留真空。','Select a slab and a bulk reference of matching stoichiometry, in that order. Average over both faces. A periodic normal requires vacuum.'],
  interface:['defect','界面结合与分离功','Interface binding & separation',
    '依次选择结合体、独立层 A 和 B。面内晶格和总计量须匹配，按界面数平均。','Select the joined system, then isolated slabs A and B. Match in-plane vectors and total composition. Report per interface.']
};
const lattice=['a','b','c'];
const mul=(v,k)=>v.map(x=>x*k);
const chemical=x=>x==null||x===''?null:number(x,-1e6,1e6,'化学势','Chemical potential');
const fractional=x=>number(x??.5,0,1,'分数坐标','Fractional coordinate');
const height=x=>number(x,0,20,'吸附高度','Adsorption height');
const count=x=>number(x,2,51,'采样点数','Sample count',true);
const adsorbs=mode=>mode==='adsorb'||mode==='adsorb2d';

function plane(f,normal){
  const k=lattice.indexOf(normal),axes=[0,1,2].filter(i=>i!==k);
  if(!f.cell||!axes.every(i=>f.pbc[i]))
    fail('面内两个晶格方向均须周期，并提供完整晶胞。','A cell and periodicity along both in-plane vectors are required.');
  const [a,b]=axes.map(i=>f.cell[i]),c=f.cell[k],vector=cross(a,b),area=norm(vector);
  if(!(area>1e-8))fail('面内面积太小，请检查晶格矢量。','The surface area is too small. Check the lattice vectors.');
  // For skew or left-handed cells, point the unit normal toward +c (or +a/+b).
  const n=mul(vector,Math.sign(dot(vector,c))/area);
  const heights=f.atoms.map(atom=>dot(n,sub(atom.position,f.origin)));
  const top=Math.max(...heights),gap=dot(n,c)-top+Math.min(...heights);
  return {a,b,n,area,top,gap,periodic:f.pbc[k]};
}
function isolated(p,cutoff,extra=0){
  if(p.periodic&&p.gap-extra<cutoff)
    fail('请将薄层展开到连续坐标，并在法向为吸附高度和势截断范围留足真空，或使用法向非周期边界。',
      'Unwrap the slab and leave a normal gap for the potential cutoff and any adsorbate height, or use an open normal boundary.');
}
function checkInterface(frames,p,s,cutoff){
  // A periodic double junction has no vacuum between adjacent repeated bilayers.
  if(s.faces===1)isolated(p,cutoff);
  else if(!p.periodic||p.gap>=cutoff)
    fail('双界面要求法向周期，且接合处无隔离真空。','Two interfaces require a periodic normal without a separating vacuum.');
  const joined=species(frames[0]),parts={};
  for(const layer of frames.slice(1)){
    const q=plane(layer,s.normal);
    isolated(q,cutoff);
    if(norm(sub(q.a,p.a))>1e-7||norm(sub(q.b,p.b))>1e-7)
      fail('两个独立层须与结合体使用相同的面内晶格矢量。','Both isolated layers must match the joined system’s in-plane lattice vectors.');
    for(const {element} of layer.atoms)parts[element]=(parts[element]??0)+1;
  }
  if(frames[0].atoms.length!==frames[1].atoms.length+frames[2].atoms.length||
    Object.keys(joined).some(k=>parts[k]!==joined[k]))
    fail('独立层 A 和 B 的各元素原子数之和须与结合体一致。','Element counts in A and B must sum to those in the joined system.');
}

function prepare(frame,v,frames){
  const s=baseSettings(frame,v),model=potentials[s.model],mode=choice(s.mode,Object.keys(defectTasks));
  if(model.molecular)fail('中性缺陷和界面比较请使用材料势。','Use a materials potential for neutral defects and interfaces.');
  const expected=mode==='surface'?2:mode==='interface'?3:1;
  if(!Array.isArray(frames)||frames.length!==expected)
    fail('请按任务说明依次选择 '+expected+' 个结构。','Select '+expected+' structure(s) in the indicated order.');
  const clean=frames.map(item=>calculatorFrame(item)),f=clean[0],n=f.atoms.length;
  if(frame!==frames[0]&&JSON.stringify(calculatorFrame(frame))!==JSON.stringify(f))
    fail('首帧与计算输入不一致。','The first frame must match the input structure.');
  clean.slice(1).forEach(item=>baseSettings(item,v));
  let sites,p,work=expected;
  if(expected>1||adsorbs(mode)){
    s.normal=choice(v.normal??'c',lattice);
    p=plane(f,s.normal);
  }
  if(expected>1){
    if(mode==='surface'){
      s.faces=choice(v.faces??2,[2]);
      isolated(p,model.cutoff);requireBulk(clean[1]);
      if(formula(clean[1])!==formula(f))
        fail('薄层与体相须有相同的元素配比。','The slab and bulk must have the same reduced composition.');
    }else{
      s.faces=number(v.faces??1,1,2,'界面数','Interface count',true);
      checkInterface(clean,p,s,model.cutoff);
    }
    checkBudget(clean.reduce((total,item)=>total+item.atoms.length,0),1);
  }else{
    if(mode!=='vacancy'){
      s.element=v.element??'H';
      if(!model.elements.includes(s.element))
        fail('加入元素须为模型支持的元素符号。','Enter a supported element symbol for the new site.');
      s.muGuest=chemical(v.muGuest);
    }
    if(mode==='vacancy'||mode==='substitution'){
      if(mode==='vacancy'&&n<2)fail('移除原子后至少需保留一个位点。','At least one site must remain after removal.');
      s.atom=atomNumber(v.atom??1,n);
      s.allSites=choice(v.allSites??false,[false,true]);
      s.muHost=chemical(v.muHost);
      const host=f.atoms[s.atom-1].element;
      if(host===s.element)fail('替位元素与原元素不能相同。','Select a different element for substitution.');
      sites=s.allSites?f.atoms.flatMap((a,i)=>a.element===host?[i]:[]):[s.atom-1];
      if(sites.length>64)fail('一次最多比较 64 个同元素位点，请改选单个位点。','Scan at most 64 sites of one element. Select a single site instead.');
      work+=sites.length;
    }else{
      if(n>=model.maxAtoms)fail('加入一个原子后超出模型的原子数限制。','One extra atom would exceed the model’s atom limit.');
      if(mode==='interstitial'){
        if(!f.cell)fail('按分数坐标加入原子需要晶胞。','Fractional insertion requires a cell.');
        s.fa=fractional(v.fa);s.fb=fractional(v.fb);s.fc=fractional(v.fc);
        work++;
      }else{
        if(mode==='adsorb'){
          s.fa=fractional(v.fa);s.fb=fractional(v.fb);
          s.start=height(v.start??1);s.end=height(v.end??3);s.points=count(v.points??9);
          if(s.start===s.end)fail('起始和终点高度不能相同。','Choose distinct height limits.');
          isolated(p,model.cutoff,Math.max(s.start,s.end));
        }else{
          s.height=height(v.height??2);s.points=count(v.points??5);s.points2=count(v.points2??5);
          isolated(p,model.cutoff,s.height);
        }
        work+=s.points*(s.points2??1);
      }
    }
    checkBudget(n+1,work);
  }
  return {s,clean,p,sites,work};
}

export function defectSettings(frame,v,frames=[frame]){
  return prepare(frame,v,frames).s;
}

// 1 eV/Å² = 16.02176634 J/m². Both signs are explicit for separation.
async function boundaries(api,{s,clean,p}){
  const energies=[];
  for(const f of clean){
    const r=await api.predict(f);
    energies.push(r.energy);
    api.segment([r],[{step:0}]);
  }
  const [main,a,b]=energies,area=p.area*s.faces,k=pressureFactor/10;
  if(s.mode==='surface'){
    const ratio=clean[0].atoms.length/clean[1].atoms.length;
    const excess=main-ratio*a,density=excess/area;
    api.table('surface',['frame','area_A2','faces','bulk_scale','excess_eV','gamma_eV_A2','gamma_J_m2'])
      .push([0,p.area,s.faces,ratio,excess,density,density*k]);
  }else{
    const binding=main-a-b,density=binding/area,separation=0-density;
    api.table('interface',['frame','area_A2','faces','binding_eV','binding_eV_A2','separation_eV_A2','separation_J_m2'])
      .push([0,p.area,s.faces,binding,density,separation,separation*k]);
  }
}

// The fractional grid omits the repeated periodic endpoint. Its origin is
// the projection of the cell origin onto the plane at the requested height.
function* insertions(f,s,p){
  if(s.mode==='interstitial'){
    const position=[s.fa,s.fb,s.fc].reduce((r,x,i)=>add(r,mul(f.cell[i],x)),f.origin);
    yield {position};
    return;
  }
  const point=(u,v,h)=>({u,v,h,position:add(add(f.origin,mul(p.n,p.top+h)),add(mul(p.a,u),mul(p.b,v)))});
  if(s.mode==='adsorb'){
    for(const h of linspace(s.start,s.end,s.points))yield point(s.fa,s.fb,h);
  }else{
    for(let j=0;j<s.points2;j++)for(let i=0;i<s.points;i++)yield point(i/s.points,j/s.points2,s.height);
  }
}

function* candidates(api,{s,clean:[f],p,sites}){
  if(sites){
    for(const i of sites){
      const atoms=f.atoms.slice();
      if(s.mode==='vacancy')atoms.splice(i,1);
      else atoms[i]={...atoms[i],element:s.element};
      yield {atoms,coordinates:[i+1]};
    }
    return;
  }
  const nearest=nearestImageSolver(f.cell,f.pbc),ids=new Set(f.atoms.map(a=>String(a.id)));
  const row=f.atoms.length+1;
  let id=row,sample=0,rejected;
  while(ids.has(String(id)))id++;
  for(const {position,u,v,h} of insertions(f,s,p)){
    sample++;
    let distance=Infinity,atom;
    for(const [i,a] of f.atoms.entries()){
      const image=nearest(sub(position,a.position));
      if(!image)fail('无法计算最近周期像，请检查晶胞。','Cannot resolve the nearest image. Check the cell.');
      if(image.length<distance){distance=image.length;atom=i+1;}
    }
    if(distance<.1){
      rejected??=api.table('rejected',['sample','atom','u','v','height_A','nearest_atom','distance_A']);
      rejected.push([sample,row,u??null,v??null,h??null,atom,distance]);
      continue;
    }
    yield {atoms:[...f.atoms,{id,element:s.element,position}],coordinates:p?[u,v,h]:[row],sample};
  }
}

async function compareSites(api,plan){
  const {s,clean:[f]}=plan,adsorption=adsorbs(s.mode);
  const rows=adsorption?
    api.table('adsorption',['frame','u','v','height_A','energy_eV','delta_eV','adsorption_eV','relative_eV','rank']):
    api.table('defects',['frame','atom','energy_eV','delta_eV','formation_eV','relative_eV','rank']);
  // Only a reservoir absent from the reaction has zero coefficient. Leave
  // the absolute formation/adsorption energy blank for a missing reference.
  const removal=s.mode==='vacancy'||s.mode==='substitution'?s.muHost:0;
  const addition=s.mode==='vacancy'?0:s.muGuest;
  const ref=await api.predict(f);
  api.segment([ref],[{step:0}]);
  const series=[],points=[];
  for(const {atoms,coordinates,sample} of candidates(api,plan)){
    const r=await api.predict({...f,atoms}),delta=r.energy-ref.energy;
    const formation=removal===null||addition===null?null:delta+removal-addition;
    rows.push([api.index+series.length,...coordinates,r.energy,delta,formation]);
    series.push(r);
    points.push({step:sample??series.length});
  }
  if(!rows.length){
    const [,,,,,atom]=api.run.tables.rejected.rows[0];
    fail('全部新增位点距原子或周期像不足 0.1 Å，首个冲突为原子 #'+atom+'。请调整坐标或高度。',
      'All added sites lie within 0.1 Å of atoms or their images. First clash at atom #'+atom+'. Adjust coordinates or height.');
  }
  api.segment(series,points);
  // Preserve scan order and frame references, ranking only the equally
  // composed trials. Near-degenerate energies share a competition rank.
  const column=adsorption?4:2;
  const ordered=[...rows].sort((a,b)=>a[column]-b[column]),minimum=ordered[0][column];
  let rank=1,level=minimum;
  for(const [i,row] of ordered.entries()){
    const energy=row[column];
    if(energy-level>1e-10){rank=i+1;level=energy;}
    row.push(energy-minimum,rank);
  }
}

export async function runDefects(frame,s,options={}){
  const plan=prepare(frame,{...s,task:s.mode},options.frames??[frame]);
  async function evaluate(input,settings){
    const r=await (options.evaluate??calculate)(input,settings);
    options.signal?.throwIfAborted?.();
    if(!Number.isFinite(r?.energy))fail('模型未返回有限能量。','Expected a finite energy.');
    if(r.modelId!=null&&r.modelId!==plan.s.model||options.evaluate&&r.frame&&r.frame!==input&&
      JSON.stringify(calculatorFrame(r.frame))!==JSON.stringify(input))
      fail('模型结果与请求的构型或势函数不匹配。','Prediction does not match the requested geometry or model.');
    return r;
  }
  const api=study(plan.s,{...options,evaluate},plan.work);
  if(plan.clean.length>1)await boundaries(api,plan);
  else await compareSites(api,plan);
  options.signal?.throwIfAborted?.();
  return api.finish();
}
