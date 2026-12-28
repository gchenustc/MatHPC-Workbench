// Evidence for directly echoed, single-group, unambiguous NVT/NVE runs.
// Missing commands do not get inferred from temperatures or file names.
const opaqueCommands = new Set(['include','jump','if','python','shell']);
const changes = new Set(['read_data','read_restart','reset_timestep','change_box','velocity','set','include','jump','if','rerun','minimize','run_style','shell','python']);
const inactiveFixes = new Set(['ave/time','ave/correlate','ave/chunk','print','vector','property/atom','store/state','shake','rattle']);
export function phaseCommand(ctx,tokens,line){
    const [cmd,id,group,style]=tokens;
    const state=ctx.phaseState ??= {fixes:{},epoch:0,origin:0,evidence:null};
    if(opaqueCommands.has(cmd))state.opaque=true;
    if(changes.has(cmd)){
        state.epoch++; state.evidence=null;
        if(['read_data','read_restart','include','jump','if','python','shell','run_style'].includes(cmd)){
            state.fixes={};state.origin=line;
        }
    }
    if(cmd==='fix'&&/^[a-zA-Z0-9_-]+$/.test(id ?? '')&&id!=='__proto__'&&tokens.length>=4){
        state.fixes[id] = {group,style,line};
    }
    if(cmd==='unfix'&&tokens.length===2)delete state.fixes[id];
    if(cmd==='run'){
        state.evidence=null;
        const fixes=Object.values(state.fixes),integrators=fixes.filter(f=>!inactiveFixes.has(f.style));
        if(!state.opaque && tokens.length===2 && /^\d+$/.test(id ?? '') && Number.isSafeInteger(+id) && +id>0 && integrators.length===1 &&
            integrators[0].group==='all' && ['nvt','nve'].includes(integrators[0].style)){
            const f=integrators[0];
            state.evidence={kind:f.style,fixLine:f.line,runLine:line,epoch:state.epoch,origin:state.origin,requestedSteps:+id};
        }
    }
}
const column=(run,key)=>run.columns.filter(c=>c.key===key).length===1 ? run.columns.findIndex(c=>c.key===key) : -1;
function drift(run){
    const index=column(run,'etotal'),unit=run.columns[index]?.unit;
    if(index<0||!unit||!run.normalization||run.rows.length<2||run.failed)return null;
    const first=run.rows[0];
    const e0=first.values[index];
    if(!Number.isFinite(e0)||!Number.isSafeInteger(first.step))return null;
    let previous=first, maximum=0, elapsed=null, validTime=Number.isFinite(first.time);
    for(let i=1;i<run.rows.length;i++){
        const row=run.rows[i],value=row.values[index],delta=Number.isFinite(value)?value-e0:NaN;
        if(!Number.isFinite(delta)||!Number.isSafeInteger(row.step)||row.step<=previous.step||row.breakBefore)return null;
        maximum=Math.max(maximum,Math.abs(delta));
        validTime&&=Number.isFinite(row.time)&&row.time>previous.time;
        previous=row;
    }
    if(validTime&&Number.isFinite(previous.time-first.time)&&previous.time>first.time)elapsed=previous.time-first.time;
    const delta=previous.values[index]-e0, timeUnit=run.columns[column(run,'time')]?.unit ?? null;
    return {unit,rows:run.rows.length,firstStep:first.step,lastStep:previous.step,delta,maximum,
        perStep:delta/(previous.step-first.step),timeUnit,perTime:elapsed&&timeUnit&&Number.isFinite(delta/elapsed)?delta/elapsed:null};
}
const unitStyles = new Set(['real','metal','lj','si','cgs','electron','micro','nano']);
function timesAgree(a,b,toleranceA=0,toleranceB=0){
    // Use the coarser printed precision once, plus the timeline's floating-point margin.
    const margin=8*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b));
    return Math.abs(a-b)<=Math.max(toleranceA,toleranceB)+margin;
}
function boundaryClock(nvt,nve,before,after){
    const runs=[nvt,nve],rows=[before,after];
    const indices=runs.map(run=>column(run,'time'));
    const timeUnits=runs.map((run,i)=>run.columns[indices[i]]?.unit ?? null);
    // Only a sampled Time column is evidence. Step and timestep cannot reconstruct the clock.
    const sampledTimes=rows.map((row,i)=>{
        const time=row?.values[indices[i]];
        return Number.isFinite(time)?time:null;
    });
    const timeTolerances=rows.map((row,i)=>sampledTimes[i]!==null&&Number.isFinite(row.timeTolerance)&&row.timeTolerance>0
        ?row.timeTolerance:0);
    const units=nvt.units===nve.units&&unitStyles.has(nvt.units)?nvt.units:null;
    let timeStatus;
    if(!units||sampledTimes.some((t,i)=>t!==null&&!timeUnits[i])||
        (timeUnits[0]&&timeUnits[1]&&timeUnits[0]!==timeUnits[1]))timeStatus='units';
    else if(runs.some((run,i)=>indices[i]<0 && run.columns.some(c=>c.ambiguousTime)))timeStatus='ambiguous';
    else if(sampledTimes.includes(null))timeStatus='unreported';
    else timeStatus=timesAgree(...sampledTimes,...timeTolerances)?'same':'different';
    return {units,timeStatus,sampledTimes,timeUnits,timeTolerances};
}
export function inspectStageTransitions(report){
    const out=[];
    const runs=report?.segments ?? [];
    for(let i=1;i<runs.length;i++){
        const nvt=runs[i-1],nve=runs[i],a=nvt.stageEvidence,b=nve.stageEvidence;
        if(a?.kind!=='nvt'||b?.kind!=='nve'||a.origin!==b.origin||a.epoch!==b.epoch||a.runLine>=b.fixLine||b.fixLine>=b.runLine)continue;
        const before=nvt.rows.at(-1),after=nve.rows[0];
        const sameStep=Number.isSafeInteger(before?.step)&&Number.isSafeInteger(after?.step)&&before.step===after.step;
        const completeBefore=nvt.complete&&!nvt.failed&&Number.isSafeInteger(nvt.rows[0]?.step)&&before?.step===nvt.rows[0].step+a.requestedSteps;
        const steps=!Number.isSafeInteger(before?.step)||!Number.isSafeInteger(after?.step) ? 'unreported' : sameStep ? 'same' : 'different';
        const clock=boundaryClock(nvt,nve,before,after);
        const boundaryStep=sameStep&&(clock.timeStatus==='same'||clock.timeStatus==='unreported')?before.step:null;
        const tempA=column(nvt,'temp'),tempB=column(nve,'temp');
        const ta=before?.values[tempA],tb=after?.values[tempB],unit=nvt.columns[tempA]?.unit;
        const temperature=boundaryStep!==null&&completeBefore&&unit&&nve.columns[tempB]?.unit===unit&&Number.isFinite(ta)&&Number.isFinite(tb)&&
            Number.isFinite(tb-ta)?{before:ta,after:tb,delta:tb-ta,unit}:null;
        out.push({before:nvt.id,after:nve.id,lines:[a.fixLine,a.runLine,b.fixLine,b.runLine],steps,boundaryStep,...clock,
            sampledSteps:[before?.step??null,after?.step??null],completeBefore,temperature,
            drift:drift(nve),productionComplete:nve.complete&&!nve.failed&&Number.isSafeInteger(after?.step)&&
                nve.rows.at(-1)?.step===after.step+b.requestedSteps});
    }
    return out;
}
// One complete restricted LAMMPS dump frame. No filename convention is trusted.
export function readBoundaryVelocity(text){
    if(typeof text!=='string'||text.length>8*1024*1024)throw Error('velocityFormat');
    const lines=text.trim().split(/\r?\n/).map(line=>line.trim());
    let i=0,units=null,step=null,rows=null,box=false,time=null;
    while(i<lines.length){
        const header=lines[i++];
        if(header==='ITEM: UNITS'){
            if(units||!unitStyles.has(lines[i]))throw Error('velocityUnits');
            units=lines[i++];
        }else if(header==='ITEM: TIMESTEP'){
            if(step!==null||!/^\d+$/.test(lines[i]??'')||!Number.isSafeInteger(+lines[i]))throw Error('velocityFrame');
            step=+lines[i++];
        }else if(header==='ITEM: TIME'){
            if(time!==null||!scalar(lines[i]))throw Error('velocityFrame');
            time=+lines[i++];
        }else if(header==='ITEM: NUMBER OF ATOMS'){
            if(rows!==null||!/^\d+$/.test(lines[i]??'')||!Number.isSafeInteger(+lines[i])||+lines[i]<1)throw Error('velocityFrame');
            rows=+lines[i++];
        }else if(/^ITEM: BOX BOUNDS /.test(header)){
            if(box)throw Error('velocityFrame');
            box=true;
            for(let j=0;j<3;j++){
                const entries=lines[i++]?.split(/\s+/) ?? [];
                if(![2,3].includes(entries.length)||!entries.every(scalar)||+entries[0]>=+entries[1])throw Error('velocityFrame');
            }
        } else if(header.startsWith('ITEM: ATOMS ')){
            if(step===null||rows===null||!box||lines.length-i!==rows||!units)throw Error('velocityFrame');
            const names=header.split(/\s+/).slice(2), keys=['id','type','vx','vy','vz'];
            if(keys.some(k=>names.filter(n=>n===k).length!==1))throw Error('velocityColumns');
            const atoms=new Map();
            for(;i<lines.length;i++){
                const record=lines[i].split(/\s+/), [id,type,...v]=keys.map(k=>record[names.indexOf(k)]);
                if(record.length!==names.length||!/^\d+$/.test(id)||!/^\d+$/.test(type)||!Number.isSafeInteger(+id)||
                    !Number.isSafeInteger(+type)||+type<1||+id<1||atoms.has(+id)||!v.every(scalar))throw Error('velocityFrame');
                atoms.set(+id,{type:+type,v:v.map(Number)});
            }
            return {step,time,units,atoms};
        }else throw Error('velocityFrame');
    }
    throw Error('velocityFrame');
}
const scalar=x=>typeof x==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(x)&&Number.isFinite(+x);
export function compareBoundaryVelocity(pair,before,after){
    if(!pair.completeBefore||pair.steps!=='same')return {status:'step'};
    if(pair.timeStatus==='units'||!pair.units||before.units!==after.units||pair.units!==before.units)return {status:'units'};
    if(pair.timeStatus==='different'||pair.timeStatus==='ambiguous')return {status:'time'};
    if(pair.boundaryStep===null||before.step!==pair.boundaryStep||after.step!==pair.boundaryStep)return {status:'step'};
    const bothTimes=Number.isFinite(before.time)&&Number.isFinite(after.time);
    if(bothTimes&&!timesAgree(before.time,after.time))return {status:'time'};
    // Every available dump time must fit both log readings, even if the other dump is untimed.
    for(const frame of [before,after]){
        if(Number.isFinite(frame.time)&&pair.sampledTimes.some((t,i)=>t!==null&&!timesAgree(t,frame.time,pair.timeTolerances[i])))
            return {status:'time'};
    }
    if(before.atoms.size!==after.atoms.size)return {status:'atoms'};
    let maximum=0,atom=null;
    for(const [id,a] of before.atoms){
        const b=after.atoms.get(id);
        if(!b||a.type!==b.type)return {status:'atoms'};
        const difference=Math.hypot(...b.v.map((v,i)=>v-a.v[i]));
        if(!Number.isFinite(difference))return {status:'overflow'};
        if(difference>maximum){maximum=difference;atom=id;}
    }
    return {status:'matched',maximum,atom,count:before.atoms.size,unitStyle:pair.units,timeChecked:bothTimes};
}
