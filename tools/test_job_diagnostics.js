'use strict';
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let observeJob,diagnosticText,jobPhase,readIssue,mountJobProgress,summarizeCalculation;
before(async()=>{
    ({observeJob,diagnosticText,jobPhase,readIssue}=await import('../web/structure/job-diagnostics.mjs'));
    ({mountJobProgress}=await import('../web/structure/job-progress.mjs'));
    ({summarizeCalculation}=await import('../web/structure/calculation-summary.mjs'));
});
const now=1800000000000;
const job={start:now-7200000,work:'/demo',out:'/demo/log.lammps',state:'RUNNING'};
const record={engine:'LAMMPS',path:job.out,segment:1,mode:'md',step:100,firstStep:0,count:2,
    mtime:now/1000-3600,size:1024,signature:'a',age:'possible'};
const sample=(seconds,previous,patch={},options={})=>observeJob(job,{...record,...patch},
    {now:now+seconds*1000,schedulerAt:now+seconds*1000,previous,...options});
const en=d=>diagnosticText((zh,english)=>english,d,String);

test('scheduler states and log markers remain independent',()=>{
    for (const code of ['Q','H','W','PENDING','CONFIGURING','REQUEUED']) {
        assert.equal(jobPhase(code),'waiting');
        assert.equal(observeJob({state:code},{...record,failed:true},{now}).kind,'waiting');
    }
    for (const code of ['COMPLETED','FAILED','CANCELLED','TIMEOUT','NODE_FAIL','OUT_OF_MEMORY','C','F'])
        assert.equal(jobPhase(code),'terminal');
    for (const code of ['COMPLETING','SUSPENDED','E','S',undefined]) assert.equal(jobPhase(code),'other');
    assert.equal(observeJob({state:'COMPLETED'},record,{now,schedulerAt:now}).kind,'snapshot');
    assert.equal(sample(0,null,{failed:true,ended:true}).kind,'failed');
    assert.equal(sample(0,null,{ended:true}).kind,'ended');
    assert.equal(en(sample(0,null,{ended:true})).label,'Run end marker');
    for (const engine of ['CP2K','VASP']) assert.equal(en(sample(0,null,{engine,ended:true})).label,'Program end marker');
    assert.equal(sample(0,null,{age:'older',failed:true}).kind,'older');
    assert.equal(sample(0,null,{outside:[4]}).kind,'conflict');
    for (const patch of [{count:0,failed:true},{evaluations:true},{segment:0},{segment:undefined}])
        assert.equal(sample(0,null,patch).segment,undefined);
    assert.equal(sample(0,null,{evaluations:true}).step,undefined);
    assert.equal(sample(0,null,{}, {schedulerAt:undefined}).kind,'snapshot');
});
test('actual step or VASP electronic cycle advance, not a file write or elapsed wall time',()=>{
    const first=sample(0);
    assert.equal(first.kind,'observing');
    for (const patch of [{mtime:record.mtime+1},{size:1200},{signature:'b'}])
        assert.equal(sample(3000,first,patch).kind,'changed');
    const next=sample(20,first,{step:200,count:3,size:1200});
    assert.equal(next.kind,'advancing');
    assert.match(en(next).detail,/100 → 200/);
    const electronic={engine:'VASP',pending:{step:101,cycles:3}};
    const pending=sample(0,null,electronic);
    const cycle=sample(40,pending,{...electronic,pending:{step:101,cycles:4}});
    assert.equal(cycle.kind,'advancing');
    assert.match(en(cycle).detail,/SCF 3 → 4/);
    assert.match(en(sample(50,cycle,{engine:'VASP',step:101})).detail,/100 → 101/);
});
test('changed source, segment, restart, truncation, counter rollback and clock rollback reset the baseline',()=>{
    const first=sample(0);
    for (const patch of [{path:'/other'}, {segment:2},{engine:'CP2K'},{firstStep:1},{size:10},
        {mtime:record.mtime-1},{step:0},{count:1}])
        assert.equal(sample(1000,first,patch).kind,'observing');
    assert.equal(sample(-1,first).kind,'observing');
    assert.equal(observeJob({...job,start:job.start+1000},record,{now:now+600000,schedulerAt:now+600000,previous:first}).kind,'observing');
});
test('possible stall requires three consistent samples, a scheduler recheck and a verified time relationship',()=>{
    const first=sample(0),second=sample(300,first);
    assert.equal(sample(900,first).kind,'unchanged');
    assert.equal(sample(599,second).kind,'unchanged');
    assert.equal(sample(650,second,{}, {schedulerAt:now}).kind,'unchanged');
    const cached=sample(600,second,{}, {cached:true});
    assert.equal(cached.kind,'stalled');
    assert.equal(cached.readAt,second.readAt);
    assert.equal(cached.now,now+600000);
    assert.match(en(cached).detail,/3 samples/);
    assert.equal(sample(930,cached,{step:200,size:1200}).kind,'advancing');
    const slow={timing:{seconds:5}};
    assert.equal(sample(1800,second,slow).kind,'unchanged');
    assert.equal(sample(2000,second,slow).threshold,2000);
    for (const patch of [{age:'unknown'},{mtime:undefined},{step:undefined,count:0},{size:0}]) {
        const a=sample(0,null,patch),b=sample(300,a,patch);
        assert.notEqual(sample(5000,b,patch).kind,'stalled');
    }
});
test('password prompts, transport failures and file permission errors have different remedies',()=>{
    for (const message of ['NEED_PASSWORD','认证失败。','Auth fail','已取消输入密码','密码不正确，请重试'])
        assert.equal(readIssue(Error(message)),'auth');
    for (const message of ['SFTP 连接已中断。','Connection reset','连接超时。','Failed to fetch'])
        assert.equal(readIssue(Error(message)),'disconnected');
    for (const message of ['Permission denied','文件不存在','当前账号没有访问该目录或文件的权限。'])
        assert.equal(readIssue(Error(message)),'unavailable');
});

// Mount the production UI with in-memory elements, a real LAMMPS summary,
// and a strictly read-only synthetic RPC. No DOM packages or server required.
test('job detail uses existing reads only and keeps historical evidence distinct after disconnect',async t=>{
    let clock=now,state='PENDING',issue='',timer,mtime=now/1000,cancelState;
    t.mock.method(Date,'now',()=>clock);
    const win={rdtLocale:{language:'en'},Option:class {},setTimeout:fn=>(timer=fn),clearTimeout:()=>{timer=undefined;}};
    const createElement=()=>({children:[],dataset:{},value:'',validity:{},classList:{toggle(){}},setAttribute(){},
        append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;}});
    const root=Object.assign(createElement(),{ownerDocument:{defaultView:win,createElement}});
    const lookup=(key,node=root)=>node.dataset?.rs===key ? node : node.children?.map(n=>lookup(key,n)).find(Boolean);
    const calls=[],settle=()=>new Promise(resolve=>setImmediate(resolve));
    let log='LAMMPS (29 Sep 2021)\nunits metal\nrun 1000\nSetting up Verlet run ...\nStep Temp PotEng CPU\n0 300 -102 0\n100 305 -103 10\n';
    const dispose=mountJobProgress(root,{
        server:'demo',scheduler:'slurm',jobId:'42',initial:{...job,state},join:(d,f)=>d+'/'+f,
        onCancelState:listener=>{cancelState=listener;},
        refresh:async()=>{if (issue) throw Error(issue);return {...job,state};},
        rpc:async(action,args)=>{
            calls.push(action);
            if (action==='list') return {entries:[{name:'log.lammps',size:log.length,modified:mtime*1000}]};
            if (action==='structureStat') return {source:'demo',size:log.length,mtime};
            if (action==='structureChunk') return {bytes:new TextEncoder().encode(log.slice(args.offset,args.offset+args.length))};
            if (action==='structureClose') return {};
            throw Error('Unexpected action: '+action);
        },
        structureWorker:({read})=>({stop(){},request:async(_,params)=>({
            runs:await summarizeCalculation(params.engine,{size:params.size,read:async(o,n)=>new Uint8Array(await read(o,n))}),signature:String(log.length)
        })})
    });
    t.after(dispose);
    const status=lookup('job-diagnostics').dataset;
    const refresh=()=>lookup('refresh-job').onclick();
    const basis=lookup('job-eta-basis'),headline=lookup('job-eta').children[1];
    assert.deepEqual(lookup('job-diagnostics').children.map(n=>n.dataset.rs),['job-scheduler','job-log','job-eta']);
    assert.equal(status.phase,'waiting');assert.deepEqual(calls,[]);
    assert.equal(headline.textContent,'No estimate');assert.match(basis.textContent,/Waiting/);
    state='RUNNING';await refresh();
    assert.equal(status.log,'observing');
    assert.match(lookup('job-source').textContent,/\/demo\/log\.lammps/);
    assert.equal(lookup('job-last-step').children[1].textContent,100);
    assert.match(lookup('job-last-step',lookup('job-log')).children[0].textContent,/Last recorded step.*Log segment 1/);
    // Hand check: (1000 − 100) × (10 / 100) = 90 s, not the scheduler budget.
    assert.equal(headline.textContent,'1 min 30 s');
    assert.match(basis.textContent,/run 1000.*median 0\.1 s\/step/);
    assert.equal(timer,undefined);
    assert.deepEqual(calls,['list','structureStat','structureChunk','structureClose']);
    for (const pending of [true,false]) {
        cancelState(pending);
        assert.equal(status.phase,'unavailable');
        assert.equal(lookup('refresh-job').disabled,pending);
        assert.match(lookup('job-last-step').children[0].textContent,/Previous step/);
        assert.equal(headline.textContent,'No estimate');
        assert.equal(lookup('job-progress').hidden,true);
    }
    clock+=15000;mtime+=15;log+='200 304 -101 20\n';await refresh();
    assert.equal(headline.textContent,'1 min 20 s');
    assert.equal(status.log,'advancing');
    const follow=lookup('follow');
    follow.checked=true;follow.onchange();
    const before=calls.length;
    clock+=30000;timer();await settle();
    assert.equal(status.log,'unchanged');assert.deepEqual(calls.slice(before),['list']);
    assert.match(lookup('job-source').textContent,/Metadata checked/);
    clock+=600000;timer();await settle();
    assert.equal(status.log,'stalled');assert.match(lookup('eta').textContent,/paused/);
    assert.equal(headline.textContent,'No estimate');assert.match(basis.textContent,/paused/);
    issue='NEED_PASSWORD';await refresh();
    assert.equal(status.phase,'unavailable');assert.equal(status.log,'auth');
    assert.match(lookup('job-source').textContent,/Last read/);
    assert.match(lookup('job-last-step').children[0].textContent,/Previous step.*Log segment 1/);
    assert.equal(headline.textContent,'No estimate');assert.match(basis.textContent,/unconfirmed/);
    assert.equal(follow.checked,false);assert.equal(timer,undefined);
    issue='';state='COMPLETED';await refresh();
    assert.equal(status.phase,'terminal');assert.equal(status.log,'snapshot');
    assert.equal(follow.disabled,true);
    state='Q';await refresh();
    assert.equal(status.phase,'waiting');assert.equal(lookup('job-source').textContent,'');
});
