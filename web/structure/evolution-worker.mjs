import {networkScan,snapshot} from './network-series.mjs';
import {mdStatistics} from './md-statistics.mjs';
import {createDistanceKernel,tryDistanceKernel} from './trajectory-kernel.mjs';
let run,last=0;
// One worker belongs to exactly one scan or inspection. Small structures
// and unrelated statistical analyses don't load the optional Wasm bytes.
let kernel;
function contacts(frame){
    if(frame.atoms.length>=64)return kernel??=tryDistanceKernel(createDistanceKernel);
}
function progress(fraction){
    const now=performance.now();
    if(now-last<65)return;
    last=now;
    self.postMessage({fraction});
}
// A result is only painted on the exact sites and cell that were analyzed.
// The digest stays local and is not a replacement for the source index checks.
const encoder=new TextEncoder();
async function stamp(frame){
    const encoded=encoder.encode(JSON.stringify(frame));
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',encoded));
    return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
}
self.onmessage=async({data})=>{
    const {action,frame,index,settings}=data;
    try{
        let result;
        if(action==='stats')result=mdStatistics(data.input,settings,progress);
        else if(action==='inspect'){
            const hash=await stamp(frame);
            if(data.hash && data.hash!==hash)throw Error('该帧已变化，已暂停着色。请重新扫描。');
            result=snapshot(frame,settings,index,{progress,kernel:await contacts(frame)});
            result.row.hash=hash;
        }else if(action==='start')run=networkScan(settings);
        else if(action==='append'){
            const hash=await stamp(frame);
            run.append(frame,index,progress,hash,await contacts(frame));
        }else if(action==='finish')result=run.finish();
        else throw Error('Invalid analysis request');
        self.postMessage({result});
    }catch(e){self.postMessage({error:e.message||String(e)});}
};
