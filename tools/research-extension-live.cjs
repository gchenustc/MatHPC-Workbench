'use strict';

// RDT_PHASE3_ONLY=1 RDT_RESEARCH_EXTENSION_ONLY=1 node tools/test_structure_live.js <Edge>
// Set RDT_EXTENSION_CASE=xrd|cod|hall|energy|restart to isolate a specific flow.
// The only backing services are the launcher's temporary workspace and local
// fixture objects below. No catalog network call or scheduler is available.
const {createHash}=require('node:crypto');
const cu=['Cu FCC','1','3.6 0 0','0 3.6 0','0 0 3.6','Cu','4','Direct',
    '0 0 0','0 .5 .5','.5 0 .5','.5 .5 0',''].join('\n');
const crystal=['data_1234567','_cod_database_code 1234567',"_chemical_formula_sum 'Cu'",
    '_cell_length_a 3.6','_cell_length_b 3.6','_cell_length_c 3.6',
    '_cell_angle_alpha 90','_cell_angle_beta 90','_cell_angle_gamma 90',
    '_space_group_IT_number 1',"_space_group_name_H-M_alt 'P 1'",
    'loop_','_atom_site_label','_atom_site_type_symbol','_atom_site_fract_x',
    '_atom_site_fract_y','_atom_site_fract_z','_atom_site_occupancy',
    'Cu1 Cu 0 0 0 1','Cu2 Cu 0 0.5 0.5 1','Cu3 Cu 0.5 0 0.5 1','Cu4 Cu 0.5 0.5 0 1',''].join('\n');
const privateData=/workbench-local-|Simulation files|private-[a-z]+\.|demo\.example\.invalid|\/fixture\/|[a-z]:\\Users\\/i;

module.exports=async function researchExtension({assert,cdp,f,fs,path,demo,open,wait,click,clickText,button,screenshot,outcarStep,sid}) {
    const {parseStructure}=await import('../web/structure/index.mjs');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const seen=s=>wait(s,'!!document.querySelector('+JSON.stringify(s)+')?.offsetWidth');
    const gone=s=>wait('closed '+s,'!document.querySelector('+JSON.stringify(s)+')?.offsetWidth');
    const text=s=>call(q=>document.querySelector(q).textContent.trim(),s);
    const disabled=s=>call(q=>document.querySelector(q).matches(':disabled'),s);
    const edit=(s,v)=>call((q,value)=>{
        const input=document.querySelector(q);
        if (!input?.offsetWidth || input.matches(':disabled')) throw Error('Missing/disabled input '+q);
        input.value=String(value);
        for (const type of ['input','change']) input.dispatchEvent(new Event(type,{bubbles:true}));
    },s,v);
    const save=async s=>{
        const before=await cdp.eval('fixture.saves.length');
        await click(s);
        await wait('save '+s,'fixture.saves.length==='+String(before+1));
        const result=await cdp.eval('fixture.saves.at(-1)');
        assert.doesNotMatch(result.text,privateData);
        return result;
    };
    const active=process.env.RDT_EXTENSION_CASE;
    if (active) assert.ok(['xrd','cod','hall','energy','restart'].includes(active));
    const initial=f.calls.length;
    assert.match(path.basename(path.dirname(demo)),/^workbench-local-/);
    const file=path.join(demo,'reference','private-cu.vasp');
    await fs.writeFile(file,cu,{flag:'wx'});
    const snapshot=async()=>{
        const hash=createHash('sha256');
        for (const name of (await fs.readdir(demo,{recursive:true})).sort()) {
            const target=path.join(demo,name);
            hash.update(name);
            if ((await fs.stat(target)).isFile()) hash.update(await fs.readFile(target));
        }
        return hash.digest('hex');
    };
    const before=await snapshot();
    const newStructure=async()=>{
        await click('#localStructureTools');
        await seen('#localStructureHub #localNewStructure');
        await click('#localNewStructure');
    };

    if (!active || active==='cod') {
        const editor='dialog.swb-new-structure[open]', picker='dialog.cod-picker[open]';
        const cod=k=>picker+' [data-rs=cod-'+k+']';
        await call(cif=>{
            fixture.cod=[];
            window.rdtNative.codRequest=async payload=>{
                fixture.cod.push(structuredClone(payload));
                if (payload.op==='search') return {rows:[{id:'1234567',formula:'Cu',spacegroup:'P 1',
                    title:'Synthetic Cu',authors:'A',year:'2025',journal:'test',doi:''}],total:1};
                if (payload.op==='cif' && payload.id==='1234567')
                    return {id:'1234567',cif:fixture.codPartial ? cif.replace('Cu1 Cu 0 0 0 1','Cu1 Cu 0 0 0 0.5'):cif};
                throw Error('Unexpected catalog request');
            };
        },crystal);
        const saves=await cdp.eval('fixture.saves.length');
        await newStructure();
        await seen(editor+' [data-action=cod]');
        await click(editor+' [data-action=cod]');
        await seen(cod('query'));
        await edit(cod('query'),'Cu');
        assert.deepEqual(await cdp.eval('fixture.cod'),[],'no search while typing or opening the dialog');
        await click(cod('search'));
        await seen(cod('result-1234567'));
        assert.deepEqual(await cdp.eval('fixture.cod'),[{op:'search',query:'Cu'}]);
        await click(cod('result-1234567'));
        await seen(cod('import')+':enabled');
        assert.equal(await cdp.eval('fixture.saves.length'),saves,'preview is read-only');
        assert.deepEqual(await cdp.eval('fixture.cod'),[{op:'search',query:'Cu'},{op:'cif',id:'1234567'}]);
        await screenshot('extension-cod',picker,true);
        assert.equal((await save(cod('save'))).text,crystal,'original CIF bytes, not rebuilt P1');
        await click(cod('import'));
        await gone(picker);
        await seen(editor+' [data-action=poscar]:enabled');
        assert.equal(await cdp.eval('fixture.saves.length'),saves+1,'import is not a save');
        const loaded=parseStructure((await save(editor+' [data-action=poscar]')).text,'poscar').getFrame(0);
        assert.equal(loaded.atoms.length,4);
        assert.ok(loaded.atoms.every(a=>a.element==='Cu'));
        assert.ok(loaded.cell.every(row=>Math.abs(Math.hypot(...row)-3.6)<1e-6));
        assert.equal(await cdp.eval('fixture.cod.length'),2);
        assert.equal(await call(s=>document.querySelector(s+' [name=group]').value,editor),'1');
        assert.match(await text(editor+' [data-role=cod-import-source]'),/COD 1234567/);
        await cdp.eval('fixture.codPartial=true');
        await click(editor+' [data-action=cod]');
        await seen(cod('query'));
        await edit(cod('query'),'Cu');
        await click(cod('search'));
        await seen(cod('result-1234567'));
        await click(cod('result-1234567'));
        await seen(cod('save')+':enabled');
        assert.ok(!await call(s=>!!document.querySelector(s+':enabled')?.offsetWidth,cod('import')),
            'no silent promotion of half-occupied sites');
        assert.match((await save(cod('save'))).text,/Cu1 Cu 0 0 0 0\.5/);
        await click(picker+' [data-rs=close]');
        await gone(picker);
        await click(editor+' [data-action=close]');
        await gone(editor);
    }

    if (!active || active==='hall') {
        const editor='dialog.swb-new-structure[open]';
        const input=name=>editor+' [name='+name+']';
        const action=name=>editor+' [data-action='+name+']';
        const value=s=>call(q=>document.querySelector(q).value,s);
        await newStructure();
        await seen(input('groupFilter'));
        assert.equal(await call(q=>document.querySelector(q).length,input('group')),230);
        await edit(input('groupFilter'),'Hall 84');
        assert.deepEqual(await call(q=>[...document.querySelector(q).options].map(o=>+o.value),input('group')),[1,14]);
        await edit(input('group'),14);
        assert.equal(await value(input('hall')),'84');
        await edit(input('groupFilter'),'');
        assert.equal(await call(q=>document.querySelector(q).length,input('group')),230);
        await click(action('add-site'));
        for (const [name,v] of Object.entries({element:'Si',x:0.123,y:0.271,z:0.39,occupancy:1})) await edit(input(name),v);
        const angles=()=>call(e=>['alpha','beta','gamma'].map(name=>+document.querySelector(e+' [name='+name+']').value),editor);
        const verify=async (setting,n)=>{
            await seen(action('poscar')+':enabled');
            assert.match(await text(editor+' [data-role=new-structure-summary]'),new RegExp('Hall '+setting+'\\b'));
            const frame=parseStructure((await save(action('poscar'))).text,'poscar').getFrame(0);
            assert.equal(frame.atoms.length,n,'Hall '+setting+' general multiplicity');
        };
        for (const [setting,expected] of [[81,[90,77,90]],[84,[90,90,78]],[87,[76,90,90]]]) {
            await edit(input('hall'),setting);
            for (const [name,v] of Object.entries({alpha:76,beta:77,gamma:78})) await edit(input(name),v);
            await click(action('preview'));
            assert.ok(await disabled(action('poscar')),'incompatible cell angles are not silently corrected');
            assert.deepEqual(await angles(),[76,77,78]);
            await click(action('match-setting'));
            assert.deepEqual(await angles(),expected);
            await verify(setting,4);
        }
        await edit(input('group'),166);
        await edit(input('hall'),458);
        await click(action('match-setting'));
        assert.deepEqual(await angles(),[90,90,120]);
        await verify(458,36);
        await edit(input('hall'),459);
        await edit(input('alpha'),76);
        await click(action('match-setting'));
        assert.deepEqual(await angles(),[76,76,76]);
        await verify(459,12);
        await click(action('close'));
        await gone(editor);
    }

    if (!active || active==='energy') {
        const modal='.rs-reaction-energy[open]', k=name=>modal+' [data-rs=che-'+name+']';
        await click('#localPlotsTools');await click('#localReactionFreeEnergy');
        await seen(modal+' [data-rs=custom-template]:enabled');
        await click(modal+' [data-rs=custom-template]');
        await seen(k('example'));
        await click(k('example'));
        const report=async()=>{
            await seen(k('confirm'));
            if (!await call(s=>document.querySelector(s).checked,k('confirm'))) await click(k('confirm'));
            await click(k('run'));
            await seen(k('save')+':enabled');
            const {text:dat}=await save(k('save'));
            assert.match(dat,/SYNTHETIC EXAMPLE/);
            const steps=dat.split('# step\t')[1].trim().split(/\r?\n/).slice(1).map(s=>s.split('\t'));
            assert.deepEqual(steps.map(a=>+a[3]),[1,1,0]);
            return steps.map(a=>+a[5]);
        };
        const fixed=await report();
        assert.deepEqual(fixed,[0.2,-1.3,0.2]);
        await edit(k('ph'),0);
        assert.ok(await disabled(k('save')),'changed pH must invalidate saved results');
        assert.deepEqual(await report(),fixed,'fixed RHE needs no second pH correction');
        await edit(k('scale'),'SHE');
        assert.deepEqual(await report(),fixed,'pH 0: SHE and RHE agree');
        await edit(k('ph'),7);
        const shifted=await report(), shift=8.617333262e-5*298.15*Math.LN10*7;
        for (let i=0;i<3;i++) assert.ok(Math.abs(shifted[i]-fixed[i]-(i<2?shift:0))<1e-7,
            'pH affects PCET steps only at fixed SHE');
        await click(modal+' [data-rs=close]');
        await gone(modal);
    }

    if (!active || active==='xrd') {
        await open('reference');
        await seen('.local-name[title="private-cu.vasp"]');
        await open('private-cu.vasp');
        await wait('four Cu atoms','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
        await clickText('.swb [role=tab]','分析');
        await click('.swb-section-choice[data-section=structure]');
        await seen('.swb-task-option[data-work-tool=powder-xrd]');
        await click('.swb-task-option[data-work-tool=powder-xrd]');
        const panel='.swb-powder-xrd',action=name=>panel+' [data-action='+name+']';
        await seen(action('simulate-xrd')+':enabled');
        await click(action('simulate-xrd'));
        await seen(panel+' [data-hkl="1,1,1"]');
        await click(panel+' [data-hkl="2,0,0"] button');
        await seen(panel+' [data-role=xrd-detail]');
        assert.match(await text(panel+' [data-role=xrd-detail]'),/2[,\s]+0[,\s]+0/);
        const receipts=require('./analysis-table-receipts.cjs');
        await receipts({assert,cdp,wait},panel+' .swb-xrd-results',action('export-xrd'),{native:true});
        const peaks=(await save(action('export-xrd'))).text.trim().split(/\r?\n/)
            .filter(row=>/^\d+[.\t]/.test(row)).map(row=>row.split('\t').slice(0,7).map(Number));
        assert.equal(peaks.length,3,'FCC 100 and 110 must be absent; 311 is beyond 90 degrees');
        assert.deepEqual(peaks.map(row=>row.slice(2,6)),[[1,1,1,8],[2,0,0,6],[2,2,0,12]]);
        for (const [angle,d,h,k,l] of peaks) {
            const spacing=3.6/Math.hypot(h,k,l);
            assert.ok(Math.abs(d-spacing)<1e-6);
            assert.ok(Math.abs(angle-360/Math.PI*Math.asin(1.5406/(2*spacing)))<1e-5);
        }
        const upload=(data,name='private-experiment.tsv')=>call((selector,text,filename)=>{
            const dt=new DataTransfer();
            dt.items.add(new File([text],filename));
            const field=document.querySelector(selector);
            field.files=dt.files;
            field.dispatchEvent(new Event('change',{bubbles:true}));
        },panel+' [name=xrdExperiment]',data,name);
        await upload('40\t0\n43.5\t250\n50.7\t110\n74.5\t60\n88\t0\n');
        await wait('both diffraction traces','document.querySelectorAll(".swb-powder-xrd svg [data-trace]").length===2');
        await receipts({assert,cdp,wait},panel+' .swb-xrd-results',action('export-xrd-profile'),{native:true});
        const traceExport=(await save(action('export-xrd-profile'))).text;
        assert.match(traceExport,/frames 1 .*2θ \(°\).*simulated max=100 in range; experimental raw/);
        assert.match(await text(panel+' .swb-xrd-results .swb-analysis-receipt'),/private-cu\.vasp.*λ=1\.5406 Å.*private-experiment\.tsv/);
        const traces=traceExport.trimEnd().split(/\r?\n/).filter(row=>/^\d/.test(row));
        assert.equal(traces.length,4001);
        assert.deepEqual(traces.slice(0,5).map(row=>row.split('\t').slice(2).map(Number)),
            [[40,0],[43.5,250],[50.7,110],[74.5,60],[88,0]],'keep the experimental angular grid and raw intensities');
        await screenshot('extension-powder-xrd',panel,true);
        // Synthetic values only: 20/40 mrad would fall outside the displayed 10–90 degree range.
        const state=panel+' [data-role=xrd-status]';
        await upload('2theta [mrad]\tcounts\n20\t100\n40\t50\n','synthetic-mrad.tsv');
        await wait('experimental file read complete','!document.querySelector(".swb-powder-xrd [data-action=export-xrd-profile]").disabled');
        assert.match(await text(state),/角度/);
        assert.equal(await cdp.eval('document.querySelectorAll(".swb-powder-xrd svg [data-trace=experimental]").length'),0);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.match(await text(state),/degrees/);
        const rejected=(await save(action('export-xrd-profile'))).text.split('\n').filter(row=>/^\d/.test(row));
        assert.equal(rejected.length,4001);
        assert.ok(rejected.every(row=>row.endsWith('\t\t')),'never export rejected input disguised as degrees');
        await upload('2theta [deg]\tcounts\n20\t100\n40\t50\n','synthetic-degrees.tsv');
        await wait('valid degree replacement','!!document.querySelector(".swb-powder-xrd svg [data-trace=experimental]")');
        assert.match(await text(state),/Experimental overlay: 2 \/ 2/);
        const accepted=(await save(action('export-xrd-profile'))).text.split('\n').filter(row=>/^\d/.test(row));
        assert.deepEqual(accepted.slice(0,2).map(row=>row.split('\t').slice(2).map(Number)),[[20,100],[40,50]]);
        // Hand fixtures only: neither count-rate labels nor omitted units turn another coordinate into 2θ degrees.
        for (const [bad,good] of [['2theta [mrad], counts/s','2theta [deg], counts/s'],['theta,intensity','2theta,intensity'],
            ['2theta [mrad], I / a.u.','2theta / deg, I / a.u.']]) {
            await upload('# '+bad+'\n20,100\n40,50\n','synthetic-axis.csv');
            await wait('commented XRD header handled','!document.querySelector(".swb-powder-xrd [data-action=export-xrd-profile]").disabled');
            assert.match(await text(state),/2θ.*degrees/);
            assert.equal(await cdp.eval('document.querySelectorAll(".swb-powder-xrd svg [data-trace=experimental]").length'),0);
            const rejectedAxis=(await save(action('export-xrd-profile'))).text.split('\n').filter(row=>/^\d/.test(row));
            assert.equal(rejectedAxis.length,4001);
            assert.ok(rejectedAxis.every(row=>row.endsWith('\t\t')));
            await upload('# '+good+'\n20,100\n40,50\n','synthetic-axis-deg.csv');
            await wait('degree file accepted','!!document.querySelector(".swb-powder-xrd svg [data-trace=experimental]")');
            assert.match(await text(state),/Experimental overlay: 2 \/ 2/);
        }
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await upload('40\t1\n40\t2\n50\t3\n');
        await wait('old overlay removed on invalid replacement','!document.querySelector(".swb-powder-xrd svg [data-trace=experimental]") && !document.querySelector(".swb-powder-xrd [data-action=export-xrd-profile]").disabled');
        await edit(panel+' [name=xrdWavelength]',1.6);
        await gone(action('export-xrd'));
        await click(panel+' .swb-xrd-previous > summary');
        await wait('previous simulated trace is visible','document.querySelector(".swb-powder-xrd .swb-xrd-previous[open] svg [data-trace=simulated]")?.getBoundingClientRect().width>0');
        assert.match(await text(panel+' .swb-xrd-previous .swb-analysis-receipt'),/λ=1\.5406 Å/);
        assert.match(await text(panel+' .swb-xrd-previous summary'),/未按当前设置重算/);
        await require('./charge-xrd-comparison-live.cjs')({assert,cdp,call,seen,click,text,edit,save,wait,disabled});
        assert.ok(await cdp.eval('document.querySelector(".swb-edit-review").hidden'));
        await button('关闭工作台');
        await seen('.local-name[title="private-cu.vasp"]');
        await click('.local-trail button');
        await seen('.local-name[title="OUTCAR"]');
    }

    if (!active || active==='restart') {
        // Exercise local entry first. A folder open in the local workspace
        // must never be a source of a remote create/submit operation.
        const modal='.rs-restart-preview[open]';
        const r=k=>modal+' [data-rs=restart-'+k+']';
        const dismiss=async selector=>{await click(selector+' [data-rs=close]');await gone(selector);};
        await click('.local-controls .rs-open-timeline');
        const event='.rs-timeline .rs-event[data-source="OUTCAR"]';
        await seen(event);
        await click(event);
        await click('[data-rs=timeline-read]');
        await seen('.rs-timeline .rs-trace canvas');
        await click('[data-rs=timeline-evidence]');
        await seen('.rs-timeline .rs-restart-row');
        await click('[data-rs=timeline-restart-preview]');
        await seen(r('problems'));
        assert.ok(await disabled(r('confirm')));
        assert.ok(!await call(s=>!!document.querySelector(s+':enabled')?.offsetWidth,r('stage-create')));
        await dismiss(modal);
        await dismiss('.rs-timeline[open]');

        // Exercise the real Jobs -> Details -> Safe restart route. Replace
        // only the isolated test page's transport with a deterministic service.
        // No real API, network call, private profile, job or credential exists.
        const hash=s=>createHash('sha256').update(s).digest('hex');
        const log=['vasp.5.4.4.18Apr17','NIONS = 2 IBRION = 2 NSW = 20','POTIM = 0.5 NELM = 4 ISIF = 2',
            'VRHFIN =Cu:','ions per type = 2','TITEL = PAW_PBE Cu',''].join('\n')+
            Array.from({length:10},(_,i)=>outcarStep(i+1,true,0).replace(/ ENERGY OF THE ELECTRON-ION-THERMOSTAT SYSTEM[\s\S]*$/,' LOOP+: cpu time 1: real time 12.0\n')).join('');
        const inputs={CONTCAR:'Cu\n1\n8 0 0\n0 8 0\n0 0 8\nCu\n2\nCartesian\n0 0 0\n1 1 1\n',INCAR:'IBRION = 2\nNSW = 20\n',POTCAR:'synthetic Cu\n',KPOINTS:'Gamma\n0\nGamma\n1 1 1\n0 0 0\n',OUTCAR:log};
        const entries=Object.entries(inputs).map(([name,v])=>({name,size:v.length,modified:1700000000000,dir:false}));
        // A stopped job would normally permit review. Read just the synthetic
        // INCAR through the preview's button; all other files are names/sizes.
        const probe=async (tags,extras,scenario='manual')=>{
            await call(async (entries,contents,extras,scenario,sid)=>{
                const {showRestartPreview}=await import('/structure/restart-preview-view.mjs');
                const input=entries.find(e=>e.name==='INCAR');
                input.size=contents.length;
                entries.push(...extras.map(name=>({name,size:256,dir:false})));
                const reads=fixture.incarReads=[];
                showRestartPreview(document,{server:sid,folder:'/fixture',name:'OUTCAR',engine:'VASP',entries,
                    state:'TIMEOUT',scheduler:'slurm',job:'17012',restartAllowed:true,active:()=>true,
                    run:{step:10,mode:'relaxation'},join:(dir,file)=>dir+'/'+file,
                    rpc:async (action,args)=>{
                        reads.push([action,args.path || '']);
                        if(action==='structureClose')return {};
                        if(args.path!=='/fixture/INCAR')throw Error('Unexpected file');
                        if(action==='structureStat')return {size:contents.length,mtime:input.modified/1000+(scenario==='changed'?1:0),source:'b'.repeat(64)};
                        if(action==='structureChunk' && scenario==='interrupted')throw Error('Synthetic interrupted read');
                        if(action==='structureChunk')return {base64:btoa(contents.slice(args.offset,args.offset+args.length))};
                        throw Error('Unexpected operation '+action);
                    }});
            },entries,inputs.INCAR+tags+'\n',extras,scenario,sid);
            await seen(r('evidence')+':enabled');
            assert.deepEqual(await cdp.eval('fixture.incarReads'),[]);
            await click(r('evidence'));
            await seen(r('evidence')+':enabled');
            const evidence=await text(r('evidence-note'));
            if(scenario==='changed'){
                assert.match(evidence,/文件已变化/);
                assert.ok(await disabled(r('confirm')) && await disabled(r('step')));
            }else{
                if(scenario==='interrupted')assert.match(evidence,/未能完整读取/);
                else if(scenario==='duplicate')assert.doesNotMatch(evidence,/ISTART=/);
                else assert.match(evidence,/NSW=20/);
                await edit(r('step'),10);
                await edit(r('target'),20);
                await click(r('confirm'));
                assert.equal(await text(r('remaining')),'10');
            }
            const problems=await text(r('problems'));
            const notes=await call(q=>{
                const node=document.querySelector(q);
                if(!node?.offsetWidth)return '';
                const {left,right}=node.getBoundingClientRect();
                if(left<0 || right>innerWidth || node.scrollWidth>node.clientWidth+1)throw Error('Restart guidance overflows');
                return node.innerText;
            },r('vasp-notes'));
            assert.equal(await disabled(r('stage-preview')),scenario!=='review',tags);
            assert.equal(await call(q=>document.querySelector(q).hidden,r('script')),scenario!=='review',tags);
            assert.ok(await disabled(r('stage-create')) && await disabled(r('submit')));
            await dismiss(modal);
            assert.deepEqual(await cdp.eval('fixture.incarReads'),[
                ['structureStat','/fixture/INCAR'],['structureChunk','/fixture/INCAR'],['structureClose','']]);
            return {problems,notes};
        };
        assert.match((await probe('ISTART=3',['WAVECAR'])).problems,/TMPCAR/);
        const prediction=await probe('ISTART=3',['WAVECAR','TMPCAR']);
        assert.equal(prediction.problems,'');
        assert.match(prediction.notes,/TMPCAR/);
        assert.match((await probe('ICHARG=11\nMETAGGA=R2SCAN',['CHGCAR'])).problems,/TAUCAR/);
        assert.match((await probe('ISTART=0\nISTART=1',['WAVECAR'],'duplicate')).problems,/INCAR.*重复/);
        const h5='ISTART=1\nLH5=T';
        assert.match((await probe(h5,['WAVECAR'])).problems,/vaspwave\.h5/);
        const checkH5=async manual=>{
            const {problems,notes}=await probe(h5,['vaspwave.h5']);
            assert.equal(problems,'');
            assert.match(notes,/HDF5/);
            assert.match(notes,/vaspwave\.h5/);
            assert.match(notes,/\/wave\b/);
            assert.match(notes,/6\.5/);
            assert.match(notes,manual);
        };
        await checkH5(/手动|人工/);
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:780,deviceScaleFactor:1,mobile:false});
        try{
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await checkH5(/manual/i);
        }finally{
            await cdp.send('Emulation.clearDeviceMetricsOverride');
            await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        }
        await probe('ISTART=1',['WAVECAR'],'changed');
        await probe('ISTART=1',['WAVECAR'],'interrupted');
        const scf=await probe('ISTART=1\nICHARG=1',['WAVECAR','CHGCAR'],'review');
        assert.equal(scf.problems,'');

        const incar='IBRION = 2\nNSW = 10\n';
        const script='#!/bin/sh\n#SBATCH --nodes=1\n#SBATCH --ntasks=1\n#SBATCH --time=60\n#SBATCH --output=resume-%j.out\nset -eu\nsrun vasp_std\n';
        const files=['CONTCAR','INCAR','POTCAR','KPOINTS'].map(from=>{
            const old=inputs[from], next=from==='INCAR'?incar:old;
            return {from,to:from==='CONTCAR'?'POSCAR':from,size:old.length,sha256:hash(old),
                targetSize:next.length,targetSha256:hash(next)};
        });
        files.push({from:'generated',to:'resume.slurm',size:0,sha256:'',targetSize:script.length,targetSha256:hash(script)});
        const reply={path:'/fixture/resume-001',proof:'a'.repeat(64),files,incar,script,
            scriptHash:createHash('sha256').update(script).digest('base64').replace(/=+$/,'')};
        await call((entries,reply,log,sid,incar)=>{
            fixture.restart=[];fixture.reads=[];fixture.jobState='RUNNING';
            const original=window.fetch;
            fixture.restoreFetch=()=>{window.fetch=original;};
            const directory='/fixture',out=directory+'/OUTCAR';
            const json=value=>Response.json({value});
            window.fetch=async(url,options)=>{
                if (url!=='/rpc') return original(url,options);
                const {action,json:raw}=JSON.parse(options.body);
                const args=JSON.parse(raw||'{}');
                if (args.server && args.server!==sid) throw Error('Unexpected fixture server');
                if (action==='restartCase' || action==='submitJob') {
                    fixture.restart.push({action,args});
                    if (action==='restartCase' && args.op==='preview') {
                        const review=structuredClone(reply);
                        if (fixture.changedIncar)review.files.find(f=>f.from==='INCAR').sha256=fixture.changedIncar;
                        return json(review);
                    }
                    if (action==='restartCase' && args.op==='create') return json({...reply,receipt:crypto.randomUUID()});
                    if (action==='submitJob') return json({text:'Submitted batch job 17013',id:'17013'});
                }
                fixture.reads.push({action,args});
                if (action==='jobReceipt')return json(fixture.identity);
                if (action==='jobObservation')return json({state:'RUNNING'});
                if (action==='watchJob')return json({watched:fixture.watched=[args]});
                if (action==='pollWatches')return json({watched:fixture.watched||[],alerts:[]});
                if (action==='jobHistory')return json({text:'17012|cu-relax|TIMEOUT|0:15|00:32:00|compute|1|16|node01|08:32:00'});
                if (action==='jobDetail' && fixture.historical)return json({source:'sacct',text:'17012|TIMEOUT|0:15',accounting:{
                    job:'17012',state:'TIMEOUT',reason:'TimeLimit',exit:'0:15',work:'/fixture',out:fixture.historical==='full'?out:'/fixture/%j.out'
                }});
                if (action==='jobs') return json({text:'17012|cu-relax|RUNNING|compute|1|node01|16|00:32:00|'});
                if (action==='jobDetail' && args.id==='17012' && args.scheduler==='slurm') return json({
                    startMillis:1699998080000,text:'JobId=17012 JobName=cu-relax JobState='+fixture.jobState+
                    ' NumNodes=1 NumCPUs=16 RunTime=00:32:00 TimeLimit=00:32:00 WorkDir='+directory+' StdOut='+out});
                if (action==='list' && args.path===directory) return json({path:directory,entries});
                if (action==='structureStat' && args.path===directory+'/INCAR') return json({size:incar.length,mtime:1700000000,source:'b'.repeat(64)});
                if (action==='structureChunk' && args.path===directory+'/INCAR')
                    return json({base64:btoa(incar.slice(args.offset,args.offset+args.length))});
                if (action==='structureStat' && args.path===out) return json({size:log.length,mtime:1700000000,source:'a'.repeat(64)});
                if (action==='structureChunk' && args.path===out)
                    return json({base64:btoa(log.slice(args.offset,args.offset+args.length))});
                if (action==='structureClose') return json({closed:true});
                throw Error('Unexpected isolated RPC '+action);
            };
        },entries,reply,log,sid,inputs.INCAR);
        const calls=()=>cdp.eval('fixture.restart');
        await click('#sidebar [data-nav=jobs]');
        await seen('#loadJobs');
        await click('#loadJobs');
        await seen('#jobsResult button');
        await click('#jobsResult button');
        await seen('#jobActions button');
        const allow=()=>cdp.eval('[...document.querySelectorAll("#jobActions button")].some(b=>b.textContent==="安全续算")');
        assert.ok(!await allow(),'running job cannot be restarted');
        await click('#closeSheet');
        await gone('#jobActions');
        await cdp.eval('fixture.jobState="TIMEOUT"');
        await click('#jobsResult button');
        await seen('#jobActions button');
        assert.ok(await allow(),'TIMEOUT must expose the explicit action');
        await clickText('#jobActions button','安全续算');
        await seen(r('step'));
        assert.equal(await text(r('observed')),'10');
        assert.deepEqual(await calls(),[]);
        await edit(r('step'),10);
        await edit(r('target'),20);
        await click(r('confirm'));
        assert.equal(await text(r('remaining')),'10');
        assert.ok(await disabled(r('stage-preview')),'confirmed steps do not replace reading the INCAR');
        assert.equal(await cdp.eval('fixture.reads.filter(c=>c.args.path==="/fixture/INCAR").length'),0);
        const readAndVerify=async()=>{
            await click(r('evidence'));
            await seen(r('evidence')+':enabled');
            assert.match(await text(r('evidence-note')),/IBRION=2.*NSW=20/);
            await edit(r('step'),10);
            await click(r('confirm'));
            await seen(r('stage-preview')+':enabled');
        };
        await readAndVerify();
        await edit(r('destination'),'INCAR');
        assert.ok(await disabled(r('stage-preview')),'never replace existing inputs');
        await edit(r('destination'),'resume-001');
        // Only the source digest changes between reading INCAR and remote
        // review. Sizes, timestamps and the target digest still match.
        const replacement=inputs.INCAR.replace('IBRION = 2','IBRION = 3');
        assert.equal(Buffer.byteLength(replacement),Buffer.byteLength(inputs.INCAR));
        assert.notEqual(hash(replacement),hash(inputs.INCAR));
        await call(digest=>{fixture.changedIncar=digest;},hash(replacement));
        await click(r('stage-preview'));
        await seen(r('tasks')+':enabled');
        assert.deepEqual((await calls()).map(c=>c.args.op),['preview']);
        assert.ok(await disabled(r('stage-confirm')),'a same-size INCAR replacement invalidates the review');
        assert.ok(await disabled(r('stage-create')) && await disabled(r('submit')));
        assert.match(await text(r('remote-status')),/INCAR.*重新读取/);
        assert.equal(await text(r('stage-detail')),'');
        assert.doesNotMatch(await text(r('evidence-note')),/IBRION=2|NSW=20/);
        assert.equal(await call(q=>document.querySelector(q).value,r('step')),'10');
        assert.equal(await call(q=>document.querySelector(q).checked,r('confirm')),false);
        await click(r('confirm'));
        assert.ok(await disabled(r('stage-preview')),'checking the step again cannot restore stale evidence');
        await cdp.eval('delete fixture.changedIncar');
        await readAndVerify();
        assert.equal(await cdp.eval('fixture.reads.filter(c=>c.action==="structureChunk" && c.args.path==="/fixture/INCAR").length'),2);
        await click(r('stage-preview'));
        await seen(r('stage-confirm')+':enabled');
        assert.ok(await disabled(r('stage-create')));
        await click(r('stage-confirm'));
        await seen(r('stage-create')+':enabled');
        await edit(r('target'),21);
        assert.ok(await disabled(r('stage-create')),'changing the requested steps invalidates confirmation');
        await edit(r('target'),20);
        await click(r('stage-preview'));
        await seen(r('stage-confirm')+':enabled');
        await click(r('stage-confirm'));
        await click(r('stage-create'));
        await seen(r('submit-confirm')+':enabled');
        assert.ok(await disabled(r('submit')),'creation is not permission to submit');
        const recorded=await calls();
        assert.deepEqual(recorded.map(c=>c.args.op),['preview','preview','preview','create']);
        assert.ok(recorded.every(c=>c.action==='restartCase' && c.args.folder==='/fixture' &&
            c.args.destination==='resume-001' && c.args.remaining===10));
        assert.equal(recorded.at(-1).args.proof,reply.proof);
        await screenshot('extension-restart',r('submit-confirm'),true);
        await click(r('submit-confirm'));
        await seen(r('submit')+':enabled');
        await click(r('submit'));
        await wait('one simulated submission','fixture.restart.length===5');
        const submitted=(await calls()).at(-1);
        assert.equal(submitted.action,'submitJob');
        assert.equal(submitted.args.hash,reply.scriptHash);
        assert.ok(await disabled(r('submit')));
        await seen(r('watch'));
        assert.match(await text(r('record')),/17012.*resume-001.*17013/);
        await dismiss(modal);
        await click('#closeSheet');
        await gone('#jobActions');
        assert.deepEqual(await cdp.eval('fixture.reads.filter(c=>!["jobs","jobDetail","list","structureStat","structureChunk","structureClose"].includes(c.action))'),[]);
        const records='.rs-restart-records[open]',line=k=>records+' [data-rs=restart-'+k+']';
        await click('#jobRestarts');await seen(line('watch'));
        assert.match(await text(line('record')),/CONTCAR → POSCAR.*NSW=10/);
        await dismiss(records);
        // Restore the pre-response lock to model renderer exit after dispatch.
        await call((sid,path)=>{
            const key='rdt-restart-v1:'+JSON.stringify([sid,path]),rec=JSON.parse(localStorage.getItem(key));
            rec.status='uncertain';delete rec.job;localStorage.setItem(key,JSON.stringify(rec));
            fixture.identity={directory:'/wrong',submittedAt:rec.attemptAt};
        },sid,reply.path);
        await click('#jobRestarts');await seen(line('candidate'));
        await edit(line('candidate'),'17013');await click(line('verify'));
        await wait('blocked restart identity','document.querySelector("[data-rs=restart-link-status]")?.textContent.includes("目录")');
        assert.ok(await disabled(line('link')));
        await call(path=>fixture.identity.directory=path,reply.path);
        await click(line('verify'));await seen(line('link')+':enabled');
        await edit(line('candidate'),'17014');assert.ok(await disabled(line('link')));
        await edit(line('candidate'),'17013');await click(line('verify'));await seen(line('link')+':enabled');
        await click(line('link'));await seen(line('watch'));
        await click(line('watch'));await seen(line('watch')+':disabled');
        assert.equal(await cdp.eval('fixture.watched[0].id'),'17013');
        assert.equal((await calls()).length,5,'receipt recovery and watch never resubmit');
        await dismiss(records);
        await cdp.eval('fixture.historical="partial"');
        await click('#historyJobs');await seen('#jobsResult button');await click('#jobsResult button');
        await seen('#jobActions [data-rs=history-folder]');
        assert.match(await text('#jobSnapshot'),/sacct/);assert.match(await text('#jobGrouped'),/TIMEOUT.*0:15.*TimeLimit/);
        assert.equal(await cdp.eval('document.querySelectorAll("#jobActions button").length'),1);
        assert.equal(await cdp.eval('document.querySelector("#jobProgress").childElementCount'),0);
        await click('#closeSheet');await gone('#jobActions');
        await cdp.eval('fixture.historical="full"');
        await click('#jobsResult button');await seen('#jobActions [data-rs=history-output]');
        assert.equal(await cdp.eval('document.querySelectorAll("#jobActions button").length'),2);
        await click('#closeSheet');await gone('#jobActions');
        assert.equal((await calls()).length,5);
        assert.equal(await cdp.eval('fixture.reads.filter(c=>c.action==="watchJob").length'),1);
        await cdp.eval('fixture.restoreFetch()');
    }

    await wait('no remaining workers','fixture.activeWorkers===0');
    assert.equal(await snapshot(),before,'original local case remains byte-identical');
    assert.deepEqual(f.calls.slice(initial).filter(c=>c.args?.server || /^structure/.test(c.action)),[]);
    assert.deepEqual(f.unexpected,[]);
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS research extension: '+(active || 'XRD, COD, Hall settings, reaction energy, restart')+'; synthetic data only, no remote calls or source changes.');
};
