import {compactFrame,cleanConfig} from './local-environment.mjs';

// One reference graph per scan. Only one target is in flight. Terminating the
// worker also cancels a long search within a single large frame.
export async function runEnvironment(settings,{signal,read,indices,detail,progress}){
    const config=cleanConfig(settings);
    if(!indices.length || !indices.includes(detail) || !Number.isInteger(config.reference) || config.reference<0 ||
        indices.some((i,k)=>!Number.isInteger(i)||i<0||k>0 && i<=indices[k-1]))throw Error('帧范围或间隔无效。');
    signal.throwIfAborted();
    const worker=new Worker(new URL('./local-environment-worker.mjs',import.meta.url),{type:'module'});
    let rejectPending;
    const abort=()=>{worker.terminate();rejectPending?.(signal.reason);};
    signal.addEventListener('abort',abort,{once:true});
    const run=(data,k)=>new Promise((resolve,reject)=>{
        signal.throwIfAborted();
        rejectPending=reject;
        worker.onmessage=({data})=>{
            if(data.progress!=null)progress?.(k,data.progress,indices.length);
            else if(data.error)reject(Error(data.error));
            else resolve(data.result);
        };
        worker.onerror=()=>reject(Error('局部结构分析进程无法启动或已退出。'));
        worker.onmessageerror=worker.onerror;
        worker.postMessage(data);
    });
    const source=async index=>{
        signal.throwIfAborted();
        const frame=await read(index);
        signal.throwIfAborted();
        if(!frame?.atoms?.length)throw Error('该帧没有可分析的原子。');
        return compactFrame(frame);
    };
    try{
        let result;
        const rows=[];
        progress?.(-1,0,indices.length);
        await run({config,frame:await source(config.reference)},-1);
        for(let k=0;k<indices.length;k++){
            const index=indices[k];
            progress?.(k,0,indices.length);
            try{
                const frame=index===config.reference?null:await source(index);
                const reply=await run({index,frame,details:index===detail},k);
                if(rows.length && reply.stats.mode!==rows[0].mode)
                    throw Error('轨迹中的解缠信息不一致。请分段分析或明确选择最近像。');
                rows.push(reply.stats);
                if(index===detail)result=reply;
            }catch(error){
                if(!signal.aborted)error.failedIndex=index;
                throw error;
            }
        }
        return {result,rows,config};
    }finally{
        signal.removeEventListener('abort',abort);worker.terminate();
    }
}
