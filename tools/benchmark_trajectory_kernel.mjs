// Run with node tools/benchmark_trajectory_kernel.mjs. Synthetic input only.
// Keep transfer, classification and whole scans separate. Timings are not tests.
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createDistanceKernel,slabWords} from '../web/structure/trajectory-kernel.mjs';
import {trajectoryEvents,trajectoryEventDat} from '../web/structure/trajectory-events.mjs';
import {scanSolventShell,shellDat} from '../web/structure/solvent-shell.mjs';
import {makeLagAccumulator} from '../web/structure/msd-fft.mjs';
import {computePaths,pathData,atomCoordination,atomDisplacements,computeAtomDisplacements} from '../web/structure/particle-analysis.mjs';
import {computeMsd,msdData,fitDiffusion} from '../web/structure/msd.mjs';
import {computeRdfWindows,rdfData} from '../web/structure/rdf.mjs';
import {periodicGraph} from '../web/structure/network-graph.mjs';
import {createEnvironment,localSiteTable,cleanConfig} from '../web/structure/local-environment.mjs';
import {neighborTable,siteOrder} from '../web/structure/local-order.mjs';
import {localStrain,trackMap} from '../web/structure/local-strain.mjs';

function fixture(side,steps){
    const length=side*2.6,cell=[[length,0,0],[0,length,0],[0,0,length]];
    const atoms=Array.from({length:side**3},(_,i)=>({id:i+1,element:i?'O':'Na',
        position:[2.6*(i%side),2.6*(Math.floor(i/side)%side),2.6*Math.floor(i/(side*side))]}));
    const base={atoms,cell,pbc:[true,true,true],units:'angstrom',explicitIds:true};
    return {read:i=>{
        atoms[1].position[0]=[length-2,length-2,9,6,3,2.2,2,3,5,6,2,2][i%12];
        atoms[3].position[0]=[5,5,2,2,6,5][i%6];
        return {...base,step:i};
    },settings:{center:'1',element:'O',start:0,end:steps-1,inner:2.8,outer:3.2,dwell:1,clock:'frame',periodic:true}};
}

// Same memory layout, bands, guard and scratch allocation as in the Wasm test.
function createJsFilter(){
    const capacity=8192,xyz=new Float64Array(3*capacity),bands=new Uint8Array(capacity);
    const component=(d,L)=>{
        const x=Math.abs(d);
        return !L||x<=L*.5?x:x<=L?L-x:NaN;
    };
    return {capacity,xyz,bands,classify(n,box,inner,outer){
        const low=inner*inner,high=outer*outer,up=1+1e-12,down=1-1e-12;
        for(let i=0,j=0;i<n;i++){
            const x=component(xyz[j++],box[0]),y=component(xyz[j++],box[1]),z=component(xyz[j++],box[2]);
            const r2=x*x+y*y+z*z;
            bands[i]=!Number.isFinite(r2)?3:r2>high*up?0:r2<low*down?1:r2>low*up&&r2<high*down?2:3;
        }
        return true;
    }};
}

const rounded=n=>Number(n.toFixed(3));
const median=list=>rounded(list.slice().sort((a,b)=>a-b)[list.length>>1]);
async function interleave(cases,rounds,verify){
    const names=Object.keys(cases),times=Object.fromEntries(names.map(n=>[n,[]]));
    const first={};
    for(let r=-1;r<rounds;r++){
        for(const name of names){
            const start=performance.now(),result=await cases[name](),ms=performance.now()-start;
            if(r===-1)first[name]=rounded(ms);
            else times[name].push(ms);
            verify(result,name);
        }
        names.push(names.shift());
    }
    return {first,median:Object.fromEntries(names.map(n=>[n,median(times[n])]))};
}

export async function benchmarkTrajectory({previous,rounds=5}={}){
    const start=performance.now(),rust=await createDistanceKernel(),startupMs=performance.now()-start;
    const js=createJsFilter();
    for(let i=0;i<rust.xyz.length;i++)rust.xyz[i]=js.xyz[i]=((i*83)%2701-1350)/80;
    const classify=kernel=>()=>{
        const box=[18,19,20];
        for(let j=0;j<128;j++)kernel.classify(kernel.capacity,box,2.8,3.2);
        return kernel.bands;
    };
    const expected=classify(js)().slice();
    const kernelMs=await interleave({rust:classify(rust),js:classify(js)},rounds,bands=>assert.deepEqual(bands,expected));
    console.log(JSON.stringify({startupMs:rounded(startupMs),memoryBytes:rust.xyz.buffer.byteLength,
        classifications:128*rust.capacity,kernelMs,rounds}));
    for(const [side,frames] of [[6,42],[16,32],[32,12]]){
        const {read,settings}=fixture(side,frames);
        const cases={
            rust:()=>scanSolventShell(read,settings),
            jsFilter:()=>scanSolventShell(read,settings,{loadKernel:createJsFilter}),
            jsExact:()=>scanSolventShell(read,settings,{loadKernel:null}),
        };
        if(previous)cases.previous=()=>previous.scanSolventShell(read,settings);
        let reference,distances;
        const scanMs=await interleave(cases,rounds,(result,name)=>{
            assert.equal(result.runs.length,1);assert.ok(result.runs[0].complete>0);
            const dat=(name==='previous'?previous.shellDat:shellDat)(result,result.runs[0]);
            reference??=dat;assert.ok(dat===reference,'DAT changed in '+name);
            if(name==='rust')distances=result.distances;
        });
        // A local clone is a transfer-cost proxy only. It is not IPC timing.
        const cloneMs=await interleave({oneFrame:()=>structuredClone(read(0))},rounds,
            copy=>assert.equal(copy.atoms.length,side**3));
        console.log(JSON.stringify({atoms:side**3,frames,scanMs,oneFrameCloneMs:cloneMs.median.oneFrame,
            distances,datSha256:createHash('sha256').update(reference).digest('hex')}));
    }
}
// --coordination compares the same batch layout, the former image solver
// and the Rust filter, including all identity and event bookkeeping.
export async function benchmarkCoordination({rounds=5}={}){
    for(const [side,frames] of [[4,30],[6,42],[16,32],[32,12]]){
        const {read:sample,settings}=fixture(side,frames);
        const read=i=>{
            const frame=sample(i);
            // Keep each change for two observations even in the smallest box.
            frame.atoms[1].position[0]=i%4<2?2:5;
            frame.atoms[3].position[0]=4;
            return frame;
        };
        const config={...settings,ids:[settings.center],kind:'coordination',cutoff:settings.inner};
        const cases={
            rust:()=>trajectoryEvents(read,config),
            jsFilter:()=>trajectoryEvents(read,config,{loadKernel:createJsFilter}),
            jsExact:()=>trajectoryEvents(read,config,{loadKernel:null})
        };
        let reference,distances;
        const scanMs=await interleave(cases,rounds,(result,name)=>{
            assert.equal(result.rows.length,frames);
            assert.ok(result.events.length>0);
            const dat=trajectoryEventDat(result);
            reference??=dat;assert.ok(reference===dat,'coordination DAT changed in '+name);
            if(name==='rust')distances=result.distances;
        });
        console.log(JSON.stringify({task:'coordination',atoms:side**3,frames,rounds,scanMs,distances,
            datSha256:createHash('sha256').update(reference).digest('hex')}));
    }
}

// Comparison only. In these well-conditioned fixtures each coordinate lies
// within one cell and the outer radius is below every periodic half-height.
// Project each slab independently in JS, then check the surviving displacement.
function createJsTiltedBands(){
    const lib=createJsFilter(),{xyz,bands}=lib;
    lib.tiltedClassify=(n,mask,inner,outer)=>{
        const scale=xyz[21],reach=outer/scale,eps=65536*Number.EPSILON;
        if(mask!==7 || xyz.subarray(18,21).some(x=>x*reach+eps>=.5))return false;
        const guard=256*Number.EPSILON*scale+outer*1e-12;
        site: for(let i=0;i<n;i++){
            const j=slabWords+i*3;
            let dx=xyz[j],dy=xyz[j+1],dz=xyz[j+2];
            const x=dx/scale,y=dy/scale,z=dz/scale;
            for(let k=0;k<3;k++){
                const r=k*3;
                const f=x*xyz[r]+y*xyz[r+1]+z*xyz[r+2],shift=Math.round(f);
                if(Math.abs(f-shift)>xyz[18+k]*reach+eps){bands[i]=0;continue site;}
                if(shift){
                    dx-=shift*xyz[r+9];dy-=shift*xyz[r+10];dz-=shift*xyz[r+11];
                }
            }
            const d=Math.sqrt(dx*dx+dy*dy+dz*dz);
            bands[i]=Math.abs(d-inner)<=guard || Math.abs(d-outer)<=guard ? 3 :
                d<inner ? 1 : d>outer ? 0 : 2;
        }
        return true;
    };
    return lib;
}

export async function benchmarkTiltedBands({rounds=5}={}){
    for(const [side,frames] of [[6,24],[16,18],[24,12]]){
        const {read:sample,settings}=fixture(side,frames);
        for(const task of ['shell','coordination']){
            const coordination=task==='coordination';
            const read=i=>{
                const frame=sample(i);
                frame.cell[1][0]=.61+i*.001;
                frame.cell[2][1]=-.32;
                if(coordination){
                    frame.atoms[1].position[0]=i%4<2?2:5;
                    frame.atoms[3].position[0]=4;
                }
                return frame;
            };
            const scan=loadKernel=>coordination ? trajectoryEvents(read,{...settings,
                ids:[settings.center],kind:task,cutoff:settings.inner},{loadKernel})
                : scanSolventShell(read,settings,{loadKernel});
            const cases={rust:()=>scan(createDistanceKernel),jsFilter:()=>scan(createJsTiltedBands),jsExact:()=>scan(null)};
            let dat,distances;
            const scanMs=await interleave(cases,rounds,(result,name)=>{
                const body=coordination ? trajectoryEventDat(result) : shellDat(result,result.runs[0]);
                assert.ok(coordination ? result.events.length : result.runs[0].complete);
                dat??=body;
                assert.equal(dat,body,'tilted '+task+' DAT changed in '+name);
                if(name!=='jsExact')assert.ok(result.distances.classified>0);
                if(name==='rust')distances=result.distances;
            });
            console.log(JSON.stringify({task:'tilted-'+task,atoms:side**3,frames,rounds,scanMs,
                distances,datSha256:createHash('sha256').update(dat).digest('hex')}));
        }
    }
}

// Same fixture, mapping, host-side radius check and accumulation. The JS
// comparison proposes fractional shifts only for these fully wrapped inputs.
// A proposal outside the guaranteed short-step radius goes to the exact solver.
function createJsMotion(){
    const lib=createJsFilter(),{xyz,bands}=lib;
    lib.motionShifts=(n,mask)=>{
        if(mask!==7)return false;
        const inv=1/xyz[21];
        for(let i=0;i<n;i++){
            const j=slabWords+i*3;
            const x=xyz[j]*inv,y=xyz[j+1]*inv,z=xyz[j+2]*inv;
            let code=0;
            for(let k=0;k<3;k++){
                const r=k*3;
                const f=x*xyz[r]+y*xyz[r+1]+z*xyz[r+2];
                code|=(f>.5?1:f<-.5?2:0)<<(k*2);
            }
            bands[i]=code;
        }
        return true;
    };
    return lib;
}

function motionFrames(n,m,tilt){
    const cell=[[10,0,0],[tilt,6,0],[0,0,12]],pbc=[true,true,true];
    const frac=t=>t-Math.floor(t);
    return Array.from({length:m},(_,s)=>{
        const atoms=Array.from({length:n},(_,i)=>{
            const x=frac(.288+i*.163431-.011*s),y=frac(.621+i*.03313+.016*s),z=frac(.942+i*.77231+.017*s);
            return {id:i+1,element:i%2?'Si':'Al',position:[x*10+y*tilt,y*6,z*12]};
        });
        if(s%2)atoms.reverse();
        return {step:s,units:'angstrom',explicitIds:true,cell,pbc,atoms};
    });
}

export async function benchmarkAtomCoordination({rounds=7}={}){
    for(const side of [4,10,16,22])for(const skew of [false,true]){
        const cell=[[side*2,0,0],[skew?0.6*side:0,side*2,0],[0,skew?-0.35*side:0,side*2]];
        const atoms=Array.from({length:side**3},(_,i)=>{
            const x=i%side,y=Math.floor(i/side)%side,z=Math.floor(i/(side*side));
            return {id:i+1,element:(x+y*3+5*z)%4?'Si':'O',
                position:[2*x+(skew?0.6*y:0)+0.007*((z*7+y*3+x)%8),2*y-(skew?0.35*z:0),2*z]};
        });
        const input={atoms,cell,pbc:[true,true,true],units:'angstrom'};
        const scan=loadKernel=>atomCoordination(input,{cutoff:2.36},{loadKernel});
        let expected,pairs;
        const scanMs=await interleave({rust:()=>scan(createDistanceKernel),
            jsFilter:()=>scan(createJsTiltedBands),jsExact:()=>scan(null)},rounds,(result,name)=>{
            const bytes=Buffer.from(result.values.buffer);
            expected??=Buffer.from(bytes);
            assert.ok(expected.equals(bytes),'coordination changed in '+name);
            assert.ok(result.values.every(n=>n===6));
            if(name!=='jsExact')assert.ok(result.pairs.classified>0);
            if(name==='rust')pairs=result.pairs;
        });
        console.log(JSON.stringify({task:'atom-coordination',atoms:atoms.length,skew,rounds,scanMs,pairs,
            sha256:createHash('sha256').update(expected).digest('hex')}));
    }
}

export async function benchmarkDisplacements({rounds=7}={}){
    for(const n of [4096,16385,65536])for(const tilt of [0,8]){
        const [reference,current]=motionFrames(n,2,tilt),options={coordinates:'mic',reference:0};
        const scan=loadKernel=>computeAtomDisplacements(current,reference,options,{loadKernel});
        let expected,images;
        const scanMs=await interleave({rust:()=>scan(createDistanceKernel),jsFilter:()=>scan(createJsMotion),
            jsExact:()=>atomDisplacements(current,reference,options)},rounds,(result,name)=>{
            const bytes=Buffer.from(result.values.buffer);
            expected??=Buffer.from(bytes);
            assert.ok(expected.equals(bytes),'displacements changed in '+name);
            if(name!=='jsExact')assert.equal(result.images.classified,n);
            if(name==='rust')images=result.images;
        });
        console.log(JSON.stringify({task:'displacements',atoms:n,tilt,rounds,scanMs,images,
            sha256:createHash('sha256').update(expected).digest('hex')}));
    }
}


// Track at most 128 sites, including scans dominated by IDs outside the selection.
export async function benchmarkPaths({rounds=7}={}){
    for(const [atoms,n,m] of [[64,64,65],[128,128,257],[2048,64,65]])for(const tilt of [0,8]){
        const frames=motionFrames(atoms,m,tilt);
        const items=frames[0].atoms.slice(0,n).map(({id,element},index)=>({id,element,index}));
        const settings={start:0,end:m-1,stride:4,coordinates:'mic',explicit:true,items};
        const scan=loadKernel=>computePaths({count:m,getFrame:i=>frames[i]},settings,{loadKernel});
        let dat,images;
        const scanMs=await interleave({rust:()=>scan(createDistanceKernel),jsFilter:()=>scan(createJsMotion),
            jsExact:()=>scan(null)},rounds,(result,name)=>{
            const body=pathData(result);
            dat??=body;
            assert.equal(dat,body,'path DAT changed in '+name);
            if(name!=='jsExact')assert.equal(result.images.classified,n*(m-1));
            if(name==='rust')images=result.images;
        });
        console.log(JSON.stringify({task:'paths',atoms,tracks:n,frames:m,tilt,rounds,scanMs,images,
            datSha256:createHash('sha256').update(dat).digest('hex')}));
    }
}

export async function benchmarkMsd({rounds=5}={}){
    for(const [n,m] of [[216,24],[4096,12],[13824,9]])for(const tilt of [0,8]){
        const frames=motionFrames(n,m,tilt);
        const settings={start:0,end:m-1,dt:.5,stepsPerFrame:1,coordinates:'mic',timeBasis:'frames',
            elements:[],ids:[],groups:['all','element'],directions:['total','x','y','z']};
        const scan=loadKernel=>computeMsd({count:m,getFrame:i=>frames[i]},settings,{loadKernel});
        let dat,images;
        const scanMs=await interleave({rust:()=>scan(createDistanceKernel),jsFilter:()=>scan(createJsMotion),
            jsExact:()=>scan(null)},rounds,(result,name)=>{
            const body=msdData(result,new Set(result.channels.map(c=>c.key)));
            dat??=body;
            assert.equal(dat,body,'periodic MSD DAT changed in '+name);
            if(name!=='jsExact')assert.equal(result.images.classified,n*(m-1));
            if(name==='rust')images=result.images;
        });
        console.log(JSON.stringify({task:'msd',atoms:n,frames:m,tilt,rounds,scanMs,images,
            datSha256:createHash('sha256').update(dat).digest('hex')}));
    }
}

// Keep the periodic image path identical in both runs. Only the zero-padded
// transforms differ. Include worker-side grouping in scan times, not DAT I/O.
export async function benchmarkMsdLags({rounds=7}={}) {
    for (const [length,count,coordinates] of [[96,32,'raw'],[128,256,'raw'],[257,512,'raw'],
        [512,256,'raw'],[1024,256,'raw'],[1025,128,'raw'],[257,256,'mic']]) {
        const frames=Array.from({length},(_,t)=>({
            step:t,units:'angstrom',explicitIds:true,pbc:[true,true,true],cell:[[10,0,0],[0,12,0],[0,0,12]],
            atoms:Array.from({length:count},(_,i)=>({id:i+1,element:i%2?'Na':'O',position:[
                (i*.25+t*.005*Math.cos(i*.3)+25)%10,2*Math.sin(.4*t+i*.2),(t*.125+(i%3))%12]}))
        }));
        const source={count:length,getFrame:i=>frames[i]};
        const settings={start:0,end:length-1,dt:1,stepsPerFrame:1,timeBasis:'frames',coordinates,
            elements:[],ids:[],groups:['all'],directions:['total','x','y','z'],averageOrigins:true};
        const js=coordinates==='raw' ? null : async()=>({...await createDistanceKernel(),lagSums:null});
        let dat;
        const scanMs=await interleave({
            rust:()=>computeMsd(source,settings),
            js:()=>computeMsd(source,settings,{loadKernel:js})
        },rounds,(result,name)=>{
            if (name==='rust') assert.equal(result.fft?.accelerated,count*3);
            else assert.equal(result.fft,undefined);
            const selected=new Set(result.channels.map(c=>c.key));
            const body=msdData(result,selected,fitDiffusion(result,selected,1,length-3));
            dat??=body;
            assert.equal(body,dat,'multi-origin DAT changed');
        });
        const history=Float64Array.from(frames.flatMap(f=>f.atoms[0].position));
        const metrics={accelerated:0},loops=count*3,output=new Float64Array(length);
        const sum=accumulate=>()=>{
            for(let i=0;i<loops;i++)accumulate(history,i%3,output);
            return output;
        };
        let reference;
        const lagMs=await interleave({
            rust:sum(makeLagAccumulator(length,{kernel:await createDistanceKernel(),metrics})),
            js:sum(makeLagAccumulator(length))
        },rounds,values=>{
            reference??=values.slice();
            assert.deepEqual(values,reference);
        });
        assert.equal(metrics.accelerated,(rounds+1)*loops);
        console.log(JSON.stringify({task:'msd-lags',atoms:count,frames:length,coordinates,rounds,scanMs,lagMs,
            datSha256:createHash('sha256').update(dat).digest('hex')}));
    }
}

// Keep the JS comparison independent of the Rust half-bin search. Math.sqrt
// provides the direct index here; use the same uncertainty guard and buffers.
function createJsRdf() {
    const base=createJsFilter(),{capacity,xyz}=base,rdfCodes=new Uint32Array(capacity);
    const component=(x,period)=>!period || Math.abs(x)<=period*.5 ? x :
        Math.abs(x)<=period ? period-Math.abs(x) : NaN;
    return {...base,rdfCodes,rdfBins(rows,cols,diagonal,box,bins,range,cutoff,guard){
        const width=.5*(range/bins);
        let count=0;
        for(let i=0;i<rows;i++)for(let j=diagonal?i+1:0;j<cols;j++){
            const a=i*3,b=(rows+j)*3;
            const x=component(xyz[a]-xyz[b],box[0]),y=component(xyz[a+1]-xyz[b+1],box[1]),
                z=component(xyz[a+2]-xyz[b+2],box[2]);
            const d=Math.sqrt(x*x+y*y+z*z),half=Math.floor(d/width);
            if(Number.isFinite(d) && d>range+guard)continue;
            const code=!Number.isFinite(d) || Math.abs(d-cutoff)<=guard || d>=range-guard ||
                (half>0 && d<=half*width+guard) || d>=(half+1)*width-guard ? 0xffff :
                half | (d<cutoff ? 0x800 : 0);
            rdfCodes[count++]=(i<<24)|(j<<16)|code;
        }
        return count;
    }};
}

// Independent JS control for the synthetic tilted cases below. The maximum
// radius is strictly below every half-height and all displacements span at
// most one period. Reject by projection, then bin the explicit image norm.
function createJsTiltedRdf(){
    const lib=createJsRdf(),{xyz,rdfCodes}=lib;
    lib.tiltedRdfBins=(rows,cols,diagonal,mask,bins,range,cutoff,guard)=>{
        const width=.5*(range/bins),s=xyz[21];
        let count=0;
        const reach=(range+guard)/s;
        for(let i=0;i<rows;i++)pair: for(let j=diagonal?i+1:0;j<cols;j++){
            const a=slabWords+i*3,b=slabWords+(rows+j)*3;
            let dx=xyz[a]-xyz[b],dy=xyz[a+1]-xyz[b+1],dz=xyz[a+2]-xyz[b+2];
            const x=dx/s,y=dy/s,z=dz/s;
            for(let axis=0;axis<3;axis++){
                const k=axis*3;
                const f=x*xyz[k]+y*xyz[k+1]+z*xyz[k+2];
                const n=(mask&(1<<axis)) ? Math.round(f) : 0;
                if(Math.abs(f-n)>xyz[18+axis]*reach+65536*Number.EPSILON)continue pair;
                if(n){
                    dx-=n*xyz[9+k];dy-=n*xyz[10+k];dz-=n*xyz[11+k];
                }
            }
            const d=Math.sqrt(dx*dx+dy*dy+dz*dz),half=Math.floor(d/width);
            if(d>range+guard)continue;
            const code=Math.abs(d-cutoff)<=guard || d>=range-guard ||
                (half>0 && d<=half*width+guard) || d>=(half+1)*width-guard ? 0xffff :
                half | (d<cutoff ? 0x800 : 0);
            rdfCodes[count++]=(i<<24)|(j<<16)|code;
        }
        return count;
    };
    return lib;
}

export async function benchmarkRdf({rounds=5,tilted=false}={}) {
    for(const side of [4,8,12]){
        const cell=[0,1,2].map(i=>[0,1,2].map(j=>i===j ? side*2.5 : 0));
        if(tilted){cell[1][0]=.15*side;cell[2][0]=-.21*side;cell[2][1]=.09*side;}
        const atoms=Array.from({length:side**3},(_,id)=>({element:id%2?'O':'Na',
            position:[id%side,Math.floor(id/side)%side,Math.floor(id/side**2)].map((k,i)=>2.5*k+.11*Math.sin(100*id+i*47))}));
        const source={count:1,getFrame:()=>({atoms,cell,pbc:[true,true,true],units:'angstrom'})};
        const settings={start:0,end:0,stride:1,range:3+side/4,bins:87,cutoff:3.2,mode:side===4?'counts':'bulk',
            pairs:[['Na','O'],['O','Na'],['O','O'],['Na','Na']]};
        let reference,distances;
        const scanMs=await interleave({
            rust:()=>computeRdfWindows(source,settings),
            jsBatch:()=>computeRdfWindows(source,settings,{loadKernel:tilted?createJsTiltedRdf:createJsRdf}),
            jsExact:()=>computeRdfWindows(source,settings,{loadKernel:null})
        },rounds,(result,name)=>{
            const digest=createHash('sha256').update(rdfData(result)).update(rdfData(result,true)).digest('hex');
            reference??=digest;
            assert.equal(digest,reference,'RDF or coordination DAT changed in '+name);
            if(name==='rust')distances=result.distances;
            if(name!=='jsExact')assert.ok(result.distances.classified>0);
        });
        console.log(JSON.stringify({task:tilted?'tilted-rdf':'rdf',atoms:atoms.length,rounds,scanMs,distances,datSha256:reference}));
    }
}

// A JS control using exactly the same input format, output flags, guard
// distances and block sizes. This separates batching gains from Wasm gains.
function createJsContacts(){
    const xyz=new Float64Array(3*8192),codes=new Uint32Array(8192);
    const component=(d,l)=>!l||Math.abs(d)<=l*.5?d:Math.abs(d)<=l?l-Math.abs(d):NaN;
    const shift=(d,l)=>!l||Math.abs(d)<=l*.5?0:d>0?1:2;
    return {xyz,contacts(n,[a,b,c]){
        const unique=Math.min(a||Infinity,b||Infinity,c||Infinity)*.5*(1-1e-12);
        let count=0;
        for(let i=0,j=0;i<n;i++,j+=4){
            const dx=xyz[j],dy=xyz[j+1],dz=xyz[j+2],r=xyz[j+3];
            const x=component(dx,a),y=component(dy,b),z=component(dz,c),r2=x*x+y*y+z*z;
            let code=i;
            if(r>=1e-90 && r<=1e90 && r2<=1e180){
                if(r2>r*r*(1+1e-12))continue;
                if(r<unique && r2<r*r*(1-1e-12))
                    code|=8192|(shift(dx,a)<<14)|(shift(dy,b)<<16)|(shift(dz,c)<<18);
            }
            codes[count++]=code;
        }
        return codes.subarray(0,count);
    }};
}

export async function benchmarkNetwork({previous,rounds=7}={}){
    const start=performance.now(),rust=await createDistanceKernel(),startupMs=performance.now()-start;
    const js=createJsContacts(),box=[10,12,14],size=rust.xyz.length/4;
    for(let i=0;i<size;i++){
        const base=i*4;
        for(let k=0;k<3;k++)js.xyz[base+k]=box[k]*Math.sin(i*7+k*27);
        js.xyz[base+3]=2+(i%13)/5;
    }
    rust.xyz.set(js.xyz);
    const expected=js.contacts(size,box).slice();
    const screen=kernel=>()=>{
        let out;
        for(let i=0;i<128;i++)out=kernel.contacts(size,box);
        return out;
    };
    const kernelMs=await interleave({rust:screen(rust),jsBatch:screen(js)},rounds,out=>assert.deepEqual(out,expected));
    console.log(JSON.stringify({task:'screen',rounds,startupMs:rounded(startupMs),candidates:128*size,kernelMs}));
    for(const side of [4,8,12,18]){
        const cell=[[side*2,0,0],[0,side*2,0],[0,0,side*2]];
        const atoms=Array.from({length:side**3},(_,i)=>({element:i%3?'C':'O',id:String(i+1),
            position:[i%side,Math.floor(i/side)%side,Math.floor(i/(side*side))].map((x,k)=>x*2+.046*Math.sin(10*i+7*k))}));
        const f={atoms,cell,pbc:[true,true,true],units:'angstrom'},settings={uniform:2.2};
        const metrics={},control={};
        const cases={
            rust:()=>periodicGraph(f,settings,null,{kernel:rust,metrics}),
            jsBatch:()=>periodicGraph(f,settings,null,{kernel:js,metrics:control}),
            jsExact:()=>periodicGraph(f,settings)
        };
        if(previous)cases.previous=()=>previous.periodicGraph(f,settings);
        let reference;
        const graphMs=await interleave(cases,rounds,(graph,name)=>{
            assert.equal(graph.edges.length,3*atoms.length);
            const digest=createHash('sha256').update(JSON.stringify(graph,(k,v)=>v instanceof Map?[...v]:v)).digest('hex');
            reference??=digest;
            assert.equal(digest,reference,'Network or edge order changed in '+name);
        });
        assert.ok(metrics.tested>0 && metrics.single>0);
        assert.deepEqual(metrics,control);
        console.log(JSON.stringify({task:'network',atoms:atoms.length,rounds,graphMs,metrics,graphSha256:reference}));
    }
}

// Keep neighbor selection and the per-site kernel independently switchable.
// Compare the full exported table outside the timer, including site order.
export async function benchmarkOrder({previous,rounds=7}={}){
    const start=performance.now(),rust=await createDistanceKernel(),startupMs=performance.now()-start;
    const pairs={xyz:rust.xyz,contacts:rust.contacts},sites={xyz:rust.xyz,localOrder:rust.localOrder};
    const settings=cleanConfig({cutoff:.85});
    for(const side of [3,6,9,12]){
        const atoms=[],cell=[[side,0,0],[0,side,0],[0,0,side]];
        const basis=[[0,0,0],[.5,.5,0],[.5,0,.5],[0,.5,.5]];
        for(let x=0;x<side;x++)for(let y=0;y<side;y++)for(let z=0;z<side;z++)
            for(const [a,b,c] of basis)atoms.push({id:atoms.length+1,element:'Pt',
                position:[x+a+.012*Math.sin(7*atoms.length),y+b,z+c]});
        const frame={atoms,cell,pbc:[true,true,true],units:'angstrom',explicitIds:true,step:0};
        const metrics={};
        const run=kernel=>createEnvironment(frame,settings,null,{kernel})(null,0,{metrics:kernel===rust?metrics:null});
        const cases={rust:()=>run(rust),pairsOnly:()=>run(pairs),sitesOnly:()=>run(sites),jsExact:()=>run()};
        if(previous)cases.previous=()=>previous.createEnvironment(frame,settings)(null,0);
        let reference;
        const orderMs=await interleave(cases,rounds,(result,name)=>{
            assert.equal(result.stats.FCC,atoms.length);
            assert.equal(result.stats.cn,12);
            const digest=createHash('sha256').update(localSiteTable(settings,result)).digest('hex');
            reference??=digest;
            assert.equal(digest,reference,'Site table changed in '+name);
        });
        assert.ok(metrics.tested>0 && metrics.single===6*atoms.length);
        assert.equal(metrics.sites,atoms.length);
        console.log(JSON.stringify({task:'order',startupMs:rounded(startupMs),atoms:atoms.length,
            rounds,orderMs,metrics,siteSha256:reference}));
    }
}

// Compare computing only the reference fit and a deformed second frame.
// Use the same neighbor/order kernel in both runs. Reference construction,
// table serialization, startup and data transfer are outside this timer.
export async function benchmarkStrain({rounds=7}={}){
    const rust=await createDistanceKernel(),withoutFit={...rust,localStrain:undefined};
    const settings=cleanConfig({compare:true,cutoff:.85,strainCutoff:1.08});
    for(const [side,tilt] of [[3,0],[6,0],[9,0],[6,.15]]){
        const atoms=[],cell=[[side,0,0],[tilt,side,0],[0,0,side]];
        const basis=[[0,0,0],[.5,.5,0],[.5,0,.5],[0,.5,.5]];
        for(let x=0;x<side;x++)for(let y=0;y<side;y++)for(let z=0;z<side;z++)
            for(const [a,b,c] of basis)atoms.push({id:atoms.length+1,element:'Pt',position:[x+a,y+b,z+c]});
        const frame={atoms,cell,pbc:[true,true,true],units:'angstrom',explicitIds:true,step:0};
        const target=structuredClone(frame);
        target.step=15;target.cell[2][2]*=1.02;target.atoms.reverse();
        for(const atom of target.atoms){
            const p=atom.position;
            p[2]*=1.02;p[0]+=.016*Math.sin(7*atom.id);
            if(p[0]<0)p[0]+=side;
        }
        const metrics={},control={};
        const run=kernel=>{
            const evaluate=createEnvironment(frame,settings,null,{kernel});
            return (f,i)=>evaluate(f,i,{advance:false,metrics:kernel===rust?metrics:control});
        };
        const fast=run(rust),exact=run(withoutFit);
        // Profile the changed frame separately. Reuse the reference shell
        // and ID map for both fits; only the whole-frame measurement below
        // includes building the target shell, classifying it and fitting.
        const base=neighborTable(frame,settings.strainCutoff,frame.pbc,null,120,{kernel:rust});
        const match=trackMap(frame,target,false);
        const fit=kernel=>localStrain(frame,target,frame.pbc,base,settings.strainCutoff,match,'mic',null,{kernel});
        const neighbors=()=>neighborTable(target,settings.cutoff,frame.pbc,null,120,{kernel:rust});
        const table=neighbors(),order=()=>siteOrder(atoms.length,table,settings.cutoff,null,{kernel:rust});
        const expected=fit(null),types=order();
        const stages=await interleave({rustFit:()=>fit(rust),jsFit:()=>fit(null),neighbors,order},rounds,(result,name)=>{
            if(name==='neighbors')assert.deepEqual(siteOrder(atoms.length,result,settings.cutoff,null,{kernel:rust}),types);
            else assert.deepEqual(result,name==='order'?types:expected);
        });
        for(const [index,current] of [null,target].entries()){
            let reference;
            const strainMs=await interleave({rust:()=>fast(current,index),jsFit:()=>exact(current,index)},rounds,(result,name)=>{
                assert.equal(result.stats.valid,atoms.length);
                const digest=createHash('sha256').update(localSiteTable(settings,result)).digest('hex');
                reference??=digest;
                assert.equal(digest,reference,'Strain table changed in '+name);
            });
            assert.equal(metrics.fits,atoms.length);
            assert.equal(control.fits,0);
            console.log(JSON.stringify({task:'strain',frame:index+1,atoms:atoms.length,tilt,rounds,
                strainMs,metrics,siteSha256:reference,...(index?{stages}:{})}));
        }
    }
}

// Hold the order/strain compiler fixed. Only the skew cell pair search
// changes. Each timed operation constructs its own output; validation and
// generating the fixtures are outside the timed interval.
export async function benchmarkTilted({rounds=7}={}){
    const rust=await createDistanceKernel(),withoutTilt={...rust,tiltedContacts:undefined};
    for(const [side,pbc] of [[4,[true,true,true]],[9,[true,true,false]],[12,[true,true,true]]]){
        const cell=[[2*side,0,0],[.375,2*side,0],[-.25,.125,2*side]];
        const atoms=Array.from({length:side**3},(_,i)=>({id:i+1,element:i%3?'C':'O',
            position:[i%side,Math.floor(i/side)%side,Math.floor(i/(side*side))].map((x,k)=>x*2+.015*Math.sin(10*i+7*k))}));
        const frame={atoms,cell,pbc,units:'angstrom',explicitIds:true};
        const settings={uniform:2.2},metrics={},control={};
        const graph=kernel=>periodicGraph(frame,settings,null,{kernel,metrics:kernel===rust?metrics:control});
        const table=kernel=>neighborTable(frame,settings.uniform,pbc,null,120,{kernel});
        const edges=graph(withoutTilt),neighbors=table(withoutTilt);
        const graphMs=await interleave({rust:()=>graph(rust),exact:()=>graph(withoutTilt)},rounds,
            result=>assert.deepEqual(result,edges));
        const shellMs=await interleave({rust:()=>table(rust),exact:()=>table(withoutTilt)},rounds,result=>{
            assert.deepEqual(result.count,neighbors.count);
            for(let i=0;i<atoms.length;i++)assert.deepEqual(result.shell(i),neighbors.shell(i));
        });
        assert.equal(control.tested,0);
        assert.equal(metrics.total,control.total);
        assert.equal(metrics.tested,metrics.total);
        assert.equal(metrics.single,edges.edges.length);
        assert.ok(metrics.rejected>0);
        console.log(JSON.stringify({task:'tilted',atoms:atoms.length,pbc,rounds,metrics,graphMs,shellMs}));
    }
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    if(process.argv.includes('--atom-coordination'))await benchmarkAtomCoordination();
    else if(process.argv.includes('--coordination'))await benchmarkCoordination();
    else if(process.argv.includes('--displacements'))await benchmarkDisplacements();
    else if(process.argv.includes('--paths'))await benchmarkPaths();
    else if(process.argv.includes('--msd-lags'))await benchmarkMsdLags();
    else if(process.argv.includes('--msd'))await benchmarkMsd();
    else if(process.argv.includes('--tilted-bands'))await benchmarkTiltedBands();
    else if(process.argv.includes('--tilted-rdf'))await benchmarkRdf({tilted:true,rounds:7});
    else if(process.argv.includes('--rdf'))await benchmarkRdf();
    else if(process.argv.includes('--network'))await benchmarkNetwork();
    else if(process.argv.includes('--order'))await benchmarkOrder();
    else if(process.argv.includes('--tilted'))await benchmarkTilted();
    else if(process.argv.includes('--strain'))await benchmarkStrain();
    else await benchmarkTrajectory();
}
