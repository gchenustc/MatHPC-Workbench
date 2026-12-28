// A source is an immutable index snapshot. A retry, append or new open publishes
// another source even when its count is unchanged. Never cache frame coordinates.
const snapshots = new WeakMap();
const maxRuns = 64;
// OUTCAR linkage rejects >24 candidates. Return the extra match as its sentinel.
const candidateLimit = 25;

function stepIndex(source) {
    if (!source.stepAt) return null;
    const cached = snapshots.get(source);
    if (cached?.count === source.count) return cached.index;
    const runs = [];
    let min = Infinity, max = -Infinity, run, previous;
    for (let i=0; i<source.count; i++) {
        const step = source.stepAt(i);
        if (!Number.isSafeInteger(step)) { run=undefined;continue; }
        if (!run || step<previous) {
            // Cap metadata on shuffled trajectories. Scan them in file order.
            if (runs.length===maxRuns) {
                snapshots.set(source,{count:source.count,index:null});
                return null;
            }
            run={start:i,end:i+1};
            runs.push(run);
        } else run.end=i+1;
        min=Math.min(min,step);
        max=Math.max(max,step);
        previous=step;
    }
    const index={runs,min,max};
    snapshots.set(source,{count:source.count,index});
    return index;
}

// First index in [start,end) satisfying the monotone predicate, or end.
function first(source,start,end,accept) {
    while (start<end) {
        const mid=start+Math.floor((end-start)/2);
        if (accept(source.stepAt(mid))) end=mid;
        else start=mid+1;
    }
    return start;
}

export async function nearestStep(source,target) {
    if (!Number.isFinite(target)) throw Error('对比步号无效。');
    const index=stepIndex(source);
    let best=null, distance=Infinity;
    if (!index) {
        let min=Infinity, max=-Infinity;
        for (let i=0; i<source.count; i++) {
            const step=source.stepAt ? source.stepAt(i) : (await source.getFrame(i)).step;
            if (!Number.isSafeInteger(step)) continue;
            min=Math.min(min,step);max=Math.max(max,step);
            const gap=Math.abs(step-target);
            if (gap<distance) { best={index:i,step};distance=gap; }
        }
        return best && {...best,min,max};
    }
    for (const {start,end} of index.runs) {
        const right=first(source,start,end,step=>step>=target);
        const leftGap=right>start ? target-source.stepAt(right-1) : Infinity;
        const rightGap=right<end ? source.stepAt(right)-target : Infinity;
        const gap=Math.min(leftGap,rightGap);
        if (gap>=distance) continue;
        // File-order tie breaking also applies to a repeated predecessor, and
        // to distinct steps whose floating-point differences round identically.
        const at=leftGap<=rightGap ? first(source,start,right,step=>target-step<=gap) : right;
        best={index:at,step:source.stepAt(at)};
        distance=gap;
        if (!distance) break;
    }
    return best && {...best,min:index.min,max:index.max};
}

export function stepCandidates(source,steps) {
    const wanted=new Set(steps), result=[];
    if (!wanted.size) return result;
    const index=wanted.size<=candidateLimit && [...wanted].every(Number.isSafeInteger) && stepIndex(source);
    if (!index) {
        for (let i=0; i<source.count; i++) {
            const step=source.stepAt(i);
            if (wanted.has(step)) result.push({index:i,step});
            if (result.length===candidateLimit) break;
        }
        return result;
    }
    const sorted=[...wanted].sort((a,b)=>a-b);
    for (const {start,end} of index.runs) {
        for (const target of sorted) {
            let i=first(source,start,end,step=>step>=target);
            while (i<end && source.stepAt(i)===target) {
                result.push({index:i,step:source.stepAt(i)});
                if (result.length===candidateLimit) return result;
                i++;
            }
        }
    }
    return result;
}

export async function batchOrdinals(source,{start,end,stride}) {
    if (![start,end,stride].every(Number.isSafeInteger) || end<start || stride<1)
        throw Error('请输入有效的步号范围和帧间隔。');
    const index=stepIndex(source), result=[];
    let matches=0;
    if (!index) {
        for (let i=0; i<source.count; i++) {
            const step=source.stepAt ? source.stepAt(i) : (await source.getFrame(i)).step;
            if (Number.isSafeInteger(step) && step>=start && step<=end && matches++%stride===0) result.push(i);
        }
        return result;
    }
    for (const run of index.runs) {
        const from=first(source,run.start,run.end,step=>step>=start);
        const to=first(source,from,run.end,step=>step>end);
        // Stride counts all selected frames, including duplicates across restarts.
        const skip=matches%stride ? stride-matches%stride : 0;
        for (let i=from+skip; i<to; i+=stride) result.push(i);
        matches+=to-from;
    }
    return result;
}
