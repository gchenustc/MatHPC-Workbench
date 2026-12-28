// Two-sided derivatives of the *same* model's energy. Keep the original
// geometry in the result and retain all four energies for each comparison.
import {calculatorFrame,pressureFactor} from './energy-calculator.mjs';
import {atomNumber,baseSettings,checkBudget,choice,fail,number,requireBulk,study} from './potential-study.mjs';
import {deform} from './potential-mechanics.mjs';
import {det3} from './lattice-geometry.mjs';

export {catalogue} from './potential-consistency-labels.mjs';

const pairs=[[0,0],[1,1],[2,2],[1,2],[0,2],[0,1]];
const directions=axis=>[...axis].map(c=>'xyz'.indexOf(c));
function count(s){
  return 1+4*((s.axes?.length??0)+(s.strain?6:0));
}
export function settings(raw,v){
  const f=calculatorFrame(raw),s=baseSettings(raw,v);
  s.inspect=choice(v.inspect??'both',['forces','stress','both']);
  if(s.inspect!=='stress'){
    s.site=atomNumber(v.site??1,f.atoms.length);
    s.axes=choice(v.axes??'xyz',['xyz','x','y','z']);
    s.delta=number(v.delta??.005,1e-5,.1,'位移 (Å)','Displacement (Å)');
    s.forceTolerance=number(v.forceTolerance??.03,1e-6,100,'力差限值','Force tolerance');
  }
  if(s.inspect!=='forces'){
    if(!f.pbc.every(Boolean))fail('非三维周期体系请选择「仅力」。','For open boundaries choose Forces only.');
    requireBulk(f);
    s.strain=number(v.strain??.001,1e-6,.03,'应变','Strain');
    s.stressTolerance=number(v.stressTolerance??.3,1e-5,1e4,'应力差限值','Stress tolerance');
  }
  checkBudget(f.atoms.length,1,count(s));
  return s;
}

function displace(f,site,axis,d){
  const atoms=f.atoms.slice(),a=atoms[site-1],position=a.position.slice();
  position[axis]+=d;
  if(position[axis]===a.position[axis])fail('坐标精度不足，请增大位移或将原子放回晶胞内。',
    'Displacement lost to rounding. Increase it or wrap the atoms into the cell.');
  atoms[site-1]={...a,position};
  return {...f,atoms};
}

export async function run(raw,input,options={}){
  const f=calculatorFrame(raw),s=settings(raw,{...input,task:'derivativeCheck'});
  const api=study(s,options,count(s)),base=await api.predict(f);
  const warnings=new Set(['derivativeScope']);
  const stable=(value)=>{if(!Number.isFinite(value))fail('模型没有返回有效能量或导数。','Missing or non-finite model energy or derivative.');return value;};
  stable(base.energy);
  if(s.strain&&(!base.stress||base.stress.length!==3||base.stress.some(a=>a.length!==3||!a.every(Number.isFinite))))
    fail('该模型没有有效应力，请改为「仅力」。','The model did not return finite stress. Choose Forces only.');
  if(base.stress)for(const [i,j] of pairs){
    const a=stable(base.stress[i]?.[j]),b=stable(base.stress[j]?.[i]);
    if(Math.abs(a-b)>1e-8*Math.max(1,Math.abs(a),Math.abs(b)))
      fail('该模型返回了不对称应力，无法比较。','The model returned asymmetric stress. Cannot compare.');
  }
  async function compare(table,component,step,reported,scale,threshold,geometry){
    const samples=[];
    for(const h of [step,step/2]){
      const minus=await api.predict(geometry(-h)),plus=await api.predict(geometry(h));
      samples.push([stable(minus.energy),stable(plus.energy),stable(scale*(plus.energy-minus.energy)/(2*h))]);
      for(const r of [minus,plus])for(const w of r.warnings??[])warnings.add(w);
    }
    const [[minus,plus,large],[minusSmall,plusSmall,small]]=samples;
    const discrepancy=Math.abs(small-reported),sensitivity=Math.abs(small-large);
    // A large change under step halving is inconclusive even if either value
    // happens to agree. Do not extrapolate across a discontinuity or a cutoff.
    const unstable=sensitivity>threshold,flag=discrepancy>threshold;
    if(unstable)warnings.add('derivativeStep');
    if(flag)warnings.add('derivativeMismatch');
    table.push([component,step,reported,large,small,discrepancy,sensitivity,+flag,+unstable,minus,plus,minusSmall,plusSmall]);
  }
  function table(key,unit,step){
    return api.table(key,['component',step,...['reported','coarse','fine','discrepancy','sensitivity'].map(k=>k+'_'+unit),
      'over_tolerance','step_sensitive','E_minus_eV','E_plus_eV','E_minus_half_eV','E_plus_half_eV']);
  }
  if(s.axes){
    const rows=table('force_derivatives','eV_A','displacement_A');
    for(const axis of directions(s.axes))await compare(rows,axis+1,s.delta,stable(base.forces?.[s.site-1]?.[axis]),-1,
      s.forceTolerance,d=>displace(f,s.site,axis,d));
  }
  if(s.strain){
    const rows=table('stress_derivatives','GPa','strain');
    const volume=Math.abs(det3(f.cell));
    // Engineering shear gamma acts as gamma/2 in the two off-diagonals.
    // Derivative is with respect to gamma, so there is no extra factor of two.
    for(const [k,[i,j]] of pairs.entries()){
      const a=base.stress[i][j],b=base.stress[j][i];
      await compare(rows,k+1,s.strain,(a+b)*pressureFactor/2,pressureFactor/volume,s.stressTolerance,
        d=>deform(f,i,j,d,true).frame);
    }
  }
  options.signal?.throwIfAborted?.();
  api.segment([base],[{step:0,warnings:[...warnings]}]);
  return api.finish();
}
