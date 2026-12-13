'use strict';
module.exports=async ctx=>{
    const {wait,exec,field,press,screenshot,fit,no,seen,assert,settle}=ctx;
    await press('phase-studio');await seen('.rs-studio img');await press('board','.rs-studio');
    const ready=async()=>wait('board ready','document.querySelector("[data-rs=board-image]")?.naturalWidth && !document.querySelector("[data-rs=board-export]").disabled');
    const doPress=key=>press('board-'+key,'.sc-board');
    await ready();await doPress('auto');
    await wait('source geometry','document.querySelector("[data-rs=board-caption-0]")||document.querySelector("[data-rs=board-status].rs-problem")');
    const value=await exec(()=>document.querySelector('[data-rs=board-caption-0]')?.value??document.querySelector('[data-rs=board-status]').textContent);
    assert.match(value,/实测/);
    await doPress('add');await field('board-curve','1');await field('board-point',2);await field('board-title','β · ΔH–P');await ready();
    await doPress('auto');await seen('[data-rs=board-caption-0]');
    await field('board-shareX',true);await field('board-shareY',true);await ready();await settle();
    await doPress('prev');await doPress('next');await ready();await fit('.sc-board');
    await screenshot('layout-zh','.sc-board',true);
    await doPress('export');await wait('composed SVG','window.fixture.saves.at(-1)?.name?.endsWith(".svg")');
    assert.deepEqual(await exec(()=>{
        const svg=new DOMParser().parseFromString(window.fixture.saves.at(-1).text,'image/svg+xml');
        return ['parsererror','image','clipPath'].map(k=>svg.querySelectorAll(k).length);
    }),[0,2,2]);
    await doPress('save');await wait('saved draft','document.querySelector("[data-rs=board-status]").textContent.includes("已存")');
    await press('close','.sc-board');await no('.sc-board');
    await press('board','.rs-studio');await ready();
    assert.equal(await exec(()=>document.querySelectorAll('.fb-tabs button').length),3);
    await doPress('erase');await doPress('erase');
    await wait('erased','document.querySelector("[data-rs=board-status]").textContent.includes("已清除")');
    await press('close','.sc-board');await no('.sc-board');await press('close','.rs-studio');await no('.rs-studio');
};
