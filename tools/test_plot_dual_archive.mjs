import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {publicationRange} from '../web/structure/publication-plot.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {batchArchive,readStoredArchive} from '../web/structure/batch.mjs';

const rightSettings={rmin:'',rmax:'',rstep:'',rScale:'linear',rReverse:false,rFormat:'auto',rDigits:2,rMinor:0};
const bytes=async archive=>new Uint8Array(await archive.arrayBuffer());
const entryBytes=async archive=>readStoredArchive(await bytes(archive),{limit:64*1024*1024,maxEntries:68,
    allowName:name=>/^(?:figure\.json|figure\.svg|README\.txt|SHA256SUMS|series-\d\d\.dat)$/.test(name)});
const sum=data=>createHash('sha256').update(data).digest('hex');
async function rebuild(files,change){
    const entries=[...files].filter(([name])=>name!=='SHA256SUMS').map(([name,data])=>({name,bytes:data}));
    await change(entries);
    const rows=entries.map(({name,bytes})=>sum(bytes)+'  '+name);
    entries.push({name:'SHA256SUMS',bytes:new TextEncoder().encode(rows.join('\n')+'\n')});
    return bytes(await batchArchive(entries));
}
const model=(curves,patch={})=>({title:'Dual axes',xLabel:'Time (ps)',yLabel:'Energy (eV)',rLabel:'Temperature (K)',curves,...patch});
const left={label:'Energy',x:[0,1,2],y:[-1,0,1],unit:'eV'};
const right={label:'Temperature',x:[0,1,2],y:[250,300,350],unit:'K',yAxis:'right'};

test('optional automatic draw breaks round trip without changing DAT, SVG or the required reader',async()=>{
    const c={...left,x:[0,1,2,1,0,1,2],y:[0,1,2,3,4,5,6],gaps:[0,0,0,1,0,1,0]};
    const old=await entryBytes(await plotArchive(model([c]),{}));
    const revised=await entryBytes(await plotArchive(model([{...c,sourceGaps:[0,0,0,0,0,1,0]}]),{}));
    for(const key of ['series-01.dat','figure.svg'])assert.deepEqual(revised.get(key),old.get(key));
    const meta=files=>JSON.parse(new TextDecoder().decode(files.get('figure.json')));
    assert.equal(meta(old).version,meta(revised).version);
    assert.equal(meta(revised).series[0].automaticBreaks,'10');
    for(const flags of ['','00','1','101','1a','11\n',[1,0],null]){
        const damaged=await rebuild(revised,entries=>{
            const cfg=meta(revised);cfg.series[0].automaticBreaks=flags;
            entries.find(e=>e.name==='figure.json').bytes=new TextEncoder().encode(JSON.stringify(cfg));
        });
        await assert.rejects(readPlotArchive(damaged),/packageInvalid/);
    }
    await assert.rejects(plotArchive(model([{...c,sourceGaps:[0,0,0,0,1,1,0]}]),{}),/packageInvalid/);
});

test('v8 preserves the X label source when numeric display is requested, without changing data',async()=>{
    const marks={xTicks:[{value:0,label:'Γ'},{value:2,label:'L'}]};
    const decode=bytes=>new TextDecoder().decode(bytes);
    for(const dual of [false,true]){
        const data=model(dual?[{...left,legendLabel:'Left'},right]:[left],{axisAnnotations:marks});
        const old=await entryBytes(await plotArchive(data,{}));
        const opts={xTickMode:'numeric',xReverse:true,...(dual?{xstep:.5}:{})};
        const saved=await plotArchive(data,opts),files=await entryBytes(saved);
        const parsed=JSON.parse(decode(files.get('figure.json')));
        const older=JSON.parse(decode(old.get('figure.json')));
        assert.equal(older.version,dual?7:2);
        assert.equal(Object.hasOwn(older.settings,'xTickMode'),false);
        assert.equal(parsed.version,8);
        assert.equal(parsed.settings.xTickMode,'numeric');
        assert.match(decode(files.get('README.txt')),/v8/);
        assert.doesNotMatch(decode(files.get('figure.svg')),/>Γ</);
        assert.deepEqual(files.get('series-01.dat'),old.get('series-01.dat'));
        const copy=await readPlotArchive(await bytes(saved));
        assert.deepEqual(copy.model.axisAnnotations,marks);
        assert.equal(copy.settings.xTickMode,'numeric');
        assert.deepEqual(await bytes(await plotArchive(copy.model,copy.settings)),await bytes(saved));
        for(const update of [
            d=>d.version=dual?7:2,d=>delete d.settings.xTickMode,d=>d.settings.xTickMode='source',
            d=>d.settings.xTickMode=1,d=>delete d.plot.axisAnnotations.xTicks,
            ...(dual?[d=>delete d.settings.rReverse]:[])
        ]){
            const amended=await rebuild(files,entries=>{
                const f=entries.find(x=>x.name==='figure.json'),doc=JSON.parse(decode(f.bytes));
                update(doc);
                f.bytes=new TextEncoder().encode(JSON.stringify(doc));
            });
            await assert.rejects(readPlotArchive(amended),/packageInvalid/);
        }
    }
    const generic=await entryBytes(await plotArchive(model([left]),{xTickMode:'numeric'}));
    const stored=JSON.parse(decode(generic.get('figure.json')));
    assert.equal(stored.version,1);
    assert.ok(!Object.hasOwn(stored.settings,'xTickMode'));
});

test('export orders named X positions while a malformed archive fails even with updated checksums',async()=>{
    const xTicks=[{value:2,label:'L'},{value:0,label:'G'},{value:1,label:'X'}];
    const path=model([left,right],{axisAnnotations:{xTicks}});
    const files=await entryBytes(await plotArchive(path,{}));
    const stored=JSON.parse(new TextDecoder().decode(files.get('figure.json')));
    assert.equal(stored.version,6);
    assert.deepEqual(stored.plot.axisAnnotations.xTicks.map(t=>t.label),['G','X','L']);
    assert.deepEqual(xTicks.map(t=>t.label),['L','G','X']);
    for(const rows of [xTicks,[xTicks[1],xTicks[1],xTicks[0]]]){
        const altered=await rebuild(files,entries=>{
            const item=entries.find(e=>e.name==='figure.json');
            const json=JSON.parse(new TextDecoder().decode(item.bytes));
            json.plot.axisAnnotations.xTicks=rows;
            item.bytes=new TextEncoder().encode(JSON.stringify(json,null,2)+'\n');
        });
        await assert.rejects(readPlotArchive(altered),/packageInvalid/);
    }
    await assert.rejects(plotArchive({...path,axisAnnotations:{xTicks:[xTicks[0],xTicks[0]]}},{}),/packageInvalid/);
});

test('right-axis allocation, explicit empty label, independent settings and raw DAT survive v6 round trip',async()=>{
    const cfg={...rightSettings,rmin:200,rmax:400,rstep:50,rScale:'linear',rFormat:'fixed',rDigits:1};
    const archive=await plotArchive(model([left,right],{rLabel:'',references:[
        {axis:'r',kind:'line',value:300,label:'reference',color:'#225588'}]}),cfg);
    const files=await entryBytes(archive),json=JSON.parse(new TextDecoder().decode(files.get('figure.json')));
    assert.equal(json.version,6);
    assert.equal(json.plot.rLabel,'');
    assert.equal(json.plot.references[0].axis,'r');
    assert.equal(json.series[0].yAxis,undefined);
    assert.equal(json.series[1].yAxis,'right');
    assert.deepEqual(Object.fromEntries(Object.keys(rightSettings).map(k=>[k,json.settings[k]])),cfg);
    assert.equal(new TextDecoder().decode(files.get('series-02.dat')),'# x\ty\tbreak_before\n0\t250\t0\n1\t300\t0\n2\t350\t0\n');
    const loaded=await readPlotArchive(await bytes(archive));
    assert.equal(loaded.model.rLabel,'');
    assert.equal(loaded.model.references[0].axis,'r');
    assert.equal(loaded.model.curves[1].yAxis,'right');
    assert.deepEqual(Object.fromEntries(Object.keys(rightSettings).map(k=>[k,loaded.settings[k]])),cfg);
    assert.deepEqual(await bytes(await plotArchive(loaded.model,loaded.settings)),await bytes(archive));
});

test('hidden right series do not upgrade a legacy package or leak right-axis metadata',async()=>{
    const archive=await plotArchive(model([left,{...right,visible:false}]),rightSettings);
    const files=await entryBytes(archive),json=JSON.parse(new TextDecoder().decode(files.get('figure.json')));
    assert.equal(json.version,1);
    assert.equal(json.series.length,1);
    assert.equal(Object.hasOwn(json.plot,'rLabel'),false);
    for(const key of Object.keys(rightSettings))assert.equal(Object.hasOwn(json.settings,key),false);
    const loaded=await readPlotArchive(await bytes(archive));
    assert.equal(loaded.model.curves.length,1);
    assert.equal(loaded.model.curves[0].yAxis,undefined);
});

test('rejects invalid allocation and references whose Y axis has no visible curve',async()=>{
    await assert.rejects(plotArchive(model([{...left,yAxis:'middle'}]),{}),/seriesAxis|packageInvalid/);
    await assert.rejects(plotArchive(model([left],{references:[{axis:'r',kind:'line',value:1}]}),{}),/packageAxis|packageInvalid/);
    await assert.rejects(plotArchive(model([right],{references:[{axis:'y',kind:'line',value:1}]}),rightSettings),/packageAxis|packageInvalid/);
    await assert.rejects(plotArchive(model([left,{...right,visible:false}],{references:[{axis:'r',kind:'line',value:1}]}),rightSettings),/packageAxis|packageInvalid/);
});

test('reader rejects downgraded versions and incomplete v6 right-axis metadata',async()=>{
    const archive=await plotArchive(model([left,right]),rightSettings);
    const files=await entryBytes(archive);
    const mutations=[
        json=>{json.version=5;},
        json=>{delete json.settings.rDigits;},
        json=>{delete json.plot.rLabel;},
        json=>{delete json.series[1].yAxis;}
    ];
    for(const mutate of mutations){
        const altered=await rebuild(files,entries=>{
            const item=entries.find(e=>e.name==='figure.json');
            const json=JSON.parse(new TextDecoder().decode(item.bytes));mutate(json);
            item.bytes=new TextEncoder().encode(JSON.stringify(json,null,2)+'\n');
        });
        await assert.rejects(readPlotArchive(altered),/packageInvalid/);
    }
});

test('previously compressed dense marked lines remain editable without relaxing scatter limits',async()=>{
    const x=Float64Array.from({length:120001},(_,i)=>i),y=new Float64Array(x.length).fill(1);
    const files=await entryBytes(await plotArchive(model([{...left,x,y}]),{}));
    const marked=lineStyle=>rebuild(files,entries=>{
        const item=entries.find(e=>e.name==='figure.json'),json=JSON.parse(new TextDecoder().decode(item.bytes));
        json.version=3;
        Object.assign(json.series[0],{markers:true,lineStyle});
        item.bytes=new TextEncoder().encode(JSON.stringify(json)+'\n');
    });
    const restored=await readPlotArchive(await marked('solid'));
    const c=restored.model.curves[0];
    assert.equal(c.markers,true);
    assert.equal(c.pointStride,1);
    assert.equal(c.x.length,120001);
    assert.throws(()=>publicationRange(restored.model),e=>e.reason==='markerLimit');
    c.pointStride=2;
    assert.doesNotThrow(()=>publicationRange(restored.model));
    await assert.rejects(readPlotArchive(await marked('none')),/packageSize/);
});


test('legend title and aliases opt into v7 without changing DAT, hidden series or right-axis overlays',async()=>{
    for(const dual of [false,true]){
        const curves=[left,...(dual?[{...right,imported:true}]:[]),{...left,visible:false,legendLabel:'hidden label'}];
        const raw=model(curves,{axisAnnotations:{hlines:[{value:0,color:'#449977'}]}});
        const prior=await plotArchive(raw,{}),base=await entryBytes(prior);
        const legacy=await readPlotArchive(await bytes(prior));
        assert.equal(legacy.model.legendTitle,undefined);assert.equal(legacy.model.curves[0].legendLabel,undefined);
        const next={...raw,legendTitle:'   Samples   ',curves:[{...left,legendLabel:'E <1>'},...curves.slice(1)]};
        const archive=await plotArchive(next,{}),files=await entryBytes(archive);
        const text=name=>new TextDecoder().decode(files.get(name));
        const doc=JSON.parse(text('figure.json'));
        assert.equal(doc.version,7);assert.equal(doc.plot.legendTitle,'Samples');
        assert.doesNotMatch(text('figure.json'),/hidden label/);
        assert.match(text('figure.svg'),/E &lt;1&gt;/);
        assert.match(text('README.txt'),/legend title/);
        for(const [name,data] of base)if(name.endsWith('.dat'))assert.deepEqual(files.get(name),data);
        const {model:restored,settings}=await readPlotArchive(await bytes(archive));
        assert.equal(restored.curves[0].label,left.label);assert.equal(restored.curves[0].legendLabel,'E <1>');
        assert.equal(restored.legendTitle,'Samples');
        if(dual){assert.equal(restored.curves[1].yAxis,'right');assert.equal(restored.curves[1].overlay,true);}
        else assert.equal(Object.hasOwn(settings,'rmin')&&settings.rmin!=='',false);
        const again=await entryBytes(await plotArchive(restored,settings));
        assert.deepEqual(again.get('figure.svg'),files.get('figure.svg'));
        for(const mutate of [
            v=>v.version=dual?6:2,v=>v.plot.legendTitle='A\nB',v=>v.series[0].legendLabel='x'.repeat(181),
            v=>v.series[0].legendLabel=1,v=>{delete v.plot.legendTitle;delete v.series[0].legendLabel;},
            v=>{if(dual)delete v.settings.rmin;else v.series[0].overlay=true;}
        ]){
            const altered=await rebuild(files,entries=>{
                const item=entries.find(e=>e.name==='figure.json'),value=structuredClone(doc);
                mutate(value);item.bytes=new TextEncoder().encode(JSON.stringify(value)+'\n');
            });
            await assert.rejects(readPlotArchive(altered),/packageInvalid/);
        }
    }
});
