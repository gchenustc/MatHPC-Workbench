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
// Hand fixture: 100 recorded steps of 100, but a positive CPULeft in the same row.
const atTarget='LAMMPS (29 Sep 2021)\nunits metal\nrun 100\nSetting up Verlet run ...\nStep Temp PotEng CPU CPULeft\n0 300 -102 0 0\n50 305 -103 5 5\n100 305 -103 10 2\n';
const restartError='Loop time of 10 on 1 procs for 100 steps with 4 atoms\nrun 200\nERROR: Restart failed\n';
const parse=log=>summarize('LAMMPS',{size:log.length,read:async(o,n)=>Buffer.from(log.slice(o,o+n))});
test('a reached step target is neither an ETA nor evidence of job termination',async()=>{
    const [r]=await parse(atTarget);
    assert.equal(r.ended,false);assert.equal(r.timing.reported,2);
    assert.deepEqual(estimate(r),{target:100,left:0,source:'run'});
    assert.deepEqual(estimate(r,100),{target:100,left:0,source:'manual'});
    assert.equal(estimate(r,120).eta,2);
    const [ongoing]=await parse(atTarget.replace('run 100','run 101'));
    assert.deepEqual(estimate(ongoing),{target:101,left:1,source:'run',reported:true,eta:2});
});
test('an error after the last thermo table does not turn the table itself into a failure',async()=>{
    const rows=await parse(atTarget+restartError);
    assert.equal(rows.length,1);
    const [r]=rows;
    assert.equal(r.ended,true);assert.equal(r.failed,false);assert.equal(r.step,100);
    assert.equal(r.metrics.energy.value,-103);
    assert.deepEqual(r.outside,[11]);assert.equal(r.trailingFailureLine,11);
    const recovered=await parse(atTarget+restartError+atTarget);
    assert.equal(recovered.length,2);
    assert.deepEqual(recovered[1].outside,[11]);assert.equal(recovered[1].trailingFailureLine,undefined);
    const [failed]=await parse(atTarget+'ERROR on proc 0: lost atoms\n');
    assert.equal(failed.failed,true);assert.equal(failed.failureLine,9);
    assert.equal(failed.trailingFailureLine,undefined);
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
    const calls=[];
    let log='LAMMPS (29 Sep 2021)\nunits metal\nrun 1000\nSetting up Verlet run ...\nStep Temp PotEng CPU\n0 300 -102 0\n100 305 -103 10\n200 305 -103 20\n';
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
    const originalLog=log;
    const headline=lookup('job-eta').children[1],basis=lookup('job-eta-basis');
    const unknown=locale==='en'?'No estimate':'暂不估时';
    assert.match(basis.textContent,/run 1000/);
    target.value='500';target.oninput();
    assert.match(basis.textContent,locale==='en'?/Manual target 500/:/手动目标 500/);
    await refresh();assert.equal(target.value,'500','same file and segment preserve the target');
    log+='Loop time of 20 on 1 procs for 200 steps with 4 atoms\nrun 100\nSetting up Verlet run ...\nStep Temp PotEng CPU CPULeft\n200 302 -102 0 17\n250 299 -105 5 12\n';
    await refresh();
    assert.equal(target.value,'','manual target does not carry over into the next log segment');
    assert.match(lookup('job-last-step').children[0].textContent,locale==='en'?/Log segment 2/:/日志段 2/);
    assert.match(basis.textContent,/CPULeft/);
    assert.equal(headline.textContent,locale==='en'?'12 s':'12 秒');
    log='LAMMPS (29 Sep 2021)\nunits metal\nERROR: Missing arguments\n';await refresh();
    assert.equal(headline.textContent,unknown);assert.equal(lookup('job-last-step').children[1].textContent,'—');
    assert.doesNotMatch(lookup('job-last-step').children[0].textContent,/Log segment|日志段/);
    log=atTarget;schedulerText=slurm.replace('01:00:00','00:18:01');await refresh();
    assert.equal(box.dataset.status,'unknown');
    assert.equal(lookup('job-diagnostics').dataset.phase,'running');
    assert.match(lookup('eta').textContent,locale==='en'?/Target step 100 reached/:/已达到目标步 100/);
    assert.doesNotMatch(lookup('eta').textContent,/2 s|2 秒/);
    assert.equal(lookup('job-progress').value,100);
    assert.equal(headline.textContent,unknown);assert.doesNotMatch(basis.textContent,/CPULeft/);
    log+=restartError;await refresh();
    assert.equal(lookup('job-diagnostics').dataset.log,'failed');
    assert.equal(lookup('job-diagnostics').dataset.phase,'running');
    assert.match(lookup('job-log').children[2].textContent,/L11/);
    assert.match(lookup('job-last-step').children[0].textContent,locale==='en'?/Previous table/:/前一张表/);
    assert.equal(lookup('job-last-step').children[1].textContent,100);
    assert.equal(lookup('job-progress').hidden,true);
    assert.equal(headline.textContent,unknown);assert.match(basis.textContent,locale==='en'?/current step unknown/:/当前步未知/);
    assert.equal(lookup('open-job').hidden,false);
    assert.equal(box.dataset.status,'unknown');
    log=originalLog;schedulerText='';await refresh();
    assert.equal(lookup('job-diagnostics').dataset.log,'observing');
    assert.equal(lookup('job-progress').hidden,false);
    assert.equal(box.dataset.status,'unknown');
    assert.match(lookup('job-walltime-values').textContent,locale==='en'?/Unknown/:/未知/);
    assert.equal(saved.textContent,'');
    offline=true;await refresh();assert.notEqual(box.dataset.status,'risk');
    offline=false;state='COMPLETED';await refresh();assert.ok(box.hidden);
});
