'use strict';
// Launch a known WB-12 source worktree against the product's loopback fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const screens=[[390,640,1],[720,540,1],[1280,800,1],[1280,800,1.25]];
const home='.workspace-tools-home',nav='#homeWorkspaceTools .workspace-tools-nav',feature='.rdt-features';
function qualify(root){
    const p=fs.realpathSync(root);
    if(!p.split(path.sep).some((segment,i,segments)=>segment==='wb12'&&segments[i-1]==='test-run'))
        throw Error('Use an isolated test-run/wb12 source worktree');
    return p;
}
const run=module.exports=async ({cdp,wait,screenshot,f})=>{
    const q=JSON.stringify,baseline=process.env.RDT_WB12_BASELINE==='1',results=[];
    const waitFor=(sel,description=sel)=>wait(description,'!!document.querySelector('+q(sel)+')?.getClientRects().length',12000);
    await cdp.send('Page.bringToFront');
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await waitFor('#homeLanguage','isolated ready homepage');
    // Synthetic equivalent of Electron file-selection permission; no filesystem
    // outside the fixture and no real system picker. Actions are cancel-only.
    await cdp.eval('fixture.wb12PickCalls=0;window.rdtNative.pickLocal=async()=>{fixture.wb12PickCalls++;return {cancelled:true};}');
    const call=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+q(args)+')');
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const press=async (key,code,vk,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:vk,modifiers});
    };
    const click=async sel=>{
        await waitFor(sel);
        const point=await call(async s=>{
            const n=document.querySelector(s);
            if(n.matches(':disabled')||n.closest('[inert]'))throw Error('Disabled target '+s);
            n.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const b=n.getBoundingClientRect(),x=(b.left+b.right)/2,y=(b.top+b.bottom)/2;
            if(!n.contains(document.elementFromPoint(x,y)))throw Error('Unreachable visual target '+s+' @ '+x+','+y);
            return {x,y};
        },sel);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    };
    const viewport=async ([width,height,zoom])=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:Math.round(width/zoom),
            height:Math.round(height/zoom),deviceScaleFactor:zoom,mobile:false});
        await settle();
    };
    const theme=(lang,dark)=>call((l,d)=>{
        window.rdtLocale.setLanguage(l);
        setThemePreference(d?'dark':'light');
    },lang,dark);
    const zoomAxes=()=>call(()=>{
        document.scrollingElement.scrollTo({top:0,left:0,behavior:'instant'});
        document.querySelector('#app')?.scrollTo({top:0,left:0,behavior:'instant'});
    });
    function firstScreen(){
        return call((isBaseline,root)=>{
            const areas=isBaseline ? ['.rdt-home-actions button','.rdt-hero-actions button','.rdt-starter-title button','.rdt-launch-grid button']
                : [root+' .workspace-tools-nav button',root+' .workspace-tools-list button',root+' .workspace-tools-summary button',
                    '.rdt-home-actions button','.rdt-hero-actions button'];
            const matches=[...new Set(areas.flatMap(s=>[...document.querySelectorAll(s)]))];
            return matches.filter(n=>{
                const r=n.getBoundingClientRect(),visibility=getComputedStyle(n).visibility;
                if(r.width<=0||r.height<=0||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||visibility!=='visible')return false;
                return n.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2));
            }).map(n=>({id:n.id||n.dataset.start||n.dataset.homeToolGroup||n.textContent.trim(),
                kind:n.getAttribute('role')==='tab'?'category':'action'}));
        },baseline,home);
    }
    function bounds(root){
        return call(selector=>{
            const a=document.querySelector('#app'), r=document.querySelector(selector);
            const bad=[];
            const checked=[...r.querySelectorAll('.workspace-tools-summary, .workspace-tools-nav button, .fc-count,.fc-head h1')];
            for(const n of checked){
                const b=n.getBoundingClientRect();
                if(!b.width||!b.height||getComputedStyle(n).visibility!=='visible')continue;
                if(b.left<-1||b.right>innerWidth+1||n.clientWidth>0&&n.scrollWidth>n.clientWidth+1)
                    bad.push({text:n.textContent.trim(),box:[b.left,b.right,b.width],inside:[n.clientWidth,n.scrollWidth]});
            }
            return {width:innerWidth,height:innerHeight,scale:devicePixelRatio,doc:document.documentElement.scrollWidth,
                main:a.scrollWidth,mainWidth:a.clientWidth,bad};
        },root);
    }
    function assertBounds(metrics,label){
        assert.ok(metrics.doc<=metrics.width+1, label+' page horizontally overflows '+q(metrics));
        assert.ok(metrics.main<=metrics.mainWidth+1,label+' app horizontally overflows '+q(metrics));
        assert.deepEqual(metrics.bad,[],label+' categories, title or count are clipped');
    }
    const goHome=async()=>{
        await click('#sidebar [data-nav=home]');
        await waitFor('#homeLanguage');
    };
    for(const [lang,dark] of [['zh-CN',false],['en',false],['zh-CN',true],['en',true]]){
        await goHome();await theme(lang,dark);
        for(const size of screens){
            await viewport(size);await zoomAxes();await settle();
            const b=await bounds(baseline?'#app':home),first=await firstScreen();
            results.push({view:'Home',lang,dark,size,viewport:b,first});
            if(!baseline)assertBounds(b,'Home '+lang+' '+size);
            if(size[0]===390||size[2]===1.25)await screenshot('wb12-home-'+lang+'-'+Number(dark)+'-'+size[0]+'x'+size[2]);
        }
        await click('#sidebar [data-nav=features]');await waitFor('#featureSearch');
        for(const size of screens){
            await viewport(size);await zoomAxes();await settle();
            const b=await bounds(feature);
            results.push({view:'Features',lang,dark,size,viewport:b});
            if(!baseline)assertBounds(b,'Features '+lang+' '+size);
            if(size[0]===390||size[2]===1.25)await screenshot('wb12-features-'+lang+'-'+Number(dark)+'-'+size[0]+'x'+size[2]);
        }
    }
    // Exercise the real first-use renderer with the fixture server list removed.
    await goHome();await cdp.eval('fixture.wb12Servers=db.servers;db.servers=[];home()');
    try {
        for(const [lang,dark] of [['zh-CN',false],['en',true]]){
            await theme(lang,dark);
            for(const size of [screens[0],screens[2]]){
                await viewport(size);await zoomAxes();await settle();
                const b=await bounds(baseline?'#app':home),first=await firstScreen();
                results.push({view:'First use',lang,dark,size,viewport:b,first});
                if(!baseline)assertBounds(b,'First use '+lang+' '+size);
                await screenshot('wb12-first-use-'+lang+'-'+size[0]);
            }
        }
    } finally {await cdp.eval('db.servers=fixture.wb12Servers;delete fixture.wb12Servers;home()');}
    const view=async()=>call(()=>{
        const n=document.activeElement,b=n?.getBoundingClientRect();
        const at=b&&document.elementFromPoint((b.left+b.right)/2,(b.top+b.bottom)/2), style=getComputedStyle(n);
        return {id:n.id,group:n.dataset.homeToolGroup||'',role:n.getAttribute('role'),
            selected:n.getAttribute('aria-selected'),outline:style.outlineStyle,withInk:parseFloat(style.outlineWidth)>=2,
            focusVisible:n.matches(':focus-visible'),onScreen:Boolean(b?.width&&b?.height&&b.left>=-1&&b.right<=innerWidth+1&&at&&n.contains(at)),
            width:b?.width};
    });
    await viewport(screens[0]);await goHome();await theme('en',true);
    if(!baseline){
        await waitFor(nav);
        await call(s=>{const t=document.querySelector(s+' [role=tab][aria-selected=true]');t.scrollIntoView({block:'center'});t.focus();},nav);
        const original=await view();
        assert.equal(original.role,'tab');assert.equal(original.selected,'true');
        await press('ArrowRight','ArrowRight',39);await settle();
        const next=await view();
        assert.equal(next.role,'tab');assert.equal(next.selected,'true');
        assert.notEqual(next.id||next.group,original.id||original.group);
        assert.ok(next.focusVisible&&next.withInk&&next.outline!=='none'&&next.onScreen,'arrow focus visible '+q(next));
        await press('Home','Home',36);await settle();
        const first=await view();
        assert.ok(first.role==='tab'&&first.selected==='true'&&first.onScreen);
        assert.equal(await call(s=>document.querySelector(s+' [role=tab]').id,nav),first.id);
        await press('Tab','Tab',9);await settle();
        const inside=await view();
        assert.equal(await call(sel=>!!document.activeElement.closest(sel+' [role=tabpanel]'),home),true);
        assert.ok(inside.focusVisible&&inside.withInk&&inside.onScreen,'Tab to first panel action '+q(inside));
        await press('Tab','Tab',9,8);await settle();
        const back=await view();
        assert.equal(back.id,first.id);assert.ok(back.focusVisible&&back.withInk&&back.onScreen);
        const selectedStyle=await call(s=>{
            const n=document.querySelector(s+' [aria-selected=true]'), un=document.querySelector(s+' [aria-selected=false]');
            const a=getComputedStyle(n),b=getComputedStyle(un);
            return {shape:getComputedStyle(n,'::before').content,weight:a.fontWeight,otherWeight:b.fontWeight,
                border:a.borderWidth,otherBorder:b.borderWidth};
        },nav);
        assert.ok(selectedStyle.shape!=='none'||selectedStyle.weight!==selectedStyle.otherWeight||selectedStyle.border!==selectedStyle.otherBorder);
    }
    if(!baseline){
        await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
        assert.equal(await call(sel=>{
            const n=document.querySelector(sel+' [role=tab]');
            const s=getComputedStyle(n);
            return s.animationName==='none'&&s.transitionDuration.split(',').every(x=>parseFloat(x)===0);
        },nav),true,'honor reduced-motion preference');
        await cdp.send('Emulation.setEmulatedMedia',{features:[]});
        await click('#sidebar [data-nav=features]');await waitFor(feature+' .workspace-tools-nav');
        const fnav=feature+' .workspace-tools-nav', k=fnav+' button:not(:disabled)';
        await call(s=>{
            const n=document.querySelector(s);n.scrollIntoView({block:'center'});n.focus();
        },k);
        await press('Tab','Tab',9);await settle();
        const second=await view();
        assert.ok(second.onScreen&&second.focusVisible&&second.withInk,'catalog Tab reaches a visible control');
        await press('Tab','Tab',9,8);await settle();
        const prev=await view();
        assert.ok(prev.onScreen&&prev.focusVisible&&prev.withInk,'catalog Shift+Tab restores a visible focus ring');
        assert.equal(await call(s=>document.activeElement===document.querySelector(s),k),true);
        const countText=await call(sel=>document.querySelector(sel+' .workspace-tools-summary[role=status]')?.textContent,feature);
        assert.match(countText??'',/\d/,'match count remains accessible');
        assert.equal(await call(sel=>!!document.querySelector(sel+' button[aria-pressed=true]'),fnav),true);
    }
    async function launchHome(id){
        await goHome();let steps=0;
        // Start each measurement from the same default category; resetting
        // a previously selected tab is fixture setup, not a workbench action.
        if(!baseline){
            const initial='#home-tool-tab-structure';
            await waitFor(initial);
            if(!await call(s=>document.querySelector(s).getAttribute('aria-selected')==='true',initial))await click(initial);
            assert.equal(await call(s=>document.querySelector(s).getAttribute('aria-selected'),initial),'true');
        }
        const tab=await call(id=>{
            const n=document.getElementById(id);
            const panel=n?.closest('[role=tabpanel][hidden]');
            return panel?.id ? [...document.querySelectorAll('[role=tab]')].find(t=>t.getAttribute('aria-controls')===panel.id)?.id:null;
        },id);
        if(tab){await click('#'+tab);steps++;}
        await click('#'+id);return steps+1;
    }
    const costs={};
    costs.newStructure=await launchHome('homeNewStructure');
    await waitFor('.swb-new-structure[open]');
    await press('Escape','Escape',27);
    await wait('new structure closed','!document.querySelector(".swb-new-structure[open]")');
    // Existing builds at minimum retain a reachable visible caller; do not
    // count simulated .focus() as actual return.
    const returned=await view();
    results.push({checked:'focus after real Escape',returned});
    if(!baseline)assert.equal(returned.id,'homeNewStructure','closing returns focus to the invoking action');
    costs.inputWorkflows=await launchHome('homeInputWorkflows');
    await waitFor('.rdt-features[data-input-workflows="true"], .rdt-features [data-input-workflows="true"]');
    assert.equal(await call(()=>document.querySelectorAll('[data-input-capability]').length),30);
    if(!baseline){
        await goHome();await wait('returns to the same home input launcher','document.activeElement.id==="homeInputWorkflows"');
        assert.equal(await call(()=>document.querySelector('#home-tool-tab-inputs').getAttribute('aria-selected')),'true');
    }
    costs.resultReceipt=await launchHome('homeRunReceipt');
    const card='[data-feature=wb11-result-audit]';
    await wait('existing receipt card or direct interactive dialog',
        '!!document.querySelector("[data-wb11-flow=receipt][open]") || !!document.querySelector('+q(card+' summary')+')?.getClientRects().length',12000);
    if(!await call(()=>!!document.querySelector('[data-wb11-flow=receipt][open]'))){
        await waitFor(card+' summary');
        if(!await call(s=>document.querySelector(s).open,card)){await click(card+' summary');costs.resultReceipt++;}
        await click(card+' button.primary');costs.resultReceipt++;
        await waitFor('[data-wb11-flow=receipt][open]');
    }
    await press('Escape','Escape',27);
    await wait('receipt dialog closed','!document.querySelector("[data-wb11-flow=receipt][open]")');
    if(!baseline){
        await waitFor('#localResultsTools','still in Local after closing the receipt audit');
        await wait('Escape focuses Local results action','document.activeElement.id==="localResultsTools"');
        const row=await view();
        assert.ok(row.onScreen&&row.focusVisible&&row.withInk,'Local return is visible '+q(row));
        await goHome();
        assert.equal(await call(()=>document.querySelector('#home-tool-tab-results').getAttribute('aria-selected')),'true',
            'Normal navigation back to Home preserves Results category');
    }
    // Measure the broad result-tools entry and the more specific receipt
    // audit independently. They have different destinations.
    if(baseline){
        await goHome();await click('#sidebar [data-nav=features]');costs.resultTools=1;
        const resultCard='.rdt-features [data-feature=results-tools]';
        await click(resultCard+' summary');costs.resultTools++;
        await click(resultCard+' button.primary');costs.resultTools++;
    }else costs.resultTools=await launchHome('homeResultsHub');
    await waitFor('#localResultsHub[open]');
    await press('Escape','Escape',27);
    await wait('results hub closed','!document.querySelector("#localResultsHub[open]")');
    if(!baseline){
        costs.allCatalog=await launchHome('homeAllFeatures');
        assert.equal(costs.allCatalog,1,'Catalog is a single activation from Home');
        await waitFor('#featureSearch');
        await wait('all original directory rows rendered together',
            'document.querySelectorAll(".rdt-features [data-feature]").length===128');
        assert.ok(costs.newStructure<=2&&costs.inputWorkflows<=2&&costs.resultTools<=2&&costs.resultReceipt<=2,
            'Structure, input, result hub and receipt audit each within two activations: '+q(costs));
    }
    if(!baseline){
        await goHome();
        await cdp.eval('fixture.wb12Picker=window.rdtNative.pickLocal;delete window.rdtNative.pickLocal;home()');
        try {
            await click('#home-tool-tab-results');
            const blocked=await call(()=>{
                const entry=document.getElementById('homeRunReceipt'), reason=document.getElementById(entry?.getAttribute('aria-describedby'));
                return {disabled:entry?.getAttribute('aria-disabled'),focusable:entry?.tabIndex===0,
                    reason:reason?.getClientRects().length ? reason.textContent.trim() : ''};
            });
            assert.equal(blocked.disabled,'true');
            assert.equal(blocked.focusable,true);
            assert.ok(blocked.reason,'disabled action explains the missing desktop file picker');
            await call(()=>document.getElementById('homeRunReceipt').focus());
            await press('Enter','Enter',13);
            assert.equal(await call(()=>!!document.querySelector('#homeWorkspaceTools')&&
                !document.querySelector('[data-wb11-flow=receipt][open]')),true);
        } finally {
            await cdp.eval('window.rdtNative.pickLocal=fixture.wb12Picker;delete fixture.wb12Picker;home()');
        }
    }
    assert.equal(await cdp.eval('fixture.wb12PickCalls'),0,'browsing, audit and tool hubs must not call file pickers');
    assert.deepEqual(f.unexpected,[],'no unexpected communication from the loopback fixture');
    assert.deepEqual(f.calls.filter(x=>/(?:readFile|readRange|readLocal|fileGet|connectServer|submitJob)/i.test(x.action)),[],
        'browsing must not read files, start jobs or connect');
    assert.deepEqual(cdp.errors,[],'no uncaught renderer exceptions');
    console.log('WB12-METRICS '+JSON.stringify({baseline,source:process.env.RDT_WB12_PRODUCT_SHA,
        runner:process.env.RDT_WB12_RUNNER_SHA256,costs,results}));
};
if(require.main===module&&!process.env.NODE_TEST_CONTEXT){
    const root=qualify(process.argv[3]||path.resolve(__dirname,'..'));
    process.env.RDT_WB12_PRODUCT_SHA=require('node:child_process').execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    process.env.RDT_WB12_RUNNER_SHA256=require('node:crypto').createHash('sha256').update(fs.readFileSync(__filename)).digest('hex');
    const program=path.join(root,'tools','test_structure_live.js');
    const text=fs.readFileSync(program,'utf8');
    const needle='    const wb09Modes=';
    assert.ok(text.includes(needle),'Fixture runner anchor changed; review the integration');
    const test=new Module(program,module);test.filename=program;test.paths=Module._nodeModulePaths(path.dirname(program));
    const hook='    return require('+JSON.stringify(__filename)+')({cdp,wait,screenshot,f});\n';
    process.argv=[process.argv[0],program,process.argv[2]];
    test._compile(text.replace(needle,()=>hook+needle),program);
}
