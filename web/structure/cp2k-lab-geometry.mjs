// Atom indices in the input are one-based. Pick buffers stay zero-based.
import {sub,add,norm,dot,cross,nearestImageSolver} from './periodic-distance.mjs';
import {DFT,SUB,SCF,one,args,value,get,only,child,enabled,sourceGrid,decimal,wrap,
  bounded,plan,insist,lines,literalParts,frameOf,indent,lookup} from './cp2k-lab-source.mjs';

const upper=v=>String(v??'').toUpperCase(),scale=(v,k)=>v.map(x=>x*k);
const which=i=>'XYZ'[i],unitBohr=0.529177210903;
export const atomName=a=>a.label||a.element;
export function indices(items,count=100000) {
  const out=[];
  for (const t of Array.isArray(items)?items:String(items).trim().split(/[\s,]+/).filter(Boolean)) {
    const match=/^(\d+)(?:\.\.(\d+)(?::(\d+))?)?$/.exec(t);
    insist(match,'编号或范围无法识别 '+t,'Invalid index or range '+t);
    const first=+match[1],last=+(match[2]??first),step=+(match[3]??1);
    insist(first>0 && last>=first && last<=count && step>0 && out.length+(last-first)/step<100000,
      '编号越界或范围过长。','Index out of range or range too long.');
    for (let i=first;i<=last;i+=step) out.push(i);
  }
  return out;
}
export function directSites(p) {
  const frame=frameOf(p),coord=only(p,SUB+'/COORD');
  const rows=coord.rows.filter(r=>!['UNIT','SCALED'].includes(r.key));
  insist(rows.length===frame.atoms.length && rows.length>0 && !sourceGrid(p,SUB+'/TOPOLOGY').some(n=>one(n,'COORD_FILE_NAME','COORD_FILE')),
    '需要与原子一一对应的内嵌 COORD。','Inline COORD entries must match all atoms.');
  return {frame,coord,rows};
}
function cloneKind(p,k,tag,element,moment) {
  insist(k.open.name===k.end.name && !p.directives.some(d=>d.file===k.open.name && d.index>=k.open.index && d.index<=k.end.index)
    && !k.children.some(c=>c.key==='BS') && !enabled(one(k,'GHOST')) && !one(k,'ELEC_CONF'),
    '带指令、虚原子或独立电子组态的 KIND 需手工处理。','Review directives, ghosts or explicit electronic configurations manually.');
  const src=lines(p.files.get(k.open.name)),body=[];
  for (let i=k.open.index+1;i<k.end.index;i++) {
    if (!k.rows.some(r=>r.index===i && ['ELEMENT','MAGNETIZATION'].includes(r.key)))
      body.push(src[i].slice(Math.min(indent(src[i]).length,indent(k.open.raw).length+2)));
  }
  return wrap('KIND '+tag,['ELEMENT '+element,...body,'MAGNETIZATION '+moment]);
}
export function spinPair(p,{up,down,moment=1,fm,afm,uniform=false}) {
  const {frame,rows}=directSites(p),n=rows.length;
  const a=indices(up,n),b=indices(down,n),chosen=new Set([...a,...b]);
  insist(a.length && (b.length||uniform) && chosen.size===a.length+b.length,'请选择两组互不重复的位点。','Select two nonempty disjoint site groups.');
  moment=bounded(moment,1e-6,100);
  const dft=only(p,DFT),subsys=only(p,SUB),scf=only(p,SCF);
  insist(!enabled(one(dft,'ROKS')) && !one(dft,'RELAX_MULTIPLICITY'),'请先核对 ROKS 或可变多重度。','Review ROKS or relaxed multiplicity first.');
  const kinds=sourceGrid(p,SUB+'/KIND'),reserved=new Set(kinds.map(k=>upper(k.args[0])));
  insist(reserved.size===kinds.length,'KIND 重名，无法拆分。','Resolve duplicate KIND names before splitting.');
  const assignments=rows.map((row,i)=>{
    const id=i+1,old=row.expanded.split(/\s+/)[0],element=frame.atoms[i].element;
    if (!chosen.has(id)) return {id,row,old,element,tag:old};
    const members=kinds.filter(k=>upper(k.args[0])===upper(old));
    insist(members.length===1 && element!=='X','所选位点缺少唯一 KIND。','Each selected site needs one defined KIND.');
    const sign=b.includes(id)?-1:1,tag=old+'_WB'+(sign>0?'A':'B');
    insist(!reserved.has(upper(tag)) && /^[A-Za-z][A-Za-z0-9_+-]{0,30}$/.test(tag),'新 KIND 与现有名称冲突或过长。','New KIND name collides or is too long.');
    return {id,row,old,element,kind:members[0],tag,sign};
  });
  function build(flip,mult) {
    const op=plan(p).set(dft,'UKS','TRUE',['LSD','UNRESTRICTED_KOHN_SHAM']).set(dft,'MULTIPLICITY',bounded(mult,1,10001,true));
    op.set(scf,'SCF_GUESS','ATOMIC');
    const done=new Set();
    for (const {row,tag,sign,kind,element} of assignments) if (sign) {
      const literal=literalParts(row);
      insist(literal,'位点由变量生成，请先局部化。','Localize variable-defined sites first.');
      op.line(row,literal.prefix+tag+literal.space+literal.text+literal.tail);
      if (!done.has(tag)) op.append(subsys,cloneKind(p,kind,tag,element,(flip?sign:1)*moment));
      done.add(tag);
    }
    for (const k of kinds) if (!assignments.some(a=>upper(a.tag)===upper(k.args[0])) && assignments.some(a=>a.kind===k))
      op.subtree(k,[]);
    const print=child(dft,'PRINT');
    if (print) op.group(print,'MULLIKEN',wrap('MULLIKEN ON',['FILENAME __STD_OUT__']));
    else op.append(dft,wrap('PRINT',wrap('MULLIKEN ON',['FILENAME __STD_OUT__'])));
    return op.finish();
  }
  return {fm:build(false,fm),afm:build(true,afm),assignments,moment,frame};
}
export function spinEvidence(pair,run,mode='afm',epsilon=1e-4) {
  const spins=run?.mulliken??run?.hirshfeld;
  // CP2K prints the initial positions to six decimals and cell vectors to three.
  // Multi-step output may pair a final spin with a different geometry.
  const near=(a,b,tol)=>a?.length===3 && b?.length===3 && a.every((v,j)=>Number.isFinite(v) && Math.abs(v-b[j])<=tol);
  if (!run?.ok || !run.single || spins?.length!==pair.assignments.length || run.geometry?.length!==spins.length ||
      run.cell?.length!==3 || !run.cell.every((v,i)=>near(v,pair.frame.cell[i],5.01e-4)) ||
      !spins.every((v,i)=>{
        const a=run.geometry[i],{element,tag}=pair.assignments[i];
        return v.id===i+1 && a.id===v.id && Number.isFinite(v.value) &&
          [a.element,v.element].every(k=>[element,tag].some(label=>upper(label)===upper(k))) &&
          near(a.position,pair.frame.atoms[i].position,5.1e-7);
      })) return [];
  return pair.assignments.filter(a=>a.sign).map(a=>{
    const initial=pair.moment*(mode==='fm'?1:a.sign),final=spins[a.id-1].value;
    return {id:a.id,initial,final,state:Math.abs(final)<epsilon?'small':initial*final<0?'flipped':'same'};
  });
}

export function reciprocal(cell) {
  const det=cell?.length===3?dot(cell[0],cross(cell[1],cell[2])):0;
  insist(Number.isFinite(det) && Math.abs(det)>1e-9,'晶胞缺失或退化。','Missing or singular cell.');
  return cell.map((_,i)=>scale(cross(cell[(i+1)%3],cell[(i+2)%3]),2*Math.PI/det));
}
export function kGrid(frame,spacing,gamma=false) {
  spacing=bounded(spacing,1e-6,100);
  const b=reciprocal(frame.cell);
  return b.map((v,i)=>{
    const length=norm(v),exact=length/spacing,periodic=frame.pbc?.[i]===true;
    const count=periodic?Math.max(1,Math.ceil(exact-1e-12*Math.max(exact,1))):1;
    return {axis:which(i),periodic,length,exact,count,actual:length/count,offset:!gamma && count%2===0?0.5:0,vector:v};
  });
}
export function kDraft(p,grid,gamma=false) {
  const dft=only(p,DFT);
  insist(!gamma || !!lookup(p.schema,DFT+'/KPOINTS','GAMMA_CENTERED'),'当前参数表未确认 GAMMA_CENTERED。','GAMMA_CENTERED is unavailable in this schema.');
  const mesh=grid.map(r=>bounded(r.count,1,999,true)).join(' ');
  const body=wrap('KPOINTS',['SCHEME MONKHORST-PACK '+mesh,...(gamma?['GAMMA_CENTERED TRUE']:[])]);
  return plan(p).group(dft,'KPOINTS',body).finish();
}

// Cut the periodic coordinate at the largest empty interval. Compare opposite
// surfaces with the nearest in-plane image, even for skewed cells.
export function slabGeometry(frame,i) {
  i=bounded(i,0,2,true);
  const b=reciprocal(frame.cell)[i],height=2*Math.PI/norm(b),normal=scale(b,1/norm(b));
  const sites=frame.atoms.map((a,j)=>{
    const t=dot(normal,a.position)/height;
    return {id:j+1,z:t-Math.floor(t),position:a.position,t};
  }).sort((a,b)=>a.z-b.z);
  insist(sites.length>0 && sites.length<=1500,'请使用 1–1500 原子的晶胞进行逐对间距核对。','Use a 1–1500 atom cell for all-pairs gap analysis.');
  let gap=-1,start=0;
  for (const [j,x] of sites.entries()) {
    const next=sites[(j+1)%sites.length],distance=(next.z-x.z+(j+1===sites.length?1:0))*height;
    if (distance>gap) {start=next.z;gap=distance;}
  }
  const periodic=frame.pbc.map((p,j)=>p && i!==j),solve=nearestImageSolver(frame.cell,periodic);
  const folded=sites.map(a=>({...a,p:add(a.position,scale(frame.cell[i],a.z-a.t+(a.z<start?1:0)))}));
  let nearest;
  for (const from of folded) for (const to of folded) {
    const img=solve(sub(add(to.p,frame.cell[i]),from.p));
    insist(img,'无法定位最近镜像。','Cannot determine the nearest image.');
    if (!nearest || img.length<nearest.distance) {
      nearest={a:from.id,b:to.id,distance:img.length,from:from.position,to:add(from.position,img.delta),shift:img.shift};
    }
  }
  return {axis:which(i),height,normal,gap,nearest,folded};
}
export function periodicReview(p,i) {
  const f=frameOf(p),c=only(p,SUB+'/CELL'),d=only(p,DFT),poisson=child(d,'POISSON');
  const cell=one(c,'PERIODIC'),ps=one(poisson,'PERIODIC'),method=one(poisson,'PSOLVER','POISSON_SOLVER');
  const geometric=upper(get(c,'PERIODIC')??'XYZ'),electric=upper(get(poisson,'PERIODIC')??lookup(p.schema,DFT+'/POISSON','PERIODIC')?.defaultValue);
  return {frame:f,geometric,electric,cell:cell??c.open,ps:ps??poisson?.open??d.open,method,
    mismatches:electric?[0,1,2].map(which).filter(a=>geometric.includes(a)!==electric.includes(a)):[],...slabGeometry(f,i)};
}

export function atomMapping(oldFrame,newFrame,tol=1e-5) {
  tol=bounded(tol,1e-10,1);
  const a=oldFrame.atoms,b=newFrame.atoms;
  if (!a.length || a.length!==b.length) return {state:'count',pairs:[]};
  insist(a.length<=2000,'仅对至多 2000 个位点进行逐对映射。','All-pairs mapping is limited to 2000 sites.');
  const solve=nearestImageSolver(oldFrame.cell,oldFrame.pbc);
  const pairs=a.map((v,i)=>{
    const choices=[];
    for(const [j,w] of b.entries()) {
      if(upper(v.element)!==upper(w.element)) continue;
      const distance=solve(sub(v.position,w.position))?.length;
      if (distance<=tol) choices.push({id:j+1,distance});
    }
    return {old:i+1,element:v.element,choices,id:choices.length===1?choices[0].id:null};
  });
  return {pairs,state:pairs.some(r=>!r.choices.length)?'missing':
    new Set(pairs.map(r=>r.id)).size!==pairs.length || pairs.some(r=>!r.id)?'ambiguous':'unique'};
}
export function mappedReferences(p,mapping) {
  const refs=[],count=mapping.pairs.length;
  // A point or molecule-relative index is not necessarily an atom in COORD.
  const relative=sourceGrid(p,'MOTION/CONSTRAINT/COLLECTIVE').some(n=>!enabled(one(n,'INTERMOLECULAR')) ||
    one(n,'MOLECULE','MOLNAME','SEGNAME'));
  for (const n of p.sections) {
    if (['EXT_RESTART','VELOCITY','SHELL_COORD','SHELL_VELOCITY','SHELL_VEL','SHELL','POINT'].includes(n.key) ||
        n.path===SUB+'/TOPOLOGY' && (one(n,'CONN_FILE_NAME') || n.rows.some(r=>
          ['CONN_FILE_FORMAT','CONNECTIVITY'].includes(r.key) && upper(value(r))!=='OFF')) ||
        n.path==='MOTION/CONSTRAINT/FIXED_ATOMS' && one(n,'MOLNAME','SEGNAME','PROTEIN','QM_SUBSYS','MM_SUBSYS'))
      refs.push({row:n.open,route:n.route,state:'review'});
  }
  for (const n of p.sections) for (const row of n.rows) {
    const key=row.key;
    const allowed=key==='LIST' && ['MOTION/CONSTRAINT/FIXED_ATOMS',DFT+'/PRINT/PDOS/LDOS','FORCE_EVAL/BSSE/FRAGMENT'].includes(n.path) ||
      !relative && n.parent?.path===SUB+'/COLVAR' && !n.children.length && ['ATOMS','POINTS'].includes(key) ||
      n.path==='FORCE_EVAL/QMMM/QM_KIND' && key==='MM_INDEX' ||
      n.path==='FORCE_EVAL/QMMM/LINK' && ['MM_INDEX','QM_INDEX'].includes(key);
    const unknown=!allowed && (/^(?:ATOMS?|ATOM_LIST|ATOMS_FROM|ATOMS_TO|POINTS|FRAG_RANGE|QM_INDEX|QM_KIND_INDEX|MM_INDEX|MM_SUBSYS|QM_SUBSYS|ATOM_INDEX|LIST_OF_ATOMS)$/.test(key) ||
      key==='LIST' && !n.path.includes('/DFT/XC/'));
    if (!allowed && !unknown) continue;
    const item={row,route:n.route,state:'review'};
    if(allowed && mapping.state==='unique') {
      try {
        item.old=indices(args(row),count);item.next=item.old.map(id=>mapping.pairs[id-1].id);
        if (item.old.length && new Set(item.old).size===item.old.length && literalParts(row)) item.state='mapped';
      } catch {item.state='invalid';}
    }
    refs.push(item);
  }
  return refs;
}
export function orderDraft(p,newFrame,tol=1e-5) {
  const {frame,rows}=directSites(p),mapping=atomMapping(frame,newFrame,tol),refs=mappedReferences(p,mapping);
  if (mapping.state!=='unique' || refs.some(r=>r.state!=='mapped') || rows.some(r=>!literalParts(r))) return {mapping,refs};
  const op=plan(p);
  for (const r of refs) if(r.next.some((id,i)=>id!==r.old[i])) op.value(r.row,r.next.join(' '));
  for (const {id,old} of mapping.pairs) if (id!==old) op.line(rows[id-1],rows[old-1].raw);
  return {mapping,refs,files:op.finish()};
}
export function fixedSites(p,n) {
  const axes=Array.from({length:n},()=>new Set()),uncertain=[];
  for(const section of sourceGrid(p,'MOTION/CONSTRAINT/FIXED_ATOMS')) {
    const mask=upper(get(section,'COMPONENTS_TO_FIX')??'XYZ');
    if(enabled(child(section,'RESTRAINT')) || section.rows.some(r=>!['LIST','COMPONENTS_TO_FIX'].includes(r.key)) || !/^[XYZ]+$/.test(mask)) {
      uncertain.push(section.open);continue;
    }
    for(const row of section.rows.filter(r=>r.key==='LIST')) for(const id of indices(args(row),n))
      for (const axis of mask) axes[id-1].add(axis);
  }
  return {axes:axes.map(set=>[...set].sort().join('')),uncertain};
}
const collective='MOTION/CONSTRAINT/COLLECTIVE';
function collectiveIssues(n,total) {
  const rows=n.rows.filter(r=>r.key==='COLVAR'),index=decimal(get(n,'COLVAR'));
  const issues=[],scope=n.rows.filter(r=>['MOLECULE','MOLNAME','SEGNAME'].includes(r.key));
  if(rows.length!==1 || args(rows[0]).length!==1 || !Number.isSafeInteger(index) || index<1 || index>total)
    issues.push({code:'cv-index',row:rows.at(-1)??n.open,detail:'COLVAR '+(get(n,'COLVAR')??'—')+' / '+total});
  const inter=enabled(one(n,'INTERMOLECULAR'));
  if(inter?scope.length!==0:scope.length!==1 || args(scope[0]).length!==1)
    issues.push({code:'cv-scope',row:scope.at(-1)??one(n,'INTERMOLECULAR')??n.open,
      detail:'INTERMOLECULAR '+(inter?'TRUE':'FALSE')+' · MOLECULE / MOLNAME'});
  return issues;
}
export function collectiveChecks(p) {
  const total=sourceGrid(p,SUB+'/COLVAR').length;
  return sourceGrid(p,collective).flatMap(n=>collectiveIssues(n,total));
}
export function constraintReview(p) {
  const frame=frameOf(p),fixed=fixedSites(p,frame.atoms.length),vars=sourceGrid(p,SUB+'/COLVAR');
  const run=upper(get(only(p,'GLOBAL'),'RUN_TYPE')),md=only(p,'MOTION/MD',true),cell=only(p,'MOTION/CELL_OPT',true);
  const changes=run==='CELL_OPT' || run==='MD' && /NPT|NPH|NPE/.test(upper(get(md,'ENSEMBLE')));
  const active=['CELL_OPT','GEO_OPT','MD'].includes(run);
  const mask=upper(get(cell,'CONSTRAINT')??'NONE');
  const components=[...'XYZ'].map(axis=>({axis,state:!active?'review':!changes?'fixed':
    run!=='CELL_OPT'||!['NONE','X','Y','Z','XY','XZ','YZ'].includes(mask)?'review':mask.includes(axis)?'fixed':'possible'}));
  const kept=['KEEP_ANGLES','KEEP_VOLUME','KEEP_SYMMETRY','KEEP_SPACE_GROUP'].filter(k=>enabled(one(cell,k)));
  const solve=nearestImageSolver(frame.cell,frame.pbc);
  const rows=sourceGrid(p,collective).map(n=>{
    const issues=collectiveIssues(n,vars.length),cv=vars[decimal(get(n,'COLVAR'))-1],d=child(cv,'DISTANCE'),row=one(n,'TARGET'),spec=args(row);
    const units=spec.length===1?'[BOHR]':upper(spec[0]),factor={'[BOHR]':unitBohr,'[ANGSTROM]':1,'[NM]':10}[units];
    const target=decimal(spec.at(-1))*factor;
    const pair=one(d,'ATOMS','POINTS'),ids=args(pair).map(decimal);
    const report={row:row??n.open,pair,ids,target,state:'review',issues};
    if (issues.length || !enabled(one(n,'INTERMOLECULAR')) || d?.children.length || cv?.children.length!==1 ||
        ids.length!==2 || ids[0]===ids[1] || ids.some(i=>!Number.isInteger(i)||!frame.atoms[i-1]) ||
        upper(get(d,'AXIS')??'XYZ')!=='XYZ' || enabled(one(d,'SIGN'))) return report;
    const [a,b]=ids.map(i=>frame.atoms[i-1]),img=solve(sub(b.position,a.position));
    if(!img || !Number.isFinite(img.length))return report;
    report.current=img.length;
    report.vector={from:a.position,to:add(a.position,img.delta)};
    if (!active || changes || !Number.isFinite(target) || target<0 || spec.length>2 || fixed.uncertain.length ||
      enabled(child(n,'RESTRAINT')) || one(n,'TARGET_GROWTH','TARGET_LIMIT','EXCLUDE_QM','EXCLUDE_MM') ||
      !ids.every(id=>fixed.axes[id-1]==='XYZ')) return report;
    report.state=Math.abs(target-report.current)>1e-6?'unreachable':'satisfied';
    return report;
  });
  return {frame,fixed,active,changes,run,cell,rows,components,kept};
}
