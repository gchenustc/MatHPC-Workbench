'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const modules=Promise.all(['plot-data','plot-uncertainty','publication-plot','plot-package'].map(n=>import('../web/structure/'+n+'.mjs')));
function samples(){
    return [{x:[-1,1,3],y:[3,5,-8],label:'Y',color:'#113355',markers:true},
        {x:[-1,1,3],y:[.1,.5,NaN],label:'sd'},
        {x:[-1,1,3],y:[1,1.5,.4],label:'other'}];
}
test('bar modes require matching rows, nonnegative lengths and valid bounds',async()=>{
    const [,{errorColumn,validateErrors,errorStyle}]=await modules;
    const [c,a,b]=samples();
    const err=(kind,details)=>errorColumn(c,'y',{kind,...details});
    assert.deepEqual([...err('fixed',{amount:1.25}).minus],[1.25,1.25,1.25]);
    assert.deepEqual([...err('relative',{amount:50}).plus],[1.5,2.5,4]);
    assert.equal(err('symmetric',{lower:a}).count,2);
    const p=err('asymmetric',{lower:a,upper:b});
    assert.deepEqual([...p.minus],[.1,.5,NaN]);assert.deepEqual([...p.plus],[1,1.5,NaN]);
    const bounds=err('bounds',{lower:{...a,y:[2,3,-11]},upper:{...b,y:[5,5,-2]}});
    assert.deepEqual([...bounds.minus],[1,2,3]);assert.deepEqual([...bounds.plus],[2,0,6]);
    assert.throws(()=>err('symmetric',{lower:{...a,x:[-1,3,1]}}),/errorGrid/);
    assert.throws(()=>err('fixed',{amount:-1}),/errorValue/);
    assert.throws(()=>err('bounds',{lower:a,upper:b}),/errorBounds:1/);
    assert.throws(()=>err('symmetric',{lower:{...a,y:[.1,-1,4]}}),/errorRow:2/);
    assert.throws(()=>errorStyle({stride:0}),/errorStyle/);
    assert.equal(validateErrors({...c,errors:{y:p,stride:2}}),1);
});
test('independent matched replicates use sample SD or SEM and keep complete rows only',async()=>{
    const [,{replicateMean}]=await modules;
    const a={x:[0,1,2],y:[1,2,NaN]},b={x:a.x,y:[3,2,0],gaps:[0,1,0]},c={x:a.x,y:[5,2,3]};
    const mean=replicateMean([a,b,c]);
    assert.deepEqual([...mean.y],[3,2,NaN]);assert.equal(mean.gaps[1],1);
    assert.deepEqual([...mean.errors.y.plus],[2,0,NaN]);
    assert.ok(Math.abs(replicateMean([a,b,c],'sem').errors.y.minus[0]-2/Math.sqrt(3))<1e-12);
    assert.throws(()=>replicateMean([a]),/replicates/);
    assert.throws(()=>replicateMean([a,{...b,x:[0,3,1]}]),/errorGrid/);
});
test('bar endpoints drive axis extents, gaps and clipping survive SVG, ZIP, settings and data round trip',async()=>{
    const [{importPlotTable},{errorColumn},{publicationSvg,plotStyle},{plotArchive,readPlotArchive}]=await modules;
    const [c,a,hidden]=importPlotTable('Step\t均值\tSD\tunrelated-value\n1\t3\t1\t44\n2\t4\t0.5\t45\n\n3\t6\tNaN\t47\n4\t5\t.6\t47\n');
    c.errors={y:errorColumn(c,'y',{kind:'symmetric',lower:a,label:'σ'}),x:errorColumn(c,'x',{kind:'fixed',amount:3}),stride:1,cap:4.25};
    c.label='H & N <Pt>';c.markers=true;a.visible=hidden.visible=false;
    const model={title:'Δx (Å)',xLabel:'N',yLabel:'E',note:'SD',guides:[{x:1}],regions:[{lo:2.1,hi:2.2}],
        server:'/private/fixture-not-for-sharing',curves:[c,a,hidden]};
    const cfg={grid:false,legend:'upper-right',transparent:true,width:1650,lineWidth:1.75};
    const svg=publicationSvg(model,cfg);
    assert.match(svg,/class="uncertainty"/);assert.match(svg,/H &amp; N &lt;Pt&gt;/);assert.doesNotMatch(svg,/NaN|Infinity/);
    assert.match(publicationSvg(model,{...cfg,xmin:5,xmax:6}),/clip-path/);
    assert.throws(()=>publicationSvg({...model,curves:[{...c,errors:null}]},{...cfg,xmin:5,xmax:6}),/outside/);
    assert.doesNotMatch(JSON.stringify(plotStyle(cfg,model.curves)),/errors|label|Pt|Δ/);
    const archive=await plotArchive(model,cfg);
    const bytes=new Uint8Array(await archive.arrayBuffer());
    const data=Buffer.from(bytes).toString('utf8');
    assert.doesNotMatch(data,/unrelated-value|fixture-not-for-sharing/);
    for(const name of ['series-01.dat','figure.svg','figure.json','SHA256SUMS','README.txt'])assert.ok(data.includes(name));
    const copy=await readPlotArchive(bytes);assert.equal(copy.model.curves.length,1);
    assert.equal(publicationSvg(copy.model,copy.settings),svg);
    assert.deepEqual([...copy.model.curves[0].errors.y.minus],[1,.5,NaN,.6]);
    assert.deepEqual([...copy.model.curves[0].gaps],[0,0,1,0]);
    assert.deepEqual(new Uint8Array(await (await plotArchive(copy.model,copy.settings)).arrayBuffer()),bytes);
    const altered=bytes.slice();
    const i=Buffer.from(altered).indexOf('1\t3\t0\t3');
    assert.ok(i>0);altered[i]=50;
    await assert.rejects(readPlotArchive(altered),/packageDigest/);
    await assert.rejects(readPlotArchive(bytes.subarray(0,-2)),/packageInvalid/);
    await assert.rejects(readPlotArchive(new Uint8Array(500)),/packageInvalid/);
});
test('large error plots require an explicit stride, keeping full numeric arrays',async()=>{
    const [,{errorColumn},{publicationSvg}]=await modules;
    const n=50001,curve={x:Float64Array.from({length:n},(_,i)=>i),y:new Float64Array(n).fill(1),label:'v'};
    curve.errors={y:errorColumn(curve,'y',{kind:'fixed',amount:.1})};
    assert.throws(()=>publicationSvg({curves:[curve]}),/errorLimit/);
    curve.errors.stride=1000;
    const svg=publicationSvg({curves:[curve]});
    assert.ok(svg.length<300000 && curve.errors.y.minus.length===n);
});

test('quoted scientific labels preserve delimiters, units, empty cells and escaped quotes',async()=>{
    const [{importPlotTable}]=await modules;
    const [x,y]=importPlotTable('"t, ps","Fe ""A"", (µB)", "O\t9"\r\n"1D-01",,".41"\r\n2,"-1",');
    assert.equal(x.xLabel,'t, ps');assert.equal(x.label,'Fe "A", (µB)');assert.equal(y.label,'O\t9');
    assert.deepEqual([...x.y],[NaN,-1]);assert.deepEqual([...y.y],[.41,NaN]);assert.equal(x.x[0],.1);
    assert.equal(importPlotTable('# columns: X\t"a,b"\n0\t7')[0].label,'a,b');
    assert.equal(importPlotTable('X   "Time, ns"  Z\n0  7  8')[0].label,'Time, ns');
    assert.equal(importPlotTable(',Energy\n0,1')[0].xLabel,'X');
    assert.throws(()=>importPlotTable('X,"broken\n0,1'),/line:1/);
    assert.throws(()=>importPlotTable('X,Y\n0,"1"x'),/line:2/);
    assert.throws(()=>importPlotTable('X,Y\n0,"1,25"'),/line:2/);
});
test('archives verify both the directory CRC and the actual data, including the checksum manifest',async()=>{
    const [,,,{plotArchive,readPlotArchive}]=await modules;
    const {zipCrc32}=await import('../web/structure/batch.mjs');
    assert.equal(zipCrc32(Buffer.from('123456789')),0xcbf43926);
    const buf=Buffer.from(await (await plotArchive({curves:[samples()[0]]},{})).arrayBuffer());
    const first=buf.readUInt32LE(buf.length-6);
    assert.equal(first,buf.indexOf('PK\x01\x02'));
    const last=buf.lastIndexOf('PK\x01\x02');
    for(const central of [first,last]){
        const archive=Buffer.from(buf);
        const local=archive.readUInt32LE(central+42);
        archive[central+16]^=1;archive[local+14]^=1;
        await assert.rejects(readPlotArchive(archive),/packageDigest/);
    }
});
