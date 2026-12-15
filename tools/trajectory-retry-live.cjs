'use strict';
// Hand-checkable fixtures only. No external server or user files.
module.exports=async({cdp,f,wait,assert,click,button,set,chooseAtom,sid,largePath})=>{
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const visible=selector=>wait(selector,'!!document.querySelector('+JSON.stringify(selector)+')?.offsetWidth');
    const frame=(i,n)=>wait('frame '+i+' of '+n,'document.querySelector(".swb-frame-label")?.textContent.includes("第 '+i+' / '+n+' 帧")');
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    // The third XDATCAR frame is beyond the 1 MiB first chunk. Keep it
    // blocked until the user has cancelled and checked frame 2.
    f.deferRead(largePath);f.deferTail();
    try {
        await call((server,path)=>{
            const original=rpc;
            rpc=(action,...args)=>{
                if(action==='structureStat'){rpc=original;return Promise.reject(Error('synthetic read failure'));}
                return original(action,...args);
            };
            return openStructure(server,path,'xdatcar');
        },sid,largePath);
        await visible('#structureRetry');
        assert.match(await cdp.eval('document.querySelector("#structureStatus").textContent'),/synthetic read failure/);
        await click('#structureRetry');await visible('#structureCancelRead');
        await click('#structureCancelRead');await visible('#structureRetry');
        f.releaseRead();
        await click('#structureRetry');
        await frame(1,2);await visible('.swb-index-cancel');
        await button('下一帧');await frame(2,2);
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:420,height:740,deviceScaleFactor:1,mobile:false});
        await cdp.eval('rdtLocale.setLanguage("en")');
        await wait('English partial scope','document.querySelector(".swb-read-tools")?.innerText.includes("not the full trajectory")');
        assert.equal(await cdp.eval('document.querySelector(".swb-index-cancel").textContent'),'Cancel indexing');
        assert.ok(await cdp.eval('document.querySelector(".swb-index-cancel").getBoundingClientRect().right<=innerWidth'));
        await click('.swb-index-cancel');await visible('.swb-index-retry');
        await cdp.eval('rdtLocale.setLanguage("zh-CN")');
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await frame(2,2);
        await button('上一帧');await frame(1,2);
        await button('下一帧');await frame(2,2);
        f.releaseTail();
        await click('.swb-index-retry');
        await frame(2,3);
        assert.equal(await cdp.eval('document.querySelector(".swb-read-tools").hidden'),true);
        await button('下一帧');await frame(3,3);
        assert.match(await cdp.eval('document.querySelector(".swb-frame-label").textContent'),/原始步号 29/);
        console.log('PASS synthetic remote open retry / cancellation, 420px English controls, 2 indexed frames → cancel → 3 frames, step 29');
        f.deferTail();
        await call(async path=>{
            fixture.compareAbort=new AbortController();
            fixture.compare=await openComparisonStructure(structureSession,path,fixture.compareAbort.signal);
        },largePath);
        await wait('second trajectory exposes a partial index','fixture.compare.info().count===2 && fixture.compare.info().indexing');
        assert.equal(await cdp.eval('fixture.compare.frame(1).then(frame=>frame.step)'),17);
        f.releaseTail();
        await wait('second trajectory finishes indexing','fixture.compare.info().count===3 && !fixture.compare.info().indexing');
        assert.equal(await cdp.eval('fixture.compare.frame(2).then(frame=>frame.step)'),29);
        await cdp.eval('fixture.compareAbort.abort()');
        console.log('PASS same-server comparison reader: 2-frame partial index with step 17 → 3 frames, step 29');
    } finally {f.releaseRead();f.releaseTail();await cdp.eval('disposeStructurePage()');}
    await call(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const {computePaths}=await import('/structure/particle-analysis.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const s=fixture.retry={saved:[],attempts:[]};
        const read=async i=>{
            s.attempts.push(i);
            if(s.mode==='fail')throw Error('synthetic failure');
            if(s.mode==='wait')await new Promise((resolve,reject)=>{s.release=resolve;s.reject=reject;});
            return {step:10*i,units:'angstrom',explicitIds:true,atoms:[{id:1,element:'Li',position:[i,0,0]}]};
        };
        const source={count:3,format:'xyz',trajectory:true,getFrame:read,
            computePaths:(settings,_lammps,progress)=>computePaths(source,settings,{progress:(done,total)=>progress({done,total})}),cancelPaths:async()=>{}};
        s.close=mountWorkbench(host,{path:'manual.xyz',source,offline:true,onClose(){},
            onExportAnalysis:async(_kind,dat)=>{s.saved.push(dat);return {path:'synthetic.dat'};}});
    });
    try {
        await frame(1,3);
        await cdp.eval('fixture.retry.mode="fail"');await button('下一帧');await visible('.swb-frame-retry');await frame(1,3);
        await cdp.eval('fixture.retry.mode="wait"');await click('.swb-frame-retry');await visible('.swb-frame-cancel');
        await click('.swb-frame-cancel');await visible('.swb-frame-retry');
        await cdp.eval('fixture.retry.mode=""');await click('.swb-frame-retry');await frame(2,3);
        await button('下一帧');await frame(3,3);
        await cdp.eval('fixture.retry.reject(Error("late read failure"))');
        await frame(3,3);
        assert.deepEqual(await cdp.eval('fixture.retry.attempts'),[0,1,1,1,2]);
        console.log('PASS failed frame 2 retains frame 1, cancelled retry and late rejection cannot overwrite frame 3');
        await chooseAtom();
        await set('轨迹坐标','raw');
        await button('绘制迁移轨迹');
        const save=async n=>{
            await button('导出轨迹 DAT');await wait('trajectory export '+n,'fixture.retry.saved.length==='+n);
            return cdp.eval('fixture.retry.saved.at(-1)');
        };
        const pathState=()=>cdp.eval('[...document.querySelectorAll(".swb-trajectory-paths [role=status],.swb-trajectory-paths .swb-hint")].map(n=>n.textContent)');
        await wait('paths result','document.querySelector(".swb-trajectory-paths .swb-measure")?.textContent.includes("3 个采样帧")',1800)
            .catch(async error=>{throw Error(error.message+" "+JSON.stringify(await pathState()));});
        const original=await save(1);
        await set('轨迹结束帧','2');
        await cdp.eval('fixture.retry.mode="fail"');await button('绘制迁移轨迹');
        await wait('paths retry','!document.querySelector(".swb-path-retry").hidden');
        assert.equal(await save(2),original);
        await cdp.eval('fixture.retry.mode="wait";fixture.retry.release=undefined');
        await click('.swb-path-retry');await wait('blocked paths read','!!fixture.retry.release');
        await button('取消轨迹读取');await wait('retry before old I/O','!document.querySelector(".swb-path-retry").hidden');
        assert.equal(await save(3),original);
        await cdp.eval('fixture.retry.mode=""');await click('.swb-path-retry');
        await wait('paths retry complete','document.querySelector(".swb-trajectory-paths .swb-measure")?.textContent.includes("2 个采样帧")');
        const retried=await save(4);
        assert.notEqual(retried,original);
        await cdp.eval('fixture.retry.release();new Promise(resolve=>setTimeout(resolve,120))');
        assert.equal(await save(5),retried);
        console.log('PASS Li x=0,1,2 Å: failed/cancelled path reads retain exact 3-frame DAT, retry uses requested 2 frames, late completion ignored');
    } finally {await cdp.eval('fixture.retry.close()');}
};
