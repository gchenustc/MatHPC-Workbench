import {sourceCheck} from './vasp-electronic-series.mjs';
import {nearestImageSolver} from './periodic-distance.mjs';

const finite=Number.isFinite;
const triple=a=>a?.length===3 && Array.from(a).every(finite);
const meshOk=v=>triple(v) && v.every(n=>Number.isSafeInteger(n) && n>0);
const signature=v=>v.join('x');
const cellKey=(cut,mesh)=>cut+':'+signature(mesh);
const tags=['EDIFF','ISPIN','ISMEAR','SIGMA','NELECT'];
const fields=['energy','forceMax','pressure'];
const same=(a,b)=>a===b || (finite(a) && finite(b) && Math.abs(a-b)<=1e-12*Math.max(Math.abs(a),Math.abs(b)));
const dominates=(dense,sparse)=>dense.every((n,i)=>n>=sparse[i]);
const meshOrder=(a,b)=>a.reduce((n,x)=>x*n,1)-b.reduce((n,x)=>x*n,1) || a[0]-b[0] || a[1]-b[1] || a[2]-b[2];
const issue=(row,status,reason)=>{
    const rank={unknown:1,unconverged:2,conflict:3};
    if ((rank[row.status] || 0)<rank[status]) row.status=status;
    if (!row.reasons.includes(reason)) row.reasons.push(reason);
};
// Match the coordinates VASP actually printed, not just the POSCAR files
// currently beside two outputs. Keep the 0.002 Å same-site tolerance used
// by sourceCheck and honor integer translations even in a skew cell.
function checkPositions(structure,positions) {
    if (!(positions instanceof Float64Array) || positions.length!==3*structure.positions.length) return 'unverified';
    let nearest;
    for (const [i,p] of structure.positions.entries()) {
        const delta=p.map((v,j)=>positions[3*i+j]-v);
        if (Math.hypot(...delta)<=.002) continue;
        nearest??=nearestImageSolver(structure.cell,[true,true,true]);
        const image=nearest(delta);
        if (!image) return 'unverified';
        if (image.length>.002) return 'mismatch';
    }
    return 'matched';
}
function assess(item,meta,metric) {
    const {run,path,records}=item,s=run.settings,last=records.at(-1),data=last?.data || {};
    const {grid,structure}=meta || {};
    const mesh=meshOk(run.kmesh) ? run.kmesh : meshOk(grid?.mesh) ? grid.mesh : null;
    const row={path,run,grid,structure,mesh,encut:s.ENCUT,last,raw:{energy:data[metric],forceMax:data.forceMax,pressure:data.pressure},
        delta:{},reasons:[],status:'ready'};
    const unknown=reason=>issue(row,'unknown',reason),conflict=reason=>issue(row,'conflict',reason);
    if (run.kind!=='static' || records.length>1 || run.count>1) conflict('not_static');
    if (meta?.structureSource==='CONTCAR') unknown('need_poscar');
    if (run.conflictingHeader) conflict('header_conflict');
    if (!/^\d+\.\d+\.\d+$/.test(run.version || '')) unknown('version_missing');
    if (s.soc || s.ldau || s.noncollinear || s.hybrid || s.metaGga) unknown('unsupported_model');
    if (run.failed) issue(row,'unconverged','run_failed');
    if (!run.finished || run.partial || last?.partial || run.missingSteps || !last) unknown('incomplete');
    if (last && !last.scfConverged) {
        if (s.NELM>0 && data.scfCount>=s.NELM) issue(row,'unconverged','nelm_reached');
        else unknown('scf_unverified');
    }
    if (!finite(s.ENCUT) || s.ENCUT<=0) unknown('cutoff_missing');
    if (!mesh || !meshOk(grid?.mesh) || !grid.center || !triple(grid.shift)) unknown('grid_missing');
    if (grid && grid.kind!=='grid') conflict('not_grid');
    if (meshOk(grid?.mesh) && run.kmesh && String(run.kmesh)!==String(grid.mesh)) conflict('mesh_mismatch');
    if (!finite(data[metric])) unknown('energy_missing');
    if (!Number.isSafeInteger(s.NIONS) || s.NIONS<1) unknown('count_missing');
    if (!tags.every(tag=>finite(s[tag]))) unknown('settings_missing');
    if (!run.potentials?.length || !run.functional) unknown('potential_missing');
    if (!structure?.elements?.length || !structure.elements.every(e=>e && e!=='X') ||
        structure.cell?.length!==3 || !structure.cell.every(triple) ||
        structure.positions?.length!==structure.elements.length || !structure.positions.every(triple)) unknown('structure_missing');
    else {
        if (finite(s.NIONS) && s.NIONS!==structure.elements.length) conflict('count_mismatch');
        for (const {element,first,last} of run.species || []) {
            if (element && structure.elements.slice(first-1,last).some(value=>value!==element)) conflict('species_mismatch');
        }
        if (run.headerLattice?.some((v,i)=>v.some((x,j)=>Math.abs(x-structure.cell[i][j])>.002))) conflict('lattice_mismatch');
        const [a,b,c]=structure.cell;
        const volume=Math.abs(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]));
        if (!finite(volume) || volume<=0) unknown('structure_missing');
        else if (run.kind==='static' && records.length===1) {
            row.positions=checkPositions(structure,last.staticPositions);
            if (row.positions==='mismatch') conflict('position_mismatch');
            else if (row.positions!=='matched') unknown('positions_missing');
        }
        for (const v of [run.headerVolume,data.volume])
            if (finite(v) && Math.abs(v-volume)>.01+1e-5*volume) conflict('volume_mismatch');
    }
    return row;
}
function compare(row,reference) {
    const a=row.run,b=reference.run;
    if (!row.reasons.includes('version_missing') && a.version!==b.version) issue(row,'conflict','version_mismatch');
    for (const tag of [...tags,'PSTRESS','noncollinear']) {
        const x=a.settings[tag],y=b.settings[tag];
        if (x==null || y==null) {
            if (x!==y) issue(row,'unknown','settings_missing');
        } else if (!same(x,y)) issue(row,'conflict',tag);
    }
    if (a.functional && a.functional!==b.functional || a.potentials?.length && String(a.potentials)!==String(b.potentials))
        issue(row,'conflict','potential_mismatch');
    if (row.grid?.center && row.grid.center!==reference.grid.center ||
        triple(row.grid?.shift) && String(row.grid.shift)!==String(reference.grid.shift)) issue(row,'conflict','grid_origin');
    if (row.reasons.includes('structure_missing')) return;
    const source=r=>({structure:r.structure,nions:r.run.settings.NIONS,spin:r.run.settings.ISPIN,
        settings:{...r.run.settings,spin:r.run.settings.ISPIN}});
    try {
        const check=sourceCheck(source(row),source(reference));
        if (check.differences.length) issue(row,'conflict','structure_mismatch');
        if (check.missing.length) issue(row,'unknown','structure_missing');
    } catch {issue(row,'unknown','structure_missing');}
}

// Only a complete comparable matrix can support a candidate. Never order k
// meshes by their product alone: e.g. 6x2x1 does not refine 3x4x1.
function candidates(model) {
    const {rows,reference,cells,encuts,meshes}=model;
    if (!reference || !model.thresholdsValid || encuts.length<2 || meshes.length<2 ||
        reference.encut!==encuts.at(-1) || meshes.some((m,i)=>i && !dominates(m,meshes[i-1])) ||
        !dominates(reference.mesh,meshes.at(-1)) || cells.some(cell=>cell.status==='missing') ||
        rows.some(row=>!['within','outside','reference'].includes(row.status))) return [];
    const higher=(a,b)=>a.encut>=b.encut && dominates(a.mesh,b.mesh);
    const passed=rows.filter(row=>row.encut<reference.encut && signature(row.mesh)!==signature(reference.mesh) &&
        rows.every(other=>!higher(other,row) || other.status!=='outside'));
    return passed.filter(row=>!passed.some(other=>other!==row && higher(row,other)));
}

export function jointConvergenceMap(items,{referencePath,metadata=new Map(),metric='sigma0',thresholds={energy:1}}={}) {
    if (!['sigma0','toten'].includes(metric)) throw Error('Invalid energy series');
    const rows=items.map(item=>assess(item,metadata.get(item.path),metric));
    const groups=new Map(),cuts=new Set(),vectors=new Map();
    for (const row of rows) {
        if (finite(row.encut) && row.encut>0) cuts.add(row.encut);
        if (row.mesh) vectors.set(signature(row.mesh),row.mesh);
        if (!row.mesh || !cuts.has(row.encut)) continue;
        const key=cellKey(row.encut,row.mesh);
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(row);
    }
    for (const group of groups.values()) if (group.length>1)
        for (const row of group) issue(row,'conflict','duplicate');
    const required=fields.filter(key=>key==='energy' || thresholds[key]!==undefined);
    const thresholdsValid=required.every(key=>finite(thresholds[key]) && thresholds[key]>=0);
    const selected=rows.find(row=>row.path===referencePath);
    const reference=selected?.status==='ready' ? selected : undefined;
    for (const row of rows) {
        if (!reference) {issue(row,'unknown','no_reference');continue;}
        if (row!==reference) compare(row,reference);
        if (row.status!=='ready') continue;
        for (const key of fields) {
            const a=row.raw[key],b=reference.raw[key];
            if (!finite(a) || !finite(b)) continue;
            const value=key==='energy' ? (a-b)*1000/row.run.settings.NIONS : a-b;
            if (finite(value)) row.delta[key]=value;
        }
        if (row===reference) {row.status='reference';continue;}
        if (!thresholdsValid) issue(row,'unknown','invalid_threshold');
        if (required.some(key=>!finite(row.delta[key]))) issue(row,'unknown','metric_missing');
        if (row.status!=='ready') continue;
        row.status=required.every(key=>{
            const scale=key==='energy' ? 1000/row.run.settings.NIONS : 1;
            const roundoff=8*Number.EPSILON*scale*Math.max(Math.abs(row.raw[key]),Math.abs(reference.raw[key]));
            return Math.abs(row.delta[key])<=thresholds[key]+roundoff;
        }) ? 'within' : 'outside';
    }
    const encuts=[...cuts].sort((a,b)=>a-b),meshes=[...vectors.values()].sort(meshOrder);
    const cells=encuts.flatMap(encut=>meshes.map(mesh=>{
        const rows=groups.get(cellKey(encut,mesh)) || [];
        return {encut,mesh,rows,status:rows[0]?.status || 'missing'};
    }));
    const model={kind:'vasp-convergence-map',metric,thresholds,thresholdsValid,referencePath,reference,rows,cells,encuts,meshes};
    model.candidates=candidates(model);
    return model;
}

const clean=x=>String(x ?? '').replace(/[\t\r\n]/g,' ');
export function jointConvergenceDat(model) {
    const {metric,reference,referencePath,thresholds}=model;
    const lines=['# selected_reference='+clean(referencePath)+'; valid_reference='+(reference?1:0)+'; energy='+metric,
        '# POSITION_vs_POSCAR: same atom order, periodic equivalents, tolerance 0.002 angstrom',
        '# case minus reference; no interpolation. Empty values are unavailable. Thresholds: energy_meV_atom, force_eV_A, pressure_kbar',
        '# '+fields.map(key=>finite(thresholds[key])?thresholds[key]:'off').join('\t'),
        ['case','run','step','ENCUT_eV','k_mesh','center','shift','NIONS','POSITION_vs_POSCAR','energy_eV','Fmax_eV_A','pressure_kbar',
            'delta_E_meV_atom','delta_Fmax_eV_A','delta_pressure_kbar','status','reason','candidate'].join('\t')];
    for (const row of [...model.rows,...model.cells.filter(c=>c.status==='missing')]) {
        const number=n=>finite(n)?n:'';
        lines.push([row.path,row.run?.id,row.last?.step,number(row.encut),row.mesh && signature(row.mesh),row.grid?.center,
            row.grid?.shift,row.run?.settings.NIONS,row.positions,...fields.map(k=>number(row.raw?.[k])),...fields.map(k=>number(row.delta?.[k])),
            row.status,row.reasons?.join(';'),model.candidates.includes(row)?1:0].map(clean).join('\t'));
    }
    return lines.join('\n')+'\n';
}
