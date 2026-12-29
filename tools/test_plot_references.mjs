import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {plotSettings,publicationSvg,publicationRange,plotStyle,pickPlotSetting} from '../web/structure/publication-plot.mjs';
import {plotReferences,referenceLimit} from '../web/structure/plot-references.mjs';
import {initialReference} from '../web/structure/plot-reference-controls.mjs';
import {plotPanel,blankBoard,composeBoard} from '../web/structure/figure-board.mjs';
import {readStoredArchive,batchArchive} from '../web/structure/batch.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';

const line={kind:'line',axis:'y',value:10,color:'#ba3000',lineStyle:'dashdot',width:3,label:'Target'};
const band={kind:'band',axis:'x',lo:10,hi:100,color:'#008878',opacity:19,label:'Sample'};
const curve={label:'A',x:[1,10,100,1000],y:[1,10,100,1000],color:'#2777ff'};
const model={xLabel:'Time (ps)',yLabel:'T (K)',curves:[curve]};
const fixed={xmin:1,xmax:1000,ymin:1,ymax:1000,legend:'none'};
const log={...fixed,xScale:'log10',yScale:'log10'};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b);
function render(references,cfg=log,base=model){
    const warnings=[],data={...base,references},config=plotSettings(cfg);
    let geometry;
    const svg=publicationSvg(data,cfg,g=>geometry=g,{warning:k=>warnings.push(k)});
    assert.doesNotMatch(svg,/\b(?:NaN|Infinity)\b|(?:width|height)="-/);
    return {geometry,svg,warnings,data,config};
}
const zipBytes=async(data,cfg)=>new Uint8Array(await (await plotArchive(data,cfg)).arrayBuffer());
const text=(files,name)=>new TextDecoder().decode(files.get(name));

test('new marks start near the visual midpoint even for a very large time origin',()=>{
    const view={geometry:{xmin:999999950,xmax:1000000052,ymin:.01,ymax:100},config:log};
    assert.deepEqual(initialReference(view,'y',false),{value:1});
    assert.deepEqual(initialReference(view,'y',true),{lo:.1,hi:10});
    for(const xScale of ['linear','log10']){
        view.config={xScale};
        const {lo,hi}=initialReference(view,'x',true);
        assert.ok(Math.abs(lo-999999975.5)<.00001&&Math.abs(hi-1000000026.5)<.00001);
        assert.ok(Math.abs(initialReference(view,'x',false).value-1000000001)<.00001);
    }
    view.geometry.xmin=Number.MIN_VALUE;view.geometry.xmax=Number.MAX_VALUE;
    const limits=initialReference(view,'x',true);
    assert.ok(limits.lo>0&&limits.hi>limits.lo&&Number.isFinite(limits.hi));
});

test('line and band coordinates use original units on every log and reverse combination',()=>{
    for(const xReverse of [true,false])for(const yReverse of [true,false]){
        for(const xScale of ['linear','log10'])for(const yScale of ['linear','log10']){
            const refs=[line,band,{...line,axis:'x',value:100},{...band,axis:'y'}];
            const {geometry:g,svg,warnings}=render(refs,{...fixed,xReverse,yReverse,xScale,yScale});
            const [y,bx,x,by]=g.references;
            near(y.from,g.py(10));near(x.from,g.px(100));
            near(bx.from,Math.min(g.px(10),g.px(100)));near(by.to,Math.max(g.py(10),g.py(100)));
            near(bx.to-bx.from,g.w*(xScale==='log10'?1/3:90/999));
            near(by.to-by.from,g.h*(yScale==='log10'?1/3:90/999));
            assert.match(svg,/stroke="#ba3000" stroke-width="3" stroke-dasharray="9 4 2 4"/);
            assert.match(svg,/fill="#008878" fill-opacity="0.19"/);
            assert.ok(svg.indexOf('#008878')<svg.indexOf('#ba3000')&&svg.indexOf('#ba3000')<svg.indexOf('#2777ff'));
            assert.deepEqual(warnings,[]);
        }
    }
});

test('outside references never extend the data domain or project invalid log values',()=>{
    const refs=[{...line,value:-1},{...line,axis:'x',value:1e305},{...band,lo:-1e307,hi:10},
        {...band,lo:1000,hi:2000},{...band,axis:'y',lo:1,hi:1e306}];
    assert.deepEqual(publicationRange({...model,references:refs},{}),publicationRange(model,{}));
    const {geometry:g,warnings,svg}=render(refs);
    assert.deepEqual(warnings.sort(),['referenceCut','referenceCut','referenceOutside','referenceOutside','referenceOutside']);
    near(g.references[2].from,g.left);near(g.references[2].to,g.px(10));near(g.references[4].to-g.references[4].from,g.h);
    assert.doesNotMatch(svg,/Target|#ba3000/);
    assert.match(render([{...line,value:1}]).svg,/Target/);
    assert.match(render([{...line,value:1000}]).svg,/Target/);
});

test('reference hit targets use the same plot geometry, with curves and legend taking priority',()=>{
    const result=render([line,band],{...log,xReverse:true,yReverse:true,legend:'upper-right'});
    const g=result.geometry,{keyBox:b}=g,rect={top:12,left:50,width:720,height:495};
    const pick=(x,y)=>pickPlotSetting(result,rect,50+x*.5,12+22.5+y*.5);
    assert.equal(pick(g.px(10),g.py(10)),curve);
    assert.equal(pick(g.px(600),g.py(10)),'reference-0');
    assert.equal(pick(g.px(30),g.py(800)),'reference-1');
    assert.equal(pick(g.left,g.py(10)),'frameColor');
    assert.equal(pick(b.x+b.w/2,b.y+b.h/2),'legend');
    for(const e of g.references){
        const box=e.labelBox;
        assert.equal(pick(box.x+box.w/2,box.y+box.h/2),'reference-'+e.index);
    }
});

test('labels avoid drawn samples, the inside legend and each other, or explicitly warn',()=>{
    const series={...curve,x:[750,950],y:[520,522]};
    for(const curves of [[series],[series,{...series,y:[480,478]}]]){
        const {geometry:g}=render([{...line,value:500,label:'A long name'}],fixed,{...model,curves});
        const b=g.references[0].labelBox;
        for(const c of curves){
            const ys=c.y.map(g.py);
            assert.ok(b.x+b.w<g.px(750)||b.x>g.px(950)||b.y>Math.max(...ys)||b.y+b.h<Math.min(...ys));
        }
    }
    const packed=Array.from({length:referenceLimit},()=>({...line,label:'多'.repeat(72)}));
    const dense=render(packed,{...log,width:700,height:510,size:25,legend:'upper-right'});
    const boxes=[dense.geometry.legendBox];
    for(const {labelBox:b} of dense.geometry.references){
        if(!b)continue;
        for(const a of boxes)assert.ok(b.x+b.w<=a.x||a.x+a.w<=b.x||b.y+b.h<=a.y||a.y+a.h<=b.y);
        boxes.push(b);
    }
    assert.ok(dense.warnings.includes('referenceShort'));assert.ok(dense.warnings.includes('referenceHidden'));
    assert.match(dense.svg,/…/);
});

test('invalid drafts fail closed and unrelated fields never leave the editor',()=>{
    for(const ref of [null,{}, {...line,axis:'z'},{...line,kind:'raw'},{...line,value:null},{...line,value:'1'},
        {...line,value:Infinity},{...line,width:.1},{...line,width:25},{...line,lineStyle:'none'},
        {...line,color:'red" onclick="foo'},{...line,label:'x'.repeat(73)},{...line,label:'\t'},{...line,label:'\ud800'},
        {...band,lo:100},{...band,hi:NaN},{...band,opacity:0},{...band,opacity:.5},{...band,opacity:101}]){
        assert.throws(()=>publicationSvg({...model,references:[ref]}),/reference/);
    }
    for(const list of [null,{},new Array(1),Array(referenceLimit+1).fill(line)])assert.throws(()=>plotReferences(list),/reference/);
    assert.deepEqual(plotReferences([{...line,privateInfo:'hidden',path:'local',onclick:'test'}]),[line]);
    const text='A"<foo> & 🧪';
    const {svg,config}=render([{...line,label:text}]);
    assert.match(svg,/A&quot;&lt;foo&gt; &amp; 🧪/);assert.doesNotMatch(svg,/<foo>/);
    assert.ok(!JSON.stringify(plotStyle({...config,references:[line]},[curve],true)).includes('Target'));
});

test('old output remains stable without references, v5 replays annotations without changing any DAT row',async()=>{
    const legacy=readStoredArchive(await zipBytes(model,{}));
    assert.equal(JSON.parse(text(legacy,'figure.json')).version,1);
    assert.equal(render(undefined).svg,render([]).svg);
    const withData={...model,guides:[{x:3}],regions:[{lo:1,hi:5}],axisAnnotations:{hlines:[{value:7}]},
        references:[{...line,privateInfo:'DO_NOT_SAVE'},band,{...line,value:1e12}]};
    const config={...log,xReverse:true};
    const bytes=await zipBytes(withData,config),files=readStoredArchive(bytes);
    const meta=JSON.parse(text(files,'figure.json'));
    assert.equal(meta.version,5);assert.equal(meta.plot.references.length,3);
    assert.doesNotMatch(text(files,'figure.json'),/DO_NOT_SAVE/);
    assert.match(text(files,'README.txt'),/Reference lines[\s\S]*参考线/);
    assert.equal(text(files,'series-01.dat'),text(legacy,'series-01.dat'));
    const {model:copy,settings}=await readPlotArchive(bytes);
    assert.deepEqual(copy.references,plotReferences(withData.references));
    assert.equal(publicationSvg(copy,settings),text(files,'figure.svg'));
    assert.equal(publicationSvg(copy,settings),publicationSvg(withData,config));
    for(const bad of [{...meta,version:4},{...meta,plot:{...meta.plot,references:[{...line,width:0}]}}]){
        files.set('figure.json',new TextEncoder().encode(JSON.stringify(bad)));
        const payload=[...files].filter(([name])=>name!=='SHA256SUMS').map(([name,bytes])=>({name,bytes}));
        const hashes=payload.map(f=>createHash('sha256').update(f.bytes).digest('hex')+'  '+f.name).join('\n')+'\n';
        const modified=batchArchive([...payload,{name:'SHA256SUMS',text:hashes}]);
        await assert.rejects(readPlotArchive(await modified.arrayBuffer()),/^Error: packageInvalid$/);
    }
});

test('board copies editable marks, reports clipping and preserves literal url(#plot) text',()=>{
    const annotations=[{...line,label:'url(#plot)'},{...band,lo:-2},{...line,value:1e99}];
    const panel=plotPanel({...model,references:annotations},log).panel;
    annotations[0].label='changed later';
    const board=blankBoard();
    board.panels.push(panel,structuredClone(panel));
    const {svg,preflight}=composeBoard(board);
    assert.doesNotMatch(svg,/changed later/);
    for(const index of [0,1]){
        assert.ok(svg.includes('clip-path="url(#plot-'+index+')"'));
        assert.deepEqual(preflight.filter(p=>p.panel===index).map(p=>p.code).sort(),['referenceCut','referenceOutside']);
    }
    assert.equal(svg.split('>url(#plot)</text>').length,3);
});
