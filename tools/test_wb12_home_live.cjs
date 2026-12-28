'use strict';

// Real renderer, synthetic in-memory server settings only. Never connect or select actual files.
module.exports=async({cdp,f,wait,assert,screenshot})=>{
    const q=JSON.stringify, run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const root='#homeWorkspaceTools',tabs=['structure','inputs','results','visuals','jobs','help'];
    const tab=id=>'#home-tool-tab-'+id;
    const active=()=>cdp.eval('document.querySelector('+q(root+' [role=tab][aria-selected=true]')+')?.dataset.homeToolGroup');
    const settle=()=>cdp.eval('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))');
    const visible=selector=>wait('visible '+selector,'!!document.querySelector('+q(selector)+')?.getClientRects().length');
    async function tap(selector){
        await visible(selector);
        const point=await run(selector=>{
            const node=document.querySelector(selector);
            if(node.disabled||node.closest('[hidden]'))throw Error('Hidden or disabled: '+selector);
            node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
            const r=node.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!node.contains(document.elementFromPoint(x,y)))throw Error('Obscured: '+selector+' at '+x+','+y);
            return {x,y};
        },selector);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    }
    async function key(key,code){
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',
            {type,key,code:key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code});
    }
    const language=locale=>cdp.eval('window.rdtLocale.setLanguage('+q(locale)+')');
    const select=async id=>{await tap(tab(id));assert.equal(await active(),id);};
    const initial=await cdp.eval('({servers:structuredClone(db.servers),locale:document.documentElement.lang})');
    assert.ok(Array.isArray(initial.servers),'fixture database');
    const configured=initial.servers.length?initial.servers:[{id:'wb12-fixture',name:'WB-12 test only',host:'test.invalid',port:22,user:'fixture',mode:'key',start:'/fixture'}];
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await cdp.eval("window.wb12PickerCalls=0;window.wb12PickerSpy=e=>{if(e.target.matches?.('input[type=file]'))window.wb12PickerCalls++};document.addEventListener('click',window.wb12PickerSpy,true)");
    try{
        for(const areServers of [false,true]){
            // Change only the test page's synthetic database, not saved preferences.
            await run(servers=>{db.servers=servers;render();},areServers?configured:[]);
            for(const width of [390,720,1280]){
                await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
                for(const locale of ['zh-CN','en']){
                    await language(locale);await settle();
                    await visible(root);
                    for(const id of ['#firstLocal','#homeNewStructure','#homeCalculationInputs',areServers?'#resumeFiles':'#first'])await visible(id);
                    const state=await run(({root,tabs})=>{
                        const host=document.querySelector(root),buttons=[...host.querySelectorAll('[role=tab]')];
                        const apiOk=buttons.every(tab=>{
                            const pane=document.getElementById(tab.getAttribute('aria-controls'));
                            return pane?.getAttribute('aria-labelledby')===tab.id && pane.hidden===(tab.getAttribute('aria-selected')!=='true');
                        });
                        const duplicates=['homeInputWorkflows','homeRunReceipt','homeFeatureFavorites','homeFeatureCompare','homeFeatureViews']
                            .filter(id=>document.querySelectorAll('#'+id).length!==1);
                        return {ids:buttons.map(t=>t.dataset.homeToolGroup),active:buttons.filter(t=>t.tabIndex===0).length,duplicates,apiOk,
                            hubCount:document.querySelectorAll('#app [data-start=inputs-hub]').length,
                            bounds:host.getBoundingClientRect().right, width:host.clientWidth, scroll:host.scrollWidth,
                            heading:document.querySelector('#home-workspace-title').textContent.trim(),
                            lead:!!document.querySelector('#app .rdt-welcome #homeCalculationInputs'),
                            catalogTitle:!!document.querySelector('.rdt-home-title #homeInputWorkflows')};
                    },{root,tabs});
                    assert.deepEqual(state.ids,tabs);
                    assert.equal(state.active,1);assert.deepEqual(state.duplicates,[]);
                    assert.ok(state.apiOk&&state.lead&&!state.catalogTitle);assert.equal(state.hubCount,1);
                    assert.ok(state.bounds<=width+1 && state.scroll<=state.width+2,JSON.stringify({state,width,locale}));
                    assert.equal(state.heading,locale==='en'?'Workbench tools':'工作台工具');
                    assert.equal(await cdp.eval('!!document.getElementById("add")'),areServers);
                    const picker=await cdp.eval('window.wb12PickerCalls'),calls=f.calls.length;
                    for(const group of tabs)await select(group);
                    await select('results');
                    await visible('#homeResultsHint');
                    assert.equal(await cdp.eval('document.querySelector("#homeResultsHub").getAttribute("aria-describedby")'),'homeResultsHint');
                    assert.equal(await cdp.eval('document.getElementById("homeResultsHint").textContent'),
                        locale==='en'?'Review outputs, compare cases or calculate thermal corrections.':'查看输出、对比算例或计算热修正。');
                    assert.equal(await cdp.eval('document.body.dataset.workspace'),'home');
                    assert.equal(await cdp.eval('window.wb12PickerCalls'),picker);
                    assert.deepEqual(f.calls.slice(calls),[],'changing categories must not call the fixture server');
                }
            }
            await select('inputs');
            await cdp.eval('document.querySelector("#home-tool-tab-inputs").focus()');
            await key('ArrowRight',39);assert.equal(await active(),'results');
            assert.equal(await cdp.eval('document.activeElement.id'),'home-tool-tab-results');
            await language('zh-CN');assert.equal(await active(),'results');
            assert.equal(await cdp.eval('document.activeElement.id'),'home-tool-tab-results');
            await cdp.eval('setDarkMode(!darkMode)');
            await wait('theme redraw retains category and focused tab','document.activeElement?.id==="home-tool-tab-results"');
            assert.equal(await active(),'results');
            for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',
                {type,key:'k',code:'KeyK',modifiers:2,windowsVirtualKeyCode:75,nativeVirtualKeyCode:75});
            await visible('dialog.rdt-quick[open]');
            await key('Escape',27);
            await wait('exit quick search','!document.querySelector("dialog.rdt-quick[open]")');
            assert.equal(await active(),'results');
            await key('End',35);assert.equal(await active(),'help');
            await key('Home',36);assert.equal(await active(),'structure');
            await key('Tab',9);assert.equal(await cdp.eval('document.activeElement.id'),'homeStructureHub');
            // The browser restores focus synchronously, but the dialog's close
            // event arrives later. A newer keyboard destination must win.
            await wait('previous search disposed','!document.querySelector("dialog.rdt-quick")');
            await select('results');
            await cdp.eval('document.querySelector("#home-tool-tab-results").focus()');
            for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',
                {type,key:'k',code:'KeyK',modifiers:2,windowsVirtualKeyCode:75,nativeVirtualKeyCode:75});
            await visible('dialog.rdt-quick[open]');
            await run(()=>{
                document.querySelector('dialog.rdt-quick[open]').close();
                document.getElementById('home-tool-tab-results').dispatchEvent(
                    new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));
            });
            await wait('delayed search close','!document.querySelector("dialog.rdt-quick")');
            assert.equal(await active(),'structure');
            assert.equal(await cdp.eval('document.activeElement.id'),'home-tool-tab-structure');
            await tap('#homeCatalogTools summary');await visible('#homeFeatureFavorites');
            await tap('#homeCatalogTools summary');
        }
        // A newer category click wins over a pending earlier catalog navigation.
        await select('structure');
        await cdp.eval("document.querySelector('#home-tool-open-structure').click();document.querySelector('#home-tool-tab-inputs').click()");
        await settle();
        assert.equal(await cdp.eval('document.body.dataset.workspace'),'home');
        assert.equal(await active(),'inputs');
        await tap('#home-tool-open-inputs');
        await wait('open the feature catalog','document.body.dataset.workspace==="features" && !!document.querySelector(".rdt-features")');
        await tap('#sidebar [data-nav=home]');
        await wait('return with focus at prior visible action','document.activeElement?.id==="home-tool-open-inputs"');
        assert.equal(await active(),'inputs');
        if(screenshot)await screenshot('wb12-home-tools-zh','#homeWorkspaceTools');
        // A same-page theme pass must not leave a focus receipt after a normal
        // route change, unlike the explicit return from a workspace catalog.
        await cdp.eval('setDarkMode(!darkMode)');
        await wait('theme pass keeps catalog return target','document.activeElement?.id==="home-tool-open-inputs"');
        await tap('#sidebar [data-nav=settings]');
        await wait('navigate to settings','document.body.dataset.workspace==="settings"');
        await tap('#sidebar [data-nav=home]');
        await visible(root);await settle();
        assert.equal(await active(),'inputs');
        assert.equal(await cdp.eval('document.activeElement?.dataset.nav'),'home','normal navigation does not restore a stale tool focus');
        await cdp.eval("window.wb12ReceiptPick=window.rdtNative.pickLocal;window.wb12ReceiptCalls=0;window.rdtNative.pickLocal=async()=>{window.wb12ReceiptCalls++;return {cancelled:true}}");
        try{
            await select('results');
            const receipt='dialog[data-wb11-flow="receipt"][open]';
            const previousPicks=await cdp.eval('window.wb12PickerCalls');
            await tap('#homeRunReceipt');
            await wait('directly open the Local receipt review','document.body.dataset.workspace==="local" && !!document.querySelector('+q(receipt)+')');
            assert.equal(await cdp.eval('window.wb12ReceiptCalls'),0,'open review must not select results');
            assert.equal(await cdp.eval('window.wb12PickerCalls'),previousPicks,'open review must not select a run receipt');
            assert.match(await cdp.eval('document.activeElement?.textContent'),/选择运行清单|Choose a run receipt/);
            await key('Escape',27);
            await wait('Escape returns focus to the visible Local results section','!document.querySelector('+q(receipt)+') && document.activeElement?.id==="localResultsTools"');
            await cdp.eval('window.rdtNative.pickLocal=undefined');
            await tap('#sidebar [data-nav=home]');
            assert.equal(await active(),'results');
            await visible('#homeReceiptUnavailable');
            assert.deepEqual(await cdp.eval('["aria-disabled","aria-describedby"].map(a=>document.getElementById("homeRunReceipt").getAttribute(a))'),
                ['true','homeReceiptUnavailable']);
            assert.match(await cdp.eval('document.getElementById("homeReceiptUnavailable").textContent'),/桌面程序|desktop app/);
            await cdp.eval('document.querySelector("#home-tool-tab-results").focus()');
            await key('Tab',9);await key('Tab',9);
            assert.equal(await cdp.eval('document.activeElement?.id'),'homeRunReceipt','disabled reason is keyboard reachable');
            await key('Enter',13);await settle();
            assert.equal(await cdp.eval('document.body.dataset.workspace'),'home','no picker: neither navigate nor start a Web substitute');
            assert.equal(await cdp.eval('window.wb12PickerCalls'),previousPicks);
        }finally{
            await cdp.eval('window.rdtNative.pickLocal=window.wb12ReceiptPick;delete window.wb12ReceiptPick;delete window.wb12ReceiptCalls');
        }
        console.log('PASS WB12 Overview 2 states × 3 widths × 2 languages; actual tabs, direct receipt review, accessible hint, both focus returns and no implicit file selection.');
    } finally {
        await cdp.eval("document.removeEventListener('click',window.wb12PickerSpy,true);delete window.wb12PickerSpy;delete window.wb12PickerCalls");
        await run(servers=>{db.servers=servers;render();},initial.servers);
        await language(initial.locale);
        await cdp.send('Emulation.clearDeviceMetricsOverride');
    }
};
