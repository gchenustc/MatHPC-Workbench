// Freeze only scalar provenance, never a File, full path, or mutable form/DOM.
// Output headers remain comments; no extra rows or changes to numeric columns.
export function analysisBasename(path) {
    return String(path ?? '').split(/[\\/]/).at(-1).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g,' ').trim();
}
const range = ({start,end}) => (start+1)+'–'+(end+1);
const unit = name => String(name).replace('原始长度单位','native');
const record = (source,values) => Object.freeze({...values,source:analysisBasename(source)});

export function msdRecord(source,r) {
    const averaging=r.averageOrigins ? 'atom + time-origin mean' : 'atom mean, ref '+(r.start+1);
    const clock=r.fileClock ? 't0='+r.fileClock.startFs+' fs' : r.timeStyle ? r.timeStyle : r.dt+' fs/step'+(r.defaultDt?' (default)':'');
    const time=r.fileClock ? r.fileClock.origin : r.timeSource==='dump' || r.timeSource==='log' ? r.timeSource :
        r.withSteps ? 'file steps' : r.stepsPerFrame+' steps/frame';
    return record(source,{frames:range(r),units:unit(r.unit)+', '+r.timeUnit,normalization:averaging,
        parameters:[clock,time,r.positions,'drift='+r.drift,'N='+r.selection.atoms].join(' · ')});
}

export function rdfRecord(source,r) {
    const windows=r.windows?.length ? r.windows : [r];
    const normalization={counts:'neighbors/center/bin',plane:'2D g(r), annular shells',bulk:'3D g(r), spherical shells'}[r.mode]+', frame mean';
    const units=unit(r.units);
    return record(source,{frames:windows.map(range).join(', '),units,normalization,
        parameters:['stride='+r.stride,'rmax='+r.range+' '+units,'bins='+r.bins,'rc='+r.cutoff+' '+units,r.basis].filter(Boolean).join(' · ')});
}

export function xrdRecord(source,r,{index=0,draft=false}={}) {
    return record(source,{frames:String(index+1),draft,units:'2θ (°), d (Å)',
        normalization:'Imax=100 per trace in range',
        parameters:'λ='+r.wavelength+' Å · 2θ='+r.min+'–'+r.max+'° · FWHM='+r.fwhm+'° · Δ2θ='+r.step+'°'});
}

// Keep the compact frame/unit/normalization block first even on small figures.
// SVG <desc> and PNG iTXt preserve full parameters. File names stay local.
export function analysisNote(info,{normalization=info.normalization}={}) {
    return ['frames '+info.frames,info.units,normalization,info.parameters,
        info.draft && 'edited copy'].filter(Boolean).join(' · ');
}
export function withAnalysisNote(data,note) {
    if (!data.startsWith('#')) throw Error('Missing analysis header');
    const end=data.indexOf('\n');
    return data.slice(0,end)+'; '+note.replace(/[\r\n\t\u2028\u2029]/g,' ')+data.slice(end);
}

export function analysisReceipt(el) {
    const node=el('p','swb-hint swb-analysis-receipt');
    node.dataset.rdtVerbatim='';
    node.style.overflowWrap='anywhere';
    node.hidden=true;
    return node;
}

export function displayReceipt(node,info,tr,experimental='') {
    node.hidden=!info;
    if (!info) return;
    node.textContent=[tr('结果来源：','Result: ')+(info.source || tr('当前结构','Current structure')),
        info.draft && tr('编辑副本','Edited copy'),tr('帧 ','Frames ')+info.frames,info.units,
        info.parameters,experimental && tr('实验谱：','Experiment: ')+analysisBasename(experimental)].filter(Boolean).join(' · ');
}
