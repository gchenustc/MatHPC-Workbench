import {normalizeElementSymbol, parseLammps} from './md.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {makeRemoteRangeReader} from './input-reader.mjs';

const SAFE_NAME=/^(?:\.\/)?([A-Za-z0-9_][A-Za-z0-9_.-]{0,127})$/;
const UNIT=/^(?:real|metal|nano|electron|micro|cgs|si|lj)$/;
const MAX_CONTEXT_BYTES=256*1024;
const localName=value=>SAFE_NAME.exec(value || '')?.[1];

function collect(declarations) {
    const unique=new Set(declarations.filter(Boolean));
    return unique.size===1 ? unique.values().next().value : undefined;
}

/** Read only a static subset; do not execute, expand variables, or guess a file relationship. */
export function lammpsCompanionEvidence(text,target,format) {
    const lines=String(text).replace(/\r\n?/g,'\n').split('\n');
    const units=[], dumps=new Set(), dumpIds=new Set(), dataFiles=new Set(), maps=new Map();
    let readsTarget=false, dynamic=false;
    for(const line of lines) {
        const body=line.replace(/#.*$/,'').trim();
        if(!body)continue;
        const f=body.split(/\s+/), [name,id,style]=f;
        if(/^(?:clear|include|jump|if|shell|python|run_style|read_restart|rerun|undump)$/.test(name) || /&$/.test(body)) dynamic=true;
        if(name==='units') {
            if(f.length===2 && UNIT.test(id))units.push(id); else dynamic=true;
        }
        if(name==='read_data') {
            const file=localName(id);
            if(!file || f.length!==2)dynamic=true;
            else {dataFiles.add(file);readsTarget ||= file===target;}
        }
        if(name==='dump') { if(dumpIds.has(id))dynamic=true; dumpIds.add(id); }
        if(name==='dump' && /^(?:custom|custom\/gz|atom|atom\/gz|xyz|xyz\/gz)$/.test(f[3] ?? '') && localName(f[5])===target) dumps.add(id);
        if(name==='dump_modify' && style==='element') {
            const symbols=f.slice(3).map(normalizeElementSymbol);
            if(symbols.length && symbols.every(Boolean)){
                const list=maps.get(id) ?? [];
                list.push(symbols.join(' '));
                maps.set(id,list);
            } else maps.set(id,['?', '!']);
        }
    }
    if(dynamic || (format==='lammps-data' ? !readsTarget : !dumps.size)) return null;
    const unitsSeen=[...new Set(units)];
    return {units:unitsSeen, maps:format==='lammps-data'?[]:[...dumps].flatMap(id=>maps.get(id) ?? []),
        data:format==='lammps-dump' && dataFiles.size===1 ? [...dataFiles][0]:null};
}

export function massElementCandidates(mass,units) {
    if(!['real','metal'].includes(units) || !Number.isFinite(mass) || mass<=0)return [];
    const tolerance=Math.max(.05,.004*mass);
    return [...atomicWeight].map(([symbol,weight])=>[symbol,Math.abs(weight-mass)])
        .filter(([,delta])=>delta<=tolerance).sort((a,b)=>a[1]-b[1]).slice(0,3).map(([symbol])=>symbol);
}

export async function readLammpsCompanions({rpc,server,folder,target,format,signal,join}) {
    if(!localName(target))return null;
    const list=await rpc('list',{server,path:folder,noRecent:true},signal).catch(()=>null);
    signal.throwIfAborted();
    if(!list || list.truncated || list.partial)return null;
    const files=new Set((list?.entries ?? []).filter(row=>!row.dir && !row.link && localName(row.name)===row.name).map(row=>row.name));
    const read=async name=>{
        if(!files.has(name))return null;
        const request={server,path:join(folder,name)};
        let owner;
        try{
            const snapshot=await rpc('structureStat',request,signal);
            owner={sourceToken:snapshot.source};
            if(!Number.isSafeInteger(snapshot.size)||snapshot.size<=0||snapshot.size>MAX_CONTEXT_BYTES)return null;
            const reader=makeRemoteRangeReader(rpc,request,snapshot,owner,signal);
            return new TextDecoder('utf-8',{fatal:true}).decode(await reader(0,snapshot.size));
        }catch(error){signal.throwIfAborted();return null;}
        finally{if(owner?.sourceToken)void rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});}
    };
    const candidates=[...files].filter(name=>name!==target && /^(?:in(?:[._-].+)?|.+\.in|log\.lammps)$/i.test(name)).sort();
    if(candidates.length>8)return null;
    const results=await Promise.all(candidates.map(async name=>[name,await read(name)]));
    signal.throwIfAborted();
    if(results.some(([,text])=>text===null))return null;
    const links=results.map(([name,text])=>[name,lammpsCompanionEvidence(text,target,format)]).filter(([,row])=>row);
    if(!links.length)return null;
    const declared=links.flatMap(([,row])=>row.units);
    let units=collect(declared);
    const maps=links.flatMap(([,row])=>row.maps);
    const mapping=collect(maps);
    const elementRows=new Map(), massRows=new Map();
    if(mapping && !/[?!]/.test(mapping))mapping.split(' ').forEach((element,i)=>elementRows.set(String(i+1),new Set([element])));
    const dataNames=[...new Set(links.map(([,row])=>row.data).filter(Boolean))];
    if(dataNames.length===1 && dataNames[0]!==target){
        const text=await read(dataNames[0]);
        if(text){
            try{
                const frame=parseLammps(text,'lammps-data').getFrame(0);
                if(frame.sourceUnits){declared.push(frame.sourceUnits);units=collect(declared);}
                const incompleteTypes=new Set(frame.atoms.filter(a=>a.type!=null&&!normalizeElementSymbol(a.element)).map(a=>String(a.type)));
                for(const atom of frame.atoms){
                    if(atom.type==null)continue;
                    const key=String(atom.type), element=normalizeElementSymbol(atom.element);
                    if(element && !incompleteTypes.has(key) && new Set(maps).size<=1){
                        if(!elementRows.has(key))elementRows.set(key,new Set());
                        elementRows.get(key).add(element);
                    }
                    if(Number.isFinite(atom.mass)){
                        if(!massRows.has(key))massRows.set(key,new Set());
                        massRows.get(key).add(atom.mass);
                    }
                }
            }catch{/* Optional evidence must not prevent geometry opening. */}
        }
    }
    return {units,typeMap:Object.fromEntries([...elementRows].filter(([,values])=>values.size===1).map(([key,values])=>[key,[...values][0]])),
        masses:Object.fromEntries([...massRows].filter(([,values])=>values.size===1).map(([key,values])=>[key,[...values][0]])),
        names:links.map(([name])=>name),conflict:new Set(declared).size>1||new Set(maps).size>1||[...elementRows.values()].some(s=>s.size>1)};
}
