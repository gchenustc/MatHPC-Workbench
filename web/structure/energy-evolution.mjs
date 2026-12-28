import {calculate,calculatorFrame,checkModel,modelOptions,energyXyz,potentials,pressureFactor} from './energy-calculator.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {needVelocities} from './potential-velocity.mjs';

const KB=8.617333262145e-5; // eV/K
const ACCEL=0.009648533212331001; // (Å/fs²)/(eV/Å/amu)
const VELOCITY=Math.sqrt(ACCEL); // Å/fs per sqrt(eV/amu)
const MAX_ATOMS=128,MAX_STEPS=500,MAX_STATE_ATOMS=25000;
const fail=(zh,en,code='invalid')=>{throw Object.assign(Error(zh),{english:en,code});};
const finite=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
export const isDynamics=mode=>['nve','nvt','npt'].includes(mode);
export const isEvolution=mode=>mode==='relax'||isDynamics(mode);
const defaults={mode:'relax',model:'nep89',steps:100,tolerance:.03,maxStep:.05,dt:.5,temperature:300,seed:1};

// Step zero is the initial frame. Each subsequent step uses its own
// targets, including the exact requested endpoints on the final step.
export function targetAt(p,step){
    const mix=(a,b=a)=>step===p.steps?b:a+(b-a)*step/p.steps;
    return {temperature:p.mode==='nve'?p.temperature:mix(p.temperature,p.endTemperature),
        pressureGPa:p.mode==='npt'?mix(p.pressureGPa,p.endPressure):null};
}

export function evolutionSettings(input={}) {
    const s={...defaults};
    for(const name of Object.keys(defaults))if(Object.hasOwn(input,name))s[name]=input[name];
    if(!isEvolution(s.mode))fail('请选择优化或分子动力学。','Choose relaxation or molecular dynamics.','mode');
    if(typeof s.model!=='string'||!Object.hasOwn(potentials,s.model))
        fail('请选择内置模型。','Choose a built-in model.','model');
    if(!Number.isSafeInteger(s.steps)||!finite(s.steps,1,MAX_STEPS))
        fail('步数须为 1 到 500 的整数。','Use an integer step count from 1 to 500.','steps');
    if(!finite(s.tolerance,1e-5,10))fail('最大力容差须为 0.00001 到 10 eV/Å。','Set the maximum-force tolerance from 0.00001 to 10 eV/Å.','tolerance');
    if(!finite(s.maxStep,1e-4,1))fail('每步最大位移须为 0.0001 到 1 Å。','Set the maximum displacement per relaxation step from 0.0001 to 1 Å.','maxStep');
    if(!finite(s.dt,.001,2))fail('时间步长须为 0.001 到 2 fs。','Set the time step from 0.001 to 2 fs.','dt');
    const bath=s.mode==='nvt'||s.mode==='npt';
    if(bath){
        if(!finite(s.temperature,0,5000)||s.temperature===0)
            fail('起始目标温度须大于 0 且不超过 5000 K。','Initial bath target must be above 0 and at most 5000 K.','temperature');
        const {endTemperature=s.temperature}=input;
        if(!finite(endTemperature,0,5000)||endTemperature===0)
            fail('终点目标温度须大于 0 且不超过 5000 K。','Final bath target must be above 0 and at most 5000 K.','endTemperature');
        // Keep the legacy profile and trajectory for a constant bath.
        if(endTemperature!==s.temperature)s.endTemperature=endTemperature;
    }else if(!finite(s.temperature,0,5000))fail('温度须为 0 到 5000 K。','Set the temperature from 0 to 5000 K.','temperature');
    // A bath target and the one-time velocity draw may be different. Old
    // inputs without an explicit draw temperature retain their trajectory.
    if(isDynamics(s.mode)&&input.start!=='velocities'&&input.initialK!==undefined){
        if(!finite(input.initialK,0,5000))fail('初速温度须为 0 到 5000 K。','Use 0 to 5000 K for initial velocities.','initialK');
        s.initialK=input.initialK;
    }
    if(!Number.isSafeInteger(s.seed)||!finite(s.seed,0,0xffffffff))
        fail('随机种子须为 0 到 4294967295 的整数。','Use an integer seed from 0 to 4294967295.','seed');
    Object.assign(s,modelOptions(s.model,input));
    if(bath){
        const {tauFs=100}=input;
        if(!finite(tauFs,s.dt,100000))fail('控温时间须介于一个时间步和 100000 fs 之间。','Set thermostat time between one step and 100000 fs.','tauFs');
        s.tauFs=tauFs;
    }
    if(s.mode==='npt'){
        const {pressureGPa=0,endPressure=pressureGPa,barostatInterval=Math.min(s.steps,5),volumeStep=1}=input;
        if(!finite(pressureGPa,-1000,1000))fail('目标压力须在 −1000 到 1000 GPa 之间。','Set target pressure from −1000 to 1000 GPa.','pressureGPa');
        if(!finite(endPressure,-1000,1000))fail('终点压力须在 −1000 到 1000 GPa 之间。','Set final pressure from −1000 to 1000 GPa.','endPressure');
        if(endPressure!==pressureGPa)s.endPressure=endPressure;
        if(!Number.isSafeInteger(barostatInterval)||!finite(barostatInterval,1,s.steps))
            fail('调压间隔须为正整数且不能大于总步数。','Set pressure interval to a positive integer up to the step count.','barostatInterval');
        if(!finite(volumeStep,.001,5))fail('体积试探幅度须为初始体积的 0.001% 到 5%。','Use a volume proposal from 0.001% to 5% of the initial volume.','volumeStep');
        Object.assign(s,{pressureGPa,barostatInterval,volumeStep});
    }
    return s;
}

export function checkEvolutionFrame(frame,s) {
    if(!Array.isArray(frame?.atoms)||frame.atoms.length<1||frame.atoms.length>MAX_ATOMS)
        fail('此计算器的演化任务支持 1 到 128 个原子。','Evolution in this calculator supports 1 to 128 atoms.','size');
    if(frame.atoms.length*(s.steps+1)>MAX_STATE_ATOMS)
        fail('轨迹过大，请减少步数或原子数。','The trajectory is too large. Reduce the step or atom count.','size');
    if(isDynamics(s.mode)&&s.temperature>0&&frame.atoms.length<2)
        fail('正温度动力学至少需要两个原子。','Positive-temperature dynamics needs at least two atoms.','temperature');
    if(frame.atoms.some(a=>a?.movable?.some(v=>!v)))
        fail('此计算器的演化任务暂不支持固定原子或固定轴约束。','Evolution in this calculator does not support fixed-atom or fixed-axis constraints.','constraints');
}
function report(progress,s,phase,step,energy,maxForce) {
    progress?.({fraction:phase==='complete'?1:step/(s.steps+1),phase,step,steps:s.steps,energy,maxForce});
}
function abort(signal) {
    if(signal?.aborted)fail('演化已取消。','Evolution was cancelled.','aborted');
}
function validResult(r,n,model) {
    if(!Number.isFinite(r?.energy)||!Number.isFinite(r.maxForce)||!Number.isFinite(r.rmsForce)||
       !(r.energies==null&&!potentials[model].siteEnergies||Array.isArray(r.energies)&&r.energies.length===n&&r.energies.every(Number.isFinite))||
       !Array.isArray(r.forces)||r.forces.length!==n||
       r.forces.some(v=>!Array.isArray(v)||v.length!==3||v.some(x=>!Number.isFinite(x))))
        fail('势能模型返回了无效力或能量。','The potential returned invalid forces or energy.','result');
}
async function evaluate(frame,s,{boundary,evaluate,progress,signal,step,phase}) {
    abort(signal);
    const r=await evaluate(frame,{...s,boundary,progress:f=>{
        if(Number.isFinite(f))progress?.({fraction:(step+Math.max(0,Math.min(1,f)))/(s.steps+1),
            phase,step,steps:s.steps});
    }});
    validResult(r,frame.atoms.length,s.model);
    abort(signal);
    return r;
}
function table(series,s,status) {
    const md=isDynamics(s.mode),names=['step','potential_energy_eV','max_force_eV_per_A','rms_force_eV_per_A'];
    if(md)names.push('time_fs','kinetic_energy_eV','total_energy_eV',s.mode==='nve'?'energy_drift_eV':'energy_change_eV','temperature_K');
    const periodic=series[0].instantPressure!=null,npt=s.mode==='npt';
    if(periodic)names.push('volume_A3','instantaneous_pressure_GPa');
    if(npt)names.push('volume_move_0_none_1_accept_-1_reject');
    const ramp=s.endTemperature!==undefined||s.endPressure!==undefined;
    if(ramp)names.push('target_temperature_K',...(npt?['target_pressure_GPa']:[]));
    return ['# MatHPC-Evolution-1','# model '+potentials[s.model].tag,'# mode '+s.mode,'# status '+status,
        '# requested_steps '+s.steps,md?'# dt_fs '+s.dt+(s.start==='velocities'?' initial_velocities imported':' initial_temperature_K '+(s.initialK??s.temperature))+' seed '+s.seed:
        '# tolerance_eV_per_A '+s.tolerance+' maximum_step_A '+s.maxStep,
        '# sha256 '+potentials[s.model].digest,
        ...(s.charge!=null?['# charge '+s.charge+' multiplicity '+s.multiplicity]:[]),
        ...(s.tauFs?['# Langevin_BAOAB target_K '+s.temperature+' tau_fs '+s.tauFs]:[]),
        ...(npt?['# isotropic_MC target_GPa '+s.pressureGPa+' interval '+s.barostatInterval+' initial_volume_step_percent '+s.volumeStep]:[]),
        ...(ramp?['# linear_targets final_K '+(s.endTemperature??s.temperature)+(npt?' final_GPa '+(s.endPressure??s.pressureGPa):'')]:[]),
        '# columns: '+names.join('\t'),...series.map(x=>[x.step,x.potentialEnergy,x.maxForce,x.rmsForce,
            ...(md?[x.timeFs,x.kineticEnergy,x.totalEnergy,x.energyDrift,x.temperature]:[]),
            ...(periodic?[x.volume,x.instantPressure]:[]),...(npt?[x.volumeMove]:[]),
            ...(ramp?[x.targetTemperature,...(npt?[x.targetPressure]:[])]:[])].join('\t')),''].join('\n');
}
function sample(r,step,kineticEnergy,totalInitial) {
    const totalEnergy=r.energy+(kineticEnergy??0),drift=totalEnergy-totalInitial;
    return {step,potentialEnergy:r.energy,maxForce:r.maxForce,rmsForce:r.rmsForce,
        ...(kineticEnergy===undefined?{}:{kineticEnergy,totalEnergy,
            energyDrift:drift})};
}
function normal(seedState) {
    const u=(seedState.next()+1)/4294967297,v=(seedState.next()+1)/4294967297;
    return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);
}
function rng(seed) {
    let x=seed>>>0;return {next(){x=(x+0x6d2b79f5)>>>0;let t=x;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return (t^(t>>>14))>>>0;}};
}
function removeTranslation(v,masses){
    const total=masses.reduce((a,b)=>a+b,0),momentum=[0,0,0];
    v.forEach((q,i)=>q.forEach((x,k)=>momentum[k]+=masses[i]*x));
    v.forEach(q=>q.forEach((_,k)=>q[k]-=momentum[k]/total));
}
// The UI passes a private snapshot to the worker. Compare it with the actual
// starting geometry before associating velocities by index. Only the mode and
// drift decision belong in public settings, never the source file or payload.
export function inputVelocities(frame,input,freeTranslation=true){
    const raw=input.payload?.frame??frame;
    needVelocities(raw);
    if(raw!==frame&&JSON.stringify(calculatorFrame(frame))!==JSON.stringify(calculatorFrame(raw)))
        fail('初速度与本次结构的坐标、编号或晶胞不匹配。','Initial velocities and geometry differ in coordinates, atom IDs or cell.','velocity');
    const masses=raw.atoms.map(a=>atomicWeight.get(a.element));
    const velocities=raw.atoms.map(a=>a.velocity.slice());
    if(masses.some(m=>!Number.isFinite(m)||m<=0)||velocities.some(v=>Math.hypot(...v)>10))
        fail('请检查原子质量和速度单位（Å/fs）。','Check masses and velocity units (Å/fs).','velocity');
    if(freeTranslation||input.removeDrift){
        const total=masses.reduce((a,b)=>a+b,0);
        const drift=[0,1,2].map(j=>velocities.reduce((t,v,i)=>t+v[j]*masses[i],0)/total);
        if(input.removeDrift)removeTranslation(velocities,masses);
        else if(Math.hypot(...drift)>1e-9)
            fail('初态有质心平动，请勾选「移除质心平动」或按温度生成。','Initial velocities have center-of-mass motion. Remove the drift or initialize by temperature.','velocity');
    }
    const kinetic=velocities.reduce((sum,v,i)=>sum+.5*masses[i]*v.reduce((z,x)=>z+x*x,0)/ACCEL,0);
    return {masses,velocities,kinetic};
}
function initialVelocities(frame,s,random) {
    const masses=frame.atoms.map(a=>atomicWeight.get(a.element));
    if(masses.some(x=>!Number.isFinite(x)||x<=0))fail('缺少元素质量，无法初始化速度。','An element mass is unavailable for velocity initialization.','mass');
    const dof=3*masses.length-3;
    const initialK=s.initialK??s.temperature;
    if(initialK===0)return {velocities:masses.map(()=>[0,0,0]),masses,kinetic:0};
    const v=masses.map(m=>Array.from({length:3},()=>normal(random)*VELOCITY*Math.sqrt(KB*initialK/m)));
    removeTranslation(v,masses);
    const kinetic=v.reduce((sum,q,i)=>sum+0.5*masses[i]*q.reduce((z,x)=>z+x*x,0)/ACCEL,0);
    const target=0.5*dof*KB*initialK,scale=kinetic>0?Math.sqrt(target/kinetic):0;
    v.forEach(q=>q.forEach((_,k)=>q[k]*=scale));
    return {velocities:v,masses,kinetic:target};
}
function acceleration(forces,masses) {return forces.map((f,i)=>f.map(x=>x*ACCEL/masses[i]));}
// Langevin BAOAB. The first half drift is done before the OU kick. Project
// the mass-weighted noise onto the zero-total-momentum subspace.
function drift(frame,v,a,masses,s,random){
    const half=s.dt/2;
    const mid=v.map((row,i)=>row.map((x,k)=>x+a[i][k]*half));
    let after=mid;
    if(s.tauFs){
        const c=Math.exp(-s.dt/s.tauFs);
        const variance=-Math.expm1(-2*s.dt/s.tauFs)*KB*s.temperature*ACCEL;
        after=mid.map((row,i)=>row.map(x=>c*x+Math.sqrt(variance/masses[i])*normal(random)));
        removeTranslation(after,masses);
    }
    return {after,next:{...frame,atoms:frame.atoms.map((atom,i)=>({...atom,
        position:atom.position.map((x,k)=>x+half*(mid[i][k]+after[i][k]))}))}};
}

// Atom-based isotropic Monte Carlo barostat. Sampling uniformly in V with
// a *constant* width makes the proposal symmetric. The Jacobian counts
// every scaled atomic position (no rigid groups). Velocities are unchanged.
// https://docs.openmm.org/latest/userguide/theory/02_standard_forces.html#montecarlobarostat
async function volumeTrial(r,initialVolume,s,random,predict,step){
    const dv=(2*random.next()/4294967296-1)*initialVolume*s.volumeStep/100;
    const old=r.volume;
    if(!Number.isFinite(old)||old<=0)fail('恒压采样需要有效体积。','NPT requires a valid volume.','volume');
    if(old+dv<=0)return null;
    const scale=Math.cbrt(1+dv/old),f=r.frame;
    const trial=await predict({...f,cell:f.cell.map(row=>row.map(v=>v*scale)),
        atoms:f.atoms.map(atom=>({...atom,position:atom.position.map((x,k)=>f.origin[k]+(x-f.origin[k])*scale)}))},step,'barostat');
    const logA=f.atoms.length*Math.log1p(dv/old)-(trial.energy-r.energy+s.pressureGPa*dv/pressureFactor)/(KB*s.temperature);
    return Math.log((random.next()+1)/4294967297)<logA?trial:null;
}
// Retain accepted steps only. All exports and the force viewer use exactly
// these predictions, including the velocities after the second half-kick.
export async function runEvolution(frame,input,{progress,boundary='frame',evaluate:calc=calculate,signal,schedule}={}) {
    const s=evolutionSettings(input);
    const ramp=!schedule&&(s.endTemperature!==undefined||s.endPressure!==undefined);
    const imported=isDynamics(s.mode)&&input.start==='velocities'?inputVelocities(frame,input):null;
    if(imported)Object.assign(s,{start:'velocities',removeDrift:input.removeDrift===true});
    if(schedule)s.steps=schedule.length-1;
    checkEvolutionFrame(frame,s);abort(signal);
    const base=calculatorFrame(frame,boundary),series=[],predictions=[];
    checkModel(base,s.model,s);
    const predict=(f,step,phase)=>evaluate(f,s,{boundary:'frame',evaluate:calc,progress,signal,step,phase});
    report(progress,s,'initial',0);
    let current=await predict(base,0,'initial');
    const record=(step,velocities,kinetic,initialTotal,volumeMove=0,controls=schedule?.[step]??s)=>{
        const metric=sample(current,step,kinetic,initialTotal);
        if(velocities){
            metric.timeFs=step*s.dt;
            const dof=3*(velocities.length-1);
            metric.temperature=dof?2*kinetic/(KB*dof):0;
            if(current.volume>0&&Number.isFinite(current.pressure)){
                metric.volume=current.volume;
                metric.instantPressure=current.pressure+2*kinetic*pressureFactor/(3*current.volume);
            }
            if(controls.mode==='npt')metric.volumeMove=volumeMove;
            if(schedule)metric.stage=controls.stage;
            if(schedule||ramp){
                metric.targetPressure=controls.mode==='npt'?controls.pressureGPa:null;
                metric.targetTemperature=controls.mode!=='nve'?controls.temperature:null;
            }
            if(!Number.isFinite(metric.totalEnergy)||!Number.isFinite(metric.energyDrift))
                fail('动能超出数值范围，请减小时间步长。','Kinetic energy out of range. Reduce the time step.','result');
        }
        const f=current.frame;
        const atoms=f.atoms.map((atom,i)=>({...atom,force:current.forces[i],...(current.energies?{siteEnergy:current.energies[i]}:{}),
            ...(velocities?{velocity:velocities[i]}:{})}));
        predictions.push({...current,frame:{...f,atoms}});
        series.push(metric);
        report(progress,s,controls.mode,step,current.energy,current.maxForce);
    };
    let status='completed';
    if(s.mode==='relax'){
        record(0);
        status=current.maxForce<=s.tolerance?'converged':'step-limit';
        for(let step=1;step<=s.steps&&current.maxForce>s.tolerance;step++){
            const scale=s.maxStep/current.maxForce;
            let accepted=null;
            for(let backtrack=0;backtrack<14;backtrack++){
                const factor=scale/(2**backtrack);
                const candidate={...current.frame,atoms:current.frame.atoms.map((a,i)=>({...a,
                    position:a.position.map((x,k)=>x+current.forces[i][k]*factor)}))};
                const trial=await predict(candidate,step,'relax');
                if(trial.energy<current.energy-1e-14){accepted=trial;break;}
            }
            if(!accepted){status='stalled';break;}
            current=accepted;
            record(step);
            status=current.maxForce<=s.tolerance?'converged':'step-limit';
        }
    }else{
        const random=rng(s.seed),init=imported??initialVelocities(current.frame,s,random),masses=init.masses;
        const initialVolume=current.volume;
        let velocities=init.velocities,a=acceleration(current.forces,masses);
        const initialTotal=current.energy+init.kinetic;
        record(0,velocities,init.kinetic,initialTotal);
        for(let step=1;step<=s.steps;step++){
            const controls=schedule?.[step]??(ramp?{...s,...targetAt(s,step)}:s);
            const {next,after}=drift(current.frame,velocities,a,masses,controls,random);
            current=await predict(next,step,controls.mode);
            a=acceleration(current.forces,masses);
            velocities=after.map((v,i)=>v.map((x,k)=>x+0.5*a[i][k]*s.dt));
            let move=0;
            if(controls.mode==='npt'&&(controls.localStep??step)%controls.barostatInterval===0){
                const trial=await volumeTrial(current,initialVolume,controls,random,predict,step);
                move=trial?1:-1;
                if(trial){current=trial;a=acceleration(current.forces,masses);}
            }
            const kinetic=velocities.reduce((sum,v,i)=>sum+0.5*masses[i]*v.reduce((z,x)=>z+x*x,0)/ACCEL,0);
            record(step,velocities,kinetic,initialTotal,move,controls);
        }
    }
    const stepsCompleted=series.length-1;
    abort(signal);
    const extxyz=predictions.map((r,i)=>energyXyz(r,series[i])).join('');
    report(progress,s,'complete',stepsCompleted,current.energy,current.maxForce);
    return {settings:s,status,stepsCompleted,trajectory:predictions.map(r=>r.frame),predictions,series,
        final:predictions[stepsCompleted],extxyz,dat:table(series,s,status)};
}
