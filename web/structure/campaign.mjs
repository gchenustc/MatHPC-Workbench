// Planning never writes or submits jobs. The manifest describes text inputs
// by digest. It is deliberately insufficient to launch a job on its own.
import {buildCp2kInput,defaultCp2kOptions} from './cp2k-builder.mjs';
import {reportedGridIssues} from './reported-cutoff.mjs';
import {fullFormula,pressureEvidence,reportedSettings,samePressure} from './case-comparability.mjs';
import {writePoscar} from './vasp.mjs';
import {caseName,runWarnings} from './case-ledger.mjs';

export const manifestName='mathpc-batch.json';
const maxTasks=128, maxBytes=48*1024*1024;
const encoder=new TextEncoder();
const label=/^[A-Za-z][A-Za-z0-9_-]{0,26}$/;
const hashRE=/^[a-f0-9]{64}$/;
const axisNames=['ENCUT','CUTOFF','REL_CUTOFF'];
const checkInt=(n,limit)=>Number.isInteger(n) && n>=1 && n<=limit;
const validHash=value=>typeof value==='string' && hashRE.test(value);
export const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    typeof data==='string'?encoder.encode(data):data)),v=>v.toString(16).padStart(2,'0')).join('');
function fail(code){throw Object.assign(new Error(code),{campaign:code});}
function checkName(name){
    return label.test(name) && !/^(?:con|aux|nul|prn|com\d|lpt\d)$/i.test(name);
}
export function sweepValues(source){
    if(typeof source!=='string' || source.length>900)fail('values');
    const parts=source.trim().split(/[\s,，;；]+/);
    if(parts.length>32 || parts.some(s=>!/^\d+(?:\.\d{1,6})?$/.test(s) || +s<1 || +s>10000))fail('values');
    const nums=parts.map(Number).sort((a,b)=>a-b);
    if(new Set(nums).size!==nums.length)fail('duplicate');
    return nums;
}
export function variantList(spec,count){
    if(!checkInt(count,1000000))fail('count');
    if(spec==null || !String(spec).trim()){
        if(count>maxTasks)fail('count');
        return Array.from({length:count},(_,i)=>i+1);
    }
    const selected=new Set();
    for(const item of String(spec).trim().split(/[,，;\s]+/)){
        const m=/^(\d+)(?:-(\d+))?$/.exec(item);
        if(!m)fail('variants');
        const a=+m[1],b=+(m[2]||a);
        if(!checkInt(a,count) || !checkInt(b,count) || b<a)fail('variants');
        for(let i=a;i<=b;i++){
            selected.add(i);
            if(selected.size>maxTasks)fail('count');
        }
    }
    return [...selected].sort((a,b)=>a-b);
}
export function resourceBudget(res,count){
    if(!checkInt(count,maxTasks) || !checkInt(res.nodes,4096) || !checkInt(res.ranks,4096) || !checkInt(res.threads,1024)
        || res.ranks*res.threads>4096 || !checkInt(res.minutes,60*24*366)
        || !['slurm','pbs'].includes(res.scheduler) || res.queue!=null && typeof res.queue!=='string' || res.queue && !/^[a-z0-9][a-z0-9_.-]{0,62}$/i.test(res.queue))fail('resources');
    const cores=res.nodes*res.ranks*res.threads;
    return {count,cores,allCores:cores*count,coreHours:cores*count*res.minutes/60};
}
export function taskScript(name,res,command){
    if(!checkName(name))fail('name');
    resourceBudget(res,1);
    if(typeof command!=='string' || !command.trim() || command.length>4096 ||
        /^\s*#(?:SBATCH|PBS)\b/im.test(command) || /[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(command))fail('command');
    const {nodes,ranks,threads,queue,minutes}=res;
    const h=String(Math.floor(minutes/60)).padStart(2,'0'),m=String(minutes%60).padStart(2,'0'),clock=h+':'+m+':00';
    const headers=res.scheduler==='slurm'?
        ['#SBATCH --job-name='+name,'#SBATCH --nodes='+nodes,'#SBATCH --ntasks-per-node='+ranks,
            '#SBATCH --cpus-per-task='+threads,'#SBATCH --time='+clock,'#SBATCH --output=scheduler.out',
            '#SBATCH --error=scheduler.err',queue && '#SBATCH --partition='+queue]:
        ['#PBS -N '+name.slice(-15),'#PBS -l select='+nodes+':ncpus='+(threads*ranks)+':mpiprocs='+ranks+':ompthreads='+threads,
            '#PBS -l walltime='+clock,'#PBS -o scheduler.out','#PBS -e scheduler.err',queue && '#PBS -q '+queue];
    return ['#!/bin/bash',...headers,'set -e',res.scheduler==='pbs' && 'cd -- "$PBS_O_WORKDIR"',
        'export OMP_NUM_THREADS='+threads,command.trim()].filter(Boolean).join('\n')+'\n';
}
function validSpacing(incar){
    const active=incar.replace(/[#!].*/g,'').split(/[;\n]/).filter(s=>/^\s*KSPACING\b/i.test(s));
    if(active.length!==1)return false;
    const raw=/^\s*KSPACING\s*=\s*([+]?(?:\d+\.?\d*|\.\d+)(?:[EeDd][-+]?\d+)?)\s*$/i.exec(active[0])?.[1];
    const value=Number(raw?.replace(/[Dd]/,'e'));
    return Number.isFinite(value) && value>0;
}
export function setEncut(input,cutoff){
    if(typeof input!=='string')fail('incar');
    const text=String(input).replace(/\r\n?/g,'\n');
    if(!text.trim() || text.length>131072 || text.includes('\0') || !Number.isFinite(cutoff) || cutoff<=0)fail('incar');
    let seen=0;
    const next=text.split('\n').map(line=>{
        const body=line.split(/[#!]/,1)[0];
        const values=body.split(';').map(part=>{
            if(!/^\s*ENCUT\s*=/i.test(part))return part;
            if(++seen>1 || !/^\s*ENCUT\s*=\s*[+]?(?:\d+\.?\d*|\.\d+)(?:[EeDd][-+]?\d+)?\s*$/i.test(part))fail('incar');
            return part.replace(/^(\s*ENCUT\s*=\s*).*?(\s*)$/i,(_,a,b)=>a+cutoff+b);
        });
        return values.join(';')+line.slice(body.length);
    }).join('\n').trimEnd();
    if(!seen && /\bENCUT\s*=/i.test(text.replace(/[#!].*/g,'')))fail('incar');
    return next+'\n'+(seen?'':'ENCUT = '+cutoff+'\n');
}
// Reduce exactly the generated scan parameter, keeping everything else
// (including invisible template changes) in the comparison fingerprint.
export async function groupDigest(axis,value,raw,files){
    if(typeof raw!=='string')fail('changed');
    if(axis==='ENCUT'){
        if(setEncut(raw,value)!==raw)fail('changed');
        const id=name=>files.find(f=>f.name===name)?.sha256 || '';
        return digest(JSON.stringify([id('POSCAR'),id('KPOINTS'),setEncut(raw,1)]));
    }
    if(!['CUTOFF','REL_CUTOFF'].includes(axis))fail('axis');
    let seen=0;
    const normalized=raw.replace(/^([ \t]*)(CUTOFF|REL_CUTOFF)[ \t]+\[Ry\][ \t]+(\S+)[ \t]*$/gm,(s,spaces,key,n)=>{
        if(key!==axis)return s;
        if(++seen!==1 || +n!==value)fail('changed');
        return spaces+key+' [Ry] 1';
    });
    if(!seen)fail('changed');
    return digest(normalized);
}
export function needsPoscarConversion(frame){
    return !!frame?.cell && (!frame.pbc?.every(Boolean) || frame.pbcKnown?.some(x=>!x) ||
        frame.origin?.some(v=>Math.abs(v)>1e-10));
}
function poscarCopy(frame,confirmed){
    if(!frame.cell)fail('nocell');
    if(!needsPoscarConversion(frame))return frame;
    if(!confirmed)fail('periodic');
    const origin=frame.origin || [0,0,0];
    return {...frame,origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true],
        atoms:frame.atoms.map(a=>({...a,position:a.position.map((x,i)=>x-origin[i])}))};
}
function describe(frame){
    const counts=new Map();
    let fixed=0;
    for(const a of frame.atoms){
        if(!/^[A-Z][a-z]?$/.test(a.element || ''))fail('element');
        counts.set(a.element,(counts.get(a.element)||0)+1);
        if(a.movable?.some(v=>!v))fixed++;
    }
    const species=[...counts.keys()];
    return {atoms:frame.atoms.length,formula:species.map(e=>e+counts.get(e)).join(' '),species,fixed};
}
function geometryLabel(item){return String(item.label || '1').replace(/[\x00-\x1f]/g,' ').slice(0,180);}
export async function buildCampaign(source,config,{signal,progress}={}){
    const {axis,engine,resources,command='',name,values}=config;
    if(!checkName(name) || name.length>20)fail('name');
    if(!['VASP','CP2K'].includes(engine) || !axisNames.includes(axis) || (engine==='VASP')!==(axis==='ENCUT'))fail('axis');
    const variants=variantList(config.variants,source.count);
    const settings=sweepValues(values),n=variants.length*settings.length;
    if(n>maxTasks)fail('count');
    const total=resourceBudget(resources,n);
    const tasks=[],files=[],warnings=new Set();
    const manifest={format:'MatHPC-batch',revision:1,name,engine,axis,unit:engine==='VASP'?'eV':'Ry',
        resources,source:source.kind,tasks};
    let bytes=0;
    for(const variant of variants){
        const i=variant-1;
        signal?.throwIfAborted();
        const item=await source.variant(i),frame=item.frame;
        if(!frame?.atoms?.length || frame.atoms.length>200000 || frame.units && frame.units!=='angstrom')fail('structure');
        if(frame.atoms.length*settings.length>1200000)fail('size');
        const meta=describe(frame);
        if(item.lost)fail('constraints');
        if(engine==='VASP' && source.basis!=='lattice' && frame.atoms.some(a=>a.movable?.some(Boolean) && a.movable.some(v=>!v)))fail('constraints');
        let expectedGroup;
        for(const value of settings){
            signal?.throwIfAborted();
            const num=tasks.length+1,id=name+'-'+String(num).padStart(3,'0');
            const task={id,variant:i+1,label:geometryLabel(item),value,...meta,files:[]};
            const content={};
            if(engine==='VASP'){
                content.POSCAR=writePoscar(poscarCopy(frame,config.periodic),{precision:12});
                content.INCAR=setEncut(config.incar,value);
                if(config.kpoints?.trim()){
                    if(config.kpoints.includes('\0') || config.kpoints.length>131072)fail('kpoints');
                    content.KPOINTS=config.kpoints.trimEnd()+'\n';
                }else if(!validSpacing(content.INCAR))fail('kpoints');
                task.output='OUTCAR';
            }else{
                const opts=source.options || defaultCp2kOptions(frame,name,source.settings);
                const base={...opts,project:name,
                    ...(config.relative!=null?{relativeCutoff:config.relative}:{}),
                    ...(config.cutoff!=null?{cutoff:config.cutoff}:{}),
                    ...(config.multiplicity!=null?{multiplicity:config.multiplicity,unrestricted:config.multiplicity>1 || opts.unrestricted}:{}),
                    ...(config.charge!=null?{charge:config.charge}:{})};
                const result=buildCp2kInput(frame,{...base,[axis==='CUTOFF'?'cutoff':'relativeCutoff']:value},
                    {constraintBasis:source.basis,isolated:true,
                      runFiles:['calc.inp','cp2k.out',...(command.trim()?['run.sh','scheduler.out','scheduler.err']:[])]});
                for(const w of result.warnings)warnings.add(w);
                content['calc.inp']=result.text;
                task.output='cp2k.out';
            }
            if(command.trim())content['run.sh']=taskScript(id,resources,command);
            for(const [key,text] of Object.entries(content)){
                const size=encoder.encode(text).length;
                bytes+=size;
                if(!size || bytes>maxBytes || size>12*1024*1024)fail('size');
                const sha256=await digest(text);
                task.files.push({name:key,sha256,size});
                files.push({name:id+'/'+key,text});
            }
            task.group=await groupDigest(axis,value,engine==='VASP'?content.INCAR:content['calc.inp'],task.files);
            expectedGroup??=task.group;
            if(task.group!==expectedGroup)fail('mismatch');
            tasks.push(task);progress?.(tasks.length,n);
            if(tasks.length%4===0)await new Promise(next=>setTimeout(next,0));
        }
    }
    signal?.throwIfAborted();
    validateCampaign(manifest);
    const json=JSON.stringify(manifest,null,2)+'\n';
    files.push({name:manifestName,text:json});
    return {manifest,files,total,bytes:bytes+encoder.encode(json).length,warnings:[...warnings]};
}
export function validateCampaign(m){
    if(m?.format!=='MatHPC-batch' || m.revision!==1 || !Array.isArray(m.tasks) || !checkInt(m.tasks.length,maxTasks) ||
        !['doping','slab','single','builder'].includes(m.source) || typeof m.name!=='string' || !checkName(m.name) || m.name.length>20 ||
        !['VASP','CP2K'].includes(m.engine) || !axisNames.includes(m.axis) || (m.engine==='VASP')!==(m.axis==='ENCUT') ||
        m.unit!==(m.engine==='VASP'?'eV':'Ry') || !m.resources)fail('manifest');
    resourceBudget(m.resources,m.tasks.length);
    const combos=new Set(),groups=new Map();
    for(const [i,t] of m.tasks.entries()){
        const vasp=m.engine==='VASP';
        if(!t || t.id!==m.name+'-'+String(i+1).padStart(3,'0') || !checkInt(t.variant,1000000) ||
            typeof t.label!=='string' || t.label.length>180 || typeof t.formula!=='string' || t.formula.length>2048 ||
            !checkInt(t.atoms,200000) || !Number.isInteger(t.fixed) || t.fixed<0 || t.fixed>t.atoms ||
            !Array.isArray(t.species) || !t.species.length || t.species.length>118 || t.species.some(e=>typeof e!=='string'||!/^[A-Z][a-z]?$/.test(e)) ||
            !Number.isFinite(t.value) || t.value<1 || t.value>10000 || !validHash(t.group) ||
            t.output!==(vasp?'OUTCAR':'cp2k.out') || !Array.isArray(t.files) || t.files.length>4)fail('manifest');
        const combo=t.variant+'/'+t.value;
        const group=JSON.stringify([t.group,t.atoms,t.species,t.formula,t.fixed]);
        if(combos.has(combo) || (groups.has(t.variant) && groups.get(t.variant)!==group))fail('manifest');
        groups.set(t.variant,group);combos.add(combo);
        const files=new Set();
        for(const f of t.files){
            if(!caseName(f?.name) || !(vasp?['POSCAR','INCAR','KPOINTS','run.sh']:['calc.inp','run.sh']).includes(f.name) ||
                !checkInt(f.size,12*1024*1024) || !validHash(f.sha256) || files.has(f.name))fail('manifest');
            files.add(f.name);
        }
        if(vasp ? !files.has('POSCAR') || !files.has('INCAR'):!files.has('calc.inp'))fail('manifest');
    }
    return m;
}
export function recognizeSubmission(text,scheduler){
    const value=String(text || '').trim();
    const matches=scheduler==='slurm'?Array.from(value.matchAll(/^Submitted batch job (\d+)\s*$/gm)):
        Array.from(value.matchAll(/^(\d+(?:\.[A-Za-z0-9_-]+)*)\s*$/gm));
    return matches.length===1 ? matches[0][1]:undefined;
}
// The builder emits explicit Ry values. Re-read BOTH from the digest-checked
// input instead of trusting the axis alone, including for old manifests.
export function plannedSettings(manifest,task,raw){
    if(manifest.engine==='VASP')return {cutoff:task.value};
    const one=re=>{
        const matches=[...raw.matchAll(re)];
        if(matches.length!==1)fail('changed');
        return matches[0][1];
    };
    const project=one(/^[ \t]*PROJECT[ \t]+(\S+)[ \t]*$/gm);
    const mode=one(/^[ \t]*RUN_TYPE[ \t]+(\S+)[ \t]*$/gm);
    const cutoff=+one(/^[ \t]*CUTOFF[ \t]+\[Ry\][ \t]+(\S+)[ \t]*$/gm);
    const relativeCutoff=+one(/^[ \t]*REL_CUTOFF[ \t]+\[Ry\][ \t]+(\S+)[ \t]*$/gm);
    if(project!==manifest.name || ![cutoff,relativeCutoff].every(v=>Number.isFinite(v) && v>0)
        || task.value!==(manifest.axis==='CUTOFF'?cutoff:relativeCutoff))fail('changed');
    return {project,mode,cutoff,relativeCutoff};
}
export function plannedIssues(task,output,{changed=false,stale=false,spliced=false,expected,peers,axis}={}){
    const issues=[];
    if(changed)issues.push('changed');
    if(stale)issues.push('stale');
    if(spliced)issues.push('spliced');
    if(!output)return [...issues,'missing'];
    const m=output.metrics?.energy;
    issues.push(...runWarnings(output));
    if(!Number.isFinite(m?.value) || (output.engine==='CP2K'?m.unit!=='Ha'||m.quantity!=='Epot':
        output.engine!=='VASP'||m.unit!=='eV'||m.quantity!=='TOTEN'))issues.push('energy');
    if(output.scf!=='converged' && !issues.includes('scf'))issues.push('scf');
    if(output.atoms!==task.atoms)issues.push('atoms');
    if(output.engine==='CP2K'){
        if(!expected || output.project!==expected.project)issues.push('project');
        if(expected && output.mode!==expected.mode)issues.push('mode');
    }
    issues.push(...reportedGridIssues(expected || {cutoff:task.value},output,
        {axis:axis==='REL_CUTOFF'?'relativeCutoff':'cutoff',peers}));
    if(!/^(?:static|ENERGY|ENERGY_FORCE)$/i.test(output.mode))issues.push('nonstatic');
    if(output.count>1)issues.push('evaluations');
    return [...new Set(issues)];
}

// This gate is in addition to the per-file digest and printed-grid checks.
// The one planned sweep variable may change. All reported non-axis settings,
// pressure provenance and composition must still match the reference.
function campaignEvidence(entry){
    const {output,task,comparisonPlan:plan}=entry;
    if(entry.issues.length)return;
    if(!output){entry.issues.push('missing');return;}
    const {engine,version,mode,atoms,metrics,phaseData}=output;
    const e=metrics?.energy;
    if(!plan || plan.engine!==engine || !task.group)entry.issues.push('unverifiedInputs');
    if(!version || version==='unknown')entry.issues.push('version');
    if(!Number.isSafeInteger(atoms) || atoms<=0 || atoms!==task.atoms)entry.issues.push('atoms');
    const valid=engine==='VASP'?e?.unit==='eV' && e.quantity==='TOTEN':
        engine==='CP2K' && e?.unit==='Ha' && e.quantity==='Epot';
    if(!valid || e?.basis!=null && e.basis!=='total')entry.issues.push('energy');
    const species=phaseData?.species || output.species;
    if(species?.length){
        const observed=fullFormula(species,atoms);
        const planned=task.formula?.trim().split(/\s+/).sort((a,b)=>a.localeCompare(b,'en')).join(' ');
        if(!observed || observed!==planned)entry.issues.push('composition');
    }
    entry.pressure=pressureEvidence(output);
    if(!entry.pressure){
        if(plan?.fixedCell && !metrics?.pressure && phaseData?.target==null && phaseData?.pressure==null &&
           ['static','ENERGY','ENERGY_FORCE'].includes(mode))entry.pressure={source:'fixedCell'};
        else entry.issues.push('pressureMissing');
    }
    const inactive=plan?.axis==='REL_CUTOFF'?output.cutoff:output.relativeCutoff;
    entry.settings=JSON.stringify([inactive,reportedSettings(output)]);
}
function compareToHighest(group){
    const checked=group.filter(r=>!r.issues.length);
    const reference=checked.at(-1);
    if(!reference)return;
    let min=reference.pressure.value,max=min;
    for(let i=checked.length-2;i>=0;i--){
        const row=checked[i],p=row.pressure;
        if(row.settings!==reference.settings)row.issues.push('settingsMismatch');
        if(p.source!==reference.pressure.source || p.source!=='fixedCell' &&
            (!samePressure(min,p.value) || !samePressure(max,p.value)))row.issues.push('pressureMismatch');
        if(!row.issues.length && p.source!=='fixedCell'){
            min=Math.min(min,p.value);max=Math.max(max,p.value);
        }
    }
}

// Compare like-for-like. A candidate must agree with every higher setting
// and be followed by two reliable points. Missing high points never pass.
export function assessCampaign(rows,tolerance){
    if(!(Number.isFinite(tolerance) && tolerance>0))fail('tolerance');
    const buckets=new Map();
    const data=rows.map(row=>{
        const {task,output,issues=[]}=row;
        const energy=output?.metrics?.energy;
        const e=energy?.value;
        const meV=Number.isFinite(e) && ['eV','Ha'].includes(energy.unit) ?
            e*(energy.unit==='Ha'?27211.386245981:1000)/task.atoms:undefined;
        const entry={...row,issues:[...issues],meV,status:'unverified'};
        campaignEvidence(entry);
        if(!Number.isFinite(meV) && !entry.issues.length)entry.issues.push('energy');
        const key=task.variant;
        if(!buckets.has(key))buckets.set(key,[]);
        buckets.get(key).push(entry);
        return entry;
    });
    for(const group of buckets.values()){
        group.sort((a,b)=>a.task.value-b.task.value);
        const refs=new Set(group.filter(r=>!r.issues.length).map(({task,output,external})=>
            JSON.stringify([task.group,task.atoms,task.formula,output.engine,output.version,output.mode,output.metrics.energy.unit,output.metrics.energy.quantity,external])));
        if(refs.size>1){for(const row of group)row.issues.push('mismatch');continue;}
        compareToHighest(group);
        const last=group.at(-1);
        let choice;
        for(const [i,row] of group.entries()){
            if(row.issues.length)continue;
            if(!last.issues.length)row.delta=row.meV-last.meV;
            const higher=group.slice(i+1);
            if(group.length===1)row.status='single';
            else if(!higher.length)row.status='reference';
            else if(higher.some(r=>r.issues.length))row.status='blocked';
            else{
                row.worst=Math.max(...higher.map(r=>Math.abs(r.meV-row.meV)));
                row.status=row.worst>tolerance?'outside':higher.length<2?'few':'within';
                if(row.status==='within' && !choice)choice=row;
            }
        }
        if(choice)choice.recommended=true;
    }
    return data;
}

export function campaignTable(manifest,rows,tolerance){
    const columns=['variant','setting_'+manifest.unit,'atoms','energy_'+(manifest.engine==='VASP'?'eV':'Ha'),
        'meV_per_atom','delta_to_highest_meV_per_atom','max_delta_to_higher_meV_per_atom','verified','recommended','task','result','issues','pressure_source','pressure_GPa'];
    const num=v=>Number.isFinite(v)?v:'NaN';
    return ['# '+manifest.engine+' '+manifest.axis+' | tolerance '+tolerance+' meV/atom | groups are independent',
        '# '+columns.join('\t'),...rows.map(r=>[
            r.task.variant,r.task.value,r.task.atoms,num(r.output?.metrics?.energy?.value),num(r.meV),num(r.delta),num(r.worst),
            Number(!r.issues.length && Number.isFinite(r.meV)),Number(!!r.recommended),r.task.id,r.status,r.issues.join(',')||'-',r.pressure?.source || '-',num(r.pressure?.value)].join('\t'))].join('\n')+'\n';
}
export function campaignCurves(rows,settingUnit){
    const groups=new Map();
    for(const row of rows){
        if(!groups.has(row.task.variant))groups.set(row.task.variant,[]);
        groups.get(row.task.variant).push(row);
    }
    const curves=[];
    for(const [i,group] of groups){
        group.sort((a,b)=>a.task.value-b.task.value);
        if(!group.some(r=>Number.isFinite(r.delta) && !r.issues.length))continue;
        curves.push({label:'#'+i+' · '+group[0].task.label.slice(0,36),markers:true,unit:'meV/atom',
            ...(settingUnit==='eV'||settingUnit==='Ry'?{xUnit:settingUnit}:{}),
            x:Float64Array.from(group,r=>r.task.value),y:Float64Array.from(group,r=>r.issues.length?NaN:r.delta??NaN),
            gaps:Uint8Array.from(group,(_,j)=>Number(j>0 && !Number.isFinite(group[j-1].delta)))});
    }
    return curves;
}
