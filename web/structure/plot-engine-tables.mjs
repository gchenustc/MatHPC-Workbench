import {Groups,outcarColumnName} from './vasp-output-series.mjs';
import {velocityColumns,normalizeVelocityUnit} from './cp2k-velocity.mjs';
import {groups as cpGroups} from './cp2k-quantities.mjs';

// Match the application's tab-separated DAT writers. Never infer a quantity
// from a free-form column suffix, a file name or a comment containing a path.
const vaspColumns=new Map([[outcarColumnName('forceAtom',''),'']]);
const vaspLabels=new Map([['max_force_atom','最大力原子编号'],['ionic_step','离子步'],['time_ps','时间'],['time_fs','时间']]);
for(const [,base,entries] of Object.values(Groups)){
    for(const [key,caption] of entries)for(const unit of base==='kbar'?[base,'GPa']:[base]){
        const title=outcarColumnName(key,unit);
        vaspColumns.set(title,unit);vaspLabels.set(title,caption);
    }
}
const cpLabels=new Map([['step','步号'],['time_fs','时间'],['run_segment','运行段'],['scf_converged','SCF 收敛'],['evaluation','计算序号']]);
for(const [group,[,,members]] of Object.entries(cpGroups)){
    for(const [key,label] of Object.entries(members))cpLabels.set(key,group==='fileForce'?'配套文件 · '+label:label);
}
const electronic=['ionic_step','scf_iteration','energy_eV','energy_change_eV','eigenvalue_energy_change_eV'];
const cpHeader=['run_segment','mode','step','time_fs','evaluation','scf_converged'];
const has=(labels,keys,offset=0)=>keys.every((key,i)=>labels[i+offset]===key);
const sequence=(start,end)=>Array.from({length:end-start},(_,i)=>i+start);
const reported=unit=>/^(?:unknown|单位未确认|see velocity_unit)$/i.test(unit)?'':unit;

function vaspSchema(labels){
    if(labels.length===electronic.length&&has(labels,electronic)){
        return {engine:'VASP',signals:[2,3,4],x:[1],units:['','','eV','eV','eV'],ionic:0,iteration:1};
    }
    const step=Number(labels[0]==='time_fs'||labels[0]==='time_ps');
    if(labels[step]!=='ionic_step'||labels.length<=step+1||!labels.slice(step+1).every(key=>vaspColumns.has(key)))return;
    const signals=sequence(step+1,labels.length).filter(i=>labels[i]!=='max_force_atom');
    if(!signals.length)return;
    const units=labels.map(key=>vaspColumns.get(key)||'');
    if(step)units[0]=labels[0].slice(5);
    return {engine:'VASP',signals,x:step?[0,1]:[0],units,step,time:step?0:undefined};
}

function cp2kSchema(labels){
    if(!has(labels,cpHeader)||labels.length<=cpHeader.length)return;
    const tail=labels.length-velocityColumns.length;
    const velocity=has(labels,velocityColumns,tail);
    const signals=sequence(cpHeader.length,velocity?tail:labels.length);
    const units=labels.map((_,i)=>i===3?'fs':''),speeds=[],keys=new Set([...cpHeader,...velocityColumns,'break_before','record_index']);
    for(const i of signals){
        const m=/^([A-Za-z][A-Za-z0-9_]*)(?: \[([^\[\]\x00-\x1f]{1,80})\])?$/.exec(labels[i]);
        if(!m||keys.has(m[1]))return;
        keys.add(m[1]);
        units[i]=reported(m[2]||'');
        if(m[1]==='maxSpeed'||m[1]==='rmsSpeed')speeds.push(i);
    }
    if(!signals.length||velocity!==!!speeds.length)return;
    return {engine:'CP2K',signals,x:[3,2,4],units,step:2,time:3,segment:0,mode:1,scf:5,
        text:velocity?[1,tail,tail+1,tail+2]:[1],speeds,velocity:velocity?tail:undefined};
}

export function engineTableSchema(labels,cp2k){
    if(new Set(labels).size!==labels.length)return;
    return cp2k?cp2kSchema(labels):vaspSchema(labels);
}

const pressurePrefix=['record_index','source_line','source_end_line','Step','Time'];
const pressureCheck=['Pxx','Pyy','Pzz','Pxy','Pxz','Pyz','Press','mean','delta','reason'];
const pressureLabels=new Map([['Step','步号'],['Time','时间'],['Press','打印压力'],['mean','对角均值'],
    ['delta','均值减打印压力'],['span','主压力极差'],['P1','主压力 1'],['P2','主压力 2'],['P3','主压力 3']]);
const pressureReasons=new Set(['dimension-required','dimension-conflict','unknown-unit','unit-mismatch',
    'missing-column','duplicate-column','unverified-column','non-finite','out-of-range','overflow']);

// exportLammpsDat writes literal TSV. A custom thermo name may itself
// contain quotes or match a control column used by another DAT writer.
export function thermoTableSchema(labels,units){
    if(!units||labels.length<3||units.length!==labels.length||!has(labels,['record_index','source_line'])||
        !has(units,['index','line'])||labels.some(s=>!s))return;
    const signals=sequence(2,labels.length),steps=signals.filter(i=>/^step$/i.test(labels[i]));
    const step=steps.length===1?steps[0]:undefined;
    return {engine:'LAMMPS',thermo:true,step,signals,x:step===undefined?[0]:[step,0],
        units:units.map(u=>u.slice(0,80))};
}

// Only these exports give the trailing reason column nonnumeric semantics.
// Each component keeps its own declared unit, including an explicit unknown.
export function pressureTableSchema(kind,labels,units){
    if(!units||!has(labels,pressurePrefix)||!has(units,['index','line','line','step'])||units.at(-1)!=='code')return;
    const check=kind==='check';
    const tail=check?pressureCheck:labels.length===9?['P1','P2','span','reason']:['P1','P2','P3','span','reason'];
    if(labels.length!==pressurePrefix.length+tail.length||!has(labels,tail,pressurePrefix.length))return;
    const reason=labels.length-1;
    return {engine:'LAMMPS',x:[3,4,0],step:3,time:4,text:[reason],omit:[1,2],reason,
        validReason:code=>code===(check?'compared':'ok')||pressureReasons.has(code),
        signals:check?[11,12,13,5,6,7,8,9,10]:sequence(5,reason),units:units.map(u=>u.slice(0,80))};
}

// Keep only the previous mode while parsing. It may be a local file name.
// A partial time column must not mask a clock restart in the next record.
export function engineRow(schema,row,columns,i,hard){
    const {mode,step,time,ionic,iteration,segment,velocity,speeds}=schema;
    const current=j=>columns[j]?.[i];
    if(mode!==undefined){
        if(i&&(schema.lastMode!==row[mode]||!Object.is(current(segment),columns[segment][i-1])))hard[i]=1;
        schema.lastMode=row[mode];
    }
    if(i&&ionic!==undefined&&current(ionic)!==columns[ionic][i-1])hard[i]=1;
    const tick=current(step??iteration),clock=current(time);
    if(hard[i])schema.lastClock=schema.lastStep=undefined;
    if(tick<schema.lastStep||clock<schema.lastClock){
        hard[i]=1;
        schema.lastClock=schema.lastStep=undefined;
    }
    if(Number.isFinite(tick))schema.lastStep=tick;
    if(Number.isFinite(clock))schema.lastClock=clock;
    if(velocity!==undefined&&speeds.some(j=>Number.isFinite(current(j)))){
        const unit=normalizeVelocityUnit(row[velocity]);
        if(row[velocity+1]==='conflict'||schema.speedUnit&&schema.speedUnit!==unit)schema.velocityConflict=true;
        schema.speedUnit=unit;
    }
}

export function finishEngineTable(schema,labels,columns,counts,rows,unitLabels){
    const {engine,x,signals,speeds=[],speedUnit,velocity}=schema;
    const units=schema.units.map((encoded,i)=>{
        const declared=unitLabels?.[i]?.slice(0,80);
        if(declared&&encoded&&declared!==encoded)throw Error('tableUnits');
        return declared||encoded;
    });
    const ignored=new Set([...(schema.text??[]),...(schema.omit??[])]);
    if(velocity!==undefined){
        ignored.add(velocity+3);
        for(const i of speeds){
            if(units[i]&&normalizeVelocityUnit(units[i])!==speedUnit||labels[i].endsWith('[see velocity_unit]'))
                schema.velocityConflict=true;
            if(!units[i]&&speedUnit&&speedUnit!=='unknown')units[i]=speedUnit;
        }
        if(schema.velocityConflict)for(const i of speeds)ignored.add(i);
    }
    const axes=[],primary=[],other=[],skipped=[];
    const complete=x.filter(i=>counts[i]===rows);
    let xIndex=complete.find(i=>rows===1||columns[i].subarray(0,rows).some(v=>v!==columns[i][0]));
    if(schema.thermo&&!signals.some(i=>i!==xIndex&&counts[i]))xIndex=0;
    if(engine==='LAMMPS'&&xIndex===undefined)xIndex=0;
    const indexDerived=xIndex===undefined;
    if(indexDerived){
        xIndex=labels.length;
        labels.push('record_index');units.push('');
        const index=new Float64Array(rows);
        for(let i=0;i<rows;i++)index[i]=i+1;
        columns.push(index);
        axes.push(xIndex);
    }
    for(let i=0;i<counts.length;i++){
        if(ignored.has(i))continue;
        if(counts[i]===rows)axes.push(i);
        if(!counts[i]){skipped.push(labels[i]);continue;}
        if(i!==xIndex)(signals.includes(i)?primary:other).push(i);
    }
    if(engine==='LAMMPS'&&!schema.thermo){
        if(!primary.length)throw Error('pressureUnavailable');
        primary.sort((a,b)=>signals.indexOf(a)-signals.indexOf(b));
    }
    if(!primary.length)throw Error(schema.velocityConflict?'velocityUnits':'empty');
    const plotNames=labels.map((label,i)=>{
        if(schema.thermo)return label;
        if(i===schema.time)return 'time';
        if(engine==='CP2K'&&units[i])return label.replace(/ \[[^\]]+\]$/,'');
        if(engine==='VASP'&&signals.includes(i)&&units[i])
            return label.replace(/_(?:eV_A|eV|A3|A|muB|deg|kbar|GPa|K)$/,'').replaceAll('_',' ');
        return label;
    });
    const localNames=labels.map((label,i)=>{
        if(schema.thermo)return i===0?'记录序号':i===1?'来源行号':undefined;
        if(label==='record_index')return '记录序号';
        if(engine==='CP2K')return cpLabels.get(label.split(' ')[0]);
        return engine==='LAMMPS'?pressureLabels.get(label):vaspLabels.get(label);
    });
    return {engine,thermo:!!schema.thermo,xIndex,primary,other,axes,skipped,indexDerived,units,plotNames,localNames,velocityConflict:!!schema.velocityConflict};
}
