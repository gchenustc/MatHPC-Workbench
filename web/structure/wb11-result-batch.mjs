import {summarizeCalculation} from './calculation-summary.mjs';
import {groupComparisons} from './case-comparability.mjs';
import {identifyObservedOutput,logicalPath} from './wb11-input-receipt.mjs';

const textDecoder=new TextDecoder();
export const caseFileLimit=12*1024*1024;
export const caseCountLimit=24;
export const caseTotalLimit=48*1024*1024;
const engineName={cp2k:'CP2K',vasp:'VASP',lammps:'LAMMPS'};
const seconds='([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?)';
function wallTimes(engine,text,rows){
    // Use explicit wall-duration records only. CPU/step and physical time are
    // distinct observables; refuse ambiguous or unmatched per-segment rows.
    if(!rows.length||rows.some(row=>row.partial||row.failed||row.trailingFailureLine))return [];
    const pattern=engine==='CP2K'?new RegExp('^\\s*CP2K\\s+\\d+(?:\\s+[\\d.]+){4}\\s+'+seconds+'\\s*$','gm'):
        engine==='VASP'?new RegExp('^\\s*Elapsed time \\(sec\\):\\s+'+seconds+'\\s*$','gmi'):
        new RegExp('^\\s*Loop time of\\s+'+seconds+'\\s+on\\s+\\d+\\s+procs?\\b','gmi');
    const matches=Array.from(text.matchAll(pattern),m=>Number(m[1]));
    const complete=rows.every(row=>row.ended);
    // Program wall seconds and engine segment loop seconds are never pooled
    // across engines. CP2K/VASP logs with multiple embedded runs are ambiguous.
    if(!complete||matches.length!==rows.length||engine!=='LAMMPS'&&rows.length!==1)return [];
    return matches.map(v=>Number.isFinite(v)&&v>=0?v:undefined);
}
export async function summarizeLocalCase(file,{folderId='',signal=new AbortController().signal}={}){
    signal.throwIfAborted();
    const name=logicalPath(file?.webkitRelativePath||file?.name);
    if(!name)return [{folderId,name:'',error:'name'}];
    if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>caseFileLimit)return [{folderId,name,error:'size'}];
    try{
        const snapshot=await file.arrayBuffer();signal.throwIfAborted();
        if(snapshot.byteLength!==file.size)return [{folderId,name,error:'changed'}];
        const read=(start,length)=>{signal.throwIfAborted();return Promise.resolve(snapshot.slice(start,start+length));};
        const head=textDecoder.decode(snapshot.slice(0,262144));
        const detected=identifyObservedOutput(head);
        if(detected?.role!=='log')return [{folderId,name,error:'format'}];
        const engine=engineName[detected.engine];
        const records=await summarizeCalculation(engine,{size:snapshot.byteLength,read,signal});
        signal.throwIfAborted();
        if(!records.length)return [{folderId,name,engine,error:'records'}];
        const durations=wallTimes(engine,textDecoder.decode(snapshot),records);
        const fingerprint=await globalThis.crypto?.subtle?.digest('SHA-256',snapshot);
        signal.throwIfAborted();
        const digest=fingerprint&&Array.from(new Uint8Array(fingerprint),v=>v.toString(16).padStart(2,'0')).join('');
        return records.map((row,index)=>({...row,name,folderId,digest,
            ...(durations[index]!==undefined&&{wallSeconds:durations[index]})}));
    }catch(error){
        if(signal.aborted)throw error;
        return [{folderId,name,error:'records'}];
    }
}
const keys=['energy','force','wall'];
export function groupLocalCases(rows){
    const eligible=rows.filter(row=>!row.error);
    const energy=groupComparisons(eligible,'energy'),force=groupComparisons(eligible,'force');
    const groups={energy,force,wall:energy};
    const output=[];
    for(const row of rows){
        const metrics={};
        for(const key of keys){
            const model=groups[key].entries.get(row),metric=key==='wall'?{value:row.wallSeconds,unit:'s'}:row.metrics?.[key];
            if(!Number.isFinite(metric?.value)){
                metrics[key]={state:'unreported'};continue;
            }
            // Do not adapt or convert the displayed values. Existing evidence
            // grouping is additionally split by actual printed quantity/unit.
            const signature=key==='wall'?'wall seconds':metric.quantity+' ['+metric.unit+']';
            const group=model?.group;
            const compatible=group?.rows.filter(r=>key==='wall'?Number.isFinite(r.wallSeconds):
                r.metrics?.[key]?.unit===metric.unit&&r.metrics?.[key]?.quantity===metric.quantity)||[];
            // Different readings within a single explicitly chosen directory
            // are not a cross-directory comparison.
            if(!compatible.some(r=>r.folderId!==row.folderId&&(!row.digest||!r.digest||r.digest!==row.digest))){
                metrics[key]={state:'incompatible',issues:model?.issues||[]};continue;
            }
            metrics[key]={state:'comparable',group:group.id+' · '+signature,value:metric.value,unit:metric.unit};
        }
        output.push({folderId:row.folderId,name:row.name,segment:row.segment,engine:row.engine,error:row.error,metrics});
    }
    return output;
}
