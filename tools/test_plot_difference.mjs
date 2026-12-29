import test from 'node:test';
import assert from 'node:assert/strict';
import {pinSample,indexInterval} from '../web/structure/plot-interval.mjs';

test('point deltas use signed raw coordinates and a secant, not a least-squares fit',()=>{
    const c={x:[8,4,2],y:[10,70,7]};
    assert.deepEqual(pinSample(c,0).compare(2),{from:0,to:2,dx:-6,dy:-3,slope:0.5,reason:null});
    assert.deepEqual(pinSample(c,2).compare(0),{from:2,to:0,dx:6,dy:3,slope:0.5,reason:null});
    assert.deepEqual(pinSample(c,0).compare(0),{from:0,to:0,dx:0,dy:0,slope:null,reason:'same'});
    const close={x:[1e10,1e10+0.125],y:[-2,-2.25]};
    assert.equal(pinSample(close,0).compare(1).slope,-2);
});

test('a break, repeated value, missing row and turning point retain deltas but block a fitted connection',()=>{
    for(const [x,y,gaps,reason] of [
        [[0,1,2],[1,9,5],[0,1,0],'gap'],
        [[0,1,1,2],[1,9,1,5],null,'repeat'],
        [[0,1,2],[1,NaN,5],null,'missing'],
        [[0,NaN,2],[1,3,5],null,'missing'],
        [[0,3,2],[1,9,5],null,'turn']]){
        const c={x,y,gaps};
        for(const [a,b,dir] of [[0,x.length-1,1],[x.length-1,0,-1]]){
            const v=pinSample(c,a).compare(b);
            assert.deepEqual([v.dx,v.dy,v.slope,v.reason],[2*dir,4*dir,null,reason]);
        }
    }
    const loop={x:[0,1,2,1,0],y:[1,4,6,7,8]};
    assert.equal(pinSample(loop,2).compare(3).reason,'turn');
    assert.equal(pinSample(loop,3).compare(4).slope,-1);
    assert.deepEqual(pinSample(loop,0).compare(4),{from:0,to:4,dx:0,dy:7,slope:null,reason:'vertical'});
});

test('ineligible endpoints and nonrepresentable differences do not fabricate numbers',()=>{
    const c={x:[1,2,3],y:[9,NaN,10]};
    for(const i of [-1,1,1.5,3,Infinity,null]){
        assert.equal(pinSample(c,i),undefined);
        assert.equal(pinSample(c,0).compare(i),undefined);
    }
    for(const [x,y] of [
        [[-1e308,1e308],[0,1]],[[0,1],[-1e308,1e308]],
        [[0,Number.MIN_VALUE],[0,2]],[[0,1e200],[0,1e-200]]]){
        const v=pinSample({x,y},0).compare(1);
        assert.equal(v.reason,'precision');assert.equal(v.slope,null);
        assert([v.dx,v.dy].every(n=>n===null||Number.isFinite(n)));
    }
    assert.equal(pinSample({x:[0,1],y:[2,2]},1).compare(0).slope,0);
});

test('the pinned sweep consistently matches interval run ownership across mixed breaks',()=>{
    for(let word=0;word<625;word++){
        const x=[0],y=[0],gaps=[0];let rest=word;
        for(let i=1;i<=4;i++){
            const k=rest%5;rest=Math.floor(rest/5);
            x.push(x[i-1]+[1,-1,0,1,1][k]);y.push(k===3?NaN:i);gaps.push(+(k===4));
        }
        const c={x,y,gaps},spans=indexInterval(c,-5,5).spans,groups=[];
        for(let i=0;i<spans.length;i+=2)for(let j=spans[i];j<spans[i+1];j++)groups[j]=i;
        for(let a=0;a<5;a++)for(let b=0;b<5;b++){
            const v=pinSample(c,a)?.compare(b);
            if(groups[a]==null||groups[b]==null)assert.equal(v,undefined);
            else assert.equal(v.slope!==null,a!==b&&groups[a]===groups[b]);
        }
    }
});
