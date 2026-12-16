// The side-by-side workspace never updates the original measurement, simulation
// or single-trace export. Source grids survive normalization and manual offsets.
const english=(_,en)=>en;
export const XRD_TRACE_LIMIT=6;
export const XRD_SAMPLE_LIMIT=100000;

export function measuredSnapshot(points) {
    return {kind:'measured',points:points.map(p=>p.slice())};
}
export function calculatedSnapshot(result,record) {
    const {wavelength,min,max,fwhm,step,fallback,partial}=result;
    return {kind:'simulated',points:result.profile.map(p=>p.slice()),wavelength,min,max,fwhm,step,
        fallback:[...fallback],partial,frames:record.frames,draft:!!record.draft};
}

// An annotation is the strongest sampled value in a user-selected raw window,
// not a fitted line, a matched reflection or an inferred instrument correction.
function peak({points,kind},min,max) {
    // A simulated grid is min + i*step. Rounding in those two operations
    // can push an endpoint just outside the user's decimal bounds. Do not
    // widen the window for measured samples or change the original angles.
    if (kind==='simulated') {
        min-=2*Number.EPSILON*min;
        max+=2*Number.EPSILON*max;
    }
    let best=-1,tie=false;
    for (let i=0;i<points.length;i++) {
        const [a,v]=points[i];
        if (a<min || a>max || v<=0) continue;
        if (best<0 || v>points[best][1]) {best=i;tie=false;}
        else if (v===points[best][1]) tie=true;
    }
    if (best<0) return {reason:'no_positive_maximum'};
    if (tie) return {reason:'tied_maximum'};
    if (!best || best+1===points.length || points[best-1][0]<min || points[best+1][0]>max)
        return {reason:'window_edge'};
    return {raw:points[best][0]};
}

export function compareXrd(traces,{baseline,normalize=true,min=0,max=180}={},tr=english) {
    if (!traces.length || traces.length>XRD_TRACE_LIMIT || traces.reduce((n,t)=>n+t.points.length,0)>XRD_SAMPLE_LIMIT)
        throw Error(tr('限 1–6 条谱，共 100,000 点。','Use 1–6 traces with up to 100,000 samples in total.'));
    if (!(Number.isFinite(min) && Number.isFinite(max) && min>=0 && max<=180 && min<max))
        throw Error(tr('请核对原始峰窗：0 ≤ 下限 < 上限 ≤ 180°。','Check the original peak window: 0 ≤ low < high ≤ 180°.'));
    const series=traces.map(t=>{
        const {points,dx=0,dy=0}=t;
        if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx)>180 || Math.abs(dy)>1e30)
            throw Error(tr('请填写有限的显示平移量（角度 ±180°，强度 ±10³⁰）。','Enter display offsets within ±180° and ±10³⁰ intensity units.'));
        const high=points.reduce((n,p)=>Math.max(n,p[1]),0);
        if (points.length<2 || !(high>0)) throw Error(tr('需要至少两点和正强度。','Two samples and positive intensity required.'));
        const x=[],y=[];
        for (const [a,v] of points) {
            const show=(normalize ? v/high*100 : v)+dy;
            if (!Number.isFinite(a) || !Number.isFinite(show) || Math.abs(show)>1e100)
                throw Error(tr('显示强度超限；请核对原始数据或切换到原始强度。','Display overflow. Check the data or use source intensity.'));
            x.push(a+dx);y.push(show);
        }
        if (!(x[0]<x.at(-1)) || !y.some(n=>n!==y[0]) && points.some(p=>p[1]!==high))
            throw Error(tr('平移后精度不足，请减小平移量。','Offset loses numerical precision. Reduce its magnitude.'));
        return {...t,x,y,high,dx,dy,peak:peak(t,min,max)};
    });
    const base=series.find(t=>t.id===baseline);
    if (!base) throw Error(tr('请选择基准谱。','Choose a reference trace.'));
    for (const t of series) {
        if (t.peak.reason) continue;
        if (base.peak.reason) t.peak.reason='reference_unavailable';
        else if (t.wavelength && base.wavelength && t.wavelength!==base.wavelength) t.peak.reason='different_wavelength';
        else t.peak.delta=t.peak.raw-base.peak.raw;
    }
    return {series,baseline,normalize,min,max};
}

export function xrdStackNote({series,baseline,normalize,min,max}) {
    return ['2θ (°) · '+(normalize ? 'max=100 per trace' : 'measured raw; simulated relative')+
        ' · display offsets only · raw peak window '+min+':'+max+'° vs '+baseline,
        ...series.map(t=>t.id+' '+t.kind+' dx='+t.dx+' dy='+t.dy+' Δraw='+(t.peak.reason || t.peak.delta)+
            (t.kind==='measured' ? ' λ unverified' :
                ' frame='+t.frames+(t.draft ? ' draft' : '')+' λ='+t.wavelength+' Å range='+t.min+':'+t.max+
                '° FWHM='+t.fwhm+'° step='+t.step+'° Z-fallback='+(t.fallback.join(',')||'none')+' partial='+!!t.partial))].join(' · ');
}

export function xrdStackData(model) {
    const lines=['# '+xrdStackNote(model),
        '# Raw peak = unique positive interior sample maximum. Delta = raw peak minus reference, before offsets.',
        '# No resampling, calibration, fitting or phase ID. Verify wavelength and peak identity independently.',
        '# Source angles in degrees. Measured intensity as supplied; simulation is already relative (max=100).',
        '# Display = source angle + dx, intensity (optionally scaled to 100 per full trace) + dy.',
        'id\tkind\tpeak_raw_deg\tdelta_raw_deg\tstatus\tdx_display_deg\tdy_display\tmax_source'];
    for (const t of model.series) lines.push([t.id,t.kind,t.peak.raw,t.peak.delta,t.peak.reason || 'sample',t.dx,t.dy,t.high].join('\t'));
    lines.push('# Individual grids','id\tkind\t2theta_source_deg\tI_source\t2theta_display_deg\tI_display');
    for (const t of model.series) for (let i=0;i<t.points.length;i++)
        lines.push([t.id,t.kind,...t.points[i],t.x[i],t.y[i]].join('\t'));
    return lines.join('\n')+'\n';
}
