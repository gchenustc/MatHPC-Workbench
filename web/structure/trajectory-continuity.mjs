import {trajectoryClock,runBoundary} from './trajectory-clock.mjs';

// Numeric and textual forms of the same ID must address a single atom.
// Validate the whole frame before selecting sites, including the reference.
export function indexExplicitAtoms(frame,number,{indices=false}={}) {
    const result=new Map(),label=Number.isSafeInteger(number) ? '第 '+number+' 帧' : '当前帧';
    for (let i=0;i<frame.atoms.length;i++) {
        const atom=frame.atoms[i],id=atom.id;
        if (typeof id==='string' ? !id.trim() : !Number.isFinite(id))
            throw Error(label+'含有无效的原子 ID。请检查空值或非有限数值。');
        result.set(String(id),indices ? i : atom);
    }
    if (result.size!==frame.atoms.length) throw Error(label+'含有重复原子 ID。');
    return result;
}

function identityError(index) {
    if (Number.isSafeInteger(index))
        return Error('第 '+(index+1)+' 帧的原子标识不匹配。不能混用显式原子 ID 和行号，请分段选取或补齐 ID。');
    return Error('当前帧与参考帧不能混用显式原子 ID 和行号，请选择标识方式一致的参考帧。');
}

// Some readers sort by explicit ID but generate row IDs in file order when
// IDs are absent. Equal numbers, elements and even identical file-row order
// are not evidence that those two namespaces identify the same atom.
export function requireIdentityMode(explicit,frame,index) {
    if (Boolean(explicit)===Boolean(frame.explicitIds)) return;
    throw identityError(index);
}

// Active periodic axes define the distance metric. Compare the axes actually
// applied after source overrides, not the dimensions of a deforming cell.
export function periodicAxisGuard() {
    let first;
    return (axes,index)=>{
        first??=axes;
        if (axes.some((active,i)=>active!==first[i]))
            throw Error('第 '+(index+1)+' 帧的周期轴已变化。请分区间分析，或取消勾选“使用已知周期边界”以计算直接距离。');
    };
}

// The clock index can skip gaps. Check changes using adjusted frames so a
// deliberate axis override still applies. Only actual samples enter the stats.
export function* framesToCheck(start,end,step,checkAxes,segments=[]) {
  let next=start;
  if (checkAxes && step>1) {
    for (const run of segments) for (const index of run.periodicChanges??[]) {
      if (index<=start || index>end) continue;
      while (next<index) {yield next; next+=step;}
      if (index!==next) yield index;
    }
  }
  for (;next<=end;next+=step) yield next;
}

// Sampling changes the output density, not the continuity of the trajectory.
// LAMMPS indexes include resets and duplicate clocks, even at skipped frames.
// Without such an index, bound additional reads and never certify a wide gap.
export function continuityPlan({start,end,stride=1,segments=[]}) {
    const cuts=[];
    let covered=start, identityChange;
    for (const run of segments) {
        if (run.start>end || run.end<start) continue;
        if (run.start>start) cuts.push(run.start);
        if (stride>1) identityChange??=run.identityChanges?.find(i=>i>start && i<=end);
        if (!Array.isArray(run.continuityBreaks)) continue;
        if (run.start<=covered) covered=Math.max(covered,run.end+1);
        for (const index of run.continuityBreaks) if (index>start && index<=end) cuts.push(index);
    }
    const inspectGaps=stride>1 && covered<=end;
    if (inspectGaps && end-start-Math.ceil((end-start)/stride)>4096)
        throw Error('没有完整的运行段索引，额外核对超过 4096 帧。请缩小范围后重试。');

    const boundaries=new Set(cuts);
    let previous,cursor=0;
    function observe(frame,index,stamp=trajectoryClock(frame)) {
        // A sparse reader can jump over both a switch to row numbers and
        // the switch back. Report the actual first changed frame in the range.
        if (identityChange!==undefined && index>=identityChange) throw identityError(identityChange);
        const {step,raw,origin,style}=stamp;
        const row={index,step,raw,origin,style,sourceSegment:frame.segmentId??frame.segment};
        // Include a boundary between two samples even when neither endpoint
        // has a discontinuous timestamp. Indices are absolute, zero-based.
        const crossed=cuts[cursor]<=index;
        while (cuts[cursor]<=index) cursor++;
        const reason=previous && (crossed?'segment':runBoundary(previous,row,boundaries));
        if (previous && !reason) {
            // Retain only the last known comparable values, not any frame.
            row.style??=previous.style;
            if (!Number.isFinite(step)) row.step=previous.step;
            if (!Number.isFinite(raw)) {row.raw=previous.raw;row.origin=previous.origin;}
        }
        previous=row;
        return reason;
    }
    function requireContinuous(frame,index) {
        const stamp=trajectoryClock(frame);
        const reason=observe(frame,index,stamp);
        if (reason==='step') throw Error('第 '+(index+1)+' 帧没有递增的步号。请在同一运行段内计算位移。');
        if (reason) throw Error('第 '+(index+1)+' 帧出现运行段或时间断点。请在同一运行段内计算位移。');
        return stamp;
    }
    return {inspectGaps,observe,requireContinuous,firstBreak:cuts[0],identityChange};
}
