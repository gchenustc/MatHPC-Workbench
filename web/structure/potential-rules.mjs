import {coordinateBuilder} from './potential-rule-coordinates.mjs';
import {geometryError as fail,wrap} from './potential-rule-math.mjs';
import {crystalSymmetry} from './potential-rule-symmetry.mjs';

const rad=Math.PI/180;
const simple=v=>v,axes=[0,1,2];
const cellKinds=new Set(['length','cellAngle','volume','ratio']);
const supported=['hold','target','spring','range','scan'];
const onlyHold=['line','plane','rigid','symmetry'];
const finite=x=>Number.isFinite(x)&&Math.abs(x)<=1e10;
const needFrame=()=>fail('请先选择结构。','Choose a structure first.');
export const unitId=u=>({'Å':'A','°':'deg','Å³':'A3',ratio:'ratio',fraction:'fraction',symmetry:'symmetry'})[u];
function normalize(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.kind!=='string')
    fail('请检查约束定义。','Check the rule definition.');
  const {kind,mode='hold'}=input,r={kind,mode};
  if(!supported.includes(mode)||onlyHold.includes(kind)&&mode!=='hold')
    fail('此约束不支持所选方式。','This rule does not support the chosen mode.');
  if(!cellKinds.has(kind)&&!['symmetry','combo'].includes(kind))r.ids=input.ids;
  if(kind==='groupGap')r.other=input.other;
  if(kind==='height'||['line','plane'].includes(kind)&&input.refs!=null)r.refs=input.refs;
  if(['line','plane'].includes(kind)&&input.vector!=null)r.vector=input.vector;
  if(['position','center'].includes(kind)){r.axis=input.axis??'xyz';r.basis=input.basis??'cartesian';}
  if(['length','ratio','cellAngle'].includes(kind))r.axis=input.axis;
  if(kind==='combo')r.formula=input.formula;
  if(['spring','target'].includes(mode))r.target=input.target;
  if(['range','scan'].includes(mode)){r.lo=input.lo;r.hi=input.hi;}
  if(['range','spring'].includes(mode)){
    r.k=input.k;
    if(!finite(r.k)||!(r.k>0))fail('请输入正的弹簧常数。','Enter a positive spring constant.');
  }
  if(mode==='scan'){
    r.points=input.points;
    if(!Number.isSafeInteger(r.points)||r.points<2||r.points>101)
      fail('扫描点数应为 2 至 101 的整数。','Choose 2 to 101 scan points.');
  }
  return r;
}
function channels(r,make,frame){
  const parts=make(r);
  if(parts.length>1&&r.mode!=='hold')
    fail('指定目标、弹性或扫描时，每条约束请只选一个标量。','Select one scalar coordinate per target, restraint or scan.');
  const values=['target','spring'].includes(r.mode)?[r.target]:['scan','range'].includes(r.mode)?[r.lo,r.hi]:[];
  if(!values.every(finite)||values.length===2&&(r.mode==='range'?r.lo>=r.hi:r.lo===r.hi))
    fail('请检查目标值和上下限。区间须递增，扫描两端不能相同。','Use finite targets, increasing range limits and distinct scan endpoints.');
  if(values.some(x=>['distance','groupGap','length','ratio','volume'].includes(r.kind)&&x<=1e-7||
      ['angle','cellAngle'].includes(r.kind)&&!(x>0&&x<180)||r.kind==='torsion'&&Math.abs(x)>180))
    fail('距离、轴长、轴比和体积须为正。夹角须在 0° 与 180° 之间，二面角须在 ±180° 内。','Lengths, ratios and volumes must be positive. Use angles between 0° and 180° and torsions within ±180°.');
  return parts.map(c=>{
    const scale=c.unit==='°'?rad:1,initial=c.get(frame),delta=c.periodic?wrap:simple;
    if(!finite(initial))fail('初始约束值超出范围。','Initial rule value is out of range.');
    const target=(r.mode==='hold'?initial:(r.target??r.lo)*scale);
    const error=x=>{
      if(r.mode!=='range')return delta(x-target);
      const a=r.lo*scale,b=r.hi*scale;
      if(x>=a&&x<=b)return 0;
      const da=delta(x-a),db=delta(x-b);
      return Math.abs(da)<Math.abs(db)?da:db;
    };
    return {...c,initial,scale,delta,error,target,k:r.k};
  });
}
export function describeRule(frame,raw){
  if(!frame?.atoms?.length)needFrame();
  const r=normalize(raw);
  if(r.kind==='symmetry')return {unit:'symmetry',value:crystalSymmetry(frame).count};
  const c=channels(r,coordinateBuilder(frame),frame);
  return {unit:c[0].unit,value:c.length===1?c[0].initial/c[0].scale:null};
}

const springEnergy=(c,error)=>c.k==null?0:.5*c.k*error*error;
export function compileRules(start,raw=[],options={}){
  if(!Array.isArray(raw)||raw.length>64)fail('请将约束合并到 64 条以内。','Use no more than 64 rules.');
  const make=raw.length?coordinateBuilder(start):null,parts=[],rules=[],seen=new Set();
  const scans=[],hardCoordinates=new Map();
  let symmetry=null;
  for(const [index,input] of raw.entries()){
    const r=normalize(input);
    if(cellKinds.has(r.kind)&&options.cellMode==='fixed')fail('要约束晶胞，请在优化中先允许晶胞变化。','Enable a flexible cell before constraining cell parameters.');
    if(r.kind==='symmetry'){
      if(!symmetry)symmetry=crystalSymmetry(start);
    }else{
      const components=channels(r,make,start);
      if(!r.k&&components.length===1){
        const {mode,target,lo,hi,points,...geometry}=r;
        if(['distance','angle','torsion'].includes(r.kind)&&geometry.ids[0]>geometry.ids.at(-1))
          geometry.ids=geometry.ids.slice().reverse();
        const id=JSON.stringify(geometry),before=hardCoordinates.get(id);
        if(before&&(mode==='scan'||before.mode==='scan')){
          fail('约束 #'+before.number+' 和 #'+(index+1)+' 作用在同一自由度。请只保留一条扫描。',
            'Rules #'+before.number+' and #'+(index+1)+' affect the same coordinate. Keep just one scan.');
        }
        hardCoordinates.set(id,{number:index+1,mode});
      }
      if(r.mode==='scan'){
        if(options.mode!=='relax')fail('逐点扫描仅支持单结构优化。','Use a relaxed scan in single-structure optimization.');
        if(scans.length&&r.points!==scans[0].points)
          fail('第 '+(index+1)+' 条约束的点数不同。同步扫描请统一为 '+scans[0].points+' 点。',
            'Rule #'+(index+1)+' has a different count. Use '+scans[0].points+' points for each scan.');
        scans.push({index,unit:components[0].unit,...r});
      }
      components.forEach((c,i)=>parts.push({...c,rule:index+1,component:i+1}));
    }
    const key=JSON.stringify(r);
    if(seen.has(key))fail('已添加相同的约束，请删除重复项。','This rule was already added. Remove the duplicate.');
    seen.add(key);rules.push(structuredClone(r));
    if(parts.length>512)fail('约束分量太多，请缩小选择范围。','Too many components. Reduce the selection.');
  }
  const active=parts.length>0||symmetry!==null,hard=parts.some(c=>c.k==null)||symmetry!==null;
  return {rules,scan:scans[0]??null,scans,active,hard,count:parts.length,symmetryCount:symmetry?.count,
    // Reuse the exact coordinate convention without constructing the force Jacobian.
    restraintEnergy(f){
      let sum=0;
      for(const c of parts)if(c.k!=null)sum+=springEnergy(c,c.error(c.get(f)));
      return sum;
    },
    apply(f,space,constrain){
      const {size,base,move}=space,restoring=Array(size).fill(0),observations=[];
      const eps=1e-5;
      let penalty=0;
      if(symmetry)symmetry.apply(f,space,constrain);
      if(!parts.length)return {penalty,restoring,observations};
      const step=Array(size).fill(0),strains=space.bases.map((_,j)=>{
        step[base+j]=eps;const a=move(f,step);step[base+j]=-eps;const b=move(f,step);step[base+j]=0;
        return [a,b];
      });
      const test={...f,atoms:f.atoms.slice()};
      for(const c of parts){
        const value=c.get(f),err=c.error(value),energy=springEnergy(c,err);
        if(!Number.isFinite(err)||!finite(value))fail('约束值失效，请缩小步长。','Invalid rule value. Reduce the step length.');
        const goal=c.k!=null&&rules[c.rule-1].mode==='range'?value-err:c.target;
        observations.push({unit:c.unit,rule:c.rule,component:c.component,value:value/c.scale,
          goal:goal/c.scale,error:err/c.scale,energy});
        if(c.k!=null&&err===0)continue;
        const g=Array(size).fill(0);
        for(const i of c.ids){
          const position=f.atoms[i].position.slice();
          test.atoms[i]={...f.atoms[i],position};
          for(const k of axes){
            const x=position[k];position[k]=x+eps;const plus=c.get(test);
            position[k]=x-eps;const minus=c.get(test);position[k]=x;
            g[3*i+k]=c.delta(plus-minus)/(2*eps);
          }
          test.atoms[i]=f.atoms[i];
        }
        for(const [j,[a,b]] of strains.entries())g[base+j]=c.delta(c.get(a)-c.get(b))/(2*eps);
        if(!g.every(Number.isFinite))fail('约束在这里不可导。','The rule is not differentiable at this point.');
        if(c.k==null)constrain(g,err,c.rule);
        else{
          for(let i=0;i<size;i++)restoring[i]-=c.k*err*g[i];
          penalty+=energy;
        }
      }
      return {penalty,restoring,observations,atomCount:base/3,hasRestraint:parts.some(c=>c.k!=null)};
    }};
}
export function ruleTables(tables,index,projection,enthalpy){
  const {observations,penalty}=projection;
  if(!observations.length)return;
  const energy=tables.restraints??={columns:['frame','physical_eV','restraint_eV','objective_eV'],rows:[]};
  energy.rows.push([index,enthalpy,penalty,enthalpy+penalty]);
  if(projection.hasRestraint){
    const forces=tables.restraint_forces??={columns:['frame','atom','fx_eV_A','fy_eV_A','fz_eV_A'],rows:[]};
    for(let i=0;i<projection.atomCount;i++)forces.rows.push([index,i+1,...projection.restoring.slice(3*i,3*i+3)]);
  }
  for(const c of observations){
    const u=unitId(c.unit);
    const t=tables['constraint_'+u.toLowerCase()]??={columns:['frame','rule','component','value_'+u,'target_'+u,'error_'+u,'restraint_eV'],rows:[]};
    t.rows.push([index,c.rule,c.component,c.value,c.goal,c.error,c.energy]);
  }
}
