'use strict';

// RDT_STRUCTURE_RECOVERY_ONLY=1. The renderer and normal workbench route are
// real. The desktop picker and contents of its chosen files are in memory.
module.exports=async ({cdp,f,wait,nav,assert,button,click,clickText,set,source,listing,openSource,frame})=>{
    const restore='.swb-restore-previous',save='.swb-export .swb-save-actions .swb-primary';
    const evaluate=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const ready=()=>wait('recovery and export available',
        'document.querySelector(".swb-restore-previous:enabled")?.offsetWidth && document.querySelector("'+save+':enabled")?.offsetWidth');
    const status=part=>wait('workbench feedback: '+part,
        'document.querySelector(".swb-status:not([hidden])")?.textContent.includes('+JSON.stringify(part)+')');
    const enter=async()=>{
        await listing();await openSource();await frame(1,4);
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=frame]');
        await wait('export current frame','document.querySelector("'+save+':enabled")?.offsetWidth');
    };
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('synthetic server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');
    const original=f.files.get(source);
    await enter();
    assert.equal(await cdp.eval('typeof window.rdtNative.restoreStructurePrevious'),'undefined');
    assert.ok(!await cdp.eval('document.querySelector(".swb-restore-previous")?.offsetWidth'),
        'an older client must not advertise an unsupported chooser');
    await button('关闭工作台');await listing();

    await evaluate(()=>{
        const bridge=window.rdtNative,originalSave=bridge.saveStructure;
        const state=fixture.localRecovery={choosers:[],saves:[],current:'older copy',previous:null};
        const path='C:/fixture-local/selected frame.vasp';
        bridge.saveStructure=async(name,text,options)=>{
            state.saves.push({name,text,options});
            if(state.saves.length===1)return {path:'C:/fixture-local/new.vasp'};
            state.previous=state.current;state.current=text;
            return {path,replaced:true,recoverable:true};
        };
        bridge.restoreStructurePrevious=(...args)=>new Promise(resolve=>{
            state.choosers.push(args);
            fixture.answerRecovery=answer=>{
                delete fixture.answerRecovery;
                if(answer==='cancel')return resolve({cancelled:true});
                if(answer==='error')return resolve({error:'测试文件在覆盖后已发生变化'});
                if(answer==='invalid')return resolve({path}); // a path alone is not a restore receipt
                state.current=state.previous;
                resolve({path,restored:true});
            };
        });
        fixture.stopRecovery=()=>{bridge.saveStructure=originalSave;delete bridge.restoreStructurePrevious;};
    });
    const state=()=>cdp.eval('fixture.localRecovery');
    const exportLocal=async()=>{
        await click(save);
        if(await cdp.eval('!document.querySelector(".swb-review").hidden'))await button('接受警告并导出');
    };
    const choose=async(answer,count,message)=>{
        await click(restore);
        await wait('one pending native chooser','typeof fixture.answerRecovery==="function"');
        assert.equal(await cdp.eval('document.querySelector(".swb-restore-previous").disabled'),true);
        assert.equal(await cdp.eval('document.querySelector("'+save+'").disabled'),true);
        await evaluate((a,b)=>{document.querySelector(a).click();document.querySelector(b).click();},restore,save);
        assert.deepEqual((await state()).choosers,Array.from({length:count},()=>[]),
            'exactly one chooser invocation, no renderer-selected path');
        await evaluate(answer=>fixture.answerRecovery(answer),answer);
        await status(message);await ready();
    };
    try{
        await enter();await ready();
        assert.equal(await cdp.eval('document.querySelector(".swb-restore-previous").textContent.trim()'),'恢复本机上一版');
        assert.deepEqual((await state()).choosers,[],'opening the panel never starts recovery');
        await set('格式','poscar');await set('保存位置','local');
        await exportLocal();await status('已导出当前帧');await ready();
        assert.doesNotMatch(await cdp.eval('document.querySelector(".swb-status").textContent'),/上一版/);
        await exportLocal();await status('已覆盖保存。已保存上一版，可在这里恢复。');await ready();
        const saved=await state();
        assert.equal(saved.saves.length,2);assert.match(saved.current,/Si\s+O/);
        assert.deepEqual(saved.saves[1].options,{allowReplace:true});
        assert.equal(saved.previous,'older copy');assert.deepEqual(saved.choosers,[]);
        await choose('cancel',1,'已取消恢复。');assert.equal((await state()).current,saved.current);
        await choose('error',2,'测试文件在覆盖后已发生变化');assert.equal((await state()).current,saved.current);
        await choose('invalid',3,'未收到恢复结果。');assert.equal((await state()).current,saved.current);
        await choose('restore',4,'已恢复本机上一版');
        assert.match(await cdp.eval('document.querySelector(".swb-status").textContent'),/重新打开/);
        const result=await state();assert.equal(result.choosers.length,4);
        assert.equal(result.current,'older copy');assert.deepEqual(result.saves,saved.saves);
        assert.equal(f.files.get(source),original,'the open trajectory is unchanged');
        assert.equal(f.calls.some(c=>/^structureExport/.test(c.action)),false,'no remote writes or overwrite probes');
        assert.deepEqual(f.unexpected,[]);
        console.log('PASS local recovery: capability, backup notice, no-argument chooser, busy guard, cancel, error, missing receipt and restore.');
    }finally{await cdp.eval('fixture.stopRecovery()');}
};
