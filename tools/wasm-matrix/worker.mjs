import {decodeText} from '../../web/structure/spectra-text.mjs';
import {nativePhonon} from '../../web/structure/native-phonon.mjs';
import {diagonalize} from '../../web/structure/lattice-math.mjs';
import {settings} from './design.mjs';
import {createSolver} from './wasm.mjs';

let wasm,waiting;
const now=()=>performance.now();
const sendResult=(result,stats)=>{
    const seen=new Set(),buffers=new Set();
    function visit(obj){
        if(!obj||typeof obj!=='object'||seen.has(obj))return;
        if(ArrayBuffer.isView(obj)){buffers.add(obj.buffer);return;}
        seen.add(obj);
        for(const v of Object.values(obj))visit(v);
    }
    visit(result);
    postMessage({result,stats},[...buffers]);
};
function bytes(file){
    if(waiting)throw Error('Overlapping file request');
    postMessage({file});
    return new Promise(ok=>{waiting=ok;});
}
async function load(){
    if(!wasm){
        const r=await fetch('./solver.wasm');
        if(!r.ok)throw Error('Missing module');
        wasm=await createSolver(await r.arrayBuffer());
    }
    return wasm;
}
function io(files){
    return {text:async(name,mb)=>decodeText(files?.[name]??await bytes(name),mb*1048576),
        forceNames:async()=>['vasprun.xml'],progress:files?()=>{}:(progress)=>postMessage({progress})};
}
function params({name,task}){
    const p=settings(task);
    if(name==='Si')Object.assign(p,{task:'collect',product:task});
    return p;
}
async function accuracy(job){
    const {newCheck,checkMatrix,compareProduct,grade}=await import('./accuracy.mjs');
    const {solve}=await load(),info=newCheck();
    const files={'phonopy_disp.yaml':await bytes('phonopy_disp.yaml')};
    const key=job.name==='Si'?'vasprun.xml':'FORCE_SETS';
    files[key]=await bytes(key);
    for(const task of ['path','mesh']){
        const p=params({...job,task});
        const a=await nativePhonon(p,io(files));
        const b=await nativePhonon(p,io(files),(m,v)=>checkMatrix(m,solve,v,info));
        compareProduct(a,b,info,{...job,task});
    }
    postMessage({stats:grade(info)});
}
async function bench({engine,job}){
    const t=now(),backend=engine==='wasm'?await load():null,solve=backend?.solve||diagonalize;
    const init=now()-t;
    let matrices=0,kernel=0;
    const result=await nativePhonon(params(job),io(),(m,v)=>{
        const a=now(),r=solve(m,v);
        kernel+=now()-a;
        matrices++;
        return r;
    });
    sendResult(result,{matrices,kernel,init,worker:now()-t,linear:backend?.bytes()||0});
}
self.onmessage=async({data})=>{
    if(data.bytes){
        const resolve=waiting;waiting=null;
        resolve(data.bytes);return;
    }
    try{
        if(data.engine==='verify')await accuracy(data.job);
        else await bench(data);
    }catch(e){postMessage({error:e.stack||e.message,reason:e.detail||e.problem});}
};
