import {test} from 'node:test';
import assert from 'node:assert/strict';
import {computePaths,pathData} from '../web/structure/particle-analysis.mjs';
import {createDistanceKernel} from '../web/structure/trajectory-kernel.mjs';

const skew=[[10,0,0],[8,6,0],[0,0,12]], slab=[true,true,false];
const orthogonal=[[10,0,0],[0,8,0],[0,0,12]];
function pathsFor(points,n=64,cell=skew,pbc=slab){
    const items=Array.from({length:n},(_,i)=>({id:i===0?'9007199254740993':String(i),element:i%2?'Li':'He',index:i}));
    const rows=points.map(([x,y,z],step)=>{
        const atoms=items.map(({id,element},i)=>({id,element,position:[x,y,z+i/256]}));
        if(step%2)atoms.reverse();
        return {units:'angstrom',explicitIds:true,step,cell,pbc,atoms};
    });
    const settings={start:0,end:rows.length-1,stride:17,coordinates:'auto',items,explicit:true};
    return {source:{count:rows.length,getFrame:i=>rows[i]},settings,rows};
}
const moving=Array.from({length:65},(_,i)=>i===0?[17,5,0]:[0,0,i]);
async function compare({source,settings},extra={}){
    const expected=await computePaths(source,settings,{loadKernel:null});
    assert.equal(expected.images,undefined);
    const actual=await computePaths(source,settings,extra);
    const {images,...result}=actual;
    assert.deepEqual(result,expected);
    assert.equal(pathData(result),pathData(expected));
    return actual;
}

test('paths unwrap all skipped frames across both tilted faces before sampling the endpoint',async()=>{
    const input=pathsFor(moving),original=structuredClone(input.rows);
    const result=await compare(input);
    assert.deepEqual(result.images,{classified:4096,total:4096});
    assert.deepEqual(result.frames.map(frame=>frame.ordinal),[0,17,34,51,64]);
    assert.equal(result.readFrames,65);
    assert.deepEqual(Array.from(result.tracks[0].points),[17,5,0,18,6,17,18,6,34,18,6,51,18,6,64]);
    assert.equal(result.tracks[0].id,'9007199254740993');
    assert.equal(result.tracks[63].points.at(-1),64+63/256);
    assert.deepEqual(input.rows,original);
});

test('ambiguous half-box hops and long moves use the exact solver, even on unsampled frames',async()=>{
    const points=Array.from({length:65},(_,i)=>[i<5?0:i<7?5:3,0,i<6?0:8]);
    const s=pathsFor(points,128,orthogonal,slab);
    const result=await compare(s);
    assert.equal(result.images.total,8192);
    assert.ok(result.images.classified>0 && result.images.classified<=8192-2*128);
    assert.equal(result.tracks[0].points.at(-1),8);
    s.rows[12].atoms[0].position[0]=NaN;
    for(const loadKernel of [null,createDistanceKernel])
        await assert.rejects(computePaths(s.source,s.settings,{loadKernel}),/第 13 帧.*原子 9007199254740993/);
});

test('failed imports, traps, partial writes and nonperiodic image codes never replace exact coordinates',async()=>{
    const s=pathsFor(moving);
    for(const loadKernel of [()=>{throw Error('offline');},async()=>null]){
        const result=await compare(s,{loadKernel});
        assert.equal(result.images,undefined);
    }
    for(const mode of ['trap','short','nonperiodic','large']){
        const kernel=await createDistanceKernel(),shift=kernel.motionShifts;
        let calls=0;
        kernel.motionShifts=(n,...params)=>{
            if(++calls!==1)return shift(n,...params);
            if(mode==='trap')throw new WebAssembly.RuntimeError('test');
            if(mode==='short')kernel.bands.fill(0,0,n-1);
            if(mode==='nonperiodic')kernel.bands.fill(16,0,n);
            if(mode==='large')kernel.bands.fill(0,0,n);
            return true;
        };
        const result=await compare(s,{loadKernel:()=>kernel});
        assert.equal(result.images.classified,63*64);
        assert.equal(calls,64);
    }
});

test('short or nonperiodic tracks, raw positions and explicit file images skip the kernel',async()=>{
    let loads=0;
    const loadKernel=()=>{loads++;return createDistanceKernel();};
    for(const s of [pathsFor(moving.slice(1)),pathsFor(moving.concat(moving),63),
        pathsFor(moving,64,orthogonal,[false,false,false])]){
        const result=await compare(s,{loadKernel});
        assert.equal(result.images,undefined);
    }
    const s=pathsFor(moving);
    s.settings.coordinates='raw';
    await compare(s,{loadKernel});
    for(const f of s.rows)f.coordinateKind='unwrapped';
    s.settings.coordinates='auto';
    await compare(s,{loadKernel});
    assert.equal(loads,0);
});

test('cancelling during path kernel startup does not resume on the exact fallback',async()=>{
    const {source,settings}=pathsFor(moving),controller=new AbortController();
    const reason=Error('stop'),read=source.getFrame;
    let enter,fail,reads=0;
    const started=new Promise(resolve=>{enter=resolve;});
    const pending=new Promise((_,reject)=>{fail=reject;});
    source.getFrame=i=>{reads++;return read(i);};
    const result=computePaths(source,settings,{signal:controller.signal,loadKernel:()=>{enter();return pending;}})
        .then(()=>null,e=>e);
    await Promise.race([started,result]);
    controller.abort(reason);
    const outcome=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve('still waiting')))]);
    fail(Error('late import failure'));
    await result;
    assert.equal(outcome,reason);
    assert.equal(reads,1);
});

test('changing boundaries, duplicate IDs and run breaks still block paths through unselected frames',async()=>{
    for(const [mutate,error] of [
        [s=>s.rows[30].pbc=[true,true,true],/第 31 帧.*变胞/],
        [s=>s.rows[30].atoms[1].id=s.rows[30].atoms[0].id,/第 31 帧.*重复/],
        [s=>s.source.getLammpsSegments=async()=>[{start:0,end:29},{start:30,end:64}],/同一运行段/]
    ]){
        const s=pathsFor(moving);
        mutate(s);
        for(const loadKernel of [null,createDistanceKernel])
            await assert.rejects(computePaths(s.source,s.settings,{loadKernel}),error);
    }
});
