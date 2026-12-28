'use strict';
// WB10: execute through the application's catalog and the real calc-input dialog.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
    const q=JSON.stringify,rs=k=>'[data-rs="lg-'+k+'"]',node=s=>'document.querySelector('+q(s)+')';
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait(s+' visible','!!'+node(s)+'?.getClientRects().length');
    const hidden=s=>wait(s+' hidden','!'+node(s)+'?.getClientRects().length');
    const focused=s=>wait(s+' focused',node(s)+'===document.activeElement');
    const text=s=>cdp.eval(node(s)+'?.textContent||""'),val=k=>cdp.eval(node(rs(k))+'?.value||""');
    const key=async(key,windowsVirtualKeyCode)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{
            type,key,code:key===' '?'Space':key,windowsVirtualKeyCode,nativeVirtualKeyCode:windowsVirtualKeyCode});
    };
    const point=async s=>{
        await visible(s);
        return exec(s=>{
            const n=document.querySelector(s);n.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
            const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!n.contains(document.elementFromPoint(x,y)))throw Error('Covered control '+s);
            return {x,y};
        },s);
    };
    const tap=async s=>{
        const pt=await point(s);
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',
            {type,...pt,button:'left',clickCount:1});
    };
    const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
    const set=async(s,value)=>{
        if(s===rs('job'))return chooseTask('lammps',value);
        await visible(s);
        await exec((s,value)=>{
            const n=document.querySelector(s);n.value=value;
            n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));
        },s,String(value));
    };
    const dialog='dialog.sc-lammps[open]',feature='[data-feature=lammps-input]';
    const launch='[data-work-panel=calculation] button[data-engine=lammps]';
    const runtime=rs('output-runtime');
    const synthetic='WB10 synthetic Si and O\n1\n12 0 0\n0 12 0\n0 0 12\nSi O\n1 1\nDirect\n0 0 0\n0.5 0.5 0.5\n';
    await fs.writeFile(path.join(demo,'WB10-lammps.vasp'),synthetic,{flag:'wx'});
    await localTaskSelection(['WB10-lammps.vasp']);
    const before=f.calls.length;
    for(const lng of ['zh-CN','en']){
        const en=lng==='en';
        await cdp.eval('window.rdtLocale.setLanguage('+q(lng)+')');
        await wait('Language '+lng,'document.documentElement.lang==='+q(lng));
        if(en)await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1,mobile:false});
        try{
            await click('#sidebar [data-nav=features]');
            await set('#featureSearch','LAMMPS');
            await tap(feature+' summary');await tap(feature+' button.primary');
            await tap('.input-start[open] [data-start-input=workbench]');
            await tap(launch);await visible(dialog);
            if(await cdp.eval('!!'+node(rs('use-masses'))+'?.getClientRects().length && !'+node(rs('use-masses'))+'?.disabled'))
                await tap(rs('use-masses'));
            await tap(rs('tab-run'));
            await visible(rs('boxRelax'));await hidden(rs('densityEnabled'));
            const off=await val('preview');
            assert.ok(off.includes('minimize'));
            assert.doesNotMatch(off,/box\/relax|ave\/chunk/);
            await tap(rs('tab-learn'));await set('[data-rs=ig-search]','box/relax');
            await tap('[data-rs=ig-locate]');await focused(rs('boxRelax'));
            await key(' ',32);
            await set(rs('boxMode'),'axes');
            await set(rs('boxTargetY'),-2);
            await tap(rs('boxWriteData'));
            assert.match(await val('preview'),/fix wbCellRelax all box\/relax x 0 y -2 z 0 couple none/);
            assert.match(await text(runtime),/relaxed-cell\.data/);
            assert.doesNotMatch(await text(rs('file')),/relaxed-cell\.data/);
            await set(rs('minStyle'),'quickmin');
            assert.equal(await val('preview'),'');
            await tap(rs('locate'));await focused(rs('minStyle'));
            await set(rs('minStyle'),'cg');assert.match(await val('preview'),/box\/relax/);
            await tap(rs('boxRelax'));assert.equal(await val('preview'),off);
            await set(rs('job'),'nve');await hidden(rs('boxRelax'));await visible(rs('densityEnabled'));
            const md=await val('preview');
            await tap(rs('tab-learn'));await set('[data-rs=ig-search]','density profile');
            await tap('[data-rs=ig-locate]');await focused(rs('densityEnabled'));await key(' ',32);
            assert.match(await val('preview'),/ave\/chunk 10 10 100 .* density\/number/);
            await set(rs('densityBins'),8);await set(rs('densityAxis'),'y');await set(rs('densityKind'),'mass');
            await set(rs('densityRepeat'),1);await set(rs('steps'),100);
            assert.match(await val('preview'),/bin\/1d y lower 0.125 units reduced/);
            assert.match(await text(runtime),/density-profile\.dat/);
            assert.match(await text(runtime),en?/first at step 0/:/首块第 0 步/);
            assert.match(await text(runtime),/g\/cm³/);
            assert.doesNotMatch(await text(rs('file')),/density-profile\.dat/);
            await set(rs('densityFrequency'),11);
            assert.equal(await val('preview'),'');
            await tap(rs('locate'));await focused(rs('densityFrequency'));
            await set(rs('densityFrequency'),100);
            await set(rs('restart'),20);
            assert.equal(await val('preview'),'');
            await tap(rs('locate'));await focused(rs('restart'));
            await set(rs('restart'),0);
            const density=await val('preview');
            await set(rs('job'),'npt');await hidden(rs('densityEnabled'));
            assert.doesNotMatch(await val('preview'),/ave\/chunk/);
            await set(rs('job'),'nve');assert.equal(await val('preview'),density);
            await tap(rs('densityEnabled'));assert.equal(await val('preview'),md.replace(/^run 1000$/m,'run 100'));
            if(!await cdp.eval('document.querySelector(".sc-lammps [data-task-fold=prepare]").open'))await tap('.sc-lammps [data-task-fold=prepare] > summary');
            await tap(rs('equilibrateEnabled'));
            await set(rs('equilSteps'),5);
            assert.match(await val('preview'),/fix wbEquil all nvt [^\n]+\nrun 5\nunfix wbEquil\nfix integrate all nve/);
            await tap(rs('adaptiveEnabled'));
            assert.equal(await val('preview'),'');
            assert.match(await text(rs('notice')),en?/preparatory stage/:/预段/);
            await tap(rs('equilibrateEnabled'));
            await set(rs('adaptSteps'),4);
            assert.match(await val('preview'),/fix wbAdaptStep all dt\/reset/);
            assert.match(await val('preview'),/run 4\nunfix wbAdaptRecord\nunfix wbAdaptStep\nunfix wbAdaptIntegrate\ntimestep .*?\nfix integrate all nve/);
            assert.match(await text(runtime),/adaptive-time\.dat/);
            await tap(rs('adaptiveEnabled'));
            await set(rs('dump'),10);
            if(!await cdp.eval('document.querySelector(".sc-lammps [data-task-fold=columns]").open'))await tap('.sc-lammps [data-task-fold=columns] > summary');
            await tap(rs('dumpStress'));
            assert.match(await val('preview'),/compute wbVirial all stress\/atom NULL virial/);
            assert.match(await val('preview'),/c_wbVirial\[1\].*c_wbVirial\[6\]/);
            await tap(rs('dumpStress'));assert.doesNotMatch(await val('preview'),/wbVirial/);
            if(!await cdp.eval('document.querySelector(".sc-lammps [data-task-fold=constraints]").open'))await tap('.sc-lammps [data-task-fold=constraints] > summary');
            await tap(rs('shakeEnabled'));
            assert.equal(await val('preview'),'');
            assert.match(await text(rs('notice')),en?/compiled package|bonds/i:/编译包|键/);
            await tap(rs('shakeEnabled'));
            assert.match(await val('preview'),/run 100/);
            await tap(rs('heatEnabled'));
            assert.match(await val('preview'),/compute wbHeatCurrent all heat\/flux/);
            assert.match(await text(runtime),/heat-flux\.dat.*heat-correlation\.dat/);
            assert.doesNotMatch(await text(rs('file')),/heat-(?:flux|correlation)\.dat/);
            await set(rs('heatLagCount'),1);
            assert.equal(await val('preview'),'');
            await tap(rs('locate'));await focused(rs('heatLagCount'));
            await set(rs('heatLagCount'),20);
            assert.match(await val('preview'),/type auto ave one/);
            await tap(rs('heatEnabled'));
            await tap(rs('tab-force'));
            await set(rs('pair'),'lj/cut/coul/long');
            await visible(rs('slabEnabled'));await tap(rs('slabEnabled'));
            assert.equal(await val('preview'),'');
            assert.match(await text(rs('notice')),en?/charge/i:/电荷/);
            await set(rs('pair'),'lj/cut');
            await hidden(rs('slabEnabled'));assert.doesNotMatch(await val('preview'),/kspace_modify slab/);
            await key('Escape',27);await wait('Editor closed','!'+node(dialog));
            await focused(launch);
            await click('[data-action=close-workbench]');await visible('#localFiles');
            console.log('PASS WB10 LAMMPS real catalog to box relaxation and axial density, '+lng+' with keyboard and error recovery');
        }finally{if(en)await cdp.send('Emulation.clearDeviceMetricsOverride');}
    }
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(f.calls.slice(before).filter(x=>x.args?.server&&!String(x.args.server).startsWith('local:')),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
};
