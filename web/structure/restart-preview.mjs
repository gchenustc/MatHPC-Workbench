// A rehearsal, not an execution plan. A filename, timestamp, trajectory or
// incomplete SCF iteration is never evidence of a recoverable saved step.
import {restartChecks} from './case-evidence.mjs';
import {caseName,inputSummary} from './case-ledger.mjs';
import {parseCp2kInputTree} from './cp2k-input.mjs';
import {readVaspRestart,restartDependencies,validKspacing} from './vasp-restart.mjs';

const engines=['LAMMPS','CP2K','VASP'];
const integer=n=>Number.isSafeInteger(n) && n>=0;
function stepNumber(value) {
    if (typeof value==='string' && /^\d+$/.test(value.trim())) value=Number(value);
    return integer(value) ? value : undefined;
}
const normal=f=>!!f && !f.dir && !f.link && caseName(f.name) && integer(f.size) && f.size>0;
const key=name=>name.toLowerCase().replace(/[ .]+$/,'');
const occupied=entries=>new Set(entries.filter(e=>typeof e?.name==='string').map(e=>key(e.name)));

export function restartDestination(entries) {
    const used=occupied(entries);
    for(let n=1;;n++) {
        const candidate='resume-'+String(n).padStart(3,'0');
        if(!used.has(candidate))return candidate;
    }
}

export function restartFiles(engine,entries,name) {
    if(!engines.includes(engine))return {checkpoints:[],inputs:[]};
    const files=entries.filter(e=>normal(e) && e.name!==name);
    const first=restartChecks(engine,files)[0];
    const checkpoints=first.found.filter(e=>!/\.(?:gz|xz|bz2|zip|zst|dump|xyz|lammpstrj|pdb|data|log|out|in|inp|sh)$/i.test(e.name));
    const pattern=engine==='VASP'?/^INCAR$/:engine==='CP2K'?/\.inp$/i:/^(?:in(?:\..+)?|.+\.(?:lmp|in))$/i;
    const selected=new Set(checkpoints);
    const inputs=files.filter(e=>pattern.test(e.name) && !selected.has(e));
    return {checkpoints,inputs};
}

// The MD counter in a complete, single, literal CP2K section is *reported*
// evidence. It still needs human confirmation of file integrity and run identity.
export function cp2kRestartStep(text) {
    if(!text || /\0/.test(text))return;
    try {
        const {root,warnings}=parseCp2kInputTree(text);
        if(warnings.length)return;
        const only=(node,key)=>{
            const sections=node?.sections.filter(s=>s.name===key);
            return sections?.length===1 ? sections[0] : undefined;
        };
        const md=only(only(root,'MOTION'),'MD');
        const rows=md?.rows.filter(row=>row[0].toUpperCase()==='STEP_START_VAL');
        if(rows?.length===1 && rows[0].length===2)return stepNumber(rows[0][1]);
    } catch { /* A partial or malformed input must not supply a counter. */ }
}

// Compare literal values only; includes, conditional execution and repeated
// keys are left to the user. Never expose arbitrary input text in a script.
export function restartInputEvidence(text,engine) {
    const vasp=engine==='VASP'||!engine?readVaspRestart(text):undefined;
    if(engine==='VASP'&&!vasp)return {params:{},vaspState:'invalid'};
    const info=inputSummary(text);
    const safe=info.unfinished || info.includes || info.repeated.length ? {} : info.params;
    return vasp ? {params:{...safe,...vasp.tags},vaspState:vasp.simple?'ready':'compound'} : {params:safe};
}
export const restartParameters=(text,engine)=>restartInputEvidence(text,engine).params;

export function restartPlan({folder,name,engine,run={},entries=[],truncated=false,checkpoint,
        source,step,confirmed=false,destination='',target='',declared,params={},vaspState='unread',remote=false}) {
    const problems=[],files=restartFiles(engine,entries,name);
    const saved=files.checkpoints.find(f=>f.name===checkpoint);
    const original=files.inputs.find(f=>f.name===source);
    const validRun=engines.includes(engine) && (!run.engine || run.engine===engine) &&
        (!run.folder || run.folder===folder) && (!run.name || run.name===name) &&
        !run.evaluations && run.count!==0 && !run.conflictingHeader && !run.timing?.conflict &&
        run.age!=='older' && !/^(?:static|ENERGY|ENERGY_FORCE)$/i.test(run.mode);
    const observed=validRun && integer(run.step) && !(run.firstStep>run.step) ? run.step : undefined;
    if(observed==null)problems.push('log');
    const proposed=stepNumber(step);
    let verified;
    if(!saved)problems.push('file');
    else if(proposed==null)problems.push('step');
    else if(declared!=null && proposed!==declared)problems.push('disagree');
    else if(!confirmed)problems.push('confirm');
    else if(observed!=null) {
        if(proposed>observed)problems.push('ahead');
        else if(integer(run.firstStep) && proposed<run.firstStep-1)problems.push('segment');
        else verified=proposed;
    }
    const interval=verified==null ? null : {from:verified<observed ? verified+1 : null,
        to:observed,count:observed-verified};
    const final=stepNumber(target);
    const wantsTarget=target!=='' && target!=null;
    const targetOK=final!=null && observed!=null && final>=observed && (verified==null || final>verified);
    if(wantsTarget && !targetOK)problems.push('target');
    const remaining=verified!=null && targetOK ? final-verified : undefined;
    const safe=typeof folder==='string' && folder.length && !/[\r\n\0]/.test(folder) && caseName(name) &&
        typeof destination==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(destination) &&
        !/^(?:con|nul|aux|prn|com\d|lpt\d)$/i.test(destination);
    if(!safe)problems.push('name');
    else if(occupied(entries).has(key(destination)) || key(name)===key(destination))problems.push('exists');
    if(truncated)problems.push('truncated');
    const path=safe ? folder.replace(/\/+$/,'')+'/'+destination : undefined;
    const missing=[],manual=[],notes=[],oversized=[];
    const has=filename=>entries.some(f=>normal(f) && f.name===filename);
    if(engine==='VASP') {
        if(!original)missing.push('INCAR');
        if(!has('POTCAR'))missing.push('POTCAR');
        const named=filename=>entries.some(e=>e.name===filename);
        if(!has('KPOINTS') && (named('KPOINTS') || !validKspacing(params.KSPACING)))missing.push('KPOINTS / KSPACING');
        const deps=restartDependencies(params,named);
        if(!deps || vaspState==='invalid')problems.push('incar');
        else {
            missing.push(...deps.required.filter(n=>!has(n)));
            manual.push(...deps.manual);
            notes.push(...deps.notes);
            if(vaspState==='compound'&&!manual.includes('literal'))manual.push('literal');
            else if(vaspState==='unread'&&original)manual.push('unread');
            if(vaspState==='ready'&&run.mode==='relaxation'&&
                (!/^[123]$/.test(params.IBRION)||!/^\d{1,9}$/.test(params.NSW)||Number(params.NSW)<=0))manual.push('relax');
            if(remote){
                // Mirror the copy limits in RestartCase.java. An unrelated large
                // output in the same folder does not prevent creating a copy.
                const copies=['INCAR','CONTCAR','POTCAR','KPOINTS',...deps.required];
                for(const n of copies)if(entries.some(e=>normal(e)&&e.name===n&&e.size>(n==='INCAR'?262144:16777216)))oversized.push(n);
                if(oversized.length)manual.push('size');
                if(vaspState==='ready'&&params.ISTART==null&&has('WAVECAR'))notes.push('implicitWave');
            }
        }
    } else if(engine==='LAMMPS' && !original)missing.push('in.* / *.in / *.lmp');
    if(missing.length)problems.push('input');
    return {engine,observed,verified,interval,remaining,problems,missing,path,destination:safe ? destination : undefined,checkpoint:saved?.name,
        source:original?.name,params,mode:run.mode,declared,manual,notes,oversized};
}

// Intentionally non-executable. Names are shown in the file mapping, never
// interpolated into shell or scheduler commands, even inside a comment.
export function restartDraft(plan,tr) {
    const {engine,checkpoint,source,params,remaining,mode,problems}=plan;
    const changes=[],script=['cd -- ./'+plan.destination];
    if(!checkpoint || !engines.includes(engine))return {changes,script:[]};
    const old=source || tr('原始输入','Original input');
    const checkpointLabel=/^[a-z0-9_][a-z0-9_.-]*$/i.test(checkpoint)?checkpoint:tr('<检查点文件名>','<checkpoint filename>');
    const count=remaining ?? tr('<待定>','<pending>');
    if(engine==='LAMMPS') {
        changes.push('- '+old+' · read_data / read_restart', '+ read_restart '+checkpointLabel);
        if(/^md$/i.test(mode))changes.push('- run '+(params.RUN ?? '…'),'+ run '+count);
        script.push(tr('在 resume.in 核对 read_restart、势函数、fix 和输出路径','Check read_restart, potentials, fixes and output paths in resume.in'),
            'lmp -in resume.in -log resume.log');
    } else if(engine==='CP2K') {
        changes.push('- '+old,'+ '+checkpoint+' → resume.inp');
        if(/^md$/i.test(mode))changes.push('- STEPS '+(params.STEPS ?? '…'),'+ STEPS '+count);
        script.push(tr('核对 PROJECT、外部文件和重启计数器','Check PROJECT, external files and restart counters'),'cp2k -i resume.inp -o resume.out');
    } else {
        changes.push('- POSCAR','+ '+checkpoint+' → POSCAR');
        if(/^(?:md|relaxation)$/i.test(mode))changes.push('- NSW '+(params.NSW ?? '…'),'+ NSW '+count);
        script.push(tr('核对 INCAR、POTCAR 和 k 点设置','Check INCAR, POTCAR and k-point settings'),'vasp_std');
    }
    if(problems.length || plan.manual?.length || remaining==null || !plan.destination)script.length=0;
    return {changes,script:script.map(line=>'# '+line)};
}
