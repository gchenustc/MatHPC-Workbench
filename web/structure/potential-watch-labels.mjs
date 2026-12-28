import {catalogue as dynamics} from './potential-ensemble-settings.mjs';
import {partnerFields} from './potential-cross-check-labels.mjs';

// Keep the same baths, units, activation rules and ranges as the standard
// sampler. A check starts a new trajectory and never consumes another run.
export const commonFields=dynamics.ensembleRun.fields.map(f=>{
  if(f.key==='start')return {...f,options:f.options.slice(0,2),
    help:['选结构速度时不重新抽样。请先核实来源单位和质心平动。','Structure velocities are used without resampling. Check units and drift first.']};
  if(f.key==='saveEvery')return {...f,more:true,help:['首末帧和平衡段末帧始终保留。','The first, last and end-of-equilibration frames are always kept.']};
  if(f.key==='equilibration')return {...f,more:true};
  return f;
});
export const catalogue={
  trajectoryWatch:{
    group:'dynamics',bathControls:true,title:['动力学分歧监测','Monitor MD force disagreement'],
    hint:['只由主势推进。对照势抽查相同结构，超出阈值标出原子并继续运行。','Only the primary model drives MD. Other models check the same snapshots. An alert flags a site and the run continues.'],
    fields:[...partnerFields,
      {key:'watchEvery',label:['每隔几步复核','Check interval (steps)'],value:10,min:1,max:100000,step:1,
        help:['第 0 步、间隔步和末步都会复核并存帧。间隔越小，重算越多。','Check and keep step zero, the selected intervals and the last step. Shorter intervals cost more.']},
      {key:'warnForce',label:['力差提醒 (eV/Å)','Force alert (eV/Å)'],value:.2,min:0,max:10000,
        help:['任一原子的力矢量差长度超过此值时提醒。示例值需结合体系校准。','Flag a force-vector difference larger than this on any site. Calibrate the example threshold on your system.']},
      ...commonFields]
  }
};
export const warningText={
  watchSampling:['只有主势推进了动力学。对照段仅在抽样步重算，坐标和速度取自主势。未检查步可能有更大分歧。两势一致也可能有共同偏差。',
    'Only the primary model ran MD. Check models evaluated snapshots with the same coordinates and velocities. Unsampled steps can differ more. Agreement can hide shared errors.'],
  watchAlert:['发现原子力差超过提醒值。请查看首次超限与峰值，必要时用独立方法复算。','A force difference exceeds the alert level. Inspect the first event and the peak. Consider an independent calculation.']
};
export const noticeTitles={watchSampling:['抽样复核','Sampled checks'],watchAlert:['力差超限','Force alert']};
export const contextNotes=['watchSampling'];
export const plotChoices={trajectoryWatch:['watch_forces.max_difference_eV_A','watch_forces.rms_difference_eV_A',
  'watch_forces.threshold_eV_A','ensemble_trace.temperature_K','ensemble_trace.drift_eV']};
export const studyAxes={watch_forces:'time_fs'};
export const studyGroups={watch_forces:['model_index']};
export const studyTableNames={watch_forces:['抽样力差','Sampled force differences']};
export const studyColumnNames={
  checked_frame:['对照帧','Check frame'],max_difference_eV_A:['最大力差 (eV/Å)','Max force difference (eV/Å)'],
  rms_difference_eV_A:['均方根力差 (eV/Å)','RMS force difference (eV/Å)'],
  threshold_eV_A:['提醒值 (eV/Å)','Alert threshold (eV/Å)'],
  triggered:['已超限','Exceeded'],first_exceedance:['首次超限','First alert'],peak_difference:['最大分歧','Peak difference'],
  ...Object.fromEntries(['x','y','z'].map(a=>['difference_'+a+'_eV_A',['力差 '+a+' (eV/Å)','Force difference '+a+' (eV/Å)']]))
};
