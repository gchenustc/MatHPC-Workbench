import {getAxis} from './vasp-output-series.mjs';
import {lammpsClock} from './lammps-timeline.mjs';
import {clockInterval,scaledTime} from './trajectory-clock.mjs';
const fail=s=>{throw Error(s);};
const finite=Number.isFinite;
const increasing=values=>values.every((v,i)=>finite(v) && (!i || v>values[i-1]));

// A colname can mask a raw quantity. Check the source even for a
// caller-supplied metric list.
const lammpsKeys={temperature:['temp'],pressure:['press'],volume:['vol'],energy:['pe','etotal'],force:['fmax']};
function lammpsMetric(run,id,index){
    const column=run.columns[index];
    if(!column || column.unverifiedPressure || column.unverifiedLabel || !lammpsKeys[id]?.includes(column.key))return false;
    return !run.columns.some((c,i)=>i!==index && c.key===column.key);
}

export const metricsFor=(run,engine,last)=>{
    // Key, source column, exact physical quantity, unit. Never fill a missing
    // value from an older row, a target pressure or an unrelated SCF cycle.
    if (engine==='VASP') return [
        ['energy','toten','TOTEN','eV'],['volume','volume','V','Å³'],['pressure','pressure','Pext','kbar'],
        ['temperature','temperature','T','K'],['force','forceMax','max |F|','eV/Å'],
        run.settings.noncollinear || finite(last?.data?.magNorm) ? ['moment','magNorm','|M|','μB'] : ['moment','magTotal','M','μB']];
    if (engine==='CP2K') return [
        ['energy','potential','Epot','Ha'],['volume','volume','V','Å³'],['pressure','pressure','P','bar'],
        ['temperature','temperature','T','K'],['force','maxForce','max |F|','Ha/bohr'],
        finite(last?.mullikenMax) ? ['moment','mullikenMax','Mulliken max |Mᵢ|','μB'] :
            ['moment','hirshfeldMax','Hirshfeld max |Mᵢ|','μB']];
    const column=key=>run.columns.findIndex(c=>c.key===key);
    const choices=[['energy',column('pe')>=0 ? 'pe':'etotal',column('pe')>=0 ? 'Epot':'Etot'],
        ['volume','vol',run.dimension===2 ? 'Area':'V'],['pressure','press','P'],['temperature','temp','T'],['force','fmax','max |Fᵢ|']];
    return choices.flatMap(([name,key,quantity])=>{
        const i=column(key);
        if (!lammpsMetric(run,name,i)) return [];
        return [[name,i,quantity,run.columns[i].unit || '?']];
    });
};

// Small, transferable column tables for explicit run selection. Avoid retaining
// SCF iterations, positions or an entire parser in the structure window.
export function thermoTable(engine,run,rows,segment,metrics=metricsFor(run,engine,rows.at(-1)),format,options={}){
    const vasp=engine==='VASP',lammps=engine==='LAMMPS',cp=engine==='CP2K';
    const defs=metrics.filter(([id,key])=>['temperature','pressure','volume','energy'].includes(id) &&
        (!lammps || lammpsMetric(run,id,key)));
    if(vasp)defs.push(['total','etotal','ETOTAL','eV'],['kinetic','ekin','EKIN','eV']);
    if(cp)defs.push(['conserved','conserved','Conserved','Ha'],['kinetic','kinetic','Ekin','Ha'],['total','mechanical','Epot + Ekin','Ha']);
    const col=key=>{
        const ids=run.columns?.flatMap((c,k)=>c.key===key?[k]:[])||[];
        return ids.length===1?ids[0]:-1;
    };
    if(lammps)for(const [id,key,label] of [['total','etotal','Etot'],['kinetic','ke','Ekin']]){
        const k=col(key);
        if(k>=0 && !defs.some(d=>d[1]===k))defs.push([id,k,label,run.columns[k].unit||'?']);
    }
    const n=rows.length,steps=new Float64Array(n),times=new Float64Array(n),gaps=new Uint8Array(n);
    const fields=defs.map(([id,key,label,unit])=>({id,key,label,unit,values:new Float64Array(n)}));
    const t=lammps?col('time'):-1;
    const rounding=t>=0?new Float64Array(n):null;
    const clock=vasp?getAxis(run,'fs',rows.at(0)?.step,options.manualDt):null;
    const timeUnit=vasp?(clock.time && clock.dt?'fs':''):lammps?(run.columns[t]?.unit||''):
        format==='ener' || run.meta?.type==='MD'?'fs':'';
    let i=0;
    for(const row of rows){
        const raw=vasp?row.data:lammps?row.values:row;
        for(const f of fields){
            const key=f.key;
            f.values[i]=finite(raw[key])?raw[key]:NaN;
            // Only the output view has explicitly paired the companion. Never
            // promote an input target, an unrelated step or an unresolved value.
            if(vasp && options.paired && !finite(f.values[i]) && finite(row.supplement?.[key]) &&
                ['temperature','etotal','ekin'].includes(key) && Number.isSafeInteger(row.companion?.line) &&
                row.companion.line>0 && !row.companion.conflict && !row.companion.disagrees?.includes(key)){
                f.values[i]=row.supplement[key];
                (f.oszicarLines??=new Float64Array(n))[i]=row.companion.line;
            }
        }
        steps[i]=Number.isSafeInteger(row.step)?row.step:NaN;
        times[i]=timeUnit?((vasp?clock.value(row):lammps?raw[t]:row.time)??NaN):NaN;
        if(rounding && finite(row.timeTolerance) && row.timeTolerance>0)rounding[i]=row.timeTolerance;
        gaps[i]=row.breakBefore || i>0 && (steps[i]<=steps[i-1] ||
            vasp && run.kind==='md' && steps[i]!==steps[i-1]+1)?1:0;
        i++;
    }
    return {engine,segment,mode:format==='ener'?'MD':run.meta?.type||run.kind||'',
        atoms:run.settings?.NIONS??run.meta?.atoms,steps,times,timeUnit,gaps,count:n,
        ...(rounding && {rounding}),columns:fields.filter(c=>c.values.some(finite))};
}
function clockScale(unit){
    if(unit==='τ')return [unit,1];
    const factor=({s:1e15,ms:1e12,'µs':1e9,'μs':1e9,us:1e9,ns:1e6,ps:1e3,fs:1})[unit];
    return typeof factor==='number'?['fs',factor]:null;
}
function normalizedClock(run){
    const raw=clockScale(run.timeUnit);
    if(raw)return raw;
    const clock=lammpsClock(run.timeUnit);
    return clock && [clock.unit,clock.factor];
}
function checkStepMapping(rows,manual){
    if(!manual)return rows.map(r=>r.step);
    if(!Number.isSafeInteger(manual.first) || !Number.isSafeInteger(manual.stride) || manual.stride<=0)
        fail('请填写第一个采样帧对应的日志步号，以及每一原始帧跨越的模拟步数。');
    return rows.map(r=>{
        const offset=r.index-rows[0].index;
        if(!Number.isSafeInteger(offset))return NaN;
        const delta=offset*manual.stride;
        // A negative origin can bring an out-of-range product back into
        // range. Round only the final sum, which is checked by matchThermo.
        return Number.isSafeInteger(delta)?manual.first+delta:
            Number(BigInt(manual.first)+BigInt(offset)*BigInt(manual.stride));
    });
}
function clockMatches(rows,i,time,unit,rounding){
    const row=rows[i];
    if(!finite(row.time) || !row.timeUnit)return true;
    if(row.timeUnit!==unit)return false;
    if(row.time===time)return true;
    // Absolute time is arbitrary. Allow the log's printed precision only
    // if its uncertainty is smaller than half the local frame spacing.
    let gap=Infinity;
    for(const k of [i-1,i+1]){
        const other=rows[k];
        if(other?.timeUnit===unit && finite(other.time))
            gap=Math.min(gap,Math.abs(clockInterval(row.time,other.time)));
    }
    const printed=finite(gap) && rounding*2<gap ? rounding : 0;
    const delta=Math.abs(clockInterval(row.time,time));
    return 2*delta<gap && delta<=Math.max(.0001,printed);
}
export function matchThermo(rows,run,manual){
    const keys=checkStepMapping(rows,manual);
    if(!keys.every(Number.isSafeInteger) || !increasing(keys))
        fail('轨迹缺少唯一递增步号，请核对并手动指定起始步和帧间隔。');
    if(run.atoms && run.atoms!==rows[0].n)fail('日志和轨迹的原子数不同，无法关联。');
    const positions=new Map();
    let previous;
    for(let i=0;i<run.steps.length;i++){
        const step=run.steps[i];
        if(!Number.isSafeInteger(step))continue;
        if(step<=previous)fail('该运行段有重复或回退的步号，请分段后再关联。');
        positions.set(step,i);previous=step;
    }
    const clock=normalizedClock(run),times=new Float64Array(rows.length).fill(NaN);
    const records=Int32Array.from(keys,x=>positions.get(x)??-1);
    const gaps=new Uint8Array(rows.length);
    let matches=0,prev=-1;
    for(let i=0;i<rows.length;i++){
        const k=records[i];
        if(k<0)continue;
        matches++;
        if(prev>=0)for(let j=prev+1;j<=k;j++)if(run.gaps[j]){gaps[i]=1;break;}
        prev=k;
        if(!clock || !finite(run.times[k]))continue;
        const time=times[i]=scaledTime(run.times[k],clock[1]);
        if(!finite(time) || (run.engine!=='VASP' &&
            !clockMatches(rows,i,time,clock[0],scaledTime(run.rounding?.[k]??0,clock[1]))))
            fail('相同步号对应的轨迹与日志时间不一致，请核对运行段。');
    }
    if(!matches)fail('没有相同步号。请核对来源和保存频率，不会按行号强行拼接。');
    const columns=run.columns.map(({id,label,unit,values})=>({
        id:'log-'+id,label,unit,values:Float64Array.from(records,j=>j<0?NaN:values[j])
    })).filter(c=>c.values.some(finite));
    if(!columns.length)fail('重合步号中没有可用的温度、压力、体积或能量。');
    return {name:run.name,segment:run.segment,signature:run.signature,engine:run.engine,matches,manual,
        times,keys,records,timeUnit:clock?.[0],columns,gaps};
}

export function scanAxis(rows,link,manual={}){
    const timed=rows.every(r=>r.timeUnit===rows[0].timeUnit) && rows[0].timeUnit &&
        increasing(rows.map(r=>r.time));
    const steps=rows.every(r=>Number.isSafeInteger(r.step)) && increasing(rows.map(r=>r.step));
    const byStep=steps || !!link;
    const base=Float64Array.from(rows,(r,k)=>link?link.keys[k]:steps?r.step:r.frame);
    if(manual.mode==='manual'){
        if(!(manual.dt>0) || !finite(manual.dt))fail('请设置正的时间步长。');
        const x=Float64Array.from(base,t=>{
            const delta=t-base[0];
            if(!Number.isSafeInteger(delta))fail('步号跨度过大，无法精确换算时间。请缩小选段。');
            return scaledTime(delta,manual.dt);
        });
        if(!increasing(x))fail('请设置正的时间步长。');
        return {x,unit:'fs',basis:byStep?'manualStep':'manualFrame',dt:manual.dt};
    }
    if(manual.mode!=='step'){
        if(timed)return {x:Float64Array.from(rows,r=>r.time),unit:rows[0].timeUnit,basis:'file'};
        if(link?.timeUnit && increasing(link.times))
            return {x:link.times,unit:link.timeUnit,basis:link.engine==='VASP'?'relative':'log'};
    }
    return {x:base,unit:byStep?'step':'frame',basis:byStep?'step':'frame'};
}
