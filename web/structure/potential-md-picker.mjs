import {openTaskPicker} from './calculation-task-picker.mjs';
import {tasks} from './potential-tasks.mjs';

// The selector is a view over existing task IDs. Neither recorded jobs nor
// result archives depend on the presentation groups below.
export const dynamicsSections=[
  [['模拟方式','Run type'],[
    ['md','单段模拟','Single run','起止温压、系综采样','T/P targets or sampling','M3 13h5l2-7 4 12 2-8 2 3h3'],
    ['protocol','多阶段','Multi-stage','自定义、退火、熔化与淬火','Custom, anneal or melt & quench','M3 18h6v-6h6V6h6']
  ]],
  [['专项采样','Specialized sampling'],[
    ['pimd','核量子效应','Quantum nuclei','PIMD 平衡采样','Equilibrium PIMD','M4 12a8 8 0 1 1 16 0a8 8 0 1 1 -16 0M9 12h6'],
    ['trajectoryWatch','分歧监测','Force disagreement','对照势抽查原子受力','Compare forces across models','M2 12h6l5-5h9M8 12l5 5h9'],
    ['seedReplicas','多种子对比','Multiple seeds','重复采样，比较波动','Check between-run variation','M3 17h3V9H3zM10 17h3V4h-3zM17 17h3v-6h-3zM2 20h20']
  ]]
];
const modesList=[
  ['md','mdBasic','基础积分','Basic MD','短程 NVE、NVT 或 NPT，可在支持的系综中添加约束。','Short NVE, NVT or NPT. Constraints are available in supported ensembles.'],
  ['ensembleRun','mdSampling','系综采样','Sampling','选择温浴、压控算法，或从结果的断点继续。','Choose a thermostat or barostat, or resume a checkpoint.']
];
export const dynamicsKey=key=>['md','ensembleRun','ramp','load'].includes(key)?'md':['anneal','quench'].includes(key)?'protocol':key;
const choices=dynamicsSections.flatMap(([,items])=>items);
export const isDynamicsTask=key=>tasks[key]?.[0]==='dynamics';
export function dynamicsPicker(ui,task,choose){
  const {el,btn,tr}=ui;
  const activeKey=()=>dynamicsKey(task.value);
  const picker=btn('','chooseDynamics',open,'pw-md-switch');
  picker.setAttribute('aria-haspopup','dialog');
  const modes=el('div','pw-md-modes');
  modes.setAttribute('role','group');modes.setAttribute('aria-label',tr('单段模拟方式','Single-run mode'));
  for(const [key,ref,cn,en,zhTip,enTip] of modesList){
    const b=btn(tr(cn,en),ref,()=>{if(task.value!==key)choose(key);},'plain');
    b.title=tr(zhTip,enTip);
    modes.append(b);
  }
  const templates=ui.select('stageTemplate',[
    ['protocol',tr('自定义','Custom')],['anneal',tr('退火','Anneal')],['quench',tr('熔化与淬火','Melt & quench')]
  ]);
  templates.onchange=()=>choose(templates.value);
  const template=el('div','pw-stage-preset');
  const expand=btn(tr('逐段编辑','Edit stages'),'expandTemplate',null,'pw-link');
  expand.title=tr('将当前温压和步数复制到自定义阶段，逐段调整或增删。','Copy the current program to editable stages. You can change, add and remove stages.');
  template.append(ui.field(tr('阶段方案','Stage plan'),templates),expand);
  function render(){
    const active=choices.find(([key])=>key===activeKey());
    picker.hidden=!active;
    modes.hidden=activeKey()!=='md';
    template.hidden=activeKey()!=='protocol';
    expand.hidden=task.value==='protocol';
    if(!template.hidden)templates.value=task.value;
    if(!active)return;
    const name=tr(active[1],active[2]);
    picker.replaceChildren(el('strong','',name),el('span','','⌄'));
    picker.setAttribute('aria-label',tr('切换动力学任务，当前为','Change dynamics task, current selection is ')+name);
    picker.title=tr('切换动力学任务','Change dynamics task');
    for(const [i,[id]] of modesList.entries())modes.children[i].setAttribute('aria-pressed',String(task.value===id||id==='md'&&['ramp','load'].includes(task.value)));
  }
  function open(){
    return openTaskPicker(ui,{title:['分子动力学','Molecular dynamics'],sections:dynamicsSections,currentKey:activeKey(),
      trigger:picker,choose,md:true,prefix:'mdTask-',help:key=>tasks[key][ui.english?4:3]});
  }
  return {picker,modes,render,template,expand};
}
