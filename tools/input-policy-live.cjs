'use strict';
// Each engine uses its real input generator with a synthetic Si cell. No file or network access.
module.exports=async({lang,exec,field,fit,settle,screenshot,assert})=>{
    const scope={cp2k:'dialog.cp2k-builder',lammps:'dialog.sc-lammps',vasp:'dialog.sc-vasp'};
    const prop=(selector,key)=>exec((s,k)=>document.querySelector(s)[k],selector,key);
    const activate=async selector=>{
        await exec(s=>{
            const n=document.querySelector(s);
            if(!n||n.disabled)throw Error('Cannot activate '+s);
            n.click();
        },selector);
        await settle();
    };
    const lock=k=>activate('[data-parameter-lock='+k+']');
    const source=k=>exec(k=>document.querySelector('[data-parameter-source='+k+']').dataset.origin,k);
    const change=async(k,v)=>{await field(k,v);await settle();};
    for(const locale of ['zh-CN','en']){
        await lang(locale);
        for(const engine of ['lammps','vasp','cp2k']){
            await exec(async e=>{
                const frame={cell:[[12,0,0],[0,12,0],[0,0,12]],origin:[0,0,0],units:'angstrom',pbc:[true,true,true],
                    atoms:[[1,1,1],[4,5,6]].map(position=>({element:'Si',position,mass:28.085}))};
                const args={doc:document,api:{archive:async()=>({cancelled:true})},frame,source:'sample.xyz'};
                if(e==='lammps'){
                    const {showLammpsProject}=await import('/structure/lammps-project-view.mjs');
                    showLammpsProject({...args,initialInput:{job:'npt',steps:250}});
                }else if(e==='vasp'){
                    const {showVaspProject}=await import('/structure/vasp-project-view.mjs');
                    showVaspProject({...args,initialInput:{job:'nvt',nsw:127}});
                }else{
                    const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
                    openCp2kBuilder({parent:document.querySelector('#app'),frame,sourceName:'sample',initialInput:{run:'MD',steps:837},save:async()=>{}});
                }
            },engine);
            await settle();
            const area='[data-parameter-policy='+engine+']';
            assert.equal(await prop(area,'open'),false);
            await activate(area+' > summary');
            const range='[data-output-estimate='+engine+']';
            const budget='[data-output-budget='+engine+']';
            assert.match(await prop(range,'textContent'),/(?:B|KiB|MiB)/);
            await activate(budget+' > summary');
            const before=await prop(range,'textContent');
            if(engine==='lammps'){
                await change('lg-dump',2);
                assert.notEqual(await prop(range,'textContent'),before);
                assert.match(await prop(budget,'textContent'),/126/);
                await change('lg-dump','');
                assert.equal(await prop(range,'textContent'),'');
                assert.equal(await prop(budget,'hidden'),true);
                await change('lg-dump',2);
                const sel=k=>'[data-rs=lg-'+k+']';
                assert.equal(await source('steps'),'import');
                await change('lg-dt','.002');await change('lg-tdamp','.37');
                assert.equal(await source('tdamp'),'manual');
                await lock('tdamp');await activate(sel('retime'));
                assert.equal(await prop(sel('tdamp'),'readOnly'),true);
                assert.equal(await prop(sel('tdamp'),'valueAsNumber'),.37);
                assert.equal(await source('pdamp'),'damping');
                assert.match(await prop(sel('preview'),'value'),/fix .+ npt temp .+ 0\.37 /);
                await change('lg-units','real');
                assert.equal(await prop(sel('tdamp'),'readOnly'),false);
                await change('lg-tdamp','87');
                await change('lg-units','metal');
                assert.equal(await prop(sel('tdamp'),'valueAsNumber'),.37);
                assert.equal(await prop(sel('tdamp'),'readOnly'),true);
                await activate(sel('reset'));
                assert.equal(await prop(sel('tdamp'),'valueAsNumber'),.37);
                await lock('tdamp');await activate(sel('retime'));
                assert.equal(await source('tdamp'),'damping');
                const hidden=k=>exec(key=>document.querySelector('[data-parameter-lock='+key+']').closest('.ip-field').hidden,k);
                assert.ok(await hidden('pressureY'));
                await change('lg-pressureMode','xyz');
                await change('lg-pressureY','17');await lock('pressureY');
                assert.equal(await source('pressureY'),'manual');
                assert.ok(await hidden('endPressureY'));
                await change('lg-pressureRamp',true);await change('lg-endPressureY','25');
                await change('lg-seed',876543);await lock('seed');
                const input=await prop(sel('preview'),'value');
                assert.match(input,/\by 17 25 /);assert.match(input,/velocity all create [^\n]* 876543 /);
                await change('lg-units','real');
                assert.equal(await prop(sel('pressureY'),'readOnly'),false);
                assert.equal(await prop(sel('seed'),'readOnly'),true);
                await change('lg-units','metal');await activate(sel('reset'));
                assert.ok(await hidden('pressureY'));assert.equal(await prop(sel('seed'),'valueAsNumber'),876543);
                await change('lg-pressureMode','xyz');
                assert.equal(await prop(sel('pressureY'),'valueAsNumber'),17);
                assert.equal(await prop(sel('pressureY'),'readOnly'),true);
                await lock('pressureY');await lock('seed');
                await change('lg-job','nve');
                assert.ok(await hidden('pressure'));assert.ok(await hidden('endPressureY'));
                assert.ok(await hidden('langevinDamp'));
                await change('lg-langevin',true);await change('lg-langevinDamp','.45');
                await change('lg-restart',0);
                assert.equal(await source('langevinDamp'),'manual');assert.ok(await hidden('langevinContinueSeed'));
                await change('lg-restart',100);assert.ok(!await hidden('langevinContinueSeed'));
                await change('lg-langevin',false);assert.ok(await hidden('langevinSeed'));
            }else if(engine==='vasp'){
                const sel=k=>'[data-rs=vg-'+k+']';
                assert.equal(await source('nsw'),'import');
                assert.match(await prop(budget,'textContent'),/XDATCAR.*127/);
                await change('vg-ediff','0.000004');await change('vg-nsw',257);
                await lock('nsw');
                await change('vg-job','static');
                assert.equal(await prop(range,'hidden'),true);
                assert.equal(await source('ediff'),'default');
                await change('vg-job','nvt');assert.equal(await source('ediff'),'manual');
                await activate(sel('reset'));
                assert.equal(await prop(sel('nsw'),'valueAsNumber'),257);
                assert.equal(await prop(sel('nsw'),'readOnly'),true);
                assert.match(await prop(sel('preview'),'value'),/NSW\s*=\s*257\b/);
                await lock('nsw');await activate(sel('reset'));
                assert.notEqual(await prop(sel('nsw'),'valueAsNumber'),257);
            }else{
                assert.equal(await source('steps'),'import');
                assert.match(await prop(budget,'textContent'),/TRAJECTORY/);
                await exec(()=>{
                    const c=document.querySelector('[data-cp2k-field=cutoff]');
                    c.value='701';c.dispatchEvent(new Event('input',{bubbles:true}));
                });
                await settle();
                await lock('cutoff');await activate('[data-cp2k-action=apply-grid]');
                assert.equal(await source('cutoff'),'manual');
                assert.match(await prop('.cp2k-builder-preview','value'),/\bCUTOFF\s+(?:\[Ry\]\s*)?701/i);
                assert.equal(await source('relativeCutoff'),'grid');
                await lock('cutoff');await activate('[data-cp2k-action=apply-grid]');
                assert.equal(await source('cutoff'),'grid');
            }
            assert.equal(await prop(range,'hidden'),false);
            const k=engine==='vasp'?'encut':'steps';
            await lock(k);
            const origin=await source(k),estimate=await prop(range,'textContent');
            const lockBox='[data-parameter-lock='+k+']',other=locale==='en'?'zh-CN':'en';
            await lang(other);
            assert.match(await prop(area+' > summary','textContent'),other==='en'?/Parameter sources.*1 locked.*Listed text/:/参数来源.*1 处锁定.*所列文本/,engine+' live language change');
            assert.match(await prop(budget+' > summary','textContent'),other==='en'?/Output estimates/:/估算明细/);
            assert.match(await prop(lockBox,'ariaLabel'),other==='en'?/^Lock /:/^锁定 /);
            assert.equal(await prop(area,'open'),true);
            assert.equal(await prop(budget,'open'),true);
            assert.equal(await prop(lockBox,'checked'),true);
            assert.equal(await source(k),origin);
            await lang(locale);
            assert.equal(await prop(range,'textContent'),estimate);
            assert.equal(await prop(lockBox,'checked'),true);
            await exec(k=>{
                const c=document.querySelector('[data-parameter-lock='+k+']');
                c.scrollIntoView({block:'center'});c.focus({preventScroll:true});
            },k);
            await settle();await screenshot('30-policy-'+engine+'-'+locale,scope[engine],true);
            await fit(scope[engine],[[1360,850,1],[390,740,1],[320,640,1]]);
            await exec(s=>document.querySelector(s).close(),scope[engine]);await settle();
        }
    }
};
