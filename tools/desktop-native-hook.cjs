'use strict';
// Test-copy only. No debugging socket, clipboard, global input or system picker.
// Keyboard events target the hidden renderer DOM, not the physical keyboard.
// The real preload, IPC handlers, on-disk parser and archive writer stay intact.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const sourceName='Cu-native.vasp',draftKey='mathpc.custom-reaction.draft.v1';

// Runs in the isolated renderer. In a hidden window Chromium can delay
// dispatching "close" (and consequently the dialog's remove handler) until
// a later animation frame. Test modality, layout and actual pointer access.
function closedDialog(selector,next){
    const retained=[...document.querySelectorAll(selector)];
    if(document.querySelector('dialog:modal') || retained.some(panel=>
        panel.open || panel.matches(':modal') || panel.getClientRects().length ||
        getComputedStyle(panel).display!=='none' || panel.dataset.qaCloseDelivered))return null;
    const target=document.querySelector(next);
    if(!target || target.matches(':disabled') || target.closest('[inert],[hidden]'))return null;
    const {x,y,width,height}=target.getBoundingClientRect();
    if(!width||!height||!target.contains(document.elementFromPoint(x+width/2,y+height/2)))return null;
    return {pendingCleanup:retained.length};
}

module.exports=function exercise({app,BrowserWindow,dialog,scratchDir,outputDir,port,version,expected}){
    const phase=Number(process.env.MATHPC_QA_PHASE),token=process.env.MATHPC_QA_TOKEN;
    assert.ok(phase===1||phase===2);
    assert.match(token||'',/^[a-f0-9]{32}$/);
    assert.match(path.basename(scratchDir),/^mathpc-qa-[\w-]{6}$/);
    assert.equal(path.relative(scratchDir,outputDir),'output');
    assert.equal(path.relative(scratchDir,path.dirname(process.execPath)),'package');
    assert.match(version,/^\d+\.\d+\.\d+$/);
    assert.equal(app.getVersion(),version);
    assert.ok(Number.isSafeInteger(port)&&port>1024&&port<=65535&&![18763,18764].includes(port));
    const origin='http://127.0.0.1:'+port+'/',childURL=origin+'?structureWindow=1';
    const source=path.join(scratchDir,'input',sourceName);
    const reopenFile=path.join(scratchDir,'input','Cu-reopen.vasp');
    const marker='Cu-QA-'+token.slice(0,10);
    const report={phase,token,pid:process.pid,steps:[],pickCount:0,saves:[],ok:false};
    let main,child,expectedDialog,finished=false,stage='startup',timer;
    function finish(error){
        if(finished)return;
        finished=true;clearTimeout(timer);
        report.ok=!error;
        if(error){
            report.stage=stage;
            // No app data, renderer text, environment dump or filesystem paths in diagnostics.
            report.issue=error.qaReason||error.code||error.name||'failure';
        }
        try{
            fs.writeFileSync(path.join(scratchDir,'phase'+phase+'.json'),JSON.stringify(report,null,2),{flag:'wx'});
        }finally{app.quit();}
    }
    function fail(why){
        const error=Error(why);error.qaReason=why;throw error;
    }
    timer=setTimeout(()=>finish({qaReason:'native test timeout'}),90000);
    const checked=(win,url)=>win&&!win.isDestroyed()&&win.webContents.getURL()===url;
    const guard=(actual,expected)=>{
        assert.equal(path.relative(expected,actual),'');
        assert.equal(path.relative(expected,fs.realpathSync(actual)),'');
    };
    async function until(name,check,limit=14000){
        stage=name;
        const before=Date.now();
        while(!finished&&Date.now()-before<limit){
            const result=await check();
            if(result)return result;
            await sleep(70);
        }
        fail('condition not met');
    }
    const evaluate=(win,fn,...args)=>{
        if(!checked(win,win===main?origin:childURL))fail('window changed');
        return win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    };
    const visible=(win,selector)=>until('visible '+selector,()=>evaluate(win,s=>{
        const el=document.querySelector(s);
        return !!el?.getClientRects().length&&!el.closest('[hidden],[inert]')&&!el.matches(':disabled');
    },selector));
    async function click(win,selector){
        await visible(win,selector);
        await evaluate(win,s=>{document.querySelector(s).click();},selector);
    }
    function pickerMismatch(){
        finish({qaReason:'unplanned dialog blocked'});
        return {canceled:true,filePaths:[]};
    }
    dialog.showErrorBox=()=>finish({qaReason:'startup error dialog blocked'});
    dialog.showOpenDialog=async(owner,opts)=>{
        const first=report.pickCount===0;
        if(phase!==1||owner!==main||!checked(owner,origin)||expectedDialog!==(first?'pick':'reopen')||
            !opts?.properties?.includes('openFile')||opts.properties.includes('openDirectory')||report.pickCount>=3)
            return pickerMismatch();
        expectedDialog=null;report.pickCount++;
        const picked=first?source:reopenFile;
        guard(picked,path.join(scratchDir,'input',first?sourceName:'Cu-reopen.vasp'));
        return {canceled:false,filePaths:[picked]};
    };
    dialog.showSaveDialog=async(owner,opts)=>{
        const planned=expectedDialog;
        if(phase!==1||owner!==child||!checked(owner,childURL)||!planned?.name||
            path.basename(opts?.defaultPath||'')!==planned.name||
            !opts.filters?.some(f=>f.extensions?.includes('zip')))return pickerMismatch();
        expectedDialog=null;
        guard(outputDir,path.join(scratchDir,'output'));
        const target=path.join(outputDir,planned.name);
        if(fs.existsSync(target))return pickerMismatch();
        report.saves.push({name:planned.name,cancel:planned.cancel});
        return planned.cancel?{canceled:true}:{canceled:false,filePath:target};
    };

    async function closeDialog(selector,next){
        const control=selector+'[open] [data-rs=close]';
        await visible(main,control);
        const delivered=await evaluate(main,(sel,key)=>{
            const open=document.querySelectorAll(sel+'[open]');
            if(open.length!==1||!open[0].matches(':modal'))return false;
            const panel=open[0],button=document.querySelector(key);
            const {x,y,width,height}=button.getBoundingClientRect();
            if(!button.contains(document.elementFromPoint(x+width/2,y+height/2)))return false;
            let clicked=false;
            button.addEventListener('click',()=>{clicked=true;},{once:true});
            panel.addEventListener('close',()=>{panel.dataset.qaCloseDelivered='yes';},{once:true});
            button.click();
            return clicked;
        },selector,control);
        assert.ok(delivered,'Close must be clickable in the active dialog');
        const state=await until('non-modal, hidden and next action reachable: '+selector,
            ()=>evaluate(main,closedDialog,selector,next));
        (report.closures??=[]).push({selector,...state});
    }

    async function inspectRuntime(){
        stage='isolated desktop guard';
        const desktop=path.join(scratchDir,'qa-state','desktop');
        guard(app.getPath('desktop'),desktop);
        assert.deepEqual(fs.readdirSync(desktop),[]);
        await click(main,'#sidebar [data-nav=settings]');
        await visible(main,'#rdtAbout #runtimeCheck');
        stage='native about entry';
        assert.equal(await evaluate(main,()=>document.querySelector('#rdtAbout').dataset.version),version);
        await click(main,'#runtimeCheck');
        await until('native runtime report',()=>evaluate(main,()=>!['idle','checking'].includes(document.querySelector('#runtimeReport')?.dataset.status)));
        stage='native report aligned';
        assert.equal(await evaluate(main,()=>document.querySelector('#runtimeReport').dataset.status),'aligned');
        assert.ok(await evaluate(main,v=>document.querySelector('#runtimeReport').innerText.includes(v),version));
        const answer=await evaluate(main,async()=>({
            data:await window.rdtNative.runtimeEvidence(),
            index:document.querySelector('meta[name=mathpc-index-sha256]')?.content
        }));
        stage='production reader SHA check';
        const e=answer.data;
        const hash=file=>require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',file))).digest('hex');
        for(const k of ['nativeVersion','runtimeVersion','packageVersion','backendVersion'])assert.equal(e[k],version);
        for(const k of ['shortcut','installedShortcut'])assert.equal(e[k],'missing');
        assert.equal(e.localCommit,expected.localCommit);
        assert.equal(e.releaseCommit,expected.releaseCommit);
        assert.equal(answer.index,e.indexSha256);
        assert.equal(e.indexSha256,hash('runtime/web/index.html'));
        assert.equal(e.startupMainSha256,e.mainSha256);
        assert.equal(e.mainSha256,hash('electron/main.js'));
        assert.equal(e.serverSha256,e.backendServerSha256);
        assert.equal(e.serverSha256,hash('runtime/build/cn/hpc/term/Server.class'));
        assert.equal(e.bridgeSha256,e.backendBridgeSha256);
        assert.equal(e.bridgeSha256,hash('runtime/build/cn/hpc/term/Bridge.class'));
        report.evidence={version:e.nativeVersion,localCommit:e.localCommit,releaseCommit:e.releaseCommit,
            index:e.indexSha256,main:e.mainSha256,server:e.serverSha256,bridge:e.bridgeSha256};
        report.steps.push('about-'+version+'-aligned-isolated-desktop');
        await click(main,'#sidebar [data-nav=local]');
        await click(main,'#localInputsTools');
        await click(main,'#localHandoffAudit');
        await visible(main,'.rs-handoff-audit[open] [data-rs=close]');
        stage='verify ordinary research handoff in memory';
        await evaluate(main,async()=>{
            const {handoffPreview}=await import('/structure/research-handoff.mjs');
            const {batchArchive}=await import('/structure/batch.mjs');
            const plan=handoffPreview({runs:[{engine:'VASP',name:'OUTCAR',segment:1,step:4,
                metrics:{energy:{quantity:'TOTEN',unit:'eV',value:-12}}}]},{tables:true});
            const entries=await plan.files();
            const zip=batchArchive(entries);
            const second=await handoffPreview({runs:[{engine:'VASP',name:'OUTCAR',segment:2,step:6,
                metrics:{energy:{quantity:'TOTEN',unit:'eV',value:-13}}}]},{tables:true}).files();
            const extra=new DataTransfer();
            extra.items.add(new File([batchArchive(second)],'ordinary-second.zip',{type:'application/zip'}));
            const file=new File([zip],'ordinary-research.zip',{type:'application/zip'});
            const input=document.querySelector('.rs-handoff-audit[open] [data-rs=audit-file]');
            const transfer=new DataTransfer();
            transfer.items.add(file);
            input.files=transfer.files;
            input.dispatchEvent(new Event('change',{bubbles:true}));
            const zone=document.querySelector('.rs-handoff-audit[open] [data-rs=audit-drop]');
            zone.dispatchEvent(new DragEvent('drop',{dataTransfer:extra,bubbles:true,cancelable:true}));
            if(!document.querySelector('.rs-handoff-audit[open] [data-rs=audit-retry]')?.textContent.includes('ordinary-second.zip'))
                throw Error('Missing second-file alert');
            window.qaRepeatOrdinary=()=>{
                input.files=extra.files;
                input.dispatchEvent(new Event('change',{bubbles:true}));
            };
        });
        await until('ordinary ZIP audit',()=>evaluate(main,()=>document.querySelector('.rs-handoff-audit[open] [data-rs=audit-note]')?.dataset.state==='verified'));
        assert.deepEqual(await evaluate(main,()=>Array.from(document.querySelectorAll('.rs-handoff-audit[open] [data-rs=audit-entries] > section'),x=>x.dataset.status)),['verified','verified']);
        report.steps.push('ordinary-research-zip-two-matches');
        stage='retry declined ordinary ZIP using the chooser';
        assert.ok(await evaluate(main,()=>{
            const first=document.querySelector('.rs-handoff-audit[open] [data-rs=audit-note]');
            const retry=document.querySelector('.rs-handoff-audit[open] [data-rs=audit-retry]');
            if (!first.textContent.includes('ordinary-research.zip')||retry.hidden||!retry.textContent.includes('ordinary-second.zip'))
                return false;
            window.qaRepeatOrdinary();
            delete window.qaRepeatOrdinary;
            return retry.hidden && first.dataset.state==='checking';
        }));
        await until('second ZIP verified and notice cleared',()=>evaluate(main,()=>{
            const note=document.querySelector('.rs-handoff-audit[open] [data-rs=audit-note]');
            return note?.dataset.state==='verified' && note.textContent.includes('ordinary-second.zip') &&
                document.querySelector('.rs-handoff-audit[open] [data-rs=audit-retry]').hidden;
        }));
        report.steps.push('busy-second-retry-cleared');
        stage='verify ordinary artifact handoff via drop';
        await evaluate(main,async()=>{
            const {previewArtifactHandoff,exportArtifactHandoff}=await import('/structure/artifact-handoff.mjs');
            const model='Cu fixture\n1\n4 0 0\n0 4 0\n0 0 4\nCu\n1\nDirect\n0 0 0\n';
            const preview=await previewArtifactHandoff({mapping:'relax-static',
                source:new File([model],'CONTCAR'),reference:new File([model],'POSCAR')});
            let zip;
            await exportArtifactHandoff(preview,{confirmed:true,saveZip:async(name,bytes)=>{zip=bytes;}});
            const transfer=new DataTransfer();
            transfer.items.add(new File([zip],'ordinary-artifact.zip'));
            document.querySelector('.rs-handoff-audit[open] [data-rs=audit-drop]').dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));
        });
        await until('ordinary artifact ZIP audit',()=>evaluate(main,()=>document.querySelector('.rs-handoff-audit[open] [data-rs=audit-note]')?.dataset.state==='verified'&&document.querySelector('.rs-handoff-audit[open] [data-rs=audit-note]')?.innerText.includes('ordinary-artifact.zip')));
        assert.deepEqual(await evaluate(main,()=>Array.from(document.querySelectorAll('.rs-handoff-audit[open] [data-rs=audit-entries] > section'),x=>x.dataset.status)),['verified']);
        report.steps.push('ordinary-artifact-zip-one-match');
        await closeDialog('.rs-handoff-audit','#localInputsTools');
        await click(main,'#localInputsTools');
        await click(main,'#localHandoffAudit');
        await until('reopen fresh ZIP inspector',()=>evaluate(main,()=>{
            const all=document.querySelectorAll('.rs-handoff-audit[open]');
            return all.length===1 && all[0].matches(':modal') &&
                all[0].querySelector('[data-rs=audit-note]')?.dataset.state==='idle' &&
                all[0].querySelector('[data-rs=audit-retry]')?.hidden &&
                !all[0].querySelector('[data-rs=audit-entries] > section');
        }));
        await closeDialog('.rs-handoff-audit','#sidebar [data-nav=home]');
        report.steps.push('zip-close-reopen-next-action');
        report.steps.push('local-handoff-zip-entry');
        await click(main,'#sidebar [data-nav=home]');
        await until('return home',()=>evaluate(main,()=>!!document.querySelector('#downloadsHome')));
    }

    async function pickRecipe(kind){
        const count=report.pickCount;
        stage='Ctrl+K';
        assert.equal(main.isVisible(),false);
        await evaluate(main,()=>{
            document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'k',code:'KeyK',ctrlKey:true,bubbles:true,cancelable:true}));
        });
        await visible(main,'.rdt-quick[open] input');
        await evaluate(main,()=>{
            const field=document.querySelector('.rdt-quick[open] input');
            field.value='建模配方';field.dispatchEvent(new Event('input',{bubbles:true}));
        });
        await until('Ctrl+K recipe option',()=>evaluate(main,()=>{
            const option=document.querySelector('#quickOptions .rdt-quick-item[aria-selected=true] strong');
            return /建模配方|Modeling recipes/i.test(option?.textContent||'');
        }));
        assert.equal(report.pickCount,count);
        expectedDialog=kind;
        await evaluate(main,()=>{
            document.querySelector('.rdt-quick[open] input').dispatchEvent(
                new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));
        });
        await until('local picker answered',()=>report.pickCount===count+1);
        child=await until('detached BrowserWindow',()=>BrowserWindow.getAllWindows().find(w=>
            w!==main&&checked(w,childURL)),22000);
        assert.equal(report.pickCount,count+1);
        assert.notEqual(main.id,child.id);
        assert.notEqual(main.webContents.id,child.webContents.id);
        assert.equal(child.isVisible(),false);
    }
    async function openRecipe(){
        await pickRecipe('pick');
        await visible(child,'.swb-model-recipes[open].is-current-task [data-action=run-recipe]');
        stage='detached context verification';
        assert.equal(child.isVisible(),false);
        const routed=await evaluate(child,async name=>{
            const context=await window.rdtNative.structureWindowContext();
            return window.rdtNative.available===true&&context?.server?.startsWith('local:')&&
                context.path==='/'+name&&context.focus?.kind==='catalog'&&context.focus.featureId==='recipes'&&
                !document.querySelector('.swb-edit-review:not([hidden])');
        },sourceName);
        assert.ok(routed);
        assert.ok(await evaluate(main,()=>!!document.querySelector('#localFiles')&&!document.querySelector('.swb-model-recipes')));
        report.steps.push('ctrl-k-detached-recipes');
        const panel='.swb-model-recipes ';
        if(await evaluate(child,()=>document.querySelector('[name=recipeEnable_adsorb]')?.checked))
            await click(child,panel+'[name=recipeEnable_adsorb]');
        await click(child,panel+'[data-action=run-recipe]');
        await visible(child,'.swb-edit-review:not([hidden])');
        await visible(child,panel+'[data-action=export-recipes]:enabled');
        report.steps.push('preview');
        for(const [action,name] of [['save-recipe','model-recipe.zip'],['export-recipes','model-recipes.zip']]){
            for(const cancel of [true,false]){
                const before=fs.readdirSync(outputDir).sort();
                expectedDialog={name,cancel};
                const selector=panel+'[data-action='+action+']';
                await click(child,selector);
                await until((cancel?'cancel ':'save ')+name,()=>!expectedDialog&&evaluate(child,(s,c,n)=>{
                    const panel=document.querySelector('.swb-model-recipes');
                    const text=panel?.innerText||'';
                    return !document.querySelector(s)?.disabled&&(c?/已取消保存|Save cancelled/i.test(text):text.includes(n));
                },selector,cancel,name));
                const expected=cancel?before:[...before,name].sort();
                assert.deepEqual(fs.readdirSync(outputDir).sort(),expected);
                if(!cancel)assert.ok(fs.statSync(path.join(outputDir,name)).size>22);
                report.steps.push((cancel?'cancelled:':'written:')+name);
            }
        }
        child.close();
        await until('child closed',()=>child.isDestroyed());
    }
    async function reopenSource(){
        stage='retry incomplete local structure without closing';
        const original=fs.readFileSync(source,'utf8');
        const partial=original.split('\n').slice(0,9).join('\n')+'\n';
        assert.ok(original.startsWith(partial)&&partial.length<original.length);
        fs.writeFileSync(reopenFile,partial,{flag:'wx'});
        guard(reopenFile,reopenFile);
        await pickRecipe('reopen');
        await visible(child,'#structureRetry');
        stage='local text preview from the failed child';
        const reader='.local-preview.local-log[open] ';
        await click(child,'#localStructureText');
        await visible(child,reader+'pre');
        assert.ok(await evaluate(child,(s,text)=> {
            const panel=document.querySelector(s.trim());
            return panel?.matches(':modal') && panel.querySelector('pre').textContent===text &&
                panel.querySelector('[data-log="range"]').textContent.includes(String(text.length)) &&
                !panel.querySelector('textarea,[contenteditable="true"]');
        },reader,partial));
        await evaluate(child,s=>{
            const search=document.querySelector(s+'input[type=search]');
            search.value='Direct';search.dispatchEvent(new Event('input',{bubbles:true}));
        },reader);
        await click(child,reader+'[data-log=find]');
        assert.equal(await evaluate(child,s=>document.querySelector(s+'pre mark')?.textContent,reader),'Direct');
        await click(child,reader+'header button');
        await until('return to failed structure after text preview',()=>evaluate(child,()=>
            !document.querySelector('.local-preview[open]') && !!document.querySelector('#structureRetry')?.getClientRects().length &&
            !!document.querySelector('#structureStatus')?.textContent && !document.querySelector('.swb')));
        await click(child,'#localStructureText');
        await visible(child,reader+'pre');
        report.steps.push('local-failed-structure-text-reopened');
        const prior=child;
        const again=async()=>{
            await click(main,'.local-row .local-name');
            await visible(main,'#localFiles');
        };
        fs.appendFileSync(reopenFile,original.slice(partial.length));
        await click(child,reader+'[data-log=refresh]');
        await until('completed local segment in the same child',()=>evaluate(child,(s,text)=>
            document.querySelector(s+'pre')?.textContent===text,reader,original));
        await again();
        await visible(child,'.swb canvas');
        assert.ok(await evaluate(child,()=>!document.querySelector('.local-preview[open],dialog:modal')));
        report.steps.push('local-text-refresh-and-retry-clean');
        const inspect=()=>evaluate(child,()=>{
            const current=structureSession?.unmount?.currentFrame?.();
            const notice=document.querySelector('#localStructureRevision');
            return {count:current?.atoms.length,element:current?.atoms[0]?.element,a:current?.cell?.[0]?.[0],
                notice:notice?.getClientRects().length?notice.dataset.state:null,unchanged:window.qaReadFrame===current};
        });
        await until('Cu appears after retry',async()=> (await inspect()).element==='Cu');
        assert.ok(await evaluate(child,()=>{
            window.qaReadFrame=structureSession.unmount.currentFrame();
            return window.qaReadFrame.atoms.length===4;
        }));
        assert.equal(BrowserWindow.getAllWindows().length,2);
        report.steps.push('failed-detached-read-retried');
        stage='same-sized replacement keeps the old local workbench';
        const before=fs.statSync(reopenFile);
        const revision=original.replaceAll('Cu','Ag').replaceAll('3.6','4.0');
        assert.equal(Buffer.byteLength(revision),before.size);
        fs.writeFileSync(reopenFile,revision);
        fs.utimesSync(reopenFile,before.atime,before.mtime);
        await pickRecipe('reopen');
        assert.equal(child,prior);
        await until('detect local Ag file without changing Cu canvas',async()=> (await inspect()).notice==='changed');
        assert.deepEqual(await inspect(),{count:4,element:'Cu',a:3.6,notice:'changed',unchanged:true});
        assert.equal(BrowserWindow.getAllWindows().length,2);
        report.steps.push('local-change-protected-working-copy');
        fs.writeFileSync(reopenFile,original);
        await again();
        await until('original content reused without warning',async()=> (await inspect()).notice===null);
        assert.deepEqual(await inspect(),{count:4,element:'Cu',a:3.6,notice:null,unchanged:true});
        child.close();
        await until('previous child closed',()=>prior.isDestroyed());
        fs.writeFileSync(reopenFile,revision);
        await again();
        child=await until('new child for revised Ag input',()=>BrowserWindow.getAllWindows()
            .find(win=>win!==main&&checked(win,childURL)),22000);
        assert.notEqual(child,prior);
        await visible(child,'.swb canvas');
        await until('reopen actual Ag file after close',async()=> (await inspect()).element==='Ag');
        assert.deepEqual(await inspect(),{count:4,element:'Ag',a:4,notice:null,unchanged:false});
        assert.equal(fs.readFileSync(reopenFile,'utf8'),revision);
        child.close();
        await until('reopened child closed',()=>child.isDestroyed());
        report.steps.push('same-bytes-reused-and-fresh-after-close');
    }
    async function draft(){
        const editor='.rs-reaction-energy[open] ',item=k=>editor+'[data-rs=custom-'+k+']';
        if(!await evaluate(main,()=>!!document.querySelector('#localReactionFreeEnergy')))
            await click(main,'#sidebar [data-nav=local]');
        await click(main,'#localPlotsTools');
        await click(main,'#localReactionFreeEnergy');
        await visible(main,item('row-2-label'));
        if(phase===1){
            stage='enter three unequal synthetic free energies and an incomplete alternative';
            await click(main,item('add'));
            await evaluate(main,(selector,tag)=>{
                const el=k=>document.querySelector(selector+'[data-rs=custom-'+k+']');
                const set=(k,value)=>{
                    const field=el(k);
                    if(!field||field.disabled||field.hidden)throw Error('Missing synthetic form field');
                    field.value=value;
                    field.dispatchEvent(new Event('input',{bubbles:true}));
                    field.dispatchEvent(new Event('change',{bubbles:true}));
                };
                set('row-1-label','Test A');set('row-2-label',tag);set('row-3-label','Test C');
                set('row-1-energy','-1.25');set('row-2-energy','-0.50');set('row-3-energy','-1.00');
                set('mode','step');set('row-2-delta','-0.375');set('row-3-delta','');
                set('mode','state');el('che').click();
                set('potential','0.20');set('row-2-pairs','1');set('row-3-pairs','-1');
            },editor,marker);
        }
        await until(phase===1?'three-state draft local autosave':'three-state draft restored unconfirmed',()=>evaluate(main,(selector,key,tag,reopen)=>{
            const el=k=>document.querySelector(selector+'[data-rs=custom-'+k+']');
            const d=JSON.parse(localStorage.getItem(key)||'null');
            if(!d||d.states.length!==3||d.mode!=='state'||!d.useCHE||d.scale!=='RHE'||d.potential!=='0.20')return false;
            const values=[['Test A','-1.25','','0'],[tag,'-0.50','-0.375','1'],['Test C','-1.00','','-1']];
            const ok=values.every(([label,g,dg,n],i)=>{
                const r=d.states[i],field=k=>el('row-'+(i+1)+'-'+k)?.value;
                return r.label===label&&r.G===g&&r.dG===dg&&r.pairs===n&&field('label')===label&&
                    field('energy')===g&&field('delta')===dg&&field('pairs')===n;
            });
            return ok&&el('mode').value==='state'&&el('che').checked&&el('scale').value==='RHE'&&el('potential').value==='0.20'&&
                !el('confirm').checked&&el('dat').disabled&&el('svg').disabled&&el('results').hidden&&
                (!reopen||/已恢复|restored/i.test(el('draft-status').textContent));
        },editor,draftKey,marker,phase===2));
        report.steps.push(phase===1?'draft-autosave':'draft-restored-unconfirmed');
        await click(main,item('confirm'));await click(main,item('run'));
        await visible(main,item('dat'));await visible(main,item('svg'));
        stage='CHE adjusted eV hand calculation and synthetic source checks';
        const rows=await evaluate(main,s=>{
            const results=document.querySelector(s);
            if(db.servers.length!==0||!results?.querySelector('svg'))return null;
            return [...results.querySelectorAll('tbody tr')].map(row=>[...row.cells].slice(2).map(c=>Number(c.textContent)));
        },item('results'));
        // G relative to -1.25: 0, +0.75, +0.25. Adding +0.2 V at +1 then -1
        // pairs changes the individual steps to +0.95 and -0.70 eV.
        assert.deepEqual(rows,[[1,0.75,0.95,0.95],[-1,-0.50,-0.70,0.25]]);
        report.handCheck=rows;
        await closeDialog('.rs-reaction-energy','#sidebar [data-nav=home]');
        await click(main,'#sidebar [data-nav=home]');
        await until('return home after draft',()=>evaluate(main,()=>!!document.querySelector('#downloadsHome')));
    }
    app.whenReady().then(async()=>{
        stage='profile guard';
        for(const key of ['userData','sessionData']){
            const actual=app.getPath(key),rel=path.relative(path.join(scratchDir,'qa-state'),actual);
            if(path.isAbsolute(rel)||rel.split(path.sep).includes('..'))fail('profile escaped temporary state');
            guard(actual,actual);
        }
        main=await until('owned local main window',()=>BrowserWindow.getAllWindows().find(w=>checked(w,origin)),25000);
        await until('home mounted',()=>evaluate(main,()=>!!document.querySelector('#downloadsHome')));
        stage='synthetic startup only';
        assert.equal(BrowserWindow.getAllWindows().length,1);
        assert.equal(main.isVisible(),false);
        const clean=await evaluate(main,(key,tag,phase)=>{
            if(window.rdtNative?.available!==true||typeof db==='undefined'||!Array.isArray(db?.servers)||db.servers.length!==0)return false;
            const value=localStorage.getItem(key);
            return phase===1?value===null:JSON.parse(value||'null')?.states?.[1]?.label===tag;
        },draftKey,marker,phase);
        assert.equal(clean,true);
        report.steps.push('owned-main-empty-servers');
        if(process.env.MATHPC_QA_DRAFT_ONLY!=='1'){
            await inspectRuntime();
            if(phase===1){await openRecipe();await reopenSource();}
        }
        await draft();
        main.webContents.session.flushStorageData();
        finish();
    }).catch(finish);
};
module.exports.closedDialog=closedDialog;
