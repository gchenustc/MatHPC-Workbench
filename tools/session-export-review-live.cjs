'use strict';
// RDT_SESSION_EXPORT_ONLY=1. Exercise the actual indexed trajectory, conversion,
// frame picker and session store. Both the OS and server destinations are mocks.
module.exports=async({cdp,f,wait,nav,assert,button,click,clickText,set,field,source,listing,openSource,frame,chooseAtom,xyz,saves})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();await openSource();await frame(1,4);

    const single='.swb-export .swb-review',batch='.swb-batch-export .swb-review';
    const visible=sel=>'!document.querySelector('+JSON.stringify(sel)+').hidden';
    const frameTool=async()=>{await clickText('.swb [role=tab]','导出');await click('[data-work-tool=frame]');};
    const batchTool=()=>click('[data-work-tool=batch]');
    const editX=async x=>{await set('X',x);await button('预览原子修改');await button('应用修改');};
    const prepareSingle=async()=>{await button('导出');await wait('single-frame review',visible(single));};
    const prepareBatch=async()=>{await button('导出帧范围');await wait('batch review',visible(batch));};
    const firstXYZ=expr=>cdp.eval('(async()=>{const {parseStructure}=await import("/structure/index.mjs");return parseStructure('+expr+',"poscar").getFrame(0).atoms[0].position})()');

    await button('复制当前帧');await chooseAtom();await editX(2.25);
    await frameTool();await set('格式','poscar');await set('保存位置','local');
    await button('会话管理');await set('会话名称','First revision');
    await cdp.eval(field('包含当前编辑副本')+'.click()');
    await button('保存命名会话');
    await wait('saved independent draft','document.querySelector(".swb-session-dialog").innerText.includes("已保存视图和编辑副本")');
    await button('关闭会话管理');await editX(4.75);assert.deepEqual(await xyz(),[4.75,2,3]);
    await frameTool();await prepareSingle();
    await button('会话管理');await button('恢复所选会话');
    await wait('same ordinal, different geometry','document.querySelector(".swb-status").textContent.includes("已恢复会话的视图和编辑副本")');
    assert.deepEqual(await xyz(),[2.25,2,3]);
    assert.equal(await cdp.eval(visible(single)),false,'must dismiss the earlier frame confirmation');
    assert.deepEqual(await saves(),[]);
    await prepareSingle();await button('接受警告并导出');
    await wait('newly confirmed frame','fixture.saves.length===1');
    assert.deepEqual(await firstXYZ('fixture.saves[0].text'),[2.25,2,3]);
    console.log('PASS restore: stale single-frame review discarded; newly confirmed POSCAR matches restored draft');

    await button('关闭工作台');await listing();await openSource();await frame(1,4);
    await frameTool();await set('格式','poscar');await set('保存位置','local');await batchTool();
    const range=async(prefix,lo,hi)=>{
        await set('文件名前缀',prefix,'.swb-batch-export');await set('起始帧序号',lo);await set('结束帧序号',hi);
    };
    await range('localcopy',1,1);await button('保存会话');
    await wait('quick session saved','document.querySelector(".swb-status").textContent.includes("已保存会话")');
    const restoreQuick=async()=>{
        await button('会话管理');await set('已保存会话','quick');await button('恢复所选会话');
        await wait('restored quick session','document.querySelector(".swb-status").textContent.includes("已恢复上次保存的会话")');
        const fields=[field('保存位置'),field('文件名前缀','.swb-batch-export'),field('起始帧序号'),field('结束帧序号')];
        assert.deepEqual(await Promise.all(fields.map(selector=>cdp.eval(selector+'.value'))),['local','localcopy','1','1']);
        assert.equal(await cdp.eval(visible(batch)),false,'old destination, name and range are no longer valid');
    };
    const chooseRemote=async()=>{
        await frameTool();await set('保存位置','remote');await batchTool();await range('stru',2,3);
    };
    const noRemote=()=>assert.ok(!f.calls.some(c=>c.action==='structureExport'),'no data sent to the former destination');
    await chooseRemote();await prepareBatch();await restoreQuick();noRemote();
    assert.equal(await cdp.eval('fixture.batches.length'),0);
    console.log('PASS restore: changing destination, stem and range invalidates batch confirmation');

    const busy='document.querySelector(".swb-batch-export button[type=submit]").disabled';
    for(const action of ['structureDigest','structureChunk']){
        await chooseRemote();
        const mark=f.calls.length;
        if(action==='structureChunk')await cdp.eval('('+(()=>{
            const post=Worker.prototype.postMessage;
            Worker.prototype.postMessage=function(request,...rest){
                if(request?.action==='frame' && request.index===1){
                    Worker.prototype.postMessage=post;
                    const complete=({data})=>{
                        if(data.id!==request.id)return;
                        this.removeEventListener('message',complete);
                        fixture.oldFrameReturned=true;
                    };
                    this.addEventListener('message',complete);
                }
                return post.call(this,request,...rest);
            };
        })+')()');
        f.deferRpc(action,source);
        try{
            await button('导出帧范围');
            const started=()=>f.calls.slice(mark).some(c=>c.action===action && c.args.path===source);
            for(let i=0;i<200 && !started();i++)await new Promise(resolve=>setTimeout(resolve,10));
            assert.ok(started(),'delayed '+action);
            await restoreQuick();
            assert.equal(await cdp.eval(busy),false,'a revoked preparation cannot block a fresh batch');
            await prepareBatch();
        }finally{f.releaseRpc();}
        // The shared parser can still reply after the job-specific RPC was revoked.
        if(action==='structureChunk')await wait('original frame request completed','fixture.oldFrameReturned===true');
        assert.equal(await cdp.eval(visible(batch)),true);
        assert.match(await cdp.eval('document.querySelector(".swb-batch-export [role=status]").textContent'),/localcopy-1\.vasp/);
        noRemote();
        if(action==='structureDigest')await button('取消批量导出');
        console.log('PASS restore: late '+action+' cannot replace or hide the fresh local review');
    }
    // A confirmed OS write has crossed the boundary. Restoring the same view
    // must not pretend to retract it, or discard its completion receipt.
    await cdp.eval('('+(()=>{
        const native=window.rdtNative,write=native.writeStructureBatchFile;
        native.writeStructureBatchFile=async file=>{
            await new Promise(resolve=>{fixture.finishWrite=resolve;});
            return write(file);
        };
    })+')()');
    await button('确认批量导出');
    await wait('confirmed write underway','!!fixture.finishWrite');
    await restoreQuick();
    assert.equal(await cdp.eval(busy),true);
    await cdp.eval('fixture.finishWrite()');
    await wait('current batch completed','fixture.batches.length===1 && !'+busy);
    assert.deepEqual(await cdp.eval('fixture.batches[0].map(row=>row.name)'),['localcopy-1.vasp']);
    assert.deepEqual(await firstXYZ('fixture.batches[0][0].text'),[1,2,3]);
    noRemote();
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS restore: confirmed native write still completes; only the restored local range is exported');
};
