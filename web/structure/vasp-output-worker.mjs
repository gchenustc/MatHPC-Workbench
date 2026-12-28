import {parseOutcar,outcarBatch,matchOszicar,readIndexedForceOrMoment,readIndexedCell,readOutcarScf,readOutcarExcerpt} from './vasp-output.mjs';
import {caseSignature,readIndex,writeIndex,compareSnapshot,collectAnchorHashes} from './range-index-cache.mjs';
import {ionicStepCandidates} from './vasp-frame-link.mjs';

const blockSize = 1024*1024;
// Earlier cached runs did not retain termination evidence. A content hash
// alone cannot establish whether the old parser captured those lines.
// Revision 7 rejects damaged numeric tokens and indexes static POSITION evidence.
// Revision 8 verifies model/header evidence and the last SCF iteration.
// Revision 9 includes KBLOCK, MD header conflicts and evidence for continuous steps.
const outcarIndexRevision=9;
const chunks = new Map(), blocks = new Map();
const channels = ['force','mx','my','mz'];
let serial = 0, size = 0, output, scanning, atomic, memory;

function fetchBytes(offset,length,digestOnly=false) {
    const chunk=++serial;
    return new Promise((resolve,reject)=>{
        chunks.set(chunk,{resolve,reject});
        self.postMessage({chunk,offset,length,digestOnly});
    });
}
fetchBytes.prefixDigest=length=>fetchBytes(0,length,true);
function requestBlock(block) {
    const previous = blocks.get(block);
    if (previous) {
        blocks.delete(block); blocks.set(block,previous);
        return previous;
    }
    const start=block*blockSize;
    const reply=fetchBytes(start,Math.min(blockSize,size-start)).catch(error=>{
        if (blocks.get(block)===reply) blocks.delete(block);
        throw error;
    });
    blocks.set(block,reply);
    if (blocks.size>5) blocks.delete(blocks.keys().next().value);
    return reply;
}
async function read(offset,length) {
    const block = Math.floor(offset/blockSize), within = offset%blockSize;
    const first = await requestBlock(block);
    if (within+length<=first.length) return first.subarray(within,within+length);
    const second = await requestBlock(block+1), result = new Uint8Array(length);
    result.set(first.subarray(within),0);
    result.set(second.subarray(0,length-(first.length-within)),first.length-within);
    return result;
}

function elementAt(run,id) {
    return run.species.find(group=>id>=group.first && id<=group.last)?.element || '';
}
async function atomTable(row,first,last) {
    const run = output.runs[row.run-1], count = run.settings.NIONS || 0;
    first = Math.max(1,first); last = Math.min(count,last);
    if (last < first || last-first >= 100) return {count,atoms:[]};
    const entries = await Promise.all(channels.map(key=>readIndexedForceOrMoment(read,row.tables[key],key,first,last)));
    const atoms = Array.from({length:last-first+1},(_,i)=>({
        id:first+i,element:elementAt(run,first+i),force:entries[0][i],
        moment:entries.slice(1).map(list=>list[i])
    }));
    return {count,atoms};
}

async function readGeometry(row,withMoment=false) {
    const ref=row.tables.force;
    if (!ref) throw Error('这一离子步没有完整的坐标与力表。');
    const run=output.runs[row.run-1];
    const [coordinates,cell,moments]=await Promise.all([readIndexedForceOrMoment(read,ref,'positions'),
        readIndexedCell(read,row.geometryCell),withMoment ? Promise.all(['mx','my','mz'].map(key=>readIndexedForceOrMoment(read,row.tables[key],key))) : []]);
    return {frame:{atoms:coordinates.map(({position,force},i)=>({
        id:i+1,element:elementAt(run,i+1) || 'X',position,force,
        ...(moments[0]?.length && moments.slice(1).every(channel=>channel.length) ? {moment:moments.map(channel=>channel[i])} :
            moments[0]?.length && !run.settings.noncollinear ? {moment:moments[0][i]} : {})
    })),cell,units:'angstrom',forceUnit:'eV/Å',momentUnit:'μB',pbcKnown:[Boolean(cell),Boolean(cell),Boolean(cell)],
        pbc:[Boolean(cell),Boolean(cell),Boolean(cell)]},maximum:row.data.forceAtom,line:ref.line};
}

async function atomSeries(data,report,signal) {
    const {runId,kind,first,last,start,end} = data;
    const run = output.runs[runId-1], count = run?.settings.NIONS;
    if (!run || ![first,last,start,end].every(Number.isSafeInteger) ||
        !Number.isSafeInteger(count) || first<1 || last<first || last>count || start>end ||
        !['force','moment'].includes(kind)) throw Error('请选择有效的原子或元素与分析范围。');
    const wanted = kind==='force' ? ['force'] : ['mx','my','mz'];
    const rows = output.records.filter(row=>row.run===runId && row.step>=start && row.step<=end);
    if (!rows.length) throw Error('当前范围没有可分析的离子步。');
    const values = [];
    let reported=-1;
    for (const [i,row] of rows.entries()) {
        signal.throwIfAborted();
        const channels = await Promise.all(wanted.map(key=>readIndexedForceOrMoment(read,row.tables[key],key,first,last,signal)));
        const samples = channels[0];
        const stat = values => values.reduce((sum,x)=>sum+x,0)/values.length;
        let vector, magnitude;
        if (kind==='force' && samples.length) {
            vector = [0,1,2].map(j=>stat(samples.map(a=>a[j])));
            magnitude = stat(samples.map(a=>Math.hypot(...a)));
        } else if (kind==='moment' && channels.some(values=>values.length)) {
            vector = channels.map(values=>values.length ? stat(values) : undefined);
            if (channels.every(values=>values.length)) magnitude = stat(samples.map((x,j)=>Math.hypot(x,channels[1][j],channels[2][j])));
        }
        if (vector) values.push({id:row.id,vector,magnitude});
        const percent = Math.floor((i+1)*100/rows.length);
        if (percent!==reported) { reported=percent; report(i+1,rows.length); }
    }
    signal.throwIfAborted();
    return {values};
}

self.onmessage = async ({data}) => {
    if (data.chunk != null) {
        const pending = chunks.get(data.chunk);
        if (pending) {
            chunks.delete(data.chunk);
            if (data.error) pending.reject(Error(data.error)); else pending.resolve(new Uint8Array(data.buffer));
        }
        return;
    }
    const {id,action} = data;
    try {
        let value;
        if (action==='open') {
            if (scanning) throw Error('OUTCAR 正在读取。');
            size = data.size; blocks.clear();
            scanning = new AbortController();
            try {
                const persistent=data.cacheKey && size>=2*blockSize;
                const snapshot={size,mtime:data.mtime};
                const cached=memory || (persistent ? await readIndex(data.cacheKey) : null);
                const known=cached?.outcarIndexRevision===outcarIndexRevision ? cached : undefined;
                const mode=await compareSnapshot(known,snapshot,fetchBytes);
                scanning.signal.throwIfAborted();
                if (mode==='cached' && known.output) {
                    output=known.output; memory=known;
                    self.postMessage({indexing:{...outcarBatch(output),reset:true,mode}});
                    if (persistent) void writeIndex(data.cacheKey,memory);
                } else {
                    const resume=mode==='append' && known.output?.checkpoint ? known.output : undefined;
                    const cutoff=resume?.checkpoint.count || 0;
                    if (resume && !memory) {
                        self.postMessage({indexing:{...outcarBatch({...resume,records:resume.records.slice(0,cutoff)}),reset:true,mode}});
                    } else {
                        self.postMessage({indexing:{runs:[],records:[],mode,...(resume ? {replaceFrom:cutoff} : {reset:true})}});
                    }
                    output=await parseOutcar({size,read,signal:scanning.signal,resume,
                        progress:(loaded,total)=>self.postMessage({progress:{loaded,total}}),
                        report:(batch,partial)=>{
                            output=partial;
                            self.postMessage({indexing:batch});
                        }});
                    const anchors=await collectAnchorHashes(fetchBytes,size,output.checkpoint?.offset).catch(()=>[]);
                    memory={...snapshot,output,anchors,outcarIndexRevision};
                    if (persistent && anchors.length) void writeIndex(data.cacheKey,memory);
                }
                value={scanned:output.records.length,mode,signature:await caseSignature(memory?.anchors)};
            } finally { scanning=null; }
        } else if (action==='cancelOpen') {
            scanning?.abort(Error('已停止索引，保留已读取的数据。')); value=true;
        } else if (action==='cancelAtoms') {
            atomic?.abort(Error('已取消原子曲线计算。')); value=true;
        } else if (!output) throw Error('请先读取 OUTCAR。');
        else if (action==='oszicar') value=matchOszicar(output,data.text);
        else if (action==='propertyCandidates') {
            const runEnds=new Map();
            for (const row of output.records) if (row.tables.force && row.geometryCell) {
                const marker={id:row.id,run:row.run,step:row.step},old=runEnds.get(row.run);
                runEnds.set(row.run,old ? [old[0],marker] : [marker]);
            }
            value=[...runEnds.values()].flatMap(records=>records.length===2 && records[0].id===records[1].id ? records.slice(0,1) : records);
        }
        else if (action==='linkCandidates') {
            const sampling=!scanning && output.runs.length===1 ? data.sampling : undefined;
            const wanted=new Map(output.runs.map(run=>[run.id,new Set(ionicStepCandidates(data.step,run.settings.NBLOCK,run,sampling))]));
            value=[];
            for (const row of output.records) if (wanted.get(row.run)?.has(row.step) && row.tables.force && row.geometryCell) {
                value.push({id:row.id,run:row.run,step:row.step});if (value.length>24) break;
            }
        }
        else if (action==='atoms') {
            if (atomic) throw Error('已有原子曲线正在计算。');
            atomic = new AbortController();
            try { value=await atomSeries(data,(done,total)=>self.postMessage({analysis:{id,done,total}}),atomic.signal); }
            finally { atomic=null; }
        } else {
            const row = output.records[data.index];
            if (!row) throw Error('该离子步尚未索引。');
            if (action==='scf') value=await readOutcarScf(read,row);
            else if (action==='detail') value=await atomTable(row,data.first,data.last);
            else if (action==='geometry') value=await readGeometry(row,data.withMoment);
            else if (action==='raw') value=await readOutcarExcerpt(read,row.refs[data.group] || row.refs.step,size);
            else throw Error('未知的 OUTCAR 操作。');
        }
        self.postMessage({id,value});
    } catch (error) { self.postMessage({id,error:String(error.message || error)}); }
};
