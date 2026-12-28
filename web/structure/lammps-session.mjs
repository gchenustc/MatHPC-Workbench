const key=(kind,server,path)=>'rdt.lammps.'+kind+'.'+JSON.stringify([server,path]);

export function readLammpsPreference(storage,kind,server,path) {
    try {return JSON.parse(storage.getItem(key(kind,server,path)));}
    catch {return null;}
}
export function saveLammpsPreference(storage,kind,server,path,value) {
    try {storage.setItem(key(kind,server,path),JSON.stringify(value));}
    catch { /* A view can still work when browser storage is unavailable. */ }
}

// A run's end can grow as a dump is appended. Its original ordinal, step,
// initial time and recorded units still identify the start of the run.
export function lammpsDumpRunKey(run) {
    return run && JSON.stringify([run.start,run.firstStep,run.firstTime,run.units]);
}

// Transfer only numeric clock evidence, never the backing thermo pages. Keep
// time gaps as NaN: a second step with no time still makes its sibling ambiguous.
const stride=3;
export function packLammpsClock(rows,first=-Infinity,last=Infinity) {
    if (first>last) return new Float64Array(0);
    const span=Number.isSafeInteger(first) && Number.isSafeInteger(last) ? last-first+1 : rows.length;
    let samples=new Float64Array(stride*Math.min(rows.length,span)),used=0;
    for (const {step,time,timeTolerance} of rows) {
        if (!Number.isSafeInteger(step) || step<first || step>last) continue;
        if (used===samples.length) {
            // Imported records can contain more than one reading per step.
            const next=new Float64Array(Math.min(stride*rows.length,2*used));
            next.set(samples);
            samples=next;
        }
        samples[used++]=step;
        samples[used++]=Number.isFinite(time) ? time : NaN;
        samples[used++]=Number.isFinite(timeTolerance) ? timeTolerance : 0;
    }
    return used===samples.length ? samples : samples.slice(0,used);
}

function duplicateSteps(samples) {
    // Parsed run segments are strictly increasing. Allocate sets only if
    // input is repeated or out of order, including custom column mappings.
    let i=stride;
    while (i<samples.length && samples[i]>samples[i-stride]) i+=stride;
    if (i>=samples.length) return null;
    const seen=new Set(),repeated=new Set();
    for (let j=0;j<samples.length;j+=stride) {
        const step=samples[j];
        if (seen.has(step)) repeated.add(step);
        seen.add(step);
    }
    return repeated;
}

export function verifiedLammpsClock(source,{runKey,rows,samples,units,trajectoryUnits},range) {
    const run=source.getLammpsSegments?.().find(run=>lammpsDumpRunKey(run)===runKey);
    if (!run || run.start>range.start || range.end>run.end || !units) return null;
    if (samples===undefined && Array.isArray(rows)) samples=packLammpsClock(rows);
    if (!(samples instanceof Float64Array) || samples.length%stride) return null;
    const times=new Map(), repeated=duplicateSteps(samples);
    for (let i=0;i<samples.length;i+=stride) {
        const step=samples[i],time=samples[i+1];
        if (!Number.isFinite(time) || !Number.isSafeInteger(step) || repeated?.has(step)) continue;
        const match=source.matchLammpsRecord(run.id,{step,time,timeTolerance:samples[i+2],units,trajectoryUnits});
        if (match.status!=='matched' || match.index<range.start || match.index>range.end) continue;
        times.set(match.index,time);
    }
    return {times,units,trajectoryUnits};
}
