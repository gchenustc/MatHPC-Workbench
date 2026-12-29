import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationSvg,publicationRange,plotPalette} from '../web/structure/publication-plot.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {plotPanel,composeBoard} from '../web/structure/figure-board.mjs';

const left={label:'Energy (eV)',legendLabel:'E',x:[0,1,2,3,4],y:[0,2,3,4,5],gaps:[0,1,0,0,0],
    errors:{stride:2,x:{kind:'asymmetric',minus:[1,10,1.5,0,0],plus:[0,0,0,0,0]},y:{kind:'asymmetric',minus:[1,10,0,0,0],plus:[0,1,1,0,0]}}};
const right={label:'T (K)',yAxis:'right',x:[1,2,3],y:[25,110,300],
    errors:{y:{kind:'asymmetric',minus:[0,0,0],plus:[0,150,0]}}};
const model={curves:[left,{...left,visible:false},right]};
const limits={xmin:1,xmax:3,ymin:1.5,ymax:3.5,rmin:30,rmax:250};
function review(model,cfg){
    let g;const warnings=[];
    const svg=publicationSvg(model,cfg,info=>g=info,{warning:(code,count)=>warnings.push({code,count})});
    assert.equal(svg,publicationSvg(model,cfg));
    return {g,warnings,svg};
}

test('a stride that misses every visible scatter sample is distinct from clipping or zero weight',()=>{
    const events={label:'Events',x:[0,1,2,3],y:[NaN,5,NaN,7],lineStyle:'none',pointStride:2};
    const curves=[{...events,visible:false},events];
    const {g,warnings,svg}=review({curves},{legend:'none'});
    assert.equal(g.clipping,undefined);
    assert.equal(svg.includes('<circle '),false);
    assert.deepEqual(g.skippedMarkers,[{index:1,inside:2,canRestore:true}]);
    assert.deepEqual(warnings,[{code:'skippedMarkers',count:1}]);
    assert.equal(review({curves:[{...events,pointStride:1}]},{}).g.skippedMarkers,undefined);
    assert.equal(review({curves:[{...events,lineStyle:'solid',markers:true}]},{}).g.skippedMarkers,undefined);
    const weighted={label:'W',x:[0,1,2,3],y:[1,2,3,4],pointsOnly:true,radii:[1,2,0,3],pointStride:2,yAxis:'right'};
    const cfg={xmin:1,rmin:2,rmax:4,rScale:'log10',rReverse:true};
    const view=review({curves:[weighted]},cfg).g;
    assert.deepEqual(view.skippedMarkers,[{index:0,inside:2,canRestore:true}]);
    assert.equal(view.clipping.samples,1);
    assert.equal(review({curves:[weighted]},{}).g.skippedMarkers,undefined);
    assert.equal(review({curves:[{...weighted,radii:[0,0,0,0]}]},cfg).g.skippedMarkers,undefined);
    assert.equal(review({curves:[weighted]},{...cfg,rmin:2.9,rmax:3.1}).g.skippedMarkers,undefined);
    const {panel}=plotPanel({curves:[events]},{}),settings={layout:'1x2',font:'Arial',width:950,height:710,size:17,legend:'top',grid:true};
    const board=composeBoard({panels:[panel],settings},{preview:true});
    assert.deepEqual(board.preflight,[{panel:0,code:'skippedMarkers',count:1}]);
    assert.equal(panel.model.curves[0].pointStride,2);
});

test('scatter review agrees with filtering raw rows under zoom, gaps and reversed axes',()=>{
    const x=Array.from({length:33},(_,i)=>i+1);
    let missed=0,kept=0;
    for(let j=0;j<160;j++){
        const c={x,y:x.map(i=>i%6===j%6?NaN:i),radii:x.map(i=>(i+j)%3),pointStride:j%10+2,
            pointsOnly:true,yAxis:'right',gaps:x.map(i=>i%3===0)};
        const cfg={xmin:1+j%4,xmax:30,rmin:3+j%17,rmax:5+j%17+j%5,
            rReverse:!!(j%2),xReverse:!(j%3),rScale:'log10'};
        const valid=x.map((_,i)=>i).filter(i=>c.radii[i]>0&&Number.isFinite(c.y[i])&&
            x[i]>=cfg.xmin&&x[i]<=cfg.xmax&&c.y[i]>=cfg.rmin&&c.y[i]<=cfg.rmax);
        const lost=valid.length>0&&!valid.some(i=>i%c.pointStride===0);
        const view=publicationRange({curves:[{...c,visible:false},c]},cfg,[]);
        assert.deepEqual(view.skippedMarkers,lost?[{index:1,inside:valid.length,canRestore:true}]:undefined);
        if(lost)missed++;else kept++;
    }
    assert.ok(missed>0&&kept>0);
});

test('restoring a sparse scatter series counts other markers and replaces its own out-of-range points',()=>{
    const n=240003,x=Float64Array.from({length:n},(_,i)=>i),y=new Float64Array(n).fill(NaN);
    for(let i=1;i<n;i+=2)y[i]=1;
    const sparse={x,y,pointStride:2,lineStyle:'none'};
    const inspect=(...curves)=>publicationRange({curves},{xmin:1},[]).skippedMarkers;
    assert.equal(inspect(sparse)[0].canRestore,false);
    y[n-2]=NaN;y[0]=2;
    assert.equal(inspect(sparse)[0].canRestore,false);
    y[n-4]=NaN;
    assert.deepEqual(inspect(sparse),[{index:0,inside:119999,canRestore:true}]);
    assert.equal(inspect(sparse,{x:[1,2],y:[1,2],markers:true})[0].canRestore,false);
});

test('clipping counts only finite centers and drawn errors, once per sample across axes',()=>{
    const {g,warnings}=review(model,limits);
    assert.deepEqual(g.clipping,{axes:['x','y','r'],dual:true,samples:5,bars:2,series:[
        {index:0,label:'Energy (eV)',alias:'E',color:plotPalette[0],total:5,samples:3,bars:1,axes:['x','y']},
        {index:1,label:'T (K)',alias:undefined,color:plotPalette[1],total:3,samples:2,bars:1,axes:['r']}
    ]});
    assert.deepEqual(warnings,[{code:'samples',count:5},{code:'bars',count:2}]);
    assert.deepEqual(review(model,{...limits,xReverse:true,yReverse:true,rReverse:true}).g.clipping,g.clipping);
    assert.equal(review(model,{}).g.clipping,undefined);
    const {g:fit}=review(model,{...limits,rmin:'',rmax:''});
    assert.equal(fit.clipping.samples,3);assert.equal(fit.clipping.bars,1);
    assert.deepEqual(fit.clipping.axes,['x','y']);
    assert.equal(fit.xmin,limits.xmin);assert.equal(fit.ymax,limits.ymax);
});

test('endpoints, gaps, missing samples and right-only log axes use source coordinates',()=>{
    const single={curves:[{...right,x:[1,2,3,4,NaN],y:[25,110,300,NaN,10],gaps:[0,1,0,0,0],
        errors:{y:{kind:'asymmetric',minus:[0,0,0,NaN,0],plus:[0,250,0,NaN,0]}}}]};
    const cfg={...limits,xScale:'log10',rScale:'log10',rReverse:true,rmin:25,rmax:300};
    const s=review(single,cfg).g.clipping;
    assert.deepEqual(s.axes,['r']);assert.equal(s.samples,0);assert.equal(s.series[0].total,3);assert.equal(s.bars,1);assert.equal(s.dual,false);
    single.curves[0].errors.stride=2;
    assert.equal(review(single,cfg).g.clipping,undefined);
    assert.deepEqual(review(single,{...cfg,rmin:26}).g.clipping.axes,['r']);
    assert.deepEqual(review(single,{...cfg,xmin:1.5}).g.clipping.axes,['x']);
    assert.equal(review(single,{...cfg,xmin:1.5}).g.clipping.samples,1);
});

test('a range entirely outside the data identifies which axis needs recovery',()=>{
    for(const [axis,patch] of [['x',{xmax:-20}],['y',{ymin:6}],['r',{rmin:301}]]){
        assert.throws(()=>publicationRange(model,patch),e=>e.message==='outside'&&e.axis===axis);
    }
});

test('board reports match the preview and the ZIP retains the uncut series',async()=>{
    const {panel}=plotPanel(model,limits);
    const settings={layout:'1x2',font:'Arial',width:950,height:710,size:17,legend:'top',transparent:false,grid:true};
    const {preflight,positions}=composeBoard({panels:[panel],settings},{preview:true});
    assert.deepEqual(preflight,[{panel:0,code:'samples',count:5},{panel:0,code:'bars',count:2}]);
    assert.deepEqual(positions[0].plot.clipping,review(model,limits).g.clipping);
    const saved=await plotArchive(model,limits);
    const read=await readPlotArchive(await saved.arrayBuffer());
    assert.deepEqual([...read.model.curves[0].x],left.x);
    assert.deepEqual([...read.model.curves[1].y],right.y);
    assert.equal(read.model.curves[0].errors.x.minus[1],10);
    assert.equal(read.model.curves[0].gaps[1],1);
    assert.equal(read.model.clipping,undefined);
    assert.deepEqual(review(read.model,read.settings).g.clipping,review(model,limits).g.clipping);
});

test('synthetic sweep agrees with an independent per-row clipping check for both sides',()=>{
    let seed=1753;
    const next=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    for(let i=0;i<90;i++){
        const array=f=>Array.from({length:43},f);
        const spread=()=>array((_,k)=>k%11===2?NaN:next());
        const curves=['left','right'].map((yAxis,j)=>({
            label:String(j),yAxis,x:array((_,k)=>k),y:array((_,k)=>k%11===2?NaN:1+next()*40),
            errors:{stride:1+i%5,x:{minus:array(next),plus:array(next)},y:{minus:spread(),plus:spread()}}
        }));
        const cfg={xmin:i%2?0:3,xmax:i%3?41:35,ymin:5,ymax:30,rmin:10,rmax:36,rScale:'log10',rReverse:!!(i%2)};
        const rows=[];
        publicationRange({curves},cfg,rows);
        for(const [j,c] of curves.entries()){
            const lo=j?10:5,hi=j?36:30;
            let samples=0,bars=0;
            for(let k=0;k<43;k++){
                const x=c.x[k],y=c.y[k];if(!Number.isFinite(y))continue;
                if(x<cfg.xmin||x>cfg.xmax||y<lo||y>hi)samples++;
                else if(k%c.errors.stride===0&&(x-c.errors.x.minus[k]<cfg.xmin||x+c.errors.x.plus[k]>cfg.xmax||
                        y-c.errors.y.minus[k]<lo||y+c.errors.y.plus[k]>hi))bars++;
            }
            const row=rows.find(r=>r.index===j);
            assert.deepEqual([row?.samples??0,row?.bars??0],[samples,bars]);
        }
    }
});
