// Read-only comparison of two independent observations. No scheduler commands,
// background reads, checkpoint probes, desktop/server clock subtraction or writes.
import {jobPhase} from './job-diagnostics.mjs';
import {restartChecks} from './case-evidence.mjs';

function clock(value,slurm) {
    const m=/^(?:(\d{1,7})-)?(\d{1,8}):([0-5]\d):([0-5]\d)$/.exec(value || '');
    if (!m || m[1] && (!slurm || +m[2]>=24)) return;
    return ((Number(m[1] || 0)*24 + +m[2])*60 + +m[3])*60 + +m[4];
}

// Only accept complete, unique duration fields from a single job. In
// particular, never use CPUTime, cput, StartTime or EndTime as wall time.
export function schedulerBudget(scheduler,text,jobId) {
    const slurm=scheduler==='slurm';
    if ((!slurm && scheduler!=='pbs') || typeof text!=='string' || !text || text.length>4194304) return;
    const fields=new Map();
    const pattern=slurm ? /(?:^|\s)(JobId|ArrayJobId|ArrayTaskId|RunTime|TimeLimit)=(\S*)/g :
        /^[ \t]*(Job Id|Resource_List\.walltime|resources_used\.walltime)[ \t]*(?:=|:)[ \t]*(\S*)[ \t]*\r?$/gmi;
    for (const [,key,value] of text.matchAll(pattern)) {
        const name=key.toLowerCase();
        if (fields.has(name)) return;
        fields.set(name,value);
    }
    const identity=fields.get(slurm?'jobid':'job id');
    if (jobId!=null && identity!==String(jobId)) {
        const array=fields.get('arrayjobid')+'_'+fields.get('arraytaskid');
        if (!identity || (slurm ? array!==String(jobId) : identity.split('.')[0]!==String(jobId))) return;
    }
    const limitText=fields.get(slurm?'timelimit':'resource_list.walltime');
    if (slurm && limitText==='UNLIMITED') return {unlimited:true};
    const limit=clock(limitText,slurm);
    const used=clock(fields.get(slurm?'runtime':'resources_used.walltime'),slurm);
    if (limit>0 && used>=0) return {limit,used,left:Math.max(0,limit-used)};
}

// File metadata establishes only that a candidate was observed, never that a
// restart is complete or that an apparent number in a filename is a saved step.
function checkpointCandidate(job,run,listing) {
    if (job.work!==run.folder || !job.work || listing?.truncated || !Array.isArray(listing?.entries)) return;
    const files=restartChecks(run.engine,listing.entries)[0]?.found || [];
    const candidates=files.filter(f=>{
        if (!(Number.isSafeInteger(f.size) && f.size>0 && Number.isSafeInteger(f.modified) &&
            f.modified>=job.start && f.modified<=run.mtime*1000 && f.name!==run.name)) return false;
        if (run.engine==='VASP') return /^CONTCAR$/i.test(f.name);
        if (run.engine==='CP2K') return !run.project || f.name.startsWith(run.project+'-') || f.name.startsWith(run.project+'.');
        return run.engine==='LAMMPS' && /^(?:restart(?:\.\d+)?|.+\.restart(?:[.-]\d+)?|.+\.rst)$/i.test(f.name);
    });
    const latest=candidates[0];
    if (latest && latest.modified!==candidates[1]?.modified)
        return {name:latest.name,size:latest.size,modified:latest.modified};
}

export function walltimeAssessment({job,scheduler,jobId,run,observation,estimate,listing,schedulerAt,now}) {
    if (jobPhase(job?.state)!=='running') return {status:'inactive'};
    const unknown={status:'unknown'};
    if (!Number.isFinite(now) || !(schedulerAt>0) || now<schedulerAt || now-schedulerAt>90000) return {...unknown,reason:'refresh'};
    const budget=schedulerBudget(scheduler,job.schedulerText,jobId);
    if (!budget) return {...unknown,reason:'scheduler'};
    if (budget.unlimited) return {status:'unlimited'};
    const pending={...unknown,budget,reason:'log'};
    if (!run || run.age!=='possible' || !Number.isFinite(job.start) || job.start<=0 ||
        !Number.isFinite(run.mtime) || run.mtime*1000+1000<job.start ||
        !['VASP','LAMMPS','CP2K'].includes(run.engine) ||
        (run.folder!==job.work && run.path!==job.out) || run.failed || run.ended || run.evaluations ||
        run.conflictingHeader || run.timing?.conflict || run.outside?.length || run.partial ||
        !['observing','advancing','unchanged','changed'].includes(observation?.kind) ||
        observation.historical || observation.path!==run.path || !Number.isSafeInteger(run.step) || run.step<0 ||
        estimate?.invalid || !Number.isFinite(estimate?.eta) || estimate.eta<=0) return pending;
    // A single timing sample is too fragile for a warning. A directly reported
    // remaining time (LAMMPS CPULeft) is already an independent log estimate.
    if (!(estimate.reported && run.engine==='LAMMPS' && run.timing?.reported===estimate.eta) &&
        !(run.timing?.samples>=2 && run.timing.seconds>0 && estimate.left>0)) return pending;
    const age=(job.start-run.mtime*1000)/1000+budget.used;
    // The server's start epoch and file time share a clock. Long gaps may
    // mean sparse output, a suspended allocation or an old segment. Do not
    // present these, or a margin smaller than the log lag, as an overrun.
    const extra=estimate.eta-budget.left;
    if (age>600 || age< -90 || (extra>0 && extra<=age)) return {...pending,reason:'refresh'};
    if (extra<=0) return {status:'within',budget,eta:estimate.eta};
    return {status:'risk',budget,eta:estimate.eta,extra,checkpoint:checkpointCandidate(job,run,listing)};
}
