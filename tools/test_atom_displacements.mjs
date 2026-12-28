import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as particles from '../web/structure/particle-analysis.mjs';
import {createDistanceKernel} from '../web/structure/trajectory-kernel.mjs';

const tilt=[[10,0,0],[8,6,0],[0,0,12]], ortho=[[10,0,0],[0,8,0],[0,0,12]];
const slab=[true,true,false], options={reference:0,coordinates:'auto'};
function frames(n=16385,cell=tilt,pbc=slab) {
    const make=(step,x,y)=>({
        units:'angstrom',explicitIds:true,step,cell,pbc,atoms:Array.from({length:n},(_,j)=>({
            id:j?String(j):'9007199254740995',element:j%2?'Li':'He',position:[x,y,j/256]
        }))
    });
    const reference=make(0,17,5),current=make(1,0,0);
    current.atoms.reverse();
    return [current,reference];
}

async function check([current,reference],settings=options,extra={}){
    const expected=particles.atomDisplacements(current,reference,settings);
    const {images,...actual}=await particles.computeAtomDisplacements(current,reference,settings,extra);
    assert.deepEqual(actual,expected);
    return {...actual,images};
}

test('large tilted slab matches text IDs in current order, ignores missing sites and keeps the free axis',async()=>{
    const pair=frames(), [current,reference]=pair,n=current.atoms.length;
    const before=[...current.atoms[0].position];
    current.atoms[1].id='absent';
    current.atoms[2].element='H';
    current.atoms[3].position[2]+=12;
    const result=await check(pair);
    assert.equal(result.values[0],Math.hypot(1,1));
    assert.ok(Number.isNaN(result.values[1]) && Number.isNaN(result.values[2]));
    assert.equal(result.values[3],Math.hypot(1,1,12));
    assert.equal(result.values.at(-1),Math.hypot(1,1));
    assert.deepEqual(result.images,{classified:n-3,total:n-2});
    assert.deepEqual(current.atoms[0].position,before);
    assert.equal(reference.atoms[0].id,'9007199254740995');
});

test('half-cell, distant images and an unchecked axis still use the exact reference distance',async()=>{
    const pair=frames(16385,ortho,[true,false,false]);
    for(const atom of pair[1].atoms)atom.position[1]=0;
    for(const atom of pair[0].atoms)atom.position[0]=10;
    for(const [j,x] of [2,2+1e-10,2-1e-10,111,17,27].entries())pair[0].atoms[j].position[0]=x;
    pair[0].atoms[6].position[1]=8;
    const {images,values}=await check(pair);
    assert.equal(values[0],5);assert.equal(values[3],4);
    assert.equal(values[4],0);assert.equal(values[5],0);
    assert.equal(values[6],Math.hypot(3,8));
    assert.deepEqual(images,{classified:16380,total:16385});
});

test('explicit reference order, images, raw, nonperiodic and small inputs keep their semantics without loading a kernel',async()=>{
    let loaded=0;
    const bypass={loadKernel(){loaded++;throw Error("unexpected call");}};
    const pair=frames(16385);
    assert.equal((await check(pair,{coordinates:'raw'},bypass)).values[0],Math.hypot(17,5));
    for(const row of pair){
        row.coordinateKind='image';
        for(const atom of row.atoms)atom.unwrappedPosition=[atom.position[0]+row.step*10,...atom.position.slice(1)];
    }
    assert.equal((await check(pair,options,bypass)).values[0],Math.hypot(7,5));
    assert.equal((await check(frames(16385,tilt,[false,false,false]),options,bypass)).mode,'raw');
    assert.equal((await check(frames(16),options,bypass)).images,undefined);
    assert.equal(loaded,0);
    const ordered=frames();
    for(const row of ordered)row.explicitIds=false;
    ordered[0].atoms.reverse();
    await assert.rejects(particles.computeAtomDisplacements(...ordered),/顺序始终一致/);
    assert.equal((await check(ordered,{assumeOrder:true})).images.classified,16385);
});

test('reject invalid IDs, invalid positions, unknown axes and mismatched cells before reporting values',async()=>{
    const pair=frames();
    pair[1].atoms[0].id=1;
    await assert.rejects(particles.computeAtomDisplacements(...pair,options),/第 1 帧.*重复/);
    pair[1].atoms[0].id='9007199254740995';
    pair[0].atoms[0].position[1]=NaN;
    await assert.rejects(particles.computeAtomDisplacements(...pair,options),/有效的原子坐标/);
    pair[0].atoms[0].position[1]=0;
    pair[0].pbcKnown=[true,false,true];
    await assert.rejects(particles.computeAtomDisplacements(...pair,options),/确认每个方向/);
    delete pair[0].pbcKnown;
    pair[0].cell=ortho;
    await assert.rejects(particles.computeAtomDisplacements(...pair,options),/变胞轨迹/);
});

test('incomplete writes, illegal codes, false proposals and a broken loader never change any magnitude',async()=>{
    const pair=frames(16385);
    const failed=await check(pair,options,{loadKernel:async()=>{throw Error('unavailable');}});
    assert.equal(failed.images,undefined);
    const kernel=await createDistanceKernel();
    let calls=0;
    const bad={...kernel,motionShifts(n){
        calls++;
        kernel.bands.fill(0,0,n);
        if(calls===1)kernel.bands[0]=16;
        if(calls===2)kernel.bands[n-1]=255;
        return true;
    }};
    const result=await check(pair,options,{loadKernel:async()=>bad});
    assert.equal(calls,3);
    assert.deepEqual(result.images,{classified:0,total:16385});
});

test('cancel a delayed kernel and a running displacement block, then retry independently',async()=>{
    const pair=frames();
    const abort=new AbortController(),reason=Error('stopped');
    abort.abort(reason);
    let calls=0;
    await assert.rejects(particles.computeAtomDisplacements(...pair,options,{signal:abort.signal,loadKernel(){calls++;}}),e=>e===reason);
    assert.equal(calls,0);
    let started,rejectLoad;
    const loading=new Promise(resolve=>{started=resolve;});
    const controller=new AbortController();
    const pending=particles.computeAtomDisplacements(...pair,options,{signal:controller.signal,
        loadKernel:()=>new Promise((resolve,reject)=>{rejectLoad=reject;started();})});
    await loading;controller.abort(reason);
    await assert.rejects(pending,e=>e===reason);rejectLoad(Error('late loader'));
    const second=new AbortController(),kernel=await createDistanceKernel();
    const spy={...kernel,motionShifts(...args){calls++;second.abort(reason);return kernel.motionShifts(...args);}};
    await assert.rejects(particles.computeAtomDisplacements(...pair,options,{signal:second.signal,loadKernel:async()=>spy}),e=>e===reason);
    assert.equal(calls,1);
    assert.equal((await check(pair)).images.classified,16385);
});

test('displacement DAT keeps zero steps, escaped text IDs, unavailable values and source-unit metadata',async()=>{
    const pair=frames(3),[frame,reference]=pair;
    for(const f of pair){f.units='raw';f.sourceUnits='nm';}
    frame.atoms[0].id=reference.atoms[2].id='a\\b\tc\nd';
    frame.atoms[1].element='Au';
    const data=await check(pair);
    const text=particles.displacementData({...data,frame,ordinal:4,reference:1,referenceStep:0,draft:true});
    assert.match(text,/length_unit=nm; coordinates=mic/);
    assert.match(text,/reference_frame=2; reference_step=0; current_frame=5; current_step=1; current_source=draft/);
    const rows=text.trimEnd().split('\n').slice(4).map(row=>row.split('\t'));
    assert.deepEqual(rows,[
        ['1','a\\\\b\\tc\\nd','He',String(Math.SQRT2),'ok'],
        ['2','1','Au','NaN','unavailable'],
        ['3','9007199254740995','He',String(Math.SQRT2),'ok']
    ]);
});

test('ordered DAT uses row indices without inventing explicit IDs or step numbers',async()=>{
    const pair=frames(1),[frame]=pair;
    for (const f of pair){f.explicitIds=false;delete f.step;}
    const data=await check(pair,{assumeOrder:true,coordinates:'raw'});
    const text=particles.displacementData({...data,frame,reference:0,ordinal:2});
    assert.match(text,/reference_step=not_recorded; current_frame=3; current_step=not_recorded/);
    assert.match(text,/matching=row_order/);
    assert.ok(text.endsWith('1\t-\tHe\t'+Math.hypot(17,5)+'\tok\n'));
});
