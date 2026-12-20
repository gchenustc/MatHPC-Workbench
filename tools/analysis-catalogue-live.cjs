'use strict';
// RDT_ANALYSIS_CATALOGUE_ONLY=1 node tools/test_structure_live.js <Chromium>
// Offline Edge fixture: three synthetic XDATCAR frames. Navigation and saved
// session metadata only; no trajectory analysis or external services.
module.exports=async({cdp,wait,nav,assert,button,click,clickText,set,listing,openSource,frame})=>{
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();await openSource();await frame(1,4);
    const call=fn=>cdp.eval('('+fn.toString()+')()');
    const choose=id=>click('.swb-section-choice[data-section='+id+']');
    const tool=id=>click('[data-work-tool='+id+']');
    const state=()=>call(()=>({
        tab:document.querySelector('.swb-section-choice[aria-pressed=true]')?.dataset.section,
        current:document.querySelector('.swb-inspector-shell').dataset.current,
        focus:document.activeElement.dataset.workTool
    }));
    const back=()=>click('.swb-analysis-back');
    const restore=async()=>{
        await button('会话管理');await set('已保存会话','quick');await button('恢复所选会话');
        await wait('restored quick session','document.querySelector(".swb-status").textContent.includes("已恢复上次保存的会话") && document.querySelector(".swb-inspector-shell").dataset.current==="network"');
    };
    await clickText('.swb [role=tab]','分析');await choose('motion');await tool('network-trajectory');
    await button('保存会话');await wait('quick session saved','document.querySelector(".swb-status").textContent.includes("已保存会话")');

    const saved=await call(()=>{
        const key=Object.keys(localStorage).find(k=>k.startsWith('rdt.structure.session.v1:'));
        const data=JSON.parse(localStorage.getItem(key));
        window.catalogueFixture={key,data};
        return [data.toolTasks.analysis,data.toolTasks.analysisGroup];
    });
    assert.deepEqual(saved,['network','motion']);
    const checkBack=async(tab,focus)=>{
        const selected=await state();
        assert.equal(selected.current,'network');
        assert.equal(selected.tab,tab);
        await back();
        const view=await state();
        assert.equal(view.tab,tab);
        assert.equal(view.current,'');
        assert.equal(view.focus,focus);
        assert.ok(await call(()=>document.activeElement.closest('.is-selected-section')!==null));
    };
    await checkBack('motion','network-trajectory');
    await choose('structure');await tool('network');
    await restore();await checkBack('motion','network-trajectory');
    // Old snapshots have no category or no toolTasks at all. Unavailable or
    // unrelated categories may not trap the user in a different tools list.
    for(const category of ['structure','obsolete','interaction',null,'legacy']){
        await cdp.eval(`(()=>{
            const {key,data}=window.catalogueFixture,s=structuredClone(data);
            const category=${JSON.stringify(category)};
            if(category==='legacy'){delete s.toolTasks;s.toolTab=2;}
            else if(category===null)delete s.toolTasks.analysisGroup;
            else s.toolTasks.analysisGroup=category;
            localStorage.setItem(key,JSON.stringify(s));
        })()`);
        await choose('motion');await tool('paths');
        await restore();await checkBack('structure','network');
    }
    await call(()=>{
        const {key,data}=window.catalogueFixture;
        localStorage.setItem(key,JSON.stringify(data));
    });
    const sections={
        structure:[['plane','coordination'],['symmetry','powder-xrd'],['environment','network'],['energy']],
        motion:[['paths','msd'],['events','solvent-shell','network-trajectory']],
        interaction:[['rdf','hbond'],['electronic','spectra','density']]
    };
    const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    for(const [width,height,deviceScaleFactor] of [[1360,850,1],[390,640,2]]){
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});await settle();
        if(await call(()=>!!document.querySelector('.swb-find-tools')?.offsetWidth &&
            !document.querySelector('.swb-inspector-shell')?.offsetWidth))await click('.swb-find-tools');
        for(const lang of ['zh-CN','en']){
            await cdp.eval('window.rdtLocale.setLanguage('+JSON.stringify(lang)+')');await settle();
            for(const [name,expected] of Object.entries(sections)){
                await choose(name);await settle();
                const view=await call(()=>{
                    const root=document.querySelector('.swb-analysis-category.is-selected-section');
                    const groups=[...root.querySelectorAll('.swb-analysis-link-group')];
                    const titles=groups.map(group=>document.getElementById(group.getAttribute('aria-labelledby')));
                    const rail=document.querySelector('.swb-inspector');
                    return {
                        names:titles.map(n=>n.innerText),
                        rows:groups.map(group=>[...group.querySelectorAll('button')].map(n=>n.dataset.workTool)),
                        visible:[...titles,...root.querySelectorAll('.swb-analysis-links button')].every(n=>n.offsetWidth>0 && n.scrollWidth<=n.clientWidth+1),
                        overflow:rail.scrollWidth-rail.clientWidth
                    };
                });
                assert.deepEqual(view.rows,expected);
                assert.ok(view.visible && view.overflow<=1,JSON.stringify({width,lang,name,view}));
                assert.ok(view.names.every(label=>label.trim() && /[\u4e00-\u9fff]/u.test(label)===(lang==='zh-CN')));
            }
            await choose('compare');
            assert.equal(await call(()=>document.querySelectorAll('.is-selected-section .swb-analysis-link-group').length),0);
            assert.ok(await call(()=>document.querySelector('[data-work-tool=compare]').offsetWidth>0));
        }
    }
    console.log('PASS: synthetic XDATCAR analysis catalogue, shared shortcut, legacy fallback and bilingual layouts');
};
