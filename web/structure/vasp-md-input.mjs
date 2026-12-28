import {rescaleTargetK,vaspMdSampling,vaspMlSampling} from './vasp-md-sampling.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {velocityFrame,velocityScale,velocityRows,normalizedVelocities} from './potential-velocity.mjs';

// Keep the original fixed-cell controls unchanged unless the user opts in.
export const vaspMdDefaults=Object.freeze({
    mdVelocity:'temperature',mdSourceDt:'',mdThermal:'nose',mdEnd:600,mdInterval:1,
    mdStages:false,mdEquilibrate:200,mdSample:1000,mdSampleMode:'nvt'
});
const fail=(issue,subject,field)=>{throw Object.assign(Error(issue),{issue,subject,field});};
const axes=[0,1,2];
const fmt=n=>String(+n.toPrecision(12));
function numeric(raw,field,tag,{steps=false,max=steps?1e7:1e9}={}){
    const s=typeof raw==='string'||typeof raw==='number'?String(raw).trim():'';
    const v=/^[+]?(?:\d+\.?\d*|\.\d+)(?:[EeDd][+-]?\d+)?$/.test(s)?Number(s.replace(/[dD]/,'E')):NaN;
    if(!(v>0&&v<=max)||steps&&!Number.isSafeInteger(v))fail(steps?'integer':'number',tag,field);
    return v;
}
// VASP 5.4.4 writes Cartesian CONTCAR velocities with eight significant
// digits. Project the half-unit rounding bounds on the constrained direction.
// A lone nonzero Cartesian projection can never cancel within its own bound.
const halfUnit=v=>v===0?0:.5*10**(Math.floor(Math.log10(Math.abs(v)))-7);
function fromFrame(frame,prepared,c,precision){
    if(frame.atoms.some(a=>a.cp2kVelocity!=null)){
        try{frame=velocityRows(frame);}
        catch{fail('mdVelocityUnit','POSCAR','mdVelocity');}
    }
    const style=frame.lammpsExportUnits??frame.sourceUnits;
    const unit=frame.velocityUnit;
    const direct=unit==='direct/step';
    const byStyle=frame.lammps&&!normalizedVelocities(frame)&&['real','metal'].includes(style);
    const bad=frame.atoms.findIndex(({velocity:v})=>!Array.isArray(v)||v.length!==3||!axes.every(i=>Number.isFinite(v[i])));
    if(bad!==-1)fail('mdVelocityMissing',bad+1,'mdVelocity');
    if(frame.velocityUnitSource==='conflict'||(!unit&&!byStyle)||
        unit&&!direct&&(typeof unit!=='string'||unit.length>64||/[\x00-\x1f\u2028\u2029]/.test(unit)||!Number.isFinite(velocityScale(unit)))||
        byStyle&&(unit&&velocityScale(unit)!==(style==='real'?1:.001)||
            frame.sourceUnits&&frame.sourceUnits!==style))fail('mdVelocityUnit','POSCAR','mdVelocity');
    const potim=direct?numeric(c.mdSourceDt,'mdSourceDt','POTIM') : undefined;
    // Direct velocities refer to the original basis (possibly left-handed) and
    // the original time step. Neither the cell origin nor the new POTIM applies.
    let converted;
    try{converted=velocityFrame(frame,{potim});}
    catch{fail('mdVelocityUnit','POSCAR','mdVelocity');}
    const basis=coordinateTransform(prepared.cell.map(row=>row.map(x=>Number(x.toFixed(precision)))));
    const projections=axes.map(i=>basis.toFractional(axes.map(j=>Number(i===j))));
    let maxSpeed=0,rounded=false;
    const atoms=prepared.atoms.map((atom,i)=>{
        const velocity=converted.atoms[i].velocity;
        const speed=Math.hypot(...velocity);
        if(!Number.isFinite(speed))fail('mdVelocityUnit',i+1,'mdVelocity');
        maxSpeed=Math.max(maxSpeed,speed);
        // Selective dynamics constrains DIRECT components, even when the
        // velocity block is Cartesian. Reject incompatible data, never clip it.
        if(atom.movable?.includes(false)){
            const fractional=basis.toFractional(velocity);
            for(const j of axes)if(atom.movable[j]===false){
                const residual=Math.abs(fractional[j]);
                const magnitude=axes.reduce((sum,k)=>sum+Math.abs(projections[k][j]*velocity[k]),0);
                if(Number.isFinite(magnitude)&&residual<=magnitude*1e-10)continue;
                if(frame.velocitySource==='vasp'&&unit==='angstrom/fs'&&velocity.every(x=>x===Number(x.toPrecision(8)))){
                    const bound=axes.reduce((sum,k)=>sum+Math.abs(projections[k][j])*halfUnit(velocity[k]),0);
                    if(Number.isFinite(bound)&&residual<=bound+magnitude*Number.EPSILON*16){rounded=true;continue;}
                }
                fail('mdVelocityFixed',(i+1)+' · '+'abc'[j],'mdVelocity');
            }
        }
        return {...atom,velocity};
    });
    return {prepared:{...prepared,atoms,velocityUnit:'angstrom/fs'},rounded,
        source:direct?'Direct/step · POTIM = '+potim+' fs':unit?unit.trim():'LAMMPS '+style,maxSpeed};
}
export function prepareVaspMd(c,frame,prepared,precision){
    if(!['temperature','frame'].includes(c.mdVelocity))fail('invalidOption','POSCAR','mdVelocity');
    if(!['nose','rescale'].includes(c.mdThermal))fail('invalidOption','SMASS','mdThermal');
    if(typeof c.mdStages!=='boolean')fail('boolean','SMASS','mdStages');
    const rescale=c.mdThermal==='rescale';
    if(rescale&&(c.job!=='nvt'||c.npt))fail('mdFixedCell','SMASS = -1',c.npt?'npt':'job');
    if(c.mdStages&&!rescale)fail('mdFixedCell','SMASS = -1','mdThermal');
    if(['nvt','nve'].includes(c.job)&&prepared?.atoms.every(a=>a.movable?.every(x=>x===false)))
        fail('mdFrozen','POSCAR','job');
    if(c.mdVelocity==='frame'){
        if(!frame||!['nve','nvt'].includes(c.job))fail('mdOnly','POSCAR','job');
        return fromFrame(frame,prepared,c,precision);
    }
    return {prepared};
}

// https://vasp.at/wiki/SMASS uses NSTEP=1,1+NBLOCK,... for SMASS=-1.
// This is periodic kinetic-energy rescaling, distinct from a Nosé NVT run.
export function vaspMdPlan(c,start,add){
    const nsw=numeric(c.nsw,'nsw','NSW',{steps:true});
    const dt=+fmt(numeric(c.dt,'dt','POTIM'));
    const begin=+fmt(numeric(c.temperature,'temperature','TEBEG'));
    const rescale=c.mdThermal==='rescale';
    const end=rescale?+fmt(numeric(c.mdEnd,'mdEnd','TEEND')):begin;
    const mode=c.npt?'npt':rescale?'rescale':c.job;
    const md={mode,dt,begin,end,nsw,version:c.version,totalSteps:nsw,velocity:c.mdVelocity,source:start.source,maxSpeed:start.maxSpeed};
    if(start.rounded)md.rounded=true;
    add('NSW',nsw);add('IBRION',0);add('ISIF',c.npt?3:2);add('ISYM',0);
    add('POTIM',dt);add('TEBEG',begin);add('TEEND',end);
    if(!c.npt)add('SMASS',rescale?-1:c.job==='nve'?-3:0);
    if(!rescale)return md;
    const interval=numeric(c.mdInterval,'mdInterval','NBLOCK',{steps:true});
    if(interval>nsw)fail('mdInterval','NBLOCK','mdInterval');
    add('NBLOCK',interval);
    md.sampling=vaspMdSampling(nsw,interval);
    const {steps}=md.sampling;
    const last=1+Math.floor((steps-1)/interval)*interval;
    const target=n=>rescaleTargetK(begin,end,steps,n);
    md.rescale={interval,firstTarget:target(1),last,lastTarget:target(last)};
    if(c.mdStages){
        const equil=numeric(c.mdEquilibrate,'mdEquilibrate','NSW · 02',{steps:true});
        const sample=numeric(c.mdSample,'mdSample','NSW · 03',{steps:true});
        if(!['nve','nvt'].includes(c.mdSampleMode))fail('invalidOption','SMASS · 03','mdSampleMode');
        md.totalSteps+=equil+sample;
        md.stages=[{name:'INCAR',mode,steps:nsw},{name:'INCAR.02-equilibrate',mode:'nvt',steps:equil},
            {name:'INCAR.03-sample',mode:c.mdSampleMode,steps:sample}];
        add('ISTART',0);add('ICHARG',2);
    }
    return md;
}

// Duration is the nominal cost in ionic steps × POTIM, not a timestamp
// inferred from an XDATCAR frame. Every directory starts its own step counter.
function stageTiming(md){
    let steps=0,frames=0;
    const time=n=>+fmt(n*md.dt);
    const stages=(md.stages??[{name:'INCAR',mode:md.mode,steps:md.nsw}]).map((stage,index)=>{
        const grid=index===0?md.sampling:vaspMdSampling(stage.steps);
        const startFs=time(steps);
        steps+=grid.steps;
        frames+=grid.frames;
        return {...grid,name:stage.name,mode:stage.mode,startFs,endFs:time(steps),
            firstFrame:grid.stride,lastFrame:grid.steps};
    });
    return {stages,steps,frames,durationFs:time(steps),nominalFs:time(md.totalSteps)};
}

export function describeVaspMd(md,tags,extras,notes,sources,warnings){
    // Additional tags are resolved only after the main INCAR has been built.
    if(!md.rescale&&!vaspMlSampling(tags)){
        for(const key of ['NBLOCK','KBLOCK']){
            if(tags.has(key)&&!vaspMdSampling(md.nsw,tags.get(key)))fail('integer',key,'extra');
        }
        md.sampling=vaspMdSampling(md.nsw,tags.get('NBLOCK'),tags.get('KBLOCK'));
    }
    const grid=md.sampling;
    if(grid)md.timing=stageTiming(md);
    if(grid&&(grid.tail||grid.reduced||grid.outerReset)){
        for(const tag of ['NSW','NBLOCK','KBLOCK'])sources.add('https://vasp.at/wiki/'+tag);
        const label=md.version==='5.4.4'?'VASP 5.4.4 estimate':'VASP 5.4.4 reference only for target '+md.version;
        notes.push(label+'. Requested NSW = '+md.nsw+'. Complete blocks give '+grid.steps+' steps, NBLOCK = '+
            grid.stride+', KBLOCK = '+grid.cycles+'. Check the effective values in OUTCAR before using this run.');
        warnings.push(grid.tail?'mdIncompleteBlock':'mdResetBlock');
    }
    if(md.begin<.1||md.end<.1)warnings.push('mdLowTemperature');
    if(!md.source&&!md.rescale)return;
    for(const tag of ['POSCAR','TEBEG','SMASS','MDALGO'])sources.add('https://vasp.at/wiki/'+tag);
    if(md.source){
        notes.push('POSCAR includes Cartesian ion velocities in Å/fs, grouped with the coordinates by species. Source: '+md.source+'.',
            'No lattice velocities, thermostat or predictor-corrector state are transferred. Check momentum and kinetic temperature before continuing.');
        if(md.mode==='nve')notes.push('TEBEG is a reference. The supplied velocities set the initial kinetic energy. NVE does not regulate temperature.');
        if(md.rounded){
            warnings.push('mdVelocityRounded');
            notes.push('A fixed-axis velocity residual is within the rounding bound for eight significant digits in VASP output. Original components preserved. Check the fixed directions.');
        }
        if(!md.maxSpeed)warnings.push('mdZeroVelocity');
    }
    if(md.rescale){
        const conflict=Array.from(extras).find(k=>k.startsWith('ML_')||['KBLOCK','ANDERSEN_PROB','LANGEVIN_GAMMA','LANGEVIN_GAMMA_L','PMASS','ICONST'].includes(k));
        if(conflict)fail('workflowConflict',conflict,'extra');
        for(const tag of ['TEEND','NBLOCK'])sources.add('https://vasp.at/wiki/'+tag);
        const {interval,firstTarget,last,lastTarget}=md.rescale;
        notes.push('Fixed cell, SMASS = -1. Periodic velocity rescaling changes the kinetic energy, including for supplied velocities.',
            'Step 1 targets '+firstTarget+' K, then every '+interval+' steps. Last rescaling at step '+last+' targets '+lastTarget+' K. NBLOCK also controls XDATCAR output.');
        if(last!==md.sampling.steps&&md.begin!==md.end)warnings.push('mdMissEnd');
    }
    if(md.stages){
        sources.add('https://vasp.at/wiki/CONTCAR');
        notes.push('First stage only in INCAR. See MD-PLAN.txt for manual handoffs and the two later control files.');
    }
}

export function vaspMdFiles(md,tags,format){
    if(!md?.stages)return [];
    const files=md.stages.slice(1).map(({name,mode,steps})=>{
        const next=new Map(tags);
        next.set('NSW',steps);next.set('TEBEG',md.end);next.set('TEEND',md.end);
        next.set('SMASS',mode==='nve'?-3:0);next.set('NBLOCK',1);
        return {name,text:format(next)};
    });
    const lines=['Fixed-cell MD · 手动分段 / Manual stages','',
        ...md.stages.map(({name,steps,mode},i)=>'0'+(i+1)+'  '+name+'  |  '+
            (mode==='rescale'?'速度缩放 / Rescaling '+md.begin+' → '+md.end+' K':mode==='nve'?'NVE':'Nosé NVT '+md.end+' K')+
            '  |  '+steps+' × '+md.dt+' fs = '+fmt(steps*md.dt)+' fs'),
        '计划总时长 / Nominal duration: '+md.timing.nominalFs+' fs','',
        'VASP 5.4.4 · 完整分块估算 / Complete blocks · '+md.timing.durationFs+' fs',
        ...(md.sampling.tail?[
            '首段 '+md.nsw+' → '+md.sampling.steps+' 步。请从 OUTCAR 核对实际步数和温度。',
            'Estimated stage 1 is '+md.sampling.steps+' of '+md.nsw+' steps. Verify steps and temperature in OUTCAR.']:[]),
        '累计时长 · 帧数 · 各段首末帧步号 / Cumulative duration · frames · first and last local steps',
        ...md.timing.stages.map((s,i)=>'0'+(i+1)+'  '+s.startFs+'–'+s.endFs+' fs  |  XDATCAR × '+s.frames+
            '  |  '+s.firstFrame+' → '+s.lastFrame+'  |  NBLOCK = '+s.stride),'',
        '每段使用独立空目录。第一段使用包内 POSCAR 和 INCAR。后两段分别把对应控制文件改名为 INCAR。',
        '先核对上段是否正常结束、温度和能量是否合理。仅从上段最终 CONTCAR 取晶胞、坐标、约束和离子速度作为下一段 POSCAR，去除预测校正数据。缺速度时停止交接。',
        '各段保持原子顺序、KPOINTS 和自备 POTCAR 一致。电子从头起算，控温器状态重置。平衡充分后再采样。NVE 不控温。',
        '',
        'Use a separate empty directory per stage. Start with the supplied POSCAR and INCAR. Rename the chosen later control file to INCAR.',
        'Verify normal completion, temperature and energy before each handoff. Use only the final cell, positions, constraints and ion velocities from the preceding CONTCAR as POSCAR. Remove predictor-corrector data. Stop if velocities are missing.',
        'Keep site order, KPOINTS and your own POTCAR identical. Electrons start fresh and thermostat state resets. Verify equilibration before sampling. NVE does not regulate temperature.',
        'https://vasp.at/wiki/CONTCAR',''];
    return [...files,{name:'MD-PLAN.txt',text:lines.join('\n')}];
}
