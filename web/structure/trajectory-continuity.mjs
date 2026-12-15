import {trajectoryClock,runBoundary} from './trajectory-clock.mjs';

// Some readers sort by explicit ID but generate row IDs in file order when
// IDs are absent. Equal numbers, elements and even identical file-row order
// are not evidence that those two namespaces identify the same atom.
export function requireIdentityMode(explicit,frame,index) {
    if (Boolean(explicit)===Boolean(frame.explicitIds)) return;
    if (Number.isSafeInteger(index))
        throw Error('第 '+(index+1)+' 帧的原子标识不匹配。不能混用显式原子 ID 和行号，请分段选取或补齐 ID。');
    throw Error('当前帧与参考帧不能混用显式原子 ID 和行号，请选择标识方式一致的参考帧。');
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

// Sampling changes the output density, not the continuity of the trajectory.
// LAMMPS indexes include resets and duplicate clocks, even at skipped frames.
// Without such an index, bound additional reads and never certify a wide gap.
export function continuityPlan({start,end,stride=1,segments=[]}) {
    const cuts=[];
    let covered=start;
    for (const run of segments) {
        if (run.start>end || run.end<start) continue;
        if (run.start>start) cuts.push(run.start);
        if (!Array.isArray(run.continuityBreaks)) continue;
        if (run.start<=covered) covered=Math.max(covered,run.end+1);
        for (const index of run.continuityBreaks) if (index>start && index<=end) cuts.push(index);
    }
    const inspectGaps=stride>1 && covered<=end;
    if (inspectGaps && end-start-Math.ceil((end-start)/stride)>4096)
        throw Error('没有完整的运行段索引，额外核对超过 4096 帧。请缩小范围后重试。');

    const boundaries=new Set(cuts);
    let previous,cursor=0;
    function observe(frame,index) {
        const {step,raw,origin}=trajectoryClock(frame);
        const row={index,step,raw,origin,sourceSegment:frame.segmentId??frame.segment};
        // Include a boundary between two samples even when neither endpoint
        // has a discontinuous timestamp. Indices are absolute, zero-based.
        const crossed=cuts[cursor]<=index;
        while (cuts[cursor]<=index) cursor++;
        const reason=previous && (crossed?'segment':runBoundary(previous,row,boundaries));
        if (previous && !reason) {
            // Retain only the last known comparable values, not any frame.
            if (!Number.isFinite(step)) row.step=previous.step;
            if (!Number.isFinite(raw) && origin===previous.origin) row.raw=previous.raw;
        }
        previous=row;
        return reason;
    }
    function requireContinuous(frame,index) {
        const reason=observe(frame,index);
        if (reason==='step') throw Error('第 '+(index+1)+' 帧没有递增的步号。请在同一运行段内计算位移。');
        if (reason) throw Error('第 '+(index+1)+' 帧出现运行段或时间断点。请在同一运行段内计算位移。');
    }
    return {inspectGaps,observe,requireContinuous};
}
