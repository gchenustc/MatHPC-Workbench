'use strict';
// All renderer interaction is confined to the synthetic local fixture/temporary profile.
module.exports=async({assert,cdp,click,wait,f})=>{
    const q=JSON.stringify,n=s=>'document.querySelector('+q(s)+')';
    const evaluate=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const shown=s=>wait(s,'!!'+n(s)+'?.getClientRects().length');
    const text=s=>cdp.eval(n(s)+'.textContent');
    const sel=s=>cdp.eval(n(s)+'.value');
    const keyboard=async(key,num,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{
            type,key,code:key===' '?'Space':key,modifiers,windowsVirtualKeyCode:num,nativeVirtualKeyCode:num,
            ...(type==='keyDown' && key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})
        });
    };
    const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const showLang=async value=>{
        await cdp.eval('window.rdtLocale.setLanguage('+q(value)+')');
        await wait(value,'document.documentElement.lang==='+q(value));await settle();
    };
    const set=async(s,value)=>evaluate((s,value)=>{
        const node=document.querySelector(s);
        node.value=value;node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));
    },s,value);
    const query=value=>set('#featureSearch',value);
    const focus=s=>cdp.eval(n(s)+'.focus()');
    const nav=async page=>click('#sidebar [data-nav='+page+']');
    const on=s=>cdp.eval(n(s)+'?.getAttribute("aria-pressed")==="true"');
    const compare=id=>'[data-compare-feature="'+id+'"]',entry=id=>'[data-comparison-entry="'+id+'"]';
    const goto=id=>'[data-comparison-go="'+id+'"]';
    const comparePanel='[data-feature-comparison]',viewsPanel='[data-feature-views]';
    const named='#featureViewSelect',name='#featureViewName';
    const stored=()=>cdp.eval('JSON.parse(localStorage.getItem("rdt.feature-views.v1") || "[]")');
    const calls=()=>cdp.eval('[fixture.wb09.reads,fixture.wb09.picks]');
    const trap=async()=>cdp.eval(`(()=>{
        const {pickLocal,readLocal}=window.rdtNative;
        fixture.wb09={reads:0,picks:0,remote:JSON.stringify(db.favorites)};
        fixture.wb09.pick=kind=>{fixture.wb09.picks++;return pickLocal(kind);};
        window.rdtNative.pickLocal=fixture.wb09.pick;
        window.rdtNative.readLocal=(...args)=>{fixture.wb09.reads++;return readLocal(...args);};
    })()`);
    const clickReal=async s=>{
        await shown(s);
        const p=await evaluate(s=>{
            const x=document.querySelector(s);x.scrollIntoView({block:'center',behavior:'instant'});
            const r=x.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
            if(!x.contains(document.elementFromPoint(cx,cy)))throw Error('Occluded: '+s);
            return {x:cx,y:cy};
        },s);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
    };

    const openManagement=async()=>{
        await nav('home');await shown('#homeCatalogToggle');
        if(!await cdp.eval('document.querySelector("#homeCatalogTools").open'))await clickReal('#homeCatalogToggle');
    };
    await cdp.send('Page.bringToFront');await trap();await showLang('zh-CN');
    await openManagement();await clickReal('#homeFeatureCompare');await shown(comparePanel);
    assert.equal(await cdp.eval('document.activeElement.matches("[data-feature-compare-open]")'),true);
    const baseline=await calls();
    await query('前线轨道');
    await shown(compare('cp2k-input'));await focus(compare('cp2k-input'));await keyboard(' ',32);
    assert.equal(await on(compare('cp2k-input')),true);
    assert.equal(await cdp.eval('document.activeElement.matches("[data-compare-feature=cp2k-input]")'),true);
    if(await cdp.eval("document.querySelector('#featureFilterPanel').hidden"))await clickReal('[data-feature-filters]');
    await query('');await clickReal('[data-category=model]');
    await query('空间群');await clickReal(compare('symmetry'));
    await shown(entry('cp2k-input'));await shown(entry('symmetry'));
    await query('');await clickReal('[data-category=all]');
    await query('VASP 热修正');await clickReal(compare('thermal'));
    await shown(entry('thermal'));await query('远程文件与收藏');await clickReal(compare('remote'));
    assert.match(await text('[data-feature-compare-status][role=status]'),/3 项上限/);
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll("[data-comparison-entry]")].map(e=>e.dataset.comparisonEntry)'),
        ['cp2k-input','symmetry','thermal']);
    assert.deepEqual(await calls(),baseline,'selecting, category changes and searching do not pick/read files');
    const rowsWide=await cdp.eval('[...document.querySelectorAll("[data-comparison-entry]")].map(e=>e.getBoundingClientRect().top)');
    assert.equal(new Set(rowsWide).size,1,'desktop cards share a row');
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1.25,mobile:false});
    await showLang('en');
    for(const id of ['cp2k-input','symmetry','thermal']){
        assert.match(await text(entry(id)),/Purpose and steps.*Requirements.*Actual entry/);
    }
    assert.equal(await cdp.eval('new Set([...document.querySelectorAll("[data-comparison-entry]")].map(e=>e.getBoundingClientRect().top)).size'),3,
        'narrow comparison stacks without sideways scrolling');
    const bounded=()=>evaluate(()=>{
        const visible=[...document.querySelectorAll('.rdt-features :is(button,input,select,[data-comparison-entry])')].filter(n=>n.getClientRects().length);
        return visible.filter(n=>{const r=n.getBoundingClientRect();return r.left < -1 || r.right > innerWidth + 1 || n.scrollWidth > n.clientWidth + 2;})
            .map(n=>n.id || n.textContent);
    });
    assert.deepEqual(await bounded(),[],'English 390px comparison controls fit');

    // A disappeared chooser changes the action before it can be invoked, even from a comparison.
    await cdp.eval('delete window.rdtNative.pickLocal; true');
    await clickReal(goto('symmetry'));
    assert.equal(await cdp.eval(n(goto('symmetry'))+'.dataset.target'),'local');
    assert.match(await text(entry('symmetry')),/pickers are unavailable/);
    await clickReal(goto('cp2k-input'));
    await shown('.input-start[open] [data-start-input=cp2k][aria-pressed=true]');
    await keyboard('Escape',27);
    await wait('input workspace closed','!document.querySelector(".input-start[open]")');
    assert.deepEqual(await calls(),baseline);
    await cdp.eval('window.rdtNative.pickLocal=fixture.wb09.pick;true');
    await clickReal(goto('thermal'));await shown('dialog.rs-thermal[open]');
    await keyboard('Escape',27);
    await wait('thermal dialog closed','!document.querySelector("dialog.rs-thermal[open]")');
    assert.deepEqual(await calls(),baseline,'explicit direct tool is real but does not invoke picker');
    await clickReal('[data-remove-comparison="symmetry"]');
    await wait('selected feature remains focused','document.activeElement.matches("[data-remove-comparison]")');
    assert.equal(await cdp.eval('document.querySelectorAll("[data-comparison-entry]").length'),2);

    await clickReal('[data-feature-views-open]');await shown(viewsPanel);
    await query('');await clickReal('[data-category=runs]');
    await clickReal('[data-favorite-feature=cp2k-input]');
    await set('#featureRoute','page');await set('#featureAccess','ready');
    await clickReal('[data-feature-favorites]');
    // The search is deliberately unmatchable and contains a synthetic private-looking path.
    await query('DO_NOT_SAVE C:/synthetic/no-selection.vasp');
    await set(name,'Lab presets');await focus(name);await keyboard('Enter',13);
    await wait('stored first view','document.querySelector("#featureViewSelect").value==="Lab presets"');
    assert.deepEqual(await stored(),[{name:'Lab presets',category:'runs',route:'page',access:'ready',favoritesOnly:true}]);
    assert.doesNotMatch(JSON.stringify(await stored()),/DO_NOT_SAVE|no-selection/);
    await clickReal('[data-feature-reset]');await set('#featureRoute','remote');await set('#featureAccess','setup');
    await set(name,'Servers');await clickReal('[data-feature-view-save]');
    assert.equal((await stored()).length,2);
    await set(name,' LAB PRESETS ');await clickReal('[data-feature-view-save]');
    assert.match(await text('[data-feature-view-status]'),/already exists|That name exists/);
    assert.equal((await stored()).length,2);
    assert.deepEqual(await bounded(),[],'English 390px named filters fit');
    await showLang('zh-CN');
    assert.match(await text('[data-feature-views] h2'),/命名筛选视图/);
    assert.equal(await sel(name),' LAB PRESETS ','translation preserves draft without saving');
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await nav('local');await shown('#localFeatureViews');await clickReal('#localFeatureViews');await shown(viewsPanel);
    assert.equal(await cdp.eval('document.activeElement.matches("[data-feature-views-open]")'),true);
    assert.equal(await cdp.eval('document.querySelectorAll("[data-comparison-entry]").length'),0);
    await query('temporary search');await set(named,'Lab presets');await clickReal('[data-feature-view-apply]');
    assert.equal(await sel('#featureSearch'),'');
    assert.equal(await sel('#featureRoute'),'page');assert.equal(await sel('#featureAccess'),'ready');
    assert.equal(await on('[data-category=runs]'),true);assert.equal(await on('[data-feature-favorites]'),true);
    await shown('[data-feature=cp2k-input]');
    await set(named,'Servers');await clickReal('[data-feature-view-delete]');
    assert.deepEqual((await stored()).map(row=>row.name),['Lab presets']);
    await openManagement();await clickReal('#homeFeatureViews');await shown(viewsPanel);
    assert.deepEqual(await cdp.eval('[...document.querySelector("#featureViewSelect").options].map(o=>o.value)'),['','Lab presets']);

    // Test a blocked write without touching any other preference.
    await cdp.eval(`(()=>{
        fixture.wb09.set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){if(k==='rdt.feature-views.v1')throw new Error('storage blocked');return fixture.wb09.set.call(this,k,v);};
    })()`);
    await set(name,'Temporary');await clickReal('[data-feature-view-save]');
    await shown('[data-feature-view-storage]');assert.equal(await sel(named),'Temporary');
    assert.deepEqual((await stored()).map(row=>row.name),['Lab presets']);
    await clickReal('[data-feature-view-apply]');assert.match(await text('[data-feature-view-status]'),/已应用/);
    await cdp.eval('Storage.prototype.setItem=fixture.wb09.set;true');

    // Verify quick search goes to the correct panel without selecting a file.
    await nav('home');await showLang('en');
    await cdp.eval('document.activeElement.blur()');await keyboard('k',75,2);
    await shown('.rdt-quick[open] input');await cdp.send('Input.insertText',{text:'named filter views'});
    await shown('#quickOptions .rdt-quick-item[aria-selected=true]');
    assert.match(await text('#quickOptions .rdt-quick-item[aria-selected=true]'),/Named filter views/);
    await keyboard('Enter',13);await shown(viewsPanel);
    assert.deepEqual(await cdp.eval('[...document.querySelector("#featureViewSelect").options].map(o=>o.value)'),['','Lab presets']);

    // An inaccessible read opens an empty, session-only editor, not a broken Features page.
    await cdp.eval(`(()=>{
        fixture.wb09.get=Storage.prototype.getItem;
        Storage.prototype.getItem=function(k){if(k==='rdt.feature-views.v1')throw new Error('storage unreadable');return fixture.wb09.get.call(this,k);};
    })()`);
    await openManagement();await clickReal('#homeFeatureViews');await shown(viewsPanel);
    await shown('[data-feature-view-storage]');
    assert.deepEqual(await cdp.eval('[...document.querySelector("#featureViewSelect").options].map(o=>o.value)'),['']);
    await cdp.eval('Storage.prototype.getItem=fixture.wb09.get;true');
    await openManagement();await clickReal('#homeFeatureViews');await shown(viewsPanel);
    assert.deepEqual(await cdp.eval('[...document.querySelector("#featureViewSelect").options].map(o=>o.value)'),['','Lab presets']);

    // Card drill-down uses its actual compare control, not the legacy structure compare tag.
    await nav('local');await clickReal('#localFeatureCompare');await shown(comparePanel);
    await clickReal('[data-feature-compare-open]');
    await query('compare feature entries');
    await clickReal('[data-feature=feature-comparison] summary');
    await clickReal('[data-feature=feature-comparison] button.primary');
    await shown(comparePanel);
    assert.equal(await cdp.eval('document.activeElement.matches("[data-feature-compare-open]")'),true);
    assert.deepEqual(await calls(),baseline);
    assert.equal(await cdp.eval('fixture.wb09.remote===JSON.stringify(db.favorites)'),true);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS WB09 F09 comparison with real entry, cross-category keyboard and capability change; F10 named filters, persistence, privacy, write denial and exact routes; both languages and 390px.');
};
