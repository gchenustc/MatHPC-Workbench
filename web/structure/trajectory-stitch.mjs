// Local LAMMPS text only. Validate with the viewer's parser but retain original
// frame rows: reconstructing from the structure model would drop custom columns.
import {parseLammps} from './md.mjs';
import {resolveDumpColumns} from './lammps-columns.mjs';

export const STITCH_LIMITS=Object.freeze({
    files:16,bytes:16*1024*1024,frames:6000,atomRows:250000,atomsPerFrame:100000,
    lineLength:4096,lines:350000,columns:128
});

const reject=(code,detail='')=>{throw Object.assign(new Error(code),{code,detail});};
const words=line=>line.trim().split(/\s+/);
const key=line=>line.trim().replace(/^ITEM:\s*/,'');
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const bounds=f=>[...f.origin,...f.cell.flat()];
const sameBounds=(a,b,tol)=>a.every((x,i)=>Math.abs(x-b[i])<=tol);
const idKey=token=>token.replace(/^\+?0+(?=\d)|^\+/,'');

function preflight(text,tally){
    const limit=STITCH_LIMITS;
    if(typeof text!=='string'||!text.trim()||/[\0\uFFFD]/.test(text))reject('text');
    if(text.length>limit.bytes||(tally.bytes+=new TextEncoder().encode(text).length)>limit.bytes)reject('size');
    const raw=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    let countNext=false;
    for(const {0:line} of raw.matchAll(/[^\n]*\n|[^\n]+$/g)){
        if(++tally.lines>limit.lines||line.trimEnd().length>limit.lineLength||line.length>limit.lineLength+1)reject('limits');
        if(countNext){
            const n=Number(line);
            if(!Number.isSafeInteger(n)||n<=0)reject('count');
            if(n>limit.atomsPerFrame||(tally.atomRows+=n)>limit.atomRows)reject('limits');
        }
        countNext=/^ITEM:\s*NUMBER OF ATOMS$/.test(line.trim());
        if(/^ITEM:\s*TIMESTEP$/.test(line.trim())&&++tally.frames>limit.frames)reject('limits');
        if(/^ITEM:\s*ATOMS\s/.test(line.trim())&&words(key(line)).length>limit.columns+1)reject('limits');
    }
    return raw;
}

// md.mjs accepts optional UNITS and TIME before TIMESTEP. Keep these in
// their original frame, not appended to the previous segment on a cut.
function indexFrame(lines,start,frame){
    while(!lines[start]?.trim()&&start<lines.length)start++;
    let i=start,units=0;
    while(i<lines.length&&['UNITS','TIME'].includes(key(lines[i]))){
        if(key(lines[i])==='UNITS'&&++units>1)reject('units');
        i+=2;
    }
    if(!lines[i]||key(lines[i])!=='TIMESTEP'||Number(lines[i+1])!==frame.step||
        Number(lines[i+3])!==frame.atoms.length||!/^ATOMS\s/.test(key(lines[i+8])))reject('layout');
    const columns=words(key(lines[i+8])).slice(1);
    const box=words(key(lines[i+4])).slice(2).join(' ');
    const first=i+9,end=first+frame.atoms.length;
    if(end>lines.length||!frame.atoms.length)reject('count');
    return {lines,start,first,end,columns,box};
}

// Match by exact integer ID, including identifiers larger than 2^53. All
// non-coordinate tokens must match verbatim so discrepant custom data survives
// as a conflict rather than one segment silently winning.
function extraValues(block){
    const {columns,lines,first,end}=block;
    const id=columns.indexOf('id');
    const ignored=new Set(['id',...resolveDumpColumns(columns).position]);
    const extra=columns.map((c,i)=>ignored.has(c)?-1:i).filter(i=>i>=0);
    const map=new Map();
    for(let i=first;i<end;i++){
        const row=words(lines[i]);
        map.set(idKey(row[id]),extra.map(j=>row[j]).join(' '));
    }
    return map;
}
function compareOverlap(previous,frame,block,tol){
    const other=previous.source.getFrame(previous.index);
    if(other.time!==frame.time)reject('time');
    if(!sameBounds(bounds(other),bounds(frame),tol))reject('box');
    const a=extraValues(previous.block),b=extraValues(block);
    for(let j=0;j<frame.atoms.length;j++){
        const x=other.atoms[j],y=frame.atoms[j];
        if(distance(x.position,y.position)>tol||
            (x.unwrappedPosition&&distance(x.unwrappedPosition,y.unwrappedPosition)>tol))reject('position',String(y.id));
        if(a.get(String(y.id))!==b.get(String(y.id)))reject('properties',String(y.id));
    }
}
function checkFrame(first,frame,block,report){
    if(!frame.explicitIds||frame.atoms.some(a=>a.id===0))reject('ids');
    if(!frame.pbcKnown.every(Boolean))reject('boundary');
    if(!first){
        report.atoms=frame.atoms.length;
        report.units=frame.sourceUnits??null;
        report.columns=block.columns;
        report.boundaries=block.box;
        report.timeRecorded=frame.time!==undefined;
        return;
    }
    if((frame.sourceUnits??null)!==report.units)reject('units');
    if((frame.time!==undefined)!==report.timeRecorded)reject('time');
    if(block.columns.join(' ')!==report.columns.join(' '))reject('columns');
    if(block.box!==report.boundaries)reject('boundary');
    if(frame.atoms.length!==report.atoms)reject('count');
    for(let i=0;i<frame.atoms.length;i++){
        const x=first.atoms[i],y=frame.atoms[i];
        if(x.id!==y.id||x.type!==y.type||x.element!==y.element||x.label!==y.label||
            x.moleculeId!==y.moleculeId||x.mass!==y.mass)reject('identity',String(y.id));
    }
}

function checkSpacing(report,kept,frequencies,stride){
    // Infer only from intervals within input files, never from a join itself.
    const mode=[...frequencies].sort(([a,x],[b,y])=>y-x||a-b)[0]?.[0];
    report.stride=stride??mode??null;
    report.strideSource=stride!=null?'explicit':mode?'inferred':'unknown';
    for(let i=1;i<kept.length;i++){
        const a=kept[i-1],b=kept[i],delta=b.step-a.step;
        if(!Number.isSafeInteger(delta))reject('step');
        if(report.stride&&delta!==report.stride)report.gaps.push({
            from:a.step,to:b.step,segment:b.segment,delta,
            missing:delta%report.stride===0?delta/report.stride-1:null
        });
    }
    if(!report.units)report.requires.push('units');
    if(!report.stride||report.gaps.length)report.requires.push('gaps');
}

export function stitchReady(report,confirmations={}){
    return !!report?.complete&&report.requires.every(key=>confirmations[key]===true);
}

export function previewStitch(files,{tolerance=1e-6,stride=null}={}){
    const report={schema:'mathpc.trajectory-stitch/1',format:'lammps-dump',limits:STITCH_LIMITS,
        policy:'Ordered suffix overlap; original steps and values; no offsets or interpolation. Cartesian Euclidean and box component tolerance in native units; exact other fields.',
        tolerance,expectedStride:stride,segments:[],duplicates:[],gaps:[],requires:[],complete:false,
        totals:{bytes:0,frames:0,atomRows:0,lines:0}};
    const kept=[],positions=new Map(),frequencies=new Map();
    let first,last,segment,step;
    try{
        if(!Array.isArray(files)||files.length<2||files.length>STITCH_LIMITS.files)reject('files');
        if(!Number.isFinite(tolerance)||tolerance<0)reject('tolerance');
        if(stride!==null&&(!Number.isSafeInteger(stride)||stride<1))reject('stride');
        report.segments=files.map((f,i)=>({segment:i+1,name:String(f?.name||i+1).split(/[\\/]/).pop().slice(0,255)}));
        for(const info of report.segments){
            segment=info.segment;step=undefined;
            const raw=preflight(files[segment-1]?.text,report.totals);
            const source=parseLammps(raw,'lammps-dump');
            if(source.warnings.some(s=>s.startsWith('Incomplete trailing')))reject('incomplete');
            const lines=raw.split('\n');
            Object.assign(info,{frames:source.count,first:source.stepAt(0),last:source.stepAt(source.count-1),kept:0,duplicates:0});
            let cursor=0,previous,overlap;
            for(let index=0;index<source.count;index++){
                step=source.stepAt(index);
                const frame=source.getFrame(index);
                const block=indexFrame(lines,cursor,frame);
                cursor=block.end;
                checkFrame(first,frame,block,report);
                first??=frame;
                if(previous!==undefined){
                    const delta=step-previous;
                    if(!Number.isSafeInteger(delta)||delta<=0)reject('step');
                    frequencies.set(delta,(frequencies.get(delta)??0)+1);
                }
                previous=step;
                if(last&&step<=last.step){
                    const pos=positions.get(step);
                    if(pos===undefined||(index>0&&overlap!==pos))reject('order');
                    const old=kept[pos];
                    compareOverlap(old,frame,block,tolerance);
                    report.duplicates.push({step,keptSegment:old.segment,skippedSegment:segment});
                    info.duplicates++;
                    overlap=pos+1;
                    continue;
                }
                if(overlap!==undefined&&overlap!==kept.length)reject('order');
                overlap=undefined;
                if(last&&report.timeRecorded&&frame.time<=last.time)reject('time');
                last={segment,index,source,block,step,time:frame.time};
                positions.set(step,kept.length);
                kept.push(last);info.kept++;
            }
            if(overlap!==undefined&&overlap!==kept.length)reject('order');
            if(lines.slice(cursor).some(line=>line.trim()))reject('incomplete');
        }
        checkSpacing(report,kept,frequencies,stride);
        report.output={frames:kept.length,first:kept[0].step,last:last.step};
        const blob=new Blob(kept.map(({block:b})=>b.lines.slice(b.start,b.end).join('\n')+'\n'),{type:'text/plain;charset=utf-8'});
        report.complete=true;
        return {report,blob};
    }catch(e){
        report.conflict={segment,step,code:e.detail!==undefined?e.code:'parse',detail:String(e.detail??e.message).slice(0,240)};
        return {report,blob:null};
    }
}
