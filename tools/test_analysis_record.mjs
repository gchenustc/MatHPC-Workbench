// Hand-checkable synthetic metadata; no external files, cluster or storage.
import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32} from 'node:zlib';
import {analysisBasename,analysisNote,msdRecord,rdfRecord,xrdRecord,withAnalysisNote} from '../web/structure/analysis-record.mjs';
import {annotatePng,figureGeometry,figureSvg} from '../web/structure/analysis-figure.mjs';
import {resultContext} from '../web/structure/panel-controls.mjs';

test('Analysis record: MSD with explicit frames, units and origin averaging survives form edits',()=>{
    const result={start:1,end:3,dt:.25,withSteps:true,unit:'Å²',timeUnit:'fs',positions:'mic',
        drift:'none',selection:{atoms:2},averageOrigins:true};
    const rec=msdRecord('C:\\private\\secret.xyz',result);
    assert.equal(rec.source,'secret.xyz');
    result.end=11;result.dt=1;
    const note=analysisNote(rec);
    assert.match(note,/frames 2–4 .*Å², fs .*time-origin mean .*0\.25 fs\/step.*N=2/);
    assert.doesNotMatch(note,/private|secret|2–12/);
    const data='# MSD\n# clock\ntime\tMSD\n0\t0\n0.25\t1\n';
    const out=withAnalysisNote(data,note);
    assert.deepEqual(out.split('\n').slice(1),data.split('\n').slice(1));
    assert.equal(analysisBasename('/private/test\n.tsv'),'test .tsv');
});

test('Analysis record: RDF distinguishes disjoint windows, counts and surface normalization',()=>{
    const r={start:0,end:15,range:4,bins:20,cutoff:2.8,stride:2,units:'Å',basis:'element',
        windows:[{start:0,end:4},{start:11,end:15}]};
    const counts=analysisNote(rdfRecord('source.dump',{...r,mode:'counts'}));
    assert.match(counts,/frames 1–5, 12–16 .*neighbors\/center\/bin.*stride=2.*rc=2\.8/);
    assert.doesNotMatch(counts,/1–16|source.dump/);
    const plane=analysisNote(rdfRecord('source.dump',{...r,mode:'plane'}));
    assert.match(plane,/2D g\(r\), annular shells/);
    assert.match(analysisNote(rdfRecord('source.dump',{...r,mode:'bulk'})),/3D g\(r\), spherical shells/);
});

test('Analysis record: the full XRD note survives SVG and PNG without disclosing a file name',async()=>{
    const record=xrdRecord('private.cif',{min:10,max:90,fwhm:.15,wavelength:1.5406,step:.02},{index:6,draft:true});
    const note=analysisNote(record);
    assert.match(note,/frames 7 .*2θ \(°\).*Imax=100.*λ=1.5406 Å.*edited copy/);
    assert.doesNotMatch(note,/private/);
    const svg=figureSvg({note,title:'XRD',xLabel:'2θ (°)',yLabel:'I (%)',curves:[{x:[10,90],y:[100,50]}]});
    assert.ok(svg.includes('<desc>'+note+'</desc>'));
    // Minimal PNG envelope: this tests only chunk ordering and iTXt, not rasterization.
    const input=new Blob([Buffer.from('89504e470d0a1a0a0000000049454e44ae426082','hex')]);
    const bytes=Buffer.from(await annotatePng(input,note).arrayBuffer());
    assert.equal(bytes.toString('ascii',12,16),'iTXt');
    assert.equal(bytes.toString('ascii',16,32),'Description\0\0\0\0\0');
    assert.equal(bytes.toString('utf8',32,bytes.length-16),note);
    assert.equal(bytes.readUInt32BE(8),bytes.length-32);
    assert.equal(bytes.readUInt32BE(bytes.length-16),crc32(bytes.subarray(12,bytes.length-16)));
    assert.equal(bytes.toString('ascii',bytes.length-8,bytes.length-4),'IEND');
});

test('analysis figures retain the only sample on a large, signed or constant X coordinate',()=>{
    for(const x of [0,.01,2**52,2**53,-(2**52),-(2**53),1e305,Number.MAX_VALUE,-Number.MAX_VALUE]){
        for(const pointsOnly of [false,true]){
            const model={curves:[{x:[NaN,x],y:[0,42],pointsOnly,label:'sample'}],guides:[{x}]};
            const g=figureGeometry(model);
            assert.ok(g.xmin<g.xmax&&Number.isFinite(g.xmin)&&Number.isFinite(g.xmax));
            assert.equal(g.px(x),g.left+g.w/2);
            const svg=figureSvg(model);
            assert.doesNotMatch(svg,/NaN|Infinity/);
            assert.ok(svg.includes('>'+x+'</text>'));
            const marks=svg.split('clip-path="url(#plot)"')[1];
            const pt=marks.match(/<circle cx="([^"]+)" cy="([^"]+)"/);
            assert.ok(pt,'the measured sample must have an actual symbol');
            assert.ok(Math.abs(Number(pt[1])-g.px(x))<.01&&Math.abs(Number(pt[2])-g.py(42))<.01);
        }
    }
});

test('analysis curves display one fallback marker per coincident run without marking ordinary curves',()=>{
    const data=curve=>figureSvg({curves:[curve]}).split('clip-path="url(#plot)"')[1];
    const x=[2,2,2,3,3],y=[1,1,1,5,5],gaps=[false,false,false,true,false];
    assert.equal(data({x,y,gaps}).match(/<circle /g)?.length,2);
    assert.doesNotMatch(data({x,y}),/<circle /);
    assert.equal(data({x,y,gaps,pointsOnly:true}).match(/<circle /g)?.length,5);
});

test('analysis ticks remain distinct and consistent with the projection for small changes at large offsets',()=>{
    for(const [lo,hi] of [[1e10,1e10+1],[-1e15,-1e15+1],[2**53,2**53+2],[0,Number.MIN_VALUE]]){
        const model={curves:[{x:[lo,hi],y:[lo,hi]}]};
        const {xTicks,yTicks,px,py,left,top,w,h}=figureGeometry(model);
        assert.ok(new Set(yTicks.filter(Boolean)).size>=2,'Y labels must distinguish the measured range');
        for(const [labels,project,origin,span] of [[xTicks,px,left,w],[yTicks,py,top,h]]){
            const shown=labels.filter(Boolean);
            assert.ok(shown.length>=2);
            assert.equal(new Set(shown).size,shown.length);
            labels.forEach((label,i)=>{
                if(label)assert.ok(Math.abs((project(+label)-origin)/span-i/4)<.002,label);
            });
        }
        assert.doesNotMatch(figureSvg(model),/NaN|Infinity/);
    }
});

test('analysis curves, guide and shaded interval project finite very large values without overflow',()=>{
    const max=Number.MAX_VALUE;
    for(const [a,b] of [[1e307,1.1e307],[-max,max],[max,max],[-max,-max]]){
        const m={curves:[{x:[a,b],y:[b,a],pointsOnly:true,hollow:true}],regions:[{lo:-max,hi:max}],guides:[{x:b}]};
        const g=figureGeometry(m);
        for(const v of [a,b]){
            assert.ok(Number.isFinite(g.px(v))&&Number.isFinite(g.py(v)));
            assert.ok(g.px(v)>=g.left&&g.px(v)<=g.left+g.w);
            assert.ok(g.py(v)>=g.top&&g.py(v)<=g.top+g.h);
        }
        const svg=figureSvg(m);
        assert.doesNotMatch(svg,/NaN|Infinity/);
        assert.equal(svg.split('clip-path="url(#plot)"')[1].match(/<circle /g)?.length,2);
    }
});

test('Analysis context: editing an in-flight request leaves the old output visibly stale until rerun',()=>{
    const field={value:'10'},panel={},chart={};
    const context=resultContext([panel,chart],[field],()=>true,undefined,()=>'stale');
    const first=context.start();
    field.value='12';
    context.complete(first);
    assert.equal(panel.textContent,'stale');
    assert.equal(chart.hidden,false);
    context.complete(context.start());
    assert.equal(panel.hidden,true);
    context.sourceChanged();
    assert.equal(chart.textContent,'stale');
});
