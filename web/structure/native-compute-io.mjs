import {validBasename} from './calculation-source.mjs';
import {readScienceFile,scienceEntries} from './science-file.mjs';
import {fail} from './spectra-core.mjs';

// Never give calculation workers the RPC bridge or credentials. Transfer only
// the requested file bytes and the optional, explicitly selected working copy.
export async function computeLocal(api,p,{signal,names,folders=[],frame,progress}){
    signal.throwIfAborted();
    const worker=new Worker(new URL('./native-compute-worker.mjs',import.meta.url),{type:'module'});
    let abort;
    try{
        return await new Promise((resolve,reject)=>{
            abort=()=>reject(signal.reason||new DOMException('Stopped','AbortError'));
            signal.addEventListener('abort',abort,{once:true});
            worker.onerror=worker.onmessageerror=()=>reject(Object.assign(Error('worker'),{problem:'worker'}));
            worker.onmessage=async({data})=>{
                if(signal.aborted)return;
                try{
                    if(!api.active())fail('inactive');
                    if(data.error)throw Object.assign(Error(data.error),{problem:data.problem,detail:data.detail});
                    if(data.complete)return resolve(data.result);
                    if(data.progress!=null){progress(data.progress,data.source);return;}
                    const name=data.name;
                    if(data.list){
                        if(p.task!=='collect'||!/^disp-\d{3,5}$/.test(name)||!folders.includes(name))fail('forceFile',name);
                        const list=await scienceEntries(api,api.join(api.folder,name),signal);
                        if(list.truncated)fail('forceFile',name);
                        worker.postMessage({entries:list.files.map(e=>e.name)});
                        return;
                    }
                    let dir=api.folder,file=name;
                    const m=/^(disp-\d{3,5})\/(vasprun\.xml(?:\.gz)?)$/.exec(name);
                    if(m&&p.task==='collect'&&folders.includes(m[1])){dir=api.join(dir,m[1]);file=m[2];}
                    if(!validBasename(file))fail('selectFile');
                    const limit=Math.min(256,data.mb)*1048576;
                    const bytes=await readScienceFile(api,dir,file,signal,{binary:true,limit,
                        progress:f=>progress(f,name,'read')});
                    signal.throwIfAborted();worker.postMessage({bytes},[bytes.buffer]);
                }catch(e){reject(e);}
            };
            worker.postMessage({start:true,names,folders,p,frame:p.useFrame?frame:undefined});
        });
    }finally{
        signal.removeEventListener('abort',abort);worker.terminate();
    }
}
