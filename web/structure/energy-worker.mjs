import {runCalculator} from './energy-plan.mjs';

self.onmessage=async({data:{frame,settings}})=>{
  try{
    let last=-1;
    const result=await runCalculator(frame,settings,{progress:info=>{
      const percent=Math.floor(100*info.fraction);
      if(percent>last){self.postMessage({progress:info});last=percent;}
    }});
    self.postMessage({result});
  }catch(e){
    self.postMessage({error:e.message,english:e.english});
  }
};
