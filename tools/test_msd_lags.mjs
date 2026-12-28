import test from 'node:test';
import assert from 'node:assert/strict';
import {computeMsd,fitDiffusion,msdData} from '../web/structure/msd.mjs';
import {makeLagAccumulator} from '../web/structure/msd-fft.mjs';
import {createDistanceKernel} from '../web/structure/trajectory-kernel.mjs';

function sourceFor(count,atoms=32){
    // The two edges exercise linear (zero-padded) rather than cyclic lags.
    // Half the atoms move and half stay fixed; odd rows reverse their order.
    return {count,getFrame:i=>{
        const row=Array.from({length:atoms},(_,j)=>({id:j,element:j%2?'He':'Li',
            position:j%2 ? [1,2,3] : [i===0?-2:i===count-1?3:0,i/4,Math.sin(i*.31)]}));
        return {step:i,units:'angstrom',explicitIds:true,atoms:i%2?row.reverse():row};
    }};
}
const options=src=>({start:0,end:src.count-1,dt:1,stepsPerFrame:1,timeBasis:'frames',coordinates:'raw',
    averageOrigins:true,elements:[],ids:[],groups:['all','element'],directions:['total','x','y','z']});
function near(a,b,note=''){
    assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),note+' '+a+' vs '+b);
}
function direct(samples,lag){
    let s=0;
    for(let i=0;i<samples.length-lag;i++)s+=(samples[i+lag]-samples[i])**2;
    return s/(samples.length-lag);
}

test('MSD vector sums, atom counts and exported origins agree with explicit pairs across the FFT boundary',async()=>{
    for(const n of [95,96,97,127,128,129]){
        const src=sourceFor(n),cfg=options(src),out=await computeMsd(src,cfg);
        const points=Array.from({length:n},(_,i)=>src.getFrame(i).atoms.find(a=>a.id===0).position);
        const columns=[0,1,2].map(axis=>points.map(p=>p[axis]));
        const selected=new Set(['all:total','all:x']);
        const [first,clock,header,...rows]=msdData(out,selected).trim().split('\n');
        assert.match(first,/averaged across all time origins/);
        assert.match(clock,/frame interval 1/);
        assert.equal(header,'time_fs\tall_total_A2\tall_x_A2\torigin_count');
        assert.equal(rows.length,n);
        assert.equal(out.channels.length,12);
        for(let lag=0;lag<n;lag++){
            const [x,y,z]=columns.map(a=>direct(a,lag)),expected={x,y,z,total:x+y+z};
            for(const {key,direction,values,atoms} of out.channels){
                const all=key.startsWith('all:');
                assert.equal(atoms,all?32:16);
                near(values[lag],key.startsWith('element:He:')?0:expected[direction]/(all?2:1),key+' '+lag);
            }
            const [time,total,dx,origins]=rows[lag].split('\t').map(Number);
            assert.equal(time,lag);assert.equal(origins,n-lag);
            near(total,expected.total/2);near(dx,x/2);
        }
    }
});

test('multi-origin cancellation during reduction discards all partially averaged channels',async()=>{
    const src=sourceFor(129),controller=new AbortController(),reason=new Error('stop reducing');
    let last=0;
    await assert.rejects(computeMsd(src,options(src),{signal:controller.signal,progress:n=>{
        last=n;
        if(n===src.count+1)controller.abort(reason);
    }}),err=>err===reason);
    assert.equal(last,src.count+1);
});

test('the standalone statistics accumulator retains normalized, tapered linear correlations',()=>{
    const n=97,samples=new Float64Array(n),result=new Float64Array(49);
    samples[0]=1;samples[n-1]=-1;
    const acf=makeLagAccumulator(n,{correlation:true});
    assert.equal(acf(samples,0,result),result);
    assert.equal(result[0],1);
    for(const v of result.slice(1))near(v,0);
    assert.ok(acf(samples.fill(7),0,result).every(Number.isNaN));
});

for(const waitFor of ['reference','segments','frame','kernel']){
    test('MSD releases a pending '+waitFor+' on abort without closing the shared reader',async()=>{
        const src=sourceFor(96),read=src.getFrame,controller=new AbortController();
        const reason=new Error('stop before '+waitFor+' arrives');
        let enter,rejectLate,reads=0;
        const entered=new Promise(resolve=>{enter=resolve;});
        const pending=new Promise((_,reject)=>{rejectLate=reject;});
        const pause=()=>{enter();return pending;};
        src.getFrame=i=>{
            reads++;
            if((!i && waitFor==='reference') || (i===1 && waitFor==='frame'))return pause();
            return read(i);
        };
        if(waitFor==='segments'){
            src.format='lammps-dump';
            src.getLammpsSegments=pause;
        }
        const result=computeMsd(src,options(src),{signal:controller.signal,loadKernel:pause})
            .then(()=>new Error('unexpected success'),err=>err);
        await entered;
        const before=reads;
        controller.abort(reason);
        const event=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve('still waiting')))]);
        rejectLate(new Error('late input error'));
        await result;
        assert.equal(event,reason);
        assert.equal(reads,before);
    });
}

const dat=result=>{
    const selected=new Set(result.channels.map(c=>c.key));
    return msdData(result,selected,fitDiffusion(result,selected,1,result.times.length-2));
};

test('Rust computes linear lag sums in existing bounded space, including the final padded size',async()=>{
    const k=await createDistanceKernel(),buffer=k.xyz.buffer;
    k.xyz.fill(-7);
    for(const invalid of [NaN,1,0,-1,3,513,1024.5,16384,2**32+8])assert.equal(k.lagSums(invalid),false);
    assert.ok(k.xyz.every(x=>x===-7));
    for(const n of [96,127,128,129,257,512,1025,2049,4096,4097]){
        const metrics={accelerated:0};
        const native=makeLagAccumulator(n,{kernel:k,metrics}),js=makeLagAccumulator(n);
        const series=new Float64Array(3*n),a=new Float64Array(n),b=new Float64Array(n);
        for(let i=0;i<n;i++)series.set([1e8+Math.sin(.25*i),i===0?4:i===n-1?-2:0,3],3*i);
        for(const axis of [0,1,2]){
            native(series,axis,a);js(series,axis,b);
            assert.deepEqual(a,b);
            const column=Array.from({length:n},(_,i)=>series[3*i+axis]);
            for(const lag of [1,8,9,11,n>>1,n-9,n-8,n-1])near(a[lag],direct(column,lag));
        }
        assert.equal(metrics.accelerated,n<=4096?3:0);
        assert.equal(k.xyz.buffer,buffer);
    }
});

test('one private instance handles periodic displacements then MSD lags with identical fits and DAT',async()=>{
    const src=sourceFor(129,64),cfg={...options(src),coordinates:'mic',drift:'mean'};
    const read=src.getFrame;
    src.getFrame=i=>({...read(i),cell:[[20,0,0],[3,10,0],[0,0,15]],pbc:[true,true,true]});
    let loads=0;
    const out=await computeMsd(src,cfg,{loadKernel:async()=>{loads++;return createDistanceKernel();}});
    const ref=await computeMsd(src,cfg,{loadKernel:null});
    assert.equal(loads,1);
    const {images,fft,...values}=out;
    assert.ok(images.classified>0);
    assert.deepEqual(fft,{accelerated:192,total:192});
    assert.deepEqual(values,ref);
    assert.equal(dat(out),dat(ref));
});

test('partial work, wrong symmetry, wrong scaling or a trap disables lag acceleration without losing the current series',async()=>{
    const src=sourceFor(129),cfg=options(src),ref=await computeMsd(src,cfg,{loadKernel:null});
    for(const mode of ['reject','trap','nan','scale','interior','tail','partial']){
        const k=await createDistanceKernel(),run=k.lagSums;
        let calls=0;
        k.lagSums=n=>{
            if(++calls===1)return run(n);
            if(mode==='trap')throw Error('trap');
            if(mode==='reject')return false;
            if(mode==='partial')return true;
            assert.ok(run(n));
            if(mode==='scale')k.xyz[n]*=2;
            if(mode==='nan')k.xyz[n+21]=NaN;
            if(mode==='interior')k.xyz[n+20]+=1;
            if(mode==='tail')k.xyz[n+128]=k.xyz[2*n-128]=0;
            return true;
        };
        const {fft,...result}=await computeMsd(src,cfg,{loadKernel:()=>k});
        assert.equal(calls,2,mode);
        assert.deepEqual(fft,{accelerated:1,total:96});
        assert.deepEqual(result,ref);
        assert.equal(dat(result),dat(ref));
    }
    const noKernel=await computeMsd(src,cfg,{loadKernel:()=>Promise.reject(Error('disabled'))});
    assert.deepEqual(noKernel,ref);
});

test('short, tiny, single-origin, out-of-capacity and irregular raw trajectories skip Wasm startup',async()=>{
    let calls=0;
    const runtime={loadKernel:()=>{calls++;return createDistanceKernel();}};
    for(const [n,count,averageOrigins] of [[95,64,true],[96,1,true],[257,64,false],[4097,2,true]]){
        const src=sourceFor(n,count),result=await computeMsd(src,{...options(src),averageOrigins},runtime);
        assert.equal(result.fft,undefined);
    }
    const src=sourceFor(96),read=src.getFrame;
    src.getFrame=i=>({...read(i),step:i*2+(i>=12?1:0)});
    await assert.rejects(computeMsd(src,{...options(src),timeBasis:'steps'},runtime),/等间隔帧/);
    assert.equal(calls,0);
});
