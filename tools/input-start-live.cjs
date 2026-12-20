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
    const set=(k,v,p=scope)=>run((sel,v)=>{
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
        await wait('read file','!document.querySelector(".input-start .is-source-box").inert');
    };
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
    await set('cutoff',410);await set('solver','ot');
    const cp=await preview();
    assert.match(cp,/CUTOFF \[Ry\] 410/);assert.match(cp,/@INCLUDE "subsystem.inc"/);
    await click(b('save'));
    await wait('single control saved','fixture.saves.at(-1)?.name==="input.inp"');
    assert.equal(await cdp.eval('fixture.saves.at(-1).text'),cp);
    await fit();await screenshot('input-start-zh');
    await click(b('vasp'));await set('encut',578);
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
    await click(rs('input-energy'));await show(rs('preset',ec));await set('preset','compare',ec);
    await click(rs('run',ec));
    await wait('both offline models finished','!!document.querySelector(".ec-dialog progress")?.hidden',120000);
    assert.match(await txt(scope+'.is-estimates'),/Fmax.*P = .* GPa.*PBC 111/);
    assert.match(await txt(scope+'.is-estimates'),/RMS/);
    assert.match(await txt(rs('lammps-equivalent',ec)),/kcal\/mol.*atm/);
    await click(rs('close',ec));await show(b('zip'));
    assert.equal(await preview(),actual);
    const bundle=await saveZip('lammps',['in.workbench','structure.data','CHECKLIST.txt']);
    assert.equal(bundle.get('in.workbench'),actual);assert.match(bundle.get('structure.data'),/2 atoms/);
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
    await full('.cp2k-builder');await close('.cp2k-builder[open]');
    await click(b('vasp'));await full('.sc-vasp');
    assert.equal(await value('.sc-vasp [data-rs=vg-encut]'),'578');
    await close('.sc-vasp[open]');
    await pick('XDATCAR',header+'Direct configuration= 1\n'+p1+'Direct configuration= 2\n.5 0 0\n.25 .25 .25\n');
    await show(rs('frame'));await set('frame',2);
    const fullVasp=await saveZip('vasp',['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
    assert.match(fullVasp.get('POSCAR'),/0\.5/);assert.equal(fullVasp.get('INCAR'),vasp.get('INCAR'));
    assert.equal(await txt(scope+'.is-estimates'),'');
    await set('frame',3);assert.equal(await disabled(b('zip')),true);
    assert.equal(await preview(),'');await set('frame',1);
    await pick('bad.data','not a structure');
    assert.equal(await preview(),'');assert.equal(await disabled(b('zip')),true);
    assert.equal(await disabled(rs('input-energy')),true);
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
