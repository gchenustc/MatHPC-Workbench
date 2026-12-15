import test from 'node:test';
import assert from 'node:assert/strict';
import {computeRdfWindows,rdfData} from '../web/structure/rdf.mjs';
import {msdData} from '../web/structure/msd.mjs';
import {analysisRecipeState} from '../web/structure/analysis-presets.mjs';
import {rdfThirds,rdfSegmentStats,compareMsdWindows,rdfWindowNotes,msdWindowNotes,withWindowNotes}
    from '../web/structure/analysis-windows.mjs';

// Hand-checkable synthetic fixtures, not molecular simulation measurements.
const names=['Overall','Early','Middle','Late'];
const atom=(element,...position)=>({element,position});
const params={mode:'bulk',range:4,bins:40,cutoff:.5,pairs:[['He','Ne']],stride:1};
const frame=distance=>({units:'angstrom',pbc:[true,true,true],cell:[[10,0,0],[0,10,0],[0,0,10]],
    atoms:[atom('He',0,0,0),atom('Ne',distance,0,0)]});
const numeric=data=>data.split('\n').filter(line=>!line.startsWith('#'));

test('RDF thirds share the actual strided samples; overall mean is not a mean of three means',async()=>{
    const seen=[],d=[1,1,3,3,1,1,3];
    const source={count:22,getFrame:i=>{seen.push(i);return frame(d[(i-1)/3]);}};
    const windows=rdfThirds(1,21,3,names);
    assert.deepEqual(windows.map(w=>[w.start,w.end]),[[1,19],[1,4],[7,13],[16,19]]);
    const r=await computeRdfWindows(source,{...params,stride:3,windows});
    assert.deepEqual(seen,[1,4,7,10,13,16,19]);
    const stats=rdfSegmentStats(r,r.series[0]);
    assert.equal(stats.firstShell,true);
    assert.equal(stats.cutoff,1.25);
    assert.deepEqual(stats.rows.map(row=>row.cn),[4/7,1,1/3,1/2]);
    assert.ok(Math.abs(stats.cnSpan-2/3)<1e-12);
    const selected=new Set(r.series.map(row=>row.label)),data=rdfData(r);
    const annotated=withWindowNotes(data,rdfWindowNotes(r,selected));
    assert.deepEqual(numeric(annotated),numeric(data));
    assert.match(annotated,/common first minimum=1\.25 Å; segment CN span=0\.66/);
    assert.match(annotated,/not independent-sample errors/);
    selected.delete(r.series[2].label);
    assert.deepEqual(rdfWindowNotes(r,selected),[]);
});

test('Independent FCC geometry check (synthetic): 12 nearest neighbours at √2, 108 sites in volume 216',async()=>{
    const atoms=[];
    for(let x=0;x<6;x++) for(let y=0;y<6;y++) for(let z=0;z<6;z++)
        if ((x+y+z)%2===0) atoms.push(atom('Ne',x,y,z));
    const source={count:6,getFrame:()=>({...frame(1),atoms,cell:[[6,0,0],[0,6,0],[0,0,6]]})};
    const r=await computeRdfWindows(source,{...params,pairs:[['Ne','Ne']],range:2.75,bins:55,windows:rdfThirds(0,5,1,names)});
    const stats=rdfSegmentStats(r,r.series[0]);
    const expected=12*216/(107*4*Math.PI/3*(1.45**3-1.4**3));
    assert.ok(Math.abs(r.series[0].values[28]-expected)<1e-9);
    assert.equal(stats.firstShell,true);
    assert.deepEqual(stats.rows.map(row=>row.cn),[12,12,12,12]);
    assert.equal(stats.cnSpan,0);
    assert.equal(stats.peakSpan,0);
});

test('Counts are not a normalized shell; sparse windows report no span and recipes retain opt-in',async()=>{
    const source={count:4,getFrame:i=>frame(i===1 ? 1 : 2)};
    for (const args of [[0,2,2],[1,0,1],[0,4,0],[NaN,4,1]]) assert.equal(rdfThirds(...args,names),null);
    const r=await computeRdfWindows(source,{...params,mode:'counts',cutoff:1,windows:rdfThirds(0,3,1,names)});
    const stats=rdfSegmentStats(r,r.series[1]);
    assert.deepEqual(stats.rows.map(row=>row.cn),[.25,0,.5,0]);
    assert.equal(stats.firstShell,false);
    assert.equal(stats.enough,false);
    assert.equal(stats.cnSpan,null);
    assert.equal(stats.peakSpan,null);
    assert.equal(analysisRecipeState('rdf',{fields:{thirds:true}}).fields.thirds,true);
});

const times=Float64Array.from([0,1,2,3,4,5,6]);
const channel=(key,fn)=>({key,label:key,values:times.map(fn),direction:'total'});
const data={times,channels:[channel('ballistic',t=>t*t),channel('linear',t=>6*t),channel('static',()=>0)],
    unit:'σ²',timeUnit:'τ',timeStyle:'lj',timeSource:'dump',averageOrigins:true,start:0,end:6};
const chosen=new Set(data.channels.map(row=>row.key));

test('Manual MSD windows: t² on three consecutive points has slope 2·midpoint, RMS residual √2/3',()=>{
    const report=compareMsdWindows(data,chosen,[[0,2],[2,4],[4,6]]);
    const [ballistic,linear,stationary]=report.curves;
    assert.deepEqual(ballistic.rows.map(row=>row.slope),[2,6,10]);
    assert.deepEqual(ballistic.rows.map(row=>row.origins),[[5,7],[3,5],[1,3]]);
    assert.ok(ballistic.rows.every(row=>row.points===3 && Math.abs(row.rmse-Math.SQRT2/3)<1e-14));
    assert.equal(ballistic.relative,.8);
    assert.equal(linear.relative,0);
    assert.ok(linear.rows.every(row=>row.rmse===0 && row.slope===6));
    assert.equal(stationary.relative,null);
    assert.ok(stationary.rows.every(row=>row.review));
    const dat=msdData(data,chosen);
    const annotated=withWindowNotes(dat,msdWindowNotes(data,report));
    assert.deepEqual(numeric(annotated),numeric(dat));
    assert.match(annotated,/slope in σ²\/τ; RMSE in σ²/);
    assert.match(annotated,/C: 4 to 6 τ; n=3; origins=1 to 3; slope=10; RMSE=0\.47/);
    assert.doesNotMatch(annotated,/D=|cm\^2|best|NaN|Infinity/);
});

test('MSD uses actual samples, rejects duplicate, missing, too-short or out-of-bounds windows',()=>{
    const run=(range,selected=chosen)=>compareMsdWindows(data,selected,[[.2,3.8],range]);
    assert.equal(run([1,3]).error,'duplicate');
    assert.equal(run([2,3]).error,'short');
    for (const range of [[0,7],[NaN,2],[-1,2],[4,4]]) assert.equal(run(range).error,'bounds');
    assert.equal(run([0,2],new Set()).error,'selection');
    const [a,b]=run([0,2]).curves[0].rows;
    assert.deepEqual([a.start,a.end,b.start,b.end],[1,3,0,2]);
});

test('Public NIST SRM 640f lattice parameter: analytic diamond Si, not a measured RDF',async()=>{
    // Source and provenance: docs/ui-round6-reference.md; two conventional cells
    // per direction. Four tetrahedral neighbors at a√3/4; next 12 at a/√2.
    const a=5.431144,L=2*a,atoms=[];
    for(let x=0;x<4;x++) for(let y=0;y<4;y++) for(let z=0;z<4;z++)
        if ((x+y+z)%2===0) for (const offset of [0,.25])
            atoms.push(atom('Si',...[x,y,z].map(i=>a*(i/2+offset))));
    const source={count:6,getFrame:()=>({...frame(1),atoms,cell:[[L,0,0],[0,L,0],[0,0,L]]})};
    const r=await computeRdfWindows(source,{...params,pairs:[['Si','Si']],range:5,bins:100,cutoff:4,windows:rdfThirds(0,5,1,names)});
    const stats=rdfSegmentStats(r,r.series[0]);
    assert.ok(stats.cutoff>a*Math.sqrt(3)/4 && stats.cutoff<a/Math.SQRT2);
    assert.equal(stats.firstShell,true);
    assert.ok(stats.rows.every(row=>row.cn===4 && Math.abs(row.peak-a*Math.sqrt(3)/4)<=.025));
    assert.ok(r.series.every(row=>row.average===16)); // deliberately different user cutoff
    assert.equal(stats.cnSpan,0);
});

test('Irregular MSD times use physical abscissae and allow decimal roundoff without changing the axis',()=>{
    const times=Float64Array.of(0,.1,.2,.1*3,.5,1,1.5);
    const r={...data,times,timeUnit:'fs',averageOrigins:false,channels:[{...data.channels[1],values:times.map(t=>3*t)}]};
    const {rows}=compareMsdWindows(r,chosen,[[.1,.3],[.5,1.5]]).curves[0];
    assert.equal(rows[0].end,times[3]);
    assert.ok(rows.every(row=>Math.abs(row.slope-3)<1e-14 && row.rmse<1e-14 && row.points===3));
});
