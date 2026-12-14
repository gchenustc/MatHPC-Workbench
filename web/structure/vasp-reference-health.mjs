// A failed refresh is not a successful measurement. Keep the previous
// reference for manual recovery only; never persist the user's acceptance.
export function afterReferenceRead(previous,value) {
    if(!value.error||!Number.isFinite(previous?.offset))return value;
    // Do not pin the prior DOS or structure arrays in memory after a reload.
    const {path,source,offset,kind,note}=previous;
    return {path,source,offset,kind,note,stale:true,accepted:false,refreshError:value.error};
}

export function usableReference(ref) {
    return Number.isFinite(ref?.offset)&&(!ref.stale||ref.accepted) ? ref : undefined;
}

export function referenceReport(groups,get,english=false,requested) {
    // The panel covers all loaded files; figure/export warnings cover only
    // the requested inputs (including those excluded for a failed read).
    const entries=groups.flatMap(group=>{
        const paths=requested?group.paths.filter(path=>requested.has(path)):group.paths;
        if(!paths.length)return [];
        const ref=get(group.key);
        const state=ref?.stale ? ref.accepted?'stale_accepted':'stale_excluded' :
            Number.isFinite(ref?.offset)?'ready':ref?.error?'failed':'missing';
        return [{state,paths,offset:ref?.offset,source:ref?.source}];
    });
    const ready=entries.filter(e=>e.state==='ready').length;
    const stale=entries.filter(e=>e.state.startsWith('stale')).length;
    const accepted=entries.filter(e=>e.state==='stale_accepted').length;
    const missing=entries.length-ready-stale;
    const excluded=missing+stale-accepted;
    const caption=english
        ? 'Ready: '+ready+' · Previous: '+stale+' ('+accepted+' accepted) · Missing: '+missing+' · Excluded: '+excluded
        : '就绪 '+ready+' · 旧值 '+stale+'（已确认 '+accepted+'）· 缺失 '+missing+' · 未使用 '+excluded;
    return {ready,stale,accepted,missing,excluded,entries,caption};
}

const clean=value=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ');
export function referenceComments(model) {
    const rows=model.referenceReport?.entries;
    if(!rows)return [];
    return rows.map(r=>'# case_reference_status='+r.state+'; inputs='+r.paths.map(clean).join(' | ')+
        '; offset_eV='+(Number.isFinite(r.offset)?r.offset:'NA')+'; source='+clean(r.source));
}

// A short warning is drawn in every image format, even when SVG metadata
// will be lost by rasterisation. The full reference table stays in the SVG.
export function referenceWarning(model,english=false) {
    const report=model.referenceReport;
    if(!report?.accepted&&!report?.excluded)return '';
    return english ? '[Previous: '+report.accepted+' · Excluded: '+report.excluded+'] ' :
        '【使用旧值 '+report.accepted+' · 未使用 '+report.excluded+'】';
}
