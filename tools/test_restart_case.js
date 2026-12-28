'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash,randomUUID}=require('node:crypto');
const suite=import('../web/structure/restart-case.mjs');
const hash=(s,kind='hex')=>createHash('sha256').update(s).digest(kind).replace(/=+$/,'');
const script='#!/bin/sh\n#SBATCH --nodes=1\n#SBATCH --ntasks=1\n#SBATCH --time=60\n#SBATCH --output=resume-%j.out\nset -eu\nsrun vasp_std\n';
const incar='IBRION = 2\nNSW = 10\n';
const files=['CONTCAR','POTCAR','INCAR','KPOINTS','generated'].map(from=>{
    const source=from==='generated'?'':'original',target=from==='INCAR'?incar:from==='generated'?script:source;
    return {from,to:from==='CONTCAR'?'POSCAR':from==='generated'?'resume.slurm':from,size:source.length,
        targetSize:target.length,sha256:source?hash(source):'',targetSha256:hash(target)};
});
const entries=files.slice(0,4).map(f=>({name:f.from,size:f.size}));
const plan={engine:'VASP',problems:[],source:'INCAR',incarSha256:hash('original'),checkpoint:'CONTCAR',mode:'relaxation',remaining:10,destination:'resume-001',path:'/fixture/resume-001'};
function fixture(reply){
    const calls=[],store=new Map();
    const api={engine:'VASP',scheduler:'slurm',job:'12345',state:'TIMEOUT',folder:'/fixture',server:'fixture',restartAllowed:true,
        name:'OUTCAR',active:()=>true,storage:{get length(){return store.size;},key:i=>[...store.keys()][i],getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
        rpc:async (action,p)=>{
            calls.push(action+':'+(p.op||'submit'));
            if(action==='submitJob'){
                assert.equal(p.__authRetry,true);assert.equal(p.path,plan.path+'/resume.slurm');assert.equal(p.flow,true);
                assert.equal(p.hash,hash(script,'base64'));assert.ok(p.restart.receipt);assert.equal(JSON.parse([...store.values()][0]).status,'uncertain');
                if(reply===undefined)throw Error('disconnected');
                return {text:reply};
            }
            assert.equal(action,'restartCase');
            if(p.op==='create'){assert.equal(p.confirmed,true);assert.ok(p.proof);assert.equal(p.__authRetry,true);}
            return {incar,script,scriptHash:hash(script,'base64'),files,path:plan.path,proof:hash('bound'),receipt:randomUUID()};
        }};
    return {api,calls,store};
}
test('only stopped Slurm VASP relaxation with explicit job detail opt-in is eligible',async()=>{
    const {restartRequest:req}=await suite,{api}=fixture();
    assert.ok(req(api,plan,1,60));
    for(const patch of [{engine:'CP2K'},{scheduler:'pbs'},{state:'RUNNING'},{state:'COMPLETED'},{local:true},{job:'1;id'},{restartAllowed:false},{active:()=>false}])
        assert.equal(req({...api,...patch},plan,1,60),undefined);
    for(const patch of [{mode:'md'},{mode:'static'},{checkpoint:'CONTCAR.bak'},{problems:['exists']},{remaining:0},
            {manual:['hdf5']},{incarSha256:null},{incarSha256:'bad'}])
        assert.equal(req(api,{...plan,...patch},1,60),undefined);
});
test('matching size cannot replace the INCAR evidence read by the user',async()=>{
    const {restartRequest:req,previewRestartCase:preview}=await suite;
    const {api,calls,store}=fixture(),rpc=api.rpc;
    api.rpc=(action,p)=>{
        assert.equal(Object.hasOwn(p,'incarSha256'),false);
        return rpc(action,p);
    };
    const previous=req(api,{...plan,incarSha256:hash('ORIGINAL')},1,60);
    await assert.rejects(preview(api,previous,entries),{restart:'incar'});
    assert.equal(store.size,0);
    assert.deepEqual(calls,['restartCase:preview']);
    const fresh=await preview(api,req(api,plan,1,60),entries);
    assert.equal(fresh.incar,incar);
});
for(const reply of ['Submitted batch job 99','Submitted batch job 99\nSubmitted batch job 98',undefined]){
    test('independent confirmations, durable receipt and no retry: '+String(reply),async()=>{
        const {previewRestartCase:preview,createRestartCase:create,submitRestartCase:submit,restartRequest:req}=await suite;
        const {api,calls,store}=fixture(reply);
        const first=await preview(api,req(api,plan,1,60),entries);
        await assert.rejects(create(first,false));assert.deepEqual(calls,['restartCase:preview']);
        const second=await create(first,true);
        await assert.rejects(create(first,true));await assert.rejects(submit(second,false));
        assert.equal(calls.length,2);
        if(reply==='Submitted batch job 99')assert.equal(await submit(second,true),'99');
        else{await assert.rejects(submit(second,true),{restart:'unknown'});assert.equal(JSON.parse([...store.values()][0]).status,'uncertain');}
        await assert.rejects(submit(second,true));assert.equal(calls.length,3);
    });
}
test('restart lineage survives reopening and requires fresh, matching identity before any relink',async()=>{
    const {previewRestartCase:preview,createRestartCase:create,submitRestartCase:submit,restartRequest:req}=await suite;
    const {restartRecords,reviewRestart,linkRestart,watchRestart}=await import('../web/structure/restart-lineage.mjs');
    const {api,calls,store}=fixture(undefined);
    const snapshot=await create(await preview(api,req(api,plan,1,60),entries),true);
    const list=()=>restartRecords(api.storage,api.server);
    assert.equal(list()[0].status,'created');
    assert.equal(list()[0].parentJob,api.job);
    assert.equal(list()[0].inputs[0].to,'POSCAR');
    assert.equal(list()[0].remaining,10);
    assert.deepEqual(restartRecords(api.storage,'another'),[]);
    assert.doesNotMatch([...store.values()][0],/vasp_std|IBRION|receipt|#!\/bin/);
    await assert.rejects(submit(snapshot,true),{restart:'unknown'});
    const row=list()[0];assert.equal(row.status,'uncertain');
    const valid={directory:plan.path,submittedAt:row.attemptAt+1000};
    let candidate=valid,observed=true,watched;
    const restored={...api,watched:rows=>{watched=rows;},rpc:async(action,p)=>{
        calls.push(action);
        if(action==='jobReceipt')return candidate;
        if(action==='jobObservation')return observed?{state:'RUNNING'}:{};
        if(action==='watchJob')return {watched:[p]};
        throw Error('Unexpected '+action);
    }};
    const check=(id='99')=>reviewRestart(restored,row,id);
    const link=review=>linkRestart(restored,row,'99',review);
    for(const [result,restart] of [[{},'unverified'],[{...valid,directory:'/fixture/other'},'directory'],
        [{...valid,submittedAt:row.attemptAt-120001},'time'],[{...valid,submittedAt:row.attemptAt+120001},'time']]){
        candidate=result;await assert.rejects(check(),{restart});
    }
    candidate=valid;
    await assert.rejects(check(api.job),{restart:'candidate'});
    await assert.rejects(link(),{restart:'changed'});
    const review=await check();candidate={...valid,submittedAt:row.attemptAt};
    await assert.rejects(link(review),{restart:'changed'});
    candidate=valid;observed=false;
    await assert.rejects(link(review),{restart:'unverified'});
    assert.equal(list()[0].status,'uncertain');
    observed=true;const linked=await link(review);
    assert.equal(linked.job,'99');assert.equal(linked.matchedAt,valid.submittedAt);
    await assert.rejects(link(review),{restart:'changed'});
    await watchRestart(restored,list()[0]);assert.equal(watched[0].id,'99');assert.equal(watched[0].watch,true);
    assert.equal(calls.filter(k=>k.startsWith('submitJob')).length,1);
});
test('accounting history does not guess unresolved, truncated, relative or parent paths',async()=>{
    const {historicalRecord}=await import('../web/structure/job-history.mjs');
    const row={job:'17',state:'TIMEOUT',work:'/work/a b',out:'/work/a b/job.out'};
    const parse=extra=>historicalRecord({source:'sacct',accounting:{...row,...extra}},'17');
    assert.deepEqual(parse({}),row);
    assert.equal(parse({job:'18'}),undefined);
    assert.equal(parse({state:'RUNNING'}),undefined);
    for(const path of ['out','/tmp/../a','/tmp//log','/tmp/%j','/tmp/log+','/tmp/a\nb','/tmp/$JOB','/tmp/*']){
        const h=parse({work:path,out:path});assert.equal(h.work,'');assert.equal(h.out,'');
    }
});
