'use strict';
const fx=require('./edge-fixture.cjs');
module.exports=async ctx=>{
    const {fs,path,demo,assert,click,clickText,open,lang,field,press,seen,settle,exec,screenshot,fit,wait,no}=ctx;
    for(const [name,data] of Object.entries(fx)){
        await fs.writeFile(path.join(demo,name),data);
        if(!['DOSCAR','EIGENVAL'].includes(name))await fs.writeFile(path.join(demo,name+'.solo'),data);
    }
    await click('#localFolder');await seen('.local-name[title="PROCAR"]');
    await exec(()=>{
        const create=URL.createObjectURL.bind(URL);
        URL.createObjectURL=blob=>{
            if(blob.type==='image/svg+xml')window.latestSpectrum=blob;
            return create(blob);
        };
    });
    await open('PROCAR');await seen('.electronic');
    const status=()=>exec(()=>document.querySelector('.electronic .vout-status').innerText);
    const read=k=>exec(key=>document.querySelector('[data-rs="'+key+'"]').innerText,k);
    await wait('read both files','document.querySelector(".electronic .vout-status").innerText.includes("PROCAR 投影已读取")');
    const ready='!document.querySelector("[data-rs=ep-read]").disabled && document.querySelector(".electronic .vout-status").innerText.includes("PROCAR 投影已读取")';
    const svg=()=>exec(()=>window.latestSpectrum.text());
    await seen('.electronic-preview');assert.match(await svg(),/linearGradient/);
    await press('ep-open');
    await field('ep-atoms','Si');await field('ep-orbital','p');await field('ep-style','compare');
    await wait('block overlap','document.querySelector(".electronic .vout-status").innerText.includes("重叠")');
    await field('ep-atoms2','O');await field('ep-orbital2','d');await press('ep-read');await wait('comparison loads',ready);
    assert.match(await svg(),/O · d/);
    await clickText('.electronic button','导出能带 DAT');await wait('both weights','window.fixture.saves.at(-1)?.text.includes("A_fraction")');
    const massValue=()=>read('em-result');
    await press('em-open');await seen('.sc-mass');
    assert.match(await massValue(),/0\.34 /);
    await fit('.sc-mass');await screenshot('effective-mass-zh','.sc-mass',true);
    await press('em-studio');await seen('.rs-studio img');
    assert.equal((await require('./check-plot-units.cjs')(ctx,'Å⁻¹','eV')).length,2);
    await press('close','.rs-studio');await no('.rs-studio');
    await field('em-direction',18);assert.match(await massValue(),/0\.69 /);
    await press('em-vbm');assert.match(await massValue(),/0\.83 /);
    await field('em-last',19);assert.match(await read('em-notice'),/跨越/);
    assert.ok(await exec(()=>document.querySelector('[data-rs=em-save]').disabled));
    await press('em-auto');await press('em-save');
    await wait('mass DAT','window.fixture.saves.at(-1)?.text.includes("hole")');
    await press('em-locate');await no('.sc-mass');
    await wait('link to DOS','document.querySelector(".electronic-linked circle")');
    assert.match(await exec(()=>document.querySelector('.electronic-sample').textContent),/对比权重/);
    await exec(()=>document.querySelector('.electronic-plot').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})));
    assert.match(await exec(()=>document.querySelector('.electronic-sample').textContent),/第 16 个/);
    await exec(()=>document.querySelector('.electronic-plot').scrollIntoView({block:'center'}));await settle();
    await screenshot('projected-bands-zh','.electronic',true);
    await exec(()=>{
        const node=document.querySelector('.electronic-plot'),b=node.querySelector('svg').getBoundingClientRect();
        for(const type of ['pointerdown','pointerup']){
            const e=new PointerEvent(type,{pointerId:1,button:0,bubbles:true,clientX:b.x+b.width*.83,clientY:b.y+b.height*.33});
            const keep=node.setPointerCapture;node.setPointerCapture=()=>{};node.dispatchEvent(e);node.setPointerCapture=keep;
        }
    });
    assert.match(await exec(()=>document.querySelector('.electronic-sample').textContent),/能带交点/);
    await clickText('.electronic button','关闭电子结构');await no('.electronic');
    await seen('.local-name[title="PROCAR.solo"]');await open('PROCAR.solo');await seen('.electronic');
    await wait('standalone projection',ready);
    assert.match(await svg(),/linearGradient/);
    assert.equal(await exec(()=>document.querySelector('.electronic-summary').innerText.includes('DOS 曲线')),false);
    await lang('en');await press('em-open');await seen('.sc-mass');await fit('.sc-mass');
    assert.match(await massValue(),/Electron mass/);
    await screenshot('effective-mass-en','.sc-mass',true);
    assert.doesNotMatch(await exec(()=>document.querySelector('.sc-mass').innerText),/[\u4e00-\u9fff]/);
    await press('close','.sc-mass');await no('.sc-mass');await press('ep-open');
    await screenshot('projected-bands-en','.electronic',true);
    console.log('PROCAR with and without EIGENVAL, two directions at Γ, signed carrier mass, linked DOS, dual weights and layouts passed',await status());
};
