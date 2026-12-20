import {prepareCp2kNeb} from './cp2k-neb.mjs';
import {cp2kMeasure,colvarTypes} from './cp2k-workflows.mjs';
import {sub,dot,nearestImageSolver} from './periodic-distance.mjs';
import {DFT,SUB,one,enabled,args,get,only,child,sourceGrid,decimal,wrap,plan,insist,lines,
  bounded,frameOf,cleanToken} from './cp2k-lab-source.mjs';
import {atomName,indices,fixedSites,reciprocal,collectiveChecks} from './cp2k-lab-geometry.mjs';
import {xyzFrames} from './cp2k-lab-target.mjs';

export function frameText(frame) {
  return frame.atoms.length+'\nCoordinates [angstrom]\n'+frame.atoms.map(a=>atomName(a)+' '+a.position.join(' ')).join('\n')+'\n';
}
export function framesFromText(frame,text) {
  const frames=xyzFrames(text),nonempty=lines(text).filter(r=>r.trim()).length;
  insist(frames.length && frames.reduce((n,f)=>n+1+Number(!!f.comment.trim())+f.atoms.length,0)===nonempty,
    '请提供完整 XYZ，坐标用 Å。','Supply complete XYZ frames in Å.');
  const map=new Map(frame.atoms.map(a=>[atomName(a),a.element]));
  return frames.map(f=>({...frame,explicitIds:false,atoms:f.atoms.map((a,i)=>({
    id:i+1,position:a.position,element:map.get(a.element)??a.element,...(map.get(a.element) && {label:a.element})}))}));
}
export function inspectPath(p,end,{images=7,minimumImage=true,confirmOrder=false,radius=0.7,waypoints=[]}={}) {
  const frame=frameOf(p),count=bounded(images,3,32,true),anchors=[frame,...waypoints,end];
  radius=bounded(radius,1e-7,1000);
  insist(anchors.length<=count,'图像总数小于路径节点数。','More anchors than images.');
  insist(frame.atoms.length<=750,'逐图两两核对限 750 个原子。','Limit paths to 750 sites for all-pairs checks.');
  const fixed=fixedSites(p,frame.atoms.length),b=reciprocal(frame.cell),solve=nearestImageSolver(frame.cell,frame.pbc);
  const frames=[],crossings=[];
  for(let i=1;i<anchors.length;i++) {
    const step=Math.round(i*(count-1)/(anchors.length-1))-Math.round((i-1)*(count-1)/(anchors.length-1));
    const seg=prepareCp2kNeb(anchors[i-1],anchors[i],{images:Math.max(step+1,3),minimumImage,confirmOrder});
    for (const [id,shift] of seg.shifted.entries()) if(shift.some(Boolean)) crossings.push({segment:i,id:id+1,shift});
    for(let j=0;j<step;j++) frames.push(j?seg.frameAt(j):anchors[i-1]);
  }
  frames.push(end);
  const rows=frames.map((f,index)=>{
    let nearest,collisions=0;
    const forbidden=[],pairs=[];
    for(const [i,a] of f.atoms.entries()) {
      const point=sub(a.position,frame.atoms[i].position);
      const shift=minimumImage?solve(point)?.delta:point;
      insist(shift,'无法计算周期位移。','Cannot compute periodic displacement.');
      const mask=Array.from(fixed.axes[i]).filter(axis=>Math.abs(dot(shift,b['XYZ'.indexOf(axis)]))>1e-7).join('');
      if (mask) forbidden.push({id:i+1,mask});
      for(let j=0;j<i;j++) {
        const img=solve(sub(a.position,f.atoms[j].position));
        insist(img,'无法计算图像间距。','Cannot measure this image.');
        const pair={ids:[j+1,i+1],length:img.length,shift:img.shift};
        if (!nearest || img.length<nearest.length) nearest=pair;
        if (img.length<radius) {collisions++;if (pairs.length<100) pairs.push(pair);}
      }
    }
    return {index,nearest,collisions,pairs,forbidden};
  });
  return {frames,rows,crossings,fixed,radius,blocked:fixed.uncertain.length>0 || rows.some(r=>r.forbidden.length || r.collisions)};
}
export function pathDraft(p,review,spring=0.02,processors=1,maxSteps='') {
  insist(!review.blocked,'请先处理碰撞、冻结位点或未确认的约束。','Resolve collisions, frozen sites and uncertain constraints first.');
  const op=plan(p).set(only(p,'GLOBAL'),'RUN_TYPE','BAND'),motion=only(p,'MOTION',true);
  insist(!child(p.root,'EXT_RESTART') && !child(motion,'FREE_ENERGY'),'请先核对重启或偏置设置。','Review restart and bias settings first.');
  const paths=[];
  for(const [i,f] of review.frames.entries()) {
    const name='wb-replica-'+String(i+1).padStart(2,'0')+'.xyz';
    op.create(name,frameText(f));
    paths.push(...wrap('REPLICA',['COORD_FILE_NAME '+name]));
  }
  const optimize=['OPTIMIZE_END_POINTS FALSE'];
  if(String(maxSteps).trim()) optimize.push('OPT_TYPE DIIS',...wrap('DIIS',['MAX_STEPS '+bounded(maxSteps,1,100000,true)]));
  const band=wrap('BAND',['BAND_TYPE CI-NEB','NUMBER_OF_REPLICA '+review.frames.length,
    'NPROC_REP '+bounded(processors,1,4096,true),'K_SPRING '+bounded(spring,1e-12,1e6),
    'ALIGN_FRAMES FALSE','ROTATE_FRAMES FALSE',...paths,...wrap('OPTIMIZE_BAND',optimize),...wrap('ENERGY ON',[])]);
  if (!motion) op.append(p.root,wrap('MOTION',band));
  else {
    for (const key of ['MD','GEO_OPT','CELL_OPT']) op.group(motion,key);
    op.group(motion,'BAND',band);
  }
  return op.finish();
}

const circular=x=>((x+180)%360+360)%360-180;
export const cvDelta=(a,b,periodic)=>periodic?circular(b-a):b-a;
export const cvFactor=type=>type==='DISTANCE'?1/0.529177210903:Math.PI/180;
export function cvDefinitions(p) {
  return sourceGrid(p,SUB+'/COLVAR').map((n,i)=>{
    const section=n.children.find(c=>Object.hasOwn(colvarTypes,c.key)),type=section?.key;
    const simple=n.children.length===1 && section && !section.children.length &&
      section.rows.length===1 && one(section,'ATOMS') && !n.rows.length;
    return {id:i+1,type,ids:args(one(section,'ATOMS')).map(decimal),row:n.open,simple:!!simple};
  });
}
export function sampling(p,{cv=0,type='DISTANCE',sites,start,end,count=5,width=0.1,
  kind='umbrella',k=0.1,height=0.001,every=30}) {
  const frame=frameOf(p),cvs=cvDefinitions(p),m=only(p,'MOTION');
  insist(only(p,'MOTION/MD') && get(only(p,'GLOBAL'),'RUN_TYPE')?.toUpperCase()==='MD','请选择 MD 输入。','Select an MD input.');
  insist(!child(m,'FREE_ENERGY'),'请先核对已有的 FREE_ENERGY 偏置。','Review the existing FREE_ENERGY bias first.');
  cv=bounded(cv,0,cvs.length,true);
  if(cv) {
    insist(cvs[cv-1].simple,'该变量含额外选项，无法按简单几何量复算。','Additional options prevent a simple geometric CV check.');
    type=cvs[cv-1].type;
  }
  const ids=cv?cvs[cv-1].ids:indices(sites,frame.atoms.length);
  insist(Object.hasOwn(colvarTypes,type) && ids.length===colvarTypes[type],'仅支持明确的距离、角度或二面角。','Use a distance, angle or torsion with explicit sites.');
  insist(ids.every(i=>Number.isInteger(i) && frame.atoms[i-1]) && new Set(ids).size===ids.length,
    '请选择不同的有效原子。','Choose distinct valid sites.');
  const current=cp2kMeasure(frame,type,ids.map(i=>i-1)),factor=cvFactor(type),periodic=type==='TORSION';
  const id=cv||cvs.length+1,unit=type==='DISTANCE'?'Å':'°';
  insist(!collectiveChecks(p).length,'先核对现有约束的变量编号和作用范围。','Review existing COLVAR indices and constraint scopes first.');
  insist(!sourceGrid(p,'MOTION/CONSTRAINT/COLLECTIVE').some(n=>+get(n,'COLVAR')===id),
    '该变量已有约束，请先复核。','This variable is already constrained.');
  insist(['meta','umbrella'].includes(kind),'未知偏置。','Unknown sampling mode.');
  width=bounded(width,1e-9,type==='DISTANCE'?1e4:180);
  count=bounded(count,1,64,true);
  const limit=v=>type==='DISTANCE'?bounded(v,1e-7,1e5):bounded(v,periodic?-180:0,180);
  if(kind==='meta'){start=current;end=current;count=1;}
  else{start=limit(start);end=limit(end);}
  const delta=cvDelta(start,end,periodic);
  insist(count===1 || Math.abs(delta)>1e-10,'请使用不同的窗口中心。','Use distinct window centers.');
  const centers=Array.from({length:count},(_,i)=>{
    const x=start+delta*i/Math.max(1,count-1);
    return {x,target:periodic?circular(x):x,width};
  });
  function draft(center) {
    const op=plan(p);
    if (!cv) op.append(only(p,SUB),wrap('COLVAR',wrap(type,['ATOMS '+ids.join(' ')])));
    if(kind==='meta') {
      const mv=wrap('METAVAR',['COLVAR '+id,'SCALE '+width*factor]);
      op.append(m,wrap('FREE_ENERGY',wrap('METADYN',['DO_HILLS TRUE','NT_HILLS '+bounded(every,1,1e8,true),
        'WW [hartree] '+bounded(height,1e-14,100),...mv,...wrap('PRINT',wrap('COLVAR ON',['FILENAME =cv.dat',...wrap('EACH',['MD 1'])]))])));
    } else {
      const term=wrap('COLLECTIVE',['INTERMOLECULAR TRUE','COLVAR '+id,'TARGET '+center.target*factor,
        ...wrap('RESTRAINT',['K '+bounded(k,1e-12,1e8)])]);
      const con=child(m,'CONSTRAINT');
      if(con) op.append(con,term);else op.append(m,wrap('CONSTRAINT',term));
    }
    return op.finish();
  }
  return {frame,current,id,type,kind,ids,unit,periodic,delta,centers,width,k:decimal(k),height:decimal(height),factor,files:(kind==='meta'?[centers[0]]:centers).map(draft)};
}
export function histograms(design,samples,bins=48) {
  bins=bounded(bins,4,240,true);
  const centers=design.centers,n=design.kind==='meta'?1:centers.length;
  const data=Array.from({length:n},(_,i)=>(samples[i]??[]).map(decimal));
  let min=Infinity,max=-Infinity;
  for (const points of data) for(const val of points) {
    insist(Number.isFinite(val),'采样值不是有限数。','Invalid sample.');
    min=Math.min(min,val);max=Math.max(max,val);
  }
  if(design.periodic) {min=-180;max=180;}
  else if(min===Infinity) {min=0;max=1;}
  else if(max===min) {min-=0.5;max+=0.5;}
  const rows=data.map(values=>{
    const hist=new Array(bins).fill(0);
    for(const v of values) hist[Math.min(bins-1,Math.floor(((design.periodic?circular(v):v)-min)/(max-min)*bins))]++;
    return {count:values.length,hist};
  });
  const overlaps=rows.slice(1).map(({hist,count},i)=>count && rows[i].count?
    hist.reduce((s,v,j)=>s+Math.min(v/count,rows[i].hist[j]/rows[i].count),0):null);
  return {min,max,rows,overlaps};
}
export function sampleTrajectory(design,text) {
  const source=design.frame;
  return framesFromText(source,text).map((f,i)=>{
    insist(source.atoms.length===f.atoms.length && f.atoms.every((a,j)=>{
      const expected=source.atoms[j];
      return upper(atomName(a))===upper(atomName(expected)) || upper(atomName(a))===upper(expected.element);
    }),'第 '+(i+1)+' 帧原子数、顺序或标签与输入不符。','Site count, order or labels differ at frame '+(i+1)+'.');
    return cp2kMeasure(f,design.type,design.ids.map(i=>i-1));
  });
}

// PSF topology provides the force-field ordering, type, charge and connectivity.
// Plain XYZ alone supplies none of these. Reject partial and ambiguous imports.
export function topologyFromPsf(text) {
  const src=lines(text),a=src.findIndex(line=>/^\s*\d+\s+!NATOM\b/i.test(line));
  const b=src.findIndex(line=>/^\s*\d+\s+!NBOND\b/i.test(line));
  insist(src.filter(line=>/^\s*\d+\s+!(?:NATOM|NBOND)\b/i.test(line)).length===2,
    '拓扑段缺失或重复。','Missing or repeated topology section.');
  insist(a>=0 && b>a,'PSF 需要 NATOM 和 NBOND 两段。','PSF requires NATOM and NBOND sections.');
  const count=bounded(src[a].trim().split(/\s+/)[0],1,100000,true);
  const bondCount=bounded(src[b].trim().split(/\s+/)[0],0,1000000,true);
  const atoms=src.slice(a+1,b).map(l=>l.trim()).filter(Boolean).map(line=>{
    const f=line.split(/\s+/);
    return {id:decimal(f[0]),name:f[4],type:f[5],charge:decimal(f[6]),mass:decimal(f[7])};
  });
  const fields=[];
  for (const line of src.slice(b+1)) {
    if (line.includes('!')) break;
    if (line.trim()) fields.push(...line.trim().split(/\s+/).map(decimal));
  }
  insist(atoms.length===count && fields.length===2*bondCount,'拓扑记录数与声明不一致。','Topology counts do not match the declared totals.');
  return {atoms,bonds:Array.from({length:bondCount},(_,i)=>[fields[2*i],fields[2*i+1]])};
}
const upper=v=>String(v??'').toUpperCase();
export function regionReview(p,{topology,sites,qmCharge,confirm=false,linkKind,psf,parameter,confirmTypes=false,
  coupling='GAUSS',geep=6,gmax=25}) {
  const frame=frameOf(p),n=frame.atoms.length,selected=indices(sites,n),qm=new Set(selected),issues=new Set();
  const region=only(p,'FORCE_EVAL/QMMM',true),kinds=sourceGrid(p,SUB+'/KIND');
  const atoms=topology?.atoms??[],bonds=topology?.bonds??[],pairs=new Set(),links=[],groups=new Map();
  if (!qm.size || qm.size>=n) issues.add('partition');
  if (selected.length!==qm.size) issues.add('duplicate');
  if (atoms.length!==n || !Array.isArray(topology?.bonds)) issues.add('topology');
  let charge=0,removed=0;
  for(const [i,a] of atoms.entries()) {
    if (a.id!==i+1 || !a.type || !a.name || !(a.mass>0 && Number.isFinite(a.mass))) issues.add('order');
    const v=decimal(a.charge);
    if(!Number.isFinite(v)) issues.add('charges');
    charge+=v;
    const label=atomName(frame.atoms[i]??{});
    if (upper(a.name)!==upper(label) && upper(a.type)!==upper(label) && !confirmTypes) issues.add('types');
    if (qm.has(i+1)) {
      removed+=v;
      if(!groups.has(label)) groups.set(label,[]);
      groups.get(label).push(i+1);
    }
  }
  for(const bond of bonds) {
    if (bond.length!==2 || bond[0]===bond[1] || !bond.every(i=>Number.isSafeInteger(i) && frame.atoms[i-1])) {issues.add('bond');continue;}
    const [a,b]=bond,key=a<b?a+'-'+b:b+'-'+a;
    if (pairs.has(key)) issues.add('duplicate');
    pairs.add(key);
    if (qm.has(a)!==qm.has(b)) links.push(qm.has(a)?[a,b]:[b,a]);
  }
  const priorQM=new Set();
  for(const node of region?.children.filter(n=>n.key==='QM_KIND')??[]) {
    for (const row of node.rows.filter(r=>['MM_INDEX','MM_INDEXES','MM_INDICES'].includes(r.key))) {
      const list=indices(args(row),n);
      for (const id of list) {
        if(priorQM.has(id))issues.add('duplicate-qm');
        priorQM.add(id);
      }
    }
  }
  const existing=region?.children.filter(n=>n.key==='LINK').map(n=>[+get(n,'QM_INDEX','QM'),+get(n,'MM_INDEX','MM')])??[];
  const missing=links.filter(pair=>!existing.some(other=>pair.join()===other.join()));
  const obsolete=existing.filter(pair=>!links.some(other=>pair.join()===other.join()));
  if (new Set(existing.map(a=>a.join())).size!==existing.length) issues.add('duplicate-link');
  const known=new Set(kinds.map(k=>upper(k.args[0])));
  if (links.length && (!linkKind || !known.has(upper(linkKind)))) issues.add('link-kind');
  if ([...groups.keys()].some(tag=>!known.has(upper(tag)))) issues.add('qm-kind');
  if(!Number.isSafeInteger(decimal(qmCharge))) issues.add('qm-charge');
  if (upper(psf)===upper(parameter) || ![psf,parameter].every(s=>cleanToken(s) && !s.includes('/') && !/[()*]/.test(s))) issues.add('files');
  // PSF IDs alone do not determine the electrostatics. Do not impose a
  // periodic Ewald grid on isolated molecules or silently override user
  // accuracy choices in a pre-existing embedding.
  const dft=only(p,DFT),force=only(p,'FORCE_EVAL'),sub=only(p,SUB),top=child(sub,'TOPOLOGY');
  const mm=only(p,'FORCE_EVAL/MM',true),poisson=child(mm,'POISSON'),ewald=child(poisson,'EWALD');
  const grid=only(p,DFT+'/MGRID',true),commensurate=one(grid,'COMMENSURATE');
  const qs=upper(get(child(dft,'QS'),'METHOD')||'GPW');
  const mode=region ? upper(get(region,'E_COUPL','E_COUPLING')||'NONE') : upper(coupling);
  const gauss=mode==='GAUSS',gpw=['GPW','GAPW','GAPW_XC'].includes(qs);
  if(!region && (!['NONE','GAUSS'].includes(mode) || gauss && !gpw)) issues.add('coupling');
  if(region && (gpw && mode==='COULOMB' || qs==='DFTB' && gauss)) issues.add('coupling');
  if(gauss && commensurate && !enabled(commensurate)) issues.add('grid-conflict');
  const useLib=decimal(region?get(region,'USE_GEEP_LIB'):geep);
  if(gauss && !one(region,'MM_POTENTIAL_FILE_NAME','MM_POTENTIAL_FILENAME') &&
      !(Number.isInteger(useLib) && useLib>=2 && useLib<=15)) issues.add('geep');
  const axes=frame.pbc.map((v,i)=>v?'XYZ'[i]:'').join('')||'NONE';
  const periodic=axes==='XYZ',mesh=decimal(gmax);
  if(!poisson && !periodic && axes!=='NONE') issues.add('mm-partial');
  if(!poisson && periodic && !(Number.isInteger(mesh) && mesh>=1 && mesh<=4096)) issues.add('mm-grid');
  if(poisson) {
    const method=upper(get(ewald,'EWALD_TYPE')||'EWALD');
    if(upper(get(poisson,'PERIODIC')||'XYZ')!==axes || (axes==='NONE' && method!=='NONE')) issues.add('mm-period');
    if(method!=='NONE' && !one(ewald,'GMAX')) issues.add('mm-grid');
  }
  if(kinds.length!==known.size) issues.add('duplicate-kind');
  if(region?.children.some(node=>node.key==='LINK' && (node.children.length ||
      node.rows.some(r=>!['QM_INDEX','QM','MM_INDEX','MM','QM_KIND','LINK_TYPE'].includes(r.key)) ||
      upper(get(node,'LINK_TYPE')||'IMOMM')!=='IMOMM'))) issues.add('custom-link');
  if (!confirm) issues.add('review');
  const report={frame,selected,links,groups,priorQM,issues:[...issues],missing,obsolete,charge,removed,mm:charge-removed,
    total:charge-removed+decimal(qmCharge),existing,mode,axes,hasPoisson:!!poisson,hasRegion:!!region};
  if (issues.size) return report;
  const body=[];
  for (const [label,list] of groups) body.push(...wrap('QM_KIND '+label,['MM_INDEX '+list.join(' ')]));
  for(const [q,m] of links) body.push(...wrap('LINK',['QM_INDEX '+q,'MM_INDEX '+m,'QM_KIND '+linkKind,'LINK_TYPE IMOMM']));
  const op=plan(p);
  if(gauss && !commensurate) {
    if(grid) op.set(grid,'COMMENSURATE','TRUE');
    else op.append(dft,wrap('MGRID',['COMMENSURATE TRUE']));
  }
  op.set(force,'METHOD','QMMM').set(only(p,DFT),'CHARGE',decimal(qmCharge));
  if(region) {
    for (const old of region.children.filter(n=>n.key==='LINK'||n.key==='QM_KIND')) op.subtree(old,[]);
    op.append(region,body);
  } else op.append(force,wrap('QMMM',['E_COUPL '+mode,...(gauss?['USE_GEEP_LIB '+useLib]:[]),
    ...wrap('CELL',frame.cell.map((v,i)=>'ABC'[i]+' [angstrom] '+v.join(' '))),...body]));
  const files=['PARMTYPE CHM','PARM_FILE_NAME '+parameter];
  const electrostatics=poisson?[]:wrap('POISSON',['PERIODIC '+axes,
    ...wrap('EWALD',periodic?['EWALD_TYPE EWALD','GMAX '+[mesh,mesh,mesh].join(' ')]:['EWALD_TYPE NONE'])]);
  if (mm) {
    if(!poisson) op.append(mm,electrostatics);
    const ff=child(mm,'FORCEFIELD');
    if(ff) op.set(ff,'PARMTYPE','CHM').set(ff,'PARM_FILE_NAME',parameter);
    else op.append(mm,wrap('FORCEFIELD',files));
  } else op.append(force,wrap('MM',[...electrostatics,...wrap('FORCEFIELD',files)]));
  if(top) op.set(top,'CONN_FILE_FORMAT','PSF',['CONNECTIVITY']).set(top,'CONN_FILE_NAME',psf);
  else op.append(sub,wrap('TOPOLOGY',['CONN_FILE_FORMAT PSF','CONN_FILE_NAME '+psf]));
  report.files=op.finish();
  return report;
}

// Display only declared PSF connectivity. The shortest image is a display
// convention, not a substitute for the topology or explicit QM link pairs.
export function topologyBonds(frame,topology,sites) {
  const qm=new Set(sites),solve=nearestImageSolver(frame.cell,frame.pbc),result=[];
  for(const [a,b] of topology?.bonds??[]) {
    if(![a,b].every(id=>Number.isSafeInteger(id)&&frame.atoms[id-1])||a===b)continue;
    const i=a-1,j=b-1,im=solve(sub(frame.atoms[j].position,frame.atoms[i].position));
    if(im)result.push({i,j,...im,boundary:qm.has(a)!==qm.has(b)});
  }
  return result;
}

export function biasCurves(design,count=201) {
  count=bounded(count,21,501,true);
  const {kind,periodic,current,centers,width,factor,k,height,type}=design;
  const meta=kind==='meta';
  const padding=meta?3*width:Math.max(Math.abs(design.delta)*.15,0.05/factor);
  let lo=Math.min(...centers.map(c=>c.x))-padding,hi=Math.max(...centers.map(c=>c.x))+padding;
  if(periodic) {
    const mid=(centers[0].x+centers.at(-1).x)/2;
    if(hi-lo>360){lo=mid-180;hi=mid+180;}
  } else {
    lo=Math.max(0,lo);
    if(type==='ANGLE')hi=Math.min(180,hi);
  }
  const xs=Array.from({length:count},(_,i)=>lo+(hi-lo)*i/(count-1));
  const values=centers.map(c=>xs.map(x=>{
    const d=cvDelta(c.x,x,periodic);
    return meta?height*Math.exp(-0.5*(d/width)**2):k*(d*factor)**2;
  }));
  return {xs,values,current:periodic?lo+cvDelta(lo,current,true)+
    (cvDelta(lo,current,true)<0?360:0):current,lo,hi};
}
