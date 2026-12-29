'use strict';
// Use the visible picker. The native select remains the sole settings binding.
const taskGroup=(engine,task)=>({
  cp2k:{ENERGY_FORCE:'ENERGY',CELL_OPT:'GEO_OPT'},
  lammps:{nve:'nvt',npt:'nvt'},vasp:{dos:'static',bands:'static',cell:'relax',nve:'nvt'}
}[engine]?.[task]??task);
module.exports=function createInputJobDriver(cdp,wait){
  const q=JSON.stringify;
  const node=s=>'document.querySelector('+q(s)+')';
  const tap=async s=>{
    await wait('visible active task control '+s,'!!'+node(s)+'?.getClientRects().length && !'+node(s)+'.disabled');
    await cdp.eval(node(s)+'.click()');
  };
  return async(engine,task,{quick=false}={})=>{
    const prefix=quick?'start-'+engine:engine;
    const binding=quick?'.input-start[open] [data-rs='+(engine==='cp2k'?'run':'job')+']':
      {vasp:'[data-rs=vg-job]',lammps:'[data-rs=lg-job]',cp2k:'[data-cp2k-field=run]'}[engine];
    const dialog='dialog.pw-task-picker[open]';
    const opener='[data-rs="'+prefix+'-chooseTask"]';
    await tap(opener);
    await tap(dialog+' [data-rs="'+prefix+'-task-'+taskGroup(engine,task)+'"]');
    if(await cdp.eval(node(binding)+'.value!=='+q(task))){
      const detail='[data-rs="'+prefix+'-variant"]';
      await wait('visible variant '+detail,'!!'+node(detail)+'?.getClientRects().length && !'+node(detail)+'.disabled');
      await cdp.eval('('+((s,v)=>{
        const el=document.querySelector(s);
        if(el.type==='checkbox')el.click();
        else{
          el.value=v;
          if(el.value!==v)throw Error('Unavailable task mode '+v);
          el.dispatchEvent(new Event('change',{bubbles:true}));
        }
      })+')('+q(detail)+','+q(task)+')');
    }
    await wait(engine+' selected '+task,node(binding)+'?.value==='+q(task)+' && !'+node(dialog));
  };
};
module.exports.taskGroup=taskGroup;
