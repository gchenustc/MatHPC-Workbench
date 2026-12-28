import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {runEnvironment} from '../web/structure/local-environment-runner.mjs';
import {createEnvironment,candidates,localSeriesTable} from '../web/structure/local-environment.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {defaultPlot} from '../web/structure/publication-plot.mjs';
import {environmentChart} from '../web/structure/local-environment-view.mjs';

function frame(a,meta={}){
    const sites=[[0,0,0],[.5,.5,0],[0,.5,.5],[.5,0,.5]];
    return {units:'angstrom',explicitIds:true,cell:[[a,0,0],[0,a,0],[0,0,a]],pbc:[true,true,true],
        atoms:sites.map((p,i)=>({id:i+1,element:'Pt',position:p.map(x=>x*a)})),...meta};
}

// Exercise the actual worker entry, including transfer of per-site buffers.
// A separate browser test covers native worker startup, retry and rendering.
let workerNumber=0;
async function workerFixture(t){
    const oldWorker=globalThis.Worker,oldSelf=globalThis.self;
    t.after(()=>{
        if(oldWorker===undefined)delete globalThis.Worker;else globalThis.Worker=oldWorker;
        if(oldSelf===undefined)delete globalThis.self;else globalThis.self=oldSelf;
    });
    const posted=[];
    globalThis.self={};
    workerNumber++;
    await import('../web/structure/local-environment-worker.mjs?scan='+workerNumber);
    const receive=self.onmessage;
    globalThis.Worker=class{
        constructor(){self.postMessage=(data,transfer=[])=>this.onmessage({data:structuredClone(data,{transfer})});}
        postMessage(data){
            if(!data.config)posted.push(data.index);
            receive({data:structuredClone(data)}).catch(e=>this.onerror(e));
        }
        terminate(){}
    };
    return posted;
}
const scan=(frames,{indices=frames.map((_,i)=>i),reference=0,getSegments,reads=[],signal=new AbortController().signal,
    read=i=>frames[i],...options}={})=>runEnvironment({cutoff:.85,compare:true,reference,...options},{
        signal,indices,detail:indices.at(-1),getSegments,read:i=>{reads.push(i);return read(i);}
    });
const labels=rows=>rows.map(r=>r.transitionPct);
const changed=rows=>candidates(rows,1).map(r=>r.frame);
const tr=zh=>zh;

test('restart cuts adjacent comparisons and every plotted trace, preserving the reference and real changes',async t=>{
    const posted=await workerFixture(t);
    const frames=[1,1,1.3,1.3,1].map((a,i)=>frame(a,{step:[0,1,0,1,2][i]}));
    frames[2].atoms.reverse();
    const {config,result,rows}=await scan(frames);
    assert.deepEqual(posted,[0,1,2,3,4]);
    assert.deepEqual(labels(rows),[NaN,0,NaN,0,100]);
    assert.deepEqual(changed(rows),[5]);
    assert.deepEqual(rows.map(r=>r.changePct),[0,0,100,100,0]);
    assert.deepEqual(rows.map(r=>r.segment??1),[1,1,2,2,2]);
    for(const kind of ['type','change','order','shear','d2','volume','cn']){
        const chart=environmentChart(rows,kind,'Å',tr);
        for(const c of chart.curves){
            assert.deepEqual([...c.gaps],[0,0,1,0,0]);
            assert.deepEqual([...c.x],[1,2,3,4,5]);
        }
    }
    const binary=await plotArchive(environmentChart(rows,'change','Å',tr),defaultPlot);
    const restored=await readPlotArchive(new Uint8Array(await binary.arrayBuffer()));
    assert.deepEqual([...restored.model.curves[0].y],[0,0,100,100,0]);
    assert.deepEqual([...restored.model.curves[1].y],labels(rows));
    for(const curve of restored.model.curves)assert.deepEqual([...curve.gaps],[0,0,1,0,0]);
    const dat=localSeriesTable(config,result,rows);
    assert.match(dat,/\tmode\tsegment\n/);
    assert.match(dat,/\n\n3\t0\t/);
    assert.deepEqual(dat.trim().split('\n').filter(x=>x&&!x.startsWith('#')).map(x=>+x.split('\t').at(-1)),[1,1,2,2,2]);
    // The reference is prepared first even when it occurs later in file order.
    const later=await scan(frames,{reference:3});
    assert.deepEqual(labels(later.rows),labels(rows));
    assert.deepEqual(later.rows.map(r=>r.changePct),[100,100,0,0,100]);
});

test('step, missing time, duplicate timestamps, CP2K titles and explicit segments are checked before compaction',async t=>{
    await workerFixture(t);
    for(const [kind,meta] of Object.entries({
        repeat:[0,1,1,2].map(step=>({step})),
        missing:[5,undefined,2,3].map((timeFs,step)=>({step,timeFs})),
        duplicate:[1,2,2,3].map((timeFs,step)=>({step,timeFs})),
        cp2k:[0,1,.5,1.5].map((time,i)=>({title:'i = '+i+', time = '+time+'D+00, E = -7'})),
        explicit:[4,4,5,5].map((segmentId,step)=>({step,segmentId})),
        source:[4,4,5,5].map((segment,step)=>({step,segment})),
        lammps:[0,.5,.25,1].map((time,step)=>({step,time,lammps:true,sourceUnits:'metal',pbcKnown:[true,true,true]}))
    })){
        const {rows}=await scan(meta.map((m,i)=>frame(i<2?1:1.3,m)));
        assert.deepEqual(labels(rows),[NaN,0,NaN,0],kind);
        assert.deepEqual(changed(rows),[],kind);
    }
    const continuous=[0,1,2,3].map(step=>frame(step<2?1:1.3,{step}));
    const {config,rows,result}=await scan(continuous);
    assert.deepEqual(labels(rows),[NaN,0,100,0]);
    assert.deepEqual(changed(rows),[3]);
    const direct=createEnvironment(continuous[0],config);
    const original=continuous.map((f,i)=>direct(f,i).stats);
    assert.equal(localSeriesTable(config,result,rows),localSeriesTable(config,result,original));
    assert.doesNotMatch(localSeriesTable(config,result,rows),/\tsegment|\n\n/);
});

test('a hidden restart applies once at the next sample and sparse indexes avoid gap reads',async t=>{
    const posted=await workerFixture(t);
    const frames=[0,3,1,4,5,6,7].map((step,i)=>frame(i<2?1:1.3,{step}));
    for(const indexed of [true,false]){
        posted.length=0;
        const reads=[],getSegments=indexed?async()=>[{start:0,end:6,continuityBreaks:[2]}]:undefined;
        const {rows}=await scan(frames,{indices:[0,3,6],reads,getSegments});
        assert.deepEqual(reads,indexed?[0,3,6]:[0,1,2,3,4,5,6]);
        assert.deepEqual(posted,[0,3,6]);
        assert.deepEqual(labels(rows),[NaN,NaN,0]);
        assert.deepEqual(rows.map(r=>r.frame),[1,4,7]);
        assert.deepEqual(changed(rows),[]);
    }
    const irregular=await scan(frames,{indices:[0,3,4,6]});
    assert.deepEqual(labels(irregular.rows),[NaN,NaN,0,0]);
    const reads=[],far=await scan([],{indices:[0,6000],reads,read:i=>frame(i?1.3:1,{step:i}),
        getSegments:()=>[{start:0,end:2999,continuityBreaks:[]},{start:3000,end:6000,continuityBreaks:[]}]});
    assert.deepEqual(reads,[0,6000]);
    assert.deepEqual(labels(far.rows),[NaN,NaN]);
    await assert.rejects(scan([],{indices:[0,6000],read:()=>assert.fail('unbounded read')}),/4096/);
});

test('confirmed row order never permits switching identity modes, including skipped frames',async t=>{
    await workerFixture(t);
    const frames=[0,1,2].map(step=>frame(1,{step,explicitIds:step===1}));
    const options={assumeOrder:true};
    const atOne=e=>e.failedIndex===1 && /ID/.test(e.message);
    await assert.rejects(scan(frames,options),atOne);
    await assert.rejects(scan(frames,{...options,indices:[0,2]}),atOne);
    const index=extra=>()=>[{start:0,end:2,continuityBreaks:[],...extra}];
    await assert.rejects(scan(frames,{...options,indices:[0,2],getSegments:index({identityChanges:[1,2]})}),atOne);
    frames[1].explicitIds=false;
    frames[1].pbc=[false,true,true];
    await assert.rejects(scan(frames,{...options,indices:[0,2],getSegments:index({periodicChanges:[1,2]})}),
        e=>e.failedIndex===1 && /边界/.test(e.message));
    const overridden=await scan(frames,{...options,boundary:'periodic',indices:[0,2],getSegments:index({periodicChanges:[1,2]})});
    assert.deepEqual(labels(overridden.rows),[NaN,0]);
    await assert.rejects(scan(frames,{...options,indices:[0,2],getSegments:index({unitChanges:[1,2]})}),
        e=>e.failedIndex===1 && /单位/.test(e.message));
});

test('cancel a pending index or skipped frame immediately without consuming a late rejection',async t=>{
    const posted=await workerFixture(t);
    const frames=[0,1,2].map(step=>frame(1,{step}));
    for(const index of [true,false]){
        posted.length=0;
        const held=Promise.withResolvers(),started=Promise.withResolvers(),ctrl=new AbortController();
        const block=()=>{started.resolve();return held.promise;};
        const task=scan(frames,{indices:[0,2],signal:ctrl.signal,
            getSegments:index?block:undefined,read:i=>i===1?block():frames[i]});
        await started.promise;
        ctrl.abort(Error('cancel during continuity scan'));
        await assert.rejects(task,e=>e===ctrl.signal.reason);
        assert.equal(getEventListeners(ctrl.signal,'abort').length,0);
        held.reject(Error('late read'));
        await new Promise(resolve=>setImmediate(resolve));
        assert.deepEqual(posted,index?[]:[0]);
    }
});
