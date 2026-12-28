'use strict';
// Real renderer controls, isolated native chooser fixture, no data save.
module.exports=async({assert,cdp,click,wait,f})=>{
    const q=JSON.stringify, node=s=>'document.querySelector('+q(s)+')';
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait(s,'!!'+node(s)+'?.getClientRects().length');
    const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const key=async(key,code,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key===' '?'Space':key,modifiers,
            windowsVirtualKeyCode:code,nativeVirtualKeyCode:code,...(type==='keyDown' && key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});
    };
    const lang=async l=>{
        await cdp.eval('window.rdtLocale.setLanguage('+q(l)+')');
        await wait(l,'document.documentElement.lang==='+q(l));await settle();
    };
    async function tap(s){
        await visible(s);
        const p=await call(s=>{
            const n=document.querySelector(s);
            n.scrollIntoView({block:'center',behavior:'instant'});
            const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!n.contains(document.elementFromPoint(x,y)))throw Error('Occluded target '+s);
            return {x,y};
        },s);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
    }
    const set=async(s,value)=>call((s,value)=>{
        const n=document.querySelector(s);n.value=value;
        n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input',{bubbles:true}));
    },s,value);
    const focus=s=>cdp.eval(node(s)+'.focus()');
    const query=text=>set('#featureSearch',text);
    const openCatalog=async()=>{await click('#sidebar [data-nav=features]');await visible('#featureSearch');};
    const find=async text=>{
        await cdp.eval('document.activeElement.blur()');
        await key('k',75,2);await visible('.rdt-quick[open] input');
        await cdp.send('Input.insertText',{text});
        await visible('#quickOptions .rdt-quick-item[aria-selected=true]');
    };
    await cdp.send('Page.bringToFront');
    await cdp.eval(`(()=>{
        const {pickLocal,readLocal}=window.rdtNative;
        fixture.wb08={picks:[],reads:[],remoteFavorites:JSON.stringify(db.favorites),pick:pickLocal};
        window.rdtNative.pickLocal=kind=>{fixture.wb08.picks.push(kind);return pickLocal(kind)};
        window.rdtNative.readLocal=(action,data)=>{fixture.wb08.reads.push(action);return readLocal(action,data)};
        fixture.wb08.wrappedPick=window.rdtNative.pickLocal;
    })()`);
    const calls=()=>cdp.eval('[fixture.wb08.picks.length,fixture.wb08.reads.length]');
    const cp='[data-feature=cp2k-input]',star='[data-favorite-feature=cp2k-input]';
    const keyName='rdt.feature-favorites.v1';
    const mark=()=>cdp.eval('JSON.parse(localStorage.getItem('+q(keyName)+')||"[]")');
    const layout=()=>call(()=>{
        let faults=[];
        if(document.documentElement.scrollWidth>innerWidth+1)faults.push('window width');
        for(const n of document.querySelectorAll('.rdt-features :is(button,select,summary, input)')){
            if(!n.getClientRects().length)continue;
            const r=n.getBoundingClientRect();
            if(r.left< -1||r.right>innerWidth+1||n.scrollWidth>n.clientWidth+2)faults.push(n.id||n.textContent);
        }
        return faults;
    });
    for(const language of ['zh-CN','en']){
        const en=language==='en';
        await lang(language);await click('#sidebar [data-nav=home]');
        if(en)await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1.5,mobile:false});
        try{
            const baseline=await calls();
            if(!await cdp.eval('document.querySelector("#homeCatalogTools").open'))await tap('#homeCatalogToggle');
            await tap('#homeFeatureFavorites');
            await visible('[data-feature-favorites][aria-pressed=true]');
            if(!en)assert.match(await cdp.eval(node('.fc-empty p')+'.textContent'),/尚未收藏/);
            else{
                await visible(cp);assert.deepEqual(await mark(),['cp2k-input']);
            }
            await tap('[data-feature-reset]');
            await query(en?'D3 dispersion damping':'色散 阻尼');
            await visible(cp+' summary');
            await tap(cp+' summary');await focus(star);
            const old=await mark();if(en)await key('Enter',13);else await key(' ',32);await settle();
            assert.deepEqual(await mark(),en?[]:['cp2k-input']);
            assert.equal(old.length,en?1:0);
            assert.equal(await cdp.eval('document.activeElement===document.querySelector('+q(star)+')'),true);
            await visible(cp+'[open]');
            await tap('[data-feature-favorites]');
            if(en)assert.match(await cdp.eval(node('.fc-empty p')+'.textContent'),/No feature favorites/);
            await tap('[data-feature-reset]');
            for(const [route,id] of [
                ['structure','symmetry'],['page','cp2k-input'],['file','density'],['folder','cp2k-output'],
                ['analysis','thermal'],['remote','progress'],['page','feature-favorites']
            ]){
                if(await cdp.eval("document.querySelector('#featureFilterPanel').hidden"))await tap('[data-feature-filters]');
                await set('#featureRoute',route);
                await visible('[data-feature='+id+'][data-route='+route+']');
                const all=await cdp.eval('[...document.querySelectorAll("[data-feature]")].map(x=>x.dataset.route)');
                assert.ok(all.length&&all.every(x=>x===route),route);
            }
            await set('#featureRoute','structure');await set('#featureAccess','ready');
            await visible('[data-feature=symmetry][data-access=ready]');
            await set('#featureAccess','setup');
            await visible('.fc-empty');
            await tap('.fc-empty button');await visible(cp);
            assert.deepEqual(await layout(),[],language+' catalog layout');
            assert.deepEqual(await calls(),baseline,'read-only catalog, toggling and filters do not open files');
            await click('#sidebar [data-nav=local]');
            await visible('#localFeatureCatalog');
            const localReady=await wait('local ready','!document.querySelector(".local-desk")?.inert');
            assert.ok(localReady);
            const afterLocalNav=await calls();await tap('#localFeatureCatalog');
            await wait('focus on Route selector','document.activeElement.id==="featureRoute"');
            assert.deepEqual(await calls(),afterLocalNav,'Local catalog link does not read files');
        }finally{
            if(en)await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
    }
    // BE1: the same scoped guide, controls, and folder list survive live translation with no reads.
    await lang('zh-CN');await openCatalog();await query('速度采样间隔');
    await tap('[data-feature=cp2k-output] summary');await tap('[data-feature=cp2k-output] button');
    const hint='[data-local-feature=cp2k-output]';await visible(hint);
    assert.match(await cdp.eval(node(hint)+'.textContent'),/CP2K 计算分析/);
    await cdp.eval('fixture.wb08.note='+node(hint)+';fixture.wb08.dismiss=fixture.wb08.note.querySelector("button");true');
    const before=await calls();await focus(hint+' button');await lang('en');
    assert.match(await cdp.eval(node(hint)+'.textContent'),/CP2K output.*velocity/i);
    assert.doesNotMatch(await cdp.eval(node(hint)+'.textContent'),/[\u4e00-\u9fff]/);
    assert.equal(await cdp.eval('fixture.wb08.note==='+node(hint)+' && fixture.wb08.dismiss===document.activeElement'),true);
    assert.deepEqual(await calls(),before,'language refresh must not reread or refocus the source');

    // BE2: keep the matching command, identify missing capability, and jump to the exact reference.
    await click('#sidebar [data-nav=home]');
    await cdp.eval('delete window.rdtNative.pickLocal;true');
    await find('ENERGY_GAP');
    const title='#quickOptions .rdt-quick-item[aria-selected=true]';
    assert.match(await cdp.eval(node(title+' strong')+'.textContent'),/CP2K inputs/);
    assert.match(await cdp.eval(node(title+' small')+'.textContent'),/Optional structure/);
    await key('Enter',13);await visible('.input-start[open] [data-start-input=cp2k][aria-pressed=true]');
    assert.equal(await cdp.eval('document.querySelector(".input-start [data-start-input=workbench]").hidden'),true);
    await key('Escape',27);await wait('inputs closed','!document.querySelector(".input-start[open]")');
    const space='[data-feature=symmetry]';
    await find('space groups');
    assert.match(await cdp.eval(node(title+' small')+'.textContent'),/pickers are unavailable.*Review in Features/i);
    await key('Enter',13);await visible(space+'[open][data-access=setup]');
    assert.equal(await cdp.eval('document.activeElement==='+node(space+' summary')),true);
    await set('#featureRoute','structure');await set('#featureAccess','ready');await visible('.fc-empty');
    const after=await calls();assert.deepEqual(after,before,'no bridge falls back to reference, never lists or reads');
    // Bridge can disappear while the shortcut is on screen. Re-check at execution.
    await click('#sidebar [data-nav=home]');await cdp.eval('window.rdtNative.pickLocal=fixture.wb08.wrappedPick;true');
    await find('space groups');
    assert.match(await cdp.eval(node(title+' small')+'.textContent'),/structure/i);
    await cdp.eval('delete window.rdtNative.pickLocal;true');
    await key('Enter',13);await visible(space+'[open][data-access=setup]');
    assert.deepEqual(await calls(),before,'no stale chooser runs');
    await cdp.eval('window.rdtNative.pickLocal=fixture.wb08.wrappedPick;true');
    await openCatalog();await set('#featureRoute','analysis');await query('molecular thermal corrections');
    const beforeThermal=await calls();
    await tap('[data-feature=thermal] summary');await tap('[data-feature=thermal] button');
    await visible('dialog.rs-thermal[open]');
    assert.deepEqual(await calls(),beforeThermal,'direct analysis opens the real tool without a picker');
    await key('Escape',27);await wait('thermal closed','!document.querySelector("dialog.rs-thermal[open]")');
    await openCatalog();await query('solvent shell exchange');
    await tap('[data-feature=solvent-shell] summary');await tap('[data-feature=solvent-shell] button');
    await visible('.local-name[title="XDATCAR"]');await tap('.local-name[title="XDATCAR"]');
    await visible('details[open] [data-shell=clock]');
    assert.ok(await cdp.eval('!!document.querySelector(".swb-canvas")'),'existing trajectory reached the actual Solvent shell panel');
    assert.ok(await cdp.eval('fixture.wb08.remoteFavorites===JSON.stringify(db.favorites)'));
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log('PASS F09 favorites and storage isolation, F10 access filters and exact localization, BE1 and BE2, Chinese desktop and English 390px, no unsolicited file access.');
};
