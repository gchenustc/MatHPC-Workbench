'use strict';
// Open all three editors from the same synthetic eight-site cell. No disk picker, calculations or server.
module.exports=async({cdp,wait,assert,screenshot,click})=>{
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const scope='.input-start[open] ',action=k=>scope+'[data-start-input="'+k+'"]';
    const show=sel=>wait('visible '+sel,'!!document.querySelector('+JSON.stringify(sel)+')?.getClientRects().length');
    const change=(sel,value)=>call((sel,value)=>{
        const n=document.querySelector(sel);
        if(!n||n.disabled||!n.getClientRects().length)throw Error('Missing field '+sel);
        n.value=value;
        if(n.value!==value)throw Error('Missing option '+value);
        n.dispatchEvent(new Event('input',{bubbles:true}));
        n.dispatchEvent(new Event('change',{bubbles:true}));
    },sel,value);
    const file=(sel,name,text)=>call((sel,name,text)=>{
        const picker=document.querySelector(sel),dt=new DataTransfer();
        dt.items.add(new File([text],name));picker.files=dt.files;
        picker.dispatchEvent(new Event('change',{bubbles:true}));
    },sel,name,text);
    const setSize=(width,height)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    const close=sel=>call(sel=>document.querySelector(sel+'[open]').close(),sel);
    const settle=()=>cdp.eval('document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))');
    const snapshot=async(name,sel)=>{
        await settle();
        // Capture the final dialog, including its backdrop, after the open animation.
        await call(async sel=>{
            const dialog=document.querySelector(sel+'[open]');
            await Promise.allSettled(dialog.getAnimations({subtree:true})
                .filter(a=>a.effect?.getComputedTiming().endTime<=800).map(a=>a.finished));
        },sel);
        await settle();
        const problems=await call(sel=>{
            const dlg=document.querySelector(sel+'[open]'),rect=dlg.getBoundingClientRect(),fail=[];
            if(rect.left<0||rect.right>innerWidth+1||rect.top<0||rect.bottom>innerHeight+1)fail.push('dialog');
            for(const node of dlg.querySelectorAll('.rs-main,.sc-form,.cp2k-builder-config,.is-grid,.ig-task-fold,.is-controls')){
                if(node.clientWidth&&node.scrollWidth>node.clientWidth+2)fail.push(node.className+' '+node.scrollWidth+'/'+node.clientWidth);
            }
            return fail;
        },sel);
        assert.deepEqual(problems,[],name+' fits '+JSON.stringify(problems));
        if(name)await screenshot(name);
    };
    await wait('home','!!document.querySelector("#homeCalculationInputs")');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await setSize(1420,920);
    await click('#homeCalculationInputs');await show(action('choose'));
    const cell=['Si','1','5.43 0 0','0 5.43 0','0 0 5.43','Si','8','Direct',
        '0 0 0','.5 .5 0','0 .5 .5','.5 0 .5','.25 .25 .25','.75 .75 .25','.25 .75 .75','.75 .25 .75',''].join('\n');
    await file(scope+'[data-rs=input-structure]','POSCAR',cell);
    await wait('read structure','document.querySelector(".input-start .is-source-box")?.getAttribute("aria-busy")==="false"');
    const task=require('./input-job-driver.cjs')(cdp,wait);
    await task('cp2k','MD',{quick:true});
    assert.match(await cdp.eval('document.querySelector(".input-start .is-text").value'),/RUN_TYPE MD/);
    await snapshot('01-quick-md','.input-start');
    const full=async sel=>{await click(action('advanced'));await show(sel+' [data-rs=input-energy]');};
    await full('.cp2k-builder');
    const tab=n=>click('.cp2k-builder-config > .rdt-pane-tabs button:nth-child('+n+')');
    await tab(3);await show('.cp2k-builder [data-cp2k-field=steps]');
    assert.equal(await call(()=>document.querySelector('.cp2k-builder-config > .rdt-pane-tabs').children.length),5);
    assert.equal(await call(()=>!!document.querySelector('[data-cp2k-dimer]').getClientRects().length),false);
    await snapshot('02-cp2k-md','.cp2k-builder');
    await setSize(390,720);await snapshot('','.cp2k-builder');await setSize(1420,920);
    const thermostat='.cp2k-builder details:has([data-cp2k-field=thermostatType])';
    await click(thermostat+' > summary');
    await show('[data-cp2k-field=thermostatType]');
    await snapshot('06-cp2k-thermostat','.cp2k-builder');
    await change('[data-cp2k-field=ensemble]','NVE');
    assert.equal(await call(()=>document.querySelector('[data-cp2k-field=thermostatType]').getClientRects().length),0);
    await change('[data-cp2k-field=ensemble]','NVT');
    await click(thermostat+' > summary');
    const section='.cp2k-builder [data-cp2k-constraints]',kind=section+' [data-cp2k-constraint-type]';
    assert.equal(await call(q=>document.querySelector(q+' > summary').textContent,section),'约束');
    await click(section+' > summary');
    await show(kind);
    for(const [key,count] of [['DISTANCE',2],['ANGLE',3],['TORSION',4]]){
        await change(kind,key);
        assert.ok(await call((q,count)=>document.querySelector(q+' [role=status]').textContent.includes(String(count)),section,count));
    }
    await snapshot('09-cp2k-constraints','.cp2k-builder');
    await cdp.eval('window.rdtLocale.setLanguage("en")');await settle();
    assert.deepEqual(await call((q,k)=>[document.querySelector(q+' > summary').textContent,...Array.from(document.querySelector(k).options,o=>o.textContent)],section,kind),
        ['Constraints','Distance','Bond angle','Dihedral angle']);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');await settle();
    await tab(2);
    await call(()=>{
        const input=document.querySelector('[data-cp2k-library]');
        for(let n=input;n;n=n.parentElement)if(n.tagName==='DETAILS')n.open=true;
        input.scrollIntoView({block:'center'});
    });
    await show('[data-cp2k-library]');
    await snapshot('03-cp2k-basis','.cp2k-builder');
    await file('[data-cp2k-basis-index]','TEST_BASIS','Si Sample-GTH\n1\n1 0 0 1 1\n1.5 0.8\n');
    await show('[data-cp2k-indexed=Si]');
    const preview=()=>cdp.eval('document.querySelector(".cp2k-builder-preview").value');
    assert.doesNotMatch(await preview(),/BASIS_SET Sample-GTH/);
    await change('[data-cp2k-indexed=Si]','Sample-GTH');
    await wait('recompute indexed basis','document.querySelector(".cp2k-builder-preview").value.includes("BASIS_SET Sample-GTH")');
    assert.match(await preview(),/BASIS_SET_FILE_NAME "TEST_BASIS"/);
    assert.doesNotMatch(await preview(),/1\.5 0\.8/);
    await close('.cp2k-builder');
    for(const [engine,job,title] of [['vasp','nvt','04-vasp-md'],['lammps','npt','05-lammps-npt']]){
        const sel='.sc-'+engine;
        await click(action(engine));await task(engine,job,{quick:true});await full(sel);
        if(engine==='lammps'){
            await click('[data-rs=lg-use-masses]');
            await click('[data-rs=lg-tab-run]');
            await wait('mass accepted','!!document.querySelector("[data-rs=lg-preview]").value');
        }
        await snapshot(title,sel);
        await setSize(390,720);await snapshot('',sel);await setSize(1420,920);
        const vasp=engine==='vasp',fold=sel+' [data-task-fold='+(vasp?'electronic':'bath')+']';
        assert.equal(await call(q=>document.querySelector(q).open,fold),false);
        await click(fold+' > summary');
        await show(sel+' [data-rs='+(vasp?'vg-smear':'lg-pressureMode')+']');
        await call(q=>document.querySelector(q).scrollIntoView({block:'center',behavior:'instant'}),fold);
        await snapshot(vasp?'07-vasp-electronic':'08-lammps-bath',sel);
        await setSize(390,720);await snapshot('',sel);await setSize(1420,920);
        await close(sel);
    }
    await close('.input-start');
    console.log('PASS quick and full generator task layouts, CP2K local basis indexing without implicit KIND changes or coefficient export');
};
