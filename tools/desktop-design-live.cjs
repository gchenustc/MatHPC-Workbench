// Run against the isolated synthetic SSH and science fixtures in test_structure_live.js.
module.exports=async({cdp,f,wait,click,button,clickText,field,set,screenshot,assert,
    nav,listing,sid,root,source,refFolder,testOutcar,outcarStep,outcarPath,cp2kLog,cp2kInput,cp2kFiles,lammpsLog})=>{
    const q=JSON.stringify,mode=process.env.RDT_DESIGN_PAGE;
    const size=(width=1360,height=860,deviceScaleFactor=1)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    const lang=async value=>{await cdp.eval('rdtLocale.setLanguage('+q(value)+')');await settle();};
    const capture=async name=>{
        await settle();await cdp.eval('window.scrollTo(0,0)');
        await screenshot(name);
    };
    const pair=async (n,id)=>{
        await capture(n+'-'+id);
        if(process.env.RDT_DESIGN_ZH_ONLY)return;
        await lang('en');
        if (process.env.RDT_LANGUAGE_AUDIT==='1') {
            const issues=await cdp.eval(`(()=>{const result=new Set();
                for(const el of document.querySelectorAll('#modal * ,#app *,#sidebar *,dialog[open] *')){
                    if(!el.getClientRects().length || el.closest('code,pre,.xterm,[data-rdt-verbatim],.path'))continue;
                    let labels=[el.title,el.placeholder,el.getAttribute('aria-label'),...Array.from(el.childNodes).filter(t=>t.nodeType===3).map(t=>t.textContent)];
                    if(el.matches('select'))labels.push(...[...el.options].map(o=>o.textContent));
                    for(const label of labels)if(label && /[一-鿿]/u.test(label))result.add(label.trim().slice(0,190));
                }
                return [...result];
            })()`);
            if(issues.length)console.log('EN '+id,JSON.stringify(issues));
        }
        await cdp.eval('Promise.all([...document.images].filter(i=>i.src&&!i.hidden).map(i=>i.decode().catch(()=>{}))).then(()=>true)');
        if(id==='saved-downloads')assert.ok(await cdp.eval('document.querySelector("#trBody").innerText.includes("System Downloads folder (default)")'));
        await capture((n+1)+'-'+id+'-en');await lang('zh-CN');
    };
    // Deliberately synthetic series for display tests, separate from the gap,
    // tail and truncated-record fixtures used by parser and robustness tests.
    // A few dialogs build localized labels when opened, so exercise both
    // entry paths instead of switching the locale behind a modal window.
    const verifyDialog=async(selector,name,locale,w)=>{
        const stats=await cdp.eval(`(()=>{
            const root=document.querySelector(${q(selector)}),bad=[];
            for (const el of root.querySelectorAll('button:not(:disabled)')) {
                if(!el.getClientRects().length)continue;
                if(el.hasAttribute('data-glyph') && !rdtSymbols.names.includes(el.dataset.glyph))bad.push('icon '+el.dataset.glyph);
                if(el.clientHeight<el.scrollHeight-2 && getComputedStyle(el).overflowY==='hidden')
                    bad.push('text '+el.className+' '+el.textContent.slice(0,33)+' '+el.clientHeight+' / '+el.scrollHeight);
            }
            const actions=root.querySelectorAll('button[data-glyph=close],#pwCancel,[data-rs="scan"],[data-rs="save-figure"],.cp2k-project-value-row button,.cp2k-builder-footer button.primary');
            for(const b of actions){
                if(b.disabled || !b.getClientRects().length)continue;
                b.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
                const r=b.getBoundingClientRect();
                if(!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))bad.push('obscured '+b.textContent);
            }
            root.scrollTop=0;
            return [root.scrollWidth-root.clientWidth,Math.max(0,Math.round(root.getBoundingClientRect().right-innerWidth)),bad];
        })()`);
        assert.ok(stats[0]<=2 && stats[1]<=2 && !stats[2].length,
            [name,locale,w,JSON.stringify(stats).slice(0,430)].join(' '));
    };
    const dialogViews=async (n,name,selector,open,ready,close)=>{
        for (const locale of process.env.RDT_DESIGN_ZH_ONLY ? ['zh-CN']:['zh-CN','en']) {
            const suffix=locale==='en'?'-en':'';
            await lang(locale);await open();
            await wait(name+' dialog ready',ready || '!!document.querySelector('+q(selector)+')');
            if(locale==='en' && process.env.RDT_LANGUAGE_AUDIT==='1'){
                const englishIssues=await cdp.eval('(()=>{const root=document.querySelector('+q(selector)+');return root.innerText.split("\\n").filter(s=>/[一-鿿]/u.test(s)).slice(0,9);})()');
                if(englishIssues.length)console.log('EN '+name,JSON.stringify(englishIssues));
            }
            await settle();await capture((n+Number(!!suffix))+'-'+name+suffix);
            if(!suffix) {
                await cdp.eval('setDarkMode(true)');await capture(name+'-dark');await cdp.eval('setDarkMode(false)');
            }
            if(name==='cp2k-builder'){
                const original=await cdp.eval('document.querySelector(".cp2k-builder-preview").value');
                for(const index of [1,2,3]){
                    await click('.cp2k-builder-config > .rdt-pane-tabs [role=tab]:nth-child('+(index+1)+')');
                    const state=await cdp.eval('Array.from(document.querySelectorAll(".cp2k-builder [role=tab]")).findIndex(t=>t.getAttribute("aria-selected")==="true")');
                    assert.equal(state,index);
                    await click('.cp2k-builder [role=tab]:first-child');
                }
                await settle();
                assert.equal(await cdp.eval('document.querySelector(".cp2k-builder-preview").value'),original);
            }
            if(!process.env.RDT_DOC_FILTER){
                for (const [w,h,d] of [[960,700,1],[448,660,2]]) {
                    await size(w,h,d);await settle();
                    await verifyDialog(selector,name,locale,w);
                    if(!suffix && w===448)await capture(name+'-compact');
                }
                await size();
            }
            if(close)await close();else await cdp.eval('document.querySelector('+q(selector)+').close()');
            await wait(name+' dialog closed','!document.querySelector('+q(selector)+')');await settle();
        }
        await lang('zh-CN');
    };
    const series=Array.from({length:156},(_,i)=>i+1);
    const temp=i=>(302+16*Math.sin(i/13)+6*Math.cos(i/3.2)+3*Math.cos(i*.87)+2*Math.sin(i*.51)).toFixed(2);
    f.files.set(outcarPath,testOutcar.split('--- Iteration')[0].replace('NSW = 4','NSW = 156')+
        series.map(i=>outcarStep(i,true,temp(i))).join('')+' General timing and accounting informations for this job:\n');
    const dec=n=>n.toFixed(6);
    let total=0;
    f.files.set(cp2kLog,' **** PROGRAM STARTED AT 2026-01-01\n CP2K| version string: CP2K version 9.1\n GLOBAL| Run type MD\n GLOBAL| Project name sample\n MD_PAR| Ensemble type NVE\n'+
        series.map(i=>{
            const energy=-10.24+0.03*Math.cos(i*.24)+.003*Math.sin(i*1.27)-.00032*i+.011*Math.sin(i*.08);
            total+=energy;
            return [' SCF WAVEFUNCTION OPTIMIZATION',' *** SCF run converged in 3 steps ***',
                ' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: '+dec(energy),' MD| Step number    '+i,
                ' MD| Time [fs]    '+i*.5,' MD| Potential energy [hartree]    '+dec(energy)+'   '+dec(total/i),
                ' MD| Temperature [K]    '+temp(i),' MD| *******',''].join('\n');
        }).join('')+' **** PROGRAM ENDED AT 2026-01-01\n');
    f.files.set(lammpsLog,['LAMMPS (22 Jul 2025)','units metal','dimension 3','thermo_style custom step time temp pe press',
        'run 1550','Step Time Temp PotEng Press',
        ...series.map(i=>[(i-1)*10,((i-1)/100).toFixed(2),temp(i+19),dec(-13.83+.02*Math.sin(i/3)),dec(2.4+.4*Math.cos(i/7))].join(' ')),
        'Loop time of 0.1 on 1 procs for 1550 steps with 2 atoms',''].join('\n'));
    f.files.set(cp2kInput,cp2kFiles[cp2kInput]);
    await wait('dashboard loaded','!!document.querySelector("#downloadsHome")');
    await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await cdp.eval('window.rdtNative=Object.assign({},window.rdtNative,{pickLocal:async kind=>{window.localChoice=kind;return {cancelled:true};}})');
    await size();
    if(process.env.RDT_RENDER_BRAND==='1')await require('./render-brand.cjs')(cdp);
    if(mode==='interaction')return require('./desktop-interaction-live.cjs')({cdp,size,lang,settle,wait,pair,capture,assert,sid,root,source,f});
    if(mode==='quality')return require('./quick-access-live.cjs')({cdp,size,lang,settle,wait,pair,capture,assert,sid,root,source,f});
    await cdp.eval('window.demoServers=db.servers;db.servers=[];home()');
    await pair(230,'welcome');
    await cdp.eval('setDarkMode(true)');await capture('welcome-dark');
    await cdp.eval('setDarkMode(false)');
    await size(960,700);await capture('welcome-compact');await size();
    await click('#first');await pair(232,'connection');
    await cdp.eval('document.getElementById("mode").value="key";document.getElementById("mode").dispatchEvent(new Event("change"))');
    await pair(288,'key-form');
    await cdp.eval('document.querySelector("#modal").replaceChildren();db.servers=demoServers;home()');
    if(mode==='welcome')return;
    const recent=[{server:sid,path:root,dir:true},{server:sid,path:source,dir:false},{server:sid,path:outcarPath,dir:false}];
    f.state.recent=recent;
    f.transfer.downloadHistory=['structure.xyz','energy.dat','CONTCAR'].map((name,i)=>({id:'file-'+i,server:sid,path:'C:/Demo/'+name,remote:root+'/'+name,size:[5376,968,835][i],time:1700000000000-i*500000}));
    await cdp.eval(`(async()=>{
      db.recent=${q(recent)};
      db.favorites=[{server:${q(sid)},path:${q(root)}},{server:${q(sid)},path:${q(refFolder)}}];
      const {rememberCase}=await import('/structure/case-overview.mjs');
      rememberCase(localStorage,${q(sid)},${q(root)},{pinned:true,lastPath:${q(source)},summary:'VASP'});
      rememberCase(localStorage,${q(sid)},${q(refFolder)});
      home();refreshTransferHistory();await renderCasePins();
    })()`);
    await wait('downloads loaded','!historyRefreshRunning');
    await pair(234,'dashboard');
    await cdp.eval('setDarkMode(true)');await pair(292,'dashboard-dark');await cdp.eval('setDarkMode(false)');
    if(mode==='dashboard')return;
    await nav('文件');await wait('choose connection','!!document.querySelector("#serverChoices button")');
    await capture('server-picker');
    await click('#serverChoices button');await listing();
    await pair(236,'remote-files');
    await cdp.eval('fileMenu('+q(source)+')');
    await pair(256,'file-commands');
    await click('#closeSheet');
    await cdp.eval('fileMenu('+q(cp2kInput)+')');
    await pair(290,'input-commands');await click('#closeSheet');
    await cdp.eval('setDarkMode(true)');await capture('files-dark');await cdp.eval('setDarkMode(false)');
    if(mode==='files')return;
    for(const [n,key,title,selector] of [[238,'local-start','本地','.local-space'],[240,'jobs','作业','#jobsResult'],
        [242,'terminal','终端','#termHolder'],[244,'transfers','传输','#trBody'],[246,'preferences','设置','#settingsServers']]) {
        await nav(title);
        if(title==='作业') await click('#loadJobs');
        await wait(key+' page','!!document.querySelector('+q(selector)+')?.getBoundingClientRect().height');
        await pair(n,key);
        if(key==='jobs'){
            await dialogViews(284,'job-detail','#modal .sheet',()=>click('#jobsResult button'),
                '!!document.querySelector("#jobProgress button")',()=>click('#closeSheet'));
        }
        if(key==='transfers'){
            await click('[data-ttab=download]');
            await wait('transfer history','document.querySelector("#trList")?.children.length===3');
            await pair(286,'saved-downloads');
        }
    }
    if(mode==='shell')return;
    await cdp.eval('openCase('+q(sid)+','+q(root)+')');
    await wait('case view','!!document.querySelector(".rdt-case-grid")');
    await pair(264,'case');
    await dialogViews(266,'case-summary','dialog.rs-cases[open]',async()=>{
        await click('.case-summary-open');
        await wait('folder scan ready','!!document.querySelector(".rs-cases [data-rs=scan]:enabled")');
        await click('.rs-cases [data-rs=scan]');
        await wait('summary table visible','document.querySelectorAll(".rs-cases .rs-table tbody tr").length>0 && !!document.querySelector(".rs-cases [data-rs=scan]:enabled")');
    });
    await dialogViews(270,'cp2k-project','dialog.cp2k-project-editor[open]',()=>
        cdp.eval('void openCp2kProjectFromFiles('+q(sid)+','+q(cp2kInput)+')'),
        '!!document.querySelector(".cp2k-project-editor[open] [role=tab]")');
    await dialogViews(268,'cp2k-builder','dialog.cp2k-builder[open]',()=>cdp.eval(`(async()=>{
        const {parseStructure}=await import('/structure/index.mjs');
        const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
        const frame=parseStructure(['Si','1','0 2.715 2.715','2.715 0 2.715','2.715 2.715 0','Si','2','Direct','0 0 0','0.25 0.25 0.25',''].join('\\n'),'poscar').getFrame(0);
        openCp2kBuilder({parent:document.body,frame,sourceName:'silicon',constraintBasis:'lattice',
          save:async()=>({cancelled:true}),saveArchive:async()=>({cancelled:true})});
    })()`),'document.querySelector(".cp2k-builder[open] .cp2k-builder-preview")?.value.includes("CUTOFF")');
    await dialogViews(274,'login','#modal .sheet',()=>cdp.eval('void askPassword('+q(sid)+')'),
        '!!document.querySelector("#pwInput")',()=>click('#pwCancel'));
    if(mode==='dialogs')return;
    for(const [n,key,open,target,selector] of [
        [248,'vasp','openVaspOutput',outcarPath,'.vout-chart > .vout-plot'],
        [250,'cp2k','openCp2kOutput',cp2kLog,'.cp2k-output .vout-chart > .vout-plot'],
        [252,'lammps','openLammpsAnalysis',lammpsLog,'.la-plot'],
        [254,'bands-dos','openElectronic',root+'/DOSCAR','.electronic-preview']]) {
        await cdp.eval(open+'('+q(sid)+','+q(target)+')');
        await wait(key+' science view','document.querySelector('+q(selector)+')?.getBoundingClientRect().height>0');
        await pair(n,key);
        const width=await cdp.eval('document.querySelector('+q(selector)+').getBoundingClientRect().width');
        await click('.rdt-plot-width');
        await wait(key+' side panels collapse','document.querySelector(".rdt-plot-wide") && document.querySelector('+q(selector)+').getBoundingClientRect().width>'+width);
        if(key!=='bands-dos'){
            await wait(key+' cursor toolbar below expanded graph',
                'document.querySelector(".rdt-plot-wide .rs-record-link [data-rs=case-pin]")?.offsetWidth>0');
            assert.ok(await cdp.eval('document.querySelector(".rdt-plot-wide .rs-point-locator").innerText.length>3'));
        }
        if(key==='lammps'){
            const arrows=await cdp.eval('["previous","next"].map(k=>{const b=document.querySelector("[data-la="+k+"]");return [b.dataset.glyph,b.offsetWidth,getComputedStyle(b,"::before").maskImage!=="none"]})');
            assert.ok(arrows.every(([icon,w,drawn],i)=>icon===(i?'right':'left')&&w>=25&&drawn),JSON.stringify(arrows));
        }
        if(key==='cp2k')await pair(262,'wide-plot');
        await cdp.eval('document.querySelector(".rdt-plot-width").focus()');
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',windowsVirtualKeyCode:27});
        await wait(key+' details restored','!document.querySelector(".rdt-plot-wide")');
        if(key==='vasp'){
            await dialogViews(272,'plot-studio','dialog.rs-studio[open]',()=>click('.rs-studio-open'),
                'document.querySelector("dialog.rs-studio[open] img")?.naturalWidth>0');
            await dialogViews(276,'result-review','dialog.result-review[open]',()=>click('.review-results'));
        }
        await cdp.eval('setDarkMode(true)');await capture(key+'-dark');await cdp.eval('setDarkMode(false)');
    }
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS desktop pages and scientific views');
};
