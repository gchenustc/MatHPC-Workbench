// Rigid gamma line. NIST iprPy stacking_fault_map_2D uses a surface slab
// (one fault). A fully periodic cut has two, generally inequivalent, faults.
// https://www.ctcms.nist.gov/potentials/iprPy/notebook/stacking_fault_map_2D.html
import {pressureFactor,potentials} from './energy-calculator.mjs';
import {add,dot,norm,sub} from './periodic-distance.mjs';
import {fail,linspace} from './potential-study.mjs';
import {scale,volume} from './potential-finite-t-common.mjs';
import {distance,guardBudget,reciprocal,triple,vector} from './potential-materials-common.mjs';

export function layers(f,s){
  const periodic=f.pbc.filter(Boolean).length;
  if(!f.cell||periodic<2)
    fail('需要三轴周期体相或两轴周期薄片。','Use a periodic bulk or a slab with two periodic axes.');
  if(!(s.cut>0&&s.cut<1))fail('切面相位须在 0 与 1 之间，不含端点。','Use a cut strictly between 0 and 1.');
  const plane=triple(s.plane),direction=triple(s.direction,false),slab=periodic===2;
  if(dot(plane,direction)!==0)
    fail('方向不在面内，请使 hu + kv + lw = 0。','The shift must satisfy hu + kv + lw = 0.');
  if(slab&&plane.some((v,i)=>v&&f.pbc[i]))
    fail('薄片切面须平行于两个周期基矢。','The fault plane must be parallel to the two periodic vectors of the slab.');
  const normal=vector(reciprocal(f.cell),plane),translation=vector(f.cell,direction);
  // For primitive (h k l), planes repeat at spacing 1/|g|. V|g| includes
  // every piece of the oblique cut inside a periodic cell, once per interface.
  const spacing=1/norm(normal),area=volume(f)/spacing;
  if(!(spacing>1e-8&&area>1e-8&&norm(translation)>1e-8))
    fail('晶面间距、面积或滑移距离过小。','Degenerate plane spacing, area or translation.');
  const select=f.atoms.map(a=>{
    const p=dot(normal,sub(a.position,f.origin));
    if(!Number.isFinite(p)||Math.abs(p)>1e6)
      fail('请先将原子移回邻近晶胞。','Place the atoms near the reference cell first.');
    const q=p-s.offset;
    const phase=slab?q+(plane.includes(-1)?1:0):q-Math.floor(q+1e-10);
    return phase>=s.cut-1e-10;
  });
  const moved=select.filter(Boolean).length;
  if(!moved||moved===select.length)
    fail('切面两侧都需要原子，请检查层间位置或扩胞。','Both sides of the cut need atoms. Adjust the cut or expand the cell.');
  return {plane,direction,spacing,area,select,moved,translation,interfaces:slab?1:2};
}
export function slipPlan(f,s){
  layers(f,s);
  const n=f.atoms.length;
  guardBudget(n*s.points,s.points,n*s.points);
  if(n*n*s.points>5e6)fail('层间距离检查过大，请减少位点或采样点。','Reduce sites or samples for the cross-layer distance check.');
  return s.points;
}
export async function slip(ctx,f){
  const {api,s,warn}=ctx;
  const {plane,direction,spacing,area,select,moved,translation,interfaces}=layers(f,s);
  const curve=api.table('fault_line',['frame','shift_fraction','shift_A','energy_eV','excess_eV','gamma_J_m2','interlayer_min_A','max_force_eV_A']);
  const summary=api.table('fault_peak',['frame','h','k','l','u','v','w','fault_area_A2','spacing_A','interfaces','moved_sites',
    'peak_shift_A','sampled_peak_J_m2','sampled_min_J_m2','closure_J_m2']);
  const group=api.table('fault_sites',['frame','atom','shifted']);
  const d=distance(f),shiftLength=norm(translation);
  warn(interfaces===2?'matDoubleFault':'matSingleFault');
  if(interfaces===2&&spacing*Math.min(s.cut,1-s.cut)<potentials[s.model].cutoff)warn('matThinFault');
  let reference=null,peak=null,low=Infinity;
  for(const fraction of linspace(0,s.fraction,s.points)){
    const shift=scale(translation,fraction);
    const frame={...f,atoms:f.atoms.map((a,i)=>select[i]?{...a,position:add(a.position,shift)}:a)};
    let nearest=Infinity;
    for(const [i,a] of frame.atoms.entries())if(select[i])
      for(const [j,b] of frame.atoms.entries())if(!select[j])nearest=Math.min(nearest,d(a.position,b.position));
    if(nearest<1e-6)fail('平移后原子重叠，请检查切面和终点。','Overlapping sites after translation. Check the cut and end shift.');
    const r=await api.predict(frame);
    reference??=r.energy;
    const index=api.segment([r],[{step:curve.length,reactionDistance:shiftLength*fraction}]);
    const excess=r.energy-reference,gamma=excess*pressureFactor/(10*area*interfaces);
    const row=[index,fraction,shiftLength*fraction,r.energy,excess,gamma,nearest,r.maxForce];
    curve.push(row);
    if(!peak||gamma>peak[5])peak=row;
    low=Math.min(low,gamma);
  }
  const closure=direction.every(v=>Math.abs(s.fraction*v-Math.round(s.fraction*v))<1e-10)?curve.at(-1)[5]:null;
  if(closure!==null&&Math.abs(closure)>1e-4)warn('matSlipClosure');
  if(low< -1e-4)warn('matLowerFault');
  summary.push([peak[0],...plane,...direction,area,spacing,interfaces,moved,peak[2],peak[5],low,closure]);
  select.forEach((x,i)=>group.push([0,i+1,+x]));
}
