'use strict';

// Real Features -> local synthetic POSCAR -> the three existing generators.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
    const q=JSON.stringify,node=s=>'document.querySelector('+q(s)+')';
    const run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait(s,'!!'+node(s)+'?.getClientRects().length');
    const exists=s=>wait(s,'!!'+node(s));
    const key=async(name,code)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{
            type,key:name,code:name,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code
        });
    };
    const set=async(s,val)=>{
        await exists(s);await run((s,value)=>{
            const e=document.querySelector(s);e.value=value;
            e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));
        },s,String(val));
    };
    const tap=async s=>{
        await visible(s);
        const p=await run(s=>{
            const el=document.querySelector(s);el.scrollIntoView({block:'center',behavior:'instant'});
            const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!el.contains(document.elementFromPoint(x,y)))throw Error('Target obscured: '+s);
            return {x,y};
        },s);
        for(const t of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{
            type:t,...p,button:'left',clickCount:1
        });
    };
    const snapshot=async dialog=>run(s=>Array.from(document.querySelector(s).querySelectorAll('input,select,textarea'))
        .filter(e=>!e.closest('[data-input-task-wizard],[data-input-parameter-recipe],[data-input-package-summary]'))
        .map(e=>e.type==='checkbox'||e.type==='radio'?e.checked:e.value),dialog);
    const file=path.join(demo,'WB10-recipe-SiO.vasp');
    const fixtureText='WB10 portable recipe: two synthetic sites\n1\n8 0 0\n0 8 0\n0 0 8\nSi O\n1 1\nDirect\n.125 .125 .125\n.5 .5 .5\n';
    await fs.writeFile(file,fixtureText,{flag:'wx'});
    await localTaskSelection(['WB10-recipe-SiO.vasp']);
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await cdp.send('Page.enable');
    await cdp.send('Page.setInterceptFileChooserDialog',{enabled:true});
    await cdp.send('DOM.enable');
    const startCalls=f.calls.length;
    const defs={
        cp2k:{dialog:'dialog.cp2k-builder[open]',
            recipeField:'[data-cp2k-field="epsScf"]',key:'epsScf',newValue:5e-7,target:'9.1'},
        vasp:{dialog:'dialog.sc-vasp[open]',
            recipeField:'[data-rs="vg-ediff"]',key:'ediff',newValue:5e-7,target:'6.4.3',exportTarget:'5.4.4'},
        lammps:{dialog:'dialog.sc-lammps[open]',
            recipeField:'[data-rs="lg-thermo"]',key:'thermo',newValue:57,target:'22Jul2025',versionField:'[data-rs="lg-version"]'}
    };
    await cdp.eval('(()=>{const old=URL.createObjectURL, click=HTMLAnchorElement.prototype.click; window.wb10RecipeDownloads=[]; '+
        'URL.createObjectURL=function(blob){const href=old.call(this,blob);if(blob.type.startsWith("application/json")) '+
        'window.wb10RecipeDownloads.push({href,blob});return href;}; '+
        'HTMLAnchorElement.prototype.click=function(){if(/^matHPC-(?:cp2k|vasp|lammps)-recipe-v1\\.json$/.test(this.download)) '+
        '{const d=window.wb10RecipeDownloads.find(i=>i.href===this.href);if(d)d.name=this.download;return;}return click.call(this);}; '+
        'window.wb10RestoreDownloads=()=>{URL.createObjectURL=old;HTMLAnchorElement.prototype.click=click;' +
        'delete window.wb10RecipeDownloads;delete window.wb10RestoreDownloads;};})()');

    const useRecipe=async({recipe,engine,target,key,value,invalid=false})=>{
        const src=path.join(demo,'wb10-'+engine+'-'+(invalid?'invalid':'valid')+'.json');
        const values=invalid?{[key]:value,hostPath:'must-not-leak'}:{[key]:value};
        try{await fs.writeFile(src,JSON.stringify({format:'mathpc-input-recipe',schema:1,engine,target,values}),{flag:'wx'});}
        catch(error){if(error.code!=='EEXIST')throw error;}
        const tree=await cdp.send('DOM.getDocument',{depth:0}),
            handles=await cdp.send('DOM.querySelector',{nodeId:tree.root.nodeId,selector:recipe+' [data-recipe-file]'});
        assert.ok(handles.nodeId,'Actual native file input');
        await cdp.send('DOM.setFileInputFiles',{nodeId:handles.nodeId,files:[src]});
    };
    try{
        for(const language of ['zh-CN','en']){
            const en=language==='en';
            await cdp.eval('window.rdtLocale.setLanguage('+q(language)+')');
            await wait('language registered','document.documentElement.lang==='+q(language));
            if(en)await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:680,deviceScaleFactor:1.5,mobile:false});
            for(const [engine,d] of Object.entries(defs)){
                const dialog=d.dialog,control=dialog+' '+d.recipeField;
                const row='[data-feature='+engine+'-input]',launch='[data-work-panel=calculation] button[data-engine='+engine+']';
                await click('#sidebar [data-nav=features]');await set('#featureSearch',engine);
                await tap(row+' summary');await tap(row+' button.primary');
                await tap('.input-start[open] [data-start-input=workbench]');
                await visible(launch);
                assert.equal(await cdp.eval('!!'+node(dialog)),false,'Catalog can select a local source but must not launch automatically');
                await tap(launch);await visible(dialog);
                if(engine==='lammps'&&await cdp.eval('!!'+node(dialog+' [data-rs=lg-use-masses]')+'?.getClientRects().length'))
                    await tap(dialog+' [data-rs=lg-use-masses]');
                const recipe=dialog+' [data-input-parameter-recipe='+engine+']';
                const save=recipe+' [data-recipe-action=export]',
                    open=recipe+' [data-recipe-action=open]',submit=recipe+' [data-recipe-action=apply]';
                if(d.versionField){
                    const version=dialog+' '+d.versionField;
                    await visible(version);
                    assert.equal(await cdp.eval(node(version)+'.value'),'','Placeholder is not an explicitly declared LAMMPS release');
                    assert.equal(await cdp.eval(node(save)+'.disabled'),true,'Export refuses an unspecified LAMMPS target');
                    await set(version,d.target);
                    await wait('Explicit LAMMPS release enables recipe export',node(save)+'?.disabled===false');
                    await tap(dialog+' [data-rs=lg-tab-learn]');
                }
                const originalValue=await cdp.eval(node(control)+'.value');
                const beforeInvalid=await snapshot(dialog);
                const previousExports=await cdp.eval('window.wb10RecipeDownloads.length');
                await tap(save);
                const filename='matHPC-'+engine+'-recipe-v1.json';
                await wait('New download from the current engine',
                    'window.wb10RecipeDownloads.length==='+String(previousExports+1)+
                    '&&window.wb10RecipeDownloads.at(-1)?.name==='+q(filename));
                const exportInfo=await cdp.eval('window.wb10RecipeDownloads.at(-1).blob.text().then(data=>{const doc=JSON.parse(data);return {'+
                    'envelope:Object.keys(doc).sort(),schema:doc.schema,engine:doc.engine,target:doc.target,keys:Object.keys(doc.values),'+
                    'leaks:/POTCAR|WAVECAR|synthetic|\\/fixture|[A-Z]:\\\\/.test(data)};})');
                assert.deepEqual(exportInfo.envelope,['engine','format','schema','target','values']);
                assert.equal(exportInfo.schema,1);
                assert.equal(exportInfo.engine,engine);
                assert.equal(exportInfo.target,d.exportTarget||d.target);
                assert.ok(exportInfo.keys.includes(d.key),'Export has the field actually tested');
                assert.equal(exportInfo.leaks,false,'No forbidden input metadata was exported');
                await tap(open);await useRecipe({recipe,engine,target:d.target,key:d.key,value:d.newValue,invalid:true});
                await visible(recipe+' [data-recipe-issue=unknown]');
                assert.equal(await cdp.eval(node(submit)+'.disabled'),true);
                assert.doesNotMatch(await cdp.eval(node(recipe)+'.textContent'),/must-not-leak|hostPath/);
                assert.equal(await cdp.eval(node(control)+'.value'),originalValue);
                assert.deepEqual(await snapshot(dialog),beforeInvalid,'Rejected recipe has no changes to any original form field');
                await tap(recipe+' [data-recipe-action=cancel]');
                await tap(open);await useRecipe({recipe,engine,target:d.target,key:d.key,value:d.newValue});
                await visible(recipe+' [data-recipe-change='+d.key+']');
                const fullBeforeCancel=await snapshot(dialog);
                await tap(recipe+' [data-recipe-action=cancel]');
                assert.deepEqual(await snapshot(dialog),fullBeforeCancel,'Recipe Cancel preserves all original form values');
                await tap(open);await useRecipe({recipe,engine,target:d.target,key:d.key,value:d.newValue});
                await visible(recipe+' [data-recipe-change='+d.key+']');
                assert.equal(await cdp.eval(node(control)+'.value'),originalValue);
                await tap(submit);
                await wait('Recipe explicitly applied','Number('+node(control)+'.value)==='+d.newValue);
                await key('Escape',27);await wait('Generator is closed','!'+node(dialog));
                await click('[data-action=close-workbench]');await visible('#localFiles');
                console.log('PASS shared #3 actual',engine,language,
                    'including user-selected JSON, explicit Apply, Cancel, byte-exact unchanged form, and private-key rejection');
            }
            if(en)await cdp.send('Emulation.clearDeviceMetricsOverride');
        }
    }finally{
        await cdp.eval('window.wb10RestoreDownloads?.()');
        await cdp.send('Page.setInterceptFileChooserDialog',{enabled:false});
    }
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0,'No generator file or archive saved');
    assert.deepEqual(f.calls.slice(startCalls).filter(x=>x.args?.server&&!String(x.args.server).startsWith('local:')),[]);
    assert.deepEqual(f.unexpected,[]);
    assert.deepEqual(cdp.errors,[]);
};
