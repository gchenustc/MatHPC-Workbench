import {networkInput} from './network-series.mjs';

async function inWorker(signal,work){
    signal.throwIfAborted();
    const worker=new Worker(new URL('./evolution-worker.mjs',import.meta.url),{type:'module'});
    let cancel;
    const abort=()=>{worker.terminate();cancel?.(signal.reason);};
    signal.addEventListener('abort',abort,{once:true});
    function ask(data,progress){
        return new Promise((resolve,reject)=>{
            signal.throwIfAborted();
            cancel=reject;
            worker.onmessage=({data})=>{
                if(data.fraction!=null)progress?.(data.fraction);
                else if(data.error)reject(Error(data.error));
                else resolve(data.result);
            };
            worker.onerror=worker.onmessageerror=()=>reject(Error('分析线程无法启动或已退出。'));
            worker.postMessage(data);
        });
    }
    try{return await work(ask);}
    finally{worker.terminate();signal.removeEventListener('abort',abort);}
}

export function inspectFrame(signal,settings,frame,index,hash,progress){
    return inWorker(signal,ask=>ask({action:'inspect',frame:networkInput(frame),index,settings,hash},progress));
}
export function runStatistics(signal,input,settings,progress){
    return inWorker(signal,ask=>ask({action:'stats',input,settings},progress));
}
export async function runNetwork(signal,settings,indices,read,progress){
    return inWorker(signal,async ask=>{
        await ask({action:'start',settings});
        for(let k=0;k<indices.length;k++){
            const index=indices[k];
            try{
                signal.throwIfAborted();progress?.(k,indices.length,index);
                const frame=await read(index);
                signal.throwIfAborted();
                if(!frame?.atoms?.length)throw Error('该帧没有可分析的原子。');
                await ask({action:'append',index,frame:networkInput(frame)},v=>progress?.(k+v,indices.length,index));
            }catch(e){
                if(!signal.aborted)e.failedIndex=index;
                throw e;
            }
        }
        progress?.(indices.length,indices.length,indices.at(-1));
        return ask({action:'finish'});
    });
}
