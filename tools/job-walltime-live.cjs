'use strict';

// RDT_PHASE3_ONLY=1 RDT_WALLTIME_ONLY=1 node tools/test_structure_live.js <Edge>
// Only the loopback fixture answers scheduler requests. The application still
// uses its normal Jobs page, job dialog, read pipeline, worker and VASP parser.
const directory='/fixture/reference', output=directory+'/OUTCAR', checkpoint=directory+'/CONTCAR';
const logMillis=1700000000000; // listing, structureStat and structureChunk in test_structure_live
let scenario='normal';

function detail(args) {
    if (args.id!=='17012' || args.scheduler!=='slurm') throw Error('Unexpected synthetic job');
    const state=scenario==='waiting'?'PENDING':'RUNNING';
    const used=scenario==='lag'?'00:52:00':'00:32:00';
    const limit=scenario==='missing'?'':scenario==='unlimited'?' TimeLimit=UNLIMITED':' TimeLimit=01:14:00';
    return {startMillis:logMillis-32*60000,
        text:'JobId=17012 JobName=silicon-relax JobState='+state+' NumNodes=1 NumCPUs=16 RunTime='+used+
            limit+' WorkDir='+directory+' StdOut='+output};
}

function syntheticLog(outcarStep) {
    // 83-8=75 steps at 60 s per step. Keep CPU time at 1 s so confusing
    // CPU and elapsed time would visibly suppress the expected warning.
    return ['vasp.5.4.4.18Apr17','NIONS = 2 IBRION = 0 NSW = 83','POTIM = 2.5 NELM = 4 ISIF = 2 NBLOCK = 2',
        'VRHFIN =Si:','ions per type = 2','TITEL = PAW_PBE Si','GGA = PE','generate k-points for: 2 2 2',''].join('\n')+
        Array.from({length:8},(_,i)=>outcarStep(i+1,true,300).replace('cpu time 1','cpu time 1: real time 60.0')).join('');
}

module.exports=async function testWalltime({assert,cdp,click,wait,screenshot,f,sid,refOutcar,outcarStep}) {
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const visible=selector=>wait(selector,'!!document.querySelector('+JSON.stringify(selector)+')?.offsetWidth');
    const field=(selector,value)=>call((s,v)=>{
        const node=document.querySelector(s);
        if (!node?.offsetWidth || node.disabled) throw Error('Unavailable input: '+s);
        node.value=String(v);
        node.dispatchEvent(new Event('input',{bubbles:true}));
    },selector,value);
    const text=selector=>call(s=>document.querySelector(s).textContent,selector);
    const job=field=>'#jobProgress [data-rs='+field+']';
    const status=async state=>{
        try {
            await wait('job wall time: '+state,'document.querySelector("#jobProgress [data-rs=refresh-job]")?.disabled===false && '+
                'document.querySelector("#jobProgress [data-rs=job-walltime]")?.dataset.status==='+JSON.stringify(state),6000);
        } catch (err) {
            console.error(await cdp.eval('document.querySelector("#jobProgress")?.innerText'));
            throw err;
        }
    };
    const refresh=async (next,expected)=>{
        const at=f.calls.length;
        scenario=next;
        await click(job('refresh-job'));
        await status(expected);
        return f.calls.slice(at);
    };
    const find=async (phrase,key,target)=>{
        await field('#featureSearch',phrase);
        const item='.rdt-features details[data-feature='+key+']';
        await visible(item+' > summary');
        await click(item+' > summary');
        const go=item+'[open] button[data-target='+target+']';
        await visible(go);
        assert.ok((await text(item+' p')).trim().length>8);
        await visible('#featureSearch');
        return go;
    };
    assert.equal(refOutcar,output);
    const old=new Map([output,checkpoint].map(key=>[key,f.files.get(key)]));
    const initial=f.calls.length;
    try {
        f.files.set(output,syntheticLog(outcarStep));
        f.files.set(checkpoint,'metadata-only synthetic file\n');
        await click('#sidebar [data-nav=features]');
        await visible('#featureSearch');
        for (const row of [
            ['新建结构','new-structure','newStructure'],
            ['吸附能','adsorption-energy','localFolder'],
            ['振型动画','phonon-movie','localFolder'],
            ['算例产物交接','artifact-handoff','artifactHandoff']
        ]) await find(...row);
        await field('#featureSearch','');
        const go=await find('作业时限','walltime-risk','jobs');
        assert.equal(f.calls.length,initial,'browsing the catalog is passive');
        await click(go);
        await visible('#loadJobs');
        assert.equal(f.calls.length,initial,'navigation is not a jobs query');
        await click('#loadJobs');
        await visible('#jobsResult button');
        assert.match(await text('#jobsResult'),/17012/);
        await click('#jobsResult button');
        await status('risk');
        await visible(job('job-walltime'));
        const values=job('job-walltime-values'),risk=job('job-walltime-risk'),candidate=job('job-walltime-checkpoint');
        assert.match(await text(values),/调度剩余：42 分.*日志估计还需：1 小时 15 分/);
        assert.match(await text(risk),/超时风险.*33 分/);
        assert.match(await text(candidate),/候选：CONTCAR.*完整性未知/);
        assert.match(await text(job('eta')),/NSW 83/);
        assert.deepEqual(await call(s=>[...document.querySelector(s).children].map(n=>n.dataset.rs),job('job-diagnostics')),
            ['job-scheduler','job-log','job-eta']);
        assert.match(await text(job('job-log')+' [data-rs=job-last-step]'),/日志段 1/);
        assert.equal(await text(job('job-eta')+' strong'),'1 小时 15 分');
        assert.match(await text(job('job-eta-basis')),/NSW 83.*中位数 60 s\/step/);
        assert.ok(!await call(s=>document.querySelector(s).checked,job('follow')));
        await screenshot('walltime-risk',job('job-walltime'),true);

        await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:780,deviceScaleFactor:1,mobile:false});
        try {
            assert.ok(await call(s=>{
                const group=document.querySelector(s);
                return [...group.children].every(card=>{
                    const rect=card.getBoundingClientRect();
                    return rect.width>0 && rect.left>=0 && rect.right<=innerWidth && card.scrollWidth<=card.clientWidth+1;
                });
            },job('job-diagnostics')),'narrow scheduler, log and ETA cards stay on screen');
        } finally {
            await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
        const reads=f.calls.length;
        await field(job('target'),10);
        await status('within');
        assert.match(await text(values),/42 分.*2 分$/);
        assert.equal(await text(candidate),'');
        assert.equal(await text(risk),'');
        assert.equal(await text(job('job-eta')+' strong'),'2 分');
        assert.match(await text(job('job-eta-basis')),/手动目标 10/);
        await field(job('target'),7);
        await status('unknown');
        assert.doesNotMatch(await text(risk),/33 分/);
        assert.equal(await text(job('job-eta')+' strong'),'暂不估时');
        await field(job('target'),'');
        await status('risk');
        assert.equal(f.calls.length,reads,'changing the ETA target must not reread a job or log');

        f.files.delete(checkpoint);
        await refresh('normal','risk');
        assert.match(await text(candidate),/检查点：未知/);
        await refresh('missing','unknown');
        assert.match(await text(risk),/调度时限/);
        await refresh('unlimited','unlimited');
        assert.match(await text(values),/无限制/);
        assert.equal(await text(candidate),'');
        await refresh('lag','unknown');
        assert.match(await text(risk),/刷新进度/);
        assert.equal(await text(candidate),'');
        const waiting=await refresh('waiting','inactive');
        assert.deepEqual(waiting.map(c=>c.action),['jobDetail'],'queued jobs must not read old logs');
        assert.ok(await call(s=>document.querySelector(s).hidden,job('job-walltime')));
        assert.equal(await text(job('job-eta')+' strong'),'暂不估时');
        assert.match(await text(job('job-eta-basis')),/等待启动/);
        await click('#closeSheet');
        await wait('no running workers','fixture.activeWorkers===0');
        const calls=f.calls.slice(initial);
        const actions=new Set(['jobs','jobDetail','list','structureStat','structureChunk','structureClose']);
        for (const {action,args} of calls) {
            assert.ok(actions.has(action),'unexpected RPC: '+action);
            if (action!=='structureClose') assert.equal(args.server,sid);
            if (action==='list' || action==='structureStat' || action==='structureChunk') {
                assert.equal(args.path,action==='list'?directory:output,'no checkpoint reads');
                assert.equal(args.noRecent,true);
            }
        }
        assert.ok(calls.some(c=>c.action==='structureChunk'));
        assert.deepEqual(cdp.errors,[]);
        assert.deepEqual(f.unexpected,[]);
        console.log('PASS: catalog → Jobs; Slurm 42 min left vs VASP 75 min, +33 min risk; evidence gating, no checkpoint reads or writes.');
    } finally {
        scenario='normal';
        for (const [key,value] of old) {
            if (value===undefined) f.files.delete(key);
            else f.files.set(key,value);
        }
    }
};
module.exports.detail=detail;
