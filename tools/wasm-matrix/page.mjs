import {gate,fixtures} from './design.mjs';
const now=()=>performance.now();
let files,selected;
const cache={};
async function select(job){
    if(!Object.hasOwn(fixtures,job.name))throw Error('Unknown dataset');
    selected=job;
    files={};
    for(const key of ['phonopy_disp.yaml',job.name==='Si'?'vasprun.xml':'FORCE_SETS']){
        const r=await fetch('/example/'+job.name+'/'+key);
        if(!r.ok)throw Error('Missing '+key);
        files[key]=new Uint8Array(await r.arrayBuffer());
    }
}
const fresh=()=>new Worker(new URL('worker.mjs',import.meta.url),{type:'module'});
function run(engine,reuse=false,cancel=false){
    return new Promise((resolve,reject)=>{
        let done=false;
        const start=now(),worker=reuse?(cache[engine]??=fresh()):fresh();
        let beats=0,maxGapMs=0,last=start;
        const beat=()=>{const t=now();maxGapMs=Math.max(maxGapMs,t-last);last=t;beats++;};
        const timer=setInterval(beat,10);
        const stop=setTimeout(()=>finish(null,Error('Worker timeout')),120000);
        function finish(stats,err){
            if(done)return;
            done=true;
            clearInterval(timer);clearTimeout(stop);
            worker.onmessage=worker.onerror=worker.onmessageerror=null;
            if(!reuse||err)worker.terminate();
            if(err)reject(err);else resolve(stats);
        }
        worker.onerror=worker.onmessageerror=e=>finish(null,Error(e.message||'Worker failed'));
        worker.onmessage=({data})=>{
            if(done)return;
            if(data.error)return finish(null,Error(data.error+' '+(data.reason??'')));
            if(data.file){
                if(!Object.hasOwn(files,data.file))return finish(null,Error('Unexpected file'));
                const bytes=files[data.file].slice();
                worker.postMessage({bytes},[bytes.buffer]);return;
            }
            if(data.progress!=null){
                if(cancel&&data.progress>.07&&data.progress<.8){
                    const t=now(),result={abortedAt:data.progress};
                    finish(result);
                    result.cancelMs=now()-t;
                }
                return;
            }
            const ms=now()-start;
            beat();
            if(cancel)return finish(null,Error('Missed cancellation'));
            if(engine==='verify')return finish(data.stats);
            const {stats,result}=data,expected=selected.task==='path'?123:504;
            if(stats?.matrices!==expected||result?.data?.qs?.length!==expected||
                result.data.qs[0].modes.length!==fixtures[selected.name]||!result.archive?.length)
                return finish(null,Error('Incomplete transfer'));
            const lastMode=result.data.qs.at(-1).modes.at(-1).frequency;
            if(!Number.isFinite(lastMode))return finish(null,Error('Non-finite result'));
            finish({...stats,ms,maxGapMs,beats:beats-1,lastMode});
        };
        worker.postMessage({engine,job:selected});
    });
}
async function repeat(reuse){
    const warmup=[],pairs=[],rounds=reuse?gate.warmPairs:gate.pairs;
    for(let i=-gate.warmups;i<rounds;i++){
        const pair={};
        for(const engine of i%2?['wasm','js']:['js','wasm'])pair[engine]=await run(engine,reuse);
        (i<0?warmup:pairs).push(pair);
    }
    for(const key of Object.keys(cache)){cache[key].terminate();delete cache[key];}
    return {pairs,warmup};
}
async function cancel(engine){
    const info=await run(engine,false,true),again=now();
    const job=await run(engine);
    return {...info,restartedMs:now()-again,recovered:job.matrices===504};
}
window.bench={select,run,repeat,cancel};
