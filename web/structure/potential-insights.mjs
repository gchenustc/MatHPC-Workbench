import {warningText as replicaNotes} from './potential-replica-labels.mjs';
import {warningText as watchNotes} from './potential-watch-labels.mjs';
import {warningText as crossNotes} from './potential-cross-check-labels.mjs';
import {consistencyFacts,warningText as derivativeNotes} from './potential-consistency-labels.mjs';
import {resultFacts as kineticFacts,warningText as kineticNotes} from './potential-kinetics-catalogue.mjs';
import {materialsFacts,warningText as materialsNotes} from './potential-materials-labels.mjs';
import {researchNotes} from './potential-research-notes.mjs';
import {warningText as referenceNotes} from './potential-reference-catalogue.mjs';
import {mountAnisotropy} from './potential-anisotropy.mjs';

// Extract guarded facts from the same tables that go into the archive. Keep
// the technical caveats one level deeper unless a result is not usable.
export function resultFacts(p,index,tr){
  const t=p.tables,facts=[],add=(name,value,unit='')=>{
    if(Number.isFinite(value)||typeof value==='string')facts.push([name,value,unit]);
  };
  if(t.region_samples?.rows[index]){
    const sample=t.region_samples.rows[index];
    add(tr('原构型','Input frame'),'#'+sample[1]);
    add(tr('参考压力','Reference P'),sample[5],'GPa');
    add(tr('参考温度','Reference T'),sample[6],'K');
    add(tr('最大力误差','Peak force error'),sample[10],'eV/Å');
    add(tr('对应原子','Worst site'),'#'+sample[11]);
  }
  if(t.review_rank?.rows.length){
    const first=t.review_rank.rows[0];
    add(tr('优先复算构型','Review first'),'#'+first[1]);
    add(tr('最大力矢量差','Max force spread'),first[7],'eV/Å');
    if(t.review_groups){
      const selected=t.review_groups.rows.filter(r=>p.settings.heldGroupId?r[1]===1:true);
      const total=k=>selected.reduce((sum,r)=>sum+r[k],0);
      add(p.settings.heldGroupId?tr('留出组漏报','Held-out misses'):tr('漏报数','Misses'),total(4));
      add(p.settings.heldGroupId?tr('留出组误报','Held-out false alarms'):tr('误报数','False alarms'),total(5));
    }
  }
  if(t.electronic_gaps?.rows.length){
    const rows=t.electronic_gaps.rows;
    add(tr('晶格温度组','Ionic temperatures'),rows.length);
    add(tr('可判定带隙的构型','Resolved gaps'),rows.reduce((s,r)=>s+r[2],0)+' / '+rows.reduce((s,r)=>s+r[1],0));
    if(rows.length===1)add(tr('可判定构型平均带隙','Mean resolved gap'),rows[0][3],'eV');
  }
  if(t.optical_peaks?.rows.length){
    const rows=t.optical_peaks.rows;
    add(tr('响应序列','Response records'),rows.length);
    if(rows.length===1){
      add(tr('相对谱最高峰','Strongest peak'),rows[0][7],'cm⁻¹');
      add(tr('频率分辨率','Frequency resolution'),rows[0][4],'THz');
    }
  }
  if(t.vdos_sum?.rows.length)add(tr('振动态密度峰','VDOS peak'),t.vdos_sum.rows[0][2],'THz');
  if(t.force_match?.rows.length)add(tr('留出集力误差','Held-out force RMSE'),t.force_match.rows[0][3],'eV/Å');
  if(t.constraint_scan){
    const rows=t.constraint_scan.rows;
    add(tr('扫描收敛点','Converged targets'),rows.filter(r=>r[6]===1).length+' / '+rows.length);
    const row=rows.find(r=>r[0]===index);
    if(row)add(tr('高于最低收敛值','Above converged minimum'),row[5],'eV');
  }
  if(t.restraints){
    const row=t.restraints.rows.find(r=>r[0]===index);
    if(row)add(tr('约束附加能','Restraint energy'),row[2],'eV');
  }
  if(t.rattle?.rows[index])add(tr('可动自由度','Degrees of freedom'),t.rattle.rows[index][1]);
  if(t.stability?.rows[0]){
    const [,,,error,,,min,stable,A]=t.stability.rows[0];
    add(tr('静水初筛','Hydrostatic screen'),stable===1?tr('正定','Positive'):stable===-1?tr('不稳定','Unstable'):
      stable===0?tr('临界','Marginal'):tr('待复核','Unresolved'));
    add(tr('最低刚度','Min stiffness'),min,'GPa');
    add(tr('应力残差','Stress mismatch'),error,'GPa');
    const hill=t.elasticity?.rows[2];
    if(hill){
      add(tr('体积模量 K','Bulk K'),hill[2],'GPa');add(tr('剪切模量 G','Shear G'),hill[3],'GPa');
      add(tr('杨氏模量 E','Young E'),hill[4],'GPa');add(tr('泊松比','Poisson ratio'),hill[5]);add(tr('各向异性 Aᵁ','Anisotropy Aᵁ'),A);
    }
  }
  if(t.strain){
    const row=t.strain.rows.find(r=>r[0]===index);
    if(row){add(tr('应变','Strain'),row[1],'%');add(tr('应力','Stress'),row[2],'GPa');add(tr('切线斜率','Local slope'),row[4],'GPa');}
  }
  if(t.vibration_check){
    const row=t.vibration_check.rows.find(r=>r[0]===index);
    if(row){add(tr('最低频率','Minimum'),row[6],'THz');add(tr('虚频采样','Imaginary samples'),row[7]);}
    const zpe=t.vibrational_thermo?.rows.find(r=>r[0]===index);
    if(zpe)add(tr('正频零点能','Positive-mode ZPE'),zpe[2],'eV');
    if(t.qha)add(tr('可拟合温点','Resolved T'),t.qha.rows.filter(r=>r[5]===1).length+' / '+t.qha.rows.length);
  }
  if(t.barrier?.rows[0]){
    const [peak,forward,reverse,reaction,interior,conv]=t.barrier.rows[0];
    const rough=conv!==1;
    add(rough?tr('正向采样峰差','Forward peak ΔE'):tr('正向能垒','Forward barrier'),forward,'eV');
    add(rough?tr('反向采样峰差','Reverse peak ΔE'):tr('反向能垒','Reverse barrier'),reverse,'eV');
    add(tr('终点 − 起点','End − start'),reaction,'eV');
    add(tr('最高点','Highest point'),interior?'#'+(peak+1):tr('无内部峰','No interior peak'));
  }
  if(t.dimer){
    const row=t.dimer.rows[index];if(row){add(tr('曲率','Curvature'),row[3],'eV/Å²');add(tr('旋转残差','Rotation residual'),row[4],'eV/Å²');}
  }
  if(t.pes)add(tr('高于采样最低点','Above sampled min'),t.pes.rows[index]?.[4],'eV');
  for(const name of ['adsorption','defects']){
    const row=t[name]?.rows.find(r=>r[0]===index);
    if(row){
      add(name==='defects'?tr('形成能','Formation energy'):tr('吸附能','Adsorption energy'),row.at(-3),'eV');
      add(tr('相对最低点','Above minimum'),row.at(-2),'eV');add(tr('位点排名','Site rank'),row.at(-1));
    }
  }
  if(t.surface)add(tr('平均表面能','Mean surface energy'),t.surface.rows[0]?.at(-1),'J/m²');
  if(t.interface)add(tr('分离功','Work of separation'),t.interface.rows[0]?.at(-1),'J/m²');
  consistencyFacts(p,tr,add);
  materialsFacts(p,index,tr,add);
  facts.push(...kineticFacts(p,index,tr));
  return facts;
}

export function resultNotes(tr){
  return {
    ...Object.fromEntries(Object.entries({...researchNotes,...referenceNotes,...materialsNotes,...kineticNotes,...derivativeNotes,...crossNotes,...watchNotes,...replicaNotes}).map(([key,labels])=>[key,tr(...labels)])),
    elastic_asymmetric:tr('原始刚度不对称超过 1%，请核对位移、力和模型精度。','Raw stiffness asymmetry exceeds 1%. Check strains, forces and model precision.'),
    elastic_nonhydrostatic:tr('参考应力与静水条件不符。先松弛体积与形状，再判定稳定性。','Stress is not hydrostatic at the specified pressure. Relax cell shape and volume first.'),
    elastic_indefinite:tr('修正刚度非正定，无法定义完整的方向杨氏模量。','Corrected stiffness is not positive definite. Directional moduli are unavailable.'),
    elastic_unrelaxed:tr('原子未充分松弛，请增加迭代步数。','Ions did not converge. Increase the relaxation limit.'),
    constraint_virial_unavailable:tr('压力仅含模型静态贡献，缺少约束维里项，未计算瞬时压力。','Pressure includes the static model term only. The constraint virial and instantaneous pressure are unavailable.'),
    elastic_residual:tr('参考结构残余力过大，请先优化原子。','Residual forces are too large. Relax ions first.'),
    negative_tangent:tr('此间隔应力随应变下降，请加密采样复核。','Stress drops with strain here. Refine the grid before drawing conclusions.'),
    vibration_forces:tr('残余力超过 0.03 eV/Å，请先优化原子。','Residual forces exceed 0.03 eV/Å. Relax ions first.'),
    vibration_imaginary:tr('存在虚频。热力学只列正频贡献，请复核结构及超胞收敛。','Imaginary frequencies detected. Thermal values cover positive modes only. Check geometry and supercell convergence.'),
    vibration_soft:tr('存在额外低频模式，已从热力学求和中排除。','Additional soft modes have been excluded from thermal sums.'),
    vibration_wave_limited:tr('仅预览部分相容的非 Γ 虚频，全部频率见数据表。','Only a subset of compatible non-Γ imaginary modes can be previewed. See tables for all frequencies.'),
    qha_unresolved:tr('部分体积或温度未得到可信的自由能极小值，请查看诊断。','Some points lack a resolved free-energy minimum. Inspect the diagnostics.')
  };
}

export function showAnisotropy(ui,packet,signal){
  const {el,tr,ref}=ui,t=packet.tables,holder=el('div','pw-special');
  const matrix=t.stiffness?.rows.map(row=>row.slice(2));
  if(!t.elasticity||t.stability?.rows[0]?.[7]!==1||!matrix||matrix.length!==6||!matrix.every(r=>r.length===6&&r.every(Number.isFinite))){
    holder.hidden=true;return holder;
  }
  const details=ref(el('details','pw-fold'),'directionPlot'),view=el('div');
  details.append(el('summary','',tr('三维各向异性 · 方向杨氏模量','3D anisotropy · Directional Young modulus')),view);
  let dispose;
  details.ontoggle=()=>{
    if(details.open){
      try{dispose=mountAnisotropy(view,matrix,{english:ui.english,signal});}
      catch{view.textContent=tr('请检查刚度矩阵。','Check the stiffness matrix.');}
    }else{dispose?.();dispose=null;}
  };
  holder.append(details);return holder;
}
