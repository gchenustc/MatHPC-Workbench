import test from 'node:test';
import assert from 'node:assert/strict';
import {indexInterval,intervalStats,intervalDat,previousTurnSample} from '../web/structure/plot-interval.mjs';
import {intervalPreview} from '../web/structure/plot-interval-view.mjs';
import {readPlotTable,plotTableCurves,importPlotTable} from '../web/structure/plot-data.mjs';
import {areaProfile,areaDat} from '../web/structure/plot-area.mjs';
import {peakProfile,measurePeak,peakDat} from '../web/structure/plot-peak.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';

const near=(v,w,e=1e-12)=>assert.ok(Math.abs(v-w)<=e*Math.max(1,Math.abs(w)),v+' vs '+w);
const stats=(x,y,lo=-1e6,hi=1e6)=>intervalStats(indexInterval({x,y},lo,hi));

test('measured endpoints inclusive, source order and duplicate values retained, no interpolation',()=>{
    const s=stats([0,1,2,3,4],[0,2,5,1,8],1,3);
    assert.deepEqual([s.n,s.xmin,s.xmax,s.min,s.max,s.index.outside],[3,1,3,1,5,2]);
    near(s.mean,8/3);near(s.sd,Math.sqrt(13/3));near(s.fit.slope,-.5);
    near(s.fit.intercept,19/6);near(s.fit.r2,3/52);near(s.fit.at(3),13/6);
    const t=stats([0,1,2,3],[0,1,2,3],.1,.9);
    assert.equal(t.reason,'empty');assert.equal(t.mean,null);assert.equal(t.n,0);
    assert.throws(()=>intervalDat(t),/intervalEmpty/);
    assert.throws(()=>stats([],[],1,1),/intervalRange/);
    assert.throws(()=>stats([],[],0,Infinity),/intervalRange/);
    assert.throws(()=>stats([1],[]),/intervalSeries/);
});
test('short, constant and descending runs describe what was actually measured',()=>{
    const s=stats([3,2,1],[5,3,1]);
    near(s.fit.slope,2);near(s.fit.intercept,1);assert.equal(s.fit.origin,1);
    assert.equal(s.fit.r2,1);
    assert.equal(stats([1],[5]).sd,null);assert.equal(stats([1,2],[5,9]).reason,'short');
    const c=stats([1,2,3],[7,7,7]);
    assert.deepEqual([c.n,c.mean,c.sd,c.fit.slope,c.fit.r2],[3,7,0,0,null]);
    assert.match(intervalDat(c),/R2=NA/);
});
test('gaps, invalid rows, out-of-window returns, repeats and direction changes are separate runs',()=>{
    const x=[0,1,2,3,4,NaN,5,6,7,18,8,8,9,10,7,6,5],y=x.map(a=>a+3);
    const gaps=new Uint8Array(x.length);gaps[3]=1;
    const index=indexInterval({x,y,gaps},0,10),s=intervalStats(index);
    assert.equal(s.n,15);assert.equal(index.runs,6);
    assert.deepEqual(index.breaks,{gap:1,invalid:1,outside:1,repeat:1,turn:1});
    assert.equal(s.reason,'split');assert.equal(s.fit,null);
    assert.deepEqual([...index.spans],[0,3,3,5,6,9,10,11,11,14,14,17]);
    const runs=Array.from({length:index.runs},(_,i)=>intervalStats(index,i+1));
    assert.deepEqual(runs.map(v=>v.n),[3,2,3,1,3,3]);
    for(const r of runs.filter(v=>v.n>=3))near(r.fit.slope,1);
    assert.throws(()=>intervalStats(index,7),/intervalRun/);
    assert.throws(()=>intervalStats(index,1.2),/intervalRun/);
    const next=stats([1,2,3,4,5],[1,2,NaN,4,5]);
    assert.equal(next.n,4);assert.equal(next.index.runs,2);
});
test('numeric-table autosplit infers direction again inside a returning sweep or after a counter reset',()=>{
    const x=[0,1,2,3,2,1,0,10,11,12,0,1,2];
    const [curve]=importPlotTable('x,y\n'+x.map(a=>a+','+(a*3)).join('\n'));
    assert.deepEqual([...curve.gaps],[0,0,0,0,1,0,0,1,0,0,1,0,0]);
    const idx=indexInterval(curve,-1,13);
    assert.equal(intervalStats(idx).fit,null);
    for(let i=1;i<=4;i++)near(intervalStats(idx,i).fit.slope,3);
    const rows=plotTableCurves(readPlotTable('x,y\n0,2\n1,3\n2,4\n1,3\n0,2'),{connect:'rows'});
    assert.equal(indexInterval(rows[0],0,2).runs,2);
});
test('a shared turn adds one measured row only to a selected sweep and leaves its index and total alone',()=>{
    for(const sign of [1,-1]){
        const x=[0,1,2,1,0].map(v=>v*sign),y=[0,1,2,4,8];
        const index=indexInterval({x,y},-3,3);
        assert.equal(previousTurnSample(index,2),2);
        const included=intervalStats(index,2,{shareTurn:true});
        assert.deepEqual([included.sharedTurn,included.n],[2,3]);
        near(included.mean,14/3);near(included.fit.slope,-3*sign);near(included.fit.r2,27/28);
        const view=intervalPreview(included);
        assert.deepEqual(view.x,x.slice(2));assert.deepEqual(view.y,y.slice(2));
        intervalPreview(included,true).y.forEach((v,i)=>near(v,[1/3,-2/3,1/3][i]));
        const dat=intervalDat(included);
        assert.match(dat,/# shared_turn_sample=3 from_run=1/);
        const rows=dat.trim().split('\n').filter(l=>!l.startsWith('#')).map(l=>l.split('\t').map(Number));
        assert.deepEqual(rows.map(r=>r.slice(2,5)),[[0,3,2],[0,4,2],[0,5,2]]);
        const total=intervalStats(index,0,{shareTurn:true});
        assert.deepEqual([total.n,total.sharedTurn,total.reason],[5,null,'split']);
        assert.doesNotMatch(intervalDat(total),/shared_turn_sample/);
        assert.deepEqual([...index.spans],[0,3,3,5]);
        assert.equal(intervalStats(index,1,{shareTurn:true}).sharedTurn,null);
        assert.equal(intervalStats(index,2).reason,'short');
    }
});

test('shared turning rows supply the endpoint to peak, area, preview and both DAT exports',()=>{
    const index=indexInterval({x:[0,1,2,1,0],y:[2,1,0,6,0]},-1,3);
    const stats=intervalStats(index,2,{shareTurn:true});
    const peak=measurePeak(peakProfile(stats,{baseline:'ends'})),area=areaProfile(stats,{baseline:'ends'});
    near(peak.width,1);near(peak.height,6);near(area.net,6);
    assert.equal(areaProfile(intervalStats(index,2),{baseline:'ends'}).net,0);
    for(const text of [areaDat(area),peakDat(peak)]){
        assert.match(text,/shared_turn_sample=3 from_run=1/);
        assert.deepEqual([...readPlotTable(text).columns[0]],[2,1,0]);
    }
});

test('sharing cannot bridge an explicit gap, a repeat, a missing or excluded sample, a reset or jitter',()=>{
    const x=[0,1,2,3,2,1,0];
    for(const [xs,y=x,gaps,hi=4,run=2] of [
        [x,x,[0,0,0,0,1,0,0]],
        [[0,1,2,2,1,0],[0,1,2,2,1,0]],
        [x,[0,1,2,NaN,2,1,0]],[x,[0,1,2,3,NaN,1,0]],
        [x,x,null,2.5],[[0,1,2,0,1,2,3]],
        [[0,1,2,3,2.9,3.1,2.8,2,1,0],Array(10).fill(1),null,4,3]
    ]){
        const index=indexInterval({x:xs,y,gaps},-1,hi);
        assert.ok(index.runs>=run);
        assert.equal(previousTurnSample(index,run),null);
        assert.equal(intervalStats(index,run,{shareTurn:true}).sharedTurn,null);
    }
});

test('an inferred return remains distinct from a file break across repeated ZIP reopens',async()=>{
    const source='x,y\n0,0\n1,1\n2,2\n1,3\n0,4\n\n1,5\n2,6\n1,7\n0,8';
    let [curve]=importPlotTable(source);
    for(let i=0;i<3;i++){
        const index=indexInterval(curve,-1,3);
        assert.deepEqual([...curve.gaps],[0,0,0,1,0,1,0,1,0]);
        assert.deepEqual([...curve.sourceGaps],[0,0,0,0,0,1,0,0,0]);
        assert.deepEqual([1,2,3,4].map(r=>previousTurnSample(index,r)),[null,2,null,6]);
        const legacy=indexInterval({...curve,sourceGaps:undefined},-1,3);
        assert.equal(previousTurnSample(legacy,2),null);
        if(i<2){
            const zip=await plotArchive({curves:[curve]},{});
            [curve]=(await readPlotArchive(await zip.arrayBuffer())).model.curves;
        }
    }
});

test('unweighted statistics use finite samples independently of style, errors and axis side',()=>{
    const curve={x:[-3,-2,0,3,14],y:[-9,-6,0,9,42],errors:{lower:[100,1,100,1,2]},pointStride:500,
        xUnit:'ps',unit:'GPa',label:'private/path',yAxis:'right',scale:'log10',ymin:8,ymax:10};
    const copy=structuredClone(curve);
    const result=intervalStats(indexInterval(curve,-3,3));
    assert.equal(result.n,4);near(result.mean,-1.5);near(result.fit.slope,3);
    const text=intervalDat(result);
    assert.match(text,/axis=right/);assert.doesNotMatch(text,/private/);
    const table=readPlotTable(text);
    assert.deepEqual(table.units,['ps','GPa','','','','GPa','GPa']);
    assert.deepEqual(table.primary,[1]);assert.deepEqual([...table.columns[1]],[-9,-6,0,9]);
    assert.deepEqual([...table.columns[3]],[1,2,3,4]);
    for(const e of table.columns[6])near(e,0);
    assert.deepEqual(curve,copy);
});
test('DAT preserves global sample indices, run breaks, fitted points and residuals without copying source headers',()=>{
    const c={x:[0,1,2,3,4,5,6,7],y:[0,2,4,6,NaN,5,7,8],unit:'μm/ps',xUnit:'\n# private event\n'};
    const idx=indexInterval(c,1,7),text=intervalDat(intervalStats(idx));
    assert.doesNotMatch(text,/private|linear_fit/);
    const [y,samples,runs]=plotTableCurves(readPlotTable(text));
    assert.deepEqual([...y.gaps],[0,0,0,1,0,0]);assert.equal(y.unit,'μm/ps');
    assert.deepEqual([...samples.y],[2,3,4,6,7,8]);assert.deepEqual([...runs.y],[1,1,1,2,2,2]);
    const r=intervalStats(idx,2);
    const table=readPlotTable(intervalDat(r));
    assert.deepEqual([...table.hard],[0,0,0]);assert.deepEqual([...table.columns[4]],[2,2,2]);
    near(table.columns[6][1],1/3);near(table.columns[5][1],20/3);
    const preview=intervalPreview(r,true);
    assert.deepEqual(preview.x,[5,6,7]);near(preview.y[1],1/3);
    assert.equal(preview.thinned,false);
});
test('fit errors use the unweighted residuals, n for RMSE and n-2 for SD and slope SE',()=>{
    for(const base of [0,2**52]){
        const x=[-2,-1,0,1,2].map(v=>v+base),y=[-3,-2,2,4,9].map(v=>v+base);
        const s=stats(x,y,x[0],x[4]),{fit}=s;
        near(fit.slope,3);near(fit.r2,45/47);
        const {df,rmse,residualSD,slopeSE}=fit.errors;
        assert.equal(df,3);
        near(rmse,Math.sqrt(4/5));near(residualSD,Math.sqrt(4/3));near(slopeSE,Math.sqrt(2/15));
        assert.notEqual(s.sd,residualSD);
        assert.equal(fit.errors,fit.errors);
        [1,-1,0,-1,1].forEach((v,i)=>near(fit.residualAt(i),v));
    }
    for(const y of [[1,3,5,7,9],[7,7,7,7,7]]){
        const {fit}=stats([0,1,2,3,4],y);
        assert.deepEqual(fit.errors,{df:3,rmse:0,residualSD:0,slopeSE:0});
        assert.equal(fit.r2,y[0]===7?null:1);
    }
    assert.doesNotMatch(intervalDat(stats([0,1],[5,1])),/residual_df|slope_se/);
});

test('the largest absolute residual keeps its sign, source index and order across ties',()=>{
    const s=stats([4,2,1,0,-1,-2,-3],[55,9,4,2,-2,-3,11],-2,2);
    const peak=s.fit.maxResidual;
    assert.equal(peak,s.fit.maxResidual);
    assert.equal(peak.count,4);
    let i=peak.index;
    for(const [j,value] of [[1,1],[2,-1],[4,-1],[5,1],[1,1]]){
        assert.equal(i,j);
        near(s.fit.residualAt(i),value);
        const out=intervalDat(s,i);
        assert.ok(out.includes('# max_abs_residual_sample='+(j+1)+' signed_residual='+s.fit.residualAt(j)+' tied_samples=4'));
        assert.deepEqual(out.split('\n').filter(l=>l&&!l.startsWith('#')).map(l=>Number(l.split('\t')[3])),[2,3,4,5,6]);
        i=peak.next(i);
    }
    for(const j of [undefined,NaN,0,3,6,'1',1.5])assert.doesNotMatch(intervalDat(s,j),/max_abs_residual/);
});

test('residual selection ignores zero and rounding-only errors and can include a shared measured turn',()=>{
    for(const y of [[1,1,1,1],[1,3,5,7],[0.1,0.2,0.3,0.4]]){
        assert.equal(stats([0,1,2,3],y).fit.maxResidual,null);
    }
    const idx=indexInterval({x:[0,1,2,3,2,1,0],y:[0,1,2,23,2,1,0]},-1,4);
    assert.equal(intervalStats(idx).fit,null);
    assert.equal(intervalStats(idx,2).fit.maxResidual,null);
    const s=intervalStats(idx,2,{shareTurn:true});
    assert.deepEqual([s.sharedTurn,s.n,s.fit.maxResidual.index,s.fit.maxResidual.count],[3,4,4,1]);
    near(s.fit.residualAt(4),-8);
    assert.match(intervalDat(s,4),/max_abs_residual_sample=5 /);
    assert.doesNotMatch(intervalDat(intervalStats(idx),4),/max_abs_residual/);
});

test('the selected residual stays on a measured point after preview thinning and Y offset',()=>{
    const x=Array.from({length:16385},(_,i)=>i);
    const target=8122,base=2**52;
    const y=x.map(i=>base+i+(i===target?3:0));
    const s=stats(x,y),peak=s.fit.maxResidual;
    assert.deepEqual([peak.index,peak.count,peak.next(target)],[target,1,target]);
    const preview=intervalPreview(s,true,[peak.index]);
    assert.equal(preview.thinned,true);
    assert.equal(preview.y[preview.x.indexOf(target)],s.fit.residualAt(target));
    const mean=(x.length-1)/2;
    near(s.fit.residualAt(target),3*(1-1/x.length-(target-mean)**2/(x.length*(x.length**2-1)/12)),1e-11);
    const tiny=stats([0,1,2],[1e-28,0,1e-28]);
    assert.equal(tiny.fit.maxResidual.index,1);
});

test('sub-ULP residuals at a large Y origin survive preview and DAT even where the fitted column rounds',()=>{
    const expected=[1/6,-1/3,1/6];
    for(const origin of [0,2**52,-(2**52)]){
        const s=stats([0,1,2],[origin,origin+1,origin+3]);
        const {df,rmse,slopeSE,residualSD}=s.fit.errors;
        assert.equal(df,1);near(rmse,Math.sqrt(1/18));near(slopeSE,Math.sqrt(1/12));near(residualSD,Math.sqrt(1/6));
        const dat=intervalDat(s),preview=intervalPreview(s,true);
        assert.match(dat,/# residual_df=1 rmse=\S+ residual_sd=\S+ slope_se=/);
        const cols=readPlotTable(dat).columns;
        for(let i=0;i<3;i++){
            near(preview.y[i],expected[i]);near(cols.at(-1)[i],expected[i]);
            assert.equal(preview.y[i],cols.at(-1)[i]);
        }
    }
});

test('error diagnostics respect selected bounds, shared turns, scale and unrepresentable values',()=>{
    const q=indexInterval({x:[0,1,2,1,0],y:[-900,520,2,4,8]},0,2);
    const s=intervalStats(q,2,{shareTurn:true});
    assert.equal(s.fit.errors.df,1);
    near(s.fit.errors.rmse,Math.sqrt(2/9));near(s.fit.errors.slopeSE,Math.sqrt(1/3));
    for(const scale of [1e-270,1e270]){
        const {fit}=stats([0,1,2].map(n=>n*scale),[0,scale,3*scale],0,2*scale);
        near(fit.errors.rmse/scale,Math.sqrt(1/18));
        near(fit.errors.slopeSE,Math.sqrt(1/12));
    }
    const M=Number.MAX_VALUE;
    const extreme=stats([0,1,2],[M,-M,M]);
    assert.equal(extreme.fit.errors.residualSD,null);
    assert.equal(extreme.fit.errors.slopeSE,null);
    near(extreme.fit.errors.rmse/M,Math.sqrt(8/9));
    assert.match(intervalDat(extreme),/residual_sd=NA slope_se=NA/);
});

test('large origins, opposite extremes and underflow never manufacture a finite zero slope',()=>{
    const origin=2**52;
    const s=stats([origin,origin+1,origin+2,origin+3],[4,7,10,13],origin,origin+4);
    near(s.fit.slope,3);near(s.fit.at(origin+3),13);
    const q=stats([0,1,2],[origin,origin+1,origin+2]);near(q.sd,1);near(q.fit.slope,1);
    const M=Number.MAX_VALUE;
    const e=stats([-M,0,M],[-M,0,M],-M,M);
    assert.equal(e.mean,0);assert.equal(e.fit.slope,1);assert.equal(e.fit.at(M),M);
    assert.equal(stats([0,1,2],[-M,0,M]).fit.slope,M);
    const t=stats([-M,0,M],[0,Number.MIN_VALUE,Number.MIN_VALUE*2],-M,M);
    assert.equal(t.fit,null);assert.equal(t.reason,'precision');
    assert.equal(stats([1,2],[-M,M]).sd,null);
});
test('overview thinning preserves extreme samples and raw counts on a large series',()=>{
    const x=Float64Array.from({length:150011},(_,i)=>i);
    const y=new Float64Array(x.length);y[4027]=-900;y[4030]=2700;
    const result=stats(x,y,3,150000),preview=intervalPreview(result);
    assert.equal(result.n,149998);
    assert.ok(preview.thinned&&preview.x.length<=4096);
    assert.equal(Math.min(...preview.x),3);assert.equal(Math.max(...preview.x),150000);
    assert.equal(preview.y[preview.x.indexOf(4027)],-900);
    assert.equal(preview.y[preview.x.indexOf(4030)],2700);
    near(result.mean,1800/result.n);
});
test('an over-limit DAT is rejected before it can be offered for saving as a re-importable table',()=>{
    const x=Float64Array.from({length:235000},(_,i)=>i/7),y=Float64Array.from(x,v=>Math.cos(v));
    assert.throws(()=>intervalDat(stats(x,y)),/fileSize/);
});

test('opposing values retain a representable mean before and after DAT export',()=>{
    const h=1e16;
    for(const sign of [-1,1])for(const reverse of [false,true]){
        for(const [values,mean] of [[[h,h+2,-h,-h],.5],[[h,h,-h+2,-h-4],-.5]]){
            const y=values.map(v=>v*sign);
            if(reverse)y.reverse();
            const s=stats([0,.75,1.5,2.25],y);
            near(s.mean,mean*sign);
            assert.ok(intervalDat(s).includes(' mean='+mean*sign+' '));
        }
    }
});

test('OLS diagnostics keep a one-ULP peak above a steep trend without inventing linear residuals',()=>{
    const h=1e16;
    for(const sign of [1,-1])for(const reverse of [true,false]){
        for(const delta of [-2,0,2]){
            const x=[0,1,2],y=[0,h+delta,2*h].map(v=>sign*v);
            if(reverse){x.reverse();y.reverse();}
            const s=stats(x,y),v=sign*delta/3,r=[-v,2*v,-v];
            const {fit}=s,cols=readPlotTable(intervalDat(s)).columns;
            r.forEach((value,i)=>{near(fit.residualAt(i),value);near(cols.at(-1)[i],value);});
            near(fit.intercept,v);near(fit.errors.rmse,Math.abs(v)*Math.sqrt(2));
            near(fit.errors.slopeSE,Math.abs(v)*Math.sqrt(3));
        }
        const x=[0,3,11],y=x.map(v=>v*h*sign);
        if(reverse){x.reverse();y.reverse();}
        const s=stats(x,y);
        near(s.fit.errors.rmse,0);near(s.fit.errors.slopeSE,0);
    }
});

test('near-linear fit preserves finite samples and tiny residuals when the range crosses zero',()=>{
    for(const reverse of [false,true]){
        const x=[-1e16,1,1e16];
        if(reverse)x.reverse();
        const s=stats(x,x,-1e16,1e16);
        assert.equal(s.fit.at(1),1);assert.equal(s.fit.residualAt(1),0);
        assert.equal(readPlotTable(intervalDat(s)).columns[5][1],1);
        const small=stats([0,1,2],[-1e200,1e-150,1e200]);
        near(small.fit.at(1)/1e-150,1/3);
        near(small.fit.residualAt(1)/1e-150,2/3);
        near(small.fit.errors.rmse/1e-150,Math.SQRT2/3);
    }
});

test('a straight line across large asymmetric endpoints preserves its measured near-zero point',()=>{
    for(const reverse of [false,true])for(const m of [1,-1,2,-.5]){
        for(const x of [[-1e16,1e-16,1e16+2],[-1e36,1,2e36]]){
            if(reverse)x.reverse();
            const y=x.map(v=>m*v),s=stats(x,y,-1e37,1e37);
            const area=areaProfile(s,{baseline:'ends'});
            assert.equal(area.base.at(x[1]),y[1]);
            assert.equal(area.base.corrected(1),0);
            assert.equal(area.net,0);
            assert.equal(s.fit.at(x[1]),y[1]);
            assert.equal(s.fit.residualAt(1),0);
            assert.equal(s.fit.errors.rmse,0);
        }
    }
});

test('a small point on an exact integer slope survives rounded spans and a subnormal position ratio',()=>{
    for(const reverse of [false,true])for(const sign of [-1,1]){
        for(const extra of [0,2**-51,-(2**-51)]){
            const x=[-(2**60),1,2**59+512];
            const y=x.map(v=>sign*3*v);
            y[1]+=sign*extra;
            if(reverse){x.reverse();y.reverse();}
            const s=stats(x,y,-2e18,2e18),m=areaProfile(s,{baseline:'ends'});
            assert.equal(m.base.at(1),sign*3);
            assert.equal(m.base.corrected(1),extra?sign*extra:0);
            // The only height above the chord is at the middle vertex.
            assert.equal(m.net,extra?sign*extra*((2**60+2**59+512)/2):0);
            assert.equal(readPlotTable(areaDat(m)).columns[6][1],extra?sign*extra:0);
            if(!extra)assert.equal(s.fit.errors.rmse,0);
        }
        const x=[-1e-100,0,1e300];
        if(reverse)x.reverse();
        const s=stats(x,x.map(v=>sign*v),-1,1e301);
        const m=areaProfile(s,{baseline:'ends'});
        assert.equal(m.net,0);
        assert.equal(m.base.corrected(1),0);
        assert.equal(s.fit.errors.rmse,0);
    }
});

test('a fractional slope through a near-zero sample is not rounded before removing the trend',()=>{
    for(const [m,p,e,extra] of [[3,5,54,8],[3,7,54,0],[3,5,60,1024],[5,1,60,1024],
        [9,-7,60,1024],[11,5,60,1024]])for(const reverse of [false,true]){
        const t=[-(2**e),1,2**(e-1)+extra];
        if(reverse)t.reverse();
        const x=t.map(z=>m*z),y=t.map(z=>p*z);
        for(let i=0;i<3;i++)assert.equal(BigInt(x[i])*BigInt(p),BigInt(y[i])*BigInt(m));
        const s=stats(x,y,-2e19,2e19),area=areaProfile(s,{baseline:'ends'});
        assert.equal(area.net,0);
        assert.equal(s.fit.errors.rmse,0);
        assert.equal(area.base.at(m),p);
        y[1]+=2**-50;
        const peak=areaProfile(stats(x,y,-2e19,2e19),{baseline:'ends'});
        assert.equal(peak.base.corrected(1),2**-50);
    }
});

test('a cancelling pair near the float limit preserves a much smaller mean in either direction',()=>{
    const h=Number.MAX_VALUE;
    for(const y of [[-1e308,1.5e-150,1e308],[-h,-h,2.5e-150,h,h],[-h,-h,h,h]]){
        const x=y.map((_,i)=>i);
        for(const reverse of [false,true]){
            if(reverse)y.reverse();
            assert.equal(stats(x,y).mean,y.length===4?0:5e-151);
        }
    }
});

test('end-line residuals agree with integration on either side of the preview cache threshold',()=>{
    for(const n of [127,128,129])for(const reverse of [false,true]){
        const x=Array.from({length:n},(_,i)=>reverse?n-i-1:i);
        const y=x.map(v=>v+1e12+(v===60 ? .25 : 0));
        const s=stats(x,y),area=areaProfile(s,{baseline:'ends'});
        assert.equal(area.net,.25);
        assert.equal(area.base.corrected(x.indexOf(60)),.25);
        assert.equal(area.base.corrected(x.indexOf(59)),0);
        assert.ok(s.fit.errors.rmse>0);
    }
});

test('a tiny coordinate on a large asymmetric line is rounded only once',()=>{
    const x=[-(2**54+8),1,2**53];
    for(const reverse of [false,true]){
        if(reverse)x.reverse();
        const s=stats(x,x.map(v=>v*3),-3e16,3e16);
        const profile=areaProfile(s,{baseline:'ends'});
        assert.equal(profile.base.at(1),3);
        assert.equal(s.fit.at(1),3);
        assert.equal(profile.net,0);
    }
});
