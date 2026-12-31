import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createDistanceKernel,distanceBox} from '../web/structure/trajectory-kernel.mjs';
import {wasmBytes,sourceSha256,wasmSha256} from '../web/structure/trajectory-kernel-bytes.mjs';
import {trajectoryEvents,trajectoryEventDat} from '../web/structure/trajectory-events.mjs';
import {scanSolventShell,shellDat} from '../web/structure/solvent-shell.mjs';
import {nearestImageSolver,insideDistanceBand} from '../web/structure/periodic-distance.mjs';

const defaults={start:0,center:'1',element:'O',inner:2.8,outer:3.2,dwell:1,clock:'frame',periodic:true};
const cell=(x=12)=>[[x,0,0],[0,14,0],[0,0,16]];
function frames(n=80,count=6){
    return Array.from({length:count},(_,i)=>({
        units:'angstrom',explicitIds:true,step:i,timeFs:i/10,cell:cell(),pbc:[true,true,true],
        atoms:[{id:1,element:'Na',position:[0,0,0]},
            ...Array.from({length:n},(_,j)=>({id:j+2,element:'O',position:
                j===0?[[5,5,10,10,5,5][i%6],0,0]:[4+j%5,5,5]})),
            {id:'other',element:'Si',type:3,label:'Si_3',position:[3,4,5]}]
    }));
}
const scan=(input,s={},o={})=>scanSolventShell(i=>input[i],{...defaults,end:input.length-1,...s},o);
async function compare(input,s={},o={}){
    const {distances,...result}=await scan(input,s,o);
    const {distances:js,...exact}=await scan(input,s,{segments:o.segments,loadKernel:null});
    assert.equal(js.classified,0);assert.equal(distances.total,js.total);
    assert.deepEqual(result,exact);
    result.runs.forEach((r,i)=>assert.equal(shellDat(result,r),shellDat(exact,exact.runs[i])));
    return {...result,distances};
}

test('bundled module matches the normalized Rust source and bytes, has no host imports or shared instance data',async()=>{
    const sha=x=>createHash('sha256').update(x).digest('hex');
    const bytes=Buffer.from(wasmBytes,'base64');
    const source=readFileSync(new URL('./rust/trajectory_distance.rs',import.meta.url),'utf8').replaceAll('\r\n','\n');
    assert.equal(sha(source),sourceSha256);assert.equal(sha(bytes),wasmSha256);
    const module=new WebAssembly.Module(bytes);
    assert.deepEqual(WebAssembly.Module.imports(module),[]);
    const [a,b]=await Promise.all([createDistanceKernel(),createDistanceKernel()]);
    assert.equal(a.capacity,8192);assert.notEqual(a.xyz.buffer,b.xyz.buffer);
    assert.ok(a.xyz.buffer.byteLength<2*1024*1024);
    assert.equal(a.classify(8193,[0,0,0],2,3),false);
    assert.equal(a.classify(-1,[0,0,0],2,3),false);
    assert.equal(a.classify(1,[0,0,0],3,3),false);
    a.xyz[0]=2;b.xyz[0]=1;
    assert.ok(a.classify(1,[0,0,0],2,3));assert.ok(b.classify(1,[0,0,0],2,3));
    assert.equal(a.bands[0],3);assert.equal(b.bands[0],1);
});

test('bounded chunks preserve every site, reordered rows, event distances, IDs and exact DAT',async()=>{
    const input=frames(8195);
    for(const [i,f] of input.entries()){
        f.atoms[8195].position=[i===2||i===3?6:1,0,0];
        if(i%2)f.atoms.reverse();
        if(i===3)for(const atom of f.atoms)atom.id=String(atom.id);
    }
    const {runs:[run],distances}=await compare(input);
    assert.deepEqual(distances,{classified:8195*6,total:8195*6});
    assert.deepEqual(run.events.map(e=>[e.id,e.distance]),[['2',2],['8196',6],['2',5],['8196',1]]);
    assert.equal(run.complete,1);assert.equal(run.mean,2);
});

test('exact handling at both ULP-sensitive radii, including translated and out-of-box coordinates',async()=>{
    for(const outer of [3.2,2.8+4*Number.EPSILON]){
        const input=frames();
        for(const [i,f] of input.entries()){
            const origin=i%2?130:0;
            f.atoms[0].position[0]=origin;
            for(let j=1;j<=80;j++){
                const radius=(i+j)%2?2.8:outer;
                const dx=radius*(1+((j%5)-2)*4*Number.EPSILON);
                f.atoms[j].position=[origin+(j%3===0?24+dx:j%3===1?12-dx:dx),0,0];
            }
        }
        const result=await compare(input,{outer,dwell:0});
        assert.equal(result.distances.classified,0);
    }
});

test('all eight axis masks agree with the exact image solver, including ties and signed basis vectors',async()=>{
    const kernel=await createDistanceKernel(),side=[20,14,-16];
    const lattice=side.map((x,i)=>side.map((_,j)=>i===j?x:0));
    let seed=52619;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
    for(let mask=0;mask<8;mask++){
        const axes=[1,2,4].map(k=>!!(mask&k)),box=distanceBox(lattice,axes);
        const solve=nearestImageSolver(lattice,axes);
        const vectors=Array.from({length:2048},(_,j)=>side.map(x=>x*(j<3?j/2:2*random()-1)));
        kernel.xyz.set(vectors.flat());
        assert.ok(kernel.classify(vectors.length,box,5,10));
        vectors.forEach((d,i)=>{
            const state=insideDistanceBand(solve(d).length,5,10);
            const band=kernel.bands[i];
            assert.equal(band,state===true?1:state===false?0:2,'mask '+mask+' sample '+i);
        });
    }
});

test('orthogonal and tilted frames share a scan with clock resets and fixed rows',async()=>{
    const input=frames();
    for(const [i,f] of input.entries()){
        f.explicitIds=false;
        f.cell=cell(12+i*.01); f.pbc=[true,false,true];
        if(i%2)f.cell[0][1]=3;
        f.timeFs=i%3;
    }
    const result=await compare(input,{assumeOrder:true,clock:'recorded'});
    assert.deepEqual(result.distances,{classified:480,total:480});
    assert.equal(result.runs.length,2);
    const direct=await compare(input,{assumeOrder:true,periodic:false});
    assert.equal(direct.distances.classified,480);
    assert.equal(distanceBox(cell(0),[true,false,false]),undefined);
    assert.equal(distanceBox(cell(1e-10),[true,true,true]),undefined);
    const broken=frames();broken[3].cell[0]=[0,0,0];
    await assert.rejects(scan(broken),{reason:'geometry'});
});

test('no compilation for small selections, unsupported cells or invalid source units',async()=>{
    let attempts=0;
    const loadKernel=()=>{attempts++;throw Error('unavailable');};
    await compare(frames(63),{},{loadKernel});
    const input=frames();
    for(const f of input)f.cell=[[12,1,0],[0,.2,0],[0,0,16]]; // ill-conditioned but valid
    await compare(input,{},{loadKernel});
    input[0].units='bohr';
    await assert.rejects(scan(input,{},{loadKernel}),{reason:'unit'});
    assert.equal(attempts,0);
    assert.equal((await compare(frames(),{},{loadKernel})).distances.classified,0);
    assert.equal(attempts,1);
});

test('an invalid instance or a trap mid-scan cannot partially change a site or reuse old bands',async()=>{
    for(const loadKernel of [()=>({capacity:0}),()=>null,()=>Promise.reject(Error('no Wasm'))])
        assert.equal((await compare(frames(),{},{loadKernel})).distances.classified,0);
    const k=await createDistanceKernel(),classify=k.classify;
    let calls=0;
    k.classify=(...args)=>{
        if(++calls===3){k.bands.fill(1);throw Error('synthetic trap');}
        return classify(...args);
    };
    const result=await compare(frames(),{},{loadKernel:()=>k});
    assert.equal(calls,3);assert.equal(result.distances.classified,160);
});

test('unselected identity changes, duplicate IDs and invalid positions are not masked by acceleration',async()=>{
    for(const [reason,change] of [
        ['identity',f=>{f.atoms.at(-1).type='3';}],['identity',f=>{f.atoms.at(-1).label='new';}],
        ['identity',f=>{f.atoms.at(-1).element='Ar';}],['ids',f=>{f.atoms[4].id='3';}],
        ['ids',f=>{f.atoms[4].id=2**53;}],['geometry',f=>{f.atoms[1].position[1]=NaN;}],
        ['geometry',f=>{f.atoms[0].position[2]=Infinity;}],['geometry',f=>{f.atoms[5].position=[];}]
    ]){
        const input=frames();change(input[3]);
        for(const options of [{},{loadKernel:null}])
            await assert.rejects(scan(input,{},options),e=>e.reason===reason && /^Frame 4: /.test(e.english));
    }
});

test('abort stops waiting on the compiler, even if it fails after the next run has started',async()=>{
    const controller=new AbortController();
    let release;
    const loadKernel=()=>new Promise((_,reject)=>{release=reject;controller.abort();});
    await assert.rejects(scan(frames(),{},{loadKernel,signal:controller.signal}),{name:'AbortError'});
    const next=scan(frames());release(Error('late compile failure'));
    assert.equal((await next).distances.classified,480);
    const final=new AbortController();
    await assert.rejects(scan(frames(),{},{signal:final.signal,onProgress:()=>final.abort()}),{name:'AbortError'});
});

const coord=(input,s={},o={})=>trajectoryEvents(i=>input[i],{start:0,end:input.length-1,ids:['1'],
    kind:'coordination',cutoff:2.8,clock:'frame',periodic:true,dwell:0,...s},o);
async function compareCoord(input,s={},o={}){
    const {distances,...result}=await coord(input,s,o);
    const {distances:js,...exact}=await coord(input,s,{segments:o.segments,loadKernel:null});
    assert.equal(js.classified,0);
    assert.equal(distances.total,js.total);
    assert.deepEqual(result,exact);
    assert.equal(trajectoryEventDat(result),trajectoryEventDat(exact));
    return {...result,distances};
}

test('coordination counts all periodic images, excludes only the zero self image and never rounds a boundary',async()=>{
    const input=frames(84,3);
    for(const [i,f] of input.entries()){
        f.cell=cell(2);
        for(const a of f.atoms.slice(2))a.position[0]%=2;
        f.pbc=[true,false,false];
        f.atoms[1].position=[i===1?.9:1,0,0];
        if(i===2)f.atoms.reverse();
    }
    const r=await compareCoord(input,{cutoff:2});
    assert.deepEqual(r.rows.map(x=>x.value),[4,4,4]); // self ±2, oxygen twice
    assert.ok(r.distances.classified>200);
    const only=await compareCoord(input,{cutoff:1,element:'o'});
    assert.deepEqual(only.rows.map(x=>x.value),[2,1,2]);
    assert.deepEqual(only.events.map(x=>x.detail),['2 → 1','1 → 2']);
    assert.equal(only.distances.total,252);
    assert.ok(only.distances.classified<252);
});

test('coordination compares all eight boundary masks, skew cells, large translations and more than one chunk',async()=>{
    for(let bits=0;bits<8;bits++){
        const input=frames(81,3);
        for(const [i,f] of input.entries()){
            f.pbc=[0,1,2].map(axis=>!!(bits&1<<axis));
            const x=[2.8,2.8000000001,9.2][i];
            f.atoms[1].position=[x,0,0];
            for(const a of f.atoms)a.position[0]+=130;
        }
        const r=await compareCoord(input,{periodic:!!bits});
        assert.deepEqual(r.rows.map(x=>x.value),[1,0,bits&1?1:0]);
        assert.ok(r.distances.classified>200);
        if(bits&1){
            input.forEach(f=>f.cell[0][1]=.01);
            const tilted=await compareCoord(input);
            assert.deepEqual(tilted.rows.map(row=>row.value),[1,0,0]);
            assert.equal(tilted.distances.classified,248);
        }
    }
    const large=frames(8193,2);
    large[0].atoms[8193].position=[.4,0,0];
    large[1].atoms.reverse();
    const r=await compareCoord(large,{element:'O'});
    assert.ok(r.distances.classified>=16380);
    assert.deepEqual(r.rows.map(x=>x.value),[1,0]);
    for(const f of large)for(const a of f.atoms)a.position[0]+=1e15;
    await compareCoord(large,{cutoff:2.8});
});

test('coordination kernel errors, malformed coordinates, cancellation while loading and exact retry',async()=>{
    const input=frames(100,2);
    for(const loadKernel of [()=>null,()=>Promise.reject(Error('no Wasm')),
        async()=>({...await createDistanceKernel(),classify(){throw Error('trap');}})]){
        assert.equal((await compareCoord(input,{},{loadKernel})).distances.classified,0);
    }
    const controller=new AbortController();
    const loadKernel=()=>new Promise(()=>controller.abort());
    await assert.rejects(coord(input,{},{loadKernel,signal:controller.signal}),{name:'AbortError'});
    assert.ok((await coord(input)).distances.classified>0);
    input[1].atoms[100].position[0]=NaN;
    for(const options of [{},{loadKernel:null}])await assert.rejects(coord(input,{},options),/坐标/);
});

test('final progress may still cancel a completed coordination scan',async()=>{
    const final=new AbortController(),seen=[];
    await assert.rejects(coord(frames(80,4),{},{
        signal:final.signal,onProgress(done,total){
            seen.push([done,total]);
            if(done===total)final.abort();
        }
    }),{name:'AbortError'});
    assert.deepEqual(seen.at(-1),[4,4]);
});

test('coordination agrees with an integer lattice sum independent of both distance solvers',async()=>{
    // A quarter-angstrom lattice permits exact integer cutoffs and independent image counts.
    let state=8349;
    const rand=n=>((state=Math.imul(1664525,state)+1013904223>>>0)>>>8)%n;
    for(let mask=0;mask<8;mask++){
        const input=frames(94,6),expected=[];
        const axes=[0,1,2].map(i=>!!(mask&(1<<i)));
        for(const [j,f] of input.entries()){
            const lengths=[j%2?9:38,16+j,21+j];
            f.cell=lengths.map((n,i)=>[0,1,2].map(k=>k===i?n/4:0));
            f.pbc=axes;
            const center=[7,2,4],shift=[12,-19,67];
            let count=0;
            for(const [i,a] of f.atoms.entries()){
                const pos=i===0 ? center : i===1 ? [17,2,4] : lengths.map(n=>rand(n));
                a.position=pos.map((v,k)=>v/4+shift[k]);
                const offsets=axes.map(p=>p?[-2,-1,0,1,2]:[0]);
                for(const x of offsets[0])for(const y of offsets[1])for(const z of offsets[2]){
                    if(i===0&&!x&&!y&&!z)continue;
                    const squared=(pos[0]-7+x*lengths[0])**2+(pos[1]-2+y*lengths[1])**2+(pos[2]-4+z*lengths[2])**2;
                    if(squared<=100)count++;
                }
            }
            if(j%2)f.atoms.reverse();
            expected.push(count);
        }
        const result=await compareCoord(input,{cutoff:2.5,periodic:mask!==0});
        assert.deepEqual(result.rows.map(x=>x.value),expected,'periodicity mask '+mask);
    }
});

test('tilted bands retain the true nearest image, both edges, and an uncertain first site',async()=>{
    const input=frames(120,6);
    for(const [i,f] of input.entries()){
        f.cell=[[10,0,0],[8,6,0],[0,0,12]];
        f.atoms=f.atoms.slice(0,121);
        for(const atom of f.atoms.slice(1))atom.position=[.11,.37,5.6];
        f.atoms.at(-1).position=[[3.4,0,0],[7.7,2.4,0],[3.5,0,0],[3.33,0,0],[3.4,0,0],[4,0,0]][i];
        if(i%2)f.atoms.reverse();
    }
    // At fractional (.45,.4,0), subtracting a gives sqrt(11.05).
    // Fractional rounding would leave the site outside both radii.
    const k=await createDistanceKernel(),bands=[];
    const loadKernel=()=>({...k,tiltedClassify(...args){
        const ok=k.tiltedClassify(...args);
        // Neighbors retain the first frame’s ID order even when atom rows flip.
        bands.push(k.bands[119]);
        return ok;
    }});
    const sh=await compare(input,{inner:3.33,outer:3.5,dwell:0},{loadKernel});
    assert.deepEqual(sh.runs[0].rows.map(x=>x.count),[0,1,0,1,1,0]);
    // Both 3.4 Å sites lie strictly in the hysteresis band. The two
    // thresholds and the ambiguous translated site go to the solver.
    assert.deepEqual(bands,[2,3,3,3,2,0]);
    assert.equal(sh.distances.classified,120*6-3);
    const ce=await compareCoord(input,{element:'O',cutoff:3.33});
    assert.deepEqual(ce.rows.map(x=>x.value),[0,1,0,1,0,0]);
    assert.ok(ce.distances.classified>=714 && ce.distances.classified<720);
});

test('short tilted periods keep translated self images and multiple contributing neighbors',async()=>{
    const input=frames(80,2);
    for(const [i,f] of input.entries()){
        f.cell=[[1.2,1.6,0],[0,8,0],[0,0,8]];
        f.pbc=[true,false,false];
        f.atoms[1].position=i?[0,0,5]:[.6,.8,0];
    }
    const r=await compareCoord(input,{cutoff:2});
    assert.deepEqual(r.rows.map(x=>x.value),[4,2]); // self ±a, neighbor ±a/2
    assert.ok(r.distances.classified>100 && r.distances.classified<r.distances.total);
});

test('tilted chunks reserve the header and preserve identities across a split',async()=>{
    const input=frames(8193,2),k=await createDistanceKernel(),calls=[];
    for(const f of input)f.cell[0][1]=.55;
    input[0].atoms[8184].position=[12,.55,0];
    input[0].atoms[8185].position=[.8,0,0];
    input[1].atoms.reverse();
    const loadKernel=()=>({...k,tiltedClassify(...args){calls.push(args[0]);return k.tiltedClassify(...args);}});
    const r=await compare(input,{dwell:0},{loadKernel});
    assert.deepEqual(calls,[8184,9,8184,9]);
    assert.deepEqual(r.runs[0].rows.map(row=>row.count),[2,0]);
    assert.equal(r.distances.classified,2*8193);
    const c=await compareCoord(input,{element:'O'});
    assert.deepEqual(c.rows.map(x=>x.value),[2,0]);
    assert.equal(c.distances.classified,2*8193);
    for(const args of [[8185,7],[1,8],[1,0],[1.5,1],[-1,1]])assert.equal(k.tiltedClassify(...args,2,3),false);
    assert.equal(k.tiltedClassify(2,7,3,2),false);
    k.xyz[21]=NaN;
    assert.equal(k.tiltedClassify(2,7,2,3),false);
});

test('bad or short writes replay the whole distance chunk before any state change',async()=>{
    for(const tilted of [false,true])for(const fault of ['invalid','short','trap']){
        const input=frames(120,3);
        for(const [i,f] of input.entries()){
            f.atoms.pop();
            if(tilted)f.cell[0][1]=.55;
            f.atoms.at(-1).position=[i===1?4:1,0,0];
        }
        const loadKernel=async()=>{
            const k=await createDistanceKernel(),name=tilted?'tiltedClassify':'classify';
            return {...k,[name](n,...args){
                if(fault==='short')return k[name](n-1,...args);
                const done=k[name](n,...args);
                k.bands[n-1]=7;
                if(fault==='trap')throw Error('after partial write');
                return done;
            }};
        };
        const sh=await compare(input,{dwell:0},{loadKernel});
        assert.equal(sh.distances.classified,0);
        assert.deepEqual(sh.runs[0].rows.map(x=>x.count),[1,0,2]);
        const ce=await compareCoord(input,{element:'O'},{loadKernel});
        assert.equal(ce.distances.classified,0);
    }
});

test('event geometry identifies a bad frame and honors the selected periodic subspace',async()=>{
    const degenerate=[[8,0,0],[4,0,0],[0,0,12]];
    const scan=(kind,pbc,periodic=true)=>trajectoryEvents(i=>({
        units:'angstrom',explicitIds:true,cell:i?degenerate:cell(),pbc,
        atoms:[{id:1,element:'O',position:[0,0,0]},{id:2,element:'H',position:[1,0,0]},{id:3,element:'O',position:[1,1,0]}]
    }),{kind,start:0,end:1,ids:kind==='distance'?['1','2']:['1','2','3'],near:1.3,far:1.8,dwell:0,clock:'frame',periodic});
    for(const [kind,value] of [['distance',1],['angle',90],['transfer',0]]){
        const all=[true,true,true];
        await assert.rejects(scan(kind,all),e=>!(e instanceof TypeError)&&/第 2 帧.*晶胞/.test(e.message));
        for(const ok of [await scan(kind,[true,false,false]),await scan(kind,all,false)])
            assert.deepEqual(ok.rows.map(r=>r.value),[value,value]);
    }
});
