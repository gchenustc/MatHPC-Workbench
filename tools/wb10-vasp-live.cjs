'use strict';
// Actual Feature card → local structure → VASP editor, isolated browser only.
module.exports=async({assert,cdp,click,wait,f,fs,path,demo,localTaskSelection})=>{
  const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
    const q=JSON.stringify,node=s=>'document.querySelector('+q(s)+')',rs=id=>'[data-rs="'+id+'"]';
    const run=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const visible=s=>wait('visible '+s,'!!'+node(s)+'?.getClientRects().length');
    const read=(id,prop='value')=>cdp.eval(node(rs(id))+'['+q(prop)+']');
    const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const active=()=>cdp.eval('document.activeElement?.dataset.rs');
    const key=async(k,code,n)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:k,code,windowsVirtualKeyCode:n,nativeVirtualKeyCode:n});
    };
    const tap=async s=>{
        await visible(s);
        const point=await run(s=>{
            const e=document.querySelector(s);
            e.scrollIntoView({block:'center',behavior:'instant'});
            const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
            if(!e.contains(document.elementFromPoint(x,y)))throw Error('Control obstructed: '+s);
            return {x,y};
        },s);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    };
    const set=async(s,value)=>{
        await visible(s);
        await run((s,v)=>{
            const e=document.querySelector(s);
            e.value=String(v);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));
        },s,value);
    };
    const dialog='dialog.sc-vasp[open]',card='[data-feature=vasp-input]',
        launcher='[data-work-panel=calculation] button[data-engine=vasp]';
    const demoName='WB10-synthetic-Si.vasp';
    await fs.writeFile(path.join(demo,demoName),'Synthetic cubic Si fixture\n1\n5 0 0\n0 5 0\n0 0 5\nSi\n2\nDirect\n0 0 0\n0.25 0.25 0.25\n',{flag:'wx'});
    await localTaskSelection([demoName]);
    await run(()=>{
        fixture.wb10VaspPicks=[];fixture.wb10VaspArchives=[];
        const original=window.rdtNative.pickLocal;
        window.rdtNative.pickLocal=k=>{fixture.wb10VaspPicks.push(k);return original(k);};
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            fixture.wb10VaspArchives.push({name,bytes:[...new Uint8Array(bytes)],kind});
            return {path:'/fixture-local/'+name};
        };
    });
    async function errorAt(id,pattern){
        await visible(rs(id)+'[aria-invalid=true]');
        assert.equal(await read('vg-preview'),'');
        assert.equal(await read('vg-save','disabled'),true);
        assert.match(await read('vg-notice','textContent'),pattern);
        await tap(rs('vg-fix'));assert.equal(await active(),id);
    }
    async function saveZip(preset='static'){
        const before=await cdp.eval('fixture.wb10VaspArchives.length');
        await tap(rs('vg-save'));await wait('VASP ZIP captured','fixture.wb10VaspArchives.length==='+String(before+1));
        const z=await cdp.eval('fixture.wb10VaspArchives.at(-1)');
        assert.equal(z.kind,'vasp');assert.ok(z.name.endsWith('-vasp-'+preset+'.zip'),z.name);
        return storedEntries(z.bytes,assert);
    }
    const inventory='[data-input-package-summary="vasp"]', wizard='[data-input-task-wizard="vasp"]',
        rowNames=kind=>run((selector,kind)=>Array.from(document.querySelectorAll(selector+' [data-package-group="'+kind+'"] [data-package-entry]'),
            e=>e.firstElementChild?.textContent),inventory,kind);
    async function wizardTaskOnly(){
        const open=wizard+' [data-task-wizard-action="open"]', choice=wizard+' [data-task-wizard-field="task"]';
        const report=()=>run(s=>Object.fromEntries(Array.from(document.querySelectorAll(s+' input[data-rs],'+s+' select[data-rs]'),
            e=>[e.dataset.rs,e.type==='checkbox'?e.checked:e.value])),dialog);
        const before=await report();
        await tap(open);await set(choice,'relax');
        assert.equal(await read('vg-job'),'static');
        await tap(wizard+' [data-task-wizard-action="cancel"]');
        assert.deepEqual(await report(),before);
        await tap(open);await set(choice,'relax');await tap(wizard+' [data-task-wizard-action="apply"]');
        assert.equal(before['vasp-variant'],'static');
        assert.deepEqual(await report(),{...before,'vg-job':'relax','vasp-variant':'relax'},'wizard changes only the job and its visible mode');
        await chooseTask('vasp','static');
    }
    async function expertRun(en){
        await tap(rs('vg-electronic'));await tap(rs('vg-magnetic'));
        await set(rs('vg-spin'),'2');await set(rs('vg-mag'),'2 -2');
        await tap(rs('vg-fixedSpin'));
        assert.match(await read('vg-preview'),/^NUPDOWN\s+= 0$/m);
        await set(rs('vg-fixedMoment'),'2');await errorAt('vg-fixedMoment',/NUPDOWN/);
        await set(rs('vg-mag'),'2 0');
        const fixed=await saveZip();
        assert.match(fixed.get('INCAR'),/^NUPDOWN\s+= 2$/m);
        assert.match(fixed.get('CHECKLIST.txt'),/spin-resolved Fermi/);
        await tap(rs('vg-reset'));
        assert.doesNotMatch(await read('vg-preview'),/^NUPDOWN/m);

        await tap(rs('vg-mesh'));await set(rs('vg-meshMode'),'weighted');
        await errorAt('vg-weightedK',/KPOINTS/);
        await set(rs('vg-weightedK'),'0 0 0 1\n1 0 0 3');await errorAt('vg-weightedK',/KPOINTS/);
        await set(rs('vg-weightedK'),'0 0 0 1\n0.25 0 0 3');await set(rs('vg-file'),'KPOINTS');
        const preview=await read('vg-preview');
        assert.equal(preview,'Explicit weighted k points\n2\nReciprocal\n0 0 0 1\n0.25 0 0 3\n');
        assert.equal((await saveZip()).get('KPOINTS'),preview);
        await tap(rs('vg-reset'));await set(rs('vg-file'),'INCAR');

        await tap(rs('vg-electronic'));await tap(rs('vg-magnetic'));await set(rs('vg-spinorMode'),'soc');
        await set(rs('vg-spinorMoments'),'0 0 2\n0 0 -2');
        await errorAt('vg-spinorBinary',/vasp_ncl/);
        await tap(rs('vg-spinorBinary'));await tap(rs('vg-spinorPaw'));
        await set(rs('vg-spinorAxis'),'0 0 0');await errorAt('vg-spinorAxis',/SAXIS/);
        await set(rs('vg-spinorAxis'),'1 0 1');
        const spinor=await saveZip();
        assert.match(spinor.get('INCAR'),/^LNONCOLLINEAR\s+= \.TRUE\.\nLSORBIT\s+= \.TRUE\.\nSAXIS\s+= 1 0 1\nMAGMOM\s+= 0 0 2 0 0 -2$/m);
        assert.doesNotMatch(spinor.get('INCAR'),/^ISPIN/m);
        await tap(rs('vg-other'));await tap(rs('vg-advanced'));await tap(rs('vg-hse06'));await errorAt('vg-hse06',/LNONCOLLINEAR/);
        await tap(rs('vg-reset'));
        await tap(rs('vg-other'));await tap(rs('vg-advanced'));await tap(rs('vg-hse06'));
        await set(rs('vg-ivdw'),'12');await errorAt('vg-ivdw',/HSE06/);
        await set(rs('vg-ivdw'),'auto');
        const hse=await saveZip();
        assert.match(hse.get('INCAR'),/^ALGO\s+= Damped\nLHFCALC\s+= \.TRUE\.\nGGA\s+= PE\nHFSCREEN\s+= 0\.2\nAEXX\s+= 0\.25$/m);
        assert.match(hse.get('CHECKLIST.txt'),/not a non-SCF hybrid band path/);
        await tap(rs('vg-reset'));
        assert.doesNotMatch(await read('vg-preview'),/^(?:HFSCREEN|LHFCALC|LNONCOLLINEAR|NUPDOWN)\b/m);
        console.log('PASS WB10 VASP B '+(en?'en':'zh-CN')+': fixed collinear spin, weighted KPOINTS, noncollinear/SOC, HSE06 real previews and ZIP');
    }
    async function workflowRun(en){
        await tap(rs('vg-mesh'));await set(rs('vg-meshMode'),'manual');
        for(const n of [0,1,2])await set(rs('vg-k'+n),'4');
        await tap(rs('vg-other'));await tap(rs('vg-workflows'));await set(rs('vg-pairMode'),'berry');
        await errorAt('vg-berryGap',/LCALCPOL/);
        await tap(rs('vg-calculation'));await set(rs('vg-smear'),'1');await errorAt('vg-smear',/ISMEAR = 0/);
        assert.equal(await read('vg-smear'),'1','do not silently fix an incompatible occupation');
        await set(rs('vg-smear'),'0');
        await tap(rs('vg-other'));await tap(rs('vg-advanced'));await set(rs('vg-extra'),'FERWE = 1');
        await errorAt('vg-extra',/FERWE/);await set(rs('vg-extra'),'');
        await tap(rs('vg-other'));await tap(rs('vg-workflows'));
        await tap(rs('vg-berryGap'));await tap(rs('vg-berryOrder'));
        await set(rs('vg-berryReference'),'not a POSCAR');await errorAt('vg-berryReference',/POSCAR/);
        await set(rs('vg-berryReference'),'Reference Si\n1\n5 0 0\n0 5 0\n0 0 5\nSi\n2\nDirect\n0 0 0\n0.26 0.25 0.25\n');
        assert.equal(await read('vg-file'),'WORKFLOW.txt','do not keep a nonexistent main INCAR selected');
        const berryReadme=await read('vg-preview');assert.match(berryReadme,/endpoints alone do not determine the branch/);
        await set(rs('vg-file'),'01-reference/INCAR');
        const berryIncar=await read('vg-preview');assert.match(berryIncar,/^LCALCPOL\s+= \.TRUE\.$/m);
        const berry=await saveZip('berry');
        assert.equal(berry.size,11);assert.equal(berry.get('01-reference/INCAR'),berryIncar);
        assert.equal(berry.get('01-reference/KPOINTS'),berry.get('02-target/KPOINTS'));
        assert.notEqual(berry.get('01-reference/POSCAR'),berry.get('02-target/POSCAR'));
        assert.deepEqual(await rowNames('generated'),[...berry.keys()]);
        await tap(rs('vg-outputs'));
        assert.match(await read('vg-summary','textContent'),en?/align the polarization-quantum branch/:/按极化量子对齐/);

        await tap(rs('vg-other'));await tap(rs('vg-workflows'));await set(rs('vg-pairMode'),'strain');
        await set(rs('vg-strainPercent'),'0');await errorAt('vg-strainPercent',/amplitude/);
        await set(rs('vg-strainAxis'),'xy');await set(rs('vg-strainPercent'),'0.5');
        const strain=await saveZip('strain');
        assert.equal(strain.size,16);assert.match(strain.get('WORKFLOW.txt'),/engineering shear/);
        assert.equal(strain.get('01-zero/KPOINTS'),strain.get('02-minus/KPOINTS'));
        assert.equal(strain.get('01-zero/KPOINTS'),strain.get('03-plus/KPOINTS'));
        assert.notEqual(strain.get('02-minus/POSCAR'),strain.get('03-plus/POSCAR'));
        assert.match(strain.get('03-plus/INCAR'),/^IBRION\s+= -1\nNSW\s+= 0\nISIF\s+= 2$/m);
        assert.ok(!strain.get('OUTCAR'),'workflow never bundles results');
        assert.deepEqual(await rowNames('generated'),[...strain.keys()]);

        await chooseTask('vasp','nvt');await set(rs('vg-file'),'INCAR');
        assert.match(await read('vg-preview'),/^SMASS\s+= 0$/m);
        await tap(rs('vg-other'));await tap(rs('vg-workflows'));await tap(rs('vg-npt'));
        await errorAt('vg-nptBuild',/-Dtbdyn/);await tap(rs('vg-nptBuild'));
        await tap(rs('vg-nptBulk'));await set(rs('vg-nptGamma'),'0');await errorAt('vg-nptGamma',/LANGEVIN_GAMMA/);
        await set(rs('vg-nptGamma'),'3');await set(rs('vg-nptPressure'),'0.75');
        const npt=await saveZip('npt');
        assert.equal(npt.size,5);
        assert.match(npt.get('INCAR'),/^ISIF\s+= 3$/m);
        assert.match(npt.get('INCAR'),/^MDALGO\s+= 3\nLANGEVIN_GAMMA\s+= 3\nLANGEVIN_GAMMA_L\s+= 1\nPMASS\s+= 1000\nPSTRESS\s+= 7\.5$/m);
        assert.doesNotMatch(npt.get('INCAR'),/^SMASS/m);
        assert.match(npt.get('CHECKLIST.txt'),/POSCAR\/POTCAR species order: Si=3/);
        // Switching to another task must leave the NpT draft and its units intact.
        await chooseTask('vasp','static');
        assert.equal(await read('vg-nptPressure','offsetWidth'),0);
        await chooseTask('vasp','nvt');await set(rs('vg-file'),'INCAR');
        assert.equal(await read('vg-npt','checked'),true);
        assert.equal(await read('vg-preview'),npt.get('INCAR'));
        await tap(rs('vg-other'));await tap(rs('vg-lessons'));
        await set(rs('ig-select'),'PSTRESS');await tap(rs('ig-locate'));await settle();
        assert.equal(await active(),'vg-nptPressure');
        assert.equal(await read('vg-nptPressure'),'0.75');
        assert.equal(await read('vg-preview'),npt.get('INCAR'));
        await tap(rs('vg-npt'));assert.match(await read('vg-preview'),/^SMASS\s+= 0$/m);
        await tap(rs('vg-other'));await tap(rs('vg-lessons'));
        await set(rs('ig-select'),'PSTRESS');await tap(rs('ig-locate'));await settle();
        assert.equal(await active(),'vg-npt');assert.equal(await read('vg-npt','checked'),false);
        assert.doesNotMatch(await read('vg-preview'),/^PSTRESS/m);
        await chooseTask('vasp','static');
        assert.ok((await rowNames('generated')).includes('WORKFLOW.txt'),'Static paired task saved separately');
        await tap(rs('vg-reset'));await set(rs('vg-file'),'INCAR');
        assert.ok(!(await rowNames('generated')).includes('WORKFLOW.txt'),'Reset removes pending folder inputs');
        assert.doesNotMatch(await read('vg-preview'),/^(?:LCALCPOL|MDALGO)\b/m);
        console.log('PASS WB10 VASP C '+(en?'en':'zh-CN')+': Berry reference/target, NpT, zero/minus/plus strain actual previews and ZIP entries');
    }
    const calls=f.calls.length;
    for(const locale of ['zh-CN','en']){
        const en=locale==='en';
        await run(l=>window.rdtLocale.setLanguage(l),locale);
        await wait(locale,'document.documentElement.lang==='+q(locale));
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,mobile:false,deviceScaleFactor:1.5});
        try{
            await settle();await click('#sidebar [data-nav=features]');
            await set('#featureSearch','VASP');await tap(card+' summary');await tap(card+' button.primary');
            await tap('.input-start[open] [data-start-input=workbench]');
            await tap(launcher);await visible(dialog);
            assert.equal(await read('vg-job'),'static');assert.equal(await read('vg-version'),'5.4.4');
            await wizardTaskOnly();
            await set(rs('vg-file'),'KPOINTS');
            const original=await read('vg-preview');assert.equal(original.split('\n').at(-2),'0 0 0');
            const defaultZip=await saveZip();
            assert.deepEqual([...defaultZip.keys()],['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
            assert.equal(defaultZip.get('KPOINTS'),original);
            assert.deepEqual(await rowNames('generated'),[...defaultZip.keys()]);
            assert.ok((await rowNames('required')).includes('POTCAR'));
            assert.ok(!(await rowNames('generated')).includes('POTCAR'));
            assert.doesNotMatch(defaultZip.get('INCAR'),/^KSPACING|^KGAMMA/m);
            await tap(rs('vg-other'));await tap(rs('vg-lessons'));await set(rs('ig-select'),'KPOINTS_SHIFT');await tap(rs('ig-locate'));
            assert.equal(await active(),'vg-meshMode','lesson locates manual sampling when spacing is active');
            assert.equal(await cdp.eval('!!'+node(rs('vg-meshShift'))+'?.getClientRects().length'),false);
            await set(rs('vg-meshMode'),'manual');
            for(const n of [0,1,2])await set(rs('vg-k'+n),'4');
            assert.equal(await read('vg-preview'),'Regular mesh\n0\nGamma\n4 4 4\n0 0 0\n');
            await tap(rs('vg-other'));await tap(rs('vg-lessons'));await set(rs('ig-select'),'KPOINTS_SHIFT');await tap(rs('ig-locate'));
            assert.equal(await active(),'vg-meshShift','lesson locates the shift toggle on a manual grid');
            const heading=dialog+' label:has('+rs('vg-meshShift')+') > span',tip=dialog+' [role=tooltip]:not([hidden])';
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
            await run(s=>document.querySelector(s).scrollIntoView({block:'center',behavior:'instant'}),heading);await settle();
            const point=await run(s=>{
                const e=document.querySelector(s),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
                if(!e.contains(document.elementFromPoint(x,y)))throw Error('Shift title obstructed');
                return {x,y};
            },heading);
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});await visible(tip);
            assert.match(await cdp.eval(node(tip)+'.textContent'),en?/5\.4\.4.*no plugin/:/5\.4\.4.*无需插件/);
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
            await wait('help closes on leaving','!'+node(tip));
            await key(' ','Space',32);
            await visible(rs('vg-shiftA'));
            await set(rs('vg-shiftA'),'0.51');await errorAt('vg-shiftA',/s1/);
            await set(rs('vg-shiftA'),'0.25');
            await set(rs('vg-k2'),'1');await set(rs('vg-shiftC'),'.25');await errorAt('vg-shiftC',/s3/);
            await set(rs('vg-shiftC'),'0');await set(rs('vg-shiftB'),'-0.5');
            await set(rs('vg-style'),'Monkhorst-Pack');
            const kpoints='Regular mesh\n0\nMonkhorst-Pack\n4 4 1\n0.25 -0.5 0\n';
            assert.equal(await read('vg-preview'),kpoints);
            assert.match(await read('vg-warnings','textContent'),en?/ISYM is unchanged/:/未改 ISYM/);
            const overflow=await run(s=>{
                const d=document.querySelector(s);
                return [...d.querySelectorAll('.sc-form,.sc-code,.sc-box')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.className);
            },dialog);
            assert.deepEqual(overflow,[]);
            await set(rs('vg-meshMode'),'spacing');assert.equal((await read('vg-preview')).split('\n').at(-2),'0 0 0');
            await set(rs('vg-meshMode'),'manual');assert.equal(await read('vg-preview'),kpoints);
            await chooseTask('vasp','bands');await tap(rs('vg-mesh'));await set(rs('vg-path'),'0 0 0 ! G\n.5 0 0 ! X');
            assert.match(await read('vg-preview'),/Line-mode\nReciprocal/);
            assert.doesNotMatch(await read('vg-preview'),/0\.25 -0\.5 0/);
            await chooseTask('vasp','static');assert.equal(await read('vg-preview'),kpoints);
            await tap(rs('vg-electronic'));await tap(rs('vg-properties'));await tap(rs('vg-dfpt'));await errorAt('vg-dfpt',/LEPSILON/);await tap(rs('vg-dfpt'));
            assert.equal(await read('vg-preview'),kpoints);
            const count=await cdp.eval('fixture.wb10VaspArchives.length');
            await tap(rs('vg-save'));
            await wait('VASP ZIP captured','fixture.wb10VaspArchives.length==='+String(count+1));
            const archive=await cdp.eval('fixture.wb10VaspArchives.at(-1)');
            assert.equal(archive.kind,'vasp');assert.match(archive.name,/-vasp-static\.zip$/);
            const files=storedEntries(archive.bytes,assert);
            assert.deepEqual([...files.keys()],['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
            assert.equal(files.get('KPOINTS'),kpoints);
            assert.doesNotMatch(files.get('INCAR'),/KPOINTS_SHIFT/);
            assert.match(files.get('CHECKLIST.txt'),/0\.25 -0\.5 0 in units of b_i\/N_i/);
            await tap(rs('vg-mesh'));
            await set(rs('vg-meshMode'),'native');
            await errorAt('vg-nativeBulk',/KSPACING/);
            assert.deepEqual(await rowNames('generated'),[]);
            assert.equal(await read('vg-file'),'INCAR');
            assert.equal(await run(s=>[...document.querySelector(s).options].some(o=>o.value==='KPOINTS'),rs('vg-file')),false);
            await key(' ','Space',32);
            assert.match(await read('vg-preview'),/^KSPACING\s+= 0\.23\nKGAMMA\s+= \.TRUE\.$/m);
            await set(rs('vg-nativeSpacing'),'0');await errorAt('vg-nativeSpacing',/KSPACING/);
            await set(rs('vg-nativeSpacing'),'0.20');await tap(rs('vg-nativeGamma'));
            assert.match(await read('vg-preview'),/^KSPACING\s+= 0\.2\nKGAMMA\s+= \.FALSE\.$/m);
            assert.match(await read('vg-meta','textContent'),en?/Estimate.*symmetry reduction/:/预估.*对称性约化/);
            const expectedNative=await read('vg-preview');
            await tap(rs('vg-outputs'));
            assert.match(await read('vg-summary','textContent'),en?/KPOINTS is intentionally omitted, not missing/:/KPOINTS 有意省略，并非缺失/);
            assert.match(await read('vg-summary','textContent'),/IBZKPT/);
            const nativeZip=await saveZip();
            assert.deepEqual([...nativeZip.keys()],['INCAR','POSCAR','POTCAR.spec','CHECKLIST.txt']);
            assert.equal(nativeZip.get('INCAR'),expectedNative);
            assert.deepEqual(await rowNames('generated'),[...nativeZip.keys()]);
            assert.ok(!(await rowNames('required')).includes('KPOINTS'));
            assert.match(await cdp.eval(node(inventory+' [data-package-note]')+'.textContent'),
                en?/KPOINTS is intentionally omitted/:/KPOINTS 已故意省略/);
            assert.equal(nativeZip.get('POSCAR'),defaultZip.get('POSCAR'));
            assert.match(nativeZip.get('CHECKLIST.txt'),/KPOINTS intentionally omitted/);
            await chooseTask('vasp','nve');
            await tap(rs('vg-mesh'));
            assert.equal(await run(s=>document.querySelector(s+' option[value="native"]').disabled,rs('vg-meshMode')),true);
            assert.doesNotMatch(await read('vg-preview'),/^KSPACING|^KGAMMA/m);
            await chooseTask('vasp','static');
            assert.equal(await read('vg-preview'),expectedNative);
            await tap(rs('vg-mesh'));await set(rs('vg-meshMode'),'manual');
            assert.doesNotMatch(await read('vg-preview'),/^KSPACING|^KGAMMA/m);
            await set(rs('vg-file'),'KPOINTS');assert.equal(await read('vg-preview'),kpoints);
            await tap(rs('vg-reset'));assert.equal(await read('vg-preview'),original);
            await set(rs('vg-file'),'INCAR');
            await expertRun(en);
            await workflowRun(en);
            await key('Escape','Escape',27);await wait('VASP closed','!'+node(dialog));
            await wait('VASP launcher refocused',node(launcher)+'===document.activeElement');
        }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');}
        await click('[data-action=close-workbench]');await visible('#localFiles');
        console.log('PASS WB10 VASP '+locale+': real route, lesson and keyboard, errors and conflict, mode isolation, default/exact KPOINTS bytes and intentional native omission');
    }
    // Load actual ExtXYZ files through the public route rather than supplying
    // a synthetic pbc object to the option controls.
    for(const [name,declared] of [['WB10-implicit.xyz',false],['WB10-explicit-slab.xyz',true]]){
        const pbc=declared?' pbc="T T F"':'';
        await fs.writeFile(path.join(demo,name),
            '2\nLattice="4 0 0 0 4 0 0 0 20"'+pbc+'\nMg 0 0 0\nO 2 2 10\n',{flag:'wx'});
        await localTaskSelection([name]);
        await click('#sidebar [data-nav=features]');await set('#featureSearch','VASP');
        await tap(card+' summary');await tap(card+' button.primary');
        await tap('.input-start[open] [data-start-input=workbench]');
        await tap(launcher);await visible(dialog);
        await tap(rs('vg-mesh'));
        assert.equal(await run(s=>document.querySelector(s+' option[value="native"]').disabled,rs('vg-meshMode')),true);
        await set(rs('vg-meshMode'),'manual');
        if(declared){await tap(rs('vg-calculation'));await tap(rs('vg-threeD'));await tap(rs('vg-mesh'));}
        await set(rs('vg-k0'),'4');await set(rs('vg-k1'),'4');await set(rs('vg-k2'),'1');
        await tap(rs('vg-meshShift'));await set(rs('vg-shiftA'),'0.25');
        if(declared){
            await set(rs('vg-file'),'KPOINTS');
            assert.match(await read('vg-preview'),/4 4 1\n0\.25 0 0\n$/);
        }else await errorAt('vg-shiftA',/s1/);
        await key('Escape','Escape',27);await wait('VASP source fixture closed','!'+node(dialog));
        await click('[data-action=close-workbench]');await visible('#localFiles');
    }
    console.log('PASS WB10 VASP boundaries: implicit ExtXYZ not proven; explicit slab uses only explicit sampling, in-plane shift allowed');
    assert.deepEqual(await cdp.eval('fixture.wb10VaspPicks'),['files','files','files','files']);
    assert.equal(await cdp.eval('fixture.wb10VaspArchives.length'),20);
    assert.equal(await cdp.eval('fixture.saves.length+fixture.archives.length'),0);
    assert.deepEqual(f.calls.slice(calls).filter(c=>c.args?.server&&!String(c.args.server).startsWith('local:')),[]);
    assert.deepEqual(cdp.errors,[]);assert.deepEqual(f.unexpected,[]);
};
function storedEntries(raw,assert){
    const bytes=Buffer.from(raw),files=new Map();
    let pos=0;
    while(pos+30<=bytes.length&&bytes.readUInt32LE(pos)===0x04034b50){
        assert.equal(bytes.readUInt16LE(pos+8),0);
        const count=bytes.readUInt32LE(pos+18),n=bytes.readUInt16LE(pos+26),extra=bytes.readUInt16LE(pos+28);
        const name=bytes.toString('utf8',pos+30,pos+30+n),start=pos+30+n+extra;
        assert.ok(name&&!files.has(name)&&start+count<=bytes.length);
        files.set(name,bytes.toString('utf8',start,start+count));pos=start+count;
    }
    assert.equal(bytes.readUInt32LE(pos),0x02014b50);
    return files;
}
