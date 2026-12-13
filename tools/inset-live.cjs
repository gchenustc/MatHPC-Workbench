'use strict';
module.exports=async ctx=>{
    const {open,click,wait,assert,seen,press,field,no,exec,back,fit,lang,screenshot}=ctx;
    const ready=()=>wait('image ready','document.querySelector(".sc-board img")?.naturalWidth>0&&!document.querySelector("[data-rs=board-export]").disabled');
    const activate=async()=>{
        await click('.vout-tabs button');
        await seen('.rs-studio-open');await click('.rs-studio-open');await seen('.rs-studio img');await press('board','.rs-studio');
        await ready();
    };
    const close=async()=>{await press('close','.sc-board');await no('.sc-board');await press('close','.rs-studio');await no('.rs-studio');};
    try{
        await open('OUTCAR');await wait('local VASP records','document.querySelector(".vout-status")?.textContent.includes("已读取")');
        await activate();await field('board-point',2);await press('board-auto');
        await wait('missing force table','document.querySelector("[data-rs=board-status].rs-problem")');
        assert.match(await exec(()=>document.querySelector('[data-rs=board-status]').textContent),/没有可核实/);
        await field('board-point',3);await press('board-auto');await seen('[data-rs=board-caption-0]');
        assert.match(await exec(()=>document.querySelector('[data-rs=board-caption-0]').value),/OUTCAR · 4 · L/);
        await field('board-layout','1x1');await ready();await fit('.sc-board');await screenshot('layout-energy-zh','.sc-board',true);
        await press('board-save');await wait('saved local layout','document.querySelector("[data-rs=board-status]").textContent.includes("已存")');
        await close();await back();
        await lang('en');
        await open('OUTCAR');await seen('.vout-status');await activate();
        await press('board-panel-0');await ready();
        assert.equal(await exec(()=>document.querySelector('[data-rs=board-auto]').hidden),true);
        await press('board-panel-1');await ready();
        assert.equal(await exec(()=>document.querySelector('[data-rs=board-auto]').hidden),false);
        await press('board-erase');await press('board-erase');await wait('no draft','document.querySelector("[data-rs=board-status]").textContent.includes("erased")');
        await close();await back();
        console.log('PASS VASP inset, missing positions, original step and draft deactivation');
    }catch(e){console.error(await exec(()=>document.querySelector('.sc-board')?.innerText??document.body.innerText.slice(-300)));throw e;}
};
