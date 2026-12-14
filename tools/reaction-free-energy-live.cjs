'use strict';
// RDT_PHASE3_ONLY=1 RDT_REACTION_FREE_ENERGY_ONLY=1 node tools/test_structure_live.js <Edge>
// Isolated loopback fixture only. No external compute or real user files.
module.exports=async function reactionFreeEnergyLive({assert,cdp,click,wait,open,fs,path,demo}) {
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const visible=selector=>wait(selector,'!!document.querySelector('+JSON.stringify(selector)+')?.getBoundingClientRect()?.width');
    const panel='.rs-reaction-energy', key=name=>panel+' [data-rs=che-'+name+']';
    const read=selector=>call(s=>document.querySelector(s)?.textContent,selector);
    const disabled=selector=>call(s=>document.querySelector(s)?.disabled,selector);
    const edit=(name,value)=>call((s,v)=>{
        const n=document.querySelector(s);
        if(!n?.offsetWidth || n.disabled)throw Error('disabled/hidden: '+s);
        n.value=String(v);
        if(n.value!==String(v)) throw Error('invalid control value '+v);
        for(const type of ['input','change'])n.dispatchEvent(new Event(type,{bubbles:true}));
    },key(name),value);
    const press=name=>click(key(name));
    async function review() {
        await press('confirm');await press('run');
        const status=await read(key('note'));
        assert.match(status,/RHE/,status);
        await visible(key('results')+' svg');
    }
    async function exported(name) {
        const before=await cdp.eval('fixture.saves.length');
        await press(name);
        await wait('saved '+name,'fixture.saves.length==='+String(before+1));
        return cdp.eval('fixture.saves.at(-1)');
    }

    const custom=name=>panel+' [data-rs=custom-'+name+']';
    const put=async(name,value)=>{
        await call((s,v)=>{
            const n=document.querySelector(s);
            if(!n?.offsetWidth||n.disabled)throw Error('Control unavailable: '+s);
            n.value=String(v); n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));
        },custom(name),value);
    };
    await click('#localReactionFreeEnergy');await visible(custom('add'));
    assert.ok(await disabled(custom('svg')));
    await click(custom('add'));await put('row-3-label','Surface *X');
    await put('row-1-energy',0);await put('row-2-energy',-.2);await put('row-3-energy',.3);
    await click(custom('row-3-up'));
    await click(custom('confirm'));await click(custom('run'));
    await visible(custom('results')+' svg');
    assert.match(await read(custom('results')),/Surface \*X/);
    const files=async(name)=>{
        const before=await cdp.eval('fixture.saves.length');
        await click(custom(name));await wait('custom save','fixture.saves.length==='+String(before+1));
        return cdp.eval('fixture.saves.at(-1)');
    };
    const customDat=await files('dat'),customSvg=await files('svg');
    assert.match(customDat.text,/2\t"Surface \*X"\t0\.3/);
    assert.match(customSvg.text,/Surface \*X/);
    await put('mode','step');
    assert.ok(await disabled(custom('svg')));
    await put('row-3-delta',.3);await put('row-2-delta',-.5);
    await click(custom('che'));await put('potential',-.4);await put('row-3-pairs',1);
    await click(custom('confirm'));await click(custom('run'));await visible(custom('results')+' svg');
    const cheDat=await files('dat');assert.match(cheDat.text,/1\t"反应物"\t"Surface \*X"\t1\t0\.3\t-0\.1/);
    await click(custom('row-3-remove'));
    assert.ok(await disabled(custom('svg')));
    assert.ok(await disabled(custom('row-2-remove')));
    await click(panel+' [data-rs=close]');await wait('custom closed','!document.querySelector(".rs-reaction-energy")');
    await click('#localReactionFreeEnergy');
    await visible(panel);
    await click(custom('template'));
    await visible(key('example'));
    assert.ok(await disabled(key('save')));
    await press('run');assert.ok(await disabled(key('svg')));
    await press('example');await review();
    assert.match(await read(key('results')),/-0\.6 V vs RHE/);
    const dat=await exported('save'),svg=await exported('svg');
    assert.match(dat.name,/\.dat$/);assert.match(dat.text,/SYNTHETIC EXAMPLE/);
    assert.match(dat.text,/PCET_only_UL_RHE_V=-0\.6/);
    assert.match(svg.name,/\.svg$/);assert.match(svg.text,/^<svg .*CO2RR CHE/);
    await edit('path','cho');
    assert.ok(await disabled(key('save')) && await disabled(key('svg')));
    await press('confirm');await press('run');
    assert.ok(await disabled(key('save')));assert.match(await read(key('note')),/CHO/);
    for(const [field,value] of Object.entries({E:-37.1,ZPE:0,dH:0,S:0,extra:0}))await edit('cho-'+field,value);
    await review();
    assert.match(await read(key('results')),/CHO/);
    const report=await exported('save');
    assert.match(report.text,/path=cho/);assert.match(report.text,/\*CHO.*\t3\t/);
    await edit('cho-extra','');assert.ok(await disabled(key('save')));
    await click(panel+' [data-rs=close]');
    await wait('diagram closed','!document.querySelector(".rs-reaction-energy")');

    // Bind an actual worker-scanned VASP endpoint, then verify its provenance.
    const dir=path.join(demo,'reference','Cu-CHE');
    await fs.mkdir(dir);
    await fs.writeFile(path.join(dir,'OUTCAR'),[
        'vasp.6.4.3 18Apr23','VRHFIN =Cu: test','TITEL = PAW_PBE Cu test',
        'NIONS = 4 NELECT = 44','ions per type = 4','IBRION = -1 NSW = 0 ENCUT = 450 EDIFF = 1E-06 ISMEAR = 0 SIGMA = .05',
        'ISPIN = 1 LNONCOLLINEAR = F','GGA = PE','generate k-points for: 4 4 1','volume of cell : 650',
        '-------- Iteration 1( 1) --------','aborting loop because EDIFF is reached',
        'FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)','free  energy   TOTEN  = -20.05 eV',
        'energy without entropy = -19.95 energy(sigma->0) = -20',
        'General timing and accounting informations for this job:',''
    ].join('\n'),{flag:'wx'});
    await open('reference');await visible('.local-name[title="Cu-CHE"]');
    await click('.local-controls .case-summary-open');await visible('.rs-cases[open]');
    await click('.rs-cases [data-rs=scan]');
    await wait('VASP summary','document.querySelector(".rs-cases tbody")?.innerText.includes("Cu-CHE") && !document.querySelector(".rs-cases [data-rs=scan]").disabled');
    await click('.rs-cases [data-rs=reaction-free-energy]');await visible(panel);
    await click(custom('template'));
    await visible(key('example'));
    await press('example');
    const value=await call(s=>[...document.querySelector(s).options].find(o=>o.textContent.includes('Cu-CHE'))?.value,key('slab-source'));
    await edit('slab-source',value);assert.ok(await disabled(key('slab-E')));
    await review();
    const linked=await exported('save');
    assert.match(linked.text,/Cu-CHE.*OUTCAR/);assert.match(linked.text,/manual/);
    await press('slab-open');
    await wait('original OUTCAR','!document.querySelector(".rs-reaction-energy") && !document.querySelector(".rs-cases") && document.querySelector(".vout-status")?.textContent.includes("已读取")');
    console.log('Pass: custom states, order/removal, G and step dG, signed CHE, SVG/DAT, CO2RR template, OUTCAR binding and provenance.');
};
