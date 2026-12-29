// Optional sidecar: no copying arbitrary source objects, paths, titles or labels.
import {referenceValues} from './plot-energy-reference.mjs';
const engines = new Set(['lammps','vasp','cp2k','multiwfn']);
const basis = new Set(['step','time','record','frame','energy','distance','frequency','angle','position','lag']);
const refs = new Set(['fermi','vacuum','reported-zero','absolute','initial']);
const keys = new Set(['step','time','temp','pe','ke','etotal','press','vol','index','frequency','energy','dos','distance','rdf','msd','coordination','unknown']);
const units = new Set(['step','count','K','fs','ps','ns','s','Å','Å²','Å^2','eV','eV/atom','kcal/mol','kcal/mol/atom','Hartree','Hartree/atom','Ha','Ry','bar','kbar','atm','Pa','kPa','MPa','GPa','THz','cm^-1','dimensionless','τ','ε','ε/atom','ε/kB']);
const kinds = new Set(['dat','figure','svg','pdf','png','zip']);
const safeInt = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
const finite = n => Number.isFinite(n) ? n : null;
const allowed = (list, value) => list.has(value) ? value : null;
const range = s => s && Number.isFinite(s.min) && Number.isFinite(s.max) && s.min <= s.max
    ? {min:s.min,max:s.max} : null;

export function exportProvenanceJSON({engine,kind,fields,reference,selection,filters,source}={}) {
    const checksum = typeof source?.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(source.sha256) ? source.sha256.toLowerCase() : null;
    const axis=axis=>axis ? {basis:allowed(basis,axis.basis),range:range(axis.range),unit:allowed(units,axis.unit),
        ...(['linear','log10'].includes(axis.scale)?{scale:axis.scale}:{}),
        ...(typeof axis.reverse==='boolean'?{reverse:axis.reverse}:{})} : null;
    const numbered = selection ? {segment:safeInt(selection.segment),rowCount:safeInt(selection.rowCount),
        frameRange:range(selection.frameRange),stepRange:range(selection.stepRange),firstLine:safeInt(selection.firstLine),
        lastLine:safeInt(selection.lastLine)} : null;
    const axes=filters?.seriesAxes;
    const entries=filters?.energyReferences;
    const energyReferences=Array.isArray(entries)&&entries.length<=64&&entries.length===filters.visibleSeries?
        Array.from(entries,referenceValues):[];
    const dual=!!filters?.yRight&&Array.isArray(axes)&&axes.length===filters.visibleSeries&&axes.length<=64&&
        axes.includes('right')&&Array.from(axes).every(side=>side==='left'||side==='right');
    const out = {
        format:'MatHPC Analysis Provenance',version:1,
        engine:allowed(engines,engine),kind:allowed(kinds,kind),
        source:checksum || safeInt(source?.sizeBytes)!==null ? {sha256:checksum,sizeBytes:safeInt(source?.sizeBytes)} : null,
        fields:Array.isArray(fields) ? fields.slice(0,64).map(f=>({key:allowed(keys,f?.key),unit:allowed(units,f?.unit)})) : [],
        reference:refs.has(reference?.kind) ? {kind:reference.kind,value:finite(reference.value),unit:allowed(units,reference.unit)} : null,
        selection:numbered,
        filters:filters ? {x:axis(filters.x),y:axis(filters.y),visibleSeries:safeInt(filters.visibleSeries),
            ...(dual?{yRight:axis(filters.yRight),seriesAxes:[...axes]}:{}),
            ...(energyReferences.some(Boolean)?{energyUnit:'eV',energyReferences}:{}),
            columns:['all','plotted'].includes(filters.columns) ? filters.columns : null} : null
    };
    return JSON.stringify(out,null,2)+'\n';
}
