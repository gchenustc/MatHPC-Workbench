'use strict';

// Use the actual DAT writers, a disposable local folder and the desktop's
// numeric-table entry. Only the last save target is replaced for ZIP readback.
module.exports=async function engineTables({assert,click,open,wait,demo,fs,path,exec,lang,press,field,seen,no,cdp}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const read=(key,prop='value')=>exec((k,p)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')[p],key,prop);
    const ready=()=>wait('analysis DAT preview','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio img").hidden && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
    const close=async()=>{await tap('close');await no(root);};
    const local=async(name,text)=>{
        await fs.writeFile(path.join(demo,name),text);
        await click('#localFolder');await seen('.local-name[title="'+name+'"]');
        await exec(filename=>{
            const picker=document.querySelector('.local-name[title="'+filename+'"]').closest('.local-row').querySelector('select');
            picker.value='table';picker.dispatchEvent(new Event('change',{bubbles:true}));
        },name);
        await open(name);await ready();
        assert.equal(await fs.readFile(path.join(demo,name),'utf8'),text);
    };
    const samples=await exec(async()=>{
        const {cp2kDat,foundCurves}=await import('/structure/cp2k-series.mjs');
        const {Groups,outcarDat,getAxis,scfDat}=await import('/structure/vasp-output-series.mjs');
        const {exportLammpsDat}=await import('/structure/lammps-thermo.mjs');
        const rows=[1,2,3,4].map(step=>({step,time:step/2,temperature:270+step*15,potential:-step*2,scfOK:true}));
        const cp=cp2kDat(rows,foundCurves(rows).flatMap(g=>g.curves),{segment:1,mode:'运行主序列',sources:['private-file.inp']});
        const md=outcarDat(rows,getAxis({kind:'md',settings:{POTIM:2.5}},'ps',1),
            [{key:'temperature',unit:'K',value:r=>r.temperature}]);
        const scf=scfDat(rows.map(r=>({iteration:r.step,energy:r.potential})),8);
        const speeds=rows.map(r=>({...r,maxSpeed:5,velocityUnit:r.step===2?'nm/ps':'m/s',velocityUnitSource:'header'}));
        const cols=[{key:'maxSpeed',unit:'see velocity_unit'}];
        const speed=curves=>cp2kDat(speeds,curves,{mode:'MD',segment:1});
        const all=Object.values(Groups).flatMap(([,unit,items])=>items.map(([key])=>({key,unit,value:r=>key==='temperature'?r.temperature:r.potential})));
        const wide=outcarDat(rows,getAxis({kind:'md',settings:{POTIM:2.5}},'ps',1),all);
        const full=rows.map(r=>({...r,kinetic:1,pressure:2,temperatureAverage:300,temperature:r.temperature,
            potentialAverage:-2,energyChange:-.02,volume:20,scfSteps:8,ordinal:r.step}));
        const cpWide=cp2kDat(full,foundCurves(full).flatMap(g=>g.curves),{mode:'MD',segment:1});
        const columns=[{name:'Step',unit:'step'},{name:'Temp',unit:'K'},{name:'Press',unit:'atm'},
            {name:'v_"left, right"',unit:'kcal/mol/atom'},{name:'break_before',unit:'unknown'},
            ...Array.from({length:27},(_,i)=>({name:'v_private_'+i}))];
        const thermo=exportLammpsDat({id:1,kind:'table',units:'real',columns,
            rows:[2,4,0,2].map((step,i)=>({line:50+i,values:[step,300+i,i===1?null:2*i,i-4,100+i,...Array(27).fill(50)]}))},
            undefined,{sourceName:'private-log-file'});
        const repeats=exportLammpsDat({id:2,kind:'table',
            columns:[columns[0],columns[1],columns[1],...Array.from({length:10},(_,i)=>({name:'v_'+'A'.repeat(181)+'_end_'+i,unit:'bar'}))],
            rows:[0,1,2].map(i=>({line:i+2,values:[i,300+i,400+i,...Array.from({length:10},(_,j)=>i+j)]}))});
        return {cp,md,scf,wide,cpWide,thermo,repeats,conflict:speed(cols),mixed:speed([...cols,{key:'temperature',unit:'K'}])};
    });
    for(const language of ['zh-CN','en']){
        await lang(language);
        await local('cp-trace-'+language+'.dat',samples.cp);
        assert.equal(await read('xLabel'),'time (fs)');assert.equal(await read('yLabel'),'potential (Ha)');
        assert.match(await read('table-columns','textContent'),/CP2K/);
        assert.doesNotMatch(await read('table-columns','textContent'),/运行主序列|private-file|\bmode\b/);
        await click(root+' [data-rs=table-columns] summary');
        await set('table-axis','2');assert.equal(await read('xLabel'),'step');
        await set('table-axis','3');assert.equal(await read('xLabel'),'time (fs)');
        await exec(()=>document.querySelectorAll('.rs-studio [data-rs=series-visible]').forEach((n,i)=>{if(i<2)n.click();}));
        assert.equal(await read('yLabel'),'temperature (K)');
        await tap('reset-plot');assert.equal(await read('yLabel'),'potential (Ha)');
        await close();
        await local('vasp-trace-'+language+'.dat',samples.md);
        assert.equal(await read('series-name'),'temperature (K)');
        assert.equal(await read('xLabel'),'time (ps)');assert.equal(await read('table-axis'),'0');
        await close();
        await local('vasp-scf-'+language+'.dat',samples.scf);
        assert.equal(await read('table-axis'),'1');assert.equal(await read('xLabel'),'scf_iteration');
        assert.equal(await read('yLabel'),'energy (eV)');await close();
        await local('vasp-summary-'+language+'.dat',samples.wide);
        const picker='.rs-plot-select',select=async()=>{await tap('table-choose');await seen(picker);};
        const visible=()=>exec(()=>[...document.querySelectorAll('.rs-pick-item:not([hidden]) .rs-pick-label')].map(n=>n.textContent));
        const actualColumns=()=>exec(()=>[...document.querySelectorAll('.rs-studio [data-rs=series-name]')].map(n=>n.value));
        assert.deepEqual(await actualColumns(),['TOTEN (eV)']);
        await select();assert.equal(await exec(()=>document.activeElement.dataset.rs),'pick-search');
        assert((await visible()).length>25);
        await tap('pick-clear');assert(await read('pick-apply','disabled'));
        await set('pick-search','not-present');assert.deepEqual(await visible(),[]);
        await press('close',picker);await no(picker);assert.deepEqual(await actualColumns(),['TOTEN (eV)']);
        await select();await tap('pick-clear');await set('pick-search','temperature_K');
        assert((await visible()).includes(language==='en'?'temperature':'瞬时温度'));
        await exec(()=>[...document.querySelectorAll('.rs-pick-item:not([hidden])')].find(n=>n.title==='temperature_K').click());
        await tap('pick-apply');await no(picker);await ready();assert.deepEqual(await actualColumns(),['temperature (K)']);
        assert.equal(await read('yLabel'),'temperature (K)');
        await set('series-color','#106799');await set('series-name','Measured T');
        await click(root+' [data-rs=table-columns] summary');await set('table-axis','1');
        assert.equal(await read('xLabel'),'ionic_step');assert.deepEqual(await actualColumns(),['Measured T']);
        await select();
        await exec(()=>document.querySelector('.rs-pick-item[title="TOTEN_eV"]').click());
        assert.match(await read('pick-note','textContent'),language==='en'?/Different units/:/单位不同/);
        await tap('pick-apply');await no(picker);assert.deepEqual(await actualColumns(),['TOTEN (eV)','Measured T']);
        const index=await exec(()=>[...document.querySelector('[data-rs=table-axis]').options].find(o=>o.title==='temperature_K').value);
        await set('table-axis',index);assert.deepEqual(await actualColumns(),['TOTEN (eV)']);
        await set('table-axis','1');assert.deepEqual(await actualColumns(),['TOTEN (eV)','Measured T']);
        assert.deepEqual(await exec(()=>Array.from(document.querySelectorAll('.rs-studio [data-rs=series-visible]'),n=>n.checked)),[true,true]);
        await select();await tap('pick-clear');
        const checks=await exec(()=>{
            const list=[...document.querySelectorAll('[data-rs=pick-column]')];
            list.slice(0,25).forEach(node=>node.click());
            return [list.filter(n=>n.checked).length,list[24].disabled];
        });
        assert.deepEqual(checks,[24,true]);await press('close',picker);await no(picker);
        await select();await exec(()=>document.querySelector('.rs-pick-item[title="TOTEN_eV"]').click());
        await tap('pick-apply');await no(picker);assert.equal(await read('series-color'),'#106799');
        await set('table-axis',index);assert.deepEqual(await actualColumns(),['ionic_step']);
        assert.equal(await read('xLabel'),'temperature (K)');
        await set('table-axis','1');assert.equal(await read('series-name'),'Measured T');
        await tap('reset-plot');assert.deepEqual(await actualColumns(),['TOTEN (eV)']);
        await tap('open-errors');await set('error-kind','fixed');await set('error-amount',.1);await tap('error-apply');
        assert(await read('table-choose','disabled'));await tap('error-clear');assert(!await read('table-choose','disabled'));
        await close();
        await local('cp-summary-'+language+'.dat',samples.cpWide);
        assert.deepEqual(await actualColumns(),['potential (Ha)']);
        const originalX=await read('table-axis');
        const cpAxis=title=>exec(title=>[...document.querySelector('.rs-studio [data-rs=table-axis]').options]
            .find(o=>o.title===title).value,title);
        await set('table-axis',await cpAxis('potential [Ha]'));
        assert.deepEqual(await actualColumns(),['time (fs)']);
        await set('table-axis',await cpAxis('temperature [K]'));
        assert.deepEqual(await actualColumns(),['potential (Ha)']);
        await set('table-axis',originalX);
        await ready();assert.deepEqual(await actualColumns(),['potential (Ha)']);
        await select();await set('pick-search',language==='en'?'temperature':'温度');
        assert.equal((await visible()).length,2);await press('close',picker);await no(picker);
        await set('units',true);
        const importSummary=async()=>{
            await exec(text=>{
                const f=document.querySelector('.rs-studio [data-rs=import-file]'),dt=new DataTransfer();
                dt.items.add(new File([text],'overlay.dat'));f.files=dt.files;f.dispatchEvent(new Event('change'));
            },samples.cpWide);
            await seen(picker);
        };
        await importSummary();await press('close',picker);await no(picker);
        assert.deepEqual(await actualColumns(),['potential (Ha)']);assert(!await read('import','disabled'));
        await importSummary();await tap('pick-clear');
        await exec(()=>document.querySelector('.rs-pick-item[title="potentialAverage [Ha]"]').click());
        await tap('pick-apply');await no(picker);await ready();
        assert.deepEqual(await actualColumns(),['potential (Ha)','potentialAverage (Ha)']);
        assert(await read('table-choose','disabled'));
        await tap('reset-plot');assert.deepEqual(await actualColumns(),['potential (Ha)']);
        assert(!await read('table-choose','disabled'));
        await close();
        await local('thermo-'+language+'.dat',samples.thermo);
        assert.equal(await read('xLabel'),'Step');
        assert.deepEqual(await actualColumns(),['Temp (K)']);
        await select();
        assert.doesNotMatch(await read('pick-note','textContent'),/压力核对|Pressure check/);
        const checked=()=>exec(()=>[...document.querySelectorAll('.rs-pick-item input:checked')].map(c=>c.parentElement.title));
        const esc=async()=>{
            for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        };
        assert(await read('pick-matches','hidden'));
        await set('pick-search','v_private_');
        assert.equal((await visible()).length,27);
        assert(await read('pick-matches','disabled'));
        assert.match(await read('pick-note','textContent'),/27.*23/);
        assert.deepEqual(await checked(),['Temp']);
        await set('pick-search','v_private_2');
        assert.equal((await visible()).length,8);
        await tap('pick-matches');
        assert.equal((await checked()).length,9);
        await tap('pick-chosen');
        assert.equal(await read('pick-chosen','ariaPressed'),'true');
        assert.equal((await visible()).length,9);
        assert((await visible()).includes('Temp'));
        assert(await read('pick-matches','hidden'));
        assert(await read('pick-search','disabled'));
        await exec(()=>document.querySelector('.rs-pick-item[title="v_private_2"] input').click());
        assert.equal((await visible()).length,8);
        assert.equal(await exec(()=>document.activeElement.closest('label')?.title),'v_private_20');
        await esc();assert.equal(await read('pick-search'),'v_private_2');
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'pick-search');
        await tap('pick-matches');assert.equal((await checked()).length,9);
        await tap('pick-matches');assert.deepEqual(await checked(),['Temp']);
        await set('pick-search','not-found');
        assert(await read('pick-matches','disabled'));
        await tap('pick-chosen');assert.deepEqual(await visible(),['Temp']);
        await exec(()=>document.querySelector('.rs-pick-item[title="Temp"] input').click());
        assert.equal(await read('pick-search'),'not-found');
        assert(await read('pick-apply','disabled'));
        assert.equal(await exec(()=>document.activeElement.dataset.rs),'pick-search');
        await esc();assert.equal(await read('pick-search'),'');
        await esc();await no(picker);assert.deepEqual(await actualColumns(),['Temp (K)']);
        await select();
        await set('pick-search','v_private_2');
        await tap('pick-matches');await tap('pick-chosen');await tap('pick-clear');
        assert.equal(await read('pick-search'),'v_private_2');
        assert.deepEqual(await checked(),[]);
        assert.equal((await visible()).length,8);
        assert(await read('pick-chosen','disabled'));
        await tap('pick-matches');await tap('pick-apply');await no(picker);await ready();
        assert.deepEqual(await actualColumns(),['v_private_2',...Array.from({length:7},(_,i)=>'v_private_'+(20+i))]);
        await tap('reset-plot');await ready();assert.deepEqual(await actualColumns(),['Temp (K)']);
        await select();
        await set('pick-search',language==='en'?'pressure':'压力');
        assert.deepEqual(await visible(),['Press']);
        await tap('pick-clear');
        const chooseOnlyMatch=()=>exec(()=>document.querySelector('.rs-pick-item:not([hidden]) input').click());
        await chooseOnlyMatch();
        await set('pick-search','kcal/mol');
        assert.deepEqual(await visible(),['v_"left, right"']);
        await chooseOnlyMatch();
        assert.match(await read('pick-note','textContent'),language==='en'?/Different units/:/单位不同/);
        await tap('pick-apply');await no(picker);await ready();
        const pair=['Press (atm)','v_"left, right" (kcal/mol/atom)'];
        assert.deepEqual(await actualColumns(),pair);
        await set('table-axis','3');assert.equal(await read('xLabel'),'Temp (K)');
        await set('table-axis','2');assert.deepEqual(await actualColumns(),pair);
        await select();await set('pick-search','break_before');assert.deepEqual(await visible(),['break_before']);
        await press('close',picker);await no(picker);assert.deepEqual(await actualColumns(),pair);
        await close();
        await local('repeated-'+language+'.dat',samples.repeats);
        assert.deepEqual(await actualColumns(),['#4 · Temp (K)']);
        await select();await set('pick-search','#5');
        assert.deepEqual(await visible(),['Temp']);
        await tap('pick-matches');await set('pick-search','_end_8');
        const found=await visible();
        assert.equal(found.length,1);assert.match(found[0],/^v_A+…A+_end_8$/);
        await tap('pick-matches');await set('pick-search','#1');
        assert.equal((await visible()).length,1);
        await tap('pick-apply');await no(picker);await ready();
        const picked=await actualColumns();
        assert.deepEqual(picked.slice(0,2),['#4 · Temp (K)','#5 · Temp (K)']);
        assert.match(picked[2],/^#14 · v_A+…A+_end_8 \(bar\)$/);
        await set('table-axis','4');assert.equal(await read('xLabel'),'#5 · Temp (K)');
        await set('table-axis','2');assert.deepEqual(await actualColumns(),picked);
        await close();
        const issue=await exec(async({conflict,mixed})=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            let error='';
            try{showNumericTable(document,'speed.dat',{text:conflict},()=>{});}catch(e){error=e.message;}
            showNumericTable(document,'segments.dat',{text:mixed},()=>{});
            return error;
        },samples);
        assert.match(issue,language==='en'?/Conflicting speed units/:/速度单位冲突/);
        await ready();assert.equal(await read('series-name'),'temperature (K)');
        assert.match(await read('table-speed-warning','textContent'),language==='en'?/Speed columns skipped/:/跳过速率列/);
        await close();
    }
    await exec(async text=>{
        const {showNumericTable}=await import('/structure/figure-studio.mjs');
        window.engineSaved=null;
        showNumericTable(document,'trace.dat',{text},result=>{window.engineSaved=result;});
    },samples.cp);
    await ready();await set('format','zip');await tap('save-figure');
    await wait('analysis DAT archive','!!window.engineSaved?.blob');await close();
    const actual=await exec(async()=>{
        const {readPlotArchive}=await import('/structure/plot-package.mjs');
        const bytes=await window.engineSaved.blob.arrayBuffer();
        const {model}=await readPlotArchive(bytes);
        delete window.engineSaved;
        const [c]=model.curves;
        return [model.curves.length,c.unit,c.xUnit,Array.from(c.x),Array.from(c.y),new TextDecoder().decode(bytes).includes('private-file')];
    });
    assert.deepEqual(actual,[1,'Ha','fs',[.5,1,1.5,2],[-2,-4,-6,-8],false]);
    await exec(async text=>{
        const {showNumericTable}=await import('/structure/figure-studio.mjs');
        window.engineSaved=null;
        showNumericTable(document,'thermo.dat',{text},result=>{window.engineSaved=result;});
    },samples.thermo);
    await ready();await tap('table-choose');await seen('.rs-plot-select');
    await tap('pick-clear');await exec(()=>document.querySelector('.rs-pick-item[title="Press"]').click());
    await tap('pick-apply');await no('.rs-plot-select');await ready();await set('format','zip');await tap('save-figure');
    await wait('thermo DAT archive','!!window.engineSaved?.blob');await close();
    const thermo=await exec(async()=>{
        const {readPlotArchive}=await import('/structure/plot-package.mjs');
        const bytes=await window.engineSaved.blob.arrayBuffer();
        const {model}=await readPlotArchive(bytes);
        delete window.engineSaved;
        const [c]=model.curves;
        return [model.curves.length,c.unit,c.xUnit,[...c.x],[...c.y].map(v=>Number.isNaN(v)?'missing':v),[...c.gaps],
            /v_private_|private-log-file/.test(new TextDecoder().decode(bytes))];
    });
    assert.deepEqual(thermo,[1,'atm','step',[2,4,0,2],[0,'missing',4,6],[0,0,1,0],false]);
    console.log('PASS LAMMPS thermo wide DAT, unit groups, literal names, axis changes, missing data, clock restart and checked-only ZIP');
    console.log('PASS review selected series, exact column lookup, repeated headings, long names, filter recovery and bulk selection');
    console.log('PASS CP2K and VASP writer to local DAT, wide columns, search, cancel, overlay, axes, units, conflicts, bilingual labels and checked-only ZIP');
};
