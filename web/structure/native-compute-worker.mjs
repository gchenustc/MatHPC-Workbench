import {decodeText} from './spectra-text.mjs';
import {fail} from './spectra-core.mjs';

let reply;
const request=message=>new Promise(resolve=>{if(reply)fail('busy');reply=resolve;postMessage(message);});
async function run({names,folders,p,frame}){
    const io={names,frame,
        async forceNames(n){
            const files=names.slice();
            for(let i=1;i<=n;i++){
                const name='disp-'+String(i).padStart(3,'0');
                if(!folders.includes(name))continue;
                const {entries}=await request({name,list:true});
                for(const file of entries)if(/^vasprun\.xml(?:\.gz)?$/.test(file))files.push(name+'/'+file);
            }
            return files;
        },
        async bytes(name,mb=96){
            if(!name)fail('selectFile');
            return (await request({name,mb})).bytes;
        },
        async text(name,mb=96){return decodeText(await io.bytes(name,mb),mb*1048576);},
        progress(progress,source){postMessage({progress,source});}
    };
    if(p.family==='thermal')return (await import('./native-phonon.mjs')).nativePhonon(p,io);
    if(p.family==='cohp')return (await import('./native-cohp.mjs')).nativeCohp(p,io);
    if(p.family==='vaspkit'&&p.task==='elastic')return (await import('./elastic-input.mjs')).nativeElastic(p,io);
    if(p.family==='vaspkit')return (await import('./native-electronic.mjs')).nativeElectronic(p,io);
    fail('selectFile');
}
self.onmessage=async({data})=>{
    if(!data.start){const fn=reply;reply=undefined;fn?.(data);return;}
    try{
        const result=await run(data),buffers=new Set(),seen=new Set();
        function visit(obj){
            if(!obj||typeof obj!=='object'||seen.has(obj))return;
            if(ArrayBuffer.isView(obj)){buffers.add(obj.buffer);return;}
            seen.add(obj);
            for(const v of Object.values(obj))visit(v);
        }
        visit(result);postMessage({complete:true,result},[...buffers]);
    }catch(e){
        const problem=e.problem||(e.issue?'phononInput':undefined);
        postMessage({error:e.message||'worker',problem,detail:e.detail||e.subject||e.issue});
    }
}
