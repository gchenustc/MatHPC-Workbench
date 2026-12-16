'use strict';
// RDT_LOCAL_ONLY=1 RDT_LOCAL_TASKS_ONLY=1 node tools/test_structure_live.js <Chromium>
// The test server exposes only its synthetic file tree. Exercise the same
// mounted commands with and without a listing, including real hit testing.
module.exports=async({cdp,wait,click,assert,screenshot,ready})=>{
    const q=JSON.stringify;
    const run=(fn,...args)=>cdp.eval('('+fn+')('+args.map(q).join(',')+')');
    const settle=()=>run(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))));
    const setSize=async(width,height,deviceScaleFactor=1)=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
        await settle();
    };
    const launch=key=>'[data-task="'+key+'"] .local-launch';
    const key=async(key,windowsVirtualKeyCode)=>{
        for(const type of ['keyDown','keyUp'])
            await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,
                text:type==='keyDown'&&key==='Enter'?'\r':''});
        await settle();
    };
    const commands=[
        ['localStructureTools','#localStructureHub'],['localTrajectoryStitch','.rs-stitch'],
        ['localVaspNeb','.rs-neb-builder'],['localVaspThermal','.rs-thermal'],
        ['localArtifactHandoff','.rs-artifact-handoff'],['localHandoffAudit','.rs-handoff-audit'],
        ['localReactionFreeEnergy','.rs-reaction-energy']
    ];
    await run(async ids=>{
        const pick=rdtNative.pickLocal;
        fixture.picks=[];
        rdtNative.pickLocal=kind=>{
            fixture.picks.push(kind);
            return fixture.cancel?Promise.resolve({cancelled:true}):pick(kind);
        };
        // The workspace captures its picker once, at mount time.
        await renderLocal();
        fixture.controls=ids.map(id=>document.getElementById(id));
    },commands.map(([id])=>id));
    const tap=async selector=>{
        await run(s=>document.querySelector(s).scrollIntoView({block:'nearest'}),selector);
        await settle();
        const point=await run(s=>{
            const el=document.querySelector(s),r=el.getBoundingClientRect();
            const x=r.x+r.width/2,y=r.y+r.height/2;
            if(!el.contains(document.elementFromPoint(x,y)))throw Error('Target covered: '+s);
            return {x,y};
        },selector);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    };
    const capture=async(name,language,loaded)=>{
        await run(()=>{scrollTo(0,0);document.activeElement.blur();});
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
        await settle();
        const result=await run((loaded,en)=>{
            const host=document.querySelector('.local-space'),bar=host.querySelector('.local-toolbar');
            const groups=[...bar.querySelectorAll('.local-tool-group')];
            const visible=n=>n.getClientRects().length>0;
            const buttons=[...bar.querySelectorAll('button')].filter(visible);
            const faults=[];
            const nav=document.querySelector('.rdt-rail-pages');
            if(getComputedStyle(nav).display==='grid'){
                const navButtons=[...nav.querySelectorAll('button')];
                const rows=new Set(navButtons.map(n=>n.offsetTop));
                if(navButtons.length!==8||rows.size!==(innerWidth<490?2:1))faults.push('unbalanced navigation');
                for(const {firstElementChild,lastElementChild} of navButtons)
                    if(!firstElementChild.offsetWidth||lastElementChild.scrollWidth>lastElementChild.clientWidth+1)faults.push(lastElementChild.textContent);
            }
            if(document.documentElement.scrollWidth>innerWidth+1||host.scrollWidth>host.clientWidth+1)faults.push('page width');
            if(groups.length!==4||buttons.length!==(loaded?11:12))faults.push(['actions',buttons.length]);
            if(fixture.controls.some(n=>!n||!visible(n)||!n.isConnected||document.querySelectorAll('#'+n.id).length!==1))faults.push('commands');
            if(host.querySelector('button button'))faults.push('nested controls');
            if(en&&/[\u4e00-\u9fff]/.test([bar.innerText,...[...bar.querySelectorAll('[title],[aria-label]')].map(n=>n.title+n.getAttribute('aria-label'))].join(' ')))faults.push('mixed language');
            for(const node of buttons){
                const b=node.getBoundingClientRect();
                if(!b.width||b.left<0||b.right>innerWidth+1||node.scrollWidth>node.clientWidth+1||node.scrollHeight>node.clientHeight+1)
                    faults.push(node.id||node.innerText);
            }
            if(!loaded){
                const pos=groups.map(g=>g.getBoundingClientRect());
                for(const [i,j] of [[0,1],[2,3]])if(Math.abs(pos[i].y-pos[j].y)<1){
                    if(Math.abs(pos[i].bottom-pos[j].bottom)>1)faults.push(['card ends',i]);
                    if(Math.abs(groups[i].lastElementChild.getBoundingClientRect().y-groups[j].lastElementChild.getBoundingClientRect().y)>1)faults.push(['action bars',i]);
                }
                if(innerWidth>=960&&pos.at(-1).bottom>innerHeight+1)faults.push('cards below fold');
            }else {
                if(innerWidth>=650&&host.querySelector('.local-row').getBoundingClientRect().bottom>innerHeight)
                    faults.push('list below fold');
                if(host.querySelector('.local-head').getBoundingClientRect().bottom>innerHeight)faults.push('folder below fold');
            }
            return faults;
        },loaded,language==='en');
        if(name)await screenshot(name);
        assert.deepEqual(result,[],name+' '+language);
    };
    const layouts=async loaded=>{
        for(const language of ['zh-CN','en']){
            await run(lang=>rdtLocale.setLanguage(lang),language);
            const en=language==='en',suffix=en?'en':'zh';
            for(const [w,h,dark,scale] of [[1360,860,false,1],[960,700,true,1],[650,900,false,1],[425,740,true,1.5],[1152,720,false,1.25],[1920,1080,true,1],[490,800,false,1],[320,700,true,1],[815,900,false,1]]){
                await run(dark=>setDarkMode(dark),dark);
                await setSize(w,h,scale);
                const id=w===1360?(loaded?(en?'191-local-workspace-en':'190-local-workspace'):(en?'239-local-start-en':'238-local-start')):
                    w===650&&loaded?'v256-local-'+suffix:'local-'+(loaded?'list':'cards')+'-'+w+'-'+suffix;
                await capture(id,language,loaded);
            }
        }
        await cdp.eval("setDarkMode(false);rdtLocale.setLanguage('zh-CN')");
        await setSize(1360,860);
    };
    await layouts(false);
    await cdp.eval('document.getElementById("localFolder").focus()');
    await key('Tab',9);
    assert.equal(await cdp.eval('document.activeElement.id'),'localStructureTools');
    await key('Enter',13);
    assert.equal(await cdp.eval('document.activeElement.id'),'localNewStructure');
    await key('Escape',27);
    await wait('keyboard dismissal','!document.getElementById("localStructureHub")');
    assert.equal(await cdp.eval('document.activeElement.id'),'localStructureTools');
    await key('Tab',9);
    assert.equal(await cdp.eval('document.activeElement.id'),'localTrajectoryStitch');
    for(const [id,modal] of commands){
        await tap('#'+id);
        await wait(id+' opens its dialog','!!document.querySelector('+q(modal+'[open]')+')');
        assert.equal(await cdp.eval('document.querySelectorAll("dialog[open]").length'),1);
        await click(modal+(id==='localStructureTools'?' header button':' [data-rs=close]'));
        await wait(id+' dismissed','!document.querySelector("dialog[open]")');
    }
    assert.deepEqual(await cdp.eval('fixture.picks'),[]);
    await cdp.eval('fixture.cancel=true');
    for(const task of ['results','inputs','plots']){
        await tap(launch(task));
        await settle();
        assert.equal(await cdp.eval('document.activeElement.closest("[data-task]")?.dataset.task'),task,'return focus after cancellation');
    }
    assert.deepEqual(await cdp.eval('fixture.picks'),['files','folder','files']);
    assert.equal(await cdp.eval('!!document.querySelector(".local-intro") && !document.querySelector(".local-intro").inert'),true);
    await cdp.eval('fixture.cancel=false');
    await tap(launch('inputs'));await ready();
    await layouts(true);
    await run(()=>{
        const search=document.querySelector('.local-controls input');
        search.value='notes';search.dispatchEvent(new Event('input'));
    });
    await tap('#localStructureTools');await click('#localStructureHub header button');
    await setSize(650,800);await cdp.eval("rdtLocale.setLanguage('en')");
    assert.equal(await cdp.eval('document.querySelector(".local-controls input").value'),'notes');
    assert.equal(await cdp.eval('document.querySelectorAll(".local-row").length'),1);
    await tap('.local-file-actions [data-glyph=close]');
    await wait('return to task cards','!!document.querySelector(".local-intro")');
    await capture('','en',false);
    assert.equal(await cdp.eval('document.querySelectorAll(".local-row").length'),0);
    assert.deepEqual(await cdp.eval('fixture.picks'),['files','folder','files','folder','close']);
    for(const [task,mode] of [['plots','table'],['results','detect']]){
        await tap(launch(task));
        await wait('one .txt file','!!document.querySelector(".local-row .local-name[title=\\"notes.txt\\"]") && !document.querySelector(".local-desk").inert');
        assert.equal(await cdp.eval('document.querySelector(".local-row select").value'),mode,'scope the open mode to this one picker');
        await tap('.local-file-actions [data-glyph=close]');
        await wait('return from '+task,'!!document.querySelector(".local-intro")');
        assert.equal(await cdp.eval('document.activeElement.id'),'localFiles');
    }
    assert.deepEqual(cdp.errors,[]);
    console.log('Local tasks: nine sizes, two languages, cards and listing, seven dialogs, keys, cancel, filter, close and TXT modes passed.');
};
