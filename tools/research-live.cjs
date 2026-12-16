'use strict';

// Opt-in Edge fixture for the research tools. Only synthetic files, an isolated
// local workspace and the HTTP scheduler simulator in test_structure_live.js.
module.exports=async function phaseThree({fs,path,assert,cdp,click,open,wait,screenshot,button,clickText,atomTableTab,setRanges,
    demo,f,sid,refOutcar,outcarStep,cp2k,lammps,back,nav}) {
    const exec=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    const visible=selector=>wait(selector,'!!document.querySelector('+JSON.stringify(selector)+')');
    const lang=value=>exec(v=>window.rdtLocale.setLanguage(v),value);
    const field=(scope,key,value)=>exec((s,k,v)=>{
        const node=document.querySelector(s+' [data-rs="'+k+'"]');
        if (!node || node.disabled) throw Error('Unavailable field '+s+' '+k);
        if (typeof v==='boolean') node.checked=v;else node.value=String(v);
        node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
    },scope,key,value);
    const press=(scope,key)=>click(scope+' [data-rs="'+key+'"]');
    const close=async scope=>{
        await press(scope,'close');
        await wait('closed '+scope,'!document.querySelector('+JSON.stringify(scope)+')');
    };
    const assertion=async(label,expr,scope)=>{
        try {await wait(label,expr,7500);}
        catch(e) {
            console.error(label,await exec(s=>document.querySelector(s)?.innerText?.slice(0,1600),scope));
            throw e;
        }
    };
    const fit=async scope=>{
        try {
            for (const [width,height] of [[960,700],[1280,720],[720,540],[1440,900]]) {
                await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
                const state=await exec(async s=>{
                    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                    const dialog=document.querySelector(s),main=dialog.querySelector('.rs-main');
                    const rect=dialog.getBoundingClientRect();
                    const target=main.querySelector('.rs-plot-sheet, .rs-table-box');
                    const bounds=target.getBoundingClientRect();
                    return {within:rect.left>=-1 && rect.right<=innerWidth+1 && rect.bottom<=innerHeight+1,
                        overflow:Math.max(0,main.scrollWidth-main.clientWidth),width:bounds.width,height:bounds.height,
                        visible:Math.min(bounds.bottom,rect.bottom)-Math.max(bounds.top,rect.top)};
                },scope);
                assert.ok(state.within && state.overflow<=2 && state.width>=300 && state.height>=110 &&
                    (width<=720 || state.visible>90),scope+' '+width+' × '+height+' '+JSON.stringify(state));
            }
        } finally {await cdp.send('Emulation.clearDeviceMetricsOverride');}
    };
    const build=(shift,count=12)=>{
        const header=['vasp.5.4.4.18Apr17','NIONS = 2 IBRION = 0 NSW = 24','POTIM = 2.5 NELM = 4 ISIF = 2 NBLOCK = 2',
            'VRHFIN =Si:','ions per type = 2','TITEL = PAW_PBE Si','GGA = PE','generate k-points for: 2 2 2',
            'ISPIN = 1 LNONCOLLINEAR = F ISMEAR = 0 SIGMA = 0.05 NELECT = 8 EDIFF = 1E-6 ENCUT = 520 PSTRESS = 0',''].join('\n');
        return header+Array.from({length:count},(_,i)=>outcarStep(i+1,true,Math.round(299+12*Math.sin(i+shift)))
            .replace('external pressure = 6.00','volume of cell : 512.0\n external pressure = '+(2.4+shift+i/10).toFixed(3))
            .replace('cpu time 1','cpu time 1: real time '+(12+2*(i%3))+'.0')
            .replaceAll('= -'+(41+i)+' eV','= '+(-41-shift*.15+.56*Math.exp(-i*.2)*Math.sin(shift+i*.85)).toFixed(5)+' eV')
        ).join('');
    };
    const reference=path.join(demo,'reference');
    await fs.writeFile(path.join(reference,'spectrum.csv'),'Energy (eV),Peak A,Peak B\n5,3,1\n4,1,3\n3,2,1\n2,4,2\n1,2,1\n');
    const samples=[['Si-300','OUTCAR',build(0)],['Si-310','OUTCAR',build(1)],['Si-320','OUTCAR',build(2)],
        ['Water','md.out',cp2k],['Alloy','log.lammps',lammps]];
    for (const [dir,file,data] of samples) {
        await fs.mkdir(path.join(reference,dir));
        await fs.writeFile(path.join(reference,dir,file),data);
    }
    // Hand fixture: the input was edited after the selected output.
    const changedInput=path.join(reference,'Si-310','INCAR');
    await fs.writeFile(changedInput,'EDIFF = 1E-7\n');
    await fs.utimes(changedInput,new Date(),new Date(Date.now()+60000));
    const initialCalls=f.calls.length;
    await open('reference');await visible('.local-name[title="Si-300"]');
    const cases='.rs-cases',studio='.rs-studio',changes='.rs-changes',job='#jobProgress';
    const scan=async()=>{
        await click('.local-controls .case-summary-open');await visible(cases+'[open]');
        await press(cases,'scan');
        await assertion('multi-engine scan','document.querySelectorAll(".rs-cases tbody tr").length===5 && !document.querySelector(".rs-cases [data-rs=scan]").disabled',cases);
        const summary=await exec(()=>document.querySelector('.rs-cases tbody').innerText);
        for (const name of ['VASP','LAMMPS','CP2K']) assert.ok(summary.includes(name),summary);
    };
    const plotReady=()=>assertion('plot preview','document.querySelector(".rs-studio img")?.naturalWidth>0 && !document.querySelector(".rs-studio img").hidden',studio);
    for (const english of [false,true]) {
        await lang(english ? 'en':'zh-CN');
        await exec(()=>{
            const select=document.querySelector('.local-name[title="spectrum.csv"]').closest('.local-row').querySelector('select');
            select.value='table';select.dispatchEvent(new Event('change',{bubbles:true}));
        });
        await screenshot(english ? '209-local-table-en':'208-local-table','.local-desk',true);
        await open('spectrum.csv');await plotReady();
        assert.equal(await exec(()=>document.querySelector('.rs-studio [data-rs=xLabel]').value),'Energy (eV)');
        assert.deepEqual(await exec(()=>[...document.querySelectorAll('.rs-studio [data-rs=series-visible]')].map(n=>n.checked)),[true,false]);
        await exec(()=>document.querySelectorAll('.rs-studio [data-rs=series-visible]')[1].click());
        await press(studio,'save-figure');
        assert.match(await exec(()=>fixture.saves.at(-1).text),/Peak B/);
        await close(studio);
    }
    for (const english of [false,true]) {
        await lang(english ? 'en':'zh-CN');
        await scan();
        assert.equal(await exec(()=>document.querySelectorAll('.rs-cases [data-rs=condition-review]').length),5);
        const stale='.rs-cases [data-rs=case-evidence-card][data-state=older]';
        await click(stale+' summary');
        await assertion('newer input linked to output','document.querySelector(".rs-cases [data-rs=case-evidence-card][open]")?.innerText.includes("INCAR")',cases);
        await press(cases,'sort-energy');
        await fit(cases);
        await screenshot(english ? '201-case-summary-en':'200-case-summary',cases,true);
        await press(cases,'export');
        const dat=await exec(()=>fixture.saves.at(-1));
        assert.match(dat.name,/case-summary\.dat$/);assert.match(dat.text,/Epot/);
        assert.match(dat.text,/TOTEN/);assert.match(dat.text,/energy_unit/);
        await field(cases,'all-runs',true);
        assert.equal(await exec(()=>document.querySelectorAll('.rs-cases tbody tr').length),6);
        await field(cases,'filter','Alloy');
        await press(cases,'case-chain');
        await visible('.rs-restart-chain[open]');
        assert.equal(await exec(()=>document.querySelector('.rs-restart-chain [data-rs=chain-confirm]').disabled),true);
        await close('.rs-restart-chain');
        await field(cases,'filter','');
        await field(cases,'all-runs',false);
        await press(cases,'plot');
        assert.match(await exec(()=>document.querySelector('.rs-cases [data-rs=notice]').textContent),/单位|units/);
        assert.equal(await exec(()=>document.querySelectorAll('.rs-cases [data-rs=comparison-state][data-state=checked]').length),3);
        await field(cases,'comparison-group','1');
        assert.equal(await exec(()=>document.querySelectorAll('.rs-cases tbody tr').length),5);
        await field(cases,'comparison-group','');
        await field(cases,'metric-group','TOTEN [eV]');
        assert.equal(await exec(()=>document.querySelectorAll('.rs-cases tbody tr').length),3);
        await field(cases,'metric-group','');
        await field(cases,'filter','Si-');
        await assertion('three Si calculations','document.querySelectorAll(".rs-cases tbody tr").length===3',cases);
        await press(cases,'plot');await plotReady();
        await fit(studio);
        await field(studio,'title',english ? 'Silicon · MD energy':'硅 · 分子动力学能量');
        await field(studio,'xmin',1);await field(studio,'xstep',1);
        await field(studio,'series-points',true);
        await field(studio,'lineWidth',4);
        await field(studio,'style-name','Journal');
        await press(studio,'save-style');
        await assertion('named style saved','document.querySelector(".rs-studio [data-rs=saved-styles]").value==="Journal"',studio);
        await screenshot(english ? '203-plot-studio-en':'202-plot-studio',studio,true);
        await field(studio,'xmax',-1);
        await assertion('reject reversed axes','document.querySelector(".rs-studio [data-rs=save-figure]").disabled',studio);
        await field(studio,'xmax',12);await field(studio,'lineWidth',1);
        await press(studio,'apply-style');
        assert.equal(await exec(()=>document.querySelector('.rs-studio [data-rs=lineWidth]').valueAsNumber),4);
        assert.equal(await exec(()=>document.querySelector('.rs-studio [data-rs=xmax]').valueAsNumber),12);
        await press(studio,'save-figure');
        await assertion('vector plot saved','fixture.saves.at(-1)?.name.endsWith(".svg")',studio);
        const svg=await exec(()=>fixture.saves.at(-1).text);
        assert.match(svg,/stroke-width="4"/);assert.match(svg,/Si-320/);
        assert.ok(!svg.includes('NaN'));
        await press(studio,'delete-style');
        await close(studio);
        if (!english) {
            const file=path.join(reference,'Si-300','OUTCAR');
            await fs.writeFile(file,build(0).replace('305 K','315 K').replace('299 K','289 K'));
            await press(cases,'plot');
            await assertion('scan source change is detected','document.querySelector(".rs-cases").innerText.includes("重新扫描")',cases);
            assert.equal(await exec(()=>!!document.querySelector('dialog.rs-studio')),false);
            await fs.writeFile(file,build(0));
            await exec(()=>{
                document.querySelector('.rs-cases [data-rs=scan]').click();
                document.querySelector('.rs-cases [data-rs=cancel]').click();
            });
            await assertion('scan cancellation','document.querySelector(".rs-cases [data-rs=notice]").textContent.includes("已停止")',cases);
            await fs.writeFile(path.join(reference,'Water','custom-run-note'),cp2k);
            await press(cases,'no-folders');
            await field(cases,'folder-filter','Water');await press(cases,'all-folders');
            await field(cases,'exact-name','custom-run-note');await field(cases,'engine','CP2K');await press(cases,'scan');
            await assertion('custom output name','document.querySelector(".rs-cases tbody")?.textContent.includes("custom-run-note")',cases);
            assert.equal(await exec(()=>document.querySelectorAll('.rs-cases tbody tr').length),1);
        }
        await close(cases);
    }
    // Two hand-written log segments: 0,10,20 + 20,30,50. Keep one 20;
    // mark the 30 → 50 gap, never interpolate or infer completion.
    const log=['LAMMPS (22 Jul 2025)','units metal','dimension 3','thermo_style custom step temp pe',
        'run 20','Step Temp PotEng','0 300 -5','10 300 -4','20 300 -3',
        'Loop time of 1 on 1 procs for 20 steps with 2 atoms','run 30','Step Temp PotEng',
        '20 300 -3','30 300 -2','50 300 -1','Loop time of 1 on 1 procs for 30 steps with 2 atoms',''].join('\n');
    await fs.writeFile(path.join(reference,'Alloy','log.lammps'),log);
    await scan();await field(cases,'filter','Alloy');await field(cases,'all-runs',true);
    await press(cases,'case-chain');
    const chain='.rs-restart-chain';await visible(chain+'[open]');
    await fit(chain);
    assert.equal(await exec(()=>document.querySelector('.rs-restart-chain [data-rs=chain-save]').disabled),true);
    await field(chain,'chain-confirm',true);
    await press(chain,'chain-down');
    assert.equal(await exec(()=>document.querySelector('.rs-restart-chain [data-rs=chain-confirm]').checked),false);
    await press(chain,'chain-down');await field(chain,'chain-confirm',true);await press(chain,'chain-save');
    await assertion('confirmed restart projection','fixture.saves.at(-1)?.name.endsWith("restart-chain.dat")',chain);
    const dat=await exec(()=>fixture.saves.at(-1).text);
    assert.equal(dat.split('\n').filter(l=>l.startsWith('20\t')).length,1);
    assert.match(dat,/50\t-1\t2\t3\t1/);
    await close(chain);await close(cases);
    // The second segment reports 2 then 3 atoms; a matching overlap at 20
    // must not turn this into a valid constant-composition energy history.
    const changedCount=log.replace('thermo_style custom step temp pe','thermo_style custom step atoms pe')
        .replaceAll('Step Temp PotEng','Step Atoms PotEng').replaceAll(' 300 ',' 2 ').replace('50 2 -1','50 3 -1');
    await fs.writeFile(path.join(reference,'Alloy','log.lammps'),changedCount);
    await scan();await field(cases,'filter','Alloy');await field(cases,'all-runs',true);
    await press(cases,'case-chain');await visible(chain+'[open]');
    assert.match(await exec(()=>document.querySelector('.rs-restart-chain [data-rs=chain-runs]').innerText),/Atom count changed|段内原子数变化/);
    assert.equal(await exec(()=>document.querySelector('.rs-restart-chain [data-rs=chain-confirm]').disabled),true);
    assert.equal(await exec(()=>document.querySelector('.rs-restart-chain [data-rs=chain-save]').disabled),true);
    await close(chain);await close(cases);
    await fs.writeFile(path.join(reference,'Alloy','log.lammps'),log);
    await lang('zh-CN');
    await open('SrTiO3.vasp');await visible('.swb-canvas');
    await wait('structure loaded','!document.querySelector(".swb-export .rs-changes-open, .swb .rs-changes-open")?.disabled');
    await clickText('.swb summary','周期镜像与超胞');
    await setRanges([[0,2],[0,1],[0,1]]);
    await assertion('supercell created','document.querySelector(".swb-frame-label").textContent.includes("10 个原子")','.swb');
    await atomTableTab();
    await click('.swb-atom-table button[aria-label="隐藏原子 ID 2"]');
    await click('.swb-atom-table button[aria-label="删除原子 ID 1"]');
    await clickText('.swb [role=tab]','导出');
    for (const english of [false,true]) {
        await lang(english ? 'en':'zh-CN');
        await click('.swb .rs-changes-open:not(.swb-draft-tools button)');await visible(changes+'[open]');
        assert.equal(await exec(()=>document.querySelector('.rs-changes [data-kind=replica] strong').textContent),'5');
        assert.equal(await exec(()=>document.querySelector('.rs-changes [data-kind=deleted] strong').textContent),'1');
        assert.equal(await exec(()=>document.querySelector('.rs-changes [data-rs=mic]').disabled),true);
        await click(changes+' summary');
        await fit(changes);
        await screenshot(english ? '205-structure-changes-en':'204-structure-changes',changes,true);
        await press(changes,'save-changes');
        const full=await exec(()=>fixture.saves.at(-1).text);
        assert.match(full,/before=5 after=9 matched=4/);assert.match(full,/\n2\tunchanged/);
        await field(changes,'type','deleted');await press(changes,'save-filtered');
        assert.match(await exec(()=>fixture.saves.at(-1).text),/Atom rows exported: 1 \/ 10/);
        await close(changes);
    }
    await lang('zh-CN');await exec(()=>leaveStructure());await visible('.local-name[title="Si-300"]');
    await click('.local-trail button');await visible('.local-name[title="OUTCAR"]');
    for (const [file,selector] of [['OUTCAR','.vout-export-tools'],['run-01.out','.cp2k-output'],['log.lammps','.la-card']]) {
        await open(file);
        if (file==='OUTCAR') await wait('OUTCAR ready','document.querySelector(".vout-status")?.textContent.includes("已读取")');
        await visible(selector+' .rs-studio-open:enabled');
        if (file==='run-01.out') {
            await exec(()=>document.querySelectorAll('.cp2k-output .vout-curve input:checked').forEach(c=>c.click()));
            assert.equal(await exec(()=>document.querySelector('.cp2k-output .rs-studio-open').disabled),true);
            await click('.cp2k-output .vout-curve input');
        }
        await click(selector+' .rs-studio-open');await plotReady();
        await field(studio,'format','png');await field(studio,'transparent',true);
        const n=await exec(()=>fixture.images.length);
        await press(studio,'save-figure');
        await assertion('PNG '+file,'fixture.images.length>'+n,studio);
        const image=await exec(()=>fixture.images.at(-1));
        assert.equal(image.width,1440);assert.equal(image.height,900);
        await close(studio);await back();
    }
    assert.equal(f.calls.slice(initialCalls).some(c=>c.args?.server || /^structure/.test(c.action)),false);
    await nav('作业');await visible('#loadJobs');
    await click('#loadJobs');await visible('#jobsResult button');
    f.files.set(refOutcar,build(0));
    const showJob=(kind,id)=>exec((s,k,i)=>jobDetail(s,k,i,'silicon-md'),sid,kind,id);
    const requests=f.calls.length;
    await showJob('slurm','17013');
    await assertion('pending job does not scan','document.querySelector("#jobProgress")?.innerText.includes("尚未开始")',job);
    assert.equal(f.calls.slice(requests).some(c=>c.action==='structureStat'),false);
    await click('#closeSheet');
    for (const english of [false,true]) {
        await lang(english ? 'en':'zh-CN');
        if (english) await exec(()=>{
            const scheduler=document.querySelector('#scheduler');scheduler.value='pbs';
            scheduler.dispatchEvent(new Event('change',{bubbles:true}));
        });
        await showJob(english ? 'pbs':'slurm','17012');
        if (!english) {
            await assertion('explicit choice on ambiguous directory','document.querySelector("#jobProgress")?.innerText.includes("多个候选")',job);
            await field(job,'job-file',refOutcar);await press(job,'read-job');
        }
        await assertion('log timing and automatic target','document.querySelector("#jobProgress [data-rs=eta]")?.textContent.includes("NSW 24")',job);
        await screenshot(english ? '207-job-progress-en':'206-job-progress',job,true);
        await field(job,'target',8);
        assert.equal(await exec(()=>document.querySelector('#jobProgress [data-rs=eta]').classList.contains('rs-problem')),true);
        await field(job,'target',28);await press(job,'refresh-job');
        await assertion('manual target survives refresh','!document.querySelector("#jobProgress [data-rs=refresh-job]").disabled && document.querySelector("#jobProgress [data-rs=eta]").innerText.includes("28")',job);
        await field(job,'follow',true);await click('#closeSheet');
    }
    await assertion('all workers released','fixture.activeWorkers===0','body');
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS phase 3: VASP / CP2K / LAMMPS folders, data integrity, plot presets + SVG, draft report, Slurm and PBS.');
};
