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
const plan={engine:'VASP',problems:[],source:'INCAR',checkpoint:'CONTCAR',mode:'relaxation',remaining:10,destination:'resume-001',path:'/fixture/resume-001'};
function fixture(reply){
    const calls=[],store=new Map();
    const api={engine:'VASP',scheduler:'slurm',job:'12345',state:'TIMEOUT',folder:'/fixture',server:'fixture',restartAllowed:true,
        name:'OUTCAR',active:()=>true,storage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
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
    for(const patch of [{mode:'md'},{mode:'static'},{checkpoint:'CONTCAR.bak'},{problems:['exists']},{remaining:0}])
        assert.equal(req(api,{...plan,...patch},1,60),undefined);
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
