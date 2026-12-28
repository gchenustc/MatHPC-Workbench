// No real shell inputs or scheduler operations. Mock the transport at the UI boundary.
module.exports=async({cdp,wait,click,nav,assert,f})=>{
    const q=JSON.stringify,el=selector=>'document.querySelector('+q(selector)+')';
    const read=expr=>cdp.eval(expr);
    await nav('终端');await wait('existing terminal','activeTerminal.ready && !activeTerminal.connecting && !!document.getElementById("termCwd")');
    await read('window.originalRpc=rpc;window.originalConfirm=window.confirm;window.pasteReads=0;window.startedCwd="";');
    try{
        await read('termStopPolling(); activeTerminal.read || Promise.resolve()');
        await read('activeTerminal.cwdRead || Promise.resolve()');
        await read("activeTerminal.lastCwd='/home/test';activeTerminal.typeBuf='';window.fakeDir='';rpc=async(act,params,...rest)=>{if(act==='ptySetCwd'){fakeDir=params.cwd;return {cwd:params.cwd,reported:false}}return originalRpc(act,params,...rest)}");
        await read('activeTerminal.trackTyped('+q("cd -- 'path with spaces'\r")+')');
        assert.equal(await read(el('#termCwd')+'.value'),'/home/test/path with spaces');
        assert.equal(await read(el('#termCwdKind')+'.hidden'),false);
        await read('activeTerminal.trackTyped('+q('cd -\r')+')');
        assert.equal(await read('fakeDir'),'');
        await read('activeTerminal.trackTyped('+q('cd "$DEST"\r')+')');
        assert.equal(await read('fakeDir'),'');
        await read('activeTerminal.trackTyped('+q('cd /tmp && pwd\r')+')');
        assert.equal(await read('fakeDir'),'');
        await read('activeTerminal.trackTyped('+q('some-unrelated-input')+')');
        assert.equal(await read('activeTerminal.typeBuf'),null);
        await read('activeTerminal.trackTyped('+q('\u0003cd /data/path\r')+')');
        assert.equal(await read('fakeDir'),'/data/path');
        await read("rpc=async(act,...a)=>{if(act==='ptyRead')throw Error('synthetic interruption');return originalRpc(act,...a)};activeTerminal.startPolling()");
        await wait('disrupted connection exits polling','activeTerminal.readFailures>=3 && !activeTerminal.timer && !activeTerminal.ready');
        assert.ok(await read(el('#termPasteBtn')+'.disabled && !'+el('#termReconnect')+'.hidden'));
        await read('rpc=originalRpc');
        await click('#termReconnect');await wait('terminal restored','activeTerminal.ready && !activeTerminal.connecting');
        await click('#termClose');await wait('manual disconnect','!activeTerminal.ready && activeTerminal.paused');
        const count=f.calls.filter(row=>row.action==='ptyOpen').length;
        await nav('作业');await nav('终端');
        assert.equal(await read('activeTerminal.connecting || activeTerminal.ready'),false);
        assert.equal(f.calls.filter(row=>row.action==='ptyOpen').length,count);
        await nav('作业');
        console.log('PASS terminal unknown cwd, candidate path tag, bounded input, repeated errors, reconnect, deliberate disconnect');
        const run=async rows=>{
            await read('window.jobSamples='+q(rows.join('\n'))+';rpc=async(act,...args)=>act==="jobs"?{text:jobSamples}:originalRpc(act,...args)');
            await click('#loadJobs');await wait('test queue fetched','!'+el('#jobsResult')+'.hasAttribute("aria-busy")');
        };
        const jobs=['11|P|PENDING|cpu|7||96|00:00|N/A','21|R|RUNNING|cpu|1|n1|8|00:30:00|N/A',
            '22|C|CANCELLED|cpu|2|n[2-3]|64|00:20:00|N/A','23|paused|SUSPENDED|cpu|2|n4|48|00:14:33|N/A'];
        await run([...jobs,'cluster notice']);
        assert.match(await read(el('#jobsSummary')+'.textContent'),/1 节点 · 8 核 · 核时合计 4/);
        assert.match(await read(el('.rdt-scheduler-notes')+'.textContent'),/cluster notice/);
        await run(Array.from({length:265},(_,i)=>jobs[1].replace('21|',(i+1)+'|')));
        assert.equal(await read('document.querySelectorAll("#jobsResult .card").length'),100);
        await click('.rdt-jobs-more');await click('.rdt-jobs-more');
        assert.equal(await read('document.querySelectorAll("#jobsResult .card").length'),265);
        assert.match(await read(el('#jobsSummary')+'.textContent'),/265 节点 · 2120 核 · 核时合计 1060/);
        await read("rpc=async act=>{throw Error('synthetic offline')}");
        await click('#historyJobs');
        assert.equal(await read(el('#jobsSummary')+'.textContent'),'');
        assert.equal(await read(el('#jobsResult')+'.textContent'),'synthetic offline');
        await run(['not a queue row']);
        assert.equal(await read(el('.rdt-scheduler-notes')+'.open'),true);
        // Same job ID on two servers. A late reply must be tied to the query
        // that created the button, not just the page or current server ID.
        const first=await read(el('#jobServer')+'.value');
        await read(`(()=>{
            const select=document.querySelector('#jobServer');
            select.add(new Option('Other fixture','other-fixture'));
            rpc=async(action,args,...rest)=>{
                const name=args?.server==='other-fixture'?'queue-B':'queue-A';
                if(action==='jobs'&&args.scheduler==='pbs')return {text:'21 phase user 00:02:00 R hi'};
                if(action==='jobs')return {text:'21|'+name+'|RUNNING|cpu|1|n1|8|00:30:00|N/A'};
                if(action==='jobHistory')return {text:'21|history|COMPLETED|0:0|00:30:00|cpu|1|8|n1|00:00:00'};
                if(action==='jobDetail')return new Promise((resolve,reject)=>{
                    const text=args.scheduler==='pbs'?'Job Id: 21\\n    job_state = R\\n':'JobId=21 JobName='+name+' JobState=RUNNING';
                    window.releaseDetail=fail=>fail?reject(Error('fixture detail error')):resolve({text});
                });
                return originalRpc(action,args,...rest);
            };
        })()`);
        const choose=(sel,value)=>read(`(()=>{const box=${el(sel)};box.value=${q(value)};box.dispatchEvent(new Event('change'));})()`);
        const fetchRows=async(key='#loadJobs')=>{
            await click(key);await wait('mock row displayed',el('#jobsResult .card button')+'?.isConnected');
        };
        const hold=async()=>{
            await click('#jobsResult .card button');await wait('held detail','!!window.releaseDetail');
        };
        const stale=async(fail=false)=>{
            await read('releaseDetail('+q(fail)+');delete window.releaseDetail;');
            await wait('obsolete query finished','!busyCount');
            assert.equal(await read('!!'+el('#jobActions')),false);
            assert.doesNotMatch(await read(el('#messages')+'.textContent'),/fixture detail error/);
        };
        await fetchRows();await hold();await choose('#jobServer','other-fixture');await fetchRows();
        assert.match(await read(el('#jobsResult')+'.textContent'),/queue-B/);
        await stale();
        await hold();await read('releaseDetail(false);delete window.releaseDetail;');
        await wait('matching B detail',el('#jobRaw')+'?.textContent.includes("queue-B")');
        await click('#closeSheet');
        await hold();await choose('#scheduler','pbs');await fetchRows();await stale();
        await hold();await read('releaseDetail(false);delete window.releaseDetail;');
        await wait('matching PBS detail',el('#jobRaw')+'?.textContent.includes("job_state = R")');
        await choose('#scheduler','slurm');
        assert.equal(await read('!!'+el('#jobActions')),false);
        await fetchRows();await hold();await choose('#jobServer',first);await choose('#jobServer','other-fixture');await stale();
        await fetchRows();await hold();await fetchRows('#historyJobs');await stale();
        await hold();await fetchRows();await stale(true);
        await hold();await fetchRows();await stale();
        await hold();await read('releaseDetail(true);delete window.releaseDetail;');
        await wait('current failure remains visible',el('#messages')+'.textContent.includes("fixture detail error")');
        await choose('#jobServer',first);await read(el('#jobServer')+'.lastElementChild.remove()');
        console.log('PASS obsolete job details and errors ignored after switching servers, schedulers or current/history queries');
        await run([jobs[0]]);
        await read("rpc=async(act,...args)=>act==='jobDetail'?{text:'JobId=11 JobState=COMPLETED'}:originalRpc(act,...args)");
        await click('#jobsResult button');await wait('ended job info',el('#jobActions')+'?.isConnected');
        assert.equal(await read('!!'+el('#jobActions button.danger')),false);
        await click('#closeSheet');
        await read("window.confirm=()=>true;rpc=async(act,...args)=>{if(act==='jobDetail')return {text:'JobId=11 JobState=RUNNING'};if(act==='jobCancel')return new Promise(resolve=>window.releaseCancel=resolve);return originalRpc(act,...args)}");
        await click('#jobsResult button');await wait('active job info',el('#jobActions .danger')+'?.isConnected');
        await click('#jobActions .danger');await wait('cancellation held','!!window.releaseCancel');
        assert.equal(await read(el('#jobActions .danger')+'.disabled'),true);
        await click('#closeSheet');
        await read('sheet("<div id=otherDialog></div>");releaseCancel({})');
        await wait('mock cancellation settles','!busyCount');
        assert.ok(await read('!!'+el('#otherDialog')));
        await click('#closeSheet');
        await read("document.querySelector('#scheduler').value='pbs'");
        await run(['11.test user batch phase 10 2 12 4gb 12:00 R 01:40']);
        assert.match(await read(el('#jobsResult')+'.textContent'),/phase.*R.*batch.*01:40/s);
        await read("rdtLocale.setLanguage('en')");
        await wait('PBS labels in English','!/[一-鿿]/.test('+el('#jobsResult')+'.innerText)');
        await read("rdtLocale.setLanguage('zh-CN')");
        console.log('PASS Slurm totals and rendering batches, unreadable queue and stale data feedback, cancel state guard and PBS extended layout');
    }finally{
        await read('rpc=originalRpc;window.confirm=originalConfirm');
    }
};
