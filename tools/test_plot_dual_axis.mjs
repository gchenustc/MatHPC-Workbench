import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationRange,publicationSvg,plotSettings,plotStyle,withinPlot,pickPlotSetting} from '../web/structure/publication-plot.mjs';
import {seriesAxes,axisUnits,sideCaption,splitUnits,plotFilters,xUnitGroups} from '../web/structure/plot-ordinate-controls.mjs';
import {exportProvenanceJSON} from '../web/structure/wb11-export-provenance.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {plotPanel} from '../web/structure/figure-board.mjs';
import {replicateMean} from '../web/structure/plot-uncertainty.mjs';
import {readPlotTable,plotTableCurves} from '../web/structure/plot-data.mjs';

const x=[0,1,2],xUnit='ps';
const temp={label:'Temperature (K)',unit:'K',xUnit,x,y:[100,200,400],color:'#17649c'};
const pressure={label:'Pressure (GPa)',unit:'GPa',xUnit,x,y:[1,3,4],color:'#db6734',yAxis:'right'};
const chart={curves:[temp,pressure],xLabel:'Time (ps)',yLabel:'T (K)',rLabel:'P (GPa)'};
const limits={ymin:100,ymax:400,rmin:1,rmax:4,tickRight:true};
const render=(data=chart,raw=limits,options)=>{
    const config=plotSettings(raw);
    let geometry;
    const svg=publicationSvg(data,config,g=>geometry=g,options);
    assert.doesNotMatch(svg,/\b(?:NaN|Infinity|undefined)\b|width="-/);
    return {geometry,data,config,svg};
};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b);
const pick=(s,x,y)=>pickPlotSetting(s,{left:30,top:10,width:s.config.width/2,height:s.config.height/2},30+x/2,10+y/2);

test('dual Y projections and picking stay independent across linear/log and flipped axes',()=>{
    const untouched=structuredClone(chart);
    const modes=['linear','log10'],directions=[false,true];
    for(const yScale of modes)for(const rScale of modes)for(const yReverse of directions)
        for(const rReverse of directions)for(const xReverse of directions){
            const s=render(chart,{...limits,xReverse,yScale,rScale,yReverse,rReverse}),g=s.geometry;
            const pixel=(v,log,reverse)=>{
                const u=log==='log10'?Math.log(v)/Math.log(4):(v-1)/3;
                return g.top+(reverse?u:1-u)*g.h;
            };
            near(g.py(200),pixel(2,yScale,yReverse));
            near(g.pr(3),pixel(3,rScale,rReverse));
            near(g.px(2),g.left+(xReverse?0:g.w));
            // Flipping just one linear axis makes these samples coincide.
            // An exact tie selects the last drawn (topmost) series.
            const overlap=yScale==='linear'&&rScale==='linear'&&yReverse!==rReverse;
            assert.equal(pick(s,g.px(1),g.py(200)),overlap?pressure:temp);
            assert.equal(pick(s,g.px(1),g.pr(3)),pressure);
            assert.equal(pick(s,g.left+g.w+19,g.top+g.h/2),'rstep');
            assert.equal(pick(s,s.config.width-15,g.top+g.h/2),'rLabel');
            assert.ok(s.svg.includes('← Temperature (K)')&&s.svg.includes('→ Pressure (GPa)'));
        }
    assert.deepEqual(chart,untouched);
});

test('references, bands and their label boxes use right Y coordinates in both directions',()=>{
    const data={...chart,references:[{axis:'r',kind:'line',value:3.5,label:'Target 3.5 GPa'},
        {axis:'r',kind:'band',lo:1.25,hi:2,label:'Window'}]};
    for(const rReverse of [false,true])for(const rScale of ['linear','log10']){
        const s=render(data,{...limits,rReverse,rScale}),g=s.geometry;
        const [line,band]=g.references;
        near(line.from,g.pr(3.5));
        const b=line.labelBox;
        assert.ok(b&&Math.min(Math.abs(b.y-line.from),Math.abs(b.y+b.h-line.from))<s.config.size);
        assert.equal(pick(s,b.x+b.w/2,b.y+b.h/2),'reference-0');
        near(band.from,Math.min(g.pr(1.25),g.pr(2)));
        near(band.to,Math.max(g.pr(1.25),g.pr(2)));
        assert.ok(band.labelBox&&band.labelBox.y>=band.from&&band.labelBox.y+band.labelBox.h<=band.to);
    }
    assert.throws(()=>render({...data,curves:[temp]}),/reference/);
});

test('right-only charts have no left title or arrows and do not inspect hidden samples',()=>{
    const only={...chart,curves:[{...temp,visible:false,y:[-1,0,1]},pressure]};
    const s=render(only,{...limits,yScale:'log10',rScale:'log10'}),g=s.geometry;
    assert.equal(g.ymin,undefined);
    assert.equal(g.py,undefined);
    assert.ok(g.pr);
    assert.doesNotMatch(s.svg,/T \(K\)|← |→ /);
    assert.match(s.svg,/P \(GPa\)/);
    assert.equal(pick(s,g.px(1),g.pr(3)),pressure);
    assert.deepEqual(seriesAxes(only.curves),{left:false,right:true});
    assert.equal(withinPlot(g,pressure,1,3),true);
    assert.equal(withinPlot(g,pressure,1,200),false);
    assert.throws(()=>render({curves:[temp,{...pressure,y:[NaN,NaN,NaN]}]}),/rEmpty/);
    assert.throws(()=>render({curves:[temp,{...pressure,yAxis:'top'}]}),/ordinate/);
    assert.throws(()=>render(chart,{...limits,rFormat:'fixed',rDigits:0,rstep:.5}),/rPrecision/);
});

test('analysis guides follow the right source through overlays, board and package, never a hidden source',async()=>{
    const marker={value:3.25,color:'#ab43cf'};
    const data={...chart,axisAnnotations:{hlines:[marker]},curves:[{...temp,imported:true},pressure]};
    const expected=render(data);
    assert.ok(expected.svg.includes('M'+expected.geometry.left+' '+expected.geometry.pr(3.25)+'h'+expected.geometry.w+'" stroke="#ab43cf"'));
    assert.match(render({...data,curves:[pressure]}).svg,/#ab43cf/);
    const {panel}=plotPanel(data,limits);
    assert.equal(render(panel.model).svg,expected.svg);
    for(const visible of [true,false]){
        const current={...data,curves:[data.curves[0],{...pressure,visible}]};
        const saved=await plotArchive(current,limits);
        const {model,settings}=await readPlotArchive(await saved.arrayBuffer());
        const reopened=render(model,settings).svg;
        assert.equal(reopened.includes('#ab43cf'),visible);
        assert.equal(reopened,render(current).svg);
    }
});

test('right error bars set right range, clip reports and log checks independent of the left',()=>{
    const c={...pressure,errors:{stride:1,cap:5,y:{minus:[.25,.5,.25],plus:[.25,.5,2]}}};
    const data={...chart,curves:[temp,c]};
    const a=publicationRange(data),b=publicationRange({curves:[temp]});
    near(a.ymin,b.ymin);near(a.ymax,b.ymax);
    assert.ok(a.rmin<.75&&a.rmax>6);
    const warnings={};
    render(data,limits,{warning:(id,n)=>warnings[id]=n});
    assert.equal(warnings.bars,2);
    assert.equal(warnings.samples,undefined);
    c.errors.y.minus[0]=1;
    assert.throws(()=>render(data,{...limits,rScale:'log10'}),/rLogDomain/);
    assert.doesNotThrow(()=>render(data,{...limits,yScale:'log10'}));
});

test('unit split relies on two declared visible units, never a label or numerical magnitude',()=>{
    const rows=readPlotTable('# units: ps,K,GPa\nTime,Temperature,Pressure\n0,100,1\n1,200,3\n2,400,4\n','MD.csv');
    const [a,b]=plotTableCurves(rows).map(c=>({...c,visible:true}));
    const copy=structuredClone(rows);
    assert.deepEqual(splitUnits([a,b,{...a,visible:false,unit:'bar'}]),{left:'K',right:'GPa'});
    for(const unit of ['','unknown','—','?','n/a','K',undefined])
        assert.equal(splitUnits([a,{...b,unit,label:'P (GPa)'}]),undefined);
    assert.equal(splitUnits([a,b,{...a,unit:'bar'}]),undefined);
    assert.equal(splitUnits([a,{...b,xUnit:'fs'}]),undefined);
    assert.equal(splitUnits([a,{...b,xUnit:''}]),undefined);
    assert.equal(axisUnits([a,b],'y'),axisUnits([b,a],'y'));
    assert.notEqual(axisUnits([a,b],'y'),axisUnits([a],'y'));
    b.yAxis='right';
    assert.equal(sideCaption([a,b],'r'),b.label);
    assert.equal(sideCaption([a,a,b],'y'),'Y (K)');
    render({curves:[a,b]});
    assert.deepEqual(rows,copy);
    const style=plotStyle({...limits,rScale:'log10',rReverse:true},[a,b]);
    assert.equal(style.settings.rReverse,true);
    assert.ok(!('rmin' in style.settings)&&!('yAxis' in style.series[1]));
    assert.equal(plotStyle(limits,[a,b],true).settings.rmin,1);
});

test('common X review compares explicit units of visible series on either side and never parses a title',()=>{
    const source=(u,name='Time')=>plotTableCurves(readPlotTable((u?'# units: '+u+',K\n':'')+name+',T\n0,1\n1,2\n'))[0];
    const fs=source('fs'),ps={...source('ps'),yAxis:'right'},unknown=source('','Time (ps)');
    const second={...fs,xUnit:' fs ',legendLabel:'Second run'};
    assert.equal(unknown.xUnit,'');
    for(const u of [undefined,'','unknown','N/A','—','?','-',null,'None']){
        assert.equal(xUnitGroups([fs,second,{...unknown,xUnit:u},{...ps,visible:false}]),undefined);
    }
    const grouped=xUnitGroups([fs,unknown,ps,second,{...ps,xUnit:'s',visible:false}]);
    assert.deepEqual([...grouped.keys()],['fs','','ps']);
    assert.deepEqual(grouped.get('fs'),[fs,second]);
    assert.equal(grouped.get('ps')[0],ps);
    assert.equal(grouped.get('')[0],unknown);
    assert.equal(xUnitGroups([{...fs,xUnit:'Å'},{...ps,xUnit:'A\u030a'}]),undefined);
    assert.deepEqual([...xUnitGroups([{...fs,xUnit:'meV'},{...ps,xUnit:'MeV'}]).keys()],['meV','MeV']);
});

test('mixed X keeps original samples, provenance, and declared units after reopening the archive',async()=>{
    const curves=[{...temp,xUnit:'fs',x:[0,500,1000]},{...pressure,imported:true,xUnit:'ps',x:[0,.5,1]},
        {...temp,xUnit:'ns',visible:false}];
    const source=structuredClone(curves);
    const filters=plotFilters(publicationRange({curves}),plotSettings({}),{x:{basis:'time',unit:'fs'}});
    assert.equal(filters.x.unit,null);assert.equal(filters.x.basis,null);
    const zip=await plotArchive({curves,xLabel:'Time'},{});
    const {model}=await readPlotArchive(await zip.arrayBuffer());
    assert.deepEqual([...xUnitGroups(model.curves).keys()],['fs','ps']);
    assert.deepEqual(model.curves.map(c=>Array.from(c.x)),[[0,500,1000],[0,.5,1]]);
    assert.equal(model.curves[1].yAxis,'right');
    assert.deepEqual(curves,source);
});

test('replicate means keep the first selected measurement axis without changing error units',()=>{
    const mean=replicateMean([pressure,{...pressure,y:[1.5,2.5,4.5]}],'sem');
    assert.equal(mean.yAxis,'right');
    assert.equal(mean.unit,'GPa');
    assert.deepEqual(Array.from(mean.y),[1.25,2.75,4.25]);
    assert.deepEqual(Array.from(mean.errors.y.plus),[.25,.25,.25]);
    const g=publicationRange({...chart,curves:[...chart.curves,mean]});
    assert.ok(g.ymin>40&&g.rmax<6);
});

test('provenance records visible side order, independent ranges and original whitelisted units only',()=>{
    const raw={...limits,rScale:'log10',rReverse:true};
    const meta={x:{basis:'time',unit:'ps'},y:{unit:'K'}};
    const filter=curves=>plotFilters(publicationRange({curves},raw),plotSettings(raw),meta);
    const read=filters=>JSON.parse(exportProvenanceJSON({filters})).filters;
    const both=read(filter([pressure,{...temp,visible:false},temp]));
    assert.deepEqual(both.seriesAxes,['right','left']);
    assert.equal(both.y.unit,'K');
    assert.equal(both.x.basis,'time');
    assert.deepEqual(both.yRight,{basis:null,unit:'GPa',range:{min:1,max:4},scale:'log10',reverse:true});
    assert.equal(read(filter([pressure])).y,null);
    assert.equal(read(filter([temp])).yRight,undefined);
    assert.equal(read(filter([temp,{...pressure,yAxis:'left'}])).y.unit,null);
    const injected=filter([temp,{...pressure,imported:true,unit:'secret/path',label:'private title'}]);
    assert.equal(read(injected).yRight.unit,null);
    for(const seriesAxes of [['right'],['right','secret'],['right',undefined]]){
        const clean=read({...injected,seriesAxes});
        assert.equal(clean.seriesAxes,undefined);
        assert.doesNotMatch(JSON.stringify(clean),/secret|private/);
    }
});
