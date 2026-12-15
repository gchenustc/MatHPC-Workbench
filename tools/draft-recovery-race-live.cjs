'use strict';

// RDT_DRAFT_RECOVERY_ONLY=1. Real XDATCAR worker, IndexedDB records and digests.
// Only the response timing and a cancelled verification are simulated.
module.exports=async({cdp,f,wait,nav,assert,button,click,set,field,source,listing,openSource,frame,chooseAtom,xyz})=>{
    await wait('home','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');
    const reopen=async()=>{await button('关闭工作台');await listing();await openSource();await frame(1,4);};
    const jump=async n=>{await set('帧序号（从 1 开始）',n);await button('跳转');};
    const status='document.querySelector(".swb-session-dialog .swb-measure").textContent';
    const dialog='document.querySelector(".swb-session-dialog").open';
    const recover='[...document.querySelectorAll(".swb-session-dialog button")].find(b=>b.textContent==="恢复编辑副本")';
    const points=field('恢复点');
    const open=async()=>{
        await button('会话管理');
        await wait('two saved revisions',dialog+' && !'+recover+'.disabled && '+points+'.options.length===2');
    };
    const choose=async i=>set('恢复点',await cdp.eval(points+'.options['+i+'].value'));
    await listing();await openSource();await frame(1,4);await jump(2);await frame(2,17);
    await button('复制当前帧');await chooseAtom();
    for(const x of [4.25,5.75]){
        await set('X',x);await button('预览原子修改');await button('应用修改');
        assert.deepEqual(await xyz(),[x,4,2]);
    }
    await reopen();await open();
    const mark=f.calls.length;f.deferRpc('structureChunk',source);
    try{
        await button('恢复编辑副本');
        const started=()=>f.calls.slice(mark).some(c=>c.action==='structureChunk' && c.args.path===source);
        for(let i=0;i<200&&!started();i++)await new Promise(resolve=>setTimeout(resolve,10));
        assert.ok(started(),'pending recovery read');
        await button('关闭会话管理');await jump(3);
        await wait('a newer navigation is pending','document.querySelector(".swb-status").textContent.includes("正在读取第 3 帧")');
    }finally{f.releaseRpc();}
    await frame(3,29);await chooseAtom();assert.deepEqual(await xyz(),[6,3,1]);
    console.log('PASS draft recovery: closing the manager and jumping to step 29 supersedes a delayed step-17 read.');

    // Hold the already calculated digest so each result can be released in
    // the required order, without relying on frame timers or network speed.
    const hold=async key=>{
        await cdp.eval('('+((key)=>{
            const subtle=crypto.subtle,digest=subtle.digest.bind(subtle);
            subtle.digest=async(...args)=>{
                delete subtle.digest;
                const result=await digest(...args);
                return new Promise((resolve,reject)=>{
                    fixture[key]=abort=>{
                        delete fixture[key];
                        if(abort)reject(new DOMException('verification cancelled','AbortError'));
                        else resolve(result);
                    };
                });
            };
        })+')('+JSON.stringify(key)+')');
        await button('恢复编辑副本');await wait('held digest '+key,'typeof fixture.'+key+'==="function"');
    };
    const release=(key,abort=false)=>cdp.eval('fixture.'+key+'('+abort+')');
    const restored=async x=>{
        await wait('restored saved edit','!'+dialog+' && document.querySelector(".swb-status").textContent.includes("已恢复自动保存")');
        await frame(2,17);await chooseAtom();assert.deepEqual(await xyz(),[x,4,2]);
    };
    await button('保存会话');
    await wait('quick view for step 29','document.querySelector(".swb-status").textContent.includes("已保存会话")');
    await open();await hold('previousVisit');
    await button('关闭会话管理');await open();await choose(1);await hold('newVisit');
    await release('previousVisit');
    assert.ok(await cdp.eval(dialog+' && '+recover+'.disabled && !'+status),'old result cannot dismiss or unlock the newer restoration');
    await release('newVisit');await restored(4.25);
    console.log('PASS draft recovery: an old dialog cannot close or unlock a newer one; the new 4.25 Å revision wins.');

    await reopen();await open();await hold('cancelled');
    await choose(1);await hold('active');await release('cancelled',true);
    assert.ok(await cdp.eval(dialog+' && '+recover+'.disabled && !'+status),'old cancellation is silent');
    await choose(0);await release('active');
    assert.ok(await cdp.eval(dialog+' && !'+recover+'.disabled && !'+status),'a different choice requires a fresh explicit restore');
    await frame(1,4);
    await hold('currentError');await release('currentError',true);
    await wait('active failure leaves a retry',dialog+' && !'+recover+'.disabled && '+status+'.includes("verification cancelled")');
    await button('恢复编辑副本');await restored(5.75);
    console.log('PASS draft recovery: changing the choice ignores stale failures and successes; current failure can be retried.');

    await reopen();await open();await hold('lateHash');
    await set('已保存会话','quick');await button('恢复所选会话');
    await frame(3,29);await release('lateHash');
    await frame(3,29);await chooseAtom();assert.deepEqual(await xyz(),[6,3,1]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS draft recovery: choosing the quick session supersedes a pending automatic recovery.');
};
