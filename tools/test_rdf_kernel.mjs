import test from 'node:test';
import assert from 'node:assert/strict';
import {computeRdf, computeRdfWindows, rdfData, rdfRadiusLimit} from '../web/structure/rdf.mjs';
import {createDistanceKernel} from '../web/structure/trajectory-kernel.mjs';
import {nearbyPairBlocks,nearbyPairs} from '../web/structure/visual/bonds.mjs';

const atom = (element, ...position) => ({element, position});
const frame = (atoms, pbc = [true,true,true], cell = [[10,0,0],[0,10,0],[0,0,10]]) =>
    ({atoms, pbc, cell, units:'angstrom'});
const run = (f, options = {}) => computeRdf({count:1, getFrame:async () => f}, {
    start:0, end:0, stride:1, range:5, bins:10, cutoff:2, mode:'counts',
    pairs:[['H','H']], ...options
});
const close = (actual, expected) => assert.ok(Math.abs(actual-expected) < 1e-10,
    `expected ${expected}, got ${actual}`);
function histogram(row, expected) {
    assert.equal(row.values.length, expected.length);
    expected.forEach((n,i) => close(row.values[i],n));
}
function cnAt(result, row, radius) {
    const i = result.coordinationRadii.indexOf(radius);
    assert.notEqual(i,-1);
    return row.integral[i];
}

test('orthogonal minimum images and cumulative CN', async () => {
    // Six unordered distances: 1,3,1,2,2,4 in a length-10 box.
    const f = frame([0,1,3,9].map(x => atom('H',x,0,0)));
    const result = await run(f);
    const row = result.series[0];
    histogram(row,[0,0,1,0,1,0,.5,0,.5,0]);
    assert.deepEqual(row.distribution,[[1,1],[2,2],[3,1]]);
    close(row.average,2);
    close(cnAt(result,row,2),2);
    close(cnAt(result,row,5),3);
    close(cnAt(result,row,.75),0);
    close(rdfRadiusLimit(f),5);
});

test('directional unlike pairs use the requested center count', async () => {
    const f = frame([atom('Li',0,0,0),atom('Li',1,0,0),atom('O',9,0,0)]);
    const result = await run(f,{cutoff:1,pairs:[['Li','O'],['O','Li']]});
    const [forward,reverse] = result.series;
    histogram(forward,[0,0,.5,0,.5,0,0,0,0,0]);
    histogram(reverse,[0,0,1,0,1,0,0,0,0,0]);
    assert.deepEqual(forward.distribution,[[0,1],[1,1]]);
    assert.deepEqual(reverse.distribution,[[1,1]]);
    close(cnAt(result,forward,1),.5);
    close(cnAt(result,reverse,1),1);
});

test('left-inclusive bins and inclusive half-box endpoint', async () => {
    const f = frame([atom('H',0,0,0),atom('H',.5,0,0),atom('H',5,0,0)]);
    const result = await run(f,{cutoff:.5});
    // Distances .5, 5, 4.5. Each unordered pair contributes twice.
    histogram(result.series[0],[0,2/3,0,0,0,0,0,0,0,4/3]);
    close(cnAt(result,result.series[0],.5),2/3);
    close(cnAt(result,result.series[0],5),2);
    assert.match(rdfData(result,true),/coordination/);
});

test('plane projects out height and uses annular normalization', async () => {
    const f = frame([atom('H',0,0,0),atom('H',9,0,9),atom('H',0,1,-8)],
        [true,true,false],[[10,0,0],[0,10,0],[0,0,20]]);
    const result = await run(f,{mode:'plane',range:4,bins:8,cutoff:1});
    const row = result.series[0];
    // Projected distances are 1,1,sqrt(2), all in [1,1.5).
    const expected = Array(8).fill(0);
    expected[2] = (6/3)*100/(2*Math.PI*(1.5**2-1**2));
    histogram(row,expected);
    assert.deepEqual(row.distribution,[[1,2],[2,1]]);
    close(cnAt(result,row,1),4/3);
});

test('128-site periodic square lattice has four neighbors in each axial shell', async () => {
    const atoms = [];
    for (let y=0;y<8;y++) for (let x=0;x<16;x++) atoms.push(atom('H',x,y,0));
    const f = frame(atoms,[true,true,false],[[16,0,0],[0,8,0],[0,0,10]]);
    const result = await run(f,{range:2,bins:8,cutoff:1});
    const row = result.series[0];
    // Four distance-1, four diagonal sqrt(2), four distance-2 neighbors per site.
    histogram(row,[0,0,0,0,4,4,0,4]);
    assert.deepEqual(row.distribution,[[4,128]]);
    close(row.average,4);
    close(cnAt(result,row,1),4);
    close(cnAt(result,row,2),12);
    assert.ok(result.distances.classified>0 && result.distances.classified<result.distances.total);
});

const defaults={start:0,end:0,stride:1,bins:87,range:4,cutoff:2.8,mode:'counts',
    pairs:[['Li','O'],['O','Li'],['O','O'],['Li','Li']]};

function cloud(n=75,offset=0) {
    return Array.from({length:n},(_,i)=>({
        type:i%3+1,element:i%3?'O':'Li',
        position:[0,1,2].map(k=>offset+5+4.9*Math.sin(.731*i*(k+2)+k))
    }));
}

async function parity(frames,params={},options={}) {
    const settings={...defaults,end:frames.length-1,...params};
    const source={count:frames.length,getFrame:index=>frames[index]};
    const {distances,...fast}=await computeRdfWindows(source,settings,options);
    const {distances:baseline,...original}=await computeRdfWindows(source,settings,{loadKernel:null});
    assert.equal(baseline.classified,0);
    assert.equal(distances.total,baseline.total);
    assert.deepEqual(fast,original);
    for (const histogram of [false,true]) assert.ok(rdfData(fast,histogram)===rdfData(original,histogram));
    return distances;
}

test('RDF matches the image solver on all axis masks, projected planes and translated coordinates',async()=>{
    for(let mask=0;mask<8;mask++){
        const pbc=[1,2,4].map(bit=>!!(mask&bit));
        const mode=['counts','counts','plane','bulk'][pbc.filter(Boolean).length];
        const a=frame(cloud(),pbc),b=frame(cloud(75,1e6),pbc);
        const stats=await parity([a,b],{mode,bins:[8,87,1000][mask%3]});
        assert.ok(stats.classified>0);
    }
});

test('cutoff, sample centers, bin edges, a wrapped image and the inclusive outer endpoint',async()=>{
    const coordinates=[0,.05,.1,2.75,2.8,2.85,4.95,5,5.05,7.2,10,20.05];
    const atoms=coordinates.flatMap(x=>[-2e-12,-2e-14,-1e-15,0,1e-15,2e-14,2e-12].map(dx=>atom('O',130+x+dx,0,0)));
    atoms.push(atom('Li',130,0,0));
    for(const cutoff of [2.8,2.85,2.85-Number.EPSILON*2,5,.0000000000001]){
        const stats=await parity([frame(atoms)],{bins:50,range:5,cutoff,pairs:[['Li','O'],['O','Li']]});
        assert.equal(stats.total,atoms.length-1);
        assert.ok(stats.classified<stats.total);
    }
    // No approximate decision is allowed to bridge a true near-cutoff gap.
    const fixed=[atom('Li',130,0,0),atom('O',132.8,0,0),atom('O',132.8+1e-12,0,0),
        atom('O',134.8,0,0), // exact histogram edge
        ...Array.from({length:65},()=>atom('O',134.81,0,0))];
    const result=await run(frame(fixed),{range:5,cutoff:2.8,bins:50,pairs:[['Li','O']]});
    assert.equal(result.series[0].average,1);
    assert.equal(result.series[0].values[28],2);
    assert.equal(result.series[0].values[48],66);
    assert.deepEqual(result.distances,{classified:65,total:68});
});

test('type labels, raw units and overlapping windows share a single read and a bounded kernel',async()=>{
    const frames=[70,99,150,86].map(n=>({...frame(cloud(n)),units:'lj',sourceUnits:'σ'}));
    const params={basis:'type',pairs:[['1','2'],['2','1'],['3','3']],mode:'bulk',
        windows:[{name:'A',start:0,end:2},{name:'B',start:1,end:3}]};
    const visits=[],progress=[];
    let loads=0;
    const result=await computeRdfWindows({count:4,getFrame:i=>{visits.push(i);return frames[i];}},
        {...defaults,...params},{loadKernel:()=>{loads++;return createDistanceKernel();},progress:(i,n)=>progress.push([i,n])});
    assert.equal(loads,1);
    assert.deepEqual(visits,[0,1,2,3]);
    assert.deepEqual(progress,[[1,4],[2,4],[3,4],[4,4]]);
    assert.equal(result.series.length,6);
    assert.equal(result.units,'σ');
    assert.ok((await parity(frames,params)).classified>0);
});

test('small, ill-conditioned and unresolved frames avoid acceleration without disabling a later valid frame',async()=>{
    const skew=frame(cloud(),undefined,[[10,0,0],[1.5,11,0],[.4,-.7,9]]);
    const frames=[frame(cloud(22)),frame(cloud(22),undefined,skew.cell),
        frame(cloud(),undefined,[[10,0,0],[1.5,11,0],[.4,-.7,150]]),
        frame(cloud(68,1e13)),frame(cloud(68,1e13),undefined,skew.cell)];
    let calls=0;
    const options={loadKernel:()=>{calls++;return createDistanceKernel();}};
    for(const f of frames)assert.equal((await parity([f],{},options)).classified,0);
    assert.equal(calls,0);
    assert.ok((await parity([...frames,skew,frame(cloud()),skew],{},options)).classified>0);
    assert.equal(calls,1);
});

test('tilted RDF wraps by the lattice row, with exact bin and cutoff ties and larger offsets',async()=>{
    // B minus b = (-.8,-.2,0), r = sqrt(.68), in the fifth 0.2-wide bin.
    const cell=[[4,0,0],[1,4,0],[0,0,5]];
    const atoms=[atom('Li',0,0,0),atom('O',.2,3.8,0),
        ...Array.from({length:62},(_,i)=>atom('O',1+i/100,2,2))];
    const f=frame(atoms,undefined,cell);
    const params={range:1.6,bins:8,cutoff:1,pairs:[['Li','O']]};
    const result=await run(f,params),row=result.series[0];
    histogram(row,[0,0,0,0,1,0,0,0]);
    close(row.average,1);
    close(cnAt(result,row,1),1);
    assert.deepEqual(await parity([f],params),{total:63,classified:63});
    // Wrapped distances .8 (edge), .9 (center), 1 (cutoff), 1.6 (last
    // included endpoint) and a displacement beyond the one-image shortcut.
    for(const p of [[1.8,4,0],[1,4.9,0],[1,5,0],[1,5.6,0],[8.2,35.8,0]]){
        const g=frame([atoms[0],atom('O',...p),...atoms.slice(2)],undefined,cell);
        assert.deepEqual(await parity([g],params),{total:63,classified:62});
    }
});

test('tilted RDF matches exact DAT on all periodic masks, projected planes and changing, left-handed cells',async()=>{
    const side=[[12,.25,.5],[-2,11,.4],[-.7,1,-13]];
    for(let mask=1;mask<=7;mask++){
        const pbc=[1,2,4].map(b=>!!(mask&b));
        const frames=[frame(cloud(185),pbc,side),frame(cloud(70,130),pbc,side.map(r=>r.map(x=>x*1.031)))];
        const mode=mask===7?'bulk':pbc.filter(Boolean).length===2?'plane':'counts';
        const stats=await parity(frames,{mode,range:rdfRadiusLimit(frames[0])});
        assert.ok(stats.classified>0);
    }
});

test('a malformed final Rust record replays the whole tile before any histogram or CN update',async()=>{
    const cluster=Array.from({length:72},(_,i)=>atom('O',i/100,i/100,i/100));
    const regular=frame(cluster),tilted=frame(cluster,undefined,[[10,0,0],[1,11,0],[.2,1,10]]);
    for (const [source,name] of [[regular,'rdfBins'],[tilted,'tiltedRdfBins']]) {
        for(const fault of ['repeat','range','diagonal','bin','flag','size','reserved','trap']) {
            const kernel=await createDistanceKernel();
            let calls=0,emitted=0,diagonal;
            const stats=await parity([source],{pairs:[['O','O']]},{loadKernel:()=>({...kernel,[name](...args){
                calls++;
                const n=kernel[name](...args),words=kernel.rdfCodes;
                emitted=n;diagonal=args[2];
                if(fault==='trap')throw Error('partial output');
                if(fault==='size')return n+.5;
                const id=words[n-1]&0xffff0000;
                if(fault==='repeat')words[n-1]=words[n-2];
                if(fault==='range')words[n-1]=0xfeffffff;
                if(fault==='diagonal')words[n-1]=(words[n-1]&0xff000000)|((words[n-1]>>>8)&0xff0000)|0xffff;
                if(fault==='bin')words[n-1]=id|defaults.bins*2;
                if(fault==='flag')words[n-1]=id;
                if(fault==='reserved')words[n-1]=id|0x1800;
                return n;
            }})});
            assert.equal(calls,1);
            assert.ok(emitted>1);
            assert.equal(diagonal,true);
            assert.equal(stats.classified,0,name+' '+fault);
        }
    }
});

test('tilted RDF cancels a completed tile, falls back for a missing export and rejects an unusable header',async()=>{
    const f=frame(cloud(),undefined,[[10,0,0],[1.5,11,0],[.4,-.7,9]]);
    const kernel=await createDistanceKernel();
    const stats=await parity([f],{}, {loadKernel:()=>({...kernel,tiltedRdfBins:undefined})});
    assert.equal(stats.classified,0);
    const controller=new AbortController(),reason=Error('cancel tilted RDF');
    const source={count:1,getFrame:()=>f};
    await assert.rejects(computeRdfWindows(source,defaults,{signal:controller.signal,
        loadKernel:()=>({...kernel,tiltedRdfBins(...args){
            const n=kernel.tiltedRdfBins(...args);controller.abort(reason);return n;
        }})
    }),e=>e===reason);
    for(const [rows,cols,mask] of [[256,33,7],[1,1,0],[1,1,8],[0,1,7]])
        assert.equal(kernel.tiltedRdfBins(rows,cols,false,mask,50,4,2.8,1e-10),-1);
    kernel.xyz[21]=NaN;
    assert.equal(kernel.tiltedRdfBins(1,1,false,7,50,4,2.8,1e-10),-1);
});

test('batch failure replays only uncounted pairs, including a partially overwritten Wasm output',async()=>{
    const frames=[frame(cloud(189)),frame(cloud(70))];
    for(const loadKernel of [()=>{throw Error('blocked');},()=>Promise.reject(Error('offline')),()=>({})])
        assert.equal((await parity(frames,{}, {loadKernel})).classified,0);
    for (const trap of [true,false]) {
        let calls=0;
        const kernel=await createDistanceKernel();
        const stats=await parity(frames,{}, {loadKernel:()=>({...kernel,rdfBins(...args){
            if (++calls===1) return kernel.rdfBins(...args);
            kernel.rdfCodes.fill(0x800);
            if (trap) throw Error('interrupted');
            return false;
        }})});
        assert.equal(calls,2);
        assert.ok(stats.classified>0 && stats.classified<=kernel.capacity);
    }
});

test('cancel a stalled frame, a pending kernel import, a batch and the final progress callback',async()=>{
    const pending=()=>new Promise(()=>{});
    for (const where of ['frame','import','batch','progress']){
        const controller=new AbortController(),{signal}=controller;
        const cancel=()=>controller.abort(new Error('cancelled '+where));
        const source={count:1,getFrame(){if(where==='frame'){queueMicrotask(cancel);return pending();}return frame(cloud());}};
        const result=computeRdfWindows(source,defaults,{signal,
            async loadKernel(){
                if(where==='import'){queueMicrotask(cancel);return pending();}
                const k=await createDistanceKernel();
                if(where==='batch') k.rdfBins=()=>{cancel();throw Error('trap');};
                return k;
            },
            progress(){if(where==='progress')cancel();}
        });
        await assert.rejects(result,e=>e===signal.reason);
    }
});

test('malformed positions are reported before candidate indexing, even for an isolated atom',async()=>{
    for(const position of [[1,null,0],[1,NaN,0],['1',0,0],[1,2],null]){
        const atoms=cloud();
        atoms[74].position=position;
        await assert.rejects(computeRdf({count:1,getFrame:()=>frame(atoms)},defaults),/第 1 帧.*坐标/);
    }
});

test('block search visits the same unordered pairs exactly once across all periodic masks',()=>{
    const cell=[[20,0,0],[2,20,0],[1,.5,20]];
    const atoms=cloud(74);
    atoms[1].position=[-20,0,40];atoms[2].position=[0,0,0];atoms[3].position=[0,0,0];
    for(let mask=0;mask<8;mask++)for(const radius of [.7,6,8,12,21]){
        const axes=[1,2,4].map(axis=>Boolean(axis&mask));
        const expected=new Set([...nearbyPairs(atoms,axes,cell,radius)].map(([i,j])=>i*100+j));
        for(const [a,b] of nearbyPairBlocks(atoms,axes,cell,radius))for(const i of a)for(const j of b){
            if(a===b && i>=j)continue;
            assert.ok(expected.delete(Math.min(i,j)*100+Math.max(i,j)));
        }
        assert.equal(expected.size,0);
    }
});

test('tiled diagonal and rectangular searches count all pairs across 90-site boundaries',async()=>{
    const atoms=Array.from({length:181},(_,i)=>atom('O',.0007*i,0,0));
    for(let i=0;i<92;i++)atoms.splice(2*i,0,atom('Li',.8+.0004*i,0,0));
    const group=frame(atoms,[false,false,false]);
    const stats=await parity([group]);
    assert.equal(stats.total,atoms.length*(atoms.length-1)/2);
    const result=await computeRdf({count:1,getFrame:()=>group},defaults);
    assert.deepEqual(result.series.map(r=>r.average),[181,92,180,91]);
    assert.deepEqual(result.series.map(r=>r.distribution),[[[181,92]],[[92,181]],[[180,181]],[[91,92]]]);
});

test('sparse frames and extreme but representable scales respect raw-count geometry',async()=>{
    for(const factor of [1e-75,1,1e75]){
        const atoms=cloud(104);
        atoms.forEach((atom,i)=>{atom.position=atom.position.map((v,k)=>(v+(k===2 ? 20*Math.floor(i/4) : 0))*factor);});
        const f={atoms,pbc:[false,false,false],units:'raw'};
        const stats=await parity([f],{range:5*factor,cutoff:2.81*factor});
        assert.ok(stats.classified>0 && stats.total<104*10);
    }
});

test('degenerate bins and unrepresentable normalization stop before returning misleading DAT values',async()=>{
    const origin=atom('H',0,0,0);
    for (const [mode,range] of [['counts',Number.MIN_VALUE],['bulk',1e-150],['bulk',1e-102],['plane',1e-200]]) {
        const f=frame([origin,origin],[true,true,mode!=='plane']);
        await assert.rejects(run(f,{mode,range,bins:8,cutoff:range}),/RDF 分箱/);
    }
    const result=await run(frame([origin,origin]),{mode:'counts',range:1e-150,bins:8,cutoff:1e-150});
    assert.equal(result.series[0].values[0],1);
});

test('RDF kernel rejects invalid buffers or parameters and keeps private scratch storage',async()=>{
    const [a,b]=await Promise.all([createDistanceKernel(),createDistanceKernel()]);
    assert.notEqual(a.rdfCodes.buffer,b.rdfCodes.buffer);
    const args=[false,[0,0,0],50,5,2.8,1e-10];
    for(const size of [[90,92],[0,1],[1,257],[257,1],[1,-1]])assert.equal(a.rdfBins(...size,...args),-1);
    assert.equal(a.rdfBins(1,2,true,...args.slice(1)),-1);
    assert.equal(a.rdfBins(1,1,...args.slice(0,-1),0),-1);
    assert.equal(a.rdfBins(1,1,false,[0,0,0],1001,5,2.8,1e-10),-1);
    a.xyz.fill(0);
    assert.equal(a.rdfBins(256,32,...args),8192);
    assert.equal(a.rdfCodes[8191]>>>16,(255<<8)|31);
    assert.equal(a.rdfCodes[8191]&0xffff,0x800);
    assert.equal(b.rdfCodes[8191],0);
});
