import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationSvg} from '../web/structure/publication-plot.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';

const chart={curves:[
    {label:'Left',x:[3,6,9],y:[1,4,7]},
    {label:'Right',x:[3,6,9],y:[.001,.002,.003],yAxis:'right'}
]};
function issue(options,message,axis,tickField='step',data=chart){
    const saved={...options};
    assert.throws(()=>publicationSvg(data,options),{message,axis,tickField});
    assert.deepEqual(options,saved);
    const svg=publicationSvg(data,{...options,[axis+tickField]:tickField==='step'?'':'auto'});
    assert.doesNotMatch(svg,/\b(?:NaN|Infinity)\b/);
}

test('both density guards report the axis, preserving manual steps on the other sides',()=>{
    issue({xstep:.01,ystep:2,rstep:.001},'ticks','x');
    issue({ystep:.25,height:480,xstep:2,rstep:.001},'ticks','y');
    issue({rstep:1e-5,xReverse:true,xstep:2},'ticks','r');
    issue({xstep:.2,width:740,xFormat:'fixed',xDigits:3},'ticks','x');
});

test('an empty logarithmic interval differs from a bad step and a nonpositive sample',()=>{
    const log={xScale:'log10',xmin:3,xmax:9,xReverse:true};
    issue({...log,xstep:1},'logNoTicks','x');
    issue({...log,xstep:.25},'logStep','x');
    issue({rScale:'log10',rstep:633},'logStep','r');
    for(const n of [0,-1,Infinity,NaN,'bogus'])issue({ystep:n},'range','y');
    assert.throws(()=>publicationSvg(chart,{...log,xmin:0}),e=>e.message==='xLogDomain'&&!e.tickField);
    assert.throws(()=>publicationSvg(chart,{ymin:9,ymax:4}),e=>e.message==='range'&&!e.tickField);
});

test('ambiguous decimals only reset the offending number format',()=>{
    issue({rFormat:'fixed',rDigits:0,rReverse:true,rstep:.001},'rPrecision','r','Format');
    issue({xFormat:'fixed',xDigits:0,xstep:.5,xmin:3,xmax:9},'xPrecision','x','Format');
    issue({yFormat:'fixed',yDigits:0,ystep:.5,ymin:1,ymax:7},'yPrecision','y','Format');
});

test('an unrepresentable manual step at a large offset recovers without relabelling samples',()=>{
    const data={curves:[{label:'large',x:[1e12,1e12+.001],y:[3,4]}]};
    const original=structuredClone(data);
    issue({xstep:1e-6,xmin:1e12,xmax:1e12+.001,xReverse:true},'ticks','x','step',data);
    assert.deepEqual(data,original);
});

function tallLegend(n){
    return {curves:Array.from({length:n},(_,i)=>({
        label:'Run '+i+' · '+'Thermal coefficient '.repeat(6)+'(K)',x:[0,1,2],
        ...(i%2?{y:[1,1e3,1e7],yAxis:'right'}:{y:[1,1.5,2.5]})
    }))};
}
const limits={ymin:1,ymax:2.5,rScale:'log10',rmin:1,rmax:1e7,rReverse:true};
function inspect(data,config){
    let layout;
    const svg=publicationSvg(data,config,g=>layout=g);
    const labels=[...svg.matchAll(/<text x="([^"]+)" y="([^"]+)" text-anchor="(end|start)" >([^<]+)<\/text>/g)];
    const axis=side=>labels.filter(m=>m[3]===side&&Number.isFinite(+m[4]));
    for(const side of ['end','start']){
        const entries=axis(side),project=side==='end'?layout.py:layout.pr;
        assert.ok(entries.length>=2);
        for(const [i,m] of entries.entries()){
            assert.ok(Math.abs(project(+m[4])+22*.34-(+m[2]))<1e-6);
            if(i)assert.ok(Math.abs(+m[2]-Number(entries[i-1][2]))>=1.15*22);
        }
    }
    return {layout,svg,axis};
}
test('outside legends fit both vertical scales and retain all raw series through the figure archive',async()=>{
    for(const [n,legend] of [[20,'top'],[64,'bottom']]){
        const data=tallLegend(n),config={...limits,legend};
        const {layout,svg}=inspect(data,config);
        assert.ok(layout.keyBox.columns>1&&layout.h>400);
        const {model,settings}=await readPlotArchive(await (await plotArchive(data,config)).arrayBuffer());
        assert.equal(settings.legendColumns,0);
        assert.deepEqual(model.curves.map(c=>c.label),data.curves.map(c=>c.label));
        assert.equal(publicationSvg(model,settings),svg);
    }
    assert.throws(()=>publicationSvg(tallLegend(64),{...limits,legendColumns:1}),{message:'space',legendRecovery:'columns'});
    assert.throws(()=>publicationSvg(tallLegend(64),{...limits,legend:'upper-left'}),{message:'space',legendRecovery:'above'});
    assert.throws(()=>publicationSvg(tallLegend(64),{...limits,legendColumns:1,height:400,width:400}),e=>!e.legendRecovery);
});
test('a pinned single column thins automatic ticks only and respects manual spacing on either side',()=>{
    const data=tallLegend(21),settings={...limits,legendColumns:1};
    const {layout,axis}=inspect(data,settings);
    assert.equal(layout.keyBox.columns,1);
    assert.deepEqual(axis('end').map(m=>+m[4]),[1,1.4,1.8,2.2]);
    assert.deepEqual(axis('start').map(m=>+m[4]),[1,100,1e4,1e6]);
    for(const [a,step] of [['y',.2],['r',1]]){
        assert.throws(()=>publicationSvg(data,{...settings,[a+'step']:step}),{message:'ticks',axis:a,tickField:'step'});
    }
    inspect(data,{...settings,yReverse:true,rReverse:false,rstep:2,ystep:.5});
});
