'use strict';

// RDT_PHASE3_ONLY=1 RDT_FEATURE_INTENT_ONLY=1 node tools/test_structure_live.js <Edge>
// Use the fixture's real Local workspace with its synthetic XDATCAR. Intercept
// the desktop handoff to check the payload, then use the in-page renderer.
module.exports=async({assert,cdp,click,wait,open,screenshot})=>{
    const q=JSON.stringify;
    const visible=s=>wait(s,'!!document.querySelector('+q(s)+')?.offsetWidth');
    const listed=n=>wait('local list '+n,'document.querySelectorAll(".local-row").length==='+n+' && !document.querySelector(".local-desk")?.inert');
    const key=async(key,code,modifiers=0)=>{
        for (const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,modifiers,windowsVirtualKeyCode:code});
    };
    const find=async text=>{
        await cdp.eval('document.activeElement.blur()');
        await key('k',75,2);
        await visible('.rdt-quick[open] input');
        await cdp.send('Input.insertText',{text});
        await visible('#quickOptions .rdt-quick-item[aria-selected=true]');
    };
    const xrd='.swb-powder-xrd.is-current-task[open]';
    const close=async()=>{
        await cdp.eval('leaveStructure()');
        await visible('#localFiles');
        await wait('worker released','fixture.activeWorkers===0');
    };
    await cdp.eval('('+(()=>{
        const {pickLocal,readLocal}=window.rdtNative;
        fixture.opened=[];fixture.picks=[];fixture.choice='one';
        Object.assign(window.rdtNative,{
            pickLocal:kind=>{
                fixture.picks.push(kind);
                return fixture.choice==='cancel' ? Promise.resolve({cancelled:true}) : pickLocal(kind);
            },
            readLocal:async(action,data)=>{
                const result=await readLocal(action,data);
                if(action==='list' && fixture.choice==='one')result.entries=result.entries.filter(e=>e.name==='XDATCAR');
                return result;
            },
            openStructureWindow:async(_server,path,mode,focus)=>{fixture.opened.push([path,mode,focus]);return false;}
        });
    })+')()');
    // The Local toolbar is UI-only: language switches and container resizing
    // must not remount the controls, reopen a file or change the selected folder.
    await cdp.eval('fixture.originalToolbar=document.querySelector(".local-toolbar");true');
    for(const language of ['en','zh-CN']){
        await cdp.eval('window.rdtLocale.setLanguage('+q(language)+')');
        const en=language==='en';
        const mounted=await cdp.eval('('+(()=>{
            const bar=fixture.originalToolbar;
            return {same:bar===document.querySelector('.local-toolbar'),
                primary:bar.querySelector('.local-file-actions').getAttribute('aria-label'),
                groups:[...bar.querySelectorAll('.local-tool-group[role=group]')].map(group=>[
                    group.getAttribute('aria-label'),
                    ...[...group.querySelectorAll('button')].filter(b=>b.offsetWidth).map(b=>b.id)]),
                text:bar.innerText};
        })+')()');
        assert(mounted.same);assert.equal(mounted.primary,en?'Open and manage':'打开与管理');
        assert.deepEqual(mounted.groups,[
            [en?'Structures and trajectories':'结构与轨迹','localStructureTools'],
            [en?'Calculation results':'计算结果','localResultsTools'],
            [en?'Inputs and supporting files':'输入与配套文件','localInputsTools'],
            [en?'Plot studio':'科研绘图','localPlotsTools']]);
        if(en)assert.doesNotMatch(mounted.text,/[\u4e00-\u9fff]/);
        else assert.match(mounted.text,/科研绘图/);
        const align=await cdp.eval('('+(()=>{
            const labels=[...document.querySelectorAll(".local-row .local-filename")];
            const pos=labels.map(n=>n.getBoundingClientRect().left);
            return labels.length===8 && Math.max(...pos)-Math.min(...pos)<1;
        })+')()');
        assert(align,'icons and type badges must not center the filenames');
        const overflow=await cdp.eval('('+(()=>{
            const bar=fixture.originalToolbar,host=bar.closest('.local-space'),old=host.style.width;
            const faults=[];
            try{
                for(const width of [320,510,640,866,1160]){
                    host.style.width=width+'px';
                    const bounds=bar.getBoundingClientRect();
                    for(const node of bar.querySelectorAll('.local-file-actions button,.local-launch')){
                        const b=node.getBoundingClientRect();
                        if(!b.width || b.left<bounds.left-1 || b.right>bounds.right+1 || node.scrollWidth>node.clientWidth+1)
                            faults.push([width,node.id||node.textContent]);
                    }
                }
            }finally{host.style.width=old;}
            return faults;
        })+')()');
        assert.deepEqual(overflow,[],'visible toolbar actions fit without clipping');
        if(process.env.RDT_DOC_SCREENSHOTS)await screenshot('local-toolbar-'+language,'.local-toolbar',true);
    }
    await listed(8);
    // A command selected after its group became inert cannot launch a dialog.
    await find('VASP NEB');
    await cdp.eval('document.querySelector("#localVaspNeb").closest(".local-tool-group").inert=true');
    await key('Enter',13);
    await wait('stale action refused','!document.querySelector(".rdt-quick")');
    assert.equal(await cdp.eval('!!document.querySelector("dialog[open]")'),false);
    await cdp.eval('document.querySelector("#localVaspNeb").closest(".local-tool-group").inert=false');
    for(const [term,selector] of [['VASP NEB','.rs-neb-builder'],['VASP 热修正','.rs-thermal'],['验收交接 ZIP','.rs-handoff-audit']]){
        await find(term);await key('Enter',13);await visible(selector+'[open]');
        await click(selector+' [data-rs=close]');
        await wait('released '+term,'!document.querySelector('+q(selector+'[open]')+')');
    }
    assert.deepEqual(await cdp.eval('fixture.picks'),[]);
    console.log('Local toolbar: live language switching, five widths, stale command and direct tool launches passed.');
    await find('XRD');
    assert.deepEqual(await cdp.eval('fixture.picks'),[]);
    assert.match(await cdp.eval('document.querySelector("#quickOptions strong").textContent'),/XRD/);
    const capture=async language=>{
        if(!process.env.RDT_DOC_SCREENSHOTS)return;
        await cdp.eval('Promise.all(document.querySelector(".rdt-quick").getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})))');
        await screenshot('feature-intent-'+language,'.rdt-quick');
    };
    await capture('zh');
    await key('Enter',13);
    await visible(xrd);
    assert.deepEqual(await cdp.eval('fixture.opened'),[['/XDATCAR','structure',{kind:'catalog',featureId:'powder-xrd'}]]);
    assert.equal(await cdp.eval('document.querySelector(".swb-xrd-results")?.hidden'),true);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    await close();
    await cdp.eval('fixture.choice="cancel"');
    await find('MSD');await key('Enter',13);
    await wait('cancelled chooser','fixture.picks.length===2');
    await listed(2);
    assert.equal(await cdp.eval('fixture.opened.length'),1);
    assert.equal(await cdp.eval('!!document.querySelector("[data-local-feature]")'),false);
    await open('XDATCAR');
    await visible('.swb-frame-label');
    assert.equal(await cdp.eval('fixture.opened.at(-1)[2]'),undefined);
    assert.equal(await cdp.eval('!!document.querySelector("[data-work-panel=msd].is-current-task")'),false);
    await close();
    await cdp.eval('fixture.choice="many"');
    await click('#sidebar [data-nav=features]');
    await visible('[data-feature=powder-xrd] summary');
    await click('[data-feature=powder-xrd] summary');
    await click('[data-feature=powder-xrd] button');
    await visible('[data-local-feature=powder-xrd]');
    await listed(2);
    assert.equal(await cdp.eval('fixture.opened.length'),2);
    await open('XDATCAR');await visible(xrd);await close();
    await cdp.eval('fixture.choice="one"');
    await find('per-atom history');await key('Enter',13);
    await wait('LAMMPS prerequisite','document.querySelector(".swb-status")?.textContent.includes("LAMMPS dump")');
    await close();
    await cdp.eval('fixture.choice="many";window.rdtLocale.setLanguage("en")');
    await click('#sidebar [data-nav=home]');
    await visible('#downloadsHome');
    await click('#sidebar [data-nav=local]');
    await wait('English local actions','document.querySelector("#localArtifactHandoff")?.textContent.includes("Calculation file handoff")');
    await listed(2);
    await find('XRD');
    await wait('English palette','document.querySelector("#quickOptions strong")?.textContent==="Powder XRD comparison"');
    await capture('en');
    await key('Escape',27);
    await wait('palette closed','!document.querySelector(".rdt-quick")');
    await find('effective mass');await key('Enter',13);
    await visible('[data-local-feature=bands]');
    assert.match(await cdp.eval('document.querySelector("[data-local-feature=bands]").textContent'),/EIGENVAL/);
    assert.deepEqual(await cdp.eval('fixture.picks'),['files','files','files','files','folder']);
    assert.equal(await cdp.eval('fixture.opened.length'),4);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    console.log('Feature intent: first open, cancel, unrelated open, catalog multi-file, English folder guidance passed.');
    // The catalog's Structure entry is a hub, not a file picker. Cancel
    // must leave both the current folder and previous picker counts alone.
    await cdp.eval('fixture.choice="cancel"');
    for(const language of ['en','zh-CN']){
        await cdp.eval('window.rdtLocale.setLanguage('+q(language)+')');
        await click('#sidebar [data-nav=features]');
        await visible('[data-feature=structure] summary');
        if(process.env.RDT_DOC_SCREENSHOTS)await screenshot('v262-features-'+(language==='en'?'en':'zh'));
        const allIds='[...document.querySelectorAll("[data-feature]")].map(n=>n.dataset.feature)';
        const beforeSearch=await cdp.eval(allIds);
        try{
            for(const [width,height,deviceScaleFactor] of [[390,640,2],[520,720,1.25],[1360,860,1]]){
                await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
                const gap=await cdp.eval('('+(()=>{
                    const field=document.querySelector('#featureSearch'),icon=document.querySelector('.fc-search .rdt-symbol');
                    const start=field.getBoundingClientRect().left+field.clientLeft+parseFloat(getComputedStyle(field).paddingLeft);
                    return start-icon.getBoundingClientRect().right;
                })+')()');
                assert(gap>=4,language+' '+width+'px: search text must clear the icon; gap '+gap+'px');
                await cdp.eval('document.querySelector("#featureSearch").focus()');
                await cdp.send('Input.insertText',{text:'XRD'});
                const matches=await cdp.eval(allIds);
                assert(matches.includes('powder-xrd') && matches.length<beforeSearch.length);
                await key('Escape',27);
                assert(await cdp.eval('document.activeElement.id==="featureSearch" && !document.activeElement.value'));
                assert.deepEqual(await cdp.eval(allIds),beforeSearch);
                await click('[data-category=model]');
                await cdp.eval('document.querySelector("#featureSearch").focus()');
                await cdp.send('Input.insertText',{text:'RDF'});
                assert(await cdp.eval('!!document.querySelector(".fc-empty") && document.querySelector("[data-category=trajectory]").dataset.matches==="1"'));
                await click('[data-category=trajectory]');
                await click('[data-feature=rdf] summary');
                await click('[data-category=trajectory]');
                assert(await cdp.eval('document.querySelector("[data-feature=rdf]").open'),'reselecting a category keeps the card open');
                await cdp.eval('fixture.catalogAction=document.querySelector("[data-feature=rdf] button");fixture.catalogSearch=document.querySelector("#featureSearch");fixture.catalogSearch.focus();fixture.catalogSearch.setSelectionRange(1,2)');
                for(const choice of [language==='en'?'zh-CN':'en',language]){
                    await cdp.eval('window.rdtLocale.setLanguage('+q(choice)+')');
                    const state=await cdp.eval('('+(()=>{
                        const input=document.querySelector('#featureSearch'),cards=document.querySelectorAll('[data-feature]');
                        const filters=[...document.querySelectorAll('.fc-filters button')];
                        return [input===fixture.catalogSearch && document.activeElement===input,input.value,input.selectionStart,input.selectionEnd,
                            filters.find(b=>b.getAttribute('aria-pressed')==='true')?.dataset.category,
                            filters.every(b=>b.scrollWidth<=b.clientWidth+1 && b.scrollHeight<=b.clientHeight+1),
                            filters.find(b=>b.dataset.category==='trajectory')?.getAttribute('aria-label'),
                            fixture.catalogAction===cards[0].querySelector('button'),cards.length,cards[0].dataset.feature,cards[0].open,cards[0].querySelector('strong').textContent,
                            document.querySelector('.fc-count').textContent,document.documentElement.scrollWidth<=innerWidth+1];
                    })+')()');
                    assert.deepEqual(state,[true,'RDF',1,2,'trajectory',true,
                        choice==='en'?'Trajectories and MD · 1 feature':'轨迹与动力学 · 1 项功能',true,1,'rdf',true,
                        choice==='en'?'RDF, coordination and hydrogen bonds':'RDF、配位与氢键',choice==='en'?'1 feature':'1 项功能',true],
                        choice+' '+width+'px: relabel without losing the search, category, keyboard selection or card');
                }
                await key('Escape',27);
                assert.deepEqual(await cdp.eval(allIds),beforeSearch);
            }
        }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
        await click('[data-feature=structure] summary');
        await click('[data-feature=structure] button');
        await wait('hub destination','!!document.querySelector("#localStructureHub[open]") || fixture.picks.length>5');
        assert.equal(await cdp.eval('fixture.picks.length'),5,'Structure opens the hub without choosing files');
        await visible('#localStructureHub[open] #localNewStructure:enabled');
        await visible('#localStructureHub[open] #localOpenStructureFiles:enabled');
        await click('#localStructureHub header button');
        await wait('hub cancelled','!document.querySelector("#localStructureHub[open]")');
        await listed(8);
        for(const [id,hub] of [['handoff-audit',null],['results-tools','Results'],['inputs-tools','Inputs'],['plots-tools','Plots']]){
            await click('#sidebar [data-nav=features]');
            const row='[data-feature='+id+']';
            await visible(row+' summary');
            await click(row+' summary');await click(row+' button');
            const target=hub?'#local'+hub+'Hub[open]':'.rs-handoff-audit[open]';
            await visible(target);
            await key('Escape',27);
            await wait('dismissed '+id,'!document.querySelector("dialog[open]")');
            assert.equal(await cdp.eval('fixture.picks.length'),5);
        }
        await listed(8);
    }
    assert.equal(await cdp.eval('fixture.opened.length'),4);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    console.log('Structure catalog: bilingual hub, both choices and non-destructive cancellation passed.');
    // Dispatch the input and selection in the same task as opening the palette:
    // even a cached catalog then arrives at a deterministic microtask boundary.
    const thermal='VASP 热修正';
    const currentCommand='document.querySelector("#quickOptions [aria-selected=true] strong")?.textContent';
    const before=await cdp.eval('('+(()=>{
        document.activeElement.blur();
        document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));
        const input=document.querySelector('.rdt-quick[open] input');
        input.value='VASP';input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
        return document.querySelector('#quickOptions [aria-selected=true] strong')?.textContent;
    })+')()');
    assert.equal(before,thermal);
    await wait('catalog appended','document.querySelectorAll("#quickOptions button").length>2');
    assert.equal(await cdp.eval(currentCommand),thermal,'loading tools must preserve keyboard choice');
    assert.equal(await cdp.eval('document.activeElement.matches(".rdt-quick input")'),true);
    // A second window can change the language while this modal owns focus.
    // Re-label the existing palette; don't restart the search or pick an item.
    const sync=async lang=>{
        await cdp.eval('window.dispatchEvent(new StorageEvent("storage",{key:"rdt-language",newValue:'+q(lang)+'}))');
        await wait('shared language '+lang,'document.documentElement.lang==='+q(lang));
    };
    await cdp.eval('fixture.quickInput=document.activeElement;fixture.quickInput.setSelectionRange(1,3)');
    try{
        for(const [width,height,deviceScaleFactor] of [[390,640,2],[1360,860,1]]){
            await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
            for(const lang of ['en','zh-CN']){
                await sync(lang);
                const en=lang==='en';
                assert.equal(await cdp.eval(currentCommand),en?'VASP thermal corrections':thermal);
                const observed=await cdp.eval('('+(()=>{
                    const field=fixture.quickInput,dialog=field.closest('dialog');
                    const item=document.getElementById(field.getAttribute('aria-activedescendant'));
                    return [field===document.activeElement,field.value,field.selectionStart,field.selectionEnd,
                        dialog.getAttribute('aria-label'),field.placeholder,field.getAttribute('aria-label'),
                        dialog.querySelector('button').getAttribute('aria-label'),item?.getAttribute('aria-selected'),
                        item?.querySelector('small')?.textContent,dialog.querySelector('.rdt-quick-hint').textContent.includes('Select')];
                })+')()');
                const placeholder=en?'Find a tool or page':'搜索功能或跳转页面';
                assert.deepEqual(observed,[true,'VASP',1,3,en?'Quick access':'快速前往',placeholder,placeholder,
                    en?'Close':'关闭','true',en?'Review vibrational thermal corrections':'查看振动热修正',en]);
            }
        }
    }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
    await key('Enter',13);
    await visible('.rs-thermal[open]');
    await click('.rs-thermal [data-rs=close]');
    await wait('thermal closed','!document.querySelector(".rs-thermal[open]")');
    await find('VASP');
    await key('ArrowDown',40);
    assert.equal(await cdp.eval(currentCommand),thermal);
    await key('Backspace',8);
    assert.equal(await cdp.eval('document.querySelector(".rdt-quick input").value'),'VAS');
    assert.equal(await cdp.eval(currentCommand),'VASP NEB 初始路径','a new query starts at its first result');
    await key('Escape',27);
    await wait('palette dismissed','!document.querySelector(".rdt-quick")');
    assert.equal(await cdp.eval('fixture.picks.length'),5);
    console.log('Quick access: asynchronous catalog keeps the selected command and input focus.');
};
