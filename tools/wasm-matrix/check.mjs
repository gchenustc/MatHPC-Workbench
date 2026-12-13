import fs from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {square} from '../../web/structure/lattice-math.mjs';
import {createSolver} from './wasm.mjs';
import {newCheck,checkMatrix,grade,compareProduct} from './accuracy.mjs';
import {gate,decision} from './design.mjs';
const bytes=fs.readFileSync(new URL('../../build-install-local/wasm-matrix/solver.wasm',import.meta.url));
const {solve}=await createSolver(bytes);
test('Known complex eigensystem, sorted results and independent returned vectors',()=>{
    const m=square(2);m.re.set([1,0,0,1]);m.im.set([0,2,-2,0]);
    const a=solve(m,true),before=structuredClone(a);
    assert.deepEqual([...a.values],[-1,3]);
    assert.deepEqual(solve(m,false),{values:a.values,eigen:null});
    const biggest=square(384);
    biggest.re[0]=7;
    const out=solve(biggest,true);
    assert.equal(out.values.at(-1),7);assert.equal(out.eigen.at(-1)[0],1);
    const single=square(1);single.re[0]=-2;
    assert.deepEqual([...solve(single).values],[-2]);
    assert.deepEqual(a,before);
});
test('Bad dimensions, nonfinite values, wrong memory state and a subsequent valid call',async()=>{
    const {instance:{exports:{prepare,run}}}=await WebAssembly.instantiate(bytes,{});
    assert.equal(run(3,1),1);assert.equal(prepare(0,0),0);assert.equal(prepare(385,0),0);assert.equal(prepare(1,2),0);
    for(const x of [square(0),square(385),{...square(2),n:3}])assert.throws(()=>solve(x),/matrixSize/);
    for(const x of [NaN,Infinity,-Infinity]){
        const m=square(2);m.im[1]=x;
        assert.throws(()=>solve(m),/numeric/);
    }
    assert.equal(solve(square(1)).values[0],0);
});
test('Projectors allow rotations within degenerate eigenspaces and reject mixing across a gap',()=>{
    const m=square(3);m.re.set([2,0,0,0,2,0,0,0,7]);
    function rotated(i){
        const info=newCheck();info.modes=3;
        checkMatrix(m,x=>{
            const r=solve(x);
            const u=r.eigen[0],v=r.eigen[i],a=u.slice(),b=v.slice();
            for(let j=0;j<u.length;j++){
                u[j]=(a[j]+b[j])*Math.SQRT1_2;
                v[j]=(a[j]-b[j])*Math.SQRT1_2;
            }
            return r;
        },true,info);
        return grade(info);
    }
    assert.deepEqual(rotated(1).failures,[]);
    assert.deepEqual(new Set(rotated(2).failures),new Set(['projector','residual']));
});
test('A sign change outside the soft-mode tolerance fails the check',()=>{
    const info=newCheck();
    const result=frequency=>({data:{natom:2,qs:Array.from({length:123},()=>({q:[0,0,0],modes:[{frequency}]}))},archive:[]});
    compareProduct(result(-.05),result(.05),info,{name:'Si',task:'path'});
    assert.equal(info.signErrors,123);
    assert.ok(info.errors.thz>gate.thz);
});
test('A single fast kernel cannot overrule the time, memory, tail or sample-count gates',()=>{
    function trial(time,peak,last=time,heavy=true){
        const fresh=Array.from({length:gate.pairs},(_,i)=>({js:{ms:100},wasm:{ms:i?time:last,kernel:1}}));
        const memory=Array.from({length:gate.memoryPairs},()=>({js:{privateKiB:100},wasm:{privateKiB:peak}}));
        return decision({fresh,memory,job:{heavy}});
    }
    assert.equal(trial(76,76).pass,false);
    assert.equal(trial(75,100).pass,true);
    assert.equal(trial(100,75).pass,true);
    assert.equal(trial(70,111).pass,false);
    assert.equal(trial(70,91,121).pass,false);
    assert.equal(trial(111,75,110,false).pass,false);
    assert.throws(()=>decision({fresh:[],memory:[],job:{heavy:true}}),/Incomplete/);
});
