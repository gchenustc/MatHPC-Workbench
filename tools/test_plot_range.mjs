import test from 'node:test';
import assert from 'node:assert/strict';
import {rangeProjection} from '../web/structure/plot-range.mjs';
import {publicationSvg,plotSettings} from '../web/structure/publication-plot.mjs';
import {axisFraction} from '../web/structure/plot-axis.mjs';
import {indexInterval,intervalStats} from '../web/structure/plot-interval.mjs';

function projected(extra,rect){
    const model={curves:[{x:[1,10,100,1000],y:[6,7,9,8]}]};
    const config=plotSettings({width:1200,height:700,xmin:1,xmax:1000,...extra});
    let geometry;
    publicationSvg(model,config,g=>geometry=g);
    const scale=Math.min(rect.width/config.width,rect.height/config.height);
    const at=x=>rect.left+rect.width/2+scale*(geometry.px(x)-config.width/2);
    const map=rangeProjection({config,geometry},rect);
    return {map,at};
}
test('selected interval stays ordered for both drag directions, X scales and orientations',()=>{
    for(const rect of [{left:20,top:80,width:700,height:600},{left:-7,top:12,width:904,height:430}]){
        for(const xReverse of [true,false])for(const xScale of ['linear','log10']){
            const {map,at}=projected({xReverse,xScale},rect);
            assert.ok(map.contains(at(100),map.top+2));
            assert.ok(!map.contains(at(100),map.top-2));
            assert.ok(!map.contains(map.left-1,map.bottom));
            assert.deepEqual(map.range(map.left-30,map.right+20),{lo:1,hi:1000});
            assert.equal(map.range(map.right,map.right+50),undefined);
            assert.equal(map.range(NaN,at(100)),undefined);
            for(const x of [2,10,50,99,431,997]){
                assert.ok(Math.abs(map.value(at(x))-x)<1e-9);
            }
            const pair=map.range(at(9),at(200));
            assert.deepEqual(map.range(at(200),at(9)),pair);
            const stats=intervalStats(indexInterval({x:[1,10,100,1000],y:[1,2,4,8]},pair.lo,pair.hi));
            assert.equal(stats.n,2);assert.equal(stats.mean,3);
        }
    }
});
test('pixel padding, narrow log intervals and extreme log spans use the true projected endpoints',()=>{
    for(const [xmin,xmax] of [[1e12,1e12+.125],[1e-240,1e240]])for(const xReverse of [false,true]){
        const config={xScale:'log10',xReverse,width:800,height:500};
        const fx=axisFraction(config,'x',xmin,xmax);
        const geometry={xmin,xmax,left:0,w:800,px:x=>32+760*fx(x),top:10,h:450};
        const map=rangeProjection({config,geometry},{width:800,height:500,left:0,top:0});
        assert.equal(map.left,32);assert.equal(map.right,792);
        assert.equal(map.contains(10,55),false);
        assert.deepEqual(map.range(0,800),{lo:xmin,hi:xmax});
        for(const v of xmin>1?[xmin+.015625,xmin+.0625,xmax-.03125]:[1e-180,1,1e120]){
            const actual=map.value(geometry.px(v));
            if(xmin>1)assert.equal(actual,v);
            else assert.ok(Math.abs(actual/v-1)<1e-12);
        }
    }
});
test('inclusive measured endpoints snap within one pixel without using invalid or hidden rows',()=>{
    const curves=[{x:[1,10,100,1000],y:[1,2,4,8]}];
    for(const xScale of ['linear','log10'])for(const xReverse of [true,false]){
        const {map,at}=projected({xReverse,xScale},{left:18,top:20,width:930,height:600});
        const left=at(10),right=at(100);
        for(const offset of [-.65,0,.65]){
            const selected=map.measuredRange(right-offset,left+offset,curves);
            assert.deepEqual(selected,{lo:10,hi:100});
            assert.equal(indexInterval(curves[0],selected.lo,selected.hi).count,2);
        }
        const start=left+1.3;
        assert.equal(map.measuredRange(start,right,curves).lo,map.value(start));
        const hidden=[{...curves[0],visible:false},{x:[10,100],y:[NaN,Infinity]}];
        assert.deepEqual(map.measuredRange(left+.4,right,hidden),map.range(left+.4,right));
        assert.equal(map.measuredRange(left,left,curves),undefined);
        assert.equal(map.measuredRange(left,NaN,curves),undefined);
    }
});
test('empty or unavailable geometry cannot create phantom intervals',()=>{
    const config={width:800,height:500},geometry={xmin:0,xmax:1,px:()=>5,top:30,h:280};
    for(const width of [0,NaN,100])assert.equal(rangeProjection({config,geometry},{left:0,top:0,width,height:100}),undefined);
});
