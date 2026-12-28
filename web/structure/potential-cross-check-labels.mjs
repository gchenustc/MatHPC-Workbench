import {potentials} from './energy-calculator.mjs';

const models=Object.values(potentials).filter(m=>!m.molecular&&!m.local).map(m=>[m.id,m.name,m.name]);
const variable=v=>v.cellMode!=='fixed';
export const partnerFields=[
  {key:'partner',label:['第二势','Second model'],value:'mattersim',options:models},
  {key:'third',label:['第三势','Third model'],value:'none',more:true,options:[['none','不使用','None'],...models]}
];
export const catalogue={
  endpointCheck:{
    group:'evaluation',title:['优化终点交叉复核','Cross-check relaxed structures'],
    hint:['从相同结构分别优化，再让每个势重算初态和全部终点。逐行看相对能和剩余力。变胞时按给定外压比较焓。',
      'Relax the same starting structure independently. Each model then evaluates the start and every endpoint. Read energy changes and remaining forces within a row. Variable cells use enthalpy at the prescribed pressure.'],
    fields:[...partnerFields,
      {key:'cellMode',value:'fixed',label:['晶胞','Cell'],options:[
        ['fixed','固定','Fixed'],['volume','等比缩放','Isotropic'],['diagonal','独立轴向应变','Axial strain'],['full','完全变胞','Full strain']]},
      {key:'pressureGPa',value:0,min:-1000,max:1000,step:'any',label:['外压 (GPa)','Pressure (GPa)'],when:variable},
      {key:'steps',value:60,min:1,max:500,step:1,label:['每个势的最大步数','Step limit per model']},
      {key:'tolerance',value:.03,min:.00001,max:10,step:'any',label:['力容差 (eV/Å)','Force tolerance (eV/Å)']},
      {key:'optimizer',more:true,value:'lbfgs',label:['优化算法','Optimizer'],options:[
        ['lbfgs','L-BFGS','L-BFGS'],['fire','FIRE','FIRE'],['cg','共轭梯度','Conjugate gradient'],
        ['bfgs','BFGS','BFGS'],['plbfgs','预条件 L-BFGS','Preconditioned L-BFGS'],['descent','最速下降','Steepest descent'],['damped','阻尼','Damped']]},
      {key:'maxStep',more:true,value:.05,min:.0001,max:1,step:'any',label:['单步位移上限 (Å)','Max displacement (Å)']},
      {key:'stressTolerance',more:true,value:.1,min:.00001,max:100,step:'any',when:variable,label:['应力容差 (GPa)','Stress tolerance (GPa)']},
      {key:'tieMeV',more:true,value:.01,min:0,max:100,step:'any',label:['近似并列 (meV/原子)','Tie range (meV/atom)'],
        help:['与本行最低值相差不超过这个数时一起标记，不代表计算精度。','Mark every value within this range of the row minimum. This is a display threshold, not model precision.']}
    ]
  }
};
export const warningText={
  crossRow:['各行分别以本势的初态为零。最低值只在本行候选内比较，包含初态。固定胞看 ΔE，变胞看 Δ(E + pV)。',
    'Each model uses its own starting energy as zero. Minima include the starting structure and apply only to the candidates in that row. Fixed cells use ΔE and variable cells use Δ(E + pV).'],
  crossUnfinished:['有优化未达收敛条件。仍保留最后结构和剩余力，不能据此判定稳定性。','At least one relaxation stopped before convergence. The last geometry and forces are available. Stability remains unverified.'],
  crossResidual:['至少一个终点在另一势下仍超过力或应力容差。点击该格检查原子与力。','At least one endpoint exceeds a force or stress tolerance under a different model. Choose its cell to inspect the forces.']
};
export const noticeTitles={
  crossRow:['逐行归零','Row references'],crossUnfinished:['终点未收敛','Unconverged endpoint'],crossResidual:['跨势残差','Residual under another model']
};
export const contextNotes=['crossRow'];
export const plotChoices={endpointCheck:['endpoint_checks.change_meV_atom','endpoint_checks.remaining_force_eV_A',
  'endpoint_checks.remaining_stress_GPa','endpoint_paths.remaining_force_eV_A']};
export const studyAxes={endpoint_checks:'geometry_index',endpoint_paths:'step'};
export const studyGroups={endpoint_checks:['model_index'],endpoint_paths:['model_index']};
export const studyTableNames={endpoint_checks:['终点复核矩阵','Endpoint checks'],endpoint_paths:['独立优化轨迹','Independent relaxations']};
export const studyColumnNames={
  geometry_index:['结构编号（0 初态）','Geometry (0 = start)'],change_meV_atom:['相对初态 (meV/原子)','Change from start (meV/atom)'],
  remaining_force_eV_A:['剩余最大力 (eV/Å)','Max residual force (eV/Å)'],remaining_stress_GPa:['自由应变应力残差 (GPa)','Residual stress on free strains (GPa)'],
  origin_converged:['来源已收敛','Source converged'],within_tolerance:['满足容差','Within tolerance'],row_minimum:['行内最低','Row minimum'],
  delta_energy_meV_atom:['ΔE (meV/原子)','ΔE (meV/atom)'],delta_pv_meV_atom:['pΔV (meV/原子)','pΔV (meV/atom)']
};
