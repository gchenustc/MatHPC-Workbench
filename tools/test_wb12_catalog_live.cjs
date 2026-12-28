'use strict';
// Actual renderer suite, sharing the isolated fixture bridge with WB-12 Home.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection,screenshot})=>{
    const catalog=await import('../web/interface/feature-catalog.mjs');
    const {buildWorkspaceToolGroups}=await import('../web/interface/workspace-tool-groups.mjs');
    const rows=catalog.featureGroups.flatMap(g=>g.items),expected=rows.map(row=>row.id).sort();
    assert.equal(expected.length,191,'current catalog including coordination, displacement, path tracking and event analysis');
    const model=buildWorkspaceToolGroups(rows);
    const inputRow='vasp-native-kspacing';
    const inputSub=model.groups.find(g=>g.id==='inputs').subgroups.find(g=>g.id!=='all'&&g.rows.some(r=>r.id===inputRow));
    assert.ok(inputSub);
    const q=JSON.stringify,node=s=>'document.querySelector('+q(s)+')';
    const evaluate=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait('visible '+s,'!!'+node(s)+'?.getClientRects().length');
    const scope='.rdt-features',primary=g=>scope+' button[data-workspace-group="'+g+'"]',
        secondary=g=>scope+' button[data-workspace-subgroup="'+g+'"]',
        axis=g=>scope+' button[data-workspace-axis="'+g+'"]',card=id=>'[data-feature="'+id+'"]',
        count='.workspace-tools-summary',search='#featureSearch',reset='[data-workspace-catalog-reset]';
    const go=page=>click('#sidebar [data-nav="'+page+'"]');
    const allShown=()=>cdp.eval('Array.from(document.querySelectorAll(".rdt-features [data-feature]"),e=>e.dataset.feature).sort()');
    const mark=async()=>evaluate(()=>({picks:window.fixture.wb12Catalog.picks,reads:window.fixture.wb12Catalog.reads}));
    const quiet=async(label,fn)=>{
        const before=await mark();await fn();assert.deepEqual(await mark(),before,label+' does not pick/read files');
    };
    const realClick=async s=>{
        await visible(s);
        const p=await evaluate(s=>{
            const e=document.querySelector(s);e.scrollIntoView({block:'center',behavior:'instant'});
            const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
            if(!e.contains(document.elementFromPoint(x,y)))throw Error('Obscured control: '+s);
            return{x,y};
        },s);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
    };
    const key=async(k,num,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:k,
            code:k.toLowerCase()==='k'?'KeyK':k,windowsVirtualKeyCode:num,nativeVirtualKeyCode:num,modifiers,
            ...(type==='keyDown' && k==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});
    };
    const set=async(s,value)=>evaluate((s,value)=>{
        const e=document.querySelector(s);e.value=value;
        e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));
    },s,value);
    const resultScope=async(group,sub)=>{
        await wait('result scope '+group+'/'+sub,node(count)+'?.dataset.workspaceGroup==='+q(group)+' && '+
            node(count)+'?.dataset.workspaceSubgroup==='+q(sub));
        assert.equal(await cdp.eval(node(primary(group))+'.getAttribute("aria-pressed")'),'true');
        if(sub!=='all')assert.equal(await cdp.eval(node(secondary(sub))+'.getAttribute("aria-pressed")'),'true');
    };
    await cdp.send('Page.bringToFront');
    if(process.platform==='win32')await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await evaluate((key)=>{
        const pick=window.rdtNative.pickLocal,read=window.rdtNative.readLocal;
        fixture.wb12Catalog={picks:0,reads:0};
        window.rdtNative.pickLocal=(...args)=>{fixture.wb12Catalog.picks++;return pick(...args);};
        window.rdtNative.readLocal=(...args)=>{fixture.wb12Catalog.reads++;return read(...args);};
        // Existing storage contract, preloaded into the synthetic profile only.
        localStorage.setItem(key,JSON.stringify([{name:'WB12 existing view',category:'inputs',route:'all',access:'all',favoritesOnly:false}]));
    },catalog.FEATURE_VIEWS_KEY);
    const countsByGroup=new Map(model.groups.map(g=>[g.id,g.count]));
    for(const locale of ['zh-CN','en']){
        await cdp.eval('window.rdtLocale.setLanguage('+q(locale)+')');
        await wait('settled language','document.documentElement.lang==='+q(locale));
        if(locale==='en')await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:660,deviceScaleFactor:1,mobile:false});
        try{
            await quiet(locale+' opening default directory',async()=>{
                await go('features');await visible(search);await resultScope('all','all');
            });
            assert.deepEqual(await allShown(),expected);
            assert.equal(await cdp.eval('document.querySelectorAll(".fc-filters [data-category]").length'),9,'old 8 categories plus All remain');
            for(const [group,size] of countsByGroup)
                assert.equal(Number(await cdp.eval(node(primary(group))+'.dataset.matches')),size,group);
            await quiet(locale+' task and subgroup navigation',async()=>{
                await realClick(primary('inputs'));await realClick(secondary(inputSub.id));await resultScope('inputs',inputSub.id);
            });
            assert.deepEqual(await allShown(),inputSub.rows.map(row=>row.id).sort());
            assert.ok(await cdp.eval(node(count)+'.textContent.includes('+q(inputSub.title[locale==='en'?1:0])+')'));
            assert.equal(await cdp.eval('document.activeElement?.dataset.workspaceSubgroup'),inputSub.id);
            await quiet('temporary axis switch',async()=>{
                await realClick(axis('engine'));await resultScope('inputs','all');
                await realClick(secondary('vasp'));await resultScope('inputs','vasp');
                await realClick(axis('task'));await resultScope('inputs','all');
            });
            await realClick(secondary(inputSub.id));
            await quiet('empty search is advisory and retains current group',async()=>{
                await cdp.eval(node(search)+'.focus()');
                await set(search,'wb12-no-match-97e1');await visible('.fc-empty');
                await resultScope('inputs',inputSub.id);
            });
            assert.deepEqual(await allShown(),[]);
            assert.equal(await cdp.eval('document.activeElement.id'),'featureSearch');
            await quiet('one-click show all restores full catalog',async()=>{
                await realClick(reset);await resultScope('all','all');
            });
            assert.deepEqual(await allShown(),expected);
            if(await cdp.eval("document.querySelector('#featureFilterPanel').hidden"))await realClick('[data-feature-filters]');
            const legacy=catalog.featureGroups.find(g=>g.items.some(row=>row.id===inputRow)).id;
            await realClick('.fc-filters [data-category="'+legacy+'"]');
            await realClick(primary('inputs'));await realClick(secondary(inputSub.id));
            await realClick('[data-feature-views-open]');
            await set('#featureViewName','WB12 current '+locale);await realClick('[data-feature-view-save]');
            const saved=await evaluate((key,name)=>JSON.parse(localStorage.getItem(key)).find(v=>v.name===name),
                catalog.FEATURE_VIEWS_KEY,'WB12 current '+locale);
            assert.deepEqual(saved,{name:'WB12 current '+locale,category:legacy,route:'all',access:'all',favoritesOnly:false});
            await realClick('[data-feature-view-apply]');await resultScope('all','all');
            assert.ok((await allShown()).length<expected.length);
            await realClick(reset);assert.deepEqual(await allShown(),expected);
            const favorite='[data-favorite-feature="'+inputRow+'"]',firstCompare='[data-compare-feature="'+inputRow+'"]',
                otherId='new-structure',compareOther='[data-compare-feature="'+otherId+'"]';
            await quiet('favorite and compare do not activate targets',async()=>{
                await realClick(favorite);assert.equal(await cdp.eval(node(favorite)+'.getAttribute("aria-pressed")'),'true');
                await realClick(firstCompare);await realClick(compareOther);
                await visible('[data-comparison-entry="'+inputRow+'"]');await visible('[data-comparison-entry="'+otherId+'"]');
                await realClick(primary('inputs'));
                assert.equal(await cdp.eval(node(favorite)+'.getAttribute("aria-pressed")'),'true');
                await visible('[data-comparison-entry="'+otherId+'"]');
                await realClick(favorite);
            });
            await realClick(reset);
            if(locale==='en'){
                const overflow=await evaluate(()=>{
                    const page=document.querySelector('.rdt-features'),nav=page.querySelector('[data-workspace-catalog]');
                    return {page:page.scrollWidth-page.clientWidth,nav:nav.scrollWidth-nav.clientWidth};
                });
                assert.ok(overflow.page<=2 && overflow.nav<=2,'390 px bilingual catalog overflow: '+JSON.stringify(overflow));
            }
            await screenshot?.('wb12-catalog-'+locale,scope);
        }finally{
            if(locale==='en')await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
    }
    await quiet('new requests are one-shot and latest arrival wins',async()=>{
        await go('home');
        await evaluate(async()=>{
            const cat=await import('/interface/feature-catalog.mjs');
            cat.requestFeatureWorkspaceView({group:'results',subgroup:'engines'});
            cat.requestFeatureWorkspaceView({group:'inputs',subgroup:'vasp',inputAxis:'engine'});
        });
        await go('features');await resultScope('inputs','vasp');
        assert.equal(await cdp.eval('document.activeElement?.dataset.workspaceSubgroup'),'vasp');
        await go('home');await go('features');await resultScope('all','all');assert.deepEqual(await allShown(),expected);
    });
    await quiet('unknown input subgroup falls back to All within inputs',async()=>{
        await go('home');
        await evaluate(async()=>{
            const cat=await import('/interface/feature-catalog.mjs');
            cat.requestFeatureWorkspaceView({group:'inputs',subgroup:'no-such-subgroup'});
        });
        await go('features');await resultScope('inputs','all');
    });
    await quiet('unknown primary falls back to full directory',async()=>{
        await go('home');
        await evaluate(async()=>{
            const cat=await import('/interface/feature-catalog.mjs');
            cat.requestFeatureWorkspaceView({group:'no-such-group',subgroup:'vasp'});
        });
        await go('features');await resultScope('all','all');assert.deepEqual(await allShown(),expected);
    });
    await quiet('a new legacy direct entry supersedes the queued subgroup',async()=>{
        await go('home');
        await evaluate(async(id)=>{
            const cat=await import('/interface/feature-catalog.mjs');
            cat.requestFeatureWorkspaceView({group:'results',subgroup:'engines'});
            cat.requestFeatureView(id);
        },inputRow);
        await go('features');await visible(card(inputRow)+'[open] summary');
        assert.equal(await cdp.eval('document.activeElement?.parentNode?.dataset.feature'),inputRow);
        await resultScope('all','all');
    });
    const sample='WB12-catalog-Si.vasp';
    await fs.writeFile(path.join(demo,sample),'Synthetic silicon structure\n1\n5 0 0\n0 5 0\n0 0 5\nSi\n2\nDirect\n0 0 0\n.25 .25 .25\n',{flag:'wx'});
    await localTaskSelection([sample]);
    const action=card(inputRow)+'[open] button.primary';
    const launcher='[data-work-panel=calculation] button[data-engine=vasp]';
    async function confirmTarget(label){
        await visible(action);
        assert.equal(await cdp.eval(node(action)+'.dataset.target'),'inputGenerator',label+' opens the input workspace');
        const before=await mark();await realClick(action);
        await visible('.input-start[open] [data-start-input=vasp][aria-pressed=true]');
        assert.equal((await mark()).picks,before.picks);
        await realClick('.input-start [data-start-input=workbench]');await visible(launcher);
        assert.equal((await mark()).picks,before.picks+1,label+' opens selector only on explicit confirmation');
        assert.equal(await cdp.eval('!!document.querySelector("dialog.sc-vasp[open]")'),false);
        await realClick('[data-action=close-workbench]');await visible('#localFiles');
    }
    await confirmTarget('existing direct catalog');
    await go('home');
    await quiet('Ctrl+K reveals the same card without activating it',async()=>{
        await cdp.eval('document.activeElement.blur()');
        await key('k',75,2);await visible('.rdt-quick[open] input');
        await cdp.send('Input.insertText',{text:'VASP-native k-point spacing'});
        await wait('actual highlighted tool','document.querySelector("#quickOptions [aria-selected=true]")?.textContent.includes("VASP-native k-point spacing")');
        await key('Enter',13);await visible(card(inputRow)+'[open] summary');
    });
    await confirmTarget('Ctrl+K');
    await go('home');
    await quiet('Home input subbar opens the same directory subgroup without reading',async()=>{
        await realClick('#home-tool-tab-inputs');
        await visible('#home-tool-open-inputs[data-home-workspace=inputs]');
        await realClick('#home-tool-open-inputs[data-home-workspace=inputs]');
        await resultScope('inputs','all');
        await realClick(secondary(inputSub.id));await resultScope('inputs',inputSub.id);
        await realClick(card(inputRow)+' summary');
        await visible(action);
    });
    await confirmTarget('Home subbar');
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS WB12 catalog: ' + expected.length + ' unique entries including atomic paths and 55 CP2K lab tools, old filters/favorites/compare/views, task+axis, actual VASP routes, no browse I/O, 390px bilingual');
};
