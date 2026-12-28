import {makeRemoteRangeReader} from './input-reader.mjs';
import {caseName,classifyCaseItem} from './case-ledger.mjs';
import {detectEngine,engineHint} from './calculation-source.mjs';

const tests=[
    ['memory',/(?:out of memory|oom[-_ ]kill|memory limit (?:has been )?exceeded|OUT_OF_MEMORY|cannot allocate memory)/i],
    ['time',/(?:DUE TO TIME LIMIT|walltime .*exceed|TIMEOUT\b|time limit exceeded|CANCELLED AT .* DUE TO TIME)/i],
    ['disk',/(?:disk quota exceeded|no space left on device|file size limit exceeded)/i],
    ['scf',/(?:SCF run NOT converged|SCF (?:did not|not) converge|electronic self-consistency was not achieved|BRMIX: very serious problems|ZBRENT: fatal error)/i],
    ['atoms',/(?:Lost atoms:|Bond atoms .* missing|Non-numeric atom coords|Out of range atoms|Atoms have moved too far apart)/i],
    ['input',/(?:Unknown (?:command|keyword|subsection)|invalid value for keyword|unrecognized keyword|error reading item|Illegal \w+ command|cannot open (?:input|file))/i],
    ['fatal',/(?:^\s*ERROR(?:\s+on\s+proc\s+\d+)?\s*:|\[ABORT\]|^\s*[*|! ]*ABORT[*|! ]*$|segmentation fault|MPI_ABORT was invoked|VERY BAD NEWS!)/i]
];
export function diagnoseText(text,{tail=false}={}){
    const hits=[];
    const lines=text.split(/\r\n?|\n/);
    for(let i=lines.length-1;i>=0 && hits.length<12;i--){
        const raw=lines[i];
        for(const [kind,pattern] of tests){
            const at=raw.search(pattern);
            if(at===-1)continue;
            hits.push({kind,line:tail?undefined:i+1,text:raw.slice(Math.max(0,at-100),at+300).trim()});
            break;
        }
    }
    return hits.reverse();
}
export function engineFor(name,text){
    return detectEngine(text) || engineHint(name) ||
        (/^(?:INCAR|POSCAR|CONTCAR|KPOINTS|WAVECAR|CHGCAR|TMPCAR|TAUCAR|vaspwave\.h5)(?:[._-]|$)/i.test(name)?'VASP':
            /^(?:in\.|log\.lammps)|\.(lmp|lammpstrj)$/i.test(name)?'LAMMPS':
            /\.(?:inp|inc|restart|wfn|ener)$/i.test(name)?'CP2K':'');
}
export function restartChecks(engine,entries,log={}){
    const files=entries.filter(e=>!e.dir && !e.link && caseName(e.name));
    const checks=engine==='CP2K' ? [
        ['restart',/\.restart(?:[.-]\d+|\.bak-\d+)?$/i],['wave',/\.wfn(?:\.bak-\d+)?$/i],['coordinates',/\.(?:xyz|pdb)$/i]
    ]:engine==='VASP'?[
        ['coordinates',/^CONTCAR(?:[._-]|$)/i],['wave',/^WAVECAR(?:[._-]|$)/i],['charge',/^CHGCAR(?:[._-]|$)/i],
        ['hdf5',/^vaspwave\.h5(?:[._-]|$)/i,true],['tau',/^TAUCAR(?:[._-]|$)/i,true],['prediction',/^TMPCAR(?:[._-]|$)/i,true]
    ]:engine==='LAMMPS'?[
        ['restart',/(?:^restart(?:\.|$)|\.restart(?:[.-]\d+)?$|\.rst$)/i],['coordinates',/\.(?:data|lammpstrj|dump)$/i]
    ]:[['restart',/.*/]];
    return checks.filter(([,re,optional])=>!optional||files.some(e=>re.test(e.name))).map(([kind,re])=>{
        const found=files.filter(e=>re.test(e.name) && (engine || classifyCaseItem(e.name)==='restart'))
            .sort((a,b)=>Number(b.size>0)-Number(a.size>0) || (b.modified||0)-(a.modified||0));
        const latest=found[0];
        return {kind,found,latest,status:!latest?'missing':!latest.size?'empty':
            log.modified && latest.modified && log.modified>latest.modified?'older':'candidate'};
    });
}
export function logAge(job,entry){
    if(!entry || !Number.isFinite(entry.modified) || entry.modified<=0)return 'unknown';
    if(!Number.isFinite(job?.start) || job.start<=0)return 'unknown';
    return entry.modified+1000<job.start?'older':'possible';
}
// Use only epochs or ISO timestamps carrying a timezone. A remote cluster's
// local clock must never be silently interpreted as the desktop's timezone.
export function jobEpoch(raw){
    const s=String(raw||'').trim();
    if(/^\d{10}(?:\d{3})?$/.test(s))return Number(s)*(s.length===10?1000:1);
    if(!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)$/i.test(s))return;
    const value=Date.parse(s);return Number.isFinite(value)?value:undefined;
}
export async function readEvidence(api,name,signal,{max=262144,tail=false,full=false,fingerprint=false}={}){
    if(!caseName(name))throw Error('Invalid filename');
    const scope={server:api.server,path:api.join(api.folder,name),cp2kLive:true,noRecent:true};
    const snapshot=await api.rpc('structureStat',scope,signal), owner={sourceToken:snapshot.source};
    try{
        signal.throwIfAborted();
        const size=snapshot.size;
        if(!Number.isSafeInteger(size) || size<0)throw Error('Invalid file size');
        if(full && size>max)throw Object.assign(Error('File too large'),{large:true});
        const read=makeRemoteRangeReader(api.rpc,scope,snapshot,owner,signal,{allowGrowth:!full});
        const length=Math.min(size,max),offset=tail?size-length:0;
        const data=new Uint8Array(length);
        for(let i=0;i<length;i+=1048576){
            const bytes=await read(offset+i,Math.min(1048576,length-i));
            signal.throwIfAborted();
            data.set(new Uint8Array(bytes),i);
        }
        const binary=data.includes(0);
        if(binary && full)throw Object.assign(Error('Binary file'),{binary:true});
        // Keep a leading BOM visible to the strict INCAR parser. Fingerprint
        // only complete, explicitly requested input bytes, never a log sample.
        let text=binary?'':new TextDecoder('utf-8',{fatal:full,ignoreBOM:full&&fingerprint}).decode(data);
        if(offset)text=text.replace(/^[^\r\n]*(?:\r\n?|\n|$)/,'');
        else if(length<size)text=text.slice(0,Math.max(text.lastIndexOf('\n')+1,text.lastIndexOf('\r')+1,0));
        const result={text,binary,size,mtime:snapshot.mtime,partial:length<size,offset};
        if(full&&fingerprint){
            const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
            signal.throwIfAborted();
            result.sha256=Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
        }
        return result;
    }finally{
        if(owner.sourceToken)await api.rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
    }
}

export function diagnosticLabels(tr){
    return {
        memory:tr('内存不足。核对峰值内存和每节点进程数。','Memory limit. Check peak memory and ranks per node.'),
        time:tr('超过时限。先检查最新可用的重启文件。','Time limit. Verify the latest restart file.'),
        disk:tr('写出受阻。检查容量、配额和末帧完整性。','Write failed. Check storage, quota and the last frame.'),
        scf:tr('迭代异常。检查前后步骤的收敛情况。','Iteration problem. Check convergence of nearby steps.'),
        atoms:tr('原子或邻居异常。检查结构、步长和边界。','Atom or neighbor error. Check geometry, step size and boundaries.'),
        input:tr('输入或文件读取异常。核对参数名和相对路径。','Input error. Check keywords and relative paths.'),
        fatal:tr('程序报告异常。检查此行之前的第一处报错。','Program error. Check for the first error before this line.'),
        restart:tr('重启文件','Restart'),wave:tr('波函数','Wavefunction'),charge:tr('电荷密度','Charge density'),
        hdf5:tr('HDF5 文件（内容待核）','HDF5 file (contents unverified)'),tau:tr('动能密度','Kinetic energy density'),
        prediction:tr('预测器数据','Predictor data'),
        coordinates:tr('坐标','Coordinates'),empty:tr('空文件','Empty'),missing:tr('未找到','Not found'),
        candidate:tr('候选','Candidate'),older:tr('早于日志末次修改','Older than log')
    };
}
