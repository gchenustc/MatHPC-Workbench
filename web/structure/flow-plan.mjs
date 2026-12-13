import {caseName} from './case-ledger.mjs';
import {diagnoseText} from './case-evidence.mjs';

export const flowEngines=['VASP','CP2K','LAMMPS','other'];
export const gates=['job','end','scf','relax','marker'];
export function flowError(code,where=''){
    throw Object.assign(Error(code),{flow:code,where});
}
export const flowPath=(root,dir)=>dir==='.'?root:(root==='/'?'':root)+'/'+dir;
export function flowNames(s){
    const a=s.split(/[\n,]/).map(v=>v.trim()).filter(Boolean);
    if(a.length>24||new Set(a).size!==a.length||a.some(v=>!caseName(v)))flowError('names');
    return a;
}
export function validRoot(path){
    return typeof path==='string'&&path.startsWith('/')&&path.length<=3500&&
        (path==='/'||path.slice(1).split('/').every(caseName));
}
export function nodeSpec(id,patch={}){
    return {id,title:id,dir:id,script:'run.sh',engine:'VASP',output:'OUTCAR',gate:'end',
        marker:'',inputs:'',products:'',needs:[],...patch};
}
export function initialFlow(root,scheduler='slurm'){
    const plan={v:1,root,scheduler,nodes:[],receipts:{}};
    const add=(id,needs,gate,products='')=>plan.nodes.push(nodeSpec(id,{needs,gate,inputs:'INCAR, POTCAR',products}));
    add('relax',[],'relax','CONTCAR');add('static',['relax'],'scf','CHGCAR');
    add('bands',['static'],'end');add('dos',['static'],'end');add('phonon',['relax'],'end');
    return plan;
}
export function orderedPlan(plan){
    if(!plan||plan.v!==1||!validRoot(plan.root)||!['pbs','slurm'].includes(plan.scheduler))flowError('root');
    const nodes=plan.nodes;
    if(!Array.isArray(nodes)||!nodes.length||nodes.length>24||!plan.receipts||Array.isArray(plan.receipts))flowError('count');
    const map=new Map(),dirs=new Set();
    for(const n of nodes){
        if(!n||typeof n.id!=='string'||! /^[a-z][a-z0-9_-]{0,31}$/.test(n.id)||Object.hasOwn(Object.prototype,n.id)||map.has(n.id)||
            ![n.title,n.dir,n.script,n.output,n.gate,n.marker,n.inputs,n.products].every(s=>typeof s==='string'&&s.length<=2048)||
            !n.title.trim()||n.title.length>80||!Array.isArray(n.needs)||new Set(n.needs).size!==n.needs.length||
            !flowEngines.includes(n.engine)||!gates.includes(n.gate))flowError('node',n?.id);
        if(n.dir!=='.'&&!n.dir.split('/').every(caseName)||!validRoot(flowPath(plan.root,n.dir))||dirs.has(n.dir))flowError('folder',n.title);
        if(!caseName(n.script)||!caseName(n.output)||n.script===n.output)flowError('names',n.title);
        const names=[n.script,n.output,...flowNames(n.inputs),...flowNames(n.products)];
        if(new Set(names).size!==names.length)flowError('names',n.title);
        if(n.gate==='marker'&&(!n.marker.trim()||n.marker.length>256||/[\n\r\0]/.test(n.marker))||
            n.engine==='other'&&!['job','marker'].includes(n.gate)||n.engine==='LAMMPS'&&n.gate==='scf')flowError('gate',n.title);
        map.set(n.id,n);dirs.add(n.dir);
    }
    for(const [key,receipt] of Object.entries(plan.receipts)){
        if(!map.has(key)||!receipt||!receipt.before||!Number.isFinite(receipt.at)||!receipt.uncertain&&!flowJob(receipt.job,plan.scheduler))flowError('record');
    }
    const done=new Set(),active=new Set(),result=[];
    function visit(id){
        if(done.has(id))return;
        const n=map.get(id);if(!n)flowError('dependency');
        if(active.has(id))flowError('cycle',n.title);
        active.add(id);
        for(const q of n.needs)visit(q);
        active.delete(id);done.add(id);result.push(n);
    }
    for(const n of nodes)visit(n.id);
    return result;
}
export function flowJob(value,scheduler){
    return typeof value==='string'&&value.length<=160&&(scheduler==='pbs'?/^\d+(?:\[\d+\])?(?:\.[\w-]+)*$/:/^\d+(?:_\d+)?$/).test(value);
}
export function reviewOutcome(node,observation,{runs=[],tail='',stale=false,missing=false,products=true}={}){
    const scheduler=observation?.state;
    if(!scheduler)return 'unavailable';
    if(!observation.outcome)return 'running';
    if(observation.outcome!=='completed')return observation.outcome;
    if(!products)return 'product';
    if(node.gate==='job')return 'passed';
    if(missing)return 'missing';
    if(stale)return 'stale';
    if(diagnoseText(tail,{tail:true}).length)return 'problem';
    if(node.gate==='marker')return node.marker.trim()&&tail.includes(node.marker.trim())?'passed':'marker';
    if(runs.length!==1)return runs.length>1?'spliced':'incomplete';
    const r=runs[0];
    if(r.engine!==node.engine||r.failed||r.conflictingHeader||r.partial||!r.ended||!r.count)return 'incomplete';
    if(['limit','unconverged'].includes(r.scf)||r.unpaired)return 'electronic';
    if(r.optimization==='limit'||r.optimization==='unconverged')return 'ionic';
    if(node.gate==='scf'||node.gate==='relax'&&node.engine!=='LAMMPS'){
        if(r.scf!=='converged')return 'electronic';
    }
    if(node.gate==='relax'&&r.optimization!=='converged')return 'ionic';
    return 'passed';
}
export function flowStates(plan,evidence={}){
    const result=new Map();
    for(const n of orderedPlan(plan)){
        const waiting=n.needs.filter(id=>result.get(id).state!=='passed'),receipt=plan.receipts[n.id];
        const state=receipt?.uncertain?'uncertain':waiting.length?'blocked':receipt?evidence[n.id]?.state||'unchecked':'ready';
        result.set(n.id,{state,waiting});
    }
    return result;
}
export function flowDirectives(script,scheduler){
    const rows=[];
    for(const line of script.split(/\r?\n/)){
        if(!/^\s*(?:#|$)/.test(line))break;
        if(scheduler==='pbs'?/^\s*#PBS\s+/.test(line):/^\s*#SBATCH\s+/.test(line))rows.push(line.trim());
    }
    return rows;
}
export function flowFingerprint(plan){
    return JSON.stringify([plan.root,plan.scheduler,plan.nodes]);
}
export function savedFlowKey(server,root){
    return 'mathpc.flow.1:'+JSON.stringify([server,root]);
}
export function loadFlow(storage,server,root){
    if(!validRoot(root))flowError('root');
    const data=storage.getItem(savedFlowKey(server,root));
    if(!data)return;
    try{
        const plan=JSON.parse(data);orderedPlan(plan);
        if(plan.root!==root||!Number.isSafeInteger(plan.version)||plan.version<1)flowError('record');
        return plan;
    }catch{flowError('record');}
}
export function storeFlow(storage,server,plan){
    orderedPlan(plan);
    const key=savedFlowKey(server,plan.root);
    const current=loadFlow(storage,server,plan.root);
    if((current?.version??0)!==(plan.version??0))flowError('replaced');
    const v=(plan.version??0)+1;
    storage.setItem(key,JSON.stringify({...plan,version:v}));
    plan.version=v;
}
export function flowDirectories(storage,server){
    const rows=[];
    for(let i=0;i<storage.length;i++){
        const k=storage.key(i);
        if(!k?.startsWith('mathpc.flow.1:'))continue;
        try{
            const [srv,path]=JSON.parse(k.slice('mathpc.flow.1:'.length));
            if(srv===server&&validRoot(path))rows.push(path);
        }catch{}
    }
    return rows.sort();
}
