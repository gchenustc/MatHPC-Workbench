'use strict';
// RDT_PHASE3_ONLY=1 RDT_ADSORPTION_ENERGY_ONLY=1 node tools/test_structure_live.js <Edge>
// Full path from the local folder picker to summary, VASP parser, ranking,
// in-memory DAT save, and source navigation on synthetic copper examples.
module.exports=async function adsorptionEnergyLive({fs,path,demo,open,click,wait,assert,cdp}) {
    const folder=path.join(demo,'reference');
    for(const [name,cu,n,energy,scf] of [
        ['Cu-00-clean',4,0,-20,true],['Cu-01-gas',0,1,-12,true],
        ['Cu-02-bridge',4,1,-33,true],['Cu-03-atop',4,1,-33.5,true],
        ['Cu-04-double',4,2,-46.2,true],['Cu-05-incomplete',4,1,-38,false]
    ]) {
        const counts={...(cu?{Cu:cu}:{}),...(n?{C:n,O:n}:{})};
        const dir=path.join(folder,name);
        await fs.mkdir(dir);
        await fs.writeFile(path.join(dir,'OUTCAR'),[
            'vasp.6.4.3 18Apr23',
            ...Object.keys(counts).flatMap(e=>['VRHFIN ='+e+': test','TITEL = PAW_PBE '+e+' test']),
            'NIONS = '+(cu+2*n)+'   NELECT = '+(cu*11+n*10),
            'ions per type = '+Object.values(counts).join(' '),
            'IBRION = -1 NSW = 0 ENCUT = 450 eV EDIFF = 1E-06 ISMEAR = 0 SIGMA = .05',
            'ISPIN = 1 LNONCOLLINEAR = F','GGA = PE',
            'generate k-points for: '+(cu?'4 4 1':'1 1 1'),
            'volume of cell : '+(cu?650:3375),
            '-------- Iteration 1( 1) --------',
            ...(scf?['aborting loop because EDIFF is reached']:[]),
            'FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
            'free  energy   TOTEN  = '+(energy-.05)+' eV',
            'energy without entropy = '+(energy+.05)+' energy(sigma->0) = '+energy,
            'General timing and accounting informations for this job:',''
        ].join('\n'),{flag:'wx'});
    }
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const panel='.rs-adsorption-energy';
    const key=name=>panel+' [data-rs=ads-energy-'+name+']';
    const visible=selector=>wait(selector,'!!document.querySelector('+JSON.stringify(selector)+')?.offsetWidth');
    const field=(selector,value)=>call((selector,value)=>{
        const input=document.querySelector(selector);
        if(!input?.offsetWidth || input.disabled) throw Error('Unavailable: '+selector);
        input.value=value;
        if(input.value!==value) throw Error('Option not found: '+value);
        for(const type of ['input','change']) input.dispatchEvent(new Event(type,{bubbles:true}));
    },selector,value);
    const ranked=()=>call(()=>Array.from(document.querySelectorAll('.rs-adsorption-energy tr[data-state=ranked]'),
        row=>[row.cells[0].textContent,row.cells[1].textContent,Number(row.cells[3].textContent),Number(row.cells[4].textContent),Number(row.cells[5].textContent)]));
    await open('reference');await visible('.local-name[title="Cu-00-clean"]');
    await click('.local-controls .case-summary-open');await visible('.rs-cases[open]');
    await click('.rs-cases [data-rs=scan]');
    await wait('six synthetic VASP summaries','document.querySelectorAll(".rs-cases tbody tr").length>=6 && !document.querySelector(".rs-cases [data-rs=scan]").disabled');
    await field('.rs-cases [data-rs=filter]','Cu-');
    await click('.rs-cases [data-rs=adsorption-energy]');await visible(panel+'[open]');
    for(const [role,name] of [['slab','Cu-00-clean'],['gas','Cu-01-gas']]) {
        const value=await call((selector,name)=>[...document.querySelector(selector).options].find(o=>o.textContent.includes(name))?.value,key(role),name);
        assert.ok(value,'missing reference '+name);
        await field(key(role),value);
    }
    assert.equal(await call(s=>document.querySelector(s).disabled,key('save')),true);
    await click(key('confirm'));
    const order=await ranked();
    assert.equal(order.length,3);
    assert.match(order[0][1],/atop/);assert.match(order[1][1],/bridge/);
    assert.deepEqual(order.map(([rank,,n,value,delta])=>[rank,n,value,delta]),[
        ['#1',1,-1.5,0],['#2',1,-1,.5],['#1',2,-1.1,0]]);
    assert.match(await call(()=>document.querySelector('.rs-adsorption-energy tr[data-state=excluded]').textContent),/incomplete.*SCF/);
    await field(key('label'),'top-1');
    const before=await cdp.eval('fixture.saves.length');
    await click(key('save'));
    await wait('adsorption DAT','fixture.saves.length==='+String(before+1));
    const {name,text}=await cdp.eval('fixture.saves.at(-1)');
    assert.match(name,/adsorption-energy\.dat$/);
    assert.match(text,/top-1/);assert.match(text,/sigma0/);assert.match(text,/scf/);assert.doesNotMatch(text,/file:|\\Users\\/);
    await field(key('key'),'toten');
    assert.equal((await ranked()).length,0);
    assert.equal(await call(s=>document.querySelector(s).disabled,key('save')),true);
    await click(key('confirm'));
    assert.equal((await ranked())[0][3],-1.45);
    await click(panel+' tr[data-state=ranked] [data-rs=ads-energy-open]');
    await wait('open selected VASP result','!document.querySelector(".rs-adsorption-energy") && !document.querySelector(".rs-cases") && document.querySelector(".vout-status")?.textContent.includes("已读取")');
    assert.match(await cdp.eval('document.querySelector(".vout").innerText'),/atop|33\.55/);
    console.log('Adsorption energy: 6 local OUTCAR files → case scan → ranked 3, excluded 1, checked DAT and source navigation.');
};
