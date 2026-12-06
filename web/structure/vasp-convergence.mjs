import {sourceCheck} from './vasp-electronic-series.mjs';
import {plotColors} from './vasp-output-plot.mjs';

export const convergenceMetrics={
    sigma0:['零展宽能量','meV/原子','sigma0_delta_meV_per_atom'],
    toten:['自由能 TOTEN','meV/原子','toten_delta_meV_per_atom'],
    forceMax:['最大力模长','eV/Å','delta_max_force_eV_A'],
    pressure:['压力','kbar','delta_pressure_kbar']
};
const clean=value=>String(value ?? '').replace(/[\t\r\n]/g,' ');
const isNumber=value=>Number.isFinite(value);
const dirname=path=>path.split('/').filter(Boolean).slice(-2).join('/');
function composition(species) {
    const counts=new Map();
    for (const {element,first,last} of species || []) counts.set(element,(counts.get(element) || 0)+last-first+1);
    return [...counts].sort(([a],[b])=>a.localeCompare(b)).map(([name,count])=>name+':'+count).join(' ');
}
const meshName=mesh=>mesh?.mesh ? [mesh.mesh.join('×'),mesh.center,mesh.shift?.some(Number) ? '偏移 '+mesh.shift.join(',') : ''].filter(Boolean).join(' ') : '—';

export const convergenceThresholds={sigma0:1,toten:1,forceMax:.01,pressure:.1};

export function changedConvergenceAxes(items,metadata) {
    const runs=items.filter(row=>row.run.kind==='static');
    const cutoffs=new Set(runs.map(row=>row.run.settings.ENCUT).filter(isNumber));
    const meshes=new Set(runs.map(row=>row.run.kmesh || metadata.get(row.path)?.grid?.mesh).filter(Boolean).map(row=>row.join('×')));
    return [...(cutoffs.size>1 ? ['encut'] : []),...(meshes.size>1 ? ['mesh'] : [])];
}

export function convergenceSeries(items,{axis='encut',metric='sigma0',referencePath,metadata=new Map(),threshold}={}) {
    const [label,unit,column]=convergenceMetrics[metric] || convergenceMetrics.sigma0;
    const energy=metric==='sigma0'||metric==='toten';
    const limit=Number.isFinite(threshold) && threshold>=0 ? threshold : undefined;
    const rows=items.map(({path,run,records},i)=>{
        const s=run.settings,metadataRow=metadata.get(path),inputGrid=metadataRow?.grid;
        const meshMismatch=run.kmesh && inputGrid?.mesh && run.kmesh.join(',')!==inputGrid.mesh.join(',');
        const grid=run.kmesh ? {...(meshMismatch ? {} : inputGrid),mesh:run.kmesh} : inputGrid;
        const gridSource=run.kmesh ? 'OUTCAR' : inputGrid?.mesh ? 'KPOINTS' : '';
        const last=records.findLast(row=>!row.partial);
        const value=last?.data[metric];
        const raw=energy && s.NIONS>0 ? value*1000/s.NIONS : value;
        const x=axis==='encut' ? s.ENCUT : grid?.mesh?.reduce((product,n)=>product*n,1);
        const row={path,label:dirname(path),color:plotColors[i%plotColors.length],run,last,raw,x,grid,
            meshLabel:meshName(grid),gridSource,meta:metadataRow,reasons:[],notes:[],conflicts:[]};
        if (meshMismatch) row.notes.push('OUTCAR 与 KPOINTS 的网格不一致，采用 OUTCAR');
        if (run.kind!=='static') row.reasons.push('请选择固定结构的静态计算段');
        if (!isNumber(x)) row.reasons.push(axis==='encut' ? '缺少 ENCUT' : '缺少可识别的自动 k 网格');
        if (!isNumber(value) || energy && !(s.NIONS>0)) row.reasons.push('末个完整步缺少数值或原子数');
        if (last && !last.scfConverged) row.notes.push('末步 SCF 未确认收敛');
        if (!run.finished) row.notes.push('日志未记录正常结束');
        return row;
    });
    const reference=rows.find(row=>row.path===referencePath) || rows.find(row=>!row.reasons.length);
    const configured=reference && !reference.reasons.length;
    const notes=[];
    for (const row of rows) {
        if (!configured || row.reasons.length) continue;
        row.y=row.raw-reference.raw;
        if (limit!==undefined) row.within=Math.abs(row.y)<=limit+8*Number.EPSILON*Math.max(1,Math.abs(row.raw),Math.abs(reference.raw));
        if (row===reference) continue;
        const base=reference.run, current=row.run;
        const metadataReady=row.meta?.structure && reference.meta?.structure;
        const first={structure:reference.meta?.structure,nions:base.settings.NIONS,spin:base.settings.ISPIN,settings:base.settings};
        const second={structure:row.meta?.structure,nions:current.settings.NIONS,spin:current.settings.ISPIN,settings:current.settings};
        const check=sourceCheck(first,second);
        row.reasons.push(...check.differences.filter(note=>/原子数不同|元素组成不同/.test(note)));
        row.conflicts.push(...check.differences.filter(note=>!row.reasons.includes(note)));
        if (!metadataReady) row.notes.push('结构一致性尚待核对');
        const baseComposition=composition(base.species),compositionHere=composition(current.species);
        if (baseComposition && compositionHere && baseComposition!==compositionHere)
            row.reasons.push('OUTCAR 记录的元素组成不同');
        const parameters=['ISMEAR','SIGMA','EDIFF','ISPIN',...(axis==='mesh' ? ['ENCUT'] : [])];
        for (const tag of parameters) if (isNumber(base.settings[tag]) && isNumber(current.settings[tag]) &&
            Math.abs(base.settings[tag]-current.settings[tag])>1e-10) row.conflicts.push(tag+' 不同');
        if (axis==='encut') {
            if (reference.grid?.mesh && row.grid?.mesh && row.meshLabel!==reference.meshLabel) row.conflicts.push('k 网格同时改变');
            else if (!reference.grid?.mesh || !row.grid?.mesh) row.notes.push('k 网格尚待核对');
        } else if (row.grid?.center && reference.grid?.center) {
            if (row.grid.center!==reference.grid.center || String(row.grid.shift)!==String(reference.grid.shift))
                row.conflicts.push('网格中心或偏移不同');
        } else row.notes.push('网格中心或偏移待核对');
        row.notes.push(...row.conflicts);
    }
    const visible=configured ? rows.filter(row=>!row.reasons.length).sort((a,b)=>a.x-b.x) : [];
    if (!configured) notes.push('请选择有完整静态结果的基准算例。');
    if (visible.some(row=>row.notes.length)) notes.push('打开表格核对并行变化的参数及末步状态。');
    return {kind:'vasp-convergence',title:'参数收敛 · '+label,
        xLabel:axis==='encut' ? 'ENCUT (eV)' : '全网格点数 (Nx × Ny × Nz)',
        yLabel:'相对基准 ('+unit+')',note:configured ? '基准 '+reference.label+' · 末个完整静态步' : '',
        axis,column,unit,rows,threshold:limit,reference:configured ? reference : undefined,notes,
        curves:visible.length ? [{label:'末步相对基准',x:visible.map(row=>row.x),y:visible.map(row=>row.y),
            gaps:visible.map((row,i)=>i>0 && (row.x===visible[i-1].x || row.notes.length!==0 || visible[i-1].notes.length!==0)),
            color:plotColors[0]}] : []};
}

export function convergenceDat(model) {
    if (!model?.curves.length) throw Error('当前没有有效的收敛数据。');
    const rows=model.rows.filter(row=>!row.reasons.length && isNumber(row.y)).sort((a,b)=>a.x-b.x);
    return ['# reference='+clean(model.reference.path)+'; axis='+model.axis+
        (Number.isFinite(model.threshold) ? '; threshold='+model.threshold+' '+model.unit : ''),
        ['case','run','final_ionic_step','ENCUT_eV','k_mesh','x',model.column,'status','mesh_source','within_threshold','other_parameters_changed'].join('\t'),
        ...rows.map(row=>[row.path,row.run.id,row.last?.step,row.run.settings.ENCUT,row.meshLabel,row.x,row.y,row.notes.join(' · '),row.gridSource,row===model.reference || row.within===undefined ? '' : row.within ? 1 : 0,
            row.conflicts.length ? 1 : 0]
            .map(clean).join('\t'))].join('\n')+'\n';
}
