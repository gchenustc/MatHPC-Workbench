import {batchArchive,zipCrc32} from './batch.mjs';
import {plotSettings,publicationSvg,plotPalette} from './publication-plot.mjs';
import {errorStyle,validateErrors} from './plot-uncertainty.mjs';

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
function annotations(value){
    const result={};
    for(const key of ['xTicks','vlines','hlines']){
        const list=value?.[key];
        if(list==null)continue;
        if(!Array.isArray(list)||list.length>1200)fail();
        if(!list.length)continue;
        let last=-Infinity;
        result[key]=list.map(t=>{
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
function plotMeta(model){
    const guides=model.guides||[],regions=model.regions||[];
    if(!Array.isArray(guides) || !Array.isArray(regions) || guides.length+regions.length>12000)fail('packageSize');
    const markColor=c=>color(c)?{color:c}:{};
    return {
        title:label(model.title),note:label(model.note),xLabel:label(model.xLabel),yLabel:label(model.yLabel),
        ...annotations(model.axisAnnotations),
        guides:guides.filter(g=>Number.isFinite(g?.x)).map(g=>({x:g.x,...markColor(g.color)})),
        regions:regions.filter(r=>Number.isFinite(r?.lo) && Number.isFinite(r?.hi) && r.lo<r.hi)
            .map(r=>({lo:r.lo,hi:r.hi,...markColor(r.color)}))
    };
}
function describe(c,i){
    return {file:dataName(i),label:label(c.label,180),color:color(c.color)?c.color:plotPalette[i%plotPalette.length],
        ...(c.pointsOnly===true?{pointsOnly:true}:{}),...(c.radii?{radii:true}:{}),
        dash:!!c.dash,markers:!!c.markers,errors:endpoints(c.errors)};
}
function datColumns(c){
    return ['x','y','break_before',...['x','y'].flatMap(a=>c.errors?.[a]?[a+'_minus',a+'_plus']:[]),...(c.radii?['marker_radius']:[])];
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
    const plot=plotMeta(model),cfg=plotSettings(settings);
    if(curves.some(c=>!c.x.length))fail('empty');
    const series=curves.map((c,i)=>({...describe(c,i),rows:c.x.length}));
    const extended=plot.axisAnnotations||series.some(c=>c.pointsOnly||c.radii);
    const config={format,version:extended?2:1,settings:cfg,plot,series};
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
    put('README.txt',extended?intro.replace('package v1','package v2')+'\nA marker_radius column preserves projected marker sizes. Axis annotations and scatter modes are stored in figure.json.\n':intro);
    curves.forEach((c,i)=>put(dataName(i),makeData(c)));
    const rows=[];
    for(const file of payload)rows.push(await hash(file.bytes)+'  '+file.name);
    put('SHA256SUMS',rows.join('\n')+'\n');
    return batchArchive(payload);
}

// Read the exact, uncompressed archive layout produced by batchArchive.
// No filesystem extraction, resource URLs, HTML or SVG parsing.
function unpack(bytes){
    if(bytes.byteLength>limit)fail('packageSize');
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
    const end=v.byteLength-22;
    if(end<0 || u32(end)!==0x06054b50 || u16(end+20) || u32(end+4))fail();
    const count=u16(end+10),offset=u32(end+16);
    if(count<5 || count>68 || u16(end+8)!==count || offset+u32(end+12)!==end)fail();
    const files=new Map();
    let local=0,index=offset;
    for(let i=0;i<count;i++){
        if(index+46>end || local+30>offset || u32(index)!==0x02014b50 || u32(local)!==0x04034b50 ||
            u16(index+8)!==0x800 || u16(local+6)!==0x800 || u16(index+10) || u16(local+8) ||
            u32(index+42)!==local || u16(index+30) || u16(index+32) || u16(local+28))fail();
        const length=u16(index+28),size=u32(index+20);
        if(length>30 || length!==u16(local+26) || size!==u32(index+24) || size!==u32(local+18) ||
            size!==u32(local+22) || u32(index+16)!==u32(local+14) || index+46+length>end || local+30+length+size>offset)fail();
        const name=decoder.decode(bytes.subarray(local+30,local+30+length));
        if(!/^(?:figure\.json|figure\.svg|README\.txt|SHA256SUMS|series-\d\d\.dat)$/.test(name) ||
            decoder.decode(bytes.subarray(index+46,index+46+length))!==name || files.has(name))fail();
        const start=local+30+length;
        const data=bytes.subarray(start,start+size);
        if(zipCrc32(data)!==u32(local+14))fail('packageDigest');
        files.set(name,data);
        local=start+size;index+=46+length;
    }
    if(local!==offset || index!==end || !files.has('figure.json') || !files.has('figure.svg') ||
       !files.has('SHA256SUMS') || !files.has('README.txt'))fail();
    return files;
}

function parseData(bytes,entry,index){
    if(!bytes || entry.file!==dataName(index) || !color(entry.color))fail();
    const n=entry.rows,c=describe(entry,index);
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
        if(f!==format || ![1,2].includes(version) || !Array.isArray(series) || series.length+4!==files.size ||
            series.some(e=>!Number.isSafeInteger(e.rows) || e.rows<1) || series.reduce((n,e)=>n+e.rows,0)>maxPoints)fail();
        if(version===1&&(plot?.axisAnnotations||series.some(c=>c.pointsOnly||c.radii)))fail();
        const curves=series.map((s,i)=>parseData(files.get(dataName(i)),s,i));
        const model={...plotMeta(plot),curves,kind:'figure',restored:true},cfg=plotSettings(settings);
        publicationSvg(model,cfg);
        return {model,settings:cfg};
    }catch(e){
        if(e.message==='packageDigest' || e.message==='packageSize')throw e;
        fail();
    }
}
