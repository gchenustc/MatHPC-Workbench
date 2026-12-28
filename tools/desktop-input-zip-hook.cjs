'use strict';
// Test-only hook for an isolated desktop. Manual mode opens the planned OS
// Save dialog. Unattended mode supplies only that dialog's reply. Both check
// the destination before the production writer runs. No arbitrary picker reads,
// shell actions or project files.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const fixture={
    units:'angstrom',pbc:[true,true,true],cell:[[8,0,0],[0,8,0],[0,0,8]],
    atoms:[
        {id:1,element:'Si',mass:28.085,position:[1,1,1]},
        {id:2,element:'O',mass:15.999,position:[2,3,2]},
        {id:3,element:'Si',mass:28.085,position:[3,1,3]},
        {id:4,element:'O',mass:15.999,position:[4,3,4]}
    ]
};
const cases=[
    {engine:'lammps',language:'zh-CN',name:'new-structure-lammps-minimize.zip',title:'保存 LAMMPS 输入 ZIP',
        scope:'dialog.sc-lammps[open]',save:'[data-rs=lg-save]'},
    {engine:'vasp',language:'en',name:'new-structure-vasp-static.zip',title:'Save VASP input ZIP',
        scope:'dialog.sc-vasp[open]',save:'[data-rs=vg-save]'},
    {engine:'cp2k',language:'zh-CN',name:'new-structure-project.zip',title:'保存 CP2K 项目 ZIP',
        scope:'dialog.cp2k-builder[open]',save:'导出完整项目 ZIP'}
];
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&path.relative(a,b)==='';
function verifyOutputDir(out,scratch){
    assert.ok(['output','output-中文'].includes(path.relative(scratch,out)),'Disposable output directory only');
    assert.ok(fs.lstatSync(out).isDirectory()&&!fs.lstatSync(out).isSymbolicLink());
    assert.ok(same(out,fs.realpathSync.native(out)));
}
function selectedTarget(result,out,scratch,name,cancel,existing=false){
    verifyOutputDir(out,scratch);
    const target=path.join(out,name);
    const prior=fs.lstatSync(target,{throwIfNoEntry:false});
    if(existing)assert.ok(prior?.isFile()&&!prior.isSymbolicLink()&&prior.nlink===1,'Expected previously verified synthetic ZIP');
    else assert.equal(prior,undefined,'Pre-existing target');
    if(cancel){
        assert.ok(result?.canceled===true&&!result.filePath,'Expected operator cancellation');
        return result;
    }
    assert.ok(result?.canceled===false&&path.isAbsolute(result.filePath)&&same(result.filePath,target),
        'The native picker must return exactly the proposed synthetic target');
    return result;
}

// Also exercised by the cloud renderer with a simulated bridge. No direct
// calls to writers or to native save from the renderer driver.
async function runRenderer({evaluate,until,expect,frame=fixture,extended=false}){
    const ready=(scope,target)=>until('enabled control: '+target,()=>evaluate((scope,target)=>{
        const root=document.querySelector(scope);
        const node=target.startsWith('[') ? root?.querySelector(target) :
            [...(root?.querySelectorAll('button')??[])].find(b=>b.textContent.trim()===target);
        return !!node?.getClientRects().length&&!node.disabled&&!node.closest('[hidden],[inert]');
    },scope,target));
    const activate=async(scope,target)=>{
        await ready(scope,target);
        await evaluate((scope,target)=>{
            const root=document.querySelector(scope);
            const node=target.startsWith('[') ? root.querySelector(target) :
                [...root.querySelectorAll('button')].find(b=>b.textContent.trim()===target);
            node.click();
        },scope,target);
    };
    const current=()=>evaluate(()=>{
        const {unmount,transient,savedFrame}=structureSession;
        const f=unmount.currentFrame();
        return {transient,unsaved:hasUnsavedGeneratedStructure(),saved:!!savedFrame,
            atoms:f?.atoms.map(a=>[a.element,...a.position]),
            sameFrame:window.qaZipFrame===f};
    });
    assert.equal(await evaluate(frame=>openGeneratedStructure({frame,source:{}}),frame),true);
    await until('unsaved draft ready',()=>evaluate(()=>Boolean(structureSession?.unmount?.currentFrame?.()?.atoms?.length)&&hasUnsavedGeneratedStructure()));
    await evaluate(()=>{window.qaZipFrame=structureSession.unmount.currentFrame();});
    const baseline=await current();
    assert.deepEqual(baseline,{transient:true,unsaved:true,saved:false,
        atoms:frame.atoms.map(a=>[a.element,...a.position]),sameFrame:true});

    await activate('.swb-inspector-shell','导出');
    await activate('.swb-inspector-shell','[data-work-tool=calculation]');
    for(const step of cases){
        await evaluate(language=>window.rdtLocale.setLanguage(language),step.language);
        await activate('.swb-inspector-shell','[data-work-panel=calculation] [data-engine='+step.engine+']');
        await until(step.engine+' editor',()=>evaluate(scope=>!!document.querySelector(scope)?.getClientRects().length,step.scope));
        if(step.engine==='cp2k'){
            await activate(step.scope,'其他');
            await activate(step.scope,'项目导出');
        }
        if(step.engine==='vasp'){
            await activate(step.scope,'[data-rs=vg-potential]');
            assert.equal(await evaluate(scope=>
                [...document.querySelectorAll(scope+' [data-rs=vg-read],'+scope+' [data-rs=vg-pick]')]
                    .filter(n=>n.getClientRects().length&&!n.disabled).length,step.scope),0);
        }
        const checks=extended?[[true,false],[false,false],[true,true],[false,true]]:[[true,false],[false,false]];
        for(const [cancel,existing] of checks){
            await ready(step.scope,step.save);
            const verifyCompletion=await expect(step,cancel,()=>activate(step.scope,step.save),existing);
            // A finished IPC call re-enables the native-facing export action.
            await ready(step.scope,step.save);
            await until(step.engine+' finished '+(cancel?'cancellation':existing?'refused replacement':'write'),()=>evaluate((scope,cancel,existing)=>{
                const text=document.querySelector(scope)?.innerText??'';
                return cancel ? /已取消|Cancelled[.]/.test(text) : existing ? /已存在|不会覆盖|already exists|will not overwrite/i.test(text) : /已保存|Local ZIP saved/.test(text);
            },step.scope,cancel,existing));
            await verifyCompletion?.();
            assert.deepEqual(await current(),baseline,'Input ZIP must not change the unsaved frame');
        }
        await evaluate(scope=>document.querySelector(scope).close(),step.scope);
        await until(step.engine+' modal cleared',()=>evaluate(scope=>!document.querySelector(scope),step.scope));
    }
    await evaluate(()=>{delete window.qaZipFrame;});
    return baseline.atoms;
}

function exercise({app,BrowserWindow,dialog,scratchDir,outputDir,port}){
    const token=process.env.MATHPC_QA_TOKEN,origin='http://127.0.0.1:'+port+'/';
    const mode=process.env.MATHPC_QA_SAVE_PROMPT;
    assert.match(token||'',/^[a-f0-9]{32}$/);
    assert.ok(['manual','manual-extended','unattended','unattended-extended'].includes(mode),'Expected explicit isolated Save dialog mode');
    const nativeDialogs=mode.startsWith('manual'),extended=mode.endsWith('-extended');
    assert.equal(path.relative(scratchDir,path.dirname(process.execPath)),'package');
    assert.match(path.basename(scratchDir),/^mathpc-qa-[\w-]{6}$/);
    verifyOutputDir(outputDir,scratchDir);
    const report={token,pid:process.pid,mode,nativeDialogs,saves:[],ok:false};
    let main,plan,finished=false,stage='startup';
    const timer=setTimeout(()=>finish(Error('Input ZIP QA timed out')),nativeDialogs&&extended?780000:nativeDialogs?320000:150000);
    function finish(error){
        if(finished)return;
        finished=true;clearTimeout(timer);
        report.ok=!error;
        if(error)report.stage=stage;
        try {
            fs.writeFileSync(path.join(scratchDir,'input-zip-report.json'),JSON.stringify(report,null,2),{flag:'wx'});
        } finally {
            // A failed step can leave this hidden QA window at the unsaved
            // draft prompt. Only the guarded disposable copy may exit this way.
            if(error && !nativeDialogs && checked(main)) main.destroy();
            app.quit();
        }
    }
    const checked=win=>win&&!win.isDestroyed()&&win.webContents.getURL()===origin;
    async function until(name,check,limit=25000){
        stage=name;const start=Date.now();
        while(!finished&&Date.now()-start<limit){
            const value=await check();
            if(value)return value;
            await new Promise(resolve=>setTimeout(resolve,65));
        }
        throw Error('Condition not met');
    }
    const evaluate=(fn,...args)=>{
        assert.ok(checked(main));
        return main.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    };
    const realSave=nativeDialogs ? dialog.showSaveDialog.bind(dialog) : null;
    dialog.showErrorBox=()=>finish(Error('Error dialog blocked'));
    dialog.showOpenDialog=async()=>{
        stage='unexpected file or directory picker';finish(Error(stage));
        return {canceled:true,filePaths:[]};
    };
    dialog.showSaveDialog=async(owner,options)=>{
        const pending=plan;
        try {
            assert.ok(!finished&&owner===main&&checked(owner)&&pending&&!pending.opened);
            const {step,cancel,existing}=pending;
            pending.opened=true;
            stage=step.engine+(nativeDialogs?' OS dialog ':' supplied dialog reply ')+(cancel?'Cancel':'Save');
            assert.equal(options.title,step.title);
            assert.ok(same(options.defaultPath,path.join(outputDir,step.name)));
            assert.deepEqual(options.filters,[{name:'ZIP',extensions:['zip']}]);
            verifyOutputDir(outputDir,scratchDir);
            const instruction=existing?(cancel?'choose Save → No, then cancel the Save dialog':'choose Save → Yes; Workbench still refuses ZIP overwrite'):
                cancel?'choose Cancel':'keep the proposed name and choose Save';
            console.log('QA '+(report.saves.length+1)+'/'+(extended?12:6)+' · '+step.engine.toUpperCase()+' · '+
                (nativeDialogs?instruction:'test-supplied '+(cancel?'Cancel':'Save')+' reply')+' · '+options.defaultPath);
            // Match the planned request first. Unattended acceptance changes
            // only this result; UI, IPC and the isolated disk writer still run.
            const answer=nativeDialogs ? await realSave(owner,options)
                : cancel ? {canceled:true} : {canceled:false,filePath:path.join(outputDir,step.name)};
            assert.ok(!finished&&checked(owner));
            const result=selectedTarget(answer,outputDir,scratchDir,step.name,cancel,existing);
            report.saves.push({engine:step.engine,name:step.name,cancel,title:options.title,...(extended&&{existing})});
            return result;
        } catch(error) {
            finish(error);
            return {canceled:true};
        }
    };
    app.whenReady().then(async()=>{
        main=await until('owned main window',()=>BrowserWindow.getAllWindows().find(checked),30000);
        await until('owned main has no servers',()=>evaluate(()=>!!document.querySelector('#downloadsHome')&&db.servers.length===0&&window.rdtNative?.available===true));
        assert.equal(BrowserWindow.getAllWindows().length,1);
        assert.deepEqual(fs.readdirSync(outputDir),[]);
        main.setTitle('MatHPC Workbench · Isolated input ZIP QA');
        if(nativeDialogs)main.show();
        report.atoms=await runRenderer({evaluate,until,extended,expect:async(step,cancel,activate,existing)=>{
            const before=fs.readdirSync(outputDir).sort();
            const attempted=report.saves.length;
            const prior=existing?fs.readFileSync(path.join(outputDir,step.name)):null;
            plan={step,cancel,existing,opened:false};
            await activate();
            await until(step.engine+' '+mode+(cancel?' cancellation':' Save'),()=>report.saves.length===attempted+1,
                extended?60000:nativeDialogs?42000:12000);
            plan=undefined;
            return ()=>{
                verifyOutputDir(outputDir,scratchDir);
                assert.deepEqual(fs.readdirSync(outputDir).sort(),cancel||existing?before:[...before,step.name].sort());
                if(prior)assert.deepEqual(fs.readFileSync(path.join(outputDir,step.name)),prior,'Existing ZIP unchanged, even after OS confirms replacement');
            };
        }});
        // Native save has finished after the final re-enabled button. Require
        // no extra files, no temporary staging folder, and no second window.
        assert.deepEqual(fs.readdirSync(outputDir).sort(),cases.map(step=>step.name).sort());
        assert.equal(BrowserWindow.getAllWindows().length,1);
        // The unsaved frame was checked after every IPC. Now dispose only the
        // proven synthetic draft before quitting, so the app's own unsaved-work
        // protection does not open an unrelated dialog during fixture cleanup.
        stage='synthetic draft cleanup';
        assert.equal(await evaluate(atoms=>{
            const session=structureSession;
            if(session?.server!=='local:generated-structure'||session.path!=='/new-structure.vasp'||
                session.sourceToken||!hasUnsavedGeneratedStructure()||
                JSON.stringify(session.unmount.currentFrame().atoms.map(a=>[a.element,...a.position]))!==JSON.stringify(atoms))
                return false;
            disposeStructurePage();
            return !hasUnsavedGeneratedStructure();
        },report.atoms),true);
        finish();
    }).catch(finish);
}

module.exports=Object.assign(exercise,{cases,fixture,runRenderer,selectedTarget});
