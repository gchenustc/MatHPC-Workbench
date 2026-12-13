import {makeRemoteRangeReader} from './input-reader.mjs';
import {detectLocalLog} from './local-workspace.mjs';

export function engineHint(name) {
    if (/^OUTCAR(?:$|[._-])/i.test(name) || /\.outcar$/i.test(name)) return 'VASP';
    if (/^log\.lammps(?:$|[._-])/i.test(name)) return 'LAMMPS';
    return '';
}
export function outputCandidates(entries) {
    return entries.filter(e=>!e.dir && !e.link && e.name && !/[\/\0]/.test(e.name) &&
        !/\.(?:gz|bz2|xz|zst|zip|7z|tar|bak|old|swp|exe|bin|inp?|inc|restart|wfn|xyz|pdb|cell|ener|data|dcd|lammpstrj|dump|cube)$/i.test(e.name) &&
        (engineHint(e.name) || /(?:\.(?:out|stdout|log|cp2k|o\d+)(?:[._-]\d+)?$|^(?:cp2k|lammps|output|stdout|log)(?:$|[._-]))/i.test(e.name)))
        .sort((a,b)=>Number(!!engineHint(b.name))-Number(!!engineHint(a.name)) || (b.modified || 0)-(a.modified || 0) ||
            a.name.localeCompare(b.name,undefined,{numeric:true}));
}
export const validBasename=name=>typeof name==='string' && !!name.trim() && name!=='.' && name!=='..' && !/[\\/\0\r\n]/.test(name);
export function detectEngine(text) {
    const key=detectLocalLog(text);
    if (key!=='preview') return key.toUpperCase();
    if (/^\s*(?:keywords:\s*\[.*\bStep\b|-+\s+Step\s+\d+.*CPU\s*=)/mi.test(text)) return 'LAMMPS';
    if (/^\s*-+\s*Iteration\s+\d+\s*\(\s*\d+\s*\)/mi.test(text)) return 'VASP';
    return '';
}

export function calculationSource({server,rpc,structureWorker,join}) {
    const list=(path,signal)=>rpc('list',{server,path,nocache:true,noRecent:true},signal);
    let worker,sourceRead,reportProgress;
    function stop() {
        worker?.stop();
        worker=undefined;
        sourceRead=reportProgress=undefined;
    }
    let busy=false;
    async function read({folder,name,engine='',signature},signal,{trace,progress,autoLimit}={}) {
        signal.throwIfAborted();
        if (busy) throw Error('This reader is already scanning a file.');
        if (!validBasename(name)) throw Error('Invalid file name');
        busy=true;
        const path=join(folder,name);
        const request={server,path,noRecent:true,cp2kLive:true};
        const owner={};
        signal.addEventListener('abort',stop,{once:true});
        try {
            const snapshot=await rpc('structureStat',request,signal);
            owner.sourceToken=snapshot.source;
            signal.throwIfAborted();
            if (!Number.isSafeInteger(snapshot.size) || !snapshot.size) return [];
            if (autoLimit && snapshot.size>autoLimit) throw Object.assign(Error('Large log'),{large:true});
            const reader=makeRemoteRangeReader(rpc,request,snapshot,owner,signal,{allowGrowth:true});
            let head;
            if (!engine) {
                head=await reader(0,Math.min(snapshot.size,65536));
                const bytes=new Uint8Array(head);
                if (bytes.includes(0)) return [];
                engine=detectEngine(new TextDecoder().decode(bytes)) || engineHint(name);
                if (!engine) return [];
            }
            const file={folder,name,engine,path,size:snapshot.size,mtime:snapshot.mtime};
            sourceRead=(offset,length)=>!offset && head?.byteLength===length ? head : reader(offset,length);
            reportProgress=progress;
            worker??=structureWorker({module:'/structure/calculation-worker.mjs',
                read:(...args)=>sourceRead(...args),progress:info=>reportProgress?.(info)});
            const data=await worker.request('summarize',{engine,size:snapshot.size,trace});
            signal.throwIfAborted();
            if (signature && signature!==data.signature) throw Object.assign(Error('Source changed'),{sourceChanged:true});
            // The detailed analyzers use a server prefix digest when it is
            // available. For smaller or SFTP-only files the worker already
            // hashed the same 1 MiB blocks while parsing the log.
            if(trace?.locate){
                file.caseSignature=data.signature;
                if(snapshot.size>1048576){
                    const hash=await reader.prefixDigest(snapshot.size);
                    if(hash?.byteLength===32)file.caseSignature=Array.from(new Uint8Array(hash),
                        v=>v.toString(16).padStart(2,'0')).join('');
                }
                signal.throwIfAborted();
            }
            return data.runs.map(run=>({...file,...run,signature:data.signature}));
        } catch(e) {
            stop();signal.throwIfAborted();throw e;
        } finally {
            signal.removeEventListener('abort',stop);
            sourceRead=reportProgress=undefined;busy=false;
            if (owner.sourceToken) await rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
        }
    }
    return {list,read,stop};
}
