// Local LAMMPS text only. Validate with the viewer's parser but retain original
// frame rows: reconstructing from the structure model would drop custom columns.
import {parseLammps} from './md.mjs';
import {resolveDumpColumns} from './lammps-columns.mjs';

export const STITCH_LIMITS=Object.freeze({
    files:16,bytes:16*1024*1024,frames:6000,atomRows:250000,atomsPerFrame:100000,
    lineLength:4096,lines:350000,columns:128
});

const reject=(code,detail='',comparison)=>{throw Object.assign(new Error(code),{code,detail,comparison});};
const words=line=>line.trim().split(/\s+/);
const key=line=>line.trim().replace(/^ITEM:\s*/,'');
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const bounds=f=>[...f.origin,...f.cell.flat()];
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

// Locate the original atom line only on failure. The parser sorts by ID and
// source row order may differ. Never coerce identifiers or tokens to Number.
function atomLine(block,id){
    const {columns,lines,first,end}=block,j=columns.indexOf('id'),atomId=String(id);
    for(let i=first;i<end;i++){
        const fields=words(lines[i]);
        if(idKey(fields[j])===atomId)return {line:i+1,atomId,fields};
    }
    reject('layout');
}

function mismatch(code,column,left,right,metrics={}){
    reject(code,right.atomId??'',{column,rule:'exact',left,right,...metrics});
}

function exactAtomConflict(code,prior,block,x,y,column){
    const a=atomLine(prior,x.id),b=atomLine(block,y.id);
    const skip=new Set(['id',...resolveDumpColumns(block.columns).position]);
    const i=column ? block.columns.indexOf(column) :
        block.columns.findIndex((name,k)=>!skip.has(name)&&a.fields[k]!==b.fields[k]);
    if(i<0)reject(code,String(y.id));
    const value=row=>({atomId:row.atomId,line:row.line,value:row.fields[i]});
    const left=value(a),right=value(b),metrics={rule:'exact-token'};
    // A numeric delta can explain an exact-token mismatch, but it is never
    // used to accept one (even 1 and 1.0 remain different).
    const numeric=s=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s)&&Math.abs(Number(s))<=Number.MAX_SAFE_INTEGER;
    if(!['id','type','element','typelabel','mol'].includes(block.columns[i])&&numeric(left.value)&&numeric(right.value))
        metrics.difference=Math.abs(Number(left.value)-Number(right.value));
    mismatch(code,block.columns[i],left,right,metrics);
}

function positionConflict(prior,block,x,y,field,difference,tolerance){
    const a=atomLine(prior,x.id),b=atomLine(block,y.id);
    const names=[...resolveDumpColumns(block.columns).position];
    if(field==='unwrappedPosition')names.push('ix','iy','iz');
    const changed=names.filter(name=>{
        const i=block.columns.indexOf(name);
        return a.fields[i]!==b.fields[i];
    });
    // Scaled coordinates or image flags can be identical when the underlying
    // box has changed. In that case show the actual Cartesian vectors too.
    const column=changed.length ? changed.join(', ') : names.join(', ')+' / BOX BOUNDS';
    const point=(row,atom)=>({atomId:row.atomId,line:row.line,value:atom[field].slice(),
        tokens:(changed.length?changed:names).map(name=>({name,value:row.fields[block.columns.indexOf(name)]}))});
    mismatch('position',column,point(a,x),point(b,y),{
        rule:field==='position'?'cartesian-distance':'unwrapped-distance',difference,tolerance
    });
}

function compareOverlap(previous,frame,block,tol){
    const other=previous.source.getFrame(previous.index);
    if(other.time!==frame.time)mismatch('time','TIME',{value:other.time},{value:frame.time},
        {difference:Math.abs(other.time-frame.time)});
    const oldBox=bounds(other),newBox=bounds(frame);
    for(let i=0;i<oldBox.length;i++){
        const difference=Math.abs(oldBox[i]-newBox[i]);
        if(difference>tol){
            const column='BOX BOUNDS · '+['origin','a','b','c'][Math.floor(i/3)]+'.'+'xyz'[i%3];
            mismatch('box',column,{value:oldBox[i]},{value:newBox[i]},{rule:'component',difference,tolerance:tol});
        }
    }
    const a=extraValues(previous.block),b=extraValues(block);
    for(let j=0;j<frame.atoms.length;j++){
        const x=other.atoms[j],y=frame.atoms[j];
        const d=distance(x.position,y.position);
        if(d>tol)positionConflict(previous.block,block,x,y,'position',d,tol);
        if(x.unwrappedPosition){
            const unwrapped=distance(x.unwrappedPosition,y.unwrappedPosition);
            if(unwrapped>tol)positionConflict(previous.block,block,x,y,'unwrappedPosition',unwrapped,tol);
        }
        if(a.get(String(y.id))!==b.get(String(y.id)))exactAtomConflict('properties',previous.block,block,x,y);
    }
}
function checkFrame(first,frame,block,report,reference){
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
    if((frame.sourceUnits??null)!==report.units)mismatch('units','UNITS',{value:report.units},{value:frame.sourceUnits??null});
    if((frame.time!==undefined)!==report.timeRecorded)mismatch('time','TIME',{value:reference.time??null},{value:frame.time??null});
    if(block.columns.join(' ')!==report.columns.join(' ')){
        let i=0;
        while(block.columns[i]===report.columns[i])i++;
        mismatch('columns','ITEM: ATOMS #'+(i+1),{value:report.columns[i]??null},{value:block.columns[i]??null});
    }
    if(block.box!==report.boundaries)mismatch('boundary','BOX BOUNDS',{value:report.boundaries},{value:block.box});
    if(frame.atoms.length!==report.atoms)mismatch('count','NUMBER OF ATOMS',{value:report.atoms},{value:frame.atoms.length});
    for(let i=0;i<frame.atoms.length;i++){
        const x=first.atoms[i],y=frame.atoms[i];
        const column=x.id!==y.id?'id':x.type!==y.type?'type':x.element!==y.element?'element':
            x.label!==y.label?(block.columns.includes('typelabel')?'typelabel':'element'):
            x.moleculeId!==y.moleculeId?'mol':x.mass!==y.mass?'mass':null;
        if(column)exactAtomConflict('identity',reference.block,block,x,y,column);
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
    let first,last,segment,step,current,reference;
    try{
        if(!Array.isArray(files)||files.length<2||files.length>STITCH_LIMITS.files)reject('files');
        if(!Number.isFinite(tolerance)||tolerance<0)reject('tolerance');
        if(stride!==null&&(!Number.isSafeInteger(stride)||stride<1))reject('stride');
        report.segments=files.map((f,i)=>({segment:i+1,name:String(f?.name||i+1).split(/[\\/]/).pop().slice(0,255)}));
        for(const info of report.segments){
            segment=info.segment;step=current=reference=undefined;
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
                current={segment,index,step,block};
                // A shared step can belong to a much earlier input, not
                // necessarily the file immediately before the current one.
                reference=kept[positions.get(step)]??kept[0];
                checkFrame(first,frame,block,report,reference);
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
        const result={report,blob:null};
        if(e.comparison&&reference&&current){
            const comparison=report.conflict.comparison=e.comparison;
            for(const [side,src] of [['left',reference],['right',current]]){
                const {segment,index,step,block}=src,point=comparison[side];
                Object.assign(point,{segment,name:report.segments[segment-1].name,frame:index+1,step});
                // The local preview may show the two actual lines. Keep
                // unrelated raw fields out of the exportable JSON report.
                if(point.line)(result.excerpts??={})[side]=[block.lines[block.first-1],block.lines[point.line-1]];
            }
        }
        return result;
    }
}
