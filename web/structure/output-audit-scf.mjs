import {confirmedScf,ediffSetting,scfChange,vaspFailure,vaspLimit} from './vasp-scf-check.mjs';
import {auditLines,datTable,finite,integer,real,requireAudit,words} from './output-audit.mjs';
import {cp2kRuns} from './output-audit-cp2k.mjs';

// A printed maximum, an explicit non-convergence message, and a visual
// oscillation heuristic are independent. None substitutes for another.
// https://vasp.at/wiki/OSZICAR
// https://manual.cp2k.org/cp2k-2026_2-branch/methods/dft/convergence.html
function event(cycle,kind,line,iteration=cycle.members.at(-1)?.iteration){
    if(cycle.events.some(e=>e.kind===kind))return;
    cycle.events.push({kind,line,iteration,run:cycle.run,step:cycle.step,index:cycle.index,cycle:cycle.cycle});
}
function member(cycle,item){
    const rows=cycle.members;
    if(item.iteration!==(rows.at(-1)?.iteration??0)+1)cycle.gap=true;
    rows.push(item);
    if(cycle.max&&item.iteration>=cycle.max)event(cycle,'limit',item.line);
}
// Five consecutive same-metric positive values, four alternating moves of
// at least 20%, last >= 80% of first. Only a review flag, not a diagnosis.
function oscillation(cycle){
    const a=cycle.members;
    for(let j=4;j<a.length;j++){
        const w=a.slice(j-4,j+1);
        if(w.some((r,k)=>!(r.residual>0)||r.metric!==w[0].metric||r.iteration!==w[0].iteration+k))continue;
        if(w[4].residual<.8*w[0].residual)continue;
        let direction=0;
        const alternating=w.slice(1).every((r,k)=>{
            const diff=r.residual-w[k].residual;
            if(Math.abs(diff)<(.2-Number.EPSILON)*w[k].residual||Math.sign(diff)===direction)return false;
            direction=Math.sign(diff);
            return true;
        });
        if(alternating){event(cycle,'oscillation',w[4].residualLine??w[4].line,w[4].iteration);return;}
    }
}
function cpCycles(lines,limit){
    const cycles=[];
    for(const [ri,run] of cp2kRuns(lines).entries()){
        for(const [fi,frame] of run.frames.entries()){
            let cycle,seq=0,reading=false,bound=frame.limit;
            function start(line){
                cycle={run:ri+1,index:fi+1,step:frame.step,initial:frame.initial,cycle:++seq,
                    max:bound?.value??limit,maxLine:bound?.line,
                    members:[],events:[],line,markerLine:frame.markerLine};
                cycles.push(cycle);
            }
            for(let i=frame.from;i<frame.to;i++){
                const s=lines[i].trim(),line=i+1;
                let m;
                if(run.limits.has(i))bound=run.limits.get(i);
                if(/^SCF WAVEFUNCTION OPTIMIZATION/i.test(s)){start(line);reading=true;continue;}
                if(/^Step\s+Update method\s+Time\s+Convergence\s+Total energy\s+Change/i.test(s)){
                    if(!cycle||cycle.members.length||cycle.end)start(line);
                    reading=true;continue;
                }
                if((m=/\bSCF run\s+(NOT\s+converged|failed|converged in\s+(\d+)\s+steps?)\b/i.exec(s))){
                    if(!cycle)start(line);
                    if(!m[2])event(cycle,'failure',line);
                    else{
                        cycle.confirmed=true;
                        if(cycle.members.length&&+m[2]!==cycle.members.at(-1).iteration)cycle.gap=true;
                    }
                    cycle.end=line;reading=false;continue;
                }
                if((m=/Leaving inner SCF loop after reaching\s+(\d+)\s+steps?/i.exec(s))){
                    if(!cycle)start(line);
                    event(cycle,'limit',line,+m[1]);cycle.end=line;reading=false;continue;
                }
                if(!reading||!s||/^-+$/.test(s))continue;
                if(!/^\d+\s/.test(s)){reading=false;continue;}
                const fields=words(s),iteration=integer(fields[0],1);
                const [seconds,residual,energy,delta]=fields.slice(-4).map(real);
                if(!iteration||fields.length<6||!/[A-Za-z]/.test(fields[1])||
                    ![seconds,residual,energy,delta].every(finite)||residual<0||seconds<0){
                    cycle.gap=true;cycle.badLine??=line;continue;
                }
                if(iteration===1&&cycle.members.length)start(line);
                member(cycle,{line,iteration,residual,metric:'Convergence',energy,delta});
            }
        }
    }
    return cycles;
}
const vaspIteration=/^-*\s*Iteration\s+(\d+)\s*\(\s*(\d+)\s*\)/i;
const oszicarIteration=/^(DAV|RMM|RMM-DIIS|CG|DMP|RMM-DAV|DIIS|SDA|CGA|DIA|EDDIAG):\s*(\d+)\s*(.*)$/i;
function vaspCycles(lines,limit){
    const cycles=[];
    let cycle,run=1,max=limit,maxLine,index=0,lastStep=0,tolerance;
    const outcar=lines.some(l=>vaspIteration.test(l));
    function start(line,step=null){
        if(step!=null&&step<=lastStep){run++;index=0;lastStep=0;}
        if(step!=null)lastStep=step;
        cycle={run,index:++index,step,cycle:1,max,maxLine,line,members:[],events:[]};
        cycles.push(cycle);
    }
    for(let i=0;i<lines.length;i++){
        const s=lines[i].trim(),line=i+1;
        let m;
        if(/^vasp\.\d/i.test(s)){
            if(cycle){run++;index=0;lastStep=0;cycle=null;}
            max=limit;maxLine=null;tolerance=undefined;
            continue;
        }
        if(outcar&&/\bEDIFF\s*=/i.test(s))tolerance=ediffSetting(s.split(/[#!]/,1)[0],tolerance);
        if((m=/\bNELM\s*=\s*(\d+)\b/i.exec(s))){max=integer(m[1],1);maxLine=line;}
        if(outcar&&(m=vaspIteration.exec(s))){
            const step=integer(m[1],1),iteration=integer(m[2],1);
            requireAudit(step&&iteration,'OUTCAR 步号无效。','Invalid OUTCAR iteration number.',line);
            if(!cycle||cycle.step!==step||iteration===1&&cycle.members.length)start(line,step);
            cycle.end=null;cycle.confirmed=false;
            member(cycle,{iteration,line,metric:'rms(total)'});
            continue;
        }
        if(!outcar&&(m=oszicarIteration.exec(s))){
            const iteration=integer(m[2],1);
            if(!cycle||cycle.end||iteration===1&&cycle.members.length)start(line);
            const items=words(m[3]).map(real);
            if(!iteration||items.length<5||!items.slice(0,5).every(finite)||items[4]<0){
                cycle.gap=true;cycle.badLine??=line;continue;
            }
            member(cycle,{line,iteration,energy:items[0],delta:items[1],residual:items[4],metric:'rms'});
            continue;
        }
        if(vaspLimit.test(s)){
            if(cycle)cycle.limitExit=true;
            if(!cycle)start(line);
            event(cycle,'limit',line);cycle.end=line;
            continue;
        }
        if(vaspFailure.test(s)){
            if(!cycle)start(line);
            event(cycle,'failure',line);cycle.end=line;
            continue;
        }
        if(!cycle)continue;
        if(!outcar&&(m=/^(\d+)\s+(?:T|F)\s*=.*\bF\s*=\s*(\S+)/i.exec(s)??/^(\d+)\s+F\s*=\s*(\S+)/i.exec(s))){
            if(!finite(real(m[2])))continue;
            cycle.step=integer(m[1],1);
            requireAudit(cycle.step,'OSZICAR 步号无效。','Invalid OSZICAR step number.',line);
            if(cycle.step<=lastStep){cycle.run=++run;index=cycle.index=1;}
            lastStep=cycle.step;cycle.end=line;cycle.markerLine=line;
            for(const e of cycle.events)Object.assign(e,{run,index,step:cycle.step});
            // The ionic summary closes the block, including NELM exits.
            // OSZICAR alone does not certify that EDIFF was reached.
        }
        if(!outcar)continue;
        const item=cycle.members.at(-1);
        if(!item)continue;
        if(/\baborting loop because EDIFF is reached\b/i.test(s)){
            cycle.confirmed=!cycle.limitExit&&confirmedScf(tolerance,cycle.max,item.iteration,item.changes);
            if(!cycle.confirmed&&!cycle.events.some(e=>e.kind==='limit')){
                cycle.gap=true;cycle.badLine??=item.changeLine??line;
            }
            cycle.end=line;
        }else if((m=/^rms\s*\(total\)\s*[:=]\s*(\S+)/i.exec(s))){
            item.residual=real(m[1]);item.residualLine=line;
            if(item.residual==null||item.residual<0){cycle.gap=true;cycle.badLine??=line;item.residual=null;}
        }else if((m=/^free\s+energy\s+TOTEN\s*=\s*(\S+)/i.exec(s))){
            item.energy=real(m[1]);
        }else if(/^total\s+energy-change\b/i.test(s)){
            item.changes=scfChange(s);item.changeLine=line;
            item.delta=item.changes?.[0]??null;item.eigenDelta=item.changes?.[1]??null;
        }else if(/^(?:POSITION\s+TOTAL-FORCE|FREE ENERGIE OF THE ION|LOOP\+:)/i.test(s)){
            cycle.end??=line;
        }
    }
    return cycles;
}
export function auditScf(text,{limit}={}){
    const lines=auditLines(text);
    const vasp=lines.some(s=>vaspIteration.test(s.trim())||oszicarIteration.test(s.trim())||/^\s*vasp\.\d/i.test(s));
    const nativeCp=lines.some(s=>/^\s*(?:GLOBAL\||SCF WAVEFUNCTION OPTIMIZATION|Step\s+Update method\s+Time\s+Convergence)|Leaving inner SCF loop after reaching/i.test(s));
    requireAudit(!(vasp&&nativeCp),'VASP 和 CP2K 输出请分别核查。','Check VASP and CP2K output separately.');
    const cp=nativeCp||!vasp&&lines.some(s=>/SCF run (?:NOT converged|converged in|failed)/i.test(s));
    const max=integer(limit,1);
    requireAudit(limit==null||limit===''||max,'迭代上限需为正整数，也可留空。','Use a positive iteration limit or leave it empty.');
    const cycles=cp?cpCycles(lines,max):vaspCycles(lines,max);
    requireAudit(cycles.length,'找不到电子迭代。需要 VASP OUTCAR、OSZICAR 或 CP2K 的 SCF 输出。','No SCF records. Use VASP OUTCAR, OSZICAR or CP2K output.');
    const engine=cp?'CP2K':'VASP';
    const events=[],rows=[];
    for(const c of cycles){
        oscillation(c);
        c.events.sort((a,b)=>a.line-b.line);
        const has=kind=>c.events.some(e=>e.kind===kind);
        c.status=has('failure')?'failure':c.gap||!c.end||!c.members.length?'incomplete':c.confirmed?'converged':has('limit')?'limit':'closed';
        events.push(...c.events);
        for(const r of c.members.length?c.members:[{line:c.line}]){
            rows.push([c.run,c.index,c.step,c.cycle,r.iteration,r.energy,r.delta,r.residual,r.metric,r.line,r.residualLine??r.line,
                c.status,c.max,c.end,c.badLine,...['limit','failure','oscillation'].map(k=>c.events.find(e=>e.kind===k)?.line),
                c.markerLine,c.maxLine]);
        }
    }
    const first=events[0];
    const dat=datTable({check:'SCF',engine,energy:cp?'Ha':'eV',residual:'as printed, same metric only',
        oscillation:'5 consecutive positive values, 4 alternating >=20% swings, end >= 0.8 x start. Heuristic only.',
        fallback_limit:max,first_event:first?.kind,first_event_line:first?.line},
        ['run','evaluation','ionic_step','cycle','iteration','energy','change','residual','metric','line','residual_line',
            'status','max_iter','end_line','invalid_row','limit_line','failure_line','oscillation_line','ionic_step_line','max_iter_line'],rows);
    return {engine,cycles,events,first,dat};
}
