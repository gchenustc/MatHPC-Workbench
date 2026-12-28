import {networkInput,networkBreak} from './network-series.mjs';
import {networkMetadata} from './trajectory-clock.mjs';
import {boundaryAxes} from './local-order.mjs';
import {continuityPlan,framesToCheck} from './trajectory-continuity.mjs';
import {scanInput} from './trajectory-scan-input.mjs';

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
export const orderRequired='没有可匹配的显式原子 ID。若原子数和顺序始终一致，请勾选确认。';

// The graph worker sees only actual samples. Header checks between samples
// must not count towards bond persistence, lifetime, or output rows.
export async function visitNetworkSamples(signal,settings,indices,read,append,progress,getSegments){
    const start=indices[0],end=indices.at(-1),stride=indices[1]-start;
    if(!Number.isSafeInteger(stride)||stride<1||start<0||
        indices.some((i,k)=>!Number.isSafeInteger(i)||i!==start+k*stride))throw Error('帧范围或间隔无效。');
    const segments=(await scanInput(signal,()=>getSegments?.()))??[];
    signal.throwIfAborted();
    const plan=continuityPlan({start,end,stride,segments});
    const mismatch='原子 ID 信息在轨迹中改变，请分段分析。';
    const changedUnits='轨迹中的长度单位发生变化，请分段扫描。';
    let unitChange;
    for(const run of segments)unitChange??=run.unitChanges?.find(i=>i>start && i<=end);
    const cut=Math.min(plan.firstBreak??Infinity,plan.identityChange??Infinity,unitChange??Infinity);
    if(Number.isFinite(cut))throw Object.assign(Error(cut===plan.firstBreak?networkBreak:cut===unitChange?changedUnits:mismatch),
        {failedIndex:cut,splitRange:true});
    const checkAxes=(settings.boundary??'frame')==='frame';
    let first,k=0,deadline=performance.now()+25;
    for(const index of framesToCheck(start,end,plan.inspectGaps?1:stride,checkAxes,segments)){
        try{
            signal.throwIfAborted();
            progress?.(k,indices.length,index);
            const frame=await scanInput(signal,()=>read(index));
            signal.throwIfAborted();
            if(!frame?.atoms?.length)throw Error('该帧没有可分析的原子。');
            const meta=networkMetadata(frame);
            const raw=frame.lammps?frame.time:meta.time;
            if(plan.observe(frame,index,{step:frame.step,raw}))throw Object.assign(Error(networkBreak),{splitRange:true});
            const axes=checkAxes && boundaryAxes(frame);
            first??={axes,ids:!!frame.explicitIds,units:frame.units,sourceUnits:frame.sourceUnits};
            if(first.ids!==!!frame.explicitIds)throw Object.assign(Error(mismatch),{splitRange:true});
            if(index===start && !first.ids && !settings.assumeOrder)
                throw Object.assign(Error(orderRequired),{needsOrder:true});
            if(first.units!==frame.units || (first.sourceUnits??'')!==(frame.sourceUnits??''))
                throw Object.assign(Error(changedUnits),{splitRange:true});
            if(axes && axes.some((active,i)=>active!==first.axes[i]))
                throw Object.assign(Error('周期边界随帧改变，请分段扫描。'),{splitRange:true});
            if(index===indices[k]){
                await append(index,networkInput(frame,meta),v=>progress?.(k+v,indices.length,index));
                k++;
            }else if(performance.now()>=deadline){
                await new Promise(resolve=>setTimeout(resolve,0));deadline=performance.now()+25;
            }
        }catch(e){
            if(signal.aborted)throw signal.reason;
            throw Object.assign(Error(e?.message??String(e),{cause:e}),
                {failedIndex:index,splitRange:!!e?.splitRange,needsOrder:!!e?.needsOrder});
        }
    }
    signal.throwIfAborted();
    progress?.(k,indices.length,end);
}
export async function runNetwork(signal,settings,indices,read,progress,getSegments){
    return inWorker(signal,async ask=>{
        await ask({action:'start',settings});
        await visitNetworkSamples(signal,settings,indices,read,
            (index,frame,report)=>ask({action:'append',index,frame},report),progress,getSegments);
        return ask({action:'finish'});
    });
}
