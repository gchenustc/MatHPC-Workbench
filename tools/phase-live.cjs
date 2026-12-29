'use strict';
module.exports=async ctx=>{
    const {cdp,fs,path,demo,open,click,wait,exec,lang,field,press,seen,no,settle,screenshot,assert,fit}=ctx;
    const folder=path.join(demo,'reference');
    const lines=[];
    for(const [phase,v0,e0] of [['alpha',6,-4],['beta',5,-3.91]]){
        for(const [i,u] of [.83,.89,.94,1,1.06,1.13,1.18].entries()){
            const a=u**(-2/3)-1,e=e0+9/8*v0*260/160.2176634*a*a;
            lines.push([phase,'-',u*v0,e,'N'].join(' '));
            if(i>2)continue;
            const p=i*20+1,v=v0*2,side=Math.cbrt(v);
            const dir=path.join(folder,phase+'-P'+p);await fs.mkdir(dir);
            const log=['vasp.5.4.4','VRHFIN =N: s2p3','TITEL = PAW_PBE N 08Apr2002','GGA = PE',
                'ions per type = 2','NIONS = 2 NSW = 0 NELM = 80 ISIF = 3 ISPIN = 1 ENCUT = 600 PSTRESS = '+p*10,
                'volume of cell : '+v,'--- Iteration 1( 1) ---','aborting loop because EDIFF is reached',
                'external pressure = 0.35 kB Pullay stress = '+p*10+'.00 kB','direct lattice vectors reciprocal lattice vectors',
                side+' 0 0 0 0 0','0 '+side+' 0 0 0 0','0 0 '+side+' 0 0 0',
                'POSITION   TOTAL-FORCE (eV/Angst)','------','0 0 0  0 0 0','1.1 0 0  0 0 0','------',
                'FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)','free energy TOTEN = '+e0*2+' eV',
                'energy without entropy= '+e0*2+' energy(sigma->0) = '+e0*2,
                'LOOP+: cpu time 1','General timing and accounting informations for this job:',''].join('\n');
            await fs.writeFile(path.join(dir,'OUTCAR'),log);
        }
    }
    await open('reference');await seen('.local-name[title="alpha-P1"]');
    try{
        await click('.local-controls .case-summary-open');await seen('.rs-cases[open]');await press('scan');
        await wait('six cases','document.querySelectorAll(".rs-cases tbody tr").length===6 && !document.querySelector(".rs-cases [data-rs=scan]").disabled');
        await press('phases');await seen('.sc-phase .sc-table tbody');
        assert.equal(await exec(()=>document.querySelectorAll('[data-rs=phase-check]:checked').length),6);
        await screenshot('phase-table-zh','.sc-phase',true);
        await field('phase-p',17.3);await field('phase-pressure','pressure');
        assert.equal(await exec(()=>document.querySelector('[data-rs=phase-p]').valueAsNumber),17.3);
        await press('phase-restore-pressure');
        assert.ok(Math.abs((await exec(()=>document.querySelector('[data-rs=phase-p]').valueAsNumber))-.035)<1e-6);
        await field('phase-pressure','auto');
        await press('phase-run');await seen('[data-rs=phase-notice]');
        await field('phase-accept',true);await press('phase-run');await seen('[data-rs=phase-crossing]');
        assert.match(await exec(()=>document.querySelector('.sc-cross').textContent),/14\.419/);
        await fit('.sc-phase');await settle();await screenshot('phase-h-zh','.sc-phase',true);
        await press('phase-crossing');
        await wait('pairs shown','[...document.querySelectorAll("[data-rs=phase-cn-value]")].filter(n=>n.textContent.includes("配位数")).length===2');
        assert.equal(await exec(()=>[...document.querySelectorAll('.sc-structure')].filter(n=>n.innerText.includes('晶胞矢量')).length),2);
        await screenshot('phase-atoms-zh','.sc-details',true);
        await fit('.sc-details');await press('close','.sc-details');await no('.sc-details');
        await require('./board-live.cjs')(ctx);
        await press('phase-dat');await wait('case table data','window.fixture.saves.at(-1)?.text.includes("14.419")');
        await press('phase-edit');await exec(()=>{document.querySelector('[data-rs=phase-text]').closest('details').open=true;});
        await field('phase-text','A\t0\t12\t-6\tN\nB\t20\t48\t\t8');await press('phase-use');
        assert.match(await exec(()=>document.querySelector('[data-rs=phase-table-error]').textContent),/第 2 行.*必填/);
        assert.equal(await exec(()=>{const n=document.querySelector('[data-rs=phase-text]');return n.value.slice(n.selectionStart,n.selectionEnd);}), 'B\t20\t48\t\t8');
        assert.equal(await exec(()=>document.querySelector('[data-rs=phase-run]').disabled),true);
        await field('phase-text','A\t20\t48\t-32\t8');await press('phase-use');
        assert.match(await exec(()=>document.querySelector('[data-rs=phase-table-error]').textContent),/每晶胞/);
        await field('phase-basis','cell');await field('phase-text','A\t\t48\t-32\t8');await press('phase-use');
        assert.deepEqual(await exec(()=>{const r=document.querySelector('[data-rs=phase-table] tbody tr');return [r.cells[3].textContent,r.cells[4].textContent,document.querySelector('[data-rs=phase-method]').value];}),['6','-4','eos']);
        await field('phase-basis','atom');
        await field('phase-text',lines.join('\n'));await press('phase-use');await field('phase-v-unit','bohr3');
        assert.equal(await exec(()=>document.querySelector('[data-rs=phase-run]').disabled),true);
        await field('phase-v-unit','A3');await press('phase-use');await field('phase-accept',true);
        await press('phase-run');await seen('.sc-fit');
        assert.match(await exec(()=>document.querySelector('.sc-fit').innerText),/260 GPa/);
        await fit('.sc-phase');await settle();await screenshot('phase-eos-zh','.sc-phase',true);
        for(const [mode,xUnit,unit] of [['h','GPa','eV/atom'],['v','GPa','Å³/atom'],['delta','GPa','meV/atom'],['ev','Å³/atom','eV/atom']]){
            await field('phase-view',mode);await settle();
            await press('phase-studio');await seen('.rs-studio img');
            await require('./check-plot-units.cjs')(ctx,xUnit,unit);
            await press('close','.rs-studio');await no('.rs-studio');
        }
        await press('close','.sc-phase');await no('.sc-phase');await press('close','.rs-cases');await no('.rs-cases');
        await lang('en');await click('.local-controls .case-summary-open');await seen('.rs-cases[open]');await press('phases');
        await seen('[data-rs=phase-text]');await field('phase-text','B 10 24 -12 4');await press('phase-use');
        assert.match(await exec(()=>document.querySelector('[data-rs=phase-table-error]').textContent),/Line 1.*Per cell/);
        await field('phase-text',lines.join('\n'));await press('phase-use');
        await screenshot('phase-table-en','.sc-phase',true);
        await fit('.sc-phase');await field('phase-accept',true);await press('phase-run');
        await seen('.sc-fit');await fit('.sc-phase');await settle();await screenshot('phase-eos-en','.sc-phase',true);
        assert.ok(!/[\u4e00-\u9fff]/.test(await exec(()=>document.querySelector('.sc-phase').innerText)));
    }catch(e){
        console.error(await exec(()=>[...document.querySelectorAll('dialog[open]')].slice(-2).map(n=>n.innerText.slice(-480)).join(' / ')));throw e;
    }
    console.log('PASS phase stability: six verified OUTCAR cases, direct and fitted crossings, coordination, plots, DAT and layouts');
};
