import test from 'node:test';
import assert from 'node:assert/strict';
import {imagesWithinSolver} from '../web/structure/periodic-distance.mjs';
import {createDistanceKernel,contactBatch} from '../web/structure/trajectory-kernel.mjs';
import {periodicGraph,components} from '../web/structure/network-graph.mjs';
import {networkScan,snapshot} from '../web/structure/network-series.mjs';
import {scanAxis} from '../web/structure/evolution-thermo.mjs';
import {contactDat,evolutionDat,networkDat,populationsDat} from '../web/structure/evolution-data.mjs';
import {nearbyPairs,nearbyPairBlocks,visitNearbyPairs} from '../web/structure/visual/bonds.mjs';
import {coordinateTransform} from '../web/structure/geometry-edit.mjs';

const diag=(a=10,b=10,c=10)=>[[a,0,0],[0,b,0],[0,0,c]];
const site=(position,element='C')=>({position,element});
function frame(atoms,cell=diag(),pbc=[true,true,true]){
    return {atoms:atoms.map((a,i)=>({...a,id:i+1})),cell,pbc,units:'angstrom',explicitIds:true};
}
function lattice(n=4){
    const atoms=Array.from({length:n**3},(_,i)=>site([i%n,Math.floor(i/n)%n,Math.floor(i/n**2)].map(v=>2*v)));
    return frame(atoms,diag(2*n,2*n,2*n));
}
// Disabled spectator pairs keep the hand-calculated examples compact while
// exercising the same batch path as structures with many distinct sites.
function example(active,cell=diag(),pbc,uniform=1,overrides=[]){
    const spectators=Array.from({length:64},(_,i)=>site([i%4,Math.floor(i/4)%4,i>>4],'He'));
    return [frame([...active,...spectators],cell,pbc),
        {uniform,overrides:[['C–He',0],['He–He',0],['He–O',0],...overrides]}];
}
function parity(kernel,f,settings){
    const metrics={},baseline=periodicGraph(f,settings);
    const graph=periodicGraph(f,settings,undefined,{kernel,metrics});
    assert.deepEqual(graph,baseline);
    assert.deepEqual(components(graph),components(baseline));
    assert.ok(metrics.single+metrics.rejected<=metrics.tested && metrics.tested<=metrics.total);
    return {...graph,metrics};
}

test('a half-box pair keeps both images, and the two opposite self images give one undirected edge',async()=>{
    const lib=await createDistanceKernel(),pbc=[true,false,false];
    const half=parity(lib,...example([site([0,0,0]),site([1,0,0])],diag(2),pbc));
    assert.deepEqual(half.edges.map(e=>[e.shift,e.length]),[[[0,0,0],1],[[-1,0,0],1]]);
    assert.equal(half.metrics.single,0);
    assert.equal(half.metrics.tested,1);
    const one=parity(lib,...example([site([0,0,0])],diag(1),pbc,1.01));
    assert.deepEqual(one.edges.map(({i,j,shift})=>[i,j,shift]),[[0,0,[1,0,0]]]);
    assert.equal(one.metrics.total,0);
    assert.equal(components(one).cn[0],2);
});

test('a single short contact has a signed lattice shift, including flipped axes and mixed periodicity',async()=>{
    const lib=await createDistanceKernel();
    for(const [a,b,cell,pbc,expected] of [
        [[9.9,2,2],[.1,2,2],diag(),[true,true,true],[1,0,0]],
        [[.1,2,2],[9.9,2,2],diag(),[true,true,true],[-1,0,0]],
        [[2,9.9,2],[2,.1,2],diag(),[false,true,false],[0,1,0]],
        [[9.9,.1,9.9],[.1,9.9,.1],diag(-10,10,-10),[true,true,true],[-1,-1,-1]],
        [[.1,9.9,.1],[9.9,.1,9.9],diag(-10,10,-10),[true,true,true],[1,1,1]]
    ]){
        const {edges,metrics}=parity(lib,...example([site(a),site(b)],cell,pbc));
        assert.equal(metrics.single,1);
        assert.deepEqual(edges.map(e=>e.shift),[expected]);
        assert.ok(Math.abs(edges[0].length-.2*Math.sqrt(expected.filter(Boolean).length))<1e-13);
    }
});

test('per-pair overrides, overlapping atoms and cutoff ties retain the exact diagnostics',async()=>{
    const lib=await createDistanceKernel();
    const oxygen=x=>site([x,0,0],'O'),carbon=site([0,0,0]);
    for(const x of [1-Number.EPSILON,1,1+Number.EPSILON]){
        const result=parity(lib,...example([carbon,oxygen(x)],diag(),undefined,2,[['C–O',1]]));
        assert.equal(result.edges.length,Number(x<=1));
        assert.deepEqual(result.metrics,{total:1,tested:1,single:0,rejected:0});
    }
    const none=parity(lib,...example([carbon,oxygen(.2)],diag(),undefined,.5,[['C–O',0]]));
    assert.equal(none.edges.length,0);
    assert.equal(none.metrics.total,0);
    for(const x of [0,1e-15,10]){
        const [f,settings]=example([carbon,oxygen(x)]);
        assert.throws(()=>periodicGraph(f,settings,null,{kernel:lib}),/有原子重合/);
    }
});

test('a failed or malformed middle block replays once, including records already written by Wasm',async()=>{
    const lib=await createDistanceKernel(),f=lattice(6),settings={uniform:3.01};
    for(const bad of ['throw','sorted','sign','bounds','extra']){
        let calls=0;
        const kernel={...lib,contacts(n,box){
            if(++calls!==2)return lib.contacts(n,box);
            lib.xyz.fill(0);lib.rdfCodes.fill(0);
            if(bad==='throw')throw Error('trap near end');
            if(bad==='sorted')return Uint32Array.of(1,0);
            if(bad==='sign')return Uint32Array.of(8192|(3<<14));
            if(bad==='bounds')return Uint32Array.of(n);
            return new Uint32Array(n+1);
        }};
        const {metrics,edges}=parity(kernel,f,settings);
        assert.equal(calls,2);
        assert.equal(metrics.tested,6144);
        assert.equal(metrics.total,216*215/2);
        assert.equal(edges.length,216*9);
    }
});

test('a nonperiodic direction never accepts a cell translation from a malformed batch',async()=>{
    const lib=await createDistanceKernel(),f=lattice(),cfg={uniform:2.15};
    f.pbc[1]=false;
    let calls=0;
    const invalid={...lib,contacts(){calls++;return Uint32Array.of(8192|(1<<16));}};
    const {metrics}=parity(invalid,f,cfg);
    assert.equal(calls,1);
    assert.equal(metrics.tested,0);
    parity({...invalid,xyz:new Uint8Array(32768)},f,cfg);
    assert.equal(calls,1);
});

test('typed scratch is bounded and never shared. Late or out-of-cell records stay exact',async()=>{
    const [a,b]=await Promise.all([createDistanceKernel(),createDistanceKernel()]);
    assert.notEqual(a.xyz.buffer,b.xyz.buffer);
    const box=[10,10,10];
    a.xyz.fill(0);a.xyz.set([7,7,7,1,10.3,1,1,1,NaN,0,0,1,2,0,0,2,1,1,1,Infinity]);
    assert.deepEqual([...a.contacts(5,box)],[1,2,3,4]);
    assert.equal(a.contacts(6144,box).length,6143);
    assert.equal(a.contacts(6145,box),null);
    assert.equal(a.contacts(-1,box),null);
    assert.equal(a.contacts(1,[-1,10,10]),null);
    assert.equal(b.rdfCodes[0],0);
    const distant=parity(a,...example([site([.1,2,2]),site([29.9,2,2])]));
    assert.equal(distant.metrics.single,0);
    assert.deepEqual(distant.edges[0].shift,[-3,0,0]);
});

test('eight boundary patterns, tilted cells, large translations and mixtures preserve graph and traversal order',async()=>{
    const lib=await createDistanceKernel();
    const cfg={uniform:2.25,overrides:[['C–O',2.43],['O–O',0]]};
    for(let mask=0;mask<8;mask++)for(const shift of [0,1e6]){
        const f=lattice(5);f.pbc=f.pbc.map((_,k)=>!!(mask&(1<<k)));
        f.atoms.forEach((a,i)=>{
            if(i%3===0)a.element='O';
            a.position=a.position.map((x,k)=>x+shift+.067*Math.sin(13*i+k));
        });
        const {metrics}=parity(lib,f,cfg);
        assert.ok(metrics.single>0 && metrics.rejected>0);
        assert.equal(metrics.total,metrics.tested);
    }
    const skew=lattice(4);skew.cell[1][0]=.375;
    const combined=parity(lib,skew,cfg).metrics;
    assert.equal(combined.tested,combined.total);
    assert.ok(combined.single>0 && combined.rejected>0);
    for(const f of [lattice(3),skew]){
        let calls=0;
        const skip={...lib,tiltedContacts:undefined,contacts(){calls++;throw Error('unexpected screening');}};
        const {metrics}=parity(skip,f,cfg);
        assert.equal(calls,0);
        assert.ok(metrics.total>0);
        assert.equal(metrics.tested,0);
    }
});

test('snapshot, ring paths and six export tables stay identical with reordered atom IDs',async()=>{
    const lib=await createDistanceKernel(),cfg={uniform:2.15,ringMax:4,persistence:1};
    const a=networkScan(cfg),b=networkScan(cfg);
    for(let i=0;i<4;i++){
        const f=lattice(4);f.step=i*5;f.time=.25*i;f.timeUnit='fs';
        if(i===1 || i===2)f.atoms[0].position[0]+=.35;
        if(i===2)f.atoms.reverse();
        const exact=snapshot(f,cfg,i),quick=snapshot(f,cfg,i,{kernel:lib});
        assert.deepEqual(quick.rings,exact.rings);
        assert.ok(quick.rings.total>0);
        for(const kind of ['bonds','sites'])assert.equal(networkDat(quick,f,kind),networkDat(exact,f,kind));
        a.append(f,i,null,'frame'+i);
        b.append(f,i,null,'frame'+i,lib);
    }
    const {screening:old,...first}=a.finish(),{screening:fast,...second}=b.finish();
    assert.deepEqual(first,second);
    assert.ok(first.events.length && first.intervals.length);
    assert.equal(old.tested,0);
    assert.equal(fast.tested,4*2016);
    const exports=result=>{
        const axis=scanAxis(result.rows,null);
        return [evolutionDat(result,axis,null,[{id:'bonds',value:r=>r.bonds}]),populationsDat(result,axis),
            contactDat(result,axis),contactDat(result,axis,null,null,true)];
    };
    assert.deepEqual(exports(first),exports(second));
});

// Independent reference for bucket order, including the two-bin wrap and
// sparse products exceeding Number.MAX_SAFE_INTEGER. No shared grid code.
test('neighbor key optimization preserves first-seen adjacent buckets across partial boundaries',()=>{
    for(let mask=0;mask<8;mask++)for(const count of [1,2,3,6,1e6]){
        const axes=[1,2,4].map(bit=>!!(bit&mask)),cell=diag(10,10,10);
        const atoms=lattice(4).atoms.slice(0,42),r=10/(count+.25);
        if(count>10)atoms[4].position=[-r/4,r/4,r/4];
        const transform=coordinateTransform(cell,atoms[0].position);
        const index=atoms.map(({position})=>transform.toFractional(position).map((x,i)=>
            axes[i]?Math.floor((x-Math.floor(x))*count):Math.floor(x/(r/10))));
        const buckets=new Map();
        index.forEach((v,i)=>{
            const key=v.join(',');
            if(!buckets.has(key))buckets.set(key,[]);
            buckets.get(key).push(i);
        });
        const rows=[],blocks=[];
        for(const [i,v] of index.entries()){
            const left=buckets.get(v.join(',')),visited=new Set();
            for(let x=-1;x<2;x++)for(let y=-1;y<2;y++)for(let z=-1;z<2;z++){
                const key=[x,y,z].map((a,k)=>axes[k]?(v[k]+a+count)%count:v[k]+a).join(',');
                const right=buckets.get(key);
                if(!right || visited.has(right))continue;
                visited.add(right);
                for(const j of right)if(j>i)rows.push([i,j]);
                if(left[0]===i && right[0]>=i)blocks.push([left,right]);
            }
        }
        assert.deepEqual([...nearbyPairs(atoms,axes,cell,r)],rows);
        const visited=[];
        visitNearbyPairs(atoms,axes,cell,r,(i,j)=>visited.push([i,j]));
        assert.deepEqual(visited,rows);
        assert.deepEqual([...nearbyPairBlocks(atoms,axes,cell,r)],blocks);
    }
});

test('a skew slab retains cross-face shifts, reversed axes, ties and all allowed images',async()=>{
    const kernel=await createDistanceKernel();
    const cell=[[10,0,0],[4.9,10,0],[2,1,-10]];
    const a=site([0,0,0]);
    for(const [mask,b,s] of [
        [7,[5,9.95,0],[0,-1,0]],
        [3,[5,9.95,0],[0,-1,0]],
        [7,[-3.05,11,-10],[1,-1,-1]],
        [4,[2,1,-9.9],[0,0,-1]],
        [1,[-9.9,0,0],[1,0,0]]
    ]){
        const pbc=[1,2,4].map(k=>!!(k&mask));
        const {edges,metrics}=parity(kernel,...example([a,site(b)],cell,pbc));
        assert.equal(metrics.single,1);
        assert.equal(edges.length,1);
        assert.deepEqual(edges[0].shift,s);
    }
    const film=parity(kernel,...example([a,site([2,1,-9.9])],cell,[true,true,false]));
    assert.equal(film.edges.length,0);
    // Fractional rounding can miss both the closest distance and additional
    // valid neighbors. The cutoff here contains both representatives.
    const two=parity(kernel,...example([a,site([2.45,5,0])],cell,[true,true,true],5.6));
    assert.equal(two.metrics.single,0);
    assert.equal(two.edges.length,2);
    assert.deepEqual(two.edges.map(e=>e.shift[1]).sort(),[-1,0]);
    const outside=parity(kernel,...example([a,site([4,4,0])],cell,[true,true,true],3.8));
    assert.equal(outside.metrics.rejected,1);
});

test('tilted screening leaves exact boundaries and overlap diagnostics to the original checks',async()=>{
    const kernel=await createDistanceKernel();
    const cell=[[10,0,0],[1,10,0],[0,0,10]],pbc=[true,true,true];
    for(const x of [1-Number.EPSILON,1,1+Number.EPSILON]){
        const active=[site([0,0,0]),site([x,0,0])];
        const {edges,metrics}=parity(kernel,...example(active,cell,pbc));
        assert.equal(metrics.tested,1);
        assert.equal(metrics.rejected+metrics.single,0);
        assert.equal(edges.length,Number(x<=1));
    }
    for(const b of [[1,10,0],[2,20,0],[0,0,0]]){
        const [f,cfg]=example([site([0,0,0]),site(b)],cell,pbc);
        assert.throws(()=>periodicGraph(f,cfg,null,{kernel}),/有原子重合/);
    }
    const farther=parity(kernel,...example([site([0,0,0]),site([2.1,20,0])],cell,pbc));
    assert.equal(farther.metrics.single,0);
    assert.deepEqual(farther.edges[0].shift,[0,-2,0]);
    for(const [k,mask] of [[-1,1],[6139,1],[2**32+1,7],[2.5,3],[1,0],[2,8],[1,NaN]])
        assert.equal(kernel.tiltedContacts(k,mask),null);
});

test('unusable cells, partial blocks and invalid tilted results never lose contacts',async()=>{
    const real=await createDistanceKernel(),cfg={uniform:2.15};
    const thin=lattice();thin.cell=[[8,0,0],[1,8,0],[0,0,.875]];
    // Only x/y are periodic; the very short nonperiodic row prevents
    // a well-conditioned full inverse. It must not change the actual PBC.
    thin.pbc=[true,true,false];
    assert.equal(parity(real,thin,cfg).metrics.tested,0);
    for(const invalid of ['throw','wrong axis','duplicate','wrong shift']){
        let calls=0;
        const kernel={...real,tiltedContacts(n,mask){
            if(++calls!==2)return real.tiltedContacts(n,mask);
            real.xyz.fill(NaN);
            if(invalid==='throw')throw Error('trap');
            if(invalid==='wrong axis')return Uint32Array.of(8192|(1<<18));
            if(invalid==='wrong shift')return Uint32Array.of(8192|(3<<14));
            return Uint32Array.of(1,1);
        }};
        const f=lattice(7);f.cell[1][0]=.375;f.pbc=[true,true,false];
        const {metrics}=parity(kernel,f,cfg);
        assert.equal(calls,2);
        assert.equal(metrics.tested,6138);
        assert.ok(metrics.total>metrics.tested);
    }
});

test('tilted batches match the ordered image list for all seven periodic masks',async()=>{
    const kernel=await createDistanceKernel();
    let seed=8842;
    const random=()=>((seed=(Math.imul(seed,1103515245)+12345)>>>0)/2**31)-1;
    const metrics={tested:0,rejected:0,single:0};
    for(let sample=0;sample<28;sample++){
        const scale=10**(random()*80);
        const cell=[[1,random()*.2,random()*.1],[random()*.58,.8+random()*.15,random()*.1],
            [random()*.56,random()*.46,1+random()*.25]]
            .map((row,i)=>row.map(x=>scale*x*((sample&(4<<i))?-1:1)));
        if(sample%3===1)cell.unshift(cell.pop());
        if(sample%3===2)cell.push(cell.shift());
        const pbc=[0,1,2].map(i=>Boolean((sample%7+1)&(1<<i)));
        const solver=imagesWithinSolver(cell,pbc),transform=coordinateTransform(cell);
        const atoms=[site([0,0,0])],limits=[0],images=[];
        for(let i=1;i<=128;i++){
            const delta=transform.toCartesian([0,1,2].map(k=>
                i%19===0 ? (k===1 ? .5 : 0) : random()*(i%17===0?15:1.15)));
            let r=scale*(i%5===0 ? .5 : .225+.21*random());
            if(i%13===0){
                const lengths=[];
                solver(delta,1.6*scale,x=>lengths.push(x.length),()=>{});
                if(lengths.length)r=Math.min(...lengths)*(1+Number.EPSILON*random());
            }
            atoms.push(site(delta));limits.push(r);
        }
        const visit=(i,j)=>solver(atoms[j].position,limits[j],
            x=>images.push([j,x.shift,x.delta,x.length]),()=>{});
        const direct=(i,j,d,shift)=>images.push([j,shift,d,Math.hypot(...d)]);
        const batch=contactBatch(kernel,cell,pbc,atoms,visit,direct,metrics);
        assert.ok(batch);
        for(let j=1;j<atoms.length;j++)batch.push(0,j,limits[j]);
        batch.flush();
        const result=images.splice(0);
        for(let j=1;j<atoms.length;j++)visit(0,j);
        assert.deepStrictEqual(result,images,'ordered images at sample '+sample);
    }
    assert.equal(metrics.tested,28*128);
    assert.ok(metrics.single>0&&metrics.rejected>0&&metrics.single+metrics.rejected<metrics.tested);
});
