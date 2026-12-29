import test from 'node:test';
import assert from 'node:assert/strict';
import {curveSvg} from '../web/structure/analysis-figure.mjs';
import {defaultAppearance,legendOrder,pointSymbol,seriesStyle,sizeSyncPlan} from '../web/structure/plot-appearance.mjs';
import {plotSettings,plotStyle,publicationRange,publicationSvg,pickPlotSetting} from '../web/structure/publication-plot.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {plotPanel} from '../web/structure/figure-board.mjs';

const curve=(label,extra={})=>({label,x:[0,1,2],y:[1,2,1],...extra});
const archiveBytes=async(model,settings)=>new Uint8Array(await (await plotArchive(model,settings)).arrayBuffer());

test('batch size previews count only changes to compatible visible marks and never change the model',()=>{
    const source=curve('source',{markers:true,strokeWidth:3,pointSize:7});
    const line=curve('line',{strokeWidth:1,axis:'right',pointSize:9});
    const scatter=curve('scatter',{lineStyle:'none',pointSize:8});
    const points=curve('points',{pointsOnly:true});
    const weighted=curve('weights',{pointsOnly:true,radii:new Float32Array([1,2,3])});
    const mixed=curve('mixed',{markers:true,lineStyle:'dotted'});
    const same=curve('equal',{markers:true,strokeWidth:3,pointSize:7});
    const hidden=curve('off',{visible:false,markers:true});
    const curves=[source,hidden,line,scatter,points,weighted,mixed,same];
    const saved=structuredClone(curves);
    const plan=(key,from=source)=>sizeSyncPlan(curves,from,key);
    assert.deepEqual(plan('strokeWidth').targets,[line,mixed]);
    assert.deepEqual(plan('pointSize').targets,[scatter,points,mixed]);
    assert.deepEqual(plan('strokeWidth',scatter).targets,[]);
    assert.deepEqual(plan('pointSize',line).targets,[]);
    assert.deepEqual(plan('pointSize',weighted).targets,[]);
    assert.deepEqual(plan('pointSize',hidden).targets,[]);
    assert.deepEqual(plan('color').targets,[]);
    assert.deepEqual(plan('strokeWidth',{...source}).targets,[]);
    assert.deepEqual(curves,saved);
});

test('pending, auto or invalid source sizes never overwrite another series',()=>{
    const a=curve('a',{markers:true}),b=curve('b',{markers:true,strokeWidth:3,pointSize:9});
    for(const [key,min,max] of [['strokeWidth',0.25,24],['pointSize',1,64]]){
        for(const value of [undefined,'',NaN,Infinity,0,min-.01,max+.01,'2']){
            a[key]=value;
            const result=sizeSyncPlan([a,b],a,key);
            assert.equal(result.available,true);
            assert.deepEqual(result.targets,[]);
        }
        for(const value of [min,max]){
            a[key]=value;
            assert.deepEqual(sizeSyncPlan([a,b],a,key).targets,[b]);
        }
        b.visible=false;
        assert.equal(sizeSyncPlan([a,b],a,key).available,false);
        b.visible=true;
    }
});

test('an isolated sample after a gap respects the row interval when markers are on',()=>{
    const series={x:[0,1,2,3],y:[0,1,NaN,3],markers:true,pointStride:2};
    const render=markers=>curveSvg(series,x=>x,y=>y,1,{markers});
    assert.deepEqual([...render(true).matchAll(/<circle cx="([^"]+)"/g)].map(m=>Number(m[1])),[0]);
    assert.deepEqual([...render(false).matchAll(/<circle cx="([^"]+)"/g)].map(m=>Number(m[1])),[3]);
    assert.match(render(true),/L1\.00 1\.00\s*M3\.00 3\.00/);
});

test('auto range keeps the first and last visible markers in frame without changing pinned limits',()=>{
    const series=curve('line',{markers:true,pointSize:16,pointStrokeWidth:2});
    let g;
    publicationSvg({curves:[series]}, {},geometry=>g=geometry);
    assert.ok(g.px(0)-g.left>=9&&g.left+g.w-g.px(2)>=9,'end markers must not be clipped');
    publicationSvg({curves:[series]}, {xmin:0,xmax:2},geometry=>g=geometry);
    assert.deepEqual([g.xmin,g.xmax],[0,2]);
});

test('preview hit testing respects letterboxing, line gaps, skipped symbols and zero weights',()=>{
    const trace={x:[0,1,2,3],y:[1,1,1,1],gaps:[0,0,1,0]};
    const sparse={x:[0,1,2,3],y:[2,2,2,2],radii:[1,1,0,1],pointStride:2,pointsOnly:true};
    const state={config:plotSettings({width:1200,height:800,xmin:-1,xmax:4,ymin:0,ymax:3}),
        data:{title:'Test',xLabel:'time',curves:[trace,sparse,curve('hidden',{visible:false})]}};
    publicationSvg(state.data,state.config,g=>state.geometry=g);
    const g=state.geometry,rect={left:12,top:65,width:600,height:500};
    const hit=(x,y)=>pickPlotSetting(state,rect,12+x/2,115+y/2);
    assert.equal(hit(32,-20),undefined);
    assert.equal(hit(500,20),'title');
    assert.equal(hit(500,g.keyBox.y+6),'legend');
    assert.equal(hit(g.left,g.py(1)),'frameColor');
    assert.equal(hit(g.px(.5),g.py(1)),trace);
    assert.equal(hit(g.px(1.5),g.py(1)),'xmin');
    assert.equal(hit(g.px(0),g.py(2)),sparse);
    for(const x of [1,2,3])assert.equal(hit(g.px(x),g.py(2)),'xmin');
});

test('points-only rendering preserves the connected-line marker choice in styles, panels and packages',async()=>{
    const count=svg=>(svg.match(/<circle cx=/g)||[]).length;
    const render=c=>publicationSvg({curves:[c]},{legend:'none'});
    for(const markers of [false,true]){
        const raw=curve('switch',{markers,pointStride:2,lineStyle:'none',pointSize:7});
        const model={curves:[raw]};
        assert.equal(count(render(raw)),2);
        const saved=plotStyle({},[raw]).series[0];
        const panel=plotPanel(model,{}).panel;
        const restored=(await readPlotArchive(await archiveBytes(model,{}))).model.curves[0];
        for(const c of [seriesStyle(raw),saved,panel.model.curves[0],restored]){
            assert.equal(c.markers,markers);
            assert.equal(c.pointStride,2);
            assert.equal(c.pointSize,7);
            assert.equal(count(render({...raw,...c})),2);
            assert.equal(count(render({...raw,...c,lineStyle:'dotted'})),markers?2:0);
        }
    }
    const fixed=curve('weighted',{pointsOnly:true,markers:false,radii:[2,0,4]});
    assert.equal(count(render(fixed)),2);
});

test('only packages that need new style semantics require a new reader',async()=>{
    const version=async c=>{
        const raw=await archiveBytes({curves:[curve('fixture',c)]},{});
        return Number(Buffer.from(raw).toString().match(/"version": (\d+)/)[1]);
    };
    assert.equal(await version({dash:true}),1);
    assert.equal(await version({pointsOnly:true}),2);
    assert.equal(await version({lineStyle:'none'}),3);
    assert.equal(await version({pointsOnly:true,hollow:true}),3);
});

test('frame edges, major and minor ticks, and both grid levels obey appearance settings',()=>{
    const cfg={width:1400,height:1000,size:18,legend:'none',xmin:0,xmax:4,xstep:2,ymin:0,ymax:4,ystep:2,
        frameLeft:true,frameRight:false,frameTop:false,frameBottom:true,frameColor:'#112233',frameWidth:2,frameStyle:'dashed',
        tickLeft:true,tickRight:false,tickTop:true,tickBottom:true,tickLength:9,minorLength:4,tickDirection:'both',
        xMinor:1,yMinor:1,gridX:true,gridY:false,gridColor:'#aabbcc',gridWidth:1.5,gridStyle:'dotted',
        minorGridX:true,minorGridY:false,minorGridColor:'#ddeeff',minorGridWidth:.75,minorGridStyle:'dashdot'};
    const svg=publicationSvg({curves:[curve('axis')]},cfg);
    const count=(re)=>[...svg.matchAll(re)].length;
    assert.equal(count(/stroke="#112233" stroke-width="2" stroke-dasharray="7 5"/g),2,'only left and bottom frame edges render');
    assert.equal(count(/stroke="#aabbcc" stroke-width="1.5" stroke-dasharray="2 4"/g),3,'the three major x grids render');
    assert.equal(count(/stroke="#ddeeff" stroke-width="0.75" stroke-dasharray="9 4 2 4"/g),2,'one x minor grid between each adjacent major pair');
    assert.equal(count(/stroke="#112233" stroke-width="2"\/>/g),15,'major and minor tick marks render on the three enabled tick sides');
    assert.match(svg,/V[^" ]+|H[^" ]+/);

    const out=publicationSvg({curves:[curve('axis')]},{...cfg,tickDirection:'out',tickTop:false,grid:false});
    assert.doesNotMatch(out,/stroke="#aabbcc"|stroke="#ddeeff"/,'grid master switch hides both grid levels');
    assert.equal((out.match(/stroke="#112233" stroke-width="2" stroke-dasharray="7 5"/g)||[]).length,2);
    assert.equal(plotSettings({}).tickDirection,defaultAppearance.tickDirection);
});

test('legend columns and rank reorder labels without changing plotted curve order',()=>{
    const curves=[curve('third',{color:'#aa0001',legendRank:2}),curve('first',{color:'#00aa02',legendRank:0}),
        curve('fourth',{color:'#0000aa',legendRank:3}),curve('second',{color:'#aa00aa',legendRank:1})];
    assert.deepEqual(legendOrder(curves),[1,3,0,2]);
    const positions=[];
    const svg=publicationSvg({curves},{width:1500,height:1000,size:20,legend:'top',legendColumns:2},g=>positions.push(g));
    const labels=['first','second','third','fourth'].map(name=>svg.indexOf('>'+name+'</text>'));
    assert.ok(labels.every(i=>i>=0));
    assert.ok(labels[0]<labels[1]&&labels[1]<labels[2]&&labels[2]<labels[3],'legend entries follow rank order');
    assert.equal(positions.length,1);
    assert.ok(positions[0].keyBox.h > 2*20,'two columns produce two rows for four legend entries');
    const curveStrokes=[...svg.matchAll(/<path d="M[^\"]+" fill="none" stroke="(#[0-9a-f]{6})"/gi)].map(m=>m[1]);
    assert.deepEqual(curveStrokes.slice(-4),curves.map(c=>c.color),'curve drawing retains original input order and color association');
    const settings=plotSettings({legendColumns:2});
    assert.equal(settings.legendColumns,2);
});

test('scatter symbols render all supported shapes and preserve per-point weights',()=>{
    const px=x=>100+x*20,py=y=>200-y*20;
    const tags=['circle','square','diamond','triangle','cross'];
    const rendered=tags.map(pointShape=>curveSvg(curve(pointShape,{pointsOnly:true,pointShape,color:'#2478aa'}),px,py,1));
    assert.match(rendered[0],/<circle cx="100\.00" cy="180\.00" r="2\.600"/);
    assert.match(rendered[1],/<rect x="97\.400" y="177\.400" width="5\.200" height="5\.200"/);
    assert.match(rendered[2],/<polygon points="100\.000,177\.400 102\.600,180\.000 100\.000,182\.600 97\.400,180\.000"/);
    assert.match(rendered[3],/<polygon points="100\.000,177\.400 102\.600,182\.600 97\.400,182\.600"/);
    assert.match(rendered[4],/<path d="M97\.400 180\.00h5\.200 M100\.00 177\.400v5\.200"/);
    const weighted=curveSvg(curve('weighted',{pointsOnly:true,pointShape:'circle',radii:[1,3,6],pointStride:2,color:'#2478aa'}),px,py,1);
    assert.deepEqual([...weighted.matchAll(/<circle [^>]* r="([\d.]+)"/g)].map(m=>Number(m[1])),[1,6]);
    assert.equal((curveSvg(curve('zero weight',{pointsOnly:true,radii:[0,2,0]}),px,py,1).match(/<circle /g)||[]).length,1,
        'zero weights do not create visible symbols');
    assert.equal(pointSymbol(seriesStyle({pointFill:'none',pointShape:'square'}),5,7,2,'#123456',1),
        '<rect x="3.000" y="5.000" width="4.000" height="4.000" fill="none" stroke="#123456" stroke-width="1.650" stroke-linejoin="round"/>');
});

test('appearance templates contain only approved settings and style fields',async()=>{
    const raw={...defaultAppearance,frameColor:'#123abc',tickDirection:'both',xMinor:3,minorGridX:true,legendColumns:2,
        legendBorder:true,legendBold:true,privatePath:'C:\\private\\fixture.csv',title:'SECRET TITLE'};
    const curves=[curve('SECRET CURVE',{color:'#abcdef',lineStyle:'dashdot',pointShape:'diamond',pointSize:7,pointStride:2,
        legendRank:4,sourcePath:'C:\\private\\source.csv',x:[111,222,333],y:[444,555,666]})];
    const style=plotStyle(raw,curves);
    const json=JSON.stringify(style);
    assert.doesNotMatch(json,/SECRET|private|fixture\.csv|source\.csv|111|222|333|444|555|666/);
    const expected={...plotSettings(raw)};
    for(const key of ['xmin','xmax','xstep','ymin','ymax','ystep','rmin','rmax','rstep'])delete expected[key];
    assert.deepEqual(style.settings,expected);
    assert.equal(style.series[0].pointShape,'diamond');
    assert.equal(style.series[0].pointStride,2);
    assert.equal(style.series[0].legendRank,4);
    assert.equal(style.series[0].lineStyle,'dashdot');
});

test('appearance and weighted scatter survive figure package round trip',async()=>{
    const settings={width:1400,height:1000,size:18,legend:'top',legendColumns:2,legendBorder:true,legendBorderColor:'#778899',
        legendBorderWidth:1.5,legendColor:'#123456',legendBold:true,frameColor:'#234567',frameWidth:2,frameStyle:'dotted',
        frameRight:false,tickDirection:'in',tickLength:7,minorLength:3,xMinor:2,yMinor:1,gridX:true,gridY:false,
        minorGridX:true,minorGridY:true,minorGridColor:'#abcdef',minorGridStyle:'dashdot',minorGridWidth:1.25};
    const model={title:'Synthetic fixture',privatePath:'C:\\secret\\data.csv',curves:[
        curve('weighted scatter',{pointsOnly:true,color:'#117733',pointShape:'diamond',pointFill:'white',pointSize:8,
            pointStride:2,legendRank:1,radii:[1,3,5]}),
        curve('line',{color:'#aa3355',lineStyle:'dashed',strokeWidth:2.5,legendRank:0})]};
    const bytes=await archiveBytes(model,settings);
    const copy=await readPlotArchive(bytes);
    assert.equal(copy.settings.legendColumns,2);
    assert.equal(copy.settings.frameStyle,'dotted');
    assert.equal(copy.settings.minorGridStyle,'dashdot');
    assert.equal(copy.model.curves[0].pointShape,'diamond');
    assert.equal(copy.model.curves[0].pointStride,2);
    assert.deepEqual([...copy.model.curves[0].radii],[1,3,5]);
    assert.equal(copy.model.curves[1].lineStyle,'dashed');
    assert.deepEqual(await archiveBytes(copy.model,copy.settings),bytes,'re-export keeps style metadata and payload byte-for-byte');
    const archiveText=Buffer.from(bytes).toString('utf8');
    assert.doesNotMatch(archiveText,/C:\\secret|privatePath/);
});

test('illegal global and per-series appearance values are rejected',()=>{
    const badSettings=[
        {frameColor:'red'},{frameWidth:0},{gridStyle:'wave'},{tickDirection:'sideways'},
        {xMinor:1.5},{yMinor:10},{minorLength:-1},{tickLength:41},{legendColumns:1.5},
        {legendColumns:9},{legendSize:7},{legendBorderColor:'#12345g'}
    ];
    for(const value of badSettings)assert.throws(()=>plotSettings(value),undefined,JSON.stringify(value));
    const badSeries=[
        {lineStyle:'wavy'},{strokeWidth:25},{pointShape:'star'},{pointFill:'gradient'},
        {pointFillColor:'#12'},{pointStroke:'mystery'},{pointStrokeWidth:13},
        {pointStride:0},{pointStride:1.5},{legendRank:-1},{legendRank:1.25}
    ];
    for(const value of badSeries)assert.throws(()=>seriesStyle(value),undefined,JSON.stringify(value));
    assert.throws(()=>plotStyle({xMinor:-1},[]));
});

test('markers use source rows even when the line collapses into one pixel',()=>{
    const x=Array.from({length:10},(_,i)=>i*1e-8),y=x.map((_,i)=>i);
    const series={x,y,markers:true,label:'Dense'};
    const draw=(patch={})=>publicationSvg({curves:[{...series,...patch}]},{legend:'none',xmin:-1,xmax:1,ymin:0,ymax:9});
    const dots=svg=>[...svg.matchAll(/<circle cx="[^"]+" cy="([^"]+)"/g)].map(m=>Number(m[1]));
    const all=dots(draw());
    assert.equal(all.length,10);
    assert.equal(new Set(all).size,10);
    assert.deepEqual(dots(draw({pointStride:2})),all.filter((_,i)=>i%2===0));
    assert.deepEqual(dots(draw({pointStride:2,y:y.map((v,i)=>i===4?NaN:v)})),[all[0],all[2],all[6],all[8]]);
    assert.equal(dots(draw({markers:false})).length,0);
});

test('all marked lines share a 120,000 symbol budget and report the dense visible series',()=>{
    const x=Float64Array.from({length:120000},(_,i)=>i),y=new Float64Array(x.length).fill(2);
    const dense={label:'Dense',x,y,markers:true};
    const range=(...curves)=>publicationRange({curves});
    assert.doesNotThrow(()=>range({...dense,visible:false},dense));
    assert.throws(()=>range({...dense,visible:false},dense,curve('last',{markers:true})),
        e=>e.message==='packageSize'&&e.reason==='markerLimit'&&e.markerSeries===1);
    assert.doesNotThrow(()=>range({...dense,pointStride:2},{...dense,pointStride:2}));
});

test('the stride action names the actual largest visible series, and only thins its existing line markers',()=>{
    const series=(n,opts={})=>({label:'dense',x:Float64Array.from({length:n},(_,i)=>i),y:new Float64Array(n).fill(2),markers:true,...opts});
    const crowded=(...curves)=>{
        try{publicationRange({curves},{width:1440});}
        catch(e){assert.equal(e.reason,'markerLimit');return e;}
        assert.fail('Expected marker limit');
    };
    const hidden=series(360000,{visible:false}),early=series(80001),last=series(270000,{pointStride:3});
    const error=crowded(hidden,early,last);
    assert.equal(error.markerSeries,2);
    assert.equal(error.markerCount,170001);
    assert.equal(error.seriesMarkers,90000);
    assert.equal(error.suggestedStride%3,0);
    assert.ok(error.suggestedStride>3&&error.suggestedStride<=1000000);
    assert.doesNotThrow(()=>publicationRange({curves:[hidden,early,{...last,pointStride:error.suggestedStride}]}));
    assert.equal(last.pointStride,3);
    assert.equal(crowded(early,early,last).suggestedStride,undefined,'one adjustment cannot fix this chart');
    assert.equal(crowded(early,{...last,lineStyle:'none'}).suggestedStride,undefined,'never hide independent symbols');
    assert.equal(crowded(early,{...last,pointsOnly:true}).suggestedStride,undefined);
    assert.equal(crowded(early,{...last,radii:new Float32Array(last.x.length).fill(1)}).suggestedStride,undefined);
    const sparse=series(200000);
    for(let i=0;i<sparse.x.length;i+=2)sparse.y[i]=NaN;
    const gap=crowded(early,sparse);
    assert.equal(gap.markerCount,180001);
    if(gap.suggestedStride)assert.ok(gap.suggestedStride%2,'a stride selecting no usable row must not be suggested');
});
