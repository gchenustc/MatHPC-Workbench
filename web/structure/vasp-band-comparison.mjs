import {electronicFigure,electronicDat} from './vasp-electronic-figure.mjs';
import {referenceComments} from './vasp-reference-health.mjs';
import {matchBandPaths,describeComparedBand} from './vasp-electronic-quantities.mjs';
import {mountFigureExport} from './analysis-figure.mjs';
import {calculationKey} from './vasp-electronic-comparison.mjs';

const title=path=>path.split('/').filter(Boolean).slice(-2).join('/');
const clean=value=>String(value ?? '').replace(/[\r\n\t]/g,' ');
const fmt=value=>Number.isFinite(value) ? String(Number(value.toPrecision(8))) : '—';

export function bandDifferenceRows(compare) {
    const {main,peer}=compare, a=main.reference,b=peer.reference;
    const hasCommonReference=a.kind===b.kind && (['vacuum','manual'].includes(a.kind) ||
        a.kind==='fermi' && a.source && a.source===b.source && calculationKey(main.sources.band)===calculationKey(peer.sources.band));
    return [['gap','带隙 ΔEg'],['vbm','价带顶 ΔVBM'],['cbm','导带底 ΔCBM']].map(([key,label])=>{
        const gap=key==='gap',edge=key==='vbm' ? 'vIndex' : 'cIndex';
        const first=gap ? main.edges?.gap : main.edges?.[key]-a.offset;
        const second=gap ? peer.edges?.gap : peer.edges?.[key]-b.offset;
        const delta=(gap || hasCommonReference) && Number.isFinite(first) && Number.isFinite(second) ? second-first : undefined;
        const indices=model=>gap ? [model.edges?.vIndex,model.edges?.cIndex].filter(Boolean) : [model.edges?.[edge]].filter(Boolean);
        return {key,label,first,second,delta,main:indices(main),peer:indices(peer),
            reason:!Number.isFinite(first) || !Number.isFinite(second) ? '缺少可核对的带边' : !gap && !hasCommonReference ? '待核对共同能量基准' : ''};
    });
}

function markedComparison(compare,row) {
    if (!row) return compare;
    const points=[...row.main.map(index=>index.energy-compare.main.reference.offset),...row.peer.map(index=>index.energy-compare.peer.reference.offset)];
    const energy=[...compare.main.energy],pad=Math.max(.05,(energy[1]-energy[0])*.04);
    for (const value of points) {
        if (value<energy[0]) energy[0]=value-pad;
        if (value>energy[1]) energy[1]=value+pad;
    }
    const decorate=(model,pins,color)=>({...model,energy,bandPins:pins.map(index=>({index,color})),
        style:{...model.style,spin:'all'}});
    return {...compare,main:decorate(compare.main,row.main,'#154da0'),peer:decorate(compare.peer,row.peer,'#267f70'),
        bandOverlay:compare.bandOverlay && {...compare.bandOverlay,bandPins:row.peer.map(index=>({index,color:'#267f70'}))}};
}

export function comparedBands(main,peer,style,range,layout) {
    const projected=matchBandPaths(main,peer), overlay=layout!=='split' && !!projected;
    const common={mode:'band',dos:[],energy:range,style,dosKind:'total'};
    const pane=entry=>({...common,band:entry.band,edges:entry.edges,path:entry.path,reference:entry.reference,referenceReport:entry.referenceReport,
        sources:{band:entry.source.path,kpoints:entry.source.kpointsSource},bandLabel:title(entry.source.path)});
    return {main:pane(main),peer:pane(peer),overlay,matched:!!projected,
        bandOverlay:overlay ? {...peer,path:projected,label:title(peer.source.path)} : undefined};
}

export function bandComparisonFigure(compare,{width=1600,height=940,transparent=false}={}) {
    if (compare.overlay) return electronicFigure({...compare.main,bandOverlay:compare.bandOverlay},{width,height,transparent});
    if (![width,height].every(n=>Number.isSafeInteger(n)&&n>=400&&n<=5000) || width*height>16000000 || width<800)
        throw Error('并排图宽度须至少为 800 像素，总像素须在 1600 万以内。');
    const half=Math.floor(width/2);
    const panels=[compare.main,compare.peer].map((model,i)=>{
        const style={...model.style,title:model.bandLabel,primary:i ? '#267f70' : model.style.primary,
            secondary:i ? '#a05db5' : model.style.secondary};
        const svg=electronicFigure({...model,style},{width:half,height,transparent})
            .replaceAll('id="eb"','id="eb'+i+'"').replaceAll('url(#eb)','url(#eb'+i+')')
            .replaceAll('id="ed"','id="ed'+i+'"').replaceAll('url(#ed)','url(#ed'+i+')');
        return '<g transform="translate('+(half*i)+' 0)">'+svg+'</g>';
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'">'+panels.join('')+'</svg>';
}

export function bandComparisonDat(compare) {
    if (!compare) throw Error('请先读取两组能带。');
    const header='case\treference_eV\treference_source\t';
    const lines=[];
    let columns;
    for (const model of [compare.main,compare.peer]) {
        const content=electronicDat('band',model).trimEnd().split('\n');
        const fields=content.filter(line=>!line.startsWith('#'));
        columns ??=fields.shift();
        if (fields[0]===columns) fields.shift();
        const prefix=[model.sources.band,model.reference.offset,model.reference.source].map(clean).join('\t')+'\t';
        for (const line of fields) lines.push(prefix+line);
    }
    const summary=bandDifferenceRows(compare).map(row=>'# edge_'+row.key+' main_eV='+fmt(row.first)+' peer_eV='+fmt(row.second)+
        ' delta_eV='+fmt(row.delta)+'; main_k='+row.main.map(index=>index.k).join(',')+'; peer_k='+row.peer.map(index=>index.k).join(',')+
        (row.reason ? '; '+row.reason : ''));
    return ['# sampled band comparison',...referenceComments(compare.main),...summary,header+columns,...lines].join('\n')+'\n';
}

export function mountBandComparison({el,button,field,select,saveData,saveChart,doc,notice,update}) {
    const panel=el('details','electronic-card electronic-band-compare');
    const path=Object.assign(el('input'),{type:'text',maxLength:4096,placeholder:'另一个算例的 EIGENVAL 路径'});
    const mode=select([['auto','匹配时叠加'],['split','并排']],'auto');
    const picture=el('img','electronic-preview');picture.alt='两组能带对比图';
    const summary=el('div','electronic-comparison-info'), notes=el('p','vout-caption');
    const measurements=el('div','electronic-edge-content electronic-band-difference');
    const data=button('导出能带对比 DAT',async()=>{
        if (!exportable || !model) return;
        try {
            const result=await saveData('bands-compare',bandComparisonDat(model));
            notice(result?.cancelled ? '已取消保存。' : '能带对比数据已保存。');
        } catch(error) {notice(error.message);}
    });
    const exportBox=mountFigureExport(doc,()=>exportable && model && ({kind:'bands-compare',renderSvg:settings=>bandComparisonFigure(markedComparison(model,selected),settings)}),saveChart,{studio:false});
    panel.append(el('summary','','能带对比'),field('对比能带文件',path),field('对比布局',mode),notes,summary,measurements,picture,data,exportBox);
    mode.addEventListener('change',update);
    panel.addEventListener('toggle',update);
    let model,url,selected,sourceId,exportable=true;
    function setExportable(enabled) {
        exportable=enabled;
        data.disabled=!enabled || !model;
        exportBox.hidden=!enabled || !model || !saveChart;
    }
    function drawFigure() {
        release();
        if (!model || !panel.open) return;
        const svg=bandComparisonFigure(markedComparison(model,selected),{width:1300,height:620});
        url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
        picture.src=url;
    }
    function drawMeasurements() {
        if (!model) {measurements.replaceChildren();return;}
        const table=el('table','electronic-edge-table'),head=el('thead'),caption=el('tr'),body=el('tbody');
        for (const label of ['指标','主能带 (eV)','对比能带 (eV)','对比 − 主 (eV)','采样点']) caption.append(el('th','',label));
        head.append(caption);
        const position=(refs,band)=>refs.map(index=>'k'+index.k+' ('+band.points[index.k-1].slice(0,3).map(fmt).join(', ')+')'
            +' · 带 '+index.band+(band.spin===2 ? (index.spin ? ' ↓' : ' ↑') : '')).join(' / ');
        for (const metric of bandDifferenceRows(model)) {
            const row=el('tr');
            const difference=fmt(metric.delta);
            row.append(el('th','',metric.label),el('td','',fmt(metric.first)),el('td','',fmt(metric.second)),
                el('td','',metric.reason || difference));
            const action=el('td');
            if (metric.main.length && metric.peer.length) {
                const pick=button('定位两组采样点',()=>{
                    selected=selected?.key===metric.key ? undefined : metric;
                    drawMeasurements();drawFigure();
                    if (selected) picture.scrollIntoView({block:'nearest'});
                });
                pick.setAttribute('aria-pressed',String(selected?.key===metric.key));
                action.append(pick);
                if (selected?.key===metric.key) action.append(el('p','vout-caption',
                    '主 '+position(metric.main,model.main.band)+' · 对比 '+position(metric.peer,model.peer.band)));
            }
            row.append(action);body.append(row);
        }
        table.append(head,body);measurements.replaceChildren(table);
    }
    const release=()=>{if (url) URL.revokeObjectURL(url);url=undefined;};
    return {panel,path,mode,setExportable,dispose:release,render(main,peer,style,range,reason) {
        const nextId=main && peer ? JSON.stringify([main.source.path,peer.source.path]) : '';
        const nextKey=sourceId===nextId ? selected?.key : undefined;sourceId=nextId;
        model=main && peer ? comparedBands(main,peer,style,range,mode.value) : undefined;
        selected=model && nextKey ? bandDifferenceRows(model).find(row=>row.key===nextKey && row.main.length && row.peer.length) : undefined;
        notes.textContent=reason || (model ? model.overlay ? '已核对两组 k 路径，能量轴一致。' : model.matched ?
            '两组能带共享能量范围，分别保留自身的 k 轴。' : '两组 k 路径或晶胞不同，采用并排显示。' :
            '填写对比文件后，点击顶部「读取数据」。');
        if (model && !main.reference.source && !peer.reference.source) notes.textContent+=' 当前显示文件的原始能量，可在「能量零点」分别对齐。';
        picture.hidden=!model;setExportable(exportable);
        summary.replaceChildren(...[main,peer].filter(Boolean).map(entry=>el('p','vout-caption',describeComparedBand(entry))));
        drawMeasurements();drawFigure();
    }};
}
