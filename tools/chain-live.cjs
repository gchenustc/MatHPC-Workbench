'use strict';
module.exports=async ctx=>{
    const {exec,cdp,assert,wait,click,seen,no,fit,lang,field,press,screenshot,sid,settle}=ctx;
    const log=['vasp.5.4.4','VRHFIN =N: s2p3','TITEL = PAW_PBE N 08Apr2002','GGA = PE',
        'ions per type = 2','NIONS = 2 NSW = 0 NELM = 80 ISIF = 3 ISPIN = 1 ENCUT = 600 PSTRESS = 10',
        'volume of cell : 12','--- Iteration 1( 1) ---','aborting loop because EDIFF is reached',
        'external pressure = 0.35 kB Pullay stress = 10.00 kB','direct lattice vectors reciprocal lattice vectors',
        '3 0 0 0 0 0','0 3 0 0 0 0','0 0 3 0 0 0','POSITION   TOTAL-FORCE (eV/Angst)','------',
        '0 0 0  0 0 0','1.1 0 0  0 0 0','------','FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)','free energy TOTEN = -10.0 eV',
        'energy without entropy= -10.0 energy(sigma->0) = -10.0','LOOP+: cpu time 1','General timing and accounting informations for this job:',''].join('\n');
    await exec((sid)=>{
        window.runQA={jobs:[],outputs:{},notice:[],options:{}};
        const qa=window.runQA;
        Object.assign(window.rdtNative,{
            configureWatches:async options=>qa.options=options,announceJobs:async a=>qa.notice.push(a),testJobNotice:async()=>true
        });
        const prev=rpc;
        rpc=async(action,data,...rest)=>{
            if(action==='list'&&data.path.startsWith('/flow/')){
                const dir=data.path;
                const files={'run.sh':'#!/bin/bash\n#SBATCH --nodes=2\n#SBATCH --time=02:00:00\n# Dry fixture\n','INCAR':'NIONS=2','POTCAR':'synthetic',...qa.outputs[dir]};
                qa.files=files;
                return {path:dir,entries:Object.entries(files).map(([name,v])=>({name,size:v.length,modified:5000}))};
            }
            if(action==='editorRead')return {text:qa.files['run.sh'],hash:'mock-script-hash'};
            if(action==='structureStat')return {size:qa.files[basename(data.path)].length,mtime:5,source:'fake'};
            if(action==='structureChunk')return {bytes:new TextEncoder().encode(qa.files[basename(data.path)].slice(data.offset,data.offset+data.length))};
            if(action==='structureClose')return {};
            if(action==='submitJob'){
                qa.jobs.push(data);
                if(qa.jobs.length===1)await new Promise(resolve=>qa.releaseSubmit=resolve);
                return {text:'Submitted batch job '+(1140+qa.jobs.length)};
            }
            if(action==='jobDetail'){
                if(qa.disconnect)throw Error('Connection reset');
                return {text:'JobId=1141 JobState=RUNNING NumCPUs=8'};
            }
            if(action==='jobReceipt'){
                if(qa.delayReceipt)await new Promise(resolve=>qa.releaseReceipt=resolve);
                return qa.identity||{};
            }
            if(action==='jobObservation'){
                if(qa.holdCheck){
                    await new Promise(resolve=>qa.releaseCheck=resolve);
                    throw Error('obsolete preflight');
                }
                return {outcome:'completed',state:'COMPLETED',exit:'0:0',source:'sacct'};
            }
            if(action==='watchJob')return {watched:[data]};
            if(action==='jobNotifications'||action==='backgroundJobs')return {...db,[action]:data.enabled};
            if(action==='pollWatches')return {watched:db.watched,alerts:[{id:'1141',scheduler:'slurm',outcome:'completed'}]};
            return prev(action,data,...rest);
        };
        db.connectedId=sid;serverId=sid;path='/flow';jobsPage();
    },sid);
    const tap=k=>press('flow-'+k);
    // Exercise the retained implementation directly. No job or file button is exposed.
    const openPlan=async()=>{
        assert.equal(await exec(()=>!!document.getElementById('jobFlow')),false);
        await exec(()=>openWorkflow(serverId,path,document.getElementById('scheduler').value).then(()=>true));
    };
    const state=k=>exec(id=>document.querySelector('[data-rs=flow-step-'+id+']').closest('.fw-item').dataset.state,k);
    try{
        await openPlan();await seen('.sc-flow');
        await field('flow-need-dos',true);assert.equal(await exec(()=>document.querySelector('[data-rs=flow-preview]').disabled),true);
        await field('flow-need-dos',false);await field('flow-gate','scf');
        await field('flow-tick-relax',true);await fit('.sc-flow');await screenshot('flow-plan-zh','.sc-flow',true);
        await tap('preview');await seen('.sc-flow-review');
        assert.equal(await exec(()=>document.querySelector('[data-rs=flow-submit]').disabled),true);
        await fit('.sc-flow-review');await screenshot('flow-review-zh','.sc-flow-review',true);
        await field('flow-consent',true);await tap('submit');
        // A second workflow view shares the same origin and localStorage.
        // Saving, linking, resetting and preview's implicit save must not
        // advance its version while the first submission is awaiting a reply.
        await wait('mock submission held','!!runQA.releaseSubmit');
        const pendingRecord=await exec(async sid=>{
            const {showFlow}=await import('./structure/flow-view.mjs');
            const frame=document.createElement('iframe');document.body.append(frame);
            const key='mathpc.flow.1:'+JSON.stringify([sid,'/flow']);
            const storage=frame.contentWindow.localStorage;
            const raw=storage.getItem(key),receipt=JSON.parse(raw).receipts.relax;
            runQA.identity={directory:'/flow/relax',submittedAt:receipt.at};
            frame.contentWindow.confirm=()=>{runQA.confirmed=true;return true;};
            const panel=showFlow(frame.contentDocument,{server:sid,folder:'/flow',title:'QA',storage,
                active:()=>true,rpc,join:(a,b)=>a+'/'+b});
            runQA.contender={frame,key,control:id=>panel.querySelector('[data-rs=flow-'+id+']')};
            return raw;
        },sid);
        assert.equal(JSON.parse(pendingRecord).receipts.relax.uncertain,true);
        const otherAction=async(id,expected)=>{
            assert.equal(await exec(id=>{
                const button=runQA.contender.control(id);
                if(!button||button.disabled||button.closest('[inert]'))return false;
                button.click();return true;
            },id),true,id);
            await wait('second view '+id,'!runQA.contender.control("refresh").disabled');
            assert.match(await exec(()=>runQA.contender.control('status').innerText),expected);
        };
        const busy=async id=>{
            await otherAction(id,/正在提交或更新/);
            assert.equal(await exec(()=>localStorage.getItem(runQA.contender.key)),pendingRecord);
        };
        await busy('save');await busy('reset');
        assert.equal(await exec(()=>runQA.confirmed),true);
        await exec(()=>{runQA.contender.control('jobid').value='1155';});
        await otherAction('verify',/目录和提交时间相符/);
        await busy('associate');
        await exec(()=>{
            const c=runQA.contender.control;
            c('step-static').click();c('need-relax').click();c('tick-static').click();
        });
        await busy('preview');
        await exec(()=>{runQA.contender.control('step-relax').click();runQA.releaseSubmit();});
        await wait('mock dispatch','document.querySelector("[data-rs=flow-status]").textContent.includes("1141")');
        await otherAction('reset',/其他窗口已修改流程/);
        assert.equal(await exec(()=>{
            const {key,frame}=runQA.contender;
            frame.remove();delete runQA.contender;delete runQA.identity;
            return JSON.parse(localStorage.getItem(key)).receipts.relax.job;
        }),'1141');
        assert.equal(await exec(()=>runQA.jobs[0].directory),'/flow/relax');
        await exec(()=>runQA.outputs['/flow/relax']={CONTCAR:'demo'});
        await tap('refresh');await wait('logs checked','!document.querySelector("[data-rs=flow-refresh]").disabled');
        assert.equal(await state('relax'),'missing');assert.equal(await state('static'),'blocked');
        await exec(v=>runQA.outputs['/flow/relax'].OUTCAR=v,log);
        await seen('[data-rs=flow-recheck]');await tap('recheck');await wait('analyzed','!document.querySelector("[data-rs=flow-refresh]").disabled');
        assert.equal(await state('relax'),'passed');assert.equal(await state('static'),'ready');
        assert.equal(await state('phonon'),'ready');assert.equal(await state('dos'),'blocked');
        // A failed dependency reread must replace the old pass badge even
        // when the review or submission is rejected before a job is sent.
        const blocked=async(stateName,file)=>{
            await wait('dependency rechecked','!document.querySelector("[data-rs=flow-refresh]").disabled');
            assert.equal(await state('relax'),stateName);
            for(const step of ['static','phonon']){
                assert.equal(await state(step),'blocked');
                assert.deepEqual(await exec(id=>{
                    const tick=document.querySelector('[data-rs=flow-tick-'+id+']');
                    return [tick.checked,tick.disabled];
                },step),[false,true]);
            }
            assert.equal(await exec(()=>document.querySelector('[data-rs=flow-preview]').disabled),true);
            assert.match(await exec(()=>document.querySelector('.fw-left .rs-sub').textContent),/^0 \/ 5 .* 0 /);
            assert.ok(await exec(file=>document.querySelector('[data-rs=flow-receipt]').innerText.includes(file),file));
            assert.equal(await exec(()=>runQA.jobs.length),1);
            await seen('[data-rs=flow-recheck]');
        };
        const repaired=async()=>{
            await tap('recheck');await wait('upstream recovered','!document.querySelector("[data-rs=flow-refresh]").disabled');
            assert.equal(await state('relax'),'passed');assert.equal(await state('static'),'ready');
            assert.equal(await exec(()=>document.querySelector('[data-rs=flow-tick-static]').checked),false);
        };
        await field('flow-tick-static',true);
        await exec(()=>{delete runQA.outputs['/flow/relax'].CONTCAR;});
        await tap('preview');await blocked('product','CONTCAR');
        await exec(()=>{runQA.outputs['/flow/relax'].CONTCAR='demo';});await repaired();
        await field('flow-tick-static',true);await tap('preview');await seen('.sc-flow-review');
        await exec(()=>{delete runQA.outputs['/flow/relax'].OUTCAR;});
        await field('flow-consent',true);await tap('submit');await blocked('missing','OUTCAR');
        await exec(v=>{runQA.outputs['/flow/relax'].OUTCAR=v;},log);await repaired();
        await screenshot('flow-passed-zh','.sc-flow',true);
        // An older preview can finish after reopening this workflow. Its
        // stale observation must not replace new evidence or open a review.
        await exec(()=>{runQA.holdCheck=true;});
        await field('flow-tick-static',true);await tap('preview');
        await wait('old dependency query held','!!runQA.releaseCheck');
        await press('close','.sc-flow');await no('.sc-flow');
        await exec(()=>{runQA.holdCheck=false;});
        await lang('en');await openPlan();await seen('.sc-flow');
        assert.equal(await state('relax'),'unchecked');await tap('refresh');
        await wait('refreshed','!document.querySelector("[data-rs=flow-refresh]").disabled');
        await exec(()=>runQA.releaseCheck());await settle();
        assert.equal(await state('relax'),'passed');assert.equal(await state('static'),'ready');
        assert.equal(await exec(()=>!!document.querySelector('.sc-flow-review[open]')),false);
        assert.equal(await exec(()=>runQA.jobs.length),1);
        await tap('step-static');await field('flow-tick-static',true);await field('flow-tick-phonon',true);
        await screenshot('flow-en','.sc-flow',true);await tap('preview');await seen('.sc-flow-review');
        assert.equal(await exec(()=>document.querySelectorAll('.fw-review').length),2);
        await screenshot('flow-review-en','.sc-flow-review',true);
        await press('close','.sc-flow-review');await press('close','.sc-flow');await no('.sc-flow');
        assert.equal(await exec(()=>runQA.jobs.length),1);
        // Emulate restart after an interrupted submit response, not a second dispatch.
        await exec(sid=>{
            const key='mathpc.flow.1:'+JSON.stringify([sid,'/flow']);
            const p=JSON.parse(localStorage.getItem(key)),r=p.receipts.relax;
            delete r.job;r.uncertain=true;localStorage.setItem(key,JSON.stringify(p));
            const other=structuredClone(p);other.root='/flow/other';other.receipts.relax.at-=40000;
            localStorage.setItem('mathpc.flow.1:'+JSON.stringify([sid,other.root]),JSON.stringify(other));
            runQA.oldConfirm=window.confirm;runQA.discards=[];
            window.confirm=message=>{runQA.discards.push(message);return false;};
            runQA.identity={directory:'/flow/other',submittedAt:r.at};
        },sid);
        await openPlan();await seen('.sc-flow');
        assert.equal(await state('relax'),'uncertain');
        const recordViews=()=>exec(()=>Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith('mathpc.flow.1:')).map(k=>[k,localStorage[k]])));
        const originals=await recordViews();
        const loaded=()=>exec(()=>{
            const control=id=>document.querySelector('[data-rs=flow-'+id+']');
            return [control('root').value,control('saved').value,control('save').disabled,
                control('refresh').disabled,control('preview').disabled,document.querySelector('.fw-grid').inert];
        });
        const original=['/flow','',false,false,true,false],other=['/flow/other','',false,false,true,false];
        // A typed path is not loaded yet. Loading must restore save/refresh
        // without unlocking submission of an unverified graph.
        await field('flow-root','/flow/other');
        assert.deepEqual((await loaded()).slice(2),[true,true,true,true]);
        await tap('load');assert.deepEqual(await loaded(),other);
        assert.match(await exec(()=>document.querySelector('[data-rs=flow-receipt]').innerText),/\/flow\/other\/relax/);
        await field('flow-saved','/flow');assert.deepEqual(await loaded(),original);
        // Declining to discard edits must not switch the displayed folder
        // away from the record actually controlled by Verify/Reset.
        await tap('step-static');await field('flow-title','keep edits');await tap('step-relax');
        await field('flow-jobid','1141');await field('flow-saved','/flow/other');
        assert.deepEqual(await loaded(),original);
        assert.equal(await exec(()=>document.querySelector('[data-rs=flow-jobid]').value),'1141');
        await tap('step-static');assert.equal(await exec(()=>document.querySelector('[data-rs=flow-title]').value),'keep edits');
        await field('flow-root','/flow/other');await tap('load');assert.deepEqual(await loaded(),original);
        assert.equal(await exec(()=>runQA.discards.length),2);
        await tap('step-relax');await field('flow-jobid','1141');
        await exec(()=>{runQA.delayReceipt=true;window.confirm=runQA.oldConfirm;});
        await tap('verify');await wait('receipt held','!!runQA.releaseReceipt');
        assert.equal(await exec(()=>document.querySelector('.fw-projects').inert),true);
        await press('close','.sc-flow');await no('.sc-flow');
        await openPlan();await seen('.sc-flow');await field('flow-saved','/flow/other');
        await exec(()=>{runQA.delayReceipt=false;runQA.releaseReceipt();});await settle();
        assert.deepEqual(await loaded(),other);
        assert.equal(await exec(()=>document.querySelector('[data-rs=flow-associate]').disabled),true);
        assert.equal(await exec(()=>document.querySelector('[data-rs=flow-identity]').textContent),'');
        assert.deepEqual(await recordViews(),originals);
        assert.equal(await exec(()=>runQA.jobs.length),1);
        // Neither receipt action may implicitly save an unrelated draft.
        const draft=async()=>{
            await tap('step-static');await field('flow-title','Unsaved edit');
            await field('flow-script','draft-only.sh');await tap('step-relax');
        };
        const discardDraft=async(root,job)=>{
            const key='mathpc.flow.1:'+JSON.stringify([sid,root]);
            const saved=JSON.parse((await recordViews())[key]);
            assert.deepEqual(saved.nodes,JSON.parse(originals[key]).nodes);
            if(job)assert.equal(saved.receipts.relax.job,job);
            else assert.equal(saved.receipts.relax,undefined);
            const script=()=>exec(()=>document.querySelector('[data-rs=flow-script]').value);
            await tap('step-static');assert.equal(await script(),'draft-only.sh');
            await tap('load');await tap('step-static');assert.equal(await script(),'run.sh');
        };
        await exec(()=>{window.confirm=message=>{runQA.discards.push(message);return true;};});
        await draft();await tap('reset');
        await wait('reset pending receipt','!document.querySelector("[data-rs=flow-refresh]").disabled');
        await discardDraft('/flow/other');
        await field('flow-saved','/flow');
        await draft();
        const disabled=()=>exec(()=>document.querySelector('[data-rs=flow-associate]').disabled);
        await field('flow-jobid','1141');assert.equal(await disabled(),true);
        await tap('verify');await wait('mismatched directory','document.querySelector("[data-rs=flow-identity]").textContent.includes("/flow/other")');
        assert.equal(await disabled(),true);assert.equal(await state('static'),'blocked');
        await exec(()=>runQA.identity.directory='/flow/relax');
        await tap('verify');await wait('directory and submission time matched','!document.querySelector("[data-rs=flow-associate]").disabled');
        await field('flow-jobid','1142');assert.equal(await disabled(),true);
        await field('flow-jobid','1141');await tap('verify');
        await wait('confirmed candidate','!document.querySelector("[data-rs=flow-associate]").disabled');
        await tap('associate');await wait('linked','!document.querySelector("[data-rs=flow-refresh]").disabled');
        assert.equal(await state('relax'),'passed');assert.equal(await state('static'),'ready');assert.equal(await state('dos'),'blocked');
        await discardDraft('/flow','1141');
        assert.equal(await exec(()=>runQA.discards.filter(m=>m.includes('Discard unsaved')).length),4);
        await exec(()=>{window.confirm=runQA.oldConfirm;});
        assert.equal(await exec(()=>runQA.jobs.length),1);
        await press('close','.sc-flow');await no('.sc-flow');
        await exec(()=>settings());await click('#jobNotify');await wait('watch preferences','runQA.options.enabled');
        await click('#bgJobs');await wait('tray preferences','runQA.options.background');
        await exec(()=>scheduleWatch(true));await wait('alerts','runQA.notice.length>0');
        await click('#jobNotifyTest');await settle();
        const watches=await exec(sid=>{
            db.watched=[{server:sid,id:'1141',scheduler:'slurm',verifiedAt:Date.now(),state:'RUNNING'}];
            home();
            const list=document.querySelector('#watchedHome'),rows=[list.textContent];
            db.watched[0].checkIssue='missing';renderWatchedHome();rows.push(list.textContent);
            db.watched[0].state='';delete db.watched[0].verifiedAt;renderWatchedHome();rows.push(list.textContent);
            return rows;
        },sid);
        assert.match(watches[0],/Verified.*RUNNING.*Last verified/);
        assert.match(watches[1],/Last known.*RUNNING.*No verified scheduler record/);
        assert.match(watches[2],/Unverified.*State missing/);
        await click('#watchedHome article button');
        await wait('job detail loaded','document.querySelector("#jobProgress [data-rs=refresh-job]")?.disabled===false');
        assert.deepEqual(await exec(()=>[...document.querySelectorAll('#jobGrouped .rdt-job-metrics strong')].map(v=>v.textContent)),
            ['Missing','Missing','8','Missing','Missing']);
        await exec(()=>runQA.disconnect=true);await click('#jobProgress [data-rs=refresh-job]');
        await wait('old scheduler snapshot','document.querySelector("#jobSnapshot")?.textContent.includes("Last known values")');
        assert.equal(await exec(()=>document.querySelector('#jobActions [data-glyph=stop]').disabled),true);
        await exec(()=>runQA.disconnect=false);await click('#jobProgress [data-rs=refresh-job]');
        await wait('identical scheduler snapshot reverified','document.querySelector("#jobSnapshot")?.textContent.includes("Verified at")');
        assert.equal(await exec(()=>document.querySelector('#jobActions [data-glyph=stop]').disabled),false);
        // Only in-memory RPCs below. Simulate an uncertain cancellation, not
        // a scheduler refusal: an interrupted reply does not prove rejection.
        await exec(()=>{
            const mock=runQA.cancel={calls:[],queries:[],accept:false};
            const before=rpc;
            window.confirm=()=>mock.accept;
            rpc=async(name,args,...rest)=>{
                if(name==='jobCancel'){
                    mock.calls.push(args.id);
                    if(mock.holdCancel)await new Promise(resolve=>mock.releaseCancel=resolve);
                    if(mock.lost)throw Error('Mock cancellation: connection lost');
                    return {text:''};
                }
                if(name==='jobDetail'){
                    mock.queries.push(args.id);
                    if(mock.holdQuery){
                        await new Promise(resolve=>mock.releaseQuery=resolve);
                        throw Error('Mock scheduler: connection reset');
                    }
                    if(args.scheduler==='pbs')return {text:'Job Id: '+args.id+'\n    job_state = '+(mock.ended?'F':'R')+'\n'};
                }
                return before(name,args,...rest);
            };
        });
        const cancel='#jobActions [data-glyph=stop]',refresh='#jobProgress [data-rs=refresh-job]';
        const ready=()=>wait('detail query settled','document.querySelector("#jobProgress [data-rs=refresh-job]")?.disabled===false');
        const attempts=()=>exec(()=>runQA.cancel.calls);
        const unavailable=async message=>{
            assert.equal(await exec(s=>document.querySelector(s).disabled,cancel),true);
            assert.match(await exec(()=>document.querySelector('#jobSnapshot').textContent),/Last known values/);
            assert.match(await exec(()=>document.querySelector('[data-rs=job-scheduler]').textContent),message);
            assert.equal(await exec(()=>document.querySelector('[data-rs=job-diagnostics]').dataset.phase),'unavailable');
        };
        await click(cancel);assert.deepEqual(await attempts(),[]);
        await exec(()=>{runQA.cancel.accept=runQA.cancel.holdQuery=true;});
        await click(refresh);await wait('hold scheduler','!!runQA.cancel.releaseQuery');
        await unavailable(/Checking scheduler/);
        await exec(s=>document.querySelector(s).click(),cancel);assert.deepEqual(await attempts(),[]);
        await click('#closeSheet');
        await exec(()=>{runQA.cancel.holdQuery=false;});
        await click('#watchedHome article button');await ready();
        await exec(()=>runQA.cancel.releaseQuery());await settle();
        assert.equal(await exec(s=>document.querySelector(s).disabled,cancel),false,'old response cannot alter reopened sheet');
        await exec(()=>{runQA.cancel.lost=true;});
        await click(cancel);await ready();
        await unavailable(/Cancellation unconfirmed/);
        await exec(s=>document.querySelector(s).click(),cancel);await settle();
        assert.deepEqual(await attempts(),['1141']);
        assert.deepEqual(await exec(()=>runQA.cancel.queries),['1141','1141'],'no automatic poll or retry');
        await click(refresh);await ready();
        assert.equal(await exec(s=>document.querySelector(s).disabled,cancel),false);
        await exec(()=>{runQA.cancel.lost=false;runQA.cancel.holdCancel=true;});
        await click(cancel);await wait('hold cancellation','!!runQA.cancel.releaseCancel');
        await unavailable(/Waiting for cancellation/);
        await exec(s=>document.querySelector(s).click(),cancel);
        assert.deepEqual(await attempts(),['1141','1141'],'only fresh confirmation; no in-flight repeat');
        await exec(()=>runQA.cancel.releaseCancel());
        await wait('success closes modal','!document.querySelector("#jobProgress")');
        await exec(sid=>{
            runQA.cancel.lost=true;runQA.cancel.holdCancel=false;
            db.watched=[{server:sid,id:'1142.demo',scheduler:'pbs',state:'R',verifiedAt:Date.now()}];
            renderWatchedHome();
        },sid);
        await click('#watchedHome article button');await ready();await click(cancel);await ready();
        await unavailable(/Cancellation unconfirmed/);
        assert.deepEqual(await attempts(),['1141','1141','1142.demo']);
        await exec(()=>{runQA.cancel.ended=true;});await click(refresh);await ready();
        assert.equal(await exec(s=>!!document.querySelector(s),cancel),false,'a finished PBS job cannot be cancelled');
        await click('#closeSheet');
        console.log('PASS pending status checks, lost Slurm/PBS cancellation replies, re-verification, superseded sheet and explicit cancellation.');
        console.log('PASS watch and job detail freshness, interrupted receipt review, repair recheck, workflow graph, gated VASP output and fresh products, controlled mock queue, approvals, tray options, Chinese and English');
    }catch(e){console.error(await exec(()=>document.querySelector('.sc-flow')?.innerText.slice(-640)??document.body.innerText.slice(-340)));throw e;}
};
