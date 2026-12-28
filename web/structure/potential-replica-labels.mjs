import {commonFields} from './potential-watch-labels.mjs';

export const catalogue={
  seedReplicas:{
    group:'dynamics',bathControls:true,title:['多种子采样检查','Compare MD seeds'],
    hint:['同一起点独立抽取初速度，逐步统计生产段。查看种子差异、前后半程变化和有效样本数。','Start independently from the same geometry. Compare every production step across seeds, split the runs and estimate effective counts.'],
    fields:[
      {key:'seedList',value:'13, 31, 73',label:['随机种子','Random seeds'],wide:true,
        help:['填 2 至 8 个不同整数，用逗号或空格分开。每条轨迹从同一结构重新抽速。','Enter 2–8 distinct integers separated by spaces or commas. Each run draws velocities anew on the same structure.']},
      ...commonFields.filter(f=>!['start','removeDrift','seed'].includes(f.key)).map(f=>
        f.key==='initialK'?{...f,help:['多种子采样需设为正值，才能为每个种子独立生成初速。热浴温度单独设置。','Set a positive initial temperature for an independent velocity draw per seed. The bath has its own target.']}:
        f.key==='equilibration'?{...f,more:false}:f.key==='steps'?{...f,label:['每条总步数','Steps per run']}:f)
    ]
  }
};

export const metrics=[
  {key:'temperature',suffix:'K',unit:'K',name:['温度','Temperature']},
  {key:'potential',suffix:'eV_atom',unit:'eV',name:['每原子势能','Potential per atom']},
  {key:'pressure',suffix:'GPa',unit:'GPa',name:['瞬时压力','Instantaneous pressure']},
  {key:'volume',suffix:'A3',unit:'Å³',name:['体积','Volume']}
];
export const reasons=[
  ['已估计','Estimated'],['轨迹过短','Too short'],['近乎常量','Nearly constant'],
  ['相关未衰减','Correlation unresolved'],['有效样本少','Low effective count']
];
export const warningText={
  replicaRest:['初速温度为 0 K，各种子未独立抽取初速。请勿用跨种子标准误判断独立采样精度。',
    'No independent initial velocities were drawn at 0 K. Do not use the across-seed SE as evidence of independent sampling precision.'],
  replicaCheck:['各条轨迹只共用初始几何。生产段从平衡步之后开始，每步计入统计。不同初速度的 NVE 能量可以不同。',
    'Runs share only the initial geometry. Every step after equilibration enters the statistics. NVE energies can differ with initial velocities.'],
  replicaShort:['生产步不足、波动太小或有效样本不足时不推断收敛。查看各统计量的诊断。',
    'Too little production, variation or effective sampling prevents an assessment. Check each observable.'],
  replicaShift:['有前后半程均值或不同种子的均值明显偏离。试延长平衡和生产段，再比较起点及步长。',
    'Some means differ across halves or seeds. Extend equilibration and sampling, then compare starts and time steps.']
};
export const noticeTitles={replicaCheck:['独立起跑','Independent starts'],replicaRest:['初速相同','Shared start'],replicaShort:['证据不足','Limited sampling'],replicaShift:['均值偏离','Mean shift']};
export const contextNotes=['replicaCheck'];
export const plotChoices={seedReplicas:['replica_trace.running_K','replica_trace.running_eV_atom','replica_trace.temperature_K',
  'replica_trace.running_GPa','replica_trace.running_A3']};
export const studyAxes={replica_trace:'time_fs'},studyGroups={replica_trace:['seed_id']};
export const studyTableNames={replica_trace:['各轨迹与累积均值','Runs and running means'],replica_spread:['跨种子统计','Across seeds']};
export const studyColumnNames={seed_id:['随机种子','Seed'],replica_id:['轨迹编号','Run'],production_count:['生产步数','Production steps'],
  effective_count:['有效样本数','Effective count'],sampling_status:['统计状态代码','Sampling status code'],
  g_steps:['相关因子 (步)','Correlation factor (steps)'],split_flag:['半程均值偏离','Split mean flag'],seed_count:['种子数','Seed count']};
for(const {key,suffix,unit,name:[zh,en]} of metrics){
  const id='replica_'+key;
  studyTableNames[id]=[zh+' · 逐种子',en+' by seed'];
  studyAxes[id]='replica_id';
  for(const [prefix,cn,label] of [['running','累积均值','running mean'],['sample_mean','均值','mean'],['sample_sd','标准差','SD'],
    ['sample_se','标准误估计','SE estimate'],['early_mean','前半均值','first-half mean'],['late_mean','后半均值','second-half mean'],
    ['half_change','后减前','late minus early'],['seed_mean','跨种子均值','seed mean'],['seed_range','种子极差','seed range'],
    ['seed_sd','种子间标准差','between-seed SD'],['seed_se','种子间标准误','between-seed SE']])
    studyColumnNames[prefix+'_'+suffix]=[zh+cn+' ('+unit+')',en+' '+label+' ('+unit+')'];
  studyColumnNames[key+'_shift']=[zh+'种子差异提示',en+' seed flag'];
}
