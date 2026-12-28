'use strict';
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection,screenshot})=>{
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
    const {inputCapabilities}=await import('../web/interface/input-capabilities.mjs');
    const designatedNew=require('./test_wb11_flow_ids.cjs');
    const q=JSON.stringify,id=s=>'document.querySelector('+q(s)+')';
    const evaluate=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const shown=s=>wait(s,'!!'+id(s)+'?.getClientRects().length');
    const go=page=>click('#sidebar [data-nav='+page+']');
    const pickerCount=()=>cdp.eval('fixture.wb10.picks.length');
    const reads=()=>cdp.eval('fixture.wb10.reads');
    const snap=async()=>({picks:await pickerCount(),reads:(await reads()).length});
    async function expectNoIO(label,action){
        const baseline=await snap();
        await action();
        const now=await snap(),traffic=(await reads()).slice(baseline.reads);
        console.log('WB10 catalog light action',label,JSON.stringify({baseline,now,traffic}));
        assert.equal(now.picks,baseline.picks,label+' did not open a picker');
        assert.deepEqual(traffic,[],label+' did not read any file or list a folder');
    }
    async function navigateForLightCheck(locale,page,link){
        const baseline=await snap();
        await go(page);
        if(page==='home' && link==='#homeInputWorkflows')await realClick('#home-tool-tab-inputs');
        await shown(link);
        if(page==='local')await wait('Selected synthetic Local listing settled',
            '!document.querySelector(".local-desk")?.inert && document.querySelector("#localFiles")?.disabled===false');
        const now=await snap(),traffic=(await reads()).slice(baseline.reads);
        console.log('WB10 catalog explicit navigation',locale,page,JSON.stringify({baseline,now,traffic}));
        assert.equal(now.picks,baseline.picks,'navigation did not open a picker');
        assert.ok(traffic.every(item=>page==='local' && item.action==='list' && item.basename==='<selected-root>'),
            'Only explicit navigation to Local may re-list the previously chosen synthetic root');
    }
    async function keyboard(key,num,modifiers=0){
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{
            type,key,code:key.toLowerCase()==='k'?'KeyK':key,modifiers,windowsVirtualKeyCode:num,nativeVirtualKeyCode:num,
            ...(type==='keyDown' && key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})
        });
    }
    async function realClick(s){
        await shown(s);
        const p=await evaluate(s=>{
            const el=document.querySelector(s);el.scrollIntoView({block:'center',behavior:'instant'});
            const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!el.contains(document.elementFromPoint(x,y)))throw Error('Occluded: '+s);
            return {x,y};
        },s);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
    }
    async function set(s,value){
        await shown(s);
        await evaluate((s,value)=>{
            const el=document.querySelector(s);el.value=value;
            el.dispatchEvent(new Event('input',{bubbles:true}));
            if(el.tagName==='SELECT')el.dispatchEvent(new Event('change',{bubbles:true}));
        },s,value);
    }
    const lang=async locale=>{
        await cdp.eval('window.rdtLocale.setLanguage('+q(locale)+')');
        await wait(locale,'document.documentElement.lang==='+q(locale));
    };
    const scope='[data-input-workflows="true"]';
    const listCount=()=>cdp.eval('document.querySelectorAll("[data-input-capability]").length');
    const navBack=async()=>{await click('[data-action=close-workbench]');await shown('#localFiles');};
    const before=f.calls.length;
    await cdp.send('Page.bringToFront');
    if(process.platform==='win32')await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await cdp.eval(`(()=>{
        const {pickLocal,readLocal}=window.rdtNative;
        fixture.wb10={picks:[],reads:[],original:pickLocal};
        fixture.wb10.pick=k=>{fixture.wb10.picks.push(k);return pickLocal(k);};
        window.rdtNative.pickLocal=fixture.wb10.pick;
        window.rdtNative.readLocal=(action,data,...rest)=>{
            const leaf=typeof data?.path==='string' ? data.path.split('/').at(-1) : null;
            const basename=leaf==='' ? '<selected-root>' : leaf===null ? '<no-path>' :
                ['WB10-bulk.vasp','WB10-isolated.xyz','notes.txt'].includes(leaf) ? leaf : '<other-synthetic>';
            fixture.wb10.reads.push({action,basename});
            return readLocal(action,data,...rest);
        };
    })()`);
    const synthetic={
        'WB10-bulk.vasp':'WB10 synthetic Si O\n1\n8 0 0\n0 8 0\n0 0 8\nSi O\n1 1\nDirect\n0 0 0\n0.5 0.5 0.5\n',
        'WB10-isolated.xyz':'3\nWB10 synthetic water\nO 0 0 0\nH 0.96 0 0\nH -0.24 0.93 0\n'
    };
    for(const [name,body] of Object.entries(synthetic))await fs.writeFile(path.join(demo,name),body,{flag:'wx'});
    // Optional complete ranges let small-memory machines use fresh renderers between batches.
    const from=Number(process.env.RDT_TEST_CATALOG_FROM||1), to=Number(process.env.RDT_TEST_CATALOG_TO||inputCapabilities.length);
    assert.ok(Number.isInteger(from)&&Number.isInteger(to)&&from>=1&&from<=to&&to<=inputCapabilities.length);
    const routes=inputCapabilities.filter(row=>row.number>=from&&row.number<=to);
    assert.equal(routes.length,to-from+1);
    for(const locale of ['zh-CN','en']){
        await lang(locale);
        const narrow=locale==='en';if(narrow)await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:660,deviceScaleFactor:1,mobile:false});
        try{
            for(const [page,link] of [['home','#homeInputWorkflows'],['local','#localInputWorkflows']]){
                await navigateForLightCheck(locale,page,link);
                await expectNoIO(locale+' '+page+' workflow shortcut',async()=>{
                    await realClick(link);await shown(scope);
                });
                assert.equal(await listCount(),inputCapabilities.length);
                assert.equal(await cdp.eval('document.activeElement.id'),'featureSearch');
                assert.match(await cdp.eval(id(scope)+'.textContent'),narrow?/Advanced input workflows/:/输入生成进阶功能/);
                const overflowing=await cdp.eval('document.querySelector(".rdt-features").scrollWidth>document.querySelector(".rdt-features").clientWidth+2');
                assert.equal(overflowing,false,'bilingual workflow index fits the renderer content area');
                if(!narrow)await screenshot?.('wb10-'+page+'-workflow-index-zh','.fc-results');
                await realClick('[data-feature-reset]');
                const rendered=await cdp.eval('Array.from(document.querySelectorAll("[data-feature]"),node=>node.dataset.feature)');
                for(const id of designatedNew)assert.equal(rendered.filter(row=>row===id).length,1,id);
                const potentials=['energy-calculator','potential-jobs','potential-results'];
                for(const id of potentials)assert.equal(rendered.filter(row=>row===id).length,1,id);
                assert.equal(rendered.filter(row=>!potentials.includes(row)&&!designatedNew.includes(row)).length,94+inputCapabilities.length);
                assert.ok(rendered.includes('job-array')&&rendered.includes('output-checks')&&!rendered.includes('workflow'));
                assert.equal(new Set(rendered).size,rendered.length);
            }
            // Keyboard search opens a specific explanatory card, never the chooser.
            const query=narrow?'VASP-native k-point spacing':'原生 k 点间距';
            await navigateForLightCheck(locale,'home','#homeInputWorkflows');
            await expectNoIO(locale+' Ctrl+K open and type',async()=>{
                await cdp.eval('document.activeElement.blur()');
                await keyboard('k',75,2);await shown('.rdt-quick[open] input');
                await cdp.send('Input.insertText',{text:query});
                const active='#quickOptions .rdt-quick-item[aria-selected=true]';
                await wait('explicit capability shortcut','!!'+id(active)+'?.textContent.includes('+q(query)+')');
            });
            await expectNoIO(locale+' Ctrl+K Enter and reveal',async()=>{
                await keyboard('Enter',13);
                await shown('[data-feature="vasp-native-kspacing"][open]');
            });
            await realClick('[data-feature-reset]');

            for(const data of routes){
                if(data.number%10===0)await cdp.send('HeapProfiler.collectGarbage');
                const card='[data-feature="'+data.id+'"]';
                await expectNoIO(locale+' filter and reveal '+data.id,async()=>{
                    await set('#featureSearch',data.title[narrow?1:0]);
                    await shown(card+' summary');
                    if(!await cdp.eval(id(card)+'.open'))await realClick(card+' summary');
                    await shown(card+' .fc-guide');
                });
                const conditions=await cdp.eval(id(card+' .fc-guide')+'.textContent');
                assert.ok(conditions.includes('5.4.4')||conditions.includes('9.1')||conditions.includes('Update 4'),data.id);
                if(narrow)assert.doesNotMatch(conditions,/[\u4e00-\u9fff]/u,data.id);
                const p=await pickerCount();
                if(!data.entryId){
                    await realClick(card+' button.primary');
                    await shown('#localFiles');
                    assert.equal(await pickerCount(),p,'shared guidance opens Local, not file selection');
                    await go('features');await shown('#featureSearch');
                    continue;
                }
                const engine=data.entryId.split('-')[0];
                const file=engine==='cp2k' && ![7,8,13].includes(data.number)?'WB10-isolated.xyz':'WB10-bulk.vasp';
                const launcher='[data-work-panel=calculation] button[data-engine="'+engine+'"]';
                const dialog=engine==='cp2k'?'dialog.cp2k-builder[open]':'dialog.sc-'+engine+'[open]';
                await localTaskSelection([file]);await realClick(card+' button.primary');
                await shown('.input-start[open] [data-start-input='+engine+'][aria-pressed=true]');
                assert.equal(await pickerCount(),p);
                await realClick('.input-start [data-start-input=workbench]');await shown(launcher);
                assert.equal(await pickerCount(),p+1);
                assert.equal(await cdp.eval('!!'+id(dialog)),false,'directory never starts a generator itself');
                await realClick(launcher);await shown(dialog);
                const rs=name=>'[data-rs="'+name+'"]';
                if(engine==='vasp'){
                    await chooseTask('vasp',data.number===21?'nvt':'static');
                    if([14,16,17].includes(data.number)){
                        await realClick(rs('vg-mesh'));
                        await set(rs('vg-meshMode'),{14:'manual',16:'native',17:'weighted'}[data.number]);
                    }else if([15,18].includes(data.number)){
                        await realClick(rs('vg-electronic'));await realClick(rs('vg-magnetic'));
                        if(data.number===15)await set(rs('vg-spin'),'2');
                    }else if(data.number===19){await realClick(rs('vg-other'));await realClick(rs('vg-advanced'));}
                    else if([20,21,22].includes(data.number)){
                        await realClick(rs('vg-other'));await realClick(rs('vg-workflows'));
                        if(data.number!==21)await set(rs('vg-pairMode'),data.number===20?'berry':'strain');
                    }
                }else if(engine==='lammps'){
                    await realClick(rs('lg-tab-run'));
                    if([24,25,26,27,28,29,30].includes(data.number))await chooseTask('lammps','nve');
                    if(data.number===26){
                        await realClick(rs('lg-tab-force'));
                        await set(rs('lg-pair'),'lj/cut/coul/long');
                    }
                    if(data.number===28)await set(rs('lg-dump'),'10');
                }else if(data.number>30){
                    await realClick(dialog+' .cp2k-open-lab');
                    await shown(data.selector);
                    assert.equal(await cdp.eval('Number(document.querySelector("dialog.cp2k-lab[open]").dataset.page)'),data.number-30);
                    await keyboard('Escape',27);
                    await wait('lab closed','!'+id('dialog.cp2k-lab'));
                    await keyboard('Escape',27);
                    await wait('generator closed','!'+id(dialog));
                    await navBack();await go('features');await shown('#featureSearch');
                    continue;
                }else{
                    const run={7:'ENERGY',9:'GEO_OPT',10:'ENERGY',11:'BSSE'}[data.number];
                    if(run)await chooseTask('cp2k',run);
                    const pane=await evaluate(s=>document.querySelector(s)?.closest('.cp2k-builder-pane')?.id,data.selector);
                    assert.ok(pane,'CP2K selector must be in an actual mounted pane: '+data.id);
                    await realClick('dialog.cp2k-builder [role=tab][aria-controls="'+pane+'"]');
                }
                await evaluate(s=>{
                    const parents=[];
                    for(let n=document.querySelector(s);n;n=n.parentElement)if(n.tagName==='DETAILS'&&!n.open)parents.unshift(n);
                    for(const n of parents)n.firstElementChild.click();
                },data.selector);
                await shown(data.selector);
                await screenshot?.('wb10-'+data.number+'-'+(narrow?'en':'zh'),data.selector);
                await keyboard('Escape',27);await wait(engine+' closed','!'+id(dialog));
                await navBack();await go('features');await shown('#featureSearch');
            }
        }finally{
            if(narrow)await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
    }
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(f.calls.slice(before).filter(x=>x.args?.server && !String(x.args.server).startsWith('local:')),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
    console.log(
        'PASS WB10 bilingual catalog entry map '+from+'–'+to+': '+routes.filter(row=>row.entryId).length+
        ' engine controls reached, '+routes.filter(row=>!row.entryId).length+
        ' shared cards opened Local Input tools (shared behavior is tested by REPORT/RECIPE).');
};
