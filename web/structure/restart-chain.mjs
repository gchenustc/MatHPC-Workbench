// Read-only preview of ONE reported log channel. Never offset counters,
// interpolate gaps, merge trajectories or use a segment end as job completion.
import {comparisonMetric,fullFormula,reportedSettings} from './case-comparability.mjs';
export const chainLimit={segments:64,points:200000};
export function chainAllowed(rows){
    return rows.length>=2 && rows.length<=chainLimit.segments &&
        rows.reduce((sum,r)=>sum+(r.count||0),0)<=chainLimit.points;
}

export function restartChain(rows,key){
    if(!chainAllowed(rows))return {blocked:true,segments:[],points:[],limit:true};
    const segments=[],points=[],seen=new Map(),settings=new Map(),intervals=new Map();
    const first=rows[0],metric=first.metrics?.[key];
    // Use only explicitly logged physical time. VASP's curve clock is
    // reconstructed relative to each run and cannot align two restarts.
    const hasTime=first.engine!=='VASP' && rows.some(r=>r.curve?.reportedTime || r.curve?.locator?.times?.some(Number.isFinite));
    const issue=(info,code,at)=>{
        if(!info.issues.includes(code))info.issues.push(code);
        if(at!=null)info.at??=at;
    };
    for(const [j,r] of rows.entries()){
        const info={source:r,issues:[],kept:0,overlap:0,gaps:[],index:j};
        segments.push(info);
        const c=r.curve,m=r.metrics?.[key],times=hasTime?c?.locator?.times:null;
        if(hasTime && (!c?.timeUnit || c.timeUnit!==first.curve?.timeUnit || times?.length!==r.count))issue(info,'time');
        if(r.failed || r.error || r.partial || r.pending || r.conflictingHeader || r.outside?.length ||
            r.unpaired || r.evaluations || r.scf==='unconverged' || r.scf==='limit')issue(info,'record');
        if(!comparisonMetric(r,key) || !metric || m?.quantity!==metric.quantity || m?.unit!==metric.unit ||
            r.engine!==first.engine || r.mode!==first.mode || !r.mode || r.mode==='unknown')issue(info,'basis');
        if(r.atomCountConflict)issue(info,'atoms');
        // Compare every known calculation setting used by the plot groups.
        // Legacy logs with absent settings can still be reviewed manually.
        const conditions={atoms:r.atoms,composition:fullFormula(r.phaseData?.species || r.species,r.atoms),
            version:r.version,normalization:r.normalization,cutoff:r.cutoff,relativeCutoff:r.relativeCutoff,
            ...reportedSettings(r)};
        for(const [name,value] of Object.entries(conditions)){
            if(value==null)continue;
            if(!settings.has(name))settings.set(name,value);
            if(settings.get(name)!==value)issue(info,'basis');
        }
        if(!c?.byStep || !r.count || c.x.length!==r.count || c.y.length!==r.count ||
            c.x[0]!==r.firstStep || c.x.at(-1)!==r.step || (c.name && c.name!==key)){
            issue(info,'missing');continue;
        }
        // Validate the entire segment before comparing its prefix against the
        // retained suffix. A start inside the chain is not enough for a match.
        for(let i=0;i<c.x.length;i++){
            const x=c.x[i],delta=x-c.x[i-1];
            if(!Number.isSafeInteger(x) || !Number.isFinite(c.y[i])){issue(info,'missing',x);break;}
            if(i && (!Number.isSafeInteger(delta) || delta<=0)){issue(info,'reset',x);break;}
            if(hasTime && (!Number.isFinite(times?.[i]) || (i && times[i]<=times[i-1]))){issue(info,'time',x);break;}
            if(i)intervals.set(delta,(intervals.get(delta)||0)+1);
        }
        if(info.issues.length)continue;
        let offset=0;
        const last=points.at(-1);
        if(last && c.x[0]<=last.step){
            const position=seen.get(c.x[0]);
            if(position===undefined){issue(info,'reset',c.x[0]);continue;}
            offset=points.length-position;
            if(offset>r.count || r.step<=last.step && c.x[0]!==last.step){
                issue(info,'replay',c.x[0]);continue;
            }
            for(let i=0;i<offset;i++){
                const old=points[position+i];
                if(hasTime && old.time!==times[i]){issue(info,'time',c.x[i]);break;}
                if(old.step!==c.x[i] || old.value!==c.y[i]){
                    issue(info,'conflict',c.x[i]);break;
                }
            }
            if(info.issues.length)continue;
            if(offset===r.count){issue(info,'replay',c.x[0]);continue;}
        }
        if(hasTime && last && times[offset]<=last.time){issue(info,'time',c.x[offset]);continue;}
        info.overlap=offset;
        for(let i=offset;i<c.x.length;i++){
            const step=c.x[i],value=c.y[i];
            seen.set(step,points.length);
            points.push({step,value,time:times?.[i],index:j,record:i+1,gap:!!c.gaps?.[i]});info.kept++;
        }
    }
    const blocked=segments.some(s=>s.issues.length);
    // Infer only from within-run spacing, not from a seam. Tied modes are
    // ambiguous. Preserve every irregular interval as a break in the DAT.
    const ranked=[...intervals].sort((a,b)=>b[1]-a[1]);
    const stride=ranked[0]?.[1]!==ranked[1]?.[1]?ranked[0][0]:undefined;
    if(!blocked)for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i],delta=b.step-a.step;
        if(!Number.isSafeInteger(delta)){issue(segments[b.index],'reset',b.step);continue;}
        if(b.gap || (stride?delta!==stride:a.index!==b.index || intervals.size>1)){
            b.gap=true;segments[b.index].gaps.push([a.step,b.step]);
        }
    }
    return {segments,blocked:blocked || segments.some(s=>s.issues.length),points,stride,metric};
}

export function chainDat(plan,confirmed){
    if(!plan || plan.blocked || confirmed!==true)throw Error('Review the restart chain first.');
    const lines=['# Log projection only. No offsets or interpolation. Not evidence of convergence or job completion.',
        '# '+plan.metric.quantity+' ['+plan.metric.unit+']; inferred within-segment stride: '+(plan.stride??'unknown')];
    for(const {source:r,index,overlap} of plan.segments){
        const name=[r.label,r.name].filter(Boolean).join('/').replace(/[\r\n\t]/g,' ');
        lines.push('# '+(index+1)+' '+name+' run='+r.segment+' overlap_skipped='+overlap+' end_marker='+Number(!!r.ended));
    }
    lines.push('step\tvalue\tsegment\trecord\tbreak_before');
    for(const p of plan.points)lines.push([p.step,p.value,p.index+1,p.record,Number(p.gap)].join('\t'));
    return lines.join('\n')+'\n';
}
