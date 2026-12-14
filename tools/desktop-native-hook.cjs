'use strict';
// Test-copy only. No debugging socket, clipboard, global input or system picker.
// Keyboard events target the hidden renderer DOM, not the physical keyboard.
// The real preload, IPC handlers, on-disk parser and archive writer stay intact.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const sourceName='Cu-native.vasp',draftKey='mathpc.custom-reaction.draft.v1';

module.exports=function exercise({app,BrowserWindow,dialog,scratchDir,outputDir,port}){
    const phase=Number(process.env.MATHPC_QA_PHASE),token=process.env.MATHPC_QA_TOKEN;
    assert.ok(phase===1||phase===2);
    assert.match(token||'',/^[a-f0-9]{32}$/);
    assert.match(path.basename(scratchDir),/^mathpc-qa-[\w-]{6}$/);
    assert.equal(path.relative(scratchDir,outputDir),'output');
    assert.equal(path.relative(scratchDir,path.dirname(process.execPath)),'package');
    assert.equal(app.getVersion(), '2.4.2');
    assert.ok(Number.isSafeInteger(port)&&port>1024&&port<=65535&&![18763,18764].includes(port));
    const origin='http://127.0.0.1:'+port+'/',childURL=origin+'?structureWindow=1';
    const source=path.join(scratchDir,'input',sourceName);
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
        if(phase!==1||owner!==main||!checked(owner,origin)||expectedDialog!=='pick'||
            !opts?.properties?.includes('openFile')||opts.properties.includes('openDirectory')||report.pickCount)
            return pickerMismatch();
        expectedDialog=null;report.pickCount++;
        guard(source,path.join(scratchDir,'input',sourceName));
        return {canceled:false,filePaths:[source]};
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
    async function openRecipe(){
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
        assert.equal(report.pickCount,0);
        expectedDialog='pick';
        await evaluate(main,()=>{
            document.querySelector('.rdt-quick[open] input').dispatchEvent(
                new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));
        });
        child=await until('detached BrowserWindow',()=>BrowserWindow.getAllWindows().find(w=>
            w!==main&&checked(w,childURL)),22000);
        assert.equal(report.pickCount,1);
        assert.notEqual(main.id,child.id);
        assert.notEqual(main.webContents.id,child.webContents.id);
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
    async function draft(){
        const editor='.rs-reaction-energy ',item=k=>editor+'[data-rs=custom-'+k+']';
        if(!await evaluate(main,()=>!!document.querySelector('#localReactionFreeEnergy')))
            await click(main,'#sidebar [data-nav=local]');
        await click(main,'#localReactionFreeEnergy');
        await visible(main,item('row-2-label'));
        stage=phase===1?'write test draft':'restore test draft';
        if(phase===1){
            await evaluate(main,(selector,tag)=>{
                const edit=(field,value)=>{
                    const el=document.querySelector(selector+'[data-rs=custom-'+field+']');
                    el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
                };
                edit('row-2-label',tag);edit('row-2-energy','-0.25');
            },editor,marker);
        }
        await until(stage,()=>evaluate(main,(selector,key,tag,reopen)=>{
            const el=k=>document.querySelector(selector+'[data-rs=custom-'+k+']');
            const draft=JSON.parse(localStorage.getItem(key)||'null');
            return draft?.states?.[1]?.label===tag&&el('row-2-label')?.value===tag&&
                el('row-2-energy')?.value==='-0.25'&&!el('confirm')?.checked&&el('dat')?.disabled&&
                (!reopen||/已恢复|restored/i.test(el('draft-status')?.textContent||''));
        },editor,draftKey,marker,phase===2));
        await click(main,editor+'[data-rs=close]');
        await until('editor closed',()=>evaluate(main,()=>!document.querySelector('.rs-reaction-energy')));
        report.steps.push(phase===1?'draft-autosave':'draft-restored-unconfirmed');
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
        if(phase===1)await openRecipe();
        await draft();
        main.webContents.session.flushStorageData();
        finish();
    }).catch(finish);
};
