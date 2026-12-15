'use strict';
// RDT_ENTRY_REFRESH_ONLY=1 node tools/test_structure_live.js <Chromium>
// Synthetic hand-checkable fixture only: a single Si atom, x = the frame index.
// Counts test entry eligibility, not trajectory calculations or real service I/O.
module.exports=async function entryRefresh({cdp,wait,assert,f,clickText}) {
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await cdp.eval(`(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        const state=window.entryFixture={reads:[],calls:[],seq:0};
        const noAction=label=>()=>{state.calls.push(label);throw Error('Unexpected action: '+label)};
        state.attach=()=>{
            const version=++state.seq;
            const dispose=mountWorkbench(host,{path:'entry-refresh.xyz',offline:true,sessionKey:'entry-refresh',
                source:{format:'xyz',trajectory:true,count:1,indexing:true,
                    watchIndex(fn){state.index=fn;},
                    async getFrame(i){state.reads.push([version,i]);return {step:i,units:'angstrom',
                        cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],
                        atoms:[{id:1,element:'Si',position:[i,0,0]}]};},
                    computePaths:noAction('paths'),computeMsd:noAction('msd')},
                onClose:noAction('close'),onExport:noAction('export'),onExportBatch:noAction('batch')});
            state.dispose=dispose;
        };
        state.group=key=>host.querySelector('[data-entry-guide="'+key+'"]');
        state.tools=key=>[...state.group(key).querySelectorAll('[data-entry-tool]')].map(n=>n.dataset.entryTool);
        state.ids=()=>[state.tools('analysis'),state.tools('export')];
        state.attach();
    })()`);
    const first=[['coordination','selection'],['preflight']];
    const multi=[['paths','msd'],['preflight','batch']];
    const ids=()=>cdp.eval('entryFixture.ids()');
    const ready=()=>wait('first Si frame','!!entryFixture.dispose.currentFrame()');
    await ready();
    assert.deepEqual(await ids(),first);
    await cdp.eval(`(()=>{
        const s=entryFixture;
        s.old=s.group('analysis').querySelector('[data-entry-tool="coordination"]');
        s.field=document.querySelector('.swb-timeline input[type="text"]');
        if (!s.field.getClientRects().length) document.querySelector('.swb-timeline .swb-seek-toggle').click();
        s.field.value='478';s.field.focus();
        if (document.activeElement!==s.field) throw Error('Step input is not focusable');
        s.initial=s.dispose.currentFrame();
        s.storage=JSON.stringify(localStorage);
        s.index({count:2,indexing:true});
    })()`);
    assert.deepEqual(await ids(),multi,'second indexed frame should enable the correct shortcuts without switching frames');
    assert.ok(await cdp.eval('document.activeElement===entryFixture.field && entryFixture.field.value==="478"'));
    assert.ok(await cdp.eval('!entryFixture.old.isConnected'));
    await clickText('.swb [role=tab]','分析');
    await cdp.eval(`(()=>{
        const s=entryFixture;
        s.msd=s.group('analysis').querySelector('[data-entry-tool="msd"]');
        s.msd.focus();
        s.index({count:3,indexing:false});
        s.old.click();
    })()`);
    assert.ok(await cdp.eval('entryFixture.msd.isConnected && document.activeElement===entryFixture.msd'),
        'ordinary updates must not replace shortcuts or steal keyboard focus');
    await cdp.eval(`entryFixture.index({count:3,indexing:false,indexError:'轨迹源文件已变化'})`);
    assert.deepEqual(await ids(),[['coordination'],['preflight']],'a changed source cannot advertise cross-frame operations');
    assert.ok(await cdp.eval('entryFixture.group("analysis").innerText.includes("源轨迹已变化")'));
    assert.ok(await cdp.eval('document.activeElement===entryFixture.group("analysis")'),
        'removal of a focused action should leave focus on the guide, not trigger a new tool');
    assert.ok(await cdp.eval('entryFixture.initial===entryFixture.dispose.currentFrame() && JSON.stringify(localStorage)===entryFixture.storage'));
    await cdp.eval(`(()=>{
        const s=entryFixture;
        s.msd.click();
        s.late=s.index;
        s.dispose();s.attach();
    })()`);
    await ready();
    await cdp.eval('entryFixture.late({count:3,indexing:false,indexError:"轨迹源文件已变化"})');
    assert.deepEqual(await ids(),first,'late index events cannot affect a newly opened source');
    await clickText('.swb [role=tab]','导出');
    await cdp.eval(`(()=>{
        const s=entryFixture;
        s.group('export').querySelector('[data-entry-tool="preflight"]').focus();
        s.index({count:3,indexing:false});
    })()`);
    assert.deepEqual(await ids(),multi);
    assert.equal(await cdp.eval('document.activeElement.dataset.entryTool'),'preflight',
        'the same still-valid export shortcut keeps focus');
    assert.deepEqual(await cdp.eval('entryFixture.reads'),[[1,0],[2,0]]);
    assert.deepEqual(await cdp.eval('entryFixture.calls'),[]);
    await cdp.eval('entryFixture.dispose();delete window.entryFixture');
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS synthetic Si: asynchronous index, source invalidation, focus and stale-session isolation');
};
