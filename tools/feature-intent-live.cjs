'use strict';

// RDT_PHASE3_ONLY=1 RDT_FEATURE_INTENT_ONLY=1 node tools/test_structure_live.js <Edge>
// Use the fixture's real Local workspace with its synthetic XDATCAR. Intercept
// the desktop handoff to check the payload, then use the in-page renderer.
module.exports=async({assert,cdp,click,wait,open,screenshot,fs,path,demo})=>{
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
                if(action==='list' && fixture.choice==='output-only')result.entries=result.entries.filter(e=>e.name==='OUTCAR');
                return result;
            },
            openStructureWindow:async(_server,path,mode,focus)=>{fixture.opened.push([path,mode,focus]);return false;}
        });
    })+')()');
    // Each dedicated entry can be tested without resizing the window.
    const entry=[
        ['STRAIN','strain','晶型加速','局部晶型与应变','CNA acceleration','Local order and strain'],
        ['MSD','msd','斜晶胞位移','MSD 与扩散系数','triclinic MSD','MSD and diffusion'],
        ['RDF','rdf','分箱加速','RDF 与配位统计','RDF acceleration','RDF and coordination'],
        ['NETWORK','network','键寿命','结构网络与演化','bond lifetime','Structure networks and evolution'],
        ['HYDROGEN','hbond','氢键占据率','氢键分析','H-bond','Hydrogen-bond analysis'],
        ['ATOM_COORDINATION','atom-coordination','逐原子配位数','逐原子配位数','per-atom coordination','Per-atom coordination numbers'],
        ['DISPLACEMENT','displacement','逐原子位移','相对参考帧位移','per-atom displacement','Displacement from reference frame'],
        ['PATHS','paths','迁移路径','原子迁移轨迹线','atom tracking','Atomic migration paths'],
        ['EVENTS','events','接触事件','轨迹事件与局部几何','contact events','Trajectory events and local geometry'],
        ['SHELL','solvent-shell','驻留时间','溶剂壳层交换与驻留','residence time','Solvent shell exchange and residence']
    ].find(([key])=>process.env['RDT_'+key+'_ENTRY_ONLY']==='1');
    if(entry){
        const [,featureId,queryZh,titleZh,queryEn,titleEn]=entry,term=featureId==='hbond'?'hbond':queryZh;
        const panel=['atom-coordination','displacement'].includes(featureId) ? '[data-work-panel=selection][open]' : '[data-work-panel='+(featureId==='strain'?'environment':featureId)+'].is-current-task[open]';
        const queries=[[queryZh,'zh-CN',titleZh],[queryEn,'en',titleEn]];
        for(const [query,language,title] of queries){
            await cdp.eval('window.rdtLocale.setLanguage('+q(language)+')');
            if(['solvent-shell','events','network','strain','rdf','msd','paths','displacement','atom-coordination'].includes(featureId)){
                const english=language==='en';
                if(featureId==='network' || featureId==='strain' || featureId==='msd'){
                    await find(featureId==='msd' ? (english?'multi-origin MSD':'多起点 MSD') :
                        featureId==='network' ? (english?'skew cell bonds':'斜晶胞成键') :
                        (english?'segmented local order':'晶型分段'));
                    await wait('specialized '+featureId+' shortcut','document.querySelector("#quickOptions strong")?.textContent==='+q(title));
                    await key('Escape',27);
                    await wait('search closed','!document.querySelector(".rdt-quick[open]")');
                }
                await find(featureId==='strain' ? (english?'local strain acceleration':'局部应变加速') :
                    featureId==='atom-coordination' ? (english?'coordination histogram':'配位数直方图') :
                    featureId==='displacement' ? (english?'accelerated displacement':'位移加速') :
                    featureId==='paths' ? (english?'accelerated paths':'路径加速') :
                    featureId==='msd' ? (english?'accelerated MSD':'MSD 加速') :
                    featureId==='rdf' ? (english?'triclinic RDF':'斜晶胞分箱') :
                    featureId==='network' ? (english?'bond prefilter':'成键筛选') :
                    featureId==='events' ? (english?'accelerated coordination':'配位加速') :
                    (english?'accelerated shell':'批量判定'));
                if(featureId==='events' || featureId==='solvent-shell'){
                    await wait('original '+featureId+' shortcut','document.querySelector("#quickOptions strong")?.textContent==='+q(title));
                    await key('Escape',27);
                    await wait('search closed','!document.querySelector(".rdt-quick[open]")');
                    await find(featureId==='events' ? (english?'triclinic coordination':'斜晶胞配位') :
                        (english?'triclinic shell':'斜晶胞壳层'));
                }
                await wait('accelerated '+featureId+' shortcut','document.querySelector("#quickOptions strong")?.textContent==='+q(title));
                await key('Escape',27);
                await wait('search closed','!document.querySelector(".rdt-quick[open]")');
            }
            await find(query);
            await wait('dedicated '+featureId+' entry '+query,'document.querySelector("#quickOptions strong")?.textContent==='+q(title));
            const picked=await cdp.eval('fixture.picks.length');
            assert.equal(picked,language==='en'?1:0,'typing in the palette does not read files');
            await key('Enter',13);
            await visible(panel);
            if(featureId==='atom-coordination'){
                await visible(panel+' .swb-toolbar input[type=number][min="0"][step="any"]');
                assert.equal(await cdp.eval('[...document.querySelectorAll('+q(panel+' select')+')].some(s=>s.value==="coordination")'),true);
                assert.equal(await cdp.eval('document.querySelector(".swb-coordination-result").hidden'),true,'entry never starts an analysis');
            }
            if(featureId==='displacement'){
                await visible(panel+' .swb-toolbar input[type=number][min="1"]');
                assert.equal(await cdp.eval('[...document.querySelectorAll('+q(panel+' select')+')].some(s=>s.value==="displacement")'),true);
                assert.equal(await cdp.eval('document.querySelector(".swb-displacement-result").hidden'),true,'entry never starts an analysis');
            }
            assert.deepEqual(await cdp.eval('fixture.opened.at(-1)'),['/XDATCAR','structure',{kind:'catalog',featureId}]);
            assert.equal(await cdp.eval('fixture.picks.length'),picked+1);
            await close();
        }
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN");fixture.choice="multiple"');
        await click('#sidebar [data-nav=features]');
        await visible('#featureSearch');
        if(featureId==='atom-coordination'){
            await click('.rdt-features button[data-workspace-group=structure]');
            await click('.rdt-features button[data-workspace-subgroup=edit]');
            await visible('[data-feature=atom-coordination] summary');
            assert.equal(await cdp.eval('fixture.opened.length'),2,'group browsing does not open files');
        }
        if(['displacement','paths','events'].includes(featureId)){
            await click('.rdt-features button[data-workspace-group=structure]');
            const motion='.rdt-features button[data-workspace-subgroup=motion]';
            await visible(motion);await click(motion);
            await visible('[data-feature=displacement] summary');
            await visible('[data-feature=paths] summary');
            await visible('[data-feature=events] summary');
            assert.equal(await cdp.eval('fixture.opened.length'),2,'group browsing does not open files');
        }
        await cdp.eval('(()=>{const node=document.querySelector("#featureSearch");node.value='+q(term)+';node.dispatchEvent(new Event("input",{bubbles:true}));})()');
        await visible('[data-feature='+featureId+'] summary');
        await click('[data-feature='+featureId+'] summary');
        await click('[data-feature='+featureId+'] button');
        await visible('[data-local-feature='+featureId+']');await listed(2);
        assert.equal(await cdp.eval('fixture.opened.length'),2);
        await open('XDATCAR');await visible(panel);
        assert.deepEqual(await cdp.eval('fixture.opened.at(-1)[2]'),{kind:'catalog',featureId});
        await close();
        assert.deepEqual(await cdp.eval('fixture.picks'),['files','files','files']);
        assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
        console.log('PASS: Chinese/English Ctrl+K and catalog → file selection → '+featureId+', no writes');
        return;
    }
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
            [en?'Calculation inputs & cases':'计算输入与算例','localInputsTools'],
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
    for(const term of ['NEP89','MatterSim','查看计划','barostat interval']){
        await find(term);
        assert.match(await cdp.eval('document.querySelector("#quickOptions strong").textContent'),/通用势计算工作台/);
        await key('Enter',13);
        await visible('.pw-workbench[open] [data-rs=task]');
        assert.equal(await cdp.eval('document.querySelector(".pw-workbench [data-rs=calculate]").disabled'),true);
        assert.equal(await cdp.eval('!!document.querySelector(".ec-dialog") || fixture.saves.length+fixture.archives.length>0'),false);
        await click('.pw-workbench[open] [data-rs=close]');
        await wait('standalone workbench closes','!document.querySelector(".pw-workbench[open]")');
    }
    assert.equal(await cdp.eval("fixture.picks.length"),0,'Opening the standalone workbench does not read a structure');
    await cdp.eval('fixture.opened=[];fixture.picks=[];true');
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
    const beforeQueue=await cdp.eval('fixture.picks.length');
    await visible('[data-feature=potential-jobs] summary');
    await click('[data-feature=potential-jobs] summary');
    await click('[data-feature=potential-jobs] button');
    await visible('.pw-workbench[open] [data-rs=pw-jobs][aria-current=page]');
    assert.equal(await cdp.eval('fixture.picks.length'),beforeQueue,'Queue opens without selecting a structure');
    await click('.pw-workbench[open] [data-rs=close]');
    await wait('queue closed','!document.querySelector(".pw-workbench[open]")');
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
                if(await cdp.eval("document.querySelector('#featureFilterPanel').hidden"))await click('[data-feature-filters]');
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
                        choice==='en'?'RDF and coordination':'RDF 与配位统计',choice==='en'?'1 feature':'1 项功能',true],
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

    const inputIds=['Cp2k','Vasp','Lammps'];
    const gen=engine=>'[data-work-panel=calculation] button[data-engine='+engine+']';
    const pickCount=await cdp.eval('fixture.picks.length');
    // From the ready Overview, and from the first-use tile, open the same
    // generator without invoking the file picker.
    for(const initial of [false,true]){
        await click('#sidebar [data-nav=home]');
        if(initial)await cdp.eval('fixture.servers=db.servers;db.servers=[];home()');
        await click(initial?'[data-start="inputs-hub"]':'#homeCalculationInputs');
        await visible('.input-start[open]');
        for(const id of inputIds)await visible('.input-start [data-start-input='+id.toLowerCase()+']');
        assert.equal(await cdp.eval('fixture.picks.length'),pickCount);
        await key('Escape',27);await wait('generator closed','!document.querySelector(".input-start[open]")');
        if(initial)await cdp.eval('db.servers=fixture.servers');
    }
    await cdp.eval('fixture.choice="output-only"');
    await click('#sidebar [data-nav=local]');await visible('#localInputsTools');
    assert.equal(await cdp.eval('document.querySelectorAll("[data-task=inputs] [data-local-direct]").length'),5);
    assert.equal(await cdp.eval('document.querySelectorAll("[data-task].local-tool-group").length'),4);
    await click('#localInputsTools');await click('#localGenerateVasp');
    await visible('.input-start [data-start-input=vasp][aria-pressed=true]');
    assert.equal(await cdp.eval('fixture.picks.length'),pickCount);
    await click('.input-start [data-start-input=workbench]');
    await visible('[data-local-feature=vasp-input]');
    await wait('unusable file guidance','document.querySelector(".local-status")?.innerText.includes("未识别到结构")');
    await visible('[data-local-feature=vasp-input] button');
    assert.equal(await cdp.eval('fixture.opened.length'),4);
    assert.equal(await cdp.eval('!!document.querySelector(".sc-vasp[open]")'),false);
    await cdp.eval('fixture.choice="one"');
    for(const [engine,lang,term,where] of [
        ['lammps','en','LAMMPS read_data','quick'],
        ['cp2k','zh-CN','CP2K 分段预览','quick'],
        ['cp2k','zh-CN','CP2K 默认输出名','quick'],
        ['cp2k','zh-CN','CP2K PDOS 输出语法','quick'],
        ['cp2k','en','CP2K PDOS syntax','features'],
        ['lammps','en','LAMMPS resume checks','quick'],
        ['lammps','zh-CN','LAMMPS 续算检查','features'],
        ['cp2k','en','CP2K output names','features'],
        ['vasp','zh-CN','VASP 分段续算','quick'],
        ['vasp','zh-CN','VASP TMPCAR','quick'],
        ['vasp','zh-CN','VASP 动能密度','features'],
        ['vasp','en','VASP TAUCAR','quick'],
        ['lammps','zh-CN','LAMMPS 阶段草稿','quick'],
        ['lammps','en','LAMMPS switch modules','features'],
        ['vasp','en','VASP partial charge','features'],
        ['vasp','en','VASP stage handoff','features'],
        ['lammps','en','LAMMPS resume script','quick'],
        ['cp2k','en','CP2K reorder stages','features'],
        ['lammps','zh-CN','轨迹末帧','features'],
        ['vasp','zh-CN','VASP 5.4.4','features'],
        ['cp2k','en','','local']
    ]){
        await cdp.eval('window.rdtLocale.setLanguage('+q(lang)+')');
        const id=engine+'-input',target=gen(engine);
        const picks=await cdp.eval('fixture.picks.length');
        if(where==='quick'){
            await find(term);
            const label={
                cp2k:['生成与比较 CP2K 输入','Build and compare CP2K inputs'],
                vasp:['生成 VASP 输入','Generate VASP inputs'],
                lammps:['生成 LAMMPS 输入','Generate LAMMPS input']
            }[engine][lang==='en'?1:0];
            assert.equal(await cdp.eval(currentCommand),label,term);
            assert.equal(await cdp.eval('fixture.picks.length'),picks);
            await key('Enter',13);
        }else if(where==='features'){
            await click('#sidebar [data-nav=features]');
            await visible('#featureSearch');
            await cdp.eval('document.querySelector("#featureSearch").focus()');
            await cdp.send('Input.insertText',{text:term});
            const row='[data-feature='+id+']';
            await visible(row+' summary');await click(row+' summary');
            assert.equal(await cdp.eval('fixture.picks.length'),picks);
            await click(row+' button');
        }else{
            await click('#localInputsTools');
            await visible('#localGenerateCp2k');
            assert.equal(await cdp.eval('fixture.picks.length'),picks);
            await click('#localGenerateCp2k');
        }
        await visible('.input-start [data-start-input='+engine+'][aria-pressed=true]');
        assert.equal(await cdp.eval('fixture.picks.length'),picks);
        await click('.input-start [data-start-input=workbench]');
        await visible(target);
        assert.equal(await cdp.eval('document.activeElement.matches('+q(target)+')'),true);
        assert.equal(await cdp.eval('fixture.picks.length'),picks+1);
        assert.equal(await cdp.eval('fixture.opened.at(-1)[2].featureId'),id);
        assert.equal(await cdp.eval('!!document.querySelector("dialog[open]")'),false,'reveal without running '+id);
        await close();
    }
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    console.log('Calculation inputs: both Overview states, four Local cards, three bilingual routes and focus-only behavior passed.');

    // Only this harness-created folder receives the existing synthetic DOSCAR.
    await fs.writeFile(path.join(demo,'DOSCAR'),require('./vasp-dos-grid-live.cjs').files['/fixture/DOSCAR'],{flag:'wx'});
    await cdp.eval('fixture.choice="many"');
    const engines=[
        {id:'lammps-output',queries:['主压力 极差','principal pressure'],titles:['LAMMPS 计算分析','LAMMPS output'],
            file:'log.lammps',result:'.lammps-analysis .la-plot'},
        {id:'bands',queries:['DOS 实点 积分核对','DOS samples integration'],titles:['能带、态密度与有效质量','Bands, DOS and effective mass'],
            file:'DOSCAR',result:'.electronic .electronic-dos-grid:not([hidden])'},
        {id:'cp2k-output',queries:['速度采样间隔','velocity sampling cadence'],titles:['CP2K 计算分析','CP2K output'],
            file:'run-01.out',result:'.cp2k-output .review-results:enabled'}
    ];
    const homeResults='#homeResultsHub[data-start="results-hub"]';
    const resultHub='#localResultsHub[open]';
    const widthCheck=async selector=>{
        const fault=await cdp.eval('('+((s)=>{
            const node=document.querySelector(s),box=node.getBoundingClientRect();
            return !(box.left>=-1 && box.right<=innerWidth+1 &&
                node.scrollWidth<=node.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1) ?
                [s,innerWidth,box.left,box.right,node.scrollWidth,node.clientWidth] : null;
        })+')('+q(selector)+')');
        assert.equal(fault,null,JSON.stringify(fault));
    };
    try{
        for (const [i,lang] of ['zh-CN','en'].entries()) {
            const en=i===1;
            await cdp.eval('window.rdtLocale.setLanguage('+q(lang)+')');
            await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1.5,mobile:false});
            await click('#sidebar [data-nav=home]');
            try {
                await cdp.eval('fixture.savedServerList=db.servers;db.servers=[];home()');
                const picksBeforeTab=await cdp.eval('fixture.picks.length');
                await visible('#home-tool-tab-results');await click('#home-tool-tab-results');
                await visible(homeResults);
                assert.equal(await cdp.eval('fixture.picks.length'),picksBeforeTab,'selecting Results does not open a picker');
                const hint=await cdp.eval('('+((selector)=>{
                    const launcher=document.querySelector(selector),description=launcher?.getAttribute('aria-describedby');
                    const hint=description && document.getElementById(description);
                    return hint?.getClientRects().length ? hint.textContent.trim() : '';
                })+')('+q(homeResults)+')');
                const title=await cdp.eval('document.querySelector('+q(homeResults)+').title');
                for(const token of ['VASP','CP2K','LAMMPS','HILLS'])assert.ok(title.includes(token),lang+' overview title missing '+token);
                assert.match(hint,en?/compar.*therm/i:/对比算例.*热修正/);
                if(en)assert.doesNotMatch(title+hint,/[\u4e00-\u9fff]/u);
                await widthCheck(homeResults);
                const picks=await cdp.eval('fixture.picks.length');
                await click(homeResults);await visible(resultHub);
                assert.equal(await cdp.eval('fixture.picks.length'),picks,'overview opens only the hub');
                assert.equal(await cdp.eval('document.activeElement.id'),'localOpenOutput');
                const local=await cdp.eval('['+
                    'document.querySelector("#local-hint-results").textContent.trim(),'+
                    'document.querySelector("#localResultsTools").title,'+
                    'document.querySelector("#localOpenOutputHint").textContent,'+
                    'document.querySelector("[data-local-direct=localOpenOutput]").title]');
                assert.deepEqual(local.slice(0,2),[hint,title],'overview and local result entry share the concise guidance');
                for(const token of ['VASP','CP2K','LAMMPS','HILLS'])assert.ok(local[2].includes(token),lang+' output tooltip missing '+token);
                assert.equal(local[2],local[3],'the launcher detail and shortcut tooltip share the same instructions');
                assert.match(local[2],en?/preview/i:/预览/);
                await widthCheck(resultHub);
                assert.deepEqual(await cdp.eval('[...document.querySelectorAll("#localResultsHub[open] .local-hub-action")].map(n=>n.id)'),
                    ['localOpenOutput','localPotentialResults','localCompareCases','localOutputAudit','localWb11ResultAudit','localWb11CaseBatch','localVaspThermal','localMultiwfn']);
                await key('Escape',27);await wait('dismissed result hub','!document.querySelector("#localResultsHub[open]")');
                await click('#sidebar [data-nav=home]');
                await visible('#home-tool-tab-results');await click('#home-tool-tab-results');
                await visible('#homeOutputChecks');await click('#homeOutputChecks');
                await visible('dialog.rs-output-audit[open]');
                assert.equal(await cdp.eval('fixture.picks.length'),picks,'checks only read files on demand');
                assert.equal(await cdp.eval('document.querySelector(".rs-output-audit").innerText.includes('+q(en?'Output checks':'输出核查')+')'),true);
                await widthCheck('dialog.rs-output-audit[open]');
                await key('Escape',27);
                await wait('dismissed checks','!document.querySelector(".rs-output-audit[open]")');
            }finally{
                await cdp.eval('db.servers=fixture.savedServerList;delete fixture.savedServerList');
            }

            for (const {id,queries,titles,file,result} of engines) {
                for (const via of ['features','quick']) {
                    const picks=await cdp.eval('fixture.picks.length');
                    const opened=await cdp.eval('fixture.opened.length');
                    const query=queries[i];
                    if(via==='features'){
                        await click('#sidebar [data-nav=features]');await visible('#featureSearch');
                        await cdp.eval('document.querySelector("#featureSearch").focus()');
                        await cdp.send('Input.insertText',{text:query});
                        const card='[data-feature='+id+']';
                        await visible(card+' summary');await click(card+' summary');
                        await visible(card+' .fc-guide');
                        assert.equal(await cdp.eval('document.querySelector('+q(card+' summary strong')+').textContent'),titles[i]);
                        assert.match(await cdp.eval('document.querySelector('+q(card+' .fc-guide')+').textContent'),/\bDAT\b/);
                        assert.equal(await cdp.eval('fixture.picks.length'),picks);
                        await widthCheck(card);
                        await click(card+' button[data-target=localFolder]');
                    }else{
                        await find(query);
                        await wait('correct bilingual Ctrl+K tool '+id,currentCommand+'==='+q(titles[i]));
                        assert.equal(await cdp.eval('fixture.picks.length'),picks);
                        const destination=await cdp.eval('document.querySelector("#quickOptions [aria-selected=true] small").textContent');
                        assert.match(destination,en?/folder.*output.*Local/i:/目录.*本地.*打开输出/,id);
                        if(en)assert.doesNotMatch(destination,/[\u4e00-\u9fff]/u);
                        await widthCheck('.rdt-quick');
                        await key('Enter',13);
                    }
                    const guide='[data-local-feature='+id+']';
                    await visible(guide);await listed(9);
                    assert.match(await cdp.eval('document.querySelector('+q(guide)+').textContent'),/\bDAT\b/);
                    assert.deepEqual(await cdp.eval('fixture.picks.slice('+picks+')'),['folder']);
                    assert.equal(await cdp.eval('fixture.opened.length'),opened,'a folder shortcut does not auto-open a file');
                    await open(file);await visible(result);
                    await close();
                }
            }
        }
    }finally{
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    }
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0,'entry actions must not export or run jobs');
    assert.deepEqual(cdp.errors,[]);
    console.log('Result entries: first-use Overview, unchanged Local commands, real catalog/Ctrl+K folder-to-analysis routes for all three engines in both languages at 390 px passed.');
};
