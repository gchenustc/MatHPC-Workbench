'use strict';

// RDT_PREVIOUS_INSPECTION_ONLY=1. Normal workbench route; the synthetic native
// bridge returns receipts only. The disk-level cases are in test_previous_inspection.cjs.
module.exports=async ({cdp,f,wait,nav,assert,button,click,clickText,source,listing,openSource,frame})=>{
    const inspect='.swb-inspect-previous',restore='.swb-restore-previous';
    const save='.swb-export .swb-save-actions .swb-primary';
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    async function openExport() {
        await listing();await openSource();await frame(1,4);
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=frame]');
        await wait('current frame export available','document.querySelector("'+save+':enabled")?.offsetWidth');
    }
    await wait('fixture home','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('synthetic connection','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');
    const original=f.files.get(source);
    await call(()=>{
        const state=fixture.inspect={requests:[],restores:0,saves:0};
        window.rdtNative.restoreStructurePrevious=async()=>{state.restores++;return {cancelled:true};};
        window.rdtNative.saveStructure=async()=>{state.saves++;return {cancelled:true};};
    });
    await openExport();
    assert.ok(!await cdp.eval('document.querySelector(".swb-inspect-previous")?.offsetWidth'),
        'an older desktop supporting restore only must not offer inspection');
    await button('关闭工作台');await listing();
    await call(()=>{
        window.rdtNative.inspectStructurePrevious=(...args)=>new Promise(resolve=>{
            fixture.inspect.requests.push(args);fixture.inspect.answer=resolve;
        });
    });
    await openExport();
    const controls=[inspect,restore,save];
    const ready=()=>wait('all current-frame actions available',JSON.stringify(controls)+
        '.every(s=>document.querySelector(s+":enabled")?.offsetWidth)');
    await ready();
    assert.equal(await cdp.eval('document.querySelector(".swb-inspect-previous").textContent.trim()'),'比较本机上一版');
    assert.deepEqual(await cdp.eval('fixture.inspect.requests'),[],'opening a tab never reads a backup');
    async function compare(answer,expected) {
        const point=await call(async selector=>{
            const n=document.querySelector(selector);n.scrollIntoView({block:'center'});
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!n.contains(document.elementFromPoint(x,y)))throw Error('comparison control is obstructed');
            return {x,y};
        },inspect);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
        await wait('native comparison pending','typeof fixture.inspect.answer==="function"');
        assert.equal(await call(selectors=>selectors.every(s=>document.querySelector(s).disabled),controls),true);
        await call((selectors,receipt)=>{
            for(const s of selectors) document.querySelector(s).click();
            const {answer}=fixture.inspect;delete fixture.inspect.answer;answer(receipt);
        },controls,answer);
        await ready();
        const status=await cdp.eval('document.querySelector(".swb-status:not([hidden])")?.textContent');
        assert.match(status,expected);
        assert.doesNotMatch(status,/已恢复|已覆盖/,'an inspection must never be described as a replacement');
    }
    await compare({cancelled:true},/已取消/);
    await compare({error:'测试：当前文件已变化'},/当前文件已变化/);
    await compare({saved:true},/未能核实上一版/);
    await compare({inspected:true},/已比较两版，文件未改动/);
    await compare({inspected:true,saved:true},/已另存为新文件，当前文件和备份未改动/);
    const state=await cdp.eval('fixture.inspect');
    assert.deepEqual(state,{requests:[[],[],[],[],[]],restores:0,saves:0},'one no-argument native request per click');
    assert.equal(f.files.get(source),original,'synthetic source unchanged');
    assert.equal(f.calls.some(c=>/^structureExport/.test(c.action)),false,'no remote write or overwrite probe');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English inspection action',
        'document.querySelector(".swb-inspect-previous")?.textContent.trim()==="Compare previous local version"');
    assert.deepEqual(f.unexpected,[]);assert.deepEqual(cdp.errors,[]);
    console.log('PASS: comparison entry, native capability, safe pending state, cancellation, failure, view-only and Save As receipts.');
};
