'use strict';

const checkPlotUnits=require('./check-plot-units.cjs');
module.exports=async function references(ctx,{ready,close,save}){
    const {assert,open,click,press,field,exec,seen,no,fit,screenshot,fs,path,demo,lang,settle}=ctx;
    const review='.rs-energy-review',studio='.rs-studio',archive='energy-reference.mathpc.zip';
    async function checkReview(language){
        await press('energy-review',studio);await seen(review);await fit(review);await settle();
        const rows=await exec(()=>[...document.querySelectorAll('.rs-energy-review tbody tr')].map(el=>el.innerText));
        assert.equal(rows.length,4);
        assert.match(rows[0],/TDOS\.dat[\s\S]*EF = 2\.5 eV[\s\S]*ΔE = -2\.5 eV/);
        assert.match(rows[2],/TDOS_B\.dat[\s\S]*ΔE = 0 eV/);
        assert.match(rows[2],language==='zh'?/文件已减 EF/:/Already relative to EF/);
        await screenshot('energy-reference-'+language,review,true);
        for(const type of ['keyDown','keyUp'])await ctx.cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await no(review);assert.equal(await exec(()=>document.activeElement.dataset.rs),'energy-review');
        await press('energy-review',studio);await seen(review);
        await click(review+' tbody tr:nth-child(3) [data-rs=energy-locate]');await no(review);
        assert.ok(await exec(()=>document.activeElement===document.querySelectorAll('.rs-studio [data-rs=series-visible]')[2]));
    }
    const firstLine=dat=>dat.split('\n').find(l=>l&&!l.startsWith('#')).split('\t').map(Number);
    await open('TDOS.dat');await ready('vk-plot');
    await click('.sp-source summary');await field('sp-file-compare','TDOS_B.dat');
    await press('sp-read');await ready('vk-plot');
    await field('vk-reference','absolute');await field('vk-ef',2.5);
    await field('vk-aux-ref','relative');await ready('vk-plot');
    const a=await save('vaspkit-dos-1',/Reference: absolute \| shift_eV=2\.5/);
    const b=await save('vaspkit-dos-2',/E_display = E_file - 0 eV/);
    assert.deepEqual(firstLine(a).slice(0,2),[-6,-8.5]);
    assert.deepEqual(firstLine(b),[-4,-4,1,1,-8,-8]);
    assert.match(b,/Reference: relative \| shift_eV=0/);
    const windowDat=await save('vk-integrals',/center_eV/);
    assert.match(windowDat,/TDOS\.dat[\s\S]*Reference: absolute \| shift_eV=2\.5/);
    assert.match(windowDat,/TDOS_B\.dat[\s\S]*Reference: relative \| shift_eV=0/);
    assert.match(windowDat,/E - EF from -4 to 0 eV/);
    await press('sp-studio');await seen(studio);await checkReview('zh');
    const replay=await checkPlotUnits(ctx,'eV','',{samples:true,references:true,
        capture:bytes=>fs.writeFile(path.join(demo,archive),bytes)});
    assert.equal(replay[2][4].mode,'relative');
    const saved=await exec(()=>window.fixture.saves.length);
    await press('save-provenance',studio);
    await ctx.wait('energy reference JSON','window.fixture.saves.length>'+saved);
    const text=await exec(()=>window.fixture.saves.at(-1).text);
    assert.doesNotMatch(text,/TDOS|DOS-UP|DOS-DW|fixture-local/);
    const {filters}=JSON.parse(text);
    assert.equal(filters.energyUnit,'eV');
    assert.deepEqual(filters.energyReferences,replay.map(c=>{
        const {file,...values}=c[4];
        return values;
    }));
    await press('close',studio);await no(studio);
    if(!await exec(()=>document.querySelector('[data-rs=vk-window]').open))await click('[data-rs=vk-window]>summary');
    await field('vk-low',-2);await press('vk-integrate');
    await save('vk-integrals',/E - EF from -2 to 0 eV/);
    await field('vk-plot-low',-1);
    await save('vk-integrals',/E - EF from -2 to 0 eV/);
    await field('vk-plot-low','');
    await field('vk-aux-ref','absolute');await field('vk-aux-ef',1);
    await ready('vk-plot');
    await save('vk-integrals',/E - EF from -2 to 0 eV/);
    await field('vk-low',-12);await press('vk-integrate');
    assert.deepEqual(await exec(()=>[
        document.querySelector('[data-rs=vk-low]').value,
        !!document.querySelector('[data-rs=vk-integrals] tbody tr'),
        !!document.querySelector('[data-rs=sp-format] option[value=vk-integrals]')
    ]),['-12',false,false]);
    await field('vk-low','');await field('vk-high',1);await press('vk-integrate');
    await save('vk-integrals',/E - EF from -5 to 1 eV/);
    await press('vk-occupied');
    await save('vk-integrals',/E - EF from -5 to 0 eV/);
    const state=()=>exec(()=>{
        const find=k=>document.querySelector('[data-rs=vk-'+k+']');
        return {reset:find('occupied').textContent,disabled:['low','high','integrate','occupied'].map(key=>find(key).disabled),
            low:find('low').value,high:find('high').value,body:find('window').innerText,
            rows:find('integrals').querySelectorAll('tbody tr').length,
            data:!!document.querySelector('[data-rs=sp-format] option[value=vk-integrals]')};
    });
    await field('vk-aux-ef',5);
    const below=await state();
    assert.equal(below.reset,'全区间');assert.match(below.body,/未到费米能/);
    assert.deepEqual([below.low,below.high],['-8.5','-1']);
    await field('vk-low',-3);await press('vk-integrate');
    await save('vk-integrals',/E - EF from -3 to -1 eV/);
    await press('vk-occupied');
    await save('vk-integrals',/E - EF from -8\.5 to -1 eV/);
    await field('vk-aux-ef',-5);
    const above=await state();
    assert.equal(above.reset,'全区间');assert.match(above.body,/没有费米能以下/);
    assert.deepEqual([above.low,above.high],['1','3.5']);
    await save('vk-integrals',/E - EF from 1 to 3\.5 eV/);
    await field('vk-high',3);await press('vk-integrate');
    for(const [reference,reason] of [[-7.5,/一个能量点/],[-9,/没有共同能区/]]){
        await field('vk-aux-ef',reference);
        const missing=await state();
        assert.match(missing.body,reason);
        assert.deepEqual(missing.disabled,[true,true,true,true]);
        assert.deepEqual([missing.rows,missing.data,missing.low,missing.high],[0,false,'','3']);
        await save('vaspkit-dos-2',/Reference: absolute/);
    }
    await field('vk-aux-ef',1);
    const again=await state();
    assert.deepEqual(again.disabled,[false,false,false,false]);
    assert.deepEqual([again.low,again.high,again.reset],['-5','3','至费米能']);
    await save('vk-integrals',/E - EF from -5 to 3 eV/);
    await press('vk-occupied');
    await save('vk-integrals',/E - EF from -5 to 0 eV/);
    for(const sign of ['raw','mirror','positive']){
        await field('vk-sign',sign);
        const other=await save('vaspkit-dos-2',/Reference: absolute \| shift_eV=1/);
        assert.deepEqual(firstLine(other),[-4,-5,1,1,-8,sign==='positive'?8:-8]);
        await press('sp-studio');await seen('.rs-studio');
        const curves=await checkPlotUnits(ctx,'eV','',{samples:true,references:true});
        assert.equal(curves.length,4);
        assert.deepEqual(curves[0][4],{file:'TDOS.dat',axis:'x',mode:'absolute',shift:2.5});
        assert.deepEqual(curves[2][4],{file:'TDOS_B.dat',axis:'x',mode:'absolute',shift:1});
        assert.equal(curves[0][2][0],-8.5);
        assert.equal(curves[2][2][0],-5);
        assert.equal(curves[3][3][0],sign==='positive'?8:-8);
        assert.ok(sign==='mirror'?curves[1][3][0]<0:curves[1][3][0]>0);
        await press('close','.rs-studio');await no('.rs-studio');
    }
    await field('vk-aux-ref','same');
    await save('vk-integrals',/E - EF from -6\.5 to 0 eV/);
    const common=await save('vaspkit-dos-2',/Reference: absolute \| shift_eV=2\.5/);
    assert.deepEqual(firstLine(common).slice(0,2),[-4,-6.5]);
    await close();
    await open('ITDOS.dat');await ready('vk-plot');
    assert.equal(await exec(()=>document.querySelector('[data-rs=vk-window]')?.offsetWidth||0),0);
    await press('sp-studio');await seen('.rs-studio');
    const raw=await checkPlotUnits(ctx,'eV','',{references:true});
    assert.deepEqual(raw[0][2],{file:'ITDOS.dat',axis:'x',mode:'unknown',shift:0});
    await press('close','.rs-studio');await no('.rs-studio');await close();
    await open('TDOS_NARROW.dat');await ready('vk-plot');
    await field('vk-reference','relative');await ready('vk-plot');
    if(!await exec(()=>document.querySelector('[data-rs=vk-window]').open))await click('[data-rs=vk-window]>summary');
    const narrow=await save('vk-integrals',/E - EF from -35\.0000001 to -35 eV/);
    const rows=narrow.split('\n').filter(line=>line&&!line.startsWith('#')).map(line=>line.split('\t').slice(1).map(Number));
    assert.equal(rows.length,3);
    const span=35.0000001-35;
    for(const [i,strength] of [1,1e-17].entries()){
        const [area,center,width]=rows[i];
        assert.ok(Math.abs(area/(strength*span)-1)<1e-13);
        assert.ok(Math.abs(center+35.00000005)<1e-13);
        assert.ok(Math.abs(width/span-1/Math.sqrt(12))<1e-13);
    }
    assert.ok(rows[2].slice(1).every(Number.isNaN));
    const panel=await exec(()=>document.querySelector('[data-rs=vk-window]').innerText);
    assert.match(panel,/\[-35\.0000001, -35\]/);
    assert.match(panel,/-35\.00000005/);
    const full=await exec(()=>[...document.querySelectorAll('[data-rs=vk-integrals] tbody tr')].map(
        tr=>[...tr.cells].slice(1).map(td=>td.title)));
    assert.deepEqual(full,rows.map(row=>row.map(v=>Number.isFinite(v)?String(v):'')));
    await field('vk-low',-36);await press('vk-integrate');
    assert.match(await exec(()=>document.querySelector('[data-rs=vk-window] .sp-caution').innerText),/\[-35\.0000001, -35\]/);
    await field('vk-low','');await press('vk-integrate');
    assert.equal(await save('vk-integrals',/center_eV/),narrow);
    await close();
    console.log('PASS narrow and faint DOS window, signed density, exact domain, center and DAT');
    await lang('en');await click('#localFolder');await seen('.local-name[title="'+archive+'"]');
    await open('TDOS_NARROW.dat');await ready('vk-plot');
    await field('vk-reference','relative');await ready('vk-plot');
    if(!await exec(()=>document.querySelector('[data-rs=vk-window]').open))await click('[data-rs=vk-window]>summary');
    const english=await state();
    assert.equal(english.reset,'Full range');assert.match(english.body,/ends below EF/);
    assert.equal(await save('vk-integrals',/center_eV/),narrow);
    await close();
    console.log('PASS bilingual range reset, unavailable shared grid and restored limits');
    await open(archive);await seen(studio);await checkReview('en');
    assert.deepEqual(await checkPlotUnits(ctx,'eV','',{samples:true,references:true}),replay);
    await press('close',studio);await no(studio);await lang('zh-CN');
    console.log('PASS A/B DOS references, spin display, original values, integration and editable archives');
};
