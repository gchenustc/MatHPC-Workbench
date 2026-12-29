'use strict';
module.exports=async function density(ctx){
    const {assert,click,open,wait,screenshot,clickText,f,demo,fs,path,exec,settle,lang,press,fit,seen,no}=ctx;
    const start=f.calls.length;
    function sample(atoms,value,side=6){
        const header=['Fixture density','1','6 0 0','0 6 0','0 0 '+side,'H',String(atoms.length),'Direct',
            ...atoms.map(z=>'0.5 0.5 '+z),'','12 12 12'];
        const grid=Array.from({length:1728},(_,i)=>value(i%12,Math.floor(i/12)%12,Math.floor(i/144)));
        return header.join('\n')+'\n'+grid.join(' ')+'\naugmentation occupancies 1 400\n';
    }
    const files={
        CHGCAR:sample([1/3,2/3],(x,y,z)=>2+(z<6?.5:-.5)*Math.exp(-.16*((x-6)**2+(y-6)**2))),
        'CHGCAR.B':sample([1/3],()=>1),'CHG-C':sample([2/3],()=>1),'CHG-mismatch':sample([2/3],()=>1,6.1),
        'charge.cube':'H\nTest\n1 0 0 0\n-12 .5 0 0\n-12 0 .5 0\n-12 0 0 .5\n1 1 3 3 2\n'+'0.00462962962962963 '.repeat(1728)
    };
    for(const [item,data] of Object.entries(files))await fs.writeFile(path.join(demo,item),data);
    const selector=k=>'[data-density="'+k+'"]',tap=k=>click(selector(k));
    const set=(key,value)=>exec((s,v)=>{
        const n=document.querySelector(s);
        if(!n || n.disabled)throw Error('Unavailable '+s);
        if(typeof v==='boolean')n.checked=v;
        else n.value=[...(n.options || [])].find(o=>o.text===v)?.value || v;
        n.dispatchEvent(new Event('change',{bubbles:true}));
    },selector(key),value);
    const text=()=>exec(()=>document.querySelector('.density-view')?.innerText?.slice(0,900));
    const run=async()=>{
        await set('confirm',true);await tap('calculate');
        try{await wait('density profile','!!document.querySelector(".density-stats strong")?.offsetWidth',4500);}
        catch(e){console.error(await text());throw e;}
    };
    await click('#localFolder');await seen('.local-name[title=CHGCAR]');await open('CHGCAR');
    const dlg='dialog.density-view';
    await seen(dlg);
    try{await seen('.cube-field-content .vout-caption');}catch(e){console.error(await text());throw e;}
    assert.match(await text(),/Å⁻³/);
    await click('.density-difference summary');
    await set('b','CHGCAR.B');await set('c','CHG-mismatch');await set('confirm',true);await tap('calculate');
    await wait('reject mismatched axes','document.querySelector(".density-view .vout-status").textContent.includes("网格不匹配")');
    assert.equal(await exec(()=>document.querySelector('.density-report').hidden),true);
    await set('c','CHG-C');
    assert.ok(await exec(()=>!document.querySelector('[data-density=confirm]').checked));
    await run();
    const [plus,minus,net]=await exec(()=>[...document.querySelectorAll('.density-stats strong')].map(n=>parseFloat(n.textContent)));
    assert.ok(plus>0 && minus<0 && Math.abs(net)<1e-9);
    await fit(dlg);await screenshot('charge-zh',dlg,true);
    const receipts=require('./analysis-table-receipts.cjs');
    await receipts(ctx,'.density-report',selector('dat'),{native:true});
    await receipts(ctx,'.density-report',selector('cube'),{native:true,format:'cube'});
    await receipts(ctx,'.cube-field-content','[data-density=slice-dat]',{native:true});
    await receipts(ctx,'.cube-field-content',selector('slice-png'),{native:true,format:'png'});
    await set('axis','1');await tap('dat');
    await wait('saved profile data','window.fixture.saves.at(-1)?.text.includes("cumulative_electrons")');
    assert.match(await exec(()=>window.fixture.saves.at(-1).text),/constant-b/);
    await tap('cube');await wait('saved difference cube','window.fixture.saves.at(-1)?.text.includes("density difference")');
    await tap('plot');await seen('.rs-studio img');
    await require('./check-plot-units.cjs')(ctx,'Å','Å⁻³');
    await press('close','.rs-studio');await no('.rs-studio');
    await click('.density-difference summary');
    await set('b','charge.cube');assert.ok(await exec(()=>document.querySelector('.density-report').hidden));
    await set('confirm',true);await tap('calculate');assert.match(await text(),/CUBE 文件的密度单位/);
    await set('unit-b','angstrom');await run();await tap('original');
    await click('.density-difference summary');
    await set('mode','one');await run();assert.match(await text(),/净积分偏离零/);
    await set('a','CHG-C');
    assert.ok(await exec(()=>document.querySelector('.density-report').hidden && document.querySelector('.cube-field-content').hidden));
    await exec(()=>leaveStructure());await seen('.local-name[title=XDATCAR]');
    await open('XDATCAR');await seen('.swb-canvas');
    await clickText('.swb [role=tab]','分析');
    await click('.swb-section-choice[data-section=interaction]');await click('[data-work-tool=density]');
    await click('.swb-density button');await seen(dlg);
    await set('a','CHGCAR');await tap('load');await seen('.cube-field-content .vout-caption');
    await set('b','CHGCAR.B');await set('c','CHG-C');await run();
    await fit(dlg);await lang('en');
    await wait('English field label','document.querySelector(".density-view").innerText.includes("Net integral")');
    await screenshot('charge-en',dlg,true);
    await receipts(ctx,'.density-report',selector('dat'),{native:true,en:true,reset:()=>tap('original')});
    await exec(()=>document.querySelector('.density-view').close());await no(dlg);await settle();
    assert.equal(f.calls.slice(start).filter(c=>/upload|submit/.test(c.action)).length,0);
    console.log('PASS CHGCAR & CUBE, signed differences and exports, grid and unit checks, workbench navigation and EN/ZH');
};
