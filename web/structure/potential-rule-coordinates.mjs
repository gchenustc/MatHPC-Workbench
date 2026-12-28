// A coordinate keeps the image selected in the input geometry throughout a run.
// Re-selecting an image inside a finite difference would create a false impulse.
import {expressionTerms} from './potential-rule-expression.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {dot,sub,cross,norm,nearestImageSolver} from './periodic-distance.mjs';
import {internalMeasure,unit,wrap,degenerate,geometryError as fail} from './potential-rule-math.mjs';

const xyz=[0,1,2],e=[[1,0,0],[0,1,0],[0,0,1]],p=(f,i)=>f.atoms[i].position;
const add=(a,b,k=1)=>a.map((x,i)=>x+k*b[i]);
const scalar=(ids,get,unit='Å',periodic=false)=>({ids,get,unit,periodic});
export const atomIds=(frame,rows,n)=>{
  if(!Array.isArray(rows)||rows.length<1||rows.length>frame.atoms.length||n&&rows.length!==n||
    !rows.every(i=>Number.isSafeInteger(i)&&i>=1&&i<=frame.atoms.length)||new Set(rows).size!==rows.length)
    fail(n?'请按顺序选择 '+n+' 个不同的原子。':'请选择有效、互不重复的原子行。',
      n?'Select '+n+' distinct sites in order.':'Select valid, distinct atom rows.');
  return rows.map(i=>i-1);
};
const cellRequired=f=>{
  if(!f.cell)fail('该约束需要有效的晶胞。','This constraint requires a cell.');
};
function axes(mask){
  if(typeof mask!=='string'||!(/^[xyz]{1,3}$/).test(mask)||new Set(mask).size!==mask.length)
    fail('请选择要约束的坐标分量。','Choose coordinate components for this rule.');
  return xyz.filter(k=>mask.includes('xyz'[k]));
}
function rigidAxes(a,b){
  const u=unit(a),normal=unit(cross(a,b));
  return [u,cross(normal,u),normal];
}
function orthogonal(n){
  const t=unit(cross(n,e.find(v=>Math.abs(dot(v,n))<.8)));
  return [t,cross(n,t)];
}

export function coordinateBuilder(start){
  const near=nearestImageSolver(start.cell,start.pbc);
  const ids=(rows,n)=>atomIds(start,rows,n);
  function image(v){
    const nearest=near(v);
    if(!nearest)degenerate();
    // In a tie keep the segment the user sees in the primary cell.
    const shift=norm(v)<=nearest.length+1e-12?[0,0,0]:nearest.shift;
    return (f,d)=>shift.reduce((a,n,k)=>n?add(a,f.cell[k],n):a,d);
  }
  function edge(i,j){
    const off=image(sub(p(start,j),p(start,i)));
    return f=>off(f,sub(p(f,j),p(f,i)));
  }
  function center(group){
    const m=group.map(i=>atomicWeight.get(start.atoms[i].element)),mass=m.reduce((a,b)=>a+b,0);
    if(!(mass>0))fail('质心需要已知的原子质量。','The center of mass requires known atomic masses.');
    const edges=group.map(i=>edge(group[0],i));
    return f=>edges.reduce((sum,d,i)=>add(sum,d(f),m[i]/mass),p(f,group[0]));
  }
  function internal(rows,n){
    const a=ids(rows,n),edges=a.slice(1).map((i,j)=>edge(a[j],i));
    return scalar(a,f=>internalMeasure(edges.map(d=>d(f))),n===2?'Å':'°',n===4);
  }
  function gap(a,b){
    const g=ids(a),h=ids(b);
    ids([...a,...b]);
    const c=center(g),d=center(h),off=image(sub(d(start),c(start)));
    return scalar([...g,...h],f=>internalMeasure([off(f,sub(d(f),c(f)))]));
  }
  function normal(refs){
    const [a,b,c]=ids(refs,3);
    return unit(cross(edge(a,b)(start),edge(a,c)(start)));
  }
  function height(rows,refs){
    const [i]=ids(rows,1),n=normal(refs),anchor=p(start,refs[0]-1);
    const offset=image(sub(p(start,i),anchor));
    return scalar([i],f=>dot(n,offset(f,sub(p(f,i),anchor))));
  }
  function rigid(rows){
    const all=ids(rows),a=all[0],to=i=>edge(a,i);
    if(all.length<2)fail('刚体至少需要两个原子。','A rigid group needs at least two sites.');
    const rest=all.slice(1).map(i=>({i,d:to(i)}));
    rest.sort((u,v)=>norm(v.d(start))-norm(u.d(start)));
    const b=rest.shift(),ab=b.d(start),u=unit(ab);
    const out=[scalar([a,b.i],f=>internalMeasure([b.d(f)]))];
    if(!rest.length)return out;
    const area=x=>norm(cross(u,x.d(start)));
    rest.sort((x,y)=>area(y)-area(x));
    if(area(rest[0])<1e-7){
      for(const r of rest){
        const fraction=dot(ab,r.d(start))/dot(ab,ab);
        for(const k of xyz)out.push(scalar([a,b.i,r.i],f=>r.d(f)[k]-fraction*b.d(f)[k]));
      }
    }else{
      const c=rest.shift(),local=f=>rigidAxes(b.d(f),c.d(f));
      out.push(scalar([a,c.i],f=>internalMeasure([c.d(f)])),
        scalar([a,b.i,c.i],f=>internalMeasure([sub(c.d(f),b.d(f))])));
      for(const r of rest)for(const k of xyz)
        out.push(scalar([a,b.i,c.i,r.i],f=>dot(local(f)[k],r.d(f))));
    }
    return out;
  }
  function motion(r){
    const rows=ids(r.ids);
    let n;
    if(r.vector!=null){
      if(r.refs!=null||!Array.isArray(r.vector)||r.vector.length!==3||!r.vector.every(Number.isFinite)||
        !Number.isFinite(norm(r.vector)))fail('请填写一个 XYZ 向量或选择参考原子。','Use either one XYZ vector or reference sites.');
      n=unit(r.vector);
    }else n=r.kind==='plane'?normal(r.refs):unit(edge(...ids(r.refs,2))(start));
    const basis=r.kind==='line'?orthogonal(n):[n];
    return rows.flatMap(i=>basis.map(v=>scalar([i],f=>dot(sub(p(f,i),p(start,i)),v))));
  }
  function components(r){
    const rows=ids(r.ids),ax=axes(r.axis);
    if(!['cartesian','lattice'].includes(r.basis))fail('请选择笛卡尔或分数坐标。','Choose Cartesian or fractional coordinates.');
    const frac=r.basis==='lattice';
    if(frac)cellRequired(start);
    const groups=r.kind==='center'?[rows]:rows.map(i=>[i]);
    return groups.flatMap(group=>{
      const pos=r.kind==='center'?center(group):f=>p(f,group[0]);
      return ax.map(k=>scalar(group,f=>(frac?coordinateTransform(f.cell,f.origin).toFractional(pos(f)):pos(f))[k],frac?'fraction':'Å'));
    });
  }
  function cell(r){
    cellRequired(start);
    const a=r.axis,n=['a','b','c'].indexOf(a),pair=['ab','bc','ca'].indexOf(a),theta=['alpha','beta','gamma'].indexOf(a);
    if(r.kind==='length'&&n>=0)return scalar([],f=>norm(f.cell[n]));
    if(r.kind==='ratio'&&pair>=0)return scalar([],f=>norm(f.cell[pair])/norm(f.cell[(pair+1)%3]),'ratio');
    if(r.kind==='cellAngle'&&theta>=0)return scalar([],f=>{
      const u=f.cell[(theta+1)%3],v=f.cell[(theta+2)%3];
      return Math.atan2(norm(cross(u,v)),dot(u,v));
    },'°');
    if(r.kind==='volume')return scalar([],f=>Math.abs(dot(f.cell[0],cross(f.cell[1],f.cell[2]))),'Å³');
    fail('请核对晶胞轴和夹角。','Check the cell axes or angle.');
  }
  // A deliberately small grammar. No code evaluation, implicit operators,
  // nested expressions, named globals, or unit mixing.
  const syntax=()=>fail('组合式只接受同量纲的线性项，例如 d(1,2)-d(2,3)。','Use linear terms of one dimension, for example d(1,2)-d(2,3).');
  function combination(formula){
    const tokens=expressionTerms(formula),terms=[];
    if(!tokens)syntax();
    for(const {weight,name,args} of tokens){
      const nums=x=>x.split(',').map(y=>/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(y)?Number(y):syntax());
      const a=nums(args.split('|')[0]);
      let q;
      if(['d','angle','phi'].includes(name))q=internal(a,{d:2,angle:3,phi:4}[name]);
      else if(name==='h')q=height(a.slice(0,1),a.slice(1));
      else if(name==='p'){
        if(a.length!==4)syntax();
        const [i]=ids(a.slice(0,1),1),dir=unit(a.slice(1));
        q=scalar([i],f=>dot(p(f,i),dir));
      }else if(name==='g'){
        const parts=args.split('|');
        if(parts.length!==2)syntax();
        q=gap(a,nums(parts[1]));
      }else{
        const com=name.length>1;ids(a,com?undefined:1);
        q=components({kind:com?'center':'position',ids:a,axis:name.at(-1),basis:'cartesian'})[0];
      }
      if(terms.length&&q.unit!==terms[0].unit)syntax();
      const anchor=q.get(start);
      terms.push({...q,weight,get:q.periodic?f=>anchor+wrap(q.get(f)-anchor):q.get});
    }
    return scalar([...new Set(terms.flatMap(t=>t.ids))],f=>terms.reduce((s,t)=>s+t.weight*t.get(f),0),terms[0].unit);
  }
  return r=>{
    switch(r.kind){
      case 'position':case 'center':return components(r);
      case 'line':case 'plane':return motion(r);
      case 'height':return [height(r.ids,r.refs)];
      case 'distance':case 'angle':case 'torsion':return [internal(r.ids,{distance:2,angle:3,torsion:4}[r.kind])];
      case 'groupGap':return [gap(r.ids,r.other)];
      case 'rigid':return rigid(r.ids);
      case 'length':case 'ratio':case 'volume':case 'cellAngle':return [cell(r)];
      case 'combo':return [combination(r.formula)];
      default:fail('无法识别约束类型。','Unsupported rule type.');
    }
  };
}
