// The displayed x axis is not proof of continuity. Both event and shell
// scans check the original source clocks, even while plotting frame numbers.
import {lammpsClock} from './lammps-timeline.mjs';

const finite=Number.isFinite;
const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[dDeE][+-]?\d+)?$/;

function titleTime(field) {
    const value=field.trim();
    // Number('   ') is 0 and Number('0x10') is 16, neither is a CP2K time.
    if (!decimal.test(value)) return;
    const time=Number(value.replace(/[dD]/,'e'));
    if (finite(time)) return time;
}

// CP2K XYZ writes fs in an i=..., time=..., E=... comment. PDB supplies
// the same observation via its parser. Never infer time from an arbitrary title.
export function trajectoryClock(frame) {
    const header=!frame.lammps && /^i\s*=\s*(\d+)\s*,\s*time\s*=\s*([^,]*),\s*E\s*=/i.exec(frame.title?.trim()??'');
    const step=frame.step ?? (header ? Number(header[1]) : undefined);
    const raw=frame.time ?? (header ? titleTime(header[2]) : undefined);
    if (!frame.lammps) return {step,raw,fs:raw,origin:'CP2K'};
    const log=!finite(raw) && finite(frame.lammpsLogTime);
    const style=log ? frame.lammpsLogUnits : frame.sourceUnits ?? frame.lammpsTimeUnits;
    const clock=lammpsClock(style),time=log ? frame.lammpsLogTime : raw;
    return {step,raw:time,fs:clock?.unit==='fs' ? time*clock.factor : undefined,origin:(log?'log:':'dump:')+style};
}

export function runBoundary(previous,row,boundaries) {
    if (!previous) return 'range';
    if (boundaries.has(row.index)||row.sourceSegment!==previous.sourceSegment) return 'segment';
    if (finite(row.step)&&finite(previous.step)&&row.step<=previous.step) return 'step';
    if (row.time<=previous.time || finite(row.raw)&&finite(previous.raw)&&row.raw<=previous.raw) return 'time';
    return null;
}

// Track evidence separately from the result rows. A missing field is not a
// timestamp or an inferred step, but cannot hide a later reset either.
export function scanRunBoundaries(segments,start,end) {
    const starts=new Set(),repeats=new Set();
    for (const run of segments) {
        if (run.start>end || run.end<start) continue;
        starts.add(run.start);
        for (const i of run.continuityBreaks??[]) if (i>start&&i<=end) repeats.add(i);
    }
    let previous;
    return ({index,sourceSegment,step,time,raw},origin)=>{
        const next={index,sourceSegment,step,time,raw,origin};
        if (previous && finite(raw) && origin!==previous.origin) previous.raw=undefined;
        const reset=runBoundary(previous,next,starts) ?? (repeats.has(index)?'time':null);
        if (!reset) {
            if (!finite(step)) next.step=previous.step;
            if (!finite(raw)) {next.raw=previous.raw;next.origin=previous.origin;}
        }
        previous=next;
        return reset;
    };
}

// Subtract nearby decimal timestamps on a shared grid only when BOTH
// round-trip. This keeps 100.2 − 100.1 at 0.1 fs without widening any
// matching window or erasing a real high-precision difference.
export function clockInterval(start,end) {
    const delta=end-start,size=Math.max(Math.abs(start),Math.abs(end));
    if (!finite(delta) || !delta || Math.abs(delta)*8>=size) return delta;
    const scale=10**(14-Math.floor(Math.log10(size)));
    const a=Math.round(start*scale),b=Math.round(end*scale);
    return Number.isSafeInteger(b-a) && a/scale===start && b/scale===end ? (b-a)/scale : delta;
}

export function reachedDwell(start,end,dwell) {
    // Decimal clocks such as 0.3 - 0.2 round just below 0.1. Allow a few
    // clock ULPs, never a material fraction of the requested dwell.
    const slack=Math.min(dwell*1e-9,4*Number.EPSILON*Math.max(Math.abs(start),Math.abs(end),dwell));
    return dwell-clockInterval(start,end)<=slack;
}
