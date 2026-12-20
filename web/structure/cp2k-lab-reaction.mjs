import {SUB,SCF,only,get,plan,wrap,insist,decimal,bounded,frameOf,sourceGrid,child} from './cp2k-lab-source.mjs';
import {indices,atomName} from './cp2k-lab-geometry.mjs';
import {framePatch} from './cp2k-lab-materials.mjs';
import {xyzFrames} from './cp2k-lab-target.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {add,sub,norm,dot,cross,nearestImageSolver} from './periodic-distance.mjs';
import {parseMoldenVibration,parseCp2kVibrationLog,joinVibrationData} from './cp2k-vibration.mjs';

const scale=(v,k)=>v.map(x=>x*k),bohr=.529177210903,finite=Number.isFinite;
function group(frame,txt){
  const ids=indices(txt,frame.atoms.length);
  insist(ids.length&&new Set(ids).size===ids.length,'需要不重复的位点。','Choose distinct sites.');
  return ids;
}
function groups(frame,o){
  const a=group(frame,o.a??''),b=group(frame,o.b??''),used=new Set(a);
  insist(b.every(i=>!used.has(i)),'两组位点不可重叠。','Site groups must not overlap.');
  return [a,b];
}
function weights(frame,list){
  const m=list.map(i=>frame.atoms[i-1].mass??atomicWeight.get(frame.atoms[i-1].element)),sum=m.reduce((s,x)=>s+x,0);
  insist(m.every(x=>finite(x)&&x>0),'请核对原子质量。','Check atomic masses.');
  return m.map(v=>v/sum);
}
export function collective(frame,o){
  const type=o.cvtype??'distance',pos=(f,id)=>f.atoms[id-1].position;
  const geometry=(f,solve,i,j)=>solve(sub(pos(f,j),pos(f,i)))?.length;
  let body,compute,unit='Å',ids;
  if(type==='coord'){
    const [a,b]=groups(frame,o),r0=bounded(o.r0,.01,1e4),n=bounded(o.nn??6,1,100,true),d=bounded(o.nd??12,n+1,200,true);
    insist(a.length*b.length<=100000,'配位数计算最多十万对。','Limit coordination to 100000 pairs.');
    ids=[...a,...b];
    body=wrap('COORDINATION',['ATOMS_FROM '+a.join(' '),'ATOMS_TO '+b.join(' '),'R0 [angstrom] '+r0,'NN '+n,'ND '+d]);
    unit='1';
    compute=(f,solve)=>{
      let sum=0;
      for(const i of a)for(const j of b){
        const u=geometry(f,solve,i,j)/r0;
        sum+=u===1?n/d:u>1?u**(n-d)*(-Math.expm1(-n*Math.log(u)))/(-Math.expm1(-d*Math.log(u))):
          -Math.expm1(n*Math.log(u))/-Math.expm1(d*Math.log(u));
      }
      return sum/a.length;
    };
  }else if(type==='com'){
    const ab=groups(frame,o),w=ab.map(a=>weights(frame,a));
    ids=ab.flat();
    body=wrap('DISTANCE',['ATOMS 1 2',...ab.flatMap((a,k)=>wrap('POINT',['TYPE GEO_CENTER','ATOMS '+a.join(' '),'WEIGHTS '+w[k].join(' ')]))]);
    compute=(f,solve)=>{
      const centers=ab.map((a,k)=>{
        const anchor=pos(f,a[0]);
        return a.reduce((s,id,j)=>add(s,scale(solve(sub(pos(f,id),anchor))?.delta??[NaN,NaN,NaN],w[k][j])),anchor);
      });
      return solve(sub(centers[1],centers[0]))?.length;
    };
  }else{
    let terms;
    if(type==='linear'){
      terms=String(o.terms??'').trim().split(/\r\n?|\n/).map(line=>{
        const a=line.trim().split(/[\s,]+/);
        insist(a.length===3,'每行填写两个编号及一个系数。','Enter two site IDs and a coefficient per line.');
        const [i,j]=group(frame,a.slice(0,2));
        return [i,j,bounded(a[2],-1000,1000)];
      });
      insist(terms.length>=2&&terms.length<=12,'请选择 2–12 个线性组合项。','Choose 2–12 linear terms.');
    }else{
      const a=group(frame,o.sites??'');
      insist(type==='distance'&&a.length===2||type==='difference'&&a.length===3,
        '距离需 2 个位点，键长差 A–B 减 B–C 需 3 个。','Use two sites for distance, three for A–B minus B–C.');
      terms=[[a[0],a[1],1]];if(type==='difference')terms.push([a[1],a[2],-1]);
    }
    const keys=terms.map(([i,j])=>Math.min(i,j)+'-'+Math.max(i,j));
    insist(new Set(keys).size===terms.length&&terms.every(a=>a[2]!==0),'请合并重复键并删除零系数。','Merge duplicate bonds and omit zero coefficients.');
    ids=[...new Set(terms.flatMap(a=>a.slice(0,2)))];
    const dist=terms.map(([i,j])=>wrap('DISTANCE',['ATOMS '+i+' '+j]));
    const names=terms.map((_,i)=>String.fromCharCode(65+i));
    body=terms.length===1?dist[0]:wrap('COMBINE_COLVAR',['VARIABLES '+names.join(' '),
      'FUNCTION '+terms.map(([,,x],i)=>'('+x+')*'+names[i]).join('+'),...dist.flatMap(x=>wrap('COLVAR',x))]);
    compute=(f,solve)=>terms.reduce((s,[i,j,k])=>s+k*geometry(f,solve,i,j),0);
  }
  const value=f=>{
    const v=compute(f,nearestImageSolver(f.cell,f.pbc));
    insist(finite(v),'周期距离无法求解。','Cannot determine periodic distances.');
    return v;
  };
  return {type,unit,ids,body:wrap('COLVAR',body),value,current:value(frame),factor:unit==='Å'?1/bohr:1};
}
export function collectiveDraft(p,cv,params={}){
  const op=plan(p).append(only(p,SUB),cv.body),key=sourceGrid(p,SUB+'/COLVAR').length+1;
  if(params.bias){
    const motion=only(p,'MOTION'),con=child(motion,'CONSTRAINT');
    insist(only(p,'MOTION/MD')&&get(only(p,'GLOBAL'),'RUN_TYPE')?.toUpperCase()==='MD'&&!child(motion,'FREE_ENERGY')
      &&!child(con,'COLLECTIVE'),'请使用无其他偏置的 MD 模板。','Use an MD template without another bias.');
    const k=bounded(params.k,1e-14,1e8),target=bounded(params.target,-1e6,1e6);
    const rest=wrap('COLLECTIVE',['INTERMOLECULAR TRUE','COLVAR '+key,'TARGET '+target*cv.factor,
      ...wrap('RESTRAINT',['K '+k])]);
    if(con)op.append(con,rest);else op.append(motion,wrap('CONSTRAINT',rest));
  }
  return op.finish();
}
export function trajectoryFrames(frame,text,{steps=false}={}){
  const a=xyzFrames(text,{strict:true});
  insist(a?.length&&a.length*frame.atoms.length<=2000000,'请提供完整的 Å 单位 XYZ，上限 200 万个原子记录。','Use complete XYZ in Å, at most two million sites across frames.');
  return a.map((x,i)=>{
    insist(x.atoms.length===frame.atoms.length&&x.atoms.every((v,j)=>[frame.atoms[j].element,atomName(frame.atoms[j])].some(k=>k.toUpperCase()===v.element.toUpperCase())),
      '原子顺序或元素不匹配，帧 '+(i+1),'Site order or element mismatch at frame '+(i+1));
    const step=finite(x.step)?x.step:decimal(/\bstep\s*[=:]\s*(\d+)/i.exec(x.comment)?.[1]);
    insist(!steps||Number.isSafeInteger(step),'每帧都需要显式步号。','An explicit step is required on every frame.');
    return {...frame,index:i,step,time:x.time,comment:x.comment,atoms:x.atoms.map((v,j)=>({...frame.atoms[j],position:v.position}))};
  });
}
const split=text=>text.trim().split(/\r\n?|\n/);
function readSeries(text,kind){
  const cell=kind==='cell',c=cell?12:7,rows=[];
  let header=false;
  for(const [i,line] of split(text).entries()){
    if(!line.trim())continue;
    if(/^\s*#/.test(line)){
      if(/Step/i.test(line)){
        header=cell?/Time\s*\[fs\].*Ax\s*\[Angstrom\].*Cz\s*\[Angstrom\].*Volume\s*\[Angstrom\^3\]/i.test(line):
          /Time\s*\[fs\].*Kin\.\s*\[a\.u\.\].*Temp\s*\[K\].*Pot\.\s*\[a\.u\.\].*Cons Qty\s*\[a\.u\.\]/i.test(line);
        insist(header,'未确认列名和单位 '+kind,'Unverified column names or units · '+kind);
      }
      continue;
    }
    const a=line.trim().split(/\s+/).map(decimal),[step,time]=a;
    insist(header&&a.length===c&&Number.isSafeInteger(step)&&a.every(finite),'缺少表头或有损坏行 '+kind+' L'+(i+1),'Missing header or invalid row · '+kind+' L'+(i+1));
    if(cell){
      const mat=[a.slice(2,5),a.slice(5,8),a.slice(8,11)],vol=dot(mat[0],cross(mat[1],mat[2]));
      rows.push({step,time,cell:mat,volume:a[11],valid:vol>1e-9&&Math.abs(vol-a[11])<Math.max(1e-5,vol*1e-6)});
    }else rows.push({step,time,kinetic:a[2],temperature:a[3],potential:a[4],conserved:a[5],line:i+1});
  }
  insist(rows.length,'空的输出表。','Empty output table.');
  return rows;
}
export function matchCells(frames,text,{stride=1}={}){
  const values=readSeries(text,'cell'),byStep=new Map(),used=new Set(),counts=new Map();
  stride=bounded(stride,1,1e9,true);
  for(const x of values)byStep.set(x.step,byStep.has(x.step)?null:x);
  for(const f of frames)counts.set(f.step,(counts.get(f.step)||0)+1);
  let reversed=false;
  const rows=frames.map((f,i)=>{
    const c=byStep.get(f.step),prev=frames[i-1],missing=prev?f.step-prev.step-stride:0;
    if(prev&&(f.step<=prev.step||finite(f.time)&&finite(prev.time)&&f.time<=prev.time))reversed=true;
    const state=counts.get(f.step)>1||c===null?'duplicate':reversed?'restart':!c?'missing':!c.valid?'invalid':
      finite(f.time)&&Math.abs(f.time-c.time)>.00101?'time':'ok';
    if(state==='ok')used.add(f.step);
    return {index:i,step:f.step,time:f.time,cellTime:c?.time,volume:c?.volume,gap:missing!==0,state,frame:state==='ok'?{...f,cell:c.cell}:null};
  });
  return {rows,unmatched:values.filter(v=>!used.has(v.step)),complete:rows.every(r=>r.frame&&!r.gap)};
}
export function variableCoordinates(frames,text,cv,opts){
  const r=matchCells(frames,text,opts);
  return {...r,rows:r.rows.map(a=>({...a,value:a.frame?cv.value(a.frame):undefined}))};
}

export function quality(frame,ener,frames=[],{stepTime=.5,stride=1,min=0,max=1500,drift=1,clearance=.65}={}){
  stepTime=bounded(stepTime,1e-8,1e6);stride=bounded(stride,1,1e8,true);
  min=bounded(min,0,1e8);max=bounded(max,min,1e9);
  clearance=bounded(clearance,.01,100);drift=bounded(drift,0,1e12);
  const n=frame.atoms.length,series=readSeries(ener,'ener'),pos=new Map(),seen=new Set();
  insist(frames.length*n*(n-1)<=16000000,'请缩短轨迹后逐对检查原子接触。','Use a shorter segment for pairwise contact checks.');
  for(const f of frames)pos.set(f.step,pos.has(f.step)?null:f);
  const repeated=new Set();
  for(const a of series){if(seen.has(a.step))repeated.add(a.step);seen.add(a.step);}
  let seg=0;
  const rows=series.map((x,i)=>{
    const prev=series[i-1],ds=prev?x.step-prev.step:null,flags=[];
    if(prev&&(ds<=0||x.time<=prev.time)){seg++;flags.push('restart');}
    if(prev&&ds!==stride)flags.push('stride');
    const dt=ds>0?(x.time-prev.time)/ds:null;
    if(dt!=null&&Math.abs(dt-stepTime)>.00101/ds)flags.push('time');
    if(x.temperature<min||x.temperature>max)flags.push('temperature');
    const f=pos.get(x.step);let nearest,ids;
    if(repeated.has(x.step)||f===null)flags.push('duplicate');
    else if(frames.length&&!f)flags.push('missing');
    else if(f&&finite(f.time)&&Math.abs(f.time-x.time)>.00101)flags.push('time');
    else if(f){
      const solve=nearestImageSolver(f.cell,f.pbc);
      for(let a=0;a<n;a++)for(let b=0;b<a;b++){
        const d=solve(sub(f.atoms[a].position,f.atoms[b].position))?.length;
        insist(finite(d),'无法计算原子对距离。','Could not resolve the pair distance.');
        if(nearest==null||d<nearest){ids=[b+1,a+1];nearest=d;}
      }
      if(nearest!=null&&nearest<clearance)flags.push('contact');
    }
    return {...x,seg,dt,flags:[...new Set(flags)],nearest,ids,frame:ids?f:null};
  });
  const groups=new Map();
  for(const row of rows){
    if(!groups.has(row.seg))groups.set(row.seg,[]);
    groups.get(row.seg).push(row);
  }
  const metrics=[...groups.values()].map(a=>{
    const n0=a.length,x=a.reduce((s,b)=>s+b.time/n0,0),y=a.reduce((s,b)=>s+b.conserved/n0,0);
    let xy=0,xx=0;
    for(const b of a){xy+=(b.time-x)*(b.conserved-y);xx+=(b.time-x)**2;}
    const slope=xx>0&&n0>=3?xy/xx*27.211386245988*1e6/n:null;
    return {seg:a[0].seg,count:n0,slope,exceeded:slope!=null&&Math.abs(slope)>drift};
  });
  return {rows,metrics,extra:frames.filter(f=>!seen.has(f.step)).length};
}
export function pathMaximum(frames,energies){
  insist(frames.length>=3&&frames.length===energies.length&&energies.every(finite),
    '能量与路径构型须一一对应，至少三幅。','Provide one energy per image with at least three images.');
  const max=energies.reduce((a,b)=>Math.max(a,b),-Infinity),i=energies.indexOf(max);
  insist(i>0&&i<frames.length-1&&energies.filter(e=>Math.abs(e-max)<1e-11).length===1,
    '需要唯一的内部峰值，请核对端点和并列峰。','A unique interior maximum is required. Review endpoints or ties.');
  const f=frames[i],solve=nearestImageSolver(f.cell,f.pbc);
  insist(frames.every(g=>g.atoms.length===f.atoms.length&&g.atoms.every((a,j)=>a.element===f.atoms[j].element)&&
    g.cell.flat().every((x,j)=>Math.abs(x-f.cell.flat()[j])<1e-6)),'路径中晶胞、元素或顺序改变。','Cell, elements or order changed along the path.');
  const tangent=f.atoms.map((a,j)=>{
    const before=solve(sub(a.position,frames[i-1].atoms[j].position)),after=solve(sub(frames[i+1].atoms[j].position,a.position));
    insist(before&&after,'反应路径位移不可用。','Invalid path displacements.');
    return add(before.delta,after.delta);
  });
  insist(dot(tangent.flat(),tangent.flat())>1e-15,'峰值两侧缺少可辨别方向。','No distinct direction around the peak.');
  return {i,frame:f,energies,tangent};
}
export function vibrationDraft(p,path,{dx=.01,eps=1e-8}={}){
  insist(!sourceGrid(p,'VIBRATIONAL_ANALYSIS').length&&!sourceGrid(p,'MOTION/CONSTRAINT').length&&
    (!path.frame.pbc.some(Boolean)||path.frame.pbc.every(Boolean)),
    '先处理已有振动、约束及部分周期设置。','Review existing vibrations, constraints and partial periodicity.');
  const op=framePatch(p,path.frame,{project:'WBTS',mode:'VIBRATIONAL_ANALYSIS'});
  const motion=only(p,'MOTION',true);
  if(motion)op.subtree(motion,[]);
  op.set(only(p,SCF),'EPS_SCF',bounded(eps,1e-14,1e-7));
  return op.append(p.root,wrap('VIBRATIONAL_ANALYSIS',['DX [bohr] '+bounded(dx,1e-5,.5),
    'FULLY_PERIODIC '+(path.frame.pbc.every(Boolean)?'T':'F'),
    ...wrap('PRINT',wrap('MOLDEN_VIB ON',['FILENAME =wb-ts.mol']))])).finish();
}
export function checkModes(path,molden,log='',{threshold=40,alignment=.55}={}){
  threshold=bounded(threshold,0,2000);alignment=bounded(alignment,0,1);
  let m=parseMoldenVibration(molden);
  if(log)m=joinVibrationData(m,parseCp2kVibrationLog(log));
  const f=path.frame,solve=nearestImageSolver(f.cell,f.pbc);
  insist(f.atoms.length===m.frame.atoms.length&&f.atoms.every((a,i)=>a.element.toUpperCase()===m.frame.atoms[i].element.toUpperCase()&&
    solve(sub(a.position,m.frame.atoms[i].position))?.length<.0001),'振动参考几何不匹配峰值。','Vibrational geometry does not match this peak.');
  const t=path.tangent.flat(),rows=m.rows.map(r=>{
    const v=r.vectors.flat(),den=Math.sqrt(dot(v,v)*dot(t,t));
    insist(den>1e-20,'位移向量无效。','Invalid displacement vector.');
    return {...r,projection:Math.min(1,Math.abs(dot(v,t)/den)),imaginary:r.frequency<-threshold,soft:r.frequency<0&&r.frequency>=-threshold};
  });
  const imaginary=rows.filter(q=>q.imaginary),soft=rows.filter(q=>q.soft);
  const aligned=imaginary.length===1&&imaginary[0].projection>=alignment;
  return {rows,imaginary,soft,aligned};
}
