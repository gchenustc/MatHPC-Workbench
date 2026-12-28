'use strict';

// Real Features -> local synthetic POSCAR -> the three existing generators.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
    const q=JSON.stringify,node=s=>'document.querySelector('+q(s)+')';
    const run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait(s,'!!'+node(s)+'?.getClientRects().length');
    const exists=s=>wait(s,'!!'+node(s));
    const focus=async s=>{await visible(s);await run(s=>{
        const e=document.querySelector(s);e.scrollIntoView({block:'center',behavior:'instant'});e.focus();
    },s);assert.equal(await cdp.eval(node(s)+'===document.activeElement'),true,s+' receives focus');};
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
        const p=await run(async s=>{
            const el=document.querySelector(s);el.scrollIntoView({block:'center',behavior:'instant'});
            // Scroll also dismisses the previous field's tooltip.
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
            const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!el.contains(document.elementFromPoint(x,y)))throw Error('Target obscured: '+s+' '+[x,y]+' by '+document.elementFromPoint(x,y)?.outerHTML.slice(0,135));
            return {x,y};
        },s);
        for(const t of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{
            type:t,...p,button:'left',clickCount:1
        });
    };
    const snapshot=async dialog=>run(s=>Array.from(document.querySelector(s).querySelectorAll('input,select,textarea'))
        .filter(e=>!e.closest('[data-input-task-wizard],[data-input-package-summary]'))
        .map(e=>e.type==='checkbox'||e.type==='radio'?e.checked:e.value),dialog);
    const file=path.join(demo,'WB10-report-SiO.vasp');
    const fixtureText='WB10 input report: two synthetic sites\n1\n8 0 0\n0 8 0\n0 0 8\nSi O\n1 1\nDirect\n.125 .125 .125\n.5 .5 .5\n';
    await fs.writeFile(file,fixtureText,{flag:'wx'});
    await localTaskSelection(['WB10-report-SiO.vasp']);
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    const startCalls=f.calls.length;
    const defs={
        cp2k:{dialog:'dialog.cp2k-builder[open]',task:'[data-cp2k-field="run"]',
            invalidField:'[data-cp2k-field="epsScf"]',pattern:/\.inp\b/i},
        vasp:{dialog:'dialog.sc-vasp[open]',task:'[data-rs="vg-job"]',
            invalidField:'[data-rs="vg-ediff"]',pattern:/INCAR/},
        lammps:{dialog:'dialog.sc-lammps[open]',task:'[data-rs="lg-job"]',
            invalidField:'[data-rs="lg-thermo"]',pattern:/in\./}
    };
    try{
        for(const language of ['zh-CN','en']){
            const en=language==='en';
            await cdp.eval('window.rdtLocale.setLanguage('+q(language)+')');
            await wait('language registered','document.documentElement.lang==='+q(language));
            if(en)await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:680,deviceScaleFactor:1.5,mobile:false});
            for(const [engine,d] of Object.entries(defs)){
                const dialog=d.dialog,task=dialog+' '+d.task, control=dialog+' '+d.invalidField;
                const row='[data-feature='+engine+'-input]',launch='[data-work-panel=calculation] button[data-engine='+engine+']';
                await click('#sidebar [data-nav=features]');await set('#featureSearch',engine);
                await tap(row+' summary');await tap(row+' button.primary');
                await tap('.input-start[open] [data-start-input=workbench]');
                await visible(launch);
                assert.equal(await cdp.eval('!!'+node(dialog)),false,'Catalog can select a local source but must not launch automatically');
                await tap(launch);await visible(dialog);
                if(engine==='lammps'&&await cdp.eval('!!'+node(dialog+' [data-rs=lg-use-masses]')+'?.getClientRects().length'))
                    await tap(dialog+' [data-rs=lg-use-masses]');
                const wizard=dialog+' [data-input-task-wizard='+engine+']',
                    inventory=dialog+' [data-input-package-summary='+engine+']';
                if(engine==='lammps')await tap(dialog+' [data-rs=lg-tab-learn]');
                const go=wizard+' [data-task-wizard-action=open]',select=wizard+' [data-task-wizard-field=task]';
                await exists(task);await exists(control);await visible(go);
                await tap(go);await visible(select);
                const previous=await cdp.eval(node(task)+'.value');let next='';
                for(const candidate of await run(s=>[...document.querySelector(s).options].map(x=>x.value).filter(Boolean),select)){
                    await set(select,candidate);
                    if(await cdp.eval('!!'+node(wizard+' [data-task-wizard-change]'))){next=candidate;break;}
                }
                assert.ok(next,'At least one compatible, different existing task for a 3D synthetic frame');
                const original=await snapshot(dialog);
                await focus(select);await key('Escape',27);
                await wait('Escape closes wizard only',node(go)+'?.getAttribute("aria-expanded")==="false"&&!!'+node(dialog));
                assert.deepEqual(await snapshot(dialog),original,'Cancel keeps the entire original form and preview byte-for-byte');
                assert.equal(await cdp.eval(node(go)+'===document.activeElement'),true);
                await tap(go);await set(select,next);
                assert.equal(await cdp.eval(node(task)+'.value'),previous,'Select does not apply a new task');
                await tap(wizard+' [data-task-wizard-action=apply]');
                await wait('Only explicit Apply sets task',node(task)+'.value!=='+q(previous));
                await chooseTask(engine,previous); // continue with the baseline originally valid task
                await visible(inventory);
                await wait('Ready inventory with generated rows',node(inventory)+'?.dataset.state==="ready"');
                const intro=inventory+' [data-rd-help=details]';
                await visible(intro);
                assert.equal(await cdp.eval(node(inventory+' .ip-status')+'.hidden'),true);
                await tap(intro);await visible('dialog.rd-reading-dialog[open]');
                const detail=await cdp.eval(node('dialog.rd-reading-dialog')+'.innerText');
                assert.match(detail,en?/does not save files/:/不保存文件/);
                assert.match(detail,en?/does not read or verify/:/不读取或确认/);
                assert.match(detail,en?/Not packaged as results/:/不当作结果打包/);
                await key('Escape',27);
                await wait('Inventory guide only closes','!document.querySelector(".rd-reading-dialog")&&'+node(intro)+'===document.activeElement');
                const rows=kind=>run((s,k)=>[...document.querySelectorAll(s+' [data-package-group='+k+'] [data-package-entry]')]
                    .map(e=>e.firstElementChild?.textContent?.trim()),inventory,kind);
                const generated=await rows('generated');
                assert.match(generated.join(' '),d.pattern);
                if(engine==='vasp'){
                    assert.ok(generated.includes('POTCAR.spec'));
                    assert.ok(!generated.includes('POTCAR')&&!generated.includes('WAVECAR'));
                    assert.ok((await rows('required')).some(x=>/POTCAR/.test(x)));
                }else if(engine==='lammps')assert.ok(!generated.includes('relaxed-cell.data')&&!generated.includes('density-profile.dat'));
                assert.ok(await run(s=>document.querySelector(s).scrollWidth<=document.querySelector(s).clientWidth+3,inventory),'Inventory has no horizontal clipping');
                const originalValue=await cdp.eval(node(control)+'.value');
                await set(control,0);
                await wait('Invalid preview cannot show stale files',node(inventory)+'?.dataset.state==="invalid"');
                assert.deepEqual(await rows('generated'),[]);
                await set(control,originalValue);
                await wait('Restored valid input restores inventory',node(inventory)+'?.dataset.state==="ready"');
                assert.deepEqual(await rows('generated'),generated);

                const localText=await cdp.eval(node(inventory+' h3')+'?.textContent');
                assert.equal(localText,en?'Input package contents':'输入包清单');
                await key('Escape',27);await wait('Generator is closed','!'+node(dialog));
                await click('[data-action=close-workbench]');await visible('#localFiles');
                console.log('PASS shared #1/#2 actual',engine,language,
                    'including explicit Apply, Cancel, byte-exact unchanged form, and invalid clearing');
            }
            if(en)await cdp.send('Emulation.clearDeviceMetricsOverride');
        }

        const extHeader='WB10 explicit-periodicity fixture Lattice="8 0 0 0 8 0 0 0 18" Properties=species:S:1:pos:R:3';
        for(const [name,header,supported] of [
            ['WB10-implicit.extxyz',extHeader,'unknown'],
            ['WB10-explicit-slab.extxyz',extHeader+' pbc="T T F"','slab']
        ]){
            const text='2\n'+header+'\nSi 1 1 1\nO 3 3 1\n';
            await fs.writeFile(path.join(demo,name),text,{flag:'wx'});
            await localTaskSelection([name]);
            await click('#sidebar [data-nav=features]');await set('#featureSearch','CP2K');
            await tap('[data-feature=cp2k-input] summary');
            await tap('[data-feature=cp2k-input] button.primary');
            await tap('.input-start[open] [data-start-input=workbench]');
            await tap('[data-work-panel=calculation] button[data-engine=cp2k]');
            const dialog=defs.cp2k.dialog,wizard=dialog+' [data-input-task-wizard=cp2k]',
                trigger=wizard+' [data-task-wizard-action=open]',select=wizard+' [data-task-wizard-field=system]';
            await tap(trigger);await visible(select);
            assert.equal(await cdp.eval(node(select)+'.value'),supported,'Explicit two-axis flags and missing flags must differ');
            assert.equal(await cdp.eval(node(select)+'.disabled'),supported!=='unknown','Only a recognized, confirmed structure locks the classification');
            const original=await snapshot(dialog);
            if(supported==='unknown')await set(select,'slab');
            assert.deepEqual(await snapshot(dialog),original,'Even an explicit category selection must not write periodic axes or geometry');
            await tap(wizard+' [data-task-wizard-action=cancel]');
            await key('Escape',27);await wait('Generator closed','!'+node(dialog));
            await click('[data-action=close-workbench]');await visible('#localFiles');
        }
        console.log('PASS actual CP2K wizard entry with missing versus explicit ExtXYZ periodic flags');
    }finally{
        await cdp.send('Emulation.clearDeviceMetricsOverride');
    }
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0,'No generator file or archive saved');
    assert.deepEqual(f.calls.slice(startCalls).filter(x=>x.args?.server&&!String(x.args.server).startsWith('local:')),[]);
    assert.deepEqual(f.unexpected,[]);
    assert.deepEqual(cdp.errors,[]);
};
