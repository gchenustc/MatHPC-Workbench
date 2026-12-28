import {test} from 'node:test';
import assert from 'node:assert/strict';

function reference(steps, target, wanted, start, end, stride) {
    let nearest=null, distance=Infinity, min=Infinity, max=-Infinity;
    const candidates=[], batch=[];
    let matched=0;
    for (const [index,step] of steps.entries()) {
        if (wanted.includes(step) && candidates.length<25) candidates.push({index,step});
        if (!Number.isSafeInteger(step)) continue;
        min=Math.min(min,step);max=Math.max(max,step);
        if (Math.abs(step-target)<distance) {
            nearest={index,step};
            distance=Math.abs(step-target);
        }
        if (step>=start && step<=end && matched++%stride===0) batch.push(index);
    }
    return {nearest:nearest && {...nearest,min,max},candidates,batch};
}

test('worker keeps source order across duplicates, resets and a replacement with the same frame count',async t=>{
    const previous=globalThis.self;
    t.after(()=>{if(previous===undefined)delete globalThis.self;else globalThis.self=previous;});
    let reply,bytes,interrupt=false,id=0;
    globalThis.self={postMessage(message){
        if (message.chunk!=null) {
            const buffer=bytes.slice(message.offset,message.offset+message.length).buffer;
            const error=interrupt && message.offset>=1024*1024 ? 'Synthetic interruption' : undefined;
            queueMicrotask(()=>self.onmessage({data:{chunk:message.chunk,buffer,error}}));
        } else if (message.indexing) reply={value:message.indexing,error:message.indexing.indexError};
        else if (message.id) reply=message;
    }};
    await import('../web/structure/worker.mjs?step-queries');
    async function request(action,data) {
        reply=null;
        await self.onmessage({data:{id:++id,action,...data}});
        if(reply.error)throw Error(reply.error);
        return reply.value;
    }
    const header='Synthetic\n1\n4 0 0\n0 4 0\n0 0 4\nSi\n1\n';
    const body=steps=>steps.map(step=>'Direct configuration= '+step+'\n0 0 0\n').join('');
    async function open(steps,followable=false) {
        bytes=new TextEncoder().encode(header+body(steps));
        assert.equal((await request('openStream',{format:'xdatcar',size:bytes.length,mtime:5,followable})).count,steps.length);
    }
    for(const steps of [[4,40,17,17,18,19],[4,16,16,18,22,38],Array(29).fill(5),[0,1,1,8,6,2,2,9]]) {
        await open(steps);
        for (const target of [-5,0,5,15.5,17,18.5,28.5,40,50,Number.MAX_VALUE]) {
            const wanted=[40,17,5,4,2,17];
            const expected=reference(steps,target,wanted,2,20,2);
            assert.deepEqual(await request('nearestStep',{step:target}),expected.nearest);
            assert.deepEqual(await request('stepCandidates',{steps:wanted}),expected.candidates);
            assert.deepEqual(await request('batchOrdinals',{start:2,end:20,stride:2}),expected.batch);
        }
    }
    await open([4,40],true);
    assert.equal((await request('nearestStep',{step:17})).step,4);
    bytes=new TextEncoder().encode(header+body([4,40,17]));
    const appended=await request('refreshXdatcar',{size:bytes.length,mtime:6,generation:1});
    assert.equal(appended.mode,'append');
    assert.equal((await request('nearestStep',{step:17})).index,2);
    assert.deepEqual(await request('stepCandidates',{steps:[17]}),[{index:2,step:17}]);
    bytes=new TextEncoder().encode(header+body([5,41])+(' '.repeat(1023)+'\n').repeat(1100)+body([18]));
    interrupt=true;
    await assert.rejects(request('openStream',{format:'xdatcar',size:bytes.length}),/Synthetic interruption/);
    assert.equal((await request('nearestStep',{step:18})).step,5);
    interrupt=false;
    assert.equal((await request('retryIndex',{})).count,3);
    assert.equal((await request('nearestStep',{step:18})).index,2);
    assert.deepEqual(await request('batchOrdinals',{start:18,end:18,stride:1}),[2]);
    await assert.rejects(request('nearestStep',{step:NaN}),/步号无效/);
    await assert.rejects(request('batchOrdinals',{start:5,end:3,stride:1}),/步号范围/);
    await assert.rejects(request('batchOrdinals',{start:1,end:3,stride:0}),/帧间隔/);
});

test('file-order reference agrees on sparse, restarted, reversed, repeated and extreme steps',async()=>{
    const {nearestStep,stepCandidates,batchOrdinals}=await import('../web/structure/trajectory-steps.mjs');
    let seed=0x13579bdf;
    const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
    const limit=Number.MAX_SAFE_INTEGER;
    for(let sample=0;sample<96;sample++) {
        let at=-50;
        const steps=sample===0 ? [] : sample===1 ? [undefined,NaN,null] :
            sample===2 ? [-limit,-limit+1,-2,-0,2,limit-1,limit] :
            Array.from({length:90+random(100)},(_,i)=>{
                if(sample%6===0)return -i;
                if(sample%6===1 && i%5===0)return undefined;
                if(sample%6===2 && i%11===0)return random(60);
                if(sample%6===3 && i%7===0)return at=-50;
                if(sample%6===4 && i%4===0)return null;
                return at+=random(4);
            });
        const source={count:steps.length,stepAt:i=>steps[i]};
        for (const target of [-Number.MAX_VALUE,-limit,random(130)-60,random(90)+0.5,1/3,limit,Number.MAX_VALUE]) {
            const start=random(80)-60, end=start+random(95), stride=random(9)+1;
            const wanted=[random(30),start,end,start,-0,limit];
            const expected=reference(steps,target,wanted,start,end,stride);
            assert.deepEqual(await nearestStep(source,target),expected.nearest);
            assert.deepEqual(stepCandidates(source,wanted),expected.candidates);
            assert.deepEqual(await batchOrdinals(source,{start,end,stride}),expected.batch);
        }
        const wide=Array.from({length:55},(_,i)=>i-35);
        assert.deepEqual(stepCandidates(source,wide),reference(steps,0,wide,0,0,1).candidates);
    }
});

test('bounded lookups do not reread trajectory coordinates and retain the 25th ambiguity marker',async()=>{
    const {nearestStep,stepCandidates,batchOrdinals}=await import('../web/structure/trajectory-steps.mjs');
    let reads=0;
    const source={count:100000,stepAt:i=>{reads++;return Math.floor(i/30);},
        getFrame(){assert.fail('indexed steps need no coordinate reads');}};
    assert.deepEqual(await nearestStep(source,15.5),{index:450,step:15,min:0,max:3333});
    reads=0;
    assert.deepEqual(await nearestStep(source,3015.5),{index:90450,step:3015,min:0,max:3333});
    assert.deepEqual(stepCandidates(source,[3015,3015]),Array.from({length:25},(_,i)=>({index:90450+i,step:3015})));
    assert.deepEqual(await batchOrdinals(source,{start:3015,end:3016,stride:21}),[90450,90471,90492]);
    assert.ok(reads<200,'warm lookups should not rescan the 100,000 steps');
    source.count=90;
    assert.deepEqual(await nearestStep(source,3015.5),{index:60,step:2,min:0,max:2});
});

test('unindexed sources retain the frame-reader fallback and signal read errors',async()=>{
    const {nearestStep,batchOrdinals}=await import('../web/structure/trajectory-steps.mjs');
    const source={count:6,async getFrame(i){return {step:[8,undefined,3,5,3,1][i]};}};
    assert.deepEqual(await nearestStep(source,4),{index:2,step:3,min:1,max:8});
    assert.deepEqual(await batchOrdinals(source,{start:1,end:5,stride:2}),[2,4]);
    source.getFrame=async()=>{throw Error('incomplete frame');};
    await assert.rejects(nearestStep(source,4),/incomplete frame/);
    await assert.rejects(batchOrdinals(source,{start:1,end:5,stride:2}),/incomplete frame/);
});
