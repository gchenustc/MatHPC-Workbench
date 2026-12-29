'use strict';
// Reach the error from a populated preview and exercise the real frame worker.
// The caller provides a CP2K control-only draft and should get it back intact.
module.exports=async({assert,run,show,scope,b,rs,set,pick,ready,preview,value,disabled,txt,fit,click,screenshot,language}={})=>{
    const en=language==='en',box=scope+'.is-preview ',label=scope+'.is-badge';
    const old=await preview();
    const requireEmpty=async()=>{
        assert.equal(await preview(),'');
        for(const key of ['copy','save','zip','check'])assert.equal(await disabled(b(key)),true,key+' without a valid structure');
        assert.equal(await run(s=>document.querySelector(s+'select').options.length,box),0);
        assert.equal(await txt(box+'.is-guide'),'');
        assert.doesNotMatch(await run(s=>document.querySelector(s).innerText,scope),/导出控制文件|恢复控制文件|export controls|restore controls|subsystem\.inc/i);
    };
    await set('run','MD');await set('steps',777);
    await requireEmpty();
    assert.match(await txt(label),en?/Structure required/:/待选结构/);
    await show(b('retry'));await show(b('recover'));
    assert.match(await txt(b('recover')),en?/Create structure/:/新建结构/);
    await click(b('recover'));await show('.swb-new-structure [name=template]');
    await run(()=>document.querySelector('.swb-new-structure').close());
    const header='Synthetic\n1\n5.43 0 0\n0 5.43 0\n0 0 5.43\nSi\n2\n';
    const frames=header+'Direct configuration= 1\n0 0 0\n.25 .25 .25\nDirect configuration= 2\n.5 0 0\n.25 .25 .25\n';
    await pick('XDATCAR',frames);
    const first=await preview();
    assert.match(first,/STEPS 777\b/);
    await set('frame',0);await ready();await requireEmpty();
    await click(b('edit-frame'));
    assert.equal(await run(s=>document.activeElement===document.querySelector(s),rs('frame')),true);
    await set('frame',2);await ready();
    assert.match(await preview(),/STEPS 777\b/);assert.notEqual(await preview(),first);
    assert.equal(await disabled(b('zip')),false);
    await pick('wrong.xyz','2\nincomplete\nSi 0 0 0\n');
    await requireEmpty();await fit();
    assert.match(await txt(scope+'.is-source-box .is-error'),en?/wrong\.xyz.*line 1.*2 rows/:/wrong\.xyz.*第 1 行.*2 行原子坐标/);
    assert.equal(await run(s=>document.querySelector(s+'.is-files').hidden,box),true);
    assert.match(await txt(b('recover')),en?/Remove file/:/移除文件/);
    assert.equal(await disabled(b('advanced')),true);
    assert.equal(await run(s=>!!document.querySelector(s)?.getClientRects().length,b('edit-frame')),false);
    await screenshot('input-md-recovery-'+language);
    await set('run','ENERGY_FORCE');assert.match(await txt(b('recover')),en?/restore controls/:/恢复控制文件/);
    await set('run','MD');assert.equal(await value(rs('steps')),'777');
    await click(b('recover'));await requireEmpty();assert.equal(await disabled(b('advanced')),false);
    for(const runType of ['GEO_OPT','CELL_OPT']){
        await set('run',runType);await requireEmpty();
        await pick('POSCAR','broken');await requireEmpty();
        assert.match(await txt(scope+'.is-source-box .is-error'),en?/VASP scale/:/缩放系数/);
        await pick('POSCAR',header+'Direct\n0 0 0\n.25 .25 .25\n');
        assert.equal(await run(s=>document.querySelector(s+'.is-files').hidden,box),false);
        assert.equal(await txt(scope+'.is-source-box .is-error'),'');
        assert.match(await preview(),new RegExp('RUN_TYPE '+runType+'\\b'));
        await click(b('clear'));await requireEmpty();
    }
    await set('run','ENERGY_FORCE');assert.equal(await preview(),old);
};
