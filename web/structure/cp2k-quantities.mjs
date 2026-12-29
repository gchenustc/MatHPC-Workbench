// Shared labels and units for the CP2K analysis view and the DAT column picker.
export const tensorFields=['sxx','syy','szz','sxy','sxz','syx','syz','szx','szy'];
export const fileField=key=>'fileS'+key.slice(1);
export const groups={
  energy:['能量','Ha',{potential:'势能 / 计算能量',kinetic:'动能',mechanical:'动能 + 势能',conserved:'守恒量',
    energyChange:'优化能量变化',trajectoryEnergy:'轨迹注释能量',potentialAverage:'势能（运行平均）',kineticAverage:'动能（运行平均）'}],
  temperature:['温度与漂移','K',{temperature:'瞬时温度',temperatureAverage:'温度（运行平均）',reportedDrift:'CP2K 每原子能量漂移'}],
  pressure:['压力','bar',{pressure:'内部 / 瞬时压力',pressureAverage:'压力（运行平均）',
    targetPressure:'目标压力',pressureDeviation:'压力偏差',pressureTolerance:'压力容差'}],
  cell:['晶胞长度','Å',{a:'a',b:'b',c:'c'}],
  angles:['晶胞角度','°',{alpha:'α',beta:'β',gamma:'γ'}],
  volume:['晶胞体积','Å³',{volume:'体积',volumeAverage:'体积（运行平均）'}],
  stress:['主日志应力张量','GPa',Object.fromEntries(tensorFields.map(k=>[k,'FORCE_EVAL '+k.slice(1)]))],
  fileStress:['应力轨迹（.stress）','GPa',Object.fromEntries(tensorFields.map(k=>[fileField(k),'MOTION '+k.slice(1)]))],
  force:['原子力','Ha/bohr',{maxForce:'最大原子力',rmsForce:'RMS 原子力',atomFx:'Fx',atomFy:'Fy',atomFz:'Fz',atomF:'|F|'}],
  fileForce:['配套文件中的力','',{maxFileForce:'最大原子力',rmsFileForce:'RMS 原子力',
    fileAtomFx:'Fx',fileAtomFy:'Fy',fileAtomFz:'Fz',fileAtomF:'|F|'}],
  velocity:['原子速率','',{maxSpeed:'最大原子速率',rmsSpeed:'RMS 原子速率'}],
  gradient:['优化梯度','a.u.',{maxGradient:'最大梯度',rmsGradient:'RMS 梯度',
    maxGradientLimit:'最大梯度阈值',rmsGradientLimit:'RMS 梯度阈值'}],
  displacement:['优化位移','a.u.',{maxDisplacement:'最大位移',rmsDisplacement:'RMS 位移',
    maxDisplacementLimit:'最大位移阈值',rmsDisplacementLimit:'RMS 位移阈值'}],
  spin:['逐原子自旋布居','μB',{mullikenMax:'Mulliken 最大绝对值',hirshfeldMax:'Hirshfeld 最大绝对值',
    mullikenAtom:'Mulliken 所选原子',hirshfeldAtom:'Hirshfeld 所选原子'}],
  scf:['SCF','次',{scfSteps:'迭代次数'}],
  cpu:['耗时','s',{cpu:'每步耗时'}]
};
