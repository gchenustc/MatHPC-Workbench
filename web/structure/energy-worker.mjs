import {runPotentialTask} from './potential-engine.mjs';

self.onmessage=async({data:{frame,frames,settings,check,blob,custom}})=>{
  try{
    let last=-1;
    if(custom){
      const {checkCustom}=await import('./potential-custom.mjs');
      const receipt=await checkCustom(blob,fraction=>self.postMessage({progress:{fraction}}),custom===true?null:custom);
      self.postMessage({receipt});
      return;
    }
    if(check){
      const {checkPotential}=await import('./potential-check.mjs');
      const receipt=await checkPotential(check,blob,fraction=>{
        const percent=Math.floor(100*fraction);
        if(percent>last){self.postMessage({progress:{fraction}});last=percent;}
      });
      self.postMessage({receipt});
      return;
    }
    if(['model','partner','third','firstModel','secondModel'].some(k=>String(settings?.[k]).startsWith('local-'))){
      const {knownVersions}=await import('./potential-files.mjs');
      await knownVersions();
    }
    const result=await runPotentialTask(frame,settings,{frames,progress:info=>{
      const percent=Math.floor(100*info.fraction);
      if(percent>last){self.postMessage({progress:info});last=percent;}
    }});
    self.postMessage({result});
  }catch(e){
    self.postMessage({error:e.message,english:e.english,code:e.code});
  }
};
