'use strict';

// RDT_REMOTE_BATCH_JOURNAL_ONLY=1 node tools/test_structure_live.js <Edge>
// A simulated remote directory; all outputs stay in the fixture's in-memory Map.
module.exports=async({cdp,f,wait,nav,assert,button,click,clickText,set,source,listing,openSource,frame})=>{
    await wait('home','!!document.querySelector("#downloadsHome")');
    await nav('文件');
    await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');
    await listing();
    const dir=source.slice(0,source.lastIndexOf('/'));
    const open=async()=>{
        await openSource();await frame(1,4);
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=frame]');
        await set('格式','poscar');await set('保存位置','remote');await click('[data-work-tool=batch]');
    };
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const ready='!document.querySelector(".swb-batch-export button[type=submit]").disabled';
    const status=()=>cdp.eval('document.querySelector(".swb-batch-export [role=status]").textContent');
    const checkpoint=()=>cdp.eval('document.querySelector(".swb-batch-checkpoint").textContent');
    const journal=()=>exec(async()=>{
        const request=indexedDB.open('rdt-structure-batches');
        const db=await new Promise((resolve,reject)=>{
            request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
        });
        try{
            const tx=db.transaction(['plans','outcomes'],'readonly');
            const plans=tx.objectStore('plans').getAll(),outcomes=tx.objectStore('outcomes').getAll();
            await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error);});
            return {plans:plans.result,outcomes:outcomes.result};
        }finally{db.close();}
    });
    const writes=()=>f.calls.filter(c=>c.action==='structureExport').map(c=>c.args.name);
    const begin=async(stem,from)=>{
        await set('文件名前缀',stem,'.swb-batch-export');
        await set('起始帧序号',from);await set('结束帧序号',3);
        await button('导出帧范围');
        await wait('batch review','!document.querySelector(".swb-batch-export .swb-review").hidden');
        await button('确认批量导出');
    };
    const finish=()=>wait('batch finished',ready);
    const attempt=async()=>{await begin('stru',2);await finish();};
    const resume=async()=>{
        await wait('paused resume checkpoint','document.querySelector(".swb-batch-checkpoint").textContent.endsWith("· resume")');
        await button('续跑上次批量导出');await finish();
    };
    // Only the next chosen fixture RPC fails. The ordinary fixture independently
    // interrupts resume-2.vasp once, after resume-1.vasp has been published.
    const failNext=action=>exec(action=>{
        const send=window.fetch;
        window.fetch=async(url,options)=>{
            if(url==='/rpc' && JSON.parse(options.body).action===action){
                window.fetch=send;
                return Response.json({error:'connection reset'});
            }
            return send(url,options);
        };
    },action);
    await open();
    const a=dir+'/stru-2.vasp',b=dir+'/stru-3.vasp';
    f.files.set(a,'original 2');
    await exec(()=>{fixture.questions=[];window.confirm=q=>{fixture.questions.push(q);return false;};});
    await attempt();assert.match(await status(),/已停止.*已导出 0 个/);
    assert.deepEqual(await journal(),{plans:[],outcomes:[]},'a cancelled first attempt is not a resumable batch');
    f.files.delete(a);
    await failNext('structureExport');
    await begin('resume',1);await finish();
    assert.match(await status(),/已导出 0 个/);
    const first=await journal();
    assert.equal(first.plans.length,1);
    assert.deepEqual(first.outcomes.map(x=>[x.name,x.status]),[['resume-1.vasp','failed']]);
    await resume();
    assert.match(await status(),/连接中断，批次已暂停/);
    await wait('two still pending','document.querySelector(".swb-batch-checkpoint").textContent.includes("2 个文件")');
    const prior=await journal(),cue=await checkpoint();
    assert.equal(prior.plans[0].id,first.plans[0].id);
    assert.deepEqual(prior.outcomes.map(x=>[x.name,x.status]),[['resume-1.vasp','written'],['resume-2.vasp','failed']]);
    const preserved=async()=>{
        assert.deepEqual(await journal(),prior);
        assert.equal(await checkpoint(),cue);
        assert.deepEqual(writes(),['resume-1.vasp','resume-2.vasp']);
    };
    console.log('PASS remote batch: first failed write keeps a retry; partial resume saves the actual output.');

    const start=f.calls.length;
    f.deferRpc('list',dir);
    try{
        await begin('stru',2);
        for(let i=0;i<150&&!f.calls.slice(start).some(c=>c.action==='list'&&c.args.path===dir);i++)
            await new Promise(resolve=>setTimeout(resolve,20));
        assert.ok(f.calls.slice(start).some(c=>c.action==='list'&&c.args.path===dir));
        await button('停止批量导出');
    }finally{f.releaseRpc();}
    await finish();assert.match(await status(),/已停止/);await preserved();
    await failNext('list');await attempt();assert.match(await status(),/connection reset/);await preserved();
    await failNext('structureExport');await attempt();assert.match(await status(),/已导出 0 个/);await preserved();
    console.log('PASS remote batch: stop during listing, list failure and first write failure preserve the pending batch.');

    f.files.set(a,'original 2');
    await attempt();assert.match(await status(),/已停止.*已导出 0 个/);
    assert.match(await cdp.eval('fixture.questions.at(-1)'),/stru-2\.vasp/);await preserved();
    f.files.set(b,'original 3');
    await exec(()=>{window.confirm=q=>{fixture.questions.push(q);return true;};});
    await attempt();assert.match(await status(),/已导出 0 个.*2 跳过/);await preserved();
    assert.equal(f.files.get(a),'original 2');assert.equal(f.files.get(b),'original 3');
    await button('关闭工作台');await listing();await open();await resume();
    assert.match(await status(),/已导出 2 个/);
    assert.deepEqual(writes(),['resume-1.vasp','resume-2.vasp','resume-2.vasp','resume-3.vasp']);
    console.log('PASS remote batch: cancel and all-skip keep the original two pending frames through reopen and resume.');

    f.files.delete(b);
    await attempt();assert.match(await status(),/已导出 1 个.*1 跳过/);
    const next=await journal();
    assert.equal(next.plans.length,1);assert.equal(next.plans[0].stem,'stru');
    assert.deepEqual(next.outcomes.map(x=>[x.name,x.status]),[['stru-2.vasp','skipped'],['stru-3.vasp','written']]);
    assert.equal(f.files.get(a),'original 2');
    assert.equal(writes().at(-1),'stru-3.vasp');
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS remote batch: first real write commits the new plan with its leading skip.');
};
