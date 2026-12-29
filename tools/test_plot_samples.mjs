import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationSvg,plotSettings} from '../web/structure/publication-plot.mjs';
import {adjacentRow,closestSample,readableRow,sampleMap} from '../web/structure/plot-samples.mjs';

const left={label:'Force',x:[1,10,100],y:[10,20,40]};
const right={label:'T',x:[1,10,100],y:[350,800,600],yAxis:'right'};
function view(curves,options={}){
    const data={curves},config=plotSettings({width:1200,height:800,legend:'none',...options});
    let geometry;
    publicationSvg(data,config,g=>{geometry=g;});
    return {data,config,geometry};
}

test('a click must hit a sample rather than an interpolated line, blank letterbox or gap',()=>{
    const state=view([left]),g=state.geometry;
    assert.equal(sampleMap(state,{width:0,height:200}),undefined);
    for(const rect of [{width:850,height:400,left:51,top:29},{width:600,height:600,left:15,top:43}]){
        const map=sampleMap(state,rect),target={curve:0,index:2},guide=map.guide(target);
        assert.ok(guide.x>=guide.left&&guide.x<=guide.left+guide.w);
        assert.ok(guide.y>=guide.top&&guide.y<=guide.top+guide.h);
        const x=rect.left+guide.x,y=rect.top+guide.y;
        assert.deepEqual(map.pick(x-11.9,y),target);
        assert.equal(map.pick(x-12.1,y),undefined);
        assert.equal(map.pick(rect.left+1,rect.top+1),undefined);
        assert.equal(map.guide({curve:1,index:0}),undefined);
        assert.equal(map.guide({curve:0,index:-1}),undefined);
    }
    assert.equal(closestSample([left],g,g.px(55),g.py(30),null,12),undefined);
});

test('map round trips both axes under reversed log scales and a clipped domain',()=>{
    const state=view([{...left,visible:false},left,right],{
        xReverse:true,xScale:'log10',yScale:'log10',rScale:'log10',rReverse:true,
        xmin:5,xmax:120,ymin:15,ymax:30,rmin:400,rmax:900
    });
    const g=state.geometry,rect={width:720,height:385,left:71,top:133};
    const map=sampleMap(state,rect);
    assert.equal(map.guide({curve:0,index:1}),undefined);
    assert.equal(map.guide({curve:1,index:0}),undefined);
    assert.equal(map.guide({curve:1,index:2}),undefined);
    for(const key of [{curve:1,index:1},{curve:2,index:1},{curve:2,index:2}]){
        const p=map.guide(key);
        assert.deepEqual(map.pick(rect.left+p.x,rect.top+p.y),key);
    }
    assert.deepEqual(closestSample(state.data.curves,g,g.px(10),g.pr(800)),{curve:2,index:1});
    assert.equal(closestSample(state.data.curves,g,g.px(10),g.pr(800),1,3),undefined);
});

test('duplicate points use stable curve/row order and can be inspected by curve and row',()=>{
    const a={label:'Heating',x:[0,1,2,2,1,0],y:[0,1,2,2,1,0],gaps:[0,0,0,1,0,0]};
    const b={...a,label:'Cooling'},curves=[a,b],g=view(curves).geometry;
    const px=g.px(2),py=g.py(2);
    assert.deepEqual(closestSample(curves,g,px,py),{curve:0,index:2});
    assert.deepEqual(closestSample(curves,g,px,py,1),{curve:1,index:2});
    assert.equal(adjacentRow(g,b,2,1),3);
    assert.equal(adjacentRow(g,b,3,-1),2);
    assert.equal(adjacentRow(g,b,5,1),undefined);
    assert.equal(adjacentRow(g,b,-1,1),0);
    assert.equal(adjacentRow(g,b,4,0),undefined);
    assert.equal(closestSample(curves,g,NaN,py),undefined);
});

test('line data retain measured rows, scatter respects stride, zero radii and missing values',()=>{
    const dense={label:'A',x:[0,1,2,3,4,5,6],y:[2,1,0,NaN,7,3,5],markers:true,pointStride:2};
    const scatter={...dense,lineStyle:'none',radii:[1,2,0,3,3,1,0]};
    const g=view([dense,scatter]).geometry;
    assert.ok(readableRow(g,dense,1));
    assert.ok(!readableRow(g,scatter,1)&&!readableRow(g,scatter,2)&&!readableRow(g,dense,3));
    assert.equal(adjacentRow(g,dense,2,1),4);
    assert.equal(adjacentRow(g,scatter,0,1),4);
    assert.equal(adjacentRow(g,scatter,4,-1),0);
    assert.equal(adjacentRow(g,scatter,4,1),undefined);
    assert.equal(closestSample([scatter],g,g.px(1),g.py(1),0,12),undefined);
    assert.deepEqual(closestSample([scatter],g,g.px(4),g.py(7),0,12),{curve:0,index:4});
    assert.equal(adjacentRow(g,{...dense,visible:false},-1,1),undefined);
});

test('distinct source rows within a compressed pixel are read at their actual coordinates',()=>{
    const n=200000,x=Float64Array.from({length:n},(_,i)=>i/n);
    const y=new Float64Array(n).fill(-3);y[127116]=5;y[127117]=4;y[127118]=20;
    const c={label:'Signal',x,y},g=view([c]).geometry;
    assert.deepEqual(closestSample([c],g,g.px(x[127117]),g.py(4),null,1),{curve:0,index:127117});
});
