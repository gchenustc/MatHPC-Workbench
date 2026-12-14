'use strict';
// In-memory scheduler replies, directory metadata and logs; no live server.
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let budget,check,mount,summarize,estimate;
before(async()=>{
    ({schedulerBudget:budget,walltimeAssessment:check}=await import('../web/structure/job-walltime.mjs'));
    ({mountJobProgress:mount}=await import('../web/structure/job-progress.mjs'));
    ({summarizeCalculation:summarize,estimateProgress:estimate}=await import('../web/structure/calculation-summary.mjs'));
});
const slurm='JobId=42 JobName=sample JobState=RUNNING RunTime=00:18:00 TimeLimit=01:00:00 StartTime=unknown';
const pbs='Job Id: 42.demo\r\n    job_state = R\r\n    Resource_List.walltime = 01:00:00\r\n    resources_used.walltime = 00:18:00\r\n    resources_used.cput = 90:00:00\r\n';
const clock=1800000000000, remote=clock-7*3600*1000;
const job={work:'/demo',out:'/demo/log.lammps',start:remote-1080000,state:'RUNNING',schedulerText:slurm};
const run={engine:'LAMMPS',folder:'/demo',path:job.out,name:'log.lammps',age:'possible',step:100,firstStep:0,count:11,
    mode:'md',mtime:remote/1000,timing:{seconds:5,samples:8,target:1000,source:'run'}};
const obs={kind:'observing',path:job.out};
const checkpoint={name:'restart.50',size:384,modified:remote-60000};
function assess(opts={}) {
    return check({job,run,observation:obs,scheduler:'slurm',jobId:'42',now:clock,schedulerAt:clock,
        estimate:estimate(opts.run || run),listing:{entries:[checkpoint]},...opts});
}
test('Slurm day clock and long PBS hours; CPU time cannot stand in for wall time',()=>{
    const common={limit:3600,used:1080,left:2520};
    assert.deepEqual(budget('slurm',slurm,'42'),common);
    assert.deepEqual(budget('pbs',pbs,'42.demo'),common);
    assert.equal(budget('pbs',pbs.replace('01:00:00','100:00:00'),'42').left,358920);
    assert.equal(budget('slurm',slurm.replace('01:00:00','2-01:00:00')).limit,176400);
    assert.equal(budget('pbs',pbs.replace('resources_used.walltime','resources_used.cput')),undefined);
    assert.deepEqual(budget('slurm',slurm.replace('01:00:00','UNLIMITED')),{unlimited:true});
});
test('unknown, duplicate or malformed fields, foreign jobs and multi-job output fail closed',()=>{
    for(const text of [undefined,'',slurm+ ' TimeLimit=01:00:00',slurm+'\n'+slurm,
        ...['01:60:00','1-24:01:00','0','01:00','00:00:00','N/A','-00:10:00','01:00:00junk'].map(v=>slurm.replace('01:00:00',v))])
        assert.equal(budget('slurm',text,'42'),undefined);
    assert.equal(budget('slurm',slurm,'43'),undefined);
    assert.equal(budget('pbs',pbs,'43'),undefined);
    assert.equal(budget('pbs',pbs+pbs),undefined);
    assert.equal(budget('pbs',pbs.replace('01:00:00','2-00:00:00')),undefined);
    assert.equal(budget('other',slurm),undefined);
    assert.equal(budget('slurm',slurm+' ArrayJobId=39 ArrayTaskId=1','39_1').left,2520);
});
test('a direct, independent comparison for Slurm and PBS, including a manual log target',()=>{
    const result=assess();
    assert.equal(result.status,'risk');
    assert.equal(result.budget.left,42*60);assert.equal(result.eta,75*60);assert.equal(result.extra,33*60);
    assert.deepEqual(result.checkpoint,checkpoint);assert.equal(result.checkpoint.step,undefined);
    const other=assess({scheduler:'pbs',job:{...job,state:'R',schedulerText:pbs}});
    assert.deepEqual(other,result);
    for (const target of [500,604])assert.equal(assess({estimate:estimate(run,target)}).status,'within');
    assert.equal(assess({estimate:estimate(run,1)}).status,'unknown');
    assert.equal(assess({job:{...job,schedulerText:slurm.replace('01:00:00','UNLIMITED')}}).status,'unlimited');
    assert.equal(assess({job:{...job,schedulerText:slurm.replace('01:00:00','00:18:00')}}).budget.left,0);
});
test('CPULeft can supply independent log evidence without per-step samples',()=>{
    const report={...run,timing:{reported:5000}};
    assert.equal(assess({run:report}).status,'risk');
    assert.equal(assess({run:{...report,engine:'VASP'}}).status,'unknown');
});
test('no warning for ended, queued, suspended or unverified calculation progress',()=>{
    for(const state of ['Q','PENDING','SUSPENDED','COMPLETING','TIMEOUT','FAILED','CANCELLED','COMPLETED','?'])
        assert.equal(assess({job:{...job,state}}).status,'inactive');
    for(const patch of [{age:'unknown'},{age:'older'},{mtime:(remote-5000000)/1000},{failed:true},{partial:true},{ended:true},
        {mode:'static'},{mode:'relaxation'},{mode:'GEO_OPT'},{evaluations:true},{conflictingHeader:true},{outside:[1]},
        {timing:{...run.timing,samples:1}},{timing:{...run.timing,conflict:true}},{timing:{...run.timing,target:null}}])
        assert.equal(assess({run:{...run,...patch}}).status,'unknown',JSON.stringify(patch));
    for(const patch of [{kind:'stalled'}, {kind:'disconnected'}, {kind:'failed'}, {path:'/old/output'}, {historical:true}])
        assert.equal(assess({observation:{...obs,...patch}}).status,'unknown');
    for(const patch of [{now:clock+91000},{schedulerAt:null},{schedulerAt:clock+1},{job:{...job,start:undefined}},
        {job:{...job,schedulerText:''}},{run:{...run,mtime:remote/1000-610}},
        {run:{...run,mtime:remote/1000-10},estimate:estimate(run,605)}])
        assert.equal(assess(patch).status,'unknown');
});
test('work-folder metadata may suggest one file but never a saved step or a complete restart',()=>{
    const one=list=>assess({listing:{entries:list}}).checkpoint;
    const old={...checkpoint,name:'restart.10',modified:checkpoint.modified-60000};
    assert.deepEqual(one([old,checkpoint]),checkpoint);
    assert.equal(one([old,{...checkpoint,modified:old.modified}]),undefined);
    for(const patch of [{size:0},{dir:true},{link:true},{modified:job.start-1000},{modified:remote+5000},{name:'restart.log'},{name:'restart.10.gz'}])
        assert.equal(one([{...checkpoint,...patch}]),undefined);
    assert.equal(assess({listing:{entries:[checkpoint],truncated:true}}).checkpoint,undefined);
    assert.equal(assess({run:{...run,folder:'/different'}}).checkpoint,undefined);
    const f=(engine,name)=>assess({run:{...run,engine,project:'water'},listing:{entries:[{...checkpoint,name}]}}).checkpoint;
    assert.equal(f('VASP','CONTCAR').name,'CONTCAR');
    assert.equal(f('VASP','CONTCAR.old'),undefined);
    assert.equal(f('CP2K','other-1.restart'),undefined);
    assert.equal(f('CP2K','water-1.restart').name,'water-1.restart');
});
for (const locale of ['zh-CN','en']) test('job details render risk and clear it without extra RPCs: '+locale,async t=>{
    t.mock.method(Date,'now',()=>clock);
    let state='PENDING',schedulerText=slurm.replace('01:00:00','00:19:00'),offline=false;
    const win={rdtLocale:{language:locale},Option:class {},clearTimeout(){}};
    const createElement=()=>({children:[],dataset:{},classList:{toggle(){}},setAttribute(){},value:'',validity:{},
        append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;}});
    const root=Object.assign(createElement(),{ownerDocument:{defaultView:win,createElement}});
    const lookup=(key,node=root)=>node.dataset?.rs===key?node:node.children?.map(n=>lookup(key,n)).find(Boolean);
    const calls=[],log='LAMMPS (29 Sep 2021)\nunits metal\nrun 1000\nSetting up Verlet run ...\nStep Temp PotEng CPU\n0 300 -102 0\n100 305 -103 10\n200 305 -103 20\n';
    const dispose=mount(root,{server:'demo',scheduler:'slurm',jobId:'42',initial:{...job,state},join:(d,f)=>d+'/'+f,
        refresh:async()=>{if(offline)throw Error('socket closed');return {...job,state,schedulerText};},
        rpc:async(action,args)=>{
            calls.push(action);
            if(action==='list')return {entries:[{name:run.name,size:log.length,modified:remote},checkpoint]};
            if(action==='structureStat')return {source:'fixture',size:log.length,mtime:remote/1000};
            if(action==='structureChunk')return {bytes:new TextEncoder().encode(log.slice(args.offset,args.offset+args.length))};
            if(action==='structureClose')return {};
            throw Error('Unexpected RPC '+action);
        },
        structureWorker:({read})=>({stop(){},request:async(_,params)=>({
            runs:await summarize(params.engine,{size:params.size,read:async(o,n)=>new Uint8Array(await read(o,n))}),signature:'fixture'
        })})
    });
    t.after(dispose);
    const box=lookup('job-walltime'),risk=lookup('job-walltime-risk'),saved=lookup('job-walltime-checkpoint');
    assert.ok(box.hidden);assert.deepEqual(calls,[]);
    const refresh=()=>lookup('refresh-job').onclick();
    state='RUNNING';await refresh();
    assert.deepEqual(calls,['list','structureStat','structureChunk','structureClose']);
    assert.equal(box.dataset.status,'risk');assert.equal(box.hidden,false);
    assert.match(risk.textContent,locale==='en'?/Wall-time risk:.*20 s/:/超时风险.*20 秒/);
    assert.match(saved.textContent,/restart\.50/);
    const target=lookup('target');target.value='300';target.oninput();
    assert.equal(box.dataset.status,'within');assert.equal(saved.textContent,'');
    assert.equal(calls.length,4);
    target.value='';target.oninput();assert.equal(box.dataset.status,'risk');
    schedulerText='';await refresh();
    assert.equal(box.dataset.status,'unknown');
    assert.match(lookup('job-walltime-values').textContent,locale==='en'?/Unknown/:/未知/);
    assert.equal(saved.textContent,'');
    offline=true;await refresh();assert.notEqual(box.dataset.status,'risk');
    offline=false;state='COMPLETED';await refresh();assert.ok(box.hidden);
});
