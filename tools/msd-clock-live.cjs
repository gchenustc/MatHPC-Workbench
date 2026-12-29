'use strict';
// RDT_MSD_CLOCK_ONLY=1, RDT_MSD_IMAGES_ONLY=1 or RDT_MSD_LAGS_ONLY=1. Keep the test window unchanged. Use the normal remote
// fixture, trajectory worker, MSD dialog and DAT download bridge.
module.exports=async({cdp,f,wait,nav,assert,click,button,clickText,set,field,listing,saves,sid,eventTrajectory,openAtomCriteria})=>{
    const {writeXyz}=await import('../web/structure/md.mjs');
    const crossing=process.env.RDT_MSD_IMAGES_ONLY==='1';
    const paths=process.env.RDT_PATH_IMAGES_ONLY==='1';
    const lags=paths || process.env.RDT_MSD_LAGS_ONLY==='1';
    const stamps=lags?Array.from({length:129},(_,i)=>100+2*i):[100,102.5,107.5,undefined,110];
    const xyz=stamps.map((timeFs,i)=>writeXyz({
        units:'angstrom',step:lags?i:[0,10,30,40,50][i],timeFs,title:'MatHPC frame '+(i+1),
        ...(crossing || lags ? {cell:[[10,0,0],[0,24,0],[0,0,24]],pbc:[true,true,true],
            atoms:Array.from({length:lags?64:256},(_,j)=>({id:j+1,element:'He',
                position:[(9.5+i)%10,1.5*(j%16),1.5*Math.floor(j/16)]}))}
            : {atoms:[{id:1,element:'He',position:[i,0,0]}]})
    },'extxyz')).join('');
    assert.doesNotMatch(xyz,/velocity/);
    f.files.set(eventTrajectory,xyz);
    await wait('home','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();
    await cdp.eval('openStructure('+JSON.stringify(sid)+','+JSON.stringify(eventTrajectory)+',"extxyz")');
    await wait('all snapshots','document.querySelector(".swb-frame-label")?.textContent.includes("/ '+stamps.length+' 帧")');
    if (paths) return verifyPathImages({cdp,wait,assert,button,openAtomCriteria,click,set,saves});
    await clickText('.swb summary','均方位移 (MSD)');
    const scope='.swb-msd',basis=field('时间依据',scope),status='document.querySelector(".swb-msd-status").textContent';
    assert.deepEqual(await cdp.eval('[...'+basis+'.options].map(o=>o.value)'),['auto','steps','frames']);
    if (lags) {
        await click('.swb-msd .swb-advanced-controls > summary');
        const average=field('多时间起点平均',scope);
        await cdp.eval(average+'.click()');
        assert.equal(await cdp.eval(average+'.checked'),true);
        await button('计算 MSD');
        await wait('multi-origin worker result',status+'.includes("129 帧")');
        await button('查看曲线');
        const dialog='document.querySelector(".swb-msd-dialog[open]")';
        const badge=dialog+'.querySelector(".swb-msd-kernel")';
        await wait('multi-origin chart',dialog+'?.querySelector(".swb-msd-chart")?.clientWidth>0');
        assert.equal(await cdp.eval(badge+'.textContent'),'Rust/Wasm');
        assert.match(await cdp.eval(badge+'.title'),/8192 \/ 8192.*Rust FFT.*192 \/ 192/);
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('English multi-origin chart',dialog+'.textContent.includes("Multiple time origins")');
        assert.match(await cdp.eval(badge+'.getAttribute("aria-label")'),/nearest image for 8192 \/ 8192.*Rust FFT processed 192 \/ 192/);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await wait('restored multi-origin chart',dialog+'.textContent.includes("多时间起点平均")');
        await cdp.eval('window.fixture.cancelNextStructure=true');
        await button('导出选中曲线 DAT');
        await wait('cancelled export leaves chart open',dialog+'?.textContent.includes("已取消导出")');
        assert.equal((await saves()).length,0);
        await button('导出选中曲线 DAT');
        await wait('retry DAT saved','window.fixture.saves.length===1');
        const {name,text}=(await saves())[0];
        assert.match(name,/-msd\.dat$/);
        assert.match(text,/averaged across all time origins in frames 1–129/);
        assert.doesNotMatch(text,/Rust|Wasm|FFT/);
        const [header,...rows]=text.trim().split('\n').filter(line=>!line.startsWith('#'));
        assert.equal(header,'time_fs\tall_total_A2\torigin_count');
        assert.equal(rows.length,129);
        for (const [lag,line] of rows.entries()) {
            const [t,value,count]=line.split('\t').map(Number);
            assert.equal(t,lag*2);assert.equal(count,129-lag);
            assert.ok(Math.abs(value-lag*lag)<1e-7,'MSD at lag '+lag+' was '+value);
        }
        await button('关闭图表');
        console.log('PASS MSD FFT, 8192 periodic steps and 192 components, both languages, cancelled export and 129 DAT rows');
        return;
    }
    await button('计算 MSD');
    await wait('do not silently fill a missing time',status+'.includes("第 4 帧缺少同一来源")');
    assert.equal((await saves()).length,0);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English missing frame hint',status+'.includes("Frame 4 lacks a timestamp")');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('Chinese missing frame hint',status+'.includes("第 4 帧缺少同一来源")');
    await set('结束帧',3,scope);
    const calculate=async(flag,expected,clock)=>{
        await button('计算 MSD');
        await wait('MSD clock '+flag,status+'.includes('+JSON.stringify(flag)+')');
        await button('查看曲线');
        await wait('visible chart','document.querySelector(".swb-msd-dialog[open] .swb-msd-chart")?.clientWidth>0');
        assert.equal(await cdp.eval(field('拟合终点 (fs)','.swb-msd-dialog')+'.valueAsNumber'),expected.at(-1)[0]);
        const dialog='document.querySelector(".swb-msd-dialog").textContent';
        const kernel='document.querySelector(".swb-msd-dialog .swb-msd-kernel")';
        if(crossing){
            assert.equal(await cdp.eval(kernel+'.textContent'),'Rust/Wasm');
            assert.match(await cdp.eval(kernel+'.title'),/确认了 512 \/ 512/);
        }else assert.equal(await cdp.eval('!!'+kernel),false);
        if(flag==='ExtXYZ'){
            assert.match(await cdp.eval(dialog),/ExtXYZ · t₀ = 100 fs/);
            await cdp.eval('window.rdtLocale.setLanguage("en")');
            await wait('English time provenance',dialog+'.includes("Reference frame 1")');
            if(crossing){
                assert.match(await cdp.eval(kernel+'.title'),/nearest image for 512 \/ 512/);
                assert.match(await cdp.eval(kernel+'.getAttribute("aria-label")'),/Rust\/Wasm.*512 \/ 512/);
            }
            assert.doesNotMatch(await cdp.eval(status),/[\u4e00-\u9fff]/);
            assert.match(await cdp.eval(dialog),/ExtXYZ · t₀ = 100 fs/);
            await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
            await wait('restored language',dialog+'.includes("参考第 1 帧")');
            if(!crossing)await require('./analysis-table-receipts.cjs')({cdp,assert,wait},'.swb-msd-dialog',
                ()=>button('导出选中曲线 DAT'),{native:true});
        }
        const n=(await saves()).length;
        await button('导出选中曲线 DAT');
        await wait('selected DAT saved','window.fixture.saves.length==='+String(n+1));
        const {name,text}= (await saves()).at(-1);
        assert.match(name,/-msd\.dat$/);
        assert.match(text,clock);
        assert.match(text,/time_fs\tall_total_A2/);
        assert.doesNotMatch(text,/Rust|Wasm/);
        if(flag==='ExtXYZ')assert.doesNotMatch(text,/fs\/step|default/);
        assert.deepEqual(text.trim().split('\n').slice(-3).map(row=>row.split('\t').map(Number)),expected);
        await button('关闭图表');
    };
    await calculate('ExtXYZ',[[0,0],[2.5,1],[7.5,4]],/elapsed time from 100 fs; time source: ExtXYZ/);
    await set('时间依据','steps',scope);await set('步长 (fs/step)',.2,scope);
    await calculate('0.2 fs/step',[[0,0],[2,1],[6,4]],/time source: file steps/);
    await set('时间依据','frames',scope);await set('每帧步数',5,scope);await set('步长 (fs/step)',.5,scope);
    await calculate('0.5 fs/step',[[0,0],[2.5,1],[5,4]],/time source: frame interval 5 steps/);
    if(crossing)console.log('PASS periodic MSD in the chart, 512/512 short steps, both languages and DAT [0,1,4]');
    console.log('MSD recorded clock, gap, language switch and two manual time bases passed.');
};

// Reuse the periodic 64-He input; the UI must actually submit the group to the worker.
async function verifyPathImages({cdp,wait,assert,button,openAtomCriteria,click,set,saves}){
    await openAtomCriteria();
    await set('选择元素','He');
    await button('应用原子选择条件');
    await wait('64 He sites','document.querySelector(".swb-particle-selection [role=status]").textContent.includes("当前帧匹配 64 个")');
    await button('将选择集用于轨迹线');
    await set('轨迹采样间隔',17);
    await button('绘制迁移轨迹');
    const panel='document.querySelector(".swb-trajectory-paths")';
    const badge=panel+'.querySelector(".swb-path-kernel")';
    await wait('8192 steps, including hidden intermediate frames',badge+'?.title.includes("8192 / 8192")');
    assert.equal(await cdp.eval(badge+'.textContent'),'Rust/Wasm');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English motion summary',badge+'?.getAttribute("aria-label").includes("nearest image for 8192 / 8192")');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('Chinese motion summary',badge+'?.title.includes("最近镜像")');
    await require('./analysis-table-receipts.cjs')({cdp,assert,wait},'.swb-trajectory-paths',
        ()=>button('导出轨迹 DAT'),{native:true});
    await cdp.eval('window.fixture.cancelNextStructure=true');
    await button('导出轨迹 DAT');
    await wait('cancelled path export',panel+'.textContent.includes("已取消导出")');
    assert.equal((await saves()).length,0);
    await button('导出轨迹 DAT');
    await wait('path saved on retry','window.fixture.saves.length===1');
    const {name,text}=(await saves())[0];
    assert.match(name,/-paths\.dat$/);
    assert.match(text,/coordinate method=mic/);
    assert.match(text,/frames read=129; sampled frames=9/);
    assert.doesNotMatch(text,/Rust|Wasm/);
    const [header,...rows]=text.trim().split('\n').filter(line=>!line.startsWith('#'));
    assert.equal(header,'frame\tstep\tatom_id\telement\tx\ty\tz');
    assert.equal(rows.length,9*64);
    for(const [i,line] of rows.entries()){
        const t=Math.min(128,Math.floor(i/64)*17),j=i%64;
        assert.deepEqual(line.split('\t'),[t+1,t,j+1,'He',9.5+t,1.5*(j%16),1.5*Math.floor(j/16)].map(String));
    }
    await set('轨迹结束帧',4);
    await button('绘制迁移轨迹');
    await wait('small result resets the old counters',badge+'?.textContent==="JS" && !'+badge+'.title.includes("8192")');
    const advanced='.swb-trajectory-paths .swb-advanced-controls';
    if(!await cdp.eval('document.querySelector("'+advanced+'").open'))await click(advanced+' > summary');
    await set('轨迹坐标','raw');
    await button('绘制迁移轨迹');
    await wait('no image tag on raw positions','!'+badge+' && '+panel+'.querySelector("[role=status]").textContent.includes("原始坐标")');
    console.log('PASS paths: 64 He, 8192 steps, 576 sampled rows, both languages, cancel/retry and raw reset');
}
