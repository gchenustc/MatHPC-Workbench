// Real renderer; synthetic Si/O/N fixture from workspace-live.cjs. No remote writes.
module.exports=async({cdp,wait,pointer,key,size,settle,language,assert,screenshot})=>{
    const state=()=>cdp.eval('[document.querySelector(".swb-inspector-shell").dataset.tab,document.querySelector(".swb-inspector-shell").dataset.current]');
    const search=async term=>{
        await key('k',2);
        await wait('focused workbench search','document.activeElement.matches(".swb-feature-guide input[type=search]")');
        await cdp.eval('document.activeElement.value='+JSON.stringify(term)+';document.activeElement.dispatchEvent(new Event("input"))');
        await settle();
    };
    const visible=selector=>cdp.eval('!!document.querySelector('+JSON.stringify(selector)+')?.offsetWidth');
    const task=id=>'[data-work-tool="'+id+'"]';
    const tab=index=>'.swb-inspector-shell [role=tab]:nth-of-type('+index+')';
    const guideOpen=()=>cdp.eval('document.querySelector(".swb-feature-guide").open');
    const firstTitle=()=>cdp.eval('document.querySelector(".swb-feature-entry.is-first-match button")?.textContent');
    const reveal=async selector=>{
        await cdp.eval('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"nearest"})');
        await settle();await pointer(selector);
    };
    const focused=selector=>cdp.eval('document.activeElement.matches('+JSON.stringify(selector)+')');
    async function checkLocaleMatch(w,lang){
        // A language change can arrive from another window while typing.
        // Enter must activate the visible match, not a newly ranked keyword.
        const [query,title,to,translated,panel]=lang==='en'
            ? ['bond','Bond appearance','zh-CN','键外观','bonds']
            : ['atom','结构外观','en','Structure appearance','atoms'];
        const label=lang+' '+w+' '+query;
        await search(query);
        assert.equal(await firstTitle(),title,label);
        await language(to);
        assert.ok(await focused('.swb-feature-guide input[type=search]'),label);
        assert.equal(await cdp.eval('document.activeElement.value'),query,label);
        assert.equal(await firstTitle(),translated,label);
        await key('Enter');
        assert.deepEqual(await state(),['display',panel],label);
        assert.equal(await guideOpen(),false,label);
        await key('Escape');
        await language(lang);
    }
    async function checkAnalysisFocus(w,lang){
        const label=lang+' '+w+' RDF',drawer=w!==1360;
        assert.equal(await visible('.swb-find-tools'),drawer,label+' layout');
        assert.equal(await visible('.swb-inspector-shell'),!drawer,label+' initial drawer');
        // A search from the canvas must focus the same control as a wide layout.
        // Repeating it with the drawer open must not leave a pending refocus.
        for(let pass=0;pass<2;pass++){
            await search('RDF');await key('Enter');
            assert.deepEqual(await state(),['analysis','rdf'],label);
            assert.equal(await guideOpen(),false,label);
            assert.ok(await focused('.swb-analysis-back'),label+' focus, pass '+pass);
        }
        for(const type of ['keyDown','keyUp'])
            await cdp.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await settle();
        assert.ok(await focused('.swb-analysis-bar .swb-help-anchor'),label+' Tab after RDF');
        await key('Escape');
        assert.equal(await cdp.eval('document.querySelector(".swb-view").inert'),false,label);
        assert.ok(await focused(drawer?'.swb-find-tools':'.swb-analysis-bar .swb-help-anchor'),label+' Escape');
        if(drawer){
            await search('XRD');await key('Enter');
            assert.deepEqual(await state(),['analysis','powder-xrd'],lang+' '+w+' XRD');
            assert.ok(await focused('.swb-analysis-back'),lang+' '+w+' XRD focus');
            await key('Escape');
            assert.ok(await focused('.swb-find-tools'),lang+' '+w+' XRD Escape');
        }
    }
    await screenshot('task-nav-display');
    await search('RDF');
    const before=await state();
    await cdp.eval('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",isComposing:true,bubbles:true,cancelable:true}))');
    await settle();
    assert.deepEqual(await state(),before);
    assert.ok(await guideOpen(),'composition must not dismiss the guide');
    assert.equal(await visible('.swb-feature-shortcuts'),false);
    assert.equal(await firstTitle(),'RDF 与配位统计');
    await screenshot('task-nav-search');
    await key('Enter');
    assert.deepEqual(await state(),['analysis','rdf']);
    assert.equal(await guideOpen(),false);
    await search('结构对比');await key('Enter');
    assert.deepEqual(await state(),['analysis','compare']);
    await search('ＳＶＧ');await key('Enter');
    assert.deepEqual(await state(),['export','image']);
    await search('not-a-supported-analysis-999');await key('Enter');
    assert.deepEqual(await state(),['export','image']);
    assert.ok(await guideOpen());
    await search('');
    assert.ok(await visible('.swb-feature-shortcuts'));
    assert.equal(await firstTitle(),undefined);
    await key('Escape');
    assert.equal(await guideOpen(),false);
    await pointer(tab(3));await screenshot('task-nav-edit');
    const names=await cdp.eval('[...document.querySelectorAll(".swb-task-options:not([hidden]) .swb-task-group")].map(g=>g.getAttribute("aria-label"))');
    assert.deepEqual(names,['坐标与约束','晶体建模','界面建模','建模工具']);
    await pointer(tab(5));await screenshot('task-nav-export');
    assert.equal(await visible(task('batch')),false,'single-frame source must not grow a batch action');
    await cdp.eval('window.openStudio(12)');
    await wait('trajectory','document.querySelector(".swb-frame-label")?.textContent.includes("32 个原子")');
    await settle();
    const expected={
        1:['material','atoms','atom-colors','presets','bonds','cutoff','markers','periodic','wire','vacuum-compression','section','annotations','measure'],
        3:['edit-atom','rigid','constraints','edit-cell','slab','doping','defects','adsorption','interface-match','water-layer','recipes'],
        5:['frame','calculation','preflight','batch','image','movie']
    };
    let clicks=0;
    for(const lang of ['zh-CN','en']){
        await language(lang);
        await cdp.eval('document.documentElement.dataset.theme='+JSON.stringify(lang==='en'?'dark':'light'));
        for(const [w,h,dpr] of [[1360,850,1],[800,600,1.5],[720,540,1.25],[520,720,1.25],[390,640,2]]){
            await size(w,h,dpr);await settle();
            const drawer=await visible('.swb-find-tools');
            if([1360,520,390].includes(w))await checkAnalysisFocus(w,lang);
            if(w===1360 || w===390)await checkLocaleMatch(w,lang);
            if(drawer)await pointer('.swb-find-tools');
            for(const [index,ids] of Object.entries(expected)){
                await pointer(tab(index));
                if(lang==='en' && w===1360 && index==='3')await screenshot('task-nav-edit-en');
                const checks=await cdp.eval(`(()=>{
                    const strip=document.querySelector('.swb-task-options:not([hidden])');
                    const controls=[...strip.querySelectorAll('button[data-work-tool]')];
                    const nav=strip.closest('nav'),pane=document.querySelector('.swb-inspector');
                    const groups=[...strip.querySelectorAll('[role=group]')];
                    return {
                        ids:controls.map(n=>n.dataset.workTool),
                        dangling:controls.filter(n=>document.getElementById(n.getAttribute('aria-controls'))?.dataset.workPanel!==n.dataset.workTool).length,
                        empty:groups.filter(g=>!g.querySelector('[data-work-tool]')).length,
                        overflow:[nav,...controls,...groups].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.innerText),
                        height:pane.clientHeight,
                        text:nav.innerText
                    };
                })()`);
                const label=lang+' '+w+' '+index;
                assert.deepEqual(checks.ids,ids,label);
                assert.equal(checks.dangling,0,label);
                assert.equal(checks.empty,0,label);
                assert.deepEqual(checks.overflow,[],label);
                assert.ok(checks.height>=95,label+' '+checks.height);
                if(lang==='en')assert.doesNotMatch(checks.text,/[\u3400-\u9fff]/u,label);
                for(const id of (w===1360?ids:[ids[0],ids.at(-1)])){
                    await reveal(task(id));
                    assert.equal((await state())[1],id,label);
                    assert.equal(await cdp.eval('document.activeElement.dataset.workTool'),id,label);
                    assert.equal(await visible('[data-work-panel="'+id+'"].is-current-task'),true,label);
                    clicks++;
                }
            }
            if(drawer)await pointer('.swb-back-to-view');
        }
    }
    await search('diffusion');await key('Enter');
    assert.deepEqual(await state(),['analysis','msd']);
    await key('Escape');
    assert.equal(await cdp.eval('document.querySelector(".swb-view").inert'),false);
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS synthetic structure navigation: grouped tasks, IME, locale-safe Enter, RDF/XRD focus/Tab/Escape, short aliases, full-width search, bilingual narrow layouts, clicks',clicks);
};
