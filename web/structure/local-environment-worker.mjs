import {createDistanceKernel,tryDistanceKernel} from './trajectory-kernel.mjs';
import {createEnvironment} from './local-environment.mjs';

let analyze;
self.onmessage=async({data})=>{
    let last=0;
    const notify=value=>{
        const now=performance.now();
        if(now-last>70 || value===1){
            self.postMessage({progress:value});last=now;
        }
    };
    try{
        if(data.config){
            // The runner awaits reference preparation before sending another frame.
            const kernel=data.frame.atoms.length>=64 ? await tryDistanceKernel(createDistanceKernel) : undefined;
            analyze=createEnvironment(data.frame,data.config,notify,{kernel});
            self.postMessage({result:true});
        }else{
            const metrics={};
            const result=analyze(data.frame,data.index,{details:data.details,advance:data.advance,reset:data.reset,notify,metrics});
            if(data.details)result.screening=metrics;
            const buffers=Object.values(result.fields || {}).map(v=>v.buffer);
            self.postMessage({result},buffers);
        }
    }catch(error){self.postMessage({error:error.message});}
};
