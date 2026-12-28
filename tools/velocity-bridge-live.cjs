'use strict';
// Exercise file ingestion, the two LAMMPS editors and the potential UI. No accounts or user data.
module.exports=async function velocityBridge(ctx){
    const {cdp,assert,wait,exec,settle,lang,field,seen,no,press,fit,screenshot,click}=ctx;
    const {size,push,prop,set,selector,show,exists,library,upload}=require('./potential-live-driver.cjs')(ctx);
    const scope='dialog.sc-lammps';
    const change=async(k,v)=>{await field(k,v,scope);await settle();};
    const get=(k,p='value')=>exec((k,p)=>document.querySelector('[data-rs="'+k+'"]')?.[p],k,p);
    const ready=async expected=>{
        const preview=await get('lg-preview');
        assert.equal(await get('lg-save','disabled'),!expected,await get('lg-notice','textContent'));
        if(!expected){
            assert.equal(preview,'');
            assert.equal(await get('lg-file','textContent'),'');
        }
        return preview;
    };
    const cp="&FORCE_EVAL\n  &SUBSYS\n    &CELL\n      ABC 12 12 12\n    &END CELL\n    &COORD\n      Si 1 2 3\n      Si 4 5 6\n    &END COORD\n    &VELOCITY\n      UNIT angstrom/ps\n      1 0 0\n      -1 0 0\n    &END VELOCITY\n  &END SUBSYS\n&END FORCE_EVAL\n";
    const poscar=['two sites','1','12 0 0','0 12 0','0 0 12','Si','2','Cartesian','1 2 3','4 5 6',
        'Direct','0.00025 0 0','-0.00025 0 0',''].join('\n');
    const start=async(text,format)=>{
        await exec(async(text,format)=>{
            const {showLammpsProject}=await import('/structure/lammps-project-view.mjs');
            const {parseStructure}=await import('/structure/index.mjs');
            const frame=parseStructure(text,format,{readVelocities:true}).getFrame(0);
            window.bridgeQA={frame,before:JSON.stringify(frame),saved:[]};
            showLammpsProject({doc:document,frame,source:format==='poscar'?'POSCAR':'pair.inp',
                initialInput:{job:'nve',masses:'28.085',units:'metal'},
                api:{archive:async(name,files,engine)=>{
                    window.bridgeQA.saved.push({name,files,engine});return {cancelled:false};
                }}});
        },text,format);
        await seen(scope);await settle();
        assert.match(await ready(true),/^velocity all create/m);
        await press('lg-tab-run',scope);
        await exec(()=>{document.querySelector('details[data-task-fold=initial]').open=true;});
        await seen('[data-rs=lg-velocity]');
        await change('lg-velocity','convert');
    };
    const checkData=async x=>{
        await change('lg-file','structure.data');
        const v=await exec(async()=>{
            const {parseStructure}=await import('/structure/index.mjs');
            const f=parseStructure(document.querySelector('[data-rs=lg-preview]').value,'lammps-data').getFrame(0);
            return f.atoms.map(a=>a.velocity);
        });
        assert.deepEqual(v,[[x,0,0],[-x,0,0]]);
        await change('lg-file','in.workbench');
        assert.doesNotMatch(await ready(true),/^velocity .* create/m);
    };
    const close=async()=>{
        assert.ok(await exec(()=>window.bridgeQA.before===JSON.stringify(window.bridgeQA.frame)));
        await press('close',scope);await no(scope);
    };
    const old=await exec(()=>document.documentElement.dataset.theme||'');
    const theme=t=>exec(t=>{document.documentElement.dataset.theme=t;},t);
    await lang('zh-CN');await theme('light');
    await start(cp,'cp2k-input');await checkData(1);
    await change('lg-units','real');await change('lg-masses','28.085');await checkData(.001);
    await fit(scope);await size(1360,875);
    await exec(()=>document.querySelector('[data-rs=lg-velocity]').scrollIntoView({block:'center'}));
    await settle();await screenshot('31-velocity-cp2k-real',scope,true);
    await press('lg-save',scope);await settle();
    const saved=await exec(()=>window.bridgeQA.saved[0]?.files.find(f=>f.name==='structure.data')?.text);
    assert.match(saved,/Velocities/);
    assert.doesNotMatch(saved,/POTIM/);
    await close();
    await lang('en');await theme('dark');await size(390,680);
    await start(poscar,'poscar');await ready(false);
    await seen('[data-rs=lg-velocityPotim]');
    assert.match(await get('lg-notice','textContent'),/POTIM/);
    await exec(()=>document.querySelector('details[data-task-fold=initial]').open=false);
    await press('lg-locate',scope);await settle();
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'lg-velocityPotim');
    assert.ok(await exec(()=>document.querySelector('details[data-task-fold=initial]').contains(document.querySelector('[data-rs=lg-velocityPotim]'))));
    await change('lg-velocityPotim',0);await ready(false);
    await change('lg-velocityPotim',1.5);await checkData(2);
    await exec(()=>document.querySelector('[data-rs=lg-velocityPotim]').scrollIntoView({block:'center'}));
    await settle();await screenshot('31-velocity-direct-en',scope);
    await lang('zh-CN');assert.equal(await get('lg-velocityPotim','placeholder'),'源文件步长');
    await press('lg-workflow',scope);
    await exec(()=>{document.querySelector('[data-rs=lw-groups]').open=true;});
    await seen('[data-rs=lw-velocity]');await change('lw-velocity','convert');
    await seen('[data-rs=lg-velocityPotim]');
    await checkData(2);await change('lg-velocityPotim','');await ready(false);
    await exec(()=>document.querySelector('[data-rs=lw-groups]').open=false);
    await press('lg-reveal',scope);await settle();
    assert.equal(await exec(()=>document.activeElement.dataset.rs),'lg-velocityPotim');
    await change('lw-velocity','create');assert.match(await ready(true),/^velocity .* create/m);
    assert.equal(await cdp.eval(exists('[data-rs=lg-velocityPotim]')),false);
    await change('lw-velocity','convert');await ready(false);
    await change('lg-velocityPotim',3);await checkData(1);
    await fit(scope);await close();
    await theme(old);await size(1360,875);
    await ctx.nav('概览');await seen('#homePotential');
    await click('#homePotential');await show(selector('demo-nep89'));
    await push('library');await show(library('import-nep89'));
    await upload('nep89',require('node:path').resolve(__dirname,'fixtures/potentials/nep89-weights.mjs'));
    await click(library('use-nep89'));await show(selector('demo-nep89'));
    const loadInput=(text)=>exec((s,text)=>{
        const dt=new DataTransfer(),input=document.querySelector(s);
        dt.items.add(new File([text],'pair.inp'));input.files=dt.files;input.dispatchEvent(new Event('change'));
    },selector('potentialInput'),text);
    await loadInput(cp);await show(selector('useVelocities'));
    await push('useVelocities');assert.equal(await prop('task'),'md');assert.equal(await prop('velocityStart'),'velocities');
    await set('ensemble','nve');await set('steps',3);await settle();
    assert.equal(await prop('calculate','disabled'),false,await prop('taskCheck','textContent'));
    await loadInput(cp.replace('angstrom/ps','unrecognized'));
    await wait('unknown CP2K unit',exists(selector('structureStatus')+'.rs-problem'));
    assert.ok(await prop('calculate','disabled'));
    await loadInput(cp);await show(selector('useVelocities'));await push('useVelocities');
    await set('ensemble','nve');await set('steps',3);await push('calculate');
    await wait('Handoff from CP2K to potential NVE',exists(selector('saveResult'))+'||!!document.querySelector(".pw-jobs:not([hidden]) .rs-problem")',60000);
    assert.ok(await cdp.eval(exists(selector('saveResult'))),await exec(()=>document.querySelector('.pw-jobs')?.innerText.slice(0,350)));
    await require('./potential-handoff-live.cjs')(ctx,poscar);
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    console.log('velocity bridge · CP2K to real/metal, Direct POTIM workflow, recovery and NEP NVE passed');
};
