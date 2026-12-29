import test from 'node:test';
import assert from 'node:assert/strict';
import {indexInterval,intervalStats} from '../web/structure/plot-interval.mjs';
import {areaProfile,areaDat,areaUnit} from '../web/structure/plot-area.mjs';
import {readPlotTable} from '../web/structure/plot-data.mjs';
import {signedAreaSvg} from '../web/structure/plot-signed-fill.mjs';
import {intervalPreview} from '../web/structure/plot-interval-view.mjs';

const near=(v,w,eps=1e-12)=>assert.ok(Number.isFinite(v)&&Math.abs(v-w)<=eps,[v,w]);
const measure=(x,y,opts)=>areaProfile(intervalStats(indexInterval({x,y},-Number.MAX_VALUE,Number.MAX_VALUE)),opts);
function check(m,net,up,down,cumulative){
    near(m.net,net);near(m.positive,up);near(m.negative,down);near(m.absolute,up-down);
    cumulative.forEach((v,i)=>near(m.cumulative(i),v));
}

test('measured X spacing and sign are retained, no extrapolation to band endpoints',()=>{
    check(measure([0,1,3],[0,2,0]),3,3,0,[0,1,3]);
    check(measure([0,1,3],[-2,0,2]),1,2,-1,[0,-1,1]);
    check(measure([0,2,5],[-1,-3,-1]),-10,0,-10,[0,-4,-10]);
    check(measure([0,3],[0,0]),0,0,0,[0,0]);
    check(measure([0,2],[1,-1]),0,.5,-.5,[0,0]);
});
test('linear crossings split the positive and negative parts correctly in either direction',()=>{
    const opts={baseline:'fixed',value:1};
    check(measure([0,2,5],[1,0,4],opts),2,3.375,-1.375,[0,-1,2]);
    check(measure([5,2,0],[4,0,1],opts),2,3.375,-1.375,[2,-1,0]);
    check(measure([4,3,1,0],[0,2,2,0]),6,6,0,[6,5,1,0]);
    check(measure([0,3],[-3,1]),-3,.375,-3.375,[0,-3]);
});
test('endpoint baseline uses actual abscissas and original units',()=>{
    // b=1+x, corrected heights [0,1.5,4.5,0].
    const x=[0,1,3,4],y=[1,3.5,8.5,5];
    check(measure(x,y,{baseline:'ends'}),9,9,0,[0,.75,6.75,9]);
    check(measure(x.map(v=>v+1e12),y.map(v=>v+1e12),{baseline:'ends'}),9,9,0,[0,.75,6.75,9]);
    check(measure([0,1],[3,7],{baseline:'ends'}),0,0,0,[0,0]);
    assert.equal(areaUnit({unit:'GPa',xUnit:'ps'}),'GPa · ps');
    assert.equal(areaUnit({unit:'eV'}),'');
});
test('DAT returns descending source rows and original IDs with low-X cumulative values',()=>{
    const c={x:[12,11,9,5,2,0],y:[0,1,44,4,0,1],gaps:[0,0,0,1,0,0],xUnit:'ps',unit:'GPa',label:'secret/name',yAxis:'right'};
    const index=indexInterval(c,0,11);
    assert.equal(areaProfile(intervalStats(index)).reason,'split');
    const area=areaProfile(intervalStats(index,2),{baseline:'fixed',value:1});
    const dat=areaDat(area);assert.doesNotMatch(dat,/secret|linear_fit/);
    assert.match(dat,/axis=right/);assert.match(dat,/net=2 positive=3.375 negative=-1.375 absolute=4.75/);
    const {columns,units,names,hard}=readPlotTable(dat);
    assert.deepEqual(names.slice(5),['baseline','corrected_y','cumulative_area']);
    assert.deepEqual(units,['ps','GPa','','','','GPa','GPa','GPa · ps']);
    const values=[[5,2,0],[4,0,1],[0,0,0],[4,5,6],[2,2,2],[1,1,1],[3,-1,0],[2,-1,0]];
    for(let i=0;i<values.length;i++)assert.deepEqual([...(i===2?hard:columns[i])],values[i]);
});
test('split, empty, invalid baselines and precision errors cannot return plausible partial areas',()=>{
    for(const [x,y] of [[[0,1,1,2],[1,2,3,4]],[[0,1,0],[1,2,4]],[[0,1,2],[1,NaN,2]]]){
        assert.equal(measure(x,y).reason,'split');
    }
    assert.equal(measure([],[]).reason,'empty');assert.equal(measure([0],[4]).reason,'short');
    assert.equal(measure([1,2],[1,2],{baseline:'fixed',value:Infinity}).reason,'baseline');
    assert.equal(measure([0,10],[Number.MAX_VALUE,Number.MAX_VALUE]).reason,'precision');
    assert.equal(measure([0,Number.MIN_VALUE],[0,1]).reason,'precision');
    assert.throws(()=>areaDat({reason:'split'}),/areaUnavailable/);
    const M=Number.MAX_VALUE;
    near(measure([0,1],[M,M]).net,M);
    near(measure([0,1],[M,-M]).positive,M/4);
    near(measure([0,1],[M,-M]).negative,-M/4);
    const tiny=measure([0,Number.MIN_VALUE],[M,-M]);
    assert.equal(tiny.positive,Number.MIN_VALUE*M/4);
    assert.equal(tiny.negative,-Number.MIN_VALUE*M/4);
});
test('area shading meets exactly on the baseline and never bridges a zero plateau',()=>{
    const g={px:x=>2*x,py:y=>10-y};
    const fill=(x,y,baseline=()=>1)=>signedAreaSvg({x,y},baseline,g);
    const svg=fill([0,4],[4,0]);
    assert.match(svg,/data-area="positive"[^>]*d="M0 9L0 6L6 9Z"/);
    assert.match(svg,/data-area="negative"[^>]*d="M6 9L8 10L8 9Z"/);
    assert.match(fill([4,0],[0,4]),/data-area="positive"[^>]*d="M6 9L0 6L0 9Z"/);
    assert.match(fill([0,1,2,3],[3,1,1,3]),/L2 9ZM4 9/);
    assert.equal(fill([0,1,2],[1,1,1]),'');
    assert.equal(fill([0,1],[1,NaN]),'');
    assert.equal(fill([0],[1]),'');
    assert.match(fill([0,4],[3,3],x=>1+x),/L4 7Z/);
});
test('cumulative thinning retains measured extrema and integrates all original rows',()=>{
    const x=Array.from({length:8201},(_,i)=>i),y=x.map(i=>i<4111?2:-2);
    const stats=intervalStats(indexInterval({x,y},0,x.length-1));
    const area=areaProfile(stats);
    const p=intervalPreview(stats,false,[],area.cumulative);
    assert.equal(p.thinned,true);
    assert.equal(Math.max(...p.y),8220);
    assert.equal(area.net,42);
    assert.equal(p.y.at(-1),area.net);
    assert.equal(readPlotTable(areaDat(area)).columns[0].length,x.length);
});
test('the signed integral preserves a small contribution between opposing large areas',()=>{
    const x=[0,1,2,3,4,5,6],y=[0,1e18,0,1,0,-1e18,0];
    const m=measure(x,y);near(m.net,1);near(m.cumulative(6),1);
    near(measure(x.reverse(),y.reverse()).net,1);
});
test('independent analytic areas of affine profiles over irregular grids',()=>{
    for(const a of [-3,-.25,0,.25,3])for(const b of [-4,-1,0,1,4]){
        const x=Array.from({length:104},(_,i)=>7*(i/103)**2-3);
        const y=x.map(t=>a*t+b);
        const F=t=>a*t*t/2+b*t;
        const split=a?Math.min(4,Math.max(-3,-b/a)):4;
        const pieces=[F(split)-F(-3),F(4)-F(split)];
        for(const reverse of [false,true]){
            if(reverse){x.reverse();y.reverse();}
            const r=measure(x,y);
            near(r.net,F(4)-F(-3));near(r.positive,pieces.reduce((v,w)=>v+Math.max(0,w),0));
            near(r.negative,pieces.reduce((v,w)=>v+Math.min(0,w),0));
            x.forEach((t,i)=>near(r.cumulative(i),F(t)-F(-3)));
        }
    }
});
