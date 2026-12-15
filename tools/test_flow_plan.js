import assert from 'node:assert/strict';
import test from 'node:test';
import {orderedPlan,initialFlow,reviewOutcome,flowStates,storeFlow,loadFlow,savedFlowKey,flowDirectives,flowJob} from '../web/structure/flow-plan.mjs';
import {prepareFlow,saveFlow,submitFlow,checkFlow,reviewFlowReceipt,associateFlow,resetReceipt} from '../web/structure/flow-io.mjs';

const signal=new AbortController().signal;
function mock(){
    const db=new Map(),jobs=[],contents=new Map();
    const storage={setItem:(k,v)=>db.set(k,v),getItem:k=>db.get(k),key:i=>[...db.keys()][i],get length(){return db.size;}};
    const plan=initialFlow('/qa');
    for(const n of plan.nodes){
        n.engine='other';n.gate='marker';n.marker='QA finished';n.inputs='config';n.products='';
        for(const [name,data] of [['config','one'],[n.script,'#!/bin/sh\n# QA\ntrue\n'],[n.output,'old output\n']])contents.set('/qa/'+n.dir+'/'+name,data);
    }
    const api={active:()=>true,server:'s',storage,join:(x,y)=>x+'/'+y,
        rpc:async(action,{path,offset,length})=>{
            const source=contents.get(path);
            if(action==='list')return {path,entries:[...contents.keys()].filter(k=>k.startsWith(path+'/')).map(k=>({name:k.split('/').at(-1),modified:5000,size:contents.get(k).length}))};
            if(action==='editorRead')return {text:source,hash:'h'+source.length};
            if(action==='structureStat')return {source:'s',size:source.length,mtime:5};
            if(action==='structureChunk')return {bytes:Buffer.from(source.slice(offset,offset+length))};
            if(action==='structureClose'||action==='watchJob')return {};
            if(action==='submitJob'){jobs.push(path);return {text:api.ambiguous?'response interrupted':'Submitted batch job '+(711+jobs.length)};}
            if(action==='jobReceipt')return api.receipt??{directory:'/qa/relax',submittedAt:plan.receipts.relax.at};
            if(action==='jobObservation')return {state:'COMPLETED',outcome:'completed'};
            throw Error(action);
        }};
    return {api,plan,contents,jobs};
}
test('DAG validates distinct directories, cycles and legal engine gates before network calls',()=>{
    const p=initialFlow('/qa');
    assert.deepEqual(orderedPlan(p).map(n=>n.id),['relax','static','bands','dos','phonon']);
    const n=p.nodes[0];n.needs=['dos'];assert.throws(()=>orderedPlan(p),/cycle/);n.needs=[];
    for(const dir of ['../test','/other','a//b','dos','x/./b']){n.dir=dir;assert.throws(()=>orderedPlan(p),/folder/);}
    n.dir='.';n.inputs='POTCAR, OUTCAR';assert.throws(()=>orderedPlan(p),/names/);
    assert.deepEqual(flowDirectives('#!/bin/bash\n#SBATCH --nodes=4\necho ok\n#SBATCH --nodes=10','slurm'),['#SBATCH --nodes=4']);
    assert.ok(flowJob('82.site','pbs'));assert.ok(!flowJob('12; echo bad','slurm'));
});
test('normal scheduler exit cannot bypass stale or spliced logs, SCF limits, unpaired CP2K reports and incomplete relaxation',()=>{
    const obs={state:'COMPLETED',outcome:'completed'},n=initialFlow('/qa').nodes[0];
    const good={engine:'VASP',count:3,scf:'converged',ended:true,optimization:'converged'};
    const review=(patch={},extra={})=>reviewOutcome(n,obs,{runs:[{...good,...patch}],...extra});
    assert.equal(review(),'passed');assert.equal(review({partial:true}),'incomplete');assert.equal(review({},{stale:true}),'stale');
    assert.equal(review({},{runs:[good,good]}),'spliced');assert.equal(review({optimization:'unknown'}),'ionic');
    assert.equal(review({scf:'limit'}),'electronic');assert.equal(review({},{tail:'[ABORT]'}),'problem');
    n.engine='CP2K';assert.equal(review({engine:'CP2K',unpaired:1}),'electronic');
    n.engine='LAMMPS';assert.equal(review({engine:'LAMMPS',scf:undefined}),'passed');
    assert.equal(reviewOutcome(n,{state:'FAILED',outcome:'failed'}),'failed');
});
test('preflight rechecks same-size inputs and scripts and blocks stale windows',async()=>{
    const {api,plan,contents,jobs}=mock();
    storeFlow(api.storage,api.server,plan);
    const stale=loadFlow(api.storage,api.server,plan.root);
    const pre=await prepareFlow(api,plan,['relax'],signal);
    contents.set('/qa/relax/config','two');
    await assert.rejects(submitFlow(api,plan,pre,signal),/changed/);
    contents.set('/qa/relax/config','one');
    contents.set('/qa/relax/run.sh',pre.tasks[0].script.replace('QA','QB'));
    await assert.rejects(submitFlow(api,plan,pre,signal),/changed/);assert.equal(jobs.length,0);
    contents.set('/qa/relax/run.sh',pre.tasks[0].script);
    await submitFlow(api,plan,pre,signal);assert.equal(jobs.length,1);
    assert.throws(()=>storeFlow(api.storage,api.server,stale),/replaced/);
    await assert.rejects(submitFlow(api,plan,pre,signal),/changed/);assert.equal(jobs.length,1);
});
test('unchanged output cannot pass, changed ancestor invalidates reviewed child and independent branches start separately',async()=>{
    const {api,plan,contents,jobs}=mock();
    const pre=await prepareFlow(api,plan,['relax'],signal);
    await submitFlow(api,plan,pre,signal);
    assert.equal((await checkFlow(api,plan,signal)).relax.state,'stale');
    contents.set('/qa/relax/OUTCAR','QA finished');
    const evidence=await checkFlow(api,plan,signal);
    const states=flowStates(plan,evidence);assert.equal(states.get('static').state,'ready');assert.equal(states.get('phonon').state,'ready');
    assert.equal(states.get('bands').state,'blocked');
    const next=await prepareFlow(api,plan,['static','phonon'],signal);
    contents.set('/qa/relax/OUTCAR','QA finished after new input');
    await assert.rejects(submitFlow(api,plan,next,signal),/changed/);
    contents.set('/qa/relax/OUTCAR','QA finished');
    await submitFlow(api,plan,next,signal);assert.equal(jobs.length,3);
    await assert.rejects(resetReceipt(api,plan,plan.nodes[0]),/downstream/);
});
test('recheck after repair verifies products, markers and ancestors again, without dispatching',async()=>{
    const {api,plan,contents,jobs}=mock();plan.nodes[0].products='CONTCAR';
    await submitFlow(api,plan,await prepareFlow(api,plan,['relax'],signal),signal);
    contents.delete('/qa/relax/OUTCAR');
    async function check(state,detail){
        const e=await checkFlow(api,plan,signal),states=flowStates(plan,e);
        assert.equal(e.relax.state,state);
        if(detail)assert.equal(e.relax.detail,detail);
        assert.equal(states.get('static').state,state==='passed'?'ready':'blocked');
        assert.equal(states.get('bands').state,'blocked');
        assert.equal(jobs.length,1);
    }
    await check('product','CONTCAR');
    contents.set('/qa/relax/CONTCAR','fresh product');await check('missing','OUTCAR');
    contents.set('/qa/relax/OUTCAR','unfinished');await check('marker');
    contents.set('/qa/relax/OUTCAR','QA finished');await check('passed');
    const next=await prepareFlow(api,plan,['static'],signal);
    contents.delete('/qa/relax/CONTCAR');
    await assert.rejects(submitFlow(api,plan,next,signal),/blocked/);
    await check('product','CONTCAR');
});
test('linking or resetting one receipt keeps unrelated edits in the draft and allows a later save',async()=>{
    for(const action of ['reset','link']){
        const {api,plan,jobs}=mock();
        api.ambiguous=true;
        await assert.rejects(submitFlow(api,plan,await prepareFlow(api,plan,['relax'],signal),signal),/uncertain/);
        const read=()=>loadFlow(api.storage,api.server,plan.root);
        const before=read();
        const [parent,draft]=plan.nodes;
        draft.script='draft-never-reviewed.sh';draft.title='Unsaved title';
        if(action==='reset')await resetReceipt(api,plan,parent);
        else{
            const result=await reviewFlowReceipt(api,plan,parent,'988',signal);
            await associateFlow(api,plan,parent,'988',signal,result);
        }
        const stored=read();
        assert.deepEqual(stored.nodes,before.nodes);
        assert.deepEqual(stored.receipts,plan.receipts);
        assert.equal(stored.receipts.relax?.job,action==='reset'?undefined:'988');
        assert.equal(stored.version,before.version+1);
        assert.equal(stored.version,plan.version);
        assert.equal(draft.script,'draft-never-reviewed.sh');
        assert.equal(draft.title,'Unsaved title');
        assert.throws(()=>storeFlow(api.storage,api.server,before),/replaced/);
        storeFlow(api.storage,api.server,plan);
        assert.deepEqual(read().nodes,plan.nodes);
        assert.equal(jobs.length,1);
    }
});
test('receipt edits refuse a newer workflow version and leave a draft intact on failed storage',async()=>{
    for(const action of ['reset','link']){
        const {api,plan,jobs}=mock();
        api.ambiguous=true;
        await assert.rejects(submitFlow(api,plan,await prepareFlow(api,plan,['relax'],signal),signal),/uncertain/);
        const read=()=>loadFlow(api.storage,api.server,plan.root);
        const before=read();
        plan.nodes[1].title='Draft';
        const node=plan.nodes[0];
        const review=action==='link'?await reviewFlowReceipt(api,plan,node,'988',signal):undefined;
        const attempt=async()=>action==='reset'?resetReceipt(api,plan,node):associateFlow(api,plan,node,'988',signal,review);
        const set=api.storage.setItem;
        api.storage.setItem=()=>{throw Error('quota');};
        await assert.rejects(attempt(),/quota/);
        api.storage.setItem=set;
        assert.deepEqual(read(),before);
        assert.deepEqual(plan.receipts,before.receipts);
        assert.equal(plan.version,before.version);
        // Same version but not the reviewed attempt: never replace that receipt.
        const key=savedFlowKey(api.server,plan.root),changed=read();
        changed.receipts.relax.at++;
        api.storage.setItem(key,JSON.stringify(changed));
        await assert.rejects(attempt(),/replaced/);
        assert.deepEqual(read(),changed);
        api.storage.setItem(key,JSON.stringify(before));
        const other=read();other.nodes[2].title='Another window';
        storeFlow(api.storage,api.server,other);
        await assert.rejects(attempt(),/replaced/);
        assert.deepEqual(read(),other);
        assert.deepEqual(plan.receipts,before.receipts);
        assert.equal(plan.nodes[1].title,'Draft');
        assert.equal(plan.version,before.version);
        assert.equal(jobs.length,1);
    }
});
test('a second workflow view cannot edit a receipt awaiting its submission reply',async()=>{
    for(const ambiguous of [false,true]){
        const {api,plan,jobs}=mock(),rpc=api.rpc;
        const read=()=>loadFlow(api.storage,api.server,plan.root);
        const sent=Promise.withResolvers(),reply=Promise.withResolvers();
        api.ambiguous=ambiguous;
        api.rpc=async(...args)=>{
            const response=await rpc(...args);
            if(args[0]==='submitJob'){sent.resolve();await reply.promise;}
            return response;
        };
        storeFlow(api.storage,api.server,plan);
        const preview=await prepareFlow(api,plan,['relax'],signal);
        const sending=submitFlow(api,plan,preview,signal);
        await sent.promise;
        const other=read(),node=other.nodes[0],snapshot=read();
        assert.equal(other.receipts.relax.uncertain,true);
        try{
            await assert.rejects(resetReceipt(api,other,node,signal),/busy/);
            await assert.rejects(saveFlow(api,other,signal),/busy/);
            await assert.rejects(submitFlow(api,other,preview,signal),/busy/);
            const review=await reviewFlowReceipt(api,other,node,'988',signal);
            await assert.rejects(associateFlow(api,other,node,'988',signal,review),/busy/);
            const elsewhere=initialFlow('/another');
            await saveFlow(api,elsewhere,signal);
            assert.deepEqual(loadFlow(api.storage,api.server,elsewhere.root),elsewhere);
            await saveFlow({...api,server:'other'},initialFlow(plan.root),signal);
            assert.equal(loadFlow(api.storage,'other',plan.root).version,1);
            assert.deepEqual(other,snapshot);assert.deepEqual(read(),snapshot);
        }finally{reply.resolve();await sending.catch(()=>{});}
        if(ambiguous){
            await assert.rejects(sending,/uncertain/);
            assert.deepEqual(read(),snapshot);
            await resetReceipt(api,other,node);
            assert.equal(flowStates(read()).get('relax').state,'ready');
        }else{
            await sending;
            assert.equal(read().receipts.relax.job,'712');
            await assert.rejects(resetReceipt(api,other,node,signal),/replaced/);
            assert.equal(read().receipts.relax.job,'712');
        }
        assert.equal(jobs.length,1);
    }
});
test('uncertain receipt survives a restart, requires reconciliation and cannot resubmit on refresh',async()=>{
    const {api,plan,jobs}=mock();api.ambiguous=true;
    await assert.rejects(submitFlow(api,plan,await prepareFlow(api,plan,['relax'],signal),signal),/uncertain/);
    const restored=loadFlow(api.storage,api.server,plan.root);
    assert.equal(flowStates(restored).get('relax').state,'uncertain');
    await assert.rejects(prepareFlow(api,restored,['relax'],signal),/blocked/);
    const node=restored.nodes[0],attemptedAt=restored.receipts.relax.at;
    const verify=()=>reviewFlowReceipt(api,restored,node,'988',signal);
    const link=review=>associateFlow(api,restored,node,'988',signal,review);
    const good={directory:'/qa/relax',submittedAt:attemptedAt+1000};
    for(const [row,issue] of [[{},'identityMissing'],[{directory:good.directory},'identityMissing'],
        [{...good,directory:'/qa/relax-other'},'identityFolder'],[{...good,submittedAt:attemptedAt+120001},'identityTime'],
        [{...good,submittedAt:attemptedAt-120001},'identityTime']]){
        api.receipt=row;
        const review=await verify();assert.equal(review.issue,issue);
        await assert.rejects(link(review),new RegExp(issue));
        assert.equal(flowStates(restored).get('relax').state,'uncertain');
    }
    api.receipt=good;
    await assert.rejects(link(),/changed/);
    const review=await verify();
    api.receipt={...good,submittedAt:attemptedAt};
    await assert.rejects(link(review),/changed/);
    assert.equal(loadFlow(api.storage,api.server,plan.root).receipts.relax.uncertain,true);
    api.receipt=good;await link(review);
    api.receipt={...good,submittedAt:attemptedAt+1000000};
    assert.equal((await checkFlow(api,restored,signal)).relax.state,'identityTime');
    await assert.rejects(prepareFlow(api,restored,['static'],signal),/blocked/);
    assert.equal(jobs.length,1);assert.equal(loadFlow(api.storage,api.server,plan.root).receipts.relax.job,'988');
});
