import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as tick} from 'node:timers/promises';
import {createDistanceKernel} from '../web/structure/trajectory-kernel.mjs';
import {siteOrder,neighborTable} from '../web/structure/local-order.mjs';
import {createEnvironment,cleanConfig,localSiteTable,localSeriesTable} from '../web/structure/local-environment.mjs';
import {runEnvironment} from '../web/structure/local-environment-runner.mjs';

const periodic=[true,true,true];
const fcc=(n=3)=>{
    const atoms=[],cell=[[n,0,0],[0,n,0],[0,0,n]];
    for(let x=0;x<n;x++)for(let y=0;y<n;y++)for(let z=0;z<n;z++)
        for(const [a,b,c] of [[0,0,0],[.5,.5,0],[.5,0,.5],[0,.5,.5]])
            atoms.push({id:atoms.length+1,element:'Pt',position:[x+a,y+b,z+c]});
    return {atoms,cell,pbc:periodic,units:'angstrom',explicitIds:true,step:0};
};
const point=([x,y,z])=>({x,y,z,r:Math.sqrt(x*x+y*y+z*z)});
function crystalShells(){
    const h=Math.sqrt(3),q=Math.sqrt(8/3),phi=(Math.sqrt(5)+1)/2;
    const ico=[];
    for(const a of [1,-1])for(const b of [phi,-phi])ico.push([0,a,b],[a,b,0],[b,0,a]);
    const bcc={atoms:[{position:[0,0,0]},{position:[.5,.5,.5]}],cell:[[1,0,0],[0,1,0],[0,0,1]]};
    const hcp={atoms:[{position:[0,0,0]},{position:[.5,h/6,q/2]}],cell:[[1,0,0],[.5,h/2,0],[0,0,q]]};
    return [[neighborTable(fcc(1),.85,periodic).shell(0),.85,1],
        [neighborTable(hcp,1.15,periodic).shell(0),1.15,2],
        [neighborTable(bcc,1.2,periodic).shell(0),1.2,3],[ico.map(point),2.2,4]];
}

test('CNA signatures and Q4/Q6 match all four templates and the exact comparison at a shell edge',async()=>{
    const kernel=await createDistanceKernel();
    for(const [shell,r,code] of crystalShells()){
        const {x,y,z}=shell[0],s=shell[1];
        const edge=Math.hypot(x-s.x,y-s.y,z-s.z);
        for(const cutoff of [r,edge,edge*(1-Number.EPSILON),edge*(1+Number.EPSILON)]){
            const table={shell:()=>shell},metrics={};
            const result=siteOrder(64,table,cutoff,null,{kernel,metrics});
            assert.deepEqual(result,siteOrder(64,table,cutoff));
            if(cutoff===r)assert.equal(result.type[0],code);
            assert.equal(metrics.sites,64);
        }
    }
});

test('isolated sites, the 120-member limit and invalid kernel inputs keep their original meaning',async()=>{
    const kernel=await createDistanceKernel(),metrics={};
    const shell=Array.from({length:121},(_,i)=>point([(i%7)-.25,Math.sin(i),i%5]));
    const table={shell:i=>shell.slice(0,[0,1,120,121][i%4])};
    const result=siteOrder(64,table,20,null,{kernel,metrics});
    assert.deepEqual(result,siteOrder(64,table,20));
    assert.equal(metrics.sites,32);
    assert.ok(Number.isNaN(result.q4[0]));
    assert.equal(result.q6[1],1);
    for(const m of [-1,0,1.3,121,2**32+1])assert.equal(kernel.localOrder(m,2),-1);
    for(const a of [[0,0,0,0],[NaN,1,1,1],[0,1,1,Infinity]]){
        kernel.xyz.set(a);
        assert.equal(kernel.localOrder(1,2),-1);
    }
    for(const r of [-1,0,Infinity,NaN])assert.equal(kernel.localOrder(1,r),-1);
});

test('a bad or trapped site falls back from that site, including partial scratch writes',async()=>{
    const kernel=await createDistanceKernel(),[shell,cutoff]=crystalShells()[0];
    const table={shell:()=>shell},expected=siteOrder(64,table,cutoff);
    for(const invalid of [-1,3,5,NaN,'huge','trap']){
        let calls=0;
        const broken={...kernel,localOrder(n,r){
            if(++calls<4)return kernel.localOrder(n,r);
            kernel.xyz.fill(invalid==='huge'?1e20:0,0,4);
            if(invalid==='trap')throw Error('simulated WebAssembly trap');
            return invalid==='huge'?1:invalid;
        }};
        const metrics={};
        assert.deepEqual(siteOrder(64,table,cutoff,null,{kernel:broken,metrics}),expected);
        assert.equal(metrics.sites,3);assert.equal(calls,4);
    }
});

test('shared periodic neighbor search preserves original shells, duplicate rejection and per-site limits',async()=>{
    const kernel=await createDistanceKernel(),metrics={};
    for(const mode of ['open','periodic','reverse','film','skew','tilted-film','rotated']){
        const frame=fcc(4);
        if(mode==='reverse')frame.cell[0][0]*=-1;
        if(mode==='skew' || mode==='tilted-film')frame.cell[1][0]=.05;
        if(mode==='rotated')frame.cell.unshift(frame.cell.pop());
        const axes=mode==='open'?[false,false,false]:mode.endsWith('film')?[true,true,false]:periodic;
        const a=neighborTable(frame,.85,axes,null,120,{kernel,metrics}),b=neighborTable(frame,.85,axes);
        assert.ok(metrics.tested>0 && metrics.rejected>0 && metrics.single>0,mode);
        for(let i=0;i<frame.atoms.length;i++)assert.deepEqual(a.shell(i),b.shell(i));
    }
    const f=fcc();
    assert.throws(()=>neighborTable(f,.85,periodic,null,11,{kernel}),/近邻过多/);
    f.atoms[107].position=f.atoms[0].position.slice();
    assert.throws(()=>neighborTable(f,.85,periodic,null,120,{kernel}),/重合/);
});

test('double cutoff, changed box and permuted IDs preserve all strain fields and both DAT files',async()=>{
    const kernel=await createDistanceKernel(),ref=fcc(4);
    const cfg=cleanConfig({compare:true,cutoff:.85,strainCutoff:1.1});
    const a=createEnvironment(ref,cfg,null,{kernel}),b=createEnvironment(ref,cfg);
    const rows=[],control=[];
    for(const i of [0,1,2]){
        const frame=i?structuredClone(ref):null;
        if(frame){
            frame.step=10*i;frame.atoms.reverse();frame.cell[2][2]*=1.025;
            for(const {position:p,id} of frame.atoms){p[2]*=1.025;p[0]+=.02*Math.sin(i*id);}
            if(i===2)frame.cell[1][0]=.02;
        }
        const metrics={},one=a(frame,i,{metrics}),two=b(frame,i);
        assert.equal(metrics.sites,ref.atoms.length);
        assert.equal(metrics.tested,metrics.total);
        assert.ok(metrics.rejected>0);
        assert.equal(metrics.single,(i?6:9)*ref.atoms.length);
        assert.equal(one.stats.cn,12);
        assert.deepEqual(one,two);
        assert.equal(localSiteTable(cfg,one),localSiteTable(cfg,two));
        rows.push(one.stats);control.push(two.stats);
        assert.equal(localSeriesTable(cfg,one,rows),localSeriesTable(cfg,two,control));
    }
    const small=fcc(1),metrics={};
    createEnvironment(small,cfg,null,{kernel})(null,0,{metrics});
    assert.equal(metrics.sites+metrics.tested,0);
    const target=structuredClone(ref);target.atoms.pop();
    assert.throws(()=>a(target,3),/原子数|ID/);
});

function mockWorker(t,onPost){
    const previous=globalThis.Worker;
    t.after(()=>{if(previous)globalThis.Worker=previous;else delete globalThis.Worker;});
    const posts=[];
    let stopped=0;
    globalThis.Worker=class{
        postMessage(data){
            posts.push(data.index);
            if(onPost?.(data))return;
            const result=data.config?true:{stats:{mode:'mic',frame:data.index+1}};
            queueMicrotask(()=>this.onmessage({data:{result}}));
        }
        terminate(){stopped++;}
    };
    return {posts,stopped:()=>stopped};
}
for(const blocked of ['reference','target','worker']){
    test('cancel a blocked '+blocked+' without waiting on shared reads or delivering stale data',{timeout:2500},async t=>{
        const start=Promise.withResolvers(),late=Promise.withResolvers(),ctrl=new AbortController();
        const {posts,stopped}=mockWorker(t,data=>{
            if(blocked==='worker' && data.index===1){start.resolve();return true;}
        });
        const frame=fcc(1),events=[],signal=ctrl.signal;
        const task=runEnvironment({cutoff:.85,compare:true},{signal,indices:[0,1,2],detail:1,read(index){
            if(blocked==='worker' || index!==(blocked==='target'?1:0))return frame;
            start.resolve();return late.promise;
        },progress:(...args)=>events.push(args)});
        await start.promise;
        assert.equal(getEventListeners(signal,'abort').length,1);
        ctrl.abort(Error('cancel local scan'));
        await assert.rejects(task,e=>e===signal.reason);
        assert.equal(getEventListeners(signal,'abort').length,0);
        assert.equal(stopped(),1);
        assert.deepEqual(posts,blocked==='reference'?[]:blocked==='worker'?[undefined,0,1]:[undefined,0]);
        const count=events.length;
        const next=await runEnvironment({cutoff:.85},{signal:new AbortController().signal,indices:[0],detail:0,read:()=>frame});
        if(blocked==='reference')late.reject(Error('late error'));
        else late.resolve(frame);
        await tick();
        assert.equal(events.length,count);assert.equal(stopped(),2);
        assert.equal(next.result.stats.frame,1);
    });
}

test('report the failed reference or target without mutating a shared rejection',async t=>{
    const {stopped}=mockWorker(t);
    const error=Object.freeze(Error('read failed'));
    for(const blocked of [0,2]){
        await assert.rejects(runEnvironment({cutoff:.85,compare:true},{indices:[0,1,2],detail:0,
            signal:new AbortController().signal,read:i=>i===blocked?Promise.reject(error):fcc(1)}),
        e=>e.cause===error && e.failedIndex===blocked && e.message==='read failed');
    }
    assert.equal(stopped(),2);
    assert.ok(!('failedIndex' in error));
});
