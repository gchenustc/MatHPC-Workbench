import {defectTasks,runDefects} from './potential-defects.mjs';
import {vibrationTasks,runVibrations} from './potential-vibrations.mjs';
import {pathTasks,runPath} from './potential-paths.mjs';
import {mechanicalTasks,runMechanics} from './potential-mechanics.mjs';
import {runCalculator} from './energy-plan.mjs';
import {relaxGeometry} from './potential-optimization.mjs';
import {runConstrained} from './potential-rattle.mjs';
import {pressureTasks,runPressure,attachEOS} from './potential-pressure.mjs';
import {protocols,runProtocol} from './potential-dynamics.mjs';
import {methods,runStudy} from './potential-research.mjs';

export async function runPotentialTask(frame,s,options={}){
  if(Object.hasOwn(methods,s.mode))return runStudy(frame,s,options);
  if(s.integrator==='rattle'&&['nve','nvt'].includes(s.mode))return runConstrained(frame,s,options);
  if(s.mode==='magnetic'){
    const {checkModel,calculatorFrame}=await import('./energy-calculator.mjs');
    checkModel(calculatorFrame(frame),s.model,s);
    const {presets}=await import('./energy-plan.mjs');
    const run=await runCalculator(frame,{...presets.quick,model:s.model,mode:'single'},options);
    return {...run,settings:{mode:'magnetic',model:s.model}};
  }
  if(s.mode==='relax'&&s.optimizer)return relaxGeometry(frame,s,options);
  if(Object.hasOwn(pressureTasks,s.mode))return runPressure(frame,s,options);
  if(Object.hasOwn(protocols,s.mode))return runProtocol(frame,s,options);
  if(Object.hasOwn(mechanicalTasks,s.mode))return runMechanics(frame,s,options);
  if(Object.hasOwn(pathTasks,s.mode))return runPath(frame,s,options);
  if(Object.hasOwn(vibrationTasks,s.mode))return runVibrations(frame,s,options);
  if(Object.hasOwn(defectTasks,s.mode))return runDefects(frame,s,options);
  const run=await runCalculator(frame,s,options);
  return s.mode==='scan'&&s.eos?attachEOS(run,s.eos):run;
}
