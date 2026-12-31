'use strict';
// Exercise the real preview, archive serializer and energy worker. Replace
// only the native destination and use a synthetic file as the picker result.
const {storedEntries}=require('./calculation-input-entry-live.cjs');
module.exports=async({assert,cdp,wait,nav,click,screenshot})=>{
    const q=JSON.stringify,run=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+q(args)+')');
    const scope='.input-start[open] ',ec='.ec-dialog[open] ';
    const rs=(k,p=scope)=>p+'[data-rs="'+k+'"]',b=k=>scope+'[data-start-input="'+k+'"]';
    const show=selector=>wait('visible '+selector,'!!document.querySelector('+q(selector)+')?.getClientRects().length');
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const size=async(width,height)=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await settle();
    };
    async function fit(){
        await settle();
        const issues=await run(scope=>{
            const panel=document.querySelector(scope),rect=panel.getBoundingClientRect(),errors=[];
            if(rect.x<0||rect.y<0||rect.right>innerWidth+1||rect.bottom>innerHeight+1)errors.push('dialog');
            for(const n of panel.querySelectorAll('.is-body,.is-main,.is-source,.is-heading,.is-preview,.is-grid,.is-files,.is-engines,footer,button')){
                if(n.getClientRects().length&&n.scrollWidth>n.clientWidth+2)errors.push([n.className||n.textContent,n.scrollWidth,n.clientWidth]);
            }
            return errors;
        },scope);
        assert.deepEqual(issues,[],'fit at '+await cdp.eval('innerWidth'));
    }
    const chooseJob=async(k,v)=>{
        const engine=await run(s=>document.querySelector(s+'[data-start-input][aria-pressed=true]').dataset.startInput,scope);
        const prefix='start-'+engine,card='dialog.pw-task-picker[open] ';
        await show(rs(prefix+'-chooseTask'));await click(rs(prefix+'-chooseTask'));
        const group=id=>require('./input-job-driver.cjs').taskGroup(engine,id);
        await show(rs(prefix+'-task-'+group(v),card));
        const options=await run(s=>[...document.querySelector(s).options].map(o=>o.value).sort(),rs(k));
        const choices=await run((s,p)=>[...document.querySelectorAll(s+'.pw-md-choices button')].map(b=>b.dataset.rs.slice(p.length)).sort(),card,prefix+'-task-');
        assert.deepEqual(choices,[...new Set(options.map(group))].sort(),engine+' exposes all supported starter tasks');
        await click(rs(prefix+'-task-'+group(v),card));await settle();
        assert.equal(await run(()=>document.activeElement.dataset.rs),prefix+'-chooseTask');
        const modes=options.filter(o=>group(o)===group(v));
        if(modes.length>1){
            const variant=rs(prefix+'-variant');
            await show(variant);
            if(engine==='cp2k'&&group(v)==='ENERGY'){
                assert.equal(await run(s=>document.querySelector(s).type,variant),'checkbox');
                if(await value(rs(k))!==v)await click(variant);
            }else{
                assert.deepEqual(await run(s=>[...document.querySelector(s).options].map(o=>o.value).sort(),variant),modes);
                if(await value(rs(k))!==v)await run((s,v)=>{
                    const input=document.querySelector(s);input.focus();input.value=v;
                    input.dispatchEvent(new Event('change',{bubbles:true}));
                },variant,v);
            }
            await settle();
        }
        assert.equal(await value(rs(k)),v);
    };
    const set=(k,v,p=scope)=>p===scope&&(k==='job'||k==='run')?chooseJob(k,v):run((sel,v)=>{
        const el=document.querySelector(sel);
        if(!el||el.disabled)throw Error('Missing input '+sel);
        el.value=v;
        el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
    },rs(k,p),v);
    const txt=sel=>run(sel=>document.querySelector(sel).textContent,sel);
    const value=sel=>run(sel=>document.querySelector(sel).value,sel);
    const fieldText=k=>run(sel=>document.querySelector(sel).parentElement.textContent,rs(k));
    const preview=()=>value(scope+'.is-text');
    const disabled=sel=>run(sel=>document.querySelector(sel).disabled,sel);
    const pick=async(name,text)=>{
        await run((selector,name,text)=>{
            const file=document.querySelector(selector),dt=new DataTransfer();
            dt.items.add(new File([text],name));
            file.files=dt.files;
            file.dispatchEvent(new Event('change',{bubbles:true}));
        },rs('input-structure'),name,text);
        await ready();
    };
    const ready=()=>wait('read file','document.querySelector(".input-start .is-source-box")?.getAttribute("aria-busy")==="false"');
    const saveZip=async(engine,names)=>{
        const count=await cdp.eval('fixture.inputArchives.length');
        await click(b('zip'));
        await wait('new ZIP','fixture.inputArchives.length==='+String(count+1));
        const result=await cdp.eval('fixture.inputArchives.at(-1)');
        assert.equal(result.kind,engine);
        const z=storedEntries(result.bytes);
        assert.deepEqual([...z.keys()],names);
        return z;
    };
    const full=async klass=>{
        await click(b('advanced'));await show(klass+' [data-rs=input-energy]');
    };
    const close=async s=>{
        await run(s=>document.querySelector(s).close(),s);
        await wait('dialog closes','!document.querySelector('+q(s)+')');
    };
    await wait('home','!!document.querySelector("#homeCalculationInputs")');
    const guidanceOnly=process.env.RDT_INPUT_GUIDANCE_ONLY==='1';
    if(!guidanceOnly)await require('./potential-fixture.cjs')(cdp);
    await run(()=>{
        fixture.inputArchives=[];fixture.unsolicited=0;
        window.rdtNative.pickLocal=async()=>{fixture.unsolicited++;return {cancelled:true};};
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            fixture.inputArchives.push({name,kind,bytes:Array.from(new Uint8Array(bytes))});
            return {path:'synthetic/'+name};
        };
        window.rdtLocale.setLanguage('zh-CN');
    });
    await size(1360,900);
    await show('#homeCalculationInputs');
    await click('#homeCalculationInputs');await show(b('choose'));
    assert.equal(await cdp.eval('fixture.unsolicited'),0);
    assert.equal(await disabled(rs('input-energy')),true);
    if(guidanceOnly){
        const guide=()=>txt(scope+'.is-guide:has(+ .is-warnings)'),note=()=>txt(scope+'.lammps-unit-note');
        const changeLanguage=async code=>{await run(code=>window.rdtLocale.setLanguage(code),code);await settle();};
        const xyz='2\nLattice="6 0 0 0 6 0 0 0 6" pbc="T T T" Properties=species:S:1:pos:R:3:velocity:R:3 velocity_units="angstrom/ps"\nSi 1 1 1 1 0 0\nSi 2 2 2 -1 0 0\n';
        await click(b('lammps'));await pick('Si.xyz',xyz+xyz);
        await set('job','nve');await click(b('masses'));
        assert.match(await guide(),/沿用/);
        assert.match(await txt(scope+'.is-warnings'),/XYZ 未提供原子 ID/);
        await set('units','real');assert.match(await note(),/重新确认质量/);
        await click(b('masses'));assert.doesNotMatch(await note(),/重新确认质量/);
        assert.equal(await preview(),'');assert.equal(await guide(),'');assert.ok(await disabled(b('zip')));
        await changeLanguage('en');assert.doesNotMatch(await note(),/[\u3400-\u9fff]/);
        await set('units','metal');assert.match(await note(),/Confirm masses/);
        await set('masses','28.085');assert.doesNotMatch(await note(),/Confirm masses/);
        assert.match(await guide(),/uses.*velocities/);
        assert.match(await txt(scope+'.is-warnings'),/XYZ has no explicit/);
        const control=await preview();assert.ok(control);
        await run(s=>document.querySelector(s).focus(),rs('masses'));
        await changeLanguage('zh-CN');
        assert.equal(await run(()=>document.activeElement.dataset.rs),'masses');
        assert.equal(await value(rs('masses')),'28.085');assert.equal(await preview(),control);
        assert.match(await guide(),/沿用/);
        await click(b('cp2k'));await set('run','MD');assert.match(await guide(),/当前帧/);
        await set('steps','');assert.equal(await preview(),'');assert.equal(await guide(),'');
        await set('steps',80);assert.match(await guide(),/当前帧/);
        await pick('unknown.xyz',xyz.replace(' velocity_units="angstrom/ps"',''));
        assert.match(await guide(),/修正/);assert.doesNotMatch(await guide(),/当前帧/);
        await changeLanguage('en');assert.match(await guide(),/Correct the source/);
        assert.doesNotMatch(await guide(),/Current frame/);
        // Invalid files suspend both exports and the full editor. Make
        // that state recognizable without relying on a change of hue.
        const actions=()=>run(scope=>['save','zip','advanced'].map(key=>{
            const button=document.querySelector(scope+'[data-start-input="'+key+'"]');
            const css=getComputedStyle(button);
            return [button.disabled,css.borderTopStyle,css.cursor];
        }),scope);
        await pick('wrong.xyz','2\nincomplete\nSi 0 0 0\n');
        for(const [lang,theme] of [['zh','light'],['en','dark']]){
            await run(theme=>document.documentElement.dataset.theme=theme,theme);
            await changeLanguage(lang);await fit();
            assert.equal(await preview(),'');
            for(const state of await actions())assert.deepEqual(state,[true,'dashed','not-allowed']);
            await screenshot('input-disabled-'+lang);
        }
        await pick('Si.xyz',xyz);
        assert.match(await preview(),/STEPS 80\b/);
        for(const [disabled,style] of await actions()){
            assert.equal(disabled,false);assert.notEqual(style,'dashed');
        }
        await click(b('close'));assert.equal(await cdp.eval('fixture.unsolicited'),0);
        console.log('PASS starter MD unit mismatch, corrected mass, preview recovery, locale focus and CP2K velocity guidance');
        return;
    }
    await set('cutoff',410);await set('solver','ot');
    const cp=await preview();
    assert.match(cp,/CUTOFF \[Ry\] 410/);assert.match(cp,/@INCLUDE "subsystem.inc"/);
    assert.match(cp,/RUN_TYPE ENERGY_FORCE\b[^]*&FORCES ON/);
    await set('run','ENERGY');
    assert.match(await preview(),/RUN_TYPE ENERGY\b/);
    assert.doesNotMatch(await preview(),/&FORCES\b/);
    await set('run','ENERGY_FORCE');
    assert.equal(await preview(),cp);
    await click(b('save'));
    await wait('single control saved','fixture.saves.at(-1)?.name==="input.inp"');
    assert.equal(await cdp.eval('fixture.saves.at(-1).text'),cp);
    await fit();await screenshot('input-start-zh');
    const checkRecovery=language=>require('./input-start-recovery-live.cjs')({
        assert,run,show,scope,b,rs,set,pick,ready,preview,value,disabled,txt,fit,click,screenshot,language
    });
    await checkRecovery('zh');
    assert.equal(await preview(),cp);
    await click(b('vasp'));await set('job','dos');await show(rs('nedos'));await set('job','static');
    await set('encut',578);
    const vasp=await saveZip('vasp',['INCAR','KPOINTS']);
    assert.match(vasp.get('INCAR'),/ENCUT\s*=\s*578/);
    await set('encut','');assert.equal(await preview(),'');
    assert.equal(await disabled(b('save')),true);assert.equal(await disabled(b('zip')),true);
    await set('encut',578);await click(b('lammps'));await set('job','npt');
    await set('pressure',10000);await set('dt',0.002);
    assert.match(await fieldText('pressure'),/bar.*≈ 1 GPa/);
    assert.match(await fieldText('dt'),/ps.*≈ 2 fs/);
    await set('units','real');assert.equal(await value(rs('dt')),'1');
    assert.doesNotMatch(await txt(scope+'.lammps-unit-note'),/质量栏已清空|重新确认质量/);
    await set('pressure',10000);
    assert.match(await fieldText('pressure'),/atm.*≈ 1.01325 GPa/);
    assert.match(await txt(scope+'.lammps-unit-note'),/Å\/fs/);
    assert.match(await preview(),/^units real$/m);assert.match(await preview(),/iso 10000 10000 /);
    await set('units','metal');assert.equal(await value(rs('dt')),'0.002');
    assert.equal(await value(rs('pressure')),'10000');
    assert.match(await fieldText('pressure'),/bar.*≈ 1 GPa/);
    await set('pressure','');
    assert.equal(await preview(),'');assert.equal(await disabled(b('zip')),true);
    assert.doesNotMatch(await fieldText('pressure'),/GPa/);
    await set('pressure',10000);
    const z=await saveZip('lammps',['in.workbench']);
    assert.match(z.get('in.workbench'),/timestep 0.002/);
    assert.doesNotMatch(z.get('in.workbench'),/^velocity /m);
    await set('units','real');
    await fit();await screenshot('input-lammps-zh');
    const demo=async language=>{
        await size(1400,1100);
        await run(()=>document.querySelector('.input-start .is-body').scrollTop=0);
        await fit();await screenshot('input-demo-'+language);
        await size(1360,900);
    };
    await demo('zh');
    const header='Synthetic\n1\n5.43 0 0\n0 5.43 0\n0 0 5.43\nSi\n2\n',p1='0 0 0\n.25 .25 .25\n';
    await pick('POSCAR',header+'Direct\n'+p1);
    await show(b('masses'));await click(b('masses'));
    const actual=await preview();
    assert.match(actual,/^velocity all create /m);assert.match(actual,/^units real$/m);
    const quickLabel=await txt(scope+'.is-potential-copy');
    assert.match(quickLabel,/能量与力.*外压/);
    assert.doesNotMatch(quickLabel,/NEP89|MatterSim|NVE/);
    await click(rs('input-energy'));
    await show('.pw-workbench[open] [data-rs=task]');
    const quickTasks=await run(()=>[...document.querySelectorAll('.pw-workbench[open] [data-rs=task] option')].filter(x=>x.value).map(x=>x.value));
    assert.deepEqual(quickTasks,['single','relax']);
    await click('.pw-workbench[open] [data-rs=legacyCalculator]');
    await show(rs('preset',ec));await set('preset','compare',ec);
    await click(rs('run',ec));
    await wait('both offline models finished','!!document.querySelector(".ec-dialog progress")?.hidden',120000);
    assert.match(await txt(scope+'.is-estimates'),/Fmax.*P = .* GPa.*PBC 111/);
    assert.match(await txt(scope+'.is-estimates'),/RMS/);
    assert.match(await txt(rs('lammps-equivalent',ec)),/kcal\/mol.*atm/);
    await click(rs('close',ec));await show(b('zip'));
    assert.equal(await preview(),actual);
    const bundle=await saveZip('lammps',['in.workbench','structure.data','CHECKLIST.txt']);
    assert.equal(bundle.get('in.workbench'),actual);assert.match(bundle.get('structure.data'),/2 atoms/);
    const inputBeforeRelax=await preview();
    await click(rs('input-energy'));
    await show('.pw-workbench[open] [data-rs=task]');
    const inputQuickTasks=await run(()=>[...document.querySelectorAll('.pw-workbench[open] [data-rs=task] option')].filter(x=>x.value).map(x=>x.value));
    assert.deepEqual(inputQuickTasks,['single','relax']);
    const quickField=k=>'.pw-workbench[open] [data-rs="'+k+'"]';
    await set('task','relax','.pw-workbench ');
    await set('cellMode','volume','.pw-workbench ');
    await set('pressureGPa',1,'.pw-workbench ');
    await set('steps',2,'.pw-workbench ');
    await click(quickField('calculate'));
    await wait('input quick relaxation result','!!document.querySelector(".pw-workbench[open] [data-rs=applyResult]")',120000);
    await click('.pw-workbench[open] [data-rs=applyResult]');
    await wait('relaxed input applied','document.querySelector(".input-start [data-start-input=undoRelax]")?.hidden===false');
    assert.equal(await preview(),inputBeforeRelax,'relaxation must leave the generated input text untouched');
    const relaxedInput=await saveZip('lammps',['in.workbench','structure.data','CHECKLIST.txt']);
    assert.notEqual(relaxedInput.get('structure.data'),bundle.get('structure.data'),'apply must update the selected structure copy');
    await click(b('undoRelax'));
    assert.equal(await preview(),inputBeforeRelax,'undo relaxation must restore the prior input preview');
    const restoredInput=await saveZip('lammps',['in.workbench','structure.data','CHECKLIST.txt']);
    assert.equal(restoredInput.get('structure.data'),bundle.get('structure.data'),'undo must restore the original structure bytes');
    await full('.sc-lammps');
    assert.equal(await value('.sc-lammps [data-rs=lg-units]'),'real');
    assert.match(await txt('.sc-lammps [data-rs=lg-unit-guide]'),/atm/);
    await set('lg-units','lj','.sc-lammps ');
    assert.match(await txt('.sc-lammps [data-rs=lg-unit-guide]'),/约化/);
    assert.equal(await run(()=>[...document.querySelectorAll('.sc-lammps .lammps-equivalent')].some(n=>!n.hidden)),false);
    await set('lg-units','real','.sc-lammps ');
    assert.equal(await value('.sc-lammps [data-rs=lg-pressure]'),'10000');
    assert.match(await run(()=>document.querySelector('.sc-lammps [data-rs=lg-pressure]').parentElement.textContent),/atm.*1.01325 GPa/);
    await close('.sc-lammps[open]');
    await click(b('cp2k'));assert.match(await preview(),/CUTOFF \[Ry\] 410/);
    assert.doesNotMatch(await preview(),/@INCLUDE/);
    await set('run','MD');await set('steps',777);
    const budget=scope+'[data-output-budget=cp2k]';
    await show(budget);
    assert.match(await txt(budget),/TRAJECTORY/);
    await click(budget+' summary');
    const outputText=await txt(budget);
    await set('steps',7);
    assert.notEqual(await txt(budget),outputText);
    await set('steps',777);
    assert.equal(await txt(budget),outputText);
    await click(budget+' summary');
    assert.match(await preview(),/STEPS 777\b/);
    await set('ensemble','NPT_I');await set('pressure',42);
    assert.match(await preview(),/PRESSURE \[bar\] 42\b/);
    await set('ensemble','NVT');
    assert.doesNotMatch(await preview(),/PRESSURE \[bar\]/);
    await full('.cp2k-builder');
    assert.equal(await run(()=>[...document.querySelectorAll('.cp2k-builder input')].some(n=>n.value==='777')),true);
    await close('.cp2k-builder[open]');
    await set('run','ENERGY_FORCE');
    assert.equal(await txt(budget),'');
    await click(b('vasp'));await full('.sc-vasp');
    assert.equal(await value('.sc-vasp [data-rs=vg-encut]'),'578');
    await close('.sc-vasp[open]');
    await pick('XDATCAR',header+'Direct configuration= 1\n'+p1+'Direct configuration= 2\n.5 0 0\n.25 .25 .25\n');
    await show(rs('frame'));await set('frame',2);await ready();
    const fullVasp=await saveZip('vasp',['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
    assert.match(fullVasp.get('POSCAR'),/0\.5/);assert.equal(fullVasp.get('INCAR'),vasp.get('INCAR'));
    assert.equal(await txt(scope+'.is-estimates'),'');
    await set('frame',3);assert.equal(await disabled(b('zip')),true);
    assert.equal(await preview(),'');await set('frame',1);
    await pick('bad.data','not a structure');
    assert.equal(await preview(),'');assert.equal(await disabled(b('zip')),true);
    assert.match(await txt(scope+'.is-source-box .is-error'),/请选择.*POSCAR/);
    assert.match(await txt(scope+'.is-preview .is-error'),/更换|移除/,'failure must also be visible in the empty preview');
    assert.equal(await disabled(rs('input-energy')),true);
    for(const [name,data] of [['wrong.xyz','2\ntruncated\nSi 0 0 0\n'],['POSCAR','broken'],['empty.pdb',''],['binary.cif','data_\0file']]){
        await pick(name,data);
        await show(scope+'.is-source-box .is-error');
        assert.ok((await txt(scope+'.is-source-box .is-error')).includes(name));
        assert.equal(await preview(),'');
        for(const k of ['save','zip','copy','advanced'])assert.equal(await disabled(b(k)),true);
        await show(b('retry'));await show(b('recover'));
    }
    await click(b('cp2k'));await show(b('recover'));await click(b('recover'));
    assert.equal(await preview(),cp);
    await click(b('vasp'));await pick('POSCAR','incorrect');await pick('POSCAR',header+'Direct\n'+p1);
    assert.equal(await txt(scope+'.is-source-box .is-error'),'');
    assert.equal(await disabled(b('zip')),false);
    // Replacing an in-flight file without waiting must never repopulate the preview.
    await run((s,valid)=>{
        const picker=document.querySelector(s);
        for(const [name,text] of [['POSCAR',valid],['cancelled.txt','not a structure']]){
            const dt=new DataTransfer();dt.items.add(new File([text],name));
            picker.files=dt.files;picker.dispatchEvent(new Event('change',{bubbles:true}));
        }
    },rs('input-structure'),header+'Direct\n'+p1);
    await ready();await settle();
    assert.match(await txt(scope+'.is-source-box .is-error'),/cancelled\.txt/);assert.equal(await preview(),'');
    await click(b('clear'));assert.equal(await preview(),vasp.get('INCAR'));
    await click(b('create'));await show('.swb-new-structure [name=template]');
    await run(()=>{
        const select=document.querySelector('.swb-new-structure [name=template]');
        select.value='fcc';select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await click('.swb-new-structure [data-action=open]');
    await wait('structure used','!document.querySelector(".input-start [data-rs=input-energy]").disabled');
    await fit();await screenshot('input-attached');
    await click(b('close'));
    await run(()=>window.rdtLocale.setLanguage('en'));await settle();
    await size(390,640);
    await click('#homeCalculationInputs');await show(b('choose'));
    await pick('bad.xyz','not xyz');await show(b('retry'));await fit();
    assert.match(await txt(scope+'.is-source-box .is-error'),/Could not load.*bad\.xyz/);
    await click(b('recover'));assert.match(await preview(),/GLOBAL/);
    await checkRecovery('en');
    for(const engine of ['cp2k','vasp','lammps']){
        await click(b(engine));if(engine==='lammps')await set('job','npt');
        await fit();
        assert.doesNotMatch(await run(s=>document.querySelector(s).innerText,scope),/[\u3400-\u9fff]/);
    }
    await screenshot('input-narrow-en');
    await run(()=>document.documentElement.dataset.theme='dark');
    await set('units','real');
    await set('pressure',-10000);
    await run(s=>document.querySelector(s).focus(),rs('pressure'));
    await fit();
    assert.match(await fieldText('pressure'),/atm.*≈ -1.01325 GPa/);
    assert.match(await preview(),/iso -10000 -10000 /);
    await screenshot('input-real-narrow-en');
    await size(960,700);await fit();
    await size(1360,900);await fit();
    await set('pressure',10000);
    await screenshot('input-real-en');
    await demo('en');
    await click(b('close'));assert.equal(await cdp.eval('fixture.unsolicited'),0);
    console.log('PASS input start, external controls, invalidation, independent units, two-model worker, frame selection and all full editors');
};
