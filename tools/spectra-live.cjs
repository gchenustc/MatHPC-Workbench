'use strict';
const fx=require('./spectra-fixtures.cjs');
const checkPlotUnits=require('./check-plot-units.cjs');
const {fromAnalysis}=checkPlotUnits;
const {gzipSync}=require('node:zlib');
module.exports=async function testSpectra(ctx){
    const {fs,path,demo,assert,click,clickText,open,cdp,lang,field,press,seen,settle,exec,screenshot,fit,wait,no,f,sid}=ctx;
    const inputs={...fx.files,'thermal_properties.yaml-1':fx.thermal.replace('10.0','10.1'),
        'POSCAR.wrong':fx.atoms.replace('0.5 0 0','0.4 0 0'),'bad.lobster':'not a spectrum',
        'band.yaml':require('./phonon-fixtures.cjs').data(),'ICOHPLIST.lobster.gz':gzipSync(fx.list)};
    const native=process.env.RDT_FLOWS_ONLY==='materials';
    if(!native){
        inputs['TDOS_B.dat']='#Energy DOS-UP DOS-DW\n-4 1 -8\n0 2 -6\n4 3 -4\n';
        inputs['ITDOS.dat']='#Energy DOS\n-4 0\n0 2\n4 5\n';
        inputs['TDOS_NARROW.dat']='#Energy main weak signed\n-35.0000001 1 1e-17 -1\n-35.00000005 1 1e-17 0\n-35 1 1e-17 1\n';
    }
    if(!native)inputs['large-spectrum.dat.gz']=gzipSync(fx.largeCohp());
    if(native){
        const extra=require('./native-fixtures.cjs'),spring=await extra.springs();
        Object.assign(inputs,spring.files,extra.volumes(),extra.elastic,{'POSCAR.pr':extra.mono},extra.electrons||{},extra.wannier||{});
        for(const [j,bytes] of Object.values(spring.xml).entries()){
            const dir=path.join(demo,'disp-'+String(j+1).padStart(3,'0'));
            await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,'vasprun.xml'),bytes);
        }
    }
    const details=native&&process.env.RDT_ANALYSIS_DETAILS_ONLY==='1';
    if(details){
        inputs['POSCAR.skew']='skew\n1\n2 0 0\n1 2 0\n0 0 4\nSi\n1\nDirect\n0 0 0\n';
        inputs['EIGENVAL.partial']=inputs.EIGENVAL.replace('1 -2 -1.8 1 1','1 -2 -1.8 .75 .75')
            .replace('2 1.1 1.4 0 0','2 1.1 1.4 .25 .25');
    }
    for(const [name,data] of Object.entries(inputs))await fs.writeFile(path.join(demo,name),data);
    await click('#localFolder');await seen('.local-name[title="ICOHPLIST.lobster"]');
    const root='.sp-dialog';
    const inspect=(sel='.sp-dialog')=>exec(s=>document.querySelector(s)?.innerText,sel);
    const value=k=>exec(k=>document.querySelector('[data-rs="'+k+'"]').value,k);
    const ready=async (key='co-plot')=>{
        await seen(root);
        try{
            await wait('finished '+key,'document.querySelector("[data-rs=sp-status].rs-problem") || document.querySelector("[data-rs='+key+']")?.getBoundingClientRect().width>0 && !document.querySelector("[data-rs=sp-save]").disabled',10000);
            assert.equal(await exec(()=>document.querySelector('[data-rs=sp-status].rs-problem')?.innerText||''),'');
            await settle();
        }catch(e){console.error((await inspect()||'').slice(0,950));throw e;}
    };
    const close=async()=>{await press('close',root);await no(root);};
    const save=async (key,expected)=>{
        if(key)await field('sp-format',key);
        const n=await exec(()=>window.fixture.saves.length);
        await press('sp-save');
        await wait('local DAT saved','window.fixture.saves.length>'+n);
        const dat=await exec(()=>window.fixture.saves.at(-1).text);
        assert.match(dat,expected);
        return dat;
    };
    const compact=async name=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width:960,height:700,deviceScaleFactor:1,mobile:false});
        try{await settle();await screenshot(name,root);}
        finally{await cdp.send('Emulation.clearDeviceMetricsOverride');await settle();}
    };
    if(details)return require('./analysis-details-live.cjs')({...ctx,ready,close,inspect,inputs,save,value});
    if(native)return require('./native-compute-live.cjs')({...ctx,ready,close,inspect,compact,inputs,save,value});
    await require('./spectra-reference-live.cjs')(ctx,{ready,close,save});
    await open('COHPCAR.lobster');await ready();await seen('[data-rs=sp-canvas]');
    await press('co-pin');await press('co-bond-17');
    assert.match(await inspect('[data-rs=co-selection]'),/-1, 0, 0/);
    await field('co-spin','both');
    await fit(root);await screenshot('cohp-zh',root,true);await compact('cohp-compact');
    await save('cohp-curves',/E relative to EF/);
    const co=await fromAnalysis(ctx,'eV','',{references:true});
    assert.deepEqual(co[0][2],{file:'COHPCAR.lobster',axis:'x',mode:'relative',shift:0,headerEF:2.2});
    await field('co-quantity','integral');await fromAnalysis(ctx,'eV','eV');
    await field('co-quantity','minus');
    await press('co-batch');await ready('co-group-plot');await fit(root);
    assert.match(await inspect('[data-rs=co-stat]'),/独立周期键 3/);
    await screenshot('cohp-groups-zh',root);await compact('cohp-groups-small');
    await press('co-ranks');await fit(root);await compact('cohp-rank-small');
    await press('co-rank-17');await seen('[data-rs=co-rank-17][aria-pressed=true]');
    assert.match(await inspect('[data-rs=co-selection]'),/-1, 0, 0/);
    const sum=await save('cohp-batch-spectra',/normalization = sum/);
    await field('co-reduce','mean');const mean=await save('cohp-batch-spectra',/normalization = mean/);
    const y=data=>Number(data.split('\n').find(v=>v.startsWith('-1\t')).split('\t')[1]);
    assert.ok(Math.abs(y(sum)-3*y(mean))<1e-12);
    const settings=async()=>{if(!await exec(()=>document.querySelector('[data-rs=co-settings]').open))await click('[data-rs=co-settings]>summary');};
    await press('co-bins');await ready('co-bin-table');await save('cohp-bins',/mean_net_eV/);
    await field('co-bin-by','element');assert.equal(await exec(()=>document.querySelectorAll('[data-rs=co-bin-table] tbody tr').length),1);
    await field('co-bin-by','both');await field('co-bin-width',0);await seen('[data-rs=co-bin-status].rs-problem');
    assert.equal(await exec(()=>document.querySelector('[data-rs=sp-save]').hidden),true);
    await field('co-bin-width',.25);await ready('co-bin-table');
    await press('co-spectra');await settings();
    await field('co-end',.35);assert.equal(await exec(()=>document.querySelector('[data-rs=sp-save]').hidden),true);
    await press('co-run');await ready('co-group-plot');await settings();await field('co-channel','down');await ready('co-group-plot');
    await press('co-ranks');
    await field('co-rank-sort','share');
    await save('cohp-batch-ranking',/0.35 .*spin down/);await save('cohp-batch-summary',/combined_spectrum/);
    await press('co-spectra');await settings();
    await field('co-max',1.8);await press('co-run');await ready('co-group-plot');
    assert.match(await inspect('[data-rs=co-stat]'),/独立周期键 2/);
    await settings();
    await field('co-start',-9);await press('co-run');await seen('[data-rs=co-stat].rs-problem');
    await press('co-ef');await ready('co-group-plot');
    await field('co-max','');await press('co-single');await ready('co-plot');
    assert.equal((await save('cohp-bonds',/Raw signed/)).split('\n').filter(x=>/^\d/.test(x)).length,3);
    await field('co-sites','1');await field('co-max',1.8);await press('co-apply');
    assert.equal(await exec(()=>document.querySelectorAll('[data-rs=co-table] tbody tr').length),2);
    await press('co-ab');await ready('co-group-plot');await seen('[data-rs=co-ab-areas]');await fit(root);
    const groups=async(a,b)=>{
        await settings();await press('co-a-clear');await press('co-b-clear');
        await field('co-a-ids',a);await field('co-b-ids',b);await press('co-run');
    };
    await compact('cohp-ab-small');
    await save('cohp-ab-summary',/A = 2, B = 1/);
    await press('co-bins');await field('co-bin-view','paired');await ready('co-bin-paired');
    const unmatched=await save('cohp-ab-paired',/mean_diff_eV/);
    assert.ok(unmatched.split('\n').filter(s=>s.startsWith('N')).every(s=>s.split('\t')[10]==='NaN'));
    await field('co-bin-view','table');await press('co-spectra');
    await press('co-target-b');assert.match(await inspect('[data-rs=co-selection]'),/\bB\b/);
    // Pick the centre of the bluest column of the synthetic N atoms. Editing
    // the membership must keep a pickable scene but hide stale exports.
    await settings();await press('co-a-clear');await press('co-b-clear');await settle();
    const pickSite=async()=>{
        const {x,y}=await exec(()=>{
            const c=document.querySelector('[data-rs=sp-canvas]'),box=c.getBoundingClientRect();
            const w=c.width,h=c.height,p=c.getContext('2d').getImageData(0,0,w,h).data;
            let best=0,x=0,y=0;
            for(let i=Math.ceil(w*.25);i<w*.75;i++){
                let n=0,sy=0;
                for(let j=Math.ceil(h*.3);j<h*.7;j++){
                    const k=4*(w*j+i);
                    if(p[k+2]>110&&p[k+2]>p[k]*1.7&&p[k+2]>p[k+1]*1.4){n++;sy+=j;}
                }
                if(n>best){best=n;x=i;y=sy/n;}
            }
            if(!best)throw Error('No N sites visible');
            return {x:box.x+box.width*x/w,y:box.y+box.height*y/h};
        });
        await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
        await settle();
    };
    await pickSite();const firstSite=await value('co-a-atoms');assert.match(firstSite,/^[12]$/);
    await field('co-ab-target','B');await pickSite();
    assert.match(await value('co-b-atoms'),/^[12]$/);assert.equal(await value('co-a-atoms'),firstSite);
    assert.equal(await exec(()=>document.querySelector('[data-rs=sp-save]').hidden),true);
    await press('co-run');await ready('co-group-plot');await settings();await field('co-ab-target','A');
    await groups('11,20','17,20');await ready('co-group-plot');
    assert.match(await inspect('[data-rs=co-ab-note]'),/共同周期键 1/);
    await field('co-ab-method','independent');await field('co-ab-layer','diff');await field('co-display','raw');
    const diff=await save('cohp-ab-curves',/COHP_A-B/);
    const coGroups=await fromAnalysis(ctx,'eV','',{references:true});
    assert.deepEqual(coGroups[0][2],co[0][2]);
    await field('co-display','integral');await fromAnalysis(ctx,'eV','eV');
    await field('co-display','raw');
    assert.match(await save('cohp-ab-members',/source_match/),/20\tA\+B\tA\+B/);
    await press('co-ranks');await press('co-rank-20');await seen('[data-rs=co-rank-20][aria-pressed=true]');
    await settings();await press('co-ab-swap');await press('co-run');await ready('co-ranking');await press('co-spectra');
    const rev=await save('cohp-ab-curves',/COHP_A-B/);
    const delta=dat=>Number(dat.split('\n').find(s=>s.startsWith('-1\t')).split('\t')[3]);
    assert.ok(delta(diff)!==0&&delta(diff)===-delta(rev));
    await press('co-bins');await ready('co-bin-table');await field('co-bin-by','length');await field('co-bin-width',1.5);
    await fit(root);
    assert.equal((await save('cohp-ab-bins',/mean_net_eV/)).split('\n').filter(s=>/^[AB]\t/.test(s)).length,4);
    await press('co-bin-bond-1');assert.match(await inspect('[data-rs=co-selection]'),/-1, 0, 0/);
    await field('co-bin-view','paired');await ready('co-bin-paired');await press('co-bin-bond-B-1');
    assert.match(await inspect('[data-rs=co-selection]'),/#11/);await save('cohp-ab-paired',/anti_diff_pp/);
    await field('co-bin-view','mean');await ready('co-bin-chart');
    await fit(root);await compact('cohp-ab-chart-small');
    await exec(()=>{const c=document.querySelector('[data-rs=co-bin-chart]');c.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));});
    assert.match(await inspect('[data-rs=co-selection]'),/-1, 0, 0/);
    await fromAnalysis(ctx,'index','eV');
    for(const [mode,unit] of [['n','1'],['anti','%']]){
        await field('co-bin-view',mode);await ready('co-bin-chart');
        await fromAnalysis(ctx,'index',unit);
    }
    await field('co-bin-view','mean');await ready('co-bin-chart');
    await settings();await field('co-overlap','drop');await press('co-run');await ready('co-bin-chart');
    await save('cohp-ab-bins',/A = 1, B = 1/);
    await groups('11','11');await seen('[data-rs=co-stat].rs-problem');
    assert.equal(await exec(()=>document.querySelector('[data-rs=sp-save]').hidden),true);
    await field('co-overlap','keep');await press('co-run');await ready('co-bin-chart');
    assert.match(await inspect('[data-rs=co-ab-note]'),/两组相同/);
    await press('co-single');await ready();
    await click('.sp-source summary');await field('sp-file-geometry','POSCAR.wrong');await press('sp-read');await ready();
    assert.match(await inspect('[data-rs=sp-warning]'),/键长/);
    assert.equal(await exec(()=>document.querySelector('[data-rs=sp-canvas]')?.offsetWidth||0),0);
    await click('.sp-source summary');await field('sp-file-geometry','POSCAR');await field('sp-file-curve','');await press('sp-read');await ready();
    assert.equal(await value('sp-format'),'cohp-bonds');
    await press('sp-studio');await seen('.rs-studio');await settle();
    await checkPlotUnits(ctx,'Å','eV');
    await screenshot('cohp-scatter', '.rs-studio',true);await press('close','.rs-studio');await no('.rs-studio');
    await press('sp-thermal');await ready('th-plot');
    await field('th-temperature',437);await settle();assert.equal(await value('th-temperature'),'440');
    await field('th-basis','atom');await field('th-ev',true);
    await fromAnalysis(ctx,'K','eV/atom');
    await save('phonopy-thermal',/T_K/);await fit(root);
    await screenshot('thermal-zh',root,true);await compact('thermal-compact');
    await click('.sp-source summary');await field('sp-file-compare','thermal_properties.yaml-1');await press('sp-read');await ready('th-plot');
    assert.equal((await fromAnalysis(ctx,'K','kJ/mol')).length,2);
    await field('th-delta',true);await save('phonopy-combined',/T_K/);
    assert.equal((await fromAnalysis(ctx,'K','kJ/mol')).length,1);
    await field('th-channel','Cv');await fromAnalysis(ctx,'K','J/(mol K)');await close();
    await open('gibbs-temperature.dat');await ready('th-plot');await save('phonopy-thermal',/G/);
    await fromAnalysis(ctx,'K','eV/cell');await close();
    await open('band.yaml');await seen('.sc-phonon');await press('ph-thermal');await ready('th-plot');await close();
    await press('close','.sc-phonon');await no('.sc-phonon');
    const illustrateAB=async suffix=>{
        await groups('11,20','17,20');await ready('co-group-plot');await fit(root);
        assert.match(await inspect(),/0\.378\b/);
        await screenshot('cohp-ab-'+suffix,root,true);
        await settings();await press('co-ab-swap');await press('co-run');await ready('co-group-plot');
        assert.match(await inspect(),/[−-]0\.378\b/);
        await press('co-bins');await ready('co-bin-table');await field('co-bin-by','length');await field('co-bin-width',1.5);
        await fit(root);await screenshot('cohp-ab-bins-'+suffix,root,true);
        await field('co-bin-view','mean');await ready('co-bin-chart');await screenshot('cohp-ab-chart-'+suffix,root,true);
    };
    if(process.env.RDT_DOC_SCREENSHOTS){
        await open('COHPCAR.lobster');await ready();await press('co-ab');await ready('co-group-plot');
        await illustrateAB('zh');await close();
    }
    await lang('en');await open('COHPCAR.lobster');await ready();await screenshot('cohp-en',root,true);await press('co-batch');await ready('co-group-plot');
    await fit(root);await screenshot('cohp-groups-en',root);assert.doesNotMatch(await inspect(),/[\u4e00-\u9fff]/);
    await press('co-ab');await ready('co-group-plot');await fit(root);
    await settings();await screenshot('cohp-ab-filters-en',root);await compact('cohp-ab-filters-small');
    assert.doesNotMatch(await inspect(),/[\u4e00-\u9fff]/);
    await field('co-a-atoms','1');await field('co-a-rule','cross');await press('co-run');await ready('co-group-plot');
    await press('co-bins');await ready('co-bin-table');assert.doesNotMatch(await inspect(),/[\u4e00-\u9fff]/);
    if(process.env.RDT_DOC_SCREENSHOTS){
        await press('co-spectra');await ready('co-group-plot');await illustrateAB('en');
        await press('sp-thermal');await ready('th-plot');await field('th-temperature',440);
        await field('th-basis','atom');await field('th-ev',true);await fit(root);await screenshot('thermal-en',root,true);
    }
    await close();
    await open('COHPCAR.lobster');await ready();
    await click('.sp-source summary');await field('sp-file-geometry','');await field('sp-file-list','');
    await field('sp-file-curve','large-spectrum.dat.gz');await field('sp-file-quality','');await press('sp-read');await ready();
    await wait('initial lazy spectrum','!document.querySelector(".sp-primary").inert');
    assert.match(await inspect('[data-rs=co-row-2]'),/-3\b/);
    await press('co-batch');await seen('[data-rs=sp-stop]');await press('sp-stop');
    await wait('worker stopped','/Stopped/.test(document.querySelector("[data-rs=sp-status]").innerText)');
    await press('sp-read');await ready();await wait('lazy spectrum reloaded','!document.querySelector(".sp-primary").inert');
    await press('co-batch');await ready('co-group-plot');
    const aggregate=await save('cohp-batch-summary',/500 records/);
    assert.equal(aggregate.split('\n').filter(v=>v.startsWith('# Record IDs ')).flatMap(v=>v.slice(13).split(',')).join(','),Array.from({length:500},(_,i)=>i+1).join(','));
    const valueAt=key=>Number(aggregate.split('\n').find(s=>s.startsWith(key+'\tsum\t')).split('\t')[2]);
    assert.ok(Math.abs(valueAt('combined_spectrum')+1500)<1e-9);
    assert.ok(Math.abs(valueAt('individual_spectra')+1500)<1e-9);
    await press('co-ab');await ready('co-group-plot');
    await groups('1-240','230-500');await ready('co-group-plot');
    const ab=await save('cohp-ab-summary',/A = 240, B = 271/);
    assert.match(ab,/Shared before exclusion = 11/);
    assert.ok(Math.abs(Number(ab.split('\n').find(x=>x.startsWith('total\tsum\tA-B')).split('\t')[6])-93)<1e-8);
    await press('co-bins');await ready('co-bin-table');await save('cohp-ab-bins',/sd_net_eV/);
    await press('co-single');await ready();await press('co-bond-2');await ready();await close();
    await lang('en');await open('PBAND_A2.dat');await ready('vk-plot');
    await seen('[data-rs=vk-dos]');assert.match(await inspect('[data-rs=vk-map]'),/1 site/);
    await fit(root);await screenshot('vk-en',root,true);await compact('vk-compact');
    assert.doesNotMatch(await inspect(),/[\u4e00-\u9fff]/);
    await field('vk-reference','absolute');assert.match(await inspect('[data-rs=sp-status]'),/Fermi/);
    await field('vk-ef',2.5);await ready('vk-plot');
    await save('vaspkit-bands-1',/E_file - 2\.5/);await save('vaspkit-linked-dos',/E_file - 2\.5/);
    await field('vk-aux-ref','relative');
    await save('vaspkit-linked-dos',/Reference: relative \| shift_eV=0/);
    const linked=await save('vk-integrals',/TDOS\.dat[\s\S]*Reference: relative \| shift_eV=0/);
    assert.doesNotMatch(linked,/Reference: absolute/);
    const side=await fromAnalysis(ctx,'eV','',{button:'vk-dos-studio',samples:true,references:true});
    assert.equal(side[0][2][0],-6);
    assert.deepEqual(side[0][4],{file:'TDOS.dat',axis:'x',mode:'relative',shift:0});
    await field('vk-aux-ref','same');
    await field('vk-reference','relative');
    await exec(()=>{const c=document.querySelector('[data-rs=vk-plot]'),r=c.getBoundingClientRect();
        c.dispatchEvent(new MouseEvent('click',{clientX:r.x+r.width*.45,clientY:r.y+r.height*.5}));});
    assert.match(await inspect('[data-rs=vk-picked]'),/eV/);
    await press('sp-studio');await seen('.rs-studio');await settle();
    const bands=await checkPlotUnits(ctx,'Å⁻¹','eV',{references:true});
    assert.deepEqual(bands[0][2],{file:'PBAND_A2.dat',axis:'y',mode:'relative',shift:0});
    await screenshot('vk-studio', '.rs-studio',true);await press('close','.rs-studio');await no('.rs-studio');
    await click('.sp-source summary');await field('sp-file-compare','PBAND_A1.dat');await press('sp-read');await ready('vk-plot');
    await field('vk-reference','absolute');await field('vk-ef',2.5);await field('vk-aux-ref','relative');
    await save('vaspkit-bands-2',/Reference: relative \| shift_eV=0/);await close();
    await open('TDOS.dat');await ready('vk-plot');await field('vk-sign','mirror');await save('vaspkit-dos-1',/E_file/);await close();
    for(const [name,key] of [['thermal_properties.yaml','th-plot'],['ICOHPLIST.lobster.gz','co-plot']]){
        await open(name);await ready(key);assert.doesNotMatch(await inspect(),/[\u4e00-\u9fff]/);await close();
    }
    await lang('zh-CN');if(process.env.RDT_DOC_SCREENSHOTS){
        await open('PBAND_A2.dat');await ready('vk-plot');await fit(root);await screenshot('vk-zh',root,true);await close();
    }
    await open('POSCAR');await seen('.swb-canvas');
    await clickText('.swb [role=tab]','分析');await click('.swb-section-choice[data-section=interaction]');
    await click('.swb-spectra>summary');await click('[data-spectrum=cohp]');await ready();
    await press('co-batch');await ready('co-group-plot');await press('co-ranks');await press('co-rank-17');await press('sp-mark');await no(root);
    assert.match(await inspect('.swb-spectra'),/ICOHP = -2.6/);
    await screenshot('cohp-workbench','.swb',true);
    await clickText('.swb-spectra button','清除分析标记');assert.doesNotMatch(await inspect('.swb-spectra'),/ICOHP =/);
    await cdp.eval('leaveStructure()');await seen('.local-desk');
    const start=f.calls.length;
    for(const [name,data] of Object.entries(fx.files))f.files.set('/fixture/'+name,data);
    await exec(id=>{openFile(id,'/fixture/ICOHPLIST.lobster');},sid);
    await ready();await seen('[data-rs=sp-canvas]');await close();
    assert.ok(f.calls.slice(start).some(c=>c.action==='structureStat'));
    console.log('Materials results desktop tests passed, local and remote, spin, plots, DAT, workbench and bilingual layouts');
};
