import assert from 'node:assert/strict';
import test from 'node:test';
import {errorColumn,meanSources,replicateMean} from '../web/structure/plot-uncertainty.mjs';
import {prepareOverlay,uniqueMeanName} from '../web/structure/plot-overlays.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {publicationSvg} from '../web/structure/publication-plot.mjs';

const a={label:'A',x:[0,1,2,3],y:[1,3,5,7],unit:'K'};
const b={...a,label:'B',y:[3,NaN,7,7]};
const pack=async curves=>new Uint8Array(await (await plotArchive({curves},{})).arrayBuffer());
const open=async bytes=>(await readPlotArchive(bytes)).model.curves;

test('matched raw measurements can coincide, but the same series or a saved mean cannot be counted again',()=>{
    assert.throws(()=>replicateMean([a,a]),/replicateSource/);
    const same={...a,label:'Mean ± SD (n=2)',y:[...a.y]};
    assert.deepEqual([...replicateMean([a,same]).errors.y.minus],[0,0,0,0]);
    for(const method of ['sd','sem']){
        const original=replicateMean([a,b],method);
        assert.equal(original.errors.y.count,3);
        assert.deepEqual([...original.y],[2,NaN,6,7]);
        assert.equal(original.errors.y.minus[0],method==='sd'?Math.sqrt(2):1);
        assert.deepEqual(meanSources(original),['A','B']);
        assert.throws(()=>replicateMean([a,original]),/replicateSource/);
        assert.throws(()=>replicateMean([original,replicateMean([a,b],method)]),/replicateSource/);
        assert.throws(()=>replicateMean([{...original,errors:undefined},b]),/replicateSource/);
    }
});

test('mean names do not shadow other titles, short legend labels or removed source names',()=>{
    const label='Mean ± SD (n=2)';
    const sample=replicateMean([{...a,label},b]);
    delete sample.errors;
    sample.label='Renamed';
    assert.equal(uniqueMeanName([sample,{...a,legendLabel:label+' · 2'}],label),label+' · 3');
    const added=prepareOverlay([sample],[{...a,label},b],4);
    assert.deepEqual(added.map(c=>c.label),['[4] '+label,'[4] B']);
    assert.equal(added[0].y,a.y);
});

test('legacy SD/SEM packages infer mean provenance without adding new archive fields',async()=>{
    for(const method of ['sd','sem']){
        const sample=replicateMean([a,b],method);
        delete sample.meanOf;
        const bytes=await pack([sample]);
        assert.ok(!Buffer.from(bytes).includes('"meanOf"'));
        const [copy]=await open(bytes);
        assert.equal(copy.errors.y.count,3);
        assert.deepEqual(copy.meanOf,['A','B']);
        assert.throws(()=>replicateMean([copy,b]),/replicateSource/);
        assert.deepEqual(await pack([copy]),bytes);
    }
});

test('saved means keep provenance after bars are cleared or replaced, even with hidden inputs',async()=>{
    for(const direction of ['none','x','y']){
        const sample=replicateMean([a,b]);
        sample.label='Study average';
        sample.errors=direction==='none'?undefined:{[direction]:errorColumn(sample,direction,{kind:'fixed',amount:.5})};
        sample.privatePath='private-local-data.csv';
        const bytes=await pack([{...a,visible:false},sample]);
        assert.ok(!Buffer.from(bytes).includes(sample.privatePath));
        const list=await open(bytes),copy=list[0];
        assert.equal(list.length,1);
        assert.equal(copy.label,sample.label);
        assert.deepEqual(copy.meanOf,['A','B']);
        assert.deepEqual([...copy.y],[2,NaN,6,7]);
        assert.throws(()=>replicateMean([copy,b]),/replicateSource/);
        assert.deepEqual(await pack(list),bytes);
    }
});

test('reject malformed and inconsistent replicate metadata',async()=>{
    for(const meanOf of [['one'],['one','two'.repeat(92)],Array(65).fill('value'),'A, B',[{},'B']])
        await assert.rejects(pack([{...a,meanOf}]),/packageInvalid|packageLabel/);
    await assert.rejects(pack([{...replicateMean([a,b]),meanOf:['A','C']}]),/packageInvalid/);
});

const one=(values,method)=>replicateMean(values.map((v,i)=>({label:'R'+i,x:[1],y:[v]})),method);
const near=(a,b)=>assert.ok(Math.abs(a/b-1)<=4*Number.EPSILON,a+' ≠ '+b);

test('small and large spreads survive a plot package without squaring the raw units',async()=>{
    for(const scale of [1e-260,1e-180,1e190,1e290]){
        const raw=[1,3,5].map((q,i)=>({label:'R'+i,x:[0,1,2],y:[q*scale,(q+1)*scale,(q+2)*scale]}));
        for(const method of ['sd','sem']){
            const result=replicateMean(raw,method);
            near(result.y[0],3*scale);
            near(result.errors.y.minus[1],method==='sd'?2*scale:2*scale/Math.sqrt(3));
            const [restored]=await open(await pack([result]));
            assert.deepEqual(restored.y,result.y);
            assert.deepEqual(restored.errors.y.minus,result.errors.y.minus);
            assert.doesNotMatch(publicationSvg({curves:[restored]}),/NaN|Infinity/);
        }
    }
});

test('cancellation retains signed residuals even across multiple scales and order changes',()=>{
    for(const v of [[1e20,1,-1e20],[1,1e20,-1e20],[-1e20,1,1e20],[1e260,1e80,1,-1e260,-1e80]]){
        for(const seq of [v,[...v].reverse()]){
            near(one(seq).y[0],1/v.length);
            near(one(seq.map(x=>-x)).y[0],-1/v.length);
        }
    }
    assert.equal(one([1e308,1.2e-322,-1e308]).y[0],1.2e-322/3);
    const tiny=one([1e-250,3e-250]);
    near(tiny.errors.y.plus[0],Math.SQRT2*1e-250);
    near(one([1e308,-1e308],'sem').errors.y.plus[0],1e308);
    near(one([1e308,1.4e308]).y[0],1.2e308);
    assert.equal(one(Array(64).fill(Number.MAX_VALUE)).errors.y.plus[0],0);
});

test('reject unrepresentable spreads or endpoints on the actual data row only',()=>{
    const sample=(u,v,method)=>replicateMean([{...a,y:[1,NaN,u,1]},{...b,y:[2,1,v,2]}],method);
    const m=Number.MAX_VALUE;
    assert.throws(()=>sample(-m,m,'sd'),/^Error: replicateRange:3$/);
    assert.equal(sample(-m,m,'sem').errors.y.plus[2],m);
    assert.throws(()=>sample(0,Number.MIN_VALUE,'sem'),/replicateRange:3/);
    assert.throws(()=>sample(1.5e308,m,'sd'),/replicateRange:3/);
    assert.equal(sample(0,0,'sem').errors.y.minus[2],0);
});
