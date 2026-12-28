const force=v=>v.inspect!=='stress',stress=v=>v.inspect!=='forces';
export const catalogue={
  derivativeCheck:{group:'evaluation',
    title:['能量与导数自检','Energy derivative check'],
    hint:['对原子做正负位移，对晶胞做正负应变。对比原始步长和半步长下的中心差分。只检验同一势的数值自洽性，不衡量材料预测精度。固定的方向也按未投影的原始力检查。',
      'Offset an atom and strain the cell in both directions. Compare central differences at full and half steps. Tests internal consistency, not predictive accuracy. Checks raw forces even along constrained axes.'],
    fields:[
      {key:'inspect',value:'both',label:['检查项','Check'],options:[['both','力和应力','Forces and stress'],['forces','仅力','Forces only'],['stress','仅应力','Stress only']],
        help:['全部分量需 37 次单点。应力需要三轴周期晶胞，按拉伸为正。','All components use 37 single points. Stress requires full periodicity and is positive in tension.']},
      {key:'site',value:1,min:1,step:1,label:['原子行号','Atom row'],when:force,help:['从 1 开始，按结构中的顺序。','One-based row in the structure.']},
      {key:'axes',value:'xyz',options:[['xyz','三个轴','All axes'],...['x','y','z'].map(x=>[x,x.toUpperCase(),x.toUpperCase()])],
        label:['结构坐标轴','Cartesian axes'],when:force},
      {key:'delta',value:.005,min:1e-5,max:.1,label:['位移 (Å)','Displacement (Å)'],when:force,more:true},
      {key:'strain',value:.001,min:1e-6,max:.03,label:['应变','Strain'],when:stress,more:true,
        help:['0.001 表示 0.1%。剪切用工程应变，两个对称分量各取一半。','0.001 means 0.1%. Engineering shear is split equally between symmetric components.']},
      {key:'forceTolerance',value:.03,min:1e-6,max:100,label:['力差限值 (eV/Å)','Force tolerance (eV/Å)'],when:force,more:true},
      {key:'stressTolerance',value:.3,min:1e-5,max:1e4,label:['应力差限值 (GPa)','Stress tolerance (GPa)'],when:stress,more:true}
    ]}
};
export const warningText={
  derivativeScope:['力分量 1–3 对应 X、Y、Z，应力 1–6 对应 XX、YY、ZZ、YZ、XZ、XY。差值取半步差分与模型值之差的绝对值。两档差分与每次单点能量保存在表格中。',
    'Force 1–3 = X, Y, Z. Stress 1–6 = XX, YY, ZZ, YZ, XZ, XY. The absolute error uses the half-step derivative. Both estimates and all perturbed energies are in the tables.'],
  derivativeStep:['步长减半后差分变化超过限值。先调整步长，检查近邻变化和数值精度。','Halving the step changes a derivative beyond tolerance. Vary the step and check neighbors and numerical precision.'],
  derivativeMismatch:['至少一个半步差分与模型值的差距超过所设限值。请核对相应分量、符号和步长敏感性。','At least one half-step estimate differs from the model by more than the selected tolerance. Check the component, sign and step sensitivity.']
};
export const noticeTitles={
  derivativeScope:['分量与方法','Components and method'],derivativeStep:['步长敏感','Step sensitive'],
  derivativeMismatch:['导数差值超限','Derivative discrepancy']
};
export const contextNotes=['derivativeScope'];
export const plotChoices={derivativeCheck:['force_derivatives.discrepancy_eV_A','stress_derivatives.discrepancy_GPa',
  'force_derivatives.sensitivity_eV_A','stress_derivatives.sensitivity_GPa']};
export const studyTableNames={
  force_derivatives:['力 · 数值自检','Force derivatives'],stress_derivatives:['应力 · 数值自检','Stress derivatives']
};
export const studyAxes={force_derivatives:'component',stress_derivatives:'component'};
export const studyColumnNames={
  component:['分量序号','Component'],displacement_A:['位移 (Å)','Displacement (Å)'],strain:['工程应变','Engineering strain'],
  over_tolerance:['差值超限','Over tolerance'],step_sensitive:['步长敏感','Step sensitive'],
  E_minus_eV:['负向能量 (eV)','E at −h (eV)'],E_plus_eV:['正向能量 (eV)','E at +h (eV)'],
  E_minus_half_eV:['负半步能量 (eV)','E at −h/2 (eV)'],E_plus_half_eV:['正半步能量 (eV)','E at +h/2 (eV)']
};
for(const [code,unit] of [['eV_A','eV/Å'],['GPa','GPa']]){
  for(const [id,zh,en] of [['reported','模型值','Model'],['coarse','全步差分','Full step'],['fine','半步差分','Half step'],
      ['discrepancy','绝对差值','Absolute difference'],['sensitivity','两档变化','Step sensitivity']])
    studyColumnNames[id+'_'+code]=[zh+' ('+unit+')',en+' ('+unit+')'];
}
export function consistencyFacts(packet,tr,add){
  if(packet.settings.mode!=='derivativeCheck')return;
  for(const [name,unit,axes] of [['force','eV/Å',['X','Y','Z']],['stress','GPa',['XX','YY','ZZ','YZ','XZ','XY']]]){
    const table=packet.tables[name+'_derivatives'];
    if(!table?.rows.length)continue;
    const worst=table.rows.reduce((a,b)=>a[5]>=b[5]?a:b);
    const label=name==='force'?tr('原子 #','Atom #')+packet.settings.site:tr('应力','Stress');
    add(label+' · '+axes[worst[0]-1]+' '+tr('最大差','max Δ'),worst[5],unit);
    add(label+' · '+tr('超限','over tolerance'),table.rows.filter(row=>row[7]).length+' / '+table.rows.length);
  }
}
