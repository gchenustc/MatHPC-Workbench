'use strict';
// RDT_LOCAL_ONLY=1 RDT_LOCAL_TASKS_ONLY=1 node tools/test_structure_live.js <Chromium>
// The test server exposes only its synthetic file tree. Exercise the same
// mounted commands with and without a listing, including real hit testing.
module.exports=async({cdp,wait,click,assert,screenshot,ready,localTaskSelection})=>{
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
        ['localTrajectoryStitch','.rs-stitch','structure'],['localVaspNeb','.rs-neb-builder','structure'],
        ['localMultiwfn','.mw-examples','results'],['localVaspThermal','.rs-thermal','results'],['localArtifactHandoff','.rs-artifact-handoff','inputs'],
        ['localHandoffAudit','.rs-handoff-audit','inputs'],['localReactionFreeEnergy','.rs-reaction-energy','plots']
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
            if(groups.length!==4||buttons.length!==(loaded?8:19))faults.push(['actions',buttons.length]);
            if(fixture.controls.some(n=>!n||visible(n)||!n.isConnected||document.querySelectorAll('#'+n.id).length!==1))faults.push('commands');
            if(host.querySelector('button button'))faults.push('nested controls');
            if(en&&/[\u4e00-\u9fff]/.test([bar.innerText,...[...bar.querySelectorAll('[title],[aria-label]')].map(n=>n.title+n.getAttribute('aria-label'))].join(' ')))faults.push(['mixed language',[bar.innerText,...[...bar.querySelectorAll('[title],[aria-label]')].map(n=>n.title+' '+n.getAttribute('aria-label'))].filter(s=>/[一-龥]/.test(s))]);
            for(const node of buttons){
                const b=node.getBoundingClientRect();
                if(!b.width||b.left<0||b.right>innerWidth+1||node.scrollWidth>node.clientWidth+1||node.scrollHeight>node.clientHeight+1)
                    faults.push(node.id||node.innerText);
            }
            if(!loaded){
                const results=bar.querySelector('[data-local-direct="localPotentialResults"]');
                const label=en?'ML potential results':'通用势结果';
                if(results?.textContent.trim()!==label||bar.querySelector('#localPotentialResultsTitle')?.textContent!==label)
                    faults.push('potential results label');
                if(!results?.title.includes('.mhresult')||bar.querySelector('#localPotentialResultsHint')?.textContent!==results.title)
                    faults.push('potential results hint');
                const plotHint=bar.querySelector('#local-hint-plots')?.textContent||'';
                if(!plotHint||plotHint.length>80||!bar.querySelector('#localPlotsTools')?.title.includes(en?'fit origin':'拟合原点'))
                    faults.push('plot summary and hover details');
                const pos=groups.map(g=>g.getBoundingClientRect());
                for(const [i,j] of [[0,1],[2,3]])if(Math.abs(pos[i].y-pos[j].y)<1){
                    if(Math.abs(pos[i].bottom-pos[j].bottom)>1)faults.push(['card ends',i]);
                    if(Math.abs(groups[i].querySelector('.local-tool-actions').getBoundingClientRect().y-groups[j].querySelector('.local-tool-actions').getBoundingClientRect().y)>1)faults.push(['action bars',i]);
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
                if(!loaded && [320,1360].includes(w)) {
                    for(const task of ['structure','results','inputs','plots']) {
                        const dialog='[data-task="'+task+'"] dialog[open]';
                        await tap(launch(task));await settle();
                        const state=await run(s=>{
                            const el=document.querySelector(s),rect=el.getBoundingClientRect();
                            return [rect.left>=0 && rect.right<=innerWidth+1 && rect.top>=0 && rect.bottom<=innerHeight+1,
                                el.scrollWidth<=el.clientWidth+1,el.innerText,Array.from(el.querySelectorAll('.local-hub-action'),entry=>entry.id)];
                        },dialog);
                        assert(state[0] && state[1],task+' '+w+' '+JSON.stringify(state));
                        if(en)assert.doesNotMatch(state[2],/[\u4e00-\u9fff]/);
                        assert.deepEqual(state[3],{
                            structure:['localNewStructure','localOpenStructureFiles','localPotentialWorkbench','localTrajectoryStitch','localVaspNeb'],
                            results:['localOpenOutput','localPotentialResults','localCompareCases','localOutputAudit','localWb11ResultAudit','localWb11CaseBatch','localVaspThermal','localMultiwfn'],
                            inputs:['localGenerateCp2k','localGenerateVasp','localGenerateLammps','localEditInput','localOpenCase','localArtifactHandoff','localHandoffAudit'],
                            plots:['localImportTable','localOpenPlot','localPasteTable','localReactionFreeEnergy']
                        }[task],task+' at '+w+'px');
                        if(w===1360)await screenshot('v262-'+task+'-tools-'+suffix);
                        await key('Escape',27);
                        assert.equal(await run(s=>document.activeElement===document.querySelector(s),launch(task)),true);
                    }
                }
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
    await wait('keyboard dismissal','!document.querySelector("#localStructureHub[open]")');
    assert.equal(await cdp.eval('document.activeElement.id'),'localStructureTools');
    await key('Tab',9);
    assert.equal(await cdp.eval('document.activeElement.dataset.localDirect'),'localNewStructure');
    await key('Enter',13);
    await wait('create directly','!!document.querySelector(".swb-new-structure[open]")');
    await key('Escape',27);
    await wait('creation dismissed','!document.querySelector("dialog[open]")');
    for(const [id,modal,task] of commands){
        await tap(launch(task));
        await tap('#'+id);
        await wait(id+' opens its dialog','!!document.querySelector('+q(modal+'[open]')+')');
        assert.equal(await cdp.eval('document.querySelectorAll("dialog[open]").length'),1);
        await click(modal+' [data-rs=close]');
        await wait(id+' dismissed','!document.querySelector("dialog[open]")');
    }
    assert.deepEqual(await cdp.eval('fixture.picks'),[]);
    await cdp.eval('fixture.cancel=true');
    const cancelled=['localOpenStructureFiles','localOpenOutput','localCompareCases','localEditInput','localOpenCase','localImportTable','localOpenPlot'];
    const direct=id=>'[data-local-direct="'+id+'"]';
    for(const id of cancelled){
        await tap(direct(id));await settle();
        assert.equal(await cdp.eval('document.activeElement.dataset.localDirect'),id,'restore picker focus');
    }
    const kinds=['files','files','folder','files','folder','files','files'];
    assert.deepEqual(await cdp.eval('fixture.picks'),kinds);
    assert.equal(await cdp.eval('!!document.querySelector(".local-intro") && !document.querySelector(".local-intro").inert'),true);
    await cdp.eval('fixture.cancel=false');
    await tap(direct('localOpenCase'));await ready();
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
    assert.deepEqual(await cdp.eval('fixture.picks'),[...kinds,'folder','close']);
    for(const [task,mode] of [['localImportTable','table'],['localOpenOutput','detect'],['localEditInput','detect'],['localOpenPlot','detect']]){
        await tap(direct(task));
        await wait('one .txt file','!!document.querySelector(".local-row .local-name[title=\\"notes.txt\\"]") && !document.querySelector(".local-desk").inert');
        assert.equal(await cdp.eval('document.querySelector(".local-row select").value'),mode,'scope the open mode to this one picker');
        if(task==='localOpenOutput'){
            await wait('safe preview for unknown output','document.querySelector(".local-preview pre")?.textContent==="<b>plain text only</b>"');
            await key('Escape',27);
        }else assert.equal(await cdp.eval('!!document.querySelector(".local-status.issue:not([hidden])")'),true,'mismatch or invalid table');
        await tap('.local-file-actions [data-glyph=close]');
        await wait('return from '+task,'!!document.querySelector(".local-intro")');
        assert.equal(await cdp.eval('document.activeElement.id'),'localFiles');
    }
    const closeList=async()=>{
        await tap('.local-file-actions [data-glyph=close]');
        await wait('back to task cards','!!document.querySelector(".local-intro")');
    };
    const modalTask=async(id,names,target)=>{
        await localTaskSelection(names);
        await tap(direct(id));
        await wait(id+' matches '+target,'!!document.querySelector('+q(target+'[open]')+')');
        assert.equal(await cdp.eval('document.querySelectorAll("dialog[open]").length'),1);
        if(id==='localEditInput')assert.equal(await cdp.eval('document.querySelector(".local-row select").value'),'project');
        if(id==='localOpenPlot')assert.match(await cdp.eval('document.querySelector(".rs-studio [data-rs=status]").innerText'),/SHA-256/);
        await key('Escape',27);
        await wait('dismissed '+id,'!document.querySelector("dialog[open]")');
        await closeList();
    };
    await modalTask('localCompareCases',[],'.rs-cases');
    await modalTask('localEditInput',['silicon.inp'],'.cp2k-project-editor');
    await modalTask('localImportTable',['table.csv'],'.rs-studio');
    await modalTask('localOpenPlot',['demo.mathpc.zip'],'.rs-studio');
    for(const [id,name,target] of [['localOpenOutput','OUTCAR','.vout-status'],['localOpenStructureFiles','XDATCAR','.swb-canvas']]){
        await localTaskSelection([name]);
        await tap(direct(id));
        await wait(id+' opens dedicated view','!!document.querySelector('+q(target)+')');
        await cdp.eval('leaveStructure()');
        await wait('one row after closing view','document.querySelectorAll(".local-row").length===1 && !document.querySelector(".local-desk").inert');
        await closeList();
    }
    // Follow the existing Local → Calculation results → Open output path,
    // including content sniffing for a CP2K log without a canonical name.
    for(const [file,target] of [['log.lammps','.lammps-analysis .la-plot'],['run-01.out','.cp2k-output .review-results:enabled']]){
        const before=await cdp.eval('fixture.picks.length');
        await localTaskSelection([file]);
        await tap(launch('results'));
        assert.equal(await cdp.eval('fixture.picks.length'),before,'opening the hub does not pick');
        await tap('#localOpenOutput');
        await wait(file+' reaches its analysis','!!document.querySelector('+q(target)+')');
        assert.deepEqual(await cdp.eval('fixture.picks.slice('+before+')'),['files']);
        await cdp.eval('leaveStructure()');
        await wait('result listing restored','document.querySelectorAll(".local-row").length===1 && !document.querySelector(".local-desk").inert');
        await closeList();
    }
    await run(()=>{
        const read=rdtNative.readLocal;
        rdtNative.readLocal=async(action,data)=>{
            const result=await read(action,data);
            if(action==='list' && fixture.partial)result.skipped=true;
            return result;
        };
    });
    for(const partial of [false,true]){
        await localTaskSelection(partial?['OUTCAR']:['OUTCAR','XDATCAR']);
        await run(b=>{fixture.partial=b;},partial);
        await tap(direct('localOpenOutput'));
        await wait('no implicit opening of partial or multiple selections','document.querySelectorAll(".local-row").length==='+ (partial?1:2) +' && !document.querySelector(".local-desk").inert');
        assert.equal(await cdp.eval('!!document.querySelector(".vout-status,dialog[open]")'),false);
        await closeList();
    }
    await run(()=>{fixture.cancel=true;});
    for(const engine of ['Cp2k','Vasp','Lammps']){
        await tap(launch('inputs'));
        const before=await cdp.eval('fixture.picks.length');
        await tap('#localGenerate'+engine);
        await wait('generator before picking', '!!document.querySelector(".input-start[open] [aria-pressed=true][data-start-input='+engine.toLowerCase()+']")');
        assert.equal(await cdp.eval('fixture.picks.length'),before);
        await key('Escape',27);
        await wait('dismissed '+engine+' generator','!document.querySelector("dialog[open]") && !document.querySelector(".local-intro").inert');
        assert.equal(await cdp.eval('document.activeElement.id'),'localInputsTools');
        assert.equal(await cdp.eval('fixture.picks.length'),before);
    }
    assert.deepEqual(cdp.errors,[]);
    console.log('Local tasks: nine sizes, two languages, cards and listing, four categories, thirteen shortcuts, seven specialized tools, keys, cancel, filter, close and TXT modes passed.');
};
