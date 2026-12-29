import {batchArchive,readStoredArchive} from './batch.mjs';
import {plotSettings,publicationSvg,plotPalette} from './publication-plot.mjs';
import {defaultAxes,defaultRightAxis} from './plot-axis.mjs';
import {plotReferences} from './plot-references.mjs';
import {errorStyle,validateErrors,meanSources} from './plot-uncertainty.mjs';
import {defaultAppearance,seriesStyle,symbolsOnly} from './plot-appearance.mjs';
import {archiveReference} from './plot-energy-reference.mjs';

const format='MatHPC Figure';
const limit=64*1024*1024,maxPoints=2000000;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const fail=(code='packageInvalid')=>{throw Error(code);};
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    n=>n.toString(16).padStart(2,'0')).join('');
const dataName=i=>'series-'+String(i+1).padStart(2,'0')+'.dat';
const color=c=>typeof c==='string' && /^#[a-f\d]{6}$/i.test(c);
const label=(value,max=500)=>{
    if(value==null)return '';
    if(typeof value!=='string' || value.length>max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))fail('packageLabel');
    return value;
};
function caption(value){
    if(value===undefined)return '';
    if(typeof value!=='string'||/[\r\n\t]/.test(value))fail('packageLabel');
    return label(value,180).trim();
}
const intro=[
    'MatHPC Workbench | Figure package v1',
    'Open this .mathpc.zip from Local in MatHPC Workbench to edit the chart.',
    'The SVG is the saved view. Each DAT holds the plotted series before clipping and display sampling.',
    'Column 3 starts a new segment when set to 1. NaN is missing. Error columns are nonnegative distances from the data point.',
    'See figure.json for axis units, styles, guides, error definitions and the requested bar stride.',
    'SHA256SUMS covers all payload files. A matching digest checks file integrity only.',
    'Reproduction covers the plotted data and settings. Fonts and renderer versions can affect the appearance.',
    '',
    '在 MatHPC Workbench 的「本地」打开原始 .mathpc.zip，可继续编辑图表。',
    'SVG 保留导出时的画面。DAT 保留图中各曲线在裁切或绘图降采样前的数据。第三列为 1 时开始新线段。',
    'NaN 表示缺失值。误差列为距中心值的非负距离。坐标、样式、参考线和误差说明见 figure.json。',
    'SHA256SUMS 可校验包内文件是否发生变化。字体和渲染器版本可能影响显示。',''
].join('\n');
function endpoints(errors){
    if(!errors)return;
    const out=errorStyle(errors);
    for(const axis of ['x','y']){
        const d=errors[axis];if(!d)continue;
        if(!['fixed','relative','symmetric','asymmetric','bounds','sd','sem'].includes(d.kind))fail();
        out[axis]={kind:d.kind,label:label(d.label,240)};
        if(d.kind==='fixed' || d.kind==='relative'){
            if(!Number.isFinite(d.amount) || d.amount<0)fail();
            out[axis].amount=d.amount;
        }
        if(d.sources){
            if(!Array.isArray(d.sources) || d.sources.length>64)fail();
            out[axis].sources=d.sources.map(v=>label(v,180));
        }
    }
    if(!out.x && !out.y)fail();
    return out;
}
function annotations(value,writing){
    const result={};
    for(const key of ['xTicks','vlines','hlines']){
        const list=value?.[key];
        if(list==null)continue;
        if(!Array.isArray(list)||list.length>1200)fail();
        if(!list.length)continue;
        // Canonicalise paths only when writing. A stored archive still
        // has to supply strictly increasing, unique tick positions.
        const rows=writing&&key==='xTicks'?[...list].sort((a,b)=>a?.value-b?.value):list;
        let last=-Infinity;
        result[key]=rows.map(t=>{
            if(!Number.isFinite(t?.value))fail();
            if(key==='xTicks'){
                if(t.value<=last)fail();
                last=t.value;
                return {value:t.value,label:label(t.label,80)};
            }
            return {value:t.value,...(color(t.color)?{color:t.color}:{})};
        });
    }
    return Object.keys(result).length?{axisAnnotations:result}:{};
}
function plotMeta(model,hasRight=false,writing=false){
    const guides=model.guides||[],regions=model.regions||[];
    if(!Array.isArray(guides) || !Array.isArray(regions) || guides.length+regions.length>12000)fail('packageSize');
    const markColor=c=>color(c)?{color:c}:{};
    const references=plotReferences(model.references),legendTitle=caption(model.legendTitle);
    return {
        title:label(model.title),note:label(model.note),xLabel:label(model.xLabel),yLabel:label(model.yLabel),
        ...(legendTitle?{legendTitle}:{}),
        ...(hasRight?{rLabel:label(model.rLabel)}:{}),
        ...annotations(model.axisAnnotations,writing),
        ...(references.length?{references}:{}),
        guides:guides.filter(g=>Number.isFinite(g?.x)).map(g=>({x:g.x,...markColor(g.color)})),
        regions:regions.filter(r=>Number.isFinite(r?.lo) && Number.isFinite(r?.hi) && r.lo<r.hi)
            .map(r=>({lo:r.lo,hi:r.hi,...markColor(r.color)}))
    };
}
function meanMetadata(c){
    if(c.meanOf===undefined)return {};
    const names=c.meanOf;
    if(!Array.isArray(names)||names.length<2||names.length>64)fail();
    const bars=c.errors?.y;
    if(bars?.kind==='sd'||bars?.kind==='sem'){
        // Avoid duplicating names in the manifest of a standard SD/SEM plot.
        if(names.length!==bars.sources?.length||names.some((v,i)=>v!==bars.sources[i]))fail();
        return {};
    }
    return {meanOf:names.map(s=>label(s,180))};
}
function describe(c,i){
    if(c.yAxis!==undefined&&c.yAxis!=='left'&&c.yAxis!=='right')fail('seriesAxis');
    const legendLabel=caption(c.legendLabel);
    return {file:dataName(i),...(legendLabel?{legendLabel}:{}),label:label(c.label,180),color:color(c.color)?c.color:plotPalette[i%plotPalette.length],
        ...(c.yAxis==='right'?{yAxis:'right'}:{}),
        ...(c.xUnit?{xUnit:label(c.xUnit,80)}:{}),...(c.unit?{unit:label(c.unit,80)}:{}),
        ...(c.pointsOnly===true?{pointsOnly:true}:{}),...(c.radii?{radii:true}:{}),
        ...(c.pointsOnly===true&&c.hollow===true?{hollow:true}:{}),
        ...seriesStyle(c),...meanMetadata(c),...archiveReference(c),errors:endpoints(c.errors)};
}
// A legacy reader would silently connect scatter-only rows or fill open
// markers. Keep older versions for figures that require no new fields.
function figureVersion(plot,series,cfg){
    if(cfg.xTickMode==='numeric'&&plot.axisAnnotations?.xTicks?.length)return 8;
    if(plot.legendTitle||series.some(c=>c.legendLabel))return 7;
    if(series.some(c=>c.yAxis==='right'))return 6;
    if(plot.references?.length)return 5;
    if(Object.keys(defaultAxes).some(k=>cfg[k]!==defaultAxes[k]))return 4;
    if(Object.keys(defaultAppearance).some(k=>cfg[k]!==defaultAppearance[k]))return 3;
    for(const c of series){
        const legacy=seriesStyle({dash:c.dash,markers:c.markers});
        if(c.hollow||Object.keys(legacy).some(k=>c[k]!==legacy[k]))return 3;
    }
    return plot.axisAnnotations||series.some(c=>c.pointsOnly||c.radii)?2:1;
}
function datColumns(c){
    return ['x','y','break_before',...['x','y'].flatMap(a=>c.errors?.[a]?[a+'_minus',a+'_plus']:[]),...(c.radii?['marker_radius']:[])];
}
// Optional provenance, one flag per displayed break in DAT order. Existing
// readers still draw identical lines. Without flags all breaks stay hard.
function breakMetadata({x,gaps,sourceGaps}){
    if(!sourceGaps)return {};
    if(sourceGaps.length!==x.length||gaps?.length!==x.length)fail();
    let flags='';
    for(let i=0;i<x.length;i++){
        if(!gaps[i]){
            if(sourceGaps[i])fail();
            continue;
        }
        if(!sourceGaps[i]&&(!i||!Number.isFinite(x[i])||!Number.isFinite(x[i-1])))fail();
        flags+=sourceGaps[i]?'0':'1';
    }
    return flags.includes('1')?{automaticBreaks:flags}:{};
}
function restoreBreaks(c,flags){
    if(flags===undefined)return;
    if(typeof flags!=='string'||flags.length>c.gaps.length||/[^01]/.test(flags)||!flags.includes('1'))fail();
    const source=c.gaps.slice();
    let j=0;
    for(let i=0;i<source.length;i++){
        if(source[i]&&flags[j++]==='1'){
            if(!i||!Number.isFinite(c.x[i])||!Number.isFinite(c.x[i-1]))fail();
            source[i]=0;
        }
    }
    if(j!==flags.length)fail();
    c.sourceGaps=source;
}
function makeData(c){
    if(c.x.length!==c.y.length || c.gaps && c.gaps.length!==c.x.length)fail();
    if(c.radii&&c.radii.length!==c.x.length)fail();
    validateErrors(c);
    const data=['# '+datColumns(c).join('\t')+'\n'];
    const value=n=>Number.isFinite(n)?String(n):'NaN';
    let chunk='';
    for(let i=0;i<c.x.length;i++){
        chunk+=value(c.x[i])+'\t'+value(c.y[i])+'\t'+(c.gaps?.[i]?'1':'0');
        for(const key of ['x','y']){
            const err=c.errors?.[key];
            if(err)chunk+='\t'+value(err.minus[i])+'\t'+value(err.plus[i]);
        }
        if(c.radii){
            if(!Number.isFinite(c.radii[i])||c.radii[i]<0||c.radii[i]>32)fail();
            chunk+='\t'+value(c.radii[i]);
        }
        chunk+='\n';
        if(chunk.length>65536){data.push(chunk);chunk='';}
    }
    data.push(chunk);
    return data.join('');
}

// Only explicitly displayed series and their error lengths. Do not spread
// model objects into the JSON: parent analyses can carry filesystem paths.
export async function plotArchive(model,settings){
    const curves=model.curves.filter(c=>c.visible!==false);
    if(!curves.length)fail('empty');
    if(curves.length>64 || curves.reduce((n,c)=>n+c.x.length,0)>maxPoints)fail('packageSize');
    const cfg=plotSettings(settings);
    if(curves.some(c=>!c.x.length))fail('empty');
    const series=curves.map((c,i)=>({...describe(c,i),...breakMetadata(c),rows:c.x.length}));
    const hasRight=series.some(c=>c.yAxis==='right');
    const hasLeft=series.some(c=>c.yAxis!=='right');
    const plot=plotMeta(model,hasRight,true);
    if(plot.axisAnnotations?.hlines){
        if(curves.every(c=>c.imported||c.overlay))delete plot.axisAnnotations.hlines;
        else if(hasRight)curves.forEach((c,i)=>{if(c.imported||c.overlay)series[i].overlay=true;});
    }
    const references=plot.references||[];
    if(references.some(r=>r.axis==='r'&&!hasRight||r.axis==='y'&&!hasLeft))fail('packageAxis');
    const version=figureVersion(plot,series,cfg);
    const saved={...cfg};
    if(version<8)delete saved.xTickMode;
    if(version<4)for(const key of Object.keys(defaultAxes))delete saved[key];
    if(!hasRight)for(const key of Object.keys(defaultRightAxis))delete saved[key];
    const config={format,version,settings:saved,plot,series};
    const payload=[];
    let sum=0;
    function put(name,text){
        const bytes=encoder.encode(text);
        if(name==='figure.json' && bytes.byteLength>4*1024*1024)fail('packageSize');
        sum+=bytes.byteLength+name.length*2+76;
        if(sum+22>limit)fail('packageSize');
        payload.push({name,bytes});
    }
    put('figure.json',JSON.stringify(config,null,2)+'\n');
    put('figure.svg',publicationSvg({...plot,curves},cfg));
    const v2='\nA marker_radius column preserves projected marker sizes. Axis annotations and scatter modes are stored in figure.json.\n';
    const v3='\nFor editable frame, marker and legend styles, use a v3-compatible reader. Older readers can still view figure.svg and the full DAT tables.\n画框、数据点与图例样式需用支持第 3 版图包的软件编辑。也可直接查看 figure.svg 和完整 DAT 数值表。\n';
    const v4='\nAxis scales, direction and number formats require a v4 reader. DAT values, uncertainties and limits use original units. A log step of n spans a factor of 10^n.\n轴比例、方向和数字格式需用支持第 4 版图包的软件编辑。DAT 数值、误差和坐标范围使用原单位。对数轴间隔 n 对应 10 的 n 次方倍。\n';
    const v5='\nReference lines and bands in figure.json use the original axis units. They do not change the DAT files. To edit them, use a v5-compatible reader.\n参考线与区间底色使用原坐标单位，保存在 figure.json 中，不改变 DAT 数据。编辑需要支持第 5 版图包的软件。\n';
    const v6='\nSeries may use an independent right Y axis with its own label, range, scale and number format. Values in DAT files stay unchanged. Editing this axis requires a v6-compatible reader.\n曲线可分配到独立右纵轴，并使用单独的标题、范围、比例和数字格式。DAT 数值不变；编辑该坐标轴需要支持第 6 版图包的软件。\n';
    const v7='\nA legend title and short labels affect the figure only. Full series names are retained in figure.json. Editing these labels requires a v7-compatible reader.\n图例标题与短名只影响显示。完整曲线名保留在 figure.json 中。编辑短名和标题需要支持第 7 版图包的软件。\n';
    const v8='\nX ticks show numbers. Original labels are stored in figure.json. Restoring the labels requires a v8-compatible reader.\nX 轴显示数字刻度。原标签保存在 figure.json 中，可用支持第 8 版图包的软件恢复。\n';
    const hasAliases=plot.legendTitle||series.some(c=>c.legendLabel);
    const energy=series.some(c=>c.energyReference)?
        '\nThe shift in energyReference has already been subtracted from the energy values (eV). Do not apply it again.\n图中能量已扣除 energyReference 记录的偏移量（eV），无需再次平移。\n':'';
    put('README.txt',intro.replace('package v1','package v'+version)+(version>=2?v2:'')+(version===3?v3:'')+(version>=4?v4:'')+(version>=5?v5:'')+(hasRight?v6:'')+(hasAliases?v7:'')+(version===8?v8:'')+energy);
    curves.forEach((c,i)=>put(dataName(i),makeData(c)));
    const rows=[];
    for(const file of payload)rows.push(await hash(file.bytes)+'  '+file.name);
    put('SHA256SUMS',rows.join('\n')+'\n');
    return batchArchive(payload);
}

// Read the exact, uncompressed archive layout produced by batchArchive.
// No filesystem extraction, resource URLs, HTML or SVG parsing.
function unpack(bytes){
    const files=readStoredArchive(bytes,{limit,maxEntries:68,
        allowName:name=>name.length<=30 && /^(?:figure\.json|figure\.svg|README\.txt|SHA256SUMS|series-\d\d\.dat)$/.test(name)});
    if(files.size<5 || !files.has('figure.json') || !files.has('figure.svg') ||
       !files.has('SHA256SUMS') || !files.has('README.txt'))fail();
    return files;
}

function parseData(bytes,entry,index){
    if(!bytes || entry.file!==dataName(index) || !color(entry.color))fail();
    const n=entry.rows,c=describe(entry,index);
    const names=meanSources(c);
    if(names?.length>=2)c.meanOf=names;
    if(entry.overlay===true)c.overlay=true;
    const keys=datColumns(c),header='# '+keys.join('\t')+'\n';
    const source=decoder.decode(bytes);
    if(!source.startsWith(header) || !source.endsWith('\n'))fail();
    const data=[new Float64Array(n),new Float64Array(n),new Uint8Array(n)];
    c.x=data[0];c.y=data[1];c.gaps=data[2];
    for(const axis of ['x','y']){
        const d=c.errors?.[axis];if(!d)continue;
        d.minus=new Float64Array(n);d.plus=new Float64Array(n);
        data.push(d.minus,d.plus);
    }
    if(c.radii){c.radii=new Float64Array(n);data.push(c.radii);}
    let cursor=header.length;
    for(let i=0;i<n;i++){
        const end=source.indexOf('\n',cursor);
        if(end<cursor || end-cursor>240)fail();
        const parts=source.slice(cursor,end).split('\t');
        if(parts.length!==keys.length || !/^[01]$/.test(parts[2]))fail();
        for(let j=0;j<data.length;j++){
            const v=parts[j]==='NaN'?NaN:Number(parts[j]);
            if(String(v)!==parts[j] || v===Infinity || v===-Infinity)fail();
            data[j][i]=v;
        }
        cursor=end+1;
    }
    if(cursor!==source.length)fail();
    restoreBreaks(c,entry.automaticBreaks);
    if(c.radii&&c.radii.some(v=>!Number.isFinite(v)||v<0||v>32))fail();
    validateErrors(c);
    for(const axis of ['x','y']){
        const d=c.errors?.[axis];
        if(d)d.count=d.minus.reduce((n,v)=>n+Number(Number.isFinite(v)),0);
    }
    return c;
}

export async function readPlotArchive(buffer){
    const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
    if(bytes.byteLength>limit)fail('packageSize');
    try{
        const files=unpack(bytes);
        const checks=files.get('SHA256SUMS');
        if(checks.length>10000 || files.get('figure.json').length>4*1024*1024)fail();
        const lines=[];
        for(const [name,d] of files)if(name!=='SHA256SUMS')lines.push(await hash(d)+'  '+name);
        if(decoder.decode(checks)!==lines.join('\n')+'\n')fail('packageDigest');
        const {format:f,version,plot,series,settings}=JSON.parse(decoder.decode(files.get('figure.json')));
        if(f!==format || ![1,2,3,4,5,6,7,8].includes(version) || !Array.isArray(series) || series.length+4!==files.size ||
            series.some(e=>!Number.isSafeInteger(e.rows) || e.rows<1) || series.reduce((n,e)=>n+e.rows,0)>maxPoints)fail();
        const rightCount=series.filter(e=>e.yAxis==='right').length;
        if(series.some(e=>e.yAxis!==undefined&&e.yAxis!=='right'))fail();
        if(series.some(e=>e.overlay!==undefined&&(version<6||!rightCount||e.overlay!==true||!plot?.axisAnnotations?.hlines?.length)))fail();
        if(version<7&&(Object.hasOwn(plot||{},'legendTitle')||series.some(e=>Object.hasOwn(e,'legendLabel'))))fail();
        if(version===8?settings?.xTickMode!=='numeric'||!plot?.axisAnnotations?.xTicks?.length:Object.hasOwn(settings||{},'xTickMode'))fail();
        if(version===6||version>=7&&rightCount){
            if(!rightCount||typeof plot?.rLabel!=='string'||!settings||Object.keys(defaultRightAxis).some(k=>!Object.hasOwn(settings,k)))fail();
        }else if(rightCount||Object.hasOwn(plot||{},'rLabel')||Object.keys(defaultRightAxis).some(k=>Object.hasOwn(settings||{},k)))fail();
        if(version===1&&(plot?.axisAnnotations||series.some(c=>c.pointsOnly||c.radii)))fail();
        const curves=series.map((s,i)=>parseData(files.get(dataName(i)),s,i));
        const hasRight=curves.some(c=>c.yAxis==='right'),hasLeft=curves.some(c=>c.yAxis!=='right');
        const model={...plotMeta(plot,hasRight),curves,kind:'figure',restored:true},cfg=plotSettings(settings);
        if(model.references?.some(r=>r.axis==='r'&&!hasRight||r.axis==='y'&&!hasLeft))fail();
        const required=figureVersion(model,curves,cfg);
        if(version<required||version>=7&&version!==required)fail();
        try{publicationSvg(model,cfg);}
        catch(e){
            if(e.reason!=='markerLimit')throw e;
            // Older line charts reduced unit-stride markers per pixel. A
            // formerly valid archive must still open for editing. Validate
            // the rest with those markers off, but return the exact settings.
            // The studio blocks rendering and saving until the user chooses
            // a feasible stride. Scatter and weighted limits remain enforced.
            const legacy=curves.map(c=>c.markers&&!symbolsOnly(c)&&!c.radii&&c.pointStride===1?
                {...c,markers:false}:c);
            publicationSvg({...model,curves:legacy},cfg);
        }
        return {model,settings:cfg};
    }catch(e){
        if(e.message==='packageDigest' || e.message==='packageSize')throw e;
        fail();
    }
}
