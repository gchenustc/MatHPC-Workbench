import {compareWorkingCopy} from './comparison.mjs';
import {knownPeriodicAxes} from './geometry-edit.mjs';
import {dot,cross,norm} from './visual/bonds.mjs';

const clean=s=>String(s ?? '-').replace(/[\t\r\n]/g,' ');
const flags=a=>a ? [0,1,2].map(k=>a.movable?.[k]===false ? 'F' : 'T').join('') : undefined;
const vector=v=>v?.join('\t') || 'NaN\tNaN\tNaN';
const different=(a,b)=>a?.length!==b?.length || !!a?.some((v,i)=>Math.abs(v-b[i])>1e-9);
function cell(frame) {
    return {vectors:frame.cell,origin:frame.origin ?? [0,0,0],
        lengths:frame.cell?.map(norm),
        volume:frame.cell && Math.abs(dot(frame.cell[0],cross(frame.cell[1],frame.cell[2]))),
        pbc:[0,1,2].map(k=>frame.pbc?.[k]==null || frame.pbcKnown?.[k]===false || frame.lammps && !frame.pbcKnown?.[k] ? '?' : frame.pbc[k] ? 'Y' : 'N').join('')};
}
const atomInfo=a=>a && {element:a.element || a.type || '?',flags:flags(a),position:a.position};

export function structureChanges(source,{periodic=false}={}) {
    const {original,frame}=source;
    const a=cell(original),b=cell(frame);
    const latticeChanged=[0,1,2].some(k=>different(a.vectors?.[k],b.vectors?.[k]));
    const originChanged=different(a.origin,b.origin),boundaryChanged=a.pbc!==b.pbc;
    const canWrap=!!(a.vectors && !latticeChanged && !boundaryChanged && knownPeriodicAxes(original).some(Boolean));
    if (periodic && !canWrap) throw Error('最小镜像位移需要相同的晶胞与周期边界。');
    const {vectors,rms,units,draftChanges:{before,after,counts}}=compareWorkingCopy(source,{periodic});
    const rows=vectors.map(v=>({id:v.id,i:v.i,j:v.j,changes:after.get(v.j) || [],
        before:atomInfo(original.atoms[v.i]),after:atomInfo(frame.atoms[v.j]),delta:v.delta,distance:v.distance}));
    for (const [i,changes] of before) rows.push({id:original.atoms[i].id,i,changes,before:atomInfo(original.atoms[i])});
    for (const [j,changes] of after) if (changes.includes('added') || changes.includes('replica'))
        rows.push({id:frame.atoms[j].id,j,changes,after:atomInfo(frame.atoms[j])});
    return {rows,periodic,canWrap,units,before:a,after:b,counts:Object.fromEntries(counts),
        nBefore:original.atoms.length,nAfter:frame.atoms.length,nMatched:vectors.length,
        latticeChanged,originChanged,boundaryChanged,rms,max:vectors[0]?.distance ?? null,maxId:vectors[0]?.id};
}

export function selectChanges(report,{type='changed',query='',min=0,order='index'}={}) {
    const search=query.trim().toLowerCase();
    const list=report.rows.filter(row=>{
        if (type==='changed' ? !row.changes.length : type!=='all' && !row.changes.includes(type)) return false;
        if (min>0 && !(row.distance>=min)) return false;
        return !search || [row.id,row.before?.element,row.after?.element].some(value=>value!=null && String(value).toLowerCase().includes(search));
    });
    if (order==='distance') list.sort((a,b)=>(b.distance ?? -1)-(a.distance ?? -1));
    else list.sort((a,b)=>(a.i ?? a.j+report.nBefore)-(b.i ?? b.j+report.nBefore));
    return list;
}

export function changesDat(r,rows=r.rows) {
    const out=['# Structure changes: original -> working copy',
        '# Stable IDs. T = free, F = fixed. Display-only visibility is excluded.',
        '# Length unit: '+clean(r.units)+' | Displacement: '+(r.periodic ? 'minimum image' : 'direct Cartesian')+
            ' | Coordinates: direct Cartesian | moved threshold: 1e-7',
        '# Full copy counts: before='+r.nBefore+' after='+r.nAfter+' matched='+r.nMatched+' '+Object.entries(r.counts).map(([k,n])=>k+'='+n).join(' '),
        '# Matched atoms: RMS='+ (r.rms ?? 'NaN')+' max='+(r.max ?? 'NaN')+' max_id='+clean(r.maxId),
        '# Atom rows exported: '+rows.length+' / '+r.rows.length];
    for (const key of ['before','after']) {
        const c=r[key];
        out.push('# '+key+' origin\t'+vector(c.origin),'# '+key+' PBC\t'+c.pbc,'# '+key+' volume\t'+(c.volume ?? 'NaN'));
        for (let i=0;i<3;i++) out.push('# '+key+' '+'abc'[i]+'\t'+vector(c.vectors?.[i]));
    }
    out.push('# id\tchanges\tindex_before\tindex_after\telement_before\telement_after\tfree_before\tfree_after\tx_before\ty_before\tz_before\tx_after\ty_after\tz_after\tdx\tdy\tdz\tdistance');
    for (const row of rows) out.push([clean(row.id),row.changes.join(',') || 'unchanged',row.before ? row.i+1 : 'NaN',row.after ? row.j+1 : 'NaN',
        clean(row.before?.element),clean(row.after?.element),clean(row.before?.flags),clean(row.after?.flags),vector(row.before?.position),
        vector(row.after?.position),vector(row.delta),row.distance ?? 'NaN'].join('\t'));
    return out.join('\n')+'\n';
}
