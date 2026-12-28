// A series never infers a ground state from spin seeds or across different Hamiltonians.
import {DFT,SUB,SCF,plan,frameOf,only,one,get,sourceGrid,child,enabled,wrap,insist,decimal,bounded,short} from './cp2k-lab-source.mjs';
import {indices,spinPair,spinEvidence,atomName,slabGeometry,directSites,mappedReferences,reciprocal} from './cp2k-lab-geometry.mjs';
import {numericList,reparse,sameRunFrame} from './cp2k-lab-experiments.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';
import {dot,cross,norm,add,sub,nearestImageSolver} from './periodic-distance.mjs';
import {atomicWeight} from './atomic-weights.mjs';

const scale=(v,x)=>v.map(c=>c*x),upper=s=>String(s??'').toUpperCase(),id=(prefix,i)=>'WB'+prefix+String(i+1).padStart(4,'0');
const single=(p,project,mode="ENERGY_FORCE")=>{
  const g=only(p,'GLOBAL');
  insist(!sourceGrid(p,'EXT_RESTART').length&&!sourceGrid(p,'FORCE_EVAL/QMMM').length,
    '请先核对并移除外部重启或混合分区。','Review and remove external restart or QM/MM regions first.');
  return plan(p).set(g,'PROJECT',project,['PROJECT_NAME']).set(g,'PRINT_LEVEL','MEDIUM',['IOLEVEL']).set(g,'RUN_TYPE',mode);
};
function printStudies(p,op,plus,gap){
  const d=only(p,DFT),pr=only(p,DFT+'/PRINT',true),body=[];
  function ensure(k,items){
    if(pr)op.group(pr,k,wrap(k+' ON',items));
    else body.push(...wrap(k+' ON',items));
  }
  if(plus)ensure('PLUS_U',['FILENAME __STD_OUT__']);
  ensure('MULLIKEN',['FILENAME __STD_OUT__']);
  if(gap){
    insist(!enabled(child(d,'KPOINTS'))&&!enabled(child(only(p,SCF),'SMEAR')),
      '带 k 点或展宽的输入请取消分子轨道间隙输出，单独分析能带。','Disable molecular orbital gap output for k points or smearing. Use a band analysis.');
    ensure('MO_CUBES',['WRITE_CUBE F','NHOMO 1','NLUMO 1']);
  }
  if(!pr)op.append(d,wrap('PRINT',body));
}
export function uSeries(p,{kind,l=2,us='0 1 2 3',gap=false}){
  const kinds=sourceGrid(p,SUB+'/KIND').filter(k=>upper(k.args[0])===upper(kind));
  const frame=frameOf(p),sites=frame.atoms.flatMap((a,i)=>upper(atomName(a))===upper(kind)?[i+1]:[]);
  insist(kinds.length===1&&sites.length,'该 KIND 必须唯一且包含原子。','Choose a unique KIND with atoms.');
  l=bounded(l,0,3,true);
  const k=kinds[0],old=child(k,'DFT_PLUS_U');
  insist(!old||enabled(old)&&!old.rows.some(r=>!['U_MINUS_J','L'].includes(r.key))&&!old.children.length,
    '请先单独处理关闭、渐变或有初始占据的 U 区块。','Review disabled, ramped or initialized U sections separately.');
  return numericList(us,0,100).map((u,i)=>{
    const project=id('U',i),op=single(p,project);
    op.group(k,'DFT_PLUS_U',wrap('DFT_PLUS_U',['L '+l,'U_MINUS_J [eV] '+u]));
    printStudies(p,op,true,gap);
    return {id:project,frame,kind:k.args[0],l,u,sites,files:op.finish()};
  });
}
export async function magneticSeries(p,{sites,moments='1',parallel=1,other=1,max=16,gap=false}){
  const f=frameOf(p),ids=indices(sites,f.atoms.length),n=ids.length;
  insist(n&&n<=32&&new Set(ids).size===n,'请选择 1–32 个不重复的位点。','Choose 1–32 distinct sites.');
  const choices=numericList(moments,1e-6,100,false,8),m=2**(n-1);
  max=bounded(max,1,64,true);
  const count=Math.min(m,Math.floor(max/choices.length));
  insist(count>=1,'任务上限应覆盖所有初始磁矩值。','Allow at least one case per moment.');
  const cases=[];
  // Keep the first sign positive. Sample systematic alternating and single-flip seeds before a uniform spread.
  const masks=new Set([0,Math.floor(2*m/3),m-1]);
  if(n>1)masks.add(parseInt('10'.repeat(n).slice(0,n-1).split('').reverse().join(''),2));
  for(let i=0;i<count;i++)masks.add(Math.floor(i*m/count));
  for(const bits of [...masks].slice(0,count))for(const moment of choices){
    const up=ids.filter((_,j)=>!j||!(bits&2**(j-1))),down=ids.filter(k=>!up.includes(k)),mult=bounded(bits?other:parallel,1,10001,true);
    const pair=spinPair(p,{up,down,uniform:true,moment,fm:mult,afm:mult}),q=await reparse(p,pair.afm);
    const project=id('M',cases.length),op=single(q,project);
    if(gap)printStudies(q,op,false,true);
    cases.push({id:project,frame:f,sites:ids,pair,mult,moment,signs:ids.map(k=>up.includes(k)?'+':'−').join(''),files:op.finish()});
  }
  return cases;
}
export function orbitals(text){
  let name,angular,block,site;
  const gaps=[],shells=[],parameters=[];
  for(const [i,line] of text.split(/\r\n?|\n/).entries()){
    let m;
    if((m=/^\s*\d+\.\s+Atomic kind:\s+(\S+)/i.exec(line))){name=m[1];angular=undefined;}
    if((m=/Angular quantum momentum number L:\s+(\d+)/i.exec(line)))angular=+m[1];
    if((m=/U\(eff\).*?\[eV\]:\s*(\S+)/i.exec(line)))parameters.push({name,l:angular,u:decimal(m[1]),line:i+1});
    if((m=/HOMO\s*-\s*LUMO gap\s*\[eV\]\s*:\s*(\S+)/i.exec(line))&&Number.isFinite(decimal(m[1])))gaps.push(decimal(m[1]));
    if((m=/DFT\+U occupations of spin (\d+).*?atomic kind \d+:\s*(\S+)/i.exec(line))){
      block={spin:+m[1],kind:m[2]};site=null;continue;
    }
    if(!block)continue;
    if((m=/^\s*(\d+)\s+\d+\s+/.exec(line)))site=+m[1];
    else if(site&&/^\s*Total\s/i.test(line)){
      const a=line.trim().split(/\s+/).slice(1).map(decimal);
      if(a.length>1&&a.every(Number.isFinite))shells.push({...block,site,trace:a.at(-1),values:a.slice(0,-1),line:i+1});
      site=null;
    }else if(line.trim()&&!/^\s*Atom\s+Shell/i.test(line))block=null;
  }
  return {gaps,shells,parameters};
}
export function materialReview(cases,logs){
  const byId=new Map();
  for(const f of logs){
    const r=f.run??cp2kProbeTables(f.text),id=r.project||f.name.split('.')[0];
    byId.set(id,byId.has(id)?null:{r,raw:f.text});
  }
  return cases.map(q=>{
    const hit=byId.get(q.id);
    if(!hit)return {...q,state:hit===null?'duplicate':'missing'};
    const {r,raw}=hit,{parameters,shells,gaps}=orbitals(raw);
    let state=r.project!==q.id?'project':!r.ok||(!q.surface&&!r.single)||q.optimize&&!r.optimized?'incomplete':'success';
    const spins=q.pair?spinEvidence(q.pair,r):r.mulliken?.filter(s=>q.sites?.includes(s.id)).map(s=>({id:s.id,final:s.value}))??[];
    if(state==='success'&&!(q.pair?spins.length===q.sites.length:sameRunFrame(q.frame,r,5.1e-4)))state='settings';
    if(state==='success'&&q.kind&&!parameters.some(k=>upper(q.kind)===upper(k.name)&&k.l===q.l&&Math.abs(k.u-q.u)<=5.01e-4))state='settings';
    if(state==='success'&&q.pair&&+r.conditions?.multiplicity?.[0]?.trim().split(/\s+/).at(-1)!==q.mult)state='settings';
    return {...q,state,energy:state==='success'?r.energy:null,spins:state==='success'?spins:[],shells:state==='success'?
      shells.filter(s=>upper(s.kind)===upper(q.kind)):[],gaps:state==='success'?gaps:[],seconds:r.seconds,scf:r.curves?.at(-1)?.rows?.length};
  });
}

// Only rewrite coordinates and the primitive cell after checking external index constraints.
export function framePatch(p,frame,{resize=false,project,mode='ENERGY_FORCE',ignoreFixed=false}={}){
  const {frame:old,coord}=directSites(p),cell=only(p,SUB+'/CELL'),op=project?single(p,project,mode):plan(p);
  const refs=mappedReferences(p,{pairs:old.atoms,state:'review'});
  insist(!refs.some(x=>!ignoreFixed||!x.route.includes('FIXED_ATOMS'))&&
    !p.sections.some(n=>['QMMM','VELOCITY','COLVAR','EXT_RESTART','TOPOLOGY'].includes(n.key))&&
    !one(cell,'MULTIPLE_UNIT_CELL','CELL_FILE_NAME','SYMMETRY')&&!cell.children.length,
    '请先移除或重新映射位点约束、拓扑、重启、超胞或外部晶胞。','Resolve indexed constraints, topology, restart, supercell or external cell references first.');
  const kinds=new Set(sourceGrid(p,SUB+'/KIND').map(n=>upper(n.args[0])));
  const good=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  insist(frame.cell?.length===3&&frame.cell.every(good)&&dot(frame.cell[0],cross(frame.cell[1],frame.cell[2]))>1e-8&&
    frame.atoms.length>0&&frame.atoms.every(a=>good(a.position)&&/^[A-Za-z][\w+-]*$/.test(atomName(a))),
    '晶胞必须为右手系，原子坐标和标签应有效。','Use a right-handed cell, valid coordinates and simple site labels.');
  insist(frame.pbc?.every((b,i)=>b===old.pbc[i]),'周期性不同，请先核对边界条件。','Boundary conditions differ from the project.');
  if(!resize)insist(old.atoms.length===frame.atoms.length&&frame.atoms.every((a,i)=>atomName(a)===atomName(old.atoms[i])),
    '结构中的原子或 KIND 顺序不一致。','The site or KIND order changed.');
  const absent=[...new Set(frame.atoms.map(atomName).filter(name=>!kinds.has(upper(name))))];
  insist(!absent.length,'请先补齐 KIND '+absent.join(' '),'Define missing KIND entries first · '+absent.join(' '));
  op.subtree(coord,wrap('COORD',['UNIT ANGSTROM',...frame.atoms.map(a=>atomName(a)+' '+a.position.map(x=>+x.toPrecision(15)).join(' '))]));
  for(const k of ['ABC','ALPHA_BETA_GAMMA'])op.set(cell,k,null);
  frame.cell.forEach((v,i)=>op.set(cell,'ABC'[i],'[angstrom] '+v.map(x=>+x.toPrecision(15)).join(' ')));
  return op;
}
export function surfaceSeries(p,{axis=2,tolerance=.35,layers,fixed='0',vacua='12 16',dipole='both',steps=50}={}){
  axis=bounded(axis,0,2,true);tolerance=bounded(tolerance,1e-5,5);
  const f=frameOf(p),dft=only(p,DFT),poisson=child(dft,'POISSON'),g=slabGeometry(f,axis);
  const correct=dipole!=='off';
  insist(['both','on','off'].includes(dipole)&&g.normal[axis]>.99999999&&dot(f.cell[axis],g.normal)>norm(f.cell[axis])-.000001,
    '请选择沿正笛卡尔轴、垂直于表面的晶胞向量。','Choose a positive Cartesian cell axis perpendicular to the slab.');
  insist(f.pbc.every((b,i)=>b||i===axis)&&(!correct||f.pbc.every(Boolean)&&upper(get(poisson,'PERIODIC')??'XYZ')==='XYZ'&&
    decimal(get(dft,'CHARGE')??'0')===0&&!one(dft,'SURF_DIP_POS','SURF_DIP_SWITCH')),
    '偶极扫描需要中性、三维周期、无手动偶极面。表面内须周期。','Dipole scans require a neutral 3D periodic cell without a manual dipole plane. Use in-plane periodicity.');
  insist(!p.sections.some(n=>['MD','CELL_OPT','CONSTRAINT','BAND','GEO_OPT','FREE_ENERGY'].includes(n.key)),
    '请使用未施加运动或约束的模板。','Start from a template without motion or constraint settings.');
  const sorted=g.folded.map(a=>({...a,h:dot(a.p,g.normal)})).sort((a,b)=>a.h-b.h),groups=[];
  for(const a of sorted){
    if(!groups.length||a.h-groups.at(-1)[0].h>tolerance)groups.push([]);
    groups.at(-1).push(a);
  }
  const limited=numericList(layers||groups.length,1,groups.length,true),freeze=numericList(fixed,0,groups.length-1,true);
  const vac=numericList(vacua,1,500),dip=dipole==='both'?[false,true]:[correct],cases=[],skipped=[];
  insist(limited.length*freeze.length*vac.length*dip.length<=128,'表面扫描最多 128 组。','Limit surface scans to 128 cases.');
  for(const count of limited)for(const k of freeze){
    if(k>=count){skipped.push([count,k]);continue;}
    for(const gap of vac)for(const on of dip){
      // Preserve the top termination, moving only the lower cut when layers are removed.
      const stack=groups.slice(-count),sites=stack.flat().sort((a,b)=>a.id-b.id),bottom=stack[0][0].h;
      const height=gap+sorted.at(-1).h-bottom,cell=f.cell.slice();cell[axis]=scale(g.normal,height);
      const frozen=new Set(stack.slice(0,k).flat().map(a=>a.id));
      const fixedIds=sites.flatMap((a,j)=>frozen.has(a.id)?[j+1]:[]);
      const atoms=sites.map((a,j)=>({...f.atoms[a.id-1],id:j+1,position:add(a.p,scale(g.normal,gap/2-bottom))}));
      const frame={...f,atoms,cell},project=id('S',cases.length),optimize=freeze.some(x=>x>0);
      const op=framePatch(p,frame,{resize:true,project,mode:optimize?'GEO_OPT':'ENERGY_FORCE'});
      op.set(dft,'SURFACE_DIPOLE_CORRECTION',on?'T':'F',['SURF_DIP','SURFACE_DIPOLE']).set(dft,'SURF_DIP_DIR',on?'XYZ'[axis]:null);
      if(optimize){
        const motion=only(p,'MOTION',true),body=wrap('GEO_OPT',['MAX_ITER '+bounded(steps,1,5000,true)]);
        if(k)body.push(...wrap('CONSTRAINT',wrap('FIXED_ATOMS',['LIST '+fixedIds.join(' ')])));
        if(motion)op.append(motion,body);else op.append(p.root,wrap('MOTION',body));
      }
      cases.push({id:project,frame,surface:true,optimize,gap,count,k,on,fixedIds,sourceIds:sites.map(a=>a.id),files:op.finish()});
    }
  }
  insist(cases.length,'固定层数须小于保留层数。','Retain at least one free layer.');
  return {cases,groups,skipped,originalGap:g.gap};
}

// Composition is specified in mol/L of final box. The density balance includes solute and ions.
const perMolarA3=6.02214076e-4;
const water=[['O',0,0,0],['H',.9572,0,0],['H',-.2399872,.9266272,0]];
export function formula(text,xyz=''){
  const species=new Map([['H2O',water]]);
  if(xyz.trim()){
    const lines=xyz.trim().split(/\r\n?|\n/);
    for(let i=0;i<lines.length;){
      if(!lines[i].trim()){i++;continue;}
      const n=bounded(lines[i++].trim(),1,300,true),name=lines[i++]?.trim();
      insist(/^[A-Za-z][\w-]*$/.test(name||'')&&!species.has(name),'每个 XYZ 注释行需填写唯一的分子名。','Use a unique species name as the XYZ comment.');
      const rows=lines.slice(i,i+n).map(line=>line.trim().split(/\s+/));i+=n;
      insist(rows.length===n&&rows.every(r=>r.length===4&&atomicWeight.has(r[0])),'XYZ 缺原子或元素未知。','Incomplete XYZ or unknown element.');
      species.set(name,rows.map(([e,...a])=>[e,...a.map(x=>bounded(x,-1000,1000))]));
    }
  }
  const defined=new Set();
  return text.trim().split(/\r\n?|\n/).filter(l=>l.trim()&&!l.trim().startsWith('#')).map(row=>{
    const [name,charge,c,...rest]=row.trim().split(/[\s,]+/);
    insist(!defined.has(name)&&!rest.length&&(species.has(name)||atomicWeight.has(name)),
      '请核对组分名称、XYZ 及列数。','Check species names, templates and column count.');
    defined.add(name);
    const src=species.get(name)??[[name,0,0,0]],center=scale(src.reduce((s,a)=>add(s,a.slice(1)),[0,0,0]),1/src.length);
    const atoms=src.map(([element,...v])=>({element,position:sub(v,center)}));
    for(let i=0;i<atoms.length;i++)for(let j=0;j<i;j++)
      insist(norm(sub(atoms[i].position,atoms[j].position))>.1,'模板有重合位点。','Coincident template sites.');
    return {name,charge:bounded(charge,-32,32,true),c:c==='*'?null:bounded(c,0,200),atoms};
  });
}
const mass=atoms=>atoms.reduce((s,a)=>s+(a.mass??atomicWeight.get(a.element)),0);
export function solutionPlan(frame,recipe,{density=1,baseCharge=0}={}){
  density=bounded(density,.001,30);baseCharge=bounded(baseCharge,-10000,10000,true);
  insist(frame.pbc?.every(Boolean),'需要全周期晶胞。','Use a fully periodic box.');
  const volume=dot(frame.cell[0],cross(frame.cell[1],frame.cell[2])),factor=volume*perMolarA3;
  const fill=recipe.filter(q=>q.c===null);
  insist(fill.length<=1&&volume>0&&recipe.length,'只可用一个 * 组分按质量补足。','Use at most one density-balancing (*) species.');
  let total=mass(frame.atoms),charge=baseCharge;
  const composition=recipe.map(q=>{
    const count=q.c===null?0:Math.round(q.c*factor),m=mass(q.atoms);
    total+=count*m;charge+=q.charge*count;return {...q,m,count};
  });
  const balance=composition.find(q=>q.c===null);
  if(balance){
    const amount=(density*factor*1000-total)/balance.m;
    insist(amount>=0,'已有组分已超过目标密度。','Existing species exceed the target density.');
    balance.count=Math.round(amount);charge+=balance.count*balance.charge;total+=balance.count*balance.m;
  }
  const n=composition.reduce((s,q)=>s+q.count*q.atoms.length,frame.atoms.length);
  insist(Number.isFinite(total)&&n<=6000&&n>0,'请检查元素质量，整个晶胞最多 6000 个原子。','Check atomic masses and limit the box to 6000 sites.');
  return {density:total/(factor*1000),charge,volume,n,composition:composition.map(q=>({...q,actual:q.count/factor}))};
}
export function packSolution(frame,design,{distance=1.65,seed=7,tries=350}={}){
  let state=bounded(seed,1,2147483646,true);
  const rnd=()=>((state=state*48271%2147483647)-1)/2147483646;
  distance=bounded(distance,.2,10);tries=bounded(tries,1,3000,true);
  const {cell,pbc}=frame,solve=nearestImageSolver(cell,pbc),basis=reciprocal(cell);
  const heights=basis.map(v=>2*Math.PI/norm(v)),sizes=heights.map(h=>Math.max(1,Math.floor(h/distance)));
  const bins=new Map(),atoms=[],groups=[];
  const bin=v=>basis.map((b,k)=>Math.floor(dot(b,v)*sizes[k]/(2*Math.PI)));
  const key=idx=>idx.map((x,k)=>(x%sizes[k]+sizes[k])%sizes[k]).join(',');
  function store(a){
    const id=atoms.length+1,k=key(bin(a.position));
    if(!bins.has(k))bins.set(k,[]);
    bins.get(k).push(a);atoms.push({...a,id});
  }
  let work=0;
  function fits(a){
    const [x,y,z]=bin(a.position),seen=new Set();
    for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
      const tag=key([i,j,k]);if(seen.has(tag))continue;seen.add(tag);
      for(const b of bins.get(tag)||[]){
        insist(++work<4000000,'装填尝试过多，请降低密度或修改间距。','Packing budget reached. Lower the density or adjust the clearance.');
        if(!(solve(sub(a.position,b.position))?.length>=distance))return false;
      }
    }
    return true;
  }
  frame.atoms.forEach(store);
  let attempts=0;
  for(const q of [...design.composition].sort((a,b)=>b.atoms.length-a.atoms.length)){
    if(!q.count)continue;
    insist(Math.min(...heights)>2*Math.max(...q.atoms.map(a=>norm(a.position)))+distance,
      '分子可能接触自身镜像，请加大晶胞。','Enlarge the cell to separate periodic copies of the molecule.');
    for(let m=0;m<q.count;m++){
      let placed=false;
      for(let a=0;a<tries;a++){
        insist(++attempts<=100000,'超过十万次插入尝试，请减小装填量。','More than 100000 insertion attempts. Reduce packing.');
        const origin=cell.reduce((v,b)=>add(v,scale(b,rnd())),[0,0,0]);
        // Uniform unit quaternion, rotate each molecule as one rigid body.
        const u=rnd(),v=rnd()*2*Math.PI,w=rnd()*2*Math.PI,s=Math.sqrt(1-u);
        const b=[s*Math.sin(v),s*Math.cos(v),Math.sqrt(u)*Math.sin(w)],c=Math.sqrt(u)*Math.cos(w);
        const candidate=q.atoms.map(({element,position:r})=>({element,position:add(origin,add(r,scale(cross(b,add(cross(b,r),scale(r,c))),2)))}));
        if(!candidate.every(fits))continue;
        groups.push({name:q.name,start:atoms.length+1,end:atoms.length+candidate.length});
        candidate.forEach(store);placed=true;break;
      }
      insist(placed,'插入失败 '+q.name+' #'+(m+1)+'，请降低密度或间距。','Insertion failed for '+q.name+' #'+(m+1)+'. Reduce density or clearance.');
    }
  }
  return {frame:{...frame,atoms},groups,attempts};
}
export function solutionDraft(p,result,design){
  insist(design.charge===0,'体系不电中性，请调整配比或电荷。','Adjust charge or stoichiometry to neutralize the box.');
  return framePatch(p,result.frame,{resize:true}).set(only(p,DFT),'CHARGE',0).finish();
}

export function proposeRegions(frame,topology,{centers,radii='3 4 5',whole=true}){
  const n=frame.atoms.length,seeds=indices(centers,n),edges=topology.bonds,adj=Array.from({length:n},()=>[]);
  insist(seeds.length&&seeds.length*n<=5000000&&n===topology.atoms.length&&
    topology.atoms.every((a,i)=>a.id===i+1&&Number.isFinite(a.charge)&&a.mass>0),
    '请检查中心、PSF 顺序、质量和电荷。','Check seed sites, PSF order, masses and charges.');
  const seen=new Set();
  for(const [i,j] of edges){
    const key=Math.min(i,j)+'-'+Math.max(i,j);
    insist(i!==j&&Number.isInteger(i)&&Number.isInteger(j)&&adj[i-1]&&adj[j-1]&&!seen.has(key),
      'PSF 键越界、自连或重复。','Invalid, self or repeated PSF bond.');
    seen.add(key);adj[i-1].push(j-1);adj[j-1].push(i-1);
  }
  const solve=nearestImageSolver(frame.cell,frame.pbc);
  const d=frame.atoms.map(a=>seeds.reduce((m,id)=>Math.min(m,solve(sub(a.position,frame.atoms[id-1].position))?.length??NaN),Infinity));
  insist(d.every(Number.isFinite),'无法可靠计算周期距离。','Could not evaluate periodic distances.');
  const comp=new Int32Array(n).fill(-1);
  for(let i=0;i<n;i++)if(comp[i]<0){
    const queue=[i];comp[i]=i;
    for(const j of queue)for(const k of adj[j])if(comp[k]<0){queue.push(k);comp[k]=i;}
  }
  let previous=new Set();
  return numericList(radii,0,1000,false,20).sort((a,b)=>a-b).map(r=>{
    const raw=d.flatMap((x,i)=>x<=r?[i+1]:[]),joined=new Set(raw.map(i=>comp[i-1]));
    const sites=whole?d.flatMap((_,i)=>joined.has(comp[i])?[i+1]:[]):raw,mask=new Set(sites);
    const cuts=edges.filter(([i,j])=>mask.has(i)!==mask.has(j)).map(([i,j])=>mask.has(i)?[i,j]:[j,i]);
    const added=sites.filter(i=>!previous.has(i));previous=mask;
    const charge=sites.reduce((q,i)=>q+topology.atoms[i-1].charge,0);
    const closest=d.reduce((x,v,i)=>mask.has(i+1)?x:Math.min(x,v),Infinity);
    return {r,raw,sites,added,cuts,charge,closest,components:joined.size,all:sites.length===n};
  });
}
