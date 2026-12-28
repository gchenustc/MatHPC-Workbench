import {expressionTerms} from './potential-rule-expression.mjs';

// Render saved constraints without evaluating formulas or measuring the final geometry.
export function ruleLabels(tr){
  const kinds=[
    ['position',tr('固定位置或分量','Position or axes')],['distance',tr('距离','Distance')],
    ['angle',tr('夹角','Angle')],['torsion',tr('二面角','Dihedral')],
    ['line',tr('沿直线移动','Motion on a line')],['plane',tr('在平面内移动','Motion in a plane')],
    ['height',tr('到平面的有向高度','Signed height')],['center',tr('质心位置','Center of mass')],
    ['groupGap',tr('两组质心距离','Group distance')],['rigid',tr('整组刚体','Rigid group')],
    ['length',tr('晶格矢量长度','Cell length')],['cellAngle',tr('晶胞夹角','Cell angle')],
    ['ratio',tr('晶格长度比','Cell ratio')],['volume',tr('晶胞体积','Cell volume')],
    ['symmetry',tr('晶体对称性','Crystal symmetry')],['combo',tr('自定义组合','Custom combination')]
  ];
  const modes=[['hold',tr('保持当前','Hold current')],['target',tr('指定目标','Target')],
    ['spring',tr('弹簧约束','Spring')],['range',tr('区间恢复','Range restraint')],['scan',tr('逐点优化','Relaxed scan')]];
  return {kinds,modes};
}

export function springUnit(unit){
  if(unit==='°')return 'eV/rad²';
  if(unit==='Å³')return 'eV/Å⁶';
  return unit==='Å'?'eV/Å²':'eV';
}

const finite=Number.isFinite;
const positive=i=>Number.isSafeInteger(i)&&i>0;
const angles=['angle','torsion','cellAngle'];
const counts={distance:2,angle:3,torsion:4,height:1};
const validRows=(ids,n,count)=>Array.isArray(ids)&&ids.length>0&&ids.length<=n&&
  (!count||ids.length===count)&&ids.every(i=>positive(i)&&i<=n)&&new Set(ids).size===ids.length;

function rows(ids){
  // Only condense consecutive ascending runs. Row order matters for signed coordinates.
  const out=[];
  for(let i=0;i<ids.length;){
    const a=ids[i++];
    while(i<ids.length&&ids[i]===ids[i-1]+1)i++;
    const b=ids[i-1];
    out.push(b===a?String(a):b===a+1?a+', '+b:a+'–'+b);
  }
  return out.join(', ');
}

function axesText(basis,axis,tr){
  if(!['lattice','cartesian'].includes(basis)||typeof axis!=='string'||!/^[xyz]{1,3}$/.test(axis)||
      new Set(axis).size!==axis.length)return null;
  return basis==='lattice'?tr('分数坐标 ','Fractional ')+[...axis].map(x=>'abc'['xyz'.indexOf(x)]).join(''):
    tr('结构 ','Cartesian ')+axis.toUpperCase();
}

function combinationUnit(formula){
  const terms=expressionTerms(formula);
  if(!terms?.length)return null;
  const units=new Set(terms.map(({name})=>['angle','phi'].includes(name)?'°':'Å'));
  return units.size===1?[...units][0]:null;
}

function formatRule(r,tr,n,{kinds,modes}){
  const kind=r?.kind,mode=r?.mode??'hold';
  let name=kinds.find(([key])=>key===kind)?.[1];
  const action=modes.find(([key])=>key===mode)?.[1];
  if(!name||!action)return null;
  const args=[];
  let unit=angles.includes(kind)?'°':'Å';
  if(kind==='combo'){
    unit=combinationUnit(r.formula);
    if(!unit)return null;
    args.push(r.formula);
  }else if(kind==='length'){
    if(!['a','b','c'].includes(r.axis))return null;
    name+=' '+r.axis;
  }else if(kind==='cellAngle'){
    const index=['alpha','beta','gamma'].indexOf(r.axis);
    if(index<0)return null;
    name+=' '+['α (b, c)','β (c, a)','γ (a, b)'][index];
  }else if(kind==='ratio'){
    if(!['ab','bc','ca'].includes(r.axis))return null;
    name+=' '+r.axis[0]+'/'+r.axis[1];
    unit='ratio';
  }else if(kind==='volume')unit='Å³';
  else if(kind!=='symmetry'){
    if(!validRows(r.ids,n,counts[kind]))return null;
    const ordered=['distance','angle','torsion'].includes(kind);
    args.push(tr('原子 ','Sites ')+(ordered?r.ids.join(' → '):rows(r.ids)));
    if(kind==='position'||kind==='center'){
      const axes=axesText(r.basis??'cartesian',r.axis??'xyz',tr);
      if(!axes)return null;
      args.push(axes);
      if(r.basis==='lattice')unit='fraction';
    }else if(kind==='groupGap'){
      if(!validRows(r.other,n))return null;
      args.push(tr('另一组 ','Other group ')+rows(r.other));
    }else if(['height','line','plane'].includes(kind)){
      if(r.vector!=null){
        if(r.refs!=null||kind==='height'||!Array.isArray(r.vector)||r.vector.length!==3||!r.vector.every(finite))return null;
        args.push((kind==='line'?tr('方向 ','Direction '):tr('法向 ','Normal '))+'XYZ ('+r.vector.join(', ')+')');
      }else{
        if(!validRows(r.refs,n,kind==='line'?2:3))return null;
        args.push(tr('参考原子 ','Reference sites ')+r.refs.join(' → '));
      }
    }
  }
  args.push(action);
  const suffix=unit==='fraction'||unit==='ratio'?'':unit==='°'?'°':' '+unit;
  if(mode==='target'||mode==='spring'){
    if(!finite(r.target))return null;
    args.push(r.target+suffix);
  }else if(mode==='range'||mode==='scan'){
    if(!finite(r.lo)||!finite(r.hi))return null;
    if(mode==='scan'){
      if(!positive(r.points)||r.points<2)return null;
      args.push(r.lo+' → '+r.hi+suffix,r.points+tr(' 点',' points'));
    }else args.push('['+r.lo+', '+r.hi+']'+suffix);
  }
  if(mode==='range'||mode==='spring'){
    if(!finite(r.k)||r.k<=0)return null;
    args.push('k = '+r.k+' '+springUnit(unit));
  }
  return {name,description:args.join(' · ')};
}

function unavailable(tr){
  return {name:tr('无法解读','Unavailable'),description:tr('记录不完整或格式未知','Incomplete or unrecognized record')};
}

export function ruleText(r,tr,n=Infinity,labels=ruleLabels(tr)){
  return formatRule(r,tr,n,labels)??unavailable(tr);
}

function fixedRows(frozen,n,tr){
  const groups=new Map();
  let incomplete=false;
  for(const f of frozen){
    if(!Number.isSafeInteger(f?.i)||f.i<0||f.i>=n||!Array.isArray(f.axes)||!f.axes.length||
       f.axes.length>3||!f.axes.every(i=>[0,1,2].includes(i))||!['lattice','cartesian'].includes(f.basis)){
      incomplete=true;
      continue;
    }
    const mask='xyz'.split('').filter((x,i)=>f.axes.includes(i)).join('');
    const name=axesText(f.basis,mask,tr);
    if(!groups.has(name))groups.set(name,new Set());
    groups.get(name).add(f.i+1);
  }
  const items=Array.from(groups,([name,ids])=>({name,description:tr('原子 ','Sites ')+rows([...ids].sort((a,b)=>a-b))}));
  if(incomplete)items.push(unavailable(tr));
  return items;
}

function internalRow(lock,n,tr,labels){
  if(!Array.isArray(lock?.idx)||![2,3,4].includes(lock.idx.length)||!lock.idx.every(Number.isSafeInteger)||!finite(lock.target))
    return unavailable(tr);
  // Old internal locks use zero-based indices and radians. Custom rules already use one-based rows and degrees.
  const ids=lock.idx.map(i=>i+1),kind=['distance','angle','torsion'][ids.length-2];
  const target=ids.length===2?lock.target:Number((lock.target*180/Math.PI).toPrecision(12));
  return ruleText({kind,mode:'target',ids,target},tr,n,labels);
}

export function usesConstraints(s){
  return s?.mode==='relax'||s?.integrator==='rattle'&&['nve','nvt'].includes(s.mode);
}

export function constraintSections(s,frame,english=false){
  if(!usesConstraints(s))return [];
  const tr=(zh,en)=>english?en:zh,labels=ruleLabels(tr);
  const n=Array.isArray(frame?.atoms)?frame.atoms.length:Infinity;
  const groups=[];
  if(Array.isArray(s.rules)&&s.rules.length){
    const items=s.rules.map((r,i)=>{
      const {name,description}=ruleText(r,tr,n,labels);
      const operations=r?.kind==='symmetry'&&positive(s.symmetryOperations)?
        ' · '+tr('对称操作 ','Operations ')+s.symmetryOperations:'';
      return {name:'#'+(i+1)+' '+name,description:description+operations};
    });
    groups.push({name:tr('自定义规则','Custom rules'),items});
  }
  if(Array.isArray(s.locks)&&s.locks.length)
    groups.push({name:tr('内部约束','Internal constraints'),items:s.locks.map(lock=>internalRow(lock,n,tr,labels))});
  if(Array.isArray(s.frozen)&&s.frozen.length)
    groups.push({name:tr('固定分量','Fixed components'),items:fixedRows(s.frozen,n,tr)});
  return groups;
}
