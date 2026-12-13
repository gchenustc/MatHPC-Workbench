import {summarizeCalculation} from './calculation-summary.mjs';
import {readIndexedCell,readIndexedForceOrMoment} from './vasp-output.mjs';

// Reuse the range channel of the structure worker. A scan never receives an
// SSH identity or an absolute OS path.
let serial=0;
const pending=new Map();
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
self.onmessage=async ({data})=>{
    if (data.chunk!=null) {
        const delay=pending.get(data.chunk);
        if (!delay) return;
        pending.delete(data.chunk);
        if (data.error) delay.reject(Error(data.error));else delay.resolve(new Uint8Array(data.buffer));
        return;
    }
    const {id,size,engine,trace}=data;
    const hashes=[];
    const read=async (offset,length)=>{
        const bytes=await new Promise((resolve,reject)=>{
            const chunk=++serial;
            pending.set(chunk,{resolve,reject});
            self.postMessage({chunk,offset,length});
        });
        hashes.push(hex(await crypto.subtle.digest('SHA-256',bytes)));
        return bytes;
    };
    try {
        const progress=loaded=>self.postMessage({progress:{loaded,total:size}});
        const runs=await summarizeCalculation(engine,{size,read,progress,trace});
        const signature=hashes.length===1?hashes[0]:hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(hashes.join(''))));
        if(trace?.phaseFrame && engine==='VASP'){
            const row=runs.find(r=>r.segment===trace.phaseFrame);
            const meta=row?.phaseData;
            if(meta?.positions && meta.positions.count<=30000){
                const coordinates=await readIndexedForceOrMoment(read,meta.positions,'positions');
                const cell=await readIndexedCell(read,meta.cell);
                const atoms=coordinates.map(({position,force},i)=>({
                    id:i+1,position,force,element:meta.species.find(s=>s.first<=i+1 && i+1<=s.last)?.element||'X'
                }));
                row.phaseFrame={atoms,cell,units:'angstrom',pbc:Array(3).fill(!!cell),pbcKnown:Array(3).fill(!!cell)};
            }
        }
        const buffers=trace?.network ? runs.flatMap(r=>r.steps?[r.steps.buffer,r.times.buffer,r.gaps.buffer,
            ...r.columns.map(c=>c.values.buffer)]:[]) : runs.flatMap(({curve:c})=>c?[c.x,c.y,c.gaps,...Object.values(c.locator || {})]
            .filter(ArrayBuffer.isView).map(v=>v.buffer):[]);
        self.postMessage({id,value:{runs,signature}},buffers);
    } catch(e) {self.postMessage({id,error:e.message || String(e)});}
};
