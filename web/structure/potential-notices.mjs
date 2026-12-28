// The longer interpretation is shared with the offline report. Keep actions and
// scientific limits visible here even when the user never opens the full note.
import * as replicas from './potential-replica-labels.mjs';
import * as watch from './potential-watch-labels.mjs';
import * as cross from './potential-cross-check-labels.mjs';
import * as derivatives from './potential-consistency-labels.mjs';
import {noteLabels} from './potential-curves.mjs';

import {noticeTitles,contextNotes} from './potential-kinetics-catalogue.mjs';

import {noticeTitles as materialTitles,contextNotes as materialContext} from './potential-materials-labels.mjs';

const titles={
  ...cross.noticeTitles,...watch.noticeTitles,...replicas.noticeTitles,...derivatives.noticeTitles,...materialTitles,...noticeTitles,
  dense:['近邻偏多','High coordination'],
  isolated:['孤立原子','Isolated sites'],
  close:['原子过近','Short contact'],
  extreme:['极端压力','Extreme pressure'],
  nonbulk:['无体压力','No bulk pressure'],
  pressure_rise:['膨胀时压力上升','Pressure rises on expansion'],
  orb_limit:['近邻数达上限','Neighbor cap reached'],
  eos_unresolved:['状态方程拟合不可靠','Unreliable EOS fit'],
  ensembleNoCellTrial:['生产段未调压','No production cell trials'],
  ensembleNoAcceptedCell:['调压试探全被拒绝','All cell trials rejected'],
  ensembleNoVolumeSpread:['体积波动不足','No volume fluctuations'],
  ensembleNoProduction:['平衡后无样本','No production samples'],
  biasDisconnected:['窗口不连通，未合并','Disconnected windows, no merge'],
  biasFitFailed:['自由能拟合未收敛','Free-energy fit unconverged'],
  biasShort:['有效采样不足','Too few effective samples'],
  biasEstimate:['重加权需复核','Check reweighting'],
  biasExchange:['仅离散状态','Discrete states only'],
  biasCoarseGrid:['自由能网格过粗','Coarse free-energy grid'],
  biasRestart:['已继承历史','Restart history included'],
  biasWalls:['仅限墙内','Inside walls only'],
  biasLearn:['学习坐标需独立验证','Validate learned coordinates'],
  phonon_sampling:['采样误差超限','Sampling error above tolerance'],
  phonon_centroid:['质心仍有残余力','Residual centroid forces'],
  phonon_not_converged:['自洽未收敛，仅试探值','Unconverged, trial values only'],
  phonon_cubic_asymmetry:['三阶导数不对称','Asymmetric cubic terms'],
  phonon_degenerate:['目标模态简并','Degenerate target mode'],
  phonon_broadening:['半宽变化超过 20%','Half-width varies by over 20%'],
  phonon_broad:['频率修正超过 10%','Frequency shift over 10%'],
  phonon_truncation:['三体截断，仅作对照','Truncated triplets, checks only'],
  phonon_no_tau:['弛豫时间不可用','Relaxation time unavailable'],
  phonon_skipped:['已排除低频通道','Low-frequency channels omitted'],
  phonon_mapping:['位移过大，检查位点','Check site mapping'],
  phonon_asymmetry:['动力学矩阵偏离厄米性','Non-Hermitian dynamical matrix'],
  phonon_zero_force:['参考力全零，无比值','Zero reference forces, no ratio'],
  phonon_rank:['位移不全，力常数不定','Insufficient displacement rank'],
  phonon_condition:['位移独立性不足','Ill-conditioned displacements'],
  phonon_holdout:['留出误差需复核','Check held-out error'],
  phonon_bath:['未确认全程 NVE','NVE unconfirmed'],
  phonon_drift:['温差超过均温的 20%','Temperature drift over 20%'],
  phonon_short:['采样不足 1 ps','Under 1 ps sampled'],
  dho_overdamped:['临界或过阻尼，无振荡寿命','Critical or overdamped, no lifetime'],
  dho_unresolved:['谱峰未分辨，无寿命','Unresolved peak, no lifetime'],
  dho_blocks:['分块证据不足，无寿命','Inadequate blocks, no lifetime'],
  dho_mismatch:['单峰拟合存疑','Check single-peak fit'],
  vibration_forces:['残余力偏大','Large residual forces'],
  vibration_imaginary:['存在虚频，仅统计正频','Imaginary modes, positive modes summed'],
  vibration_soft:['已排除额外软模','Extra soft modes excluded'],
  vibration_wave_limited:['仅预览部分非 Γ 虚频','Limited non-Γ mode preview'],
  finiteReference:['缺参考，仅模型内比较','No calibration, within-model only'],
  finiteShort:['采样不足，暂不定量','Insufficient statistics'],
  finiteOrder:['有序性未确认','Order unconfirmed'],
  finiteMC:['有限步 MC，仅看趋势','Short MC, trends only'],
  finiteDefect:['缺陷分支未参与排序','Defect branch excluded'],
  finiteSite:['位点位移超限','Site displacement out of range'],
  finiteJump:['体积跳变，差分已屏蔽','Volume jump, response masked'],
  finiteClassical:['经典近似','Classical approximation'],
  finiteElastic:['有限温度切线需复核','Check finite-T tangent'],
  finiteScan:['依赖温度扫描速率','Scan-rate dependent'],
  finiteIntegration:['积分未验证，暂不定量','Unverified integration'],
  finiteCOM:['固定质心的经典模型','Classical fixed-COM model'],
  finitePhase:['体相近似，相界未确认','Approximate phase boundary'],
  finiteCoexist:['仅作筛查，未确认熔点','Screening only, melting point unknown'],
  regions_scope:['按参考条件分区','Reference conditions'],
  regions_unheld:['未留出整组','No source held out'],
  regions_empty:['部分区间未采样','Unsampled regions'],
  review_no_spot:['无合适的低分歧对照','No eligible low-spread control'],
  review_short:['候选不足，部分名额留空','Some review slots unfilled'],
  ref_unverified:['模型分歧仅作复算线索','Disagreement flags candidates only'],
  ref_stress_missing:['部分应力缺失','Incomplete stress'],
  ref_no_holdout:['无完整留出组','No complete holdout'],
  ref_sparse:['样本不足，泛化未知','Too few samples to generalize'],
  ref_baseline:['缺同组能量参照','Missing energy baseline'],
  ref_fractional:['部分占据，带隙留空','Fractional occupations, no gap estimate'],
  ref_no_gap:['无法推断带隙','Gap undetermined'],
  ref_coverage:['能量网格覆盖不全','Incomplete energy coverage'],
  ref_grid:['能量网格过粗','Coarse energy grid'],
  ref_window:['能窗外仍有贡献','Contributions outside window'],
  ref_electrical:['电学响应来自导入','Imported electrical response'],
  ref_silent:['涨落不足，峰位留空','No resolvable peaks'],
  ref_short:['电响应采样偏短','Short response trace'],
  elastic_asymmetric:['刚度不对称超过 1%','Stiffness asymmetry over 1%'],
  elastic_nonhydrostatic:['非静水，先松弛晶胞','Nonhydrostatic, relax cell first'],
  elastic_indefinite:['刚度非正定，无方向模量','Indefinite stiffness, no directional moduli'],
  elastic_unrelaxed:['原子未松弛','Ions unconverged'],
  constraint_virial_unavailable:['缺约束维里，仅静态压力','No constraint virial, static pressure only'],
  diffusionDriven:['变温或变压，暂不报扩散系数','Changing setpoint, no diffusion estimate'],
  elastic_residual:['残余力过大，先优化','Large residual forces, relax first'],
  negative_tangent:['应力随应变下降','Falling stress with strain'],
  qha_unresolved:['部分自由能极小值未确定','Unresolved free-energy minima']
};

const context=new Set([...cross.contextNotes,...watch.contextNotes,...replicas.contextNotes,...derivatives.contextNotes,...materialContext,...contextNotes,'biasRestart','biasExchange','biasWalls','phonon_skipped','finiteClassical',
  'finiteCOM','ref_electrical','vibration_wave_limited','nonbulk']);

// Unknown codes in imported result packets must remain readable as plain text.
export function noticeIndex(tr){
  const index=new Map();
  for(const [key,text] of Object.entries(noteLabels(tr))){
    index.set(key,{label:Object.hasOwn(titles,key)?tr(...titles[key]):text,
      text,tone:context.has(key)?'value':'risk'});
  }
  return index;
}

export function createResultNotices(ui,host,pause){
  const {el,win,tr}=ui,reading=win.rdtReading,index=noticeIndex(tr);
  const status=el('strong','rd-caution'),values=el('div','pw-result-values');
  const list=el('div','pw-notices'),heading=el('div','rd-reading-actions');
  host.append(status,values,heading,list);
  let last;
  function render(keys){
    const issues=[...new Set(keys)].map(key=>index.get(key)??{label:key,text:key,tone:'risk'});
    const warn=issues.some(i=>i.tone==='risk');
    heading.hidden=list.hidden=!issues.length;
    heading.replaceChildren();list.replaceChildren();
    if(!issues.length)return;
    const title=warn?tr('需要留意','Check before use'):tr('结果说明','Interpretation');
    heading.append(el('strong',warn?'rd-caution':'rd-key',title+' · '+issues.length));
    if(reading&&issues.length>1){
      const detail=reading.details(tr('查看全部','See all'),title,issues);
      detail.addEventListener('click',pause);
      heading.append(detail);
    }
    for(const issue of issues){
      const tag=reading&&issue.text!==issue.label?reading.hint(issue.label,issue.text):el('span','',issue.text);
      tag.dataset.tone=issue.tone;
      if(reading){tag.addEventListener('focus',pause);tag.addEventListener('pointerenter',pause);}
      list.append(tag);
    }
  }
  return ({warnings,convergence,delta,units})=>{
    host.hidden=!warnings.length&&!convergence&&!delta&&!units;
    status.hidden=!convergence;
    status.textContent=convergence;
    values.hidden=!delta&&!units;
    values.replaceChildren();
    if(delta)values.append(el('span','rd-key',delta));
    if(units)values.append(el('span','',units));
    if(!last||last.length!==warnings.length||last.some((key,i)=>warnings[i]!==key)){
      last=warnings.slice();
      render(warnings);
    }
  };
}
