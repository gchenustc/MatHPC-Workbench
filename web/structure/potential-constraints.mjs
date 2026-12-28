// Holonomic constraints in the local coordinates (atomic shifts, symmetric strain).
// Indices shown in the editor are one-based rows, independent of imported site IDs.
import {dot,sub,nearestImageSolver} from './periodic-distance.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {compileRules} from './potential-rules.mjs';
import {internalMeasure,wrap,degenerate} from './potential-rule-math.mjs';
export {internalMeasure};

const rad=Math.PI/180,axes=[0,1,2],scale=(a,k)=>a.map(v=>v*k);
const fail=(zh,en)=>{throw Object.assign(Error(zh),{english:en,code:'constraint-geometry'});};
const invalid=()=>fail('请检查约束行号、轴、目标值和重复的原子。','Check constraint rows, axes, targets and repeated sites.');
const incompatible=()=>fail('约束无法同时满足。请检查目标值、固定原子及晶胞。','Constraints are incompatible. Check targets, fixed atoms and the cell.');
const entries=s=>String(s??'').split(/[\n;；]/).map(x=>x.trim()).filter(Boolean);
function internal(frame,idx,mic){
  return idx.slice(1).map((i,j)=>{
    const d=mic(sub(frame.atoms[i].position,frame.atoms[idx[j]].position));
    if(!d)degenerate();
    return d.delta;
  });
}
export function readConstraints(frame,{fixed,internalLocks,lockBasis='cartesian'}={}){
  const n=frame.atoms.length,frozen=[],locks=[],mic=nearestImageSolver(frame.cell,frame.pbc);
  if(!['cartesian','lattice'].includes(lockBasis))invalid();
  frame.atoms.forEach(({movable},i)=>{
    if(movable==null)return;
    if(!Array.isArray(movable)||movable.length!==3||!movable.every(v=>typeof v==='boolean'))invalid();
    if(movable.includes(false))frozen.push({i,basis:lockBasis,axes:axes.filter(k=>!movable[k])});
  });
  for(const row of entries(fixed)){
    const m=row.toLowerCase().match(/^(\d+)(?:\s*-\s*(\d+))?(?:\s+([xyz]{1,3}))?$/);
    if(!m)invalid();
    const a=+m[1],b=+(m[2]??a),mask=m[3]??'xyz';
    if(a<1||b<a||b>n||new Set(mask).size!==mask.length)invalid();
    for(let i=a-1;i<b;i++)frozen.push({i,basis:'cartesian',axes:axes.filter(k=>mask.includes('xyz'[k]))});
  }
  if(frozen.some(f=>f.basis==='lattice')&&!frame.cell)invalid();
  for(const row of entries(internalLocks)){
    const [ids,value,...rest]=row.split('=');
    const idx=ids.trim().split(/[\s,，]+/).map(x=>/^\d+$/.test(x)?Number(x)-1:NaN);
    if(rest.length||idx.length<2||idx.length>4||new Set(idx).size!==idx.length||!idx.every(i=>i>=0&&i<n))invalid();
    const initial=internalMeasure(internal(frame,idx,mic));
    if(value!=null&&!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))invalid();
    const target=value==null?initial:Number(value)*(idx.length>2?rad:1);
    if(!Number.isFinite(target)||(idx.length===2&&!(target>1e-5&&target<10000))||
      (idx.length===3&&!(target>0&&target<Math.PI))||(idx.length===4&&Math.abs(target)>Math.PI))invalid();
    locks.push({idx,target});
  }
  if(locks.length>64||frozen.length>n*4)fail('最多支持 64 个内部约束，请合并重复的固定行。','Use at most 64 internal constraints and merge repeated fixed rows.');
  return {frozen,locks};
}

// The last three modes use half engineering shear, so dE/dγ = V σij.
export function strainBases(kind){
  if(kind==='fixed')return [];
  if(kind==='volume')return [[[1,0,0],[0,1,0],[0,0,1]]];
  return [[0,0],[1,1],[2,2],[1,2],[0,2],[0,1]].slice(0,kind==='diagonal'?3:6)
    .map(([a,b])=>axes.map(i=>axes.map(j=>((a===i&&b===j)+(b===i&&a===j))/2)));
}
const mv=(a,v)=>a.map(row=>dot(row,v));
const axpy=(v,k,x)=>{for(let i=0;i<v.length;i++)v[i]+=k*x[i];};
export function geometrySpace(initial,settings){
  const {frozen=[],locks=[]}=settings,base=3*initial.atoms.length,bases=strainBases(settings.cellMode);
  const size=base+bases.length,metric=Math.max(1,Math.sqrt(initial.atoms.length)*2);
  const rules=compileRules(initial,settings.rules,settings);
  const fractional=frozen.some(f=>f.basis==='lattice')?coordinateTransform(initial.cell,initial.origin):null;
  function move(f,step){
    const affine=v=>{const y=v.slice();bases.forEach((a,k)=>axpy(y,step[base+k]/metric,mv(a,v)));return y;};
    const atoms=f.atoms.map((a,i)=>{
      const p=bases.length?affine(sub(a.position,f.origin)).map((x,k)=>x+f.origin[k]):a.position;
      return {...a,position:p.map((x,k)=>x+step[3*i+k])};
    });
    return {...f,cell:f.cell?.map(affine)??null,atoms};
  }
  function project(f){
    const orth=[],correction=Array(size).fill(0);
    let maxError=0;
    function constrain(g,err,rule){
      maxError=Math.max(maxError,Math.abs(err));
      const e=err+dot(correction,g);
      for(let pass=0;pass<2;pass++)for(const a of orth)axpy(g,-dot(a,g),a);
      const m=Math.sqrt(dot(g,g));
      if(m<1e-9){
        if(Math.abs(e)>1e-7){
          if(rule)fail('约束 #'+rule+' 与已固定的自由度冲突。请检查前面的约束、固定原子和晶胞。',
            'Rule #'+rule+' conflicts with a fixed coordinate. Check earlier rules, fixed sites and the cell.');
          incompatible();
        }
        return;
      }
      const a=scale(g,1/m);orth.push(a);axpy(correction,-e/m,a);
    }
    const t=fractional&&coordinateTransform(f.cell,f.origin);
    for(const {i,basis,axes:fixed} of frozen){
      const p=f.atoms[i].position,ref=initial.atoms[i].position;
      for(const k of fixed){
        const g=Array(size).fill(0);
        if(basis==='lattice'){
          for(const j of axes)g[3*i+j]=t.toFractional(f.origin.map((x,h)=>x+(h===j?1:0)))[k];
          constrain(g,t.toFractional(p)[k]-fractional.toFractional(ref)[k]);
        }else{
          g[3*i+k]=1;bases.forEach((a,l)=>g[base+l]=dot(a[k],sub(p,f.origin))/metric);
          constrain(g,p[k]-ref[k]);
        }
      }
    }
    const mic=locks.length&&nearestImageSolver(f.cell,f.pbc);
    for(const {idx,target} of locks){
      const edges=internal(f,idx,mic),period=idx.length===4?wrap:x=>x;
      const g=Array(size).fill(0),eps=1e-5;
      for(let l=0;l<edges.length;l++){
        const edge=edges[l],grad=axes.map(k=>{
          const x=edge[k];edge[k]=x+eps;const plus=internalMeasure(edges);
          edge[k]=x-eps;const minus=internalMeasure(edges);edge[k]=x;
          return period(plus-minus)/(2*eps);
        });
        for(const k of axes){g[3*idx[l]+k]-=grad[k];g[3*idx[l+1]+k]+=grad[k];}
        bases.forEach((a,j)=>g[base+j]+=dot(grad,mv(a,edge))/metric);
      }
      constrain(g,period(internalMeasure(edges)-target));
    }
    const contributions=rules.apply(f,{size,base,bases,metric,move},constrain);
    return {...contributions,maxError,correction,orth,tangent(v){
      const y=v.slice();
      for(const a of orth)axpy(y,-dot(a,y),a);
      return y;
    }};
  }
  function satisfy(f,tolerance=1e-8){
    if(!frozen.length&&!locks.length&&!rules.hard)return f;
    for(let i=0;i<60;i++){
      const {maxError,correction}=project(f);
      if(maxError<tolerance)return f;
      f=move(f,scale(correction,Math.min(1,.20/Math.max(1e-16,...correction.map(Math.abs)))));
    }
    incompatible();
  }
  return {base,metric,size,bases,move,project,satisfy,rules};
}
