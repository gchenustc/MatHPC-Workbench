import {calculatorFrame,pressureFactor} from './energy-calculator.mjs';
import {baseSettings,choice,checkBudget,fail,freeFrame,linspace,number,progressSlice,requireBulk,study} from './potential-study.mjs';
import {optimizerSettings,relaxGeometry} from './potential-optimization.mjs';
import {add,sub,cross,dot} from './periodic-distance.mjs';
import {elasticProperties} from './elastic-tensor.mjs';

export const mechanicalTasks={
  elastic:['elastic','弹性与稳定性','Elasticity & stability','从 6 组正负应变计算刚度、模量和方向杨氏模量。请先松弛到目标压力。','Use six strain pairs for stiffness, moduli and directional elasticity. Relax to the pressure of interest first.'],
  uniaxial:['elastic','单轴拉伸或压缩','Uniaxial strain','固定横向晶胞，沿结构坐标轴施加应变。','Strain a Cartesian axis while holding the transverse cell fixed.'],
  shear:['elastic','剪切失稳筛查','Shear screen','按工程剪应变加载，标出负切线区间。','Apply simple shear and flag intervals with a negative tangent.']
};
export function mechanicsSettings(frame,v){
  const s=baseSettings(frame,v);
  requireBulk(calculatorFrame(frame));freeFrame(frame);
  if(v.task==='elastic'){
    s.strainPct=number(v.strainPct??.5,.01,3,'应变幅度 (%)','Strain amplitude (%)');
    s.pressureSource=choice(v.pressureSource??'measured',['measured','specified']);
    if(s.pressureSource==='specified')s.correctionGPa=number(v.correctionGPa??0,-1000,1000,'修正压力','Correction pressure');
    s.hydroTolerance=number(v.hydroTolerance??.2,1e-5,100,'静水残差容限','Hydrostatic tolerance');
  }else{
    const shear=s.mode==='shear';
    s.strainAxis=choice((shear?v.shearAxis:v.axis)??(shear?'xy':'x'),shear?['xy','yx','xz','zx','yz','zy']:['x','y','z']);
    s.strainValues=linspace(number(v.startStrain??0,-40,80,'起始应变 (%)','Initial strain (%)'),
      number(v.endStrain??10,-40,80,'终止应变 (%)','Final strain (%)'),number(v.points??11,3,101,'采样点','Points',true));
  }
  if(v.relaxIons)s.relax=optimizerSettings(frame,{model:s.model,cellMode:'fixed',optimizer:'lbfgs',steps:v.steps??50,
    tolerance:v.tolerance??.003,maxStep:v.maxStep??.05});
  const count=s.strainValues?.length??13;
  checkBudget(frame.atoms.length,count,count*((s.relax?.steps??0)+1));
  return s;
}

// Tensor shear strain = engineering shear / 2. Order xx yy zz yz xz xy.
const pairs=[[0,0],[1,1],[2,2],[1,2],[0,2],[0,1]];
const symbols=['xx','yy','zz','yz','xz','xy'];
const vec=t=>pairs.map(([i,j])=>(t[i][j]+t[j][i])/2);
export function deform(f,i,j,x,symmetric){
  const F=[[1,0,0],[0,1,0],[0,0,1]];
  if(i!==j&&symmetric){F[i][j]+=x/2;F[j][i]+=x/2;}else F[i][j]+=x;
  const transform=v=>F.map(row=>dot(row,v));
  const cell=f.cell.map(transform),atoms=f.atoms.map(a=>({...a,position:add(f.origin,transform(sub(a.position,f.origin)))}));
  return {F,frame:{...f,cell,atoms}};
}
function cauchy(r){
  if(!r.stress?.length||!r.stress.every(row=>row.every(Number.isFinite)))
    fail('该模型没有返回有效应力。','This model did not return a finite stress tensor.');
  return r.stress.map(row=>row.map(x=>x*pressureFactor));
}
// Pull back Cauchy stress to S = det(F) F^-1 sigma F^-T before differencing.
// At the reference cell dE_green = sym(dF). Differencing sigma instead would
// already include load terms and would count the pressure correction twice.
function materialStress(F,stress){
  const det=dot(F[0],cross(F[1],F[2]));
  const rows=F.map((_,i)=>cross(F[(i+1)%3],F[(i+2)%3]));
  const inv=rows.map((_,i)=>rows.map(row=>row[i]/det));
  return vec(inv.map(a=>inv.map(b=>det*dot(a,stress.map(r=>dot(r,b))))));
}
// Birch coefficients for hydrostatic pressure P (>0 in compression).
// https://www.sciencedirect.com/science/article/abs/pii/S0020722514002444
export function hydrostaticStiffness(C,p){
  return C.map((row,i)=>row.map((c,j)=>c+(i===j?-p:i<3&&j<3?p:0)));
}
function tensorTables(api,s,r,columns,allConverged){
  const raw=columns.map((_,i)=>columns.map(c=>c[i])),a=elasticProperties(raw);
  const sigma=vec(cauchy(r)),measured=-(sigma[0]+sigma[1]+sigma[2])/3,p=s.correctionGPa??measured;
  const residual=Math.max(...sigma.map((x,i)=>Math.abs(i<3?x+p:x)));
  const corrected=hydrostaticStiffness(a.C,p),b=elasticProperties(corrected);
  const warnings=[];
  if(a.state==='asymmetric')warnings.push('elastic_asymmetric');
  if(residual>s.hydroTolerance)warnings.push('elastic_nonhydrostatic');
  if(!allConverged)warnings.push('elastic_unrelaxed');
  if(r.maxForce>(s.relax?.tolerance??.03))warnings.push('elastic_residual');
  const resolved=warnings.length===0;
  const stable=b.state==='positive';
  if(!stable)warnings.push('elastic_indefinite');
  const matrices=[['material_raw',raw],['material',a.C],['stiffness',corrected]];
  for(const [key,matrix] of matrices){
    const table=api.table(key,['frame','voigt',...symbols.map(k=>k+'_GPa')]);
    matrix.forEach((row,i)=>table.push([0,i+1,...row]));
  }
  const spectrum=api.table('kelvin',['frame','mode','stiffness_GPa']);
  b.values.forEach((v,i)=>spectrum.push([0,i+1,v]));
  api.table('stability',['frame','P_reference_GPa','P_applied_GPa','residual_GPa','asymmetry_GPa','asymmetry_ratio',
    'min_kelvin_GPa','stable','anisotropy']).push([0,measured,p,residual,a.asymmetry,a.ratio,b.values[0],
      resolved?(stable?1:b.state==='negative'?-1:0):null,resolved&&stable?b.anisotropy:null]);
  if(stable&&resolved){
    const rows=api.table('elasticity',['frame','average','K_GPa','G_GPa','E_GPa','poisson']);
    for(const [i,{K,G,E,nu}] of [b.voigt,b.reuss,b.hill].entries())rows.push([0,i+1,K,G,E,nu]);
  }
  return warnings;
}

export async function runMechanics(input,s,options={}){
  const f=calculatorFrame(input),count=s.strainValues?.length??13;
  const api=study(s,options,count),series=[],points=[];
  let allConverged=true;
  async function sample(frame,point={}){
    const step=series.length;
    let r;
    if(s.relax){
      const result=await relaxGeometry(frame,s.relax,{...options,progress:progressSlice(options.progress,step,count)});
      const summary=result.summaries[0];
      r=result.series[0].at(-1);
      point.iteration=summary.points.at(-1).step;
      point.residual=summary.points.at(-1).residual;
      if(summary.status!=='converged'){point.warnings=['elastic_unrelaxed'];allConverged=false;}
    }else r=await api.predict(frame);
    points.push({step,...point});series.push(r);return r;
  }
  if(s.mode==='elastic'){
    const base=await sample(f),h=s.strainPct/100,columns=[];
    const probes=api.table('probes',['frame','component','strain_pct',...symbols.map(k=>'S_'+k+'_GPa')]);
    for(const [k,[i,j]] of pairs.entries()){
      const values=[];
      for(const x of [-h,h]){
        const {F,frame}=deform(base.frame,i,j,x,true);
        const r=await sample(frame,{stage:k+1,percent:100*x});
        const value=materialStress(F,cauchy(r));
        probes.push([series.length-1,k+1,100*x,...value]);
        values.push(value);
      }
      columns.push(values[1].map((x,j)=>(x-values[0][j])/(2*h)));
    }
    const flags=tensorTables(api,s,base,columns,allConverged);
    for(const point of points)point.warnings=flags;
  }else{
    const i='xyz'.indexOf(s.strainAxis[0]),j=s.mode==='shear'?'xyz'.indexOf(s.strainAxis[1]):i;
    const rows=api.table('strain',['frame','strain_pct','stress_GPa','delta_eV','slope_GPa','negative_tangent','converged']);
    let last=null;
    for(const [k,pct] of s.strainValues.entries()){
      const r=await sample(deform(f,i,j,pct/100,false).frame,{percent:pct});
      const stress=cauchy(r)[i][j],valid=!points[k].warnings;
      const slope=valid&&last?.valid?100*(stress-last.stress)/(pct-last.pct):null;
      if(slope!==null&&slope<0)points[k].warnings=['negative_tangent'];
      rows.push([k,pct,stress,r.energy-series[0].energy,slope,slope===null?null:+(slope<0),s.relax?+valid:null]);
      last={stress,pct,valid};
    }
  }
  api.segment(series,points,allConverged?'completed':'step-limit');
  return api.finish();
}
