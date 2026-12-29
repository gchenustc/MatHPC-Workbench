import test from 'node:test';
import assert from 'node:assert/strict';
import {indexInterval,intervalStats} from '../web/structure/plot-interval.mjs';
import {peakProfile,measurePeak,peakDat,nearestPeak} from '../web/structure/plot-peak.mjs';
import {intervalPreview} from '../web/structure/plot-interval-view.mjs';
import {readPlotTable} from '../web/structure/plot-data.mjs';

const close=(v,w,tol=1e-12)=>assert.ok(Number.isFinite(v)&&Math.abs(v-w)<=tol,[v,w]);
const profile=(x,y,options={})=>peakProfile(intervalStats(indexInterval({x,y},-Number.MAX_VALUE,Number.MAX_VALUE)),options);
const peak=(x,y,options)=>measurePeak(profile(x,y,options));
const evenly=(y,options)=>peak(y.map((_,i)=>i),y,options);

test('irregular grids use adjacent measured X positions in either scan direction',()=>{
    for(const backwards of [false,true]){
        const scan=a=>backwards?a.reverse():a;
        const m=peak(scan([0,1,3,4,6]),scan([0,2,6,2,0]));
        assert.deepEqual([m.x1,m.x2,m.height,m.half],[3,3,6,3]);
        close(m.left.x,1.5);close(m.right.x,3.75);close(m.width,2.25);
        assert.deepEqual([m.left.method,m.left.i,m.left.j],['linear',3,backwards?4:2]);
        assert.equal(m.right.j,backwards?2:4);
    }
});
test('fixed baseline counts an exact sample once and interpolates the other side',()=>{
    const m=peak([0,1,3,4,7],[1,4,9,5,1],{baseline:'fixed',value:1});
    assert.deepEqual([m.height,m.half],[8,4]);close(m.left.x,1.4);
    assert.deepEqual(m.right,{method:'sample',x:4,i:4});close(m.width,2.6);
    const v=peak([0,1,4,5,8],[10,7,2,6,10],{baseline:'fixed',value:10,polarity:'valley'});
    assert.deepEqual([v.x1,v.height,v.half],[4,8,-4]);close(v.left.x,1.6);close(v.right.x,5);close(v.width,3.4);
});
test('baseline follows measured endpoints rather than the band limits or row numbers',()=>{
    const x=[0,1,3,4,7],y=[1,3.5,8.5,5,4.5];
    for(const reversed of [false,true]){
        if(reversed){x.reverse();y.reverse();}
        const m=peak(x,y,{baseline:'ends'});
        const {base}=m.profile;
        close(base.at(3),2.5);close(m.height,6);close(m.left.x,1.5);close(m.right.x,3.75);close(m.width,2.25);
        const table=readPlotTable(peakDat(m));
        assert.deepEqual([...table.columns[5]],x.map(v=>1+.5*v));
        assert.deepEqual([...table.columns[7]],x.map(v=>4+.5*v));
        assert.deepEqual([...table.columns[6]],y.map((v,i)=>v-1-.5*x[i]));
    }
});
test('plateaus are ranges, ties resolve to lower X and navigation selects individual peaks',()=>{
    const p=profile([9,8,6,5,4,2,1,0],[0,6,0,8,8,0,8,0]);
    assert.deepEqual([p.count,p.preferred,p.ties],[3,0,2]);
    assert.equal(measurePeak(p).x1,1);
    const m=measurePeak(p,1);
    assert.deepEqual([m.x1,m.x2,m.first,m.last],[4,5,4,3]);close(m.width,2.5);
    const small=measurePeak(p,2);
    assert.equal(small.x1,8);close(small.width,1.5);
    assert.throws(()=>measurePeak(p,-1),/peakIndex/);
    assert.throws(()=>measurePeak(p,3),/peakIndex/);
    assert.throws(()=>measurePeak(p,1.5),/peakIndex/);
    const later=profile([0,1,2,3,4],[0,2,0,3,0]);
    assert.equal(measurePeak(later).x1,3);
});
test('no extrapolation, no bridging gaps or a second high peak, no invented crossing on a shelf',()=>{
    const m=peak([1,3,4,6],[4,6,2,0]);
    assert.equal(m.left.reason,'missing');close(m.right.x,3.75);assert.equal(m.width,null);
    const r=evenly([4,8,6,9,0]);assert.equal(r.left.reason,'overlap');assert.equal(r.width,null);
    assert.equal(measurePeak(r.profile,0).right.reason,'overlap');
    assert.equal(evenly([0,8,4,6,0]).right.reason,'overlap');
    assert.equal(evenly([0,4,4,8,0]).left.reason,'shelf');
    assert.equal(evenly([3,4,3]).width,null);
    assert.match(peakDat(m),/fwhm=NA\n# left_x=NA method=missing/);
    const idx=indexInterval({x:[0,1,2,3,4,5],y:[0,4,3,2,4,0],gaps:[0,0,0,1,0,0]},0,5);
    assert.equal(peakProfile(intervalStats(idx)).reason,'split');
    assert.equal(measurePeak(peakProfile(intervalStats(idx,1))).right.reason,'missing');
    assert.equal(measurePeak(peakProfile(intervalStats(idx,2))).left.i,4);
    for(const [x,y] of [[[0,1,1,2],[0,8,8,0]],[[0,1,2,3],[0,8,NaN,0]],[[0,1,2,1],[0,8,4,0]]]){
        assert.equal(profile(x,y).reason,'split');
    }
});
test('unresolved input and arithmetic fail explicitly',()=>{
    for(const y of [[1,2,3],[2,2,2],[4,4,0],[0,4,4],[-4,-2,-4]]){
        assert.equal(evenly(y).reason,'none');
    }
    assert.equal(evenly([]).reason,'empty');assert.equal(evenly([2,4]).reason,'short');
    for(const v of [undefined,'',NaN,Infinity,null]){
        assert.equal(evenly([1,3,2],{baseline:'fixed',value:v}).reason,'baseline');
    }
    assert.equal(evenly([0,Number.MIN_VALUE,0]).reason,'precision');
    assert.equal(evenly([0,Number.MAX_VALUE,0],{baseline:'fixed',value:-Number.MAX_VALUE}).reason,'precision');
    assert.equal(peak([1e16,1e16+2,1e16+4],[0,4,0]).left.reason,'precision');
    assert.throws(()=>peakDat(evenly([1,2,3])),/peakUnavailable/);
    for(const offset of [0,1e12]){
        const m=peak([0,1,3,4,7].map(v=>v+offset),[1,3.5,8.5,5,4.5].map(v=>v+offset),{baseline:'ends'});
        close(m.width,2.25);
    }
});
test('peak DAT retains only original rows, units, original segment indices and no source path',()=>{
    const c={x:[-100,0,1,4,5,8],y:[9,10,7,2,6,10],gaps:[0,1,0,0,0,0],label:'sensitive',xUnit:'ps',unit:'K',yAxis:'right'};
    const saved=structuredClone(c);
    const stats=intervalStats(indexInterval(c,-100,8),2);
    const m=measurePeak(peakProfile(stats,{polarity:'valley',baseline:'fixed',value:10}));
    const dat=peakDat(m);
    assert.doesNotMatch(dat,/sensitive|linear_fit|residual/);assert.match(dat,/axis=right/);
    assert.match(dat,/feature=valley/);
    close(Number(dat.match(/left_x=(\S+) method=linear sample=4,3/)[1]),1.6);
    const table=readPlotTable(dat);
    assert.deepEqual(table.units,['ps','K','','','','K','K','K']);
    assert.deepEqual([...table.columns[0]],c.x.slice(1));assert.deepEqual([...table.columns[1]],c.y.slice(1));
    assert.deepEqual([...table.columns[3]],[2,3,4,5,6]);assert.deepEqual([...table.columns[4]],[2,2,2,2,2]);
    assert.deepEqual([...table.columns[6]],[0,-3,-8,-4,0]);assert.deepEqual([...table.columns[7]],[6,6,6,6,6]);
    assert.deepEqual(c,saved);
});
test('synthetic Gaussian and Lorentzian widths converge without using the plot preview',()=>{
    for(const n of [1000,30000]){
        const x=Float64Array.from({length:n+1},(_,i)=>6*(i-n/2)/n);
        for(const f of [u=>Math.exp(-Math.LN2*u*u),u=>1/(1+u*u)]){
            const y=x.map(v=>-.25+7*f(v/.617));
            const m=peak(x,y,{baseline:'fixed',value:-.25});
            assert.equal(m.x1,0);close(m.width,1.234,50/n**2);
        }
    }
    const x=Float64Array.from({length:100001},(_,i)=>i);
    const p=profile(x,x.map(i=>i%2));
    assert.equal(p.count,50000);assert.equal(measurePeak(p,49999).x1,99999);
});
test('plot picking honors the axis projection and plateaus even on descending, thinned data',()=>{
    const p=profile([9,8,7,6,3,2,1],[0,7,0,5,5,4,0]);
    assert.equal(nearestPeak(p,-5),0);assert.equal(nearestPeak(p,4),0);
    assert.equal(nearestPeak(p,7),0);assert.equal(nearestPeak(p,7.01),1);
    assert.equal(nearestPeak(p,20),1);
    assert.equal(nearestPeak(p,800,x=>x*100+90),1);
    assert.equal(nearestPeak(p,NaN),undefined);
    assert.equal(nearestPeak({reason:'none'},2),undefined);
    const x=Float64Array.from({length:200001},(_,i)=>i),y=x.map(v=>Math.sin(v/57));
    const stats=intervalStats(indexInterval({x,y},0,200000));
    const m=measurePeak(peakProfile(stats));
    const keep=[m.first,m.left.i-1,m.left.j-1,m.right.i-1,m.right.j-1];
    const view=intervalPreview(stats,false,keep);
    assert.ok(view.thinned);assert.ok(view.x.every((v,i)=>!i||v>view.x[i-1]));
    for(const v of keep)assert.ok(view.x.includes(v));
});
test('opposite finite extremes can bracket a representable crossing without overflow',()=>{
    const M=Number.MAX_VALUE;
    const m=evenly([-M,M,-M]);close(m.width,.5);
    close(m.left.x,.75);close(m.right.x,1.25);
});
