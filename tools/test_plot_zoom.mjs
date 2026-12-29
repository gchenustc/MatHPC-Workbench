import test from 'node:test';
import assert from 'node:assert/strict';
import {rangeProjection,zoomXSettings} from '../web/structure/plot-range.mjs';
import {plotSettings,publicationSvg} from '../web/structure/publication-plot.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';

const model={curves:[
    {label:'A',x:[1,10,100,1000],y:[1,4,3,6],gaps:[0,0,1,0]},
    {label:'B',x:[1,10,100,1000],y:[10,50,65,100],yAxis:'right'}
]};
function render(config){
    let geometry;
    const svg=publicationSvg(model,config,g=>geometry=g);
    return {geometry,config,svg};
}
test('X zoom changes the horizontal limits and step only, independently of screen direction',()=>{
    for(const xScale of ['linear','log10'])for(const xReverse of [true,false])for(const rReverse of [true,false]){
        const base=Object.freeze(plotSettings({xScale,xReverse,xmin:1,xmax:1000,xstep:xScale==='linear'?200:2,
            ymin:0,ymax:8,ystep:2,rReverse,rmin:5,rmax:105,rstep:20}));
        const state=render(base),g=state.geometry;
        const map=rangeProjection(state,{left:0,top:0,width:base.width,height:base.height});
        for(const [a,b] of [[10,100],[100,10]]){
            const bounds=map.measuredRange(g.px(a),g.px(b),model.curves);
            const settings=zoomXSettings(base,bounds);
            assert.deepEqual(settings,{...base,xmin:10,xmax:100,xstep:''});
            const next=render(settings).geometry;
            for(const k of ['ymin','ymax','rmin','rmax'])assert.equal(next[k],g[k]);
            assert.equal(next.px(10)>next.px(100),xReverse);
            assert.deepEqual(next.clipping.axes,['x']);
            assert.equal(next.clipping.samples,4);
        }
    }
});
test('zoom rejects degenerate and out-of-domain settings without touching the original',()=>{
    const initial=Object.freeze(plotSettings({xmin:1,xmax:1000,xScale:'log10',xstep:1}));
    for(const pair of [[0,0],[10,5],[NaN,2],[1,Infinity],[null,1],['',3]]){
        assert.throws(()=>zoomXSettings(initial,{lo:pair[0],hi:pair[1]}),/range/);
    }
    assert.throws(()=>render(zoomXSettings(initial,{lo:-1,hi:3})),/xLogDomain/);
    assert.throws(()=>render(zoomXSettings(initial,{lo:1100,hi:1200})),/outside/);
    const fixed=plotSettings({xFormat:'fixed',xDigits:0});
    assert.throws(()=>render(zoomXSettings(fixed,{lo:5.01,hi:5.02})),/xPrecision/);
    assert.equal(initial.xstep,1);assert.equal(initial.xmin,1);assert.equal(initial.xmax,1000);
});
test('a zoomed ZIP restores the display while preserving all series and run starts',async()=>{
    const settings=zoomXSettings(plotSettings({xScale:'log10',xReverse:true}),{lo:10,hi:100});
    const saved=await plotArchive(model,settings),restored=await readPlotArchive(await saved.arrayBuffer());
    const {curves}=restored.model;
    assert.equal(curves.length,2);
    for(const [i,c] of curves.entries()){
        assert.deepEqual([...c.x],model.curves[i].x);assert.deepEqual([...c.y],model.curves[i].y);
    }
    assert.equal(curves[0].gaps[2],1);
    assert.equal(restored.settings.xmin,10);assert.equal(restored.settings.xmax,100);
    assert.equal(restored.settings.xReverse,true);
    assert.equal(publicationSvg(restored.model,restored.settings),publicationSvg(model,settings));
});
