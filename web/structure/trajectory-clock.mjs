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
export function trajectoryClock(frame,companionUnits) {
    // A quoted title can come from another calculation. An explicit ExtXYZ
    // timestamp takes precedence over any CP2K-like text preserved in it.
    if (!frame.lammps && finite(frame.timeFs))
        return {step:frame.step,raw:frame.timeFs,fs:frame.timeFs,origin:'ExtXYZ'};
    const header=!frame.lammps && /^i\s*=\s*(\d+)\s*,\s*time\s*=\s*([^,]*),\s*E\s*=/i.exec(frame.title?.trim()??'');
    const step=frame.step ?? (header ? Number(header[1]) : undefined);
    const raw=frame.time ?? (header ? titleTime(header[2]) : undefined);
    if (!frame.lammps) return {step,raw,fs:raw,origin:'CP2K'};
    const log=!finite(raw) && finite(frame.lammpsLogTime);
    const style=log ? frame.lammpsLogUnits : frame.sourceUnits ??
        (frame.units==='angstrom' ? undefined : companionUnits) ?? frame.lammpsTimeUnits;
    const clock=lammpsClock(style),time=log ? frame.lammpsLogTime : raw;
    return {step,raw:time,fs:clock?.unit==='fs' ? scaledTime(time,clock.factor) : undefined,
        origin:(log?'log:':'dump:')+style,style:clock ? style : undefined};
}

// Unit factors are powers of ten. Move the decimal point on the shortest
// round-tripping source value before rounding to a new floating point clock.
// This preserves e.g. 1000000000.0002 ps as 1000000000000.2 fs.
export function scaledTime(value,factor) {
    const product=value*factor;
    if (factor===1 || !finite(product) || !value || Number.isSafeInteger(value)&&Number.isSafeInteger(factor))
        return product;
    const shift=Math.round(Math.log10(factor));
    if (10**shift!==factor) return product;
    const [mantissa,exponent=0]=String(value).split('e');
    return Number(mantissa+'e'+(+exponent+shift));
}

// Network exports need the explicit CP2K energy header as well as the matching
// step. Use this same clock when checking frames that will not be sampled.
export function networkMetadata(frame){
    const slim={};
    if(frame.lammps){
        const c=lammpsClock(frame.sourceUnits??frame.lammpsTimeUnits);
        if(c && Number.isFinite(frame.time)){slim.time=scaledTime(frame.time,c.factor);slim.timeUnit=c.unit;}
        return slim;
    }
    // An ExtXYZ title can quote a CP2K result for an entirely different run.
    if(Number.isFinite(frame.timeFs))return {time:frame.timeFs,timeUnit:'fs'};
    const meta=/^\s*i\s*=\s*(\d+)\s*,\s*(?:time\s*=\s*([-\d+.eEdD]+)\s*,\s*)?E\s*=\s*([-\d+.eEdD]+)\s*$/i.exec(frame.title||'');
    const asNumber=x=>Number(String(x).replace(/[dD]/,'e'));
    const header=meta && Number(meta[1])===frame.step;
    if(header || Number.isFinite(frame.energy)){
        const time=header?asNumber(meta[2]):frame.time,energy=header?asNumber(meta[3]):frame.energy;
        if(Number.isFinite(time)){slim.time=time;slim.timeUnit='fs';}
        if(Number.isFinite(energy))slim.cp2kEnergy=energy;
    }
    return slim;
}

// XYZ validation has already visited each header. Keep just the transitions
// needed by a sparse network scan, never titles, atoms or per-frame boxes.
export function createNetworkIndex(){
    const boundary=scanRunBoundaries([],0,Infinity);
    const changes={continuityBreaks:[],identityChanges:[],periodicChanges:[],unitChanges:[]};
    let count=0,previous,usable=true;
    function append(meta,explicitIds){
        const index=count++;
        // LAMMPS XYZ can be reinterpreted by its native-unit controls.
        if(meta.lammps)usable=false;
        if(!usable)return;
        const reason=boundary({index,step:meta.step,raw:networkMetadata(meta).time},'file');
        if(index && reason)changes.continuityBreaks.push(index);
        const axes=meta.cell ? meta.pbc.map(Number).join('') : '';
        const {units,sourceUnits}=meta;
        if(previous){
            if(axes!==previous.axes)changes.periodicChanges.push(index);
            if(explicitIds!==previous.explicitIds)changes.identityChanges.push(index);
            if(units!==previous.units || sourceUnits!==previous.sourceUnits)changes.unitChanges.push(index);
        }
        previous={axes,explicitIds,units,sourceUnits};
    }
    function snapshot(){
        if(!usable || !count)return ()=>[];
        // Freeze the published prefix without copying a growing list at
        // every progress callback. Each reader receives its own arrays.
        const end=count-1,limits=Object.entries(changes).map(([key,list])=>[key,list.length]);
        return ()=>[{start:0,end,...Object.fromEntries(limits.map(([key,n])=>[key,changes[key].slice(0,n)]))}];
    }
    return {append,snapshot};
}

// Only retain the scalar evidence needed for matching. In particular an XYZ
// title can be very large and may include other, entirely unrelated metadata.
export function clockRecord(frame) {
    if (frame.lammps) {
        const {step,time,sourceUnits,units}=frame;
        const record={step,time,sourceUnits,units,lammps:true};
        if (frame.lammpsTimeUnits!=null) record.lammpsTimeUnits=frame.lammpsTimeUnits;
        if (finite(frame.lammpsLogTime)) {
            record.lammpsLogTime=frame.lammpsLogTime;
            record.lammpsLogUnits=frame.lammpsLogUnits;
        }
        return record;
    }
    if (finite(frame.timeFs)) return {step:frame.step,timeFs:frame.timeFs};
    const {step,raw}=trajectoryClock(frame);
    return {step,time:raw};
}

export const clockPageSize=256;
export function readClockRange(source,start,length) {
    if (!Number.isSafeInteger(start) || start<0 || !Number.isSafeInteger(length) ||
        length<1 || length>clockPageSize || start+length>source.count)
        throw RangeError('Invalid trajectory clock range.');
    if (!source.clockAt) return null;
    return Array.from({length},(_,i)=>source.clockAt(start+i));
}

export function runBoundary(previous,row,boundaries) {
    if (!previous) return 'range';
    if (boundaries.has(row.index)||row.sourceSegment!==previous.sourceSegment) return 'segment';
    // Both real and metal use Å. Equal coordinate units do not make their
    // clocks comparable, even if an ordinal plot hides the original time.
    if (previous.style && row.style && previous.style!==row.style) return 'segment';
    if (finite(row.step)&&finite(previous.step)&&row.step<=previous.step) return 'step';
    if (row.time<=previous.time || finite(row.raw)&&finite(previous.raw)&&row.raw<=previous.raw) return 'time';
    return null;
}

// Track evidence separately from the result rows. A missing field is not a
// timestamp or an inferred step, but cannot hide a later reset either.
export function scanRunBoundaries(segments,start,end,{stepClock=false}={}) {
    const starts=new Set(),repeats=new Set();
    for (const run of segments) {
        if (run.start>end || run.end<start) continue;
        starts.add(run.start);
        for (const i of run.continuityBreaks??[]) if (i>start&&i<=end) repeats.add(i);
    }
    let previous;
    return ({index,sourceSegment,step,time,raw,style},origin)=>{
        // A derived absolute time can round onto the previous one even
        // though the source steps differ. Raw time is still checked.
        const next={index,sourceSegment,step,time:stepClock?undefined:time,raw,style,origin};
        if (previous && finite(raw) && origin!==previous.origin) previous.raw=undefined;
        const reset=runBoundary(previous,next,starts) ?? (repeats.has(index)?'time':null);
        if (!reset) {
            next.style??=previous.style;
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

// A manual clock's origin can be millions of steps before the selection.
// Scale the difference between raw steps, never two rounded absolute times.
export function sampleInterval(start,end,dt) {
    return dt===undefined ? clockInterval(start.time,end.time) : scaledTime(end.step-start.step,dt);
}

export function sustainedSince(start,end,dwell,dt) {
    return dt===undefined ? reachedDwell(start.time,end.time,dwell) :
        reachedDwell(0,sampleInterval(start,end,dt),dwell);
}

// Keep the ordinary absolute axis whenever it can distinguish each frame.
// At the precision limit, rebase within each run instead of inventing a
// restart or letting two different observations share a plot coordinate.
export function stepTimeAxis(rows,dt) {
    function unresolved(row,i) {
        if (!i || row.breakBefore) return false;
        const previous=rows[i-1];
        if (row.time<=previous.time) return true;
        const size=Math.max(Math.abs(previous.time),Math.abs(row.time));
        // Near the safe-integer limit even distinct products may be only
        // one float apart, e.g. an apparent 0.125 fs for a 0.1 fs step.
        if (size<2**52*dt) return false;
        return 2**(Math.floor(Math.log2(size))-52)>sampleInterval(previous,row,dt);
    }
    if (dt===undefined || !rows.some(unresolved)) return 'absolute';
    let first;
    for (const [i,row] of rows.entries()) {
        if (!i || row.breakBefore) first=row;
        row.time=sampleInterval(first,row,dt);
        if (!finite(row.time) || unresolved(row,i)) return 'ambiguous';
    }
    return 'elapsed';
}
