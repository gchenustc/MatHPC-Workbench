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

export function reachedDwell(start,end,dwell) {
    // Decimal clocks such as 0.3 - 0.2 round just below 0.1. Allow a few
    // clock ULPs, never a material fraction of the requested dwell.
    const slack=Math.min(dwell*1e-9,4*Number.EPSILON*Math.max(Math.abs(start),Math.abs(end),dwell));
    return dwell-(end-start)<=slack;
}
