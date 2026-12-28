'use strict';
// RDT_COMPARE_STEPS_ONLY=1. B restarts in the second chunk while A stays open.
module.exports=async({cdp,f,wait,nav,assert,button,click,clickText,set,field,listing,openSource,frame,largePath,largeTrajectory,sid})=>{
    await wait('home','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();await openSource();await frame(1,4);
    if(!await cdp.eval('document.querySelector("details.swb-compare").open'))await clickText('.swb summary','结构与轨迹对比');
    await button('打开结构对比');
    await wait('open comparison','!!document.querySelector(".swb-compare-dialog[open]")');
    const status='document.querySelector(".swb-compare-dialog .swb-measure").textContent';
    const index='document.querySelector(".swb-compare-index").textContent';
    const match='document.querySelector(".swb-compare-match").textContent';
    const paired=status+'.includes("已匹配 2")';
    f.files.set(largePath,largeTrajectory.replace('configuration= 17','configuration= 40').replace('configuration= 29','configuration= 17'));
    f.deferTail();
    try {
        await set('B 来源','remote');await set('对比路径','XDATCAR.large');
        await set('A 帧序号',2);await cdp.eval(field('按顺序配对')+'.click()');
        await set('帧联动','step');await button('载入对比');
        await wait('second trajectory exposes a partial index',index+'.includes("B 已就绪 2 帧")');
        await wait('partial match request completed',status+'.includes("等待 B") || '+paired);
        assert.equal(await cdp.eval(match),'','an unfinished trajectory must not publish its provisional nearest step');
        assert.equal(await cdp.eval(paired),false);
        await set('A 帧序号',1);
        await wait('exact step remains available during indexing',paired+' && '+match+'.includes("实际步号 4")');
        await set('A 帧序号',2);
        await wait('pending link resumes',status+'.includes("等待 B")');
    } finally { f.releaseTail(); }
    await wait('B restart supplies the requested step',paired+' && '+match+'.includes("B 第 3 帧 · 实际步号 17")');
    await set('A 帧序号',3);
    await wait('nearest after indexing',paired+' && '+match+'.includes("实际步号 40")');
    await set('帧联动','time');await set('A 步长 (fs/step)',0.98);
    await wait('equidistant time selects first frame in file order',paired+' && '+match+'.includes("实际步号 40") && '+match+'.includes("24.5 fs")');
    await set('对比路径','SrTiO3.vasp');
    assert.equal(await cdp.eval(match),'');
    assert.equal(await cdp.eval(paired),false);
    const restarted=f.files.get(largePath);
    f.files.set(largePath,restarted.replace('0.75 0.375 0.125','invalid coordinate'));
    await set('对比路径','XDATCAR.large');await set('帧联动','step');await button('载入对比');
    await wait('incomplete B cannot choose a nearest sample',status+'.includes("B 索引不完整")');
    assert.equal(await cdp.eval(match),'');
    await set('A 帧序号',1);
    await wait('the intact prefix still permits exact matches',match+'.includes("实际步号 4")');
    await cdp.eval('document.querySelector(".swb-compare-dialog").close()');
    await button('关闭工作台');await listing();
    f.files.set(largePath,restarted);f.deferTail();
    try {
        await cdp.eval('openStructure('+JSON.stringify(sid)+','+JSON.stringify(largePath)+',"xdatcar")');
        await wait('A is indexing','document.querySelector(".swb-frame-label")?.textContent.includes("第 1 / 2 帧") && document.querySelector(".swb-index-status")?.textContent.includes("后台索引中")');
        if(!await cdp.eval('document.querySelector("details.swb-compare").open'))await clickText('.swb summary','结构与轨迹对比');
        await button('打开结构对比');
        await set('B 来源','current');await set('A 帧序号',2);
        await set('帧联动','time');await set('A 步长 (fs/step)',13);await set('B 步长 (fs/step)',36);
        await button('载入对比');
        await wait('same-file time query finished',status+'.includes("等待") || '+paired);
        assert.equal(await cdp.eval(match),'','same-file time link must wait for the complete trajectory');
    } finally { f.releaseTail(); }
    await wait('same-file link picks up the restart',paired+' && '+match+'.includes("实际步号 17")');
    console.log('Trajectory step comparison passed');
};
