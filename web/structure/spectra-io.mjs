import {readScienceFile} from './science-file.mjs';
import {resultType,bare,fail} from './spectra-core.mjs';

export function resultDefaults(family,names,initial=''){
    const primary=resultType(initial);
    const find=fn=>names.find(x=>fn(bare(x),x))||'';
    const first=(...choices)=>choices.map(x=>find(n=>n.toLowerCase()===x.toLowerCase())).find(Boolean)||'';
    const ofType=t=>find((s,x)=>resultType(x)===t);
    const geometry=first('POSCAR','CONTCAR');
    if(family==='cohp')return {
        list:primary==='icohp'?initial:ofType('icohp'),curve:primary==='cohp'?initial:ofType('cohp'),
        quality:primary==='quality'?initial:ofType('quality'),
        geometry:first('POSCAR.lobster.vasp','POSCAR','CONTCAR')
    };
    if(family==='thermal'){
        const file=['thermal','qha'].includes(primary)?initial:first('thermal_properties.yaml')||ofType('thermal')||ofType('qha');
        const suffix=/^thermal_properties\.ya?ml(.*)$/i.exec(bare(file))?.[1]||'';
        return {file,compare:'',geometry:resultType(file)==='qha'?'':suffix?first('POSCAR'+suffix):first('phonopy.yaml','phonopy_disp.yaml','POSCAR','CONTCAR')};
    }
    const file=['dos','band'].includes(primary)?initial:first('BAND.dat','BAND_REFORMATTED.dat')||ofType('band')||ofType('dos');
    return {file,compare:'',labels:primary==='labels'?initial:ofType('labels'),dos:resultType(file)==='band'?first('TDOS.dat'):'',geometry};
}
export async function readResult(api,name,type,signal,{progress,layout}={}){
    signal.throwIfAborted();
    if(!api.active())fail('inactive');
    const bytes=await readScienceFile(api,api.folder,name,signal,
        {binary:true,limit:(type==='cohp'?192:96)*1048576,progress:f=>progress?.(name,f)});
    signal.throwIfAborted();
    const worker=new Worker(new URL('./spectra-worker.mjs',import.meta.url),{type:'module'});
    let rejectCurrent,closed=false;
    function close(){
        closed=true;worker.terminate();
        rejectCurrent?.(signal.reason||new DOMException('Closed','AbortError'));
        signal.removeEventListener('abort',close);
    }
    signal.addEventListener('abort',close,{once:true});
    const dispatch=(only,batch)=>new Promise((resolve,reject)=>{
        if(closed||rejectCurrent)fail('busy');
        rejectCurrent=reject;
        worker.onerror=worker.onmessageerror=()=>{rejectCurrent=null;reject(Object.assign(Error('worker'),{problem:'worker'}));};
        worker.onmessage=({data})=>{
            if(data.progress){progress?.(name,1,data.progress);return;}
            rejectCurrent=null;
            if(data.error)reject(Object.assign(Error(data.error),{problem:data.problem,detail:data.detail}));
            else resolve(data.result);
        };
        worker.postMessage({type,name,layout,only,batch,bytes:only||batch?null:bytes},only||batch?[]:[bytes.buffer]);
    });
    try{
        progress?.(name,1);
        const result=await dispatch();
        signal.throwIfAborted();
        if(type==='cohp'&&result.arrays.length!==result.columns){
            const fixed=result.arrays.length;
            result.groupColumns=batch=>dispatch(null,batch);
            result.loadColumns=async indices=>{
                const extra=[...new Set(indices)].filter(i=>!result.arrays.slice(0,fixed).some(a=>a.index===i));
                if(extra.every(i=>result.arrays.some(a=>a.index===i)))return;
                const next=await dispatch(extra);signal.throwIfAborted();
                result.arrays.splice(fixed,result.arrays.length-fixed,...next);
            };
        }else close();
        return result;
    }catch(e){close();throw e;}
}
