import {compactFrame,cleanConfig,checkEnvironmentFrame} from './local-environment.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {continuityPlan,framesToCheck} from './trajectory-continuity.mjs';
import {boundaryAxes} from './local-order.mjs';

// Read clock and boundary evidence before stripping per-frame metadata. Only
// requested samples enter the worker. A reset in a gap applies to the next
// sample even if its step is greater than the previous sample's step.
async function scanPlan(indices,config,signal,getSegments){
    const start=indices[0],end=indices.at(-1),stride=indices.length>1?indices[1]-start:1;
    const regular=indices.every((index,k)=>index===start+k*stride);
    const segments=indices.length>1?(await scanInput(signal,()=>getSegments?.()))??[]:[];
    signal.throwIfAborted();
    if(!regular && end-start+1-indices.length>4096)
        throw Error('没有完整的运行段索引，额外核对超过 4096 帧。请缩小范围后重试。');
    const plan=continuityPlan({start,end,stride:regular?stride:1,segments});
    const step=regular&&!plan.inspectGaps?stride:1;
    let unitChange;
    if(step>1)for(const run of segments)unitChange??=run.unitChanges?.find(i=>i>start && i<=end);
    const incompatible=Math.min(plan.identityChange??Infinity,unitChange??Infinity);
    return {frames:framesToCheck(start,end,step,config.boundary==='frame',segments),observe:plan.observe,
        incompatible,unitsChanged:incompatible===unitChange};
}

// One reference graph per scan. Only one target is in flight. Terminating the
// worker also cancels a long search within a single large frame.
export async function runEnvironment(settings,{signal,read,indices,detail,progress,getSegments}){
    const config=cleanConfig(settings);
    if(!indices.length || !indices.includes(detail) || !Number.isSafeInteger(config.reference) || config.reference<0 ||
        indices.some((i,k)=>!Number.isSafeInteger(i)||i<0||k>0 && i<=indices[k-1]))throw Error('帧范围或间隔无效。');
    signal.throwIfAborted();
    const {frames,observe,incompatible,unitsChanged}=await scanPlan(indices,config,signal,getSegments);
    const worker=new Worker(new URL('./local-environment-worker.mjs',import.meta.url),{type:'module'});
    const run=(data,k)=>scanInput(signal,()=>new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>{
            if(signal.aborted)return;
            if(data.progress!=null)progress?.(k,data.progress,indices.length);
            else if(data.error)reject(Error(data.error));
            else resolve(data.result);
        };
        worker.onerror=()=>reject(Error('局部结构分析进程无法启动或已退出。'));
        worker.onmessageerror=worker.onerror;
        worker.postMessage(data);
    }));
    const source=async index=>{
        signal.throwIfAborted();
        const frame=await scanInput(signal,()=>read(index));
        signal.throwIfAborted();
        if(!frame?.atoms?.length)throw Error('该帧没有可分析的原子。');
        return frame;
    };
    let reading=config.reference;
    try{
        let result;
        const rows=[];
        progress?.(-1,0,indices.length);
        const ref=await source(config.reference);
        const axes=boundaryAxes(ref,config.boundary);
        await run({config,frame:compactFrame(ref)},-1);
        let k=0,segment=1,pending=false,deadline=performance.now()+25;
        for(const index of frames){
            reading=index;
            if(incompatible<=index){
                reading=incompatible;
                throw Error(unitsChanged?'轨迹中的长度单位发生变化，请分段扫描。':'原子 ID 信息在轨迹中改变，请分段分析。');
            }
            const sample=index===indices[k];
            if(sample)progress?.(k,0,indices.length);
            const raw=index===config.reference?ref:await source(index);
            if(observe(raw,index))pending=true;
            if(!sample){
                checkEnvironmentFrame(ref,raw,axes,config.boundary);
                if(performance.now()>=deadline){
                    await new Promise(resolve=>setTimeout(resolve,0));
                    signal.throwIfAborted();
                    deadline=performance.now()+25;
                }
                continue;
            }
            const frame=index===config.reference?null:compactFrame(raw);
            const reply=await run({index,frame,details:index===detail,reset:pending},k);
            signal.throwIfAborted();
            if(rows.length && reply.stats.mode!==rows[0].mode)
                throw Error('轨迹中的解缠信息不一致。请分段分析或明确选择最近像。');
            if(pending){segment++;reply.stats.breakBefore=true;pending=false;}
            if(segment>1)reply.stats.segment=segment;
            rows.push(reply.stats);
            k++;
            if(index===detail)result=reply;
        }
        return {result,rows,config};
    }catch(error){
        signal.throwIfAborted();
        // Readers may share the same rejected promise with the viewport.
        // Keep this scan's frame number off the shared error.
        throw Object.assign(Error(error?.message??String(error),{cause:error}),{failedIndex:reading});
    }finally{
        worker.terminate();
    }
}
