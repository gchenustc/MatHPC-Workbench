import test from 'node:test';
import assert from 'node:assert/strict';
import {indexInterval,intervalStats} from '../web/structure/plot-interval.mjs';
import {areaProfile,areaDat,areaUnit} from '../web/structure/plot-area.mjs';
import {importPlotTable,readPlotTable} from '../web/structure/plot-data.mjs';
import {signedAreaSvg} from '../web/structure/plot-signed-fill.mjs';
import {intervalPreview} from '../web/structure/plot-interval-view.mjs';

const near=(v,w,eps=1e-12)=>assert.ok(Number.isFinite(v)&&Math.abs(v-w)<=eps,v+" vs "+w);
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
test('adjacent opposite trapezoids retain their shared small sample in the total, preview and DAT',()=>{
    for(const [height,mid,step] of [[1e18,1,1],[1,1e-12,.1],[1,-1e-12,2.75],[1,-1e-17,1]]){
        for(const reverse of [false,true]){
            const rows=[[-1,9],[0,height],[step,mid],[2*step,-height],[10,9]];
            if(reverse)rows.reverse();
            const [curve]=importPlotTable('X,Y\n'+rows.join('\n'));
            const stats=intervalStats(indexInterval(curve,0,2*step));
            const area=areaProfile(stats);
            // The outer endpoints cancel, leaving the midpoint times one step.
            const expected=mid*step,end=reverse?1:3;
            assert.equal(area.net,expected);
            assert.equal(area.cumulative(end),expected);
            assert.equal(intervalPreview(stats,false,[],area.cumulative).y[end-1],expected);
            const dat=areaDat(area);
            assert.ok(dat.includes('# net='+expected+' '));
            const {columns}=readPlotTable(dat);
            assert.deepEqual([...columns[3]],[2,3,4]);
            assert.equal(columns[7][end-1],expected);
        }
    }
});
test('close same-sign heights retain the last significant bit after opposing trapezoids cancel',()=>{
    // For [a,a+d,-a,-a] at unit spacing the three areas are a+d/2, d/2 and -a.
    const a=1e16;
    for(const d of [-14,-6,-2,0,2,6,14])for(const sign of [-1,1]){
        const heights=[a,a+d,-a,-a].map(v=>sign*v);
        for(const reverse of [false,true]){
            const x=reverse?[3,2,1,0]:[0,1,2,3];
            const area=measure(x,reverse?[...heights].reverse():heights);
            const expected=d?sign*d:0;
            assert.equal(area.net,expected);
            assert.equal(area.cumulative(reverse?0:3),expected);
        }
    }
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

test('a non-integral step keeps the product remainder through cancellation in both directions',()=>{
    const h=1e16;
    for(const step of [.5,.75,1,2.75])for(const sign of [1,-1])for(const reverse of [true,false]){
        for(const [row,delta] of [[[h,h+2,-h,-h],2],[[h,h,-h+2,-h-4],0]]){
            const x=[0,step,step*2,step*3],y=row.map(v=>sign*v);
            if(reverse){x.reverse();y.reverse();}
            const area=measure(x,y),net=sign*step*delta;
            near(area.net,net);near(area.cumulative(reverse?0:3),net);
            near(readPlotTable(areaDat(area)).columns[7][reverse?0:3],net);
        }
    }
});

test('endpoint subtraction distinguishes a real low bit from a rounded intermediate product',()=>{
    const h=1e16;
    for(const reverse of [false,true])for(const sign of [-1,1]){
        for(const [x,y,height] of [
            [[0,1,2],[0,h+2,2*h],2],
            [[0,1,2],[-h,1,h],1],
            [[0,3,11],[0,3*h,11*h],0],
            [[0,3,11],[0,3*h+4,11*h],4]
        ]){
            if(reverse){x.reverse();y.reverse();}
            const area=measure(x,y.map(v=>v*sign),{baseline:'ends'});
            near(area.base.corrected(1),sign*height);
            near(area.net,sign*height*Math.abs(x[2]-x[0])/2);
            near(readPlotTable(areaDat(area)).columns[6][1],sign*height);
        }
    }
});

test('signed fills preserve both lobes on a sloped baseline across the 4096-point preview limit',()=>{
    for(const reverse of [false,true])for(const n of [4096,4097]){
        const x=[0,1024,2048,3072,4096,...Array.from({length:n-6},(_,i)=>4097+i),8192];
        if(reverse)x.reverse();
        const y=x.map(v=>v===2048?3072:v===4096?4032:v);
        const stats=intervalStats(indexInterval({x,y},0,8192)),area=areaProfile(stats,{baseline:'ends'});
        assert.equal(area.net,1015776);
        const preview=intervalPreview(stats,false,[],undefined,area.base.corrected);
        const svg=signedAreaSvg(preview,area.base.at,{px:v=>v,py:v=>-v});
        assert.match(svg,/data-area="positive"/);assert.match(svg,/data-area="negative"/);
        for(const value of [1024,2048,3072,4096,4097])assert.ok(preview.x.includes(value));
        assert.equal(preview.thinned,n>4096);
        assert.deepEqual(preview.x,[...new Set(preview.x)].sort((a,b)=>reverse?b-a:a-b));
    }
});

test('compensate both widths and heights at a zero crossing, including the exported baseline',()=>{
    for(const reverse of [false,true])for(const sign of [-1,1]){
        const x=[-1e16,1,1e16];
        if(reverse)x.reverse();
        const y=x.map(v=>v*sign);
        const ends=measure(x,y,{baseline:'ends'});
        assert.equal(ends.base.at(1),sign);
        assert.equal(ends.base.corrected(1),0);
        assert.equal(readPlotTable(areaDat(ends)).columns[5][1],sign);
        assert.equal(measure(x,y).net,0);
        const max=sign*Number.MAX_VALUE;
        assert.equal(measure([0,2],[0,max]).net,max);
        assert.equal(measure([0,1],[max,max]).net,max);
        const small=measure([0,1,2],[-1e200,sign*1e-150,1e200],{baseline:'ends'});
        assert.equal(small.net,sign*1e-150);
    }
});

test('signed preview keeps sparse nearby lobes and their shoulders in either direction',()=>{
    for(const reverse of [false,true]){
        const x=Array.from({length:4097},(_,i)=>i);
        if(reverse)x.reverse();
        const y=x.map(v=>v+({2:.75,5:.625,8:-.875}[v]??0));
        const s=intervalStats(indexInterval({x,y},0,4096)),area=areaProfile(s,{baseline:'ends'});
        const p=intervalPreview(s,false,[],undefined,area.base.corrected);
        assert.ok(p.thinned&&p.x.length<=4096);
        assert.equal(measure(p.x,p.y,{baseline:'ends'}).net,.5);
    }
});

test('opposing trapezoids retain a half-sum bit even when adding their heights overflows',()=>{
    const h=2**1023,ulp=2**971;
    for(const reverse of [false,true])for(const sign of [1,-1])for(const shift of [2,0]){
        const x=[0,.25,.5,.75],y=[h,h+ulp,-h,-h-shift*ulp].map(v=>v*sign);
        if(reverse){x.reverse();y.reverse();}
        const area=measure(x,y),expected=shift?0:sign*ulp/4;
        assert.equal(area.net,expected);
        assert.equal(readPlotTable(areaDat(area)).columns[7][reverse?0:3],expected);
    }
});

test('signed thinning preserves short peaks beside a long low plateau within the display budget',()=>{
    for(const n of [4097,100000])for(const reverse of [false,true])for(const length of [1022,3900]){
        const x=Array.from({length:n},(_,i)=>i);
        if(reverse)x.reverse();
        const y=x.map(v=>v>=150&&v<150+length?2**-30:({2:.75,5:.625,8:-.875}[v]??0));
        const s=intervalStats(indexInterval({x,y},0,n-1)),area=areaProfile(s);
        const p=intervalPreview(s,false,[300],undefined,area.base.corrected);
        assert.ok(p.thinned&&p.x.length<=4096);
        assert.ok(p.x.includes(x[300]));
        assert.equal(area.net,.5+length*2**-30);
        assert.equal(measure(p.x,p.y).net,area.net);
    }
});
