import {thermoTable,metricsFor} from './evolution-thermo.mjs';
import {phaseEvidence} from './phase-data.mjs';
import {reviewConditions} from './case-comparability.mjs';
import {parseOutcar,cellMetrics} from './vasp-output.mjs';
import {getAxis} from './vasp-output-series.mjs';
import {parseCp2k} from './cp2k-output.mjs';
import {createThermoParser,lammpsReviewEvidence} from './lammps-thermo.mjs';
import {scanLines} from './md-stream.mjs';
import {cp2kScfEvidence} from './result-review.mjs';

const finite=Number.isFinite;
const integer=Number.isSafeInteger;

function median(values) {
    if (!values.length) return;
    const ordered=values.slice().sort((a,b)=>a-b);
    const i=Math.floor(ordered.length/2);
    return ordered.length%2 ? ordered[i] : (ordered[i-1]+ordered[i])/2;
}
function timing(engine,run,rows) {
    const first=rows.at(0)?.step, last=rows.at(-1)?.step;
    const data={};
    if (!integer(last) || !integer(first)) return data;
    const lammps=engine==='LAMMPS';
    const samples=[];
    let target,source;
    if (lammps) {
        const column=key=>run.columns.filter(c=>c.key===key).length===1 ? run.columns.findIndex(c=>c.key===key) : -1;
        const remain=rows.at(-1).values[column('cpuremain')];
        if (finite(remain) && remain>0) data.reported=remain;
        target=run.targetStep;source='run';
        const cpu=column('cpu');
        if (cpu>=0) for (let i=Math.max(1,rows.length-8);i<rows.length;i++) {
            const a=rows.at(i-1),b=rows.at(i),start=a.values[cpu],end=b.values[cpu];
            if (integer(a.step) && integer(b.step) && b.step>a.step && finite(start) && finite(end) && end>start)
                samples.push((end-start)/(b.step-a.step));
        }
    } else if (engine==='VASP') {
        if (run.kind==='md' && run.settings.IBRION!=null && run.settings.IBRION!==0) return {conflict:true};
        if (run.kind==='md' && first===1) {target=run.settings.NSW;source='NSW';}
        for (const row of rows.slice(-8)) if (row.elapsedSeconds>0) samples.push(row.elapsedSeconds);
    } else if (run.meta.type==='MD' || rows.at(-1).type==='md') {
        if (run.meta.type && run.meta.type!=='MD') return {conflict:true};
        // A restart counter may be absolute while STEPS is relative. Do not
        // invent a final step when the first record starts partway through.
        if (first===1 || first===0) {target=run.meta.mdSteps;source='MD_PAR';}
        for (const row of rows.slice(-8)) if (row.cpu>0) samples.push(row.cpu);
    }
    if (integer(target) && target>0 && target>=last) Object.assign(data,{target,source});
    if (samples.length) Object.assign(data,{seconds:median(samples),samples:samples.length});
    return data;
}

export function estimateProgress(record,override) {
    const {step,ended,failed,mode,timing={}}=record;
    const manual=override!=='' && override!=null;
    if (manual && (!integer(+override) || +override<1 || +override<step)) return {invalid:true};
    if (failed || ended || record.trailingFailureLine || timing.conflict || ['static','ENERGY','ENERGY_FORCE','minimize','relaxation','GEO_OPT','CELL_OPT'].includes(mode))
        return {};
    const target=manual ? +override : timing.target;
    const result={};
    if (integer(target) && integer(step) && step>=0 && step<=target) {
        result.target=target;
        result.left=target-step;
        result.source=manual ? 'manual' : timing.source;
        // A step target is not a scheduler end marker. Never turn a residual
        // CPULeft into a wall-time warning once this target has been reached.
        if (result.left===0) return result;
        if (timing.seconds>0 && finite(timing.seconds*result.left))
            result.eta=timing.seconds*result.left;
    }
    if (!manual && timing.reported>0) {
        result.eta=timing.reported;
        result.reported=true;
    }
    return result;
}

function convergence(engine,run,rows) {
    if (engine==='VASP') {
        const last=rows.at(-1);
        const atLimit=run.settings.NELM>0 && last?.scfCount>=run.settings.NELM;
        return {scf:last?.scfConverged ? 'converged' : atLimit ? 'limit' : 'unknown',
            cycles:last?.scfCount || undefined,
            optimization:run.kind==='relaxation' ? run.ionicConverged ? 'converged' :
                run.finished && run.settings.NSW>0 && last?.step>=run.settings.NSW ? 'limit':'unknown' : undefined};
    }
    if (engine==='CP2K') {
        const {failed,total,unpaired,unreported}=cp2kScfEvidence(run);
        const last=run.evaluations.at(-1);
        // Success must cover every evaluation. Matching totals alone can hide a missing and a spare report.
        const complete=total>0 && !unpaired && !unreported;
        return {scf:failed ? 'unconverged' : complete ? 'converged':'unknown',scfFailures:failed,scfReports:total,
            unpaired,unreported,cycles:unpaired ? undefined : last?.scfSteps,
            optimization:/^(GEO_OPT|CELL_OPT)$/i.test(run.meta.type) ? run.optimization || 'unknown' : undefined};
    }
    const stop=run.summary?.find(item=>/^Stopping criterion$/i.test(item.name))?.value;
    return {stop,optimization:run.kind==='minimize' ?
        /(?:energy|force) tolerance/i.test(stop) ? 'converged' : /max(imum)? (?:iter|force eval)/i.test(stop) ? 'limit' : 'unknown' : undefined};
}

// Final reported lengths/angles only. A header is not the final state of
// a variable-cell calculation, and LAMMPS lx/ly/lz can be tilt projections.
function finalCell(engine,run,last){
    if(!last)return;
    const keys=['a','b','c','alpha','beta','gamma'];
    let source=engine==='VASP'?last.data:last,unit='Å';
    if(engine==='VASP' && run.kind==='static' && !last.geometryCell && run.headerLattice)
        source=cellMetrics(run.headerLattice);
    if(engine==='LAMMPS'){
        if(run.dimension!==3)return;
        source={};
        for(const key of keys){
            const indices=run.columns.flatMap((c,i)=>c.key==='cell'+key?[i]:[]);
            if(indices.length!==1)return;
            const i=indices[0];
            if(key==='a')unit=run.columns[i].unit;
            if(!unit || run.columns[i].unit!==(key.length===1?unit:'°'))return;
            source[key]=last.values[i];
        }
    }
    const values=keys.map(k=>source[k]);
    if(values.every((v,i)=>finite(v) && v>0 && (i<3 || v<180)))return {unit,values};
}

function comparisonMetadata(engine,run,rows){
    if(engine==='VASP')return {electrons:run.settings.NELECT,timestep:run.settings.POTIM,ediffg:run.settings.EDIFFG,nelm:run.settings.NELM};
    if(engine==='CP2K')return {species:run.meta.species,timestep:run.meta.timestep,ensemble:run.meta.ensemble};
    // The final count alone cannot certify a run with insertions/deletions.
    const i=run.columns.findIndex(c=>c.key==='atoms');
    const first=rows.at(0)?.values[i];
    const atoms=i>=0 && Number.isSafeInteger(first) && first>0 &&
        run.columns.filter(c=>c.key==='atoms').length===1 && rows.every(r=>r.values[i]===first) ? first:undefined;
    return {atoms,species:atoms && run.element ? [{element:run.element,count:atoms}]:undefined,
        // An absent Atoms column is common. A reported column whose count
        // varies (or is invalid/ambiguous) is not the same as no evidence.
        ...(i>=0 && atoms==null && {atomCountConflict:true}),
        pair:run.pair,timestep:run.timestep,normalization:run.normalization,unitStyle:run.units,dimension:run.dimension};
}

function summary(engine,run,rows,segment,trace) {
    if(trace?.network)return thermoTable(engine,run,rows,segment,metricsFor(run,engine,rows.at(-1)),trace.format);
    const last=rows.at(-1);
    const metrics={};
    const values=row=>engine==='VASP' ? row.data : engine==='LAMMPS' ? row.values : row;
    let curve;
    for (const [name,key,quantity,unit] of metricsFor(run,engine,last)) {
        const value=last && values(last)[key];
        if (finite(value)) metrics[name]={value,quantity,unit};
        const linked=trace?.locate && (trace.segment==='all' || trace.segment===segment);
        if(!trace || !(linked || trace.segment===segment || trace.segments?.includes(segment)))continue;
        if(linked){
            if(trace.metric ? trace.metric!==name : !!curve)continue;
            if(!finite(value) && !rows.some(r=>finite(values(r)[key])))continue;
        }else if(trace.metric!==name || !finite(value))continue;
        const x=new Float64Array(rows.length),y=new Float64Array(rows.length),gaps=new Uint8Array(rows.length);
        const byStep=rows.every(row=>integer(row.step));
        let i=0,prior;
        for (const row of rows) {
            const v=values(row)[key];
            x[i]=byStep ? row.step : i+1;
            y[i]=finite(v) ? v : NaN;
            if (row.breakBefore || byStep && prior!=null && (row.step<=prior || engine==='VASP' && row.step>prior+1)) gaps[i]=1;
            prior=row.step;i++;
        }
        curve={x,y,gaps,byStep};
        if(trace.locate || trace.chain){
            const lines=new Float64Array(rows.length),offsets=new Float64Array(rows.length),times=new Float64Array(rows.length);
            const steps=new Float64Array(rows.length);
            const vasp=engine==='VASP'?getAxis(run,'fs',rows[0]?.step):null;
            const clock=engine==='LAMMPS' && run.columns.filter(c=>c.key==='time').length===1 ?
                run.columns.findIndex(c=>c.key==='time' && c.unit):-1;
            // Retain the explicit declaration even when a duplicate column
            // or non-finite samples prevent recovery of a usable clock.
            if(engine==='LAMMPS' && run.columns.some(c=>c.key==='time' || c.ambiguousTime))curve.reportedTime=true;
            if(vasp?.time && vasp.dt)curve.timeUnit='fs';
            else if(clock>=0)curve.timeUnit=run.columns[clock].unit;
            else if(engine==='CP2K' && run.meta?.type==='MD')curve.timeUnit='fs';
            for(let i=0;i<rows.length;i++){
                const row=rows[i],ref=row.refs?.step ?? row.logRef ?? row.evalRef;
                steps[i]=row.step ?? NaN;
                lines[i]=ref?.line ?? row.line ?? NaN;
                offsets[i]=ref?.start ?? NaN;
                times[i]=(engine==='CP2K'?row.time:vasp?.time?vasp.value(row):clock>=0?row.values?.[clock]:NaN) ?? NaN;
            }
            Object.assign(curve,{name,quantity,unit});
            curve.locator={lines,offsets,times,steps,metric:engine==='LAMMPS'?run.columns[key].key:key};
        }
    }
    return {engine,segment,atoms:run.settings?.NIONS ?? run.meta?.atoms,cutoff:run.settings?.ENCUT ?? run.meta?.cutoff,
        cutoffRadius:run.cutoffRadius ?? run.meta?.cutoffRadius,relativeCutoff:run.meta?.relativeCutoff,
        relativeCutoffRadius:run.meta?.relativeCutoffRadius,project:run.meta?.project,version:run.meta?.version ?? run.version,
        conflictingHeader:run.conflictingHeader || run.meta?.conflictingHeader,firstStep:rows[0]?.step,mode:run.meta?.type || run.kind || last?.type || 'unknown',step:last?.step,
        count:rows.length,metrics,curve,failed:Boolean(run.failed),failureLine:run.failureLine,
        phaseData:phaseEvidence(engine,run,last),finalCell:finalCell(engine,run,last),...comparisonMetadata(engine,run,rows),
        ended:Boolean(run.ended || run.finished || run.complete),
        partial:Boolean(run.partial || run.meta?.incompleteSummaries || last?.partial),
        ...convergence(engine,run,rows),timing:timing(engine,run,rows)};
}

// Only plain summaries leave the worker. A requested overlay transfers the
// selected numeric channel, never atom tables, raw logs or all other columns.
export async function summarizeCalculation(engine,{size,read,progress,signal,trace}) {
    if (engine==='VASP') {
        const {runs,records}=await parseOutcar({size,read,progress,signal});
        let start=0;
        return runs.map((run,i)=>{
            const rows=records.slice(start,start+run.count);start+=run.count;
            const result=summary(engine,run,rows,i+1,trace);
            const pending=run.pendingIonicStep;
            if (pending && (!result.step || pending.step>result.step))
                result.pending={step:pending.step,cycles:pending.scfCount};
            return result;
        });
    }
    if (engine==='CP2K') {
        const data=await parseCp2k({size,read,progress,format:trace?.network && trace.format==='ener'?'ener':'log'});
        return data.runs.map((run,i)=>{
            if(trace?.network)return summary(engine,run,run.rows,i+1,trace);
            const evaluations=!run.rows.length && run.evaluations.length>0;
            const rows=evaluations ? run.evaluations : run.rows;
            return {...summary(engine,run,rows,i+1,trace),evaluations};
        });
    }
    if (engine!=='LAMMPS') throw Error('Unknown engine');
    const parser=createThermoParser('',true);
    let batch=[],tail=false;
    await scanLines(size,read,(line,start,end,number,terminated)=>{
        if (!terminated) {tail=true;return;}
        batch.push(line);
        if (batch.length>=2048) {parser.write(batch);batch=[];}
    },progress,4*1024*1024);
    if (batch.length) parser.write(batch);
    const report=parser.end(tail);
    const runs=report.segments;
    if (!runs.length) {
        const fatal=report.diagnostics.find(d=>/^ERROR(?:\s+on\s+proc\s+\d+)?\s*:/i.test(d.message));
        if (!fatal) return [];
        return [{engine,segment:1,mode:'unknown',count:0,metrics:{},failed:true,failureLine:fatal.line}];
    }
    const outside=lammpsReviewEvidence(report,0).unassignedFailureLines;
    const all=runs.map((run,i)=>summary(engine,run,run.rows,i+1,trace));
    if (outside.length) {
        all.at(-1).outside=outside.slice(0,8);
        // A setup error can follow the last numeric table with no new rows.
        // Keep the table's own outcome intact for analysis and export.
        const line=outside.at(-1);
        if (line>runs.at(-1).endLine) all.at(-1).trailingFailureLine=line;
    }
    if (tail) all.at(-1).partial=true;
    return all;
}

export function metricIdentity(value) {
    return value ? value.quantity+' ['+value.unit+']' : '';
}
const clean=x=>String(x ?? '').replace(/[\r\n\t]+/g,' ');
export const metricNames=['energy','volume','pressure','moment','force','temperature'];
export function resultsDat(results,comparison) {
    const headings=['directory','file','engine','segment','mode','step','records',
        ...metricNames.flatMap(k=>[k,k+'_quantity',k+'_unit']),
        'SCF','SCF_failures','SCF_reports','optimization','stop_reason','termination','error_line','partial','note'];
    if(comparison)headings.push('plot_group','comparison_issues','comparison_quantity','pressure_source','pressure_GPa','atoms','composition',
        'condition_reference','reported_quantity','energy_basis','cell_abc_angles','convergence_conditions','condition_differences','condition_unverified');
    // The visible reference may be unchecked. Never export an excluded
    // source's identity; compare to the first exported row in that case.
    const ref=comparison && (results.includes(comparison.reference)?comparison.reference:results[0]);
    const reference=comparison?.entries.get(ref)?.conditions;
    const lines=['# Last recorded values per segment. Missing numbers are NaN. Compare matching quantities and units only.',
        headings.join('\t')];
    for (const r of results) {
        const row=[r.folder,r.name,r.engine,r.segment,r.mode,r.step ?? 'NaN',r.count ?? 0];
        for (const name of metricNames) {
            const m=r.metrics?.[name];
            row.push(m?.value ?? 'NaN',m?.quantity,m?.unit);
        }
        row.push(r.scf,r.scfFailures ?? '',r.scfReports ?? '',r.optimization,r.stop,
            r.error ? 'unread' : r.failed ? 'error' : r.ended ? 'end_marker' : 'no_end_marker',
            r.failureLine,r.partial ? 1 : 0,r.error || (r.outside ? 'error outside table at '+r.outside.join(',') :
                r.evaluations ? 'force evaluations only' : ''));
        if(comparison){
            const item=comparison.entries.get(r),c=item?.conditions;
            const review=c && reference && reviewConditions(c,reference);
            row.push(item?.group?.id || '-',item?.issues.join(',') || '-',item?.metric?.label,
                item?.p?.source,item?.p?.value??'NaN',r.atoms??'NaN',item?.formula,
                ref && [ref.folder,ref.name,'#'+ref.segment].join(' / '),c?.unit.raw,c?.basis.energy,c?.cell.shape,
                c && Object.entries(c.convergence).filter(([k,v])=>k!=='complete' && v!=null).map(([k,v])=>k+'='+v).join(';'),
                review?.differences.join(','),review?.missing.join(','));
        }
        lines.push(row.map(clean).join('\t'));
    }
    return lines.join('\n')+'\n';
}
