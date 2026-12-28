import {test} from 'node:test';
import assert from 'node:assert/strict';
import {atomCoordination,coordinationData} from '../web/structure/particle-analysis.mjs';
import {computeRdf} from '../web/structure/rdf.mjs';

function frame(points) {
    return {units:'angstrom',explicitIds:true,
        atoms:points.map(([element,x,y=0,z=0],i)=>({element,id:String(i+1),position:[x,y,z]}))};
}

test('the filter limits neighbors, never centers, and an absent species differs from an empty shell',async()=>{
    const input=frame([['Si',0],['O',1],['O',3],['Li',-1]]);
    const get=async neighbor=>(await atomCoordination(input,{cutoff:1,neighbor}));
    const all=await get('');
    assert.deepEqual([...all.values],[2,1,0,1]);
    const oxygen=await get('O');
    assert.deepEqual([...oxygen.values],[1,0,0,0]);
    assert.deepEqual([...(await get(' o ')).values],[1,0,0,0]);
    const missing=await get('Cl');
    assert.deepEqual([...missing.values],[0,0,0,0]);
    assert.equal(missing.neighborCount,0);
    assert.equal(oxygen.neighborCount,2);
    assert.equal(all.neighborCount,4);
    const isolated=await atomCoordination(input,{cutoff:0.5,neighbor:'O'});
    assert.equal(isolated.neighborCount,2);
    assert.deepEqual([...isolated.values],[0,0,0,0]);
});

test('translating a pair on the inclusive endpoint cannot drop it from either neighbor grid',async()=>{
    for (const count of [3,80]) for (const options of [{},{loadKernel:null}]) {
        for (const [origin,left,right,expected] of [
            [0,0.2,0.3,1],[1e6,0.2,0.3,1],[1e6,0.2,0.300000001,0],
            [1e9,0.5,0.6,1],[1e9,0.5,0.600001,0]
        ]) {
            const f=frame(Array.from({length:count},(_,i)=>[i===1?'Li':'O',origin+([0,left,right][i]??i)]));
            const data=await atomCoordination(f,{cutoff:0.1,neighbor:'O'},options);
            assert.equal(data.values[1],expected);
            const r=await computeRdf({count:1,getFrame:()=>f},{start:0,end:0,stride:1,mode:'counts',
                range:0.1,bins:8,cutoff:0.1,pairs:[['Li','O']]},options);
            assert.equal(r.series[0].average,expected);
            assert.equal(r.series[0].integral.at(-1),expected);
        }
    }
});

test('an exact custom label takes precedence over chemical capitalization',async()=>{
    const f=frame([['Co',0],['CO',0.5],['CO',1]]);
    const result=await atomCoordination(f,{cutoff:1,neighbor:'CO'});
    assert.equal(result.neighborCount,2);
    assert.deepEqual([...result.values],[2,1,1]);
});

test('handle non-finite input before indexing or skipping a missing species, and honor early cancellation',async()=>{
    const invalid=frame([['Si',0],['O',NaN]]);
    await assert.rejects(atomCoordination(invalid,{cutoff:1,neighbor:'Cl'}),/坐标/);
    await assert.rejects(atomCoordination(invalid,{cutoff:1},{signal:AbortSignal.abort()}),{name:'AbortError'});
    for(const cutoff of [0,-1,NaN,Infinity])await assert.rejects(atomCoordination(invalid,{cutoff}),/配位截断/);
});

test('a half cell can include both images, including on a single periodic axis',async()=>{
    const input={...frame([['Si',0],['O',2]]),cell:[[4,0,0],[0,8,0],[0,0,8]],pbc:[true,false,false]};
    for (const [cutoff,neighbor,expected] of [[2-1e-8,'',[0,0]],[2,'',[2,2]],[2,'O',[2,0]],[4,'O',[2,2]],[4,'',[4,4]]]) {
        assert.deepEqual([...(await atomCoordination(input,{cutoff,neighbor})).values],expected);
    }
});

// Small exhaustive oracle. The triangular cell spans at most one primary
// box here, so two translations either way include every neighbor at 4.1.
function imageOracle(f,cutoff,neighbor) {
    const shifts=f.pbc.map(active=>active?[-2,-1,0,1,2]:[0]);
    const [a,b,c]=f.cell;
    return f.atoms.map((atom,i)=>{
        let count=0;
        for (const [j,other] of f.atoms.entries()) {
            if (neighbor && neighbor!==other.element) continue;
            const [x,y,z]=atom.position,[u,v,w]=other.position;
            for (const l of shifts[0]) for (const m of shifts[1]) for (const n of shifts[2]) {
                if (i===j && !l && !m && !n) continue;
                const dx=x-u+l*a[0]+m*b[0]+n*c[0], dy=y-v+m*b[1]+n*c[1], dz=z-w+n*c[2];
                if (dx*dx+dy*dy+dz*dz<=cutoff*cutoff) count++;
            }
        }
        return count;
    });
}

test('eight boundary masks agree with independent image counts, including coincident distinct sites',async()=>{
    let seed=98531;
    const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
    for (let mask=0;mask<8;mask++) {
        const cell=[[4,0,0],[-1,5,0],[0.75,-0.5,6]];
        const f=frame(Array.from({length:68},(_,i)=>{
            const u=rnd(),v=rnd(),w=rnd();
            return [i%3?'O':'Li',4*u-v+0.75*w,5*v-0.5*w,6*w];
        }));
        f.cell=cell;
        f.pbc=[1,2,4].map(n=>Boolean(n&mask));
        f.atoms.at(-1).position=[...f.atoms[0].position];
        for(const [cutoff,neighbor] of [[1.37,'O'],[4.1,'']]) {
            const expected=imageOracle(f,cutoff,neighbor);
            const quick=await atomCoordination(f,{cutoff,neighbor});
            const exact=await atomCoordination(f,{cutoff,neighbor},{loadKernel:null});
            assert.deepEqual([...quick.values],expected);
            assert.deepEqual(exact.values,quick.values);
            assert.equal(exact.pairs.classified,0);
            if(cutoff<2)assert.ok(quick.pairs.classified>0);
        }
    }
});

test('tile boundaries, invalid records, traps and failed loads replay every affected pair',async()=>{
    const f=frame(Array.from({length:147},(_,i)=>[i%2?'O':'Li',i*0.001]));
    const opts={cutoff:1};
    const quick=await atomCoordination(f,opts);
    assert.equal(quick.pairs.total,147*146/2);
    assert.equal(quick.pairs.classified,quick.pairs.total);
    assert.ok(quick.values.every(n=>n===146));
    for (const fault of ['trap','missing','invalid','import']) {
        let calls=0;
        const loadKernel=()=>{
            if(fault==='import')throw Error('unavailable');
            const capacity=64,bands=new Uint8Array(capacity);
            return {capacity,xyz:new Float64Array(capacity*3),bands,classify(n){
                calls++;
                if(calls===1) {bands.fill(1,0,n);return true;}
                if(fault==='trap')throw Error('trapped');
                bands.fill(0,0,n-1);
                if(fault==='invalid')bands[n-1]=4;
                return true;
            }};
        };
        const result=await atomCoordination(f,opts,{loadKernel});
        assert.deepEqual(result.values,quick.values);
        assert.equal(result.pairs.classified,fault==='import'?0:64);
        assert.equal(calls,fault==='import'?0:2);
    }
});

test('abort while loading never launches the fallback search',async()=>{
    const f=frame(Array.from({length:64},(_,i)=>['O',i/10]));
    const controller=new AbortController();
    const task=atomCoordination(f,{cutoff:2},{signal:controller.signal,
        loadKernel:()=>new Promise(()=>{})});
    controller.abort();
    await assert.rejects(task,{name:'AbortError'});
});

test('DAT records units, image convention, identity, frame and missing neighbors without leaking file paths',async()=>{
    const input={...frame([['Si',0],['O',2]]),units:'raw',sourceUnits:'bohr',step:0,
        cell:[[4,0,0],[0,8,0],[0,0,8]],pbc:[true,false,false],path:'not-for-export'};
    input.atoms[0].id='00123456789123456789';
    input.atoms[1].id='A\t1\nB';
    const opts={cutoff:2,neighbor:'O'};
    const snapshot=await atomCoordination(input,opts);
    opts.cutoff=1.7;
    const text=coordinationData({...snapshot,frame:input,ordinal:10,draft:true});
    assert.ok(!text.includes(input.path));
    assert.match(text,/length_unit=bohr; cutoff=2; inclusive=yes/);
    assert.match(text,/current_frame=11; current_step=0; current_source=draft; pbc=T F F/);
    assert.match(text,/neighbor_element=O; neighbor_atoms_in_frame=1; periodic_images=all; zero_shift_self=excluded/);
    assert.deepEqual(text.trimEnd().split('\n').slice(-2),['1\t00123456789123456789\tSi\t2\tok','2\tA\\t1\\nB\tO\t0\tok']);
    const g={...input,step:undefined,explicitIds:false};
    const none=coordinationData({...await atomCoordination(g,{cutoff:2,neighbor:'Cl'}),frame:g,ordinal:0});
    assert.match(none,/current_step=not_recorded; current_source=file/);
    assert.match(none,/neighbor_element=Cl; neighbor_atoms_in_frame=0/);
    assert.match(none,/\n1\t-\tSi\t0\tok\n2\t-\tO\t0\tok\n$/);
});
