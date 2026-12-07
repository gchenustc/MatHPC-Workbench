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

export function verifiedLammpsClock(source,{runKey,rows,units,trajectoryUnits},range) {
    const run=source.getLammpsSegments?.().find(run=>lammpsDumpRunKey(run)===runKey);
    if (!run || run.start>range.start || range.end>run.end || !units ||
        !Array.isArray(rows)) return null;
    const times=new Map(), repeated=new Set(), seen=new Set();
    for (const row of rows) {
        if (!Number.isFinite(row.time) || !Number.isSafeInteger(row.step)) continue;
        if (seen.has(row.step)) repeated.add(row.step);
        seen.add(row.step);
    }
    for (const row of rows) {
        if (!Number.isFinite(row.time) || !Number.isSafeInteger(row.step) || repeated.has(row.step)) continue;
        const match=source.matchLammpsRecord(run.id,{...row,units,trajectoryUnits});
        if (match.status!=='matched' || match.index<range.start || match.index>range.end) continue;
        times.set(match.index,row.time);
    }
    return {times,units,trajectoryUnits};
}
