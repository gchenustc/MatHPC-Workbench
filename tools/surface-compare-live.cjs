// RDT_STUDIO_ONLY=1 RDT_SURFACE_COMPARE_ONLY=1 node tools/test_structure_live.js <Edge>
// Offline synthetic workbench. Geometry checks only, not a material/stability model.
module.exports=async({cdp,wait,pointer,click,button,tab,task,size,settle,language,assert,set,field,canvasImage,screenshot})=>{
    const canvas=()=>cdp.eval('[...document.querySelectorAll(".swb-pair-view[open] canvas")].map(n=>n.toDataURL())');
    const tight=async name=>{
        await size(390,640);await settle();await screenshot(name);
        assert.ok(await cdp.eval(`[...document.querySelectorAll('.swb-pair-view[open] :is(.rs-main,.rs-card,button,select)')]
            .every(n=>n.scrollWidth<=n.clientWidth+1)`),'narrow dialog fits');
        await size(1360,850);await settle();
    };
    const pick=async(selector,value)=>cdp.eval(`(()=>{
        const n=document.querySelector('.swb-pair-view[open] '+${JSON.stringify(selector)});
        n.value=${JSON.stringify(value)}; n.dispatchEvent(new Event('input')); n.dispatchEvent(new Event('change'));
    })()`);
    const pressed=()=>cdp.eval('document.querySelector("[data-finish][aria-pressed=true]").dataset.finish');
    const original=await cdp.eval('JSON.stringify(studio.frame)');
    await task('material');await settle();
    await pointer('[data-finish=soft]');
    const before=await canvasImage();
    await pointer('.swb-compare-finishes');
    let [a,b]=await canvas();
    assert.ok(a && b && a!==b,'A/B render different finishes');
    await pick('[data-rs=finish-B]','soft');
    [a,b]=await canvas();
    assert.ok(a===b,'same finish, same pixels at the captured camera');
    await pick('[data-rs=finish-A]','ink');
    await screenshot('r8-finish-zh');
    await tight('r8-finish-narrow');
    for(const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await wait('escape closes comparison','!document.querySelector(".swb-pair-view[open]")');
    assert.equal(await pressed(),'soft');
    assert.ok(before===await canvasImage(),'cancel retains original view');
    await language('en');await pointer('.swb-compare-finishes');
    assert.doesNotMatch(await cdp.eval('document.querySelector(".swb-pair-view[open]").textContent'),/[\u4e00-\u9fff]/);
    await pick('[data-rs=finish-B]','ink');
    await pointer('.swb-pair-view[open] [data-rs=use-B]');
    assert.equal(await pressed(),'ink');
    assert.equal(await cdp.eval('JSON.stringify(studio.frame)'),original);
    await language('zh-CN');await button('撤销');await settle();
    assert.equal(await pressed(),'soft');
    // 4 Å synthetic cell with two z planes at 0 and 1 Å. Natural offsets
    // 1/8 and 5/8 yield 0.5 and 1.5 Å per side for zero added vacuum.
    await cdp.eval(`window.openStudio(1,{cell:[[4,0,0],[0,4,0],[0,0,4]],origin:[0,0,0],
        atoms:[{id:1,element:'Si',position:[0,0,0]},{id:2,element:'O',position:[1,1,1]}],
        units:'angstrom',pbc:[true,true,true],pbcKnown:[true,true,true],explicitIds:true})`);
    await wait('two hand-checkable planes','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
    await tab('编辑');await task('slab');await settle();
    await set('重复层数（晶面周期）',2);await set('总真空厚度 (Å)',0);
    await click('.swb-compare-terminations');await settle();
    const rows=()=>cdp.eval(`[...document.querySelectorAll('.swb-pair-view[open] dl')].map(n=>[...n.querySelectorAll('dd')].map(e=>e.textContent))`);
    const natural=(await rows()).sort();
    assert.deepEqual(natural,[
        ['0.125','4','7 Å','0.5 Å','0.5 Å','O × 1','Si × 1'],
        ['0.625','4','5 Å','1.5 Å','1.5 Å','Si × 1','O × 1']]);
    await tight('r8-cuts-narrow');await pointer('.swb-pair-view[open] [data-rs=close]');
    assert.equal(await cdp.eval(field('切面偏移（0–1）')+'.valueAsNumber'),0);
    await set('总真空厚度 (Å)',10);await set('真空层位置','upper');
    await language('en');
    await click('.swb-compare-terminations');await settle();
    assert.doesNotMatch(await cdp.eval('document.querySelector(".swb-pair-view[open]").textContent'),/[\u4e00-\u9fff]/);
    await cdp.eval('Promise.all(document.querySelector(".swb-pair-view[open]").getAnimations().map(a=>a.finished)).then(()=>true)');
    await screenshot('r8-cuts-en');
    for (const row of await rows()) assert.deepEqual(row.slice(3,5),['0 Å','10 Å']);
    await pick('[data-rs=cut-A]','1');
    assert.equal((await rows())[0][0],'0.125');
    await pointer('.swb-pair-view[open] [data-rs=use-A]');
    await language('zh-CN');
    assert.equal(await cdp.eval(field('切面偏移（0–1）')+'.valueAsNumber'),.125);
    assert.equal(await cdp.eval('document.querySelector(".swb-edit-review").hidden'),true,'no structural change from comparing/choosing a cut');
    await button('预览 slab');
    await wait('review only','!document.querySelector(".swb-edit-review").hidden');
    await button('应用修改');
    await wait('4 atoms on explicit Apply','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
    await button('撤销');
    await wait('undo restores 2 atoms','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
    // Synthetic near-coplanar sites on both sides of the cell seam. Do
    // not merge one representative across the seam before choosing a cut.
    await cdp.eval(`window.openStudio(1,{cell:[[4,0,0],[0,4,0],[0,0,4]],origin:[0,0,0],
        atoms:[0,.000036,2,3.999964].map((z,i)=>({id:i+1,element:['Si','O','C','H'][i],position:[i/2,0,z]})),
        units:'angstrom',pbc:[true,true,true],pbcKnown:[true,true,true],explicitIds:true})`);
    await wait('synthetic four-site seam','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
    await tab('编辑');await task('slab');await settle();
    await set('重复层数（晶面周期）',2);await set('总真空厚度 (Å)',0);
    await click('.swb-compare-terminations');await settle();
    await pick('[data-rs=cut-A]','1');
    const seam=(await rows())[0];
    assert.deepEqual(seam.slice(0,2),['0.2500045','6']);
    assert.deepEqual(seam.slice(5),['C × 1','O × 1, Si × 1']);
    await pointer('.swb-pair-view[open] [data-rs=use-A]');
    await button('预览 slab');
    await wait('six actual layers in slab preview','document.querySelector(".swb-slab-profile")?.textContent.includes("6 层")');
    await button('应用修改');
    await wait('eight atoms after applying','document.querySelector(".swb-frame-label")?.textContent.includes("8 个原子")');
    await button('撤销');
    await wait('undo restores the four sites','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS synthetic finish camera/pixels, apply, cancel, undo; synthetic two-plane and seam offsets, gaps, exposed faces, apply, undo; zh/en and 390 px.');
};
