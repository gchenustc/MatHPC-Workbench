import {createEnvironment} from './local-environment.mjs';

let analyze;
self.onmessage=({data})=>{
    let last=0;
    const notify=value=>{
        const now=performance.now();
        if(now-last>70 || value===1){
            self.postMessage({progress:value});last=now;
        }
    };
    try{
        if(data.config){
            analyze=createEnvironment(data.frame,data.config,notify);
            self.postMessage({result:true});
        }else{
            const result=analyze(data.frame,data.index,{details:data.details,advance:data.advance,notify});
            const buffers=Object.values(result.fields || {}).map(v=>v.buffer);
            self.postMessage({result},buffers);
        }
    }catch(error){self.postMessage({error:error.message});}
};
