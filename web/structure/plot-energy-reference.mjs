// A record describes values already plotted in eV. Reopening a figure must
// never apply the offset a second time, or look up the original file.
export function plottedReference(name,axis,{mode,shift},headerEF){
    const file=String(name??'').split(/[\\/]/).at(-1)
        .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim().replace(/^[A-Za-z]:/,'').trim();
    if(!file||file==='.'||file==='..'||file.length>512)return;
    return {file,axis,mode,shift,...(Number.isFinite(headerEF)?{headerEF}:{})};
}

// Projection records have no free-form header text or directory names.
function projectionValues(p){
    if(!p||typeof p!=='object'||Array.isArray(p))return null;
    const {sigma,iteration,headerLine,spin,fileSpin,projection}=p;
    if(!Number.isFinite(sigma)||sigma<=0||!Number.isSafeInteger(iteration)||iteration<0||
        !Number.isSafeInteger(headerLine)||headerLine<1||!['','ALPHA','BETA','NONE'].includes(spin)||
        !['','ALPHA','BETA'].includes(fileSpin)||typeof projection!=='string'||
        !/^(?:all|shell:[a-zA-Z]|column:[1-9]\d{0,6})$/.test(projection))return null;
    return {sigma,iteration,headerLine,spin,fileSpin,projection};
}

// A stand-alone provenance record includes only typed fields. In particular
// it must not include the file name retained by an editable chart.
export function referenceValues(r){
    if(!r||typeof r!=='object'||Array.isArray(r))return null;
    const {axis,mode,shift,headerEF}=r;
    if(!['x','y'].includes(axis)||!['absolute','relative','unknown','unshifted'].includes(mode)||
        !Number.isFinite(shift)||mode!=='absolute'&&shift!==0||
        mode==='unshifted'&&!Number.isFinite(headerEF)||
        headerEF!==undefined&&(!['relative','unshifted'].includes(mode)||!Number.isFinite(headerEF)))return null;
    const pdos=projectionValues(r.pdos);
    if(r.pdos!==undefined&&(!pdos||axis!=='x'||!['absolute','unshifted'].includes(mode)))return null;
    return {axis,mode,shift,...(headerEF!==undefined?{headerEF}:{}),...(pdos?{pdos}:{})};
}

export function archiveReference(c){
    const r=c.energyReference;
    if(r===undefined)return {};
    const values=referenceValues(r);
    if(!values||typeof r.file!=='string'||(values.axis==='x'?c.xUnit:c.unit)!=='eV'||
        plottedReference(r.file,values.axis,values)?.file!==r.file)throw Error('packageInvalid');
    return {energyReference:{file:r.file,...values}};
}
