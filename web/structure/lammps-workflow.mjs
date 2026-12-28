// A recipe describes stages only. No executable text, file names, coordinates,
// atom IDs, thermostats from other stages, or machine-specific paths are imported.
import {sampledSteps} from './lammps-sampling.mjs';
import {count,number,positive,seed,intMax,option} from './lammps-values.mjs';
import {drawDefaults,drawOptions,drawWarnings,sparseLoopIssue} from './lammps-velocity.mjs';
import {coordinateTransform} from './geometry-edit.mjs';

export const stageLimit=12;
export const kinds=Object.freeze({
    run0:['单点检查','Single point'],
    minimize:['能量最小化','Minimize'],
    limit:['限位移预处理','Displacement limit'],
    nve:['自由演化 · NVE','Microcanonical · NVE'],
    nvt:['控温 · NVT','Thermostat · NVT'],
    npt:['控温控压 · NPT','Barostat · NPT'],
    nph:['等焓控压 · NPH','Enthalpy · NPH'],
    langevin:['随机热浴','Langevin bath'],
    deform:['单轴加载','Uniaxial load'],
    cycle:['循环加载','Cyclic loading'],
    shear:['仿射剪切','Affine shear'],
    flow:['流体剪切 · SLLOD','Flow · SLLOD'],
    gradient:['冷热源','Thermal gradient'],
    thermal:['反向热输运','Reverse heat transport'],
    viscosity:['反向动量输运','Reverse momentum transport']
});
export const presets=Object.freeze({
    relax:['弛豫与平衡','Relax & equilibrate'],
    anneal:['升温、保温与退火','Heat, hold & anneal'],
    diffusion:['扩散与速度相关','Diffusion & VACF'],
    tension:['拉伸与卸载','Load & unload'],
    compression:['压缩与卸压','Compress & release'],
    cyclic:['周期应变与滞回','Cyclic strain & hysteresis'],
    shear:['剪切与回程','Shear & reverse'],
    flow:['流体剪切与速度剖面','SLLOD & velocity profile'],
    gradient:['分层热输运','Thermal transport'],
    thermal:['反向非平衡 · 热导率','Reverse NEMD · heat'],
    viscosity:['反向非平衡 · 黏度','Reverse NEMD · viscosity'],
    heat:['平衡与热流自相关','Equilibrium heat flux'],
    gk:['平衡黏度 · 压力自相关','Green–Kubo · pressure ACF'],
    soft:['缓启动与热浴','Soft start & bath'],
    check:['能量与受力检查','Energy & force check']
});
export const exchanges=k=>k==='viscosity'||k==='thermal';
const terminal=s=>exchanges(s.kind)||s.kind==='flow';
export const isDynamics=k=>!['minimize','run0'].includes(k);
export const usesBath=k=>['nvt','npt','langevin','deform','cycle','shear','flow'].includes(k);
export const usesPressure=k=>['npt','nph'].includes(k);
export const changesCell=k=>usesPressure(k)||['deform','cycle','shear','flow'].includes(k);
const flags=['checkpoint','structure','dumpLast','dumpVelocity','dumpForce','dumpEnergy','dumpStress','dumpCentro','dumpCoord',
    'rdf','msd','vacf','profile','averages','heat','stressAcf','shake','momentum','wall','field','pull','restrain','indent','swap'];
export const extras=['dumpVelocity','dumpForce','dumpEnergy','dumpStress','dumpCentro','dumpCoord'];
const axes=['x','y','z'];
const timeStep=units=>({metal:.001,lj:.005,real:1})[units];
const baseTemperature=units=>units==='lj'?1:300;
// fix_nh.cpp checks the instantaneous temperature when NPH has no ptemp.
// Leave a narrow round-off interval for LAMMPS to decide after initialization.
export const nphColdLimit=1e-6*(1-1e-12);
export const nphReferenceRelease=20201029; // verified stable_29Oct2020 and later

export function makeStage(kind,units='metal'){
    option('units',units,['metal','lj','real']);
    option('kind',kind,Object.keys(kinds));
    const dt=timeStep(units),temp=baseTemperature(units);
    const fixed=!isDynamics(kind);
    return {kind,steps:kind==='limit'?100:1000,dt,thermo:100,
        minStyle:'cg',etol:1e-6,ftol:1e-8,maxiter:1000,maxeval:10000,limit:.05,
        t0:temp,t1:temp,tdamp:dt*100,p0:0,p1:0,pdamp:dt*1000,pressureMode:'iso',usePtemp:false,ptemp:temp,
        axis:'x',strain:5,cycles:2,plane:'xy',lateral:false,snapshot:fixed,hot:temp*1.2,cold:temp*.8,slab:.15,
        indent:false,tipAxis:'z',tipRadius:units==='lj'?1.5:5,tipDepth:units==='lj'?1:2,tipK:10,retract:true,
        swap:false,swapEvery:10,swapAttempts:2,swapI:1,swapJ:2,exchangeEvery:10,exchangeCount:1,velocityAxis:'x',
        pull:false,pullAxis:'z',force:0,field:false,fieldAxis:'z',electric:0,
        restrain:false,spring:1,momentum:false,momentumEvery:100,wall:false,wallAxis:'z',
        dump:fixed?0:100,dumpLast:false,coords:'wrapped',dumpVelocity:false,dumpForce:false,
        dumpEnergy:false,dumpStress:false,dumpCentro:false,centro:'fcc',dumpCoord:false,coordCut:1.5,
        sample:10,rdf:false,rdfBins:100,msd:false,vacf:false,profile:kind==='gradient'||kind==='flow'||exchanges(kind),profileAxis:kind==='flow'?'y':'z',bins:exchanges(kind)?8:16,
        boxRelax:false,boxMode:'iso',boxTarget:0,boxTargetY:0,boxTargetZ:0,boxVmax:.0001,
        shake:false,shakeTolerance:1e-4,shakeIterations:20,shakeStats:0,
        rdfPartial:false,rdfTypeI:1,rdfTypeJ:1,msdCom:false,
        averages:false,block:10,heat:false,heatEvery:5,heatLagCount:20,heatFrequency:100,
        stressAcf:false,stressEvery:5,stressLagCount:20,stressFrequency:100,
        checkpoint:false,structure:false};
}
export function newWorkflow(units='metal',preset='relax'){
    option('preset',preset,Object.keys(presets));
    const temp=baseTemperature(units),high=temp*2;
    const step=(k,extra={})=>({...makeStage(k,units),...extra});
    const min=step('minimize'),hold=step('nvt');
    const stages={
        relax:[min,hold,step('npt',{structure:true,checkpoint:true})],
        anneal:[min,step('nvt',{t1:high}),step('nvt',{t0:high,t1:high}),step('nvt',{t0:high,steps:2000}),step('nvt',{rdf:true,structure:true})],
        diffusion:[min,hold,step('nve',{steps:5000,dumpVelocity:true,coords:'unwrapped',msd:true,vacf:true,rdf:true,checkpoint:true})],
        tension:[min,hold,step('deform',{dumpStress:true}),step('deform',{strain:-100*5/105,dumpStress:true,structure:true})],
        compression:[min,step('npt',{p1:units==='lj'?2:1000}),step('nph',{p0:units==='lj'?2:1000,structure:true})],
        cyclic:[min,hold,step('cycle',{cycles:4,steps:4000,strain:2,dumpStress:true,structure:true})],
        shear:[min,hold,step('shear',{dumpStress:true}),step('shear',{strain:-5,dumpStress:true,structure:true})],
        flow:[hold,step('flow',{profile:true,profileAxis:'y',dumpVelocity:true,strain:10,steps:2000})],
        gradient:[hold,step('gradient',{axis:'z',profileAxis:'z',dumpVelocity:true,steps:5000})],
        heat:[min,hold,step('nve',{steps:5000,heat:true,averages:true})],
        gk:[hold,step('nve',{steps:5000,stressAcf:true,averages:true})],
        soft:[step('limit'),step('langevin'),step('nve',{dumpEnergy:true})],
        thermal:[hold,step('thermal',{steps:5000,dumpVelocity:true})],
        viscosity:[hold,step('viscosity',{steps:5000,dumpVelocity:true})],
        check:[step('run0',{structure:true}),step('minimize',{structure:true}),step('run0')]
    }[preset];
    return {velocity:'auto',initialTemp:temp,seed:4928459,...drawDefaults,
        target:'all',types:'1',layerAxis:'z',lower:0,upper:.2,freeze:false,
        loadTarget:'same',loadTypes:'1',loadAxis:'z',loadLower:.8,loadUpper:1,stages};
}

function badShape(zh,en){
    throw Object.assign(new Error(en),{code:'workflowShape',field:'workflow',zh,en});
}
// No free text in the recipe, even when an option is inactive. Revalidate
// references to selections and types against the receiving frame on each use.
const options={
    ...drawOptions,
    velocity:['auto','create','keep','convert'],target:['all','types','layer','selection'],layerAxis:axes,
    loadTarget:['same','types','layer','selection'],loadAxis:axes,
    minStyle:['cg','sd','fire','quickmin'],axis:axes,plane:['xy','xz','yz'],boxMode:['iso','axes'],
    tipAxis:axes,pullAxis:axes,fieldAxis:axes,wallAxis:axes,profileAxis:axes,velocityAxis:axes,coords:['wrapped','unwrapped','scaled'],
    centro:['fcc','bcc']
};
function checkedCopy(value,defaults){
    if(!value||typeof value!=='object'||Array.isArray(value))
        badShape('需要一组模块设置。','Expected a set of module options.');
    const out={...defaults};
    for(const [key,v] of Object.entries(value)){
        if(!Object.hasOwn(defaults,key))
            badShape('含未知模块或参数，请检查配方版本。','Unrecognized setting. Check the recipe version.');
        const type=typeof defaults[key];
        if(type==='boolean'?typeof v!=='boolean':type==='number'?
            !(typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.length<=64&&/^[\d.eE+\-]*$/.test(v)):
            !(typeof v==='string'&&(['types','loadTypes'].includes(key)?v.length<=4096&&/^[0-9,\t ]*$/.test(v):v.length<=32&&/^[\w/-]*$/.test(v))))
            badShape('模块参数格式错误。仅允许表单中的选项和数字。','Malformed module value. Use only editor options and numbers.');
        if(options[key]&&!options[key].includes(v)||key==='pressureMode'&&!Object.hasOwn(modeAxes,v))
            badShape('含未识别的选项 '+key+'。','Unknown option for '+key+'.');
        out[key]=v;
    }
    return out;
}
export function normalizeWorkflow(raw,units){
    const {stages,...defaults}=newWorkflow(units);
    if(!raw||!Array.isArray(raw.stages)||!raw.stages.length||raw.stages.length>stageLimit)
        badShape('请设置 1 至 '+stageLimit+' 个阶段。','Use 1 to '+stageLimit+' stages.');
    const {stages:list,...global}=raw;
    const result=checkedCopy(global,defaults);
    result.stages=Array.from(list,s=>{
        if(!s||typeof s.kind!=='string'||!Object.hasOwn(kinds,s.kind))badShape('存在未识别的模拟阶段。','Unknown simulation stage.');
        return checkedCopy(s,makeStage(s.kind,units));
    });
    return result;
}

export function encodeWorkflow(raw,units){
    const recipe={schema:'mathpc-lammps-1',units,workflow:normalizeWorkflow(raw,units)};
    // Keep existing recipes byte-identical unless a new option was used.
    for(const [key,value] of Object.entries(drawDefaults))if(recipe.workflow[key]===value)delete recipe.workflow[key];
    for(const s of recipe.workflow.stages){
        if(!s.dumpLast)delete s.dumpLast;
        if(!s.usePtemp)delete s.usePtemp;
        if(s.ptemp===baseTemperature(units))delete s.ptemp;
    }
    const pretty=JSON.stringify(recipe,null,2)+'\n';
    if(pretty.length<=65536)return pretty;
    // Recipes with long type selections and numeric strings can exceed
    // the editor limit. Standard defaults are restored by normalizeWorkflow.
    recipe.workflow.stages=recipe.workflow.stages.map(s=>{
        const defaults=makeStage(s.kind,units);
        return Object.fromEntries(Object.entries(s).filter(([key,value])=>key==='kind'||defaults[key]!==value));
    });
    const compact=JSON.stringify(recipe)+'\n';
    if(compact.length>65536)badShape('配方超过 64 KiB，请缩短类型列表或减少阶段。','Recipe exceeds 64 KiB. Shorten type lists or use fewer stages.');
    return compact;
}
export function decodeWorkflow(text,units){
    let o;
    try{if(typeof text==='string'&&text.length<=65536)o=JSON.parse(text);}catch{}
    if(!o||o.schema!=='mathpc-lammps-1'||Object.keys(o).length!==3)
        badShape('需要有效的 workflow.json，限 64 KiB 文本。','Expected valid workflow.json text up to 64 KiB.');
    if(o.units!==units)badShape('配方单位不一致。请先核对并切换单位制。','Unit mismatch. Check the model and switch unit systems first.');
    return normalizeWorkflow(o.workflow,units);
}

// A repair is a declarative patch for the current, trusted diagnostic. The
// editor applies it only on request and preserves the previous draft for undo.
function repair(zh,en,values){return {zh,en,values};}
export function repairedWorkflow(current,issue){
    const {stage,repair:fix}=issue;
    if(!fix)return current;
    const result={...current,stages:current.stages.slice()};
    if(fix.keepTerminal!=null){
        const keep=current.stages[fix.keepTerminal];
        if(!keep||!terminal(keep))return current;
        result.stages=current.stages.filter(s=>!terminal(s)).concat(keep);
    }else if(fix.insert){
        result.stages[stage]={...result.stages[stage],...fix.clear};
        result.stages.splice(fix.index,0,{...fix.insert});
    }else if(fix.last)result.stages.push(...result.stages.splice(stage,1));
    else if(fix.first)result.stages.unshift(...result.stages.splice(stage,1));
    else if(stage==null||fix.global)Object.assign(result,fix.values);
    else result.stages[stage]={...result.stages[stage],...fix.values};
    return result;
}

// Plan against an unmodified draft. A stage move changes subsequent addresses,
// so only offer it individually. Leave competing atomic fixes for manual review.
export function planWorkflowRepairs(current,issues){
    const proposals=[],writes=new Map(),conflicts=new Set();
    for(const issue of issues){
        const fix=issue.repair;
        if(!fix?.values||fix.first||fix.last)continue;
        const index=fix.global?null:issue.stage;
        const source=index==null?current:current.stages[index];
        if(!source)continue;
        const fields=[];
        for(const [key,after] of Object.entries(fix.values)){
            const address=(index??'all')+'.'+key;
            if(writes.has(address)&&!Object.is(writes.get(address),after))conflicts.add(address);
            writes.set(address,after);
            fields.push({key,address,before:source[key],after});
        }
        proposals.push({issue,fields});
    }
    const changes=[],seen=new Set();
    let value=current;
    for(const {issue,fields} of proposals){
        if(fields.some(f=>conflicts.has(f.address)))continue;
        const diff=fields.filter(f=>!Object.is(f.before,f.after));
        if(!diff.some(f=>!seen.has(f.address)))continue;
        for(const f of diff)seen.add(f.address);
        changes.push({issue,fields:diff});
        value=repairedWorkflow(value,issue);
    }
    return {value,changes};
}

function initialFraction({frame,bounds,lengthScale,boundary},axis){
    const face=bounds?.[axis],periodic=boundary[axis]==='p';
    if(!face){
        const transform=coordinateTransform(frame.cell,frame.origin??[0,0,0]);
        return atom=>{
            const x=transform.toFractional(atom.position)[axis];
            return periodic?x-Math.floor(x):x;
        };
    }
    const {lo,hi}=face,length=hi-lo;
    return atom=>{
        const x=atom.position[axis]/lengthScale;
        // Compare first: even x just inside hi can give x-lo === length.
        // Nonperiodic coordinates were checked against these same bounds.
        let delta=x-lo;
        if(periodic&&x>=hi)delta=(x-hi)%length;
        else if(periodic&&x<lo)delta%=length;
        if(delta<0)delta+=length;
        return Math.min(delta/length,1-Number.EPSILON/2);
    };
}

function resolveTarget(context,issue){
    const {workflow:w,frame,plan,selectedIndices}=context;
    const n=frame.atoms.length;
    if(w.target==='all'){
        if(w.freeze)issue('freezeAll','target','固定所有原子后没有可积分的原子。请选择子集或取消固定。',
            'Freezing every atom leaves no mobile atoms. Choose a subset or release it.',repair('取消固定','Release atoms',{freeze:false}));
        return {size:n,mobile:n,ids:[]};
    }
    let indices=[];
    if(w.target==='selection'){
        indices=Array.from(new Set(selectedIndices||[]));
        if(!indices.length||indices.some(i=>!Number.isInteger(i)||i<0||i>=n)){
            issue('selection','target','当前帧没有可用选区。请先在工作台勾选原子，或按类型、分层选取。',
                'No valid selection. Select atoms in the workbench or choose types or a layer.');return;
        }
    }else if(w.target==='types'){
        const ids=w.types.split(/[,\s]+/).filter(Boolean).map(Number),types=new Set(ids);
        if(!ids.length||types.size!==ids.length||ids.some(i=>!Number.isInteger(i)||i<1||i>plan.groups.length)){
            issue('targetType','types','请输入存在的类型编号，用空格分隔且不重复。','Enter distinct, existing type IDs separated by spaces.');return;
        }
        for(let i=0;i<n;i++)if(types.has(plan.rows[i].id))indices.push(i);
    }else if(w.target==='layer'){
        const a=axes.indexOf(w.layerAxis),lo=Number(w.lower),hi=Number(w.upper);
        if(a<0||!String(w.lower)||!(lo>=0&&lo<hi&&hi<=1)){
            issue('layer','lower','分数层应满足 0 ≤ 下界 < 上界 ≤ 1。','Use 0 ≤ lower < upper ≤ 1 for a fractional layer.');return;
        }
        const fraction=initialFraction(context,a);
        for(let i=0;i<n;i++){
            const x=fraction(frame.atoms[i]);
            if(lo<=x&&x<hi)indices.push(i);
        }
    }else {issue('target','target','未知的原子组选取方式。','Unknown atom group selector.');return;}
    if(!indices.length){issue('emptyGroup','target','原子组为空，请检查当前帧的选取范围。','The atom group is empty. Check the selector on this frame.');return;}
    if(w.freeze&&indices.length>=n-1)issue('freezeCount','freeze','固定后须至少留两个可动原子。','Keep at least two mobile atoms.',repair('取消固定','Release atoms',{freeze:false}));
    return {size:indices.length,mobile:w.freeze?n-indices.length:n,
        ids:indices.map(i=>plan.idsOk?Number(frame.atoms[i].id):i+1).sort((a,b)=>a-b)};
}

const directSamples=s=>exchanges(s.kind)||s.swap||s.indent||s.pull||s.rdf||s.msd||s.vacf||s.profile||['gradient','deform','cycle','shear','flow'].includes(s.kind);
export const sampling=s=>s.averages||directSamples(s);
const modeAxes={iso:[0,1,2],aniso:[0,1,2],x:[0],y:[1],z:[2],xy:[0,1],xz:[0,2],yz:[1,2]};
export const pressureAxes=mode=>modeAxes[mode].map(i=>axes[i]);
export const gradientCenters=[.25,.75];

export function controlledAxes(s){
    if(usesPressure(s.kind)&&Object.hasOwn(modeAxes,s.pressureMode))return pressureAxes(s.pressureMode);
    if(s.kind==='deform'&&s.lateral&&axes.includes(s.axis))return axes.filter(a=>a!==s.axis);
    return [];
}

// run 0 observes the same state. Any other intervening stage, even a short
// NVE run, breaks the link to the preceding thermostat and barostat targets.
export function stageBoundary(stages,index,next=stages[index]){
    let from=index-1;
    while(from>=0&&stages[from].kind==='run0')from--;
    const prev=stages[from],controlled=controlledAxes(next);
    const shared=prev?controlledAxes(prev).filter(axis=>controlled.includes(axis)):[];
    const match={from,controlled,shared};
    if(!prev)return match;
    // The editor can ask for defaults while earlier inputs are still invalid.
    // Keep those diagnostics on their own fields and never propagate a blank as 0.
    function target(key,parse){
        try{return parse(key,prev[key]);}
        catch(e){if(e.code!=='number')throw e;}
    }
    if(usesBath(prev.kind)&&usesBath(next.kind))match.temperature=target('t1',positive);
    if(shared.length)match.pressure=target('p1',(key,v)=>number(key,v,{min:-Infinity}));
    return match;
}

// Default only new stages. A shared pressure parameter covers every selected
// axis, so do not silently extend an old uniaxial load to new directions.
export function nextStage(stages,index,kind,units){
    const next=makeStage(kind,units);
    const {temperature,pressure,controlled,shared}=stageBoundary(stages,index,next);
    if(temperature!=null)next.t0=next.t1=temperature;
    if(pressure!=null&&shared.length===controlled.length)next.p0=next.p1=pressure;
    return next;
}

function validateStage(context,raw,stage,start,report){
    const {workflow:w,boundary,plan,frame,c}=context;
    const s={...raw},k=s.kind,md=isDynamics(k),baro=usesPressure(k),fixed=!changesCell(k);
    const issue=(...args)=>report(stage,...args);
    const note=(code,key,zh,en,fix=null)=>report(stage,code,key,zh,en,fix,true);
    const off=(key,zh,en)=>repair('关闭'+zh,'Disable '+en,{[key]:false});
    const pick=(key,options)=>option(key,s[key],options);
    const num=(key,read=positive)=>s[key]=read(key,s[key]);
    const damping=(key,n)=>s.dt*n<=1e30?repair('试用 '+n+' Δt','Try '+n+' Δt',{[key]:+(s.dt*n).toPrecision(10)}):null;
    const signed=(field,v)=>number(field,v,{min:-Infinity});
    const cartesian=()=>frame.cell.every((row,i)=>row.every((v,j)=>i===j?v>0:v===0));
    const stationary=()=>boundary.every(b=>b==='p'||b==='f');
    const periodic=axis=>boundary[axes.indexOf(axis)]==='p';
    const prev=w.stages.slice(0,stage);
    const checkModule=(name,key,zh,en)=>{
        try{
            return context.modules[name](s,(code,_,message,english)=>note(code,key,message,english));
        }catch(error){
            if(!error.code||!error.field)throw error;
            // Do not point to controls in the single-job panel or change
            // global boundary conditions as a side effect of fixing one stage.
            const where=Object.hasOwn(s,error.field)?error.field:key;
            issue(error.code,where,error.zh,error.en,off(key,zh,en));
        }
    };
    num('thermo',count);
    if(s.usePtemp){
        if(k!=='nph')issue('nphOnly','kind','压浴参考温度只适用于 NPH。','The barostat reference temperature is only available in NPH.',off('usePtemp','压浴参考温度','barostat reference'));
        else{
            num('ptemp');
            if(context.release&&context.release<=20200303)
                issue('ptempVersion','usePtemp','该目标版本不支持 NPH 的 ptemp。请核对目标版本，或关闭手动参考温度。','This target predates NPH ptemp. Check the release or disable the manual reference.',off('usePtemp','手动参考温度','manual reference'));
            else if(!context.release||context.release<nphReferenceRelease)
                note('ptempUnverified','usePtemp','请确认目标版本支持 NPH 的 ptemp，已核对 29Oct2020 版。','Verify that your build supports NPH ptemp. Checked in 29Oct2020.');
        }
    }
    if(s.lateral&&k!=='deform')issue('lateralStage','kind','横向控压仅用于单轴加载。','Lateral pressure control requires a uniaxial stage.',off('lateral','横向控压','lateral pressure control'));
    if(s.snapshot&&md)issue('snapshotStage','kind','静态受力快照仅用于单点或最小化。动力学段可在轨迹中写出力。',
        'Use force snapshots for static stages. MD can include forces in the trajectory.',off('snapshot','静态快照','static snapshot'));
    if(s.boxRelax){
        if(w.freeze)issue('boxFreeze','boxRelax','固定原子与晶胞松弛冲突。请选择定胞最小化。','Frozen atoms conflict with cell relaxation. Use fixed-cell minimization.',off('boxRelax','晶胞松弛','cell relaxation'));
        else s.box=checkModule('box','boxRelax','晶胞松弛','cell relaxation');
    }
    if(k==='minimize'){
        if(prev.some(p=>p.kind==='minimize'))issue('twice','kind','流程只允许一个初始最小化阶段。请移除或更换重复阶段。','Keep one initial minimization. Remove or replace the duplicate.');
        else if(prev.some(p=>isDynamics(p.kind)))issue('minOrder','kind','最小化会更改步号和速度。请放在所有动力学段之前。','Minimization affects steps and velocities. Put it before dynamics.',
            {first:true,zh:'移到首段',en:'Move to start'});
        pick('minStyle',['cg','sd','fire','quickmin']);
        num('etol',number);num('ftol',number);num('maxiter',count);num('maxeval',count);
        if(!s.etol&&!s.ftol)issue('minTolerance','ftol','能量和力阈值至少一个大于零。','Use a positive tolerance on energy or force.');
        if(['fire','quickmin'].includes(s.minStyle)){
            num('dt');
            if(w.velocity!=='create'&&frame.atoms.some(a=>a.velocity!=null)&&w.stages.some(p=>isDynamics(p.kind)))
                issue('minVelocity','minStyle','FIRE/QuickMin 会改变速度。保留源速度请改用 CG，或在动力学开始时重新赋速。',
                    'FIRE and QuickMin modify velocities. Use CG to keep source velocities, or reinitialize before dynamics.',
                    repair('改用 CG','Use CG',{minStyle:'cg'}));
        }
    }
    if(!md){
        if(Number(s.dump)!==0||flags.some(key=>key!=='structure'&&s[key]))
            issue('onlyDynamics','kind','此段不积分。请移除动力学模块，或改用动力学阶段。','This stage has no time integration. Remove dynamics modules or choose a dynamics stage.',
                repair('仅保留静态设置','Keep static settings',{dump:0,...Object.fromEntries(flags.filter(f=>f!=='structure').map(f=>[f,false]))}));
        return s;
    }
    num('steps',count);num('dt');
    // Regular outputs use absolute step numbers. A sample at the start
    // alone does not show any evolution in this stage.
    const hitsRun=interval=>!!sampledSteps(start+1,start+s.steps,interval);
    if(start+s.steps>intMax)issue('stepLimit','steps','动力学总步数超出 32 位计划范围。','Total MD steps exceed the 32-bit planning limit.');
    if(s.thermo>s.steps)note('thermoShort','thermo','日志间隔长于本段，可能仅记录首末步。','Thermo interval exceeds the stage length. Only endpoints may appear.',
        repair('记录每段首末步','Use stage length',{thermo:s.steps}));
    if(exchanges(k)){
        num('exchangeEvery',count);num('exchangeCount',count);
        pick('profileAxis',axes);
        if(plan.style!=='atomic'||!cartesian()||!axes.every(periodic)||prev.some(p=>['shear','flow'].includes(p.kind)))
            issue('exchangeCell','kind','反向输运模板需要 atomic、三向周期正交盒。请从未剪切的平衡态开始。',
                'This reverse transport template needs atomic sites and an unsheared, fully periodic orthogonal box.');
        if(stage!==w.stages.length-1)
            issue('exchangeLast','kind','反向输运会留下非平衡梯度，请移至末段。','End with reverse transport to isolate the induced gradient.',
                w.stages.filter(terminal).length===1&&!w.stages.some(x=>x.kind==='shear')?{last:true,zh:'移到末段',en:'Move to end'}:null);
        if(w.freeze)issue('exchangeClamp','kind','动量或能量交换需要全体原子可动。','Allow every atom to participate in exchanges.',
            {...repair('全程取消固定','Release clamp throughout',{freeze:false}),global:true});
        if(s.pull||s.restrain||s.wall||s.indent||s.field||s.momentum||s.msd||s.vacf)
            issue('exchangeBias','kind','交换驱动不能与外场、动量清除或平衡扩散统计混用。','Separate exchanges from drives, constraints, momentum removal and equilibrium diffusion.',
                repair('保留交换，移除冲突项','Keep exchanges and remove conflicts',{pull:false,restrain:false,wall:false,indent:false,field:false,momentum:false,msd:false,vacf:false}));
        if(k==='viscosity'){
            pick('velocityAxis',axes);
            if(s.velocityAxis===s.profileAxis){
                const axis=axes.find(a=>a!==s.profileAxis);
                issue('exchangeAxes','velocityAxis','交换的速度分量必须垂直于剖面方向。','The velocity component must be perpendicular to the binning axis.',
                    repair('交换 '+axis+' 方向速度','Exchange '+axis+' velocity',{velocityAxis:axis}));
            }
        }
        if(!s.profile)issue('exchangeProfile','profile','需要匹配的剖面来检验梯度。','Enable the matching profile to inspect the gradient.',
            repair('写出剖面','Write profile',{profile:true}));
        if(s.exchangeCount*2>frame.atoms.length)
            issue('exchangeCount','exchangeCount','每对交换需要两个不同原子。','Each swap requires two different atoms.',
                repair('每次一对','Exchange one pair',{exchangeCount:1}));
        if(!hitsRun(s.exchangeEvery))
            issue('exchangeSpan','exchangeEvery','本段内没有达到下一个交换步。','This stage ends before the next exchange step.',
                repair('每段至少交换一次','Exchange at least once',{exchangeEvery:Math.min(s.steps,10)}));
        note('exchangeCheck','exchangeEvery','用累计转移量的稳态斜率和截面积求通量。周期盒有两条路径，需除以 2。分别拟合两侧线性区，避开交换层并检查交换频率的影响。',
            'Use the steady slope of cumulative transfer divided by twice the area for two periodic paths. Fit both linear regions away from swap layers and test weaker forcing.');
    }
    if(k==='limit'){
        num('limit');
        note('limited','limit','限制位移会改写速度，适用于消除过大初始位移。请另用正常积分段统计。','The displacement limit modifies velocities. Collect production statistics in a later stage.');
    }
    if(usesBath(k)||k==='gradient'){
        num('tdamp');
        if(s.tdamp<s.dt*10)note('shortBath','tdamp','控温阻尼小于 10 个时间步，请检查耦合强度。','Temperature damping is shorter than ten time steps. Check coupling strength.',damping('tdamp',100));
        if(k!=='gradient'){num('t0');num('t1');}
    }
    if(!fixed&&w.freeze)issue('moveFrozen','kind','当前固定了部分原子，变胞会重映射它们。请取消固定，或使用定胞系综。',
        'Box changes remap frozen atoms. Release the group or choose a fixed cell.',
        {...repair('全程取消固定','Release clamp throughout',{freeze:false}),global:true});
    if(baro){
        pick('pressureMode',Object.keys(modeAxes));num('p0',signed);num('p1',signed);num('pdamp');
        if(pressureAxes(s.pressureMode).some(a=>!periodic(a))){
            const allowed=axes.filter(periodic).join('');
            issue('pressureBoundary','pressureMode','控压方向必须周期。请改选周期轴、修改边界或换用定胞系综。',
                'Barostatted axes must be periodic. Select periodic axes, review boundaries or use a fixed cell.',
                allowed?repair('仅控压 '+allowed.toUpperCase(),'Barostat only '+allowed.toUpperCase(),{pressureMode:allowed}):null);
        }
        if(s.pdamp<s.dt*100)note('shortPressure','pdamp','控压阻尼小于 100 个时间步，请检查体积振荡。','Pressure damping is below 100 time steps. Check volume oscillations.',damping('pdamp',1000));
    }
    if(['deform','cycle','gradient','shear','flow'].includes(k)){
        pick('axis',axes);
        if(!cartesian()||!stationary())issue('orthogonal','kind','此模块要求沿坐标轴的正交盒，各轴边界为 p 或 f。','This module requires an axis-aligned orthogonal cell and p or f boundaries.');
    }
    if(k==='shear'||k==='flow'){
        pick('plane',['xy','yz','xz']);
        num('strain',signed);
        if(!s.strain||Math.abs(s.strain)>100||!Number.isFinite(s.strain/100/s.dt/s.steps)||!Number(s.strain/100/s.dt/s.steps))
            issue('shearStrain','strain','工程剪应变须非零且在 ±100% 内。请检查步长和剪切速率。','Use nonzero engineering shear within ±100%. Check time step and shear rate.');
        if(!boundary.every(b=>b==='p'))issue('shearBoundary','kind','剪切使用三维全周期边界。','Shear requires a fully periodic cell.');
    }
    if(k==='flow'){
        if(prev.some(x=>x.kind==='shear'||x.kind==='flow'))
            issue('flowHistory','kind','请从平衡态进入 SLLOD，避免叠加已有剪切或流速。','Start SLLOD from equilibrium without preceding shear or flow.');
        if(stage!==w.stages.length-1)
            issue('flowLast','kind','流体剪切会保留流速，请把它放到流程最后。','Streaming velocity remains after SLLOD. Place it last.',
                w.stages.filter(terminal).length===1&&!w.stages.some(x=>x.kind==='shear')?{last:true,zh:'移到末段',en:'Move to end'}:null);
        if(s.msd||s.vacf||s.momentum||s.averages||s.indent||s.pull||s.restrain||s.field)
            issue('flowBias','kind','流速和外场会影响输运、动量与热力学统计。请单独运行 SLLOD，使用去流速温度和剪应力曲线。',
                'Streaming affects transport, momentum and thermo statistics. Run SLLOD without other drives and use its thermal T and shear stress.',
                repair('保留流动和剖面，移除冲突项','Keep flow and profiles, remove conflicts',
                    {msd:false,vacf:false,momentum:false,averages:false,indent:false,pull:false,restrain:false,field:false}));
        if(s.profile&&s.profileAxis!==s.plane[1])note('velocityAxis','profileAxis','建议沿速度梯度方向检查流速剖面。','Inspect streaming velocities along the gradient.',
            repair('沿 '+s.plane[1].toUpperCase()+' 轴分层','Bin along '+s.plane[1].toUpperCase(),{profileAxis:s.plane[1]}));
        note('flowThermo','strain','flowcurve 的温度和压力张量按均匀速度梯度修正。对照速度剖面核查稳态。日志和剖面的常规温度包含流速。',
            'flowcurve assumes uniform streaming for thermal T and pressure. Verify steady flow against the velocity profile. Standard log and bin temperatures include streaming.');
    }
    if(k==='shear'){
        const earlier=prev.find(x=>x.kind==='shear');
        if(earlier&&earlier.plane!==s.plane)issue('shearPlane','plane','同一流程请使用同一个剪切平面。','Use the same shear plane within a workflow.',
            repair('沿用 '+earlier.plane.toUpperCase(),'Use '+earlier.plane.toUpperCase(),{plane:earlier.plane}));
        note('shear','strain','固体仿射剪切。应变由加载速率累计，盒倾斜量可翻转。剪应力取压力分量的负值，不用于流体黏度拟合。',
            'Affine shear of solids. Applied strain integrates the imposed rate. Box tilt can flip. Stress is negative pressure. Do not fit fluid viscosity.');
    }
    const preferred=axes.find(periodic);
    const alignAxis=preferred?repair('改沿 '+preferred.toUpperCase()+' 轴加载','Load along '+preferred.toUpperCase(),{axis:preferred}):null;
    if(k==='cycle'){
        num('cycles',count);num('strain',signed);
        if(!periodic(s.axis))issue('strainBoundary','axis','循环加载轴须为周期方向。','Select a periodic axis for cyclic loading.',alignAxis);
        if(!(s.strain>0&&s.strain<100&&1-s.strain/100<1))
            issue('amplitude','strain','振幅是相对初始盒长的正百分比，须小于 100%。','Use a positive strain amplitude below 100% of the initial length.');
        if(s.steps<8*s.cycles)issue('cycleSteps','cycles','每个周期至少安排 8 步，保证能区分加载和卸载。',
            'Use at least eight steps per period to resolve loading and unloading.',
            s.steps>=8?repair('改为 1 周期','Use one cycle',{cycles:1}):null);
        note('cycle','strain','以本段开始时的盒长为基准，先拉后压。拉应力取压力张量对应分量的负值，包含动能项。',
            'Reference length is measured at stage entry. Tension comes first. Tensile stress is negative pressure including kinetic terms.');
    }
    if(k==='deform'){
        num('strain',signed);
        if(s.lateral){
            num('p0',signed);num('p1',signed);num('pdamp');
            if(!axes.filter(a=>a!==s.axis).every(periodic))issue('lateralBoundary','lateral','横向控压要求两个横向轴均为周期。','Both transverse axes must be periodic for lateral pressure control.',
                off('lateral','横向控压','lateral pressure control'));
            if(s.pdamp<s.dt*100)note('shortPressure','pdamp','控压阻尼小于 100 个时间步，请检查体积振荡。','Pressure damping is below 100 time steps. Check volume oscillations.',damping('pdamp',1000));
        }
        if(!periodic(s.axis))issue('strainBoundary','axis','加载方向须周期。请选择周期轴或更改模拟方式。','Select a periodic load axis or change the simulation.',alignAxis);
        if(!s.strain||s.strain<=-100||s.strain>1000||1+s.strain/100===1)
            issue('strain','strain','相对本段初始盒长的工程应变须大于 −100% 且不为 0，最大 1000%。','Enter a nonzero engineering strain over −100% and at most 1000% relative to this stage.');
        note('load','strain',s.lateral?'横向两轴独立控压。压力张量含动能项，拉应力取反号。':'横向盒长固定。压力张量含动能项，拉应力取反号。',
            s.lateral?'Transverse axes are barostatted independently. Pressure includes kinetic terms. Reverse the sign for tensile stress.':'Transverse lengths stay fixed. Pressure includes kinetic terms. Reverse the sign for tensile stress.');
    }
    const {from,temperature,pressure,shared,controlled}=stageBoundary(w.stages,stage,s);
    if(temperature!=null&&temperature!==s.t0){
        const hold=k==='nvt'&&s.swap;
        note('temperatureJump','t0','目标温度从第 '+(from+1)+' 段末的 '+temperature+' 变为 '+s.t0+'。沿用速度，可保留跳变。',
            'Temperature target changes from '+temperature+' at the end of stage '+(from+1)+' to '+s.t0+'. Velocities carry over. You can keep the jump.',
            hold?repair('衔接恒温与交换温度','Match thermostat and swap temperature',{t0:temperature,t1:temperature}):
                repair('衔接前段温度 '+temperature,'Match previous T '+temperature,{t0:temperature}));
    }
    if(pressure!=null&&pressure!==s.p0){
        const common=shared.join('').toUpperCase(),all=controlled.join('').toUpperCase();
        note('pressureJump','p0',common+' 轴目标压力从第 '+(from+1)+' 段末的 '+pressure+' 变为 '+s.p0+'。可保留跳变。'+
            (common===all?'':'衔接会同时更改 '+all+' 轴的起始目标。'),
            'Pressure target on '+common+' changes from '+pressure+' at the end of stage '+(from+1)+' to '+s.p0+'. You can keep the jump.'+
            (common===all?'':' Matching sets the starting target on '+all+'.'),
            repair('衔接前段压力 '+pressure,'Match previous P '+pressure,{p0:pressure}));
    }
    if(k==='gradient'){
        num('hot');num('cold');num('slab');
        if(prev.some(x=>x.kind==='shear'))issue('shearedBath','kind','剪切后晶胞为三斜盒，请将冷热源放到剪切前或另建流程。','Shear leaves a triclinic box. Run the reservoirs before shear or separately.');
        if(s.hot<=s.cold)issue('bathOrder','hot','热源温度必须高于冷源。','The hot target must exceed the cold target.',
            s.hot<s.cold?repair('交换冷热温度','Swap temperatures',{hot:s.cold,cold:s.hot}):null);
        if(s.slab>=.5)issue('bathOverlap','slab','两个热浴区不能重叠或相接。每个宽度占比须小于 0.5。','Keep the slabs disjoint. Each width fraction must be below 0.5.',
            repair('每区占 15%','Use 15% slabs',{slab:.15}));
        if(w.freeze)issue('bathFreeze','kind','局部热浴需要所有原子可动。请取消固定或改用单热浴。','Local reservoirs require mobile atoms throughout. Release the group or choose one bath.',
            {...repair('全程取消固定','Release clamp throughout',{freeze:false}),global:true});
        if(s.profile&&s.profileAxis!==s.axis)note('profileAxis','profileAxis','剖面方向与热浴轴不同。','Profile and reservoir axes differ.',
            repair('沿热浴轴统计','Profile along reservoir axis',{profileAxis:s.axis}));
        const fraction=initialFraction(context,axes.indexOf(s.axis));
        const occupied=gradientCenters.map(x=>frame.atoms.some(atom=>Math.abs(fraction(atom)-x)<=s.slab/2));
        if(!occupied.every(Boolean))note('bathEmpty','slab','输入帧至少一个热浴区没有原子。请检查区域宽度、真空和运行时占据数。','An initial bath has no atoms. Check slab width, vacuum and occupancy at runtime.');
    }
    if(c.pair==='reaxff'&&!fixed)note('qeqDynamicBox','kind','变胞时持续检查最小周期盒高、非键作用截断和电荷收敛。','During box changes check the smallest cell height, nonbonded cutoff and charge convergence.');
    if(s.swap){
        const disable=off('swap','类型交换','type swaps');
        if(k!=='nvt'||w.freeze||s.pull||s.field||s.wall||s.restrain||s.indent||s.shake||s.momentum)
            issue('swapStage','swap','成分固定的类型交换需独立 NVT 段。请解除固定、约束和驱动。','Use a separate NVT stage for type swaps without clamps, constraints or drives.',disable);
        else if(s.t0!==s.t1)issue('swapRamp','t1','交换温度必须和恒温热浴一致。','Match the swap temperature to a constant thermostat.',
            repair('保持初始目标温度','Hold the starting target',{t1:s.t0}));
        if(plan.style!=='atomic'||!['lj/cut','morse','eam/alloy','eam/fs','meam'].includes(c.pair))
            issue('swapModel','swap','类型交换限 atomic 与 LJ、Morse 或 EAM/MEAM 合金势。','Use atomic sites with LJ, Morse or an EAM/MEAM alloy potential for swaps.',disable);
        const i=num('swapI',count),j=num('swapJ',count);
        if(i===j||i>plan.groups.length||j>plan.groups.length||!plan.rows.some(r=>r.id===i)||!plan.rows.some(r=>r.id===j))
            issue('swapTypes','swapI','交换需要两种实际存在的不同类型。请核对 data 的类型编号。','Select two distinct populated atom types. Check the data type IDs.',disable);
        num('swapEvery',count);num('swapAttempts',count);
        if(s.swapEvery>s.steps)issue('swapSpan','swapEvery','交换间隔超过本段长度。','The exchange interval exceeds the stage length.',
            repair('每 '+Math.min(s.steps,10)+' 步试交换','Try every '+Math.min(s.steps,10)+' steps',{swapEvery:Math.min(s.steps,10)}));
        if(s.msd||s.vacf)issue('swapTransport','swap','交换会改变原子身份和速度。请在独立动力学段计算输运。','Swaps change atom identity and velocity. Measure transport in separate dynamics.',
            repair('移除本段 MSD 和 VACF','Remove MSD and VACF here',{msd:false,vacf:false}));
        note('swapCounts','swap','交换保持各类型总数和单原子动能。交换段的时间不代表真实扩散时间，初始组仍按原子 ID 固定。',
            'Swaps conserve composition and per-atom kinetic energy. Do not interpret this time as physical diffusion. Initial groups keep their original IDs.');
    }
    if(s.shake){
        const disable=off('shake','键约束','SHAKE');
        if(w.freeze||s.wall||s.field||s.pull||s.restrain||s.indent||!['nvt','nve'].includes(k))
            issue('shakeConflict','shake','此处 SHAKE 需要定胞 NVE 或 NVT，且不能同时固定、加墙、施力或加电场。',
                'Use SHAKE in NVE or NVT without frozen atoms, walls, group forces or fields.',disable);
        else s.constraint=checkModule('shake','shake','键约束','SHAKE');
    }
    const driven=w.freeze||s.pull||s.restrain||s.wall||s.field||s.indent||s.momentum||k!=='nve'||prev.some(x=>x.kind==='shear');
    if(s.heat){
        const disable=off('heat','热流相关','heat correlations');
        if(driven)
            issue('heatConflict','heat','热流采样需要定胞、无驱动的 NVE 阶段。请移除外场、去动量、固定或先前的剪切。',
                'Heat sampling needs unforced fixed-cell NVE. Remove drives, momentum removal, clamps or prior shear.',disable);
        else {
            const h=checkModule('heat','heat','热流相关','heat correlations');
            if(h){
                const first=context.modules.firstAverageStep(start,h.every,h.lags,h.frequency),need=first-start;
                if(need>s.steps)issue('heatWindow','steps','本段不足一个完整热流窗口，至少需 '+need+' 步。',
                    'This stage needs at least '+need+' steps for one complete heat window.',
                    first<=intMax?repair('延长至 '+need+' 步','Extend to '+need+' steps',{steps:need}):disable);
                s.correlation={every:h.every,lags:h.lags,frequency:h.frequency,first,unit:h.fluxUnit,lag:h.lagMax};
            }
        }
    }
    if(s.stressAcf){
        const disable=off('stressAcf','压力自相关','pressure ACF');
        if(driven||s.shake||s.swap||!boundary.every(b=>b==='p'))
            issue('stressConflict','stressAcf','压力自相关需要三向周期、全体可动的平衡 NVE 段。请分开驱动、剪切和约束。',
                'Pressure ACF requires fully periodic equilibrium NVE with all atoms mobile. Separate drives, shear and constraints.',disable);
        else {
            const every=num('stressEvery',count),lags=num('stressLagCount',count),frequency=num('stressFrequency',count);
            if(lags<2||lags>4096)
                issue('stressLags','stressLagCount','请选择 2 至 4096 个滞后点，包含 0。','Choose 2 to 4096 lag points including zero.');
            else if(frequency%every||frequency<every*lags){
                const aligned=every*Math.max(lags,Math.ceil(frequency/every));
                issue('stressCadence','stressFrequency','相关输出间隔必须是压力间隔的整数倍，且能覆盖全部滞后点。',
                    'Use a multiple of the pressure interval covering all lag points.',
                    aligned<=intMax?repair('调整为每 '+aligned+' 步输出','Output every '+aligned+' steps',{stressFrequency:aligned}):null);
            }else {
                const first=context.modules.firstAverageStep(start,every,lags,frequency),need=first-start;
                if(need>s.steps)
                    issue('stressWindow','steps','本段不足一个完整压力窗口，至少需要 '+need+' 步。',
                        'This stage needs at least '+need+' steps for a complete pressure window.',
                        first<=intMax?repair('延长至 '+need+' 步','Extend to '+need+' steps',{steps:need}):disable);
                s.stressCorrelation={every,lags,frequency,first,unit:{metal:'bar',real:'atm',lj:'ε/σ³'}[c.units],lag:(lags-1)*every*s.dt};
                note('stressConvergence','stressAcf','取全盒 Pxy、Pxz、Pyz 的自相关，单位为压力平方。首个完整窗口在第 '+first+' 步，请核对平衡、计数和收敛后再积分。',
                    'Global Pxy, Pxz, Pyz autocorrelations use squared pressure units. First complete window at step '+first+'. Check equilibrium, counts and convergence before integration.');
            }
        }
    }
    if((s.heat||s.stressAcf)&&prev.some(x=>['gradient','deform','cycle','limit'].includes(x.kind)||x.pull||x.indent||x.field||x.momentum||x.swap))
        note('equilibrate','kind','之前的驱动或交换可能遗留非平衡状态。建议先用无外场阶段确认能量和温度稳定，再采样。','Previous driving or swaps may leave a transient. Check energy and temperature in an undriven stage before sampling.');
    if(s.field){
        pick('fieldAxis',axes);
        if(!plan.charge||!frame.atoms.some(a=>a.charge!==0)||c.pair==='reaxff'||c.pair==='deepmd')
            issue('electricCharge','field','外电场需显式非零固定电荷。不与动态电荷或模型势混用。','Fields require nonzero fixed charges. Do not combine with QEq or model potentials.',off('field','电场','field'));
        if(!num('electric',signed))issue('zeroField','electric','请输入非零电场或关闭电场模块。','Enter a nonzero electric field or disable the module.',off('field','电场','field'));
    }
    if(s.pull||s.restrain){
        const key=s.pull?'pull':'restrain';
        if(w.freeze&&w.loadTarget==='same')issue('frozenForce',key,'施力组同时被固定。请在原子组中另选加载组、解除固定或取消加载。','The force target is frozen. Set a distinct load group, release the clamp or remove group forces.',
            repair('移除组加载','Remove group forces',{pull:false,restrain:false}));
        if(!fixed&&s.restrain)issue('springBox','restrain','弹簧锚点相对本段初态定义。请先取消弹簧或改用定胞。','Spring anchors reference the stage start. Remove the tether or use a fixed cell.',off('restrain','弹簧','tether'));
        if(s.pull){
            pick('pullAxis',axes);
            if(!num('force',signed))issue('zeroPull','force','请填写非零力或取消外力。','Enter a nonzero force or disable pulling.',off('pull','外力','pulling'));
        }
        if(s.restrain)num('spring');
    }
    if(s.momentum){
        num('momentumEvery',count);
        if(!sampledSteps(start+1,start+s.steps,s.momentumEvery))
            note('momentumIdle','momentumEvery','本段不会清除线动量。请缩短清除间隔或延长本段。','No momentum removal in this stage. Shorten the interval or extend the stage.');
        if(s.pull||s.field||s.indent||k==='gradient')issue('momentumDrive','momentum','消除线动量可能抵消外部驱动或影响热输运。','Removing linear momentum can cancel the drive or bias heat transport.',off('momentum','动量清除','momentum removal'));
    }
    if(s.indent){
        const disable=off('indent','球形压头','indenter');
        pick('tipAxis',axes);num('tipK');num('tipRadius');num('tipDepth');
        const a=axes.indexOf(s.tipAxis),height=frame.cell[a][a]/context.lengthScale;
        if(!['nvt','nve'].includes(k)||s.wall||s.pull||s.field||s.restrain)
            issue('tipStage','indent','压头需要独立的 NVE 或 NVT 段。请去除本段的墙、外力、电场与弹簧。',
                'Use an NVE or NVT indenter stage without walls, forces, fields or tethers.',disable);
        if(!cartesian()||!stationary()||boundary[a]!=='f'||prev.some(p=>changesCell(p.kind)||p.boxRelax))
            issue('tipBoundary','tipAxis','使用正交定胞结构，压入轴边界设为 f。请勿在变胞阶段后使用。',
                'Use an orthogonal cell with a fixed f boundary on the loading axis and no prior cell changes.',disable);
        if(axes.some((axis,i)=>periodic(axis)&&2*s.tipRadius>=frame.cell[i][i]/context.lengthScale))
            issue('tipRadius','tipRadius','球直径须小于每个周期方向的盒长。请调整半径或扩大结构。',
                'Keep the diameter below each periodic box length. Reduce the radius or enlarge the cell.');
        if(s.tipDepth>=height)issue('tipDepth','tipDepth','从盒子上界起算的行程须小于盒高。','Travel from the high face must be less than the box height.');
        if(s.retract&&s.steps%2)issue('tipReversal','steps','加载并退回需偶数步，以采到反转点。','Use an even step count to reach the reversal point.',
            s.steps<intMax?repair('增加一步','Add one step',{steps:s.steps+1}):null);
        note('tipContact','tipDepth','球从正向盒面中央沿负轴压入。行程包含真空距离。检查接触、边界丢失和压入速度，曲线记录压头所受力。',
            'The sphere starts at the high face center and moves inward. Travel includes vacuum. Check contact, atom loss and loading speed. The force is on the tool.');
    }
    if(s.wall){
        pick('wallAxis',axes);
        if(!cartesian()||boundary[axes.indexOf(s.wallAxis)]!=='f'||!fixed)
            issue('wallBoundary','wallAxis','反射墙要求定胞正交盒，并在墙面法向使用 f 边界。','Reflective walls require a fixed orthogonal cell with an f boundary on the wall normal.',
                off('wall','反射墙','walls'));
    }
    num('dump',(key,v)=>count(key,v,0));
    if(!s.dump&&extras.some(key=>s[key]))issue('dumpOff','dump','已选逐原子列，但轨迹关闭。开启轨迹或清除附加列。',
        'Per-atom columns require a trajectory. Enable a dump or clear extra columns.',
        repair('启用轨迹 · 每 '+Math.min(s.thermo,s.steps)+' 步','Enable dump every '+Math.min(s.thermo,s.steps)+' steps',{dump:Math.min(s.thermo,s.steps)}));
    if(s.dump){
        pick('coords',['wrapped','unwrapped','scaled']);
        if(s.coords==='scaled')note('scaledDump','coords',...context.modules.scaledDumpAdvice(c.units));
        if(!s.dumpLast&&!hitsRun(s.dump))issue('dumpShort','dump','本段只有起始帧。勾选补写末帧、缩短间隔或延长阶段。','Only the first frame would be written. Include the final frame, shorten the interval or extend the stage.',
            repair('间隔改为本段步数','Use stage length',{dump:s.steps}));
        if(s.dumpCentro)pick('centro',['fcc','bcc']);
        if(s.dumpCoord){
            num('coordCut');
            if(!(c.pair.startsWith('lj/')||['buck','buck/coul/long','morse'].includes(c.pair))||s.coordCut>Number(c.cutoff))
                issue('coordCut','coordCut','配位半径须在已知力截断范围内。文件势截断未知，可改在结构分析中计算。',
                    'Coordination needs a known force cutoff at least as large as its radius. For file potentials use structure analysis.',
                    off('dumpCoord','配位数','coordination'));
        }
        if(s.dumpStress&&['deepmd','reaxff'].includes(c.pair))
            issue('stressModel','dumpStress','此模型的逐原子维里约定需独立核实。请使用总压力张量。','Per-atom virial conventions need separate validation for this model. Use the global pressure tensor.',off('dumpStress','逐原子应力','atomic stress'));
    }
    if(sampling(s)){
        num('sample',count);
        const hasSample=hitsRun(s.sample);
        if(exchanges(k)&&hitsRun(s.exchangeEvery)&&(s.sample%s.exchangeEvery||!hasSample))
            issue('exchangeSample','sample','采样间隔须为交换间隔的整数倍，且本段内至少采样一次。','Sample at a multiple of the exchange interval and include at least one sample after the stage starts.',
                repair('每次交换都采样','Sample every exchange',{sample:s.exchangeEvery}));
        else if(!hasSample)issue('sampleShort','sample','本段没有达到下一个统计采样步。请缩短间隔或延长阶段。','This stage ends before the next sample. Reduce the interval or extend the run.',
            repair('改为每 '+Math.min(s.steps,s.thermo)+' 步','Sample every '+Math.min(s.steps,s.thermo)+' steps',{sample:Math.min(s.steps,s.thermo)}));
        if(k==='cycle'&&s.steps>=8*s.cycles&&hasSample&&s.sample*4*s.cycles>s.steps){
            const sample=Math.max(1,Math.floor(s.steps/s.cycles/8));
            issue('cycleSample','sample','循环加载每周期至少采 4 个点，以免漏掉回程。','Sample at least four points per cycle to resolve unloading.',
                repair('每 '+sample+' 步采样','Sample every '+sample+' steps',{sample}));
        }
        if(s.indent&&s.retract&&!(s.steps%2)&&(start+s.steps/2)%s.sample){
            let sample=s.sample,peak=start+s.steps/2;
            while(peak){const n=sample%peak;sample=peak;peak=n;}
            note('tipPeak','sample','当前采样会错过反转步。','The current sampling misses peak travel.',
                repair('每 '+sample+' 步采样','Sample every '+sample+' steps',{sample}));
        }
        if(start%s.sample)note('sampleOrigin','sample','采样按绝对步号对齐。本段参考时刻不在采样点上。','Samples align to absolute steps. The stage origin falls between samples.');
    }
    if(s.averages){
        num('block',count);
        const frequency=s.block*s.sample;
        if(s.block<2||frequency>intMax||context.modules.firstAverageStep(start,s.sample,s.block,frequency)>start+s.steps){
            // An aligned stage boundary can provide the first point of a block.
            const canFit=s.sample*2<=intMax&&context.modules.firstAverageStep(start,s.sample,2,s.sample*2)<=start+s.steps;
            issue('averageWindow','block','每组至少 2 个采样点。按绝对步号，本段需覆盖一组完整的平均窗口。',
                'Use at least 2 samples per block and include a full averaging window aligned to absolute steps.',
                canFit?repair('每组取 2 个点','Use 2 samples per block',{block:2}):off('averages','分段平均','block averages'));
        }
    }
    if(s.rdf){
        num('rdfBins',count);
        if(boundary.some(x=>x!=='p'))note('rdfVolume','rdf',...context.modules.rdfVolumeAdvice);
        if(s.rdfPartial){
            const i=num('rdfTypeI',count),j=num('rdfTypeJ',count);
            if(i>plan.groups.length||j>plan.groups.length||context.mobileCounts[i]<(i===j?2:1)||!context.mobileCounts[j])
                issue('rdfGroup','rdfTypeI','所选类型在可动组内必须能组成原子对。同类型至少需要两个原子。',
                    'Select a pair present in the mobile group. Like types require two atoms.',repair('计算全部可动原子 RDF','Use all mobile atoms',{rdfPartial:false}));
        }
        if(plan.topology?.rows?.length)note('rdfExclusions','rdf','邻居表可能排除分子内特定键对，RDF 会受影响。','Neighbor exclusions for bonded atoms can affect the RDF.');
        if(s.rdfBins>100000)issue('rdfBins','rdfBins','RDF 最多 100000 个分箱。','Use up to 100,000 RDF bins.');
    }
    if(s.profile){pick('profileAxis',axes);pick('bins',[2,4,8,16,32,64,128,256,'2','4','8','16','32','64','128','256']);s.bins=Number(s.bins);}
    if(s.profile&&exchanges(k)){
        if(s.bins<8)issue('exchangeBins','bins','本模板需要至少 8 层，给每侧梯度留出拟合点。','Use at least eight bins for this template so each arm has points for a fit.',
            repair('分为 8 层','Use eight bins',{bins:8}));
        const fraction=initialFraction(context,axes.indexOf(s.profileAxis));
        let first=0,middle=0;
        for(const atom of frame.atoms){
            const bin=Math.floor(fraction(atom)*s.bins);
            if(bin===0)first++;
            if(bin===s.bins/2)middle++;
        }
        if(Math.min(first,middle)<s.exchangeCount)
            note('exchangeOccupancy','bins','初始底层或中层原子不足，可能无法完成指定对数。请检查实际层占据与累计交换量。',
                'A swap layer starts with too few atoms for the requested pairs. Check actual occupancy and cumulative transfer.');
    }
    if((s.msd||s.vacf)&&(!fixed||k==='limit'||k==='gradient'||s.momentum||s.pull||s.field||s.indent||s.restrain))
        note('transport',s.msd?'msd':'vacf','变胞、位移限制或外部驱动可能影响位移和速度。请另设定胞自由演化段测平衡扩散。','Cell changes, displacement limits or driving may bias MSD and VACF. Use a separate fixed-cell NVE stage for equilibrium diffusion.');
    if(c.pair==='reaxff'&&s.dt>.25)note('qeqStep','dt','反应力场请从更小时间步试算并检查能量漂移和电荷收敛。','Test a shorter reactive time step. Check energy drift and charge convergence.');
    return s;
}


// A sampling stage has its own origin. Do not turn off a bath, adjust
// chemistry, or add a new driving force to make an analysis possible.
// The proposed sequence is revalidated without recursively proposing edits.
function separateSampling(context,issues){
    const {workflow:w,c}=context,stage=issues[0].stage;
    if(stage==null||w.stages.length>=stageLimit||w.freeze)return;
    const source=w.stages[stage],k=source.kind;
    const before=k==='flow'||exchanges(k);
    if(!before&&!['nvt','npt','nph','langevin'].includes(k))return;
    if(source.pull||source.field||source.indent||source.restrain||source.wall||source.shake)return;
    const eligible=['heatConflict','stressConflict','swapTransport','flowBias','exchangeBias'];
    if(issues.some(i=>i.stage!==stage||!eligible.includes(i.code)))return;
    const insert=makeStage('nve',c.units),clear={},labels=[];
    const index=stage+(before?0:1);
    const start=w.stages.slice(0,index).reduce((n,s)=>n+(isDynamics(s.kind)?Number(s.steps):0),0);
    Object.assign(insert,{steps:Number(source.steps),dt:source.dt,thermo:source.thermo,dump:0});
    if(before||source.swap){
        if(source.msd||source.vacf)insert.sample=source.sample;
        if(source.msd)insert.msdCom=source.msdCom;
        for(const key of ['msd','vacf'])if(source[key]){
            insert[key]=true;clear[key]=false;labels.push(key.toUpperCase());
        }
    }
    if(source.heat){
        clear.heat=false;insert.heat=true;labels.push('J·J');
        const every=Number(source.heatEvery),lags=Number(source.heatLagCount),freq=Number(source.heatFrequency);
        const first=context.modules.firstAverageStep(start,every,lags,freq);
        Object.assign(insert,{heatEvery:every,heatLagCount:lags,heatFrequency:freq,steps:Math.max(insert.steps,first-start)});
    }
    if(source.stressAcf){
        clear.stressAcf=false;insert.stressAcf=true;labels.push('P·P');
        const every=Number(source.stressEvery),lags=Number(source.stressLagCount),freq=Number(source.stressFrequency);
        const first=context.modules.firstAverageStep(start,every,lags,freq);
        Object.assign(insert,{stressEvery:every,stressLagCount:lags,stressFrequency:freq,steps:Math.max(insert.steps,first-start)});
    }
    if(!labels.length)return;
    const fix={insert,index,clear,labels,
        zh:before?'在此段之前加入 NVE 采样':'在此段之后加入 NVE 采样',
        en:before?'Insert NVE sampling before':'Insert NVE sampling after'};
    const trial=repairedWorkflow(w,{stage,repair:fix});
    try{
        validateWorkflow({...context,workflow:trial},false);
        encodeWorkflow(trial,c.units);
    }catch(e){
        if(!e.code)throw e;
        return;
    }
    issues[0].alternative=fix;
}

// A driven terminal state cannot feed another drive. Present independent
// alternatives only if a complete recipe with the chosen end stage validates.
function separateTerminalRuns(context,issues){
    const {workflow:w,c}=context;
    const ends=w.stages.flatMap((s,i)=>terminal(s)?[i]:[]);
    if(ends.length<2)return;
    const problem=issues.find(i=>i.code==='flowLast'||i.code==='exchangeLast');
    if(!problem)return;
    problem.zh='第 '+ends.map(i=>i+1).join('、')+' 段都要求独立末态。请分别从相同的平衡条件开始，避免把一种流动或梯度带到另一段。';
    problem.en='Stages '+ends.map(i=>i+1).join(', ')+' each require a separate final state. Begin each run from the same equilibration to avoid carrying over flow or gradients.';
    problem.related=ends;
    problem.choices=[];
    for(const keepTerminal of ends){
        const fix={keepTerminal,omit:ends.filter(i=>i!==keepTerminal)};
        const candidate=repairedWorkflow(w,{repair:fix});
        try{
            validateWorkflow({...context,workflow:candidate},false);
            encodeWorkflow(candidate,c.units);
        }catch(e){
            if(!e.code)throw e;
            continue;
        }
        problem.choices.push(fix);
    }
}
export function validateWorkflow(context,propose=true){
    const {workflow:w,c,create}=context;
    const issues=[],stages=[],warnings=[];
    let steps=0,duration=0;
    const report=(stage,code,key,zh,en,repair,warning=false)=>{
        const i=stage==null?null:stage+1;
        const item={stage,code,key,field:'workflow',repair,
            zh:(i?'第 '+i+' 段 · ':'')+zh,en:(i?'Stage '+i+' · ':'')+en};
        (warning?warnings:issues).push(item);
    };
    const problem=(...args)=>report(null,...args);
    function validate(stage,fn){
        try{return fn();}catch(e){
            if(!e.code||!e.field)throw e;
            report(stage,e.code,e.field,e.zh,e.en);
        }
    }
    const target=resolveTarget(context,problem);
    const loaded=w.stages.some(s=>s.pull||s.restrain);
    let load;
    if(loaded&&w.loadTarget!=='same'){
        const workflow={target:w.loadTarget,types:w.loadTypes,layerAxis:w.loadAxis,lower:w.loadLower,upper:w.loadUpper};
        const fields={target:'loadTarget',types:'loadTypes',lower:'loadLower'};
        load=resolveTarget({...context,workflow},(code,key,zh,en)=>
            problem(code,fields[key]||'loadTarget','加载组 · '+zh,'Load group · '+en));
        if(w.freeze&&target&&load){
            const frozen=new Set(target.ids);
            let count=0;
            for(const id of load.ids)if(frozen.has(id))count++;
            if(count)problem('groupOverlap','loadTarget','固定组与加载组重叠 '+count+' 个原子。请调整选区，或取消固定。',
                count+' atoms belong to both the clamp and the load. Change the selection or release the clamp.',
                repair('取消固定','Release clamp',{freeze:false}));
        }
    }
    if(w.stages.some(s=>s.rdf&&s.rdfPartial)){
        const frozen=new Set(w.freeze?target?.ids:[]);
        const counts=new Uint32Array(context.plan.groups.length+1);
        for(const [index,row] of context.plan.rows.entries()){
            const id=context.plan.idsOk?Number(context.frame.atoms[index].id):index+1;
            if(!frozen.has(id))counts[row.id]++;
        }
        context={...context,mobileCounts:counts};
    }
    const firstMD=w.stages.findIndex(s=>isDynamics(s.kind));
    if(firstMD>=0){
        const first=w.stages[firstMD];
        const needsNphTemp=first.kind==='nph'&&!first.usePtemp;
        if(target?.mobile<2)problem('mobile','target','动力学至少需要两个可动原子。','Dynamics needs at least two mobile atoms.');
        if(create){
            const initialized=validate(null,()=>positive('initialTemp',w.initialTemp));
            if(initialized!==undefined)w.initialTemp=initialized;
            if(needsNphTemp&&initialized<nphColdLimit)
                problem('coldNphDraw','initialTemp','NPH 起步温度低于 10⁻⁶（当前温度单位）。请核对赋速温度，或在 NPH 段指定压浴参考温度。','NPH starts below 10⁻⁶ in the current temperature units. Review the draw temperature or set the NPH barostat reference.');
            if(context.plan.sparseIds&&w.velocityLoop==='all')
                problem('velocitySparse','velocityLoop',...sparseLoopIssue,
                    repair('自动选择赋速顺序','Choose draw order automatically',{velocityLoop:'auto'}));
            drawWarnings(w,(...args)=>report(null,...args,null,true));
        }else if(target?.mobile>=2){
            const kind=first.kind;
            // Check the mobile group only, after the source velocity conversion.
            // Later stages receive evolved velocities, unknown at generation time.
            const frozen=w.freeze?new Set(target.ids):null;
            if((needsNphTemp||['nvt','npt','deform','cycle','shear','flow'].includes(kind))&&
                context.frame.atoms.every((a,i)=>frozen?.has(context.plan.idsOk?Number(a.id):i+1)||
                    a.velocity?.every(value=>Number(value)===0))){
                const nph=kind==='nph';
                report(null,nph?'zeroNphVelocity':'zeroBathVelocity','velocity',
                    nph?'首段 NPH 的初速度全为零。请核对速度、重新赋速，或在该段指定压浴参考温度。':
                        '可动原子速度全为零，控温目标不等于初速度。请检查是否需要重新赋速。',
                    nph?'NPH starts with zero velocity on every mobile atom. Review initial velocities, reinitialize or set the stage barostat reference.':
                        'All mobile velocities are zero. A thermostat target does not initialize velocities. Check whether to reinitialize.',
                    repair('重新赋速一次','Initialize velocities once',{velocity:'create'}),!nph);
            }
        }
        if(create||w.stages.some(s=>s.swap||['gradient','langevin'].includes(s.kind)))
            validate(null,()=>w.seed=seed('seed',w.seed));
    }
    if(w.target!=='all'&&!w.freeze&&(!loaded||w.loadTarget!=='same'))
        report(null,'idleGroup','target','已选原子组，尚未施力或固定。统计量仍按全部可动原子计算。',
            'A group is selected but not used by a force or clamp. Sampling includes all mobile atoms.',null,true);
    for(const [i,raw] of w.stages.entries()){
        const s=validate(i,()=>validateStage(context,raw,i,steps,report));
        if(!s)continue;
        s.index=i;
        s.prefix='s'+String(i+1).padStart(2,'0')+'-'+s.kind;
        if(s.box&&s.structure)report(i,'boxRuntimeData','structure',...context.modules.boxDataAdvice(s.prefix+'.data'),null,true);
        s.start=steps;
        if(isDynamics(s.kind)){
            const startTime=duration;
            steps+=s.steps;duration+=s.steps*s.dt;
            s.timing={startTime,endTime:duration,
                thermo:sampledSteps(s.start,steps,s.thermo,{first:true,last:true}),
                dump:sampledSteps(s.start,steps,s.dump,{first:true,last:s.dumpLast})};
            if(directSamples(s))s.timing.samples=sampledSteps(s.start,steps,s.sample);
            // ave/correlate can write an earlier block with zero lag counts.
            for(const [name,acf] of [['heatWindows',s.correlation],['stressWindows',s.stressCorrelation]]){
                if(acf)s.timing[name]=sampledSteps(acf.first,steps,acf.frequency);
            }
            if(s.averages){
                const interval=s.sample*s.block;
                const first=context.modules.firstAverageStep(s.start,s.sample,s.block,interval);
                s.timing.averages=sampledSteps(first,steps,interval);
            }
        }
        s.end=steps;
        stages.push(s);
    }
    if(issues.length){
        if(propose){
            separateSampling(context,issues);
            separateTerminalRuns(context,issues);
        }
        const first=issues[0];
        throw Object.assign(new Error(first.en),{...first,issue:first.code,issues});
    }
    if(stages.some(s=>s.swap||['gradient','langevin'].includes(s.kind)))
        report(null,'random','seed','各随机热浴和交换段从种子派生独立随机序列。并行划分和断点重启可能改变随机路径。',
            'Random baths and swap stages derive distinct seeds. Parallel layout and restart may change the stochastic path.',null,true);
    if(c.pair==='deepmd'&&stages.some(s=>s.checkpoint))
        report(null,'restartModel','checkpoint','模型不嵌入重启文件。请保留原程序、插件和模型。','Keep the same executable, plugin and model alongside restart files.',null,true);
    return {target,load,steps,duration,stages,warnings};
}
