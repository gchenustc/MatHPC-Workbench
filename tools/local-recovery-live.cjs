'use strict';

// RDT_LOCAL_ONLY=1 RDT_LOCAL_RECOVERY_ONLY=1 node tools/test_structure_live.js <Edge>
// The temporary eight-entry fixture is real. A disappearing folder and an
// optional batch manifest are synthetic bridge responses, not user files.
module.exports=async({assert,cdp,click,open,wait,screenshot})=>{
    const refresh='.local-file-actions [data-glyph=refresh]',retry='.local-recovery button';
    const listed=n=>wait('refreshed list '+n,'!document.querySelector(".local-desk").inert && document.querySelectorAll(".local-row").length==='+n);
    const fail=()=>wait('failed listing','!document.querySelector(".local-desk").inert && !!document.querySelector(".local-status.issue")');
    const language=code=>cdp.eval('window.rdtLocale.setLanguage('+JSON.stringify(code)+')');
    await cdp.eval('('+(()=>{
        const read=window.rdtNative.readLocal;
        fixture.lists=[];fixture.missing=false;
        window.rdtNative.readLocal=async(action,data)=>{
            if(action!=='list')return read(action,data);
            fixture.lists.push(data.path);
            if(fixture.hold)await new Promise(resolve=>{fixture.release=resolve;});
            if(fixture.sortNames)return {entries:fixture.sortNames.map(name=>({name,dir:name==='z-dir',size:1}))};
            if(fixture.missing && data.path==='/reference')return {error:'Folder unavailable (synthetic fixture)'};
            const result=await read(action,data);
            // Synthetic chooser race: one selected file disappears before listing.
            if(fixture.partial){
                result.entries=result.entries.filter(e=>e.name==='XDATCAR');
                result.skipped=1;
            }
            if(fixture.batch && data.path==='/')result.entries.push({name:'mathpc-batch.json',dir:false,size:2});
            return result;
        };
    })+')()');
    await open('reference');await listed(1);
    await cdp.eval('('+(()=>{
        const mode=document.querySelector('.local-row select');
        mode.value='preview';mode.onchange();
        const input=document.querySelector('.local-controls input');
        input.value='SrTi';input.oninput();fixture.missing=true;
    })+')()');
    await click(refresh);await fail();
    assert.deepEqual(await cdp.eval('fixture.lists'),['/reference','/reference'],'no implicit folder switch');
    assert.equal(await cdp.eval('document.querySelectorAll(".local-trail button").length'),2,'keep folder trail after refresh fails');
    assert.equal(await cdp.eval('!!document.querySelector(".local-row,.local-controls")'),false,'no stale files or actions');
    await language('en');
    assert.equal(await cdp.eval('document.querySelector(".local-recovery button").textContent'),'Retry');
    await click(retry);await fail();
    assert.equal(await cdp.eval('fixture.lists.at(-1)'),'/reference');
    if(process.env.RDT_DOC_SCREENSHOTS)await screenshot('local-retry-en','.local-desk',true);
    await language('zh-CN');
    assert.equal(await cdp.eval('document.querySelector(".local-recovery button").textContent'),'重试');
    await cdp.eval('fixture.missing=false');await click(retry);await listed(1);
    assert.deepEqual(await cdp.eval('[document.querySelector(".local-controls input").value,document.querySelector(".local-row select").value]'),['SrTi','preview']);
    await cdp.eval('fixture.missing=true');await click(refresh);await fail();
    await click('.local-trail button');await listed(8);
    assert.equal(await cdp.eval('fixture.lists.at(-1)'),'/');
    assert.equal(await cdp.eval('!!document.querySelector(".local-controls .rs-open-batch")'),false);
    // A failed first visit has a different requested and last successful path.
    await cdp.eval('('+(()=>{
        const query=document.querySelector('.local-controls input'),filter=document.querySelector('.local-filter-row select');
        query.value='reference';filter.value='geometry';query.oninput();
    })+')()');
    await open('reference');await fail();
    await language('en');
    await click(refresh);await fail();
    assert.equal(await cdp.eval('fixture.lists.at(-1)'),'/reference','Refresh uses the path shown, even on a failed first visit');
    await click('.local-trail button');await listed(1);
    const filters='[document.querySelector(".local-controls input").value,document.querySelector(".local-filter-row select").value]';
    assert.deepEqual(await cdp.eval(filters),['reference','geometry'],'return to the last successful folder retains its filters');
    await open('reference');await fail();
    await click(retry);await fail();
    assert.equal(await cdp.eval('fixture.lists.at(-1)'),'/reference');
    await language('zh-CN');
    await cdp.eval('fixture.missing=false;fixture.hold=true');await click(refresh);
    await wait('slow listing','!!fixture.release && document.querySelector(".local-desk").inert');
    assert.equal(await cdp.eval('document.querySelector(".local-file-actions [data-glyph=refresh]").disabled'),true);
    assert.equal(await cdp.eval('!!document.querySelector(".local-row,.local-controls")'),false);
    await cdp.eval('fixture.hold=false;fixture.release()');await listed(1);
    assert.deepEqual(await cdp.eval(filters),['','all'],'a successful folder change clears old filters');
    assert.equal(await cdp.eval('document.querySelector(".local-filename").textContent'),'SrTiO3.vasp');
    assert.equal(await cdp.eval('fixture.lists.at(-1)'),'/reference');
    await cdp.eval('fixture.batch=true');await click('.local-trail button');await listed(9);
    for(const code of ['zh-CN','en']){
        await language(code);
        const layout=await cdp.eval('('+(()=>{
            const bar=document.querySelector('.local-controls'),host=bar.closest('.local-space'),old=host.style.width;
            const faults=[],buttons=bar.querySelectorAll('.local-case-actions[role=group] button');
            try{
                for(const width of [320,510,640,866,1160]){
                    host.style.width=width+'px';
                    const bounds=bar.getBoundingClientRect();
                    for(const n of bar.querySelectorAll('input,select,span,strong,button')){
                        const r=n.getBoundingClientRect();
                        if(!r.width||r.left<bounds.left-1||r.right>bounds.right+1||n.scrollWidth>n.clientWidth+1)
                            faults.push([width,n.className||n.tagName]);
                    }
                }
            }finally{host.style.width=old;}
            return {faults,filter:bar.querySelector('.local-filter-row')?.getAttribute('aria-label'),
                scope:bar.querySelector('.local-case-actions strong')?.textContent,
                actions:[...buttons].map(b=>b.className)};
        })+')()');
        assert.deepEqual(layout,{faults:[],filter:code==='en'?'Filter this directory':'筛选当前目录',
            scope:code==='en'?'Current Directory':'当前目录',actions:['rs-open-timeline','rs-open-materials','rs-open-batch','case-summary-open']});
        if(process.env.RDT_DOC_SCREENSHOTS)await screenshot('local-analysis-'+code,'.local-controls',true);
    }
    // Synthetic entries: directories first; preserve browser-locale order and equal-key input order.
    const names=['run-10','run-02','run-2','B','b','é','e','样品3','样品20','z-dir'];
    const shown='[...document.querySelectorAll(".local-filename")].map(e=>e.textContent)';
    const expected=await cdp.eval('fixture.sortNames='+JSON.stringify(names)+';["z-dir",...fixture.sortNames.slice(0,-1).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))]');
    await click(refresh);await listed(names.length);
    assert.deepEqual(await cdp.eval(shown),expected);
    // 7919 is coprime to 20,000, so every index occurs once. Only the first page is rendered.
    await cdp.eval('fixture.sortNames=Array.from({length:20000},(_,i)=>"run-"+(i*7919%20000)+".xyz");true');
    await click(refresh);await listed(100);
    assert.deepEqual(await cdp.eval(shown),Array.from({length:100},(_,i)=>'run-'+i+'.xyz'));
    // A synthetic, named missing file plus two different logs. Do not
    // silently choose one of them; apply the scope through the real room API.
    const pairingDemo=on=>cdp.eval("fetch('/fixture-local',{method:'POST',body:JSON.stringify(['pair-fixture',"+on+"])}).then(r=>r.ok)");
    await cdp.eval('fixture.sortNames=null;fixture.batch=false');
    await pairingDemo(true);await click('#localFiles');await listed(4);
    const roles='[...document.querySelectorAll(".local-pair-records select")].map(s=>[s.parentNode.firstChild.textContent,s.value])';
    assert.deepEqual(await cdp.eval(roles),[['log.lammps','lammps'],['notes.txt','skip'],['OUTCAR','vasp'],['XDATCAR','trajectory']]);
    await wait('two logs need review', 'document.querySelector("[data-pair=confirm]").disabled && document.querySelector(".local-pair .issue").textContent==="Missing or unreadable"');
    assert.equal(await cdp.eval('document.querySelector(".local-pair .issue").parentNode.firstChild.textContent'),'missing.xyz');
    for(const code of ['zh-CN','en']){
        await language(code);
        assert.equal(await cdp.eval('document.querySelector("[data-pair=confirm]").textContent'),code==='en'?'Confirm pairing':'确认配对');
        assert.equal(await cdp.eval('('+(()=>{
            const panel=document.querySelector('.local-pair'),host=panel.closest('.local-space'),old=host.style.width;
            try{
                host.style.width='320px';
                return panel.scrollWidth<=panel.clientWidth+1 && [...panel.querySelectorAll('select,button')].every(n=>n.scrollWidth<=n.clientWidth+1);
            }finally{host.style.width=old;}
        })+')()'),true);
    }
    await cdp.eval('const roleDrop=document.querySelector(".local-pair select");roleDrop.value="skip";roleDrop.onchange()');
    await click('[data-pair=confirm]');await listed(2);
    assert.deepEqual(await cdp.eval(shown),['OUTCAR','XDATCAR']);
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll(".local-row select")].map(s=>s.value)'),['vasp','structure']);
    await click(refresh);await listed(2);
    await click('[data-pair=restore]');await listed(4);
    assert.deepEqual(await cdp.eval(shown),['log.lammps','notes.txt','OUTCAR','XDATCAR']);
    await pairingDemo(false);
    // One surviving file is not a single selection. Keep the warning and
    // wait for an explicit click, including when launched with an XRD intent.
    await cdp.eval('('+(()=>{
        fixture.sortNames=null;fixture.batch=false;fixture.partial=true;fixture.opened=[];
        window.rdtNative.openStructureWindow=async(_server,path,mode,focus)=>{
            fixture.opened.push([path,mode,focus]);return false;
        };
    })+')()');
    const checkPartial=async()=>{
        await wait('partial listing or unexpected handoff','fixture.opened.length || (document.querySelectorAll(".local-row").length===1 && !document.querySelector(".local-desk").inert)');
        assert.deepEqual(await cdp.eval('fixture.opened'),[],'never auto-open a partially readable selection');
        assert.deepEqual(await cdp.eval(shown),['XDATCAR']);
        await wait('missing-file warning','document.querySelector(".local-status:not([hidden])")?.textContent.includes("missing files")');
    };
    await click('#localStructureTools');await click('#localOpenStructureFiles');
    await checkPartial();
    await click('#sidebar [data-nav=features]');
    await wait('XRD catalog entry','!!document.querySelector("[data-feature=powder-xrd] summary")?.offsetWidth');
    await click('[data-feature=powder-xrd] summary');
    await click('[data-feature=powder-xrd] button');
    await wait('XRD intent kept','!!document.querySelector("[data-local-feature=powder-xrd]")');
    await checkPartial();
    await open('XDATCAR');
    await wait('explicit XRD open','!!document.querySelector(".swb-powder-xrd.is-current-task[open]")?.offsetWidth');
    assert.deepEqual(await cdp.eval('fixture.opened'),[['/XDATCAR','structure',{kind:'catalog',featureId:'powder-xrd'}]]);
    await cdp.eval('leaveStructure()');
    await wait('worker released','fixture.activeWorkers===0');
    console.log('PASS Local: failed first visit, slow refresh, retry, root escape, filters, scope groups, 5 widths × 2 locales, 20k synthetic sort, scoped pairing + restore, partial selection recovery (synthetic).');
};
