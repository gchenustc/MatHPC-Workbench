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
            if(action==='submitJob'){qa.jobs.push(data);return {text:'Submitted batch job '+(1140+qa.jobs.length)};}
            if(action==='jobObservation')return {outcome:'completed',state:'COMPLETED',exit:'0:0',source:'sacct'};
            if(action==='watchJob')return {watched:[data]};
            if(action==='jobNotifications'||action==='backgroundJobs')return {...db,[action]:data.enabled};
            if(action==='pollWatches')return {watched:db.watched,alerts:[{id:'1141',scheduler:'slurm',outcome:'completed'}]};
            return prev(action,data,...rest);
        };
        db.connectedId=sid;serverId=sid;path='/flow';jobsPage();
    },sid);
    const tap=k=>press('flow-'+k);
    const state=k=>exec(id=>document.querySelector('[data-rs=flow-step-'+id+']').closest('.fw-item').dataset.state,k);
    try{
        await click('#jobFlow');await seen('.sc-flow');
        await field('flow-need-dos',true);assert.equal(await exec(()=>document.querySelector('[data-rs=flow-preview]').disabled),true);
        await field('flow-need-dos',false);await field('flow-gate','scf');
        await field('flow-tick-relax',true);await fit('.sc-flow');await screenshot('flow-plan-zh','.sc-flow',true);
        await tap('preview');await seen('.sc-flow-review');
        assert.equal(await exec(()=>document.querySelector('[data-rs=flow-submit]').disabled),true);
        await fit('.sc-flow-review');await screenshot('flow-review-zh','.sc-flow-review',true);
        await field('flow-consent',true);await tap('submit');
        await wait('mock dispatch','document.querySelector("[data-rs=flow-status]").textContent.includes("1141")');
        assert.equal(await exec(()=>runQA.jobs[0].directory),'/flow/relax');
        await exec(()=>runQA.outputs['/flow/relax']={CONTCAR:'demo'});
        await tap('refresh');await wait('logs checked','!document.querySelector("[data-rs=flow-refresh]").disabled');
        assert.equal(await state('relax'),'missing');assert.equal(await state('static'),'blocked');
        await exec(v=>runQA.outputs['/flow/relax'].OUTCAR=v,log);
        await tap('refresh');await wait('analyzed','!document.querySelector("[data-rs=flow-refresh]").disabled');
        assert.equal(await state('relax'),'passed');assert.equal(await state('static'),'ready');
        assert.equal(await state('phonon'),'ready');assert.equal(await state('dos'),'blocked');
        await screenshot('flow-passed-zh','.sc-flow',true);await press('close','.sc-flow');await no('.sc-flow');
        await lang('en');await click('#jobFlow');await seen('.sc-flow');
        assert.equal(await state('relax'),'unchecked');await tap('refresh');
        await wait('refreshed','!document.querySelector("[data-rs=flow-refresh]").disabled');
        await tap('step-static');await field('flow-tick-static',true);await field('flow-tick-phonon',true);
        await screenshot('flow-en','.sc-flow',true);await tap('preview');await seen('.sc-flow-review');
        assert.equal(await exec(()=>document.querySelectorAll('.fw-review').length),2);
        await screenshot('flow-review-en','.sc-flow-review',true);
        await press('close','.sc-flow-review');await press('close','.sc-flow');await no('.sc-flow');
        assert.equal(await exec(()=>runQA.jobs.length),1);
        await exec(()=>settings());await click('#jobNotify');await wait('watch preferences','runQA.options.enabled');
        await click('#bgJobs');await wait('tray preferences','runQA.options.background');
        await exec(()=>scheduleWatch(true));await wait('alerts','runQA.notice.length>0');
        await click('#jobNotifyTest');await settle();
        console.log('PASS workflow graph, gated VASP output and fresh products, controlled mock queue, approvals, tray options, Chinese and English');
    }catch(e){console.error(await exec(()=>document.querySelector('.sc-flow')?.innerText.slice(-640)??document.body.innerText.slice(-340)));throw e;}
};
